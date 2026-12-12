import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

process.chdir(resolve(import.meta.dirname, '..'))
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trimEnd()
const compose = (...args) => docker('compose', '--ansi', 'never', ...args)
const inspect = () => {
  const ids = compose('ps', '-q', 'app', 'mongo').trim().split(/\s+/).sort()
  if (ids.length !== 2) throw new Error('Ожидаются два работающих сервиса, app и mongo.')
  const info = docker('inspect', '-f', '{{.Name}} {{.Id}} {{.State.StartedAt}} {{.State.Health.Status}}', ...ids)
  if (!info.split(/\r?\n/).every(row => row.endsWith(' healthy')))
    throw new Error('Проверьте состояние сервисов командой docker compose ps.')
  return info
}

const url = 'http://127.0.0.1:3000/'
const file = 'src/views/index.ejs'
const saved = readFileSync(file)
const original = saved.toString('utf8')
const welcome = /(?<=<p class="welcome" data-welcome>)[^<]+(?=<\/p>)/
const greeting = original.match(welcome)?.[0]
let changed
let editing = false
function restore() {
  if (!editing) return
  editing = false
  if (!readFileSync(file).equals(changed))
    throw new Error('Шаблон src/views/index.ejs изменился во время проверки. Сохранена текущая правка.')
  writeFileSync(file, saved)
}

let browser
try {
  if (!greeting || !saved.equals(Buffer.from(original)))
    throw new Error('Проверьте формат UTF-8 и абзац data-welcome в src/views/index.ejs.')
  docker('info', '--format', '{{.ServerVersion}}')
  compose('config', '--quiet')
  execFileSync('docker', ['compose', 'up', '--build', '-d', '--wait', '--wait-timeout', '180'], { stdio: 'inherit' })
  const before = inspect()
  const response = await fetch(url + 'health', { signal: AbortSignal.timeout(10000) })
  const { status, database, project } = await response.json()
  if (!response.ok || status !== 'ok' || database !== 'connected')
    throw new Error('Проверьте подключение к MongoDB по адресу ' + url + 'health')

  if (project !== 68) throw new Error('На порте 3000 открыто другое приложение.')

  const options = process.env.BROWSER_PATH ? [{ executablePath: process.env.BROWSER_PATH }] :
    [{ channel: 'msedge' }, { channel: 'chrome' }, {}]
  for (const option of options) {
    browser = await chromium.launch(option).catch(() => null)
    if (browser) break
  }
  if (!browser) throw new Error('Запуск браузера не удался. Укажите путь к Chrome или Edge в BROWSER_PATH. См. DOCKER.md.')
  mkdirSync('screenshots', { recursive: true })
  const folder = mkdtempSync(resolve('screenshots', 'docker-'))
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, locale: 'ru-RU' })
  async function checkHome(text, name) {
    const deadline = Date.now() + 20000
    do {
      const home = await page.goto(url, { timeout: 10000 })
      if (home.ok() && (await page.locator('[data-welcome]').innerText({ timeout: 3000 })).trim() === text.trim()) {
        if (name) {
          await page.evaluate(() => document.fonts.ready)
          await page.screenshot({ path: resolve(folder, name), fullPage: true })
        }
        return
      }
      await delay(400)
    } while (Date.now() < deadline)
    throw new Error('Приветствие не обновилось. Проверьте доступ Docker Desktop к папке проекта.')
  }

  await checkHome(greeting, '01-before.png')
  if (!readFileSync(file).equals(saved))
    throw new Error('Шаблон изменился. Повторите проверку после сохранения файла.')
  process.once('exit', restore)
  process.once('SIGINT', () => process.exit(130))
  process.once('SIGTERM', () => process.exit(143))
  try {
    const next = 'Обновлено через Docker Compose · ' + new Date().toISOString().slice(11, 19) + ' UTC'
    changed = Buffer.from(original.replace(welcome, next))
    writeFileSync(file, changed)
    editing = true
    await checkHome(next, '02-after.png')
  } finally {
    restore()
  }
  await checkHome(greeting)
  const after = inspect()
  if (before !== after) throw new Error('Во время проверки один из контейнеров перезапустился или был заменён.')

  const ps = compose('ps')
  const log = resolve(folder, 'docker.txt')
  writeFileSync(log, [
    'docker compose ps', ps,
    'GET ' + url + 'health', JSON.stringify({ status, database, project }),
    'docker inspect | before | name, container ID, started at, health', before,
    'docker inspect | after  | name, container ID, started at, health', after
  ].join('\n\n') + '\n')
  await page.setViewportSize({ width: 1600, height: 430 })
  await page.goto(pathToFileURL(log).href)
  await page.screenshot({ path: resolve(folder, '03-compose.png'), fullPage: true })
  console.log(ps)
  console.log('Приветствие обновилось и восстановлено. ID и время запуска обоих контейнеров совпали.')
  console.log('Снимки и вывод Docker сохранены в', folder)
  console.log('Откройте Docker Desktop → Containers. По окончании выполните docker compose down.')
} catch (error) {
  console.error(error.code === 'ENOENT' ? 'Запустите Docker Desktop и проверьте docker compose version.' : error.message)
  console.error('Инструкции и ручная проверка — DOCKER.md')
  process.exitCode = 1
} finally {
  await browser?.close()
}

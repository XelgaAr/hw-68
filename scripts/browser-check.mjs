import assert from 'node:assert/strict'
import { once } from 'node:events'
import { chromium } from 'playwright-core'
import { createApp } from '../src/server.mjs'
import { temporary } from './temporary.mjs'

const store = await temporary()
const app = createApp(store)
const server = app.listen(0, '127.0.0.1')
let browser
try {
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  const browsers = process.env.BROWSER_PATH ? [{ executablePath: process.env.BROWSER_PATH }] :
    [{ channel: 'msedge' }, { channel: 'chrome' }, {}]
  for (const options of browsers) {
    browser = await chromium.launch(options).catch(() => null)
    if (browser) break
  }
  if (!browser) throw new Error('Укажите путь к Edge или Chrome в переменной BROWSER_PATH')
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const click = name => page.getByRole('button', { name, exact: true }).click()
  await page.goto(base + '/register?next=/workbench/')
  await page.locator('[name=email]').fill('reader@example.org')
  await page.locator('[name=password]').fill('Reader-of-Zenit-2026')
  await click('Создать аккаунт')
  await page.waitForURL(base + '/workbench/')
  await click('Выполнить 8 операций')
  await page.getByText('Выполнено 8 из 8', { exact: false }).waitFor()
  assert.equal((await store.list()).length, 3)
  assert.equal(await page.locator('details').count(), 8)
  await page.goto(base + '/insights/')
  assert.equal(await page.locator('tbody tr').count(), 3)
  console.log('Регистрация, практикум и статистика проверены')
  await page.goto(base + '/studio/')
  const field = name => page.locator('dialog [name=' + name + ']')
  await click('Новая статья')
  await field('title').fill('Проверка редакции')
  await field('content').fill('Проверка Mongoose')
  await field('authorId').selectOption('2')
  await click('Создать статью')
  await page.locator('.reader h2', { hasText: 'Проверка редакции' }).waitFor()
  const [created] = await store.list({ title: 'Проверка редакции' })
  assert.equal(created.authorId, 2)
  await click('Изменить')
  await field('title').fill('Наблюдения в декабре')
  await click('Сохранить')
  await page.locator('.reader h2', { hasText: 'Наблюдения в декабре' }).waitFor()
  assert.equal((await store.article(String(created._id))).title, 'Наблюдения в декабре')
  await page.locator('[name=q]').fill('В ДЕКАБРЕ')
  await click('Найти')
  await page.waitForFunction(() => document.querySelectorAll('.articles li').length === 1)
  await click('Удалить')
  await page.locator('dialog').getByRole('button', { name: 'Удалить' }).click()
  await page.getByText('Совпадений нет.').waitFor()
  assert.equal(await store.article(String(created._id)), null)
  console.log('Создание, поиск, изменение и удаление через React и Mongoose проверены')
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await new Promise(done => server.close(done))
  app.closeAuth()
  await store.close()
}

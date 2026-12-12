import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createApp } from '../src/server.mjs'
import { pages } from '../src/pages.mjs'
import { contributors as users, observations as articles } from '../src/seed-data.mjs'

const root = resolve(import.meta.dirname, '..')
const out = join(root, 'docs')
const assets = join(root, 'src/public')
const stats = JSON.parse(await readFile(join(import.meta.dirname, 'stats.json'), 'utf8'))
const app = createApp()
const page = pages({
  users: () => users, user: id => users.find(user => user._id === id),
  article: id => articles.find(article => article._id === id),
  list: ({ authorId }, projection, skip, limit) => articles.filter(article =>
    !authorId || article.authorId === authorId).slice(skip, skip + limit),
  stats: () => stats
})
const entries = [
  ['', page.home()], ['articles', page.articles()], ['users', page.users()],
  ['insights', page.insights()], ['workbench', page.workbench()],
  ['access', { view: 'account.ejs', section: 'account', title: 'Вход в журнал' }],
  ...articles.map(({ _id }) => ['articles/' + _id, page.article(_id)]),
  ...users.map(({ _id }) => ['users/' + _id, page.user(String(_id))])
]
const html = await Promise.all(entries.map(async ([path, input]) => {
  const model = await input
  const relative = path ? '../'.repeat(path.split('/').length) : './'
  const response = await new Promise((done, fail) => app.render(model.view, { ...model, root: relative },
    (error, result) => error ? fail(error) : done(result)))
  return [path, response]
}))
const write = (path, data) => writeFile(join(out, path), data.replace(/\r?\n/g, '\r\n'))
const ndjson = items => items.map(item => JSON.stringify(item)).join('\n') + '\n'
await rm(out, { recursive: true, force: true })
await Promise.all(html.map(async ([path, text]) => {
  await mkdir(join(out, path), { recursive: true })
  await write(join(path, 'index.html'), text)
}))
await cp(assets, join(out, 'assets'), { recursive: true, filter: path => path !== join(assets, 'studio') })
await write('.nojekyll', '')
await write('insights/articles.ndjson', ndjson(articles))
await write('insights/users.ndjson', ndjson(users))
await write('insights/topics.json', JSON.stringify({ data: stats }, null, 2))
if (app.locals.studio) {
  await cp(join(assets, 'studio'), join(out, 'studio'), { recursive: true })
  const client = await readFile(join(out, 'studio/index.html'), 'utf8')
  await write('studio/index.html', client.replace('<html lang="ru">', '<html lang="ru" data-static>'))
  await write('studio/sample.json', JSON.stringify({ users, articles }, null, 2))
}
console.log('Страниц в docs/', entries.length + Number(app.locals.studio))

import { readFile } from 'node:fs/promises'
import { observations } from './seed-data.mjs'

const row = doc => ({ ...doc, id: String(doc._id) })
const notFound = () => { throw Object.assign(new Error('Страница не найдена'), { status: 404 }) }
const newest = { date: -1, _id: 1 }
const cards = { title: 1, summary: 1, authorId: 1, topic: 1, date: 1, image: 1, alt: 1 }

export function pages(store) {
  return {
    async home() {
      const [feature, ...others] = (await store.list({}, cards, 0, 3, newest)).map(row)
      return { view: 'index.ejs', section: 'home', title: 'Журнал о космосе', feature, others }
    },
    async articles(skip = 0, authorId) {
      const rows = await store.list(authorId ? { authorId } : {}, cards, skip, 13, newest)
      return { view: 'articles/list.ejs', title: 'Статьи', section: 'articles', skip, more: rows.length > 12,
        articles: rows.slice(0, 12).map(row), authorId }
    },
    async article(id) {
      const key = /^[1-3]$/.test(id) ? observations[Number(id) - 1]._id : id
      if (!/^[a-f0-9]{24}$/i.test(key)) notFound()
      const doc = await store.article(key)
      if (!doc) notFound()
      const article = row(doc)
      const user = doc.authorId && await store.user(doc.authorId)
      if (user) article.author = row(user)
      return { view: 'articles/detail.ejs', title: article.title, section: 'articles', article }
    },
    async users() {
      return { view: 'users/list.pug', title: 'Авторы', section: 'users', users: (await store.users()).map(row) }
    },
    async user(id) {
      if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(+id)) notFound()
      const user = await store.user(+id)
      if (!user) notFound()
      const { articles, more } = await this.articles(0, +id)
      return { view: 'users/detail.pug', title: user.name, section: 'users', user: row(user), articles, more }
    },
    async insights() {
      const stats = await store.stats()
      return { view: 'insights.ejs', title: 'Статистика журнала', section: 'insights', stats }
    },
    async workbench() {
      const steps = JSON.parse(await readFile(new URL('../scripts/operations.json', import.meta.url), 'utf8'))
      return { view: 'workbench.ejs', title: 'Практикум MongoDB', section: 'workbench', steps }
    }
  }
}

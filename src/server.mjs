import express from 'express'
import { join } from 'node:path'
import { api } from './api.mjs'
import { setupAuth } from './auth.mjs'
import { pages } from './pages.mjs'
import { invalid } from './validation.mjs'

const dateFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const publicDir = join(import.meta.dirname, 'public')

export function createApp(store, authPath = ':memory:') {
  const app = express()
  app.disable('x-powered-by')
  app.set('view engine', 'ejs')
  app.set('views', join(import.meta.dirname, 'views'))
  Object.assign(app.locals, {
    root: '/', currentUser: null, staticSite: !store, studio: true,
    dateLabel: iso => Number.isNaN(Date.parse(iso)) ? '' : dateFormat.format(new Date(iso)),
    initials: name => name.split(/\s+/u).slice(0, 2).map(part => [...part][0]).join('')
  })
  if (!store) return app
  app.use('/assets', express.static(publicDir))
  app.use('/studio', express.static(join(publicDir, 'studio')))
  app.use(express.json({ limit: '3mb' }), express.urlencoded({ extended: false, limit: '16kb' }))
  app.closeAuth = setupAuth(app, authPath)
  app.get('/health', async (req, res) => {
    await store.ping()
    res.json({ status: 'ok', database: 'connected', project: 68 })
  })
  app.use('/api', api(store))
  const page = pages(store)
  const show = async (res, model) => {
    const data = await model
    res.render(data.view, data)
  }
  app.get('/', (req, res) => show(res, page.home()))
  app.get('/articles', (req, res) => {
    const { skip = '0', authorId } = req.query
    if (typeof skip !== 'string' || !/^\d+$/.test(skip) || !Number.isSafeInteger(+skip) ||
        authorId !== undefined && (typeof authorId !== 'string' || !/^[1-9]\d*$/.test(authorId) || !Number.isSafeInteger(+authorId)))
      throw invalid('Проверьте параметры страницы')
    return show(res, page.articles(+skip, authorId && +authorId))
  })
  app.get('/articles/:id', (req, res) => show(res, page.article(req.params.id)))
  app.get('/users', (req, res) => show(res, page.users()))
  app.get('/users/:id', (req, res) => show(res, page.user(req.params.id)))
  app.get('/insights', (req, res) => show(res, page.insights()))
  app.get('/workbench', (req, res) => show(res, page.workbench()))
  app.use((req, res, next) => next(Object.assign(new Error('Страница не найдена'), { status: 404 })))
  app.use((error, req, res, next) => {
    if (res.headersSent || res.destroyed) return next(error)
    const status = error.status ?? (error.name === 'ValidationError' ? 400 : error.code === 11000 ? 409 :
      error.name.startsWith('Mongo') ? 503 : 500)
    const title = status === 503 ? 'Нет связи с MongoDB' : status >= 500 ? 'Ошибка сервера' :
      status === 409 ? 'Конфликт данных' : error.type === 'entity.parse.failed' ? 'Некорректный JSON' :
        error.name === 'ValidationError' ? 'Проверьте поля статьи' : error.message
    res.status(status)
    if (req.path.startsWith('/api/') || req.path === '/health' || req.is('application/json') || req.get('accept')?.includes('application/json'))
      return res.json({ error: title })
    res.render('error.ejs', { title, status, section: '' })
  })
  return app
}

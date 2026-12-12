import { Router } from 'express'
import { pipeline } from 'node:stream/promises'
import { article, filterBy, id, invalid, object, queryOptions } from './validation.mjs'

async function sendStream(res, cursor) {
  res.set('Content-Type', 'application/x-ndjson; charset=utf-8')
  res.set('Cache-Control', 'no-store')
  async function* lines() {
    try {
      for await (const item of cursor) yield JSON.stringify(item) + '\n'
    } finally {
      await cursor.close()
    }
  }
  try { await pipeline(lines(), res) } catch (error) {
    if (error.code !== 'ERR_STREAM_PREMATURE_CLOSE' && error.name !== 'AbortError') throw error
  }
}

export function api(store) {
  const routes = Router()
  routes.get('/articles/stream', (req, res) => {
    const { filter, projection } = queryOptions(req.query, true)
    return sendStream(res, store.stream(filter, projection))
  })
  routes.get('/users/stream', (req, res) => {
    object(req.query, [])
    return sendStream(res, store.authorsStream())
  })
  routes.get('/stats/topics', async (req, res) => res.json({ data: await store.stats() }))
  routes.get('/users', async (req, res) => res.json({ data: await store.users() }))
  routes.get('/articles', async (req, res) => {
    const { filter, projection, skip, limit } = queryOptions(req.query)
    const data = await store.list(filter, projection, skip, limit)
    res.json({ data, limit, skip })
  })
  const missing = res => res.status(404).json({ error: 'Статья не найдена' })
  routes.get('/articles/:id', async (req, res) => {
    const data = await store.article(id(req.params.id))
    return data ? res.json(data) : missing(res)
  })
  routes.use('/articles', (req, res, next) => {
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Сначала войдите в журнал' })
    if (!(req.method === 'DELETE' && req.path !== '/bulk') && !req.is('application/json'))
      return res.status(415).json({ error: 'Используйте application/json' })
    next()
  })
  routes.post('/articles', async (req, res) => {
    const result = await store.insertOne(article(req.body))
    res.status(201).location('/api/articles/' + result.insertedId).json(result)
  })
  routes.post('/articles/bulk', async (req, res) => {
    if (!Array.isArray(req.body) || !req.body.length || req.body.length > 100)
      throw invalid('Нужен массив из 1–100 статей')
    res.status(201).json(await store.insertMany(req.body.map(doc => article(doc))))
  })
  routes.patch('/articles/bulk', async (req, res) => {
    object(req.body, ['filter', 'changes'])
    res.json(await store.updateMany(filterBy(req.body.filter), article(req.body.changes, true)))
  })
  routes.delete('/articles/bulk', async (req, res) => {
    object(req.body, ['filter'])
    res.json(await store.deleteMany(filterBy(req.body.filter)))
  })
  const one = (res, result) => (result.matchedCount ?? result.deletedCount) ? res.json(result) : missing(res)
  routes.patch('/articles/:id', async (req, res) => one(res, await store.updateOne(id(req.params.id), article(req.body, true))))
  routes.put('/articles/:id', async (req, res) => one(res, await store.replaceOne(id(req.params.id), article(req.body))))
  routes.delete('/articles/:id', async (req, res) => one(res, await store.deleteOne(id(req.params.id))))
  return routes
}

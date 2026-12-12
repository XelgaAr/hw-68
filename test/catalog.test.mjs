import assert from 'node:assert/strict'
import { once } from 'node:events'
import { after, before, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { temporary } from '../scripts/temporary.mjs'
import { contributors, observations } from '../src/seed-data.mjs'
import { createApp } from '../src/server.mjs'

let app, store, server, base, cookie
const api = '/api/articles'
const account = { email: 'editor@example.org', password: 'Observatory-test-2026' }
const session = response => response.headers.get('set-cookie').split(';')[0]

async function request(method, path, status, body, token = cookie) {
  const response = await fetch(base + path, {
    method, redirect: 'manual',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', Cookie: token || '' },
    body: JSON.stringify(body)
  })
  assert.equal(response.status, status, method + ' ' + path + ' → ' + response.status)
  return response
}

const get = async path => (await request('GET', path, 200)).json()
const html = async path => (await request('GET', path, 200)).text()

async function lines(path) {
  const response = await request('GET', path, 200)
  assert.match(response.headers.get('content-type'), /^application\/x-ndjson/)
  const text = await response.text()
  assert.ok(text.endsWith('\n'))
  return text.trimEnd().split('\n').map(line => JSON.parse(line))
}

before(async () => {
  store = await temporary(false)
  app = createApp(store)
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = 'http://127.0.0.1:' + server.address().port
  assert.deepEqual(await store.seed(contributors, observations), { users: 3, articles: 3 })
  cookie = session(await request('POST', '/register', 201, account))
})

after(async () => {
  if (server) await new Promise(done => server.close(done))
  app?.closeAuth()
  await store?.close()
})

test('Сервер проверяет соединение, повторный seed сохраняет изменения', async () => {
  const health = await get('/health')
  assert.equal(health.status, 'ok')
  assert.equal(health.database, 'connected')
  const { _id, summary } = observations[0]
  await store.updateOne(_id, { summary: 'Правка редакции' })
  assert.deepEqual(await store.seed(contributors, observations), { users: 0, articles: 0 })
  assert.match(await html('/articles/1'), /Правка редакции/)
  await store.updateOne(_id, { summary })
})

test('Passport выдаёт HttpOnly cookie, проверяет пароль и завершает сессию', async () => {
  const reader = { ...account, email: 'Reader@example.org' }
  const signup = await request('POST', '/register', 201, reader, '')
  assert.match(signup.headers.get('set-cookie'), /HttpOnly/i)
  const token = session(signup)
  const profile = await (await request('GET', '/protected', 200, undefined, token)).json()
  assert.equal(profile.user.email, 'reader@example.org')
  assert.ok(!('password' in profile.user))
  await request('POST', '/register', 409, reader, '')
  await request('POST', '/logout', 204, {}, token)
  await request('GET', '/protected', 401, undefined, token)
  await request('POST', api, 401, { title: 'Гость', content: 'Текст' }, token)
  await request('POST', '/login', 401, { ...reader, password: 'Another-password' }, '')
  const login = await request('POST', '/login', 200, reader, '')
  assert.notEqual(session(login), token)
  await request('GET', '/protected', 200, undefined, session(login))
})

test('Статья связана с автором, поиск не зависит от регистра и обрабатывает спецсимволы буквально', async () => {
  assert.match(await html('/articles/1'), /София Левина/)
  assert.match(await html('/users/1'), /Два цвета Луны/)
  const people = (await get('/api/users')).data
  assert.equal(people.length, 3)
  assert.deepEqual(await lines('/api/users/stream'), people)
  const search = await get(api + '?q=луНЫ&authorId=1&fields=title')
  assert.deepEqual(search.data, [{ title: observations[0].title }])
  assert.deepEqual((await get(api + '?q=.*')).data, [])
})

test('Одиночный CRUD виден в HTML, PATCH сохраняет соседние поля, PUT заменяет документ', async () => {
  const article = { title: 'Свет <звезды>', content: 'Наблюдение', authorId: 2 }
  const response = await request('POST', api, 201, article)
  const { insertedId } = await response.json()
  const path = api + '/' + insertedId
  assert.equal(response.headers.get('location'), path)
  assert.match(await html('/articles/' + insertedId), /Свет &lt;звезды&gt;/)
  await Promise.all([request('PATCH', path, 200, { topic: 'Оптика' }), request('PATCH', path, 200, { summary: 'Вечер' })])
  assert.deepEqual(await get(path), { ...article, _id: insertedId, topic: 'Оптика', summary: 'Вечер' })
  const replacement = { title: 'Новая версия', content: 'Обновление' }
  await request('PUT', path, 200, replacement)
  assert.deepEqual(await get(path), { ...replacement, _id: insertedId })
  assert.deepEqual(await (await request('DELETE', path, 200)).json(), { deletedCount: 1 })
  await request('GET', path, 404)
})

test('Массовые операции и NDJSON проходят границу порции из 64 статей', async () => {
  const batch = Array.from({ length: 70 }, (_, index) => ({ title: 'Запись ' + index, content: 'Поток', authorId: 1 }))
  const bulk = api + '/bulk'
  const { insertedIds, insertedCount } = await (await request('POST', bulk, 201, batch)).json()
  assert.equal(insertedCount, 70)
  const filter = { ids: insertedIds }
  const changed = await request('PATCH', bulk, 200, { filter, changes: { topic: 'Поток' } })
  assert.deepEqual(await changed.json(), { matchedCount: 70, modifiedCount: 70 })
  const rows = await lines(api + '/stream?topic=Поток&fields=title')
  assert.deepEqual(rows, batch.map(({ title }) => ({ title })))
  const page = await get(api + '?topic=Поток&skip=65&limit=2&exclude=content')
  assert.deepEqual(page.data.map(row => row.title), ['Запись 65', 'Запись 66'])
  assert.ok(page.data.every(row => !('content' in row)))
  const removed = await request('DELETE', bulk, 200, { filter })
  assert.deepEqual(await removed.json(), { deletedCount: 70 })
  assert.equal(await html(api + '/stream?topic=Поток'), '')
})

test('Агрегация учитывает повторного автора, текст без автора и символы Unicode', async () => {
  const topic = 'Длина текста'
  const { insertedIds } = await store.insertMany([
    { topic, title: 'А', content: '🚀М', authorId: 1 },
    { topic, title: 'Б', content: 'Луна', authorId: 1 },
    { topic, title: 'В', content: 'Марс' }
  ])
  const { data } = await get('/api/stats/topics')
  assert.deepEqual(data[0], { topic, count: 3, authors: 1, characters: 10, avgLength: 3.3 })
  await store.deleteMany({ _id: { $in: insertedIds } })
})

test('При конфликте второго _id транзакция откатывает и первую вставку', async () => {
  const duplicate = await store.article(observations[0]._id)
  const first = { title: 'Транзакция', content: 'Откат', topic: 'Откат' }
  await assert.rejects(store.insertMany([first, duplicate]), { code: 11000 })
  assert.deepEqual(await store.list({ topic: first.topic }), [])
})

test('Ошибки документа, автора, фильтра и проекции возвращают 400', async () => {
  const doc = { title: 'Тест', content: 'Текст' }
  await request('POST', api, 400, { ...doc, date: '2025-02-29' })
  await request('POST', api, 400, { ...doc, authorId: 404 })
  await request('PATCH', api + '/bulk', 400, { filter: { ids: [] }, changes: doc })
  await request('DELETE', api + '/bulk', 400, {})
  await request('GET', api + '?fields=title&exclude=topic', 400)
  await request('GET', api + '/stream?limit=10', 400)
  await request('GET', api + '/wrong-id', 400)
})

test('При отмене HTTP-запроса сервер закрывает незавершённый курсор', { timeout: 5000 }, async context => {
  const cursor = store.stream({}, {}, 1)
  const closed = Promise.withResolvers()
  let sent = 0
  context.mock.method(store, 'stream', () => ({
    async *[Symbol.asyncIterator]() {
      for await (const row of cursor) {
        sent++
        yield row
        await delay(100)
      }
    },
    async close() {
      await cursor.close()
      closed.resolve()
    }
  }))
  const response = await fetch(base + api + '/stream')
  const reader = response.body.getReader()
  assert.equal((await reader.read()).done, false)
  await reader.cancel()
  await closed.promise
  assert.ok(sent < observations.length)
})

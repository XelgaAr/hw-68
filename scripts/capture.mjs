import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { createApp } from '../src/server.mjs'
import { runScenario } from '../src/public/scenario.mjs'
import { temporary } from './temporary.mjs'

const store = await temporary()
const app = createApp(store)
const server = app.listen(0, '127.0.0.1')
try {
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  const signup = await fetch(base + '/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'editor@example.org', password: randomUUID() })
  })
  if (signup.status !== 201) throw new Error('Не удалось создать временную сессию')
  const cookie = signup.headers.get('set-cookie').split(';')[0]
  const steps = await runScenario((path, options) => fetch(base + path, { ...options, headers: { ...options.headers, cookie } }))
  const save = (name, data) => writeFile(new URL(name, import.meta.url), JSON.stringify(data, null, 2).replaceAll('\n', '\r\n') + '\r\n')
  await save('operations.json', steps)
  await save('stats.json', await store.stats())
  console.log('Записано операций', steps.length)
} finally {
  await new Promise(done => server.close(done))
  app.closeAuth()
  await store.close()
}

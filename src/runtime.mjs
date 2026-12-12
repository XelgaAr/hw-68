import { once } from 'node:events'
import { connect } from './db.mjs'
import { createApp } from './server.mjs'

export function configuredStore() {
  const { MONGODB_URI, MONGODB_DB = 'zenit' } = process.env
  if (!MONGODB_URI) throw new Error('Укажите MONGODB_URI в .env или выполните npm run demo')
  return connect(MONGODB_URI, MONGODB_DB)
}

export async function serve(store, authPath = process.env.AUTH_DB || './data/auth.sqlite') {
  let app
  try {
    app = createApp(store, authPath)
    const server = app.listen(Number(process.env.PORT ?? 3000), '0.0.0.0')
    await once(server, 'listening')
    console.log('Зенит · http://localhost:' + server.address().port + '/')
    let closing = false
    const stop = () => {
      if (closing) return
      closing = true
      server.close(async () => {
        app.closeAuth()
        await store.close()
      })
    }
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  } catch (error) {
    app?.closeAuth()
    await store.close()
    throw error
  }
}

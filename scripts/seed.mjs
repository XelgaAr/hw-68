import { configuredStore } from '../src/runtime.mjs'
import { contributors, observations } from '../src/seed-data.mjs'

const store = await configuredStore()
try { console.log('Добавлено', await store.seed(contributors, observations)) }
finally { await store.close() }

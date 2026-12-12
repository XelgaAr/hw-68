import { resolve } from 'node:path'
import { MongoMemoryReplSet } from 'mongodb-memory-server-core'
import { connect } from '../src/db.mjs'
import { contributors, observations } from '../src/seed-data.mjs'

export async function temporary(seed = true) {
  const database = await MongoMemoryReplSet.create({
    binary: {
      version: process.env.MONGOMS_VERSION ?? '7.0.48',
      downloadDir: process.env.MONGOMS_DOWNLOAD_DIR ?? resolve(import.meta.dirname, '../.cache/mongodb')
    },
    replSet: {
      count: 1, storageEngine: 'wiredTiger', spawn: { detached: true, windowsHide: true },
      args: process.platform === 'win32' ? [] : ['--nounixsocket']
    }
  })
  let store
  try {
    store = await connect(database.getUri(), 'zenit_demo')
    if (seed) await store.seed(contributors, observations)
    return { ...store, async close() {
      try { await store.close() } finally { await database.stop() }
    } }
  } catch (error) {
    await store?.close()
    await database.stop()
    throw error
  }
}

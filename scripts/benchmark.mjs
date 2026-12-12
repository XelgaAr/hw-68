import { performance } from 'node:perf_hooks'
import { temporary } from './temporary.mjs'

const count = Number(process.argv[2] ?? 6000)
if (!Number.isSafeInteger(count) || count < 100 || count > 30000)
  throw new Error('Укажите от 100 до 30000 документов, например npm run benchmark -- 6000')
const store = await temporary(false)
const heap = () => {
  global.gc()
  return process.memoryUsage().heapUsed
}
const round = value => Math.round(value * 10) / 10

async function measure(buffer) {
  const before = heap()
  const start = performance.now()
  const source = buffer ? await store.list({}, {}, 0, count) : store.stream()
  let first, rows = 0, characters = 0
  try {
    for await (const doc of source) {
      first ??= performance.now()
      rows++
      characters += doc.content.length
    }
    const elapsed = performance.now() - start
    const used = heap() - before
    if (rows !== count || characters !== count * 4096 || buffer && source.length !== rows)
      throw new Error('Проверка содержимого выборки не прошла')
    return { mode: buffer ? 'array' : 'cursor', rows, characters,
      firstMs: round(first - start), totalMs: round(elapsed), retainedMiB: round(used / 1048576) }
  } finally { if (!buffer) await source.close() }
}

try {
  const chunk = 'a'.repeat(4096)
  for (let offset = 0; offset < count; offset += 500) {
    const docs = Array.from({ length: Math.min(500, count - offset) }, (_, index) => ({
      title: 'Наблюдение ' + (offset + index), content: chunk, topic: 'Замеры'
    }))
    await store.insertMany(docs)
  }
  await store.list({}, {}, 0, 1)
  console.table([await measure(true), await measure(false)])
} finally { await store.close() }

export async function runScenario(send, report) {
  const base = '/api/articles'
  const pending = new Set()
  const steps = []
  async function request(name, label, method, path, body) {
    const response = await send(path, {
      method, headers: { Accept: 'application/json', ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body)
    })
    const result = await response.json()
    if (!response.ok) throw new Error(name + ' · ' + response.status + ' · ' + result.error)
    const row = { name, label, method, path, body, status: response.status, result }
    if (result.insertedId) pending.add(result.insertedId)
    for (const id of result.insertedIds ?? []) pending.add(id)
    steps.push(row)
    report?.(row, steps.length)
    return result
  }
  try {
    const { insertedId: id } = await request('insertOne', 'Создать статью', 'POST', base,
      { title: 'Лунный терминатор', content: 'Свет у кромки кратера.', topic: 'Наблюдения' })
    const { insertedIds: ids } = await request('insertMany', 'Добавить две записи', 'POST', base + '/bulk', [
      { title: 'Юпитер на рассвете', content: 'На диске видны две полосы.' },
      { title: 'Сатурн вечером', content: 'Кольца видны с ребра.' }
    ])
    await request('updateOne', 'Изменить описание', 'PATCH', base + '/' + id, { summary: 'Длинные тени.' })
    await request('updateMany', 'Назначить рубрику', 'PATCH', base + '/bulk', { filter: { ids }, changes: { topic: 'Планеты' } })
    await request('find', 'Выбрать два поля', 'GET', base + '?ids=' + ids.join(',') + '&fields=title,topic')
    await request('replaceOne', 'Заменить статью', 'PUT', base + '/' + id,
      { title: 'Луна во вторник', content: 'Изменился угол освещения.' })
    await request('deleteOne', 'Удалить статью', 'DELETE', base + '/' + id)
    pending.delete(id)
    await request('deleteMany', 'Удалить пару записей', 'DELETE', base + '/bulk', { filter: { ids } })
    pending.clear()
    return steps
  } finally {
    if (pending.size) {
      const cleanup = await send(base + '/bulk', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filter: { ids: [...pending] } })
      })
      if (!cleanup.ok) throw new Error('Проверьте временные записи ' + [...pending].join(', '))
    }
  }
}

export const demo = document.documentElement.hasAttribute('data-static')
export const pageSize = 12
let sample

export async function request(url, method = 'GET', body) {
  const headers = { Accept: 'application/json' }
  if (body) headers['Content-Type'] = 'application/json'
  const response = await fetch(url, { method, headers, body: JSON.stringify(body) })
  if (response.status === 204) return
  if (response.status === 401 && url === '/protected') return {}
  const data = await response.json()
  if (!response.ok)
    throw new Error(response.status === 401 ? 'Сессия завершена. Войдите ещё раз.' : data.error || 'Ошибка сервера')
  return data
}

export async function loadSession() {
  if (demo) {
    const { articles, users } = await request('./sample.json')
    sample = articles
    return { users }
  }
  const [{ data }, { user }] = await Promise.all([request('/api/users'), request('/protected')])
  return { users: data, user }
}

export async function articles({ q, authorId, skip }) {
  const limit = pageSize + 1
  if (demo)
    return sample.filter(item => (!authorId || item.authorId === +authorId) &&
      item.title.toLowerCase().includes(q.toLowerCase())).slice(skip, skip + limit)
  const params = new URLSearchParams({ skip, limit })
  if (authorId) params.set('authorId', authorId)
  if (q) params.set('q', q)
  return (await request('/api/articles?' + params)).data
}

export async function save(article, changes) {
  const id = article._id
  const saved = { ...article, ...changes }
  if (demo) {
    if (id) sample = sample.map(item => item._id === id ? saved : item)
    else {
      saved._id = crypto.randomUUID()
      sample.unshift(saved)
    }
  } else if (id) await request('/api/articles/' + id, 'PATCH', changes)
  else saved._id = (await request('/api/articles', 'POST', changes)).insertedId
  return saved
}

export async function remove(id) {
  if (demo) sample = sample.filter(item => item._id !== id)
  else await request('/api/articles/' + id, 'DELETE')
}

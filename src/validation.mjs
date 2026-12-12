export const invalid = message => Object.assign(new Error(message), { status: 400 })
const lengths = { title: 180, content: 20000, topic: 100, summary: 500, date: 10 }
const fields = [...Object.keys(lengths), 'authorId']
const readable = ['_id', ...fields, 'image', 'alt', 'credit', 'source']

export function object(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key)))
    throw invalid('Проверьте тип объекта и допустимые поля')
}

export function id(value) {
  if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value))
    throw invalid('ID статьи должен содержать 24 шестнадцатеричных символа')
  return value
}

const author = value => {
  if (!Number.isSafeInteger(value) || value < 1)
    throw invalid('Нужен числовой ID автора')
  return value
}

export function article(body, partial = false) {
  object(body, fields)
  const data = {}
  for (const [name, value] of Object.entries(body)) {
    if (name === 'authorId') {
      data.authorId = value === null ? null : author(value)
      continue
    }
    if (typeof value !== 'string' || value.trim().length > lengths[name])
      throw invalid('Проверьте значение поля ' + name)
    data[name] = value.trim()
  }
  if (!Object.keys(data).length || ['title', 'content'].some(key => (!partial || key in data) && !data[key]))
    throw invalid(partial ? 'Передайте изменения. Заголовок и текст должны быть заполнены.' : 'Заполните заголовок и текст.')
  if (data.date && (!/^\d{4}-\d\d-\d\d$/.test(data.date) || !Number.isFinite(Date.parse(data.date)) ||
      !new Date(data.date).toISOString().startsWith(data.date)))
    throw invalid('Укажите существующую дату в формате ГГГГ-ММ-ДД')
  return data
}

export function filterBy(input) {
  object(input, ['ids', 'topic', 'authorId'])
  const filter = {}
  if ('ids' in input) {
    if (!Array.isArray(input.ids) || !input.ids.length || input.ids.length > 100)
      throw invalid('Укажите от 1 до 100 идентификаторов')
    filter._id = { $in: input.ids.map(id) }
  }
  if ('topic' in input) {
    if (typeof input.topic !== 'string' || !input.topic.trim() || input.topic.length > 100)
      throw invalid('Проверьте рубрику')
    filter.topic = input.topic.trim()
  }
  if ('authorId' in input) filter.authorId = author(input.authorId)
  return filter
}

export function queryOptions(query, stream = false) {
  object(query, ['authorId', 'topic', 'ids', 'q', 'fields', 'exclude', ...(stream ? [] : ['skip', 'limit'])])
  if (Object.values(query).some(value => typeof value !== 'string'))
    throw invalid('Передайте каждый параметр один раз')
  const { ids, topic, authorId, q, fields, exclude, limit = '20', skip = '0' } = query
  if (!/^\d+$/.test(limit) || +limit < 1 || +limit > 100 || !/^\d+$/.test(skip) || +skip > 100000 ||
      (authorId !== undefined && !/^\d+$/.test(authorId)))
    throw invalid('Проверьте параметры authorId, limit (1–100) и skip (0–100000)')
  const filter = filterBy({
    ...(ids !== undefined && { ids: ids.split(',') }),
    ...(topic !== undefined && { topic }),
    ...(authorId !== undefined && { authorId: +authorId })
  })
  if (q?.length > 100) throw invalid('Поисковая строка длиннее 100 символов')
  if (q?.trim()) filter.title = new RegExp(RegExp.escape(q.trim()), 'i')
  if (fields !== undefined && exclude !== undefined)
    throw invalid('Выберите один режим проекции')
  const selection = fields ?? exclude
  const projection = {}
  if (selection !== undefined) {
    const names = selection.split(',')
    if (names.some(name => !readable.includes(name)))
      throw invalid('Неизвестное поле в проекции')
    for (const name of names) projection[name] = fields ? 1 : 0
    if (fields && !names.includes('_id')) projection._id = 0
  }
  return { filter, projection, limit: +limit, skip: +skip }
}

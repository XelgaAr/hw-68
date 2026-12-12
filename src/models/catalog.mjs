import { Schema } from 'mongoose'

const options = { strict: 'throw', strictQuery: 'throw', versionKey: false }
const text = (maxlength, required = false) => ({ type: String, trim: true, cast: false, maxlength, required })
const authorId = { type: Number, min: 1, validate: value => value == null || Number.isSafeInteger(value) }

const user = new Schema({
  _id: { ...authorId, required: true },
  name: text(100, true),
  email: { ...text(254), lowercase: true, match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
  role: text(160),
  bio: text(2000)
}, options)

const article = new Schema({
  title: text(180, true),
  content: text(20000, true),
  summary: text(500),
  topic: text(100),
  authorId: { ...authorId, ref: 'User' },
  date: {
    ...text(10),
    validate: value => !value || /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value)
  },
  image: { ...text(80), match: /^[a-z0-9-]+$/ },
  alt: text(500),
  credit: text(500),
  source: { ...text(2048), match: /^https:\/\// }
}, options)

article.index({ date: -1, _id: 1 })
article.index({ topic: 1, _id: 1 })
article.index({ authorId: 1, _id: 1 })

export function models(connection) {
  return {
    User: connection.model('User', user, 'users'),
    Article: connection.model('Article', article, 'articles')
  }
}

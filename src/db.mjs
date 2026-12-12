import mongoose from 'mongoose'
import { models } from './models/catalog.mjs'

const byTopic = [
  { $group: {
    _id: {
      topic: { $cond: [{ $eq: [{ $ifNull: ['$topic', ''] }, ''] }, 'Без рубрики', '$topic'] },
      author: { $ifNull: ['$authorId', null] }
    },
    count: { $sum: 1 },
    characters: { $sum: { $strLenCP: { $ifNull: ['$content', ''] } } }
  } },
  { $group: {
    _id: '$_id.topic',
    count: { $sum: '$count' },
    authors: { $sum: { $cond: [{ $ne: ['$_id.author', null] }, 1, 0] } },
    characters: { $sum: '$characters' }
  } },
  { $project: {
    _id: 0, topic: '$_id', count: 1, authors: 1, characters: 1,
    avgLength: { $round: [{ $divide: ['$characters', '$count'] }, 1] }
  } },
  { $sort: { count: -1, topic: 1 } }
]

async function updated(query) {
  const { matchedCount, modifiedCount } = await query
  return { matchedCount, modifiedCount }
}

export async function connect(uri, name) {
  const db = await mongoose.createConnection(uri, {
    dbName: name, serverSelectionTimeoutMS: 10000, bufferCommands: false
  }).asPromise()
  const { User, Article } = models(db)
  const find = (filter, projection, sort = { _id: 1 }) => Article.find(filter, projection).sort(sort).lean()

  try {
    await Promise.all([User.init(), Article.init()])
  } catch (error) {
    await db.close()
    throw error
  }

  async function validateAuthors(docs, session) {
    const ids = [...new Set(docs.map(doc => doc.authorId).filter(value => value != null))]
    if (ids.length && await User.countDocuments({ _id: { $in: ids } }).session(session) !== ids.length)
      throw Object.assign(new Error('Укажите ID существующего автора'), { status: 400 })
  }

  return {
    close: () => db.close(),
    async ping() {
      await User.exists({}).maxTimeMS(3000)
      return true
    },
    seed(people, posts) {
      return db.transaction(async session => {
        const add = async (Model, rows) => {
          if (!rows.length) return 0
          const docs = await Promise.all(rows.map(row => Model.validate({ ...row })))
          const result = await Model.bulkWrite(docs.map(({ _id, ...data }) => ({
            updateOne: { filter: { _id }, update: { $setOnInsert: data }, upsert: true }
          })), { session })
          return result.upsertedCount
        }
        const count = await add(User, people)
        await validateAuthors(posts, session)
        return { users: count, articles: await add(Article, posts) }
      })
    },
    users: () => User.find().sort({ _id: 1 }).lean().exec(),
    user: key => User.findById(key).lean().exec(),
    article: key => Article.findById(key).lean().exec(),
    list: (filter = {}, projection = {}, skip = 0, limit = 20, sort) => find(filter, projection, sort).skip(skip).limit(limit).exec(),
    stream: (filter = {}, projection = {}, batchSize = 64) => find(filter, projection).batchSize(batchSize).cursor(),
    authorsStream: (batchSize = 64) => User.find().sort({ _id: 1 }).lean().batchSize(batchSize).cursor(),
    stats: () => Article.aggregate(byTopic).exec(),
    async insertOne(doc) {
      await validateAuthors([doc])
      const { _id } = await Article.insertOne(doc)
      return { insertedId: _id }
    },
    insertMany(docs) {
      return db.transaction(async session => {
        await validateAuthors(docs, session)
        const records = await Article.insertMany(docs, { session })
        return { insertedIds: records.map(doc => doc._id), insertedCount: records.length }
      })
    },
    async updateOne(key, changes) {
      await validateAuthors([changes])
      return updated(Article.updateOne({ _id: key }, { $set: changes }, { runValidators: true }))
    },
    updateMany(filter, changes) {
      return db.transaction(async session => {
        await validateAuthors([changes], session)
        return updated(Article.updateMany(filter, { $set: changes }, { session, runValidators: true }))
      })
    },
    async replaceOne(key, doc) {
      await validateAuthors([doc])
      return updated(Article.replaceOne({ _id: key }, doc, { runValidators: true }))
    },
    async deleteOne(key) {
      const { deletedCount } = await Article.deleteOne({ _id: key })
      return { deletedCount }
    },
    deleteMany(filter) {
      return db.transaction(async session => {
        const { deletedCount } = await Article.deleteMany(filter, { session })
        return { deletedCount }
      })
    }
  }
}

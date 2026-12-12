import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import session from 'express-session'
import { Passport } from 'passport'
import { Strategy } from 'passport-local'

const derive = promisify(scrypt)
const week = 7 * 86400000
const json = req => req.is('application/json') || req.get('accept')?.includes('application/json')
const clean = value => typeof value === 'string' ? value.trim() : ''
const nextPath = value => ['/studio/', '/workbench/'].includes(value) ? value : '/protected'

export function setupAuth(app, path) {
  if (path !== ':memory:')
    mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;' +
    'CREATE TABLE IF NOT EXISTS readers(id INTEGER PRIMARY KEY, name TEXT, email TEXT UNIQUE, salt TEXT, hash BLOB);' +
    'CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, value TEXT, expires INTEGER);' +
    'CREATE TABLE IF NOT EXISTS secrets(id INTEGER PRIMARY KEY, value TEXT)')
  db.prepare('INSERT OR IGNORE INTO secrets VALUES(1,?)').run(randomBytes(32).toString('hex'))
  class Sessions extends session.Store {
    get(id, done) {
      const row = db.prepare('SELECT value FROM sessions WHERE id=? AND expires>?').get(id, Date.now())
      done(null, row && JSON.parse(row.value))
    }
    set(id, value, done) {
      db.prepare('INSERT OR REPLACE INTO sessions VALUES(?,?,?)').run(id, JSON.stringify(value), Date.now() + week)
      done?.()
    }
    destroy(id, done) {
      db.prepare('DELETE FROM sessions WHERE id=?').run(id)
      done?.()
    }
  }
  const sweep = setInterval(() => db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now()), 3600000)
  sweep.unref()
  const cookieName = 'zenit.68'
  const passport = new Passport()
  const reader = id => db.prepare('SELECT id,name,email FROM readers WHERE id=?').get(id)
  passport.serializeUser((user, done) => done(null, user.id))
  passport.deserializeUser((id, done) => done(null, reader(id) ?? false))
  passport.use(new Strategy({ usernameField: 'email' }, async (email, password, done) => {
    try {
      const row = db.prepare('SELECT * FROM readers WHERE email=?').get(email)
      const hash = await derive(password, row?.salt ?? 'unknown', 64)
      done(null, row && timingSafeEqual(hash, row.hash) ? reader(row.id) : false)
    } catch (error) { done(error) }
  }))
  if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1)
  app.use(session({
    name: cookieName, store: new Sessions(), saveUninitialized: false, resave: false,
    secret: process.env.SESSION_SECRET || db.prepare('SELECT value FROM secrets').get().value,
    cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: week }
  }), passport.initialize(), passport.session())
  app.use((req, res, next) => {
    res.locals.currentUser = req.user
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('sec-fetch-site') === 'cross-site')
      return res.status(403).json({ error: 'Запрос отклонён' })
    next()
  })
  for (const mode of ['login', 'register']) {
    const register = mode === 'register'
    const title = register ? 'Регистрация' : 'Вход в журнал'
    app.get('/' + mode, (req, res) => {
      const target = nextPath(req.query.next)
      if (req.user) return res.redirect(303, target)
      res.render('account.ejs', { title, mode, target, section: 'account', error: '', email: '', name: '' })
    })
    app.post('/' + mode, async (req, res, next) => {
      const name = clean(req.body?.name)
      const email = clean(req.body?.email).toLowerCase()
      const password = req.body?.password
      const target = nextPath(req.body?.next)
      const fail = (status, error) => json(req)
        ? res.status(status).json({ error })
        : res.status(status).render('account.ejs', { title, mode, target, section: 'account', error, email, name })
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || name.length > 80 ||
          typeof password !== 'string' || password.length < 12 || password.length > 128)
        return fail(400, 'Проверьте email, имя и длину пароля (12–128 символов).')
      const enter = user => req.logIn(user, error => {
        if (error) return next(error)
        if (json(req)) return res.status(register ? 201 : 200).json({ user })
        res.redirect(303, target)
      })
      if (!register) {
        req.body.email = email
        return passport.authenticate('local', (error, user) => {
          if (error) return next(error)
          return user ? enter(user) : fail(401, 'Проверьте email и пароль.')
        })(req, res, next)
      }
      const salt = randomBytes(24).toString('hex')
      const hash = await derive(password, salt, 64)
      const result = db.prepare('INSERT OR IGNORE INTO readers(name,email,salt,hash) VALUES(?,?,?,?)')
        .run(name || email.split('@')[0], email, salt, hash)
      return result.changes ? enter(reader(result.lastInsertRowid)) : fail(409, 'Этот email уже зарегистрирован.')
    })
  }
  app.get('/protected', (req, res) => {
    if (!req.user) return json(req) ? res.status(401).json({ error: 'Войдите в журнал' }) : res.redirect(303, '/login')
    if (json(req)) return res.json({ user: req.user })
    res.render('account.ejs', { title: 'Личный кабинет', mode: 'account', section: 'account' })
  })
  app.post('/logout', (req, res, next) => req.logout(error => {
    if (error) return next(error)
    req.session.destroy(error => {
      if (error) return next(error)
      res.clearCookie(cookieName)
      return json(req) ? res.sendStatus(204) : res.redirect(303, '/login')
    })
  }))
  return () => {
    clearInterval(sweep)
    db.close()
  }
}

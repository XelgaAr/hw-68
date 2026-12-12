import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { articles, demo, loadSession, pageSize, remove, request, save } from './catalog.js'
import './studio.css'

if (!demo) document.querySelector('#account').href = '/protected'
const empty = { q: '', authorId: '', skip: 0 }
const dates = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeZone: 'UTC' })

function Photo({ article }) {
  return ['moon', 'dunes', 'rings'].includes(article.image)
    ? <img src={'../assets/media/' + article.image + '.webp'} alt={article.alt || ''} />
    : null
}

function ArticleDialog({ mode, article, users, busy, error, onCancel, onSave, onRemove }) {
  const dialog = useRef(null)
  const deleting = mode === 'delete'
  useEffect(() => {
    dialog.current.showModal()
  }, [])

  function submit(event) {
    event.preventDefault()
    if (deleting) return onRemove()
    const changes = {}
    for (const [key, value] of new FormData(event.currentTarget)) {
      const next = key === 'authorId' ? (value ? +value : null) : value.trim()
      if (next !== (article[key] ?? (key === 'authorId' ? null : '')))
        changes[key] = next
    }
    onSave(changes)
  }

  return <dialog ref={dialog} className={deleting ? 'confirm' : ''} aria-labelledby="dialog-title"
    onCancel={event => { event.preventDefault(); if (!busy) onCancel() }}>
    <form onSubmit={submit}>
      <h2 id="dialog-title">{deleting ? 'Удалить статью?' : article._id ? 'Изменение статьи' : 'Новая статья'}</h2>
      {deleting ? <p>«{article.title}» исчезнет из каталога.</p> : <>
        <label>Заголовок<input name="title" defaultValue={article.title} required maxLength={180} pattern=".*\S.*" /></label>
        <div className="fields">
          <label>Автор<select name="authorId" defaultValue={article.authorId ?? ''}>
            <option value="">Без автора</option>
            {users.map(user => <option key={user._id} value={user._id}>{user.name}</option>)}
          </select></label>
          <label>Рубрика<input name="topic" defaultValue={article.topic} maxLength={100} /></label>
          <label>Дата<input type="date" name="date" defaultValue={article.date} /></label>
        </div>
        <label>Аннотация<textarea rows={2} name="summary" defaultValue={article.summary} maxLength={500} /></label>
        <label>Текст статьи<textarea name="content" rows={7} defaultValue={article.content} required maxLength={20000} /></label>
      </>}
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button disabled={busy} type="button" onClick={onCancel}>Отмена</button>
        <button disabled={busy} type="submit" className={deleting ? 'danger' : 'primary'}>
          {deleting ? 'Удалить' : article._id ? 'Сохранить' : 'Создать статью'}
        </button>
      </div>
    </form>
  </dialog>
}

function App() {
  const [session, setSession] = useState(null)
  const [filter, setFilter] = useState(empty)
  const [rows, setRows] = useState([])
  const [active, setActive] = useState(null)
  const [mode, setMode] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const search = useRef(null)
  const reader = useRef(null)
  const editing = demo || session?.user

  async function perform(action) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
    } catch (err) {
      setError(err instanceof TypeError ? 'Нет связи с сервером. Попробуйте ещё раз.' : err.message)
    } finally {
      setBusy(false)
    }
  }

  async function browse(next, focus) {
    const data = await articles(next)
    setFilter(next)
    search.current.value = next.q
    setRows(data)
    setActive(focus ? data.find(item => item._id === focus._id) ?? focus : data[0])
  }

  function start() {
    perform(async () => {
      setSession(await loadSession())
      await browse(empty)
    })
  }
  useEffect(start, [])

  function open(action) {
    setError('')
    setNotice('')
    setMode(action)
  }

  function submit(changes) {
    const creating = mode === 'create'
    const article = creating ? {} : active
    if (!(changes.title ?? article.title) || !(changes.content ?? article.content)) {
      setError('Заполните заголовок и текст статьи.')
      return
    }
    if (!Object.keys(changes).length) return setMode('')
    perform(async () => {
      const saved = await save(article, changes)
      setMode('')
      setActive(saved)
      setNotice(creating ? 'Статья создана.' : 'Изменения сохранены.')
      await browse(creating ? empty : filter, saved)
      reader.current.scrollIntoView({ block: 'nearest' })
    })
  }

  function deleteArticle() {
    perform(async () => {
      await remove(active._id)
      setMode('')
      setActive(null)
      setNotice('Статья удалена.')
      const skip = rows.length === 1 ? Math.max(0, filter.skip - pageSize) : filter.skip
      await browse({ ...filter, skip })
    })
  }

  const authors = new Map(session?.users.map(user => [user._id, user.name]))
  const more = rows.length > pageSize
  return <div className="studio">
    <div className="studio-head">
      <h1>Редакция</h1>
      {session && <div className="actions">
        {demo ? <>
          <span>Демо · правки действуют до перезагрузки</span>
          <button disabled={busy} onClick={start}>Сбросить</button>
        </> : session.user ? <>
          <span>{session.user.name || session.user.email}</span>
          <button disabled={busy} onClick={() => perform(async () => {
            await request('/logout', 'POST', {})
            setSession({ users: session.users })
          })}>Выйти</button>
        </> : <>
          <a href="/register?next=/studio/">Регистрация</a>
          <a className="primary" href="/login?next=/studio/">Войти для правок</a>
        </>}
        {editing && <button disabled={busy} className="primary" onClick={() => open('create')}>Новая статья</button>}
      </div>}
    </div>
    {!mode && error && <div role="alert">{error} <button disabled={busy} onClick={start}>Загрузить заново</button></div>}
    <p className="notice" role="status">{notice || (busy && !mode ? 'Загружаем…' : '')}</p>
    <div className="workspace" aria-busy={busy}>
      <aside aria-label="Каталог статей">
        <form role="search" onSubmit={event => {
          event.preventDefault()
          perform(() => browse({ ...filter, q: search.current.value.trim(), skip: 0 }))
        }}>
          <div className="search-field">
            <input type="search" name="q" ref={search} aria-label="Заголовок статьи" placeholder="Поиск по заголовку" maxLength={100} />
            <button disabled={busy} type="submit">Найти</button>
          </div>
          <select aria-label="Фильтр по автору" value={filter.authorId} disabled={busy}
            onChange={event => {
              const authorId = event.target.value
              perform(() => browse({ q: search.current.value.trim(), authorId, skip: 0 }))
            }}>
            <option value="">Все авторы</option>
            {[...authors].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          {(filter.q || filter.authorId) && <button disabled={busy} type="button" className="text-btn"
            onClick={() => perform(() => browse(empty))}>Сбросить фильтры</button>}
        </form>
        <ul className="articles">
          {rows.slice(0, pageSize).map(article => <li key={article._id}>
            <button aria-pressed={active?._id === article._id} disabled={busy} onClick={() => {
              setActive(article)
              setNotice('')
              if (window.matchMedia('(max-width: 760px)').matches)
                reader.current.scrollIntoView()
            }}>
              <Photo article={article} />
              <span>{article.title}<small>{authors.get(article.authorId) || article.topic}</small></span>
            </button>
          </li>)}
        </ul>
        {!busy && !rows.length && !error && <p>{filter.q || filter.authorId ? 'Совпадений нет.' : 'Пока нет статей.'}</p>}
        {(filter.skip > 0 || more) && <div className="pagination">
          <button disabled={busy || !filter.skip} onClick={() => perform(() => browse({ ...filter, skip: filter.skip - pageSize }))}>Назад</button>
          <span>{filter.skip / pageSize + 1}</span>
          <button disabled={busy || !more} onClick={() => perform(() => browse({ ...filter, skip: filter.skip + pageSize }))}>Далее</button>
        </div>}
      </aside>
      <article className="reader" ref={reader}>
        {active && <>
          <div className="tools">
            <div className="meta">
              {active.topic && <span className="topic">{active.topic}</span>}
              {active.date && <time dateTime={active.date}>{dates.format(new Date(active.date))}</time>}
            </div>
            {editing && <div className="actions">
              <button disabled={busy} onClick={() => open('edit')}>Изменить</button>
              <button disabled={busy} className="text-btn remove" onClick={() => open('delete')}>Удалить</button>
            </div>}
          </div>
          <h2>{active.title}</h2>
          {authors.has(active.authorId) && <a className="byline" href={'../users/' + active.authorId + '/'}>{authors.get(active.authorId)}</a>}
          {active.summary && <p className="lead">{active.summary}</p>}
          <Photo article={active} />
          {active.image && <small>{active.credit}</small>}
          <p className="copy">{active.content}</p>
        </>}
      </article>
    </div>
    {mode && <ArticleDialog mode={mode} article={mode === 'create' ? {} : active}
      users={session.users} busy={busy} error={error} onCancel={() => open('')} onSave={submit} onRemove={deleteArticle} />}
  </div>
}

createRoot(document.getElementById('main')).render(<App />)

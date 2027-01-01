import { execFile } from 'node:child_process'
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chmod, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import { adminPage } from './relay-admin.mjs'
import { clips as sampleClips } from '../src/relay-timeline.mjs'

const execute = promisify(execFile)
const identifier = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
const mediaRoute = new RegExp(`^/api/local-relay/media/(${identifier})/(video|poster)$`)
const adminMediaRoute = new RegExp(`^/admin/media/(${identifier})/(video|poster)$`)
const tokenPattern = /^sun-[0-9a-f]{48}$/
const privateIpv4 = value => /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(value)
const localAddress = value => {
  const address = (value ?? '').replace(/^::ffff:/, '')
  return ['127.0.0.1', '::1'].includes(address) || privateIpv4(address)
}
const digest = text => createHash('sha256').update(text).digest()
const matches = (a, b) => timingSafeEqual(digest(a), digest(b))
const noStore = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' }
const samples = new Map(sampleClips.slice(1, -1).map((clip, index) => [
  `sample:${index + 1}`, { ...clip, id: `0000000${index + 1}-0000-4000-8000-000000000000` },
]))

function json(response, code, data) {
  response.writeHead(code, { ...noStore, 'Content-Type': 'application/json' }).end(JSON.stringify(data))
}

function adminPassword(directory, configured) {
  if (configured) return configured
  const path = join(directory, 'admin-password')
  try {
    writeFileSync(path, randomBytes(18).toString('base64url') + '\n', { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }
  return readFileSync(path, 'utf8').trim()
}

async function sendMedia(request, response, file, type) {
  let size
  try {
    size = (await stat(file)).size
  } catch (error) {
    if (error.code === 'ENOENT') return response.writeHead(404, noStore).end()
    throw error
  }
  const headers = { ...noStore, 'Content-Type': type, 'Accept-Ranges': 'bytes' }
  let start = 0
  let end = size - 1
  if (request.headers.range) {
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range)
    if (!range || (!range[1] && !range[2])) {
      return response.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` }).end()
    }
    start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
    if (range[1] && range[2]) end = Math.min(end, Number(range[2]))
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) {
      return response.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` }).end()
    }
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  }
  headers['Content-Length'] = String(end - start + 1)
  response.writeHead(request.headers.range ? 206 : 200, headers)
  if (request.method === 'HEAD') return response.end()
  const readable = createReadStream(file, { start, end })
  readable.on('error', error => response.destroy(error))
  response.on('close', () => readable.destroy())
  readable.pipe(response)
}

export function createLocalRelay({ directory, password, python }) {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const secret = adminPassword(directory, password)
  const csrf = randomBytes(24).toString('hex')
  const database = new DatabaseSync(join(directory, 'relay.sqlite'))
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS entries (
      id TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL, filename TEXT NOT NULL,
      position INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'queued',
      removed INTEGER NOT NULL DEFAULT 0, duration REAL, trackedFrames INTEGER, frames INTEGER,
      error TEXT, createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    UPDATE entries SET status = 'queued' WHERE status = 'processing';
  `)
  const columns = database.prepare('PRAGMA table_info(entries)').all()
  for (const column of ['displayName', 'city', 'slug', 'poem']) {
    if (!columns.some(info => info.name === column)) database.exec(`ALTER TABLE entries ADD COLUMN ${column} TEXT`)
  }
  database.exec('CREATE UNIQUE INDEX IF NOT EXISTS entries_slug ON entries (slug COLLATE NOCASE)')
  const seed = database.prepare(`INSERT OR IGNORE INTO entries (id, token, filename, position, status, duration)
    VALUES (?, ?, ?, ?, 'ready', ?)`)
  for (const [name, clip] of samples) {
    seed.run(clip.id, 'sun-' + randomBytes(24).toString('hex'), name, Number(name.slice(7)) - samples.size - 1, clip.duration)
  }

  const ordered = database.prepare('SELECT * FROM entries WHERE removed = 0 ORDER BY position, id')
  const adminEntries = database.prepare('SELECT * FROM entries ORDER BY position, id')
  const find = database.prepare('SELECT * FROM entries WHERE id = ?')
  const byToken = database.prepare('SELECT * FROM entries WHERE token = ? AND removed = 0')
  const executable = python || (existsSync('.venv/bin/python') ? resolve('.venv/bin/python') : 'python3')
  const work = resolve('scripts/render-local-sun.py')
  let working = false

  async function drain() {
    if (working) return
    working = true
    try {
      for (;;) {
        const job = database.prepare(`UPDATE entries SET status='processing' WHERE id=(
          SELECT id FROM entries WHERE status='queued' AND removed=0 ORDER BY position LIMIT 1
        ) RETURNING *`).get()
        if (!job) return
        const folder = join(directory, job.id)
        const temporary = join(folder, `.render-${randomBytes(8).toString('hex')}`)
        try {
          await mkdir(temporary, { mode: 0o700 })
          const { stdout } = await execute(executable, [work, join(folder, job.filename), temporary], {
            timeout: 180_000, maxBuffer: 256 * 1024, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
          })
          const { duration, trackedFrames, frames } = JSON.parse(stdout)
          if (!Number.isFinite(duration) || duration <= 0 || trackedFrames < 1) throw new Error('Invalid render')
          for (const name of ['sunshine.mp4', 'sunshine.jpg']) {
            await chmod(join(temporary, name), 0o600)
            await rename(join(temporary, name), join(folder, name))
          }
          database.prepare("UPDATE entries SET status='ready', duration=?, trackedFrames=?, frames=?, error=NULL WHERE id=?")
            .run(duration, trackedFrames, frames, job.id)
        } catch (error) {
          const message = error.code === 2
            ? 'Could not track the yellow prop. Try a bright yellow ball with clear movement.'
            : 'The local render failed. Check the recording and the OpenCV setup.'
          console.error('OpenCV preview render failed:', error.stderr?.trim().split('\n').at(-1) || error.code || error.message)
          database.prepare("UPDATE entries SET status='failed', error=? WHERE id=?").run(message, job.id)
        } finally {
          await rm(temporary, { recursive: true, force: true }).catch(() => {})
        }
      }
    } finally {
      working = false
    }
  }

  function schedule() {
    void drain().catch(error => console.error('Could not run the local render queue', error.message))
  }

  function accept(id, filename) {
    let caption = {}
    try {
      caption = JSON.parse(readFileSync(join(directory, id, 'submission.json'), 'utf8'))
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    database.prepare(`INSERT OR IGNORE INTO entries (id, token, filename, displayName, city, position)
      VALUES (?, ?, ?, ?, ?, (SELECT coalesce(max(position), 0) + 1 FROM entries))`)
      .run(id, 'sun-' + randomBytes(24).toString('hex'), filename, caption.displayName ?? null, caption.city ?? null)
    const entry = find.get(id)
    schedule()
    return { statusUrl: `/api/local-relay/status?hash=${entry.token}` }
  }

  async function acceptGenerated({ video, poster, displayName, city }) {
    const id = randomUUID()
    const token = 'sun-' + randomBytes(24).toString('hex')
    const folder = join(directory, id)
    await mkdir(folder, { mode: 0o700 })
    const storage = { flag: 'wx', mode: 0o600, flush: true }
    await Promise.all([
      writeFile(join(folder, 'sunshine.mp4'), video, storage),
      writeFile(join(folder, 'sunshine.jpg'), poster, storage),
      writeFile(join(folder, 'submission.json'), JSON.stringify({ id, displayName, city: city || null, filename: 'generated.mp4' }), storage),
    ])
    database.prepare(`INSERT INTO entries (id, token, filename, position, status, displayName, city)
      VALUES (?, ?, 'generated.mp4', (SELECT coalesce(max(position), 0) + 1 FROM entries), 'ready', ?, ?)`)
      .run(id, token, displayName, city || null)
    return { id, statusUrl: `/api/local-relay/status?hash=${token}` }
  }

  function adminAuthorized(request) {
    const header = request.headers.authorization || ''
    if (!header.startsWith('Basic ') || header.length > 1024) return false
    return matches(Buffer.from(header.slice(6), 'base64').toString('utf8'), `admin:${secret}`)
  }

  function requireAdmin(response) {
    return response.writeHead(401, { ...noStore, 'WWW-Authenticate': 'Basic realm="Sunshine admin", charset="UTF-8"' })
      .end('Sign in to manage the local sunshine relay.')
  }

  const move = database.prepare('UPDATE entries SET position = CASE id WHEN ? THEN ? WHEN ? THEN ? END WHERE id IN (?, ?)')
  async function handleAdmin(request, response) {
    if (!adminAuthorized(request)) return requireAdmin(response)
    if (request.method === 'GET') {
      response.writeHead(200, {
        ...noStore, 'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; media-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      }).end(adminPage(adminEntries.all().map(entry => ({
        ...entry, name: samples.get(entry.filename)?.familyName || entry.displayName || 'Guest family',
      })), csrf))
      return
    }
    if (request.method !== 'POST') return json(response, 405, { error: 'Method not allowed.' })
    let form = ''
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      form += chunk.toString('utf8')
      if (form.length > 2048) return json(response, 413, { error: 'Request too large.' })
    }
    const data = new URLSearchParams(form)
    if (!matches(data.get('csrf') ?? '', csrf)) return json(response, 403, { error: 'Refresh the admin page and try again.' })
    const entry = find.get(data.get('id') ?? '')
    if (!entry) return json(response, 404, { error: 'Entry not found.' })
    const action = data.get('action')
    if (action === 'remove' || action === 'restore') {
      database.prepare('UPDATE entries SET removed = ? WHERE id = ?').run(action === 'remove' ? 1 : 0, entry.id)
      if (action === 'restore') schedule()
    } else if (action === 'up' || action === 'down') {
      if (entry.removed) return json(response, 409, { error: 'Restore this clip before moving it.' })
      const list = ordered.all()
      const index = list.findIndex(item => item.id === entry.id)
      const neighbor = list[index + (action === 'up' ? -1 : 1)]
      if (neighbor) move.run(entry.id, neighbor.position, neighbor.id, entry.position, entry.id, neighbor.id)
    } else {
      return json(response, 400, { error: 'Unknown action.' })
    }
    response.writeHead(303, { ...noStore, Location: '/admin/' }).end()
  }

  const video = filename => filename === 'video' ? ['sunshine.mp4', 'video/mp4'] : ['sunshine.jpg', 'image/jpeg']

  function sendEntryMedia(request, response, entry, kind) {
    const [filename, type] = video(kind)
    const sample = samples.get(entry.filename)
    const file = sample ? resolve('public', kind === 'video' ? sample.src : sample.poster)
      : join(directory, entry.id, filename)
    return sendMedia(request, response, file, type)
  }

  async function handle(request, response, next) {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const path = url.pathname
    const looksLikeMedia = mediaRoute.exec(path)
    const looksLikeAdminMedia = adminMediaRoute.exec(path)
    const isStatus = path === '/api/local-relay/status'
    if (path !== '/admin' && path !== '/admin/' && path !== '/api/local-relay' && !looksLikeMedia && !looksLikeAdminMedia && !isStatus) return next()
    try {
      if (path === '/admin' || path === '/admin/') return await handleAdmin(request, response)
      if (request.method !== 'GET' && request.method !== 'HEAD') return json(response, 405, { error: 'Method not allowed.' })
      if (looksLikeAdminMedia) {
        if (!adminAuthorized(request)) return requireAdmin(response)
        const entry = find.get(looksLikeAdminMedia[1])
        if (entry?.status !== 'ready') return response.writeHead(404, noStore).end()
        return await sendEntryMedia(request, response, entry, looksLikeAdminMedia[2])
      }

      const token = url.searchParams.get('hash') ?? ''
      const invited = tokenPattern.test(token) ? byToken.get(token) : undefined
      if (isStatus) {
        if (!invited) return json(response, 404, { error: 'This test submission is unavailable.' })
        return json(response, 200, {
          status: invited.status, error: invited.error,
          ...(invited.status === 'ready' && { deliveryEmailUrl: `/preview-email-response/?hash=${token}` }),
        })
      }
      if (looksLikeMedia) {
        const entry = find.get(looksLikeMedia[1])
        const owner = adminAuthorized(request)
        if (!(owner || invited?.status === 'ready') || !entry || entry.removed || entry.status !== 'ready') {
          return response.writeHead(404, noStore).end()
        }
        return await sendEntryMedia(request, response, entry, looksLikeMedia[2])
      }
      const host = request.headers.host ? `http://${request.headers.host}` : url.origin
      const hostname = new URL(host).hostname
      const referrerOrigin = request.headers.referer ? new URL(request.headers.referer).origin : null
      const sameOrigin = request.headers.origin === host
        || referrerOrigin === host
        || (!request.headers.origin && request.headers['sec-fetch-site'] === 'same-origin')
      const localHost = ['localhost', '127.0.0.1', '::1'].includes(hostname)
        || hostname.endsWith('.local') || privateIpv4(hostname)
      const localWatch = url.searchParams.get('watch') === '1'
        && sameOrigin && localHost && localAddress(request.socket.remoteAddress)
      if (!localWatch && invited?.status !== 'ready') return json(response, 404, { error: 'This delivery link is unavailable.' })
      const ready = ordered.all().filter(entry => entry.status === 'ready')
      const mediaToken = localWatch ? ready[0]?.token : token
      const clips = ready.map(entry => {
        const sample = samples.get(entry.filename)
        if (sample) return sample
        const base = `/api/local-relay/media/${entry.id}`
        return {
          id: entry.id, duration: entry.duration, familyName: entry.displayName || 'Guest family', city: entry.city, poem: entry.poem, audioGain: 0.5,
          src: `${base}/video?hash=${mediaToken}`, poster: `${base}/poster?hash=${mediaToken}`,
        }
      })
      return json(response, 200, { clips, highlightId: localWatch ? null : invited.id })
    } catch (error) {
      console.error('Local relay request failed', error.code ?? error.name)
      if (response.headersSent) response.destroy()
      else json(response, 500, { error: 'The local relay request failed.' })
    }
  }

  schedule()
  return { accept, acceptGenerated, handle }
}

import { createHash, createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readSubmissionCaption } from './submissions.mjs'
import { cleanCouplet, draftPoem } from './holiday-poems.mjs'

const copyScript = readFileSync(new URL('./staging-copy.js', import.meta.url))
const digest = value => createHash('sha256').update(value).digest('hex')
const e = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char])
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const validSlug = value => typeof value === 'string' && value.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
const importLimit = 16 * 1024 * 1024
const pages = 'https://daveseidman.github.io/steal-my-sunshine'
const backend = 'https://steal-my-sunshine-uploads.onrender.com'
const headers = {
  'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
}
const json = (res, code, body) => res.writeHead(code, { ...headers, 'Content-Type': 'application/json' }).end(JSON.stringify(body))
const stages = new Map([['clicked', 'clicked_at'], ['onboarded', 'onboarded_at'], ['skipped', 'skipped_at'], ['watched', 'watched_at']])
const inviteAlphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
const adminSortOrders = new Map([
  ['newest', 'submitted_at DESC NULLS LAST'],
  ['oldest', 'submitted_at ASC NULLS LAST'],
  ['name-asc', 'lower(s.name) ASC'],
  ['name-desc', 'lower(s.name) DESC'],
  ['sheet', 's.active DESC'],
])

function adminUrl(sort) {
  return sort === 'newest' ? '/admin/' : `/admin/?sort=${sort}`
}

function sortHeading(label, sort, ascending, descending, first) {
  const direction = sort === ascending ? 'ascending' : sort === descending ? 'descending' : null
  const next = direction === 'ascending' ? descending : direction === 'descending' ? ascending : first
  const arrow = direction === 'ascending' ? '↑' : direction === 'descending' ? '↓' : '↕'
  return `<th scope="col"${direction ? ` aria-sort="${direction}"` : ''}><a href="${adminUrl(next)}">${label} <span aria-hidden="true">${arrow}</span></a></th>`
}

function allocateCode(used) {
  let code
  do {
    code = Array.from({ length: 7 }, () => inviteAlphabet[randomInt(inviteAlphabet.length)]).join('')
  } while (used.has(code))
  used.add(code)
  return code
}

function timestamp(value) {
  if (!value) return '<span class="empty">—</span>'
  const time = new Date(value)
  return `<time datetime="${time.toISOString()}">${e(time.toLocaleString('en-US', {
    timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }))}</time>`
}

function table(rows, tokenFor, formToken, syncedAt, sort, previewUrl, stems) {
  const body = rows.map(row => {
    const token = tokenFor(row.id)
    const alias = row.slug ? `${pages}/user/${row.slug}` : null
    const invite = row.invite_code ? `${alias ?? `${pages}/instructions/`}?i=${row.invite_code}` : `${pages}/instructions/#pilot=${token}`
    const payoff = `${alias ?? `${pages}/final/`}#delivery=${token}`
    const sent = row.sent_undone_at ? null : row.sent_at
    const form = (action, label) => `<form method="post" action="${adminUrl(sort)}"><input type="hidden" name="id" value="${row.id}"><input type="hidden" name="formToken" value="${formToken(row.id, action)}"><button name="action" value="${action}">${label}</button></form>`
    return `<tr>
      <td><strong>${e(row.name)}</strong><small>${row.email ? e(row.email) : 'Host-added clip'}</small>${row.active ? '' : '<small>Removed from sheet</small>'}</td>
      <td>${row.email ? `<div class="sent-status">${timestamp(sent)}${sent ? form('undo-sent', 'Undo Mark Sent') : form('sent', 'Mark sent')}</div>
        <div class="invite-copy"><button type="button" data-copy-invite>Copy invite link</button><span role="status"></span>
        <input aria-label="Invitation link" readonly value="${invite}" hidden></div>` : timestamp(null)}</td>
      <td>${timestamp(row.clicked_at)}</td><td>${timestamp(row.onboarded_at)}</td>
      <td>${timestamp(row.submitted_at)}${row.state ? `<small>${e(row.state.replaceAll('_', ' '))}</small>` : ''}
        ${row.display_name ? `<small>${e([row.display_name, row.city].filter(Boolean).join(' · '))}</small>` : ''}
        ${row.error ? `<small>${e(row.error)}</small>` : ''}${row.submitted_at ? `<a href="/admin/media/${row.id}/source">Original</a>` : ''}
        ${row.state === 'ready' ? `<a href="/admin/media/${row.id}/result">Edit</a>` : ''}
        ${row.holiday_story ? `<small class="holiday-story">${e(row.holiday_story)}</small>` : ''}
        ${row.submitted_at ? `<details class="verse-editor"><summary>Family poem</summary>
          <form method="post" action="${adminUrl(sort)}">
            <input type="hidden" name="id" value="${row.id}">
            <input type="hidden" name="formToken" value="${formToken(row.id, 'save-poem')}">
            <textarea name="poem" rows="3" maxlength="220" aria-label="Family poem for ${e(row.name)}">${e(row.poem)}</textarea>
            <button type="button" data-shuffle-poem="${formToken(row.id, 'shuffle-poem')}">Shuffle</button>
            <button name="action" value="save-poem">Save poem</button>
            <small role="status"></small>
          </form></details>` : ''}</td>
      <td>${row.review ? `<strong>${e(row.review)}</strong>` : '<span class="empty">—</span>'}
        ${row.state === 'ready' && row.review !== 'approved' ? form('approved', 'Approve') : ''}
        ${row.submitted_at && row.review !== 'denied' ? form('denied', 'Deny') : ''}
        ${row.email && row.review === 'approved' ? `<details><summary>Payoff link</summary><input aria-label="Payoff link" readonly value="${payoff}"></details>` : ''}</td>
      <td>${timestamp(row.skipped_at)}</td><td>${timestamp(row.watched_at)}</td>
    </tr>`
  }).join('')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sunshine staging admin</title><script src="/admin/copy.js" defer></script><style>
:root{color-scheme:dark;background:#1b121c;color:#fff0dc;font:15px/1.5 system-ui,sans-serif}body{margin:0}main{max-width:95rem;margin:auto;padding:2rem 1rem}
h1{font:2.5rem/1.1 Georgia,serif;margin:.2rem 0}.meta,.empty,small{color:#d0b8c4}small{display:block}a,summary{color:#ffd182}a+a{margin-left:.6rem}
.scroll{overflow:auto;border:1px solid #684d60;border-radius:.7rem}table{border-collapse:collapse;width:100%;min-width:64rem;text-align:left}th,td{padding:.75rem;vertical-align:top;border-bottom:1px solid #4a3544}
th{background:#302230}td:first-child{min-width:13rem}button,input{font:inherit}button{margin-top:.25rem;background:#432e3f;color:#ffdda0;border:1px solid #84697d;border-radius:.3rem;cursor:pointer}
th a{white-space:nowrap}th a span{display:inline-block;margin-left:.2em}
form{display:inline-block}form+form{margin-left:.25rem}details{margin-top:.3rem}summary{cursor:pointer}input[readonly]{width:11rem}time{white-space:nowrap}
.sent-status{display:flex;align-items:center;gap:.5rem;white-space:nowrap}.sent-status button{margin-top:0}
.holiday-story{white-space:pre-wrap;max-width:28rem;margin-top:.5rem}
.verse-editor textarea,.stems-editor textarea{display:block;width:min(25rem,75vw);font:inherit;resize:vertical}
.stems-editor{margin-bottom:.8rem}
.invite-copy [role=status]{margin-left:.35rem;color:#ffd182}</style></head>
<body><main><h1>Sunshine staging admin</h1><p class="meta">${rows.filter(row => row.active && row.email).length} active recipients · Sheet synced ${timestamp(syncedAt)} · Times in Eastern${sort === 'sheet' ? '' : ' · <a href="/admin/?sort=sheet">Sheet order</a>'} · <a href="${previewUrl}">Watch the full card</a></p>
<details class="stems-editor"><summary>Poem stems</summary>
  <form method="post" action="/admin/poem-stems">
    <input type="hidden" name="formToken" value="${formToken('stems', 'save-poem')}">
    <label>One couplet per block, separated by a blank line. Use {place} or {name} where needed.
      <textarea rows="6" name="stems" maxlength="6000">${e(stems)}</textarea></label>
    <button>Save stems</button>
  </form>
</details>
<div class="scroll"><table><thead><tr>${sortHeading('Recipient', sort, 'name-asc', 'name-desc', 'name-asc')}<th>Initial email</th><th>Clicked</th><th>Onboarded</th>${sortHeading('Submitted', sort, 'oldest', 'newest', 'newest')}<th>Review</th><th>Skipped</th><th>Payoff started</th></tr></thead>
<tbody>${body || '<tr><td colspan="8">No recipients yet.</td></tr>'}</tbody></table></div></main></body></html>`
}

async function readBody(req, max = 512 * 1024) {
  const chunks = []
  let length = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length
    if (length > max) return null
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString()
}

function decodeImportMedia(value, type) {
  if (typeof value !== 'string') return null
  const bytes = Buffer.from(value, 'base64')
  if (type === 'jpeg') {
    return bytes.length >= 6 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      && bytes.readUInt16BE(bytes.length - 2) === 0xffd9 ? bytes : null
  }
  return bytes.length >= 12 && bytes.toString('ascii', 4, 8) === 'ftyp' ? bytes : null
}

export function createStagingAdmin(pool, env, legacy, mediaReady) {
  const secret = env.SUNSHINE_STAGING_LINK_SECRET
  if (!secret) return null
  const tokenFor = id => createHmac('sha256', secret).update(id).digest('base64url')
  const mediaToken = id => tokenFor('media:' + id)
  const previewToken = tokenFor('admin-preview')
  const previewMediaToken = tokenFor('admin-preview-media')
  const previewUrl = `${pages}/final/#preview=${previewToken}`
  const formToken = (id, action) => tokenFor(`admin-form:${id}:${action}`)
  const initialized = mediaReady.then(async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS staging_recipients (
      id uuid PRIMARY KEY, email text UNIQUE NOT NULL, name text NOT NULL, access_hash text UNIQUE NOT NULL,
      legacy_hash text UNIQUE, active boolean NOT NULL DEFAULT true, position integer NOT NULL,
      sent_at timestamptz, clicked_at timestamptz, onboarded_at timestamptz,
      skipped_at timestamptz, watched_at timestamptz, review text, synced_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS staging_admin_attempts (
      slot boolean PRIMARY KEY CHECK (slot), failures integer NOT NULL, window_start timestamptz NOT NULL
    );
    CREATE TABLE IF NOT EXISTS staging_poem_settings (slot boolean PRIMARY KEY CHECK (slot), stems text NOT NULL);
    ALTER TABLE staging_recipients ADD COLUMN IF NOT EXISTS media_hash text;
    ALTER TABLE staging_recipients ADD COLUMN IF NOT EXISTS invite_code text;
    ALTER TABLE staging_recipients ADD COLUMN IF NOT EXISTS slug text;
    ALTER TABLE staging_recipients ADD COLUMN IF NOT EXISTS sent_undone_at timestamptz;
    ALTER TABLE staging_recipients ALTER COLUMN email DROP NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS staging_recipients_media ON staging_recipients (media_hash);
    CREATE UNIQUE INDEX IF NOT EXISTS staging_recipients_code ON staging_recipients (invite_code);
    CREATE UNIQUE INDEX IF NOT EXISTS staging_recipients_slug ON staging_recipients (slug);
    ALTER TABLE pilot_recordings ADD COLUMN IF NOT EXISTS submitted_at timestamptz;
    ALTER TABLE pilot_recordings ALTER COLUMN submitted_at SET DEFAULT now();
    ALTER TABLE pilot_recordings ADD COLUMN IF NOT EXISTS duration real;
    ALTER TABLE pilot_recordings ADD COLUMN IF NOT EXISTS poster bytea;
    ALTER TABLE pilot_recordings ADD COLUMN IF NOT EXISTS poem text;`)
    const { rows } = await pool.query('SELECT id,invite_code FROM staging_recipients WHERE email IS NOT NULL')
    const used = new Set(rows.map(row => row.invite_code))
    for (const row of rows) {
      if (!row.invite_code) {
        await pool.query('UPDATE staging_recipients SET invite_code=$2 WHERE id=$1 AND invite_code IS NULL',
          [row.id, allocateCode(used)])
      }
    }
  })
  initialized.catch(error => console.error('Staging admin initialization:', error.code ?? error.name))
  const sameHash = (candidate, expected) => {
    const stored = Buffer.from(expected, 'hex')
    const supplied = Buffer.from(digest(candidate), 'hex')
    return stored.length === supplied.length && timingSafeEqual(stored, supplied)
  }
  const passwordHash = env.SUNSHINE_STAGING_ADMIN_PASSWORD
    ? digest(env.SUNSHINE_STAGING_ADMIN_PASSWORD) : env.SUNSHINE_PILOT_ADMIN_HASH
  async function adminStatus(req) {
    const header = req.headers.authorization ?? ''
    if (header.length > 250) return 401
    if (header.startsWith('Bearer ')) return sameHash(header.slice(7), env.SUNSHINE_PILOT_ADMIN_HASH) ? 200 : 401
    if (!header.startsWith('Basic ')) return 401
    const value = Buffer.from(header.slice(6), 'base64').toString()
    const valid = value.startsWith('admin:') && sameHash(value.slice(6), passwordHash)
    const increment = valid ? 0 : 1
    const { rowCount } = await pool.query(`INSERT INTO staging_admin_attempts (slot,failures,window_start)
      VALUES (true,$1,now())
      ON CONFLICT (slot) DO UPDATE SET
        failures = CASE WHEN $1=0 OR staging_admin_attempts.window_start <= now() - interval '15 minutes'
          THEN $1 ELSE staging_admin_attempts.failures + $1 END,
        window_start = CASE WHEN $1=0 OR staging_admin_attempts.window_start <= now() - interval '15 minutes'
          THEN now() ELSE staging_admin_attempts.window_start END
      WHERE staging_admin_attempts.failures < 5 OR staging_admin_attempts.window_start <= now() - interval '15 minutes'`, [increment])
    return rowCount === 0 ? 429 : valid ? 200 : 401
  }
  async function lookup(hash, code) {
    if (!hash && !code) return null
    await initialized
    return (await pool.query('SELECT * FROM staging_recipients WHERE email IS NOT NULL AND (access_hash=$1 OR legacy_hash=$1 OR invite_code=$2)',
      [hash ?? null, code ?? null])).rows[0]
  }
  async function sync(rows, addMissing) {
    const conn = await pool.connect()
    try {
      await conn.query('BEGIN')
      await conn.query('LOCK TABLE staging_recipients IN SHARE ROW EXCLUSIVE MODE')
      if (!addMissing) await conn.query('UPDATE staging_recipients SET active=false WHERE active AND email IS NOT NULL')
      const positionOffset = addMissing
        ? (await conn.query('SELECT coalesce(max(position), -1) + 1 AS position_offset FROM staging_recipients WHERE email IS NOT NULL')).rows[0].position_offset
        : 0
      const existing = await conn.query('SELECT email,invite_code FROM staging_recipients WHERE email IS NOT NULL')
      const codes = new Map(existing.rows.map(row => [row.email, row.invite_code]))
      const used = new Set(codes.values())
      for (const [position, row] of rows.entries()) {
        const id = randomUUID()
        const old = [...legacy].find(([, name]) => (
          { jonathon: 'jonathon.westbrook@gmail.com', phil: 'philworthy@gmail.com' }[name] === row.email
        ))
        const sent = typeof row.sentAt === 'string' && Number.isFinite(Date.parse(row.sentAt))
          ? new Date(row.sentAt).toISOString() : null
        await conn.query(`INSERT INTO staging_recipients (id,email,name,access_hash,legacy_hash,position,sent_at,media_hash,invite_code,slug)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
          ON CONFLICT (email) ${addMissing ? 'DO NOTHING' : `DO UPDATE SET name=EXCLUDED.name, active=true, position=EXCLUDED.position,
            sent_at=coalesce(staging_recipients.sent_at,EXCLUDED.sent_at),
            invite_code=coalesce(staging_recipients.invite_code,EXCLUDED.invite_code),
            slug=coalesce(EXCLUDED.slug,staging_recipients.slug), synced_at=now()`}`,
        [id, row.email, row.name, digest(tokenFor(id)), old?.[0] ?? null, position + positionOffset, sent, digest(mediaToken(id)),
          codes.get(row.email) || allocateCode(used), row.slug ?? null])
      }
      await conn.query('COMMIT')
    } catch (error) {
      await conn.query('ROLLBACK')
      throw error
    } finally {
      conn.release()
    }
  }

  async function media(req, res, id, kind, published) {
    const column = { source: 'source', result: 'result', poster: 'poster' }[kind]
    const selected = (await pool.query(`SELECT octet_length(p.${column}) AS size,
      substring(p.${column} FROM 1 FOR 4) AS magic FROM pilot_recordings p
      JOIN staging_recipients s ON p.invite_hash=coalesce(s.legacy_hash,s.access_hash)
      WHERE s.id=$1 AND (NOT $2 OR (s.review='approved' AND p.state='ready'))`, [id, published])).rows[0]
    if (!selected?.size) return res.writeHead(404, headers).end()
    const { size, magic } = selected
    const isPhoto = kind === 'source' && magic[0] === 0xff && magic[1] === 0xd8 && magic[2] === 0xff
    const isWebM = kind === 'source' && magic.length >= 4 && magic.readUInt32BE() === 0x1a45dfa3
    const type = kind === 'poster' || isPhoto ? 'image/jpeg' : isWebM ? 'video/webm' : 'video/mp4'
    let start = 0
    let end = size - 1
    const range = req.headers.range
    if (range) {
      const parts = /^bytes=(\d*)-(\d*)$/.exec(range)
      if (!parts || (!parts[1] && !parts[2])) return res.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` }).end()
      start = parts[1] ? Number(parts[1]) : Math.max(0, size - Number(parts[2]))
      if (parts[1] && parts[2]) end = Math.min(end, Number(parts[2]))
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || end >= size) {
        return res.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` }).end()
      }
    }
    const contentHeaders = { ...headers, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 }
    if (range) contentHeaders['Content-Range'] = `bytes ${start}-${end}/${size}`
    if (req.method === 'HEAD') return res.writeHead(range ? 206 : 200, contentHeaders).end()
    const record = (await pool.query(`SELECT substring(p.${column} FROM $2 FOR $3) AS bytes
      FROM pilot_recordings p JOIN staging_recipients s ON p.invite_hash=coalesce(s.legacy_hash,s.access_hash)
      WHERE s.id=$1 AND (NOT $4 OR (s.review='approved' AND p.state='ready'))`,
    [id, start + 1, end - start + 1, published])).rows[0]
    if (!record?.bytes) return res.writeHead(404, headers).end()
    return res.writeHead(range ? 206 : 200, contentHeaders).end(record.bytes)
  }

  async function handle(req, res, url, hash, inviteCode) {
    const path = url.pathname
    const admin = /^\/admin(?:\/|$)/.test(path)
    const requestedSort = url.searchParams.get('sort')
    const adminSort = adminSortOrders.has(requestedSort) ? requestedSort : 'newest'
    const event = /^\/api\/staging\/event\/(clicked|onboarded|skipped|watched)$/.exec(path)
    const manifest = path === '/api/staging/reveal'
    const participation = path === '/api/staging/participation'
    const item = /^\/(?:admin|api\/staging)\/media\/([0-9a-f-]{36})\/(source|result|poster)$/.exec(path)
    if (!admin && !event && !manifest && !participation && !item) return false

    await initialized
    if (admin) {
      const status = await adminStatus(req)
      if (status === 429) {
        res.writeHead(429, { ...headers, 'Retry-After': '900' }).end('Too many sign-in attempts. Try again in 15 minutes.')
        return true
      }
      if (status === 401) {
        res.writeHead(401, { ...headers, 'WWW-Authenticate': 'Basic realm="Sunshine staging", charset="UTF-8"' }).end('Use your Sunshine admin credentials.')
        return true
      }
    }
    if (!admin) {
      const origin = req.headers.origin
      if (origin === new URL(pages).origin) res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Authorization' }).end()
        return true
      }
      // Media elements cannot attach a bearer header. This capability is scoped to approved media.
      const capability = item ? url.searchParams.get('view') : null
      const view = url.searchParams.get('mode')
      const preview = view === 'preview' && (
        (manifest && req.method === 'GET' && hash === digest(previewToken))
        || (item && item[2] !== 'source' && ['GET', 'HEAD'].includes(req.method) && capability === previewMediaToken)
      )
      if (view === 'preview' && !preview) { json(res, 403, { error: 'Preview unavailable.' }); return true }
      const viewer = preview ? null : item
        ? capability && /^[A-Za-z0-9_-]{43}$/.test(capability)
          && (await pool.query('SELECT * FROM staging_recipients WHERE media_hash=$1', [digest(capability)])).rows[0]
        : await lookup(hash, inviteCode)
      if (!preview && !viewer) { json(res, 403, { error: 'Invitation unavailable.' }); return true }
      const canWatch = preview || (view === 'onboarding' ? Boolean(viewer) : view === 'guest' ? viewer.skipped_at : !inviteCode && viewer.review === 'approved')
      if (event && req.method === 'POST') {
        const name = event[1]
        if (name === 'watched' && !canWatch) { json(res, 403, { error: 'Payoff is unavailable.' }); return true }
        const column = stages.get(name)
        await pool.query(`UPDATE staging_recipients SET ${column}=coalesce(${column},now()) WHERE id=$1`, [viewer.id])
        res.writeHead(204, headers).end()
      } else if (participation && req.method === 'GET') {
        const { rows: [recording] } = await pool.query('SELECT state FROM pilot_recordings WHERE invite_hash=$1',
          [viewer.legacy_hash ?? viewer.access_hash])
        let state = 'eligible'
        if (recording) {
          if (viewer.review === 'approved') state = 'approved'
          else if (viewer.review === 'denied' || recording.state === 'failed') state = 'submitted'
          else if (recording.state === 'ready' || recording.state === 'needs_review' || recording.state === 'awaiting_still') state = 'review'
          else state = 'processing'
        }
        json(res, 200, { state })
      } else if (manifest && req.method === 'GET') {
        const slug = url.searchParams.get('slug')
        if (slug && !preview && viewer.slug !== slug) { json(res, 403, { error: 'Invitation unavailable.' }); return true }
        if (view === 'guest') {
          await pool.query('UPDATE staging_recipients SET skipped_at=coalesce(skipped_at,now()) WHERE id=$1', [viewer.id])
        } else if (!canWatch) { json(res, 403, { error: 'Payoff is unavailable.' }); return true }
        const { rows } = await pool.query(`SELECT s.id,p.duration,p.display_name,p.city,p.poem,p.poster IS NOT NULL AS has_poster
          FROM staging_recipients s JOIN pilot_recordings p ON p.invite_hash=coalesce(s.legacy_hash,s.access_hash)
          WHERE s.review='approved' AND p.state='ready' AND p.result IS NOT NULL ORDER BY s.position,s.id`)
        const viewToken = preview ? previewMediaToken : mediaToken(viewer.id)
        const mode = preview || view === 'guest' || view === 'onboarding' ? view : 'delivery'
        const mediaUrl = (id, kind) => `${backend}/api/staging/media/${id}/${kind}?${new URLSearchParams({view:viewToken,mode})}`
        json(res, 200, {
          highlightId: mode === 'delivery' ? viewer.id : null,
          clips: rows.map(row => ({ id: row.id, duration: row.duration || 12, familyName: row.display_name || 'Guest family', city: row.city, poem: row.poem, audioGain: 0.5,
            src: mediaUrl(row.id,'result'), poster: row.has_poster ? mediaUrl(row.id,'poster') : 'test-videos/relay-posters/start-teaser.jpg' })),
        })
      } else if (item && item[2] !== 'source' && canWatch && ['GET','HEAD'].includes(req.method)) {
        await media(req,res,item[1],item[2],true)
      } else { json(res, 404, { error: 'Route unavailable.' }) }
      return true
    }

    if (req.method === 'POST' && req.headers.origin && ![backend, 'null'].includes(req.headers.origin)) {
      json(res, 403, { error: 'Request origin not allowed.' }); return true
    }
    if (path === '/admin/sync-slugs' && req.method === 'POST' && req.headers.authorization?.startsWith('Bearer ')) {
      const raw = await readBody(req)
      let rows
      try { rows = JSON.parse(raw)?.rows } catch { /* Report invalid input below. */ }
      if (!Array.isArray(rows) || rows.length > 2000 || rows.some(row => !validSlug(row?.slug)
        || typeof row.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email))
        || new Set(rows.map(row => row.slug)).size !== rows.length || new Set(rows.map(row => row.email)).size !== rows.length) {
        json(res, 422, { error: 'Provide unique slugs and recipient email addresses.' }); return true
      }
      try {
        const { rowCount } = await pool.query(`UPDATE staging_recipients AS s SET slug=entry.slug
          FROM jsonb_to_recordset($1::jsonb) AS entry(email text,slug text) WHERE s.email=entry.email`, [JSON.stringify(rows)])
        json(res, 200, { updated: rowCount, unmatched: rows.length - rowCount })
      } catch (error) {
        if (error.code !== '23505') throw error
        json(res, 409, { error: 'A slug is already assigned to another recipient.' })
      }
    } else if (path === '/admin/sync' && req.method === 'POST' && req.headers.authorization?.startsWith('Bearer ')) {
      const raw = await readBody(req)
      let rows
      try { rows = JSON.parse(raw)?.rows } catch { /* Report invalid input below. */ }
      if (!Array.isArray(rows) || rows.length < 1 || rows.length > 2000 || new Set(rows.map(row => row?.email)).size !== rows.length
        || rows.some(row => typeof row?.name !== 'string' || row.name.length > 200
          || typeof row.email !== 'string' || row.email.length > 254 || row.email !== row.email.toLowerCase()
          || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email) || (row.slug != null && !validSlug(row.slug)))
        || new Set(rows.filter(row => row.slug).map(row => row.slug)).size !== rows.filter(row => row.slug).length) {
        json(res, 422, { error: 'Invalid recipient list.' }); return true
      }
      try {
        const addMissing = url.searchParams.get('mode') === 'add-missing'
        await sync(rows, addMissing)
        json(res, 200, addMissing ? { processed: rows.length } : { active: rows.length })
      } catch (error) {
        if (error.code !== '23505') throw error
        json(res, 409, { error: 'A slug is already assigned to another recipient.' })
      }
    } else if (path === '/admin/import-render' && req.method === 'POST' && req.headers.authorization?.startsWith('Bearer ')) {
      if (Number(req.headers['content-length']) > importLimit) {
        json(res, 413, { error: 'Render import is too large.' }); return true
      }
      const raw = await readBody(req, importLimit)
      if (raw === null) { json(res, 413, { error: 'Render import is too large.' }); return true }
      let input
      try { input = JSON.parse(raw) } catch { /* Report invalid input below. */ }
      const caption = readSubmissionCaption(req.headers)
      const { id, submissionId, replaces, duration } = input ?? {}
      const source = decodeImportMedia(input?.source, 'jpeg')
      const result = decodeImportMedia(input?.result, 'mp4')
      const poster = decodeImportMedia(input?.poster, 'jpeg')
      if ((id !== undefined && (typeof id !== 'string' || !uuid.test(id))) || typeof submissionId !== 'string' || !uuid.test(submissionId)
        || (replaces !== undefined && (!id || typeof replaces !== 'string' || !uuid.test(replaces) || replaces === submissionId))
        || !caption || !Number.isFinite(duration) || duration <= 0 || duration > 60 || !source || !result || !poster) {
        json(res, 422, { error: 'Supply a valid photo, finished MP4, poster, and duration.' }); return true
      }
      const values = [source, result, caption.displayName, caption.city, duration, poster]
      let imported
      if (replaces) {
        imported = await pool.query(`UPDATE pilot_recordings p
          SET submission_id=$2, source=$3, result=$4, display_name=$5, city=$6, duration=$7, poster=$8, poster_at_start=false,
            updated_at=now()
          FROM staging_recipients s
          WHERE s.id=$1 AND s.active AND p.invite_hash=coalesce(s.legacy_hash,s.access_hash)
            AND p.submission_id=$9 AND p.state='ready' AND p.source_format='photo'
          RETURNING p.submission_id`, [id, submissionId, ...values, replaces])
      } else if (id === undefined) {
        imported = await pool.query(`WITH host_clip AS (
            INSERT INTO staging_recipients (id,name,access_hash,position)
            VALUES ($1,$2,$3,2147483647) ON CONFLICT (id) DO NOTHING RETURNING access_hash
          )
          INSERT INTO pilot_recordings
            (invite_hash,submission_id,source,state,result,display_name,city,source_format,duration,poster)
          SELECT access_hash,$1,$4,'ready',$5,$2,$6,'photo',$7,$8 FROM host_clip
          RETURNING submission_id`,
        [submissionId, caption.displayName, digest(tokenFor('host-clip:' + submissionId)), source, result, caption.city, duration, poster])
      } else {
        imported = await pool.query(`INSERT INTO pilot_recordings
          (invite_hash,submission_id,source,state,result,display_name,city,source_format,duration,poster)
          SELECT coalesce(legacy_hash,access_hash),$2,$3,'ready',$4,$5,$6,'photo',$7,$8
          FROM staging_recipients WHERE id=$1 AND active
          ON CONFLICT (invite_hash) DO NOTHING RETURNING submission_id`, [id, submissionId, ...values])
      }
      if (imported.rowCount) { json(res, 201, { state: 'ready' }); return true }
      const { rows: [current] } = await pool.query(`SELECT p.submission_id FROM staging_recipients s
        LEFT JOIN pilot_recordings p ON p.invite_hash=coalesce(s.legacy_hash,s.access_hash)
        WHERE s.id=$1 AND s.active AND ($2 OR s.email IS NULL)`, [id ?? submissionId, id !== undefined])
      if (!current) json(res, 404, { error: 'Active recipient not found.' })
      else if (current.submission_id === submissionId) json(res, 200, { state: 'ready' })
      else json(res, 409, { error: 'This recipient already has a submission.' })
    } else if (path === '/admin/poem-stems' && req.method === 'POST') {
      const fields = new URLSearchParams(await readBody(req, 24000) ?? '')
      if (fields.get('formToken') !== formToken('stems', 'save-poem')) {
        json(res, 403, { error: 'Refresh the admin page and try again.' }); return true
      }
      const stems = fields.get('stems')?.trim() ?? ''
      if (stems.length > 6000) { json(res, 422, { error: 'Keep the stems under 6,001 characters.' }); return true }
      await pool.query('INSERT INTO staging_poem_settings VALUES (true,$1) ON CONFLICT (slot) DO UPDATE SET stems=EXCLUDED.stems', [stems])
      res.writeHead(303, { ...headers, Location: '/admin/' }).end()
    } else if (path === '/admin/copy.js' && req.method === 'GET') {
      res.writeHead(200, { ...headers, 'Content-Type': 'text/javascript; charset=utf-8' }).end(copyScript)
    } else if (item && ['GET','HEAD'].includes(req.method)) {
      await media(req,res,item[1],item[2],false)
    } else if (['/admin','/admin/'].includes(path) && req.method === 'POST') {
      const fields = new URLSearchParams(await readBody(req,4096) ?? '')
      const id = fields.get('id') ?? ''
      const action = fields.get('action')
      if (!uuid.test(id) || !['sent','undo-sent','approved','denied','shuffle-poem','save-poem'].includes(action)) { json(res,422,{error:'Invalid action.'}); return true }
      const submittedToken = fields.get('formToken') ?? ''
      if (!/^[A-Za-z0-9_-]{43}$/.test(submittedToken)
        || !timingSafeEqual(Buffer.from(submittedToken), Buffer.from(formToken(id, action)))) {
        json(res,403,{error:'Refresh the admin page and try again.'}); return true
      }
      if (action === 'shuffle-poem') {
        const { rows: [guest] } = await pool.query(`SELECT p.display_name,p.city,p.holiday_story FROM staging_recipients s
          JOIN pilot_recordings p ON p.invite_hash=coalesce(s.legacy_hash,s.access_hash) WHERE s.id=$1`, [id])
        if (!guest) { json(res,404,{error:'Submission unavailable.'}); return true }
        const [existing, settings] = await Promise.all([
          pool.query('SELECT poem FROM pilot_recordings WHERE poem IS NOT NULL'),
          pool.query('SELECT stems FROM staging_poem_settings'),
        ])
        const prior = existing.rows.map(row => row.poem)
        const draft = cleanCouplet(fields.get('poem') ?? '')
        if (draft) prior.push(draft)
        const poem = await draftPoem({ guest, prior, stems: settings.rows[0]?.stems ?? '', env })
        if (poem) json(res, 200, { poem })
        else json(res, 422, { error: 'Add more rhyme stems or write a couplet in the editor.' })
        return true
      }
      if (action === 'save-poem') {
        const raw = fields.get('poem')?.trim() ?? ''
        const poem = cleanCouplet(raw)
        if (raw && !poem) { json(res, 422, { error: 'Enter a couplet with two lines under 101 characters each.' }); return true }
        await pool.query(`UPDATE pilot_recordings p SET poem=$2 FROM staging_recipients s
          WHERE s.id=$1 AND p.invite_hash=coalesce(s.legacy_hash,s.access_hash)`, [id, poem])
      } else if (action === 'sent') {
        await pool.query(`UPDATE staging_recipients SET sent_at=now(),sent_undone_at=NULL
          WHERE id=$1 AND email IS NOT NULL AND (sent_at IS NULL OR sent_undone_at IS NOT NULL)`, [id])
      } else if (action === 'undo-sent') {
        await pool.query(`UPDATE staging_recipients SET sent_undone_at=now()
          WHERE id=$1 AND email IS NOT NULL AND sent_at IS NOT NULL AND sent_undone_at IS NULL`, [id])
      } else await pool.query(`UPDATE staging_recipients s SET review=$2 FROM pilot_recordings p
        WHERE s.id=$1 AND p.invite_hash=coalesce(s.legacy_hash,s.access_hash) AND ($2='denied' OR p.state='ready')`,[id,action])
      res.writeHead(303,{...headers,Location:adminUrl(adminSort)}).end()
    } else if (['/admin','/admin/'].includes(path) && req.method === 'GET') {
      const { rows } = await pool.query(`SELECT s.*,p.state,p.error,p.display_name,p.city,p.holiday_story,p.poem,
        CASE WHEN p.submission_id IS NOT NULL THEN coalesce(p.submitted_at,p.updated_at) END AS submitted_at
        FROM staging_recipients s LEFT JOIN pilot_recordings p ON p.invite_hash=coalesce(s.legacy_hash,s.access_hash)
        ORDER BY ${adminSortOrders.get(adminSort)},s.position,s.id`)
      const syncedAt = rows.filter(row => row.email).map(row => row.synced_at).sort((a,b) => b-a)[0]
      const { rows: [settings] } = await pool.query('SELECT stems FROM staging_poem_settings')
      res.writeHead(200,{...headers,'Content-Type':'text/html; charset=utf-8',
        'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"})
        .end(table(rows,tokenFor,formToken,syncedAt,adminSort,previewUrl,settings?.stems ?? ''))
    } else { json(res,404,{error:'Route unavailable.'}) }
    return true
  }
  return { handle, lookup, initialized }
}

import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import { Readable } from 'node:stream'
import test from 'node:test'
import { createStagingAdmin } from '../server/staging-admin.mjs'
import { draftPoem, overlapsPoems } from '../server/holiday-poems.mjs'

test('local poem shuffle fills custom stems and avoids phrases already used by other families', async () => {
  const used = 'Across the rooftops it flew at night,\nA little comet, a flash of light.'
  const poem = await draftPoem({
    guest: { city: 'Brooklyn' },
    prior: [used],
    stems: 'Across the rooftops it flew today,\nAnd found a cat to light the way.\n\nFrom {place} they sent a sunny treat,\nIt warmed the stones along the street.',
    env: {},
  })
  assert.match(poem, /^From Brooklyn/)
  assert.equal(overlapsPoems(poem, [used]), false)
  const storyPoem = await draftPoem({ guest: { holiday_story: 'We took a train.' }, prior: [], stems: '', env: {} })
  assert.match(storyPoem, /train/i)
})

test('finished render imports require the admin token and an exact match for replacements', async () => {
  const id = '00000000-0000-4000-8000-000000000001'
  const submissionId = '00000000-0000-4000-8000-000000000002'
  const hostId = '00000000-0000-4000-8000-000000000003'
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0xff, 0xd9]).toString('base64')
  const mp4 = Buffer.from('0000ftyp0000').toString('base64')
  let stored
  let host
  const pool = {
    async query(sql, params) {
      if (sql.includes('INSERT INTO staging_admin_attempts')) return { rowCount: 1 }
      if (sql.includes('UPDATE pilot_recordings p')) {
        assert.match(sql, /p\.state='ready'/)
        if (stored !== params[8]) return { rowCount: 0 }
        stored = params[1]
        return { rowCount: 1 }
      }
      if (sql.includes('WITH host_clip')) {
        assert.deepEqual([params[0], params[1], params[5]], [hostId, 'The Worthingtons, Yorkshire', 'Brooklyn, NY'])
        if (host) return { rowCount: 0 }
        host = params[0]
        return { rowCount: 1 }
      }
      if (sql.includes('INSERT INTO pilot_recordings')) {
        assert.match(sql, /'ready'/)
        assert.equal(params[4], 'The Worthingtons, Yorkshire')
        if (stored) return { rowCount: 0 }
        stored = params[1]
        return { rowCount: 1 }
      }
      if (sql.includes('SELECT p.submission_id')) return { rows: [{ submission_id: params[0] === hostId ? host : stored }] }
      return { rows: [] }
    },
  }
  const stage = createStagingAdmin(pool, {
    SUNSHINE_STAGING_LINK_SECRET: 'test secret',
    SUNSHINE_PILOT_ADMIN_HASH: createHash('sha256').update('test-admin-token').digest('hex'),
  }, new Map(), Promise.resolve())
  const payload = { id, submissionId, duration: 6, source: jpeg, result: mp4, poster: jpeg }
  async function send(payload, authorization = 'Bearer test-admin-token') {
    const req = Readable.from([Buffer.from(JSON.stringify(payload))])
    req.method = 'POST'
    req.headers = { authorization, 'x-submission-name': 'The Worthingtons, Yorkshire', 'x-submission-city': 'Brooklyn, NY' }
    const res = {
      writeHead(status) { this.status = status; return this },
      end() { return this },
    }
    await stage.handle(req, res, new URL('http://localhost/admin/import-render'))
    return res.status
  }
  assert.equal(await send(payload, 'Bearer wrong-token'), 401)
  assert.equal(await send(payload, 'Basic ' + Buffer.from('admin:test-admin-token').toString('base64')), 404)
  assert.equal(await send({ ...payload, result: jpeg }), 422)
  assert.equal(await send(payload), 201)
  assert.equal(await send(payload), 200)
  assert.equal(await send({ ...payload, submissionId: id }), 409)
  assert.equal(stored, submissionId)
  const hostPayload = { ...payload, id: undefined, submissionId: hostId }
  assert.equal(await send(hostPayload), 201)
  assert.equal(await send(hostPayload), 200)
  assert.equal(host, hostId)
  assert.equal(await send({ ...payload, id: undefined, submissionId: id, replaces: stored }), 422)
  assert.equal(await send({ ...payload, submissionId: id, replaces: hostId }), 409)
  const replacement = { ...payload, submissionId: id, replaces: stored }
  assert.equal(await send(replacement), 201)
  assert.equal(await send(replacement), 200)
  assert.equal(stored, id)
})

test('admin can mark an email sent and undo it using authenticated form actions', async () => {
  const id = '00000000-0000-4000-8000-000000000000'
  const applied = []
  let orderBy
  const row = { id, active: true, synced_at: new Date(), name: 'Test', email: 'test@example.com' }
  const pool = {
    async query(sql, params) {
      if (sql.includes('SELECT s.*,p.state')) {
        orderBy = sql.split('ORDER BY ')[1]
        return { rows: [row] }
      }
      if (sql.startsWith('UPDATE staging_recipients SET sent_at')) {
        applied.push(['sent', params[0]])
        row.sent_at = new Date()
        row.sent_undone_at = null
      }
      if (sql.startsWith('UPDATE staging_recipients SET sent_undone_at')) {
        applied.push(['undo-sent', params[0]])
        row.sent_undone_at = new Date()
      }
      return { rows: [] }
    },
  }
  const stage = createStagingAdmin(pool, {
    SUNSHINE_STAGING_LINK_SECRET: 'staging test secret',
    SUNSHINE_PILOT_ADMIN_HASH: createHash('sha256').update('test-admin-token').digest('hex'),
  }, new Map(), Promise.resolve())
  async function request(method, origin, fields, search = '') {
    const req = Readable.from([Buffer.from(fields ?? '')])
    req.method = method
    req.headers = { authorization: 'Bearer test-admin-token', origin }
    const res = {
      writeHead(status, headers) { this.status = status; this.headers = headers; return this },
      end(body) { this.body = body; return this },
    }
    await stage.handle(req, res, new URL('http://localhost/admin/' + search))
    return res
  }
  const page = await request('GET')
  assert.equal(page.status, 200)
  assert.match(page.body, /aria-sort="descending"><a href="\/admin\/\?sort=oldest">Submitted/)
  assert.equal(orderBy, 'submitted_at DESC NULLS LAST,s.position,s.id')
  const oldest = await request('GET', undefined, undefined, '?sort=oldest')
  assert.match(oldest.body, /aria-sort="ascending"><a href="\/admin\/">Submitted/)
  assert.equal(orderBy, 'submitted_at ASC NULLS LAST,s.position,s.id')
  const byName = await request('GET', undefined, undefined, '?sort=name-asc')
  assert.match(byName.body, /aria-sort="ascending"><a href="\/admin\/\?sort=name-desc">Recipient/)
  assert.equal(orderBy, 'lower(s.name) ASC,s.position,s.id')
  const formToken = page.body.match(/name="formToken" value="([^"]+)"><button name="action" value="sent"/)?.[1]
  assert.ok(formToken)
  const fields = new URLSearchParams({ id, action: 'sent', formToken }).toString()
  const sent = await request('POST', 'null', fields, '?sort=name-asc')
  assert.equal(sent.status, 303)
  assert.equal(sent.headers.Location, '/admin/?sort=name-asc')
  assert.equal((await request('POST', 'https://example.com', fields)).status, 403)
  assert.equal((await request('POST', 'null', new URLSearchParams({ id, action: 'sent' }).toString())).status, 403)
  const marked = await request('GET')
  assert.match(marked.body, /Undo Mark Sent/)
  const undoToken = marked.body.match(/name="formToken" value="([^"]+)"><button name="action" value="undo-sent"/)?.[1]
  assert.ok(undoToken)
  const undo = new URLSearchParams({ id, action: 'undo-sent', formToken: undoToken }).toString()
  assert.equal((await request('POST', 'null', undo)).status, 303)
  const restored = await request('GET')
  assert.doesNotMatch(restored.body, /Undo Mark Sent/)
  assert.match(restored.body, /Mark sent/)
  assert.deepEqual(applied, [['sent', id], ['undo-sent', id]])
})

test('payoff participation status requires an invitation and reflects the stored recording', async () => {
  let state
  const pool = {
    async query(sql, params) {
      if (sql.includes('OR invite_code=')) {
        return { rows: params[1] === 'AbC123x' ? [{ access_hash: 'test-invite', review: null }] : [] }
      }
      if (sql.startsWith('SELECT state FROM pilot_recordings')) {
        assert.deepEqual(params, ['test-invite'])
        return { rows: state ? [{ state }] : [] }
      }
      return { rows: [] }
    },
  }
  const stage = createStagingAdmin(pool, {
    SUNSHINE_STAGING_LINK_SECRET: 'staging test secret',
    SUNSHINE_PILOT_ADMIN_HASH: createHash('sha256').update('test-admin-token').digest('hex'),
  }, new Map(), Promise.resolve())
  async function participation(code) {
    const req = { method: 'GET', headers: {} }
    const res = {
      setHeader() {},
      writeHead(status) { this.status = status; return this },
      end(body) { this.body = JSON.parse(body); return this },
    }
    await stage.handle(req, res, new URL('http://localhost/api/staging/participation?email=test@example.com'), null, code)
    return res
  }
  assert.equal((await participation()).status, 403)
  assert.equal((await participation('AbC123x')).body.state, 'eligible')
  state = 'queued'
  assert.equal((await participation('AbC123x')).body.state, 'processing')
  state = 'ready'
  assert.equal((await participation('AbC123x')).body.state, 'review')
})

test('the admin watch link lists approved clips without a recipient or activity event', async () => {
  const secret = 'staging test secret'
  const token = createHmac('sha256', secret).update('admin-preview').digest('base64url')
  const hash = createHash('sha256').update(token).digest('hex')
  const id = '00000000-0000-4000-8000-000000000001'
  const pool = {
    async query(sql) {
      assert.doesNotMatch(sql, /UPDATE staging_recipients SET (?:watched|skipped)_at/)
      if (sql.includes("s.review='approved' AND p.state='ready' AND p.result IS NOT NULL")) {
        return { rows: [{ id, duration: 6, display_name: 'Test clip', has_poster: true }] }
      }
      return { rows: [] }
    },
  }
  const stage = createStagingAdmin(pool, {
    SUNSHINE_STAGING_LINK_SECRET: secret,
    SUNSHINE_PILOT_ADMIN_HASH: createHash('sha256').update('test-admin-token').digest('hex'),
  }, new Map(), Promise.resolve())
  async function request(path, method, requestHash) {
    const req = { method, headers: {} }
    const res = {
      setHeader() {},
      writeHead(status) { this.status = status; return this },
      end(body) { this.body = JSON.parse(body); return this },
    }
    await stage.handle(req, res, new URL(path, 'http://localhost'), requestHash)
    return res
  }
  const manifest = '/api/staging/reveal?mode=preview'
  assert.equal((await request(manifest, 'GET')).status, 403)
  const result = await request(manifest, 'GET', hash)
  assert.equal(result.status, 200)
  assert.equal(result.body.highlightId, null)
  const src = new URL(result.body.clips[0].src)
  assert.equal(src.searchParams.get('mode'), 'preview')
  assert.notEqual(src.searchParams.get('view'), token)
  assert.equal((await request(src.href.replace('/result?', '/source?'), 'GET')).status, 403)
  assert.equal((await request('/api/staging/event/watched?mode=preview', 'POST', hash)).status, 403)
})

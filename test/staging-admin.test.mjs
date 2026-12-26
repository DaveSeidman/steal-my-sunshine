import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import test from 'node:test'
import { createStagingAdmin } from '../server/staging-admin.mjs'

test('admin can mark an email sent and undo it using authenticated form actions', async () => {
  const id = '00000000-0000-4000-8000-000000000000'
  const applied = []
  const row = { id, active: true, synced_at: new Date(), name: 'Test', email: 'test@example.com' }
  const pool = {
    async query(sql, params) {
      if (sql.includes('SELECT s.*,p.state')) return { rows: [row] }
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
  async function request(method, origin, fields) {
    const req = Readable.from([Buffer.from(fields ?? '')])
    req.method = method
    req.headers = { authorization: 'Bearer test-admin-token', origin }
    const res = {
      writeHead(status) { this.status = status; return this },
      end(body) { this.body = body; return this },
    }
    await stage.handle(req, res, new URL('http://localhost/admin/'))
    return res
  }
  const page = await request('GET')
  assert.equal(page.status, 200)
  const formToken = page.body.match(/name="formToken" value="([^"]+)"/)?.[1]
  assert.ok(formToken)
  const fields = new URLSearchParams({ id, action: 'sent', formToken }).toString()
  assert.equal((await request('POST', 'null', fields)).status, 303)
  assert.equal((await request('POST', 'https://example.com', fields)).status, 403)
  assert.equal((await request('POST', 'null', new URLSearchParams({ id, action: 'sent' }).toString())).status, 403)
  const marked = await request('GET')
  assert.match(marked.body, /Undo Mark Sent/)
  const undoToken = marked.body.match(/name="formToken" value="([^"]+)"/)?.[1]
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

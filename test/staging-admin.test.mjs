import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import test from 'node:test'
import { createStagingAdmin } from '../server/staging-admin.mjs'

test('admin forms accept privacy-filtered origins with a valid form token', async () => {
  const id = '00000000-0000-4000-8000-000000000000'
  const applied = []
  const pool = {
    async query(sql, params) {
      if (sql.includes('SELECT s.*,p.state')) {
        return { rows: [{ id, active: true, synced_at: new Date(), name: 'Test', email: 'test@example.com' }] }
      }
      if (sql.startsWith('UPDATE staging_recipients SET sent_at')) applied.push(params[0])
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
  assert.deepEqual(applied, [id])
})

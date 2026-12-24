import { readFileSync } from 'node:fs'

const { values, sentByEmail = {} } = JSON.parse(readFileSync(0, 'utf8'))
const headings = values[0]
const name = headings.indexOf('Recipient / household')
const email = headings.indexOf('Email to send to')
const sent = headings.indexOf('Sent date')
if ([name, email, sent].includes(-1)) throw new Error('The expected Recipients sheet columns are missing.')
const rows = new Map()
for (const entry of values.slice(1)) {
  const address = String(entry[email] ?? '').trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || rows.has(address)) continue
  rows.set(address, {
    email: address,
    name: String(entry[name] ?? '').trim() || address,
    sentAt: sentByEmail[address] ?? entry[sent] ?? null,
  })
}
const token = process.env.SUNSHINE_PILOT_ADMIN_TOKEN
if (!token) throw new Error('SUNSHINE_PILOT_ADMIN_TOKEN is required.')
const response = await fetch('https://steal-my-sunshine-uploads.onrender.com/admin/sync', {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ rows: [...rows.values()] }),
  signal: AbortSignal.timeout(90_000),
})
if (!response.ok) throw new Error(`Staging sync failed (HTTP ${response.status}).`)
const { active } = await response.json()
console.log(`Synced ${active} active recipients.`)

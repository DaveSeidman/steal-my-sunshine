import { readFileSync } from 'node:fs'

const { values, sentByEmail = {} } = JSON.parse(readFileSync(0, 'utf8'))
const headings = values[0]
const name = headings.indexOf('Recipient / household')
const email = headings.indexOf('Email to send to')
const sent = headings.indexOf('Sent date')
const slug = headings.indexOf('slug')
if ([name, email, sent].includes(-1)) throw new Error('The expected Recipients sheet columns are missing.')
const rows = new Map()
for (const entry of values.slice(1)) {
  const address = String(entry[email] ?? '').trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || rows.has(address)) continue
  rows.set(address, {
    email: address,
    name: String(entry[name] ?? '').trim() || address,
    sentAt: sentByEmail[address] ?? entry[sent] ?? null,
    slug: String(entry[slug] ?? '').trim() || null,
  })
}
const token = process.env.SUNSHINE_PILOT_ADMIN_TOKEN
if (!token) throw new Error('SUNSHINE_PILOT_ADMIN_TOKEN is required.')
const slugOnly = process.argv.includes('--slugs-only')
const addMissing = process.argv.includes('--add-missing')
if (slugOnly && addMissing) throw new Error('Choose either --slugs-only or --add-missing.')
const payload = slugOnly ? [...rows.values()].filter(row => row.slug).map(({email, slug}) => ({email, slug})) : [...rows.values()]
const response = await fetch('https://steal-my-sunshine-uploads.onrender.com/admin/' + (slugOnly ? 'sync-slugs' : addMissing ? 'sync?mode=add-missing' : 'sync'), {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ rows: payload }),
  signal: AbortSignal.timeout(90_000),
})
if (!response.ok) throw new Error(`Staging sync failed (HTTP ${response.status}): ${await response.text()}`)
const result = await response.json()
console.log(slugOnly ? `Synced ${result.updated} slugs. ${result.unmatched} addresses did not match.`
  : addMissing ? `Processed ${result.processed} addresses for new recipients.` : `Synced ${result.active} active recipients.`)

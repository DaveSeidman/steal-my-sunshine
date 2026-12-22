const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char])

const status = { queued: 'Queued', processing: 'Tracking and rendering', ready: 'In the line', failed: 'Needs a new take' }

export function adminPage(entries, csrf) {
  function action(entry, name, label, disabled = false) {
    return `<form method="post" action="/admin/">
      <input type="hidden" name="csrf" value="${escape(csrf)}">
      <input type="hidden" name="id" value="${escape(entry.id)}">
      <button name="action" value="${name}"${disabled ? ' disabled' : ''}>${label}</button>
    </form>`
  }
  const active = entries.filter(entry => !entry.removed)
  const rows = entries.map((entry, index) => {
    const id = escape(entry.id)
    const hash = escape(entry.token)
    const ready = entry.status === 'ready'
    const position = active.indexOf(entry)
    return `<li${entry.removed ? ' class="is-removed"' : ''}>
      ${ready ? `<video playsinline controls preload="none" src="/admin/media/${id}/video" poster="/admin/media/${id}/poster" aria-label="Clip ${index + 1}"></video>` : ''}
      <div class="details">
        <h2>${escape(entry.name)} · ${id.slice(0, 8)}</h2>
        <p>${entry.removed ? 'Removed from line' : escape(status[entry.status])}${entry.frames ? ` · ${entry.trackedFrames} of ${entry.frames} frames tracked` : ''}</p>
        ${entry.error ? `<p>${escape(entry.error)}</p>` : ''}
        ${ready && !entry.removed ? `<a href="/final/?hash=${hash}">View in the relay</a> · <a href="/preview-email-response/?hash=${hash}">Delivery email preview</a>` : ''}
        <div class="actions">
          ${entry.removed ? action(entry, 'restore', 'Restore to line') : `
            ${action(entry, 'up', 'Move up', position === 0)}
            ${action(entry, 'down', 'Move down', position === active.length - 1)}
            ${action(entry, 'remove', 'Remove from line')}
          `}
        </div>
      </div>
    </li>`
  }).join('')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Sunshine admin</title><style>
*{box-sizing:border-box}body{margin:0;padding:clamp(1rem,4vw,3rem);background:#1b121c;color:#fff2dc;font:1rem/1.5 system-ui,sans-serif}
main{max-width:52rem;margin:auto}h1,h2,p{margin:0}h1{font:normal clamp(2rem,5vw,3rem) Georgia,serif}
h2{font-size:1.15rem}.intro{margin:1rem 0 1.5rem}a{color:#ffcf7d}
ol{display:grid;gap:.9rem;padding-left:1.25rem}li{padding:1rem;margin-left:.15rem;border:1px solid #624c61;border-radius:.8rem;background:#251a27}
li::marker{color:#ffcf7d}video{display:block;width:min(100%,8rem);aspect-ratio:9/16;margin-bottom:.75rem;border-radius:.4rem;background:#0c090d}
.details p{color:#e1cec0;margin:.15rem 0 .45rem}.actions{display:flex;flex-wrap:wrap;gap:.45rem;margin-top:.7rem}
.is-removed :is(video,h2,p){opacity:.5}
button{padding:.5rem .7rem;border:1px solid #c09364;border-radius:.45rem;background:#30222e;color:#fff2dc;font:inherit;cursor:pointer}button:disabled{opacity:.42;cursor:default}
@media(min-width:37rem){li{min-height:0}li:has(video){display:grid;grid-template-columns:8rem 1fr;gap:1rem}video{margin:0}}
</style></head><body><main>
<h1>Sunshine admin</h1>
<p class="intro">Manage the clips between the Seidmans’ opener and Coconut’s ending.</p>
${rows ? `<ol>${rows}</ol>` : '<p>No clips in the line yet.</p>'}
<a href="/instructions/?processing=opencv">Record an OpenCV test clip</a>
</main></body></html>`
}

document.addEventListener('click', async event => {
  if (!(event.target instanceof Element)) return
  const button = event.target.closest('[data-copy-invite]')
  if (!button) return
  const container = button.closest('.invite-copy')
  const input = container.querySelector('input')
  const status = container.querySelector('[role="status"]')
  try {
    await navigator.clipboard.writeText(input.value)
    input.hidden = true
    status.textContent = 'Copied!'
  } catch {
    input.hidden = false
    input.focus()
    input.select()
    status.textContent = 'Link selected'
  }
})

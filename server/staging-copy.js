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

document.addEventListener('click', async event => {
  const button = event.target.closest?.('[data-shuffle-poem]')
  if (!button) return
  const form = button.form
  const status = form.querySelector('[role="status"]')
  const draft = form.elements.poem
  const original = draft.value
  const fields = new URLSearchParams(new FormData(form))
  fields.set('action', 'shuffle-poem')
  fields.set('formToken', button.dataset.shufflePoem)
  button.disabled = true
  status.textContent = 'Drafting…'
  try {
    const response = await fetch(form.action, { method: 'POST', body: fields })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error)
    if (draft.value === original) draft.value = result.poem
    status.textContent = draft.value === result.poem ? 'Draft ready to edit or save.' : 'Your edits are still in the editor.'
  } catch (error) {
    status.textContent = error.message || 'Couldn’t draft a poem.'
  } finally {
    button.disabled = false
  }
})

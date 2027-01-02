import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createFalClient } from '@fal-ai/client'

const stillModel = 'openai/gpt-image-2/edit'
const videoModel = 'alibaba/happy-wan/reference-to-video'
const maxUpload = 32 * 1024 * 1024
const maxOutput = 48 * 1024 * 1024
const safeHeaders = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
}
const clayStillPrompt = `Create the opening frame of a handmade British clay stop-motion holiday card from Image 1. Rebuild every foreground person as a charming sculpted plasticine puppet with big bead eyes, rounded cheeks and noses, molded hair, soft matte clay, fingerprints and tiny seams. Make expressive original caricatures. Clay puppet styling takes priority over exact facial likeness. Keep the number, general ages, skin tones, hairstyles and distinctive clothes of the intended foreground group. Omit passersby and background faces. Recreate the location from Image 1 using a cozy tabletop miniature set with tactile, painted materials and warm practical light. There must be no photographic skin, hair, or live-action elements.

Frame the group together in a vertical 9:16 frame, far enough back for all faces and empty hands to be in view. Leave clear headroom in the top quarter. Arrange the puppets with room to reach toward each other. Have them look toward the upper left with gently expectant expressions. No Sun, no ball, no captions or drawn motion marks in this still.`
const clayAnimationPrompt = `Animate Image 1 as the actual opening stage. Preserve its handmade clay puppets, matte plasticine, big bead eyes, sculpted clothing, and painted miniature setting throughout. Use held poses and lively stop-motion timing. Clay character design takes priority over likeness or realism. No photographic faces, live-action elements, or changes to the puppet designs.

Keep the number and ages of the puppets in Image 1. Use Video 1 for the catch and throw beats and adapt them to the set. One person can juggle and then throw the Sun out. A group can pass it between them. Keep their faces and hands visible in a single locked portrait shot.

One small solid amber clay Sun arcs into the shot from screen left, dropping from its apex 15% down the frame into two waiting hands. Each person looks at the Sun. Show the Sun's surface touching the fingers at every catch. It moves with the hands while being held, never ahead of them. On each throw, the thrower swings their hands while the Sun stays in contact. The Sun separates visibly from the fingertips at release, continues in the direction of the hands, and then travels freely in a parabolic path. No drifting prop, hand sliding, or throw with empty hands. Cast little moving patches of warm light onto the set and nearest puppet faces and hands. For the final toss, show the release clearly, then rise to a horizontal right-edge crossing 15% down from the top. Fully clear the right edge. No extra Sun, marks, arrows or words.`

function reply(response, code, body) {
  response.writeHead(code, { ...safeHeaders, 'Content-Type': 'application/json' })
    .end(JSON.stringify(body))
}

async function bytes(request, limit) {
  const chunks = []
  let length = 0
  for await (const chunk of request) {
    length += chunk.length
    if (length > limit) throw Object.assign(new Error('That file is too large.'), { status: 413 })
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function downloadMedia(source, limit) {
  const url = new URL(source)
  if (url.protocol !== 'https:' || !['fal.media', 'fal.run'].some(host => url.hostname === host || url.hostname.endsWith(`.${host}`))) {
    throw new Error('Fal returned an unexpected media address.')
  }
  const result = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60_000) })
  if (!result.ok) throw new Error('Fal could not return the generated media.')
  const chunks = []
  let length = 0
  for await (const chunk of result.body) {
    length += chunk.length
    if (length > limit) throw new Error('The generated media is too large.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

export function createLocalClayPreview({ falKey, motionReference, addToLine }) {
  const fal = falKey ? createFalClient({ credentials: falKey, retry: { maxRetries: 0 } }) : null
  const jobs = new Map()

  async function refresh(job) {
    if (!fal || !job.requestId || !['still-queued', 'video-queued'].includes(job.state)) return
    const model = job.state === 'still-queued' ? stillModel : videoModel
    const status = await fal.queue.status(model, { requestId: job.requestId })
    if (status.status === 'FAILED') {
      job.state = 'failed'
      job.error = status.error || 'Fal could not finish this render.'
      return
    }
    if (status.status !== 'COMPLETED') return
    const result = await fal.queue.result(model, { requestId: job.requestId })
    if (model === stillModel) {
      const output = result.data.images?.[0]
      job.still = await downloadMedia(output?.url, 8 * 1024 * 1024)
      job.mime = output?.content_type || 'image/jpeg'
      job.state = 'review'
    } else {
      job.video = await downloadMedia(result.data.video?.url, maxOutput)
      job.state = 'complete'
    }
    job.requestId = null
  }

  async function handle(request, response, next) {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const path = url.pathname
    const stillStart = path === '/api/local-clay/still' && request.method === 'POST'
    const statusRoute = /^\/api\/local-clay\/([0-9a-f-]{36})\/status$/.exec(path)
    const stillRoute = /^\/api\/local-clay\/([0-9a-f-]{36})\/still$/.exec(path)
    const animationStart = /^\/api\/local-clay\/([0-9a-f-]{36})\/animate$/.exec(path)
    const animationRoute = /^\/api\/local-clay\/([0-9a-f-]{36})\/animation$/.exec(path)
    const addToLineRoute = /^\/api\/local-clay\/([0-9a-f-]{36})\/add-to-line$/.exec(path)
    if (!stillStart && !statusRoute && !stillRoute && !(animationStart && request.method === 'POST') && !animationRoute
      && !(addToLineRoute && request.method === 'POST')) return next()
    const origin = request.headers.origin
    const expectedOrigin = `${request.socket.encrypted ? 'https' : 'http'}://${request.headers.host}`
    if (origin && origin !== expectedOrigin) return reply(response, 403, { error: 'Request origin not allowed.' })
    if (!fal) return reply(response, 503, { error: 'Set FAL_KEY in the project .env, then restart the local server.' })

    try {
      if (stillStart) {
        if (request.headers['content-type'] !== 'image/jpeg') return reply(response, 415, { error: 'Send a JPEG photo.' })
        const source = await bytes(request, maxUpload)
        const job = { id: randomUUID(), state: 'still-submitting', still: null, video: null, error: null, updated: Date.now() }
        jobs.set(job.id, job)
        try {
          const imageUrl = await fal.storage.upload(new File([source], 'group.jpg', { type: 'image/jpeg' }),
            { lifecycle: { expiresIn: '1d' } })
          const submitted = await fal.queue.submit(stillModel, {
            input: { image_urls: [imageUrl], image_size: { width: 720, height: 1280 }, quality: 'medium',
              output_format: 'jpeg', prompt: clayStillPrompt },
          })
          job.requestId = submitted.request_id
          job.state = 'still-queued'
          return reply(response, 202, { id: job.id, state: job.state })
        } catch (error) {
          job.state = 'failed'
          const status = Number(error?.status) || 0
          const message = error instanceof Error ? error.message.slice(0, 300) : 'Unknown Fal error'
          job.error = status >= 500 || error instanceof TypeError
            ? 'We can’t reach the sunshine service right now. Check your internet and tap Use This Photo to retry.'
            : 'We couldn’t make a clay preview from that photo. Try again or choose another photo.'
          console.error('Local clay still submission failed:', { status: status || null, name: error?.name, message })
          return reply(response, 502, { error: job.error })
        }
      }
      const id = statusRoute?.[1] ?? stillRoute?.[1] ?? animationStart?.[1] ?? animationRoute?.[1] ?? addToLineRoute?.[1]
      const job = jobs.get(id)
      if (!job) return reply(response, 404, { error: 'That local clay render has expired. Upload the photo again.' })
      if (addToLineRoute) {
        if (!addToLine) return reply(response, 503, { error: 'The local relay is unavailable.' })
        if (job.state !== 'complete' || !job.video || !job.still) return reply(response, 409, { error: 'Finish the clay animation first.' })
        if (job.lineEntry) return reply(response, 200, { status: 'ready', id: job.lineEntry })
        if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
          return reply(response, 415, { error: 'Send the clip name and city as JSON.' })
        }
        const caption = JSON.parse((await bytes(request, 4096)).toString('utf8'))
        const displayName = typeof caption.displayName === 'string' ? caption.displayName.trim() : ''
        const city = typeof caption.city === 'string' ? caption.city.trim() : ''
        if (!displayName || displayName.length > 80 || city.length > 80 || /[\u0000-\u001f\u007f]/.test(displayName + city)) {
          return reply(response, 422, { error: 'Enter a name and keep both caption fields under 81 characters.' })
        }
        const entry = await addToLine({ video: job.video, poster: job.still, displayName, city })
        job.lineEntry = entry.id
        return reply(response, 201, { status: 'ready', id: entry.id })
      }
      if (animationStart && request.method === 'POST') {
        if (job.state !== 'review' || !job.still) return reply(response, 409, { error: 'Finish the clay still first.' })
        const motion = await readFile(motionReference)
        const [imageUrl, motionUrl] = await Promise.all([
          fal.storage.upload(new File([job.still], 'clay-opening.jpg', { type: job.mime }), { lifecycle: { expiresIn: '1d' } }),
          fal.storage.upload(new File([motion], 'clay-motion.mp4', { type: 'video/mp4' }), { lifecycle: { expiresIn: '1d' } }),
        ])
        const submitted = await fal.queue.submit(videoModel, {
          input: { reference_image_urls: [imageUrl], reference_video_urls: [motionUrl], resolution: '480p',
            aspect_ratio: '9:16', audio: false, duration: 6, prompt: clayAnimationPrompt },
        })
        job.requestId = submitted.request_id
        job.state = 'video-queued'
        return reply(response, 202, { state: job.state })
      }
      if (statusRoute) {
        await refresh(job)
        return reply(response, 200, { state: job.state, error: job.error })
      }
      if (stillRoute && job.still) {
        response.writeHead(200, { ...safeHeaders, 'Content-Type': job.mime })
        return response.end(job.still)
      }
      if (animationRoute && job.video) {
        response.writeHead(200, { ...safeHeaders, 'Content-Type': 'video/mp4' })
        return response.end(job.video)
      }
      return reply(response, 404, { error: 'Generated media is not ready yet.' })
    } catch (error) {
      console.error('Local clay preview failed:', {
        status: Number(error?.status) || null,
        name: error?.name,
        message: error instanceof Error ? error.message.slice(0, 300) : 'Unknown preview error',
      })
      return reply(response, 502, { error: error instanceof Error ? error.message : 'The Fal preview failed.' })
    }
  }

  const cleanup = setInterval(() => {
    const cutoff = Date.now() - 6 * 60 * 60 * 1000
    for (const [id, job] of jobs) if (job.updated < cutoff) jobs.delete(id)
  }, 60 * 60 * 1000)
  cleanup.unref()
  return { handle }
}

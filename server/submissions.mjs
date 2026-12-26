import { constants } from 'node:fs'
import { access, mkdir, rename, rm, statfs, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

const uploadLimit = 32 * 1024 * 1024
const concurrentLimit = 4
const idPattern = /^\/api\/submissions\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/
const mp4 = 'video/mp4'
const webm = 'video/webm'

export function readSubmissionCaption(headers) {
  try {
    const displayName = decodeURIComponent(headers['x-submission-name'] ?? '').trim()
    const city = decodeURIComponent(headers['x-submission-city'] ?? '').trim()
    if (!displayName || displayName.length > 80 || city.length > 80
      || /[\u0000-\u001f\u007f]/.test(displayName + city)) return null
    return { displayName, city: city || null }
  } catch {
    return null
  }
}

function json(response, status, data) {
  response.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(JSON.stringify(data))
}

function matchesContainer(bytes, type) {
  if (type === mp4) return bytes.length >= 12 && bytes.toString('ascii', 4, 8) === 'ftyp'
  return bytes.length >= 8 && bytes.readUInt32BE(0) === 0x1a45dfa3
}

export function createSubmissionsHandler({ directory, allowedOrigin, deliveryPreviewPath, onLocalSubmission }) {
  let activeUploads = 0
  const initialized = mkdir(directory, { recursive: true, mode: 0o700 })
  // Handle startup failure on the request path so the service never reports a receipt for lost data.
  initialized.catch(() => {})

  return async function handleSubmissions(request, response, next) {
    const path = request.url?.split('?')[0]
    const match = path?.match(idPattern)
    const isPreview = path === '/api/preview-submissions' && deliveryPreviewPath
    if (path !== '/healthz' && !match && !isPreview) return next()

    const origin = request.headers.origin
    response.setHeader('Vary', 'Origin')
    if (origin && !allowedOrigin(origin, request)) {
      return json(response, 403, { error: 'This site cannot submit recordings.' })
    }
    if (origin) response.setHeader('Access-Control-Allow-Origin', origin)

    if (isPreview) {
      if (request.method !== 'POST') return json(response, 405, { error: 'Method not allowed.' })
      return json(response, 200, { status: 'preview', deliveryEmailUrl: deliveryPreviewPath })
    }
    if (path === '/healthz' && request.method === 'GET') {
      try {
        await initialized
        await access(directory, constants.W_OK)
        return json(response, 200, { status: 'ok' })
      } catch {
        return json(response, 503, { status: 'storage_unavailable' })
      }
    }
    if (match && request.method === 'OPTIONS') {
      response.writeHead(204, {
        'Access-Control-Allow-Methods': 'PUT, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Submission-Email, X-Submission-Name, X-Submission-City',
      })
      return response.end()
    }
    if (!match || request.method !== 'PUT') return json(response, 405, { error: 'Method not allowed.' })

    const contentType = request.headers['content-type']?.split(';')[0].trim().toLowerCase()
    if (contentType !== mp4 && contentType !== webm) {
      return json(response, 415, { error: 'Submit an MP4 or WebM recording.' })
    }
    const wantsLocalTracking = request.headers['x-submission-mode'] === 'opencv'
    if (wantsLocalTracking && !onLocalSubmission) {
      return json(response, 400, { error: 'OpenCV testing is available on the local server.' })
    }
    const email = request.headers['x-submission-email']?.trim()
    if ((!email && !wantsLocalTracking) || (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)))) {
      return json(response, 422, { error: 'Enter an email address for your delivery.' })
    }
    const caption = request.headers['x-submission-name'] === undefined ? {} : readSubmissionCaption(request.headers)
    if (!caption) return json(response, 422, { error: 'Enter a name and keep both caption fields under 81 characters.' })
    const length = Number(request.headers['content-length'])
    if (length > uploadLimit) return json(response, 413, { error: 'This clip is larger than 32 MB. Try a shorter take.' })
    if (activeUploads >= concurrentLimit) {
      response.setHeader('Retry-After', '10')
      return json(response, 503, { error: 'Uploads are busy. Try Submit again in a moment.' })
    }

    const id = match[1]
    const finalPath = join(directory, id)
    const pendingPath = join(directory, `.${id}.${randomUUID()}.part`)
    const filename = contentType === mp4 ? 'recording.mp4' : 'recording.webm'
    const receipt = () => ({ id, status: 'received', ...(wantsLocalTracking && onLocalSubmission(id, filename)) })
    activeUploads++
    try {
      await initialized
      let alreadyStored = false
      try {
        await access(finalPath)
        alreadyStored = true
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }

      const chunks = []
      let size = 0
      for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        size += chunk.length
        if (size > uploadLimit) {
          response.setHeader('Connection', 'close')
          return json(response, 413, { error: 'This clip is larger than 32 MB. Try a shorter take.' })
        }
        if (!alreadyStored) chunks.push(chunk)
      }
      if (alreadyStored) return json(response, 200, receipt())
      const video = Buffer.concat(chunks, size)
      if (!matchesContainer(video, contentType)) {
        return json(response, 422, { error: 'This recording could not be read. Try a new take.' })
      }
      const { bavail, bsize } = await statfs(directory)
      if (bavail * bsize < uploadLimit * concurrentLimit) {
        return json(response, 507, { error: 'Video storage is full. Please try again later.' })
      }

      await mkdir(pendingPath, { mode: 0o700 })
      const storageOptions = { flag: 'wx', mode: 0o600, flush: true }
      await writeFile(join(pendingPath, filename), video, storageOptions)
      await writeFile(join(pendingPath, 'submission.json'), JSON.stringify({
        id, email: email ?? null, filename, receivedAt: new Date().toISOString(), ...caption,
      }), storageOptions)
      try {
        await rename(pendingPath, finalPath)
      } catch (error) {
        if (error.code === 'EEXIST' || error.code === 'ENOTEMPTY') return json(response, 200, receipt())
        throw error
      }
      return json(response, 201, receipt())
    } catch (error) {
      if (!request.destroyed || request.complete) {
        console.error('Submission could not be saved', error.code ?? error.name)
        return json(response, 503, { error: 'Video storage is unavailable. Please try Submit again.' })
      }
    } finally {
      activeUploads--
      await rm(pendingPath, { recursive: true, force: true }).catch(() => {})
    }
  }
}

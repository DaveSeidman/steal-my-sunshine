import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { createFalClient } from '@fal-ai/client'
import ffmpeg from '@ffmpeg-installer/ffmpeg'
import ffprobe from '@ffprobe-installer/ffprobe'
import pg from 'pg'
import { createStagingAdmin } from './staging-admin.mjs'
import { readSubmissionCaption } from './submissions.mjs'

const execute = promisify(execFile)
const videoModel = 'alibaba/happy-wan/edit-video'
const photoModel = 'alibaba/happy-wan/reference-to-video'
const clayStillModel = 'openai/gpt-image-2/edit'
const modelFor = job => job.request_model ?? (job.source_format === 'photo' ? photoModel : videoModel)
const maxUpload = 32 * 1024 * 1024
const maxOutput = 48 * 1024 * 1024
const validStory = story => story.length <= 400 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(story)
const appOrigin = 'https://daveseidman.github.io'
const digest = token => createHash('sha256').update(token).digest('hex')
const ff = (file, args) => execute(file, args, { timeout: 60_000, maxBuffer: 64 * 1024 })
const json = (response, status, body) => response.writeHead(status, {
  'Content-Type': 'application/json', 'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
}).end(JSON.stringify(body))

export function createHappyWanPilot(env) {
  const invites = new Map(Object.entries(JSON.parse(env.SUNSHINE_PILOT_INVITES ?? '{}')))
  if (!invites.size || !env.FAL_KEY || !env.DATABASE_URL || !env.SUNSHINE_PILOT_ADMIN_HASH) {
    throw new Error('HappyWan pilot requires invites, admin access, Postgres, and fal credentials.')
  }
  const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 4, connectionTimeoutMillis: 5000 })
  pool.on('error', error => console.error('Pilot storage connection:', error.code ?? error.name))
  const fal = createFalClient({ credentials: env.FAL_KEY, retry: { maxRetries: 0 } })
  const initialized = pool.query(`CREATE TABLE IF NOT EXISTS pilot_recordings (
    invite_hash text PRIMARY KEY,
    submission_id uuid NOT NULL,
    source bytea NOT NULL,
    state text NOT NULL DEFAULT 'received',
    request_id text,
    result bytea,
    error text,
    updated_at timestamptz NOT NULL DEFAULT now()
  );
  ALTER TABLE pilot_recordings ADD COLUMN IF NOT EXISTS display_name text;
  ALTER TABLE pilot_recordings ADD COLUMN IF NOT EXISTS city text;
  ALTER TABLE pilot_recordings ADD COLUMN IF NOT EXISTS source_format text NOT NULL DEFAULT 'video';
  ALTER TABLE pilot_recordings ADD COLUMN IF NOT EXISTS request_model text;
  ALTER TABLE pilot_recordings ADD COLUMN IF NOT EXISTS clay_still bytea;
  ALTER TABLE pilot_recordings ADD COLUMN IF NOT EXISTS holiday_story text;
  ALTER TABLE pilot_recordings ADD COLUMN IF NOT EXISTS clay_review boolean NOT NULL DEFAULT false;
  ALTER TABLE pilot_recordings ADD COLUMN IF NOT EXISTS still_attempt integer NOT NULL DEFAULT 1;
  ALTER TABLE pilot_recordings ADD COLUMN IF NOT EXISTS poster_at_start boolean DEFAULT false;`)
  initialized.catch(error => console.error('Pilot storage initialization:', error.code ?? error.name))
  const staging = createStagingAdmin(pool, env, invites, initialized)

  async function update(hash, state, error = null) {
    await pool.query('UPDATE pilot_recordings SET state=$2, error=$3, updated_at=now() WHERE invite_hash=$1',
      [hash, state, error])
  }

  async function queueEdit(job, folder) {
    const input = join(folder, 'original')
    const normalized = join(folder, 'input.mp4')
    await writeFile(input, job.source)
    try {
      await ff(ffmpeg.path, ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe', '-i', input,
        '-t', '12', '-map', '0:v:0', '-an', '-vf',
        "scale='trunc(iw*min(1,854/max(iw,ih))/2)*2':'trunc(ih*min(1,854/max(iw,ih))/2)*2'",
        '-r', '24', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-movflags', '+faststart', normalized])
      const { stdout } = await ff(ffprobe.path, ['-v', 'error', '-show_entries', 'format=duration',
        '-of', 'default=noprint_wrappers=1:nokey=1', normalized])
      if (!Number.isFinite(Number(stdout)) || Number(stdout) < 5.9) throw new Error('Recording outside pilot duration')
    } catch {
      await update(job.invite_hash, 'failed', 'The clip could not be normalized. Contact Dave for another take.')
      return
    }
    const referenceImage = await readFile(new URL('./sun-reference.png', import.meta.url))
    const relighting = await readFile(new URL('../prompts/happy-wan-relighting.txt', import.meta.url), 'utf8')
    const sizing = await readFile(new URL('../prompts/sun-size-continuity.txt', import.meta.url), 'utf8')
    const lifecycle = { lifecycle: { expiresIn: '1d' } }
    const videoUrl = await fal.storage.upload(new File([await readFile(normalized)], 'handoff.mp4', { type: 'video/mp4' }), lifecycle)
    const referenceUrl = await fal.storage.upload(new File([referenceImage], 'sun-reference.png', { type: 'image/png' }), lifecycle)
    await submitJob(job, {
      video_url: videoUrl, resolution: '480p', audio: false,
      reference_image_urls: [referenceUrl],
      prompt: `Find the one prop being actively passed, tossed, juggled, or tapped up, and replace it with a single realistic amber sun. The prop may be a ball, a hacky sack, or a small plush toy. Keep the original people, fixed camera, and framing. Use Image 1 for the sun's surface and color.

RELAY SEAM: The outgoing and incoming shots show opposite halves of one parabolic toss moving from left to right. The apex is at the seam between shots. When the CENTER of the sun crosses either vertical edge, its height is exactly 25% of the frame measured down from the top. At that moment it travels horizontally to the right at roughly 90% of the frame width per second, with zero vertical speed. As a near-edge guide, when the center is 20% of the frame width inside either edge, its height is roughly 27% from the top. Keep the sun at the prop's depth through both handoffs, with the same apparent disk size near the seam. Never send it toward the camera or enlarge it into a foreground wipe.

OPENING (first second): Everyone visible turns their eyes and head toward screen left just before the sun arrives, then tracks it to the catcher. The first player reaches and catches it naturally where the recorded play begins. The sun enters across the LEFT edge at the apex and descends into the catch. This shot shows only the descending right half of the incoming arc. Hide the source prop during the entrance.

PLAY: Follow the prop's actual position and movement, including throws, taps, drops, and pickups. Preserve the recorded gestures, timing, and body motion here, and respect hand, face, and foreground occlusion.

ENDING (final second): The last player makes a small natural release, and everyone follows the sun toward screen right as it leaves. Show only the ascending left half of this toss. The sun rises continuously from the release to its apex at the RIGHT edge, flattening out to a horizontal tangent at the seam. Its center must never descend while it is inside this frame. Let the whole disk clear the right edge before the clip ends. Hide the source prop during the exit. Keep the reactions to small head turns, gaze, and the catch or release gestures. There is only one sun throughout.

LIGHTING: Cast strong moving warm light onto nearby faces, hands, clothing, walls, and floor. Show sun rays where the scene gives them something to catch, and visibly shift cast shadows away from the sun as it moves. Let the spill and shadows fall away as the sun leaves.

${sizing}\n${relighting}`,
    })
  }

  async function queuePhoto(job) {
    const lifecycle = { lifecycle: { expiresIn: '1d' } }
    if (!job.clay_still) {
      const imageUrl = await fal.storage.upload(new File([job.source], 'group.jpg', { type: 'image/jpeg' }), lifecycle)
      await submitJob(job, {
        image_urls: [imageUrl], image_size: { width: 720, height: 1280 },
        quality: 'medium', output_format: 'jpeg',
        prompt: `Create the opening frame of a handmade British clay stop-motion holiday card from Image 1. Rebuild every foreground person as a charming sculpted plasticine puppet with big bead eyes, rounded cheeks and noses, molded hair, soft matte clay, fingerprints and tiny seams. Make expressive original caricatures. Clay puppet styling takes priority over exact facial likeness. Keep the number, general ages, skin tones, hairstyles and distinctive clothes of the intended foreground group. Omit passersby and background faces. Recreate the location from Image 1 using a cozy tabletop miniature set with tactile, painted materials and warm practical light. There must be no photographic skin, hair, or live-action elements.

Frame the group together in a vertical 9:16 frame, far enough back for all faces and empty hands to be in view. Leave clear headroom in the top quarter. Arrange the puppets with room to reach toward each other. Have them look toward the upper left with gently expectant expressions. No Sun, no ball, no captions or drawn motion marks in this still.`,
      }, clayStillModel)
      return
    }

    const reference = await readFile(new URL('./clay-motion-reference.mp4', import.meta.url))
    const [imageUrl, motionUrl] = await Promise.all([
      fal.storage.upload(new File([job.clay_still], 'clay-opening.jpg', { type: 'image/jpeg' }), lifecycle),
      fal.storage.upload(new File([reference], 'clay-motion.mp4', { type: 'video/mp4' }), lifecycle),
    ])
    await submitJob(job, {
      reference_image_urls: [imageUrl], reference_video_urls: [motionUrl],
      resolution: '480p', aspect_ratio: '9:16', audio: false, duration: 6,
      prompt: `Animate Image 1 as the actual opening stage. Preserve its handmade clay puppets, matte plasticine, big bead eyes, sculpted clothing, and painted miniature setting throughout. Use held poses and lively stop-motion timing. Clay character design takes priority over likeness or realism. No photographic faces, live-action elements, or changes to the puppet designs.

Keep the number and ages of the puppets in Image 1, regardless of the count in Video 1. Use Video 1 for the catch and throw beats and adapt them to the set. One person can juggle and then throw the Sun out. A group can pass it between them. Keep their faces and hands visible in a single locked portrait shot.

One small solid amber clay Sun arcs into the shot from screen left, dropping from its apex 15% down the frame into two waiting hands. Each person looks at the Sun. Show the Sun's surface touching the fingers at every catch. It moves with the hands while being held, never ahead of them. On each throw, the thrower swings their hands while the Sun stays in contact. The Sun separates visibly from the fingertips at release, continues in the direction of the hands, and then travels freely in a parabolic path. No drifting prop, hand sliding, or throw with empty hands. Cast little moving patches of warm light onto the set and nearest puppet faces and hands. For the final toss, show the release clearly, then rise to a horizontal right-edge crossing 15% down from the top. Fully clear the right edge. No extra Sun, marks, arrows or words.`,
    })
  }

  async function submitJob(job, input, model = modelFor(job)) {
    await update(job.invite_hash, 'submitting')
    // An interrupted paid submission is reconciled manually to avoid duplicate renders.
    const submission = await fetch(`https://queue.fal.run/${model}`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45_000),
      headers: {
        Authorization: `Key ${env.FAL_KEY}`,
        'Content-Type': 'application/json',
        'X-Fal-Object-Lifecycle-Preference': '{"expiration_duration_seconds":86400}',
      },
      body: JSON.stringify(input),
    })
    if (!submission.ok) throw new Error(`fal queue rejected the request (${submission.status})`)
    const queued = await submission.json()
    if (typeof queued.request_id !== 'string' || !queued.request_id) throw new Error('fal queue returned no request ID')
    await pool.query("UPDATE pilot_recordings SET state='queued', request_id=$2, request_model=$3, updated_at=now() WHERE invite_hash=$1",
      [job.invite_hash, queued.request_id, model])
  }

  async function downloadMedia(source, limit) {
    if (typeof source !== 'string') {
      throw Object.assign(new Error('Missing media URL'), { status: 422 })
    }
    const url = new URL(source)
    if (url.protocol !== 'https:' || !['fal.media', 'fal.run'].some(host => url.hostname === host || url.hostname.endsWith('.' + host))) {
      throw new Error('Unexpected fal output host')
    }
    const output = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30_000) })
    if (!output.ok) throw new Error('Output unavailable')
    const chunks = []
    let length = 0
    for await (const chunk of output.body) {
      length += chunk.length
      if (length > limit) throw new Error('Output too large')
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  }

  async function fetchOutput(job, folder) {
    const model = modelFor(job)
    const { status } = await fal.queue.status(model, { requestId: job.request_id })
    if (status !== 'COMPLETED') {
      await pool.query("UPDATE pilot_recordings SET updated_at=now() WHERE invite_hash=$1 AND state='queued' AND request_id=$2",
        [job.invite_hash, job.request_id])
      return
    }
    const result = await fal.queue.result(model, { requestId: job.request_id })
    if (model === clayStillModel) {
      const still = await downloadMedia(result.data.images?.[0]?.url, 8 * 1024 * 1024)
      if (still[0] !== 0xff || still[1] !== 0xd8 || still[2] !== 0xff) {
        throw Object.assign(new Error('Expected a JPEG clay still'), { status: 422 })
      }
      await pool.query(`UPDATE pilot_recordings SET state=CASE WHEN clay_review THEN 'awaiting_still' ELSE 'received' END, clay_still=$3,
        request_id=NULL, request_model=NULL, updated_at=now()
        WHERE invite_hash=$1 AND state='queued' AND request_id=$2`,
      [job.invite_hash, job.request_id, still])
      return
    }
    const video = await downloadMedia(result.data.video?.url, maxOutput)
    const input = join(folder, 'original')
    const edit = join(folder, 'edit.mp4')
    const final = join(folder, 'final.mp4')
    await writeFile(edit, video)
    if (job.source_format === 'photo') {
      await ff(ffmpeg.path, ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe', '-i', edit,
        '-map', '0:v:0', '-c:v', 'copy', '-an', '-movflags', '+faststart', final])
    } else {
      await writeFile(input, job.source)
      await ff(ffmpeg.path, ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe', '-i', edit,
        '-protocol_whitelist', 'file,pipe', '-i', input, '-map', '0:v:0', '-map', '1:a:0?',
        '-c:v', 'copy', '-c:a', 'aac', '-movflags', '+faststart', '-t', '12', final])
    }
    if (staging) {
      const poster = join(folder, 'poster.jpg')
      const { stdout } = await ff(ffprobe.path, ['-v', 'error', '-show_entries', 'format=duration',
        '-of', 'default=noprint_wrappers=1:nokey=1', final])
      await ff(ffmpeg.path, ['-v', 'error', '-i', final, '-frames:v', '1', poster])
      await pool.query("UPDATE pilot_recordings SET state='ready', result=$2, duration=$3, poster=$4, poster_at_start=true, clay_still=NULL, updated_at=now() WHERE invite_hash=$1",
        [job.invite_hash, await readFile(final), Number(stdout), await readFile(poster)])
    } else {
      await pool.query("UPDATE pilot_recordings SET state='ready', result=$2, clay_still=NULL, updated_at=now() WHERE invite_hash=$1",
        [job.invite_hash, await readFile(final)])
    }
  }

  async function refreshPoster() {
    const { rows: [clip] } = await pool.query(`SELECT submission_id,result FROM pilot_recordings
      WHERE state='ready' AND result IS NOT NULL AND poster_at_start IS FALSE ORDER BY updated_at LIMIT 1`)
    if (!clip) return
    const folder = await mkdtemp(join(tmpdir(), 'sunshine-poster-'))
    let poster
    try {
      const input = join(folder, 'clip.mp4')
      const output = join(folder, 'poster.jpg')
      await writeFile(input, clip.result)
      await ff(ffmpeg.path, ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe', '-i', input, '-frames:v', '1', output])
      poster = await readFile(output)
    } catch (error) {
      console.error('Pilot poster:', error.code ?? error.name)
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
    await pool.query(`UPDATE pilot_recordings SET poster=coalesce($2,poster), poster_at_start=$3
      WHERE submission_id=$1 AND poster_at_start IS FALSE`, [clip.submission_id, poster ?? null, poster ? true : null])
  }

  let running = false
  async function processQueue() {
    if (running) return
    running = true
    try {
      await initialized
      await staging?.initialized
      // Only interrupted preparation can automatically retry. A submitting job needs manual reconciliation.
      const { rows } = await pool.query(`UPDATE pilot_recordings SET state='preparing', updated_at=now()
        WHERE invite_hash=(SELECT invite_hash FROM pilot_recordings WHERE state='received'
          OR (state='preparing' AND updated_at < now() - interval '10 minutes')
          ORDER BY updated_at LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING invite_hash, source, source_format, clay_still`)
      const queued = await pool.query("SELECT invite_hash, request_id, request_model, source, source_format FROM pilot_recordings WHERE state='queued' ORDER BY updated_at LIMIT 2")
      for (const job of [...rows, ...queued.rows]) {
        const folder = await mkdtemp(join(tmpdir(), 'sunshine-pilot-'))
        try {
          if (job.request_id) await fetchOutput(job, folder)
          else if (job.source_format === 'photo') await queuePhoto(job)
          else await queueEdit(job, folder)
        } catch (error) {
          console.error('Pilot media job:', error.status ?? error.code ?? error.name)
          if (job.request_id && [401, 403, 404, 422].includes(error.status)) {
            await update(job.invite_hash, 'failed', 'The provider could not complete this edit.')
          } else if (!job.request_id) {
            await pool.query(`UPDATE pilot_recordings SET
              state=CASE WHEN state='submitting' THEN 'needs_review' ELSE 'failed' END,
              error='Dave needs to review this edit before retrying.', updated_at=now()
              WHERE invite_hash=$1 AND state IN ('preparing','submitting')`, [job.invite_hash])
          }
        } finally {
          await rm(folder, { recursive: true, force: true })
        }
      }
      if (staging) await refreshPoster()
    } catch (error) {
      console.error('Pilot queue:', error.code ?? error.name)
    } finally {
      running = false
    }
  }
  setInterval(() => void processQueue(), 6_000).unref()

  let receiving = 0
  return async function handlePilot(request, response) {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const authorization = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.authorization ?? '')
    const hash = authorization && digest(authorization[1])
    const inviteCode = /^Bearer ([A-Za-z0-9]{7})$/.exec(request.headers.authorization ?? '')?.[1]
    if (request.method === 'GET' && url.pathname === '/healthz') {
      let healthy = false
      try {
        await initialized
        await staging?.initialized
        await pool.query('SELECT 1')
        healthy = true
      } catch { /* Deployment should remain unhealthy if durable storage is unavailable. */ }
      return json(response, healthy ? 200 : 503, { status: healthy ? 'ok' : 'unavailable', mode: 'happywan-pilot' })
    }
    if (await staging?.handle(request, response, url, hash, inviteCode)) return
    const stillPath = url.pathname === '/api/pilot/still'
    if (url.pathname !== '/api/pilot' && url.pathname !== '/api/pilot/result' && !stillPath) return response.writeHead(404).end()
    const origin = request.headers.origin
    if (origin && origin !== appOrigin) return json(response, 403, { error: 'This site cannot submit recordings.' })
    if (origin) response.setHeader('Access-Control-Allow-Origin', origin)
    response.setHeader('Vary', 'Origin')
    if (request.method === 'OPTIONS') return response.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET, POST, PUT',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Submission-ID, X-Submission-Name, X-Submission-City, X-Holiday-Story, X-Clay-Review, X-Replace-Still',
    }).end()

    if (!stillPath && request.method === 'GET' && hash === env.SUNSHINE_PILOT_ADMIN_HASH) {
      await initialized
      if (url.pathname === '/api/pilot/result') {
        const entry = [...invites].find(([, name]) => name === url.searchParams.get('invite'))
        const result = entry && (await pool.query('SELECT result FROM pilot_recordings WHERE invite_hash=$1', [entry[0]])).rows[0]?.result
        if (!result) return json(response, 404, { error: 'The edit is not available.' })
        return response.writeHead(200, { 'Content-Type': 'video/mp4', 'Cache-Control': 'private, no-store',
          'Content-Length': result.length, 'X-Content-Type-Options': 'nosniff' }).end(result)
      }
      const { rows } = await pool.query('SELECT invite_hash, state, request_id, error FROM pilot_recordings')
      return json(response, 200, { entries: rows.map(({ invite_hash, ...row }) => ({ invite: invites.get(invite_hash), ...row })) })
    }
    if ((!stillPath && (request.method !== 'PUT' || url.pathname !== '/api/pilot'))
      || (stillPath && !['GET', 'POST'].includes(request.method))) {
      return json(response, 403, { error: 'This invitation is unavailable.' })
    }
    const recipient = await staging?.lookup(hash, inviteCode)
    const storageHash = recipient ? recipient.legacy_hash ?? recipient.access_hash : invites.has(hash) ? hash : null
    if (!storageHash) {
      return json(response, 403, { error: 'This invitation is unavailable.' })
    }
    if (stillPath) {
      await initialized
      if (request.method === 'POST') {
        let raw = ''
        for await (const chunk of request.iterator({ destroyOnReturn: false })) {
          raw += chunk.toString()
          if (raw.length > 6000) return json(response, 413, { error: 'Request too large.' })
        }
        const fields = new URLSearchParams(raw)
        const action = fields.get('action')
        const attempt = Number(fields.get('attempt'))
        const story = fields.get('story')?.trim() ?? ''
        const displayName = fields.get('name')?.trim() ?? ''
        const city = fields.get('city')?.trim() ?? ''
        if (!validStory(story)) return json(response, 422, { error: 'Keep your holiday story to 400 characters.' })
        if (!['approve', 'retry'].includes(action) || ![1, 2, 3].includes(attempt)) {
          return json(response, 422, { error: 'Choose whether to approve the preview or try another.' })
        }
        if (action === 'approve' && (!displayName || displayName.length > 80 || city.length > 80
          || /[\u0000-\u001f\u007f]/.test(displayName + city))) {
          return json(response, 422, { error: 'Enter a name and keep both caption fields under 81 characters.' })
        }
        const changed = await pool.query(`UPDATE pilot_recordings
          SET state='received', clay_review=$3,
            display_name=CASE WHEN $3 THEN display_name ELSE $4 END,
            city=CASE WHEN $3 THEN city ELSE $5 END,
            clay_still=CASE WHEN $3 THEN NULL ELSE clay_still END,
            holiday_story=CASE WHEN $3 THEN holiday_story ELSE coalesce($6,holiday_story) END,
            still_attempt=still_attempt+CASE WHEN $3 THEN 1 ELSE 0 END, updated_at=now()
          WHERE invite_hash=$1 AND still_attempt=$2 AND state='awaiting_still' AND clay_review
          AND (NOT $3 OR still_attempt<3)`, [storageHash, attempt, action === 'retry', displayName, city, story || null])
        if (changed.rowCount) void processQueue()
      }
      const { rows: [row] } = await pool.query(`SELECT state, still_attempt, clay_review,
        CASE WHEN state='awaiting_still' THEN clay_still END AS clay_still
        FROM pilot_recordings WHERE invite_hash=$1`, [storageHash])
      if (!row) return json(response, 200, { state: 'none' })
      if (!row.clay_review) return json(response, 200, { state: 'accepted' })
      if (row.state === 'failed' || row.state === 'needs_review') return json(response, 200, { state: 'failed' })
      return row.clay_still
        ? json(response, 200, { state: 'review', attempt: row.still_attempt, image: 'data:image/jpeg;base64,' + row.clay_still.toString('base64') })
        : json(response, 200, { state: 'pending' })
    }
    const id = request.headers['x-submission-id']
    if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) {
      return json(response, 400, { error: 'Invalid submission ID.' })
    }
    const type = request.headers['content-type']?.split(';')[0]
    const replacement = request.headers['x-replace-still'] === '1'
    if (!['image/jpeg', 'video/mp4', 'video/webm'].includes(type)) return json(response, 415, { error: 'Choose a JPEG photo, MP4, or WebM.' })
    const caption = readSubmissionCaption(request.headers)
    const clayPhotoReview = type === 'image/jpeg' && request.headers['x-clay-review'] === '1'
    const blankClayCaption = clayPhotoReview && request.headers['x-submission-name'] === ''
      && request.headers['x-submission-city'] === ''
    if (!caption && !blankClayCaption && !(replacement && request.headers['x-submission-name'] === '')) {
      return json(response, 422, { error: 'Enter a name and keep both caption fields under 81 characters.' })
    }
    if (replacement && type !== 'image/jpeg') return json(response, 415, { error: 'Choose a replacement photo.' })
    let story
    try { story = decodeURIComponent(request.headers['x-holiday-story'] ?? '').trim() } catch { story = null }
    if (story === null || !validStory(story)) {
      return json(response, 422, { error: 'Keep your holiday story under 401 characters.' })
    }
    if (Number(request.headers['content-length']) > maxUpload) return json(response, 413, { error: 'This file is larger than 32 MB.' })
    if (receiving >= 2) return json(response, 503, { error: 'Uploads are busy. Try again.' })
    receiving++
    try {
      const chunks = []
      let size = 0
      for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        size += chunk.length
        if (size > maxUpload) {
          response.setHeader('Connection', 'close')
          return json(response, 413, { error: 'This file is larger than 32 MB.' })
        }
        chunks.push(chunk)
      }
      const file = Buffer.concat(chunks)
      const photo = type === 'image/jpeg'
      const readable = photo ? size >= 6 && file[0] === 0xff && file[1] === 0xd8 && file[2] === 0xff
        && file[size - 2] === 0xff && file[size - 1] === 0xd9
        : type === 'video/mp4' ? size >= 12 && file.toString('ascii', 4, 8) === 'ftyp'
          : size >= 8 && file.readUInt32BE(0) === 0x1a45dfa3
      if (!readable) return json(response, 422, { error: 'Could not read this file. Choose another and try again.' })
      await initialized
      if (replacement) {
        await pool.query(`UPDATE pilot_recordings
          SET submission_id=$2, source=$3, display_name=coalesce($4,display_name), city=coalesce($5,city),
            state='received', clay_still=NULL, still_attempt=still_attempt+1, updated_at=now()
          WHERE invite_hash=$1 AND submission_id<>$2 AND state='awaiting_still' AND clay_review AND still_attempt<3`,
          [storageHash, id, file, caption?.displayName ?? null, caption?.city ?? null])
      } else await pool.query(`INSERT INTO pilot_recordings (invite_hash, submission_id, source, display_name, city, source_format, holiday_story, clay_review)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (invite_hash) DO NOTHING`,
      [storageHash, id, file, caption?.displayName ?? null, caption?.city ?? null, photo ? 'photo' : 'video', story || null,
        photo && request.headers['x-clay-review'] === '1'])
      const { rows: [row] } = await pool.query('SELECT submission_id FROM pilot_recordings WHERE invite_hash=$1', [storageHash])
      if (row?.submission_id !== id) return json(response, 409, {
        error: replacement ? 'This preview can no longer be replaced.' : 'This invitation already has a submission.',
      })
      json(response, 202, { id, status: 'received' })
      void processQueue()
    } finally {
      receiving--
    }
  }
}

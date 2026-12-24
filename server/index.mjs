import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { createSubmissionsHandler } from './submissions.mjs'

const directory = process.env.UPLOAD_DIR
const previewOnly = process.env.SUNSHINE_PREVIEW_ONLY === '1'
const pilot = process.env.SUNSHINE_HAPPYWAN_PILOT === '1'
  ? (await import('./happywan-pilot.mjs')).createHappyWanPilot(process.env)
  : undefined
if (!previewOnly && !pilot && !directory) throw new Error('Set UPLOAD_DIR to the private persistent volume for submissions.')

const origin = process.env.FRONTEND_ORIGIN ?? 'https://daveseidman.github.io'
const handle = previewOnly || pilot ? null : createSubmissionsHandler({
  directory: resolve(directory),
  allowedOrigin: candidate => candidate === origin,
})

const port = Number(process.env.PORT ?? 8080)
createServer({ requestTimeout: 120_000 }, (request, response) => {
  if ((request.method === 'GET' || request.method === 'HEAD') && request.url?.split('?', 1)[0] === '/') {
    response.writeHead(302, {
      Location: 'https://daveseidman.github.io/steal-my-sunshine/instructions/',
      'Cache-Control': 'no-store',
    }).end()
    return
  }
  if (pilot) {
    void pilot(request, response).catch(error => {
      console.error('Pilot request:', error.code ?? error.name)
      if (response.headersSent) response.destroy()
      else response.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        .end(JSON.stringify({ error: 'The upload service is unavailable. Try Submit again.' }))
    })
    return
  }
  if (previewOnly) {
    if (request.method === 'GET' && request.url === '/healthz') {
      response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        .end(JSON.stringify({ status: 'ok', mode: 'preview' }))
      return
    }
    response.writeHead(404).end()
    return
  }
  void handle(request, response, () => {
    response.writeHead(404).end()
  })
}).listen(port, '0.0.0.0', () => {
  console.log(`Sunshine uploads listening on port ${port}`)
})

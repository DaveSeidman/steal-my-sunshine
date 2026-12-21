import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { createSubmissionsHandler } from './submissions.mjs'

const directory = process.env.UPLOAD_DIR
if (!directory) throw new Error('Set UPLOAD_DIR to the private persistent volume for submissions.')

const origin = process.env.FRONTEND_ORIGIN ?? 'https://daveseidman.github.io'
const handle = createSubmissionsHandler({
  directory: resolve(directory),
  allowedOrigin: candidate => candidate === origin,
})

const port = Number(process.env.PORT ?? 8080)
createServer({ requestTimeout: 120_000 }, (request, response) => {
  void handle(request, response, () => {
    response.writeHead(404).end()
  })
}).listen(port, '0.0.0.0', () => {
  console.log(`Sunshine uploads listening on port ${port}`)
})

import { defineConfig } from 'vite'
import type { Plugin, Connect } from 'vite'
import basicSsl from '@vitejs/plugin-basic-ssl'
import { loadEnv } from 'vite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSubmissionsHandler } from './server/submissions.mjs'
import { createLocalRelay } from './server/local-relay.mjs'
import { createLocalClayPreview } from './server/local-clay-preview.mjs'

const phoneTesting = process.env.LOCAL_HTTPS === '1'
const pagesBuild = process.env.PAGES_BUILD === '1'
const localServer = { host: phoneTesting ? '0.0.0.0' : '127.0.0.1', port: 8080, strictPort: true }
const previewRoutes: Record<string, string> = {
  '/preview-email-request': '/email-draft.html',
  '/preview-email-response': '/email-draft.html',
  '/instructions': '/invite/index.html',
  '/final': '/relay-preview.html',
  '/watch': '/relay-preview.html',
  '/rehearsal': '/rehearsal.html',
}
const routeRequest: Connect.NextHandleFunction = (request, _response, next) => {
  const url = new URL(request.url ?? '/', 'http://localhost')
  const destination = /^\/user\/[a-z0-9]+(?:-[a-z0-9]+)*\/?$/.test(url.pathname)
    ? '/relay-preview.html' : previewRoutes[url.pathname.replace(/\/$/, '')]
  if (destination) request.url = destination + url.search
  next()
}
const routes: Plugin = {
  name: 'sunshine-preview-routes',
  configureServer(server) { server.middlewares.use(routeRequest) },
  configurePreviewServer(server) {
    if (!pagesBuild) server.middlewares.use(routeRequest)
  },
}

function mountLocalSubmissions(middlewares: Connect.Server, falKey?: string) {
  const directory = join(tmpdir(), 'steal-my-sunshine-submissions')
  const localRelay = createLocalRelay({
    directory,
    password: process.env.SUNSHINE_ADMIN_PASSWORD,
    python: process.env.SUNSHINE_OPENCV_PYTHON,
  })
  const localClay = createLocalClayPreview({
    falKey,
    motionReference: join(process.cwd(), 'server', 'clay-motion-reference.mp4'),
  })
  middlewares.use(localClay.handle)
  middlewares.use(localRelay.handle)
  middlewares.use(createSubmissionsHandler({
    directory,
    deliveryPreviewPath: '/preview-email-response/',
    onLocalSubmission: localRelay.accept,
    allowedOrigin: (origin: string, request: Parameters<Connect.NextHandleFunction>[0]) => {
      const protocol = phoneTesting ? 'https:' : 'http:'
      return origin === `${protocol}//${request.headers.host}`
    },
  }))
}

const submissions = (falKey?: string): Plugin => ({
  name: 'sunshine-local-submissions',
  configureServer(server) { mountLocalSubmissions(server.middlewares, falKey) },
  configurePreviewServer(server) { if (!pagesBuild) mountLocalSubmissions(server.middlewares, falKey) },
})
const input = pagesBuild
  ? { home: 'index.html', relayPreview: 'relay-preview.html', invitation: 'invite/index.html', emailDraft: 'email-draft.html' }
  : {
      home: 'index.html',
      rehearsal: 'rehearsal.html',
      propLab: 'prop-lab.html',
      modelPreview: 'model-preview.html',
      relayPreview: 'relay-preview.html',
      invitation: 'invite/index.html',
      emailDraft: 'email-draft.html',
    }

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
  base: pagesBuild ? '/steal-my-sunshine/' : '/',
  publicDir: pagesBuild ? false : 'public',
  define: {
    __PAGES_BUILD__: JSON.stringify(pagesBuild),
    ...(pagesBuild && { 'import.meta.env.VITE_PILOT_API_ORIGIN': JSON.stringify(
      process.env.VITE_PILOT_API_ORIGIN ?? 'https://steal-my-sunshine-uploads.onrender.com',
    ) }),
  },
  plugins: phoneTesting ? [routes, submissions(env.FAL_KEY), basicSsl()] : [routes, submissions(env.FAL_KEY)],
  build: { rollupOptions: { input } },
  server: localServer,
  preview: localServer,
  }
})

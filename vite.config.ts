import { defineConfig } from 'vite'
import type { Plugin, Connect } from 'vite'
import basicSsl from '@vitejs/plugin-basic-ssl'

const phoneTesting = process.env.LOCAL_HTTPS === '1'
const pagesBuild = process.env.PAGES_BUILD === '1'
const localServer = { host: phoneTesting ? '0.0.0.0' : '127.0.0.1', port: 8080, strictPort: true }
const previewRoutes: Record<string, string> = {
  '/preview-email-request': '/email-draft.html',
  '/preview-email-response': '/email-draft.html',
  '/instructions': '/invite/index.html',
  '/final': '/relay-preview.html',
}
const routeRequest: Connect.NextHandleFunction = (request, _response, next) => {
  const url = new URL(request.url ?? '/', 'http://localhost')
  const destination = previewRoutes[url.pathname.replace(/\/$/, '')]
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
const input = pagesBuild
  ? { relayPreview: 'relay-preview.html', invitation: 'invite/index.html', emailDraft: 'email-draft.html' }
  : {
      rehearsal: 'index.html',
      propLab: 'prop-lab.html',
      modelPreview: 'model-preview.html',
      relayPreview: 'relay-preview.html',
      invitation: 'invite/index.html',
      emailDraft: 'email-draft.html',
    }

export default defineConfig({
  base: pagesBuild ? '/steal-my-sunshine/' : '/',
  publicDir: pagesBuild ? false : 'public',
  define: { __PAGES_BUILD__: JSON.stringify(pagesBuild) },
  plugins: phoneTesting ? [routes, basicSsl()] : [routes],
  build: { rollupOptions: { input } },
  server: localServer,
  preview: localServer,
})

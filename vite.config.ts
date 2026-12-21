import { defineConfig } from 'vite'
import basicSsl from '@vitejs/plugin-basic-ssl'

const phoneTesting = process.env.LOCAL_HTTPS === '1'
const pagesBuild = process.env.PAGES_BUILD === '1'
const localServer = { host: phoneTesting ? '0.0.0.0' : '127.0.0.1', port: 8080, strictPort: true }
const input = pagesBuild
  ? { relayPreview: 'relay-preview.html', invitation: 'invite/index.html' }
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
  plugins: phoneTesting ? [basicSsl()] : [],
  build: { rollupOptions: { input } },
  server: localServer,
  preview: localServer,
})

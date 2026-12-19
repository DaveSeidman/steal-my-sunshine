import { defineConfig } from 'vite'
import basicSsl from '@vitejs/plugin-basic-ssl'

const phoneTesting = process.env.LOCAL_HTTPS === '1'

export default defineConfig({
  plugins: phoneTesting ? [basicSsl()] : [],
  build: { rollupOptions: { input: { rehearsal: 'index.html', propLab: 'prop-lab.html', modelPreview: 'model-preview.html', relayPreview: 'relay-preview.html' } } },
  server: { host: phoneTesting ? '0.0.0.0' : '127.0.0.1', port: 5187, strictPort: true },
})

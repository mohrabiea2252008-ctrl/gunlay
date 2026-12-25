import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Link previews need a full address. Vercel provides the production host at build time.
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL
const absolutePreview = {
  name: 'absolute-preview',
  transformIndexHtml: (html: string) => (host ? html.replace('content="/og.png"', `content="https://${host}/og.png"`) : html),
}

export default defineConfig({ plugins: [react(), absolutePreview], build: { target: 'es2022' } })

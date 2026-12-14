import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    plugins: [
      react(),
      {
        name: 'estatehub-sitemap-directive',
        apply: 'build',
        async closeBundle() {
          const robotsPath = resolve(process.cwd(), 'dist', 'robots.txt')
          const content = await readFile(robotsPath, 'utf8')
          const siteUrl = env.VITE_SITE_URL?.trim()
          let directive = ''
          if (siteUrl) {
            let site: URL
            try {
              site = new URL(siteUrl)
            } catch {
              throw new Error('VITE_SITE_URL must be an absolute URL.')
            }
            if (site.protocol !== 'https:' && site.hostname !== 'localhost') {
              throw new Error('VITE_SITE_URL must use HTTPS outside local development.')
            }
            directive = `Sitemap: ${site.origin}/sitemap.xml`
          }
          await writeFile(robotsPath, content.replace(/^# SITEMAP_DIRECTIVE$/m, directive))
        },
      },
    ],
    server: {
      proxy: {
        '/api': 'http://127.0.0.1:4000',
      },
    },
  }
})

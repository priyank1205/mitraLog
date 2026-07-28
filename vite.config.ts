/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: './',
  // Vite picks the next free port on its own when 5173 is taken, which leaves
  // whatever launched it pointing at the wrong one. Honouring PORT lets the
  // caller decide.
  server: { port: Number(process.env.PORT) || 5173 },
  test: {
    environment: 'node',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.ts'],
  },
})

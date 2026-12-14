import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
import { localRecordingStorage } from './tools/localRecordingStorage.js'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), localRecordingStorage(fileURLToPath(new URL('.', import.meta.url)))],
})

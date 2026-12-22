import { existsSync } from 'node:fs'
import path from 'node:path'
import { BUILD_DIR, BUILT_FUNCTION } from '@constants/env'

export default function globalSetup(): void {
  const missing = [path.join(BUILD_DIR, 'index.html'), BUILT_FUNCTION].filter((f) => !existsSync(f))
  if (missing.length > 0) {
    throw new Error(`Build the app first with "npm run build". Missing: ${missing.join(', ')}`)
  }
}

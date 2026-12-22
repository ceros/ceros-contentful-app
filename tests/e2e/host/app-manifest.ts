import { readFileSync } from 'node:fs'
import { APP_MANIFEST } from '@constants/env'

interface AppManifest {
  functions: { id: string; allowNetworks: string[] }[]
  actions: {
    id: string
    name: string
    functionId: string
    parameters: { id: string; type: string; required: boolean }[]
  }[]
}

const manifest = JSON.parse(readFileSync(APP_MANIFEST, 'utf8')) as AppManifest

const [action] = manifest.actions
const [appFunction] = manifest.functions
export { action, appFunction }

export function isAllowedNetwork(hostname: string): boolean {
  return appFunction.allowNetworks.some((pattern) =>
    pattern.startsWith('*.') ? hostname.endsWith(pattern.slice(1)) : hostname === pattern,
  )
}

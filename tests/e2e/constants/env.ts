import path from 'node:path'

/**
 * The three sites involved, each on its own origin, as in production. The suite answers all
 * of them through request interception, so no server runs. `.test` never resolves.
 */
export const APP_URL = 'https://ceros-app.test/'
export const HOST_URL = 'https://contentful.test/'
export const SITE_URL = 'https://customer-site.test/article'

export const REPO_ROOT = path.resolve(__dirname, '../../..')
export const BUILD_DIR = path.join(REPO_ROOT, 'build')
export const BUILT_FUNCTION = path.join(BUILD_DIR, 'functions/ceros-api.js')
export const APP_MANIFEST = path.join(REPO_ROOT, 'contentful-app-manifest.json')

export const cerosEnv = (): string => process.env.E2E_CEROS_ENV?.trim() || 'latest'
export const cerosApiKey = (): string | undefined =>
  process.env.E2E_CEROS_API_KEY?.trim() || undefined

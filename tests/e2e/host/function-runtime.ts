import { copyFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { CerosUpstream } from '@ceros/upstream'
import { BUILT_FUNCTION } from '@constants/env'
import { action, isAllowedNetwork } from './app-manifest'

type Handler = (event: unknown, context: unknown) => Promise<Record<string, unknown>>

/** Playwright compiles `import()` to `require()`, which cannot load an ES module. */
const nativeImport = new Function('url', 'return import(url)') as (
  url: string,
) => Promise<{ handler: Handler }>

/** The build is an ES module named `.js`, so it is loaded from an `.mjs` copy. */
function loadBuiltFunction(): Promise<{ handler: Handler }> {
  const copy = path.join(mkdtempSync(path.join(tmpdir(), 'ceros-function-')), 'ceros-api.mjs')
  copyFileSync(BUILT_FUNCTION, copy)
  return nativeImport(pathToFileURL(copy).href)
}

/**
 * Runs the built Contentful Function the way Contentful does: with the parameters and the
 * network hosts that contentful-app-manifest.json declares, and no others.
 */
export class FunctionRuntime {
  private readonly module = loadBuiltFunction()

  constructor(private readonly ceros: CerosUpstream) {}

  async invoke(
    parameters: Record<string, unknown>,
    installationParameters: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    this.checkParameters(parameters)
    const { handler } = await this.module
    return handler(
      { type: 'appaction.call', body: parameters, headers: {} },
      {
        spaceId: 'space',
        environmentId: 'master',
        appInstallationParameters: installationParameters,
      },
    )
  }

  /** The function reads the global `fetch`. Returns the call that puts the original back. */
  installFetch(): () => void {
    const original = globalThis.fetch
    globalThis.fetch = (input, init) => {
      const request = new Request(input, init)
      const { hostname } = new URL(request.url)
      if (!isAllowedNetwork(hostname)) {
        return Promise.reject(new Error(`${hostname} is not in the manifest's allowNetworks`))
      }
      return this.ceros.fetch(request)
    }
    return () => {
      globalThis.fetch = original
    }
  }

  private checkParameters(parameters: Record<string, unknown>): void {
    const declared = new Map(action.parameters.map((p) => [p.id, p]))
    for (const [id, value] of Object.entries(parameters)) {
      if (!declared.has(id)) throw new Error(`App Action parameter "${id}" is not in the manifest`)
      if (typeof value !== 'string') throw new Error(`App Action parameter "${id}" is not a string`)
    }
    for (const { id, required } of declared.values()) {
      if (required && !(id in parameters))
        throw new Error(`App Action parameter "${id}" is missing`)
    }
  }
}

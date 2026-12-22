import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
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
async function loadBuiltFunction(): Promise<{ handler: Handler }> {
  const directory = mkdtempSync(path.join(tmpdir(), 'ceros-function-'))
  try {
    const copy = path.join(directory, 'ceros-api.mjs')
    copyFileSync(BUILT_FUNCTION, copy)
    return await nativeImport(pathToFileURL(copy).href)
  } finally {
    rmSync(directory, { recursive: true })
  }
}

/**
 * Runs the built Contentful Function the way Contentful does: with the parameters and the
 * network hosts that contentful-app-manifest.json declares, and no others. What it refuses is
 * recorded in `refused`, because the app can hide the error, and the fixture fails the test on it.
 */
export class FunctionRuntime {
  readonly refused: string[] = []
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
        return Promise.reject(this.refuse(`${hostname} is not in the manifest's allowNetworks`))
      }
      return this.ceros.fetch(request)
    }
    return () => {
      globalThis.fetch = original
    }
  }

  private refuse(reason: string): Error {
    this.refused.push(reason)
    return new Error(reason)
  }

  private checkParameters(parameters: Record<string, unknown>): void {
    const declared = new Map(action.parameters.map((p) => [p.id, p]))
    for (const [id, value] of Object.entries(parameters)) {
      if (!declared.has(id))
        throw this.refuse(`App Action parameter "${id}" is not in the manifest`)
      if (typeof value !== 'string')
        throw this.refuse(`App Action parameter "${id}" is not a string`)
    }
    for (const { id, required } of declared.values()) {
      if (required && !(id in parameters))
        throw this.refuse(`App Action parameter "${id}" is missing`)
    }
  }
}

import type { BrowserContext } from '@playwright/test'
import type { CerosUpstream } from './upstream'

const realFetch = globalThis.fetch

/**
 * A real Ceros dev environment behind the production host names. The app only knows the
 * production hosts, so requests are redirected on the way out, and the environment's own
 * host names are translated back in what comes home.
 */
export class LiveCeros implements CerosUpstream {
  constructor(private readonly env: string) {}

  private toEnv(rawUrl: string): string {
    const url = new URL(rawUrl)
    if (url.hostname === 'rest.ceros.com') url.hostname = `api-${this.env}.dev.flex.cerosdev.com`
    else url.hostname = url.hostname.replace(/\.ceros\.site$/, `.${this.env}.cerosdev.site`)
    // oEmbed carries the experience URL as a parameter.
    const target = url.searchParams.get('url')
    if (target) url.searchParams.set('url', this.toEnv(target))
    return url.href
  }

  private toProduction(text: string): string {
    return text.replaceAll(`.${this.env}.cerosdev.site`, '.ceros.site')
  }

  async fetch(request: Request): Promise<Response> {
    const upstream = await realFetch(this.toEnv(request.url), {
      method: request.method,
      headers: request.headers,
      signal: request.signal,
    })
    const headers = new Headers()
    for (const [name, value] of upstream.headers) {
      if (!/^content-(encoding|length)$/.test(name)) headers.set(name, this.toProduction(value))
    }
    const body = request.method === 'HEAD' ? null : this.toProduction(await upstream.text())
    const response = new Response(body, { status: upstream.status, headers })
    Object.defineProperty(response, 'url', { value: this.toProduction(upstream.url) })
    return response
  }

  async routeBrowser(context: BrowserContext): Promise<void> {
    await context.route(/^https:\/\/[^/]+\.ceros\.site\//, (route) =>
      route.continue({ url: this.toEnv(route.request().url()) }),
    )
  }

  /** Serves an account from a customer's own domain, with the CORS headers that Ceros sends. */
  async addCustomDomain(context: BrowserContext, domain: string, account: string): Promise<void> {
    await context.route(`https://${domain}/**`, async (route) => {
      const url = new URL(route.request().url())
      url.hostname = `${account}.ceros.site`
      const response = await route.fetch({ url: this.toEnv(url.href) })
      const manifest = response.headers()['x-flex-manifest']
      await route.fulfill({
        response,
        headers: {
          ...response.headers(),
          ...(manifest ? { 'x-flex-manifest': this.toProduction(manifest) } : {}),
        },
      })
    })
  }
}

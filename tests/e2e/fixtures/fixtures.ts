import { test as base, expect } from '@playwright/test'
import { LiveCeros } from '@ceros/live-ceros'
import { StubCeros, VALID_API_KEY } from '@ceros/stub-ceros'
import type { CerosUpstream } from '@ceros/upstream'
import { cerosEnv } from '@constants/env'
import { ARTICLE } from '@host/content-types'
import { ContentfulHost } from '@host/contentful-host'
import { FunctionRuntime } from '@host/function-runtime'
import { CerosAppPage } from '@pages/ceros-app.page'
import { CustomerSitePage } from '@pages/customer-site.page'

export { expect }

interface Fixtures {
  upstream: CerosUpstream
  contentful: ContentfulHost
  app: CerosAppPage
  site: CustomerSitePage
}

const withHost = base.extend<Fixtures>({
  contentful: async ({ page, context, upstream }, use) => {
    await upstream.routeBrowser(context)
    const runtime = new FunctionRuntime(upstream)
    const restoreFetch = runtime.installFetch()
    const host = new ContentfulHost(page, runtime)
    await host.start()

    await use(host)

    restoreFetch()
    expect(host.unexpected, 'calls the Contentful host does not know').toEqual([])
    expect(runtime.refused, 'what the app manifest does not allow').toEqual([])
  },
  app: async ({ page }, use) => use(new CerosAppPage(page)),
  site: async ({ page }, use) => use(new CustomerSitePage(page)),
})

/** Installs the app on the customer's own Article content type, as an admin would have. */
export function installOnArticle(host: ContentfulHost, apiKey?: string): void {
  host.contentTypes = [ARTICLE]
  host.entryContentTypeId = ARTICLE.sys.id
  host.installation = {
    parameters: {
      contentTypeId: ARTICLE.sys.id,
      titleFieldId: 'headline',
      urlFieldId: 'cerosLink',
      embedCodeFieldId: 'cerosEmbed',
      ...(apiKey ? { cerosApiKey: apiKey } : {}),
    },
    targetState: null,
  }
}

/** Stubbed Ceros. `contentful` starts installed with a working API key. */
export const test = withHost.extend<{ ceros: StubCeros }>({
  ceros: async ({}, use) => use(new StubCeros()),
  upstream: async ({ ceros }, use) => use(ceros),
  contentful: async ({ contentful }, use) => {
    installOnArticle(contentful, VALID_API_KEY)
    await use(contentful)
  },
})

/** The real Ceros dev environment. No API key, so the picker is only in the stubbed tests. */
export const liveTest = withHost.extend<{ ceros: LiveCeros }>({
  ceros: async ({}, use) => use(new LiveCeros(cerosEnv())),
  upstream: async ({ ceros }, use) => use(ceros),
  contentful: async ({ contentful }, use) => {
    installOnArticle(contentful)
    await use(contentful)
  },
})

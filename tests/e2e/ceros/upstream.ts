import type { BrowserContext } from '@playwright/test'

/** What stands behind the Ceros hosts: the stub, or a real Ceros dev environment. */
export interface CerosUpstream {
  /** Answers a request the Contentful Function makes. */
  fetch(request: Request): Promise<Response>
  /** Answers the requests the browser makes to Ceros hosts. */
  routeBrowser(context: BrowserContext): Promise<void>
}

import type { EmbedStyle } from '@ceros/snippets'
import type { Locator, Page } from '@playwright/test'
import { SITE_URL } from '@constants/env'

/** A customer's web page that prints the embed codes stored in Contentful. */
export class CustomerSitePage {
  constructor(private readonly page: Page) {}

  async publish(...embedCodes: string[]): Promise<void> {
    await this.page.route(SITE_URL, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><title>Article</title><h1>Article</h1>${embedCodes.join('\n')}`,
      }),
    )
    await this.page.goto(SITE_URL)
  }

  /** Experiences drawn inside an iframe, one per embed on the page. */
  iframeExperience(index = 0): Locator {
    return this.page
      .locator('[data-ceros-experience] iframe, iframe.ceros-experience')
      .nth(index)
      .contentFrame()
      .locator('ceros-experience-viewer')
  }

  experience(style: EmbedStyle): Locator {
    return style === 'inline' ? this.inlineExperience : this.iframeExperience()
  }

  /** Experiences drawn into the page itself, through an open shadow root. */
  private get inlineExperience(): Locator {
    return this.page.locator('[data-flex-inline] ceros-experience-viewer')
  }

  embedFrame(index = 0): Locator {
    return this.page.locator('[data-ceros-experience] iframe, iframe.ceros-experience').nth(index)
  }
}

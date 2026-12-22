import type { EmbedStyle } from '@ceros/snippets'
import type { FrameLocator, Locator, Page } from '@playwright/test'

export const STYLE_LABEL = {
  fullHeight: 'Full height',
  scrollable: 'Scrollable',
  inline: 'Inline (embed script) — no iframe',
} as const

/** The Ceros app, inside the frame Contentful gives it. */
export class CerosAppPage {
  readonly frame: FrameLocator
  readonly urlInput: Locator
  readonly picker: ExperiencePickerModule
  readonly config: ConfigModule

  constructor(page: Page) {
    this.frame = page.frameLocator('#app')
    this.urlInput = this.frame.getByPlaceholder('https://account.ceros.site/experience')
    this.picker = new ExperiencePickerModule(
      this.frame.getByRole('dialog', { name: 'Pick a Ceros experience' }),
    )
    this.config = new ConfigModule(this.frame)
  }

  button(name: string): Locator {
    return this.frame.getByRole('button', { name, exact: true })
  }

  text(text: string | RegExp): Locator {
    return this.frame.getByText(text)
  }

  style(style: EmbedStyle): Locator {
    return this.frame.getByRole('radio', { name: STYLE_LABEL[style], exact: true })
  }

  /** The experience in the author's preview, for a style that embeds an iframe. */
  private get iframePreview(): Locator {
    return this.frame
      .locator('[data-ceros-experience] iframe, iframe.ceros-experience')
      .contentFrame()
      .locator('ceros-experience-viewer')
  }

  /** The same for the inline style, which previews in an isolated document. */
  private get inlinePreview(): Locator {
    return this.frame
      .frameLocator('iframe[title="Ceros inline experience preview"]')
      .locator('ceros-experience-viewer')
  }

  preview(style: EmbedStyle): Locator {
    return style === 'inline' ? this.inlinePreview : this.iframePreview
  }

  async link(url: string): Promise<void> {
    await this.urlInput.fill(url)
    await this.button('Link Experience').click()
  }

  async insert(style?: EmbedStyle): Promise<void> {
    if (style) await this.style(style).check()
    await this.button('Insert').click()
  }
}

class ExperiencePickerModule {
  readonly search: Locator
  readonly typeFilter: Locator
  readonly sort: Locator

  constructor(readonly root: Locator) {
    this.search = root.getByPlaceholder(/^Search in /)
    this.typeFilter = root.getByRole('combobox').filter({ hasText: 'All experiences' })
    this.sort = root.getByRole('combobox').filter({ hasText: 'A-Z' })
  }

  folder(name: string): Locator {
    return this.root.getByRole('button', { name, exact: true })
  }

  /** Cards carry the experience name as their title, whatever else they show. */
  card(name: string): Locator {
    return this.root.getByTitle(name, { exact: true })
  }

  get nextPage(): Locator {
    return this.root.getByRole('button', { name: /next/i })
  }

  get cards(): Locator {
    return this.root.locator('button[title]')
  }
}

class ConfigModule {
  readonly contentType: Locator
  readonly titleField: Locator
  readonly urlField: Locator
  readonly embedCodeField: Locator
  readonly assignEditor: Locator
  readonly apiKey: Locator

  constructor(frame: FrameLocator) {
    this.contentType = frame.getByRole('combobox', { name: 'Content Type' })
    this.titleField = frame.getByRole('combobox', { name: 'Title Field' })
    this.urlField = frame.getByRole('combobox', { name: 'URL Field' })
    this.embedCodeField = frame.getByRole('combobox', { name: 'Embed Code Field' })
    this.assignEditor = frame.getByRole('checkbox', { name: /Assign the Ceros app/ })
    this.apiKey = frame.getByRole('textbox', { name: 'Ceros API Key' })
  }
}

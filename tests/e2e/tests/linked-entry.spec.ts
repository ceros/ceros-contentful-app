import { type EmbedStyle, legacyFlexSnippets } from '@ceros/snippets'
import type { StubCeros, StubExperience } from '@ceros/stub-ceros'
import type { ContentfulHost } from '@host/contentful-host'
import { expect, test } from '@fixtures/fixtures'

function store(host: ContentfulHost, experience: StubExperience, embedCode?: string): void {
  host.saved = { headline: experience.name, cerosLink: experience.url, cerosEmbed: embedCode }
}

const storeStyle = (
  host: ContentfulHost,
  ceros: StubCeros,
  type: 'flex' | 'studio',
  style: EmbedStyle,
) => {
  const experience = type === 'flex' ? ceros.spring : ceros.report
  store(host, experience, ceros.codes(experience)[style])
  return experience
}

const STORED: { type: 'flex' | 'studio'; style: EmbedStyle }[] = [
  { type: 'flex', style: 'fullHeight' },
  { type: 'flex', style: 'scrollable' },
  { type: 'flex', style: 'inline' },
  { type: 'studio', style: 'fullHeight' },
  { type: 'studio', style: 'scrollable' },
]

/**
 * The app reads a Flex style from `data-embed-height`, and Flex now writes `data-flex-height`,
 * so it takes a stored Scrollable code for Full height. Remove this once the app reads both.
 */
const FLEX_SCROLLABLE_BUG = 'The app does not recognise the current Flex Scrollable code'
const isFlexScrollable = (type: string, style: EmbedStyle) =>
  type === 'flex' && style === 'scrollable'

test.describe('Reopened entry', () => {
  for (const { type, style } of STORED) {
    test(`previews a stored ${type} ${style} embed`, async ({ contentful, app, ceros }) => {
      const experience = storeStyle(contentful, ceros, type, style)
      await contentful.openEntry()
      await expect(app.preview(style)).toHaveText(experience.name)
    })
  }

  test('unlinks', async ({ contentful, app, ceros }) => {
    storeStyle(contentful, ceros, 'flex', 'fullHeight')
    await contentful.openEntry()
    await app.button('Unlink Experience').click()
    await expect(app.urlInput).toBeVisible()
    await expect
      .poll(() => contentful.saved)
      .toEqual({ headline: undefined, cerosLink: undefined, cerosEmbed: undefined })
  })

  test('unlinking keeps the other fields of the entry', async ({ contentful, app, ceros }) => {
    storeStyle(contentful, ceros, 'flex', 'fullHeight')
    contentful.saved.body = 'My article text'
    await contentful.openEntry()
    await app.button('Unlink Experience').click()
    await expect.poll(() => contentful.saveCount).toBe(1)
    expect(contentful.saved.body).toBe('My article text')
  })

  test('says when the unlinked entry cannot be saved', async ({ contentful, app, ceros }) => {
    storeStyle(contentful, ceros, 'flex', 'fullHeight')
    contentful.failNext('save', 'VersionMismatch')
    await contentful.openEntry()
    await app.button('Unlink Experience').click()
    await expect(app.text(/Couldn't save this entry/)).toBeVisible()
    expect(contentful.saved.cerosLink).toBe(ceros.spring.url)
  })

  for (const state of ['archived', 'deleted'] as const) {
    test(`stays linked when the entry was ${state}`, async ({ contentful, app, ceros }) => {
      storeStyle(contentful, ceros, 'flex', 'fullHeight')
      const stored = { ...contentful.saved }
      await contentful.openEntry()
      await expect(app.preview('fullHeight')).toHaveText(ceros.spring.name)
      contentful.entryState = state
      await app.button('Unlink Experience').click()
      await expect(app.text(/Couldn't save this entry/)).toBeVisible()
      await expect(app.button('Unlink Experience')).toBeEnabled()
      await expect.poll(() => contentful.draft).toEqual(stored)
    })
  }
})

test.describe('Refresh', () => {
  for (const { type, style } of STORED) {
    // A later publish changes the code, so the app has to read the style off the old markup.
    test(`keeps a ${type} ${style} embed in its style`, async ({ contentful, app, ceros }) => {
      test.fail(isFlexScrollable(type, style), FLEX_SCROLLABLE_BUG)
      const experience = storeStyle(contentful, ceros, type, style)
      experience.revision = 2
      const refreshed = ceros.codes(experience)[style]
      await contentful.openEntry()
      await app.button('Refresh Embed Code').click()
      await expect.poll(() => contentful.saveCount).toBe(1)
      expect(contentful.saved.cerosEmbed).toBe(refreshed)
    })
  }

  for (const style of ['fullHeight', 'scrollable', 'inline'] as const) {
    test(`updates a ${style} embed stored before Flex renamed its attributes`, async ({
      contentful,
      app,
      ceros,
    }) => {
      store(contentful, ceros.spring, legacyFlexSnippets(ceros.spring.url)[style])
      await contentful.openEntry()
      await app.button('Refresh Embed Code').click()
      await expect.poll(() => contentful.saveCount).toBe(1)
      expect(contentful.saved.cerosEmbed).toBe(ceros.codes(ceros.spring)[style])
    })
  }

  test('leaves a scrollable embed alone when Ceros offers no scrollable code', async ({
    contentful,
    app,
    ceros,
  }) => {
    test.fail(true, FLEX_SCROLLABLE_BUG)
    storeStyle(contentful, ceros, 'flex', 'scrollable')
    const before = contentful.saved.cerosEmbed
    delete contentful.installation?.parameters.cerosApiKey
    await contentful.openEntry()
    await app.button('Refresh Embed Code').click()
    await expect(app.text(/no Scrollable embed code/)).toBeVisible()
    expect(contentful.saved.cerosEmbed).toBe(before)
  })

  test('changes nothing when the experience is gone', async ({ contentful, app, ceros }) => {
    storeStyle(contentful, ceros, 'flex', 'fullHeight')
    ceros.experiences.length = 0
    await contentful.openEntry()
    await app.button('Refresh Embed Code').click()
    await expect(app.text(/error refreshing the embed code/)).toBeVisible()
    expect(contentful.saveCount).toBe(0)
  })

  test('puts the old code back when the save fails', async ({ contentful, app, ceros }) => {
    storeStyle(contentful, ceros, 'flex', 'fullHeight')
    const before = contentful.saved.cerosEmbed
    ceros.spring.revision = 2
    contentful.failNext('save', 'VersionMismatch')
    await contentful.openEntry()
    await app.button('Refresh Embed Code').click()
    await expect(app.text(/Couldn't save this entry/)).toBeVisible()
    await expect(app.text(/unlinking and relinking/)).toBeHidden()
    expect(contentful.draft.cerosEmbed).toBe(before)
  })

  test('explains a Studio experience linked through a custom domain', async ({
    contentful,
    app,
    ceros,
  }) => {
    const code = ceros.codes(ceros.report).fullHeight
    store(contentful, { ...ceros.report, url: 'https://look.example.com/annual-report' }, code)
    await contentful.openEntry()
    await app.button('Refresh Embed Code').click()
    await expect(app.text(/view\.ceros\.com\/<account>\/annual-report/)).toBeVisible()
    expect(contentful.saveCount).toBe(0)
  })
})

test.describe('Change embed style', () => {
  for (const { type, style } of STORED) {
    test(`starts from the stored ${type} ${style} style`, async ({ contentful, app, ceros }) => {
      test.fail(isFlexScrollable(type, style), FLEX_SCROLLABLE_BUG)
      const experience = storeStyle(contentful, ceros, type, style)
      experience.revision = 2
      await contentful.openEntry()
      await app.button('Change embed style').click()
      await expect(app.style(style)).toBeChecked()
    })
  }

  test('stores the new style', async ({ contentful, app, ceros, site }) => {
    storeStyle(contentful, ceros, 'flex', 'fullHeight')
    await contentful.openEntry()
    await app.button('Change embed style').click()
    await app.style('scrollable').check()
    await app.button('Use this style').click()
    await expect.poll(() => contentful.saveCount).toBe(1)
    expect(contentful.saved.cerosEmbed).toBe(ceros.codes(ceros.spring).scrollable)

    await site.publish(String(contentful.saved.cerosEmbed))
    await expect(site.embedFrame()).toHaveCSS('height', '800px')
  })
})

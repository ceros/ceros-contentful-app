import { type EmbedStyle, flexSnippets } from '@ceros/snippets'
import { TIMEOUTS } from '@constants/timeouts'
import { expect, liveTest as test } from '@fixtures/fixtures'

/**
 * The same app against a real Ceros dev environment. The stubbed specs prove the app works
 * with the Ceros they describe; these prove that the real one still matches.
 */
const EXPERIENCE_URL = 'https://automation.ceros.site/inclusion-and-leadership'
const STYLES: EmbedStyle[] = ['fullHeight', 'inline']

const withoutUrls = (code: string) => code.replace(/https:[^"]*/g, '<url>')

for (const style of STYLES) {
  test(`links a published Flex experience as ${style} and renders it`, async ({
    contentful,
    app,
    site,
  }) => {
    await contentful.openEntry()
    await app.link(EXPERIENCE_URL)
    await app.insert(style)
    await expect(app.button('Unlink Experience')).toBeVisible()
    expect(contentful.saved.cerosLink).toBe(EXPERIENCE_URL)

    await site.publish(String(contentful.saved.cerosEmbed))
    await expect(site.experience(style)).toBeVisible({ timeout: TIMEOUTS.LONG })
  })

  test(`the stub's ${style} code matches the live one`, async ({ contentful, app }) => {
    await contentful.openEntry()
    await app.link(EXPERIENCE_URL)
    await app.insert(style)
    await expect.poll(() => contentful.saveCount).toBe(1)
    expect(withoutUrls(String(contentful.saved.cerosEmbed))).toBe(
      withoutUrls(flexSnippets(EXPERIENCE_URL)[style]),
    )
  })
}

test('finds an experience behind a custom domain', async ({ context, contentful, app, ceros }) => {
  await ceros.addCustomDomain(context, 'look.example.com', 'automation')
  await contentful.openEntry()
  await app.link('https://look.example.com/inclusion-and-leadership')
  await app.insert()
  await expect.poll(() => contentful.saved.cerosLink).toBe(EXPERIENCE_URL)
})

test('refuses an experience that is not there', async ({ contentful, app }) => {
  await contentful.openEntry()
  await app.link('https://automation.ceros.site/e2e-no-such-experience')
  await expect(app.text(/The experience URL is invalid/)).toBeVisible()
})

test('says when Ceros rejects the API key', async ({ contentful, app }) => {
  contentful.installation = {
    parameters: { ...contentful.installation?.parameters, cerosApiKey: 'e2e-invalid-key' },
    targetState: null,
  }
  await contentful.openEntry()
  await app.button('Browse Experiences').click()
  await expect(app.text(/Ceros API key is invalid/)).toBeVisible()
})

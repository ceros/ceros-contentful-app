import type { EmbedStyle } from '@ceros/snippets'
import { cerosApiKey } from '@constants/env'
import { TIMEOUTS } from '@constants/timeouts'
import { expect, liveTest as test } from '@fixtures/fixtures'

/**
 * The same app against a real Ceros dev environment. The stubbed specs prove the app works
 * with the Ceros they describe; these prove that the real one still matches.
 */
const EXPERIENCE_URL = 'https://automation.ceros.site/inclusion-and-leadership'
const STYLES: EmbedStyle[] = ['fullHeight', 'inline']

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

  test(`recognises the live ${style} code as ${style}`, async ({ contentful, app }) => {
    await contentful.openEntry()
    await app.link(EXPERIENCE_URL)
    await app.insert(style)
    await app.button('Change embed style').click()
    await expect(app.style(style)).toBeChecked()
  })
}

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

test('browses the folders of the account', async ({ contentful, app }) => {
  test.skip(!cerosApiKey(), 'E2E_CEROS_API_KEY is not set')
  await contentful.openEntry()
  await app.button('Browse Experiences').click()
  await expect(app.picker.folder('Analytics Experiences')).toBeVisible()
  await app.picker.folder('Analytics Experiences').click()
  await app.picker.card('Analytics Test Experience').first().click()
  await app.insert('fullHeight')
  await expect(app.button('Unlink Experience')).toBeVisible()
  expect(contentful.saved.headline).toBe('Analytics Test Experience')
})

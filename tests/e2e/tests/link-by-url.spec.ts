import { type EmbedStyle, flexSnippets } from '@ceros/snippets'
import { expect, test } from '@fixtures/fixtures'

const FLEX_STYLES: EmbedStyle[] = ['fullHeight', 'inline']

test.describe('Link by URL', () => {
  for (const style of FLEX_STYLES) {
    test(`stores a Flex experience as ${style} and shows it on the site`, async ({
      contentful,
      app,
      ceros,
      site,
    }) => {
      await contentful.openEntry()
      await app.link(ceros.spring.url)
      await expect(app.frame.getByRole('heading', { name: 'Spring launch' })).toBeVisible()
      await app.insert(style)
      await expect(app.button('Unlink Experience')).toBeVisible()

      expect(contentful.saved).toEqual({
        headline: 'Spring launch',
        cerosLink: ceros.spring.url,
        cerosEmbed: ceros.codes(ceros.spring)[style],
      })
      await expect(app.preview(style)).toHaveText('Spring launch')

      await site.publish(String(contentful.saved.cerosEmbed))
      await expect(site.experience(style)).toHaveText('Spring launch')
    })
  }

  test('stores a Studio experience and shows it on the site', async ({
    contentful,
    app,
    ceros,
    site,
  }) => {
    await contentful.openEntry()
    await app.link(ceros.report.url)
    await expect(app.frame.getByRole('heading', { name: 'Annual report' })).toBeVisible()
    await app.insert()
    await expect(app.preview('fullHeight')).toHaveText('Annual report')
    await expect.poll(() => contentful.saveCount).toBe(1)

    expect(contentful.saved).toEqual({
      headline: 'Annual report',
      cerosLink: ceros.report.url,
      cerosEmbed: ceros.codes(ceros.report).fullHeight,
    })
    await site.publish(String(contentful.saved.cerosEmbed))
    await expect(site.iframeExperience()).toHaveText('Annual report')
  })

  test('shows several linked experiences on one page', async ({ contentful, app, ceros, site }) => {
    const stored: string[] = []
    for (const url of [ceros.spring.url, ceros.report.url]) {
      contentful.saved = {}
      await contentful.openEntry()
      await app.link(url)
      await app.insert()
      await expect(app.button('Unlink Experience')).toBeVisible()
      stored.push(String(contentful.saved.cerosEmbed))
    }

    await site.publish(...stored)
    await expect(site.iframeExperience(0)).toHaveText('Spring launch')
    await expect(site.iframeExperience(1)).toHaveText('Annual report')
  })

  test('works without an API key', async ({ contentful, app, ceros }) => {
    delete contentful.installation?.parameters.cerosApiKey
    await contentful.openEntry()
    await app.link(`  ${ceros.spring.url}\n`)
    await app.insert()
    await expect(app.button('Unlink Experience')).toBeVisible()
    expect(contentful.saved.cerosLink).toBe(ceros.spring.url)
  })

  test('goes back without saving', async ({ contentful, app, ceros }) => {
    await contentful.openEntry()
    await app.link(ceros.spring.url)
    await app.button('Back').click()
    await expect(app.urlInput).toBeVisible()
    expect(contentful.saveCount).toBe(0)
  })

  test('offers only the iframe when the Flex manifest cannot be read', async ({
    contentful,
    app,
    ceros,
  }) => {
    ceros.override(/manifest\.v1\.json$/, () => new Response('', { status: 503 }))
    await contentful.openEntry()
    await app.link(ceros.spring.url)
    await expect(app.text(/inline option isn't available/)).toBeVisible()
    await app.insert()
    await expect(app.button('Unlink Experience')).toBeVisible()
    expect(contentful.saved.cerosEmbed).toBe(flexSnippets(ceros.spring.url).fullHeight)
  })

  test('puts the old values back when the save fails, and a retry works', async ({
    contentful,
    app,
    ceros,
  }) => {
    contentful.saved = { headline: 'My own headline' }
    await contentful.openEntry()
    await app.link(ceros.spring.url)
    contentful.failNext('save', 'VersionMismatch')
    await app.insert()
    await expect(app.text(/Couldn't save this entry/)).toBeVisible()
    await expect
      .poll(() => contentful.draft)
      .toEqual({ headline: 'My own headline', cerosLink: undefined, cerosEmbed: undefined })

    await app.insert()
    await expect(app.button('Unlink Experience')).toBeVisible()
    expect(contentful.saved.headline).toBe('Spring launch')
  })
})

test.describe('URLs that cannot be linked', () => {
  test('a URL that is not https', async ({ contentful, app }) => {
    await contentful.openEntry()
    await app.link('http://myaccount.ceros.site/spring-launch')
    await expect(app.text(/beginning with https/)).toBeVisible()
  })

  test('an experience that does not exist', async ({ contentful, app }) => {
    await contentful.openEntry()
    await app.link('https://myaccount.ceros.site/no-such-experience')
    await expect(app.text(/The experience URL is invalid/)).toBeVisible()
  })

  test('a Flex experience that is not published', async ({ contentful, app, ceros }) => {
    ceros.spring.published = false
    await contentful.openEntry()
    await app.link(ceros.spring.url)
    await expect(app.text(/The experience URL is invalid.*is published/)).toBeVisible()
  })

  test('any URL while Contentful cannot run the function', async ({ contentful, app, ceros }) => {
    await contentful.openEntry()
    contentful.failNext('appAction', 'Function timed out')
    await app.link(ceros.spring.url)
    await expect(app.text('Function call failed: Function timed out')).toBeVisible()
    await expect(app.button('Link Experience')).toBeEnabled()
  })
})

test.describe('Custom domains', () => {
  test('an experience path links the canonical address', async ({ contentful, app, ceros }) => {
    ceros.customDomains.set('look.example.com', { experiences: [ceros.spring] })
    await contentful.openEntry()
    await app.link('https://look.example.com/spring-launch')
    await app.insert()
    await expect(app.button('Unlink Experience')).toBeVisible()
    expect(contentful.saved.cerosLink).toBe(ceros.spring.url)
  })

  test('a bare domain links its default experience', async ({ contentful, app, ceros }) => {
    ceros.customDomains.set('look.example.com', { experiences: [], default: ceros.spring })
    await contentful.openEntry()
    await app.link('https://look.example.com')
    await app.insert()
    await expect(app.button('Unlink Experience')).toBeVisible()
    expect(contentful.saved.cerosLink).toBe(ceros.spring.url)
  })

  test('a Studio experience is refused with the address to use', async ({
    contentful,
    app,
    ceros,
  }) => {
    ceros.customDomains.set('look.example.com', { experiences: [ceros.report] })
    await contentful.openEntry()
    await app.link('https://look.example.com/annual-report')
    await expect(app.text(/paste its view\.ceros\.com URL instead/)).toBeVisible()
  })

  test('a site that is not Ceros is refused', async ({ contentful, app }) => {
    await contentful.openEntry()
    await app.link('https://www.example.com')
    await expect(app.text(/Add the experience path/)).toBeVisible()
  })
})

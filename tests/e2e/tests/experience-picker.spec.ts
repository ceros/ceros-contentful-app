import type { EmbedStyle } from '@ceros/snippets'
import type { StubCeros } from '@ceros/stub-ceros'
import type { CerosAppPage } from '@pages/ceros-app.page'
import { expect, test } from '@fixtures/fixtures'

const STYLES: EmbedStyle[] = ['fullHeight', 'scrollable', 'inline']

async function openCampaigns(app: CerosAppPage): Promise<void> {
  await app.button('Browse Experiences').click()
  await app.picker.folder('Marketing').click()
  await app.picker.folder('Campaigns').click()
}

/** A third level. The app asks for two at the start, and for more when a folder is opened. */
function addArchive(ceros: StubCeros): void {
  ceros.folders[0].children[0].children.push({
    resourceId: 'folder-archive',
    name: 'Archive',
    children: [],
  })
  ceros.experiences.push({
    ...ceros.spring,
    name: 'Last year',
    resourceId: 'flex-exp-3',
    folderId: 'folder-archive',
  })
}

test.describe('Experience picker', () => {
  test.beforeEach(({ contentful }) => contentful.openEntry())

  for (const style of STYLES) {
    test(`stores a picked Flex experience as ${style}`, async ({
      contentful,
      app,
      ceros,
      site,
    }) => {
      await openCampaigns(app)
      await app.picker.card('Spring launch').click()
      await app.insert(style)
      await expect(app.button('Unlink Experience')).toBeVisible()

      expect(contentful.saved).toEqual({
        headline: 'Spring launch',
        cerosLink: ceros.spring.url,
        cerosEmbed: ceros.codes(ceros.spring)[style],
      })
      await site.publish(String(contentful.saved.cerosEmbed))
      await expect(site.experience(style)).toHaveText('Spring launch')
    })
  }

  test('stores a picked Studio experience as scrollable', async ({ contentful, app, ceros }) => {
    await openCampaigns(app)
    await app.picker.card('Annual report').click()
    await app.insert('scrollable')
    await expect(app.button('Unlink Experience')).toBeVisible()
    expect(contentful.saved.cerosEmbed).toBe(ceros.codes(ceros.report).scrollable)
  })

  test('searches and sorts through the Ceros API', async ({ app, ceros }) => {
    await openCampaigns(app)
    await expect(app.picker.cards).toHaveCount(2)
    await expect(app.picker.cards.first()).toHaveAttribute('title', 'Spring launch')

    await app.picker.sort.selectOption({ label: 'A-Z' })
    await expect(app.picker.cards.first()).toHaveAttribute('title', 'Annual report')

    await app.picker.search.fill('spring')
    await expect(app.picker.cards).toHaveCount(1)
    await expect(app.picker.card('Spring launch')).toBeVisible()
    expect(ceros.requests.at(-1)).toMatch(/search=spring/)
  })

  test('turns the pages of a long folder in the chosen order', async ({ app, ceros }) => {
    ceros.maxPageSize = 2
    ceros.experiences.push({ ...ceros.spring, name: 'Winter sale', resourceId: 'flex-exp-2' })
    await openCampaigns(app)
    await app.picker.sort.selectOption({ label: 'A-Z' })
    await expect(app.picker.cards.first()).toHaveAttribute('title', 'Annual report')
    await expect(app.picker.cards).toHaveCount(2)

    await app.picker.nextPage.click()
    await expect(app.picker.cards).toHaveCount(1)
    await expect(app.picker.card('Winter sale')).toBeVisible()
    expect(ceros.requests.at(-1)).toMatch(/sort=alphabetical_a_to_z/)
  })

  test('opens a folder that is not in the first answer', async ({ app, ceros }) => {
    addArchive(ceros)
    await openCampaigns(app)
    await app.picker.folder('Archive').click()
    await expect(app.picker.card('Last year')).toBeVisible()
  })

  test('filters by where the experience was made', async ({ app }) => {
    await openCampaigns(app)
    await app.picker.typeFilter.selectOption({ label: 'Created with Studio' })
    await expect(app.picker.cards).toHaveCount(1)
    await expect(app.picker.card('Annual report')).toBeVisible()
  })

  test('leaves out what a site visitor could not open', async ({ app, ceros }) => {
    const variants: [string, Record<string, unknown>, boolean][] = [
      ['Password protected', { isPasswordProtected: true }, true],
      ['SSO protected', { isSSOProtected: true }, true],
      ['Template', { isTemplate: true }, true],
      ['Unpublished', {}, false],
    ]
    for (const [name, listing, published] of variants) {
      const id = name.replace(' ', '-')
      ceros.experiences.push({ ...ceros.spring, name, resourceId: id, listing, published })
    }
    await openCampaigns(app)
    await expect(app.picker.cards).toHaveCount(2)
  })

  test('says when a folder is empty', async ({ app }) => {
    await app.button('Browse Experiences').click()
    await app.picker.folder('Drafts').click()
    await expect(app.text('This folder is empty')).toBeVisible()
  })

  test('goes back through the folders and closes', async ({ contentful, app }) => {
    await openCampaigns(app)
    await app.picker.folder('Back').click()
    await expect(app.picker.folder('Campaigns')).toBeVisible()
    await app.picker.folder('All folders').click()
    await expect(app.picker.folder('Marketing')).toBeVisible()
    await app.picker.folder('Close').click()
    await expect(app.picker.root).toBeHidden()
    expect(contentful.saveCount).toBe(0)
  })
})

test.describe('Experience picker errors', () => {
  test('a key Ceros rejects', async ({ contentful, app }) => {
    contentful.installation = {
      parameters: { ...contentful.installation?.parameters, cerosApiKey: 'wrong-key' },
      targetState: null,
    }
    await contentful.openEntry()
    await app.button('Browse Experiences').click()
    await expect(app.text(/Ceros API key is invalid/)).toBeVisible()
  })

  test('no key', async ({ contentful, app }) => {
    delete contentful.installation?.parameters.cerosApiKey
    await contentful.openEntry()
    await app.button('Browse Experiences').click()
    await expect(app.text(/Ceros API key is not configured/)).toBeVisible()
  })

  test('a folder that cannot be listed', async ({ contentful, app, ceros }) => {
    ceros.override(/\/folders\/.*\/experiences/, () => new Response('down', { status: 500 }))
    await contentful.openEntry()
    await openCampaigns(app)
    await expect(app.text(/Failed to load experiences/)).toBeVisible()
  })

  test('a folder whose own folders cannot be read', async ({ contentful, app, ceros }) => {
    ceros.override(/\/folder-tree\?.*folder=/, () => new Response('down', { status: 500 }))
    await contentful.openEntry()
    await openCampaigns(app)
    await expect(app.text(/Failed to load the folders inside this one/)).toBeVisible()
    await expect(app.picker.cards).toHaveCount(2)
  })

  test('an experience whose embed codes cannot be read', async ({ contentful, app, ceros }) => {
    ceros.override(/\/embed-codes$/, () => new Response('down', { status: 500 }))
    await contentful.openEntry()
    await openCampaigns(app)
    await app.picker.card('Spring launch').click()
    await expect(app.text(/Ceros API error \(500\)/)).toBeVisible()
    await expect(app.picker.card('Annual report')).toBeEnabled()
  })
})

import { VALID_API_KEY } from '@ceros/stub-ceros'
import { flexSnippets } from '@ceros/snippets'
import { ARTICLE } from '@host/content-types'
import { SECRET_MASK } from '@host/contentful-host'
import { expect, test } from '@fixtures/fixtures'

test.describe('First install', () => {
  test.beforeEach(({ contentful }) => {
    contentful.installation = null
  })

  test('creates the default content type, and an entry of it can link an experience', async ({
    contentful,
    app,
    ceros,
    site,
  }) => {
    contentful.contentTypes = []
    await contentful.openConfigScreen()
    await app.config.contentType.selectOption({
      label: ">>> Create new 'Ceros Experience' content type",
    })
    await app.config.apiKey.fill(VALID_API_KEY)

    expect(await contentful.saveConfiguration()).toBe(true)
    expect(contentful.installation).toEqual({
      parameters: {
        contentTypeId: 'cerosExperience',
        titleFieldId: 'title',
        urlFieldId: 'url',
        embedCodeFieldId: 'embedCode',
        cerosApiKey: VALID_API_KEY,
      },
      targetState: { EditorInterface: { cerosExperience: { editors: { position: 0 } } } },
    })

    contentful.entryContentTypeId = 'cerosExperience'
    await contentful.openEntry()
    await app.link(ceros.spring.url)
    await app.insert()
    await expect(app.button('Unlink Experience')).toBeVisible()
    expect(contentful.saved).toEqual({
      title: 'Spring launch',
      url: ceros.spring.url,
      embedCode: flexSnippets(ceros.spring.url).fullHeight,
    })

    await site.publish(String(contentful.saved.embedCode))
    await expect(site.iframeExperience()).toHaveText('Spring launch')
  })

  test('maps an existing content type', async ({ contentful, app }) => {
    contentful.contentTypes = [ARTICLE]
    await contentful.openConfigScreen()
    await app.config.contentType.selectOption({ label: 'Article' })
    await expect(app.config.assignEditor).toBeChecked()
    await app.config.titleField.selectOption({ label: 'Headline' })
    await app.config.urlField.selectOption({ label: 'Ceros link' })
    await app.config.embedCodeField.selectOption({ label: 'Ceros embed' })

    expect(await contentful.saveConfiguration()).toBe(true)
    expect(contentful.installation).toEqual({
      parameters: {
        contentTypeId: 'article',
        titleFieldId: 'headline',
        urlFieldId: 'cerosLink',
        embedCodeFieldId: 'cerosEmbed',
      },
      targetState: { EditorInterface: { article: { editors: { position: 0 } } } },
    })
  })

  test('keeps the editors of other content types', async ({ contentful, app }) => {
    contentful.contentTypes = [ARTICLE]
    const page = { editors: { position: 2 } }
    contentful.installation = { parameters: {}, targetState: { EditorInterface: { page } } }
    await contentful.openConfigScreen()
    await app.config.contentType.selectOption({ label: 'Article' })
    await expect(app.config.assignEditor).toBeChecked()
    await app.config.titleField.selectOption({ label: 'Headline' })
    await app.config.urlField.selectOption({ label: 'Ceros link' })
    await app.config.embedCodeField.selectOption({ label: 'Ceros embed' })

    expect(await contentful.saveConfiguration()).toBe(true)
    expect(contentful.installation.targetState).toEqual({
      EditorInterface: { page, article: { editors: { position: 0 } } },
    })
  })

  test('offers each field only where its type fits', async ({ contentful, app }) => {
    contentful.contentTypes = [ARTICLE]
    await contentful.openConfigScreen()
    await app.config.contentType.selectOption({ label: 'Article' })

    await expect(app.config.titleField.getByRole('option')).toHaveText([
      /Select/,
      'Headline',
      'Ceros link',
    ])
    await expect(app.config.urlField.getByRole('option')).toHaveText([
      /Select/,
      'Headline',
      'Ceros link',
    ])
    await expect(app.config.embedCodeField.getByRole('option')).toHaveText([
      /Select/,
      'Ceros embed',
    ])
  })

  test('refuses to install until every field is mapped', async ({ contentful, app }) => {
    contentful.contentTypes = [ARTICLE]
    await contentful.openConfigScreen()
    await app.config.contentType.selectOption({ label: 'Article' })

    expect(await contentful.saveConfiguration()).toBe(false)
    await expect(app.text('All fields must be filled out before saving.')).toBeVisible()
  })

  test('refuses one field used twice', async ({ contentful, app }) => {
    contentful.contentTypes = [ARTICLE]
    await contentful.openConfigScreen()
    await app.config.contentType.selectOption({ label: 'Article' })
    await app.config.titleField.selectOption({ label: 'Headline' })
    await app.config.urlField.selectOption({ label: 'Headline' })
    await app.config.embedCodeField.selectOption({ label: 'Ceros embed' })

    expect(await contentful.saveConfiguration()).toBe(false)
    await expect(app.text(/cannot be the same/)).toBeVisible()
  })

  test('refuses to install when the content type cannot be created', async ({
    contentful,
    app,
  }) => {
    contentful.contentTypes = []
    await contentful.openConfigScreen()
    await app.config.contentType.selectOption({
      label: ">>> Create new 'Ceros Experience' content type",
    })
    contentful.failNext('createContentType', 'Forbidden')

    expect(await contentful.saveConfiguration()).toBe(false)
    await expect(app.text(/error was encountered while creating the content type/)).toBeVisible()
  })
})

test.describe('API key', () => {
  test('saving the screen again keeps the stored key', async ({ contentful, app }) => {
    await contentful.openConfigScreen()
    await expect(app.text(/An API key is already saved/)).toBeVisible()
    await expect(app.config.apiKey).toHaveValue('')

    expect(await contentful.saveConfiguration()).toBe(true)
    expect(contentful.installation?.parameters.cerosApiKey).toBe(VALID_API_KEY)
  })

  test('a new key replaces the stored one', async ({ contentful, app }) => {
    await contentful.openConfigScreen()
    await app.config.apiKey.fill('  rotated-key  ')

    expect(await contentful.saveConfiguration()).toBe(true)
    expect(contentful.installation?.parameters.cerosApiKey).toBe('rotated-key')
    await expect(app.config.apiKey).toHaveValue('')
  })

  test('the stored key never reaches the browser', async ({ contentful, app }) => {
    await contentful.openConfigScreen()
    await expect(app.text(/An API key is already saved/)).toBeVisible()
    await contentful.openEntry()
    await app.button('Browse Experiences').click()
    await app.picker.folder('Marketing').click()
    await app.picker.folder('Campaigns').click()
    await app.picker.card('Spring launch').click()
    await expect(app.button('Insert')).toBeVisible()

    const messages = contentful.sentToApp.join('\n')
    expect(messages).toContain(SECRET_MASK)
    expect(messages).not.toContain(VALID_API_KEY)
  })
})

test.describe('Entry of a wrong setup', () => {
  test('says when the app is not configured', async ({ contentful, app }) => {
    contentful.installation = null
    await contentful.openEntry()
    await expect(app.text(/isn't fully configured/)).toBeVisible()
  })

  test('says when the content type is not the configured one', async ({ contentful, app }) => {
    contentful.entryContentTypeId = 'somethingElse'
    await contentful.openEntry()
    await expect(app.text(/content type of this entry isn't configured/)).toBeVisible()
  })

  test('says when the App Action is missing', async ({ contentful, app, ceros }) => {
    contentful.actionIsInstalled = false
    await contentful.openEntry()
    await app.link(ceros.spring.url)
    await expect(app.text(/CerosApi App Action is not set up/)).toBeVisible()
  })
})

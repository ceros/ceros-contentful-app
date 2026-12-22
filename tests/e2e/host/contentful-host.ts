import type { ConnectMessage, ContentType } from '@contentful/app-sdk'
import path from 'node:path'
import type { Page } from '@playwright/test'
import { APP_URL, BUILD_DIR, HOST_URL } from '@constants/env'
import { action } from './app-manifest'
import type { FunctionRuntime } from './function-runtime'

const LOCALE = 'en-US'
const APP_ID = 'ceros-app'
const API_KEY_PARAMETER = 'cerosApiKey'
/** What Contentful shows the browser in place of a stored Secret parameter. */
export const SECRET_MASK = '••••••••••••'

type Parameters = Record<string, unknown>
type Message = {
  id?: number
  method?: string
  params?: unknown[]
  result?: unknown
  error?: unknown
}
type CmaRequest = { entityType: string; action: string; params: Parameters; payload?: unknown }
type ConfigureResult = { parameters: Parameters; targetState: unknown } | false

const HOST_PAGE = `<!doctype html><title>Contentful</title>
<style>body{margin:0}iframe{border:0;width:100%;height:100vh;display:block}</style>
<iframe id="app" title="Ceros app" src="${APP_URL}"></iframe>
<script>
  const frame = document.getElementById('app')
  window.postToApp = (message) => frame.contentWindow.postMessage(message, '*')
  window.addEventListener('message', async (event) => {
    if (event.source !== frame.contentWindow) return
    const reply = await window.contentfulHost(event.data)
    if (reply) window.postToApp(reply)
  })
</script>`

/**
 * Stands in for the Contentful web app. It frames the built Ceros app and answers the
 * messages the real App SDK inside it sends: entry fields, saves, the install hooks, and
 * the content management calls. Anything the app sends that this does not know is recorded
 * in `unexpected`, and the fixture fails the test on it.
 */
export class ContentfulHost {
  installation: { parameters: Parameters; targetState: unknown } | null = null
  contentTypes: ContentType[] = []
  /** The entry as stored. Unsaved edits live only in `draft`. */
  saved: Record<string, unknown> = {}
  draft: Record<string, unknown> = {}
  /** Contentful drops a save to an archived or deleted entry without failing the call. */
  entryState: 'editable' | 'archived' | 'deleted' = 'editable'
  saveCount = 0
  entryContentTypeId = ''
  actionIsInstalled = true
  readonly unexpected: string[] = []
  /** Every message sent into the browser side of the app. */
  readonly sentToApp: string[] = []

  private location: ConnectMessage['location'] = 'entry-editor'
  private failures = new Map<'save' | 'createContentType' | 'appAction', string>()
  private configureResult: ((result: ConfigureResult) => void) | null = null
  private appIsReady: (() => void) | null = null

  constructor(
    private readonly page: Page,
    private readonly functions: FunctionRuntime,
  ) {}

  async start(): Promise<void> {
    await this.page.route(HOST_URL, (route) =>
      route.fulfill({ contentType: 'text/html', body: HOST_PAGE }),
    )
    // The built app, because the build is what gets uploaded to Contentful.
    await this.page.route(`${APP_URL}**`, (route) => {
      const { pathname } = new URL(route.request().url())
      return route.fulfill({
        path: path.join(BUILD_DIR, pathname === '/' ? 'index.html' : pathname),
      })
    })
    await this.page.exposeFunction('contentfulHost', (message: Message) => this.receive(message))
  }

  async openConfigScreen(): Promise<void> {
    this.location = 'app-config'
    // Contentful covers the screen until the app says that it is ready.
    const ready = new Promise<void>((resolve) => {
      this.appIsReady = resolve
    })
    await this.page.goto(HOST_URL)
    await ready
  }

  async openEntry(): Promise<void> {
    this.location = 'entry-editor'
    this.draft = { ...this.saved }
    await this.page.goto(HOST_URL)
  }

  /** The next call of this kind fails once, as a version conflict or an outage would. */
  failNext(call: 'save' | 'createContentType' | 'appAction', message: string): void {
    this.failures.set(call, message)
  }

  /** Presses Contentful's own Install or Save button. False when the app refuses. */
  async saveConfiguration(): Promise<boolean> {
    const result = new Promise<ConfigureResult>((resolve) => {
      this.configureResult = resolve
    })
    await this.push('appHook', { stage: 'preInstall', installationRequestId: 'install-1' })
    const configured = await result
    if (configured === false) return false

    this.installation = {
      parameters: this.storeSecret(configured.parameters),
      targetState: configured.targetState,
    }
    await this.push('appHook', {
      stage: 'postInstall',
      installationRequestId: 'install-1',
      err: null,
    })
    return true
  }

  /**
   * Contentful keeps a Secret parameter when its own mask comes back, and drops it when the
   * parameter is left out.
   */
  private storeSecret(parameters: Parameters): Parameters {
    if (parameters[API_KEY_PARAMETER] !== SECRET_MASK) return parameters
    return { ...parameters, [API_KEY_PARAMETER]: this.installation?.parameters[API_KEY_PARAMETER] }
  }

  private visibleParameters(): Parameters | null {
    if (!this.installation) return null
    const { parameters } = this.installation
    return parameters[API_KEY_PARAMETER]
      ? { ...parameters, [API_KEY_PARAMETER]: SECRET_MASK }
      : parameters
  }

  private async push(method: string, ...params: unknown[]): Promise<void> {
    const pushed = { method, params }
    this.sentToApp.push(JSON.stringify(pushed))
    await this.page.evaluate(
      (message) => (window as unknown as { postToApp(m: unknown): void }).postToApp(message),
      pushed,
    )
  }

  private async receive(message: Message): Promise<Message | null> {
    const reply = await this.answer(message)
    if (reply) this.sentToApp.push(JSON.stringify(reply))
    return reply
  }

  private async answer({ id, method, params = [] }: Message): Promise<Message | null> {
    if (method === 'init') return { method: 'connect', params: [this.connectMessage(), []] }
    if (method === 'setActive') return null
    if (method === 'appHookResult') {
      const [{ stage, result }] = params as [{ stage: string; result: ConfigureResult }]
      if (stage === 'preInstall') this.configureResult?.(result)
      return null
    }
    try {
      return { id, result: await this.call(method ?? '', params) }
    } catch (error) {
      return { id, error: { message: error instanceof Error ? error.message : String(error) } }
    }
  }

  private call(method: string, params: unknown[]): unknown {
    switch (method) {
      case 'setValue':
      case 'removeValue': {
        const [field, , value] = params as [string, string, unknown]
        this.draft[field] = method === 'setValue' ? value : undefined
        return value
      }
      case 'callEntryMethod':
        if (params[0] === 'save') return this.save()
        break
      case 'callAppMethod':
        if (params[0] === 'setReady') return this.appIsReady?.()
        if (params[0] === 'getParameters') return this.visibleParameters()
        if (params[0] === 'getCurrentState') return this.installation?.targetState ?? null
        break
      case 'CMAAdapterCall':
        return this.manage(params[0] as CmaRequest)
    }
    return this.reject(`${method} ${JSON.stringify(params)}`)
  }

  private reject(call: string): never {
    this.unexpected.push(call)
    throw new Error(`The Contentful host does not know this call: ${call}`)
  }

  private failIfAsked(call: 'save' | 'createContentType'): void {
    const failure = this.failures.get(call)
    this.failures.delete(call)
    if (failure) throw new Error(failure)
  }

  private save(): void {
    this.failIfAsked('save')
    if (this.entryState !== 'editable') return
    this.saved = { ...this.draft }
    this.saveCount += 1
  }

  private async manage({
    entityType,
    action: verb,
    params,
    payload,
  }: CmaRequest): Promise<unknown> {
    switch (`${entityType}.${verb}`) {
      case 'Entry.get': {
        if (this.entryState === 'deleted') throw new Error('The resource could not be found.')
        const stored = Object.entries(this.saved).filter(([, value]) => value !== undefined)
        return {
          sys: { id: params.entryId, type: 'Entry' },
          fields: Object.fromEntries(stored.map(([field, value]) => [field, { [LOCALE]: value }])),
        }
      }
      case 'ContentType.getMany':
        return { sys: { type: 'Array' }, items: this.contentTypes, total: this.contentTypes.length }
      case 'ContentType.createWithId': {
        this.failIfAsked('createContentType')
        if (this.contentTypes.some((type) => type.sys.id === params.contentTypeId)) {
          return this.reject(
            `${entityType}.${verb} for "${String(params.contentTypeId)}", which exists`,
          )
        }
        const created = {
          ...(payload as ContentType),
          sys: { id: params.contentTypeId, type: 'ContentType', version: 1 },
        }
        this.contentTypes = [...this.contentTypes, created as unknown as ContentType]
        return created
      }
      case 'ContentType.publish':
        return payload
      case 'AppAction.getManyForEnvironment': {
        const installed = {
          sys: { id: action.id, type: 'AppAction', appDefinition: { sys: { id: APP_ID } } },
          name: action.name,
        }
        return { sys: { type: 'Array' }, items: this.actionIsInstalled ? [installed] : [] }
      }
      case 'AppActionCall.createWithResult': {
        if (params.appActionId !== action.id || params.appDefinitionId !== APP_ID) {
          return this.reject(`${entityType}.${verb} ${JSON.stringify(params)}`)
        }
        const failure = this.failures.get('appAction')
        this.failures.delete('appAction')
        if (failure) return { sys: { status: 'failed', error: { message: failure } } }
        const { parameters } = payload as { parameters: Parameters }
        const result = await this.functions.invoke(parameters, this.installation?.parameters ?? {})
        return { sys: { type: 'AppActionCall', status: 'succeeded', result } }
      }
    }
    return this.reject(`${entityType}.${verb}`)
  }

  private connectMessage(): ConnectMessage {
    const type = this.contentTypes.find((t) => t.sys.id === this.entryContentTypeId)
    const byLocale = <T>(value: T) => ({ [LOCALE]: value })
    return {
      id: 'channel-1',
      location: this.location,
      parameters: { installation: this.visibleParameters() ?? {}, instance: {}, invocation: {} },
      locales: {
        default: LOCALE,
        available: [LOCALE],
        names: byLocale('English'),
        fallbacks: {},
        optional: byLocale(false),
        direction: byLocale('ltr'),
      },
      ids: {
        app: APP_ID,
        space: 'space',
        environment: 'master',
        organization: 'organization',
        user: 'user',
        entry: 'entry-1',
        contentType: this.entryContentTypeId,
      },
      initialContentTypes: this.contentTypes,
      contentType: type,
      entry: {
        sys: {
          id: 'entry-1',
          type: 'Entry',
          contentType: {
            sys: { type: 'Link', linkType: 'ContentType', id: this.entryContentTypeId },
          },
        },
      },
      editor: { localeSettings: { mode: 'multi' }, showHiddenFields: false },
      editorInterface: {},
      fieldInfo: (type?.fields ?? []).map((field) => ({
        ...field,
        locales: [LOCALE],
        values: byLocale(this.draft[field.id]),
        isDisabled: byLocale(false),
        schemaErrors: byLocale([]),
      })),
      user: { sys: { id: 'user', type: 'User' }, firstName: 'E2E', lastName: 'Author' },
      hostnames: {},
      uiLanguageLocale: LOCALE,
    } as unknown as ConnectMessage
  }
}

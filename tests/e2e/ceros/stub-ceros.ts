import type { BrowserContext, Route } from '@playwright/test'
import type { CerosUpstream } from './upstream'
import { type EmbedCodes, flexSnippets, studioSnippets } from './snippets'

export const VALID_API_KEY = 'e2e-valid-key'

export interface StubExperience {
  type: 'flex' | 'studio'
  name: string
  resourceId: string
  url: string
  folderId: string
  published: boolean
  revision: number
  /** Extra fields of the REST listing, such as `isPasswordProtected`. */
  listing?: Record<string, unknown>
}

export interface StubFolder {
  resourceId: string
  name: string
  children: StubFolder[]
}

type Responder = () => Response
type CustomDomain = {
  /** Experience slugs the domain serves, and the one its root serves. */
  experiences: StubExperience[]
  default?: StubExperience
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })

const html = (body: string, headers: Record<string, string> = {}, status = 200) =>
  new Response(body, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', ...headers },
  })

const EMBED_SCRIPT = `
  for (const host of document.querySelectorAll('[data-ceros-experience]:not([data-bound])')) {
    host.dataset.bound = 'true'
    const frame = document.createElement('iframe')
    const height = host.dataset.flexHeight ?? host.dataset.embedHeight
    frame.src = host.dataset.cerosExperience
    frame.style.width = '100%'
    frame.style.height = height === 'auto' ? '1200px' : height
    host.append(frame)
  }`

const INLINE_SCRIPT = `
  for (const host of document.querySelectorAll('[data-flex-inline][data-flex-manifest-url]:not([data-bound])')) {
    host.dataset.bound = 'true'
    fetch(host.dataset.flexManifestUrl).then((r) => r.json()).then((manifest) => {
      const viewer = document.createElement('ceros-experience-viewer')
      viewer.style.cssText = 'display:block;height:900px'
      viewer.textContent = manifest.experience.title
      host.attachShadow({ mode: 'open' }).append(viewer)
    })
  }`

/** Ceros as the app sees it: the REST API, published pages, manifests, oEmbed and embed scripts. */
export class StubCeros implements CerosUpstream {
  readonly spring: StubExperience = {
    type: 'flex',
    name: 'Spring launch',
    resourceId: 'flex-exp-1',
    url: 'https://myaccount.ceros.site/spring-launch',
    folderId: 'folder-campaigns',
    published: true,
    revision: 1,
  }
  readonly report: StubExperience = {
    type: 'studio',
    name: 'Annual report',
    resourceId: 'studio-exp-1',
    url: 'https://view.ceros.com/myaccount/annual-report',
    folderId: 'folder-campaigns',
    published: true,
    revision: 1,
  }
  readonly experiences: StubExperience[] = [this.spring, this.report]
  folders: StubFolder[] = [
    {
      resourceId: 'folder-marketing',
      name: 'Marketing',
      children: [{ resourceId: 'folder-campaigns', name: 'Campaigns', children: [] }],
    },
    { resourceId: 'folder-empty', name: 'Drafts', children: [] },
  ]
  /** The most experiences one answer holds, whatever page size the app asks for. */
  maxPageSize = 1000
  readonly customDomains = new Map<string, CustomDomain>()
  /** Every request the function made, as `METHOD url`. */
  readonly requests: string[] = []
  private readonly overrides: { match: RegExp; respond: Responder }[] = []

  /** Answers matching function requests differently from here on. The latest match wins. */
  override(match: RegExp, respond: Responder): void {
    this.overrides.unshift({ match, respond })
  }

  codes({ type, url, revision }: StubExperience): EmbedCodes {
    return type === 'flex' ? flexSnippets(url, revision) : studioSnippets(url, revision)
  }

  manifest(experience: StubExperience): Record<string, unknown> {
    const { hostname, pathname } = new URL(experience.url)
    const { fullHeight, inline } = flexSnippets(experience.url, experience.revision)
    return {
      schemaVersion: '1',
      experience: {
        slug: pathname.slice(1),
        accountSlug: hostname.split('.')[0],
        pageSlug: 'page-1',
        pageNumber: 1,
        experienceResourceId: experience.resourceId,
        title: experience.name,
      },
      deliveryModes: { iframe: { snippet: fullHeight }, inline: { snippet: inline } },
    }
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- the interface is async
  async fetch(request: Request): Promise<Response> {
    const line = `${request.method} ${request.url}`
    this.requests.push(line)
    const override = this.overrides.find(({ match }) => match.test(line))
    if (override) return override.respond()

    const url = new URL(request.url)
    return url.hostname === 'rest.ceros.com' ? this.rest(request, url) : this.player(url)
  }

  private rest(request: Request, url: URL): Response {
    if (request.headers.get('authorization') !== `Bearer ${VALID_API_KEY}`) {
      return json({ message: 'UNAUTHORIZED' }, 401)
    }
    const { pathname, searchParams } = url
    if (pathname === '/accounts/current-account') return json({ accountResourceId: 'account-1' })
    if (pathname === '/accounts/account-1/folder-tree') {
      const depth = Number(searchParams.get('depth'))
      return json({ resources: prune(this.folders, depth) })
    }

    const folderId = /^\/folders\/([^/]+)\/experiences$/.exec(pathname)?.[1]
    if (folderId) return json(this.listing(folderId, searchParams))

    const resourceId = /^\/experiences\/([^/]+)\/embed-codes$/.exec(pathname)?.[1]
    const experience = this.experiences.find((e) => e.resourceId === resourceId)
    if (!experience) return json({ message: 'Not found' }, 404)
    const { fullHeight, scrollable, inline } = this.codes(experience)
    return json({
      viewUrl: experience.url,
      title: experience.name,
      fullHeightEmbedCode: fullHeight,
      scrollableEmbedCode: scrollable,
      inlineEmbedCode: inline,
    })
  }

  private listing(folderId: string, query: URLSearchParams) {
    const search = query.get('search')?.toLowerCase() ?? ''
    const publishedOnly = query.get('filter') === 'published'
    const resources = this.experiences
      .filter((e) => e.folderId === folderId && (e.published || !publishedOnly))
      .filter((e) => e.name.toLowerCase().includes(search))
      .sort((a, b) =>
        query.get('sort') === 'alphabetical_a_to_z' ? a.name.localeCompare(b.name) : 0,
      )
      .map((e) => ({
        resourceId: e.resourceId,
        name: e.name,
        isFlexExperience: e.type === 'flex',
        ...e.listing,
      }))
    const pageSize = Math.min(Number(query.get('pageSize') ?? 10), this.maxPageSize)
    const page = Number(query.get('page') ?? 1)
    const pages = Math.max(1, Math.ceil(resources.length / pageSize))
    const pageUrl = (n: number) =>
      `https://rest.ceros.com/folders/${folderId}/experiences?page=${n}`
    return {
      resources: resources.slice((page - 1) * pageSize, page * pageSize),
      paging: {
        total: resources.length,
        page,
        pages,
        pageSize,
        ...(page < pages ? { next: pageUrl(page + 1) } : {}),
        ...(page > 1 ? { previous: pageUrl(page - 1) } : {}),
      },
    }
  }

  private player(url: URL): Response {
    if (url.pathname === '/oembed') return this.oembed(url.searchParams.get('url') ?? '')
    const pageUrl = url.origin + url.pathname
    const manifestFor = pageUrl.replace(/(\/page-1)?\/manifest\.v1\.json$/, '')
    // Ceros answers 404 for an experience that is not published, as for one that does not exist.
    const experience = this.experiences.find((e) => e.url === manifestFor && e.published)
    if (!experience) return html('<h1>Not found</h1>', {}, 404)
    if (manifestFor !== pageUrl) return json(this.manifest(experience))
    return this.page(experience)
  }

  private page(experience: StubExperience): Response {
    const { type, url, name, resourceId } = experience
    if (type === 'studio') {
      return html(
        `<script>window.cerosContext = { issue: ${JSON.stringify({ name, resourceId })}, whiteLabeling: true };</script>` +
          `<ceros-experience-viewer>${name}</ceros-experience-viewer>`,
      )
    }
    return html(`<ceros-experience-viewer>${name}</ceros-experience-viewer>`, {
      'x-experience-type': 'flex',
      'x-flex-manifest': `${url}/manifest.v1.json`,
    })
  }

  private oembed(pageUrl: string): Response {
    const experience = this.experiences.find((e) => e.url === pageUrl && e.published)
    if (!experience) return json({ message: 'Not found' }, 404)
    const { fullHeight } = this.codes(experience)
    const base = { type: 'rich', version: '1.0', title: experience.name, html: fullHeight }
    // Only Studio names the style; Flex sends no embedType.
    return json(
      experience.type === 'studio' ? { ...base, url: null, embedType: 'full-height' } : base,
    )
  }

  async routeBrowser(context: BrowserContext): Promise<void> {
    await context.route(/^https:\/\//, async (route) => {
      const url = new URL(route.request().url())
      const domain = this.customDomains.get(url.hostname)
      if (domain) return this.customDomain(route, url, domain)
      if (url.hostname === 'assets.ceros.site') {
        const body = url.pathname.endsWith('/flex-client.js') ? INLINE_SCRIPT : EMBED_SCRIPT
        return route.fulfill({ contentType: 'application/javascript', body })
      }
      if (url.pathname === '/scroll-proxy.min.js') {
        return route.fulfill({ contentType: 'application/javascript', body: '' })
      }
      if (url.hostname === 'view.ceros.com' || url.hostname.endsWith('.ceros.site')) {
        return fulfill(route, this.player(url))
      }
      return route.abort('blockedbyclient')
    })
  }

  private async customDomain(route: Route, url: URL, domain: CustomDomain): Promise<void> {
    const path = url.pathname.replace(/\/manifest\.v1\.json$/, '').replace(/\/$/, '')
    const experience = path
      ? domain.experiences.find((e) => new URL(e.url).pathname === path)
      : domain.default
    // A Studio page sends no CORS header, so the browser refuses the read.
    if (experience?.type === 'studio') return route.abort('accessdenied')
    if (!experience) return fulfill(route, html('<h1>Not found</h1>', {}, 404))
    if (url.pathname.endsWith('/manifest.v1.json')) {
      return fulfill(route, json(this.manifest(experience)))
    }
    return fulfill(route, this.page(experience))
  }
}

function prune(folders: StubFolder[], depth: number): StubFolder[] {
  return folders.map((folder) => ({
    ...folder,
    children: depth > 1 ? prune(folder.children, depth - 1) : [],
  }))
}

async function fulfill(route: Route, response: Response): Promise<void> {
  await route.fulfill({
    status: response.status,
    headers: {
      ...Object.fromEntries(response.headers),
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'x-flex-manifest',
    },
    body: await response.text(),
  })
}

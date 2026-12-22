/**
 * The embed codes Ceros hands out, in the shape the live service emits. The Flex ones were
 * read from a published manifest and the embedding guide in December 2026. `revision` stands
 * for a later publish, so a refresh has something new to pick up.
 */
export type EmbedStyle = 'fullHeight' | 'scrollable' | 'inline'
export type EmbedCodes = Partial<Record<EmbedStyle, string>>

const FLEX_ASSETS = 'https://assets.ceros.site/js'

const flexIframe = (url: string, height: string, revision: number) =>
  `<div data-flex-width="100%" data-flex-height="${height}" data-ceros-experience="${url}"></div>\n` +
  `<script src="${FLEX_ASSETS}/embed.v${revision}.js"></script>`

export const flexSnippets = (url: string, revision = 1): Required<EmbedCodes> => ({
  fullHeight: flexIframe(url, 'auto', revision),
  scrollable: flexIframe(url, '800px', revision),
  inline:
    `<div data-flex-inline data-flex-manifest-url="${url}/page-1/manifest.v1.json" data-flex-height="auto" data-ceros-analytics="enabled"></div>\n` +
    `<script src="${FLEX_ASSETS}/flex-client.js?r=${revision}"></script>`,
})

/** The same codes as Flex wrote them until October 2026. Saved entries still hold them. */
export const legacyFlexSnippets = (url: string): Required<EmbedCodes> => {
  const rename = (code: string) =>
    code
      .replace('data-flex-width', 'data-embed-width')
      .replace('data-flex-height', 'data-embed-height')
  const current = flexSnippets(url)
  return {
    fullHeight: rename(current.fullHeight),
    scrollable: rename(current.scrollable),
    inline: rename(current.inline),
  }
}

const studioIframe = (url: string, ratio: string, attributes: string) =>
  `<div style="position:relative;width:auto;padding:0 0 ${ratio}%;height:0" id="studio-experience">` +
  `<iframe allowfullscreen src="${url}" style="position:absolute;top:0;left:0;height:100%;width:100%" ` +
  `frameborder="0" class="ceros-experience" title="studio experience"${attributes}></iframe></div>` +
  `<script type="text/javascript" src="https://view.ceros.com/scroll-proxy.min.js"></script>`

export const studioSnippets = (url: string, revision = 1): EmbedCodes => ({
  fullHeight: studioIframe(url, `${100 + revision}`, ' scrolling="no"'),
  scrollable: studioIframe(url, `${50 + revision}`, ''),
})

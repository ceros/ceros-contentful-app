import type { ContentType } from '@contentful/app-sdk'

export type FieldType = 'Symbol' | 'Text' | 'RichText'

const link = (linkType: string, id: string) => ({ sys: { type: 'Link', linkType, id } })

export function contentType(
  id: string,
  name: string,
  fields: { id: string; name: string; type: FieldType }[],
): ContentType {
  return {
    sys: {
      id,
      type: 'ContentType',
      version: 1,
      space: link('Space', 'space'),
      environment: link('Environment', 'master'),
    },
    name,
    displayField: fields[0].id,
    fields: fields.map((f) => ({ required: false, localized: false, validations: [], ...f })),
  } as unknown as ContentType
}

/** A content type a customer already had, with field names of its own. */
export const ARTICLE = contentType('article', 'Article', [
  { id: 'headline', name: 'Headline', type: 'Symbol' },
  { id: 'cerosLink', name: 'Ceros link', type: 'Symbol' },
  { id: 'cerosEmbed', name: 'Ceros embed', type: 'Text' },
  { id: 'body', name: 'Body', type: 'RichText' },
])

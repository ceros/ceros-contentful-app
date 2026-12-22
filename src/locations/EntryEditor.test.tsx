import { vi, describe, it, expect, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import React from 'react'

vi.mock('@contentful/react-apps-toolkit', () => ({
    useSDK: vi.fn(),
}))

vi.mock('../oembed', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../oembed')>()),
    getExperienceMetadata: vi.fn(),
}))

vi.mock('../vanity', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../vanity')>()),
    resolveVanityToCanonical: vi.fn().mockResolvedValue(null),
}))

vi.mock('../ceros-action', () => ({
    findCerosActionId: vi.fn(),
    callCerosAction: vi.fn(),
}))

import { useSDK } from '@contentful/react-apps-toolkit'
import { callCerosAction, findCerosActionId, type CerosActionResult } from '../ceros-action'
import { resolveVanityToCanonical } from '../vanity'
import Entry from './EntryEditor'

const mockUseSDK = vi.mocked(useSDK)
const mockFindCerosActionId = vi.mocked(findCerosActionId)
const mockCallCerosAction = vi.mocked(callCerosAction)
const mockResolveVanity = vi.mocked(resolveVanityToCanonical)

const baseParameters = {
    contentTypeId: 'cerosExperience',
    titleFieldId: 'title',
    urlFieldId: 'url',
    embedCodeFieldId: 'embedCode',
}

const CEROS_EMBED_CODE =
    '<div class="ceros-experience" style="aspect-ratio:4/3">https://view.ceros.com/account/experience</div>'

const makeMockSdk = (overrides: Record<string, any> = {}) => ({
    parameters: {
        installation: baseParameters,
        ...overrides.parameters,
    },
    entry: {
        fields: {
            title: { getValue: vi.fn().mockReturnValue(''), setValue: vi.fn(), removeValue: vi.fn() },
            url: { getValue: vi.fn().mockReturnValue(''), setValue: vi.fn(), removeValue: vi.fn() },
            embedCode: { getValue: vi.fn().mockReturnValue(''), setValue: vi.fn(), removeValue: vi.fn() },
        },
        save: vi.fn().mockResolvedValue({}),
        getSys: vi.fn().mockReturnValue({ contentType: { sys: { id: 'cerosExperience' } } }),
        ...overrides.entry,
    },
    ...overrides,
})

const makeLinkedSdk = (embedCode: string, title = 'My Experience') => {
    const sdk = makeMockSdk()
    sdk.entry.fields.title.getValue.mockReturnValue(title)
    sdk.entry.fields.embedCode.getValue.mockReturnValue(embedCode)
    return sdk
}

describe('Entry — configuration errors', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('shows a config error when installation parameters are missing', async () => {
        mockUseSDK.mockReturnValue({
            parameters: {
                installation: { contentTypeId: '', titleFieldId: '', urlFieldId: '', embedCodeFieldId: '' },
            },
            entry: {
                fields: {},
                save: vi.fn(),
                getSys: vi.fn().mockReturnValue({ contentType: { sys: { id: '' } } }),
            },
        } as any)

        render(<Entry />)

        expect(screen.getByText(/isn't fully configured/i)).toBeInTheDocument()
    })

    it('shows a content type error when the entry content type does not match', async () => {
        mockUseSDK.mockReturnValue(
            makeMockSdk({
                entry: {
                    fields: {
                        title: { getValue: vi.fn().mockReturnValue('') },
                        url: { getValue: vi.fn().mockReturnValue('') },
                        embedCode: { getValue: vi.fn().mockReturnValue('') },
                    },
                    save: vi.fn(),
                    getSys: vi.fn().mockReturnValue({ contentType: { sys: { id: 'somethingElse' } } }),
                },
            }) as any
        )

        render(<Entry />)

        await waitFor(() => {
            expect(screen.getByText(/isn't configured to use the Ceros app/i)).toBeInTheDocument()
        })
    })
})

describe('Entry — EmptyState (no linked experience)', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockUseSDK.mockReturnValue(makeMockSdk() as any)
    })

    it('renders the URL input form', async () => {
        render(<Entry />)

        await waitFor(() => {
            expect(screen.getByPlaceholderText(/https:\/\/account\.ceros\.site\//i)).toBeInTheDocument()
        })
    })

    it('renders the Link Experience button', async () => {
        render(<Entry />)

        await waitFor(() => {
            expect(screen.getByText('Link Experience')).toBeInTheDocument()
        })
    })

    it('shows a validation error when the pasted value is not an https URL', async () => {
        render(<Entry />)

        const input = await screen.findByPlaceholderText(/https:\/\/account\.ceros\.site\//i)
        fireEvent.change(input, { target: { value: 'not-a-url' } })
        fireEvent.submit(input.closest('form')!)

        await waitFor(() => {
            expect(screen.getByText(/Enter a full experience URL/i)).toBeInTheDocument()
        })
    })

    // An unknown host is no longer rejected on its name — a vanity domain is an
    // arbitrary customer host — so it is attempted and reported on the outcome.
    it('reports an unresolvable host after attempting vanity resolution', async () => {
        mockResolveVanity.mockResolvedValue(null)
        render(<Entry />)

        const input = await screen.findByPlaceholderText(/https:\/\/account\.ceros\.site\//i)
        fireEvent.change(input, { target: { value: 'https://invalid.url/thing' } })
        fireEvent.submit(input.closest('form')!)

        await waitFor(() => {
            expect(screen.getByText(/paste its view\.ceros\.com URL instead/i)).toBeInTheDocument()
        })
        expect(mockResolveVanity).toHaveBeenCalledWith('https://invalid.url/thing')
    })

    it.each(['https://look.example.com', 'https://look.example.com/'])(
        'tells the author to add the experience path when bare domain %s fails',
        async (url) => {
            mockResolveVanity.mockResolvedValue(null)
            render(<Entry />)

            const input = await screen.findByPlaceholderText(/https:\/\/account\.ceros\.site\//i)
            fireEvent.change(input, { target: { value: url } })
            fireEvent.submit(input.closest('form')!)

            await waitFor(() => {
                expect(screen.getByText(/Add the experience path to the URL/i)).toBeInTheDocument()
            })
            expect(screen.getByText(/supported for Flex experiences only/i)).toBeInTheDocument()
            expect(screen.queryByText(/view\.ceros\.com/i)).not.toBeInTheDocument()
        },
    )
})

describe('Entry — EmptyState paste flow', () => {
    let sdk: ReturnType<typeof makeMockSdk>

    const FLEX_MODEL = {
        isFlex: true,
        name: 'Fifth Brass Storm',
        url: 'https://myaccount.ceros.site/flex-experience',
        embedCodes: {
            fullHeight: '<iframe src="https://myaccount.ceros.site/flex-experience"></iframe>',
            inline: '<div data-flex-inline></div>',
        },
    }

    beforeEach(() => {
        vi.clearAllMocks()
        sdk = makeMockSdk()
        mockUseSDK.mockReturnValue(sdk as any)
        mockFindCerosActionId.mockResolvedValue('action-1')
    })

    const pasteAndSubmit = async (url: string) => {
        render(<Entry />)
        const input = await screen.findByPlaceholderText(/https:\/\/account\.ceros\.site\//i)
        fireEvent.change(input, { target: { value: url } })
        fireEvent.submit(input.closest('form')!)
    }

    it('resolves a pasted URL through the function and shows the confirmation screen', async () => {
        mockCallCerosAction.mockResolvedValue({ data: FLEX_MODEL })

        await pasteAndSubmit('https://myaccount.ceros.site/flex-experience')

        await waitFor(() => expect(screen.getByText('Fifth Brass Storm')).toBeInTheDocument())
        expect(mockCallCerosAction).toHaveBeenCalledWith(expect.anything(), 'action-1', {
            action: 'resolveExperience',
            url: 'https://myaccount.ceros.site/flex-experience',
        })
        // Both variants offered → a radio group, not confirm-only.
        expect(screen.getAllByRole('radio')).toHaveLength(2)
    })

    it('renders confirm-only for a Studio paste and does not save until confirmed', async () => {
        mockCallCerosAction.mockResolvedValue({
            data: {
                isFlex: false,
                name: 'Untitled 85',
                url: 'https://view.ceros.com/myaccount/studio-experience',
                embedCodes: { fullHeight: '<div class="ceros-experience"></div>' },
            },
        })

        await pasteAndSubmit('https://view.ceros.com/myaccount/studio-experience/p/1')

        await waitFor(() => expect(screen.getByText('Untitled 85')).toBeInTheDocument())
        expect(screen.queryAllByRole('radio')).toHaveLength(0)
        expect(sdk.entry.save).not.toHaveBeenCalled()

        fireEvent.click(screen.getByRole('button', { name: /^insert$/i }))

        await waitFor(() => expect(sdk.entry.save).toHaveBeenCalled())
        expect(sdk.entry.fields.embedCode.setValue).toHaveBeenCalledWith('<div class="ceros-experience"></div>')
        expect(sdk.entry.fields.url.setValue).toHaveBeenCalledWith('https://view.ceros.com/myaccount/studio-experience')
    })

    it('saves the inline snippet when the author picks the inline variant', async () => {
        mockCallCerosAction.mockResolvedValue({ data: FLEX_MODEL })

        await pasteAndSubmit('https://myaccount.ceros.site/flex-experience')
        await waitFor(() => expect(screen.getByText('Fifth Brass Storm')).toBeInTheDocument())

        fireEvent.click(screen.getByLabelText(/embed script/i))
        fireEvent.click(screen.getByRole('button', { name: /^insert$/i }))

        await waitFor(() =>
            expect(sdk.entry.fields.embedCode.setValue).toHaveBeenCalledWith('<div data-flex-inline></div>')
        )
    })

    it('shows the function error and does not touch the entry when resolution fails', async () => {
        mockCallCerosAction.mockResolvedValue({ error: 'The experience URL is invalid.' })

        await pasteAndSubmit('https://myaccount.ceros.site/flex-experience')

        await waitFor(() => expect(screen.getByText(/experience URL is invalid/i)).toBeInTheDocument())
        expect(sdk.entry.save).not.toHaveBeenCalled()
        expect(sdk.entry.fields.embedCode.setValue).not.toHaveBeenCalled()
    })

    it('clears a stale save error when a fresh URL resolves', async () => {
        const SECOND_MODEL = {
            isFlex: true,
            name: 'Second Brass Storm',
            url: 'https://myaccount.ceros.site/other-flex-experience',
            embedCodes: {
                fullHeight: '<iframe src="https://myaccount.ceros.site/other-flex-experience"></iframe>',
            },
        }
        mockCallCerosAction
            .mockResolvedValueOnce({ data: FLEX_MODEL })
            .mockResolvedValueOnce({ data: SECOND_MODEL })
        sdk.entry.save.mockRejectedValueOnce(new Error('save failed'))

        await pasteAndSubmit('https://myaccount.ceros.site/flex-experience')
        await waitFor(() => expect(screen.getByText('Fifth Brass Storm')).toBeInTheDocument())

        fireEvent.click(screen.getByRole('button', { name: /^insert$/i }))

        await waitFor(() => expect(screen.getByText(/couldn't save this entry/i)).toBeInTheDocument())

        fireEvent.click(screen.getByRole('button', { name: /^back$/i }))

        const input = screen.getByPlaceholderText(/https:\/\/account\.ceros\.site\//i)
        fireEvent.change(input, { target: { value: 'https://myaccount.ceros.site/other-flex-experience' } })
        fireEvent.submit(input.closest('form')!)

        await waitFor(() => expect(screen.getByText('Second Brass Storm')).toBeInTheDocument())
        expect(screen.queryByText(/couldn't save this entry/i)).not.toBeInTheDocument()
    })

    it('restores all three fields and stays unlinked when a paste save fails', async () => {
        mockCallCerosAction.mockResolvedValue({ data: FLEX_MODEL })
        sdk.entry.save.mockRejectedValueOnce(new Error('save failed'))

        await pasteAndSubmit('https://myaccount.ceros.site/flex-experience')
        await waitFor(() => expect(screen.getByText('Fifth Brass Storm')).toBeInTheDocument())

        fireEvent.click(screen.getByRole('button', { name: /^insert$/i }))

        await waitFor(() => expect(screen.getByText(/couldn't save this entry/i)).toBeInTheDocument())

        // All three fields were written with the chosen experience, then rolled
        // back to their prior (empty) values once the save rejected.
        expect(sdk.entry.fields.title.setValue).toHaveBeenCalledWith('Fifth Brass Storm')
        expect(sdk.entry.fields.title.setValue).toHaveBeenLastCalledWith('')
        expect(sdk.entry.fields.url.setValue).toHaveBeenCalledWith('https://myaccount.ceros.site/flex-experience')
        expect(sdk.entry.fields.url.setValue).toHaveBeenLastCalledWith('')
        expect(sdk.entry.fields.embedCode.setValue).toHaveBeenCalledWith(FLEX_MODEL.embedCodes.fullHeight)
        expect(sdk.entry.fields.embedCode.setValue).toHaveBeenLastCalledWith('')

        // Never flipped to the linked view for a write that was never persisted.
        expect(screen.getByText('Fifth Brass Storm')).toBeInTheDocument()
    })

    it('never reaches the function when a non-Ceros host cannot be resolved', async () => {
        mockResolveVanity.mockResolvedValue(null)

        await pasteAndSubmit('https://example.com/not-ceros')

        await waitFor(() =>
            expect(screen.getByText(/couldn't find a published Ceros experience/i)).toBeInTheDocument()
        )
        expect(mockCallCerosAction).not.toHaveBeenCalled()
    })

    // Imitates the vanity worker's fallback: an unknown path serves the default experience,
    // advertising its manifest, and the manifest path serves its HTML.
    it('refuses a misspelled path on a domain that falls back to its default experience', async () => {
        const { resolveVanityToCanonical: realResolve } =
            await vi.importActual<typeof import('../vanity')>('../vanity')
        mockResolveVanity.mockImplementation(realResolve)
        const headers = (values: Record<string, string>) => ({
            get: (name: string) => values[name.toLowerCase()] ?? null,
        })
        vi.stubGlobal(
            'fetch',
            vi.fn(async (_url: string, init?: RequestInit) =>
                init?.method === 'HEAD'
                    ? {
                          ok: true,
                          status: 200,
                          headers: headers({
                              'x-flex-manifest': 'https://myaccount.ceros.site/default-experience/manifest.v1.json',
                          }),
                      }
                    : {
                          ok: true,
                          status: 200,
                          headers: headers({ 'content-type': 'text/html; charset=UTF-8' }),
                          body: null,
                          text: async () => '<!doctype html><html></html>',
                      },
            ),
        )

        try {
            await pasteAndSubmit('https://look.example.com/spring-lanch')

            await waitFor(() =>
                expect(screen.getByText(/Check that the URL is spelled correctly/i)).toBeInTheDocument()
            )
            expect(mockCallCerosAction).not.toHaveBeenCalled()
        } finally {
            vi.unstubAllGlobals()
        }
    })

    it('resolves a vanity URL to its canonical URL before calling the function', async () => {
        mockResolveVanity.mockResolvedValue('https://myaccount.ceros.site/flex-experience')
        mockCallCerosAction.mockResolvedValue({ data: FLEX_MODEL })

        await pasteAndSubmit('https://look.example.com/flex-experience')

        await waitFor(() => expect(mockCallCerosAction).toHaveBeenCalled())
        // The function only ever sees the canonical URL — it cannot fetch the vanity
        // host at all, which is the whole reason the translation happens in the browser.
        expect(mockCallCerosAction).toHaveBeenCalledWith(expect.anything(), 'action-1', {
            action: 'resolveExperience',
            url: 'https://myaccount.ceros.site/flex-experience',
        })
    })

    it.each(['https://look.example.com', 'https://look.example.com/'])(
        'links the default experience when bare domain %s resolves',
        async (url) => {
            mockResolveVanity.mockResolvedValue('https://myaccount.ceros.site/flex-experience')
            mockCallCerosAction.mockResolvedValue({ data: FLEX_MODEL })

            await pasteAndSubmit(url)

            await waitFor(() => expect(screen.getByText('Fifth Brass Storm')).toBeInTheDocument())
            expect(mockCallCerosAction).toHaveBeenCalledWith(expect.anything(), 'action-1', {
                action: 'resolveExperience',
                url: 'https://myaccount.ceros.site/flex-experience',
            })
        },
    )

    it('saves the same entry from a bare domain as from the full experience URL', async () => {
        const canonicalUrl = 'https://myaccount.ceros.site/flex-experience'
        mockResolveVanity.mockResolvedValue(canonicalUrl)
        // Only the canonical URL resolves, so a bare-domain paste that reached the
        // function with anything else would never get to the confirmation screen.
        mockCallCerosAction.mockImplementation(async (_sdk, _id, params) =>
            params.url === canonicalUrl ? { data: FLEX_MODEL } : { error: 'not found' },
        )

        const savedFields = async (url: string) => {
            sdk = makeMockSdk()
            mockUseSDK.mockReturnValue(sdk as any)
            const { unmount } = render(<Entry />)
            const input = await screen.findByPlaceholderText(/https:\/\/account\.ceros\.site\//i)
            fireEvent.change(input, { target: { value: url } })
            fireEvent.submit(input.closest('form')!)

            await waitFor(() => expect(screen.getByText('Fifth Brass Storm')).toBeInTheDocument())
            fireEvent.click(screen.getByRole('button', { name: /^insert$/i }))
            await waitFor(() => expect(sdk.entry.save).toHaveBeenCalled())

            const { title, url: urlField, embedCode } = sdk.entry.fields
            const fields = [title, urlField, embedCode].map((f) => f.setValue.mock.calls)
            unmount()
            return fields
        }

        const fromBareDomain = await savedFields('https://look.example.com')
        const fromFullUrl = await savedFields(canonicalUrl)

        expect(fromBareDomain).toEqual(fromFullUrl)
        expect(fromBareDomain.every((calls) => calls.length > 0)).toBe(true)
    })

    it('does not attempt vanity resolution for a known Ceros host', async () => {
        mockCallCerosAction.mockResolvedValue({ data: FLEX_MODEL })

        await pasteAndSubmit('https://myaccount.ceros.site/flex-experience')

        await waitFor(() => expect(mockCallCerosAction).toHaveBeenCalled())
        // The known-host path must stay request-for-request what it was before vanity
        // domains existed: no manifest probe for view.ceros.com or *.ceros.site.
        expect(mockResolveVanity).not.toHaveBeenCalled()
    })
})

describe('Entry — LinkedState (experience linked)', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('shows the Ceros experience preview for a valid Ceros view.ceros.com embed code', async () => {
        mockUseSDK.mockReturnValue(makeLinkedSdk(CEROS_EMBED_CODE) as any)

        render(<Entry />)

        await waitFor(() => {
            expect(screen.getByText(/A Ceros experience is linked/i)).toBeInTheDocument()
        })
    })

    it('shows the Ceros experience preview for a *.ceros.site embed code', async () => {
        const cerosSiteEmbedCode = '<div>https://myaccount.ceros.site/experience</div>'
        mockUseSDK.mockReturnValue(makeLinkedSdk(cerosSiteEmbedCode) as any)

        render(<Entry />)

        await waitFor(() => {
            expect(screen.getByText(/A Ceros experience is linked/i)).toBeInTheDocument()
        })
    })

    it('shows a warning for non-Ceros embed code', async () => {
        const nonCerosEmbed = '<iframe src="https://example.com/embed"></iframe>'
        mockUseSDK.mockReturnValue(makeLinkedSdk(nonCerosEmbed) as any)

        render(<Entry />)

        await waitFor(() => {
            expect(screen.getByText(/doesn't look like a Ceros experience/i)).toBeInTheDocument()
        })
    })

    it('shows a warning when embed code has ceros-experience class but no view.ceros.com URL', async () => {
        const partialEmbed = '<div class="ceros-experience">https://example.com/something</div>'
        mockUseSDK.mockReturnValue(makeLinkedSdk(partialEmbed) as any)

        render(<Entry />)

        await waitFor(() => {
            expect(screen.getByText(/doesn't look like a Ceros experience/i)).toBeInTheDocument()
        })
    })

    it('renders the Refresh Embed Code button for Ceros experiences', async () => {
        mockUseSDK.mockReturnValue(makeLinkedSdk(CEROS_EMBED_CODE) as any)

        render(<Entry />)

        await waitFor(() => {
            expect(screen.getByText('Refresh Embed Code')).toBeInTheDocument()
        })
    })

    it('clears the three mapped fields when unlinking', async () => {
        const sdk = makeLinkedSdk(CEROS_EMBED_CODE)
        mockUseSDK.mockReturnValue(sdk as any)

        render(<Entry />)

        const unlinkButton = await screen.findByText('Unlink Experience')
        fireEvent.submit(unlinkButton.closest('form')!)

        await waitFor(() => {
            expect(sdk.entry.fields.title.removeValue).toHaveBeenCalled()
            expect(sdk.entry.fields.url.removeValue).toHaveBeenCalled()
            expect(sdk.entry.fields.embedCode.removeValue).toHaveBeenCalled()
        })
    })

})

describe('Entry: LinkedState unlink', () => {
    const STORED = {
        title: 'My Experience',
        url: 'https://view.ceros.com/account/experience',
        embedCode: CEROS_EMBED_CODE,
        body: 'Article body',
    }

    const makeField = (id: string, value: unknown) => {
        const field = {
            id,
            value,
            getValue: () => field.value,
            setValue: async (next: unknown) => {
                field.value = next
            },
            removeValue: async () => {
                field.value = undefined
            },
        }
        return field
    }

    const byLocale = (values: Record<string, unknown>) =>
        Object.fromEntries(
            Object.entries(values)
                .filter(([, value]) => value !== undefined)
                .map(([id, value]) => [id, { 'en-US': value }])
        )

    const renderStored = async (stored: Partial<typeof STORED> = STORED) => {
        const fields = Object.fromEntries(Object.entries(stored).map(([id, value]) => [id, makeField(id, value)]))
        const values = () => Object.fromEntries(Object.entries(fields).map(([id, field]) => [id, field.value]))
        const getEntry = vi.fn(async () => ({ fields: byLocale(values()) }))
        const sdk = makeMockSdk({
            entry: {
                fields,
                save: vi.fn().mockResolvedValue({}),
                getSys: () => ({ id: 'entry-1', contentType: { sys: { id: 'cerosExperience' } } }),
            },
            locales: { default: 'en-US' },
            cma: { entry: { get: getEntry } },
        })
        mockUseSDK.mockReturnValue(sdk as any)
        render(<Entry />)
        await screen.findByRole('button', { name: 'Unlink Experience' })
        return { sdk, values, getEntry }
    }

    const clickUnlink = () => fireEvent.click(screen.getByRole('button', { name: 'Unlink Experience' }))

    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('keeps the value of a field that is not mapped to the app', async () => {
        const { sdk, values } = await renderStored()

        clickUnlink()

        expect(await screen.findByRole('button', { name: 'Link Experience' })).toBeInTheDocument()
        expect(sdk.entry.save).toHaveBeenCalledTimes(1)
        expect(values()).toEqual({ title: undefined, url: undefined, embedCode: undefined, body: 'Article body' })
    })

    it('shows an error, stays linked and restores the values when the save fails', async () => {
        const { sdk, values } = await renderStored()
        sdk.entry.save.mockRejectedValueOnce(new Error('save failed'))

        clickUnlink()

        expect(await screen.findByText(/couldn't save this entry/i)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Unlink Experience' })).toBeEnabled()
        expect(screen.queryByRole('button', { name: 'Link Experience' })).not.toBeInTheDocument()
        expect(values()).toEqual(STORED)
    })

    it('shows an error, stays linked and restores the values when Contentful does not store the change', async () => {
        const { values, getEntry } = await renderStored()
        getEntry.mockResolvedValueOnce({ fields: byLocale(STORED) })

        clickUnlink()

        expect(await screen.findByText(/couldn't save this entry/i)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Unlink Experience' })).toBeEnabled()
        expect(screen.queryByRole('button', { name: 'Link Experience' })).not.toBeInTheDocument()
        expect(values()).toEqual(STORED)
    })

    it('unlinks when the mapped URL field no longer exists on the content type', async () => {
        const { title, embedCode } = STORED
        const { values } = await renderStored({ title, embedCode })

        clickUnlink()

        expect(await screen.findByRole('button', { name: 'Link Experience' })).toBeInTheDocument()
        expect(values()).toEqual({ title: undefined, embedCode: undefined })
    })

    it('does not let a style be applied while the unlink is saving', async () => {
        mockFindCerosActionId.mockResolvedValue('action-1')
        mockCallCerosAction.mockResolvedValue({
            data: { isFlex: false, name: STORED.title, url: STORED.url, embedCodes: { fullHeight: CEROS_EMBED_CODE } },
        })
        const { sdk } = await renderStored()
        fireEvent.click(screen.getByRole('button', { name: /change embed style/i }))
        const useStyle = await screen.findByRole('button', { name: /use this style/i })
        expect(useStyle).toBeEnabled()
        sdk.entry.save.mockReturnValue(new Promise(() => {}))

        clickUnlink()

        await waitFor(() => expect(useStyle).toBeDisabled())
    })
})

describe('Entry — LinkedState refresh and embed style', () => {
    const INLINE_SNIPPET = '<div data-flex-inline data-embed-height="auto"></div>'
    const IFRAME_SNIPPET = '<iframe src="https://myaccount.ceros.site/flex-experience"></iframe>'

    const RESOLVED = {
        isFlex: true,
        name: 'Fifth Brass Storm',
        url: 'https://myaccount.ceros.site/flex-experience',
        embedCodes: { fullHeight: IFRAME_SNIPPET, inline: INLINE_SNIPPET },
    }

    const EMBED_CODES_CALL = [expect.anything(), 'action-1', expect.objectContaining({ action: 'getEmbedCode' })]

    let sdk: ReturnType<typeof makeLinkedSdk>

    const renderLinked = async (storedEmbedCode: string, storedUrl = 'https://myaccount.ceros.site/flex-experience') => {
        sdk = makeLinkedSdk(storedEmbedCode)
        sdk.entry.fields.url.getValue.mockReturnValue(storedUrl)
        mockUseSDK.mockReturnValue(sdk as any)
        render(<Entry />)
        await screen.findByRole('button', { name: /refresh embed code/i })
    }

    beforeEach(() => {
        vi.clearAllMocks()
        mockFindCerosActionId.mockResolvedValue('action-1')
    })

    it('refreshes an inline entry with the inline snippet, never iframe HTML', async () => {
        mockCallCerosAction.mockResolvedValue({ data: RESOLVED })
        await renderLinked(INLINE_SNIPPET)

        fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

        await waitFor(() =>
            expect(sdk.entry.fields.embedCode.setValue).toHaveBeenCalledWith(INLINE_SNIPPET)
        )
        expect(sdk.entry.fields.embedCode.setValue).not.toHaveBeenCalledWith(IFRAME_SNIPPET)
    })

    it('refreshes an iframe entry with the iframe snippet', async () => {
        mockCallCerosAction.mockResolvedValue({ data: RESOLVED })
        await renderLinked(IFRAME_SNIPPET)

        fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

        await waitFor(() =>
            expect(sdk.entry.fields.embedCode.setValue).toHaveBeenCalledWith(IFRAME_SNIPPET)
        )
        expect(sdk.entry.fields.embedCode.setValue).not.toHaveBeenCalledWith(INLINE_SNIPPET)
    })

    it('disables Refresh while Change embed style is still resolving', async () => {
        await renderLinked(IFRAME_SNIPPET)
        mockCallCerosAction.mockReturnValue(new Promise(() => {}))

        fireEvent.click(screen.getByRole('button', { name: /change embed style/i }))

        await waitFor(() => expect(screen.getByRole('button', { name: /refresh embed code/i })).toBeDisabled())
    })

    it('keeps the stored embed code when refresh fails', async () => {
        mockCallCerosAction.mockResolvedValue({ error: 'boom' })
        await renderLinked(INLINE_SNIPPET)

        fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

        await waitFor(() => expect(screen.getByText(/error refreshing/i)).toBeInTheDocument())
        expect(sdk.entry.fields.embedCode.setValue).not.toHaveBeenCalled()
        expect(sdk.entry.save).not.toHaveBeenCalled()
    })

    it('opens the confirmation screen with the current mode preselected via Change embed style', async () => {
        mockCallCerosAction.mockResolvedValue({ data: RESOLVED })
        await renderLinked(INLINE_SNIPPET)

        fireEvent.click(screen.getByRole('button', { name: /change embed style/i }))

        await waitFor(() => expect(screen.getByLabelText(/embed script/i)).toBeChecked())
    })

    it('rewrites the stored code when a different style is confirmed', async () => {
        mockCallCerosAction.mockResolvedValue({ data: RESOLVED })
        await renderLinked(INLINE_SNIPPET)

        fireEvent.click(screen.getByRole('button', { name: /change embed style/i }))
        await waitFor(() => expect(screen.getByLabelText(/full height/i)).toBeInTheDocument())

        fireEvent.click(screen.getByLabelText(/full height/i))
        fireEvent.click(screen.getByRole('button', { name: /use this style/i }))

        await waitFor(() =>
            expect(sdk.entry.fields.embedCode.setValue).toHaveBeenCalledWith(IFRAME_SNIPPET)
        )
    })

    it('preselects Scrollable via Change embed style when the stored code is the scrollable snippet', async () => {
        const SCROLLABLE_SNIPPET =
            '<iframe src="https://myaccount.ceros.site/flex-experience?scrollable=true"></iframe>'
        mockCallCerosAction.mockResolvedValue({
            data: { ...RESOLVED, embedCodes: { ...RESOLVED.embedCodes, scrollable: SCROLLABLE_SNIPPET } },
        })
        await renderLinked(SCROLLABLE_SNIPPET)

        fireEvent.click(screen.getByRole('button', { name: /change embed style/i }))

        await waitFor(() => expect(screen.getByLabelText(/scrollable/i)).toBeChecked())
        expect(screen.getByLabelText(/full height/i)).not.toBeChecked()
    })

    it('preserves an exact-match Scrollable entry on refresh, never full-height', async () => {
        // Restores coverage the scrollable-only-Studio test below doesn't
        // provide: here the model offers BOTH fullHeight and scrollable, and
        // the stored code is byte-identical to the scrollable snippet, so this
        // exercises currentVariant's exact-match branch specifically — the
        // exact-match result must still win over any fallback preference.
        const SCROLLABLE_SNIPPET =
            '<iframe src="https://myaccount.ceros.site/flex-experience?scrollable=true"></iframe>'
        mockCallCerosAction.mockResolvedValue({
            data: { ...RESOLVED, embedCodes: { ...RESOLVED.embedCodes, scrollable: SCROLLABLE_SNIPPET } },
        })
        await renderLinked(SCROLLABLE_SNIPPET)

        fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

        await waitFor(() =>
            expect(sdk.entry.fields.embedCode.setValue).toHaveBeenCalledWith(SCROLLABLE_SNIPPET)
        )
        expect(sdk.entry.fields.embedCode.setValue).not.toHaveBeenCalledWith(IFRAME_SNIPPET)
    })

    it('refreshes a scrollable-only Studio entry with the updated snippet, with no fullHeight variant to fall back on', async () => {
        // Realistic Studio-scrollable shape: resolveViaOembed returns exactly
        // ONE key (scrollable), never a fullHeight key alongside it. The stored
        // code is also byte-DIFFERENT from what's returned, so the exact-match
        // branch of currentVariant can't fire — this is the only case where
        // Refresh does any actual work, and the one the naive
        // "guess fullHeight, else throw" fallback broke.
        const OLD_SCROLLABLE_SNIPPET =
            '<div class="ceros-experience">https://view.ceros.com/myaccount/scrollable-experience</div>'
        const NEW_SCROLLABLE_SNIPPET =
            '<div class="ceros-experience" data-refreshed="true">https://view.ceros.com/myaccount/scrollable-experience</div>'
        mockCallCerosAction.mockResolvedValue({
            data: {
                isFlex: false,
                name: 'Scrollable One',
                url: 'https://view.ceros.com/myaccount/scrollable-experience',
                embedCodes: { scrollable: NEW_SCROLLABLE_SNIPPET },
            },
        })
        await renderLinked(OLD_SCROLLABLE_SNIPPET)

        fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

        await waitFor(() =>
            expect(sdk.entry.fields.embedCode.setValue).toHaveBeenCalledWith(NEW_SCROLLABLE_SNIPPET)
        )
        expect(screen.queryByText(/error refreshing/i)).not.toBeInTheDocument()
    })

    it('never overwrites an inline entry with an iframe snippet when the model is missing inline (degraded resolveExperience response)', async () => {
        // Designed, transient shape: resolveExperience falls back to fullHeight
        // and flags inlineUnavailable when the Flex manifest can't be read (see
        // functions/ceros-api.ts). An inline entry refreshed against this
        // response has no exact match and no inline key to fall back to — it
        // must report that the style is unavailable and leave the stored code
        // alone, rather than silently rewriting the author's inline choice as
        // iframe HTML.
        //
        // The note is the style-unavailable one, NOT the refresh/unlink error:
        // the experience resolved fine here, so telling the author to check
        // that it is still published and to unlink and relink would send them
        // after a problem they do not have.
        mockCallCerosAction.mockResolvedValue({
            data: {
                isFlex: true,
                name: 'Fifth Brass Storm',
                url: 'https://myaccount.ceros.site/flex-experience',
                embedCodes: { fullHeight: IFRAME_SNIPPET },
                inlineUnavailable: true,
            },
        })
        await renderLinked(INLINE_SNIPPET)

        fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

        await waitFor(() => expect(screen.getByText(/no Inline embed code/i)).toBeInTheDocument())
        expect(screen.queryByText(/error refreshing/i)).not.toBeInTheDocument()
        expect(sdk.entry.fields.embedCode.setValue).not.toHaveBeenCalledWith(IFRAME_SNIPPET)
        expect(sdk.entry.save).not.toHaveBeenCalled()
    })

    it('leaves a Flex Scrollable entry untouched when the manifest carries no resourceId', async () => {
        // resolveExperience never returns a scrollable snippet for Flex (the
        // manifest has no scrollable delivery mode), and without a resourceId
        // there is no REST lookup to fall back on. Refresh used to fall back to
        // fullHeight here and report success, silently converting a deliberate
        // Scrollable entry to Full height.
        const FLEX_SCROLLABLE =
            '<div data-embed-width="100%" data-embed-height="800px" data-ceros-experience="https://myaccount.ceros.site/flex-experience"></div>\n' +
            '<script src="https://assets.ceros.site/js/embed.v1.js"></script>'
        mockCallCerosAction.mockResolvedValue({ data: RESOLVED })
        await renderLinked(FLEX_SCROLLABLE)

        fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

        await waitFor(() => expect(screen.getByText(/no Scrollable embed code/i)).toBeInTheDocument())
        expect(sdk.entry.fields.embedCode.setValue).not.toHaveBeenCalled()
        expect(sdk.entry.save).not.toHaveBeenCalled()
        expect(screen.queryByText(/error refreshing/i)).not.toBeInTheDocument()
        expect(mockCallCerosAction).not.toHaveBeenCalledWith(...EMBED_CODES_CALL)
    })

    describe('Flex Scrollable through the REST embed codes', () => {
        const STORED_SCROLLABLE =
            '<div data-embed-width="100%" data-embed-height="800px" data-ceros-experience="https://myaccount.ceros.site/flex-experience"></div>\n' +
            '<script src="https://assets.ceros.site/js/embed.v1.js"></script>'
        const FRESH_SCROLLABLE =
            '<div data-embed-width="100%" data-embed-height="720px" data-ceros-experience="https://myaccount.ceros.site/flex-experience"></div>\n' +
            '<script src="https://assets.ceros.site/js/embed.v2.js"></script>'
        const RESOLVED_WITH_ID = { ...RESOLVED, resourceId: 'exp-123' }

        const mockActions = (embedCodes: () => Promise<CerosActionResult>, resolved: object = RESOLVED_WITH_ID) =>
            mockCallCerosAction.mockImplementation(async (_sdk, _id, params: any) =>
                params.action === 'getEmbedCode' ? embedCodes() : { data: resolved }
            )

        it('saves the scrollable code the API returns for the manifest resourceId', async () => {
            mockActions(async () => ({
                data: { fullHeightEmbedCode: IFRAME_SNIPPET, scrollableEmbedCode: FRESH_SCROLLABLE },
            }))
            await renderLinked(STORED_SCROLLABLE)

            fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

            await waitFor(() => expect(sdk.entry.fields.embedCode.setValue).toHaveBeenCalledWith(FRESH_SCROLLABLE))
            expect(mockCallCerosAction).toHaveBeenCalledWith(expect.anything(), 'action-1', {
                action: 'getEmbedCode',
                resourceId: 'exp-123',
            })
            expect(sdk.entry.save).toHaveBeenCalled()
        })

        it('refreshes a picked Studio Scrollable entry when oEmbed offers only Full height', async () => {
            // A Studio experience offering both iframe styles makes oEmbed return
            // Full height alone, so the scrollable code can only come from REST.
            const studioIframe = (attrs: string) =>
                `<div><iframe src="https://view.ceros.com/myaccount/studio-experience" class="ceros-experience" ${attrs}></iframe></div>`
            const FRESH_STUDIO_SCROLLABLE = studioIframe('title="new"')
            mockActions(async () => ({ data: { scrollableEmbedCode: FRESH_STUDIO_SCROLLABLE } }), {
                isFlex: false,
                name: 'Studio Experience',
                url: 'https://view.ceros.com/myaccount/studio-experience',
                embedCodes: { fullHeight: studioIframe('scrolling="no"') },
                resourceId: 'studio-exp-1',
            })
            await renderLinked(studioIframe('title="old"'))

            fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

            await waitFor(() => expect(sdk.entry.fields.embedCode.setValue).toHaveBeenCalledWith(FRESH_STUDIO_SCROLLABLE))
            expect(mockCallCerosAction).toHaveBeenCalledWith(expect.anything(), 'action-1', {
                action: 'getEmbedCode',
                resourceId: 'studio-exp-1',
            })
        })

        it.each([
            ['the install has no API key', async () => ({ error: 'Ceros API key is not configured.' })],
            ['the API call rejects', async () => { throw new Error('network down') }],
            ['the API returns no scrollable code', async () => ({ data: { fullHeightEmbedCode: IFRAME_SNIPPET } })],
            ['the API returns a non-string scrollable code', async () => ({ data: { scrollableEmbedCode: { html: 'x' } } })],
        ])('keeps the stored code and shows the unavailable note when %s', async (_label, embedCodes) => {
            mockActions(embedCodes)
            await renderLinked(STORED_SCROLLABLE)

            fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

            await waitFor(() => expect(screen.getByText(/no Scrollable embed code/i)).toBeInTheDocument())
            expect(sdk.entry.fields.embedCode.setValue).not.toHaveBeenCalled()
            expect(sdk.entry.save).not.toHaveBeenCalled()
            expect(screen.queryByText(/error refreshing/i)).not.toBeInTheDocument()
        })

        it('still refreshes a Flex Full height entry when the API call fails', async () => {
            mockActions(async () => { throw new Error('network down') })
            await renderLinked(IFRAME_SNIPPET)

            fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

            await waitFor(() => expect(sdk.entry.fields.embedCode.setValue).toHaveBeenCalledWith(IFRAME_SNIPPET))
        })

        it('offers and preselects Scrollable in Change embed style when the API returns it', async () => {
            mockActions(async () => ({ data: { scrollableEmbedCode: FRESH_SCROLLABLE } }))
            await renderLinked(STORED_SCROLLABLE)

            fireEvent.click(screen.getByRole('button', { name: /change embed style/i }))

            await waitFor(() => expect(screen.getByLabelText(/scrollable/i)).toBeChecked())
            expect(screen.getByLabelText(/full height/i)).not.toBeChecked()
        })

        it('offers only the manifest styles in Change embed style when the API gives nothing', async () => {
            mockActions(async () => ({ error: 'Ceros API key is not configured.' }))
            await renderLinked(IFRAME_SNIPPET)

            fireEvent.click(screen.getByRole('button', { name: /change embed style/i }))

            await waitFor(() => expect(screen.getByLabelText(/full height/i)).toBeChecked())
            expect(screen.queryByLabelText(/scrollable/i)).not.toBeInTheDocument()
        })
    })

    describe('entries linked through a custom domain', () => {
        const CUSTOM_URL = 'https://experiences.example.com/studio-experience'
        const CUSTOM_STUDIO_EMBED =
            '<div><iframe src="https://experiences.example.com/studio-experience" class="ceros-experience" scrolling="no"></iframe></div>'
        const resolveCalls = () =>
            mockCallCerosAction.mock.calls.filter(([, , params]: any[]) => params.action === 'resolveExperience')

        // Earlier suites leave a persistent vanity result behind; clearAllMocks keeps it.
        beforeEach(() => mockResolveVanity.mockResolvedValue(null))

        it.each([
            ['Refresh Embed Code', /refresh embed code/i],
            ['Change embed style', /change embed style/i],
        ])('%s explains a Studio custom domain it cannot reach, with the view.ceros.com address to paste', async (_label, button) => {
            await renderLinked(CUSTOM_STUDIO_EMBED, CUSTOM_URL)

            fireEvent.click(screen.getByRole('button', { name: button }))

            await waitFor(() => expect(screen.getByText(/which Refresh can't reach/i)).toBeInTheDocument())
            expect(screen.getByText(CUSTOM_URL, { exact: false })).toBeInTheDocument()
            expect(screen.getByText(/https:\/\/view\.ceros\.com\/<account>\/studio-experience/)).toBeInTheDocument()
            expect(screen.queryByText(/error refreshing/i)).not.toBeInTheDocument()
            expect(resolveCalls()).toHaveLength(0)
            // A Studio page can never translate to a Flex canonical URL, so no
            // browser discovery is attempted.
            expect(mockResolveVanity).not.toHaveBeenCalled()
            expect(sdk.entry.fields.embedCode.setValue).not.toHaveBeenCalled()
        })

        it('keeps the refresh error for a Flex vanity URL that fails to translate', async () => {
            // Flex vanity URLs normally translate, so a failure means something
            // like an unpublished experience — not a domain Refresh can never reach.
            await renderLinked(IFRAME_SNIPPET, 'https://look.example.com/flex-experience')

            fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

            await waitFor(() => expect(screen.getByText(/error refreshing/i)).toBeInTheDocument())
            expect(screen.queryByText(/which Refresh can't reach/i)).not.toBeInTheDocument()
        })

        it('suggests a view.ceros.com address with a placeholder when the Studio custom-domain URL has no path', async () => {
            await renderLinked(CUSTOM_STUDIO_EMBED, 'https://experiences.example.com/')

            fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

            await waitFor(() =>
                expect(screen.getByText(/https:\/\/view\.ceros\.com\/<account>\/<experience>/)).toBeInTheDocument()
            )
        })

        it('shows the refresh error, not a blank screen, when the entry has no stored URL', async () => {
            await renderLinked(CUSTOM_STUDIO_EMBED, '')

            fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

            await waitFor(() => expect(screen.getByText(/error refreshing/i)).toBeInTheDocument())
        })

        it('refreshes a Flex entry on a vanity domain through its canonical URL', async () => {
            mockResolveVanity.mockResolvedValueOnce('https://myaccount.ceros.site/flex-experience')
            mockCallCerosAction.mockResolvedValue({ data: RESOLVED })
            await renderLinked(IFRAME_SNIPPET, 'https://look.example.com/flex-experience')

            fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

            await waitFor(() => expect(sdk.entry.fields.embedCode.setValue).toHaveBeenCalledWith(IFRAME_SNIPPET))
            expect(resolveCalls()[0][2]).toEqual({
                action: 'resolveExperience',
                url: 'https://myaccount.ceros.site/flex-experience',
            })
        })

        it('does not translate an entry already on a Ceros host', async () => {
            mockCallCerosAction.mockResolvedValue({ data: RESOLVED })
            await renderLinked(IFRAME_SNIPPET)

            fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

            await waitFor(() => expect(sdk.entry.fields.embedCode.setValue).toHaveBeenCalledWith(IFRAME_SNIPPET))
            expect(mockResolveVanity).not.toHaveBeenCalled()
        })
    })

    it('leaves a Flex Full height entry untouched when the resolved model carries only an inline snippet', async () => {
        // Reachable degraded shape: a manifest can expose an inline delivery
        // mode and no iframe one, so resolveExperience returns inline alone.
        // The stored full-height snippet is still identifiable from its own
        // markup, so refresh must name Full height as the unavailable style and
        // keep the stored code — the old preference-order fallback reported the
        // publish/unlink error here instead, which describes a problem this
        // entry does not have.
        const FLEX_FULL_HEIGHT =
            '<div data-embed-width="100%" data-embed-height="auto" data-ceros-experience="https://myaccount.ceros.site/flex-experience"></div>\n' +
            '<script src="https://assets.ceros.site/js/embed.v1.js"></script>'
        mockCallCerosAction.mockResolvedValue({
            data: {
                isFlex: true,
                name: 'Fifth Brass Storm',
                url: 'https://myaccount.ceros.site/flex-experience',
                embedCodes: { inline: INLINE_SNIPPET },
            },
        })
        await renderLinked(FLEX_FULL_HEIGHT)

        fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

        await waitFor(() => expect(screen.getByText(/no Full height embed code/i)).toBeInTheDocument())
        expect(sdk.entry.fields.embedCode.setValue).not.toHaveBeenCalled()
        expect(sdk.entry.save).not.toHaveBeenCalled()
        expect(screen.queryByText(/error refreshing/i)).not.toBeInTheDocument()
    })

    it('refreshes an iframe entry whose style marker was edited away as Full height, even when Scrollable is also offered', async () => {
        const EDITED = '<iframe src="https://myaccount.ceros.site/flex-experience" data-author-note="edited"></iframe>'
        const SCROLLABLE_SNIPPET =
            '<div data-embed-width="100%" data-embed-height="720px" data-ceros-experience="https://myaccount.ceros.site/flex-experience"></div>'
        mockCallCerosAction.mockResolvedValue({
            data: { ...RESOLVED, embedCodes: { ...RESOLVED.embedCodes, scrollable: SCROLLABLE_SNIPPET } },
        })
        await renderLinked(EDITED)

        fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

        await waitFor(() => expect(sdk.entry.fields.embedCode.setValue).toHaveBeenCalledWith(IFRAME_SNIPPET))
        expect(screen.queryByText(/error refreshing/i)).not.toBeInTheDocument()
    })

    it('refreshes a Scrollable entry by its markup when both iframe variants are offered and neither matches byte-for-byte', async () => {
        // Pins "identify the stored style from the markup, never from a
        // preference order". Nothing on the wire offers both iframe variants
        // today, but a scrollable-capable resolve path would, and this is the
        // exact shape in which the old fallback silently chose fullHeight.
        const STORED_SCROLLABLE =
            '<div data-embed-width="100%" data-embed-height="800px" data-ceros-experience="https://myaccount.ceros.site/flex-experience"></div>'
        const NEW_FULL_HEIGHT =
            '<div data-embed-width="100%" data-embed-height="auto" data-ceros-experience="https://myaccount.ceros.site/flex-experience" data-republished="true"></div>'
        const NEW_SCROLLABLE =
            '<div data-embed-width="100%" data-embed-height="800px" data-ceros-experience="https://myaccount.ceros.site/flex-experience" data-republished="true"></div>'
        mockCallCerosAction.mockResolvedValue({
            data: { ...RESOLVED, embedCodes: { fullHeight: NEW_FULL_HEIGHT, scrollable: NEW_SCROLLABLE } },
        })
        await renderLinked(STORED_SCROLLABLE)

        fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

        await waitFor(() => expect(sdk.entry.fields.embedCode.setValue).toHaveBeenCalledWith(NEW_SCROLLABLE))
        expect(sdk.entry.fields.embedCode.setValue).not.toHaveBeenCalledWith(NEW_FULL_HEIGHT)
    })

    it('rolls back the in-memory draft when a refresh save fails, showing the save-failure note', async () => {
        const REFRESHED_INLINE_SNIPPET = '<div data-flex-inline data-embed-height="480"></div>'
        mockCallCerosAction.mockResolvedValue({
            data: { ...RESOLVED, embedCodes: { ...RESOLVED.embedCodes, inline: REFRESHED_INLINE_SNIPPET } },
        })
        await renderLinked(INLINE_SNIPPET)
        sdk.entry.save.mockRejectedValueOnce(new Error('save failed'))

        fireEvent.click(screen.getByRole('button', { name: /refresh embed code/i }))

        // A save/version-conflict failure during Refresh is a save problem, not
        // a sign the experience is unpublished — it must show the save-failure
        // note, not the "unlink and relink" resolve-failure message.
        await waitFor(() => expect(screen.getByText(/couldn't save this entry/i)).toBeInTheDocument())
        expect(screen.queryByText(/error refreshing/i)).not.toBeInTheDocument()
        expect(sdk.entry.fields.embedCode.setValue).toHaveBeenCalledWith(REFRESHED_INLINE_SNIPPET)
        expect(sdk.entry.fields.embedCode.setValue).toHaveBeenLastCalledWith(INLINE_SNIPPET)
    })

    it('shows a save-failure note, not the refresh/unlink message, when applying a new style fails to save', async () => {
        mockCallCerosAction.mockResolvedValue({ data: RESOLVED })
        await renderLinked(INLINE_SNIPPET)
        sdk.entry.save.mockRejectedValueOnce(new Error('save failed'))

        fireEvent.click(screen.getByRole('button', { name: /change embed style/i }))
        await waitFor(() => expect(screen.getByLabelText(/full height/i)).toBeInTheDocument())

        fireEvent.click(screen.getByLabelText(/full height/i))
        fireEvent.click(screen.getByRole('button', { name: /use this style/i }))

        await waitFor(() => expect(screen.getByText(/couldn't save this entry/i)).toBeInTheDocument())
        expect(screen.queryByText(/error refreshing/i)).not.toBeInTheDocument()
    })

    it('clears a stale save-failure note once a retried style change succeeds', async () => {
        mockCallCerosAction.mockResolvedValue({ data: RESOLVED })
        await renderLinked(INLINE_SNIPPET)
        sdk.entry.save.mockRejectedValueOnce(new Error('save failed'))

        fireEvent.click(screen.getByRole('button', { name: /change embed style/i }))
        await waitFor(() => expect(screen.getByLabelText(/full height/i)).toBeInTheDocument())
        fireEvent.click(screen.getByLabelText(/full height/i))
        fireEvent.click(screen.getByRole('button', { name: /use this style/i }))
        await waitFor(() => expect(screen.getByText(/couldn't save this entry/i)).toBeInTheDocument())

        // Retry the same pending choice — this time the save succeeds.
        fireEvent.click(screen.getByRole('button', { name: /use this style/i }))

        await waitFor(() =>
            expect(sdk.entry.fields.embedCode.setValue).toHaveBeenLastCalledWith(IFRAME_SNIPPET)
        )
        expect(screen.queryByText(/couldn't save this entry/i)).not.toBeInTheDocument()
    })
})

describe('Entry — EmptyState trims the pasted URL', () => {
    let sdk: ReturnType<typeof makeMockSdk>

    beforeEach(() => {
        vi.clearAllMocks()
        sdk = makeMockSdk()
        mockUseSDK.mockReturnValue(sdk as any)
        mockFindCerosActionId.mockResolvedValue('action-1')
    })

    const pasteAndSubmit = async (url: string) => {
        render(<Entry />)
        const input = await screen.findByPlaceholderText(/https:\/\/account\.ceros\.site\//i)
        fireEvent.change(input, { target: { value: url } })
        fireEvent.submit(input.closest('form')!)
    }

    it('sends a trimmed URL to the function', async () => {
        mockCallCerosAction.mockResolvedValue({
            data: {
                isFlex: true, name: 'Fifth Brass Storm',
                url: 'https://myaccount.ceros.site/flex-experience',
                embedCodes: { fullHeight: '<iframe></iframe>' },
            },
        })

        await pasteAndSubmit('  https://myaccount.ceros.site/flex-experience\n')

        await waitFor(() => expect(mockCallCerosAction).toHaveBeenCalled())
        expect(mockCallCerosAction).toHaveBeenCalledWith(expect.anything(), 'action-1', {
            action: 'resolveExperience',
            url: 'https://myaccount.ceros.site/flex-experience',
        })
    })

    it('rejects a whitespace-only paste without calling the function', async () => {
        await pasteAndSubmit('   ')

        await waitFor(() => expect(screen.getByText(/Enter a full experience URL/i)).toBeInTheDocument())
        expect(mockCallCerosAction).not.toHaveBeenCalled()
    })
})


describe('Entry — EmptyState trims the pasted URL', () => {
    let sdk: ReturnType<typeof makeMockSdk>

    beforeEach(() => {
        vi.clearAllMocks()
        sdk = makeMockSdk()
        mockUseSDK.mockReturnValue(sdk as any)
        mockFindCerosActionId.mockResolvedValue('action-1')
    })

    const pasteAndSubmit = async (url: string) => {
        render(<Entry />)
        const input = await screen.findByPlaceholderText(/https:\/\/account\.ceros\.site\//i)
        fireEvent.change(input, { target: { value: url } })
        fireEvent.submit(input.closest('form')!)
    }

    it('sends a trimmed URL to the function', async () => {
        mockCallCerosAction.mockResolvedValue({
            data: {
                isFlex: true, name: 'Fifth Brass Storm',
                url: 'https://myaccount.ceros.site/flex-experience',
                embedCodes: { fullHeight: '<iframe></iframe>' },
            },
        })

        await pasteAndSubmit('  https://myaccount.ceros.site/flex-experience\n')

        await waitFor(() => expect(mockCallCerosAction).toHaveBeenCalled())
        expect(mockCallCerosAction).toHaveBeenCalledWith(expect.anything(), 'action-1', {
            action: 'resolveExperience',
            url: 'https://myaccount.ceros.site/flex-experience',
        })
    })

    it('rejects a whitespace-only paste without calling the function', async () => {
        await pasteAndSubmit('   ')

        await waitFor(() => expect(screen.getByText(/Enter a full experience URL/i)).toBeInTheDocument())
        expect(mockCallCerosAction).not.toHaveBeenCalled()
    })
})

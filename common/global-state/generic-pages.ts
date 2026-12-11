import type { GenericPageConfig, GenericParseType, GlobalStateProvider } from '@project/common/global-state';

const validHostnameLabelPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Validates and normalizes a literal URL host (hostname + optional port, matching `location.host`).
 * Drops default ports and a trailing slash.
 * Rejects schemes, paths, queries, fragments, credentials, wildcards, and regexes.
 */
export function normalizeGenericPageHost(input: string): string | undefined {
    let parsed: URL;
    try {
        parsed = new URL(`http://${input.trim()}`);
    } catch {
        return;
    }

    // Anything beyond a host, such as a scheme, path, query, or credentials, shows up in the rest of the URL
    if (parsed.href !== `http://${parsed.host}/`) return;

    // Parsing as http only drops :80, but location.host also omits :443 on https pages
    const port = parsed.port === '443' ? '' : parsed.port;
    const host = port ? `${parsed.hostname}:${port}` : parsed.hostname;
    if (parsed.hostname.startsWith('[')) return host;

    const labels = parsed.hostname.split('.');
    if (!labels.every((label) => validHostnameLabelPattern.test(label))) return;
    if (labels.length === 1 && parsed.hostname !== 'localhost' && !port) return;

    return host;
}

export async function genericPageConfigForHost(
    globalState: GlobalStateProvider,
    host: string
): Promise<GenericPageConfig> {
    const { genericSubtitleParser } = await globalState.get(['genericSubtitleParser']);
    return genericSubtitleParser.pages[host] ?? { parse: 'off' };
}

export async function setGenericSubtitleParserOptionsForHost(
    globalState: GlobalStateProvider,
    host: string,
    parse: GenericParseType
): Promise<void> {
    const { genericSubtitleParser } = await globalState.get(['genericSubtitleParser']);
    if (genericSubtitleParser.pages[host]?.parse === parse) return;
    await globalState.set({
        genericSubtitleParser: {
            ...genericSubtitleParser,
            pages: {
                ...genericSubtitleParser.pages,
                [host]: {
                    ...genericSubtitleParser.pages[host],
                    parse,
                },
            },
        },
    });
}

export async function setGenericPageConfigForHost(
    globalState: GlobalStateProvider,
    host: string,
    config: GenericPageConfig
): Promise<void> {
    const { genericSubtitleParser } = await globalState.get(['genericSubtitleParser']);
    await globalState.set({
        genericSubtitleParser: {
            ...genericSubtitleParser,
            pages: {
                ...genericSubtitleParser.pages,
                [host]: config,
            },
        },
    });
}

export async function removeGenericPageConfigForHost(globalState: GlobalStateProvider, host: string): Promise<void> {
    const { genericSubtitleParser } = await globalState.get(['genericSubtitleParser']);
    if (!(host in genericSubtitleParser.pages)) return;
    const pages = { ...genericSubtitleParser.pages };
    delete pages[host];
    await globalState.set({
        genericSubtitleParser: {
            ...genericSubtitleParser,
            pages,
        },
    });
}

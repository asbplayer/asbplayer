import type { PageSettings } from '@project/common/settings';
import { parseRegExp } from '@project/common/util/pattern';

export interface PageMetadata {
    title: string;
    disableCspRuleId: number;
}

export const pageMetadata: { [K in keyof PageSettings]: PageMetadata } = {
    netflix: { title: 'Netflix', disableCspRuleId: 1 },
    youtube: { title: 'YouTube', disableCspRuleId: 2 },
    tver: { title: 'TVer', disableCspRuleId: 3 },
    bandaiChannel: { title: 'Bandai Channel', disableCspRuleId: 4 },
    amazonPrime: { title: 'Amazon Prime', disableCspRuleId: 5 },
    hulu: { title: 'Hulu', disableCspRuleId: 6 },
    disneyPlus: { title: 'Disney Plus', disableCspRuleId: 7 },
    appsDisneyPlus: { title: 'Disney Plus (apps.disneyplus.com)', disableCspRuleId: 8 },
    unext: { title: 'UNext', disableCspRuleId: 9 },
    viki: { title: 'Viki', disableCspRuleId: 10 },
    embyJellyfin: { title: 'Emby/Jellyfin', disableCspRuleId: 11 },
    twitch: { title: 'Twitch', disableCspRuleId: 12 },
    osnPlus: { title: 'OSN Plus', disableCspRuleId: 13 },
    bilibili: { title: 'Bilibili', disableCspRuleId: 14 },
    nrktv: { title: 'NRK TV', disableCspRuleId: 15 },
    plex: { title: 'Plex', disableCspRuleId: 16 },
    yleAreena: { title: 'Yle Areena', disableCspRuleId: 17 },
    hboMax: { title: 'HBO Max', disableCspRuleId: 18 },
    stremio: { title: 'Stremio', disableCspRuleId: 19 },
    cijapanese: { title: 'Natural Japanese', disableCspRuleId: 20 },
    iwanttfc: { title: 'iWantTFC', disableCspRuleId: 21 },
    svtplay: { title: 'SVT Play', disableCspRuleId: 22 },
    urplay: { title: 'UR Play', disableCspRuleId: 23 },
    archive: { title: 'Internet Archive', disableCspRuleId: 24 },
    huluJp: { title: 'Hulu Japan', disableCspRuleId: 25 },
    crunchyroll: { title: 'Crunchyroll', disableCspRuleId: 26 },
    rutube: { title: 'Rutube', disableCspRuleId: 27 },
    okru: { title: 'OK.ru', disableCspRuleId: 28 },
    vkvideo: { title: 'VK Video', disableCspRuleId: 29 },
    dreaming: { title: 'Dreaming', disableCspRuleId: 30 },
    npoStart: { title: 'NPO Start', disableCspRuleId: 31 },
    drtv: { title: 'DRTV', disableCspRuleId: 32 },
    tv2Play: { title: 'TV 2 Play', disableCspRuleId: 33 },
    viaplay: { title: 'Viaplay', disableCspRuleId: 34 },
};

/** Returns the built-in page whose host regex or additional hosts match the given literal host. */
export function matchingBuiltInPageKey<K extends string>(
    host: string,
    pageConfigs: Partial<Record<K, { hostRegex: string }>>,
    streamingPages?: Partial<Record<K, { additionalHosts?: string[] }>>
): K | undefined {
    for (const key of Object.keys(pageConfigs) as K[]) {
        const config = pageConfigs[key];
        if (!config) continue;
        if (parseRegExp(config.hostRegex)?.test(host) || streamingPages?.[key]?.additionalHosts?.includes(host)) {
            return key;
        }
    }
}

import type { PageSettings } from '@project/common/settings';
import { DefaultPageBindingBehavior } from '@project/extension/src/services/binding-behaviors/page-binding-behavior';
import type {
    PageBindingBehavior,
    PageBindingBehaviorCallbacks,
} from '@project/extension/src/services/binding-behaviors/page-binding-behavior';
import { NetflixBindingBehavior } from '@project/extension/src/services/binding-behaviors/netflix-binding-behavior';
import { DisneyPlusBindingBehavior } from '@project/extension/src/services/binding-behaviors/disney-plus-binding-behavior';
import { CrunchyrollBindingBehavior } from '@project/extension/src/services/binding-behaviors/crunchyroll-binding-behavior';
import { HboMaxBindingBehavior } from '@project/extension/src/services/binding-behaviors/hbo-max-binding-behavior';
import { YouTubeBindingBehavior } from '@project/extension/src/services/binding-behaviors/youtube-binding-behavior';
import { EmbyJellyfinBindingBehavior } from '@project/extension/src/services/binding-behaviors/emby-jellyfin-binding-behavior';

const behaviorFactories: Partial<Record<keyof PageSettings, () => PageBindingBehavior>> = {
    netflix: () => new NetflixBindingBehavior(),
    disneyPlus: () => new DisneyPlusBindingBehavior(),
    crunchyroll: () => new CrunchyrollBindingBehavior(),
    hboMax: () => new HboMaxBindingBehavior(),
    youtube: () => new YouTubeBindingBehavior(),
    embyJellyfin: () => new EmbyJellyfinBindingBehavior(),
};

export function createPageBindingBehavior(pageKey?: string): PageBindingBehavior {
    if (pageKey !== undefined && Object.prototype.hasOwnProperty.call(behaviorFactories, pageKey)) {
        const factory = behaviorFactories[pageKey as keyof PageSettings];
        if (factory !== undefined) return factory();
    }
    return new DefaultPageBindingBehavior();
}

export {
    DefaultPageBindingBehavior,
    NetflixBindingBehavior,
    DisneyPlusBindingBehavior,
    CrunchyrollBindingBehavior,
    HboMaxBindingBehavior,
    YouTubeBindingBehavior,
};
export type { PageBindingBehavior, PageBindingBehaviorCallbacks };

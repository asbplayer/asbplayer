import type { TFunction } from 'i18next';
import type { LocalizedErrorPayload } from '@project/common/util/localized-error-payload';

export class LocalizedError extends Error {
    private readonly key: string;
    private readonly params: { [key: string]: string };

    constructor(key: string, params: { [key: string]: string } = {}) {
        super(key);
        this.key = key;
        this.params = params;
    }

    get locKey() {
        return this.key;
    }

    get locParams() {
        return this.params;
    }

    localize(t: TFunction): string {
        return t(this.key, this.params);
    }

    toPayload(): LocalizedErrorPayload {
        return { kind: 'localized', locKey: this.key, locParams: this.params };
    }
}

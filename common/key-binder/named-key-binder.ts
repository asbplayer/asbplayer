import type { KeyBindName } from '@project/common/settings';
import { DefaultKeyBinder } from '@project/common/key-binder/key-binder';

type Handler = (event: KeyboardEvent) => boolean;

export class NamedKeyBinder extends DefaultKeyBinder {
    private readonly _handlers = new Map<KeyBindName, Handler>();

    run(name: KeyBindName): boolean {
        return this._handlers.get(name)?.(new KeyboardEvent('keydown')) ?? false;
    }

    protected override _bind(name: KeyBindName, capture: boolean, handler: Handler) {
        const unbindKeys = super._bind(name, capture, handler);
        this._handlers.set(name, handler);

        return () => {
            this._handlers.delete(name);
            unbindKeys();
        };
    }
}

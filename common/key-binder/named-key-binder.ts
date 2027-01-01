import type { KeyBindName, KeyBindSet } from '@project/common/settings';
import { DefaultKeyBinder } from '@project/common/key-binder/key-binder';

type Handler = (event: KeyboardEvent) => boolean;

export class NamedKeyBinder extends DefaultKeyBinder {
    private readonly _userKeyBindSet: KeyBindSet;
    private readonly _handlers = new Map<KeyBindName, Handler>();

    constructor(keyBindSet: KeyBindSet) {
        // Each shortcut's name stands in for its keys, so that `_bind` learns the name of every shortcut.
        super(
            Object.fromEntries(Object.keys(keyBindSet).map((name) => [name, { keys: name }])) as unknown as KeyBindSet
        );
        this._userKeyBindSet = keyBindSet;
    }

    run(name: KeyBindName): boolean {
        return this._handlers.get(name)?.(new KeyboardEvent('keydown')) ?? false;
    }

    protected override _bind(shortcut: string, capture: boolean, handler: Handler) {
        const name = shortcut as KeyBindName;
        const keys = this._userKeyBindSet[name].keys;
        const unbindKeys = keys ? super._bind(keys, capture, handler) : undefined;
        this._handlers.set(name, handler);

        return () => {
            this._handlers.delete(name);
            unbindKeys?.();
        };
    }
}

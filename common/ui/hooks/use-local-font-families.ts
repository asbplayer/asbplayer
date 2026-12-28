import { asbError } from '@project/common/log';
import { useCallback, useEffect, useState } from 'react';

// @ts-expect-error: queryLocalFonts is not yet in the TypeScript lib.dom.d.ts
const localFontsAvailable = typeof queryLocalFonts === 'function';

export const useLocalFontFamilies = () => {
    const [localFontFamilies, setLocalFontFamilies] = useState<string[]>([]);
    const [localFontsPermission, setLocalFontsPermission] = useState<PermissionState>();
    const updateLocalFontsPermission = useCallback(() => {
        if (localFontsAvailable) {
            void navigator.permissions
                .query({ name: 'local-fonts' as PermissionName })
                .then((result) => setLocalFontsPermission(result.state))
                .catch((error: unknown) => asbError('fonts', error));
        }
    }, []);

    const updateLocalFonts = useCallback(() => {
        if (localFontsAvailable) {
            // @ts-expect-error: queryLocalFonts is not yet in the TypeScript lib.dom.d.ts
            queryLocalFonts()
                // @ts-expect-error: The ts declaration is missing the return type
                .then((fonts) => {
                    const families: { [family: string]: boolean } = {};

                    for (const f of fonts) {
                        families[f.family] = true;
                    }

                    setLocalFontFamilies(Object.keys(families));
                })
                .catch((error: unknown) => asbError('fonts', error));
        }
    }, []);

    useEffect(() => {
        updateLocalFontsPermission();
    }, [updateLocalFontsPermission]);

    useEffect(() => {
        if (localFontsPermission !== 'granted') return;
        if (document.visibilityState === 'visible') {
            updateLocalFonts();
            return;
        }

        const onVisibilityChange = () => {
            if (document.visibilityState !== 'visible') return;
            document.removeEventListener('visibilitychange', onVisibilityChange);
            updateLocalFonts();
        };
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () => document.removeEventListener('visibilitychange', onVisibilityChange);
    }, [localFontsPermission, updateLocalFonts]);

    return {
        updateLocalFontsPermission,
        updateLocalFonts,
        localFontsAvailable,
        localFontsPermission,
        localFontFamilies,
    };
};

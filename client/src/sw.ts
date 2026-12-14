/// <reference lib="webworker" />

import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { asbError } from '@project/common/util/log';
import {
    sharedFilesError,
    sharedFilesParam,
    shareTargetField,
    shareTargetPath,
    stageSharedFiles,
} from '@project/client/src/pwa/shared-files';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Parameters<typeof precacheAndRoute>[0] };

const scope = self.registration.scope;
const shareTargetUrl = new URL(shareTargetPath, scope).href;

clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html'), { denylist: [/\/ffmpeg\//] }));

self.addEventListener('message', (event) => {
    if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});

registerRoute(
    ({ url, request }) => url.href === shareTargetUrl && request.mode === 'navigate',
    async ({ request }) => {
        const landingUrl = new URL(scope);
        try {
            const form = await request.formData();
            const files = form
                .getAll(shareTargetField)
                .filter((entry): entry is File => entry instanceof File && !!entry.name);
            if (!files.length) throw new Error('The share contained no files');
            landingUrl.searchParams.set(sharedFilesParam, await stageSharedFiles(files));
        } catch (error) {
            asbError('pwa/share-target', 'Could not receive shared files:', error);
            landingUrl.searchParams.set(sharedFilesParam, sharedFilesError);
        }
        return Response.redirect(landingUrl.href, 303);
    },
    'POST'
);

import { describe, expect, it, vi } from 'vitest';
import { MockStorageArea } from '@project/extension/src/services/mock-storage-area';
import { CachingStorageArea, ReadOnlyStorageArea } from '@project/extension/src/services/tab-registry-storage';

const deferred = <T>() => {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
};

describe('CachingStorageArea', () => {
    it('loads a key once and serves later reads from memory', async () => {
        const inner = new MockStorageArea();
        await inner.set({ a: { n: 1 } });
        const get = vi.spyOn(inner, 'get');
        const storage = new CachingStorageArea(inner);

        expect(await storage.get('a')).toEqual({ a: { n: 1 } });
        expect(await storage.get('a')).toEqual({ a: { n: 1 } });
        expect(get).toHaveBeenCalledTimes(1);
    });

    it('caches a missing key as absent', async () => {
        const inner = new MockStorageArea();
        const get = vi.spyOn(inner, 'get');
        const storage = new CachingStorageArea(inner);

        expect(await storage.get('missing')).toEqual({});
        expect(await storage.get('missing')).toEqual({});
        expect(get).toHaveBeenCalledTimes(1);
    });

    it('writes through and serves the new value without another load', async () => {
        const inner = new MockStorageArea();
        const storage = new CachingStorageArea(inner);
        await storage.get('a');
        const get = vi.spyOn(inner, 'get');

        await storage.set({ a: { n: 2 } });

        expect(await inner.get('a')).toEqual({ a: { n: 2 } });
        expect(await storage.get('a')).toEqual({ a: { n: 2 } });
        expect(get).toHaveBeenCalledTimes(1); // only the direct check above
    });

    it('loads once for simultaneous first reads', async () => {
        const inner = new MockStorageArea();
        await inner.set({ a: 1 });
        const get = vi.spyOn(inner, 'get');
        const storage = new CachingStorageArea(inner);

        const results = await Promise.all([storage.get('a'), storage.get('a')]);

        expect(results).toEqual([{ a: 1 }, { a: 1 }]);
        expect(get).toHaveBeenCalledTimes(1);
    });

    it('rejects a failed load and reloads on the next read', async () => {
        const inner = new MockStorageArea();
        await inner.set({ a: 1 });
        const get = vi.spyOn(inner, 'get').mockRejectedValueOnce(new Error('load failed'));
        const storage = new CachingStorageArea(inner);

        await expect(storage.get('a')).rejects.toThrow('load failed');
        expect(await storage.get('a')).toEqual({ a: 1 });
        expect(get).toHaveBeenCalledTimes(2);
    });

    it('rejects a failed write and reloads what is really stored', async () => {
        const inner = new MockStorageArea();
        await inner.set({ a: 1 });
        const storage = new CachingStorageArea(inner);
        await storage.get('a');
        vi.spyOn(inner, 'set').mockRejectedValueOnce(new Error('write failed'));

        await expect(storage.set({ a: 2 })).rejects.toThrow('write failed');
        expect(await storage.get('a')).toEqual({ a: 1 });
    });

    it('keeps a newer write when an older load resolves late', async () => {
        const inner = new MockStorageArea();
        const load = deferred<{ [key: string]: any }>();
        vi.spyOn(inner, 'get').mockReturnValueOnce(load.promise);
        const storage = new CachingStorageArea(inner);

        const firstRead = storage.get('a');
        await storage.set({ a: 'new' });
        load.resolve({ a: 'old' });
        await firstRead;

        expect(await storage.get('a')).toEqual({ a: 'new' });
    });

    it('keeps a newer write when an older load fails late', async () => {
        const inner = new MockStorageArea();
        const load = deferred<{ [key: string]: any }>();
        const get = vi.spyOn(inner, 'get').mockReturnValueOnce(load.promise);
        const storage = new CachingStorageArea(inner);

        const firstRead = storage.get('a');
        await storage.set({ a: 'new' });
        load.reject(new Error('late failure'));
        await expect(firstRead).rejects.toThrow('late failure');

        expect(await storage.get('a')).toEqual({ a: 'new' });
        expect(get).toHaveBeenCalledTimes(1);
    });

    it('keeps a newer write when an older write fails late', async () => {
        const inner = new MockStorageArea();
        const slow = deferred<void>();
        vi.spyOn(inner, 'set').mockReturnValueOnce(slow.promise);
        const storage = new CachingStorageArea(inner);

        const firstWrite = storage.set({ a: 'first' });
        await storage.set({ a: 'second' });
        slow.reject(new Error('first failed'));
        await expect(firstWrite).rejects.toThrow('first failed');

        expect(await storage.get('a')).toEqual({ a: 'second' });
    });

    it('does not share objects with callers', async () => {
        const inner = new MockStorageArea();
        const storage = new CachingStorageArea(inner);
        const written = { list: [1] };
        await storage.set({ a: written });
        written.list.push(2);

        const read = (await storage.get('a')).a;
        read.list.push(3);

        expect(await storage.get('a')).toEqual({ a: { list: [1] } });
    });

    it('handles arrays of keys, mixing cached and missing keys', async () => {
        const inner = new MockStorageArea();
        await inner.set({ a: 1, b: 2 });
        const get = vi.spyOn(inner, 'get');
        const storage = new CachingStorageArea(inner);
        await storage.get('a');

        expect(await storage.get(['a', 'b', 'c'])).toEqual({ a: 1, b: 2 });
        expect(await storage.get([])).toEqual({});
        expect(get).toHaveBeenCalledTimes(3); // 'a', then 'b' and 'c'
    });

    it('recovers every key of a failed multi-key write', async () => {
        const inner = new MockStorageArea();
        await inner.set({ a: 1, b: 2 });
        const storage = new CachingStorageArea(inner);
        await storage.get(['a', 'b']);
        vi.spyOn(inner, 'set').mockRejectedValueOnce(new Error('write failed'));

        await expect(storage.set({ a: 10, b: 20 })).rejects.toThrow('write failed');
        expect(await storage.get(['a', 'b'])).toEqual({ a: 1, b: 2 });
    });

    it('passes other get arguments straight through', async () => {
        const inner = new MockStorageArea();
        await inner.set({ a: 1 });
        const get = vi.spyOn(inner, 'get');
        const storage = new CachingStorageArea(inner);

        expect(await storage.get(null)).toEqual({ a: 1 });
        expect(await storage.get({ a: 0, z: 9 })).toEqual({ a: 1, z: 9 });
        expect(get).toHaveBeenCalledWith(null);
        expect(get).toHaveBeenCalledWith({ a: 0, z: 9 });
    });
});

describe('ReadOnlyStorageArea', () => {
    it('reads the wrapped area on every call', async () => {
        const inner = new MockStorageArea();
        const storage = new ReadOnlyStorageArea(inner);

        expect(await storage.get('a')).toEqual({ a: undefined });
        await inner.set({ a: 1 });
        expect(await storage.get('a')).toEqual({ a: 1 });
    });

    it('resolves set without writing', async () => {
        const inner = new MockStorageArea();
        const set = vi.spyOn(inner, 'set');
        const storage = new ReadOnlyStorageArea(inner);

        await expect(storage.set({ a: 1 })).resolves.toBeUndefined();

        expect(set).not.toHaveBeenCalled();
        expect(await inner.get('a')).toEqual({ a: undefined });
    });
});

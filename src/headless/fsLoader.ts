import { readFile } from 'node:fs/promises';
import { DataLoader } from '../data/loader';
import { isRenderCacheEnabled, jsonCacheMaxEntries } from '../cacheMode';

/**
 * Node-only loader reading assets from disk.
 */
export class FsLoader extends DataLoader {
    private readonly _jsonCache = new Map<string, Promise<unknown>>();

    protected async bytes(path: string): Promise<Uint8Array> {
        return readFile(this._base + path);
    }

    protected async json<T>(path: string): Promise<T> {
        if (!isRenderCacheEnabled()) return this._parseJson<T>(path);

        const cached = this._jsonCache.get(path);
        if (cached) {
            this._jsonCache.delete(path);
            this._jsonCache.set(path, cached);
            return cached as Promise<T>;
        }

        const parsed = this._parseJson<T>(path);
        this._jsonCache.set(path, parsed);
        parsed.catch(() => this._jsonCache.delete(path));
        const max = jsonCacheMaxEntries();
        while (this._jsonCache.size > max) {
            this._jsonCache.delete(this._jsonCache.keys().next().value as string);
        }
        return parsed;
    }

    private async _parseJson<T>(path: string): Promise<T> {
        const buf = await this.bytes(path);
        return JSON.parse(new TextDecoder().decode(buf));
    }

    protected async binary(path: string): Promise<ArrayBuffer> {
        const buf = await this.bytes(path);
        return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    }

    protected async imageBitmap(path: string): Promise<ImageBitmap> {
        throw new Error("FsLoader cannot decode ImageBitmap in Node. Provide decodeImage in config or DataLoader constructor.");
    }

}

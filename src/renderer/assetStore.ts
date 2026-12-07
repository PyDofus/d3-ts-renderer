import {getBoneData} from '../data/boneLoader';
import {getSkin} from '../data/skinLoader';
import type {AnimatedObjectDefinition, SkinAsset} from '../data/types';
import type {RendererContext} from './rendererContext';

export interface BoneResource {
    data: AnimatedObjectDefinition;
    boneAsset: SkinAsset;
    textureBase: number;
    textureCount: number;
    textureBytes: number;
}

export interface SkinResource {
    skin: SkinAsset;
    textureBase: number;
    textureCount: number;
    textureBytes: number;
}

interface Entry<T> {
    promise: Promise<T>;
    resolved?: T;
    lastUse: number;
}

function textureBytes(images: readonly { width: number; height: number }[]): number {
    let bytes = 0;
    for (const image of images) bytes += image.width * image.height * 4;
    return bytes;
}

/**
 * Per-RendererContext pool of bone and skin resources shared by the root sprite and every sub-entity
 */
export class AssetStore {
    private readonly _bones = new Map<string, Entry<BoneResource>>();
    private readonly _skins = new Map<number, Entry<SkinResource>>();
    private _tick = 0;

    constructor(private readonly _ctx: RendererContext) {}

    boneKey(name: string, isMapAnimation: boolean): string {
        return this._ctx.persistent && isMapAnimation ? `map:${name}` : name;
    }

    bone(name: string, isMapAnimation: boolean): Promise<BoneResource> {
        const key = this.boneKey(name, isMapAnimation);
        const existing = this._bones.get(key);
        if (existing) {
            existing.lastUse = ++this._tick;
            return existing.promise;
        }
        const entry: Entry<BoneResource> = {promise: this._loadBone(name, isMapAnimation), lastUse: ++this._tick};
        entry.promise.then(r => (entry.resolved = r)).catch(() => this._bones.delete(key));
        this._bones.set(key, entry);
        return entry.promise;
    }

    private async _loadBone(resolvedName: string, isMapAnimation: boolean): Promise<BoneResource> {
        const {bone, skin} = await getBoneData(resolvedName, isMapAnimation);
        const textureBase = this._ctx.loadTextureBlock(skin.images);
        return {data: bone, boneAsset: skin.skin, textureBase, textureCount: skin.images.length, textureBytes: textureBytes(skin.images)};
    }

    skin(id: number): Promise<SkinResource> {
        const existing = this._skins.get(id);
        if (existing) {
            existing.lastUse = ++this._tick;
            return existing.promise;
        }
        const entry: Entry<SkinResource> = {promise: this._loadSkin(id), lastUse: ++this._tick};
        entry.promise.then(r => (entry.resolved = r)).catch(() => this._skins.delete(id));
        this._skins.set(id, entry);
        return entry.promise;
    }

    private async _loadSkin(id: number): Promise<SkinResource> {
        const {skin, images} = await getSkin(id);
        const textureBase = this._ctx.loadTextureBlock(images);
        return {skin, textureBase, textureCount: images.length, textureBytes: textureBytes(images)};
    }

    /** Free every bone/skin block not present in the live sets. Run once, from the root. */
    sweep(liveBones: ReadonlySet<string>, liveSkins: ReadonlySet<number>): void {
        for (const [key, entry] of [...this._bones]) {
            if (!liveBones.has(key)) this._release(this._bones, key, entry);
        }
        for (const [id, entry] of [...this._skins]) {
            if (!liveSkins.has(id)) this._release(this._skins, id, entry);
        }
    }

    /** Free least recently used entries not in the live sets until textures fit in maxBytes. */
    retain(liveBones: ReadonlySet<string>, liveSkins: ReadonlySet<number>, maxBytes: number): void {
        type Candidate = {release: () => void; bytes: number; lastUse: number};
        const candidates: Candidate[] = [];
        let total = 0;
        for (const [key, entry] of this._bones) {
            if (!entry.resolved) continue;
            total += entry.resolved.textureBytes;
            if (!liveBones.has(key)) candidates.push({release: () => this._release(this._bones, key, entry), bytes: entry.resolved.textureBytes, lastUse: entry.lastUse});
        }
        for (const [id, entry] of this._skins) {
            if (!entry.resolved) continue;
            total += entry.resolved.textureBytes;
            if (!liveSkins.has(id)) candidates.push({release: () => this._release(this._skins, id, entry), bytes: entry.resolved.textureBytes, lastUse: entry.lastUse});
        }
        if (total <= maxBytes) return;
        candidates.sort((a, b) => a.lastUse - b.lastUse);
        for (const candidate of candidates) {
            candidate.release();
            total -= candidate.bytes;
            if (total <= maxBytes) return;
        }
    }

    get textureBytes(): number {
        let total = 0;
        for (const entry of this._bones.values()) total += entry.resolved?.textureBytes ?? 0;
        for (const entry of this._skins.values()) total += entry.resolved?.textureBytes ?? 0;
        return total;
    }

    /** Free everything (full teardown). */
    clear(): void {
        this.sweep(new Set(), new Set());
    }

    private _release<K, T extends {textureBase: number; textureCount: number}>(map: Map<K, Entry<T>>, key: K, entry: Entry<T>): void {
        map.delete(key);
        if (entry.resolved) this._ctx.freeTextureBlock(entry.resolved.textureBase, entry.resolved.textureCount);
        else entry.promise.then(r => this._ctx.freeTextureBlock(r.textureBase, r.textureCount)).catch(() => {});
    }
}

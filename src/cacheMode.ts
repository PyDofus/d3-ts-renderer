function env(name: string): string | undefined {
    const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
    return proc?.env?.[name];
}

function positiveNumber(name: string, fallback: number): number {
    const value = Number(env(name));
    return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function isRenderCacheEnabled(): boolean {
    return env('D3_RENDERER_CACHE') === '1';
}

export function renderCacheMaxBytes(): number {
    return positiveNumber('D3_RENDERER_CACHE_MAX_MB', 512) * 1024 * 1024;
}

export function jsonCacheMaxEntries(): number {
    return Math.floor(positiveNumber('D3_RENDERER_JSON_CACHE_ENTRIES', 1024));
}

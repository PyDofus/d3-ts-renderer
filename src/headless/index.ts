import { FsLoader } from './fsLoader';
import { createDataLoader as createBrowserDataLoader, setLoader, toLoaderOptions } from '../data/loader';
import type { DataConfig, DataLoader, RenderCacheOptions } from '../data/loader';

export * from '../index';
export { FsLoader };
export { decodeImage, createCanvas, saveToPng, saveAnimation } from './export';
export type { SaveAnimationOptions } from './export';

function renderCacheFromEnv(): RenderCacheOptions | undefined {
    const enabled = process.env.D3_RENDERER_CACHE?.toLowerCase();
    if (enabled !== '1' && enabled !== 'true') return undefined;
    const rawMB = process.env.D3_RENDERER_CACHE_MAX_MB;
    if (rawMB === undefined || rawMB === '') return {};
    const maxTextureMB = Number(rawMB);
    if (!Number.isFinite(maxTextureMB) || maxTextureMB <= 0) {
        throw new Error(`D3_RENDERER_CACHE_MAX_MB must be a positive number, got "${rawMB}".`);
    }
    return {maxTextureMB};
}

export function createDataLoader(config: DataConfig): DataLoader {
    config = {...config, renderCache: config.renderCache ?? renderCacheFromEnv()};
    if (config.strategy === 'fs') {
        return new FsLoader(config.basePath, config.ImageExtension, config.decodeImage, toLoaderOptions(config));
    }
    return createBrowserDataLoader(config);
}

export function configure(config: DataConfig): DataLoader {
    return setLoader(createDataLoader(config));
}

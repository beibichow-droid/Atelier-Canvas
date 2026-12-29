import { ensureBuiltinHttpProxy, isTauriEnvironment } from '../../utils/tauriProxy';
import { commit } from '../../../src-tauri/resources/terrain/manifest.json';

/** Called only when the tool mounts. Large materials are fetched later, when actually used. */
export async function prepareTerrainAssets(signal: AbortSignal): Promise<string> {
    const native = isTauriEnvironment();
    if (native) {
        await ensureBuiltinHttpProxy();
        signal.throwIfAborted();
        const response = await fetch(`http://127.0.0.1:41600/terrain-resources/${commit}/textures/terrain/pbr/catalog.json`, { signal, cache: 'no-store' });
        if (!response.ok) throw new Error(await response.text() || '地形资源准备失败，请检查网络后重试。');
        await response.json();
    }
    signal.throwIfAborted();
    return `${import.meta.env.BASE_URL}tools/procedural-terrains/index.html?embed=atelier${native ? '&resourceCache=1' : ''}`;
}

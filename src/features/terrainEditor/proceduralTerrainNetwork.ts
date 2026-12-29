import { fetchRemoteImageAsBlob } from '../../utils/tauriBinaryIpc';
import { fetchWithTauriProxy, isTauriEnvironment } from '../../utils/tauriProxy';

export function terrainResourceKind(value: string): 'image' | 'json' | null {
    try {
        const url = new URL(value);
        if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) return null;
        if (url.hostname === 'photon.komoot.io' && url.pathname === '/api/') {
            const query = url.searchParams.get('q') || '', limit = Number(url.searchParams.get('limit'));
            return query.length >= 2 && query.length <= 200 && Number.isInteger(limit) && limit >= 1 && limit <= 6
                && [...url.searchParams.keys()].every(key => key === 'q' || key === 'limit') ? 'json' : null;
        }
        if (url.search) return null;
        if (url.hostname === 'server.arcgisonline.com' && /^\/ArcGIS\/rest\/services\/World_Imagery\/MapServer\/tile\/\d{1,2}\/\d{1,7}\/\d{1,7}$/.test(url.pathname)) return 'image';
        if (url.hostname === 'elevation-tiles-prod.s3.dualstack.us-east-1.amazonaws.com' && /^\/terrarium\/\d{1,2}\/\d{1,7}\/\d{1,7}\.png$/.test(url.pathname)) return 'image';
        if (/^[abc]\.tile\.opentopomap\.org$/.test(url.hostname) && /^\/\d{1,2}\/\d{1,7}\/\d{1,7}\.png$/.test(url.pathname)) return 'image';
    } catch { /* Only the original public map providers are exposed to the embedded editor. */ }
    return null;
}

const ARCGIS_SATELLITE = /^https:\/\/server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Imagery\/MapServer\/tile\/(\d+)\/(\d+)\/(\d+)$/;

/** Esri 瓦片路径是 /tile/{z}/{y}/{x}。高德卫星用同一套 XYZ，Esri 被拦时还能铺上图。 */
export function gaodeSatelliteUrl(arcgisUrl: string): string | null {
    const match = ARCGIS_SATELLITE.exec(arcgisUrl);
    if (!match) return null;
    const [, z, y, x] = match;
    return `https://webst0${(Number(x) % 4) + 1}.is.autonavi.com/appmaptile?style=6&x=${x}&y=${y}&z=${z}`;
}

let satelliteRoute: Promise<'esri' | 'gaode'> | null = null;

export function resetTerrainSatelliteRouteForTests(): void {
    satelliteRoute = null;
}

async function downloadTerrainImage(url: string, signal: AbortSignal): Promise<Blob> {
    signal.throwIfAborted();
    if (isTauriEnvironment()) return fetchRemoteImageAsBlob(url);
    const response = await fetchWithTauriProxy(url, { signal, credentials: 'omit' });
    if (!response.ok) throw new Error(`地图资源加载失败（${response.status}），请检查网络后重试。`);
    return response.blob();
}

/** 整页只探一次。Esri 在部分网络直接 403，并行瓦片不要每张都再打一遍。 */
function satelliteRouteOnce(): Promise<'esri' | 'gaode'> {
    if (!satelliteRoute) {
        const probe = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/1/0/0';
        satelliteRoute = downloadTerrainImage(probe, new AbortController().signal)
            .then(blob => (blob.size > 64 ? 'esri' as const : 'gaode'))
            .catch(() => 'gaode');
    }
    return satelliteRoute;
}

export async function fetchTerrainResource(url: string, signal: AbortSignal): Promise<Blob> {
    const kind = terrainResourceKind(url);
    if (!kind) throw new Error('不支持的地图资源地址。');
    signal.throwIfAborted();
    const operation = async () => {
        if (kind === 'image' && gaodeSatelliteUrl(url) && (await satelliteRouteOnce()) === 'gaode') {
            signal.throwIfAborted();
            const fallback = gaodeSatelliteUrl(url);
            if (!fallback) throw new Error('地图资源加载失败，请检查网络后重试。');
            return downloadTerrainImage(fallback, signal);
        }
        return downloadTerrainImage(url, signal);
    };
    let abort: () => void = () => {};
    try {
        const blob = await Promise.race([operation(), new Promise<never>((_, reject) => {
            abort = () => reject(signal.reason || new DOMException('Aborted', 'AbortError'));
            signal.addEventListener('abort', abort, { once: true });
        })]);
        signal.throwIfAborted();
        if (!blob.size || blob.size > 8 * 1024 * 1024) throw new Error('地图资源为空或大小异常。');
        return blob;
    } finally { signal.removeEventListener('abort', abort); }
}

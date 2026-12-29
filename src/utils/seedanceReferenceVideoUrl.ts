import { fetchWithTauriProxy } from './tauriProxy';

/** streamable.com/xxxxx 或 streamable.com/e/xxxxx（观看页，非直链） */
const STREAMABLE_WATCH_PAGE =
    /^https?:\/\/(?:www\.)?streamable\.com\/(?:e\/)?([a-z0-9]+)\/?(?:[?#].*)?$/i;

/**
 * Seedance / 火山要求 reference_video 为可访问的视频直链（如 .mp4）。
 * Streamable 的分享页是 HTML，需用公开 API 换成 CDN 签名地址。
 * @see https://api.streamable.com/videos/{shortcode}
 */
export async function resolveSeedanceReferenceVideoHttpUrl(url: string): Promise<string> {
    const trimmed = String(url || '').trim();
    if (!trimmed) return trimmed;

    const match = trimmed.match(STREAMABLE_WATCH_PAGE);
    if (!match) return trimmed;

    const shortcode = match[1];
    const apiUrl = `https://api.streamable.com/videos/${shortcode}`;

    let res: Response;
    try {
        res = await fetch(apiUrl, { method: 'GET' });
    } catch {
        res = await fetchWithTauriProxy(apiUrl, { method: 'GET' });
    }

    if (!res.ok) {
        throw new Error(
            `Streamable 链接无法解析为直链（HTTP ${res.status}）。请换用可直接下载的 .mp4/.mov 地址，或确认短视频 ID「${shortcode}」存在。`
        );
    }

    const data = (await res.json()) as {
        files?: Record<string, { url?: string; status?: number } | undefined>;
    };
    const files = data?.files;
    if (!files || typeof files !== 'object') {
        throw new Error('Streamable 返回数据异常，请换用图床上的 .mp4/.mov 直链。');
    }

    const pickUrl = (key: string): string | undefined => {
        const f = files[key];
        const u = f?.url;
        return typeof u === 'string' && u.startsWith('http') ? u : undefined;
    };

    let fallback = '';
    for (const f of Object.values(files)) {
        const u = f?.url;
        if (typeof u === 'string' && u.startsWith('http')) {
            fallback = u;
            break;
        }
    }

    const direct = pickUrl('mp4') || pickUrl('mp4-mobile') || pickUrl('h264') || fallback;

    if (!direct) {
        throw new Error(
            '该 Streamable 视频暂无可用的 mp4 直链（可能仍在处理）。请稍后重试或上传到其他图床。'
        );
    }

    console.log('[Seedance] Streamable 观看页已解析为 CDN 直链:', shortcode);
    return direct;
}

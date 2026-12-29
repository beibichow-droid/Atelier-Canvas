/**
 * 鲜艺 AI 抠图（本地桌面端）HTTP 接口适配
 * - 前提：鲜艺桌面端已启动并监听 localhost:30092
 * - 接口：POST /rmbg?crop=true|false，body 为二进制图片
 */

export interface XianyiRmbgOptions {
    crop?: boolean;
    baseUrl?: string;
}

export async function xianyiRemoveBackgroundHttp(
    imageBlob: Blob,
    options: XianyiRmbgOptions = {}
): Promise<Blob> {
    const crop = options.crop === true ? 'true' : 'false';
    const baseUrl = (options.baseUrl || 'http://localhost:30092').replace(/\/+$/, '');
    const endpoint = `${baseUrl}/rmbg?crop=${crop}`;

    const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': imageBlob.type || 'application/octet-stream',
        },
        body: imageBlob,
    });

    if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        throw new Error(text || `鲜艺抠图请求失败（HTTP ${resp.status}）`);
    }

    const outBlob = await resp.blob();
    if (!outBlob || outBlob.size <= 0) {
        throw new Error('鲜艺抠图返回为空');
    }
    return outBlob;
}


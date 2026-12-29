import { invoke } from '@tauri-apps/api/core';
import { presignPosGetUrl } from './posS3';

type HostedImage = { remoteUrl: string; displayUrl: string; imageWidth: number; imageHeight: number };
const hostedImages = new Map<string, HostedImage>();
export function takeNativeHostedOpenAiImage(url: string): HostedImage | undefined {
    const image = hostedImages.get(url);
    hostedImages.delete(url);
    return image;
}

export function isOfficialOpenAiImageRequest(url: string, method: string): boolean {
    try {
        const target = new URL(url);
        return method.toUpperCase() === 'POST' && target.origin === 'https://api.openai.com'
            && /^\/v1\/images\/(generations|edits)\/?$/.test(target.pathname);
    } catch { return false; }
}

export async function fetchOpenAiImageToHosting(args: { url: string; method: string; [key: string]: unknown }) {
    const { buildNativeOpenAiImageHostingPlan } = await import('./mediaHostingOss');
    const upload = buildNativeOpenAiImageHostingPlan();
    if (!upload) return null;
    try {
        const raw = await invoke<{ status: number; headers: Record<string, string>; body: string }>(
            'proxy_openai_image_to_host', { args, upload });
        if (raw.status >= 200 && raw.status < 300) {
            const data = JSON.parse(raw.body);
            const config = upload.args as Record<string, string>;
            for (const item of data.data || []) {
                if (upload.command === 's3_put_object') {
                    for (const [key, target] of [['hosting_object_key', 'url'], ['hosting_thumbnail_key', 'hosting_thumbnail_url']]) {
                        if (!item[key]) continue;
                        item[target] = presignPosGetUrl({ endpoint: config.endpoint, bucket: config.bucket,
                            accessKeyId: config.access_key_id, accessKeySecret: config.access_key_secret, objectKey: item[key] });
                        delete item[key];
                    }
                }
                if (item.url && item.hosting_thumbnail_url) {
                    // Bounded handoff to the existing OSS completion path; no image data is cached here.
                    if (hostedImages.size >= 128) hostedImages.delete(hostedImages.keys().next().value!);
                    hostedImages.set(item.url, { remoteUrl: item.url, displayUrl: item.hosting_thumbnail_url,
                        imageWidth: item.hosting_width, imageHeight: item.hosting_height });
                }
            }
            raw.body = JSON.stringify(data);
        }
        return raw;
    } catch (error) {
        // Only an absent command proves the paid POST was never sent. Never replay a network/upload failure.
        if (/unknown command[^\n]*proxy_openai_image_to_host|command\s+proxy_openai_image_to_host\s+not found|proxy_openai_image_to_host[^\n]*(command not found|not allowed)/i.test(String(error))) return null;
        throw error;
    }
}

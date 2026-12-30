/** 自定义拆分：框选归一化、region token → `<bbox>` */
import { SEEDREAM_55_SOON_MODEL_ID } from './seedreamSoonIds';
import { GOOGLE_NANO_BANANA_3_OFFICIAL_ID } from '../config/googleOfficialModels';
import { buildNb3LayerDecompositionInput, NB3_LAYER_DECOMPOSITION_API_PATH } from './nanoBanana3ToolsFal';

export const LAYER_SPLIT_MAX_REGIONS = 16;
export const LAYER_SPLIT_PROMPT_MAX = 2000;
export const LAYER_SPLIT_MODEL_ID = 'seedream-5.0-pro-api';
/** Fal 渠道凭证：沿用画布 Fal Key / Base URL（nano-banana-fal） */
export const LAYER_SPLIT_FAL_MODEL_ID = 'nano-banana-fal';
export const LAYER_SPLIT_HISTORY_MODEL = '图层分解';
/** Comfly /fal 与 Fal 渠道共用：Seedream 5.0 Pro Layerize */
export const LAYER_SPLIT_FAL_PATH = 'bytedance/seedream/v5/pro/layerize';
/** Comfly /fal：Seedream 5.5 Layerize */
export const LAYER_SPLIT_FAL55_PATH = 'bytedance/seedream/v5.5/layerize';
/** 5.5 Layerize max_images：含底图，默认 30（文档范围 2–100） */
export const LAYER_SPLIT_FAL55_MAX_IMAGES = 30;
export const LAYER_SPLIT_CHANNEL_STORAGE_KEY = 'qiaodoumayi_layer_split_channel';

export type LayerSplitChannel = 'api' | 'fal' | 'fal55' | 'nb3' | 'nb3-google' | 'flow' | 'runninghub' | 'soon' | 'api55';
export const LAYER_SPLIT_SOON_API_MODEL = 'seedream-v5.5/layer-decomposition';
/** Comfly / T8Star：POST /v1/images/generations，同步返回 data[] 图层列表 */
export const LAYER_SPLIT_API55_MODEL = 'seedream-v5.5/layer-decomposition';
export const LAYER_SPLIT_API55_CREDENTIAL_MODEL_ID = 'seedream-5.5-api';
/** RunningHub 渠道：Seedream V5 Pro 图层分解（标准模型 API） */
export const LAYER_SPLIT_RH_MODEL_ID = 'rh:498427798';

export const LAYER_SPLIT_CHANNELS: Array<{ id: LayerSplitChannel; label: string }> = [
    { id: 'api', label: 'Seedream 5.0 Pro · API' },
    { id: 'fal', label: 'Seedream 5.0 Pro · Fal' },
    { id: 'runninghub', label: 'Seedream 5.0 Pro · RunningHub' },
    { id: 'soon', label: 'Seedream 5.5 · Soon' },
    { id: 'api55', label: 'Seedream 5.5 · API' },
    { id: 'fal55', label: 'Seedream 5.5 · Fal' },
    { id: 'nb3', label: 'Nano Banana 3 · Fal' },
    { id: 'nb3-google', label: 'Nano Banana 3 · Google' },
    { id: 'flow', label: 'Nano Banana 3 · Flow' },
];

/** Flow 渠道走内置浏览器里已登录的 Flow 项目，不需要 API Key。 */
export function isLayerSplitFlowChannel(channel: LayerSplitChannel): boolean {
    return channel === 'flow';
}

export function isLayerSplitFalChannel(channel: LayerSplitChannel): boolean {
    return channel === 'fal' || channel === 'fal55' || channel === 'nb3';
}

export function isLayerSplit55Channel(channel: LayerSplitChannel): boolean {
    return channel === 'soon' || channel === 'fal55' || channel === 'api55';
}

export function layerSplitFalPath(channel: LayerSplitChannel): string {
    if (channel === 'nb3') return NB3_LAYER_DECOMPOSITION_API_PATH;
    return channel === 'fal55' ? LAYER_SPLIT_FAL55_PATH : LAYER_SPLIT_FAL_PATH;
}

export function layerSplitChannelEndpointLabel(channel: LayerSplitChannel): string {
    if (channel === 'soon') return LAYER_SPLIT_SOON_API_MODEL;
    if (channel === 'api55') return `${LAYER_SPLIT_API55_MODEL} · /v1/images/generations`;
    if (channel === 'fal55') return LAYER_SPLIT_FAL55_PATH;
    if (channel === 'nb3') return NB3_LAYER_DECOMPOSITION_API_PATH;
    if (channel === 'nb3-google') return 'gemini-nano-banana-3 · /v1beta/models/gemini-nano-banana-3:generateContent';
    if (channel === 'flow') return 'Flow Image Extract · 已登录的 Flow 项目';
    return 'Seedream 5.0 Pro Layerize';
}

/** Comfly /fal layerize 请求体：5.0 带 enhance_prompt_mode，5.5 带 max_images */
export function buildLayerSplitFalPayload(
    channel: LayerSplitChannel,
    prompt: string,
    imageUrl: string,
): Record<string, unknown> {
    // Nano Banana 3：3–6 层（第 0 层是补全后的背景），默认 4 层
    if (channel === 'nb3') return buildNb3LayerDecompositionInput({ imageUrl, prompt });
    const payload: Record<string, unknown> = {
        image_url: imageUrl,
        image_size: 'auto',
        enable_safety_checker: true,
    };
    if (channel === 'fal55') {
        payload.max_images = LAYER_SPLIT_FAL55_MAX_IMAGES;
        payload.output_format = 'png';
    } else {
        payload.enhance_prompt_mode = 'standard';
    }
    if (prompt) payload.prompt = prompt.slice(0, LAYER_SPLIT_PROMPT_MAX);
    return payload;
}

export function normalizeLayerSplitChannel(raw: unknown): LayerSplitChannel {
    const value = String(raw || '').trim().toLowerCase();
    return value === 'soon' ? 'soon'
        : value === 'api55' ? 'api55'
        : value === 'fal55' ? 'fal55'
        : value === 'nb3' ? 'nb3'
        : value === 'nb3-google' ? 'nb3-google'
        : value === 'flow' ? 'flow'
        : value === 'fal' ? 'fal'
        : value === 'runninghub' ? 'runninghub'
        : 'api';
}

export function readLayerSplitChannel(): LayerSplitChannel {
    try {
        return normalizeLayerSplitChannel(localStorage.getItem(LAYER_SPLIT_CHANNEL_STORAGE_KEY));
    } catch {
        return 'api';
    }
}

export function writeLayerSplitChannel(channel: LayerSplitChannel): void {
    try {
        localStorage.setItem(LAYER_SPLIT_CHANNEL_STORAGE_KEY, channel);
    } catch {
        /* ignore */
    }
}

export function layerSplitCredentialModelId(channel: LayerSplitChannel): string {
    if (channel === 'soon') return SEEDREAM_55_SOON_MODEL_ID;
    if (channel === 'api55') return LAYER_SPLIT_API55_CREDENTIAL_MODEL_ID;
    if (channel === 'nb3-google') return GOOGLE_NANO_BANANA_3_OFFICIAL_ID;
    return isLayerSplitFalChannel(channel)
        ? LAYER_SPLIT_FAL_MODEL_ID
        : channel === 'runninghub' ? LAYER_SPLIT_RH_MODEL_ID : LAYER_SPLIT_MODEL_ID;
}

export function layerSplitHistoryModelName(channel: LayerSplitChannel): string {
    if (channel === 'soon') return '图层分解 · Seedream 5.5 · Soon';
    if (channel === 'api55') return '图层分解 · Seedream 5.5 · API';
    if (channel === 'fal55') return '图层分解 · Seedream 5.5 · Fal';
    if (channel === 'nb3') return '图层分解 · Nano Banana 3 · Fal';
    if (channel === 'nb3-google') return '图层分解 · Nano Banana 3 · Google';
    if (channel === 'flow') return '图层分解 · Nano Banana 3 · Flow';
    return channel === 'fal' ? '图层分解 · Fal' : channel === 'runninghub' ? '图层分解 · RH' : LAYER_SPLIT_HISTORY_MODEL;
}

export function layerSplitMissingKeyMessage(channel: LayerSplitChannel): string {
    if (channel === 'soon') return '请先在 API 设置的 Soon 渠道配置 API Key';
    if (channel === 'nb3-google') return '请先在 API 设置的 Google 渠道填写 API Key';
    if (channel === 'api55') return '请先在「模型接口配置」中为 Seedream 5.5 API（seedream-5.5-api）填写 API Key';
    if (channel === 'runninghub') return '请先在「模型接口配置」中为 RunningHub 模型填写 API Key（企业级-共享）';
    return isLayerSplitFalChannel(channel)
        ? '请先在 API 设置中填写 Fal 渠道 Key'
        : '未配置 Seedream 5.0 Pro API Key（seedream-5.0-pro-api）';
}

export type SplitBBox = [number, number, number, number];
export interface SplitRegion {
    refId: string;
    bbox: SplitBBox;
}

export function normalizeBox(
    rect: { left: number; top: number; width: number; height: number },
    imageScreenW: number,
    imageScreenH: number,
): SplitBBox {
    const clamp = (v: number) => Math.min(1000, Math.max(0, Math.round(v)));
    const x1 = clamp((rect.left / imageScreenW) * 1000);
    const y1 = clamp((rect.top / imageScreenH) * 1000);
    const x2 = clamp(((rect.left + rect.width) / imageScreenW) * 1000);
    const y2 = clamp(((rect.top + rect.height) / imageScreenH) * 1000);
    return [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
}

/** 屏幕坐标 → 元素本地 CSS 像素（画布 CSS zoom 后 getBoundingClientRect 会放大） */
export function clientPointToLocal(
    clientX: number,
    clientY: number,
    rect: { left: number; top: number; width: number; height: number },
    localW: number,
    localH: number,
): { x: number; y: number } {
    const sx = rect.width > 0 ? localW / rect.width : 1;
    const sy = rect.height > 0 ? localH / rect.height : 1;
    return {
        x: (clientX - rect.left) * sx,
        y: (clientY - rect.top) * sy,
    };
}

export const bboxToRelative = (b: SplitBBox): SplitBBox =>
    b.map((v) => v / 1000) as SplitBBox;

const REF_TOKEN =
    /\[@(image|video|audio|region):([\w]+)(?::([^:\]]*))?(?::(https?:\/\/[^\]]+))?\]|\[@ref:(image|video|audio|region):([\w]+)(?::([^\]]*))?\]/g;

function bboxTag(r: SplitRegion): string {
    return `<bbox>${r.bbox.slice(0, 4).map((v) => Math.round(v)).join(' ')}</bbox>`;
}

export function convertRefTokens(rawPrompt: string, regions: SplitRegion[]): string {
    return rawPrompt
        .replace(REF_TOKEN, (...m) => {
            const type = m[1] ?? m[5];
            const refId = m[2] ?? m[6];
            if (type !== 'region') return '';
            const r = regions.find((x) => x.refId === refId);
            return r && r.bbox.length >= 4 ? bboxTag(r) : '';
        })
        .replace(/ {2,}/g, ' ')
        .trim();
}

export function stripRegionToken(prompt: string, refId: string): string {
    return prompt.replace(new RegExp(`\\[@region:${refId}(?::[^\\]]*)?\\]\\s?`, 'g'), '');
}

export function insertToken(text: string, token: string, caret?: number): string {
    if (caret === undefined) {
        return `${text}${text.length > 0 && !text.endsWith(' ') ? ' ' : ''}${token} `;
    }
    const head = text.slice(0, caret);
    const tail = text.slice(caret);
    const padL = head.length > 0 && !head.endsWith(' ') ? ' ' : '';
    const padR = tail.length > 0 && !tail.startsWith(' ') ? ' ' : '';
    return `${head}${padL}${token}${padR}${tail}`;
}

/** Fal layerize：空 prompt 表示自动拆主要元素；有框选则转成 bbox */
export function buildLayerSplitPrompt(rawPrompt: string, regions: SplitRegion[]): string {
    const converted = convertRefTokens(rawPrompt, regions);
    if (converted) return converted.slice(0, LAYER_SPLIT_PROMPT_MAX);
    if (!regions.length) return '';
    return regions.map(bboxTag).join(' ').slice(0, LAYER_SPLIT_PROMPT_MAX);
}

export function looksLikeHtmlBody(text: string): boolean {
    const s = String(text || '').trim();
    return /^<!doctype html/i.test(s) || /^<html[\s>]/i.test(s);
}

export function describeLayerSplitBadResponse(url: string, status: number, text: string): string {
    if (looksLikeHtmlBody(text)) {
        return `图层分解接口返回了网页而不是 JSON（HTTP ${status}）。当前请求 ${url}，请确认 Seedream 5.0 Pro Layerize 渠道可用。`;
    }
    const clipped = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    return clipped
        ? `图层分解失败（HTTP ${status}）：${clipped}`
        : `图层分解失败（HTTP ${status}）`;
}

export function resolveLayerSplitApiRoot(baseUrl: string): string {
    let u = String(baseUrl || '').trim();
    if (u && !/^https?:\/\//i.test(u)) u = `https://${u}`;
    u = u.replace(/\/+$/, '');
    u = u.replace(/\/openapi\/v2\/seedream-v5-pro\/layer-decomposition$/i, '');
    u = u.replace(/\/openapi\/v2$/i, '');
    u = u.replace(/\/v1$/i, '');
    return u.replace(/\/+$/, '');
}

export function isPublicHttpImageUrl(url: string | undefined | null): boolean {
    const u = String(url || '').trim();
    if (!/^https?:\/\//i.test(u)) return false;
    try {
        const host = new URL(u).hostname.toLowerCase();
        if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local')) {
            return false;
        }
        return true;
    } catch {
        return false;
    }
}

export function extractLayerSplitResultUrls(json: Record<string, unknown>): string[] {
    const root = json.data && typeof json.data === 'object' && !Array.isArray(json.data)
        ? { ...json, ...(json.data as Record<string, unknown>) }
        : json;
    const fromLayers: string[] = [];
    if (Array.isArray(root.layers)) {
        for (const layer of root.layers) {
            if (!layer || typeof layer !== 'object') continue;
            const rec = layer as { url?: string; image?: { url?: string } };
            const url = String(rec.image?.url || rec.url || '').trim();
            if (url) fromLayers.push(url);
        }
    }
    const buckets: unknown[] = [];
    if (Array.isArray(json.data)) buckets.push(...json.data);
    if (Array.isArray(root.data)) buckets.push(...root.data);
    if (Array.isArray(root.results)) buckets.push(...root.results);
    if (Array.isArray(root.images)) buckets.push(...root.images);
    if (Array.isArray(root.urls)) buckets.push(...root.urls);
    const urls: string[] = [];
    for (const item of buckets) {
        if (typeof item === 'string' && item.trim()) {
            urls.push(item.trim());
            continue;
        }
        if (!item || typeof item !== 'object') continue;
        const rec = item as { url?: string; b64_json?: string; b64Json?: string };
        const b64 = String(rec.b64_json || rec.b64Json || '').trim();
        if (b64) {
            urls.push(b64.startsWith('data:') ? b64 : `data:image/png;base64,${b64}`);
            continue;
        }
        const url = String(rec.url || '').trim();
        if (url) urls.push(url);
    }
    if (fromLayers.length > urls.length) return [...new Set(fromLayers)];
    // Soon 的 url 是封面，urls 才是完整图层；仅无列表时使用单图兜底。
    if (!urls.length && typeof root.url === 'string' && root.url.trim()) return [root.url.trim()];
    const merged = urls.length >= fromLayers.length ? urls : fromLayers;
    return [...new Set(merged.filter(Boolean))];
}

export function layerSplitTaskStatus(json: Record<string, unknown>): string {
    const root = json.data && typeof json.data === 'object' && !Array.isArray(json.data)
        ? (json.data as Record<string, unknown>)
        : json;
    return String(root.status || root.task_status || json.status || json.task_status || '').trim().toUpperCase();
}

export function isLayerSplitFailStatus(status: string): boolean {
    return ['FAILED', 'ERROR', 'CANCELLED', 'CANCELED'].includes(status);
}

export function isLayerSplitSuccessStatus(status: string): boolean {
    return ['SUCCESS', 'SUCCEEDED', 'COMPLETED', 'DONE', 'FINISHED'].includes(status);
}

export function extractLayerSplitTaskId(json: Record<string, unknown>): string {
    const nested = json.data && typeof json.data === 'object' && !Array.isArray(json.data)
        ? (json.data as Record<string, unknown>)
        : json;
    const id =
        nested.request_id ??
        nested.requestId ??
        nested.taskId ??
        nested.task_id ??
        nested.id ??
        json.request_id ??
        json.requestId ??
        json.taskId ??
        json.task_id;
    return String(id || '').trim();
}

export function layerSplitErrorMessage(json: Record<string, unknown>, fallback: string): string {
    const err = json.error;
    if (err && typeof err === 'object' && typeof (err as { message?: string }).message === 'string') {
        const m = String((err as { message: string }).message).trim();
        if (m && !looksLikeHtmlBody(m)) return m;
    }
    const msg = String(json.errorMessage || json.error_message || json.message || json.msg || '').trim();
    if (msg && !looksLikeHtmlBody(msg)) return msg;
    const failed = json.failedReason;
    if (failed && typeof failed === 'object') {
        const rec = failed as { exception_message?: string; message?: string };
        const detail = String(rec.exception_message || rec.message || '').trim();
        if (detail && !looksLikeHtmlBody(detail)) return detail;
    }
    return fallback;
}


import { apiConfigManager } from '../../config/api.manager';
import { isSeedance25FamilyModel } from '../../config/api.constants';
import { getOpenRouterVideoModel, OPENROUTER_SEEDANCE_25_MODEL_ID } from '../../config/openRouterVideoModels';
import { getLastUsedModel } from '../../utils/modelSettingsMemory';
import { OSS_REMOTE_URL_SETTING_KEY, OSS_THUMBNAIL_URL_SETTING_KEY, OSS_UPLOADING_SETTING_KEY, OSS_URL_ONLY_MODE_KEY } from '../../utils/ossNodeSettingsKeys';

export type SceneMedia = { name: string; group: string; path: string; url: string; thumb?: string };

const GENERIC_SHARE = new Set(['办公室', '场景', '道具', '人物', '参考图', '参考']);

function coreName(name: string): string {
    return name.replace(/[·•].*$/, '').replace(/设定$/, '').replace(/[_\s-]+/g, '').trim();
}

function longestShare(hay: string, name: string): string {
    let best = '';
    for (let start = 0; start < name.length; start += 1) {
        for (let end = name.length; end > start + best.length; end -= 1) {
            const slice = name.slice(start, end);
            if (hay.includes(slice)) {
                best = slice;
                break;
            }
        }
    }
    return best;
}

/** 场次正文里点到的项目图片。全名命中，或至少连续三字且不是「办公室」这类泛词。 */
export function matchSceneMedia(items: readonly SceneMedia[], text: string): SceneMedia[] {
    const hay = text.replace(/\s+/g, '');
    if (hay.length < 2) return [];
    const seen = new Set<string>();
    const matched: SceneMedia[] = [];
    for (const item of items) {
        const name = coreName(item.name);
        if (!item.url || name.length < 2 || seen.has(item.url)) continue;
        const share = longestShare(hay, name);
        const hit = hay.includes(name) || (share.length >= 2 && share.length === name.length) || (share.length >= 3 && !GENERIC_SHARE.has(share));
        if (!hit) continue;
        seen.add(item.url);
        matched.push(item);
    }
    return matched;
}

/** 已有公网地址的图直接入节点。画面用缩略图，原图留在远程地址，避免七牛原图上屏变成灰块。 */
export function publicImagePayload(payload: Record<string, unknown>, url: string, name?: string, thumb?: string): Record<string, unknown> {
    const clean = url.trim().replace(/[?#].*$/, '');
    const display = String(thumb || '').trim().replace(/[?#].*$/, '');
    const show = display && /\/thumbnails\//i.test(display) ? display : clean;
    const settings = payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings)
        ? { ...payload.settings as Record<string, unknown> }
        : {};
    const next: Record<string, unknown> = {
        ...payload,
        type: String(payload.type || 'input-image'),
        content: show,
        url: clean,
        nodeName: payload.nodeName || name,
        settings: {
            ...settings,
            mediaType: 'image',
            [OSS_REMOTE_URL_SETTING_KEY]: clean,
            ...(display && display !== clean ? { [OSS_THUMBNAIL_URL_SETTING_KEY]: display } : {}),
            [OSS_URL_ONLY_MODE_KEY]: true,
            [OSS_UPLOADING_SETTING_KEY]: false,
            disableThumbnailCreationOnImport: true,
        },
    };
    delete next.path;
    delete next.filePath;
    delete next.imageIndex;
    delete next.attachmentIndex;
    delete next.chatImageIndex;
    return next;
}

function resolveVideoModel(requested: string): string {
    const configs = apiConfigManager.getConfigs().filter(item => item.type === 'Video');
    const family = configs.filter(item => isSeedance25FamilyModel(item.id));
    const text = requested.trim();
    if (getOpenRouterVideoModel(text)) return text;
    const exactId = configs.find(item => item.id === text);
    if (exactId) return exactId.id;
    if (!text || /seedance\s*2[.\s-]*5|即梦\s*2\.?5|豆包.*2\.?5/i.test(text)) {
        const last = getLastUsedModel('gen-video');
        if (last && family.some(item => item.id === last)) return last;
        return family.find(item => item.id === 'seedance-2.5-fal')?.id || family[0]?.id || 'seedance-2.5-fal';
    }
    const exact = configs.find(item => item.id === text || item.modelName === text || item.provider === text);
    if (exact) return exact.id;
    const fuzzy = configs.find(item => item.provider.includes(text) || item.id.includes(text) || item.modelName.includes(text));
    return fuzzy?.id || text;
}

/** 创作台视频节点：Seedance 2.5 用全能参考，比例、分辨率、时长写成节点能认的字段。 */
export function normalizeCreativeDeskVideoPayload(payload: Record<string, unknown>): Record<string, unknown> {
    const type = String(payload.type || payload.nodeType || '').trim();
    if (type && type !== 'gen-video') return payload;
    const mentioned = payload.model || payload.ratio || payload.resolution || payload.duration || payload.mode || payload.workflowMode;
    if (type !== 'gen-video' && !mentioned) return payload;
    const settings = payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings)
        ? { ...payload.settings as Record<string, unknown> }
        : {};
    const model = resolveVideoModel(String(payload.model || settings.model || ''));
    if (model) settings.model = model;
    const modeText = String(payload.mode || payload.workflowMode || settings.mode || '');
    if ((isSeedance25FamilyModel(model) || model === OPENROUTER_SEEDANCE_25_MODEL_ID) && (!modeText || /全能参考|^auto$|参考生成/i.test(modeText))) {
        settings.seedance25WorkflowMode = modeText.includes('参考生成') ? 'reference' : 'auto';
        settings.veoFramesMode = false;
    }
    const ratio = String(payload.ratio || settings.ratio || '').replace(/\s+/g, '');
    if (ratio) settings.ratio = ratio;
    const resolution = String(payload.resolution || settings.resolution || '').trim().toLowerCase();
    if (resolution) settings.resolution = resolution;
    const duration = payload.duration ?? settings.duration;
    if (typeof duration === 'number' && Number.isFinite(duration)) settings.duration = `${duration}s`;
    else if (typeof duration === 'string' && duration.trim()) settings.duration = /s$/i.test(duration.trim()) ? duration.trim() : `${duration.trim()}s`;
    return { ...payload, ...(model ? { model } : {}), settings };
}

type CanvasNodeLike = { id?: string; type?: string; nodeName?: string; content?: unknown; prompt?: string; settings?: Record<string, unknown> };

function sameUrl(node: CanvasNodeLike, url: string): boolean {
    const clean = url.replace(/[?#].*$/, '');
    const content = String(node.content || '').replace(/[?#].*$/, '');
    const remote = String(node.settings?.[OSS_REMOTE_URL_SETTING_KEY] || '').replace(/[?#].*$/, '');
    return content === clean || remote === clean;
}

/** 把场次正文里点到、但还没连上的项目原图补进 fromNodes。已在画布上的不重复建节点。 */
export async function expandSceneReferencePayload(
    payload: Record<string, unknown>,
    media: readonly SceneMedia[],
    readState: () => Promise<Record<string, unknown>>,
    place: (item: SceneMedia) => Promise<string>,
): Promise<Record<string, unknown>> {
    const state = await readState();
    const nodes = Array.isArray(state.nodes) ? state.nodes as CanvasNodeLike[] : [];
    const to = String(payload.to || payload.toNodeId || '').trim();
    const target = nodes.find(node => node.id === to);
    const prompt = [payload.prompt, target?.prompt, target?.nodeName].filter(item => typeof item === 'string').join('\n');
    const matched = matchSceneMedia(media, prompt);
    if (!matched.length) return payload;
    const from = new Set<string>(
        (Array.isArray(payload.fromNodes) ? payload.fromNodes : []).map(item => String(item).trim()).filter(Boolean),
    );
    for (const item of matched) {
        const existing = nodes.find(node => (node.type === 'input-image' || node.type === 'preview') && node.id && sameUrl(node, item.url));
        if (existing?.id) {
            from.add(existing.id);
            continue;
        }
        const created = await place(item);
        if (created) from.add(created);
    }
    return { ...payload, to, fromNodes: [...from], syncReference: true };
}

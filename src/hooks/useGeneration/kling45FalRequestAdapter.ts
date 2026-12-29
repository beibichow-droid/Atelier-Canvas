import type { CanvasNode, Connection, Kling45FalDraft } from '../../types';
import { isLikelyVideoRefUrl } from '../../utils/agentAliyunOssMedia';
import { KLING_45_COMFLY_MODEL, normalizeKlingOfficialBaseUrl } from '../../config/klingOfficial';
import { getFalPrefix } from '../../utils/falComflyApi';
import { isReplicateModel } from '../../utils/replicate';
import {
    KLING_45_RUNWARE_ID,
    isKling45ComflyModel,
    kling45AllowsEndOnly,
    isKling45FalModel,
    isKling45Model,
    kling45Mode,
    kling45Params,
    KLING_45_FAL,
} from '../../utils/kling45Fal';
import { resolveKlingV4FalImageUrls } from '../../utils/klingV4Fal';

export function pickKling45FalDraft(data: unknown): Kling45FalDraft | undefined {
    if (!data || typeof data !== 'object') return;
    const obj = data as Record<string, unknown>;
    const id = typeof obj.draft_id === 'string' ? obj.draft_id.trim() : '';
    if (id) {
        const expiresAt = Number(obj.draft_expires_at);
        return Number.isFinite(expiresAt) && expiresAt > 0 ? { id, expiresAt } : { id };
    }
    for (const nested of Array.isArray(data) ? data : [obj.data, obj.output, obj.result]) {
        const draft = pickKling45FalDraft(nested);
        if (draft) return draft;
    }
}

function resolveDraftId(node: CanvasNode, nodes: CanvasNode[], connections: Connection[]): string {
    const manual = node.settings?.kling45FalDraftInput?.trim();
    const sources = new Set(connections.filter(c => c.to === node.id).map(c => c.from));
    const upstream = nodes.filter(n => sources.has(n.id) && n.type === 'gen-video' && isKling45Model(n.settings?.model));
    if (!manual && upstream.length > 1) throw new Error('请只连接一个可灵 4.5 草稿节点，或指定草稿 ID');
    const draft = (upstream[0] || node).settings?.kling45FalDraft;
    if (manual && manual !== draft?.id) return manual;
    if (!draft?.id) throw new Error('请先生成 480p 草稿、连接草稿节点，或在生成设置中填写草稿 ID');
    if ((draft.model || KLING_45_FAL.id) !== node.settings?.model) throw new Error('请使用同一渠道生成的可灵 4.5 草稿');
    if (draft.expiresAt && draft.expiresAt <= Date.now()) throw new Error('可灵 4.5 草稿已过期，请重新生成 480p 草稿');
    return draft.id;
}

type Kling45Request = {
    node: CanvasNode;
    nodes?: CanvasNode[];
    connections?: Connection[];
    baseUrl: string;
    prompt: string;
    refImages: string[];
    refMetaByRawUrl?: Map<string, { type: string }>;
    getConnectedImageForInput: (nodeId: string, input: string) => string | null;
};

export function resolveKling45Input(params: Kling45Request) {
    const { node, nodes = [], connections = [], refImages, getConnectedImageForInput } = params;
    const settings = node.settings || {};
    const mode = kling45Mode(settings);
    const options = kling45Params(settings);
    if (mode === 'draft') {
        return { ...options, draftId: resolveDraftId(node, nodes, connections), prompt: '', start: '', end: '' };
    }
    const prompt = params.prompt.trim();
    if (isReplicateModel(settings.model)) {
        if (settings.kling45FalDraftMode) throw new Error('Replicate 不支持草稿转高清，请切换至常规生产或首尾帧');
        if (!prompt) throw new Error('Replicate 可灵 4.5 文生和图生视频均需填写提示词');
    }
    if (isKling45ComflyModel(settings.model) && !prompt) {
        throw new Error('可灵 4.5 文生和图生视频均需填写提示词');
    }
    if (Array.from(params.refMetaByRawUrl?.values() || []).some(ref => ref.type !== 'image') || refImages.some(isLikelyVideoRefUrl)) {
        throw new Error(isReplicateModel(settings.model) ? 'Replicate 可灵 4.5 仅支持图片输入' : '可灵 4.5 仅支持图片输入。转换 480p 草稿请选「草稿转高清」');
    }
    if (refImages.length > 2) throw new Error('可灵 4.5 最多支持两张图片，分别作为首帧和尾帧');
    let [start, end] = refImages;
    if (mode === 'frames') {
        const first = getConnectedImageForInput(node.id, 'veo_start');
        const last = getConnectedImageForInput(node.id, 'veo_end');
        if (first || last) [start, end] = [first || '', last || ''];
        if (!start && !end) throw new Error(kling45AllowsEndOnly(settings.model) ? '请连接首帧或尾帧图片' : '请连接首帧图片');
    }
    if (!start && !end && !prompt) throw new Error('可灵 4.5 文生视频需要提示词');
    if ((!start && !end) || !isKling45FalModel(settings.model)) {
        let english = 0;
        let other = 0;
        for (const ch of prompt) {
            if (ch.charCodeAt(0) < 128) english++;
            else other++;
        }
        const maxEnglish = 52000;
        const maxOther = 22000;
        if (english / maxEnglish + other / maxOther > 1) {
            throw new Error(`提示词过长，最多支持 ${maxEnglish} 个英文字符或 ${maxOther} 个其他字符`);
        }
    }
    if (end && !start && !kling45AllowsEndOnly(settings.model)) throw new Error('当前渠道使用尾帧时需要同时连接首帧');
    const count = Number(!!start) + Number(!!end);
    const tagged = count ? prompt.replace(/@(?:图片|img|image_)?([12])(?!\d)/gi, (tag, index) => {
        if (Number(index) > count) return tag;
        return settings.model === KLING_45_RUNWARE_ID ? `<<<image_${index}>>>` : `@image_${start ? index : 2}`;
    }) : prompt;
    return { ...options, prompt: tagged, start, end, draftId: undefined };
}

export async function buildKling45FalRequest(params: Kling45Request) {
    const { prompt, start, end, duration, resolution, ratio, draftId } = resolveKling45Input(params);
    const prefix = `${getFalPrefix(params.baseUrl)}/${KLING_45_FAL.modelName}`;
    if (draftId) return { endpoint: `${prefix}/draft-to-video`, payload: { draft_id: draftId } };

    const payload: Record<string, unknown> = { duration: duration === '自适应' ? null : parseInt(duration, 10), resolution };
    if (prompt) payload.prompt = prompt;
    const frames = [start, end].filter(Boolean);
    if (!frames.length) {
        payload.aspect_ratio = ratio === 'Auto' ? 'auto' : ratio;
        return { endpoint: `${prefix}/text-to-video`, payload };
    }
    const urls = await resolveKlingV4FalImageUrls(frames);
    if (urls.length !== frames.length) throw new Error('无法读取首尾帧，请检查连线或重新上传图片');
    if (start) payload.start_image_url = urls[0];
    if (end) payload.end_image_url = urls[urls.length - 1];
    return { endpoint: `${prefix}/image-to-video`, payload };
}

/** Comfly 透传可灵 4.5 Preview 官方接口（前缀 /kling）；自动时长按官方文档省略 duration。 */
export function buildKling45ComflyRequest(params: {
    baseUrl: string;
    prompt: string;
    start: string;
    end: string;
    duration: string;
    resolution: string;
    ratio: string;
    draftId?: string;
}) {
    const base = `${normalizeKlingOfficialBaseUrl(params.baseUrl)}/kling`;
    const options = { watermark_info: { enabled: false } };
    if (params.draftId) {
        return {
            endpoint: `${base}/draft-to-video/${KLING_45_COMFLY_MODEL}`,
            useMultipart: false,
            payload: { draft_id: params.draftId, settings: { resolution: '1080p' }, options },
        };
    }
    const settings: Record<string, unknown> = { resolution: params.resolution };
    if (params.duration !== '自适应') settings.duration = parseInt(params.duration, 10);
    if (!params.start && !params.end) {
        settings.aspect_ratio = params.ratio === 'Auto' ? 'adaptive' : params.ratio;
        return {
            endpoint: `${base}/text-to-video/${KLING_45_COMFLY_MODEL}`,
            useMultipart: false,
            payload: { prompt: params.prompt, settings, options },
        };
    }
    const contents: Array<Record<string, unknown>> = [
        { type: 'prompt', text: params.prompt },
        { type: 'first_frame', url: params.start, id: 'image_1' },
        ...(params.end ? [{ type: 'last_frame', url: params.end, id: 'image_2' }] : []),
    ];
    return {
        endpoint: `${base}/image-to-video/${KLING_45_COMFLY_MODEL}`,
        useMultipart: false,
        payload: { contents, settings, options },
    };
}

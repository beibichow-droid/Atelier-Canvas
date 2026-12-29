/** Hunyuan 3D v3.1 - Fal（Comfly /fal → fal-ai/hunyuan-3d/v3.1/*） */

export const HUNYUAN_3D_PRO_FAL_MODEL_ID = 'hunyuan-3d-pro-fal';
export const HUNYUAN_3D_RAPID_FAL_MODEL_ID = 'hunyuan-3d-rapid-fal';
export const HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID = 'hunyuan-3d-smart-topology-fal';

export const HUNYUAN_3D_PRO_IMAGE_FAL_API_PATH = 'fal-ai/hunyuan-3d/v3.1/pro/image-to-3d';
export const HUNYUAN_3D_PRO_TEXT_FAL_API_PATH = 'fal-ai/hunyuan-3d/v3.1/pro/text-to-3d';
export const HUNYUAN_3D_RAPID_IMAGE_FAL_API_PATH = 'fal-ai/hunyuan-3d/v3.1/rapid/image-to-3d';
export const HUNYUAN_3D_RAPID_TEXT_FAL_API_PATH = 'fal-ai/hunyuan-3d/v3.1/rapid/text-to-3d';
export const HUNYUAN_3D_SMART_TOPOLOGY_FAL_API_PATH = 'fal-ai/hunyuan-3d/v3.1/smart-topology';
export const HUNYUAN_3D_PRO_FAL_API_MODEL = 'fal-ai/hunyuan-3d/v3.1/pro';
export const HUNYUAN_3D_RAPID_FAL_API_MODEL = 'fal-ai/hunyuan-3d/v3.1/rapid';

export const HUNYUAN_3D_PRO_TEXT_MAX = 1024;
export const HUNYUAN_3D_RAPID_TEXT_MAX = 200;
export const HUNYUAN_3D_PRO_FACE_COUNT_DEFAULT = 500000;

export type Hunyuan3dFalKind = 'pro' | 'rapid' | 'topology';
export type Hunyuan3dFalMode = 'text' | 'image' | 'topology';
export type Hunyuan3dFalMaterial = 'geometry' | 'texture' | 'pbr';

const HUNYUAN_3D_FAL_MODELS: Record<string, {
    kind: Hunyuan3dFalKind;
    label: string;
}> = {
    [HUNYUAN_3D_PRO_FAL_MODEL_ID]: { kind: 'pro', label: 'Hunyuan 3D Pro - Fal' },
    [HUNYUAN_3D_RAPID_FAL_MODEL_ID]: { kind: 'rapid', label: 'Hunyuan 3D Rapid - Fal' },
    [HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID]: { kind: 'topology', label: 'Hunyuan 3D Topology - Fal' },
};

const PRO_MULTI_VIEW_KEYS = [
    'back_image_url',
    'left_image_url',
    'right_image_url',
    'top_image_url',
    'bottom_image_url',
    'left_front_image_url',
    'right_front_image_url',
] as const;

export function isHunyuan3dFalModel(modelId?: string | null): boolean {
    return String(modelId || '').trim() in HUNYUAN_3D_FAL_MODELS;
}

export function isHunyuan3dFalGenerateModel(modelId?: string | null): boolean {
    const kind = resolveHunyuan3dFalKind(modelId);
    return kind === 'pro' || kind === 'rapid';
}

export function isHunyuan3dFalTopologyModel(modelId?: string | null): boolean {
    return resolveHunyuan3dFalKind(modelId) === 'topology';
}

export function resolveHunyuan3dFalKind(modelId?: string | null): Hunyuan3dFalKind | null {
    return HUNYUAN_3D_FAL_MODELS[String(modelId || '').trim()]?.kind ?? null;
}

export function formatHunyuan3dFalLabel(modelId?: string | null): string {
    return HUNYUAN_3D_FAL_MODELS[String(modelId || '').trim()]?.label || 'Hunyuan 3D - Fal';
}

export function resolveHunyuan3dFalMode(params: {
    modelId?: string | null;
    imageCount?: number;
}): Hunyuan3dFalMode {
    const kind = resolveHunyuan3dFalKind(params.modelId);
    if (kind === 'topology') return 'topology';
    if ((params.imageCount || 0) > 0) return 'image';
    return 'text';
}

export function resolveHunyuan3dFalApiPath(params: {
    modelId?: string | null;
    mode?: Hunyuan3dFalMode;
    imageCount?: number;
}): string {
    const kind = resolveHunyuan3dFalKind(params.modelId);
    const mode = params.mode || resolveHunyuan3dFalMode({ modelId: params.modelId, imageCount: params.imageCount });
    if (kind === 'topology' || mode === 'topology') return HUNYUAN_3D_SMART_TOPOLOGY_FAL_API_PATH;
    if (kind === 'rapid') {
        return mode === 'image' ? HUNYUAN_3D_RAPID_IMAGE_FAL_API_PATH : HUNYUAN_3D_RAPID_TEXT_FAL_API_PATH;
    }
    return mode === 'image' ? HUNYUAN_3D_PRO_IMAGE_FAL_API_PATH : HUNYUAN_3D_PRO_TEXT_FAL_API_PATH;
}

function clampPrompt(prompt: string, max: number): string {
    return String(prompt || '').trim().slice(0, max);
}

function detectFileType(url: string): 'glb' | 'obj' {
    const clean = url.split('?')[0].split('#')[0].toLowerCase();
    return clean.endsWith('.obj') ? 'obj' : 'glb';
}

function looksLikeObj(url: string): boolean {
    return url.split('?')[0].split('#')[0].toLowerCase().endsWith('.obj');
}

function looksLikeFbx(url: string): boolean {
    return url.split('?')[0].split('#')[0].toLowerCase().endsWith('.fbx');
}

function detectResultFormat(url: string): string {
    const clean = url.split('?')[0].split('#')[0].toLowerCase();
    if (clean.endsWith('.obj')) return 'obj';
    if (clean.endsWith('.fbx')) return 'fbx';
    return detectFileType(url);
}

export function buildHunyuan3dFalPayload(params: {
    modelId?: string | null;
    mode?: Hunyuan3dFalMode;
    prompt?: string;
    material?: Hunyuan3dFalMaterial;
    imageUrls?: string[];
    sourceFileUrl?: string;
}): Record<string, unknown> {
    const kind = resolveHunyuan3dFalKind(params.modelId);
    const mode = params.mode || resolveHunyuan3dFalMode({
        modelId: params.modelId,
        imageCount: params.imageUrls?.length,
    });
    const material = params.material || 'texture';
    const images = (params.imageUrls || []).map((url) => String(url || '').trim()).filter(Boolean);

    if (kind === 'topology' || mode === 'topology') {
        const inputFileUrl = String(params.sourceFileUrl || '').trim();
        return {
            input_file_url: inputFileUrl,
            input_file_type: detectFileType(inputFileUrl),
            polygon_type: 'triangle',
            face_level: 'medium',
        };
    }

    const geometry = material === 'geometry';
    const enablePbr = material === 'pbr';

    if (kind === 'rapid') {
        if (mode === 'image') {
            return {
                input_image_url: images[0] || '',
                enable_geometry: geometry,
                enable_pbr: enablePbr,
            };
        }
        return {
            prompt: clampPrompt(params.prompt || '', HUNYUAN_3D_RAPID_TEXT_MAX),
            enable_geometry: geometry,
            enable_pbr: enablePbr,
        };
    }

    if (mode === 'image') {
        const payload: Record<string, unknown> = {
            input_image_url: images[0] || '',
            generate_type: geometry ? 'Geometry' : 'Normal',
            enable_pbr: enablePbr,
            face_count: HUNYUAN_3D_PRO_FACE_COUNT_DEFAULT,
        };
        images.slice(1, PRO_MULTI_VIEW_KEYS.length + 1).forEach((url, index) => {
            payload[PRO_MULTI_VIEW_KEYS[index]] = url;
        });
        return payload;
    }

    return {
        prompt: clampPrompt(params.prompt || '', HUNYUAN_3D_PRO_TEXT_MAX),
        generate_type: geometry ? 'Geometry' : 'Normal',
        enable_pbr: enablePbr,
        face_count: HUNYUAN_3D_PRO_FACE_COUNT_DEFAULT,
    };
}

type FalFile = { url?: string; file_name?: string; content_type?: string };

function fileUrl(value: unknown): string {
    if (!value) return '';
    if (typeof value === 'string') return value.trim();
    if (typeof value === 'object' && !Array.isArray(value)) {
        return String((value as FalFile).url || '').trim();
    }
    return '';
}

function unwrapFalData(data: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
    if (!data || typeof data !== 'object') return null;
    if (data.data && typeof data.data === 'object' && !Array.isArray(data.data)) {
        return data.data as Record<string, unknown>;
    }
    if (data.output && typeof data.output === 'object' && !Array.isArray(data.output)) {
        return data.output as Record<string, unknown>;
    }
    return data;
}

export type Hunyuan3dFalExtraFile = {
    format: string;
    url: string;
    fileName?: string;
};

export type Hunyuan3dFalResult = {
    sourceUrl: string;
    format: string;
    thumbnailUrl: string;
    extras?: Hunyuan3dFalExtraFile[];
};

export function extractFalRequestId(data: Record<string, unknown> | null | undefined): string {
    if (!data || typeof data !== 'object') return '';
    const nested = unwrapFalData(data) || {};
    return String(
        data.request_id ||
            data.requestId ||
            data.task_id ||
            data.taskId ||
            nested.request_id ||
            nested.requestId ||
            nested.task_id ||
            nested.taskId ||
            '',
    ).trim();
}

export function pickHunyuan3dFalResult(data: Record<string, unknown> | null | undefined): Hunyuan3dFalResult | null {
    const bag = unwrapFalData(data);
    if (!bag) return null;
    const modelUrls = bag.model_urls && typeof bag.model_urls === 'object' && !Array.isArray(bag.model_urls)
        ? (bag.model_urls as Record<string, unknown>)
        : {};
    const namedGlb = fileUrl(modelUrls.glb);
    const namedObj = fileUrl(modelUrls.obj);
    const namedFbx = fileUrl(modelUrls.fbx);
    const bagGlb = fileUrl(bag.model_glb);
    const bagObj = fileUrl(bag.model_obj);
    const meshUrl = fileUrl(bag.model_mesh);
    // model_urls.glb / model_glb / model_mesh 即使没有 .glb 后缀也当网格，避免误选带后缀的 OBJ 后只剩贴图预览
    const isMeshGlb = (url: string) => !!url && !looksLikeObj(url) && !looksLikeFbx(url);
    const glbUrl =
        (isMeshGlb(namedGlb) ? namedGlb : '') ||
        (isMeshGlb(bagGlb) ? bagGlb : '') ||
        (isMeshGlb(meshUrl) ? meshUrl : '');
    const objUrl = namedObj || bagObj || (looksLikeObj(meshUrl) ? meshUrl : '');
    const fbxUrl = namedFbx || (looksLikeFbx(meshUrl) ? meshUrl : '');
    const sourceUrl = glbUrl || objUrl || fbxUrl || meshUrl;
    if (!sourceUrl) return null;
    const extras: Hunyuan3dFalExtraFile[] = [];
    const seen = new Set<string>([sourceUrl]);
    const pushExtra = (format: string, raw: unknown) => {
        const url = fileUrl(raw);
        if (!url || seen.has(url)) return;
        seen.add(url);
        const fileName =
            raw && typeof raw === 'object' && !Array.isArray(raw)
                ? String((raw as FalFile).file_name || '').trim() || undefined
                : undefined;
        extras.push({ format, url, fileName });
    };
    for (const [key, value] of Object.entries(modelUrls)) {
        pushExtra(key, value);
    }
    pushExtra('obj', bag.model_obj);
    pushExtra('glb', bag.model_glb);
    pushExtra('mesh', bag.model_mesh);
    pushExtra('mtl', bag.model_mtl);
    if (Array.isArray(bag.textures)) {
        bag.textures.forEach((item, index) => pushExtra(`texture-${index + 1}`, item));
    }
    return {
        sourceUrl,
        format: glbUrl ? 'glb' : detectResultFormat(sourceUrl),
        thumbnailUrl: fileUrl(bag.thumbnail) || fileUrl(bag.rendered_image),
        extras: extras.length ? extras : undefined,
    };
}

import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { apiConfigManager } from '../../config';
import { flowImageThinking, isFlowWebModel, type FlowImageSize, type FlowThinkingLevel } from '../../config/flowWebModels';
import { selectedFlowProject } from '../../app/workspaceBrowser/flowWebGeneration';
import { workspaceBrowserBridge } from '../../app/workspaceBrowser/workspaceBrowserBridge';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { storeLayerSplitBlobs } from '../../services/layerSplitApi';
import { createHistoryTimeFields } from '../../utils/historySort';
import { resolveOpenAiCompatChatCompletionsUrl } from '../../utils/deepseekOfficial';
import { persistHistoryToStorage } from '../../utils/historyPersistence';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { requestCanvasAccountVision } from '../../utils/toolVisionModels';
import { fetchNativeChatOrCompatible } from '../apiAccess/nativeChatTransport';
import { blobToDataUrl, downscaleImageToMaxEdge } from '../imageExtract/imageExtractEngine';
import { resolveEditAspectRatio } from '../imageExtract/imageExtractService';
import {
    computeBlueprintDiff,
    renderClean3dGuidePngBlob,
    renderCleanPlanPngBlob,
    resolveCameraForPreset,
} from './blueprintEngine';
import type {
    BlueprintCameraPreset,
    BlueprintCategory,
    BlueprintItem,
    BlueprintOpening,
    BlueprintScene,
} from './blueprintTypes';

const VALID_CATEGORIES = new Set<BlueprintCategory>([
    'sofa', 'armchair', 'chair', 'desk', 'dining-table', 'coffee-table',
    'bed', 'cabinet', 'rug', 'plant', 'lamp', 'tv-stand', 'art', 'custom',
]);

/** 检查当前桌面内置浏览器是否已连接有效的 Flow 项目 */
export function probeFlowChannelConnection(): { ready: boolean; label: string } {
    if (!workspaceBrowserBridge.native) {
        return { ready: false, label: 'Flow 渠道需在桌面端内置浏览器中使用' };
    }
    try {
        const url = selectedFlowProject('default');
        const id = url.split('/project/')[1]?.slice(0, 8) || '';
        return { ready: true, label: id ? `已连接 Flow 项目 (${id}…)` : '已连接 Flow 项目' };
    } catch (error) {
        return { ready: false, label: error instanceof Error ? error.message : '请先在内置浏览器登录 Flow 并打开项目' };
    }
}

const SPATIAL_ANALYSIS_PROMPT = [
    'Analyze this interior room photograph and output ONLY a valid JSON object (no markdown fences, no commentary) describing its 2D floorplan and 3D spatial layout in meters:',
    '{',
    '  "room": { "width": 4.6, "depth": 4.4, "height": 2.9 },',
    '  "camera": { "x": 2.3, "z": 4.0, "yawDeg": 0, "fovDeg": 55, "eyeHeight": 1.35 },',
    '  "openings": [',
    '    { "kind": "window", "wall": "north", "offset": 0.5, "width": 1.4 }',
    '  ],',
    '  "items": [',
    '    {',
    '      "name": "White Armchair",',
    '      "category": "armchair",',
    '      "x": 2.6, "z": 2.7, "width": 0.86, "depth": 0.84, "height": 0.82, "elevation": 0, "rotation": -35,',
    '      "photoBbox": [480, 460, 760, 840]',
    '    }',
    '  ]',
    '}',
    'Rules:',
    '- Coordinate system: x in [0, room.width] (left to right), z in [0, room.depth] (north/far wall=0 to south/near wall=room.depth).',
    '- Allowed category values: sofa, armchair, chair, desk, dining-table, coffee-table, bed, cabinet, rug, plant, lamp, tv-stand, art, custom.',
    '- photoBbox is normalized [x1, y1, x2, y2] in 0..1000 on the photograph.',
    '- Use concise Chinese names for items (e.g. "白色扶手椅", "木质书桌", "蓝色地毯").',
    '- Include 3 to 12 main visible furniture/decor items.',
].join('\n');

export function parseSpatialJsonToScene(rawText: string): BlueprintScene {
    const trimmed = String(rawText || '').trim();
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('视觉模型未返回有效的空间 JSON 数据');
    const parsed = JSON.parse(trimmed.slice(start, end + 1)) as {
        room?: { width?: number; depth?: number; height?: number };
        camera?: { x?: number; z?: number; yawDeg?: number; fovDeg?: number; eyeHeight?: number };
        openings?: Array<{ kind?: string; wall?: string; offset?: number; width?: number }>;
        items?: Array<{
            name?: string; category?: string;
            x?: number; z?: number; width?: number; depth?: number; height?: number;
            elevation?: number; rotation?: number; photoBbox?: number[];
        }>;
    };

    const rw = Math.max(2.2, Math.min(14, Number(parsed.room?.width) || 4.6));
    const rd = Math.max(2.2, Math.min(14, Number(parsed.room?.depth) || 4.4));
    const rh = Math.max(2.2, Math.min(5.5, Number(parsed.room?.height) || 2.9));

    const openings: BlueprintOpening[] = (Array.isArray(parsed.openings) ? parsed.openings : [])
        .filter((o) => o && (o.wall === 'north' || o.wall === 'south' || o.wall === 'east' || o.wall === 'west'))
        .slice(0, 8)
        .map((o, idx) => ({
            id: `op-${idx}-${crypto.randomUUID().slice(0, 6)}`,
            kind: o.kind === 'door' ? 'door' : 'window',
            wall: o.wall as BlueprintOpening['wall'],
            offset: Math.max(0.12, Math.min(0.88, Number(o.offset) || 0.5)),
            width: Math.max(0.6, Math.min(3.5, Number(o.width) || 1.2)),
        }));

    const items: BlueprintItem[] = (Array.isArray(parsed.items) ? parsed.items : [])
        .slice(0, 18)
        .map((it, idx) => {
            const cat = VALID_CATEGORIES.has(it.category as BlueprintCategory) ? (it.category as BlueprintCategory) : 'custom';
            const iw = Math.max(0.25, Math.min(rw * 0.9, Number(it.width) || 0.9));
            const id = Math.max(0.25, Math.min(rd * 0.9, Number(it.depth) || 0.8));
            const ih = Math.max(0.02, Math.min(rh - 0.1, Number(it.height) || (cat === 'rug' ? 0.02 : 0.8)));
            const bbox = Array.isArray(it.photoBbox) && it.photoBbox.length === 4
                ? (it.photoBbox.map((v) => Math.max(0, Math.min(1000, Math.round(Number(v) || 0)))) as [number, number, number, number])
                : undefined;
            return {
                id: `item-${idx}-${crypto.randomUUID().slice(0, 6)}`,
                name: String(it.name || `家具 ${idx + 1}`).trim(),
                category: cat,
                x: Math.max(iw / 2, Math.min(rw - iw / 2, Number(it.x) || rw / 2)),
                z: Math.max(id / 2, Math.min(rd - id / 2, Number(it.z) || rd / 2)),
                width: Number(iw.toFixed(2)),
                depth: Number(id.toFixed(2)),
                height: Number(ih.toFixed(2)),
                elevation: Math.max(0, Math.min(rh - 0.2, Number(it.elevation) || 0)),
                rotation: Math.round(Number(it.rotation) || 0),
                visible: true,
                locked: false,
                photoBbox: bbox,
            };
        });

    if (!items.length) {
        throw new Error('未从照片中识别出可编辑家具，请尝试更换视觉模型或图片');
    }

    return {
        room: { width: Number(rw.toFixed(2)), depth: Number(rd.toFixed(2)), height: Number(rh.toFixed(2)), openings },
        camera: {
            x: Math.max(0.3, Math.min(rw - 0.3, Number(parsed.camera?.x) || rw * 0.5)),
            z: Math.max(0.3, Math.min(rd - 0.2, Number(parsed.camera?.z) || rd * 0.88)),
            yawDeg: Math.round(Number(parsed.camera?.yawDeg) || 0),
            fovDeg: Math.max(36, Math.min(78, Math.round(Number(parsed.camera?.fovDeg) || 55))),
            eyeHeight: Math.max(0.8, Math.min(2.2, Number(parsed.camera?.eyeHeight) || 1.35)),
            preset: 'photo',
        },
        items,
    };
}

/** 视觉模型分析室内实景照片 → 生成可编辑 2D/3D 空间蓝图 */
export async function analyzeRoomPhotoToBlueprint(input: {
    photoUrl: string;
    chatConfig: ApiConfig;
    platformGroup?: string;
}): Promise<BlueprintScene> {
    const prepared = await downscaleImageToMaxEdge(input.photoUrl, 1024);
    const accountText = await requestCanvasAccountVision(input.chatConfig, SPATIAL_ANALYSIS_PROMPT, [prepared.dataUrl]);
    if (accountText !== null) {
        if (!accountText.trim()) throw new Error('视觉模型未返回空间识别结果');
        return parseSpatialJsonToScene(accountText);
    }

    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(input.chatConfig.id);
    const apiKey = resolveNodeApiKey(
        input.chatConfig.key,
        apiConfigManager.getGlobalApiKey(),
        input.chatConfig.savedApiKeyId,
        {
            platformGroup: input.platformGroup,
            modelId: input.chatConfig.id,
            modelName: input.chatConfig.modelName,
            baseUrl,
            modelSavedApiKeyId: input.chatConfig.savedApiKeyId,
        },
    );
    if (!apiKey) throw new Error('请先在 API 设置中为视觉对话模型填写 Key');
    if (!baseUrl) throw new Error('未配置视觉对话模型地址');

    const endpoint = resolveOpenAiCompatChatCompletionsUrl(baseUrl);
    const response = await fetchNativeChatOrCompatible(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
            model: input.chatConfig.modelName || input.chatConfig.id,
            temperature: 0.15,
            max_tokens: 2400,
            messages: [
                {
                    role: 'user',
                    content: [
                        { type: 'text', text: SPATIAL_ANALYSIS_PROMPT },
                        { type: 'image_url', image_url: { url: prepared.dataUrl } },
                    ],
                },
            ],
        }),
    });

    if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new Error(`空间识图失败（HTTP ${response.status}）${errText ? `: ${errText.slice(0, 140)}` : ''}`);
    }

    const json = (await response.json()) as {
        choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
    };
    const rawContent = json.choices?.[0]?.message?.content;
    const text = typeof rawContent === 'string'
        ? rawContent
        : Array.isArray(rawContent)
            ? rawContent.map((p) => p?.text || '').join('\n')
            : '';
    return parseSpatialJsonToScene(text);
}

/** 构造蓝图重绘 Prompt（严格对齐 Blueprint Editor `prompts.renderRoom()` 多图角色规范） */
export function buildBlueprintRenderPrompt(input: {
    cameraPreset: BlueprintCameraPreset;
    cameraDesc: string;
    diffSummary: string;
    instruction: string;
}): string {
    const is3dView = input.cameraPreset !== 'photo';
    const lines = [
        'IMAGE 1 is the original interior room photograph (reference for architecture, materials, colors, furniture design, and natural lighting).',
        'IMAGE 2 is the updated orthographic 2D architectural floorplan showing the exact new furniture positions and orientations.',
        'IMAGE 3 is the 3D wireframe perspective and height guide rendered from the target camera viewpoint.',
        is3dView
            ? `Render a photorealistic interior photograph from the exact 3D camera perspective shown in IMAGE 3 (${input.cameraDesc}). Follow IMAGE 1 for finishes, lighting, and furniture identity, and follow IMAGE 2 and IMAGE 3 for exact placement and proportions.`
            : 'Re-render IMAGE 1 from the exact same camera position, lens framing, walls, windows, and lighting, updating ONLY the furniture layout to match IMAGE 2 (floorplan) and IMAGE 3 (3D height/placement guide).',
        'Render natural contact shadows, realistic reflections, and crisp architectural photography quality. NEVER draw any wireframe lines, blueprint grid, bounding boxes, or text labels in the final image.',
        `Layout changes from the original room:\n${input.diffSummary}`,
    ];
    if (input.instruction.trim()) {
        lines.push(`Additional design / lighting instruction: ${input.instruction.trim()}`);
    }
    return lines.join('\n\n');
}

/**
 * 按编辑后的平面蓝图重绘室内实景：
 * 完整支持画布 Flow 渠道（flow-web:image-3 / image / image-pro / image-lite，透传清晰度与思考等级）及 Fal / Soon / 全渠道生图模型！
 */
export async function renderBlueprintRoomWithAi(input: {
    originalPhotoUrl: string;
    photoWidth: number;
    photoHeight: number;
    baselineScene: BlueprintScene | null;
    currentScene: BlueprintScene;
    cameraPreset: BlueprintCameraPreset;
    instruction: string;
    imageConfig: ApiConfig;
    platformGroup?: string;
    flowResolution?: FlowImageSize;
    flowThinking?: FlowThinkingLevel;
    runEditImage: EditImageRunner;
    onStage?: (stage: string) => void;
}): Promise<{ url: string; diffSummary: string }> {
    input.onStage?.('正在生成高对比 2D 蓝图与 3D 线框引导图…');
    const [planBlob, guide3dBlob] = await Promise.all([
        renderCleanPlanPngBlob(input.currentScene),
        renderClean3dGuidePngBlob(input.currentScene, input.cameraPreset),
    ]);
    const [planUrl, guide3dUrl] = await Promise.all([blobToDataUrl(planBlob), blobToDataUrl(guide3dBlob)]);
    const diff = computeBlueprintDiff(input.baselineScene, input.currentScene, input.cameraPreset);
    const camPose = resolveCameraForPreset(input.currentScene, input.cameraPreset);
    const cameraDesc = `camera at (${camPose.x.toFixed(1)}m, ${camPose.z.toFixed(1)}m), yaw ${Math.round(camPose.yawDeg)}°, eye height ${camPose.eyeHeight.toFixed(2)}m`;

    const prompt = buildBlueprintRenderPrompt({
        cameraPreset: input.cameraPreset,
        cameraDesc,
        diffSummary: diff.summary,
        instruction: input.instruction,
    });

    const isFlow = isFlowWebModel(input.imageConfig.id);
    const ratio = resolveEditAspectRatio(input.photoWidth || 1280, input.photoHeight || 960, input.imageConfig);
    const resolution = isFlow ? (input.flowResolution || '2K') : '2K';
    const sourceSettings: Record<string, unknown> | undefined =
        isFlow && flowImageThinking(input.imageConfig.id)
            ? { reasoningEffort: input.flowThinking || 'high' }
            : undefined;

    input.onStage?.(isFlow ? '正在通过 Flow 渠道发送三图条件并重绘实景…' : '正在提交三图条件重绘室内实景…');
    const urls = await input.runEditImage(input.originalPhotoUrl, prompt, input.imageConfig, ratio, resolution, {
        rawPrompt: true,
        platformGroup: isFlow ? undefined : input.platformGroup,
        refImages: [planUrl, guide3dUrl],
        sourceSettings,
    });
    const hit = urls?.find((u) => Boolean(u));
    if (!hit) throw new Error('重绘未返回图片，请检查模型配置或稍后重试');
    const outBlob = await getBlobFromUrl(hit, { compressForApi: false });
    return { url: await blobToDataUrl(outBlob), diffSummary: diff.summary };
}

/** 整图微调（Refine）：同时传入当前重绘图与原始实景图，支持 Flow 渠道与全部画布模型 */
export async function refineBlueprintRenderWithAi(input: {
    currentRenderUrl: string;
    originalPhotoUrl: string;
    photoWidth: number;
    photoHeight: number;
    instruction: string;
    imageConfig: ApiConfig;
    platformGroup?: string;
    flowResolution?: FlowImageSize;
    flowThinking?: FlowThinkingLevel;
    runEditImage: EditImageRunner;
}): Promise<string> {
    const prompt = [
        'IMAGE 1 is the current redesigned room render. IMAGE 2 is the original room reference.',
        `Apply this refinement to IMAGE 1 while keeping the exact room geometry and furniture layout from IMAGE 1: ${input.instruction.trim()}.`,
        'Maintain photorealistic lighting, shadows, and textures.',
    ].join('\n');

    const isFlow = isFlowWebModel(input.imageConfig.id);
    const ratio = resolveEditAspectRatio(input.photoWidth || 1280, input.photoHeight || 960, input.imageConfig);
    const resolution = isFlow ? (input.flowResolution || '2K') : '2K';
    const sourceSettings: Record<string, unknown> | undefined =
        isFlow && flowImageThinking(input.imageConfig.id)
            ? { reasoningEffort: input.flowThinking || 'high' }
            : undefined;

    const urls = await input.runEditImage(input.currentRenderUrl, prompt, input.imageConfig, ratio, resolution, {
        rawPrompt: true,
        platformGroup: isFlow ? undefined : input.platformGroup,
        refImages: [input.originalPhotoUrl],
        sourceSettings,
    });
    const hit = urls?.find((u) => Boolean(u));
    if (!hit) throw new Error('微调未返回图片');
    const outBlob = await getBlobFromUrl(hit, { compressForApi: false });
    return blobToDataUrl(outBlob);
}

/** 保存重绘图或蓝图到历史记录并支持发送到画布 */
export async function saveBlueprintBlobAsHistory(blob: Blob, name: string, modelName: string): Promise<HistoryItem[]> {
    const groupId = crypto.randomUUID();
    const saved = await storeLayerSplitBlobs([blob], [name], `blueprint_${groupId.slice(0, 8)}`);
    let width = 0;
    let height = 0;
    try {
        const bmp = await createImageBitmap(blob);
        width = bmp.width;
        height = bmp.height;
        bmp.close();
    } catch { /* ignore */ }
    const item: HistoryItem = {
        id: crypto.randomUUID(),
        type: 'image',
        status: 'completed',
        progress: 100,
        modelName,
        ...createHistoryTimeFields(Date.now()),
        prompt: `平面蓝图重绘 · ${name}`,
        studioTool: 'blueprint-editor',
        layerSplitGroupId: groupId,
        layerSplitIndex: 0,
        width,
        height,
        url: saved.layerUrls[0],
        originalUrl: saved.remoteUrls[0],
        _assetId: saved.assetIds[0] || undefined,
        ...(saved.usedOss
            ? {
                _globalOssUrlOnly: true,
                ossUploaded: true,
                _ossRemoteUrl: saved.remoteUrls[0],
                _ossThumbnailUrl: saved.layerUrls[0],
            }
            : {}),
    };
    await persistHistoryToStorage([item], { force: true });
    return [item];
}

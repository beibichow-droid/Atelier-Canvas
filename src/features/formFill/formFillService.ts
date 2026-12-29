import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import {
    flowImageOptions,
    isFlowWebModel,
    type FlowImageSize,
    type FlowThinkingLevel,
} from '../../config/flowWebModels';
import { generateInFlow } from '../../app/workspaceBrowser/flowWebGeneration';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { storeLayerSplitBlobs } from '../../services/layerSplitApi';
import { transparentizeLayer } from '../../services/oneClickLayerSplitRuntime';
import { createHistoryTimeFields } from '../../utils/historySort';
import { persistHistoryToStorage } from '../../utils/historyPersistence';
import { blobToDataUrl } from '../imageExtract/imageExtractEngine';
import { hasImageTransparency } from '../imageBrush/imageBrushEngine';
import {
    FORM_MATERIAL_OPTIONS,
    type FormAspectRatio,
    type FormMaterialId,
} from './formFillTypes';

export interface FormFillAiContext {
    imageConfig: ApiConfig;
    resolution?: string;
    platformGroup?: string;
    flowResolution?: FlowImageSize;
    flowThinking?: FlowThinkingLevel;
    runEditImage: EditImageRunner;
    signal?: AbortSignal;
    onStage?: (stage: string) => void;
}

/** 构造官方 Form Fill 文字入形 3D 物理材质塑形 Prompt */
export function buildFormFillTextPrompt(input: {
    rows: string[];
    fgColor: string;
    materialId: FormMaterialId;
    customMaterial: string;
    moldLabel: string;
    gapWidth: number;
}): string {
    const cleanText = input.rows.join(' ').trim() || 'TOMATO';
    const letterCount = Array.from(cleanText.replace(/\s+/g, '')).length;
    const isCustom = input.materialId === 'custom';
    const presetMat = FORM_MATERIAL_OPTIONS.find((m) => m.id === input.materialId);
    const matDesc = isCustom ? (input.customMaterial.trim() || 'fresh glossy red ripe tomato') : (presetMat?.promptDesc || 'glossy inflated 3D vinyl');
    const rowDesc = input.rows.map((r) => `"${r}"`).join(' / ');

    return [
        `Reference Image 1: PRIMARY 3D Shape Distortion & Packing Guide for "${cleanText}" — match this exact bloated silhouette, chunky letter widths, curved seams, and counter sizes.`,
        isCustom
            ? `Sculpt Reference Image 1's exact distorted, ultra-inflated, form-filling 3D letters ${rowDesc} (EXACTLY ${letterCount} standalone characters) made purely out of "${matDesc}", floating isolated on a completely transparent background (PNG alpha channel), with no backdrop and no ground shadow.`
            : `Sculpt Reference Image 1's exact distorted, ultra-inflated, form-filling 3D ${input.fgColor} letters ${rowDesc} (EXACTLY ${letterCount} standalone characters) rendered in ${matDesc}, floating isolated on a completely transparent background (PNG alpha channel), with no backdrop and no ground shadow.`,
        'PRIMARY SILHOUETTE, SPELLING & DISTORTION LOCK (REFERENCE IMAGE 1 IS THE GEOMETRIC AUTHORITY):',
        `- Exact intended characters: ${rowDesc} (${letterCount} characters total). Every sculpted character must be clearly readable while strictly matching Reference Image 1's exact distorted outline and ${input.moldLabel} silhouette.`,
        '- Do NOT slim down, narrow, or revert the letters back to standard thin font proportions. Preserve the exact chunky inflated mass, curved interlocking walls between neighboring letters, and compressed counter hole sizes faithfully in 3D.',
        input.gapWidth >= 6
            ? '- Keep the exact narrow full alpha transparency separation channels visible between neighboring letters completely open and unobstructed without fusing or bridging.'
            : '- Keep a razor-thin, completely open full alpha transparency crevice separating neighboring letters so they press tightly against each other without merging.',
        '- Strictly NO backing slab, NO visible frame or border, and NO ground shadow.',
    ].join(' ');
}

/** 构造官方 Form Fill 图像入形有机塑形 Prompt（双参考图：原物体 + 目标容器轮廓 Alpha 遮罩） */
export function buildFormFillImagePrompt(): string {
    return [
        'Reference Image 1 (first image): Original source subject whose exact identity, colors, surface textures, lighting, and natural materials must be faithfully preserved.',
        'Reference Image 2 (second image): Exact target silhouette mold shape (the solid opaque region defines the EXACT outer boundary, scale, and canvas position that the molded subject must tightly fill; the empty transparent area outside it must remain completely transparent).',
        'Creatively re-compose, squish, squeeze, and organically mold the ENTIRE main subject from Reference Image 1 so its real physical body and authentic details pack tightly edge-to-edge inside the EXACT target silhouette shape shown in Reference Image 2, as if the real 3D subject were playfully pressed inside an invisible glass mold of that exact shape.',
        'Fill 100% of the solid silhouette region right into every crisp edge and corner using ONLY real detailed surface texture of the subject itself, discarding any plain photo backdrop.',
        'Render the molded subject isolated on a completely transparent background (PNG alpha channel), with no backdrop, no visible mold outline, and no ground shadow.',
    ].join(' ');
}

async function runFormFillModel(
    prompt: string,
    refUrls: string[],
    ratio: FormAspectRatio,
    ctx: FormFillAiContext,
): Promise<string> {
    const resToken = ctx.resolution || ctx.flowResolution || '1K';
    let rawUrl = '';

    if (isFlowWebModel(ctx.imageConfig.id)) {
        ctx.onStage?.('正在通过 Flow 渠道进行 3D 形态塑形渲染…');
        const opts = flowImageOptions(ctx.imageConfig.id, {
            ratio,
            resolution: resToken,
            reasoningEffort: ctx.flowThinking || 'low',
        });
        rawUrl = await generateInFlow({
            scope: 'default',
            kind: 'image',
            prompt,
            image: opts,
            references: async () => {
                const blobs: Blob[] = [];
                for (const u of refUrls) {
                    blobs.push(await getBlobFromUrl(u, { compressForApi: false }));
                }
                return blobs;
            },
            check: () => { ctx.signal?.throwIfAborted(); },
            progress: (msg) => ctx.onStage?.(`Flow 渠道：${msg}`),
        });
    } else {
        ctx.onStage?.(`正在通过 ${ctx.imageConfig.provider || ctx.imageConfig.id} 进行 3D 形态塑形渲染…`);
        const urls = await ctx.runEditImage(refUrls[0], prompt, ctx.imageConfig, ratio, resToken, {
            rawPrompt: true,
            refImages: refUrls.slice(1),
            platformGroup: ctx.platformGroup,
        });
        rawUrl = urls?.find((u) => Boolean(u)) || '';
    }

    if (!rawUrl) throw new Error('生图模型未返回有效图片');

    const alphaCheck = await hasImageTransparency(rawUrl);
    if (!alphaCheck.hasAlpha) {
        ctx.onStage?.('模型返回非透明底，正在自动去除背景保留 3D 透明主体…');
        const blob = await getBlobFromUrl(rawUrl, { compressForApi: false });
        const trans = await transparentizeLayer(blob, 'subject');
        return blobToDataUrl(trans);
    }
    return rawUrl;
}

/** 执行文字入形 3D AI 塑形 */
export async function renderFormFillTextWithAi(input: {
    pillowGuideUrl: string;
    rows: string[];
    fgColor: string;
    materialId: FormMaterialId;
    customMaterial: string;
    moldLabel: string;
    gapWidth: number;
    ratio: FormAspectRatio;
    ctx: FormFillAiContext;
}): Promise<string> {
    const prompt = buildFormFillTextPrompt({
        rows: input.rows,
        fgColor: input.fgColor,
        materialId: input.materialId,
        customMaterial: input.customMaterial,
        moldLabel: input.moldLabel,
        gapWidth: input.gapWidth,
    });
    return runFormFillModel(prompt, [input.pillowGuideUrl], input.ratio, input.ctx);
}

/** 执行图像入形有机 AI 塑形 */
export async function renderFormFillImageWithAi(input: {
    sourceSubjectUrl: string;
    containerMaskUrl: string;
    ratio: FormAspectRatio;
    ctx: FormFillAiContext;
}): Promise<string> {
    const prompt = buildFormFillImagePrompt();
    return runFormFillModel(prompt, [input.sourceSubjectUrl, input.containerMaskUrl], input.ratio, input.ctx);
}

/** 保存形态填充成品到历史记录 */
export async function saveFormFillPngAsHistory(blob: Blob, title: string): Promise<HistoryItem> {
    const groupId = crypto.randomUUID();
    const saved = await storeLayerSplitBlobs([blob], [title], `form_fill_${groupId.slice(0, 8)}`);
    let width = 0;
    let height = 0;
    try {
        const bmp = await createImageBitmap(blob);
        width = bmp.width;
        height = bmp.height;
        bmp.close();
    } catch { /* ignore */ }
    const url = saved.layerUrls[0] || (await blobToDataUrl(blob));
    const item: HistoryItem = {
        id: `form-fill-${crypto.randomUUID()}`,
        type: 'image',
        url,
        originalUrl: saved.remoteUrls[0],
        _assetId: saved.assetIds[0] || undefined,
        prompt: `形态填充：${title}`,
        modelName: '形态填充',
        status: 'completed',
        progress: 100,
        width,
        height,
        studioTool: 'form-fill',
        ...createHistoryTimeFields(Date.now()),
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
    return item;
}

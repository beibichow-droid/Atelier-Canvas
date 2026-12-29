import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../generation/editImage/editImageExecution';
import type { SplitRegion } from '../../utils/layerSplit';
import {
    buildLayerPrompt,
    catalogOf,
    plansFromOptions,
    plansFromRegions,
    type OneClickCutoutMode,
    type OneClickLayerPlan,
    type OneClickSplitMode,
    type OneClickSplitOption,
} from '../../utils/oneClickLayerSplit';
import {
    measureImageSize,
    outputSizeOf,
    planLayersWithChat,
    redrawPng,
    renderRegionAnnotation,
    transparentizeLayer,
    type NormalizedBox,
} from '../../services/oneClickLayerSplitRuntime';

function regionBox(region: SplitRegion, id: number): NormalizedBox {
    const [x1, y1, x2, y2] = region.bbox;
    return { id, left: x1 / 1000, top: y1 / 1000, right: x2 / 1000, bottom: y2 / 1000 };
}

export async function runStudioLayerSplit(input: {
    imageUrl: string;
    mode: OneClickSplitMode;
    layerCount: number;
    splitOptions: OneClickSplitOption[];
    regions: SplitRegion[];
    regionPlans?: OneClickLayerPlan[];
    cutoutMode: OneClickCutoutMode;
    imageConfig: ApiConfig;
    chatConfig?: ApiConfig;
    imagePlatformGroup: string;
    chatPlatformGroup: string;
    ossImageBase64?: boolean;
    naturalWidth?: number;
    naturalHeight?: number;
    runEditImage: EditImageRunner;
    shouldCancel: () => boolean;
    onStatus: (status: string, progress: number) => void;
}): Promise<{ blobs: Blob[]; names: string[] }> {
    let plan: OneClickLayerPlan[];
    if (input.mode === 'auto') {
        if (!input.chatConfig) throw new Error('没有可用的视觉对话模型');
        input.onStatus(`正在分析 ${input.layerCount} 个图层…`, 4);
        plan = await planLayersWithChat({
            imageUrl: input.imageUrl,
            count: input.layerCount,
            config: input.chatConfig,
            platformGroup: input.chatPlatformGroup,
        });
    } else if (input.mode === 'options') {
        plan = plansFromOptions(input.splitOptions);
    } else {
        plan = input.regionPlans?.length === input.regions.length ? input.regionPlans : plansFromRegions(input.regions.length);
    }
    if (!plan.length) throw new Error('没有可拆分的图层');
    if (input.shouldCancel()) throw new Error('已取消图层拆分');

    let width = input.naturalWidth || 0;
    let height = input.naturalHeight || 0;
    if (width < 16 || height < 16) {
        const measured = await measureImageSize(input.imageUrl);
        width = measured.width;
        height = measured.height;
    }
    const size = outputSizeOf(width, height);
    const catalog = catalogOf(plan);
    const blobs: Blob[] = [];
    const names: string[] = [];
    const annotationUrls: string[] = [];
    try {
        for (let index = 0; index < plan.length; index++) {
            if (input.shouldCancel()) throw new Error('已取消图层拆分');
            const layer = plan[index];
            input.onStatus(`正在生成第 ${index + 1}/${plan.length} 层…`, Math.round(((index + 0.2) / plan.length) * 100));
            let annotationUrl = '';
            if (input.mode === 'regions') {
                const file = await renderRegionAnnotation({
                    imageUrl: input.imageUrl,
                    box: regionBox(input.regions[index], layer.id),
                    width: size.width,
                    height: size.height,
                });
                annotationUrl = URL.createObjectURL(file);
                annotationUrls.push(annotationUrl);
            }
            const prompt = buildLayerPrompt({ mode: input.mode, layer, catalog, width: size.width, height: size.height });
            const urls = await input.runEditImage(input.imageUrl, prompt, input.imageConfig, 'Auto', '2K', {
                rawPrompt: true,
                platformGroup: input.imagePlatformGroup,
                refImages: annotationUrl ? [annotationUrl] : undefined,
                sourceSettings: input.ossImageBase64 ? { ossImageBase64: true } : undefined,
            });
            const hit = urls?.find((url) => url);
            if (!hit) throw new Error(`「${layer.name}」没有返回图片`);
            const redrawn = await redrawPng(hit, size.width, size.height);
            blobs.push(await transparentizeLayer(redrawn, input.cutoutMode));
            names.push(layer.name);
        }
    } finally {
        annotationUrls.forEach((url) => URL.revokeObjectURL(url));
    }
    if (input.shouldCancel()) throw new Error('已取消图层拆分');
    return { blobs, names };
}

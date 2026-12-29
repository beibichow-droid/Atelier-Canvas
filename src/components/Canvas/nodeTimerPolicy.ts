import type { CanvasNode } from '../../types';
import { getGenNodeOssOriginalUrl } from '../../utils/globalOssMaterial';

/** Pure eligibility policy. Task ownership and elapsed time remain in their existing stores. */
export function wantsNodeGenerationTimer(node: CanvasNode, isGenerationTimerActive: boolean, showCanvasGenerationTimer: boolean): boolean {
    const showExpandGenerationTimer =
        (node.type === 'preview' || node.type === 'input-image') &&
        (Boolean((node as unknown as Record<string, unknown>)._expandPending) ||
            Boolean((node.settings as Record<string, unknown> | undefined)?._expandPending)) &&
        typeof (
            (node as unknown as Record<string, unknown>)._expandTaskStartTime ??
            (node.settings as Record<string, unknown> | undefined)?._expandTaskStartTime
        ) === 'number';
    // 检查是否需要显示秒表（生成图片/视频/RH应用节点/分镜图表 + 扩图预览节点）
    const nodeSettings = node.settings as Record<string, unknown> | undefined;
    const nodeLocalGenerating =
        isGenerationTimerActive ||
        node.isGenerating === true ||
        nodeSettings?.isGenerating === true;
    const nodeGeneratingActive = nodeLocalGenerating;
    const nodeContentStr = typeof node.content === 'string' ? node.content.trim() : '';
    const genProgress =
        typeof nodeSettings?.progress === 'number' ? nodeSettings.progress : 0;
    const generatedImages = nodeSettings?.generatedImages;
    const genImageHasResult =
        nodeContentStr.length > 0 ||
        (Array.isArray(generatedImages) && generatedImages.length > 0);
    // 有旧成片时勿仅凭 !isGenerating 判结束：history/visual 仍活跃（含拖动画布时节点标记被延迟）须继续显示秒表
    const genImageRunFinished =
        (node.type === 'gen-image' ||
            node.type === 'generate-character-image' ||
            node.type === 'generate-scene-image') &&
        genImageHasResult &&
        (!nodeLocalGenerating || genProgress >= 100) &&
        !isGenerationTimerActive;
    const genVideoRunFinished =
        (node.type === 'gen-video' ||
            node.type === 'generate-character-video' ||
            node.type === 'generate-scene-video') &&
        Boolean(nodeContentStr || getGenNodeOssOriginalUrl(node)) &&
        (!nodeLocalGenerating || genProgress >= 100) &&
        !isGenerationTimerActive;
    const generationTimerNodeType =
        node.type === 'gen-image' ||
        node.type === 'gen-video' ||
        node.type === 'gen-music' ||
        node.type === 'gen-speech' ||
        node.type === 'generate-character-image' ||
        node.type === 'generate-scene-image' ||
        node.type === 'generate-character-video' ||
        node.type === 'generate-scene-video' ||
        node.type === 'motion-control' ||
        node.type === 'video-relight' ||
        node.type === 'virtual-try-on' ||
        node.type === 'rh-app' ||
        node.type === 'rh-comfy' ||
        node.type === 'storyboard-chart-node';
    const generationTimerWanted =
        showCanvasGenerationTimer &&
        ((generationTimerNodeType &&
            nodeGeneratingActive &&
            !genVideoRunFinished &&
            !genImageRunFinished) ||
            showExpandGenerationTimer);
    return generationTimerWanted;
}

import type { CanvasNode } from '../../../types';
import { getCompactGenViewportResizePatch } from './utils/compactPreviewUtils';

type SizeSnapshot = Pick<CanvasNode, 'x' | 'y' | 'width' | 'height' | 'settings'>;

/** 只计算提交快照；动画、模型记忆和文档写入由工具栏命令负责。 */
function prepareSizeChange(node: SizeSnapshot, settings: Record<string, unknown>, hasMedia: boolean, ratio: unknown) {
    const viewportPatch = hasMedia ? null : getCompactGenViewportResizePatch(node, ratio);
    const geometryChanged = Boolean(viewportPatch) &&
        (Math.abs((viewportPatch?.width || 0) - node.width) > 0.5 ||
            Math.abs((viewportPatch?.height || 0) - node.height) > 0.5);
    if (viewportPatch) {
        settings.hasCustomSize = undefined;
        settings.savedNodeWidth = undefined;
        settings.savedNodeHeight = undefined;
    }
    return { updates: { ...(viewportPatch || {}), settings }, geometryChanged };
}

export function prepareGenRatioChange(node: SizeSnapshot, hasMedia: boolean, ratio: string) {
    return prepareSizeChange(node, { ...(node.settings || {}), ratio }, hasMedia, ratio);
}

export function prepareGptImageSizeChange(node: SizeSnapshot, hasMedia: boolean, patch: Record<string, unknown>) {
    const settings = { ...(node.settings || {}), ...patch };
    if (patch.ratio != null && settings.ratioBeforeGptAuto) settings.ratioBeforeGptAuto = undefined;
    if (!hasMedia && (patch.ratio != null || patch.gptImage2Resolution != null ||
        patch.gptImage2CustomSize != null || patch.gptImage2AspectRatio != null)) {
        delete settings.previewActualSize;
        delete settings.previewSize;
        delete settings.imageSize;
    }
    // 保持原有空值优先级：空字符串也不能被其它比例字段替换。
    const ratio = patch.gptImage2CustomSize ?? patch.ratio ?? patch.gptImage2AspectRatio;
    return prepareSizeChange(node, settings, hasMedia, ratio);
}
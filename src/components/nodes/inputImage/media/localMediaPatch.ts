import type { CanvasNode } from '../../../../types';
import type { ReplacedInputImageLocalCacheResult } from '../../../../utils/inputImageReplaceLocalCache';
import { calcInputImageNodeDisplaySize } from '../../../../utils/imageOptimizer';

export function planLocalMediaPatch(
    node: CanvasNode, result: ReplacedInputImageLocalCacheResult, original: { width: number; height: number },
    previousFit?: { width: number; height: number },
): Partial<CanvasNode> {
    const { assetId, previewUrl, intrinsic, durableContent } = result;
    const fit = intrinsic && intrinsic.width > 0 && intrinsic.height > 0
        ? calcInputImageNodeDisplaySize(intrinsic.width, intrinsic.height) : null;
    const matches = (size?: { width: number; height: number }) => size && node.width === size.width && node.height === size.height;
    const mayFit = matches(original) || matches(previousFit);
    return {
        ...(durableContent ? { content: durableContent } : {}),
        ...(fit && mayFit ? { width: fit.width, height: fit.height } : {}),
        _contentAssetId: assetId,
        settings: {
            _localCacheAssetId: assetId, _assetId: assetId, _contentAssetId: assetId, _dropPreviewPending: false,
            ...(previewUrl ? { _canvasDisplayPreviewUrl: previewUrl, _useCanvasPreviewDisplay: true } : {}),
            ...(fit && intrinsic ? { imageSize: `${intrinsic.width}×${intrinsic.height}`,
                ...(mayFit ? { hasCustomSize: undefined } : {}) } : {}),
            ...(durableContent ? { _blobUrl: undefined } : {}),
        },
    };
}


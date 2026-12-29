import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box } from 'lucide-react';
import type { AssetPreviewEntry, PanoramaEntry, StudioEntry } from './threeDOverlayStore';
import { ThreeDPreviewChrome, type PhotographyState } from './ThreeDPreviewChrome';
import { DEFAULT_3D_PREVIEW_LIGHTS, useAssetPreview, usePanoramaPreview, type ThreeDPreviewLights } from './useThreeDViewers';
import { glbUrl, resolvePreviewAsset } from './threeDModel';
import { pickThreeDDisplayImageUrl, pickThreeDMeshDisplayUrl } from './threeDDisplay';
import { AmbientHalo } from './ThreeDNodeSurface';
import type { PreviewStatus } from './threeDPreviewTypes';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const RATIOS = ['16:9', '3:2', '1:1', '9:16'];

function usePhotography(
    capturePhoto: (ratio?: string) => string | null,
    onCapture: (src: string, ratio: string) => void,
): PhotographyState {
    const [viewfinderActive, setViewfinderActive] = useState(false);
    const [capturing, setCapturing] = useState(false);
    const [ratio, setRatio] = useState('16:9');
    return {
        viewfinderActive,
        capturing,
        ratio,
        ratios: RATIOS,
        setRatio,
        toggleViewfinder: () => setViewfinderActive((value) => !value),
        capture: () => {
            if (capturing) return;
            const src = capturePhoto(ratio);
            if (!src) return;
            setCapturing(true);
            onCapture(src, ratio);
            window.setTimeout(() => setCapturing(false), 400);
        },
    };
}

export function ThreeDPanoramaPreview({
    entry,
    onClose,
    onCapture,
}: {
    entry: PanoramaEntry;
    onClose: () => void;
    onCapture: (src: string, ratio: string, title: string) => void;
}) {
    useUiLanguage();
    const mountRef = useRef<HTMLElement>(null);
    const viewer = usePanoramaPreview(mountRef, entry.src);
    const photography = usePhotography(viewer.capturePhoto, (src, ratio) => onCapture(src, ratio, entry.title));
    return (
        <ThreeDPreviewChrome
            title={entry.title}
            subtitle="3D 全景预览"
            instructions="拖拽即可环视，滚轮可缩放"
            status={viewer.status}
            onClose={onClose}
            onRetry={viewer.retry}
            onResetCamera={viewer.resetCamera}
            photography={photography}
        >
            <section ref={mountRef} className="absolute inset-0" aria-label={tUi("全景预览视口")} />
        </ThreeDPreviewChrome>
    );
}

export function ThreeDAssetPreview({
    entry,
    onClose,
    onCreateStudio,
    createStudioPending,
    onCapture,
}: {
    entry: AssetPreviewEntry;
    onClose: () => void;
    onCreateStudio?: () => void;
    createStudioPending?: boolean;
    onCapture: (src: string, ratio: string, title: string) => void;
}) {
    useUiLanguage();
    const mountRef = useRef<HTMLElement>(null);
    const [lights, setLights] = useState<ThreeDPreviewLights>(DEFAULT_3D_PREVIEW_LIGHTS);
    const assetId = entry.sourceMeta.source_asset_id;
    const [localMesh, setLocalMesh] = useState({ id: '', url: '', failed: false });
    const [localRetry, setLocalRetry] = useState(0);
    useEffect(() => {
        if (!assetId) return;
        let current = true;
        setLocalMesh({ id: assetId, url: '', failed: false });
        void import('../../utils/assetStore').then(({ assetStore }) => assetStore.getAssetUrl(assetId)).then(url => {
            if (current) setLocalMesh({ id: assetId, url: url || '', failed: !url });
        }).catch(() => { if (current) setLocalMesh({ id: assetId, url: '', failed: true }); });
        return () => { current = false; };
    }, [assetId, localRetry]);
    const preview = resolvePreviewAsset(entry.sourceMeta);
    const meshUrl = assetId ? (localMesh.id === assetId ? localMesh.url : '') : pickThreeDMeshDisplayUrl(
        entry.sourceMeta,
        undefined,
        preview?.kind === 'glb' ? preview.url : glbUrl(entry.sourceMeta),
    );
    const still =
        pickThreeDDisplayImageUrl({ meta: entry.sourceMeta }) ||
        entry.sourceMeta.rendered_image_url ||
        entry.sourceMeta.src_thumbnail_url;
    const viewer = useAssetPreview(mountRef, meshUrl, entry.resourceKind, { stillUrl: still });
    const photography = usePhotography(viewer.capturePhoto, (src, ratio) => onCapture(src, ratio, entry.title));
    const isObject = entry.resourceKind === 'object';

    const status: PreviewStatus = assetId && !meshUrl ? localMesh.id === assetId && localMesh.failed ? 'error' : 'loading' : meshUrl ? viewer.status : still ? 'ready' : preview?.kind === 'spz' ? 'ready' : 'error';

    useEffect(() => {
        viewer.setLights(lights);
    }, [lights, viewer.setLights]);

    return (
        <ThreeDPreviewChrome
            title={entry.title}
            subtitle={isObject ? '3D 物体预览' : '3D 场景预览'}
            instructions={isObject ? '拖拽旋转，右键或中键平移，滚轮缩放' : '拖拽环视，右键平移，滚轮缩放'}
            status={status}
            canCreateStudio={Boolean(entry.canCreateStudio && meshUrl)}
            createStudioPending={createStudioPending}
            onClose={onClose}
            onRetry={meshUrl ? viewer.retry : assetId ? () => setLocalRetry(n => n + 1) : undefined}
            onResetCamera={meshUrl ? viewer.resetCamera : undefined}
            onCreateStudio={onCreateStudio}
            photography={meshUrl ? photography : undefined}
            lighting={meshUrl ? { value: lights, onChange: setLights } : undefined}
            meshLoading={Boolean(meshUrl && status !== 'ready' && status !== 'error')}
        >
            {still ? (
                <div className="absolute inset-0" style={{ background: lights.background }}>
                    <AmbientHalo />
                    <img
                        src={still}
                        alt={entry.title}
                        className="absolute inset-0 h-full w-full object-contain p-[6%] drop-shadow-[0_16px_26px_rgba(0,0,0,0.34)]"
                    />
                </div>
            ) : null}
            {meshUrl ? (
                <section ref={mountRef} className="absolute inset-0" aria-label={tUi("3D 资产预览视口")} />
            ) : still ? null : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black text-white/50">
                    <Box size={48} />
                    <p className="max-w-sm text-center text-sm">
                        {preview?.kind === 'spz'
                            ? tUi("高斯泼溅资源已就绪，接上渲染器后即可交互预览。")
                            : tUi("还没有可预览的 glb / 渲染图。接上生成 API 后这里会显示模型。")}
                    </p>
                </div>
            )}
        </ThreeDPreviewChrome>
    );
}

export function ThreeDStudioPreview({
    entry,
    onClose,
}: {
    entry: StudioEntry;
    onClose: () => void;
}) {
    useUiLanguage();
    const still = entry.sourceSnapshot.rendered_image_url || entry.sourceSnapshot.src_thumbnail_url;
    return (
        <ThreeDPreviewChrome
            title={entry.title}
            subtitle="3D 片场"
            instructions="片场工作台逻辑已接通，完整世界编辑器待接入"
            status="ready"
            onClose={onClose}
        >
            <div className="absolute inset-0 bg-[#0D0D0D]">
                <AmbientHalo />
                {still ? (
                    <img src={still} alt={entry.title} className="absolute inset-0 h-full w-full object-cover opacity-40 blur-sm" />
                ) : null}
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white/70">
                    <Box size={56} strokeWidth={1.4} />
                    <div className="text-lg font-medium text-white">3D Studio</div>
                    <p className="max-w-md px-6 text-center text-sm text-white/55">
                        {tUi("已从资源节点进入片场。世界编辑、高斯泼溅与摄影棚工具会在接口接入后挂到这一层。")}</p>
                </div>
            </div>
        </ThreeDPreviewChrome>
    );
}

export function useCreateStudioPending() {
    const [pending, setPending] = useState(false);
    const run = useCallback(async (fn: () => Promise<void> | void) => {
        if (pending) return;
        setPending(true);
        try {
            await fn();
        } finally {
            setPending(false);
        }
    }, [pending]);
    return { pending, run };
}

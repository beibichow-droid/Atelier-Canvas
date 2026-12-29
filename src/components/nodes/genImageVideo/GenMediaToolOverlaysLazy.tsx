import React, { lazy, Suspense, type ComponentProps } from 'react';
import type { MultiAngleController } from '../MultiAngleController';
import type { CropSelectOverlay } from '../CropSelectOverlay';
import type { MarkerLayer } from '../MarkerLayer';
import type { MarkerEditPanel } from '../../UI/MarkerEditPanel';
import type { LightControlPanel } from '../../UI/LightControlPanel';
import type { PortraitTexturePanel } from '../../UI/PortraitTexturePanel';
import type { MoodAdjustPanel } from '../../UI/MoodAdjustPanel';
import type { ColorAdjustPanel } from '../../UI/ColorAdjustPanel';
import type { LutColorPanel } from '../../UI/LutColorPanel';
import type { PanoramaPanel } from '../../UI/PanoramaPanel';

const LazyMultiAngleController = lazy(() =>
    import('../MultiAngleController').then((m) => ({ default: m.MultiAngleController })),
);
const LazyCropSelectOverlay = lazy(() =>
    import('../CropSelectOverlay').then((m) => ({ default: m.CropSelectOverlay })),
);
const LazyMarkerLayer = lazy(() =>
    import('../MarkerLayer').then((m) => ({ default: m.MarkerLayer })),
);
const LazyMarkerEditPanel = lazy(() =>
    import('../../UI/MarkerEditPanel').then((m) => ({ default: m.MarkerEditPanel })),
);
const LazyLightControlPanel = lazy(() =>
    import('../../UI/LightControlPanel').then((m) => ({ default: m.LightControlPanel })),
);
const LazyPortraitTexturePanel = lazy(() =>
    import('../../UI/PortraitTexturePanel').then((m) => ({ default: m.PortraitTexturePanel })),
);
const LazyMoodAdjustPanel = lazy(() =>
    import('../../UI/MoodAdjustPanel').then((m) => ({ default: m.MoodAdjustPanel })),
);
const LazyColorAdjustPanel = lazy(() =>
    import('../../UI/ColorAdjustPanel').then((m) => ({ default: m.ColorAdjustPanel })),
);
const LazyLutColorPanel = lazy(() =>
    import('../../UI/LutColorPanel').then((m) => ({ default: m.LutColorPanel })),
);
const LazyPanoramaPanel = lazy(() =>
    import('../../UI/PanoramaPanel').then((m) => ({ default: m.PanoramaPanel })),
);

/** 角度面板：独立 chunk，仅打开时挂载 */
export function MultiAngleControllerLazy(props: ComponentProps<typeof MultiAngleController>) {
    return (
        <Suspense fallback={null}>
            <LazyMultiAngleController {...props} />
        </Suspense>
    );
}

/** 框选裁剪层：独立 chunk */
export function CropSelectOverlayLazy(props: ComponentProps<typeof CropSelectOverlay>) {
    return (
        <Suspense fallback={null}>
            <LazyCropSelectOverlay {...props} />
        </Suspense>
    );
}

/** 标记点层：独立 chunk，仅标记模式挂载 */
export function MarkerLayerLazy(props: ComponentProps<typeof MarkerLayer>) {
    return (
        <Suspense fallback={null}>
            <LazyMarkerLayer {...props} />
        </Suspense>
    );
}

/** 标记编辑面板：独立 chunk（含 Chat 下拉），仅打开时挂载 */
export function MarkerEditPanelLazy(props: ComponentProps<typeof MarkerEditPanel>) {
    return (
        <Suspense fallback={null}>
            <LazyMarkerEditPanel {...props} />
        </Suspense>
    );
}

/** 重打光面板：独立 chunk，仅打开时挂载 */
export function LightControlPanelLazy(props: ComponentProps<typeof LightControlPanel>) {
    return (
        <Suspense fallback={null}>
            <LazyLightControlPanel {...props} />
        </Suspense>
    );
}

/** 人像质感调节：独立 chunk，仅打开时挂载 */
export function PortraitTexturePanelLazy(props: ComponentProps<typeof PortraitTexturePanel>) {
    return (
        <Suspense fallback={null}>
            <LazyPortraitTexturePanel {...props} />
        </Suspense>
    );
}

export function MoodAdjustPanelLazy(props: ComponentProps<typeof MoodAdjustPanel>) {
    return (
        <Suspense fallback={null}>
            <LazyMoodAdjustPanel {...props} />
        </Suspense>
    );
}

/** 调色编辑：独立 chunk（含曲线/预设），仅打开时挂载 */
export function ColorAdjustPanelLazy(props: ComponentProps<typeof ColorAdjustPanel>) {
    return (
        <Suspense fallback={null}>
            <LazyColorAdjustPanel {...props} />
        </Suspense>
    );
}

/** LUT 调色：独立重 chunk（片单/解析），仅打开时挂载 */
export function LutColorPanelLazy(props: ComponentProps<typeof LutColorPanel>) {
    return (
        <Suspense fallback={null}>
            <LazyLutColorPanel {...props} />
        </Suspense>
    );
}

/** 360 全景：独立 chunk（WebGL），仅打开时挂载 */
export function PanoramaPanelLazy(props: ComponentProps<typeof PanoramaPanel>) {
    return (
        <Suspense fallback={null}>
            <LazyPanoramaPanel {...props} />
        </Suspense>
    );
}

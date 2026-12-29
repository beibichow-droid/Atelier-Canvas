import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MousePointerClick, Camera, LayoutGrid } from 'lucide-react';
import type { CanvasNode, Connection } from '../../types';
import { useLazyContent } from '../../hooks/useLazyContent';
import { contentStore } from '../../utils/contentStore';
import { getDisplaySafeImageUrlSync } from '../../utils/blobSerialization';
import { createNode } from '../../utils/nodeFactory';
import { assetStore } from '../../utils/assetStore';
import { resolveGlobalPerspectivePanoramaUrl } from '../../utils/compactRefCanvasPick';
import { isOssPublicHttpUrl } from '../../utils/globalOssMaterial';
import { isThumbnailAssetId } from '../../utils/historyLocalAssetResolve';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

const CANVAS_PICK_CURSOR_STYLE: React.CSSProperties = {
    cursor: `url('/选择首尾帧时.ico') 4 4, crosshair`,
};

/** 水平四角朝向（相对场景「斜向墙角」），间隔 90° */
const CORNER_YAWS_RAD = [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4] as const;

function toTextureSafeUrl(url: string): string {
    if (!url) return url;
    if (url.startsWith('data:image') || (url.startsWith('data:') && url.includes('image/'))) {
        return getDisplaySafeImageUrlSync(url);
    }
    return url;
}

interface ThreeCaptureApi {
    capturePngDataUrl: () => string | null;
    getImagePixelSize: () => { w: number; h: number };
    saveView: () => void;
    restoreView: () => void;
    setCornerOrientation: (yaw: number, pitch: number) => void;
    setCaptureMode: (on: boolean) => void;
}

interface GlobalPerspectiveNodeInlineProps {
    node: CanvasNode;
    nodes?: CanvasNode[];
    connections?: Connection[];
    isDark: boolean;
    getConnectedInputImages: (nodeId: string) => string[];
    /** 含 assetId：全景优先从 assetStore 取本地原图，避免仅用节点展示用缩略/外链 */
    getConnectedInputItems?: (nodeId: string) => Array<{ url: string; type: 'image' | 'video' | 'audio'; assetId?: string }>;
    dataVersion?: number;
    compactRefCanvasPickTargetId?: string | null;
    onStartCompactRefCanvasPick?: (targetNodeId: string, mode?: 'default' | 'oref' | 'sref') => void;
    onDismissCompactRefCanvasPick?: () => void;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    generateId: () => string;
    notifyCanvas?: (message: string, kind: 'success' | 'error') => void;
}

export const GlobalPerspectiveNodeInline: React.FC<GlobalPerspectiveNodeInlineProps> = ({
    node,
    nodes = [],
    connections = [],
    isDark,
    getConnectedInputImages,
    getConnectedInputItems,
    dataVersion = 0,
    compactRefCanvasPickTargetId = null,
    onStartCompactRefCanvasPick,
    onDismissCompactRefCanvasPick,
    setNodes,
    generateId,
    notifyCanvas,
}) => {
    useUiLanguage();
    const containerRef = useRef<HTMLDivElement>(null);
    const threeApiRef = useRef<ThreeCaptureApi | null>(null);
    const captureModeRef = useRef(false);

    const upstreamSourceNode = useMemo(() => {
        if (!nodes.length || !connections.length) return null;
        const incoming = connections.filter((c) => c.to === node.id);
        if (!incoming.length) return null;
        const conn =
            incoming.find((c) => !c.inputType || c.inputType === 'default') ?? incoming[0];
        return nodes.find((n) => n.id === conn.from) ?? null;
    }, [nodes, connections, node.id]);

    const rawUrl = useMemo(() => {
        if (upstreamSourceNode) {
            const resolved = resolveGlobalPerspectivePanoramaUrl(upstreamSourceNode);
            if (resolved?.trim()) return resolved.trim();
        }
        const wired = getConnectedInputImages(node.id);
        return wired[0]?.trim() || '';
    }, [upstreamSourceNode, getConnectedInputImages, node.id, dataVersion]);

    const panoramaAssetId = useMemo(() => {
        if (!getConnectedInputItems) return undefined;
        const first = getConnectedInputItems(node.id).find((i) => i.type === 'image');
        const id = first?.assetId?.trim();
        return id || undefined;
    }, [getConnectedInputItems, node.id, dataVersion]);

    const isWaitingCanvasPick = compactRefCanvasPickTargetId === node.id;

    const { content: lazyResolved, hasError: lazyContentError } = useLazyContent(rawUrl, {
        shouldLoadContent: !!rawUrl,
        nodeType: 'input-image',
        useOriginal: true,
        preferConstantDisplay: true,
        blobRecoveryAssetIds: panoramaAssetId ? [panoramaAssetId] : undefined,
    });

    const displayUrl = useMemo(() => {
        if (!rawUrl) return '';
        if (contentStore.isContentRef(rawUrl)) {
            return lazyResolved !== undefined ? lazyResolved : '';
        }
        return toTextureSafeUrl(lazyResolved !== undefined ? lazyResolved : rawUrl);
    }, [rawUrl, lazyResolved]);

    /** 非 content_ref 时：若上游有 assetId，先尝试 assetStore 本地原图再回退到连线 URL（避免 AI 绘画仅拿到展示用缩略链接等） */
    const [assetGateDone, setAssetGateDone] = useState(true);
    const [assetPreferredUrl, setAssetPreferredUrl] = useState('');

    useEffect(() => {
        if (!rawUrl) {
            setAssetPreferredUrl('');
            setAssetGateDone(true);
            return;
        }
        if (contentStore.isContentRef(rawUrl)) {
            setAssetPreferredUrl('');
            setAssetGateDone(true);
            return;
        }
        const skipAssetStore =
            (rawUrl && isOssPublicHttpUrl(rawUrl) && !/\/thumbnails\//i.test(rawUrl)) ||
            (panoramaAssetId ? isThumbnailAssetId(panoramaAssetId) : false);

        if (!panoramaAssetId || skipAssetStore) {
            setAssetPreferredUrl('');
            setAssetGateDone(true);
            return;
        }
        setAssetGateDone(false);
        setAssetPreferredUrl('');
        let cancelled = false;
        void (async () => {
            try {
                await assetStore.init();
                const u = await assetStore.getAssetUrl(panoramaAssetId, rawUrl);
                if (cancelled) return;
                setAssetPreferredUrl((u || '').trim());
            } finally {
                if (!cancelled) setAssetGateDone(true);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [rawUrl, panoramaAssetId, dataVersion]);

    const textureLoadUrl = useMemo(() => {
        if (!rawUrl) return '';
        if (contentStore.isContentRef(rawUrl)) {
            return displayUrl;
        }
        if (!assetGateDone) return '';
        const pick = (assetPreferredUrl || displayUrl).trim();
        if (!pick) return '';
        if (pick.startsWith('data:')) return toTextureSafeUrl(pick);
        return pick;
    }, [rawUrl, displayUrl, assetPreferredUrl, assetGateDone]);

    const [loadError, setLoadError] = useState(false);
    const [panoramaReady, setPanoramaReady] = useState(false);
    const [exportBusy, setExportBusy] = useState(false);

    useEffect(() => {
        setLoadError(false);
        setPanoramaReady(false);
    }, [textureLoadUrl]);

    useEffect(() => {
        const el = containerRef.current;
        if (!el || !textureLoadUrl) {
            threeApiRef.current = null;
            return;
        }

        const width = Math.max(1, el.clientWidth);
        const height = Math.max(1, el.clientHeight);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(72, width / height, 0.1, 2000);
        camera.position.set(0, 0, 0.01);

        const renderer = new THREE.WebGLRenderer({
            antialias: true,
            alpha: false,
            preserveDrawingBuffer: true,
        });
        // 对齐全景：内联 WebGL 缓冲不跟显示器 DPR 翻倍
        renderer.setPixelRatio(1);
        renderer.setSize(width, height);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        el.appendChild(renderer.domElement);

        /** 不在 canvas 上使用捕获阶段 stopPropagation，否则会先于 OrbitControls 截断 pointerdown，导致无法旋转 */

        const geometry = new THREE.SphereGeometry(500, 64, 32);
        geometry.scale(-1, 1, 1);
        const material = new THREE.MeshBasicMaterial({ color: 0x222222, side: THREE.FrontSide });
        const mesh = new THREE.Mesh(geometry, material);
        scene.add(mesh);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.target.set(0, 0, 0);
        controls.enablePan = false;
        controls.enableDamping = true;
        controls.dampingFactor = 0.08;
        controls.rotateSpeed = -0.5;
        controls.minDistance = 0.01;
        controls.maxDistance = 0.01;
        controls.minPolarAngle = 0.05;
        controls.maxPolarAngle = Math.PI - 0.05;

        /** 滚轮改 FOV：系数较小，单次缩放幅度更细腻 */
        const handleWheel = (ev: WheelEvent) => {
            ev.preventDefault();
            ev.stopPropagation();
            camera.fov = THREE.MathUtils.clamp(camera.fov + ev.deltaY * 0.018, 38, 88);
            camera.updateProjectionMatrix();
        };
        renderer.domElement.addEventListener('wheel', handleWheel, { passive: false });

        const savedPos = new THREE.Vector3();
        const savedQuat = new THREE.Quaternion();
        const savedTarget = new THREE.Vector3();
        let savedFov = camera.fov;
        const eulerWork = new THREE.Euler(0, 0, 0, 'YXZ');

        threeApiRef.current = {
            capturePngDataUrl: () => {
                try {
                    if (!captureModeRef.current) {
                        controls.update();
                    }
                    renderer.render(scene, camera);
                    return renderer.domElement.toDataURL('image/png');
                } catch {
                    return null;
                }
            },
            getImagePixelSize: () => ({
                w: renderer.domElement.width,
                h: renderer.domElement.height,
            }),
            saveView: () => {
                savedPos.copy(camera.position);
                savedQuat.copy(camera.quaternion);
                savedTarget.copy(controls.target);
                savedFov = camera.fov;
            },
            restoreView: () => {
                camera.position.copy(savedPos);
                camera.quaternion.copy(savedQuat);
                controls.target.copy(savedTarget);
                camera.fov = savedFov;
                camera.updateProjectionMatrix();
                controls.enabled = true;
                controls.update();
            },
            setCornerOrientation: (yaw: number, pitch: number) => {
                controls.enabled = false;
                camera.position.set(0, 0, 0.01);
                eulerWork.set(pitch, yaw, 0, 'YXZ');
                camera.rotation.copy(eulerWork);
                camera.updateProjectionMatrix();
                renderer.render(scene, camera);
            },
            setCaptureMode: (on: boolean) => {
                captureModeRef.current = on;
            },
        };

        const loader = new THREE.TextureLoader();
        loader.setCrossOrigin('anonymous');
        let disposed = false;
        let texture: THREE.Texture | null = null;

        loader.load(
            textureLoadUrl,
            (tex) => {
                if (disposed) {
                    tex.dispose();
                    return;
                }
                texture = tex;
                texture.colorSpace = THREE.SRGBColorSpace;
                texture.needsUpdate = true;
                material.map = texture;
                material.color.setHex(0xffffff);
                material.needsUpdate = true;
                setLoadError(false);
                setPanoramaReady(true);
            },
            undefined,
            () => {
                if (!disposed) {
                    setLoadError(true);
                    setPanoramaReady(false);
                }
            }
        );

        const ro = new ResizeObserver(() => {
            if (!containerRef.current) return;
            const w = Math.max(1, containerRef.current.clientWidth);
            const h = Math.max(1, containerRef.current.clientHeight);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setPixelRatio(1);
            renderer.setSize(w, h);
        });
        ro.observe(el);

        let frame = 0;
        let visibleInViewport = true;
        const isRenderable = () => !document.hidden && visibleInViewport;
        const animate = () => {
            // 离屏 / 页面不可见时停止续命，避免节点常驻拖垮主线程（拖画布掉帧、长时 FPS 骤降）
            if (isRenderable()) {
                frame = requestAnimationFrame(animate);
            } else {
                frame = 0;
            }
            if (!captureModeRef.current) {
                controls.update();
            }
            renderer.render(scene, camera);
        };
        const io = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    visibleInViewport = entry.isIntersecting;
                }
                if (visibleInViewport && frame === 0 && !disposed && !document.hidden) {
                    frame = requestAnimationFrame(animate);
                }
            },
            { threshold: 0 },
        );
        io.observe(el);
        const onDocVisibility = () => {
            if (disposed) return;
            if (document.hidden) {
                if (frame) cancelAnimationFrame(frame);
                frame = 0;
            } else if (visibleInViewport && frame === 0) {
                frame = requestAnimationFrame(animate);
            }
        };
        document.addEventListener('visibilitychange', onDocVisibility);
        animate();

        return () => {
            disposed = true;
            threeApiRef.current = null;
            captureModeRef.current = false;
            if (frame) cancelAnimationFrame(frame);
            frame = 0;
            io.disconnect();
            document.removeEventListener('visibilitychange', onDocVisibility);
            ro.disconnect();
            renderer.domElement.removeEventListener('wheel', handleWheel);
            controls.dispose();
            if (texture) texture.dispose();
            geometry.dispose();
            material.dispose();
            // 主动释放 WebGL 上下文，避免占住浏览器上下文上限（8-16 个）
            renderer.forceContextLoss?.();
            renderer.dispose();
            if (renderer.domElement.parentNode === el) {
                el.removeChild(renderer.domElement);
            }
            setPanoramaReady(false);
        };
    }, [textureLoadUrl]);

    const buildInputImageNodeFromPng = useCallback(
        async (
            dataUrl: string,
            pixelW: number,
            pixelH: number,
            nodeName: string,
            baseX: number,
            baseY: number,
            prevNodesForName: CanvasNode[] = []
        ): Promise<CanvasNode> => {
            const blob = await (await fetch(dataUrl)).blob();
            const pngBlob = blob.type.startsWith('image/') ? blob : new Blob([blob], { type: 'image/png' });
            const assetId = `gp-${node.id}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
            const ok = await assetStore.saveBlobAsset(assetId, pngBlob as Blob, `global-perspective:${node.id}/${nodeName}`, 'local');
            if (!ok) {
                throw new Error('写入资源缓存失败');
            }
            const contentUrl = await assetStore.getAssetUrl(assetId);
            if (!contentUrl) {
                throw new Error('无法生成展示 URL');
            }
            const aspect = pixelW / Math.max(1, pixelH);
            const maxW = 360;
            const maxH = 300;
            let nodeW = aspect >= 1 ? Math.min(maxW, pixelW) : Math.min(maxW * aspect, pixelW);
            let nodeH = aspect >= 1 ? Math.min(maxH / aspect, pixelH) : Math.min(maxH, pixelH);
            nodeW = Math.max(120, Math.round(nodeW));
            nodeH = Math.max(90, Math.round(nodeH));

            const id = generateId();
            const newNode = createNode(id, 'input-image', baseX, baseY, nodeName, undefined, prevNodesForName);
            newNode.width = nodeW;
            newNode.height = nodeH;
            newNode.content = contentUrl;
            newNode.settings = {
                ...(newNode.settings || {}),
                mediaType: 'image',
                _contentAssetId: assetId,
                hasCustomSize: true,
                imageSize: `${pixelW}×${pixelH}`,
            };
            return newNode;
        },
        [generateId, node.id]
    );

    const handleCaptureCurrent = useCallback(async () => {
        const api = threeApiRef.current;
        if (!api || exportBusy) return;
        setExportBusy(true);
        try {
            const dataUrl = api.capturePngDataUrl();
            if (!dataUrl) {
                throw new Error('截图失败（可能为跨域纹理导致画布被污染，请使用本地或 blob 图）');
            }
            const { w, h } = api.getImagePixelSize();
            const gap = 20;
            const baseX = node.x + node.width + gap;
            const baseY = node.y;
            const built = await buildInputImageNodeFromPng(dataUrl, w, h, '全景截图', baseX, baseY, []);
            setNodes((prev) => [...prev, built]);
            notifyCanvas?.('已拍照并创建图片节点（已写入资源缓存）', 'success');
        } catch (e) {
            notifyCanvas?.((e as Error)?.message || '拍照失败', 'error');
        } finally {
            setExportBusy(false);
        }
    }, [buildInputImageNodeFromPng, exportBusy, node.width, node.x, node.y, notifyCanvas, setNodes]);

    const handleCaptureFourCorners = useCallback(async () => {
        const api = threeApiRef.current;
        if (!api || exportBusy) return;
        setExportBusy(true);
        try {
            api.setCaptureMode(true);
            api.saveView();
            const { w, h } = api.getImagePixelSize();
            const labels = ['全景·角1', '全景·角2', '全景·角3', '全景·角4'] as const;
            const baseX = node.x + node.width + 20;
            let yCursor = node.y;
            const batch: CanvasNode[] = [];

            for (let i = 0; i < CORNER_YAWS_RAD.length; i++) {
                api.setCornerOrientation(CORNER_YAWS_RAD[i], 0);
                const shot = api.capturePngDataUrl();
                if (!shot) {
                    throw new Error('导出失败（可能为跨域纹理导致画布被污染）');
                }
                const built = await buildInputImageNodeFromPng(shot, w, h, labels[i], baseX, yCursor, []);
                batch.push(built);
                yCursor += built.height + 16;
            }

            api.restoreView();
            api.setCaptureMode(false);
            setNodes((prev) => [...prev, ...batch]);
            notifyCanvas?.('已生成 4 张角落视角并创建图片节点（已写入资源缓存）', 'success');
        } catch (e) {
            threeApiRef.current?.restoreView();
            threeApiRef.current?.setCaptureMode(false);
            notifyCanvas?.((e as Error)?.message || '四角导出失败', 'error');
        } finally {
            setExportBusy(false);
        }
    }, [buildInputImageNodeFromPng, exportBusy, node.height, node.width, node.x, node.y, notifyCanvas, setNodes]);

    /** 仅冒泡阶段拦截：让子元素 canvas 上的 OrbitControls 先处理 pointerdown/mousedown，再阻止传到节点外壳触发拖拽 */
    const handleBlockBubbleToNodeShell = (e: React.MouseEvent | React.PointerEvent) => {
        e.stopPropagation();
    };

    const handleStartPickFromCanvas = () => {
        if (!onStartCompactRefCanvasPick) return;
        onStartCompactRefCanvasPick(node.id, 'default');
    };

    const borderCls = isDark ? 'border-zinc-700 bg-zinc-950' : 'border-zinc-200 bg-white';
    const barCls = isDark ? 'border-zinc-700 bg-[#1f1f1f]/80' : 'border-zinc-200 bg-zinc-50';
    const pickFromCanvasBtn =
        'inline-flex w-auto max-w-full shrink-0 items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-[11px] font-medium transition-colors';
    const pickFromCanvasBtnIdle = isDark
        ? 'border-zinc-600 bg-zinc-800/80 text-zinc-100 hover:bg-zinc-800'
        : 'border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-100';

    const showToolbar = rawUrl && textureLoadUrl && panoramaReady && !loadError;

    const toolBtn =
        'pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full border shadow-sm backdrop-blur-sm transition-colors';
    const toolBtnIdle = isDark
        ? 'border-white/20 bg-black/35 text-zinc-100 hover:bg-black/50'
        : 'border-zinc-300/80 bg-white/75 text-zinc-800 hover:bg-white/95';

    return (
        <div className={`flex h-full w-full min-h-[200px] flex-col overflow-hidden rounded-md border ${borderCls}`}>
            <div
                ref={containerRef}
                data-global-perspective-viewer=""
                className="relative min-h-[220px] flex-1 touch-none cursor-grab active:cursor-grabbing"
                onMouseDown={handleBlockBubbleToNodeShell}
                onPointerDown={handleBlockBubbleToNodeShell}
            >
                {rawUrl && !loadError && !lazyContentError && !textureLoadUrl && (
                    <div
                        className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-xs ${
                            isDark ? 'bg-[#1f1f1f]/90 text-zinc-400' : 'bg-white/90 text-zinc-500'
                        }`}
                    >
                        {tUi("加载全景图…")}</div>
                )}
                {rawUrl && lazyContentError && contentStore.isContentRef(rawUrl) && (
                    <div
                        className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-2 text-center text-xs ${
                            isDark ? 'bg-[#1f1f1f]/90 text-amber-200' : 'bg-white/90 text-amber-800'
                        }`}
                    >
                        {tUi("无法从本地读取原图引用，请重新拖入图片或检查存储。")}</div>
                )}
                {rawUrl && loadError && (
                    <div
                        className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-2 text-center text-xs ${
                            isDark ? 'bg-red-950/80 text-red-200' : 'bg-red-50 text-red-700'
                        }`}
                    >
                        {tUi("无法加载为纹理（跨域或格式不支持）。请换成本地 / blob 图或允许 CORS 的链接。")}</div>
                )}

                {showToolbar && (
                    <div
                        className="pointer-events-none absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 gap-2"
                        aria-hidden={exportBusy}
                    >
                        <button
                            type="button"
                            title={tUi("当前画面拍照到画布")}
                            disabled={exportBusy}
                            onClick={(e) => {
                                e.stopPropagation();
                                void handleCaptureCurrent();
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                            className={`${toolBtn} ${toolBtnIdle} disabled:opacity-40`}
                        >
                            <Camera className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            title={tUi("一键生成四角视角（4 张图）")}
                            disabled={exportBusy}
                            onClick={(e) => {
                                e.stopPropagation();
                                void handleCaptureFourCorners();
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                            className={`${toolBtn} ${toolBtnIdle} disabled:opacity-40`}
                        >
                            <LayoutGrid className="h-4 w-4" />
                        </button>
                    </div>
                )}
                {exportBusy && showToolbar && (
                    <div
                        className={`pointer-events-none absolute inset-0 z-[19] flex items-center justify-center bg-black/20 text-xs ${
                            isDark ? 'text-zinc-200' : 'text-zinc-800'
                        }`}
                    >
                        {tUi("导出中…")}</div>
                )}
            </div>
            <div
                className={`shrink-0 space-y-1.5 border-t px-2 py-2 ${barCls}`}
                style={isWaitingCanvasPick ? CANVAS_PICK_CURSOR_STYLE : undefined}
            >
                {isWaitingCanvasPick ? (
                    <>
                        <p className="text-center text-[11px] text-amber-600 dark:text-amber-400">
                            {tUi("点击画布上的图片类节点完成选择（Esc 取消）")}</p>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onDismissCompactRefCanvasPick?.();
                                }}
                                onPointerDown={(e) => e.stopPropagation()}
                                className={`flex-1 rounded border px-2 py-1.5 text-[11px] ${
                                    isDark
                                        ? 'border-zinc-600 text-zinc-300 hover:bg-zinc-800'
                                        : 'border-zinc-300 text-zinc-700 hover:bg-zinc-100'
                                }`}
                                style={CANVAS_PICK_CURSOR_STYLE}
                            >
                                {tUi("取消选择")}</button>
                        </div>
                    </>
                ) : (
                    <div className="flex justify-center px-1">
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                handleStartPickFromCanvas();
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                            className={`${pickFromCanvasBtn} ${pickFromCanvasBtnIdle}`}
                        >
                            <MousePointerClick className="h-3.5 w-3.5 shrink-0 opacity-80" />
                            {tUi("从画布选择图片")}</button>
                    </div>
                )}
            </div>
        </div>
    );
};

export default GlobalPerspectiveNodeInline;

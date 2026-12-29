import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { isTauriAssetProtocolUrl } from '../../utils/canvasStorageMode';
import { downloadWithFallback } from '../../utils/tauriDownloader';
import { cropCanvasToAspect } from './threeDDisplay';
import { BoundedLruCache } from '../../utils/boundedLruCache';
import type { PreviewStatus } from './threeDPreviewTypes';

const MAX_DELTA_SECONDS = 0.05;
const MAX_PIXEL_RATIO = 1.75;
/** GLB 原始字节缓存：重复打开同一模型免下载；按总字节限额淘汰，避免看过的模型长期常驻。 */
const glbBufferCache = new BoundedLruCache<ArrayBuffer>({
    maxEntries: 16,
    maxWeight: 64 * 1024 * 1024,
    weigh: (buffer) => buffer.byteLength,
});

export type ThreeDPreviewLights = {
    ambient: number;
    key: number;
    fill: number;
    exposure: number;
    background: string;
};

export const DEFAULT_3D_PREVIEW_BACKGROUND = '#050505';

export const DEFAULT_3D_PREVIEW_LIGHTS: ThreeDPreviewLights = {
    ambient: 1.35,
    key: 2.2,
    fill: 0.9,
    exposure: 1.3,
    background: DEFAULT_3D_PREVIEW_BACKGROUND,
};

function parseCssColor(value: string | undefined): number {
    const raw = String(value || DEFAULT_3D_PREVIEW_BACKGROUND).trim();
    const hex = raw.startsWith('#') ? raw.slice(1) : raw;
    const normalized = hex.length === 3 ? hex.split('').map((part) => part + part).join('') : hex;
    const parsed = Number.parseInt(normalized, 16);
    return Number.isFinite(parsed) ? parsed : 0x050505;
}

export async function fetchThreeDPreviewBuffer(url: string): Promise<ArrayBuffer> {
    if (/^https?:\/\//i.test(url) && !isTauriAssetProtocolUrl(url)) {
        // 通用 API 代理会按文本解码 GLB。走二进制下载，仅在模型成功解析后缓存。
        const blob = await downloadWithFallback(url, 120000, { cacheResult: false });
        return blob.arrayBuffer();
    }
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`加载 3D 模型失败（HTTP ${resp.status}）`);
    return resp.arrayBuffer();
}

function disposeRenderer(renderer: THREE.WebGLRenderer, mount: HTMLElement) {
    cancelAnimationFrame(0);
    renderer.dispose();
    renderer.forceContextLoss();
    if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement);
}

export function usePanoramaPreview(mountRef: React.RefObject<HTMLElement | null>, src?: string) {
    const [status, setStatus] = useState<PreviewStatus>('loading');
    const [retryTick, setRetryTick] = useState(0);
    const captureRef = useRef<() => string | null>(() => null);
    const resetRef = useRef<() => void>(() => {});

    useEffect(() => {
        const mount = mountRef.current;
        if (!mount || !src) {
            setStatus('error');
            return;
        }
        setStatus('loading');

        let disposed = false;
        let raf = 0;
        let texture: THREE.Texture | null = null;
        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0x050505);
        const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 1000);
        camera.position.set(0, 0, 0);
        camera.lookAt(0, 0, -1);
        camera.updateMatrixWorld(true);
        const homeQuaternion = camera.quaternion.clone();

        const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.domElement.className = 'absolute inset-0 h-full w-full touch-none';
        renderer.domElement.tabIndex = 0;
        mount.appendChild(renderer.domElement);

        const resize = () => {
            const width = Math.max(1, mount.clientWidth);
            const height = Math.max(1, mount.clientHeight);
            renderer.setSize(width, height, false);
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
        };
        resize();
        const ro = new ResizeObserver(resize);
        ro.observe(mount);

        const yawPitch = { yaw: 0, pitch: 0 };
        let dragging = false;
        let lastX = 0;
        let lastY = 0;
        const applyView = () => {
            const euler = new THREE.Euler(yawPitch.pitch, yawPitch.yaw, 0, 'YXZ');
            camera.quaternion.setFromEuler(euler);
        };
        const onPointerDown = (event: PointerEvent) => {
            if (event.button !== 0) return;
            dragging = true;
            lastX = event.clientX;
            lastY = event.clientY;
            renderer.domElement.setPointerCapture(event.pointerId);
        };
        const onPointerMove = (event: PointerEvent) => {
            if (!dragging) return;
            yawPitch.yaw -= (event.clientX - lastX) * 0.005;
            yawPitch.pitch = Math.max(-1.2, Math.min(1.2, yawPitch.pitch - (event.clientY - lastY) * 0.005));
            lastX = event.clientX;
            lastY = event.clientY;
            applyView();
        };
        const onPointerUp = (event: PointerEvent) => {
            dragging = false;
            if (renderer.domElement.hasPointerCapture(event.pointerId)) {
                renderer.domElement.releasePointerCapture(event.pointerId);
            }
        };
        renderer.domElement.addEventListener('pointerdown', onPointerDown);
        renderer.domElement.addEventListener('pointermove', onPointerMove);
        renderer.domElement.addEventListener('pointerup', onPointerUp);
        renderer.domElement.addEventListener('pointercancel', onPointerUp);

        resetRef.current = () => {
            yawPitch.yaw = 0;
            yawPitch.pitch = 0;
            camera.position.set(0, 0, 0);
            camera.quaternion.copy(homeQuaternion);
        };
        captureRef.current = () => renderer.domElement.toDataURL('image/png');

        const loader = new THREE.TextureLoader();
        loader.setCrossOrigin('anonymous');
        loader.load(
            src,
            (loaded) => {
                if (disposed) {
                    loaded.dispose();
                    return;
                }
                texture = loaded;
                loaded.mapping = THREE.EquirectangularReflectionMapping;
                loaded.colorSpace = THREE.SRGBColorSpace;
                scene.background = loaded;
                setStatus('ready');
            },
            undefined,
            () => {
                if (!disposed) setStatus('error');
            },
        );

        let last = performance.now();
        const loop = (now: number) => {
            const dt = Math.min(MAX_DELTA_SECONDS, Math.max(0, (now - last) / 1000));
            last = now;
            void dt;
            renderer.render(scene, camera);
            raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);

        return () => {
            disposed = true;
            cancelAnimationFrame(raf);
            ro.disconnect();
            renderer.domElement.removeEventListener('pointerdown', onPointerDown);
            renderer.domElement.removeEventListener('pointermove', onPointerMove);
            renderer.domElement.removeEventListener('pointerup', onPointerUp);
            renderer.domElement.removeEventListener('pointercancel', onPointerUp);
            texture?.dispose();
            captureRef.current = () => null;
            resetRef.current = () => {};
            disposeRenderer(renderer, mount);
        };
    }, [mountRef, src, retryTick]);

    return {
        status,
        retry: useCallback(() => setRetryTick((value) => value + 1), []),
        resetCamera: useCallback(() => resetRef.current(), []),
        capturePhoto: useCallback(() => captureRef.current(), []),
    };
}

export function useAssetPreview(
    mountRef: React.RefObject<HTMLElement | null>,
    url?: string,
    resourceKind: 'object' | 'scene' = 'object',
    options?: { stillUrl?: string },
) {
    const stillUrl = String(options?.stillUrl || '').trim();
    const [status, setStatus] = useState<PreviewStatus>(stillUrl ? 'presenting' : 'loading');
    const [retryTick, setRetryTick] = useState(0);
    const captureRef = useRef<(ratio?: string) => string | null>(() => null);
    const resetRef = useRef<() => void>(() => {});
    const lightsRef = useRef<ThreeDPreviewLights>({ ...DEFAULT_3D_PREVIEW_LIGHTS });
    const applyLightsRef = useRef<(next: ThreeDPreviewLights) => void>(() => {});

    useEffect(() => {
        const mount = mountRef.current;
        if (!mount || !url) {
            setStatus(url ? stillUrl ? 'presenting' : 'loading' : stillUrl ? 'ready' : 'error');
            return;
        }
        setStatus(stillUrl ? 'presenting' : 'loading');

        let disposed = false;
        let raf = 0;
        let controls: OrbitControls | null = null;
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 5000);
        camera.position.set(0, 0.8, 2.4);
        const renderer = new THREE.WebGLRenderer({
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance',
        });
        renderer.setClearColor(0x000000, 0);
        renderer.setPixelRatio(1);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = lightsRef.current.exposure;
        renderer.domElement.className = 'absolute inset-0 h-full w-full touch-none';
        mount.appendChild(renderer.domElement);

        const ambient = new THREE.AmbientLight(0xffffff, lightsRef.current.ambient);
        const key = new THREE.DirectionalLight(0xffffff, lightsRef.current.key);
        key.position.set(2.2, 3.4, 2.8);
        const fill = new THREE.DirectionalLight(0xd7e4ff, lightsRef.current.fill);
        fill.position.set(-2.6, 1.8, -1.6);
        const hemi = new THREE.HemisphereLight(0xffffff, 0x2a3340, 0.55);
        scene.add(ambient, key, fill, hemi);
        applyLightsRef.current = (next) => {
            ambient.intensity = next.ambient;
            key.intensity = next.key;
            fill.intensity = next.fill;
            renderer.toneMappingExposure = next.exposure;
            const color = parseCssColor(next.background);
            scene.background = new THREE.Color(color);
            renderer.setClearColor(color, 1);
        };
        applyLightsRef.current(lightsRef.current);

        const resize = () => {
            const width = Math.max(1, mount.clientWidth);
            const height = Math.max(1, mount.clientHeight);
            renderer.setSize(width, height, false);
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
        };
        resize();
        const ro = new ResizeObserver(resize);
        ro.observe(mount);

        controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.enablePan = true;
        controls.enableZoom = true;
        controls.screenSpacePanning = true;
        controls.rotateSpeed = 0.9;
        controls.panSpeed = 0.8;
        controls.minDistance = 0.35;
        controls.maxDistance = 24;
        const home = { position: camera.position.clone(), target: controls.target.clone() };
        resetRef.current = () => {
            camera.position.copy(home.position);
            controls?.target.copy(home.target);
            controls?.update();
        };
        captureRef.current = (ratio) => {
            if (ratio) return cropCanvasToAspect(renderer.domElement, ratio);
            return renderer.domElement.toDataURL('image/png');
        };

        const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
        loader.setCrossOrigin('anonymous');
        const placeRoot = (root: THREE.Group) => {
            const box = new THREE.Box3().setFromObject(root);
            if (box.isEmpty()) throw new Error('empty mesh');
            const size = box.getSize(new THREE.Vector3());
            const center = box.getCenter(new THREE.Vector3());
            const maxDim = Math.max(size.x, size.y, size.z) || 1;
            // 居中偏移与模型一起缩放，给透视和顶部工具栏留出空间。
            const scale = 1.3 * Math.min(1, camera.aspect) / maxDim;
            root.position.sub(center).multiplyScalar(scale);
            root.scale.multiplyScalar(scale);
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
            scene.add(root);
            camera.position.set(0, 0.6, 2.2);
            controls?.target.set(0, 0, 0);
            home.position.copy(camera.position);
            home.target.copy(controls.target);
            applyLightsRef.current(lightsRef.current);
            setStatus('ready');
        };

        void (async () => {
            try {
                await MeshoptDecoder.ready;
                const cached = glbBufferCache.get(url);
                const buffer = cached ? cached.slice(0) : await fetchThreeDPreviewBuffer(url);
                if (disposed) return;
                const gltf = await loader.parseAsync(buffer, THREE.LoaderUtils.extractUrlBase(url));
                if (disposed) return;
                placeRoot(gltf.scene);
                if (!cached) glbBufferCache.set(url, buffer);
            } catch {
                if (disposed) return;
                glbBufferCache.delete(url);
                setStatus('error');
            }
        })();

        let last = performance.now();
        const loop = (now: number) => {
            const dt = Math.min(MAX_DELTA_SECONDS, Math.max(0, (now - last) / 1000));
            last = now;
            void dt;
            void resourceKind;
            controls?.update();
            renderer.render(scene, camera);
            raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);

        return () => {
            disposed = true;
            cancelAnimationFrame(raf);
            ro.disconnect();
            controls?.dispose();
            captureRef.current = () => null;
            resetRef.current = () => {};
            applyLightsRef.current = () => {};
            disposeRenderer(renderer, mount);
        };
    }, [mountRef, url, resourceKind, retryTick, stillUrl]);

    return {
        status,
        retry: useCallback(() => setRetryTick((value) => value + 1), []),
        resetCamera: useCallback(() => resetRef.current(), []),
        capturePhoto: useCallback((ratio?: string) => captureRef.current(ratio), []),
        setLights: useCallback((next: ThreeDPreviewLights) => {
            lightsRef.current = next;
            applyLightsRef.current(next);
        }, []),
    };
}

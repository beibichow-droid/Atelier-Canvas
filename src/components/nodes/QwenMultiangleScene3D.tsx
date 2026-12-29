import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
    QWEN_MULTIANGLE_V_MAX,
    QWEN_MULTIANGLE_V_MIN,
    QWEN_MULTIANGLE_Z_MAX,
    QWEN_MULTIANGLE_Z_MIN,
} from '../../utils/qwenMultiangleCamera';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

/**
 * 与 ComfyUI-qwenmultiangle `src/CameraWidget.ts` 中几何与 updateVisuals 一致：
 * - 水平环始终在地面，把手在 (R*sin(H), 0.16, R*cos(H))
 * - 垂直弧在 x=-0.8，把手在弧上由 V 决定
 * - 相机锥体位置由方位角+俯仰+visualDist 决定；黄球在中心与相机之间 lerp
 * @see https://github.com/jtydhr88/ComfyUI-qwenmultiangle/blob/master/src/CameraWidget.ts
 */

const CENTER = new THREE.Vector3(0, 0.5, 0);
const AZIMUTH_RADIUS = 1.8;
const ELEVATION_RADIUS = 1.4;
const ELEV_ARC_X = -0.8;

const COL_H = 0xe93d82;
const COL_V = 0x00ffd0;
const COL_Z = 0xffb800;

interface QwenMultiangleScene3DProps {
    horizontalDeg: number;
    verticalDeg: number;
    zoom: number;
    sourceImage?: string;
    isDark: boolean;
    className?: string;
    onHorizontalChange?: (deg: number) => void;
    onVerticalChange?: (deg: number) => void;
    onZoomChange?: (z: number) => void;
}

type SceneApi = { applyPositions: (h: number, v: number, zVal: number) => void };

type DragTarget = 'none' | 'azimuth' | 'elevation' | 'distance';

export const QwenMultiangleScene3D: React.FC<QwenMultiangleScene3DProps> = ({
    horizontalDeg,
    verticalDeg,
    zoom,
    sourceImage,
    isDark,
    className = '',
    onHorizontalChange,
    onVerticalChange,
    onZoomChange,
}) => {
    useUiLanguage();
    const containerRef = useRef<HTMLDivElement>(null);
    const apiRef = useRef<SceneApi | null>(null);
    const texRef = useRef<THREE.Texture | null>(null);
    const subjectMatRef = useRef<THREE.MeshStandardMaterial | null>(null);

    const onHRef = useRef(onHorizontalChange);
    const onVRef = useRef(onVerticalChange);
    const onZRef = useRef(onZoomChange);
    onHRef.current = onHorizontalChange;
    onVRef.current = onVerticalChange;
    onZRef.current = onZoomChange;

    const dragRef = useRef<{ target: DragTarget; pointerId: number }>({ target: 'none', pointerId: -1 });

    useEffect(() => {
        const el = containerRef.current;
        if (!el) return undefined;

        const viewH = 240;
        const getWidth = () => Math.max(220, el.clientWidth);

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(isDark ? 0x0a0a0f : 0xf4f4f5);

        const cam = new THREE.PerspectiveCamera(45, getWidth() / viewH, 0.1, 1000);
        cam.position.set(4, 3.5, 4);
        cam.lookAt(0, 0.3, 0);

        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setSize(getWidth(), viewH);
        // 对齐全景：内联 WebGL 缓冲不跟显示器 DPR 翻倍
        renderer.setPixelRatio(1);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        el.appendChild(renderer.domElement);

        scene.add(new THREE.AmbientLight(0xffffff, isDark ? 0.4 : 0.55));
        const mainLight = new THREE.DirectionalLight(0xffffff, isDark ? 0.85 : 0.9);
        mainLight.position.set(5, 10, 5);
        scene.add(mainLight);
        const fill = new THREE.DirectionalLight(0xe93d82, isDark ? 0.28 : 0.18);
        fill.position.set(-5, 5, -5);
        scene.add(fill);

        const grid = new THREE.GridHelper(5, 20, isDark ? 0x3f3f46 : 0xd4d4d8, isDark ? 0x1a1a2e : 0xe4e4e7);
        grid.position.y = -0.01;
        scene.add(grid);

        const subMat = new THREE.MeshStandardMaterial({
            color: isDark ? 0x3a3a4a : 0xd4d4d8,
            side: THREE.DoubleSide,
            roughness: 0.72,
        });
        subjectMatRef.current = subMat;
        const subject = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.75), subMat);
        subject.position.copy(CENTER);
        scene.add(subject);

        const azRing = new THREE.Mesh(
            new THREE.TorusGeometry(AZIMUTH_RADIUS, 0.04, 16, 100),
            new THREE.MeshBasicMaterial({ color: COL_H, transparent: true, opacity: 0.7 })
        );
        azRing.rotation.x = Math.PI / 2;
        azRing.position.y = 0.02;
        scene.add(azRing);

        const arcPoints: THREE.Vector3[] = [];
        for (let i = 0; i <= 32; i++) {
            const angleDeg = -30 + (90 * i) / 32;
            const angle = (angleDeg * Math.PI) / 180;
            arcPoints.push(
                new THREE.Vector3(ELEV_ARC_X, ELEVATION_RADIUS * Math.sin(angle) + CENTER.y, ELEVATION_RADIUS * Math.cos(angle))
            );
        }
        const arcCurve = new THREE.CatmullRomCurve3(arcPoints);
        const elArc = new THREE.Mesh(
            new THREE.TubeGeometry(arcCurve, 32, 0.04, 8, false),
            new THREE.MeshBasicMaterial({ color: COL_V, transparent: true, opacity: 0.8 })
        );
        scene.add(elArc);

        const mkSphere = (color: number, emissive: number) =>
            new THREE.Mesh(
                new THREE.SphereGeometry(0.16, 24, 24),
                new THREE.MeshStandardMaterial({
                    color,
                    emissive,
                    emissiveIntensity: 0.55,
                    metalness: 0.25,
                    roughness: 0.42,
                })
            );

        const azimuthHandle = mkSphere(COL_H, COL_H);
        const elevationHandle = mkSphere(COL_V, COL_V);
        const distanceHandle = mkSphere(COL_Z, COL_Z);
        scene.add(azimuthHandle, elevationHandle, distanceHandle);

        const camCone = new THREE.Mesh(
            new THREE.ConeGeometry(0.15, 0.4, 4),
            new THREE.MeshStandardMaterial({
                color: COL_H,
                emissive: COL_H,
                emissiveIntensity: 0.45,
                metalness: 0.75,
                roughness: 0.25,
            })
        );
        scene.add(camCone);

        const azHit = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 10), new THREE.MeshBasicMaterial({ visible: false }));
        const elHit = azHit.clone();
        const distHit = azHit.clone();
        scene.add(azHit, elHit, distHit);

        const distanceLineGeom = new THREE.BufferGeometry();
        const lineMat = new THREE.LineBasicMaterial({ color: COL_Z, transparent: true, opacity: 0.85 });
        const distanceLine = new THREE.Line(distanceLineGeom, lineMat);
        scene.add(distanceLine);

        const raycaster = new THREE.Raycaster();
        const pointer = new THREE.Vector2();
        const intersect = new THREE.Vector3();

        const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
        const elevPlane = new THREE.Plane();
        elevPlane.setFromNormalAndCoplanarPoint(new THREE.Vector3(1, 0, 0), new THREE.Vector3(ELEV_ARC_X, 0, 0));

        const applyPositions = (h: number, v: number, zVal: number) => {
            const azimuth = ((h % 360) + 360) % 360;
            const azRad = (azimuth * Math.PI) / 180;
            const vCl = Math.max(QWEN_MULTIANGLE_V_MIN, Math.min(QWEN_MULTIANGLE_V_MAX, v));
            const elRad = (vCl * Math.PI) / 180;
            const zCl = Math.max(QWEN_MULTIANGLE_Z_MIN, Math.min(QWEN_MULTIANGLE_Z_MAX, zVal));

            const visualDist = 2.6 - (zCl / 10) * 2.0;

            const camX = visualDist * Math.sin(azRad) * Math.cos(elRad);
            const camY = CENTER.y + visualDist * Math.sin(elRad);
            const camZ = visualDist * Math.cos(azRad) * Math.cos(elRad);

            camCone.position.set(camX, camY, camZ);
            camCone.lookAt(CENTER.x, CENTER.y, CENTER.z);
            camCone.rotateX(Math.PI / 2);

            const azX = AZIMUTH_RADIUS * Math.sin(azRad);
            const azZ = AZIMUTH_RADIUS * Math.cos(azRad);
            azimuthHandle.position.set(azX, 0.16, azZ);
            azHit.position.copy(azimuthHandle.position);

            const elY = CENTER.y + ELEVATION_RADIUS * Math.sin(elRad);
            const elZ = ELEVATION_RADIUS * Math.cos(elRad);
            elevationHandle.position.set(ELEV_ARC_X, elY, elZ);
            elHit.position.copy(elevationHandle.position);

            const camPos = new THREE.Vector3(camX, camY, camZ);
            const distT = 0.15 + ((QWEN_MULTIANGLE_Z_MAX - zCl) / QWEN_MULTIANGLE_Z_MAX) * 0.7;
            distanceHandle.position.lerpVectors(CENTER, camPos, distT);
            distHit.position.copy(distanceHandle.position);

            distanceLineGeom.setFromPoints([CENTER.clone(), camPos]);
        };

        apiRef.current = { applyPositions };

        let raf = 0;
        let visibleInViewport = true;
        const isRenderable = () => !document.hidden && visibleInViewport;
        const loop = () => {
            // 离屏 / 页面不可见时停止续命，避免多角度节点常驻拖垮主线程
            if (isRenderable()) {
                raf = requestAnimationFrame(loop);
            } else {
                raf = 0;
            }
            renderer.render(scene, cam);
        };
        const io = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    visibleInViewport = entry.isIntersecting;
                }
                if (visibleInViewport && raf === 0 && !document.hidden) {
                    raf = requestAnimationFrame(loop);
                }
            },
            { threshold: 0 },
        );
        io.observe(el);
        const onDocVisibility = () => {
            if (document.hidden) {
                if (raf) cancelAnimationFrame(raf);
                raf = 0;
            } else if (visibleInViewport && raf === 0) {
                raf = requestAnimationFrame(loop);
            }
        };
        document.addEventListener('visibilitychange', onDocVisibility);
        loop();

        const onResize = () => {
            if (!containerRef.current) return;
            const w = Math.max(220, containerRef.current.clientWidth);
            cam.aspect = w / viewH;
            cam.updateProjectionMatrix();
            renderer.setPixelRatio(1);
            renderer.setSize(w, viewH);
        };
        const ro = new ResizeObserver(onResize);
        ro.observe(el);
        window.addEventListener('resize', onResize);

        const dom = renderer.domElement;
        dom.style.touchAction = 'none';

        const setPointer = (clientX: number, clientY: number) => {
            const rect = dom.getBoundingClientRect();
            pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
            pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        };

        const pickTarget = (): DragTarget => {
            raycaster.setFromCamera(pointer, cam);
            if (raycaster.intersectObject(azHit, false).length > 0) return 'azimuth';
            if (raycaster.intersectObject(elHit, false).length > 0) return 'elevation';
            if (raycaster.intersectObject(distHit, false).length > 0) return 'distance';
            return 'none';
        };

        const onPointerDown = (ev: PointerEvent) => {
            setPointer(ev.clientX, ev.clientY);
            const t = pickTarget();
            if (t === 'none') return;
            if (t === 'azimuth' && !onHRef.current) return;
            if (t === 'elevation' && !onVRef.current) return;
            if (t === 'distance' && !onZRef.current) return;
            dragRef.current = { target: t, pointerId: ev.pointerId };
            dom.setPointerCapture(ev.pointerId);
            dom.style.cursor = 'grabbing';
        };

        const onPointerMove = (ev: PointerEvent) => {
            setPointer(ev.clientX, ev.clientY);

            if (dragRef.current.target === 'none') {
                raycaster.setFromCamera(pointer, cam);
                const hov =
                    raycaster.intersectObject(azHit, false).length > 0 ||
                    raycaster.intersectObject(elHit, false).length > 0 ||
                    raycaster.intersectObject(distHit, false).length > 0;
                dom.style.cursor = hov ? 'grab' : 'default';
                return;
            }

            raycaster.setFromCamera(pointer, cam);
            const t = dragRef.current.target;

            if (t === 'azimuth' && onHRef.current) {
                if (raycaster.ray.intersectPlane(groundPlane, intersect)) {
                    let angle = Math.atan2(intersect.x, intersect.z) * (180 / Math.PI);
                    if (angle < 0) angle += 360;
                    onHRef.current(Math.max(0, Math.min(360, Math.round(angle))));
                }
            } else if (t === 'elevation' && onVRef.current) {
                if (raycaster.ray.intersectPlane(elevPlane, intersect)) {
                    const relY = intersect.y - CENTER.y;
                    const relZ = intersect.z;
                    let angle = Math.atan2(relY, relZ) * (180 / Math.PI);
                    angle = Math.max(QWEN_MULTIANGLE_V_MIN, Math.min(QWEN_MULTIANGLE_V_MAX, angle));
                    onVRef.current(Math.round(angle));
                }
            } else if (t === 'distance' && onZRef.current) {
                const newDist = 5 - pointer.y * 5;
                onZRef.current(Math.round(Math.max(0, Math.min(10, newDist)) * 10) / 10);
            }
        };

        const onPointerUp = (ev: PointerEvent) => {
            if (dragRef.current.target === 'none') return;
            dragRef.current = { target: 'none', pointerId: -1 };
            dom.style.cursor = 'default';
            try {
                dom.releasePointerCapture(ev.pointerId);
            } catch {
                /* noop */
            }
        };

        dom.addEventListener('pointerdown', onPointerDown);
        dom.addEventListener('pointermove', onPointerMove);
        dom.addEventListener('pointerup', onPointerUp);
        dom.addEventListener('pointercancel', onPointerUp);

        const dispose = () => {
            ro.disconnect();
            io.disconnect();
            document.removeEventListener('visibilitychange', onDocVisibility);
            window.removeEventListener('resize', onResize);
            if (raf) cancelAnimationFrame(raf);
            dom.removeEventListener('pointerdown', onPointerDown);
            dom.removeEventListener('pointermove', onPointerMove);
            dom.removeEventListener('pointerup', onPointerUp);
            dom.removeEventListener('pointercancel', onPointerUp);
            if (texRef.current) {
                texRef.current.dispose();
                texRef.current = null;
            }
            subjectMatRef.current = null;
            distanceLineGeom.dispose();
            lineMat.dispose();
            renderer.forceContextLoss?.();
            renderer.dispose();
            grid.geometry.dispose();
            (grid.material as THREE.Material).dispose();
            azRing.geometry.dispose();
            (azRing.material as THREE.Material).dispose();
            elArc.geometry.dispose();
            (elArc.material as THREE.Material).dispose();
            subject.geometry.dispose();
            subMat.dispose();
            [azimuthHandle, elevationHandle, distanceHandle, camCone, azHit, elHit, distHit].forEach((m) => {
                m.geometry.dispose();
                (m.material as THREE.Material).dispose();
            });
            if (el.contains(renderer.domElement)) {
                el.removeChild(renderer.domElement);
            }
            apiRef.current = null;
        };

        return dispose;
    }, [isDark]);

    useEffect(() => {
        apiRef.current?.applyPositions(horizontalDeg, verticalDeg, zoom);
    }, [horizontalDeg, verticalDeg, zoom]);

    useEffect(() => {
        const mat = subjectMatRef.current;
        if (!mat) return;
        const url = sourceImage?.trim();
        if (!url) {
            if (texRef.current) {
                texRef.current.dispose();
                texRef.current = null;
            }
            mat.map = null;
            mat.color.set(isDark ? 0x3a3a4a : 0xd4d4d8);
            mat.needsUpdate = true;
            return;
        }
        const loader = new THREE.TextureLoader();
        loader.load(
            url,
            (tex) => {
                if (texRef.current) texRef.current.dispose();
                texRef.current = tex;
                tex.colorSpace = THREE.SRGBColorSpace;
                tex.needsUpdate = true;
                mat.map = tex;
                mat.color.set(0xffffff);
                mat.needsUpdate = true;
            },
            undefined,
            () => {
                mat.map = null;
                mat.color.set(isDark ? 0x3a3a4a : 0xd4d4d8);
                mat.needsUpdate = true;
            }
        );
    }, [sourceImage, isDark]);

    return (
        <div
            ref={containerRef}
            className={`relative w-full min-h-[240px] rounded-2xl overflow-hidden border ${
                isDark ? 'border-fuchsia-900/50 shadow-[inset_0_0_32px_rgba(236,72,153,0.07)]' : 'border-fuchsia-200/90'
            } ${className}`}
        >
            <div
                className={`pointer-events-none absolute left-2 top-2 z-10 max-w-[72%] text-[9px] font-medium leading-snug ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}
            >
                {tUi("与 ComfyUI-qwenmultiangle 一致：粉环在地平面 · 拖粉/青/黄球或右侧滑块")}</div>
        </div>
    );
};

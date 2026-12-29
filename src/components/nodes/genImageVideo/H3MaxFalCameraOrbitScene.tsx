import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
    AZIMUTH_ANCHORS,
    applyDragDelta,
    azimuthDelta,
    distanceToRadius,
    dragDeltaToAngles,
    makeProjector,
    orbitPosition,
    sampleAt,
} from '../../../utils/falCameraMotionLib';
import {
    MINIMAX_H3_MAX_FAL_CAMERA_RANGES,
    type MiniMaxH3MaxFalCameraKeyframe,
} from '../../../utils/minimaxH3MaxFal';

type Props = {
    frames: MiniMaxH3MaxFalCameraKeyframe[];
    selectedIndex: number;
    displayPose: MiniMaxH3MaxFalCameraKeyframe;
    distanceRange: { min: number; max: number };
    sourceImage?: string;
    isDark: boolean;
    onSelectIndex: (index: number) => void;
    onUpsertPose: (patch: Partial<Omit<MiniMaxH3MaxFalCameraKeyframe, 'time'>>) => void;
};

const COL_ACTIVE = 0xf4f4f5;
const COL_IDLE = 0xa1a1aa;
const COL_RING = 0xd4d4d8;
const VIEW_H = 320;
const FAR_RADIUS = 2;

function worldOf(
    frame: MiniMaxH3MaxFalCameraKeyframe,
    distanceRange: { min: number; max: number },
): THREE.Vector3 {
    const radius = distanceToRadius(frame.distance, distanceRange);
    return new THREE.Vector3(...orbitPosition(frame.azimuth, frame.elevation, radius));
}

function samplePathPoints(
    frames: MiniMaxH3MaxFalCameraKeyframe[],
    distanceRange: { min: number; max: number },
): THREE.Vector3[] {
    if (frames.length < 2) return frames.map((frame) => worldOf(frame, distanceRange));
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < frames.length - 1; i++) {
        const a = frames[i];
        const b = frames[i + 1];
        for (let s = 0; s <= 16; s++) {
            if (i > 0 && s === 0) continue;
            const t = a.time + ((b.time - a.time) * s) / 16;
            const pose =
                sampleAt(frames, t, MINIMAX_H3_MAX_FAL_CAMERA_RANGES.time) ?? a;
            pts.push(worldOf(pose, distanceRange));
        }
    }
    return pts;
}

export function H3MaxFalCameraOrbitScene({
    frames,
    selectedIndex,
    displayPose,
    distanceRange,
    sourceImage,
    isDark,
    onSelectIndex,
    onUpsertPose,
}: Props) {
    const wrapRef = useRef<HTMLDivElement>(null);
    const apiRef = useRef<{
        sync: (
            nextFrames: MiniMaxH3MaxFalCameraKeyframe[],
            nextSelected: number,
            nextPose: MiniMaxH3MaxFalCameraKeyframe,
            nextRange: { min: number; max: number },
        ) => void;
    } | null>(null);
    const texRef = useRef<THREE.Texture | null>(null);
    const subjectMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
    const onSelectRef = useRef(onSelectIndex);
    const onUpsertRef = useRef(onUpsertPose);
    onSelectRef.current = onSelectIndex;
    onUpsertRef.current = onUpsertPose;

    useEffect(() => {
        const el = wrapRef.current;
        if (!el) return undefined;

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(isDark ? 0x1a1a1a : 0xe4e4e7);

        const getWidth = () => Math.max(260, el.clientWidth);
        const viewCam = new THREE.PerspectiveCamera(34, getWidth() / VIEW_H, 0.1, 80);
        const view = { az: 38, el: 28, dist: 6.2 };
        const applyView = () => {
            const az = (view.az * Math.PI) / 180;
            const el = (view.el * Math.PI) / 180;
            viewCam.position.set(
                view.dist * Math.cos(el) * Math.sin(az),
                view.dist * Math.sin(el),
                view.dist * Math.cos(el) * Math.cos(az),
            );
            viewCam.lookAt(0, 0, 0);
            viewCam.updateMatrixWorld();
        };
        applyView();

        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(getWidth(), VIEW_H);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        el.appendChild(renderer.domElement);

        scene.add(new THREE.AmbientLight(0xffffff, 1.6));
        const key = new THREE.DirectionalLight(0xffffff, 1.1);
        key.position.set(4, 6, 5);
        scene.add(key);

        const grid = new THREE.GridHelper(4, 8, isDark ? 0x3f3f46 : 0xd4d4d8, isDark ? 0x27272a : 0xe4e4e7);
        grid.position.y = -1.05;
        const gridMat = grid.material;
        if (Array.isArray(gridMat)) gridMat.forEach((m) => { m.transparent = true; m.opacity = 0.15; });
        else {
            gridMat.transparent = true;
            gridMat.opacity = 0.15;
        }
        scene.add(grid);

        const ring = new THREE.Mesh(
            new THREE.TorusGeometry(FAR_RADIUS, 0.008, 6, 96),
            new THREE.MeshBasicMaterial({
                color: isDark ? COL_RING : 0xa1a1aa,
                transparent: true,
                opacity: 0.55,
            }),
        );
        ring.rotation.x = Math.PI / 2;
        scene.add(ring);

        const anchorGroup = new THREE.Group();
        scene.add(anchorGroup);
        const anchorGeo = new THREE.SphereGeometry(0.035, 12, 12);
        const anchorMatIdle = new THREE.MeshBasicMaterial({
            color: isDark ? 0xd4d4d8 : 0xa1a1aa,
        });
        const anchorMatHot = new THREE.MeshBasicMaterial({ color: COL_ACTIVE });
        AZIMUTH_ANCHORS.forEach((anchor) => {
            const mesh = new THREE.Mesh(anchorGeo, anchorMatIdle);
            mesh.position.set(...orbitPosition(anchor.value, 0, FAR_RADIUS));
            mesh.userData.azimuth = anchor.value;
            anchorGroup.add(mesh);
        });

        const subjectMat = new THREE.MeshStandardMaterial({
            color: isDark ? 0x3f3f46 : 0xd4d4d8,
            side: THREE.DoubleSide,
            roughness: 0.7,
        });
        subjectMatRef.current = subjectMat;
        const subject = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 1.35), subjectMat);
        scene.add(subject);

        const posed = new THREE.Group();
        const cameraBody = new THREE.Group();
        const body = new THREE.Mesh(
            new THREE.BoxGeometry(0.16, 0.12, 0.2),
            new THREE.MeshStandardMaterial({ color: COL_ACTIVE, metalness: 0.3, roughness: 0.35 }),
        );
        const lens = new THREE.Mesh(
            new THREE.CylinderGeometry(0.045, 0.055, 0.1, 12),
            new THREE.MeshStandardMaterial({ color: 0xe4e4e7, metalness: 0.35, roughness: 0.35 }),
        );
        lens.rotation.x = Math.PI / 2;
        lens.position.z = 0.14;
        const mark = new THREE.Mesh(
            new THREE.ConeGeometry(0.035, 0.06, 3),
            new THREE.MeshStandardMaterial({ color: 0xa1a1aa }),
        );
        mark.position.set(0, -0.1, 0);
        cameraBody.add(body, lens, mark);
        cameraBody.rotation.y = Math.PI;
        posed.add(cameraBody);
        scene.add(posed);

        const cameraHit = new THREE.Mesh(
            new THREE.SphereGeometry(0.3, 12, 12),
            new THREE.MeshBasicMaterial({ visible: false, depthWrite: false }),
        );
        scene.add(cameraHit);

        const pathMat = new THREE.MeshBasicMaterial({
            color: COL_ACTIVE,
            transparent: true,
            opacity: 0.9,
        });
        let pathMesh: THREE.Mesh | null = null;

        const markerGroup = new THREE.Group();
        scene.add(markerGroup);
        const markerGeo = new THREE.SphereGeometry(0.05, 12, 12);
        const markerMatIdle = new THREE.MeshStandardMaterial({
            color: COL_IDLE,
            emissive: COL_IDLE,
            emissiveIntensity: 0.35,
        });
        const markerMatActive = new THREE.MeshStandardMaterial({
            color: COL_ACTIVE,
            emissive: COL_ACTIVE,
            emissiveIntensity: 0.55,
        });

        const raycaster = new THREE.Raycaster();
        const pointer = new THREE.Vector2();
        const localPose = { azimuth: 0, elevation: 0, radius: 1.4 };
        const state = {
            frames: [] as MiniMaxH3MaxFalCameraKeyframe[],
            selected: 0,
            pose: {
                time: 0,
                azimuth: 0,
                elevation: 0,
                distance: 1,
            } as MiniMaxH3MaxFalCameraKeyframe,
            distanceRange: { min: 0.1, max: 2 },
        };
        const drag = { mode: 'none' as 'none' | 'camera' | 'view', x: 0, y: 0, az: 0, el: 0 };

        const projectPoint = (p: [number, number, number]): [number, number] => {
            const ndc = new THREE.Vector3(...p).project(viewCam);
            const rect = renderer.domElement.getBoundingClientRect();
            return [(ndc.x * 0.5 + 0.5) * rect.width, (-ndc.y * 0.5 + 0.5) * rect.height];
        };

        const syncAnchors = (azimuth: number) => {
            const wrap = ((azimuth % 360) + 360) % 360;
            anchorGroup.children.forEach((child) => {
                const mesh = child as THREE.Mesh;
                const hot = Math.abs((((mesh.userData.azimuth as number) - wrap + 180) % 360) - 180) < 12;
                mesh.material = hot ? anchorMatHot : anchorMatIdle;
                mesh.scale.setScalar(hot ? 1.35 : 1);
            });
        };

        const applyCameraMesh = (az: number, el: number, radius: number) => {
            const [x, y, z] = orbitPosition(az, el, radius);
            posed.position.set(x, y, z);
            posed.quaternion.setFromEuler(
                new THREE.Euler((-el * Math.PI) / 180, (az * Math.PI) / 180, 0, 'YXZ'),
            );
            cameraHit.position.copy(posed.position);
            syncAnchors(az);
        };

        const syncPath = (nextFrames: MiniMaxH3MaxFalCameraKeyframe[]) => {
            const pts = samplePathPoints(nextFrames, state.distanceRange);
            if (pathMesh) {
                scene.remove(pathMesh);
                pathMesh.geometry.dispose();
                pathMesh = null;
            }
            const travel = pts.reduce(
                (sum, point, i) => (i === 0 ? 0 : sum + point.distanceTo(pts[i - 1])),
                0,
            );
            if (pts.length >= 2 && travel > 0.04) {
                const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
                pathMesh = new THREE.Mesh(
                    new THREE.TubeGeometry(curve, Math.max(24, pts.length * 2), 0.012, 6, false),
                    pathMat,
                );
                scene.add(pathMesh);
            }
            while (markerGroup.children.length > nextFrames.length) {
                const extra = markerGroup.children.pop();
                extra?.removeFromParent();
            }
            nextFrames.forEach((frame, i) => {
                let marker = markerGroup.children[i] as THREE.Mesh | undefined;
                if (!marker) {
                    marker = new THREE.Mesh(markerGeo, markerMatIdle);
                    markerGroup.add(marker);
                }
                const p = worldOf(frame, state.distanceRange);
                marker.position.copy(p);
                marker.userData.index = i;
                marker.material = i === state.selected ? markerMatActive : markerMatIdle;
                marker.scale.setScalar(i === state.selected ? 1.35 : 1);
            });
        };

        const sync = (
            nextFrames: MiniMaxH3MaxFalCameraKeyframe[],
            nextSelected: number,
            nextPose: MiniMaxH3MaxFalCameraKeyframe,
            nextRange: { min: number; max: number },
        ) => {
            state.frames = nextFrames;
            state.selected = nextSelected;
            state.pose = nextPose;
            state.distanceRange = nextRange;
            syncPath(nextFrames);
        };
        apiRef.current = { sync };

        let raf = 0;
        const loop = () => {
            raf = requestAnimationFrame(loop);
            const targetR = distanceToRadius(state.pose.distance, state.distanceRange);
            const k = drag.mode === 'camera' ? 1 : 0.22;
            const dAz =
                Math.abs(state.pose.azimuth) >= 360
                    ? state.pose.azimuth - localPose.azimuth
                    : azimuthDelta(localPose.azimuth, state.pose.azimuth);
            localPose.azimuth += dAz * k;
            localPose.elevation += (state.pose.elevation - localPose.elevation) * k;
            localPose.radius += (targetR - localPose.radius) * k;
            applyCameraMesh(localPose.azimuth, localPose.elevation, localPose.radius);
            renderer.render(scene, viewCam);
        };
        loop();

        const onResize = () => {
            const w = getWidth();
            viewCam.aspect = w / VIEW_H;
            viewCam.updateProjectionMatrix();
            renderer.setSize(w, VIEW_H);
        };
        const ro = new ResizeObserver(onResize);
        ro.observe(el);

        const setPointer = (clientX: number, clientY: number) => {
            const rect = renderer.domElement.getBoundingClientRect();
            pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
            pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        };

        const pickIndex = (): number | null => {
            raycaster.setFromCamera(pointer, viewCam);
            if (raycaster.intersectObject(cameraHit, false).length > 0) return state.selected;
            const hits = raycaster.intersectObjects(markerGroup.children, false);
            const idx = hits[0]?.object.userData.index;
            return typeof idx === 'number' ? idx : null;
        };

        const onPointerDown = (ev: PointerEvent) => {
            ev.stopPropagation();
            setPointer(ev.clientX, ev.clientY);
            const idx = pickIndex();
            if (idx != null) {
                onSelectRef.current(idx);
                state.selected = idx;
                drag.mode = 'camera';
                drag.x = ev.clientX;
                drag.y = ev.clientY;
            } else {
                drag.mode = 'view';
                drag.x = ev.clientX;
                drag.y = ev.clientY;
                drag.az = view.az;
                drag.el = view.el;
            }
            renderer.domElement.setPointerCapture(ev.pointerId);
            renderer.domElement.style.cursor = drag.mode === 'camera' ? 'grabbing' : 'move';
        };

        const onPointerMove = (ev: PointerEvent) => {
            if (drag.mode === 'none') return;
            const dx = ev.clientX - drag.x;
            const dy = ev.clientY - drag.y;
            if (drag.mode === 'view') {
                view.az = drag.az - dx * 0.35;
                view.el = Math.max(-80, Math.min(80, drag.el + dy * 0.28));
                applyView();
                return;
            }
            drag.x = ev.clientX;
            drag.y = ev.clientY;
            viewCam.updateMatrixWorld();
            const radius = distanceToRadius(state.pose.distance, state.distanceRange);
            const projector = makeProjector(radius, projectPoint);
            const delta = dragDeltaToAngles(
                { azimuth: state.pose.azimuth, elevation: state.pose.elevation, radius },
                projector,
                dx,
                dy,
            );
            const next = applyDragDelta(
                { azimuth: state.pose.azimuth, elevation: state.pose.elevation, radius },
                delta,
                { min: -90, max: 90 },
            );
            onUpsertRef.current({
                azimuth: Number(next.azimuth.toFixed(2)),
                elevation: Number(next.elevation.toFixed(2)),
            });
        };

        const onPointerUp = (ev: PointerEvent) => {
            drag.mode = 'none';
            renderer.domElement.style.cursor = 'grab';
            try {
                renderer.domElement.releasePointerCapture(ev.pointerId);
            } catch {
                /* noop */
            }
        };

        const onWheel = (ev: WheelEvent) => {
            ev.preventDefault();
            ev.stopPropagation();
            setPointer(ev.clientX, ev.clientY);
            const overCamera = pickIndex() != null;
            if (overCamera) {
                const step = ev.deltaY > 0 ? 0.08 : -0.08;
                const next = Math.max(
                    state.distanceRange.min,
                    Math.min(Math.max(state.distanceRange.max, 8), state.pose.distance + step),
                );
                onUpsertRef.current({ distance: Number(next.toFixed(2)) });
                return;
            }
            view.dist = Math.max(3.2, Math.min(16, view.dist + (ev.deltaY > 0 ? 0.28 : -0.28)));
            applyView();
        };

        const dom = renderer.domElement;
        dom.style.touchAction = 'none';
        dom.style.cursor = 'grab';
        dom.style.width = '100%';
        dom.style.height = `${VIEW_H}px`;
        dom.addEventListener('pointerdown', onPointerDown);
        dom.addEventListener('pointermove', onPointerMove);
        dom.addEventListener('pointerup', onPointerUp);
        dom.addEventListener('pointercancel', onPointerUp);
        dom.addEventListener('wheel', onWheel, { passive: false });

        return () => {
            ro.disconnect();
            cancelAnimationFrame(raf);
            dom.removeEventListener('pointerdown', onPointerDown);
            dom.removeEventListener('pointermove', onPointerMove);
            dom.removeEventListener('pointerup', onPointerUp);
            dom.removeEventListener('pointercancel', onPointerUp);
            dom.removeEventListener('wheel', onWheel);
            if (texRef.current) {
                texRef.current.dispose();
                texRef.current = null;
            }
            subjectMatRef.current = null;
            if (pathMesh) pathMesh.geometry.dispose();
            pathMat.dispose();
            markerGeo.dispose();
            markerMatIdle.dispose();
            markerMatActive.dispose();
            subject.geometry.dispose();
            subjectMat.dispose();
            body.geometry.dispose();
            (body.material as THREE.Material).dispose();
            lens.geometry.dispose();
            (lens.material as THREE.Material).dispose();
            mark.geometry.dispose();
            (mark.material as THREE.Material).dispose();
            cameraHit.geometry.dispose();
            (cameraHit.material as THREE.Material).dispose();
            ring.geometry.dispose();
            (ring.material as THREE.Material).dispose();
            anchorGeo.dispose();
            anchorMatIdle.dispose();
            anchorMatHot.dispose();
            if (Array.isArray(gridMat)) gridMat.forEach((m) => m.dispose());
            else gridMat.dispose();
            grid.geometry.dispose();
            renderer.dispose();
            if (el.contains(dom)) el.removeChild(dom);
            apiRef.current = null;
        };
    }, [isDark]);

    useEffect(() => {
        apiRef.current?.sync(frames, selectedIndex, displayPose, distanceRange);
    }, [frames, selectedIndex, displayPose, distanceRange]);

    useEffect(() => {
        const mat = subjectMatRef.current;
        if (!mat) return;
        const url = String(sourceImage || '').trim();
        if (!url) {
            if (texRef.current) {
                texRef.current.dispose();
                texRef.current = null;
            }
            mat.map = null;
            mat.color.set(isDark ? 0x3f3f46 : 0xd4d4d8);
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
                mat.map = tex;
                mat.color.set(0xffffff);
                mat.needsUpdate = true;
            },
            undefined,
            () => {
                mat.map = null;
                mat.color.set(isDark ? 0x3f3f46 : 0xd4d4d8);
                mat.needsUpdate = true;
            },
        );
    }, [sourceImage, isDark]);

    return (
        <div
            ref={wrapRef}
            className={`relative w-full overflow-hidden rounded-xl ${
                isDark ? 'bg-[#1a1a1a]' : 'bg-zinc-200'
            }`}
        />
    );
}

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { clonedScene, editorObjects, ensureEditorTransformTarget, findEditorObject, objectId, type EditorEnvironment, type Hd2dDocument, type EditorPose } from './hd2dEditorCore';
import { enableUniversalGizmo } from '../director3d/combinedTransformGizmo';
import { createStageGrid } from '../director3d/stageGrid';

export type EditorPick = { id: string; face: number; vertex: number; edge: [number, number]; point: [number, number, number]; additive: boolean };
export type ElementMode = 'object' | 'face' | 'vertex' | 'edge';
export type AnimationPlayback = { clip: number; time: number; playing: boolean; speed: number; loop: 'repeat' | 'once' | 'pingpong'; poseEditing?: boolean };
export function Hd2dViewport({ document: model, environment, selected, faces, vertices, mode, gizmoMode, poseMode, selectionTool, normals, skeleton, playback, view, onPick, onRegion, onTransformStart, onTransformEnd, onTime, onPose, measurePoints }: {
    measurePoints: number[][]; document: Hd2dDocument; environment: EditorEnvironment; selected: string[]; faces: number[]; vertices: number[]; mode: ElementMode;
    gizmoMode: 'all' | 'translate' | 'rotate' | 'scale' | 'none'; poseMode: boolean; selectionTool: 'point' | 'box' | 'lasso'; normals: boolean; skeleton: boolean;
    playback: AnimationPlayback; view: { axis: 'perspective' | 'front' | 'side' | 'top'; revision: number };
    onPick: (pick: EditorPick) => void; onRegion: (faces: number[], additive: boolean) => void;
    onTransformStart: () => void; onTransformEnd: (id: string, pose: EditorPose) => void; onTime: (time: number, ended: boolean) => void; onPose: (id: string, pose: EditorPose) => void;
}) {
    const mount = useRef<HTMLDivElement>(null), current = useRef({ onPick, onRegion, onTransformStart, onTransformEnd, onTime, onPose, playback }); current.current = { onPick, onRegion, onTransformStart, onTransformEnd, onTime, onPose, playback };
    const api = useRef<{ render: () => void; fit: (axis: string) => void; select: () => void; seek: (time: number, poseEditing?: boolean) => void; play: () => void; environment: (value: EditorEnvironment) => void } | null>(null);
    const savedView = useRef<{ position: number[]; target: number[]; zoom: number } | null>(null);
    const gridScale = useRef<number | null>(null);
    const [error, setError] = useState(''), [polygon, setPolygon] = useState<number[][]>([]);
    const selection = useRef({ selected, faces, vertices, mode, gizmoMode, poseMode, selectionTool, normals, skeleton, measurePoints }); selection.current = { selected, faces, vertices, mode, gizmoMode, poseMode, selectionTool, normals, skeleton, measurePoints };
    useEffect(() => {
        const host = mount.current; if (!host) return;
        setError(''); let renderer: THREE.WebGLRenderer;
        try { renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); } catch { setError('3D 视口初始化失败，请检查显卡驱动或重新打开工具。'); return; }
        renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5)); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = environment.exposure; renderer.shadowMap.enabled = true;
        const canvas = renderer.domElement; canvas.tabIndex = 0; canvas.setAttribute('aria-label', 'HD2D 三维编辑视口'); host.appendChild(canvas);
        const { root: renderRoot, clips: previewClips } = clonedScene(model), previewMaterials: THREE.Material[] = [];
        const previewDocument: Hd2dDocument = { root: renderRoot, clips: previewClips, restPose: structuredClone(model.restPose), poseEdits: model.poseEdits ? [...model.poseEdits] : undefined };
        renderRoot.traverse(object => { if (object instanceof THREE.Mesh) { const clone = (material: THREE.Material) => { const copy = material.clone(); previewMaterials.push(copy); return copy; }; object.material = Array.isArray(object.material) ? object.material.map(clone) : clone(object.material); } if (object instanceof THREE.SkinnedMesh) object.frustumCulled = false; });
        renderRoot.updateMatrixWorld(true);
        renderRoot.traverse(object => { if (object instanceof THREE.SkinnedMesh) { object.computeBoundingBox(); object.computeBoundingSphere(); } });
        const scene = new THREE.Scene(); scene.background = new THREE.Color(environment.background); scene.add(renderRoot);
        const box = new THREE.Box3().setFromObject(renderRoot), center = box.getCenter(new THREE.Vector3()), span = Math.max(1e-3, box.getSize(new THREE.Vector3()).length());
        const perspective = new THREE.PerspectiveCamera(45, 1, span / 10000, span * 1000), ortho = new THREE.OrthographicCamera(-span, span, span, -span, span / 10000, span * 1000);
        const camera = environment.orthographic ? ortho : perspective;
        camera.position.copy(center).add(new THREE.Vector3(5.2, 5.8, 12).normalize().multiplyScalar(span * 1.4)); camera.lookAt(center);
        const controls = new OrbitControls(camera, canvas); controls.target.copy(center); controls.enableDamping = false;
        if (savedView.current) { camera.position.fromArray(savedView.current.position); controls.target.fromArray(savedView.current.target); camera.zoom = savedView.current.zoom; camera.updateProjectionMatrix(); controls.update(); }
        const gridUnit = gridScale.current ??= Math.pow(10, Math.floor(Math.log10(span / 10)));
        const grid = createStageGrid(2000 * gridUnit, 0, gridUnit); grid.visible = environment.grid; scene.add(grid);
        const ambient = new THREE.HemisphereLight(0xffffff, 0x737b8c, environment.light * .65), light = new THREE.DirectionalLight(0xffffff, environment.light); light.position.set(span, span * 2, span); scene.add(ambient, light);
        const gizmo = new TransformControls(camera, canvas), universalGizmo = enableUniversalGizmo(gizmo); scene.add(gizmo.getHelper());
        const helperGroup = new THREE.Group(); scene.add(helperGroup); let frame = 0, disposed = false, playingAction: THREE.AnimationAction | undefined, previous = performance.now(), lastNotify = 0;
        const mixer = new THREE.AnimationMixer(renderRoot);
        const clip = previewClips[playback.clip];
        if (clip) { playingAction = mixer.clipAction(clip); playingAction.setLoop(playback.loop === 'once' ? THREE.LoopOnce : playback.loop === 'pingpong' ? THREE.LoopPingPong : THREE.LoopRepeat, Infinity); playingAction.clampWhenFinished = true; playingAction.play(); if (!playback.poseEditing) mixer.setTime(playback.time); }
        const render = () => { if (!disposed && host.isConnected && host.clientWidth > 0 && !globalThis.document.hidden) renderer.render(scene, camera); };
        const animate = (now: number) => {
            if (disposed) return;
            const state = current.current.playback;
            if (state.playing && playingAction && !globalThis.document.hidden && host.clientWidth > 0) { mixer.timeScale = state.speed; mixer.update(Math.min((now - previous) / 1000, .1)); if (now - lastNotify > 80) { refreshBounds(); current.current.onTime(playingAction.time, playingAction.paused); lastNotify = now; } render(); }
            previous = now; frame = state.playing && !globalThis.document.hidden ? requestAnimationFrame(animate) : 0;
        };
        const play = () => { if (!frame && current.current.playback.playing && !globalThis.document.hidden) { seek(current.current.playback.time); previous = performance.now(); frame = requestAnimationFrame(animate); } };
        const visibility = () => { if (globalThis.document.hidden) { cancelAnimationFrame(frame); frame = 0; } else { render(); play(); } };
        globalThis.document.addEventListener('visibilitychange', visibility);
        const clearHelpers = () => { for (const object of [...helperGroup.children]) { helperGroup.remove(object); if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments || object instanceof THREE.Points) { object.geometry.dispose(); const materials = Array.isArray(object.material) ? object.material : [object.material]; materials.forEach(m => m.dispose()); } } };
        const refreshBounds = () => { renderRoot.updateMatrixWorld(true); for (const helper of helperGroup.children) if (helper instanceof THREE.BoxHelper) { helper.object.traverse(object => { if (object instanceof THREE.SkinnedMesh) object.computeBoundingBox(); }); helper.update(); } };
        const select = () => {
            clearHelpers(); const state = selection.current, object = findEditorObject(renderRoot, state.selected[0]);
            controls.mouseButtons.LEFT = state.mode === 'object' ? THREE.MOUSE.ROTATE : null; controls.mouseButtons.MIDDLE = state.mode === 'object' ? THREE.MOUSE.DOLLY : THREE.MOUSE.ROTATE;
            gizmo.detach(); if (object && state.mode === 'object' && state.gizmoMode !== 'none') { const target = state.poseMode ? object : ensureEditorTransformTarget(previewDocument, object); target.userData.gizmoPivotAtOrigin = state.poseMode; target.userData.gizmoPivotAtFoot = !state.poseMode; universalGizmo.setMode(state.gizmoMode); universalGizmo.setSpace(state.poseMode ? 'local' : 'world'); gizmo.attach(target); }
            for (const id of state.selected) { const target = findEditorObject(renderRoot, id); if (target) helperGroup.add(new THREE.BoxHelper(target, 0xe6bd83)); }
            if (object instanceof THREE.Mesh) {
                const geometry = object.geometry, position = geometry.getAttribute('position'), index = geometry.index;
                const points: number[] = [], vector = new THREE.Vector3();
                for (const face of state.faces) for (let corner = 0; corner < 3; corner++) { object.getVertexPosition(index ? index.getX(face * 3 + corner) : face * 3 + corner, vector); points.push(vector.x, vector.y, vector.z); }
                if (points.length) { const overlay = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3)), new THREE.MeshBasicMaterial({ color: 0xffc783, transparent: true, opacity: .42, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })); overlay.applyMatrix4(object.matrixWorld); helperGroup.add(overlay); }
                const selectedPoints: number[] = [];
                for (const vertex of state.vertices) if (vertex < position.count) { object.getVertexPosition(vertex, vector); selectedPoints.push(...vector.toArray()); }
                if (selectedPoints.length) { const overlay = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(selectedPoints, 3)), new THREE.PointsMaterial({ color: 0xffc783, size: 7, sizeAttenuation: false, depthTest: false })); overlay.applyMatrix4(object.matrixWorld); helperGroup.add(overlay); }
                if (state.normals && geometry.getAttribute('normal')) { const values: number[] = [], normal = new THREE.Vector3(), attr = geometry.getAttribute('normal'); for (let i = 0; i < position.count; i += Math.max(1, Math.ceil(position.count / 3000))) { vector.fromBufferAttribute(position, i); normal.fromBufferAttribute(attr, i).multiplyScalar(span * .015).add(vector); values.push(...vector.toArray(), ...normal.toArray()); } const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(values, 3)), new THREE.LineBasicMaterial({ color: 0x77c4e8 })); lines.applyMatrix4(object.matrixWorld); helperGroup.add(lines); }
            }
            if (state.skeleton) helperGroup.add(new THREE.SkeletonHelper(renderRoot));
            if (state.measurePoints.length) { const geometry = new THREE.BufferGeometry().setFromPoints(state.measurePoints.map(point => new THREE.Vector3().fromArray(point))); helperGroup.add(new THREE.Points(geometry, new THREE.PointsMaterial({ color: 0xf4bd73, size: 9, sizeAttenuation: false, depthTest: false }))); if (state.measurePoints.length > 1) { const pairs: number[] = []; for (let i = 1; i < state.measurePoints.length; i++) pairs.push(...state.measurePoints[i - 1], ...state.measurePoints[i]); helperGroup.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pairs, 3)), new THREE.LineBasicMaterial({ color: 0xf4bd73, depthTest: false }))); } }
            refreshBounds(); render();
        };
        const resize = () => { const width = Math.max(1, host.clientWidth), height = Math.max(1, host.clientHeight), aspect = width / height; perspective.aspect = aspect; perspective.updateProjectionMatrix(); ortho.left = -span * aspect; ortho.right = span * aspect; ortho.updateProjectionMatrix(); renderer.setSize(width, height); render(); };
        const observer = new ResizeObserver(resize); observer.observe(host);
        const fit = (axis: string) => { const bounds = new THREE.Box3().setFromObject(renderRoot), target = bounds.getCenter(new THREE.Vector3()), distance = Math.max(.1, bounds.getSize(new THREE.Vector3()).length()) * 1.4; controls.target.copy(target); camera.position.copy(target).add(new THREE.Vector3(...(axis === 'front' ? [0, 0, 1] : axis === 'side' ? [1, 0, 0] : axis === 'top' ? [0, 1, .0001] : [5.2, 5.8, 12]) as [number, number, number]).normalize().multiplyScalar(distance)); camera.lookAt(target); controls.update(); render(); };
        controls.addEventListener('change', render); gizmo.addEventListener('change', render);
        gizmo.addEventListener('dragging-changed', event => { controls.enabled = !event.value; });
        let transformed = false;
        gizmo.addEventListener('mouseDown', () => { transformed = false; current.current.onTransformStart(); });
        gizmo.addEventListener('objectChange', () => { transformed = true; refreshBounds(); render(); });
        gizmo.addEventListener('mouseUp', () => { const target = gizmo.object; if (target && transformed) current.current.onTransformEnd(selection.current.selected[0], { position: target.position.toArray(), quaternion: target.quaternion.toArray(), scale: target.scale.toArray() }); transformed = false; });
        const raycaster = new THREE.Raycaster(), mouse = new THREE.Vector2(); let down: number[] | null = null, path: number[][] = [];
        const xy = (event: PointerEvent) => { const rect = canvas.getBoundingClientRect(); return [event.clientX - rect.left, event.clientY - rect.top]; };
        const pointerDown = (event: PointerEvent) => { if (event.button !== 0 || gizmo.axis) return; down = xy(event); path = [down]; if (selection.current.mode !== 'object' && selection.current.selectionTool !== 'point') { canvas.setPointerCapture(event.pointerId); controls.enabled = false; } };
        const pointerMove = (event: PointerEvent) => { if (!down || selection.current.mode === 'object' || selection.current.selectionTool === 'point') return; const point = xy(event); if (selection.current.selectionTool === 'box') path = [down, [point[0], down[1]], point, [down[0], point[1]]]; else if (Math.hypot(point[0] - path[path.length - 1][0], point[1] - path[path.length - 1][1]) > 3) path.push(point); setPolygon([...path]); };
        const pointerUp = (event: PointerEvent) => {
            if (!down || gizmo.dragging || gizmo.axis) { down = null; return; } const end = xy(event), moved = Math.hypot(end[0] - down[0], end[1] - down[1]); down = null; setPolygon([]); controls.enabled = true;
            if (moved > 4 && selection.current.mode !== 'object' && selection.current.selectionTool !== 'point') {
                const object = findEditorObject(renderRoot, selection.current.selected[0]); if (!(object instanceof THREE.Mesh)) return;
                const inside = (x: number, y: number) => { let found = false; for (let i = 0, j = path.length - 1; i < path.length; j = i++) if ((path[i][1] > y) !== (path[j][1] > y) && x < (path[j][0] - path[i][0]) * (y - path[i][1]) / (path[j][1] - path[i][1]) + path[i][0]) found = !found; return found; };
                const geometry = object.geometry, count = (geometry.index?.count || geometry.getAttribute('position').count) / 3, selectedFaces: number[] = [], point = new THREE.Vector3(), center = new THREE.Vector3();
                for (let face = 0; face < count; face++) { center.set(0, 0, 0); for (let j = 0; j < 3; j++) { object.getVertexPosition(geometry.index?.getX(face * 3 + j) ?? face * 3 + j, point); center.add(point); } center.multiplyScalar(1 / 3).applyMatrix4(object.matrixWorld).project(camera); if (center.z >= -1 && center.z <= 1 && inside((center.x + 1) / 2 * host.clientWidth, (1 - center.y) / 2 * host.clientHeight)) selectedFaces.push(face); }
                current.current.onRegion(selectedFaces, event.shiftKey); return;
            }
            if (moved > 4) return;
            mouse.set(end[0] / host.clientWidth * 2 - 1, 1 - end[1] / host.clientHeight * 2); raycaster.setFromCamera(mouse, camera);
            renderRoot.updateMatrixWorld(true); renderRoot.traverse(object => { if (object instanceof THREE.SkinnedMesh) { object.computeBoundingBox(); object.computeBoundingSphere(); } });
            const hit = raycaster.intersectObjects(editorObjects(renderRoot).filter(object => { if (!(object instanceof THREE.Mesh)) return false; for (let node: THREE.Object3D | null = object; node; node = node.parent) if (!node.visible) return false; return true; }), false)[0]; if (!hit || hit.faceIndex == null || !(hit.object instanceof THREE.Mesh) || !hit.face) return;
            const point = hit.object.worldToLocal(hit.point.clone()), ids = [hit.face.a, hit.face.b, hit.face.c], positions = ids.map(i => hit.object instanceof THREE.Mesh ? hit.object.getVertexPosition(i, new THREE.Vector3()) : new THREE.Vector3());
            let vertex = 0, edge = 0; for (let i = 1; i < 3; i++) if (positions[i].distanceToSquared(point) < positions[vertex].distanceToSquared(point)) vertex = i;
            const distances = positions.map((p, i) => new THREE.Line3(p, positions[(i + 1) % 3]).closestPointToPoint(point, true, new THREE.Vector3()).distanceToSquared(point)); for (let i = 1; i < 3; i++) if (distances[i] < distances[edge]) edge = i;
            current.current.onPick({ id: objectId(hit.object), face: hit.faceIndex, vertex: ids[vertex], edge: [ids[edge], ids[(edge + 1) % 3]], point: hit.point.toArray(), additive: event.shiftKey });
        };
        const cancel = () => { down = null; path = []; setPolygon([]); controls.enabled = true; };
        canvas.addEventListener('pointerdown', pointerDown); canvas.addEventListener('pointermove', pointerMove); canvas.addEventListener('pointerup', pointerUp); canvas.addEventListener('pointercancel', cancel);
        const updatePose = () => { const object = findEditorObject(renderRoot, selection.current.selected[0]); if (object) current.current.onPose(objectId(object), { position: object.position.toArray(), quaternion: object.quaternion.toArray(), scale: object.scale.toArray(), ...(object instanceof THREE.Mesh && object.morphTargetInfluences ? { morphTargetInfluences: [...object.morphTargetInfluences] } : {}) }); };
        const seek = (time: number, poseEditing = false) => { if (playingAction && !poseEditing) { playingAction.reset().play(); mixer.timeScale = 1; mixer.setTime(time); } refreshBounds(); updatePose(); render(); };
        api.current = { render, fit, select: () => { select(); updatePose(); }, seek, play, environment: value => { scene.background = new THREE.Color(value.background); renderer.toneMappingExposure = value.exposure; ambient.intensity = value.light * .65; light.intensity = value.light; grid.visible = value.grid; for (const material of previewMaterials) if ('wireframe' in material) material.wireframe = value.wireframe; render(); } }; resize(); select(); updatePose(); play();
        return () => { savedView.current = { position: camera.position.toArray(), target: controls.target.toArray(), zoom: camera.zoom }; disposed = true; globalThis.document.removeEventListener('visibilitychange', visibility); api.current = null; cancelAnimationFrame(frame); observer.disconnect(); canvas.removeEventListener('pointerdown', pointerDown); canvas.removeEventListener('pointermove', pointerMove); canvas.removeEventListener('pointerup', pointerUp); canvas.removeEventListener('pointercancel', cancel); mixer.stopAllAction(); mixer.uncacheRoot(renderRoot); gizmo.detach(); gizmo.dispose(); controls.dispose(); clearHelpers(); grid.geometry.dispose(); (grid.material as THREE.Material).dispose(); scene.remove(renderRoot); previewMaterials.forEach(material => material.dispose()); renderer.dispose(); renderer.forceContextLoss(); canvas.remove(); };
    }, [model, environment.orthographic, playback.clip, playback.loop]);
    useEffect(() => { api.current?.select(); }, [selected, faces, vertices, mode, gizmoMode, poseMode, selectionTool, normals, skeleton, measurePoints]);
    useEffect(() => { api.current?.environment(environment); }, [environment]);
    useEffect(() => { api.current?.play(); }, [playback.playing]);
    useEffect(() => { api.current?.fit(view.axis); }, [view]);
    useEffect(() => { if (!playback.playing) api.current?.seek(playback.time, playback.poseEditing); }, [playback.time, playback.playing, playback.clip, playback.poseEditing, model]);
    return <div className="hd-editor-viewport" ref={mount}>{error && <p role="alert">{error}</p>}{polygon.length > 1 && <svg className="hd-selection-overlay"><polygon points={polygon.map(p => p.join(',')).join(' ')} /></svg>}</div>;
}

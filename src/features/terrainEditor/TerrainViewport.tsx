import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { terrainMesh } from './terrainExport';
import { terrainPreview, type TerrainDocument } from './terrain';

export default function TerrainViewport({ document: doc, onError }: { document: TerrainDocument; onError: (message: string) => void }) {
    const host = useRef<HTMLDivElement>(null), runtime = useRef<{ mesh: THREE.Mesh; water: THREE.Mesh; camera: THREE.PerspectiveCamera; controls: OrbitControls; render: () => void; scale: number } | null>(null), errorRef = useRef(onError); errorRef.current = onError;
    useEffect(() => {
        if (!host.current) return;
        const node = host.current;
        let renderer: THREE.WebGLRenderer;
        try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' }); }
        catch { errorRef.current('当前设备无法打开 3D 预览，仍可使用俯视编辑和导出。'); return; }
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5)); node.append(renderer.domElement);
        const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1, .1, 50000), controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = false; controls.maxPolarAngle = Math.PI * .49;
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 })); scene.add(mesh);
        const water = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#367e95', transparent: true, opacity: .58, side: THREE.DoubleSide, depthWrite: false })); water.rotation.x = -Math.PI / 2; scene.add(water);
        scene.add(new THREE.HemisphereLight('#ffffff', '#565b5e', 2)); const sun = new THREE.DirectionalLight('#fff5df', 2.5); sun.position.set(-1, 2, 1); scene.add(sun);
        let frame = 0;
        const render = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; renderer.render(scene, camera); }); };
        const resize = () => { const width = node.clientWidth, height = node.clientHeight; if (!width || !height) return; renderer.setSize(width, height); camera.aspect = width / height; camera.updateProjectionMatrix(); render(); };
        const lost = (event: Event) => { event.preventDefault(); errorRef.current('3D 显示资源已释放，请重新打开 3D，或继续使用俯视编辑。'); };
        renderer.domElement.addEventListener('webglcontextlost', lost); controls.addEventListener('change', render);
        const observer = new ResizeObserver(resize); observer.observe(node); runtime.current = { mesh, water, camera, controls, render, scale: 0 }; resize();
        return () => { runtime.current = null; cancelAnimationFrame(frame); observer.disconnect(); controls.dispose(); mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); water.geometry.dispose(); (water.material as THREE.Material).dispose(); renderer.domElement.removeEventListener('webglcontextlost', lost); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); };
    }, []);
    useEffect(() => {
        const rt = runtime.current; if (!rt) return;
        const data = terrainMesh(terrainPreview(doc)), geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3)); geometry.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3)); geometry.setAttribute('color', new THREE.Uint8BufferAttribute(data.color, 4, true)); geometry.setIndex(new THREE.BufferAttribute(data.indices, 1)); geometry.computeBoundingSphere();
        rt.mesh.geometry.dispose(); rt.mesh.geometry = geometry;
        const s = doc.settings; rt.water.scale.set(s.worldSize, s.worldSize, 1); rt.water.position.y = s.water * s.heightScale; rt.water.visible = s.water > 0;
        if (rt.scale !== s.worldSize) { rt.scale = s.worldSize; rt.controls.target.set(0, s.heightScale * .25, 0); rt.camera.position.set(s.worldSize * .9, Math.max(s.worldSize * .8, s.heightScale * 1.5), s.worldSize * .9); rt.controls.minDistance = s.worldSize * .05; rt.controls.maxDistance = Math.max(s.worldSize, s.heightScale) * 8; rt.controls.update(); }
        rt.render();
    }, [doc]);
    return <div ref={host} className="te-viewport" aria-label="三维地形预览" />;
}

import * as THREE from 'three';
import { fixWebmDuration } from '@fix-webm-duration/fix';
import { loadHtmlImage } from '../imageExtract/imageExtractEngine';
import { evaluateCameraPose, evaluateLayerMotion } from './parallaxMotion';
import type { ParallaxBlendMode, ParallaxProjectState } from './parallaxTypes';

interface MeshEntry {
    mesh: THREE.Mesh;
    material: THREE.MeshBasicMaterial;
    texture: THREE.Texture;
    textureKey: string;
    border: THREE.LineSegments;
    borderMat: THREE.LineBasicMaterial;
}

export interface ProjectedLayerTag {
    id: string;
    index: number;
    name: string;
    x: number;
    y: number;
    visible: boolean;
}

function applyBlendMode(mat: THREE.MeshBasicMaterial, blend: ParallaxBlendMode): void {
    if (blend === 'add') {
        mat.blending = THREE.AdditiveBlending;
    } else if (blend === 'multiply') {
        mat.blending = THREE.MultiplyBlending;
    } else if (blend === 'screen') {
        mat.blending = THREE.CustomBlending;
        mat.blendEquation = THREE.AddEquation;
        mat.blendSrc = THREE.OneMinusDstColorFactor;
        mat.blendDst = THREE.OneFactor;
    } else {
        mat.blending = THREE.NormalBlending;
    }
}

/** 轻量离线烘焙贴图（当图层含模糊或景深模糊时通过 2D Canvas 预模糊，结果按 key 缓存） */
async function buildLayerTexture(url: string, blurPx: number): Promise<THREE.Texture> {
    const img = await loadHtmlImage(url);
    const w = img.naturalWidth || img.width || 1;
    const h = img.naturalHeight || img.height || 1;
    if (blurPx <= 0.3) {
        const tex = new THREE.Texture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        return tex;
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
        ctx.filter = `blur(${Math.min(24, blurPx).toFixed(1)}px)`;
        ctx.drawImage(img, 0, 0, w, h);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
}

export class ParallaxThreeStage {
    private renderer: THREE.WebGLRenderer;
    private scene: THREE.Scene;
    private camera: THREE.PerspectiveCamera;
    private meshes = new Map<string, MeshEntry>();
    private state: ParallaxProjectState;
    private pointer = { x: 0, y: 0 };
    private orbitOffset = { yaw: 0, pitch: 0, zoom: 1 };
    private selectedId: string | null = null;
    private viewportSize = { width: 1, height: 1 };
    private syncSeq = 0;
    private disposed = false;

    constructor(canvas: HTMLCanvasElement, initialState: ParallaxProjectState) {
        this.state = initialState;
        this.renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: true,
            alpha: true,
            preserveDrawingBuffer: true,
        });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
    }

    public setPointer(nx: number, ny: number): void {
        this.pointer.x = Math.max(-1, Math.min(1, nx));
        this.pointer.y = Math.max(-1, Math.min(1, ny));
    }

    public setOrbitOffset(yaw: number, pitch: number, zoom: number): void {
        this.orbitOffset = {
            yaw,
            pitch: Math.max(-1.1, Math.min(1.1, pitch)),
            zoom: Math.max(0.4, Math.min(2.5, zoom)),
        };
    }

    public setSelectedId(id: string | null): void {
        this.selectedId = id;
    }

    public resize(width: number, height: number): void {
        if (this.disposed) return;
        const w = Math.max(2, Math.round(width));
        const h = Math.max(2, Math.round(height));
        this.viewportSize = { width: w, height: h };
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
    }

    public async syncState(next: ParallaxProjectState): Promise<void> {
        this.state = next;
        if (this.disposed) return;
        const seq = ++this.syncSeq;

        const keepIds = new Set(next.layers.map((l) => l.id));
        for (const [id, entry] of this.meshes.entries()) {
            if (!keepIds.has(id)) {
                this.scene.remove(entry.mesh);
                entry.mesh.geometry.dispose();
                entry.material.dispose();
                entry.texture.dispose();
                entry.border.geometry.dispose();
                entry.borderMat.dispose();
                this.meshes.delete(id);
            }
        }

        const posterAspect = next.width / Math.max(1, next.height);
        for (const layer of next.layers) {
            if (this.disposed || seq !== this.syncSeq) return;
            const dofBlur = next.camera.dofAperture * Math.abs(layer.depth - next.camera.focusDepth) * 18;
            const totalBlur = Math.round((layer.blur + dofBlur) * 2) / 2;
            const textureKey = `${layer.url}::${totalBlur}`;
            const existing = this.meshes.get(layer.id);

            if (!existing) {
                const texture = await buildLayerTexture(layer.url, totalBlur);
                if (this.disposed || seq !== this.syncSeq) {
                    texture.dispose();
                    return;
                }
                // 防并发竞态：若等待期间已有同 id 网格先注册，先彻底移除旧网格再挂新网格
                const dup = this.meshes.get(layer.id);
                if (dup) {
                    this.scene.remove(dup.mesh);
                    dup.mesh.geometry.dispose();
                    dup.material.dispose();
                    dup.texture.dispose();
                    dup.border.geometry.dispose();
                    dup.borderMat.dispose();
                    this.meshes.delete(layer.id);
                }
                const geo = new THREE.PlaneGeometry(posterAspect, 1);
                const mat = new THREE.MeshBasicMaterial({
                    map: texture,
                    transparent: true,
                    depthWrite: false,
                    side: THREE.DoubleSide,
                });
                applyBlendMode(mat, layer.blend);
                const mesh = new THREE.Mesh(geo, mat);
                const edgesGeo = new THREE.EdgesGeometry(geo);
                const borderMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, depthTest: false });
                const border = new THREE.LineSegments(edgesGeo, borderMat);
                border.renderOrder = 200;
                mesh.add(border);
                this.scene.add(mesh);
                this.meshes.set(layer.id, { mesh, material: mat, texture, textureKey, border, borderMat });
            } else {
                applyBlendMode(existing.material, layer.blend);
                if (existing.textureKey !== textureKey) {
                    const newTex = await buildLayerTexture(layer.url, totalBlur);
                    if (this.disposed || seq !== this.syncSeq) {
                        newTex.dispose();
                        return;
                    }
                    existing.texture.dispose();
                    existing.texture = newTex;
                    existing.material.map = newTex;
                    existing.material.needsUpdate = true;
                    existing.textureKey = textureKey;
                }
            }
        }
    }

    public renderAt(t: number): ProjectedLayerTag[] {
        if (this.disposed) return [];
        const { camera: camCfg, layers, duration, viewMode, width, height } = this.state;
        const posterAspect = width / Math.max(1, height);

        const pose = evaluateCameraPose(camCfg, t, duration, viewMode, this.pointer, this.orbitOffset);
        this.camera.fov = pose.fov;
        this.camera.position.set(pose.posX, pose.posY, pose.posZ);
        this.camera.lookAt(pose.lookX, pose.lookY, pose.lookZ);
        this.camera.updateProjectionMatrix();
        this.camera.updateMatrixWorld();

        if (viewMode === 'framed') {
            this.renderer.setClearColor(0x000000, 0);
        } else {
            this.renderer.setClearColor(new THREE.Color(camCfg.cardBgColor || '#0e0f13'), 1);
        }

        const spacingScale = camCfg.spacing * 0.6 * (viewMode === 'exploded' ? 2.4 : 1);
        const sortedBackToFront = [...layers].sort((a, b) => b.depth - a.depth);
        const frontToBackOrder = [...layers].sort((a, b) => a.depth - b.depth);
        const indexMap = new Map(frontToBackOrder.map((l, idx) => [l.id, idx + 1]));
        const tags: ProjectedLayerTag[] = [];

        sortedBackToFront.forEach((layer, orderIndex) => {
            const entry = this.meshes.get(layer.id);
            if (!entry) return;
            entry.mesh.visible = layer.visible;
            if (!layer.visible) return;

            const anim = evaluateLayerMotion(layer, t, duration);
            const z = -layer.depth * spacingScale + anim.dz;
            const k = viewMode === 'exploded' ? 1 : Math.max(0.25, (pose.baseDist - z) / pose.baseDist);

            const finalScale = layer.scale * anim.scaleMul * k;
            entry.mesh.scale.set(finalScale, finalScale, 1);
            entry.mesh.position.set(
                (layer.x * posterAspect + anim.dx * posterAspect) * k,
                (-layer.y + anim.dy) * k,
                z,
            );
            entry.mesh.rotation.set(
                anim.rotX,
                0,
                (-layer.rotation * Math.PI) / 180 + anim.rotZ,
            );
            entry.mesh.renderOrder = orderIndex;
            entry.material.opacity = Math.max(0, Math.min(1, layer.opacity * anim.opacityMul));

            // 边框显示逻辑：Exploded 视图全部显示锐利白色细线框（选中高亮），Front 视图选中前景层时显示选中框
            const isSel = this.selectedId === layer.id;
            if (viewMode === 'exploded') {
                entry.border.visible = true;
                entry.border.renderOrder = 200 + orderIndex;
                entry.borderMat.opacity = isSel ? 0.95 : 0.32;
            } else {
                entry.border.visible = isSel && layer.depth < 0.99;
                entry.border.renderOrder = 200 + orderIndex;
                entry.borderMat.opacity = 0.78;
            }

            if (viewMode === 'exploded') {
                entry.mesh.updateMatrixWorld();
                const topAnchor = new THREE.Vector3(-posterAspect * 0.48, 0.52, 0).applyMatrix4(entry.mesh.matrixWorld);
                topAnchor.project(this.camera);
                const sx = (topAnchor.x * 0.5 + 0.5) * this.viewportSize.width;
                const sy = (-topAnchor.y * 0.5 + 0.5) * this.viewportSize.height;
                tags.push({
                    id: layer.id,
                    index: indexMap.get(layer.id) || 1,
                    name: layer.name,
                    x: sx,
                    y: sy,
                    visible: topAnchor.z < 1 && sx > -40 && sx < this.viewportSize.width + 40 && sy > -20 && sy < this.viewportSize.height + 20,
                });
            }
        });

        this.renderer.render(this.scene, this.camera);
        return tags;
    }

    public captureFrameBlob(t: number, format: 'png' | 'jpg' = 'png'): Promise<Blob> {
        this.renderAt(t);
        const canvas = this.renderer.domElement;
        return new Promise((resolve, reject) => {
            canvas.toBlob(
                (blob) => (blob ? resolve(blob) : reject(new Error('静帧导出失败'))),
                format === 'jpg' ? 'image/jpeg' : 'image/png',
                0.94,
            );
        });
    }

    public dispose(): void {
        this.disposed = true;
        for (const entry of this.meshes.values()) {
            this.scene.remove(entry.mesh);
            entry.mesh.geometry.dispose();
            entry.material.dispose();
            entry.texture.dispose();
            entry.border.geometry.dispose();
            entry.borderMat.dispose();
        }
        this.meshes.clear();
        this.renderer.dispose();
    }
}

/**
 * 使用离屏 Three.js 舞台 + MediaRecorder 录制确定性 2.5D 循环视频：
 * 优先使用 H.264 MP4 封装，若环境不支持再自动回退 WebM 并修复时长。
 */
export async function exportParallaxVideo(options: {
    project: ParallaxProjectState;
    shortEdge?: number;
    fps?: number;
    loops?: number;
    cardMode?: boolean;
    onProgress?: (p: number) => void;
}): Promise<{ blob: Blob; ext: 'mp4' | 'webm' }> {
    const shortEdge = options.shortEdge ?? 720;
    const fps = options.fps ?? 30;
    const loops = options.loops ?? 1;
    const { width, height, duration } = options.project;
    const scale = shortEdge / Math.min(width, height);
    const outW = Math.max(64, Math.round((width * scale) / 2) * 2);
    const outH = Math.max(64, Math.round((height * scale) / 2) * 2);

    const offscreen = document.createElement('canvas');
    offscreen.width = outW;
    offscreen.height = outH;
    const stage = new ParallaxThreeStage(offscreen, {
        ...options.project,
        viewMode: options.cardMode ? 'card' : 'framed',
    });
    stage.resize(outW, outH);
    await stage.syncState({
        ...options.project,
        viewMode: options.cardMode ? 'card' : 'framed',
    });

    const mimeCandidates = [
        'video/mp4;codecs=avc1.42E01E',
        'video/mp4;codecs=avc1',
        'video/mp4',
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
    ];
    const mimeType = mimeCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) || 'video/webm';
    const isMp4 = mimeType.startsWith('video/mp4');
    const stream = offscreen.captureStream(fps);
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_500_000 });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const totalSec = duration * loops;
    const totalFrames = Math.max(1, Math.round(totalSec * fps));
    const frameIntervalMs = 1000 / fps;

    try {
        const stopped = new Promise<Blob>((resolve, reject) => {
            recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
            recorder.onerror = () => reject(new Error('视频录制失败'));
        });
        recorder.start(200);
        for (let frame = 0; frame < totalFrames; frame++) {
            const t = (frame / fps) % duration;
            stage.renderAt(t);
            options.onProgress?.(Math.min(95, Math.round((frame / totalFrames) * 95)));
            await new Promise((r) => window.setTimeout(r, frameIntervalMs));
        }
        recorder.stop();
        const rawBlob = await stopped;
        options.onProgress?.(98);
        if (isMp4) {
            options.onProgress?.(100);
            return { blob: rawBlob, ext: 'mp4' };
        }
        try {
            const fixed = await fixWebmDuration(rawBlob, Math.round(totalSec * 1000));
            options.onProgress?.(100);
            return { blob: fixed, ext: 'webm' };
        } catch {
            options.onProgress?.(100);
            return { blob: rawBlob, ext: 'webm' };
        }
    } finally {
        stream.getTracks().forEach((tr) => tr.stop());
        stage.dispose();
    }
}

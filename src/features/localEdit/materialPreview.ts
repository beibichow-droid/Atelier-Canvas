import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { normalizeMaterial, type MaterialParams } from './localEdit';

let areaLightsReady = false;

function canvas2d(width: number, height: number, settings?: CanvasRenderingContext2DSettings) {
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d', settings);
    if (!ctx) throw new Error('无法创建材质预览');
    return { canvas, ctx };
}

/** One renderer per visible editor (or submission); disposed with its owner. No animation loop. */
export function createMaterialRenderer(size = 384) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(size, size); renderer.setPixelRatio(1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#242426');
    // Direct softboxes avoid the PMREM GGX shader's Windows X4122 precision warning.
    // Keep the same physical material for both preview and exported reference cards.
    if (!areaLightsReady) { RectAreaLightUniformsLib.init(); areaLightsReady = true; }
    for (const [x, y, z, width, height, intensity] of [[-3, 3, 4, 3, 4, 5], [3, 1, 2, 2, 4, 3], [0, -3, 1, 3, 2, 1.5]]) {
        const softbox = new THREE.RectAreaLight('#ffffff', intensity, width, height);
        softbox.position.set(x, y, z); softbox.lookAt(0, 0, 0); scene.add(softbox);
    }
    const camera = new THREE.PerspectiveCamera(35, 1, .1, 20); camera.position.set(0, .1, 3.6);
    const material = new THREE.MeshPhysicalMaterial();
    const geometry = new THREE.SphereGeometry(1, 64, 48), sphere = new THREE.Mesh(geometry, material);
    sphere.rotation.y = -.4; scene.add(sphere);
    const light = new THREE.DirectionalLight('#ffffff', 3); light.position.set(-3, 4, 5); scene.add(light);
    scene.add(new THREE.HemisphereLight('#ffffff', '#555560', 1));
    const tile = canvas2d(512, 512), relief = canvas2d(512, 512, { willReadFrequently: true });
    const map = new THREE.CanvasTexture(tile.canvas); map.colorSpace = THREE.SRGBColorSpace;
    const bump = new THREE.CanvasTexture(relief.canvas);
    material.map = map; material.bumpMap = bump;
    return {
        render(params: MaterialParams, texture?: HTMLCanvasElement): HTMLCanvasElement {
            const p = normalizeMaterial(params), { ctx } = tile;
            ctx.fillStyle = p.color; ctx.fillRect(0, 0, 512, 512);
            if (texture) {
                const scale = 256 * p.textureScale / 100, height = scale * texture.height / texture.width;
                // Draw a resized tile once; CanvasPattern bounds work even for extreme aspect ratios.
                const stamp = canvas2d(Math.max(1, Math.round(scale)), Math.max(1, Math.min(4096, Math.round(height))));
                stamp.ctx.drawImage(texture, 0, 0, stamp.canvas.width, stamp.canvas.height);
                ctx.fillStyle = ctx.createPattern(stamp.canvas, 'repeat')!; ctx.fillRect(0, 0, 512, 512);
                ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = p.color; ctx.fillRect(0, 0, 512, 512); ctx.globalCompositeOperation = 'source-over';
            }
            // Deterministic wear: the exported card and editor preview use the same surface.
            let seed = 42;
            const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
            ctx.fillStyle = '#302a2180';
            for (let i = 0; i < p.dirtiness * 5; i++) {
                ctx.globalAlpha = .12 + random() * .25; ctx.beginPath(); ctx.arc(random() * 512, random() * 512, 1 + random() * 10, 0, Math.PI * 2); ctx.fill();
            }
            ctx.globalAlpha = 1; ctx.strokeStyle = '#ffffff70'; ctx.lineWidth = .7;
            for (let i = 0; i < p.scratches * 2; i++) { const x = random() * 512, y = random() * 512; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 3 + random() * 35, y + random() * 5); ctx.stroke(); }
            relief.ctx.drawImage(tile.canvas, 0, 0);
            const pixels = relief.ctx.getImageData(0, 0, 512, 512);
            for (let i = 0; i < pixels.data.length; i += 4) {
                const v = (pixels.data[i] + pixels.data[i + 1] + pixels.data[i + 2]) / 3 + (random() - .5) * 30;
                pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = v;
            }
            relief.ctx.putImageData(pixels, 0, 0);
            map.needsUpdate = true; bump.needsUpdate = true;
            material.roughness = Math.max(.03, p.roughness / 100); material.metalness = p.metalness / 100;
            material.specularIntensity = p.specularIntensity / 100; material.bumpScale = p.bumpStrength / 100 * .08;
            material.sheen = p.sheen / 100; material.sheenColor.set(p.color); material.sheenRoughness = .5;
            renderer.render(scene, camera);
            const card = canvas2d(size * 2, size);
            card.ctx.drawImage(tile.canvas, 0, 0, size, size); card.ctx.drawImage(renderer.domElement, size, 0);
            return card.canvas;
        },
        dispose() { map.dispose(); bump.dispose(); material.dispose(); geometry.dispose(); renderer.dispose(); renderer.forceContextLoss(); },
    };
}

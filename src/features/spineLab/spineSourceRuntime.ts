import { AtlasAttachmentLoader, GLTexture, ManagedWebGLRenderingContext, MeshAttachment, Physics, RegionAttachment, SceneRenderer, Skeleton, SkeletonBinary, SkeletonJson, TextureAtlas } from '@esotericsoftware/spine-webgl';
import { blobToDataURL } from '../../hooks/useGeneration/helpers';
import { matteOriginalBlob, storeMatteMedia } from '../imageMatte/imageMatteRuntime';
import { localImageBlob } from '../localEdit/localEditRuntime';
import { SPINE_MAX_PIXELS, readSpineProject, type SpineClip, type SpineProject, type SpineSource, type SpineSourceBone } from './spineLab';
import { spineAtlasImage, spineFilePath, spineSkeletonFile } from './spineLabImport';
import { applySpineSourcePose } from './spineSourcePose';

export function readSpineSourceData(source: Pick<SpineSource, 'atlasText' | 'skeletonData' | 'binary'>) {
    const atlas = new TextureAtlas(source.atlasText), loader = new AtlasAttachmentLoader(atlas);
    try {
        const data = source.binary
            ? new SkeletonBinary(loader).readSkeletonData(Uint8Array.from(atob(source.skeletonData), c => c.charCodeAt(0)))
            : new SkeletonJson(loader).readSkeletonData(JSON.parse(source.skeletonData));
        if (!/^4\.2(?:\.|$)/.test(data.version || '')) throw new Error(`目前支持 Spine 4.2，此文件为 ${data.version || '未知版本'}。`);
        if (!data.bones.length || data.bones.length > 10000 || data.animations.length > 200 || data.animations.some(a => !Number.isFinite(a.duration) || a.duration > 3600)) throw new Error('Spine 骨骼或动作数量、时长超出限制。');
        return { atlas, data };
    } catch (error) { atlas.dispose(); throw new Error(`Spine 数据读取失败（支持 4.2）：${error instanceof Error ? error.message : String(error)}`); }
}

export async function importSpineSource(files: File[], signal: AbortSignal): Promise<SpineProject> {
    if (files.length > 256 || files.reduce((sum, f) => sum + f.size, 0) > 100 * 1024 * 1024) throw new Error('请导入 100 MB 以内的单个角色文件夹。');
    const skeletons = files.filter(spineSkeletonFile);
    if (skeletons.length !== 1) throw new Error(skeletons.length ? '发现多个骨骼文件，请拖入单个角色的文件夹。' : '缺少 .skel、.skel.bytes 或 Spine JSON 骨骼文件。');
    const skeleton = skeletons[0], base = spineFilePath(skeleton).replace(/\.(skel(\.bytes)?|json)$/i, ''), atlases = files.filter(f => /\.atlas(\.txt)?$/i.test(f.name));
    const matching = atlases.filter(f => spineFilePath(f).replace(/\.atlas(\.txt)?$/i, '').toLowerCase() === base.toLowerCase());
    const atlasFile = matching.length === 1 ? matching[0] : atlases.length === 1 ? atlases[0] : undefined;
    if (!atlasFile) throw new Error('缺少对应的 .atlas / .atlas.txt 图集，或存在多个无法配对的图集。');
    if (!skeleton.size || skeleton.size > 8 * 1024 * 1024 || atlasFile.size > 2 * 1024 * 1024) throw new Error('骨骼文件限 8 MB，图集文本限 2 MB。');
    signal.throwIfAborted();
    const binary = /\.skel(\.bytes)?$/i.test(skeleton.name), skeletonData = binary ? (await blobToDataURL(skeleton)).split(',')[1] : await skeleton.text(), atlasText = await atlasFile.text();
    signal.throwIfAborted();
    const { atlas, data } = readSpineSourceData({ binary, skeletonData, atlasText });
    try {
        if (!atlas.pages.length || atlas.pages.length > 16) throw new Error('图集页数必须在 1–16 张之间。');
        const pages: SpineSource['pages'] = []; let pixels = 0;
        // Validate every image before saving or replacing the current project.
        const images = [];
        for (const page of atlas.pages) {
            signal.throwIfAborted(); const file = spineAtlasImage(files, spineFilePath(atlasFile), page.name);
            if (!file.size || file.size > 36 * 1024 * 1024) throw new Error(`图集图片超过 36 MB：${page.name}`);
            const bitmap = await createImageBitmap(file, { premultiplyAlpha: 'none' });
            try {
                pixels += bitmap.width * bitmap.height;
                if (bitmap.width > 4092 || bitmap.height > 4092 || pixels > SPINE_MAX_PIXELS || page.width && page.width !== bitmap.width || page.height && page.height !== bitmap.height) throw new Error(`图集图片尺寸不符或超过限制：${page.name}`);
                images.push({ name: page.name, file, width: bitmap.width, height: bitmap.height });
            } finally { bitmap.close(); }
        }
        const rig = new Skeleton(data); rig.setToSetupPose(); rig.updateWorldTransform(Physics.reset);
        const rect = rig.getBoundsRect();
        const bounds = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
        if (![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) || bounds.width <= 0 || bounds.height <= 0) Object.assign(bounds, { x: data.x, y: data.y, width: Math.max(32, data.width), height: Math.max(32, data.height) });
        const scale = Math.min(1, 4096 / (Math.max(bounds.width, bounds.height) * 1.2));
        for (const image of images) {
            signal.throwIfAborted(); pages.push({ name: image.name, media: await storeMatteMedia(image.file, image.name, crypto.randomUUID(), image.width, image.height) });
        }
        signal.throwIfAborted();
        return readSpineProject({ name: skeleton.name.replace(/\.(skel(\.bytes)?|json)$/i, ''), width: Math.max(32, Math.ceil(bounds.width * 1.2 * scale)), height: Math.max(32, Math.ceil(bounds.height * 1.2 * scale)), parts: [],
            clips: data.animations.map((a, i) => ({ id: `source-${i}`, name: a.name, duration: Math.max(.001, a.duration), loop: true, enabled: true, tracks: {} })),
            source: { skeletonName: skeleton.name, skeletonData, binary, atlasName: atlasFile.name, atlasText, pages, version: data.version, boneCount: data.bones.length, slotCount: data.slots.length, bounds } });
    } finally { atlas.dispose(); }
}

/** One renderer per mounted stage/export; no animation loop survives the workspace. */
export async function createSpineSourceRenderer(canvas: HTMLCanvasElement, source: SpineSource, signal: AbortSignal) {
    const { atlas, data } = readSpineSourceData(source), bitmaps: ImageBitmap[] = [];
    let context: ManagedWebGLRenderingContext | undefined, renderer: SceneRenderer | undefined;
    const dispose = () => { atlas.dispose(); renderer?.dispose(); context?.dispose(); bitmaps.forEach(b => b.close()); if (!canvas.isConnected) context?.gl.getExtension('WEBGL_lose_context')?.loseContext(); };
    try {
        for (const page of atlas.pages) {
            signal.throwIfAborted(); const image = source.pages.find(p => p.name === page.name);
            if (!image) throw new Error(`缺少图集图片：${page.name}`);
            const bitmap = await createImageBitmap(await matteOriginalBlob(image.media), { premultiplyAlpha: 'none' }); bitmaps.push(bitmap);
        }
        signal.throwIfAborted();
        context = new ManagedWebGLRenderingContext(canvas, { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
        atlas.pages.forEach((page, i) => page.setTexture(new GLTexture(context!, bitmaps[i])));
        renderer = new SceneRenderer(canvas, context); const rig = new Skeleton(data);
        const draw = (name: string | undefined, time: number, bones: boolean, zoom: number, tracks?: SpineClip['tracks']) => {
            applySpineSourcePose(rig, name, time, tracks);
            const gl = context!.gl, r = renderer!, b = source.bounds, aspect = canvas.width / canvas.height;
            const height = Math.max(b.height * 1.2, b.width * 1.2 / aspect) / zoom;
            r.camera.position.set(b.x + b.width / 2, b.y + b.height / 2, 0); r.camera.setViewport(height * aspect, height); r.camera.update();
            gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
            r.begin(); r.drawSkeleton(rig, atlas.pages[0].pma);
            if (bones) { r.skeletonDebugRenderer.drawRegionAttachments = false; r.skeletonDebugRenderer.drawMeshHull = false; r.skeletonDebugRenderer.drawMeshTriangles = false; r.skeletonDebugRenderer.drawPaths = false; r.skeletonDebugRenderer.drawClipping = false; r.drawSkeletonDebug(rig, atlas.pages[0].pma); }
            r.end();
        };
        const bones: SpineSourceBone[] = data.bones.map(bone => ({ id: `source-bone-${bone.index}`, name: bone.name, parent: bone.parent ? `source-bone-${bone.parent.index}` : null }));
        const worldPoint = (clientX: number, clientY: number) => {
            const box = canvas.getBoundingClientRect(), c = renderer!.camera;
            return { x: c.position.x + ((clientX - box.left) / box.width - .5) * c.viewportWidth, y: c.position.y + (.5 - (clientY - box.top) / box.height) * c.viewportHeight };
        };
        const handles = () => {
            const c = renderer!.camera, box = canvas.getBoundingClientRect();
            return rig.bones.map(bone => ({ id: `source-bone-${bone.data.index}`, x: (.5 + (bone.worldX - c.position.x) / c.viewportWidth) * box.width, y: (.5 - (bone.worldY - c.position.y) / c.viewportHeight) * box.height }));
        };
        const parentMatrix = (id: string) => {
            const parent = rig.bones[Number(id.replace(/^source-bone-/, ''))]?.parent;
            return parent ? { a: parent.a, b: parent.b, c: parent.c, d: parent.d } : { a: rig.scaleX, b: 0, c: 0, d: rig.scaleY };
        };
        const hit = (clientX: number, clientY: number) => {
            const p = worldPoint(clientX, clientY);
            for (const slot of [...rig.drawOrder].reverse()) {
                const attachment = slot.getAttachment(); if (slot.color.a <= 0) continue;
                const vertices: number[] = [], triangles = attachment instanceof MeshAttachment ? attachment.triangles : [0, 1, 2, 2, 3, 0];
                if (attachment instanceof RegionAttachment) attachment.computeWorldVertices(slot, vertices, 0, 2);
                else if (attachment instanceof MeshAttachment) attachment.computeWorldVertices(slot, 0, attachment.worldVerticesLength, vertices, 0, 2);
                else continue;
                for (let i = 0; i < triangles.length; i += 3) {
                    const a = triangles[i] * 2, b = triangles[i + 1] * 2, c = triangles[i + 2] * 2;
                    const cross = (u: number, v: number) => (vertices[v] - vertices[u]) * (p.y - vertices[u + 1]) - (vertices[v + 1] - vertices[u + 1]) * (p.x - vertices[u]);
                    const signs = [cross(a, b), cross(b, c), cross(c, a)];
                    if (Math.abs((vertices[b] - vertices[a]) * (vertices[c + 1] - vertices[a + 1]) - (vertices[b + 1] - vertices[a + 1]) * (vertices[c] - vertices[a])) > 1e-8 && (signs.every(v => v >= 0) || signs.every(v => v <= 0))) return `source-bone-${slot.bone.data.index}`;
                }
            }
            return '';
        };
        return { draw, dispose, bones, worldPoint, handles, parentMatrix, hit };
    } catch (error) { dispose(); throw error; }
}

export async function renderSpineSourcePose(project: SpineProject, clip: SpineClip | undefined, time: number, signal: AbortSignal) {
    const canvas = document.createElement('canvas'); canvas.width = project.width; canvas.height = project.height;
    const renderer = await createSpineSourceRenderer(canvas, project.source!, signal);
    try { signal.throwIfAborted(); renderer.draw(clip?.name, time, false, 1, clip?.tracks); const blob = await localImageBlob(canvas); signal.throwIfAborted(); return blob; }
    finally { renderer.dispose(); canvas.width = canvas.height = 1; }
}

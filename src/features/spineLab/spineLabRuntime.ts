import calfPartsUrl from './assets/calf-parts.png';
import { matteOriginalBlob, storeMatteMedia } from '../imageMatte/imageMatteRuntime';
import type { MatteMedia } from '../imageMatte/imageMatte';
import { localImageBlob } from '../localEdit/localEditRuntime';
import { readBoundedZipBlob } from '../layerComposer/layerComposerRuntime';
import { SPINE_MAX_PARTS, SPINE_MAX_PIXELS, inferSpineRole, readSpineProject, spineAtlasLayout, spineAtlasText, spineJson, spineWorlds, type SpineProject, type SpinePart, type SpineClip, type SpineRole } from './spineLab';
import { spineSkeletonFile } from './spineLabImport';

const check = (signal: AbortSignal) => signal.throwIfAborted();
const canvas = (width: number, height: number) => { const c = document.createElement('canvas'); c.width = width; c.height = height; return c; };
export async function importSpineFiles(files: File[], project: SpineProject, signal: AbortSignal): Promise<SpineProject> {
    check(signal);
    if (files.length === 1 && /\.zip$/i.test(files[0].name)) return importSpineArchive(files[0], signal);
    if (files.some(file => spineSkeletonFile(file) || /\.atlas(\.txt)?$/i.test(file.name))) return (await import('./spineSourceRuntime')).importSpineSource(files, signal);
    return importSpineParts(files.filter(file => /\.(png|webp|jpe?g)$/i.test(file.name)), project, signal);
}
export async function importSpineParts(files: File[], project: SpineProject, signal: AbortSignal): Promise<SpineProject> {
    if (project.source) throw new Error('当前为原始 Spine 动画，请先关闭当前工程，再导入分层部件。');
    if (!files.length || project.parts.length + files.length > SPINE_MAX_PARTS) throw new Error('最多支持 48 个分层部件。');
    const parts: SpinePart[] = []; let pixels = project.parts.reduce((sum, p) => sum + p.media.width * p.media.height, 0);
    for (const file of files) {
        check(signal);
        if (!/\.(png|webp|jpe?g)$/i.test(file.name) || !file.size || file.size > 36 * 1024 * 1024) throw new Error('请选择 36 MB 以内的 PNG、WebP 或 JPG 部件。');
        const bitmap = await createImageBitmap(file);
        try {
            if (bitmap.width > 4092 || bitmap.height > 4092 || bitmap.width * bitmap.height > SPINE_MAX_PIXELS) throw new Error('单个部件最长边不超过 4092 像素。');
            const source = canvas(bitmap.width, bitmap.height), ctx = source.getContext('2d', { willReadFrequently: true })!;
            ctx.drawImage(bitmap, 0, 0);
            const rgba = ctx.getImageData(0, 0, source.width, source.height).data;
            let left = source.width, top = source.height, right = -1, bottom = -1;
            for (let y = 0; y < source.height; y++) for (let x = 0; x < source.width; x++) if (rgba[(y * source.width + x) * 4 + 3]) { left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y); }
            if (right < 0) throw new Error(`“${file.name}”是全透明图片，未替换当前工程。`);
            const width = right - left + 1, height = bottom - top + 1;
            pixels += width * height; if (pixels > SPINE_MAX_PIXELS) throw new Error('部件总量超过 1677 万像素，请缩小后重试。');
            const trimmed = canvas(width, height); trimmed.getContext('2d')!.drawImage(source, left, top, width, height, 0, 0, width, height);
            const id = crypto.randomUUID(), name = file.name.replace(/\.[^.]+$/, ''), role = inferSpineRole(name);
            const pivotX = width / 2, pivotY = /^(arm|forearm|thigh|shin)/.test(role) ? Math.min(height / 2, Math.max(2, width * .4)) : height / 2;
            const media = await storeMatteMedia(await localImageBlob(trimmed), `${name}.png`, id, width, height); check(signal);
            parts.push({ id, name, role, parent: null, media, x: (project.width - source.width) / 2 + left + pivotX, y: (project.height - source.height) / 2 + top + pivotY,
                pivotX, pivotY, angle: 0, scale: 1, order: project.parts.length + parts.length, visible: true });
        } finally { bitmap.close(); }
    }
    return { ...project, parts: [...project.parts, ...parts] };
}
export async function renderSpinePose(project: SpineProject, clip: SpineClip | undefined, time: number, signal: AbortSignal): Promise<Blob> {
    if (project.source) return (await import('./spineSourceRuntime')).renderSpineSourcePose(project, clip, time, signal);
    const output = canvas(project.width, project.height), ctx = output.getContext('2d')!, worlds = spineWorlds(project.parts, clip, time);
    ctx.imageSmoothingEnabled = false;
    for (const part of [...project.parts].sort((a, b) => a.order - b.order)) {
        check(signal); if (!part.visible) continue;
        const bitmap = await createImageBitmap(await matteOriginalBlob(part.media));
        try { check(signal); const w = worlds.get(part.id)!;
            ctx.save(); ctx.translate(w.x, w.y); ctx.rotate(w.angle * Math.PI / 180); ctx.scale(w.scale, w.scale); ctx.drawImage(bitmap, -part.pivotX, -part.pivotY, part.media.width, part.media.height); ctx.restore();
        } finally { bitmap.close(); }
    }
    check(signal); return localImageBlob(output);
}
export async function spineArchive(project: SpineProject, signal: AbortSignal, progress: (value: number) => void) {
    if (project.source) {
        const { default: Zip } = await import('jszip'), zip = new Zip(), s = project.source;
        zip.file(s.skeletonName, s.binary ? Uint8Array.from(atob(s.skeletonData), c => c.charCodeAt(0)) : s.skeletonData);
        zip.file(s.atlasName, s.atlasText);
        for (let i = 0; i < s.pages.length; i++) { check(signal); zip.file(s.pages[i].name, await (await matteOriginalBlob(s.pages[i].media)).arrayBuffer()); progress((i + 1) / s.pages.length * 90); }
        zip.file('project.json', JSON.stringify({ format: 'atelier-spine-source', version: 1, project: { name: project.name, width: project.width, height: project.height, clips: project.clips } }));
        zip.file('README.txt', 'Atelier · Spine 导入工程\n原始骨骼、图集和图片完整保留。\n骨骼位置与旋转的调整关键帧保存在 project.json，在 Atelier 中导入整个 ZIP 可继续编辑。\nPNG 导出与历史预览包含当前调整。原始 .skel / .json 未写回调整，外部 Spine 播放器直接读取原文件时显示原始动作。\n');
        const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' }, () => check(signal)); check(signal); progress(100); return blob;
    }
    const json = spineJson(project), layout = spineAtlasLayout(project.parts), atlas = canvas(layout.width, layout.height), ctx = atlas.getContext('2d')!;
    const { default: Zip } = await import('jszip'), zip = new Zip();
    const sourceParts = [];
    for (let i = 0; i < project.parts.length; i++) {
        check(signal); const part = project.parts[i], bitmap = await createImageBitmap(await matteOriginalBlob(part.media));
        try {
            check(signal); const region = layout.regions.find(r => r.id === part.id)!, image = canvas(part.media.width, part.media.height);
            image.getContext('2d')!.drawImage(bitmap, 0, 0, image.width, image.height);
            const png = await localImageBlob(image), file = `images/${region.name}.png`;
            zip.file(file, await png.arrayBuffer()); ctx.drawImage(image, region.x, region.y);
            const { media: _media, ...rest } = part; sourceParts.push({ ...rest, file });
            progress((i + 1) / project.parts.length * 85);
        } finally { bitmap.close(); }
        await new Promise(resolve => setTimeout(resolve, 0));
    }
    zip.file('character.png', await (await localImageBlob(atlas)).arrayBuffer());
    zip.file('character.atlas', spineAtlasText(layout)); zip.file('character.json', JSON.stringify(json, null, 2));
    zip.file('project.json', JSON.stringify({ format: 'atelier-spine-lab', version: 1, project: { ...project, parts: sourceParts } }, null, 2));
    zip.file('README.txt', 'Atelier · Spine 动画实验室\ncharacter.json / character.atlas / character.png 是 Spine 4.2 区域附件数据。\nimages/ 保留每个部件 PNG，供 Spine 编辑器导入 JSON 时解析附件。\n在 Atelier 中导入整个 ZIP 可继续编辑全部部件、关节和动作（包括未勾选导出的动作）。\n预览与导出共用线性关键帧，单位为像素、角度、秒；导出时转换为 Y 向上坐标。\n这是分层区域骨骼动画，不含网格变形、IK 或 Spine 二进制 .spine 工程。\n');
    const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' }, () => check(signal));
    check(signal); progress(100); return blob;
}
export async function importSpineArchive(file: File, signal: AbortSignal): Promise<SpineProject> {
    if (!file.size || file.size > 100 * 1024 * 1024) throw new Error('请选择 100 MB 以内的 Atelier Spine 工程 ZIP。');
    check(signal); const { default: Zip } = await import('jszip'), zip = await Zip.loadAsync(await file.arrayBuffer()); check(signal);
    const entry = zip.file('project.json'); if (!entry) throw new Error('工程包缺少 project.json。');
    const valid = () => !signal.aborted;
    const manifest = JSON.parse(await (await readBoundedZipBlob(entry, 4 * 1024 * 1024, valid)).text());
    if (manifest.format === 'atelier-spine-source' && manifest.version === 1) {
        const entries = Object.values(zip.files).filter(file => !file.dir && file.name !== 'project.json');
        if (entries.length > 256) throw new Error('Spine 工程包文件过多。');
        const files: File[] = []; let bytes = 0;
        for (const file of entries) {
            check(signal);
            if (file.name.startsWith('/') || /[\\:\u0000-\u001f]/.test(file.name) || file.name.split('/').some(part => !part || part === '.' || part === '..') || (file as typeof file & { unsafeOriginalName?: string }).unsafeOriginalName?.split('/').includes('..')) throw new Error('工程文件路径无效。');
            const blob = await readBoundedZipBlob(file, 36 * 1024 * 1024, valid); bytes += blob.size;
            if (bytes > 100 * 1024 * 1024) throw new Error('工程素材解压后超过 100 MB。');
            const source = new File([blob], file.name.split('/').at(-1)!, { type: /\.png$/i.test(file.name) ? 'image/png' : 'application/octet-stream' });
            Object.defineProperty(source, 'webkitRelativePath', { value: file.name }); files.push(source);
        }
        const next = await (await import('./spineSourceRuntime')).importSpineSource(files, signal);
        return readSpineProject({ ...next, ...manifest.project, source: next.source, parts: [] });
    }
    if (manifest.format !== 'atelier-spine-lab' || manifest.version !== 1 || !Array.isArray(manifest.project?.parts) || manifest.project.parts.length > SPINE_MAX_PARTS) throw new Error('请选择本工具导出的 Atelier Spine 工程包。');
    const rawParts = manifest.project.parts, sources: { blob: Blob; width: number; height: number }[] = [];
    let pixels = 0, bytes = 0;
    for (const part of rawParts) {
        check(signal); if (typeof part.file !== 'string' || !/^images\/part_[\w-]{1,80}\.png$/.test(part.file)) throw new Error('工程部件路径无效。');
        const source = zip.file(part.file); if (!source) throw new Error(`工程缺少 ${part.file}。`);
        const png = await readBoundedZipBlob(source, 36 * 1024 * 1024, valid), blob = new Blob([png], { type: 'image/png' });
        bytes += blob.size; if (bytes > 100 * 1024 * 1024) throw new Error('工程素材解压后超过 100 MB。');
        const bitmap = await createImageBitmap(blob), { width, height } = bitmap; bitmap.close();
        pixels += width * height; if (width > 4092 || height > 4092 || pixels > SPINE_MAX_PIXELS) throw new Error('工程部件像素过大。');
        sources.push({ blob, width, height });
    }
    const project = readSpineProject({ ...manifest.project, parts: rawParts.map((p: SpinePart, i: number) => ({ ...p, media: { assetId: 'pending', url: '', width: sources[i].width, height: sources[i].height } })) });
    for (let i = 0; i < project.parts.length; i++) {
        check(signal); const p = project.parts[i], source = sources[i];
        p.media = await storeMatteMedia(source.blob, `${p.name}.png`, crypto.randomUUID(), source.width, source.height);
    }
    check(signal); return project;
}

/** Our action-catalog calf, redrawn as complete overlapping rig parts. Existing user drafts are never migrated. */
export async function spineDemo(signal: AbortSignal): Promise<SpineProject> {
    const project: SpineProject = { name: '像素牛马人', width: 192, height: 208, parts: [], clips: [] };
    const response = await fetch(calfPartsUrl, { signal });
    if (!response.ok) throw new Error('牛马预设素材读取失败，请重试。');
    const bitmap = await createImageBitmap(await response.blob());
    const anchors = new Map<SpineRole, { start: { x: number; y: number }; end: { x: number; y: number }; left: { x: number; y: number }; right: { x: number; y: number } }>();
    const pieces: { role: SpinePart['role']; cell: number; x: number; y: number; w: number; h: number; px: number; py: number; angle?: number; order: number; name: string }[] = [
        { role: 'armR', cell: 6, x: 117, y: 93, w: 16, h: 26, px: .73, py: .18, angle: -40, order: 0, name: '右上臂' },
        { role: 'forearmR', cell: 7, x: 121, y: 110, w: 18, h: 25, px: .24, py: .16, angle: -12, order: 1, name: '右前臂' },
        { role: 'thighR', cell: 10, x: 105, y: 131, w: 18, h: 28, px: .4, py: .15, order: 2, name: '右大腿' },
        { role: 'shinR', cell: 11, x: 110, y: 151, w: 20, h: 27, px: .6, py: .15, order: 3, name: '右小腿与蹄' },
        { role: 'thighL', cell: 8, x: 86, y: 131, w: 18, h: 28, px: .58, py: .15, order: 4, name: '左大腿' },
        { role: 'shinL', cell: 9, x: 83, y: 151, w: 20, h: 27, px: .35, py: .15, order: 5, name: '左小腿与蹄' },
        { role: 'pelvis', cell: 2, x: 96, y: 127, w: 39, h: 24, px: .5, py: .5, order: 6, name: '骨盆与尾巴' },
        { role: 'body', cell: 1, x: 96, y: 105, w: 44, h: 46, px: .5, py: .5, order: 7, name: '躯干' },
        { role: 'head', cell: 0, x: 96, y: 66, w: 75, h: 58, px: .5, py: .5, order: 8, name: '头部、牛角与耳朵' },
        { role: 'armL', cell: 4, x: 75, y: 93, w: 16, h: 26, px: .73, py: .18, order: 9, name: '左上臂' },
        { role: 'forearmL', cell: 5, x: 68, y: 107, w: 18, h: 25, px: .26, py: .16, order: 10, name: '左前臂' },
    ];
    // Calibrated source rectangles keep every ear and joint intact even when the generated atlas strays across its requested grid.
    const regions = [[31, 115, 364, 280], [463, 160, 223, 249], [779, 262, 250, 147], null,
        [109, 497, 161, 205], [485, 506, 165, 209], [821, 505, 141, 200], [1185, 498, 168, 226],
        [122, 774, 148, 233], [481, 799, 142, 234], [846, 776, 140, 231], [1182, 798, 141, 235]];
    try {
        for (const piece of pieces) {
            check(signal); const [x, y, sourceWidth, sourceHeight] = regions[piece.cell]!;
            const scale = Math.min(piece.w / sourceWidth, piece.h / sourceHeight);
            const width = Math.max(1, Math.round(sourceWidth * scale)), height = Math.max(1, Math.round(sourceHeight * scale)), image = canvas(width, height);
            const target = image.getContext('2d')!; target.imageSmoothingEnabled = false;
            target.drawImage(bitmap, x, y, sourceWidth, sourceHeight, 0, 0, width, height);
            // Locate the centres of the opaque joint caps rather than guessing pivots from the rectangular crop.
            const pixels = target.getImageData(0, 0, width, height).data;
            const anchor = (x1: number, y1: number, x2: number, y2: number) => {
                const points: { x: number; y: number }[] = [];
                for (let yy = Math.floor(y1 * height); yy < Math.ceil(y2 * height); yy++) for (let xx = Math.floor(x1 * width); xx < Math.ceil(x2 * width); xx++) if (pixels[(yy * width + xx) * 4 + 3] >= 200) points.push({ x: xx + .5, y: yy + .5 });
                if (!points.length) throw new Error(`牛马预设的${piece.name}关节点缺少有效像素。`);
                const centre = { x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length };
                return points.reduce((best, p) => Math.hypot(p.x - centre.x, p.y - centre.y) < Math.hypot(best.x - centre.x, best.y - centre.y) ? p : best);
            };
            const joint = { start: anchor(.1, 0, .9, .42), end: anchor(.1, .58, .9, 1), left: anchor(0, .22, .32, .56), right: anchor(.68, .22, 1, .56) };
            anchors.set(piece.role, joint);
            const id = crypto.randomUUID(), media: MatteMedia = await storeMatteMedia(await localImageBlob(image), `${piece.name}.png`, id, width, height);
            const limb = /^(arm|forearm|thigh|shin)/.test(piece.role), pivot = limb ? joint.start : piece.role === 'head' ? joint.end : { x: Math.round(width * piece.px), y: Math.round(height * piece.py) };
            project.parts.push({ id, name: piece.name, role: piece.role, media, parent: null, x: piece.x, y: piece.y, angle: piece.angle || 0, scale: 1,
                pivotX: pivot.x, pivotY: pivot.y, order: piece.order, visible: true });
        }
        const attach = (childRole: SpineRole, parentRole: SpineRole, point: { x: number; y: number }) => {
            const child = project.parts.find(p => p.role === childRole)!, parent = project.parts.find(p => p.role === parentRole)!;
            const angle = parent.angle * Math.PI / 180, dx = point.x - parent.pivotX, dy = point.y - parent.pivotY;
            child.x = parent.x + dx * Math.cos(angle) - dy * Math.sin(angle); child.y = parent.y + dx * Math.sin(angle) + dy * Math.cos(angle);
        };
        const body = project.parts.find(p => p.role === 'body')!, pelvis = project.parts.find(p => p.role === 'pelvis')!;
        attach('head', 'body', { x: body.media.width / 2, y: body.media.height * .1 });
        attach('armL', 'body', anchors.get('body')!.left); attach('armR', 'body', anchors.get('body')!.right);
        attach('forearmL', 'armL', anchors.get('armL')!.end); attach('forearmR', 'armR', anchors.get('armR')!.end);
        attach('thighL', 'pelvis', { x: pelvis.media.width * .25, y: pelvis.media.height * .65 });
        attach('thighR', 'pelvis', { x: pelvis.media.width * .75, y: pelvis.media.height * .65 });
        attach('shinL', 'thighL', anchors.get('thighL')!.end); attach('shinR', 'thighR', anchors.get('thighR')!.end);
        check(signal); return project;
    } finally { bitmap.close(); }
}

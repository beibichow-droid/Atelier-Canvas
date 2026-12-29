import { canvasToBlob, loadHtmlImage } from '../imageExtract/imageExtractEngine';
import {
    BLUEPRINT_PALETTES,
    type BlueprintCameraPose,
    type BlueprintCameraPreset,
    type BlueprintItem,
    type BlueprintPalette,
    type BlueprintScene,
} from './blueprintTypes';

/** 计算不同预设视角下的实际 3D 相机坐标与朝向 */
export function resolveCameraForPreset(scene: BlueprintScene, preset: BlueprintCameraPreset): BlueprintCameraPose {
    const { width: w, depth: d } = scene.room;
    if (preset === 'photo') return { ...scene.camera, preset: 'photo' };
    if (preset === 'opposite') {
        const oppX = Math.max(0.4, Math.min(w - 0.4, w - scene.camera.x));
        const oppZ = Math.max(0.4, Math.min(d - 0.4, d - scene.camera.z));
        return {
            x: oppX,
            z: oppZ,
            yawDeg: (scene.camera.yawDeg + 180) % 360,
            fovDeg: scene.camera.fovDeg,
            eyeHeight: scene.camera.eyeHeight,
            preset: 'opposite',
        };
    }
    if (preset === 'left-corner') {
        return { x: 0.45, z: d - 0.45, yawDeg: 42, fovDeg: 58, eyeHeight: 1.45, preset: 'left-corner' };
    }
    if (preset === 'right-corner') {
        return { x: w - 0.45, z: d - 0.45, yawDeg: -42, fovDeg: 58, eyeHeight: 1.45, preset: 'right-corner' };
    }
    return { x: w * 0.5, z: d + Math.max(w, d) * 0.55, yawDeg: 0, fovDeg: 46, eyeHeight: Math.max(w, d) * 0.95, preset: 'overview' };
}

/** 计算基线场景与当前场景之间的确定性空间改动 Diff（用于精准驱动 AI 重绘） */
export function computeBlueprintDiff(
    baseline: BlueprintScene | null,
    current: BlueprintScene,
    cameraPreset: BlueprintCameraPreset,
): { lines: string[]; hasChanges: boolean; summary: string } {
    const lines: string[] = [];
    if (cameraPreset === 'opposite') {
        lines.push('Camera perspective switched to the OPPOSITE wall (left/right directions are mirrored relative to the original photo).');
    } else if (cameraPreset !== 'photo') {
        lines.push(`Camera perspective switched to ${cameraPreset} view.`);
    }

    if (!baseline) {
        lines.push(`Full layout contains ${current.items.filter((i) => i.visible).length} objects in a ${current.room.width.toFixed(1)}m × ${current.room.depth.toFixed(1)}m room.`);
        return { lines, hasChanges: true, summary: lines.join('\n') };
    }

    if (
        Math.abs(baseline.room.width - current.room.width) > 0.15 ||
        Math.abs(baseline.room.depth - current.room.depth) > 0.15
    ) {
        lines.push(
            `Room resized from ${baseline.room.width.toFixed(1)}m × ${baseline.room.depth.toFixed(1)}m to ${current.room.width.toFixed(1)}m × ${current.room.depth.toFixed(1)}m (keep furniture at true physical scale).`,
        );
    }

    const baseMap = new Map(baseline.items.map((item) => [item.id, item]));
    const curVisible = current.items.filter((i) => i.visible);
    const curMap = new Map(curVisible.map((item) => [item.id, item]));

    for (const base of baseline.items) {
        if (!curMap.has(base.id)) {
            lines.push(`Removed "${base.name}" (${base.category}) completely and cleanly inpainted the floor/wall behind it.`);
        }
    }

    for (const cur of curVisible) {
        const base = baseMap.get(cur.id);
        if (!base) {
            lines.push(
                `Added new "${cur.name}" (${cur.category}, ${cur.width.toFixed(2)}m × ${cur.depth.toFixed(2)}m × ${cur.height.toFixed(2)}m) at (${cur.x.toFixed(2)}m, ${cur.z.toFixed(2)}m), rotated ${Math.round(cur.rotation)}°.`,
            );
            continue;
        }
        const dist = Math.hypot(cur.x - base.x, cur.z - base.z);
        const rotDiff = Math.abs((((cur.rotation - base.rotation) % 360) + 540) % 360 - 180);
        const sizeDiff = Math.abs(cur.width - base.width) + Math.abs(cur.depth - base.depth);
        const parts: string[] = [];
        if (dist > 0.08) {
            parts.push(`moved from (${base.x.toFixed(2)}m, ${base.z.toFixed(2)}m) to (${cur.x.toFixed(2)}m, ${cur.z.toFixed(2)}m) (${dist.toFixed(2)}m shift)`);
        }
        if (rotDiff > 5) {
            parts.push(`rotated from ${Math.round(base.rotation)}° to ${Math.round(cur.rotation)}°`);
        }
        if (sizeDiff > 0.08) {
            parts.push(`resized to ${cur.width.toFixed(2)}m × ${cur.depth.toFixed(2)}m`);
        }
        if (parts.length) {
            lines.push(`"${cur.name}" (${cur.category}): ${parts.join(', ')}.`);
        }
    }

    const hasChanges = lines.length > 0;
    return {
        lines,
        hasChanges,
        summary: lines.length ? lines.join('\n') : 'Keep original layout and furniture placement consistent.',
    };
}

function esc(text: string): string {
    return String(text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** 生成各类家具的标准 2D CAD 俯视矢量图元（以自身中心 (0,0) 为原点，尺寸 w×d 像素） */
export function buildFurnitureCadSvgPaths(item: BlueprintItem, w: number, d: number, stroke: string, fill: string): string {
    const hw = w / 2;
    const hd = d / 2;
    const sw = 1.6;
    const baseFill = item.category === 'rug' ? 'none' : fill;
    const dash = item.category === 'rug' ? ' stroke-dasharray="6 4"' : '';

    switch (item.category) {
        case 'sofa': {
            const back = Math.max(8, d * 0.24);
            const arm = Math.max(7, w * 0.1);
            return [
                `<rect x="${-hw}" y="${-hd}" width="${w}" height="${d}" rx="4" fill="${baseFill}" stroke="${stroke}" stroke-width="${sw}" />`,
                `<rect x="${-hw}" y="${-hd}" width="${w}" height="${back}" rx="2" fill="${baseFill}" stroke="${stroke}" stroke-width="${sw}" />`,
                `<rect x="${-hw}" y="${-hd + back}" width="${arm}" height="${d - back}" rx="2" fill="${baseFill}" stroke="${stroke}" stroke-width="${sw}" />`,
                `<rect x="${hw - arm}" y="${-hd + back}" width="${arm}" height="${d - back}" rx="2" fill="${baseFill}" stroke="${stroke}" stroke-width="${sw}" />`,
                `<line x1="0" y1="${-hd + back}" x2="0" y2="${hd}" stroke="${stroke}" stroke-width="1" opacity="0.7" />`,
            ].join('');
        }
        case 'armchair':
        case 'chair': {
            const back = Math.max(7, d * 0.24);
            const arm = Math.max(6, w * 0.14);
            return [
                `<rect x="${-hw}" y="${-hd}" width="${w}" height="${d}" rx="6" fill="${baseFill}" stroke="${stroke}" stroke-width="${sw}" />`,
                `<rect x="${-hw + 2}" y="${-hd + 2}" width="${w - 4}" height="${back}" rx="3" fill="${baseFill}" stroke="${stroke}" stroke-width="1.2" />`,
                `<rect x="${-hw + 2}" y="${-hd + back}" width="${arm}" height="${d - back - 2}" rx="2" fill="${baseFill}" stroke="${stroke}" stroke-width="1.2" />`,
                `<rect x="${hw - arm - 2}" y="${-hd + back}" width="${arm}" height="${d - back - 2}" rx="2" fill="${baseFill}" stroke="${stroke}" stroke-width="1.2" />`,
            ].join('');
        }
        case 'bed': {
            const head = Math.max(8, d * 0.1);
            const pw = w * 0.38;
            const ph = d * 0.18;
            return [
                `<rect x="${-hw}" y="${-hd}" width="${w}" height="${d}" rx="4" fill="${baseFill}" stroke="${stroke}" stroke-width="${sw}" />`,
                `<rect x="${-hw}" y="${-hd}" width="${w}" height="${head}" fill="${baseFill}" stroke="${stroke}" stroke-width="${sw}" />`,
                `<rect x="${-hw + w * 0.08}" y="${-hd + head + 6}" width="${pw}" height="${ph}" rx="4" fill="${baseFill}" stroke="${stroke}" stroke-width="1.2" />`,
                `<rect x="${hw - w * 0.08 - pw}" y="${-hd + head + 6}" width="${pw}" height="${ph}" rx="4" fill="${baseFill}" stroke="${stroke}" stroke-width="1.2" />`,
                `<line x1="${-hw}" y1="${-hd + head + ph + 16}" x2="${hw}" y2="${-hd + head + ph + 16}" stroke="${stroke}" stroke-width="1.2" />`,
            ].join('');
        }
        case 'plant': {
            const r = Math.min(hw, hd);
            const petals = Array.from({ length: 6 }, (_, i) => {
                const a = (i * Math.PI) / 3;
                return `<ellipse cx="${Math.cos(a) * r * 0.48}" cy="${Math.sin(a) * r * 0.48}" rx="${r * 0.45}" ry="${r * 0.22}" transform="rotate(${(a * 180) / Math.PI} ${Math.cos(a) * r * 0.48} ${Math.sin(a) * r * 0.48})" fill="${baseFill}" stroke="${stroke}" stroke-width="1.2" />`;
            }).join('');
            return `<circle cx="0" cy="0" r="${r * 0.6}" fill="${baseFill}" stroke="${stroke}" stroke-width="1.3" />${petals}`;
        }
        case 'lamp': {
            const r = Math.min(hw, hd);
            return `<circle cx="0" cy="0" r="${r}" fill="${baseFill}" stroke="${stroke}" stroke-width="${sw}" /><circle cx="0" cy="0" r="${r * 0.28}" fill="${stroke}" />`;
        }
        case 'desk':
        case 'dining-table':
        case 'coffee-table':
            return [
                `<rect x="${-hw}" y="${-hd}" width="${w}" height="${d}" rx="3" fill="${baseFill}" stroke="${stroke}" stroke-width="${sw}" />`,
                `<rect x="${-hw + 5}" y="${-hd + 5}" width="${Math.max(4, w - 10)}" height="${Math.max(4, d - 10)}" rx="2" fill="none" stroke="${stroke}" stroke-width="0.9" opacity="0.45" />`,
            ].join('');
        default:
            return `<rect x="${-hw}" y="${-hd}" width="${w}" height="${d}" rx="2" fill="${baseFill}" stroke="${stroke}" stroke-width="${sw}"${dash} />`;
    }
}

/** 导出完整 2D CAD 平面蓝图 SVG（支持指定配色主题；发给 AI 时使用高对比白底黑线） */
export function buildBlueprintSvgString(
    scene: BlueprintScene,
    palette: BlueprintPalette,
    options?: { width?: number; height?: number; includeGrid?: boolean; includeCamera?: boolean; includeLabels?: boolean },
): string {
    const W = options?.width ?? 1280;
    const H = options?.height ?? 960;
    const pad = 110;
    const ppm = Math.min((W - pad * 2) / Math.max(1, scene.room.width), (H - pad * 2) / Math.max(1, scene.room.depth));
    const roomW = scene.room.width * ppm;
    const roomD = scene.room.depth * ppm;
    const ox = (W - roomW) / 2;
    const oy = (H - roomD) / 2;
    const wallT = Math.max(8, Math.min(16, ppm * 0.14));

    const parts: string[] = [];
    parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="${palette.bg}" />`);

    if (options?.includeGrid !== false) {
        const step = ppm * 0.5;
        const gridLines: string[] = [];
        for (let x = ox % step; x < W; x += step) {
            gridLines.push(`<line x1="${x.toFixed(1)}" y1="0" x2="${x.toFixed(1)}" y2="${H}" stroke="${palette.gridMinor}" stroke-width="1" />`);
        }
        for (let y = oy % step; y < H; y += step) {
            gridLines.push(`<line x1="0" y1="${y.toFixed(1)}" x2="${W}" y2="${y.toFixed(1)}" stroke="${palette.gridMinor}" stroke-width="1" />`);
        }
        parts.push(`<g id="grid">${gridLines.join('')}</g>`);
    }

    // 平行双线建筑墙体
    parts.push(
        `<g id="architectural-shell">`,
        `<rect x="${ox - wallT}" y="${oy - wallT}" width="${roomW + wallT * 2}" height="${roomD + wallT * 2}" fill="none" stroke="${palette.line}" stroke-width="2" />`,
        `<rect x="${ox}" y="${oy}" width="${roomW}" height="${roomD}" fill="${palette.bg}" stroke="${palette.line}" stroke-width="1.6" />`,
    );

    // 门窗开口
    for (const op of scene.room.openings) {
        const ow = op.width * ppm;
        if (op.wall === 'north' || op.wall === 'south') {
            const cx = ox + op.offset * roomW;
            const y = op.wall === 'north' ? oy - wallT : oy + roomD;
            parts.push(`<rect x="${cx - ow / 2}" y="${y}" width="${ow}" height="${wallT}" fill="${palette.bg}" stroke="${palette.line}" stroke-width="1.4" />`);
            if (op.kind === 'window') {
                parts.push(`<line x1="${cx - ow / 2}" y1="${y + wallT / 2}" x2="${cx + ow / 2}" y2="${y + wallT / 2}" stroke="${palette.line}" stroke-width="1.2" />`);
            } else {
                const dir = op.wall === 'north' ? 1 : -1;
                const hingeY = op.wall === 'north' ? oy : oy + roomD;
                parts.push(`<path d="M ${cx - ow / 2} ${hingeY} L ${cx - ow / 2} ${hingeY + dir * ow} A ${ow} ${ow} 0 0 ${dir > 0 ? 0 : 1} ${cx + ow / 2} ${hingeY}" fill="none" stroke="${palette.line}" stroke-width="1.2" stroke-dasharray="4 3" />`);
            }
        } else {
            const cy = oy + op.offset * roomD;
            const x = op.wall === 'west' ? ox - wallT : ox + roomW;
            parts.push(`<rect x="${x}" y="${cy - ow / 2}" width="${wallT}" height="${ow}" fill="${palette.bg}" stroke="${palette.line}" stroke-width="1.4" />`);
            if (op.kind === 'window') {
                parts.push(`<line x1="${x + wallT / 2}" y1="${cy - ow / 2}" x2="${x + wallT / 2}" y2="${cy + ow / 2}" stroke="${palette.line}" stroke-width="1.2" />`);
            }
        }
    }
    parts.push(`</g>`);

    // 物体按地毯优先、其余按离地高度排序
    const sortedItems = [...scene.items]
        .filter((i) => i.visible)
        .sort((a, b) => (a.category === 'rug' ? -1 : b.category === 'rug' ? 1 : a.elevation - b.elevation));

    for (const item of sortedItems) {
        const cx = ox + item.x * ppm;
        const cy = oy + item.z * ppm;
        const iw = Math.max(12, item.width * ppm);
        const id = Math.max(12, item.depth * ppm);
        parts.push(
            `<g id="${esc(item.name)}" transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${item.rotation})">`,
            buildFurnitureCadSvgPaths(item, iw, id, palette.line, palette.fill),
            options?.includeLabels
                ? `<text x="0" y="4" text-anchor="middle" font-size="11" fill="${palette.muted}" font-family="sans-serif">${esc(item.name)}</text>`
                : '',
            `</g>`,
        );
    }

    if (options?.includeCamera) {
        const cam = resolveCameraForPreset(scene, scene.camera.preset);
        const cx = ox + cam.x * ppm;
        const cy = oy + cam.z * ppm;
        const rad = ((cam.yawDeg - 90) * Math.PI) / 180;
        const coneLen = Math.min(roomW, roomD) * 0.28;
        const halfFov = ((cam.fovDeg * 0.5) * Math.PI) / 180;
        const x1 = cx + Math.cos(rad - halfFov) * coneLen;
        const y1 = cy + Math.sin(rad - halfFov) * coneLen;
        const x2 = cx + Math.cos(rad + halfFov) * coneLen;
        const y2 = cy + Math.sin(rad + halfFov) * coneLen;
        parts.push(
            `<g id="camera-cone">`,
            `<path d="M ${cx} ${cy} L ${x1} ${y1} A ${coneLen} ${coneLen} 0 0 1 ${x2} ${y2} Z" fill="${palette.accent}" fill-opacity="0.16" stroke="${palette.accent}" stroke-width="1.2" stroke-dasharray="4 3" />`,
            `<circle cx="${cx}" cy="${cy}" r="6" fill="${palette.accent}" />`,
            `</g>`,
        );
    }

    return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">\n${parts.join('\n')}\n</svg>`;
}

/** 渲染发送给 AI 模型的 1280×960 高对比白底黑线 2D 平面蓝图 PNG Blob */
export async function renderCleanPlanPngBlob(scene: BlueprintScene): Promise<Blob> {
    const svg = buildBlueprintSvgString(scene, BLUEPRINT_PALETTES.bw, {
        width: 1280,
        height: 960,
        includeGrid: false,
        includeCamera: false,
        includeLabels: false,
    });
    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    try {
        const img = await loadHtmlImage(url);
        const canvas = document.createElement('canvas');
        canvas.width = 1280;
        canvas.height = 960;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法创建平面图导出画布');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, 1280, 960);
        ctx.drawImage(img, 0, 0, 1280, 960);
        return canvasToBlob(canvas, 'image/png');
    } finally {
        URL.revokeObjectURL(url);
    }
}

/* ==================== 轻量 3D 透视线框投影引擎（预览 + 生成 Image 3 引导图） ==================== */

function projectPoint3D(
    px: number,
    py: number,
    pz: number,
    cam: { x: number; y: number; z: number; yawRad: number; pitchRad: number; f: number },
    w: number,
    h: number,
): { x: number; y: number; z: number } | null {
    const dx = px - cam.x;
    const dy = py - cam.y;
    const dz = pz - cam.z;
    // 绕 Y 轴（yaw）：0 朝向 -Z
    const cosY = Math.cos(cam.yawRad);
    const sinY = Math.sin(cam.yawRad);
    const rx = dx * cosY + dz * sinY;
    const rz = -dx * sinY + dz * cosY;
    // 绕 X 轴（pitch）
    const cosP = Math.cos(cam.pitchRad);
    const sinP = Math.sin(cam.pitchRad);
    const ry = dy * cosP - rz * sinP;
    const cz = -(dy * sinP + rz * cosP); // 前向深度 > 0
    if (cz <= 0.12) return null;
    return {
        x: w / 2 + (rx / cz) * cam.f,
        y: h / 2 - (ry / cz) * cam.f,
        z: cz,
    };
}

function drawSeg3D(
    ctx: CanvasRenderingContext2D,
    a: [number, number, number],
    b: [number, number, number],
    cam: { x: number; y: number; z: number; yawRad: number; pitchRad: number; f: number },
    w: number,
    h: number,
) {
    const pa = projectPoint3D(a[0], a[1], a[2], cam, w, h);
    const pb = projectPoint3D(b[0], b[1], b[2], cam, w, h);
    if (!pa || !pb) return;
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
}

/** 将当前场景按指定机位绘制为 3D 建筑线框透视图 */
export function render3dWireframeToCanvas(
    canvas: HTMLCanvasElement,
    scene: BlueprintScene,
    preset: BlueprintCameraPreset,
    palette: BlueprintPalette,
    selectedId?: string | null,
): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, W, H);

    const pose = resolveCameraForPreset(scene, preset);
    const fovRad = ((pose.fovDeg || 54) * Math.PI) / 180;
    const f = (H / 2) / Math.tan(fovRad / 2);
    const yawRad = (pose.yawDeg * Math.PI) / 180;
    const pitchRad = preset === 'overview' ? -0.58 : -0.06;
    const cam = { x: pose.x, y: pose.eyeHeight, z: pose.z, yawRad, pitchRad, f };

    const { width: rw, depth: rd, height: rh } = scene.room;

    // 地面网格
    ctx.strokeStyle = palette.gridMajor;
    ctx.lineWidth = 1;
    for (let x = 0; x <= rw + 0.01; x += 0.5) drawSeg3D(ctx, [x, 0, 0], [x, 0, rd], cam, W, H);
    for (let z = 0; z <= rd + 0.01; z += 0.5) drawSeg3D(ctx, [0, 0, z], [rw, 0, z], cam, W, H);

    // 房间线框外壳
    ctx.strokeStyle = palette.line;
    ctx.lineWidth = 1.6;
    const corners: Array<[number, number, number]> = [
        [0, 0, 0], [rw, 0, 0], [rw, 0, rd], [0, 0, rd],
        [0, rh, 0], [rw, rh, 0], [rw, rh, rd], [0, rh, rd],
    ];
    const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
    for (const [i, j] of edges) drawSeg3D(ctx, corners[i], corners[j], cam, W, H);

    // 家具 3D 线框立方体
    for (const item of scene.items) {
        if (!item.visible) continue;
        const isSel = selectedId === item.id;
        ctx.strokeStyle = isSel ? palette.accent : palette.line;
        ctx.lineWidth = isSel ? 2.4 : 1.5;
        const rad = (item.rotation * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const hw = item.width / 2;
        const hd = item.depth / 2;
        const y0 = item.elevation;
        const y1 = item.elevation + Math.max(0.03, item.height);
        const local: Array<[number, number]> = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
        const pts: Array<[number, number, number]> = [
            ...local.map(([lx, lz]): [number, number, number] => [item.x + lx * cos - lz * sin, y0, item.z + lx * sin + lz * cos]),
            ...local.map(([lx, lz]): [number, number, number] => [item.x + lx * cos - lz * sin, y1, item.z + lx * sin + lz * cos]),
        ];
        for (const [i, j] of edges) drawSeg3D(ctx, pts[i], pts[j], cam, W, H);
    }
}

/** 渲染发送给 AI 模型的 1280×960 白底黑线 3D 线框引导图 PNG Blob */
export async function renderClean3dGuidePngBlob(scene: BlueprintScene, preset: BlueprintCameraPreset): Promise<Blob> {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 960;
    render3dWireframeToCanvas(canvas, scene, preset, BLUEPRINT_PALETTES.bw, null);
    return canvasToBlob(canvas, 'image/png');
}

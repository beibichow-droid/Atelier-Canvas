import type { LocalMedia } from '../localEdit/localEdit';

export type DirectionMedia = LocalMedia & { thumbnailUrl?: string };

export const DIRECTION_CELLS = [
    { id: 'backLeft', label: '左后', arrow: '↖', view: 'back three-quarter, facing screen upper-left' },
    { id: 'back', label: '背面', arrow: '↑', view: 'direct back, facing away from the viewer' },
    { id: 'backRight', label: '右后', arrow: '↗', view: 'back three-quarter, facing screen upper-right' },
    { id: 'left', label: '左侧', arrow: '←', view: 'left profile, facing screen left' },
    { id: 'center', label: '原图', arrow: '·', view: 'front-facing identity anchor' },
    { id: 'right', label: '右侧', arrow: '→', view: 'right profile, facing screen right' },
    { id: 'frontLeft', label: '左前', arrow: '↙', view: 'front three-quarter, facing screen lower-left' },
    { id: 'front', label: '正面', arrow: '↓', view: 'direct front, facing the viewer' },
    { id: 'frontRight', label: '右前', arrow: '↘', view: 'front three-quarter, facing screen lower-right' },
] as const;
export type DirectionId = typeof DIRECTION_CELLS[number]['id'];
export const DIAGONALS = ['backLeft', 'backRight', 'frontLeft', 'frontRight'] as const;
export type DiagonalId = typeof DIAGONALS[number];
export const VIEW_KEYS = ['front', 'back', 'left', 'right'] as const;
export type ViewKey = typeof VIEW_KEYS[number];
export const VIEW_LABELS: Record<ViewKey, string> = { front: '正面', back: '背面', left: '左侧', right: '右侧' };
export type DirectionDraft = {
    version: 1; mode: 'single' | 'complete'; views: Partial<Record<ViewKey, DirectionMedia>>;
    description: string; style: 'reference' | 'pixel'; background: 'transparent' | 'color' | 'keep'; color: string;
    pureSide: boolean; symmetry: boolean; alignment: 'pixels' | 'height'; cellSize: 128 | 256 | 512;
    targets: DiagonalId[]; modelId: string; group: string; resolution: string; savedApiKeyId: string;
};
export function defaultDirectionDraft(): DirectionDraft {
    return { version: 1, mode: 'single', views: {}, description: '', style: 'reference', background: 'transparent', color: '#ffffff',
        pureSide: true, symmetry: false, alignment: 'height', cellSize: 256, targets: [...DIAGONALS], modelId: '', group: 'auto', resolution: '2K', savedApiKeyId: '' };
}
export function parseDirectionDraft(raw: string | null): DirectionDraft {
    const fallback = defaultDirectionDraft();
    try {
        const value = JSON.parse(raw || 'null');
        if (value?.version !== 1) return fallback;
        const views: DirectionDraft['views'] = {};
        for (const key of VIEW_KEYS) {
            const media = value.views?.[key];
            if (media && (typeof media.assetId === 'string' || typeof media.url === 'string' && /^https?:/.test(media.url))) views[key] = media;
        }
        return { ...fallback, views, mode: value.mode === 'complete' ? 'complete' : 'single',
            description: typeof value.description === 'string' ? value.description.slice(0, 2000) : '',
            style: value.style === 'pixel' ? 'pixel' : 'reference',
            background: ['transparent', 'color', 'keep'].includes(value.background) ? value.background : fallback.background,
            color: /^#[\da-f]{6}$/i.test(value.color) ? value.color : fallback.color,
            pureSide: value.pureSide !== false, symmetry: value.symmetry === true, alignment: value.alignment === 'pixels' ? 'pixels' : 'height',
            cellSize: [128, 256, 512].includes(value.cellSize) ? value.cellSize : 256,
            targets: Array.isArray(value.targets) ? DIAGONALS.filter(id => value.targets.includes(id)) : [...DIAGONALS],
            modelId: typeof value.modelId === 'string' ? value.modelId : '', group: typeof value.group === 'string' ? value.group : fallback.group,
            resolution: typeof value.resolution === 'string' ? value.resolution : '2K', savedApiKeyId: typeof value.savedApiKeyId === 'string' ? value.savedApiKeyId : '' };
    } catch { return fallback; }
}
export function directionInputProblem(draft: DirectionDraft): string {
    if (draft.mode === 'single') return !draft.views.front && !draft.description.trim() ? '添加一张角色图，或填写角色描述。' : '';
    if (!draft.views.front || !draft.views.back) return '补全模式需要正面和背面参考图。';
    if (!draft.views.left && !draft.views.right) return '请添加至少一张侧面图。';
    if ((!draft.views.left || !draft.views.right) && !draft.symmetry) return '请补齐左右侧面，或确认角色对称后允许镜像。';
    return draft.targets.length ? '' : '至少选择一个待补的斜向。';
}
export function directionPrompt(draft: DirectionDraft): string {
    const complete = draft.mode === 'complete';
    const refs = (complete ? VIEW_KEYS : ['front'] as const).filter(key => draft.views[key]);
    const layout = (complete ? DIAGONALS.map(id => DIRECTION_CELLS.find(cell => cell.id === id)!) : DIRECTION_CELLS)
        .map((cell, i) => `Row ${Math.floor(i / (complete ? 2 : 3)) + 1}, column ${i % (complete ? 2 : 3) + 1}: ${complete && !draft.targets.includes(cell.id as DiagonalId) ? 'EMPTY, background only; no character' : cell.view}.`).join('\n');
    return [
        `Deliver one square ${complete ? '2 by 2 sheet of diagonal views' : '3 by 3 character turnaround sheet'}. Equal cells, no gutters. Each final cell will be ${draft.cellSize} pixels square.`,
        refs.length ? `Reference inputs, in order (the FIRST attached image counts as image 1): ${refs.map((key, i) => `image ${i + 1} = ${complete ? VIEW_LABELS[key] + ' / ' + key : 'character identity reference'}`).join('; ')}. Preserve these designs exactly.` : 'The attached blank canvas is a layout aid only. Create the character from the description below, including a front-facing center anchor.',
        draft.description.trim() ? `Character details / user notes:\n${draft.description.trim()}` : '',
        'Camera and pose stay fixed. Rotate the same whole character about its vertical axis. Screen left/right describe where the character faces, not the character\'s own left/right. Keep the reference camera elevation, proportions, stance, palette, costume, facial features and lighting. Keep weapons, hair parting and other asymmetric details on their correct anatomical side.',
        draft.style === 'pixel' ? 'Render pixel art with clean hard pixel clusters, consistent pixel scale and palette; no smoothing, blur or invented outline/detail.' : 'Match the reference rendering style, line weight and texture. For text-only input, use a clean game character illustration.',
        `Exact cell assignment, reading top to bottom and left to right:\n${layout}`,
        'One full-body character per occupied cell. Keep hands, head, equipment and feet inside an 8 percent margin. Use the SAME character height and the SAME foot baseline relative to each cell. No character may cross a cell boundary.',
        draft.pureSide && !complete ? 'The middle-left and middle-right cells must be strict 90 degree profiles, never three-quarter views. Show one eye for a humanoid profile.' : '',
        complete ? `Generate only the requested diagonals, interpolating between the supplied cardinal views. Do not redraw the supplied views. ${draft.symmetry ? 'Mirroring is permitted only for missing cardinal references because the user confirmed bilateral symmetry.' : 'Do not mirror asymmetric details.'}` : 'The center cell is the identity anchor. The app will insert the uploaded original there when available.',
        draft.background === 'keep' ? 'Preserve the reference background consistently across occupied cells.' : `Use a perfectly flat ${draft.color} background with no texture, gradient, floor, shadows or checkerboard. The app will remove only the connected outer background when transparency is selected.`,
        'Output image only. Do not draw text, numbers, arrows, labels, cell borders, grid lines, watermarks, extra characters, duplicate heads, missing limbs or cropped feet.',
    ].filter(Boolean).join('\n\n');
}
export function directionCellRect(width: number, height: number, index: number, grid: number) {
    const col = index % grid, row = Math.floor(index / grid), x = Math.floor(col * width / grid), y = Math.floor(row * height / grid);
    return { x, y, width: Math.floor((col + 1) * width / grid) - x, height: Math.floor((row + 1) * height / grid) - y };
}

/** Only flood from the outside: costume areas matching the background stay intact when enclosed. */
export function clearDirectionBackground(data: Uint8ClampedArray, width: number, height: number, rgb: number[], tolerance = 28) {
    const visited = new Uint8Array(width * height), queue = new Uint32Array(width * height); let head = 0, tail = 0;
    const visit = (p: number) => {
        if (visited[p]) return;
        visited[p] = 1; const offset = p * 4;
        if (data[offset + 3] < 8 || Math.max(Math.abs(data[offset] - rgb[0]), Math.abs(data[offset + 1] - rgb[1]), Math.abs(data[offset + 2] - rgb[2])) <= tolerance) queue[tail++] = p;
    };
    for (let x = 0; x < width; x++) { visit(x); visit((height - 1) * width + x); }
    for (let y = 0; y < height; y++) { visit(y * width); visit(y * width + width - 1); }
    while (head < tail) {
        const p = queue[head++]; data[p * 4 + 3] = 0;
        if (p % width) visit(p - 1); if (p % width < width - 1) visit(p + 1);
        if (p >= width) visit(p - width); if (p < width * (height - 1)) visit(p + width);
    }
}
export function directionPixelBounds(data: Uint8ClampedArray, width: number, height: number) {
    let left = width, top = height, right = -1, bottom = -1, count = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] > 16) {
        left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); count++;
    }
    return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1, count };
}

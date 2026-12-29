/** Codex 桌宠包：pet.json + 8 列图集，单元格 192×208。 */

export const CODEX_CELL_W = 192;
export const CODEX_CELL_H = 208;
export const CODEX_COLS = 8;
export const CODEX_V1_ROWS = 9;
export const CODEX_V2_ROWS = 11;
export const CODEX_V1_ATLAS = { width: 1536, height: 1872 } as const;
export const CODEX_V2_ATLAS = { width: 1536, height: 2288 } as const;

export const STANDARD_ACTIONS = [
    { id: 'idle', row: 0, frames: 6, fps: 7, label: '待机' },
    { id: 'running-right', row: 1, frames: 8, fps: 12, label: '向右跑' },
    { id: 'running-left', row: 2, frames: 8, fps: 12, label: '向左跑' },
    { id: 'waving', row: 3, frames: 4, fps: 8, label: '挥手' },
    { id: 'jumping', row: 4, frames: 5, fps: 10, label: '跳跃' },
    { id: 'failed', row: 5, frames: 8, fps: 8, label: '失落' },
    { id: 'waiting', row: 6, frames: 6, fps: 7, label: '等待' },
    { id: 'running', row: 7, frames: 6, fps: 8, label: '思考' },
    { id: 'review', row: 8, frames: 6, fps: 7, label: '完成' },
] as const;

export type StandardActionId = (typeof STANDARD_ACTIONS)[number]['id'];

export const LOOK_DEGREES = [
    0, 22.5, 45, 67.5, 90, 112.5, 135, 157.5, 180, 202.5, 225, 247.5, 270, 292.5, 315, 337.5,
] as const;

export type CodexPetManifest = {
    id: string;
    displayName: string;
    description: string;
    spriteVersionNumber: 1 | 2;
    spritesheetPath: string;
};

export type CodexAtlas = {
    version: 1 | 2;
    cols: number;
    rows: number;
    cellW: number;
    cellH: number;
    width: number;
    height: number;
    hasLookRows: boolean;
};

export class CodexPetFormatError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'CodexPetFormatError';
    }
}

function asRecord(raw: unknown): Record<string, unknown> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new CodexPetFormatError('pet.json 必须是对象');
    }
    return raw as Record<string, unknown>;
}

function slugId(value: string): string {
    const slug = value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return slug || `pet-${Date.now().toString(36)}`;
}

export function parsePetManifest(raw: unknown, fallbackId = 'imported-pet'): CodexPetManifest {
    const data = asRecord(raw);
    const displayName = String(data.displayName || data.name || fallbackId).trim() || fallbackId;
    const spritesheetPath = String(data.spritesheetPath || data.spritesheet || 'spritesheet.webp').trim();
    const versionRaw = data.spriteVersionNumber;
    const spriteVersionNumber = versionRaw === 2 || versionRaw === '2' ? 2 : 1;
    if (!spritesheetPath) throw new CodexPetFormatError('pet.json 缺少 spritesheetPath');
    return {
        id: slugId(String(data.id || displayName || fallbackId)),
        displayName,
        description: String(data.description || '').trim(),
        spriteVersionNumber,
        spritesheetPath,
    };
}

export function inferSpriteVersion(width: number, height: number, declared?: 1 | 2): 1 | 2 {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < CODEX_COLS || height < CODEX_CELL_H) {
        throw new CodexPetFormatError('图集尺寸无效');
    }
    const ratio = height / width;
    const v2Ratio = CODEX_V2_ATLAS.height / CODEX_V2_ATLAS.width;
    const v1Ratio = CODEX_V1_ATLAS.height / CODEX_V1_ATLAS.width;
    if (Math.abs(ratio - v2Ratio) <= 0.04) return 2;
    if (Math.abs(ratio - v1Ratio) <= 0.04) return 1;
    if (declared === 2 || declared === 1) return declared;
    return height / width > (v1Ratio + v2Ratio) / 2 ? 2 : 1;
}

export function resolveAtlas(width: number, height: number, declared?: 1 | 2): CodexAtlas {
    const version = inferSpriteVersion(width, height, declared);
    const rows = version === 2 ? CODEX_V2_ROWS : CODEX_V1_ROWS;
    if (width % CODEX_COLS !== 0) {
        throw new CodexPetFormatError(`图集宽度必须能被 ${CODEX_COLS} 整除`);
    }
    const cellW = width / CODEX_COLS;
    const cellH = height / rows;
    if (cellH <= 0 || Math.abs(cellH - Math.round(cellH)) > 0.51) {
        throw new CodexPetFormatError(`图集高度 ${height} 无法均分成 ${rows} 行`);
    }
    return {
        version,
        cols: CODEX_COLS,
        rows,
        cellW,
        cellH: Math.round(cellH),
        width,
        height,
        hasLookRows: version === 2,
    };
}

export function actionById(id: StandardActionId) {
    return STANDARD_ACTIONS.find((item) => item.id === id) ?? STANDARD_ACTIONS[0];
}

export function lookIndexFromDegrees(degrees: number): number {
    const normalized = ((degrees % 360) + 360) % 360;
    let best = 0;
    let bestDist = 360;
    for (let i = 0; i < LOOK_DEGREES.length; i++) {
        const dist = Math.min(Math.abs(normalized - LOOK_DEGREES[i]), 360 - Math.abs(normalized - LOOK_DEGREES[i]));
        if (dist < bestDist) {
            best = i;
            bestDist = dist;
        }
    }
    return best;
}

/** 屏幕坐标：+x 右、+y 下。000=上，090=右，180=下，270=左。死区内返回 null。 */
export function lookIndexFromVector(dx: number, dy: number, deadzone = 36): number | null {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
    if (Math.hypot(dx, dy) < deadzone) return null;
    const degrees = (Math.atan2(dx, -dy) * 180) / Math.PI;
    return lookIndexFromDegrees(degrees);
}

export function lookCell(index: number): { row: number; col: number } {
    const safe = ((index % 16) + 16) % 16;
    return { row: safe < 8 ? 9 : 10, col: safe % 8 };
}

export function isSpritesheetFileName(name: string): boolean {
    return /^(spritesheet|sprite-sheet)\.(webp|png)$/i.test(name.trim());
}

export function isPetManifestFileName(name: string): boolean {
    return /^pet\.json$/i.test(name.trim());
}

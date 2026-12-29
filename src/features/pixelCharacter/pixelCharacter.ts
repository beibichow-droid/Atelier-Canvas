import type { DirectionMedia } from '../eightDirections/eightDirections';
import type { HistoryItem } from '../../types';

export const PIXEL_BACKGROUNDS = [
    { color: '#ffffff', label: '白色' }, { color: '#00ff00', label: '绿色' },
    { color: '#0000ff', label: '蓝色' }, { color: '#800080', label: '紫色' },
] as const;
export type PixelCharacterDraft = {
    description: string; reference?: DirectionMedia; color: string; unarmed: boolean;
    modelId: string; resolution: string; group: string; savedApiKeyId: string;
};
export type PixelCharacterRecipe = {
    draft: PixelCharacterDraft; original: DirectionMedia; processed?: DirectionMedia;
    originalWidth: number; originalHeight: number;
};
export function parsePixelCharacterDraft(raw: string | null): PixelCharacterDraft {
    let value: Partial<PixelCharacterDraft> = {};
    try { value = JSON.parse(raw || '{}') || {}; } catch { /* Start with an empty draft. */ }
    const reference = value.reference;
    const stable = reference && (typeof reference.assetId === 'string' && reference.assetId || typeof reference.url === 'string' && /^(https?:|data:image\/|asset:)/.test(reference.url));
    return {
        description: typeof value.description === 'string' ? value.description.slice(0, 2000) : '',
        reference: stable ? { url: reference.url || '', assetId: reference.assetId, thumbnailUrl: reference.thumbnailUrl, name: reference.name } : undefined,
        color: PIXEL_BACKGROUNDS.some(item => item.color === value.color) ? value.color! : '#ffffff', unarmed: value.unarmed !== false,
        modelId: typeof value.modelId === 'string' ? value.modelId : '', resolution: typeof value.resolution === 'string' ? value.resolution : '1K',
        group: typeof value.group === 'string' ? value.group : 'auto', savedApiKeyId: typeof value.savedApiKeyId === 'string' ? value.savedApiKeyId : '',
    };
}
export function pixelCharacterPrompt(draft: PixelCharacterDraft): string {
    return [
        '制作一张可用于游戏的 2:1 身形像素角色动作表。',
        '参考图分工：第 1 张是版式与姿势样板，只从它读取每格的动作、朝向、轮廓节奏和位置，不沿用样板人物的服装身份。',
        draft.reference ? '第 2 张是角色身份图：将它的发型、服装配色、体态和标志性细节一致地应用到全部格子。' : '按照下面的角色描述设计同一个人物，并在所有帧中保持一致。',
        `角色描述：${draft.description.trim() || '以第 2 张角色图为准。'}`,
        '版式固定为正方形，8 列 × 4 行，共 32 格；目标精灵表为 256 × 256，每格 32 × 64。可在模型输出尺寸中等比放大，格子顺序、角色尺度、脚底基线及留白必须与第 1 张对应。',
        '逐格复现样板姿态，保持肢体完整且不越格；全部帧属于同一个角色，使用清晰、硬边的像素簇，不混入平滑插画或模糊纹理。',
        `底色统一为 ${draft.color}，所有格子的空白区连续铺满同一种纯色；不加渐变、投影或地面。`,
        draft.unarmed ? '双手空着，不生成武器、盾牌、工具或手持物；姿势按模板保留。' : '角色携带物按角色参考和描述处理，所有帧保持一致。',
        '只交付一张完整的精灵表，不画网格线、单元框、文字、编号、界面或水印。',
    ].join('\n\n');
}
/** Select a saved variant without replacing either original asset in its recipe. */
export function pixelCharacterVariant(item: HistoryItem, processed: boolean): HistoryItem {
    const recipe = item.pixelCharacter!;
    const media = processed && recipe.processed ? recipe.processed : recipe.original;
    const isProcessed = media === recipe.processed;
    return { ...item, url: media.url, originalUrl: media.url || undefined, _assetId: media.assetId, thumbnailUrl: media.thumbnailUrl,
        _ossRemoteUrl: media.assetId ? undefined : media.url, _ossThumbnailUrl: media.assetId ? undefined : media.thumbnailUrl,
        _globalOssUrlOnly: !media.assetId, ossUploaded: !media.assetId,
        width: isProcessed ? 256 : recipe.originalWidth, height: isProcessed ? 256 : recipe.originalHeight };
}
/** Pixel-centre sampling followed by a corner-connected colour matte; enclosed colours survive. */
export function processPixelCharacter(source: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
    const size = 256, pixels = size * size, output = new Uint8ClampedArray(pixels * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const offset = (Math.floor((y + .5) * height / size) * width + Math.floor((x + .5) * width / size)) * 4;
        output.set(source.subarray(offset, offset + 4), (y * size + x) * 4);
    }
    const red = output[0], green = output[1], blue = output[2], queue = new Int32Array(pixels), seen = new Uint8Array(pixels);
    queue[0] = 0; seen[0] = 1;
    let head = 0, tail = 1;
    const visit = (index: number) => { if (!seen[index]) { seen[index] = 1; queue[tail++] = index; } };
    while (head < tail) {
        const index = queue[head++], offset = index * 4;
        if ((output[offset] - red) ** 2 + (output[offset + 1] - green) ** 2 + (output[offset + 2] - blue) ** 2 > 80 ** 2) continue;
        output[offset + 3] = 0;
        if (index % size) visit(index - 1);
        if (index % size < size - 1) visit(index + 1);
        if (index >= size) visit(index - size);
        if (index < pixels - size) visit(index + size);
    }
    return output;
}

import { encodeDualAlphaPng } from '../dualAlpha/dualAlphaCore';
import { buildSpriteFrames, composeSpriteSheet, sampleSpriteColor, spriteFrame, spriteGif, spriteGroups, spriteProblem, spriteThumbnail, type SpriteDraft } from './spriteSheetAdjust';

export type SpriteRequest = { draft: SpriteDraft; source: Blob; mode: 'preview' | 'detail' | 'sample' | 'save' | 'gif'; index?: number; point?: { x: number; y: number } };
export type SpritePreview = { frames: { thumbnail: Blob; width: number; height: number }[]; blanks: number[]; duplicates: number[][] };
export type SpriteOutput = { blob: Blob; thumbnail: Blob; width: number; height: number; gif?: Blob };
const png = (image: { data: Uint8ClampedArray; width: number; height: number }) => encodeDualAlphaPng(image.data, image.width, image.height);
export async function renderSpriteAdjust(input: SpriteRequest, progress: (n: number) => void = () => {}) {
    const problem = spriteProblem(input.draft); if (problem) throw new Error(problem);
    const bitmap = await createImageBitmap(input.source);
    try {
        if (bitmap.width !== input.draft.source!.width || bitmap.height !== input.draft.source!.height) throw new Error('序列图原图与记录尺寸不符，请重新导入。');
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), context = canvas.getContext('2d', { willReadFrequently: true })!; context.drawImage(bitmap, 0, 0);
        const source = { data: context.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height }; canvas.width = canvas.height = 1; progress(15);
        if (input.mode === 'detail') { const frame = spriteFrame(source, input.draft, input.index ?? 0); return { blob: await png(frame), width: frame.width, height: frame.height }; }
        const frames = buildSpriteFrames(source, input.draft); progress(40);
        if (input.mode === 'sample') { const { x, y } = input.point!; return { color: sampleSpriteColor(frames, input.draft.selected, input.index ?? 0, x, y) }; }
        if (input.mode === 'preview') {
            const stats = await spriteGroups(frames), previews: SpritePreview['frames'] = [];
            for (const [i, frame] of frames.entries()) { previews.push({ thumbnail: await png(spriteThumbnail(frame, 128)), width: frame.width, height: frame.height }); progress(40 + (i + 1) / frames.length * 60); }
            return { frames: previews, ...stats } satisfies SpritePreview;
        }
        const sheet = composeSpriteSheet(frames, input.draft), blob = await png(sheet), thumbnail = await png(spriteThumbnail(sheet, 512)); progress(70);
        const gif = input.mode === 'gif' ? spriteGif(frames, input.draft) : undefined; progress(100);
        return { blob, thumbnail, width: sheet.width, height: sheet.height, gif } satisfies SpriteOutput;
    } finally { bitmap.close(); }
}
if (typeof self !== 'undefined') self.onmessage = async (event: MessageEvent<SpriteRequest>) => {
    try { self.postMessage(await renderSpriteAdjust(event.data, progress => self.postMessage({ progress }))); }
    catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
};

import { composerFrame, composerGrid, composerMatch, composerMatrix, type ComposerDraft, type ComposerLayer, type ComposerSlot } from './layerComposer';

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type ComposerImages = Partial<Record<ComposerSlot, CanvasImageSource & { width: number; height: number }>>;
export function hardenComposerMask(data: Uint8ClampedArray) {
    for (let p = 3; p < data.length; p += 4) data[p] = data[p] >= 128 ? 255 : 0;
}
/** Both the lightweight editor and original-size worker use the same drawing commands. */
export function paintComposerFrame(context: Context, draft: ComposerDraft, index: number, images: ComposerImages, layer: ComposerLayer,
    makeCanvas: (width: number, height: number) => HTMLCanvasElement | OffscreenCanvas, maskScale = 1) {
    const edit = composerFrame(draft, index), character = composerGrid(draft.inputs.character);
    const slice = (ctx: Context, slot: ComposerSlot) => {
        const input = draft.inputs[slot], image = images[slot], size = composerGrid(input);
        if (!image || !input.media || !size.width || !size.height) return;
        const n = slot === 'character' ? index : composerMatch(index, input), sx = image.width / input.media.width, sy = image.height / input.media.height;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(image, n % input.columns * size.width * sx, Math.floor(n / input.columns) * size.height * sy, size.width * sx, size.height * sy, 0, 0, size.width, size.height);
    };
    const draw = (slot: ComposerSlot) => {
        context.save();
        if (slot !== 'character') { const t = edit[slot], size = composerGrid(draft.inputs[slot]); if (!t.visible || !t.opacity) { context.restore(); return; } context.transform(...composerMatrix(t, size.width, size.height)); context.globalAlpha *= t.opacity; }
        slice(context, slot); context.restore();
    };
    if (layer === 'character' || layer === 'composite') draw('character');
    if (layer === 'weapon' || layer === 'composite') draw('weapon');
    if (layer === 'effect' || layer === 'composite') draw('effect');
    if ((layer === 'occlusion' || layer === 'composite') && edit.marks.length && character.width && character.height) {
        // Build a union mask first, then intersect it with character pixels once. Overlapping marks never accumulate alpha.
        const mask = makeCanvas(Math.max(1, Math.ceil(character.width * maskScale)), Math.max(1, Math.ceil(character.height * maskScale))), maskContext = mask.getContext('2d', { willReadFrequently: true }) as Context;
        maskContext.scale(mask.width / character.width, mask.height / character.height);
        maskContext.fillStyle = '#fff'; maskContext.strokeStyle = '#fff'; maskContext.lineCap = maskContext.lineJoin = 'round';
        for (const mark of edit.marks) {
            if (mark.kind === 'rect') maskContext.fillRect(mark.x, mark.y, mark.width, mark.height);
            else if (mark.points.length) {
                maskContext.lineWidth = mark.size; maskContext.beginPath(); maskContext.moveTo(mark.points[0].x, mark.points[0].y);
                for (const point of mark.points.slice(1)) maskContext.lineTo(point.x, point.y);
                if (mark.points.length === 1) { maskContext.arc(mark.points[0].x, mark.points[0].y, mark.size / 2, 0, Math.PI * 2); maskContext.fill(); } else maskContext.stroke();
            }
        }
        // Pixel selection must not tint character colours through partially covered mask edges.
        const pixels = maskContext.getImageData(0, 0, mask.width, mask.height); hardenComposerMask(pixels.data); maskContext.putImageData(pixels, 0, 0);
        maskContext.globalCompositeOperation = 'source-in'; slice(maskContext, 'character');
        context.drawImage(mask, 0, 0, mask.width, mask.height, 0, 0, character.width, character.height); mask.width = mask.height = 1;
    }
}

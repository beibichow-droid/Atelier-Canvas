import { COMPOSER_LAYERS, COMPOSER_SLOTS, MAX_COMPOSER_PIXELS, composerLayout, composerProblem, parseComposerDraft, type ComposerDraft } from './layerComposer';
import { paintComposerFrame, type ComposerImages } from './layerComposerPaint';

self.onmessage = async (event: MessageEvent<{ sources: Partial<Record<string, Blob>>; draft: ComposerDraft }>) => {
    const images: ComposerImages = {};
    try {
        const draft = parseComposerDraft(JSON.stringify(event.data.draft));
        for (const slot of COMPOSER_SLOTS) {
            const source = event.data.sources[slot]; if (!source) continue;
            const bitmap = await createImageBitmap(source); images[slot] = bitmap;
            if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > MAX_COMPOSER_PIXELS) throw new Error('输入图片超过 1677 万像素。');
            draft.inputs[slot].media = { ...draft.inputs[slot].media!, width: bitmap.width, height: bitmap.height };
        }
        const problem = composerProblem(draft); if (problem) throw new Error(problem);
        const layout = composerLayout(draft), layers: Record<string, { blob: Blob; thumbnail: Blob }> = {};
        const makeCanvas = (w: number, h: number) => new OffscreenCanvas(w, h);
        for (const [layerIndex, layer] of COMPOSER_LAYERS.entries()) {
            const sheet = makeCanvas(layout.width, layout.height), context = sheet.getContext('2d')!;
            for (let index = 0; index < layout.count; index++) {
                context.save(); context.translate(index % layout.columns * layout.box.width - layout.box.x, Math.floor(index / layout.columns) * layout.box.height - layout.box.y);
                paintComposerFrame(context, draft, index, images, layer, makeCanvas); context.restore();
                self.postMessage({ progress: Math.round((layerIndex + (index + 1) / layout.count) / 5 * 90) });
            }
            const ratio = Math.min(1, 512 / Math.max(sheet.width, sheet.height)), thumb = makeCanvas(Math.max(1, Math.round(sheet.width * ratio)), Math.max(1, Math.round(sheet.height * ratio)));
            const preview = thumb.getContext('2d')!; preview.imageSmoothingEnabled = false; preview.drawImage(sheet, 0, 0, thumb.width, thumb.height);
            layers[layer] = { blob: await sheet.convertToBlob({ type: 'image/png' }), thumbnail: await thumb.convertToBlob({ type: 'image/png' }) };
            sheet.width = sheet.height = thumb.width = thumb.height = 1;
        }
        self.postMessage({ layers, layout });
    } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
    finally { Object.values(images).forEach(image => (image as ImageBitmap).close()); }
};

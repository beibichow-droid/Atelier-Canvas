import Zip from 'jszip';
import { encodeDualAlphaPng } from '../dualAlpha/dualAlphaCore';
import { processStarterPixels, type StarterMatte, type StarterStats } from './starterCharacter';

export type StarterOutput = { stats: StarterStats; variants: { size: number; blob: Blob; width: number; height: number }[] };
type Request = { source: Blob; options: StarterMatte };
export async function renderStarter(input: Request, progress: (value: number) => void = () => {}): Promise<StarterOutput> {
    const bitmap = await createImageBitmap(input.source);
    try {
        if (bitmap.width * bitmap.height > 16777216) throw new Error('角色原图超过 1677 万像素，请缩小后重试。');
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), context = canvas.getContext('2d', { willReadFrequently: true })!; context.drawImage(bitmap, 0, 0); progress(15);
        const result = processStarterPixels({ data: context.getImageData(0, 0, bitmap.width, bitmap.height).data, width: bitmap.width, height: bitmap.height }, input.options), variants = [];
        for (const [index, variant] of result.variants.entries()) { variants.push({ size: variant.size, width: variant.image.width, height: variant.image.height, blob: await encodeDualAlphaPng(variant.image.data, variant.image.width, variant.image.height) }); progress(40 + (index + 1) / result.variants.length * 55); }
        return { stats: result.stats, variants };
    } finally { bitmap.close(); }
}
export async function archiveStarter(input: { files: { name: string; blob: Blob }[]; manifest: unknown }) {
    const zip = new Zip(); for (const file of input.files) zip.file(file.name, file.blob); zip.file('manifest.json', JSON.stringify(input.manifest, null, 2)); return { blob: await zip.generateAsync({ type: 'blob', compression: 'STORE' }) };
}
if (typeof self !== 'undefined') self.onmessage = async (event: MessageEvent<Request | { files: { name: string; blob: Blob }[]; manifest: unknown }>) => {
    try { self.postMessage('files' in event.data ? await archiveStarter(event.data) : await renderStarter(event.data, progress => self.postMessage({ progress }))); }
    catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
};

import { downloadWithFallback } from '../../utils/tauriDownloader';
import { encodeDualAlphaPng } from '../dualAlpha/dualAlphaCore';
import type { ProcessImage } from '../gameImageProcess/gameImageProcess';
import { acceptsHue, assetPath, effectAssetUrl, effectFileName, shiftHue, type EffectAsset, type EffectFormat } from './effectLibrary';

export async function pixelsFromBlob(blob: Blob): Promise<ProcessImage> {
    const bitmap = await createImageBitmap(blob);
    const { width, height } = bitmap;
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) { bitmap.close(); throw new Error('无法读取特效像素。'); }
    context.drawImage(bitmap, 0, 0);
    const data = context.getImageData(0, 0, width, height).data;
    bitmap.close(); canvas.width = canvas.height = 1;
    return { data, width, height };
}

export async function materializeEffect(title: string, asset: EffectAsset, format: EffectFormat, hue = 0) {
    const blob = await downloadWithFallback(effectAssetUrl(assetPath(asset, format)));
    const name = effectFileName(title, asset.id, format);
    if (!acceptsHue(format) || !hue) return { blob, name };
    const colored = shiftHue(await pixelsFromBlob(blob), hue);
    return { blob: await encodeDualAlphaPng(colored.data, colored.width, colored.height), name };
}

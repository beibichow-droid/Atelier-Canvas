import { parseGIF, decompressFrame } from 'gifuct-js';
import { GIF_FRAME_LIMIT, GIF_PIXEL_LIMIT } from './gifMerge';

function checkGifBlocks(bytes: Uint8Array) {
    const width = bytes[6] | bytes[7] << 8, height = bytes[8] | bytes[9] << 8;
    if (!width || !height || width * height > 16777216 || width > 16384 || height > 16384) throw new Error('GIF 尺寸超过处理预算。');
    let cursor = 13, count = 0;
    const skip = (size: number) => { cursor += size; if (cursor > bytes.length) throw new Error('GIF 数据被截断，请重新选择完整文件。'); };
    const blocks = () => { while (true) { if (cursor >= bytes.length) throw new Error('GIF 数据块不完整。'); const size = bytes[cursor++]; if (!size) break; skip(size); } };
    if (bytes[10] & 128) skip(3 * (1 << ((bytes[10] & 7) + 1)));
    while (cursor < bytes.length) {
        const code = bytes[cursor++]; if (code === 0x3b) return;
        if (code === 0x21) { const label = bytes[cursor++]; if (![0xf9, 0xff, 0xfe, 0x01].includes(label)) throw new Error('GIF 包含无法识别的扩展块。'); blocks(); }
        else if (code === 0x2c) {
            skip(9); const packed = bytes[cursor - 1]; if (packed & 128) skip(3 * (1 << ((packed & 7) + 1))); skip(1); blocks();
            count++; if (count > GIF_FRAME_LIMIT || count * width * height > GIF_PIXEL_LIMIT) throw new Error('GIF 帧数或总像素超过处理预算。');
        } else throw new Error('GIF 块结构损坏。');
    }
    throw new Error('GIF 缺少完整的结束标记。');
}
export function inspectGif(bytes: ArrayBuffer) {
    const signature = String.fromCharCode(...new Uint8Array(bytes, 0, Math.min(6, bytes.byteLength)));
    if (!/^GIF8[79]a$/.test(signature) || bytes.byteLength < 14 || bytes.byteLength > 36 * 1024 * 1024) throw new Error('GIF 文件无效或超过 36 MB。');
    // Bound the permissive third-party parser before it allocates frames or encounters an unknown extension.
    checkGifBlocks(new Uint8Array(bytes));
    const parsed = parseGIF(bytes), frames = parsed.frames.filter(frame => 'image' in frame), { width, height } = parsed.lsd;
    if (!width || !height || width * height > 16777216 || width > 16384 || height > 16384 || !frames.length || frames.length > GIF_FRAME_LIMIT || width * height * frames.length > GIF_PIXEL_LIMIT) throw new Error('GIF 尺寸或帧数超过处理预算，最多 300 帧、4800 万总像素。');
    for (const frame of frames) { const d = frame.image.descriptor; if (!d.width || !d.height || d.left + d.width > width || d.top + d.height > height || frame.image.data.minCodeSize < 2 || frame.image.data.minCodeSize > 8 || !frame.image.data.blocks.length) throw new Error('GIF 帧区域或压缩数据损坏。'); }
    let repeat = -1;
    for (const frame of parsed.frames) if ('application' in frame && /^(NETSCAPE2\.0|ANIMEXTS1\.0)$/.test(frame.application.id)) { const b = frame.application.blocks; if (b.length >= 3 && b[0] === 1) repeat = b[1] | b[2] << 8; }
    return { parsed, frames, width, height, repeat };
}
// gifuct provides LZW/interlace patches; compose complete display frames before any sorting.
export function* decodeGifFrames(info: ReturnType<typeof inspectGif>) {
    const { parsed, width, height } = info, background = parsed.gct?.[parsed.lsd.backgroundColorIndex] || [0, 0, 0], transparent = info.frames[0].gce?.extras.transparentColorGiven === true;
    let canvas = new Uint8ClampedArray(width * height * 4);
    if (!transparent) for (let p = 0; p < canvas.length; p += 4) canvas.set([...background, 255], p);
    for (const frame of info.frames) {
        const patch = decompressFrame(frame, parsed.gct, true), d = patch.dims, previous = patch.disposalType === 3 ? new Uint8ClampedArray(canvas) : null;
        if (!patch.patch || patch.patch.length !== d.width * d.height * 4) throw new Error('GIF 帧无法完整解码。');
        for (let y = 0; y < d.height; y++) for (let x = 0; x < d.width; x++) { const at = (y * d.width + x) * 4; if (patch.patch[at + 3]) canvas.set(patch.patch.subarray(at, at + 4), ((d.top + y) * width + d.left + x) * 4); }
        yield { width, height, data: new Uint8ClampedArray(canvas), delay: patch.delay || 100 };
        if (previous) canvas = previous;
        else if (patch.disposalType === 2) { const color = transparent || frame.gce?.extras.transparentColorGiven ? [0, 0, 0, 0] : [...background, 255]; for (let y = d.top; y < d.top + d.height; y++) for (let x = d.left; x < d.left + d.width; x++) canvas.set(color, (y * width + x) * 4); }
    }
}

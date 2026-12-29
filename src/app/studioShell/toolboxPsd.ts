import { buildLayerIdBlock, buildTypeToolBlock, type PsdTextSpec } from './toolboxPsdText';

export type { PsdTextSpec };

type PsdLayer = {
    name: string;
    pixels: Uint8ClampedArray;
    opacity: number;
    visible: boolean;
    bounds?: { x: number; y: number; width: number; height: number };
    text?: PsdTextSpec;
};

function writer() {
    const bytes: number[] = [];
    const u8 = (value: number) => bytes.push(value & 255);
    const u16 = (value: number) => bytes.push((value >> 8) & 255, value & 255);
    const i16 = (value: number) => u16(value < 0 ? 0x10000 + value : value);
    const u32 = (value: number) => bytes.push((value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255);
    const ascii = (text: string) => { for (let i = 0; i < text.length; i += 1) u8(text.charCodeAt(i)); };
    const raw = (data: Uint8Array) => { for (let i = 0; i < data.length; i += 1) u8(data[i]); };
    return { u8, u16, i16, u32, ascii, raw, bytes: () => Uint8Array.from(bytes) };
}

function u16bytes(value: number) {
    return Uint8Array.from([(value >> 8) & 255, value & 255]);
}

function i16bytes(value: number) {
    return u16bytes(value < 0 ? 0x10000 + value : value);
}

function u32bytes(value: number) {
    return Uint8Array.from([(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]);
}

function pascalName(name: string) {
    const raw = Array.from(name || 'Layer').map((ch) => (ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) <= 126 ? ch : '_')).join('').slice(0, 31);
    const data = [raw.length];
    for (let i = 0; i < raw.length; i += 1) data.push(raw.charCodeAt(i));
    while (data.length % 4 !== 0) data.push(0);
    return Uint8Array.from(data);
}

function unicodeName(name: string) {
    const chars = Array.from(name || '图层');
    const payload = writer();
    payload.u32((name || '图层').length);
    for (const ch of chars) {
        const code = ch.codePointAt(0) || 0;
        if (code > 0xffff) {
            const rest = code - 0x10000;
            payload.u16(0xd800 + (rest >> 10));
            payload.u16(0xdc00 + (rest & 0x3ff));
        } else payload.u16(code);
    }
    const body = payload.bytes();
    const block = writer();
    block.ascii('8BIM');
    block.ascii('luni');
    block.u32(body.length);
    block.raw(body);
    if (body.length % 2) block.u8(0);
    return block.bytes();
}

function channelPlane(pixels: Uint8ClampedArray, channel: number, header: boolean) {
    const count = pixels.length / 4;
    const out = new Uint8Array((header ? 2 : 0) + count);
    if (header) { out[0] = 0; out[1] = 0; }
    for (let i = 0; i < count; i += 1) out[(header ? 2 : 0) + i] = pixels[i * 4 + channel];
    return out;
}

/** RGBA 图层可按整张画布写入，也可用裁切后的实际像素和原图偏移。 */
export function encodeLayeredPsd(width: number, height: number, layers: PsdLayer[], composite: Uint8ClampedArray) {
    const records: Uint8Array[] = [];
    const planes: Uint8Array[] = [];
    let infoLength = 2;
    let textIndex = 0;
    for (let layerIndex = 0; layerIndex < layers.length; layerIndex += 1) {
        const layer = layers[layerIndex];
        const channels = [
            { id: -1, data: channelPlane(layer.pixels, 3, true) },
            { id: 0, data: channelPlane(layer.pixels, 0, true) },
            { id: 1, data: channelPlane(layer.pixels, 1, true) },
            { id: 2, data: channelPlane(layer.pixels, 2, true) },
        ];
        const rec = writer();
        const box = layer.bounds || { x: 0, y: 0, width, height };
        if (layer.pixels.length !== box.width * box.height * 4) throw new Error('PSD 图层尺寸与像素数量不一致');
        rec.u32(box.y); rec.u32(box.x); rec.u32(box.y + box.height); rec.u32(box.x + box.width);
        rec.u16(channels.length);
        for (const channel of channels) { rec.i16(channel.id); rec.u32(channel.data.length); }
        rec.ascii('8BIM'); rec.ascii('norm');
        rec.u8(Math.round(Math.min(1, Math.max(0, layer.opacity)) * 255));
        rec.u8(0); rec.u8(layer.visible ? 0 : 2); rec.u8(0);
        const extra = writer();
        extra.u32(0); extra.u32(0);
        extra.raw(pascalName(layer.name));
        extra.raw(unicodeName(layer.name));
        extra.raw(buildLayerIdBlock(layerIndex + 1));
        if (layer.text) {
            extra.raw(buildTypeToolBlock(layer.text, textIndex));
            textIndex += 1;
        }
        const extraBytes = extra.bytes();
        rec.u32(extraBytes.length);
        rec.raw(extraBytes);
        const record = rec.bytes();
        records.push(record);
        infoLength += record.length;
        for (const channel of channels) { planes.push(channel.data); infoLength += channel.data.length; }
    }
    const pad = infoLength % 2 ? 1 : 0;
    const header = writer();
    header.ascii('8BPS');
    header.u16(1);
    for (let i = 0; i < 6; i += 1) header.u8(0);
    header.u16(4);
    header.u32(height);
    header.u32(width);
    header.u16(8);
    header.u16(3);
    header.u32(0);
    header.u32(0);
    header.u32(4 + infoLength + pad + 4);
    // Negative layer count declares the fourth merged channel as transparency.
    const parts = [header.bytes(), u32bytes(infoLength + pad), i16bytes(-layers.length), ...records, ...planes];
    if (pad) parts.push(Uint8Array.from([0]));
    parts.push(u32bytes(0), u16bytes(0));
    for (const channel of [0, 1, 2, 3]) parts.push(channelPlane(composite, channel, false));
    const size = parts.reduce((total, part) => total + part.length, 0);
    const out = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) { out.set(part, offset); offset += part.length; }
    return new Blob([out], { type: 'image/vnd.adobe.photoshop' });
}

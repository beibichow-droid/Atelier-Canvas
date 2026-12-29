import { describe, expect, it } from 'vitest';
import { encodeLayeredPsd } from './toolboxPsd';

describe('layered PSD compatibility', () => {
    it('declares merged transparency so a cutout-only document keeps an Alpha channel', async () => {
        const pixels = new Uint8ClampedArray([255, 80, 30, 255, 0, 0, 0, 0]);
        const bytes = Buffer.from(await encodeLayeredPsd(2, 1, [
            { name: '目标', pixels, opacity: 1, visible: true },
        ], pixels).arrayBuffer());
        expect(bytes.subarray(0, 4).toString()).toBe('8BPS');
        expect(bytes.readUInt16BE(12)).toBe(4);
        expect(bytes.readInt16BE(42)).toBe(-1);
        expect([...bytes.subarray(-2)]).toEqual([255, 0]);
    });
    it('encodes Chinese and supplementary Unicode layer names with the correct UTF-16 length', async () => {
        const name = '人物 🌸';
        const pixels = new Uint8ClampedArray([1, 2, 3, 255]);
        const bytes = Buffer.from(await encodeLayeredPsd(1, 1, [{ name, pixels, opacity: 1, visible: true }], pixels).arrayBuffer());
        const block = bytes.indexOf(Buffer.from('8BIMluni'));
        const units = bytes.readUInt32BE(block + 12);
        expect(units).toBe(name.length);
        const decoded = Array.from({ length: units }, (_, i) => String.fromCharCode(bytes.readUInt16BE(block + 16 + i * 2))).join('');
        expect(decoded).toBe(name);
    });
    it('writes a trimmed layer at its source position with channels sized to the crop', async () => {
        const width = 8, height = 6, pixels = new Uint8ClampedArray(2 * 3 * 4).fill(255);
        const bytes = Buffer.from(await encodeLayeredPsd(width, height, [{
            name: '前爪', pixels, opacity: 1, visible: true, bounds: { x: 4, y: 2, width: 2, height: 3 },
        }], new Uint8ClampedArray(width * height * 4)).arrayBuffer());
        expect([44, 48, 52, 56].map(offset => bytes.readInt32BE(offset))).toEqual([2, 4, 5, 6]);
        expect(bytes.readUInt32BE(64)).toBe(2 + 2 * 3);
    });
    it('writes editable Photoshop TySh and lyid blocks for text layers', async () => {
        const pixels = new Uint8ClampedArray([255, 255, 255, 255]);
        const text = '你的辩护词\n第二行简介';
        const bytes = Buffer.from(await encodeLayeredPsd(100, 100, [{
            name: '剧情标题',
            pixels,
            opacity: 1,
            visible: true,
            bounds: { x: 10, y: 20, width: 1, height: 1 },
            text: {
                text,
                fontPostScriptName: 'MicrosoftYaHei-Bold',
                fontSize: 42,
                leading: 58,
                color: [255, 255, 255, 255],
                x: 73,
                y: 980,
                justification: 'center',
                fauxBold: true,
            },
        }], new Uint8ClampedArray(100 * 100 * 4)).arrayBuffer());

        const lyidIdx = bytes.indexOf(Buffer.from('8BIMlyid'));
        expect(lyidIdx).toBeGreaterThan(0);
        expect(bytes.readUInt32BE(lyidIdx + 12)).toBe(1);

        const tyshIdx = bytes.indexOf(Buffer.from('8BIMTySh'));
        expect(tyshIdx).toBeGreaterThan(0);
        const bodyStart = tyshIdx + 12;
        expect(bytes.readUInt16BE(bodyStart)).toBe(1);
        expect(bytes.readDoubleBE(bodyStart + 2 + 4 * 8)).toBe(73);
        expect(bytes.readDoubleBE(bodyStart + 2 + 5 * 8)).toBe(980);
        const blockStr = bytes.subarray(bodyStart).toString('latin1');
        expect(blockStr).toContain('/Justification 2');
        expect(blockStr).toContain('/FontSize 42.00');
        expect(blockStr).toContain('/Leading 58.00');
        expect(blockStr).toContain('/AutoLeading false');
        expect(blockStr).toContain('/FauxBold true');
    });
});

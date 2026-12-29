import { describe, expect, it } from 'vitest';
import { createLut3D } from '../lut3dCore';
import { parseCubeFile } from '../lutCubeParser';
import { serializeCubeFile } from '../lutCubeSerialize';

describe('serializeCubeFile', () => {
    it('round-trips a tiny identity LUT', () => {
        const lut = createLut3D(2);
        let i = 0;
        for (let b = 0; b < 2; b++) {
            for (let g = 0; g < 2; g++) {
                for (let r = 0; r < 2; r++) {
                    lut.data[i++] = r;
                    lut.data[i++] = g;
                    lut.data[i++] = b;
                }
            }
        }
        const parsed = parseCubeFile(serializeCubeFile(lut, 'identity'));
        expect(parsed.size).toBe(2);
        expect(Array.from(parsed.data)).toEqual(Array.from(lut.data));
    });
});

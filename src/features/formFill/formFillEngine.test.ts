import { describe, expect, it } from 'vitest';
import { splitFormFillRows } from './formFillEngine';
import { buildFormFillImagePrompt, buildFormFillTextPrompt } from './formFillService';

describe('formFill engine & prompts', () => {
    it('splits English and Chinese text cleanly in single and stacked modes', () => {
        expect(splitFormFillRows('TOMATO', 'single')).toEqual(['TOMATO']);
        expect(splitFormFillRows('TOMATO', 'stacked')).toEqual(['TOM', 'ATO']);
        expect(splitFormFillRows('形态填充', 'stacked')).toEqual(['形态', '填充']);
        expect(splitFormFillRows('HELLO WORLD', 'stacked')).toEqual(['HELLO', 'WORLD']);
    });

    it('builds exact Form Fill 3D text physics prompt and 2-image organic molding prompt', () => {
        const textPrompt = buildFormFillTextPrompt({
            rows: ['TOMATO'],
            fgColor: '#F50A0A',
            materialId: 'custom',
            customMaterial: 'Tomato',
            moldLabel: '番茄',
            gapWidth: 8,
        });
        expect(textPrompt).toContain('EXACTLY 6 standalone characters');
        expect(textPrompt).toContain('"Tomato"');
        expect(textPrompt).toContain('completely transparent background (PNG alpha channel)');

        const imgPrompt = buildFormFillImagePrompt();
        expect(imgPrompt).toContain('Reference Image 1');
        expect(imgPrompt).toContain('Reference Image 2');
        expect(imgPrompt).toContain('completely transparent background (PNG alpha channel)');
    });
});

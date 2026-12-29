import { describe, expect, it } from 'vitest';
import { buildBlueprintSvgString, computeBlueprintDiff, resolveCameraForPreset } from './blueprintEngine';
import { buildBlueprintRenderPrompt, parseSpatialJsonToScene } from './blueprintService';
import { BLUEPRINT_PALETTES, STARTER_BLUEPRINT_SCENES } from './blueprintTypes';

describe('blueprintEngine & blueprintService', () => {
    it('parses spatial JSON from vision model and clamps invalid bounds', () => {
        const raw = '```json\n{"room":{"width":5,"depth":4.2,"height":3},"camera":{"x":2.5,"z":3.8,"yawDeg":10},"openings":[{"kind":"window","wall":"north","offset":0.5,"width":1.6}],"items":[{"name":"扶手椅","category":"armchair","x":2.1,"z":2.2,"width":0.9,"depth":0.85,"height":0.82,"rotation":45,"photoBbox":[100,200,400,600]}]}\n```';
        const scene = parseSpatialJsonToScene(raw);
        expect(scene.room.width).toBe(5);
        expect(scene.room.openings).toHaveLength(1);
        expect(scene.items).toHaveLength(1);
        expect(scene.items[0].name).toBe('扶手椅');
        expect(scene.items[0].photoBbox).toEqual([100, 200, 400, 600]);
    });

    it('computes deterministic spatial diffs including moved, rotated, added, removed, and opposite view', () => {
        const base = STARTER_BLUEPRINT_SCENES[0].scene;
        const edited = {
            ...base,
            items: [
                ...base.items.slice(0, -1).map((item, idx) => (idx === 2 ? { ...item, x: item.x + 0.8, rotation: item.rotation + 45 } : item)),
                { id: 'new-plant', name: '绿植', category: 'plant' as const, x: 1.0, z: 1.0, width: 0.5, depth: 0.5, height: 1.2, elevation: 0, rotation: 0, visible: true, locked: false },
            ],
        };
        const diff = computeBlueprintDiff(base, edited, 'opposite');
        expect(diff.hasChanges).toBe(true);
        expect(diff.summary).toContain('OPPOSITE wall');
        expect(diff.summary).toContain('Removed "蘑菇台灯"');
        expect(diff.summary).toContain('Added new "绿植"');
        expect(diff.summary).toContain('moved from');
        expect(diff.summary).toContain('rotated from');
    });

    it('exports valid standalone SVG blueprint and builds three-image render prompts', () => {
        const scene = STARTER_BLUEPRINT_SCENES[0].scene;
        const svg = buildBlueprintSvgString(scene, BLUEPRINT_PALETTES.bw, { includeCamera: true });
        expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
        expect(svg).toContain('id="architectural-shell"');
        expect(svg).toContain('id="camera-cone"');

        const opp = resolveCameraForPreset(scene, 'opposite');
        expect(opp.preset).toBe('opposite');

        const prompt = buildBlueprintRenderPrompt({
            cameraPreset: 'photo',
            cameraDesc: 'camera at (1.1m, 3.9m)',
            diffSummary: 'Moved chair',
            instruction: 'warm sunset light',
        });
        expect(prompt).toContain('IMAGE 1');
        expect(prompt).toContain('IMAGE 2');
        expect(prompt).toContain('IMAGE 3');
        expect(prompt).toContain('warm sunset light');
    });
});

import { describe, expect, it } from 'vitest';
import {
    buildQueuedEditPrompt,
    normalizeRectToBox1000,
    parseDetectedSegmentsJson,
} from './smartObjectEngine';
import type { DetectedSegment, SegmentEditOp } from './smartObjectTypes';

describe('smartObjectEdit engine', () => {
    it('parses vision JSON bounding boxes, filters full-frame backgrounds & tiny noise, and sorts large-to-small', () => {
        const raw = '```json\n[\n'
            + '  {"label": "Background", "box_2d": [0, 0, 1000, 1000], "priority": 4},\n'
            + '  {"label": "口红", "box_2d": [558, 630, 731, 686], "priority": 2},\n'
            + '  {"label": "黑猫", "box_2d": [370, 404, 781, 977], "priority": 1},\n'
            + '  {"label": "噪点", "box_2d": [10, 10, 15, 15], "priority": 5}\n'
            + ']\n```';
        const segs = parseDetectedSegmentsJson(raw);
        expect(segs).toHaveLength(2);
        // Larger object first so smaller foreground object sits on top in DOM
        expect(segs[0].label).toBe('黑猫');
        expect(segs[1].label).toBe('口红');
    });

    it('builds structured multi-op prompt covering edit, recolor, remove, and move/rotate', () => {
        const cat: DetectedSegment = { id: 's1', label: '黑猫', box: [370, 404, 781, 977], priority: 1 };
        const ops: SegmentEditOp[] = [
            { id: 'op1', kind: 'prompt', segment: cat, prompt: '戴上红色墨镜' },
            { id: 'op2', kind: 'color', segment: cat, hex: '#10B981' },
            { id: 'op3', kind: 'remove', segment: cat },
            { id: 'op4', kind: 'move', segment: cat, targetBox: [200, 100, 600, 600], rotationDeg: 15 },
        ];
        const prompt = buildQueuedEditPrompt(ops, '整体色调更暖一些');
        expect(prompt).toContain('戴上红色墨镜');
        expect(prompt).toContain('#10B981');
        expect(prompt).toContain('Completely remove');
        expect(prompt).toContain('rotated by 15 degrees');
        expect(prompt).toContain('整体色调更暖一些');
    });

    it('normalizes manual marquee coordinates into 0..1000 box', () => {
        expect(normalizeRectToBox1000(0.6, 0.4, 0.2, 0.8)).toEqual([400, 200, 800, 600]);
    });
});

import { describe, expect, it } from 'vitest';
import { pickCanvasAgentTaskCoverUrl, planCanvasAgentParallelPlacement, planCanvasAgentTaskShape, ELEMENT_X_GAP, ELEMENT_Y_GAP } from '../canvasAgentTaskShape';

describe('canvasAgentTaskShape', () => {
    it('uses the first public reference as cover and sits beside the source', () => {
        const plan = planCanvasAgentTaskShape({
            referenceUrls: ['local-asset://asset-1', 'https://cdn.example.com/images/cat.png'],
            source: { id: 'src', x: 100, y: 40, width: 200, height: 240 },
        });
        expect(plan.coverImageUrl).toBe('https://cdn.example.com/images/cat.png');
        expect(plan.x).toBe(100 + 200 + ELEMENT_X_GAP);
        expect(plan.y).toBe(40);
        expect(plan.taskText).toBe('生成中');
    });

    it('skips local-asset covers so the card is not a blank skeleton', () => {
        expect(pickCanvasAgentTaskCoverUrl(['local-asset://asset-1'])).toBe('');
        expect(pickCanvasAgentTaskCoverUrl(['https://cdn.example.com/foo%.png'])).toBe('');
        expect(planCanvasAgentTaskShape({ referenceUrls: ['local-asset://asset-1'] }).x).toBeUndefined();
    });

    it('chains parallel tasks in one row with the standard gap', () => {
        const source = { id: 'src', x: 100, y: 40, width: 200, height: 240 };
        const second = planCanvasAgentTaskShape({
            referenceUrls: ['https://cdn.example.com/images/cat.png'],
            source,
            parallelIndex: 1,
        });
        const fourth = planCanvasAgentTaskShape({
            referenceUrls: ['https://cdn.example.com/images/cat.png'],
            source,
            parallelIndex: 3,
        });
        expect(second.x).toBe(100 + 200 + ELEMENT_X_GAP + (250 + ELEMENT_X_GAP));
        expect(second.y).toBe(40);
        expect(fourth.x).toBe(100 + 200 + ELEMENT_X_GAP + 3 * (250 + ELEMENT_X_GAP));
        expect(fourth.y).toBe(40);
        expect(planCanvasAgentParallelPlacement({
            origin: { x: 0, y: 0 },
            cell: { width: 1024, height: 1024 },
            index: 1,
        })).toEqual({ x: 1024 + ELEMENT_X_GAP, y: 0 });
        expect(planCanvasAgentParallelPlacement({
            origin: { x: 0, y: 0 },
            cell: { width: 250, height: 250 },
            index: 5,
        })).toEqual({ x: 0, y: 250 + ELEMENT_Y_GAP });
    });
});

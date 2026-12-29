import { expect, it } from 'vitest';
import { createStoryboardNodeServices } from '../createStoryboardNodeServices';
import { CANVAS_NODE_CONTENT_KEYS } from '../../../components/nodes/CanvasNodeContentServices';

it('projects public storyboard capabilities only and preserves callback identity', () => {
    const capabilities = Object.fromEntries(CANVAS_NODE_CONTENT_KEYS.storyboard.map(key => [key, () => key]));
    const source = { ...capabilities, startVideoPolling: () => {}, storyboardTaskMapRef: {}, createStoryboardFromAnalysisResult: () => {} };
    type Args = Parameters<typeof createStoryboardNodeServices>;
    const result = createStoryboardNodeServices(source as unknown as Args[0], source as unknown as Args[1], { generateChartBatch: capabilities.generateChartBatch, chartArtStyles: [] } as unknown as Args[2]);
    expect(Object.keys(result).sort()).toEqual([...CANVAS_NODE_CONTENT_KEYS.storyboard].sort());
    for (const key of CANVAS_NODE_CONTENT_KEYS.storyboard) if (key !== 'chartArtStyles') expect(result[key]).toBe(capabilities[key]);
});


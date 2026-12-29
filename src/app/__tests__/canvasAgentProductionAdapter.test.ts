import { describe, expect, it } from 'vitest';
import { resolveAgentGenerateNode } from '../canvasAgent/canvasAgentProductionAdapter';
import type { CanvasNode } from '../../types';

function node(id: string, prompt = ''): CanvasNode {
    return { id, type: 'gen-image', nodeName: id, x: 0, y: 0, width: 200, height: 200, prompt, settings: {} };
}

describe('resolveAgentGenerateNode', () => {
    it('refuses to send when the canvas node still has no prompt', () => {
        expect(resolveAgentGenerateNode(node('g1'), [node('g1')])).toBeNull();
    });

    it('writes the incoming prompt onto the live canvas node before generate', () => {
        const ready = resolveAgentGenerateNode(
            { ...node('g1'), prompt: '9:16竖版动漫海报，顶部标题这岛有幻兽' },
            [node('g1')],
        );
        expect(ready).toMatchObject({
            id: 'g1',
            prompt: '9:16竖版动漫海报，顶部标题这岛有幻兽',
        });
    });
});

import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import {
    buildProductionAgentBrief,
    buildProductionCenterSuggestions,
    formatProductionCanvasSummary,
    summarizeProductionCanvas,
} from '../productionCenterAssistant';

function node(id: string, type: CanvasNode['type'], previewType?: CanvasNode['previewType']): CanvasNode {
    return { id, type, x: 0, y: 0, width: 100, height: 100, previewType };
}

describe('productionCenterAssistant', () => {
    it('summarizes canvas media and ignores missing selected ids', () => {
        const summary = summarizeProductionCanvas([
            node('image-1', 'input-image'),
            node('video-1', 'video-input'),
            node('copy-1', 'text-node'),
            node('preview-1', 'preview', 'image'),
        ], ['image-1', 'copy-1', 'missing']);

        expect(summary).toEqual({
            nodeCount: 4,
            selectedCount: 2,
            imageCount: 2,
            videoCount: 1,
            audioCount: 0,
            textCount: 1,
        });
        expect(formatProductionCanvasSummary(summary)).toContain('已选中 2 个');
    });

    it('puts the current selection first when suggesting actions', () => {
        const suggestions = buildProductionCenterSuggestions({
            nodeCount: 3,
            selectedCount: 2,
            imageCount: 2,
            videoCount: 0,
            audioCount: 0,
            textCount: 1,
        });
        expect(suggestions).toHaveLength(3);
        expect(suggestions[0].id).toBe('selected-best-path');
        expect(suggestions.some((item) => item.id === 'image-series')).toBe(true);
    });

    it('adds canvas-aware execution guidance to a natural-language goal', () => {
        const brief = buildProductionAgentBrief(' 做三版海报 ', {
            nodeCount: 5,
            selectedCount: 2,
            imageCount: 2,
            videoCount: 0,
            audioCount: 0,
            textCount: 1,
        });
        expect(brief).toContain('做三版海报');
        expect(brief).toContain('当前选中的 2 个素材');
        expect(brief).toContain('connect_nodes');
        expect(brief).toContain('禁止只建节点不连线');
        expect(brief).toContain('高风险操作');
    });

    it('requires connecting existing canvas images even when nothing is selected', () => {
        const brief = buildProductionAgentBrief('角色加精灵出海报', {
            nodeCount: 3,
            selectedCount: 0,
            imageCount: 3,
            videoCount: 0,
            audioCount: 0,
            textCount: 0,
        });
        expect(brief).toContain('不要求节点名叫「参考图N」');
        expect(brief).toContain('connect_multi_refs');
        expect(brief).not.toContain('节点关系');
    });
});

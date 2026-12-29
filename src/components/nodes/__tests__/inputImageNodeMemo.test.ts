import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../../types';
import { areInputImageNodePropsEqual, type InputImageNodeMemoProps } from '../inputImageNodeMemo';

const node: CanvasNode = { id: 'image', type: 'input-image', x: 0, y: 0, width: 300, height: 200,
    content: 'data:image/png;base64,fixture', settings: { progress: 10 } };
const props = (): InputImageNodeMemoProps => ({ node, isDark: true, selectedNodeId: 'image' });

describe('input image memo configuration boundary', () => {
    it.each(['apiConfigs', 'visibleImageConfigs', 'expandImageConfigs'] as const)(
        'refreshes when only %s changes', key => {
            const before = { ...props(), [key]: [] };
            expect(areInputImageNodePropsEqual(before, { ...before, [key]: [{ id: 'new-config' }] })).toBe(false);
            expect(areInputImageNodePropsEqual(before, { ...before })).toBe(true);
        },
    );
    it('refreshes when only the global API key changes', () => {
        expect(areInputImageNodePropsEqual({ ...props(), globalApiKey: 'old' }, { ...props(), globalApiKey: 'new' })).toBe(false);
    });
    it('refreshes when the material tree changes or is cleared, without invalidating stable trees', () => {
        const before = { ...props(), materialLibraryTree: { id: 'library', children: [] } };
        expect(areInputImageNodePropsEqual(before, { ...before })).toBe(true);
        expect(areInputImageNodePropsEqual(before, { ...before, materialLibraryTree: { ...before.materialLibraryTree } })).toBe(false);
        expect(areInputImageNodePropsEqual(before, { ...before, materialLibraryTree: null })).toBe(false);
    });
    it('still skips progress-only node updates', () => {
        expect(areInputImageNodePropsEqual(props(), { ...props(), node: { ...node, settings: { progress: 20 } } })).toBe(true);
    });
    it('still skips selection changes between other nodes', () => {
        expect(areInputImageNodePropsEqual({ ...props(), selectedNodeId: 'other-a' }, { ...props(), selectedNodeId: 'other-b' })).toBe(true);
        expect(areInputImageNodePropsEqual(props(), { ...props(), selectedNodeId: 'other-b' })).toBe(false);
    });
    it('does not let progress suppression hide a simultaneous configuration update', () => {
        expect(areInputImageNodePropsEqual({ ...props(), globalApiKey: 'old' }, {
            ...props(), globalApiKey: 'new', node: { ...node, settings: { progress: 20 } },
        })).toBe(false);
    });
});

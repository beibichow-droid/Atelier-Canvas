import { expect, it } from 'vitest';
import type { CanvasNode, NodeGroup } from '../../types';
import { collectNodeResidency, type NodeResidencyInput } from './nodeResidencyPolicy';
import { nodeNeedsFullToolUi } from '../../utils/canvasNodeToolActivity';

const node = (id: string, settings = {}): CanvasNode => ({ id, type: 'input-image', x: 0, y: 0, width: 100, height: 100, settings });
const input = (patch: Partial<NodeResidencyInput> = {}): NodeResidencyInput => ({
    nodes: [node('a'), node('b'), node('c')], groups: [], selectedNodeId: null,
    selectedNodeIds: new Set(), connectingNodeIds: new Set(), dragNodeId: null, resizingNodeId: null,
    editingNodeId: null, ...patch,
});
it('derives selection, connecting and gestures immediately without retaining graph neighbours', () => {
    expect([...collectNodeResidency(input({ selectedNodeId: 'a', connectingNodeIds: new Set(['b']) }))]).toEqual(['b', 'a']);
    expect(collectNodeResidency(input({ dragNodeId: 'a', resizingNodeId: 'b', selectionDragIds: new Set(['c']) })).size).toBe(3);
});
it('preserves an unselected active tool outside the viewport, then releases it on close', () => {
    expect([...collectNodeResidency(input({ nodes: [node('a', { editImageToolActive: true })] }))]).toEqual(['a']);
    expect(collectNodeResidency(input()).size).toBe(0);
});
it('filters deleted and collapsed nodes after all retention reasons', () => {
    const group = { id: 'g', nodeIds: ['a'], collapsed: true } as NodeGroup;
    expect([...collectNodeResidency(input({ nodes: [node('a', { eraserToolActive: true }), node('b')],
        groups: [group], selectedNodeIds: new Set(['a', 'deleted']), editingNodeId: 'a', connectingNodeIds: new Set(['b']) }))]).toEqual(['b']);
});
it('keeps collapsed stack-card members as invisible connection anchors', () => {
    const stack = { id: 's', nodeIds: ['a'], collapsed: true, stackMode: 'card' } as NodeGroup;
    expect([...collectNodeResidency(input({
        nodes: [node('a', { eraserToolActive: true }), node('b')],
        groups: [stack],
        selectedNodeIds: new Set(['a']),
        editingNodeId: 'a',
        connectingNodeIds: new Set(['b']),
    }))].sort()).toEqual(['a', 'b']);
});
it('retains focus-edit sources but never all generating nodes', () => {
    expect([...collectNodeResidency(input({ nodes: [{ ...node('a'), isGenerating: true }, node('b')], focusEditActiveSourceNodeId: 'b' }))]).toEqual(['b']);
});
it('keeps a producing custom-agent mounted so offscreen cull cannot abort its stream', () => {
    const producing = {
        ...node('agent'),
        type: 'custom-agent' as const,
        settings: { _agentRunning: true },
    };
    const idleAgent = { ...node('idle'), type: 'custom-agent' as const, settings: {} };
    expect([...collectNodeResidency(input({ nodes: [producing, idleAgent, { ...node('media'), isGenerating: true }] }))]).toEqual(['agent']);
    expect([...collectNodeResidency(input({ nodes: [{ ...idleAgent, isGenerating: true }] }))]).toEqual(['idle']);
});
    it('keeps a producing text-node mounted so offscreen cull cannot abort its stream', () => {
        const producing = {
            ...node('text'),
            type: 'text-node' as const,
            settings: { textNodeIsAnalyzing: true },
        };
        const generatingText = {
            ...node('gen-text'),
            type: 'text-node' as const,
            isGenerating: true,
        };
        const idleText = { ...node('idle'), type: 'text-node' as const, settings: {} };
        expect([...collectNodeResidency(input({ nodes: [producing, idleText, { ...node('media'), isGenerating: true }] }))]).toEqual(['text']);
        expect([...collectNodeResidency(input({ nodes: [generatingText] }))]).toEqual(['gen-text']);
        expect(collectNodeResidency(input({ nodes: [idleText] })).size).toBe(0);
    });
it.each(['editImageToolActive', 'eraserToolActive', 'relightToolActive', 'textEditToolActive', 'moveObjectToolActive', 'previewPuzzleChromeOpen', 'videoTimelineWorkspaceOpen', '_expandPending'])(
    'shares the full-quality tool predicate for %s', key => expect(nodeNeedsFullToolUi(node('a', { [key]: true }))).toBe(true));

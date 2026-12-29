import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import {
    collectDirectUpstreamTextAndAgentNodes,
    extractTextFromTextNode,
    isTextNodeUpstreamBodyLocked,
    readTextNodeLocalDisplayText,
    resolveGenNodeTextFromUpstream,
    resolveTextNodeDisplayedBodyText,
    shouldClearHiddenUpstreamPrompt,
    shouldPersistTextNodeAsLocalDisplay,
    uniqueCanvasNodesById,
} from '../genNodeUpstreamText';

const node = (
    id: string,
    type: CanvasNode['type'],
    extra: Partial<CanvasNode> = {},
): CanvasNode =>
    ({ id, type, x: 0, y: 0, width: 80, height: 80, ...extra }) as CanvasNode;

describe('collectDirectUpstreamTextAndAgentNodes', () => {
    it('dedupes the same text node even when default and frame ports both exist', () => {
        const text = node('text-a', 'text-node', { settings: { text: 'hello' } });
        const gen = node('gen-1', 'gen-image');
        const connections: Connection[] = [
            { id: 'c1', from: 'text-a', to: 'gen-1' },
            { id: 'c2', from: 'text-a', to: 'gen-1', inputType: 'veo_start' },
        ];
        const { textNodes, agentNodes } = collectDirectUpstreamTextAndAgentNodes(
            'gen-1',
            connections,
            [text, gen],
        );
        expect(textNodes.map((n) => n.id)).toEqual(['text-a']);
        expect(agentNodes).toEqual([]);
    });

    it('lets one text node appear on multiple downstream targets', () => {
        const text = node('text-a', 'text-node', { settings: { text: 'shared' } });
        const gen1 = node('gen-1', 'gen-image');
        const gen2 = node('gen-2', 'gen-video');
        const connections: Connection[] = [
            { id: 'c1', from: 'text-a', to: 'gen-1' },
            { id: 'c2', from: 'text-a', to: 'gen-2' },
        ];
        expect(
            collectDirectUpstreamTextAndAgentNodes('gen-1', connections, [text, gen1, gen2])
                .textNodes,
        ).toHaveLength(1);
        expect(
            collectDirectUpstreamTextAndAgentNodes('gen-2', connections, [text, gen1, gen2])
                .textNodes,
        ).toHaveLength(1);
        expect(resolveGenNodeTextFromUpstream({
            nodeId: 'gen-1',
            connections,
            nodes: [text, gen1, gen2],
        })).toBe('shared');
        expect(resolveGenNodeTextFromUpstream({
            nodeId: 'gen-2',
            connections,
            nodes: [text, gen1, gen2],
        })).toBe('shared');
    });
});

describe('uniqueCanvasNodesById', () => {
    it('keeps first occurrence of a duplicated node id', () => {
        const a = node('n1', 'text-node');
        const a2 = node('n1', 'text-node');
        const b = node('n2', 'custom-agent');
        expect(uniqueCanvasNodesById([a, b, a2]).map((n) => n.id)).toEqual(['n1', 'n2']);
    });
});

describe('resolveGenNodeTextFromUpstream', () => {
    it('does not concatenate the same source twice from duplicate edges', () => {
        const text = node('text-a', 'text-node', { settings: { text: 'once' } });
        const gen = node('gen-1', 'gen-image');
        const connections: Connection[] = [
            { id: 'c1', from: 'text-a', to: 'gen-1' },
            { id: 'c2', from: 'text-a', to: 'gen-1', inputType: 'veo_start' },
        ];
        expect(
            resolveGenNodeTextFromUpstream({
                nodeId: 'gen-1',
                connections,
                nodes: [text, gen],
            }),
        ).toBe('once');
    });

    it('does not leak text-node local display edits into downstream aggregation', () => {
        const text = node('text-a', 'text-node', {
            settings: {
                text: '',
                textNodeDisplayText: 'only for this text node',
            },
        });
        const agent = node('agent-1', 'custom-agent', {
            settings: { outputContent: 'upstream agent output' },
        });
        const gen = node('gen-1', 'gen-image');
        const connections: Connection[] = [
            { id: 'c1', from: 'agent-1', to: 'text-a' },
            { id: 'c2', from: 'text-a', to: 'gen-1' },
        ];
        expect(extractTextFromTextNode(text)).toBe('');
        expect(
            resolveGenNodeTextFromUpstream({
                nodeId: 'gen-1',
                connections,
                nodes: [text, agent, gen],
            }),
        ).toBe('upstream agent output');
    });
});

describe('text node local display of upstream', () => {
    it('shows live upstream only after preview is opened', () => {
        expect(
            resolveTextNodeDisplayedBodyText({
                isAnalyzing: false,
                streamingContent: '',
                ownText: '',
                upstreamText: 'from agent',
                showUpstreamPreview: false,
            }),
        ).toBe('');
        expect(
            resolveTextNodeDisplayedBodyText({
                isAnalyzing: false,
                streamingContent: '',
                ownText: '',
                upstreamText: 'from agent',
                showUpstreamPreview: true,
            }),
        ).toBe('from agent');
    });

    it('prefers local display edits over live upstream while previewing', () => {
        expect(
            resolveTextNodeDisplayedBodyText({
                isAnalyzing: false,
                streamingContent: '',
                ownText: '',
                localDisplayText: 'edited locally',
                upstreamText: 'from agent',
                showUpstreamPreview: true,
            }),
        ).toBe('edited locally');
    });

    it('unlocks the body after preview is opened and keeps edits local', () => {
        expect(
            isTextNodeUpstreamBodyLocked({
                hasUpstreamText: true,
                showUpstreamPreview: false,
            }),
        ).toBe(true);
        expect(
            isTextNodeUpstreamBodyLocked({
                hasUpstreamText: true,
                showUpstreamPreview: true,
            }),
        ).toBe(false);
        expect(
            shouldPersistTextNodeAsLocalDisplay({
                hasUpstreamText: true,
                aiGenerated: false,
                markAiGenerated: false,
            }),
        ).toBe(true);
        expect(
            shouldPersistTextNodeAsLocalDisplay({
                hasUpstreamText: true,
                markAiGenerated: true,
            }),
        ).toBe(false);
        expect(readTextNodeLocalDisplayText({ textNodeDisplayText: 'draft' })).toBe('draft');
    });
});

describe('shouldClearHiddenUpstreamPrompt', () => {
    it('clears a prompt that is only a synced copy of the upstream text node', () => {
        const text = node('text-a', 'text-node', { settings: { text: '上游镜头：角色举剑' } });
        const gen = node('gen-1', 'gen-video', { prompt: '上游镜头：角色举剑' });
        const connections: Connection[] = [{ id: 'c1', from: 'text-a', to: 'gen-1' }];
        expect(shouldClearHiddenUpstreamPrompt(gen, connections, [text, gen])).toBe(true);
    });

    it('keeps a user-typed prompt that differs from upstream', () => {
        const text = node('text-a', 'text-node', { settings: { text: '上游镜头：角色举剑' } });
        const gen = node('gen-1', 'gen-video', { prompt: '再慢一点，镜头推近' });
        const connections: Connection[] = [{ id: 'c1', from: 'text-a', to: 'gen-1' }];
        expect(shouldClearHiddenUpstreamPrompt(gen, connections, [text, gen])).toBe(false);
    });

    it('does not clear when there is no text/agent upstream', () => {
        const gen = node('gen-1', 'gen-video', { prompt: '自己写的提示词' });
        expect(shouldClearHiddenUpstreamPrompt(gen, [], [gen])).toBe(false);
    });
});

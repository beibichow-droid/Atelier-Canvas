import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import {
    IMAGE_INFO_JSON_GAP,
    IMAGE_INFO_JSON_HIDDEN_PROMPT,
    IMAGE_INFO_JSON_NODE_NAME,
    IMAGE_INFO_JSON_PROMPT_SUMMARY,
    buildImageInfoJsonComposerDraft,
    computeImageInfoJsonPosition,
    createLinkedImageInfoJsonNode,
    isImageInfoJsonDefaultDraft,
    prettyPrintImageInfoJson,
    resolveImageInfoJsonChatModel,
    sourceNodeHasImageContent,
    tokenizeImageInfoJson,
} from '../imageInfoJson';

const source = { id: 'img', type: 'input-image', x: 60, y: 80, width: 300, height: 300, content: 'https://x/a.png' } as CanvasNode;

describe('imageInfoJson', () => {
    it('places the text node to the right of the source', () => {
        expect(computeImageInfoJsonPosition(source)).toEqual({
            x: 60 + 300 + IMAGE_INFO_JSON_GAP,
            y: 80,
        });
    });

    it('requires image content before creating', () => {
        expect(sourceNodeHasImageContent({ content: '', settings: {} })).toBe(false);
        expect(sourceNodeHasImageContent(source)).toBe(true);
    });

    it('pretty-prints JSON and tokenizes keys', () => {
        expect(prettyPrintImageInfoJson('前言 {"a":1} 后缀')).toBe('{\n  "a": 1\n}');
        const kinds = tokenizeImageInfoJson('{"name":"桌"}').map((t) => t.kind);
        expect(kinds).toContain('key');
        expect(kinds).toContain('str');
    });

    it('reuses the latest canvas chat model', () => {
        expect(
            resolveImageInfoJsonChatModel([
                { id: 't1', type: 'text-node', settings: { textNodeChatModel: 'old' } } as CanvasNode,
                { id: 't2', type: 'text-node', settings: { textNodeChatModel: 'gemini-3.1-pro' } } as CanvasNode,
            ]),
        ).toBe('gemini-3.1-pro');
    });

    it('creates a linked Image Info JSON text node', () => {
        const created: CanvasNode[] = [];
        const edges: Connection[] = [];
        const result = createLinkedImageInfoJsonNode({
            source,
            nodes: [source],
            generateId: (() => {
                let n = 0;
                return () => `n${++n}`;
            })(),
            setNodes: (updater) => {
                const next = typeof updater === 'function' ? updater([source]) : updater;
                created.push(...next.filter((item) => item.id !== source.id));
            },
            setConnections: (updater) => {
                const next = typeof updater === 'function' ? updater([]) : updater;
                edges.splice(0, edges.length, ...next);
            },
        });
        expect(result.ok).toBe(true);
        expect(created[0]?.nodeName).toBe(IMAGE_INFO_JSON_NODE_NAME);
        expect(created[0]?.settings?.hiddenPromptTemplate).toBe(IMAGE_INFO_JSON_HIDDEN_PROMPT);
        expect(created[0]?.settings?.imageInfoJson).toBe(true);
        expect(created[0]?.settings?._executeTrigger).toBeUndefined();
        expect(created[0]?.settings?.textNodeComposerOpen).toBe(true);
        expect(created[0]?.settings?.textNodeDraftPrompt).toBe(buildImageInfoJsonComposerDraft());
        expect(created[0]?.width).toBe(250);
        expect(created[0]?.height).toBe(250);
        expect(isImageInfoJsonDefaultDraft(`@1 ${IMAGE_INFO_JSON_PROMPT_SUMMARY}`)).toBe(true);
        expect(isImageInfoJsonDefaultDraft('@1 只要材质')).toBe(false);
        expect(edges[0]).toMatchObject({ from: 'img', to: created[0]?.id });
    });
});

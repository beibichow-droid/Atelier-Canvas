import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    buildHistoryApiMessages,
    compactToolResultContentForApi,
    materializeAgentMessagesForSend,
    pruneStaleToolResultsInAgentMessages,
    slimAgentStatePayload,
    slimHistoryMessagesForAgentApi,
    stripHeavyUserMediaFromAgentMessages,
    type AgentApiMessage,
} from '../../services/canvasChatAgent.service';
import type { ChatMessage } from '../../types';
import * as agentAliyunOssMedia from '../agentAliyunOssMedia';
import { DEEPSEEK_OFFICIAL_BASE_URL } from '../deepseekOfficial';

describe('canvasChatAgent message budget', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('does not relabel historical pixels with assets from the current turn', () => {
        const messages: AgentApiMessage[] = ['OLD', 'CURRENT'].map((data) => ({ role: 'user', content: [
            { type: 'image_url', image_url: { url: `data:image/png;base64,${data}` } },
        ] }));
        stripHeavyUserMediaFromAgentMessages(messages, [{ assetId: 'current-image' }], true);
        expect(JSON.stringify(messages[0])).not.toContain('current-image');
        expect(JSON.stringify(messages[1])).toContain('data:image/png;base64,CURRENT');
    });
    it('slims visibleModels and recentChanges in state payload', () => {
        const slimmed = slimAgentStatePayload({
            ok: true,
            visibleModels: Array.from({ length: 40 }, (_, i) => ({
                id: `m${i}`,
                name: `Model ${i}`,
                type: 'Image',
                extra: 'drop-me',
            })),
            recentChanges: Array.from({ length: 20 }, (_, i) => ({ revision: i, action: 'x' })),
            nodes: [{ id: 'n1', type: 'gen-image', promptPreview: 'a'.repeat(400), secret: 1 }],
        }) as Record<string, unknown>;

        expect((slimmed.visibleModels as unknown[]).length).toBe(20);
        expect((slimmed.visibleModels as Array<Record<string, unknown>>)[0].extra).toBeUndefined();
        expect((slimmed.recentChanges as unknown[]).length).toBe(8);
        expect((slimmed.nodes as Array<Record<string, unknown>>)[0].promptPreview).toHaveLength(160);
        expect((slimmed.nodes as Array<Record<string, unknown>>)[0].secret).toBeUndefined();
    });

    it('compacts execute_canvas_action tool result under size cap', () => {
        const huge = {
            ok: true,
            summary: 'created',
            nodeId: 'abc',
            stateOverview: {
                visibleModels: Array.from({ length: 30 }, (_, i) => ({ id: `m${i}`, name: `n${i}`, type: 'Image' })),
                recentChanges: Array.from({ length: 50 }, (_, i) => ({ revision: i })),
            },
            affectedState: { nodes: [{ id: 'n1', type: 'input-image', promptPreview: 'p'.repeat(500) }] },
        };
        const out = compactToolResultContentForApi('execute_canvas_action', JSON.stringify(huge), 'created');
        expect(out.length).toBeLessThanOrEqual(6000);
        const parsed = JSON.parse(out) as { nodeId?: string; stateOverview?: { visibleModels?: unknown[] } };
        expect(parsed.nodeId).toBe('abc');
        expect((parsed.stateOverview?.visibleModels || []).length).toBeLessThanOrEqual(20);
    });

    it('strips heavy user media after first round', () => {
        const messages: AgentApiMessage[] = [
            {
                role: 'user',
                content: [
                    { type: 'text', text: '做海报' },
                    { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${'A'.repeat(2000)}` } },
                ],
            },
        ];
        stripHeavyUserMediaFromAgentMessages(messages, [{ assetId: 'local_chat_1', name: 'a.jpg' }]);
        const parts = messages[0].content as Array<{ type: string; text?: string; image_url?: { url: string } }>;
        expect(parts.some((p) => p.type === 'image_url')).toBe(false);
        expect(parts.some((p) => p.type === 'text' && String(p.text).includes('assetId=local_chat_1'))).toBe(
            true,
        );
    });

    it('keeps the latest image pixels for a prompt-quality retry', () => {
        const messages: AgentApiMessage[] = [
            {
                role: 'user',
                content: [
                    { type: 'text', text: '基于这两张图重新写具体提示词' },
                    { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${'B'.repeat(2000)}` } },
                ],
            },
        ];
        stripHeavyUserMediaFromAgentMessages(
            messages,
            [{ assetId: 'local_chat_1', name: 'style.jpg' }],
            true,
        );
        const parts = messages[0].content as Array<{ type: string }>;
        expect(parts.some((part) => part.type === 'image_url')).toBe(true);
    });

    it('keeps short https image urls when stripping', () => {
        const messages: AgentApiMessage[] = [
            {
                role: 'user',
                content: [
                    {
                        type: 'image_url',
                        image_url: { url: 'https://cdn.example.com/images/a.jpg' },
                    },
                ],
            },
        ];
        stripHeavyUserMediaFromAgentMessages(messages, []);
        const parts = messages[0].content as Array<{ type: string }>;
        expect(parts[0].type).toBe('image_url');
    });

    it('stubs stale tool results beyond keepRecent', () => {
        const messages: AgentApiMessage[] = Array.from({ length: 6 }, (_, i) => ({
            role: 'tool' as const,
            tool_call_id: `t${i}`,
            content: JSON.stringify({ ok: true, summary: `step-${i}`, blob: 'x'.repeat(800) }),
        }));
        pruneStaleToolResultsInAgentMessages(messages, 4);
        expect(JSON.parse(String(messages[0].role === 'tool' ? messages[0].content : '{}')).omitted).toBe(true);
        expect(JSON.parse(String(messages[5].role === 'tool' ? messages[5].content : '{}')).omitted).toBeUndefined();
    });

    it('drops mind traces and inline file payloads from agent history copies', () => {
        const full = {
            id: '1',
            role: 'user' as const,
            content: '做海报',
            files: [{
                name: 'a.png',
                type: 'image/png',
                isImage: true,
                content: 'data:image/png;base64,AAA',
            }],
            agentMindTrace: [{ id: 't', kind: 'plan' as const, label: 'x', status: 'done' as const }],
            agentReasoning: 'long chain',
            toolSteps: [{
                id: 's',
                tool: 'execute_canvas_action',
                action: 'create_node',
                summary: 'created',
                ok: true,
                targetNodeId: 'n1',
            }],
        } satisfies ChatMessage;
        const slimmed = slimHistoryMessagesForAgentApi([full]);
        expect(slimmed[0].files?.[0].content).toBeUndefined();
        expect(slimmed[0].agentMindTrace).toBeUndefined();
        expect(slimmed[0].agentReasoning).toBeUndefined();
        expect(buildHistoryApiMessages(slimmed, 10)).toEqual(buildHistoryApiMessages([full], 10));
    });

    it('inlines official DeepSeek images on a send clone without mutating loop messages', async () => {
        const oss = 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/a.png';
        const messages: AgentApiMessage[] = [{
            role: 'user',
            content: [{ type: 'image_url', image_url: { url: oss } }],
        }];
        vi.spyOn(agentAliyunOssMedia, 'resolveAgentImageUrlForApi').mockResolvedValue(
            'data:image/png;base64,AAA',
        );
        const sent = await materializeAgentMessagesForSend(messages, {
            baseUrl: DEEPSEEK_OFFICIAL_BASE_URL,
            apiKey: 'sk-test',
        });
        expect(sent).not.toBe(messages);
        expect(JSON.stringify(sent)).toContain('data:image/png;base64,AAA');
        const original = messages[0].content;
        expect(Array.isArray(original) ? original[0] : null).toEqual({
            type: 'image_url',
            image_url: { url: oss },
        });
    });
});

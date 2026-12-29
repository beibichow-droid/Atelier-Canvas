import { describe, expect, it } from 'vitest';
import { readCanvasAgentImageReferences, compileCanvasAgentImagePrompt, pickCanvasAgentGenerationReferenceUrl, healCanvasAgentImageReferences, ensureStandingReferences, promoteGenImageRefsToRevision } from '../canvasAgentImageRequest';
import { validateCanvasAgentAction } from '../canvasAgentActionValidation';
import { pickAutoConnectReferenceLinks } from '../canvasAgentReferenceAutoConnect';
import { pruneStaleToolResultsInAgentMessages, selectCanvasAgentTools, type AgentApiMessage } from '../../services/canvasChatAgent.service';
import { buildProductionActionKey } from '../productionRunCheckpoint';
import { planAgentConnectionReconcile } from '../canvasAgentConnectionReconcile';
import type { SafeCanvasAgentState } from '../canvasAgentBridgeState';
import type { CanvasNode } from '../../types';
import { canvasAgentImageRevision } from '../canvasAgentImageDesign';

describe('healCanvasAgentImageReferences', () => {
    it('rewrites missing canvas node ids to this-turn and prior attachments', () => {
        const healed = healCanvasAgentImageReferences(
            [
                { nodeId: 'stale-style-node', use: 'style' },
                { nodeId: 'asset-character', use: 'character' },
                { refId: 'R1', use: 'style' },
            ],
            {
                assets: [{ assetId: 'asset-style' }, { assetId: 'asset-character' }],
                canvasNodeIds: ['gen-1'],
            },
        );
        expect(healed).toEqual([
            { refId: 'R1', use: 'style' },
            { refId: 'R2', use: 'character' },
        ]);
    });

    it('drops duplicate attachment numbers instead of failing the request', () => {
        expect(healCanvasAgentImageReferences(
            [{ refId: 'R1', use: 'style' }, { refId: 'R1', use: 'character' }],
            { assets: [{ assetId: 'a' }], canvasNodeIds: [] },
        )).toEqual([{ refId: 'R1', use: 'style' }]);
        expect(readCanvasAgentImageReferences({
            references: [{ refId: 'R1', use: 'style' }, { refId: 'R1', use: 'character' }],
        })).toEqual([{ refId: 'R1', use: 'style' }]);
    });

    it('treats R-numbers written as nodeId as attachment refs', () => {
        expect(healCanvasAgentImageReferences(
            [{ nodeId: 'R2', use: 'character' }],
            { assets: [{ assetId: 'a' }, { assetId: 'b' }], canvasNodeIds: [] },
        )).toEqual([{ refId: 'R2', use: 'character' }]);
    });
});

describe('pickCanvasAgentGenerationReferenceUrl', () => {
    it('prefers the OSS original url over thumbnails and local handles', () => {
        expect(pickCanvasAgentGenerationReferenceUrl({
            assetId: 'asset-1',
            url: 'https://cdn.example.com/images/asset-1.png',
            displayUrl: 'https://cdn.example.com/thumbnails/asset-1.webp',
        })).toBe('https://cdn.example.com/images/asset-1.png');
    });

    it('falls back to local-asset when no public original exists', () => {
        expect(pickCanvasAgentGenerationReferenceUrl({
            assetId: 'asset-1',
            displayUrl: 'https://cdn.example.com/thumbnails/asset-1.webp',
        })).toBe('local-asset://asset-1');
    });
});

describe('promoteGenImageRefsToRevision', () => {
    const finished = {
        id: 'gen-1',
        type: 'gen-image',
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        content: 'data:image/png;base64,ABC',
        settings: { generatedImageUrl: 'data:image/png;base64,ABC' },
    } as CanvasNode;

    it('turns a finished gen-image nodeId into revisionOf', () => {
        const next = promoteGenImageRefsToRevision(
            { taskKey: 'boost', prompt: '强化形体与材质体积', references: [{ nodeId: 'gen-1', use: 'primary' }] },
            [finished],
        );
        expect(next.revisionOf).toEqual({
            nodeId: 'gen-1',
            imageRevision: canvasAgentImageRevision(finished),
        });
        expect(next.references).toEqual([]);
    });

    it('fills a missing imageRevision instead of rejecting revisionOf', () => {
        const next = promoteGenImageRefsToRevision(
            { taskKey: 'boost', prompt: '强化形体与材质体积', references: [], revisionOf: { nodeId: 'gen-1' } },
            [finished],
        );
        expect(next.revisionOf).toEqual({
            nodeId: 'gen-1',
            imageRevision: canvasAgentImageRevision(finished),
        });
    });

    it('lets gen-image references pass validation without canvas wiring', () => {
        expect(validateCanvasAgentAction('gen_image', {
            payload: { taskKey: 'boost', prompt: '强化形体与材质体积', references: [{ nodeId: 'gen-1', use: 'primary' }] },
        }, { nodeTypesById: new Map([['gen-1', 'gen-image']]) })).toEqual({ ok: true });
    });
});

describe('explicit generation reference contract', () => {
    const payload = { taskKey: 'poster', prompt: '采用图1风格给图4精灵制作竖版海报，不要图2的背景。',
        references: [{ refId: 'R1', use: 'style' }, { refId: 'R4', use: 'subject' }] };
    it('exposes a validated complete image action with distinct attachment and slot identities', () => {
        const tool = selectCanvasAgentTools('execute').find((item) => item.function.name === 'execute_canvas_action');
        expect(tool?.function.parameters.properties.action.enum).toContain('gen_image');
        expect(validateCanvasAgentAction('gen_image', { payload })).toEqual({ ok: true });
        const refs = readCanvasAgentImageReferences(payload);
        expect(compileCanvasAgentImagePrompt(payload.prompt, refs)).toBe('采用@1风格给@2精灵制作竖版海报，不要图2的背景。');
        expect(compileCanvasAgentImagePrompt(
            '整幅沿用@1的厚涂块面插画。\n主体：白色绒小兽仰面熟睡',
            [{ refId: 'R3', use: 'style' }, { refId: 'R2', use: 'character' }],
        )).toBe('整幅沿用@1的厚涂块面插画。\n主体：@2 白色绒小兽仰面熟睡');
        expect(compileCanvasAgentImagePrompt(
            '错误地引用 @4 的风格与角色。',
            [{ refId: 'R1', use: 'style' }],
        )).toBe('错误地引用 的风格与角色。');
        expect(ensureStandingReferences(
            [{ refId: 'R3', use: 'style' }],
            [{
                id: 'beast',
                assetId: 'beast',
                refId: 'R2',
                title: '画面白兽',
                role: 'character',
                rank: 'primary',
                usage: '',
                facts: '',
            }],
        )).toEqual([{ refId: 'R3', use: 'style' }, { refId: 'R2', use: 'character' }]);
        expect(refs.map((ref) => ref.refId)).toEqual(['R1', 'R4']);
    });
    it.each([
        { ...payload, references: undefined },
        { ...payload, references: [{ refId: 'R1', use: 'exclude' }] },
        { ...payload, taskKey: '' },
        { ...payload, settings: { apiKey: 'forbidden' } },
    ])('rejects incomplete or invalid requests without bypassing existing validation', (invalid) => {
        expect(validateCanvasAgentAction('gen_image', { payload: invalid }).ok).toBe(false);
    });
    it('never allows a misleading product name to override explicit references', () => {
        expect(pickAutoConnectReferenceLinks({ targetNodeId: 'g1', targetNodeName: '海报1',
            targetPrompt: '采用图1风格，单独给图4精灵设计海报。', createdGenNodeIds: ['g1'],
            connectable: [1, 2, 3, 4].map((i) => ({ nodeId: `r${i}`, role: 'primary' })),
        }).map((ref) => ref.nodeId)).toEqual(['r1', 'r4']);
    });
    it('preserves essential successful and failed receipts when older context is compacted', () => {
        const messages: AgentApiMessage[] = [{ role: 'tool', tool_call_id: 'submit', content: JSON.stringify({
            ok: true, nodeId: 'g1', submittedNodeIds: ['g1'], referenceBindings: [{ nodeId: 'r4', refId: 'R4', role: 'character' }],
            stateOverview: 'x'.repeat(2000),
        }) }, { role: 'tool', tool_call_id: 'failure', content: JSON.stringify({
            ok: false, nodeId: 'g2', error: 'failed before dispatch', summary: 'x'.repeat(600),
        }) }];
        pruneStaleToolResultsInAgentMessages(messages, 0);
        expect(JSON.parse(String(messages[0].content))).toMatchObject({ ok: true, nodeId: 'g1', submittedNodeIds: ['g1'],
            referenceBindings: [{ nodeId: 'r4', refId: 'R4' }] });
        expect(JSON.parse(String(messages[1].content))).toMatchObject({ ok: false, nodeId: 'g2', error: 'failed before dispatch' });
    });
    it('scopes idempotency to the run, retaining the same key when a model rephrases an already submitted prompt', () => {
        const key = (runId: string, prompt: string) => buildProductionActionKey({ runId, projectId: 'p', action: 'gen_image', payload: { ...payload, prompt } });
        expect(key('run-1', 'first')).toBe(key('run-1', 'rephrased'));
        expect(key('run-1', 'first')).not.toBe(key('run-2', 'first'));
    });
    it('does not attach unrelated canvas images to an explicitly text-only task during fallback repair', () => {
        const state = { nodes: [{ id: 'ref', type: 'input-image', hasMedia: true },
            { id: 'g', type: 'gen-image', promptPreview: '草原插画', generationReferences: [] }],
            connections: [] } as unknown as SafeCanvasAgentState;
        expect(planAgentConnectionReconcile(state, { targetNodeIds: ['g'] }).reconnect).toEqual([]);
    });
});

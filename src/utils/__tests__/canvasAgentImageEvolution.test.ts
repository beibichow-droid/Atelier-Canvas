import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode, ChatAgentToolStep } from '../../types';
import { buildSafeCanvasAgentStateSnapshot } from '../canvasAgentBridgeState';
import { buildCanvasAgentCapabilities } from '../../config/canvasAgentCapabilities';
import { canvasAgentImageRevision, normalizeCanvasAgentImageDesign, readCanvasAgentVisualFacts } from '../canvasAgentImageDesign';
import { compileCanvasAgentImagePrompt, readCanvasAgentImageReferences } from '../canvasAgentImageRequest';
import { buildSlimCanvasContext, executeAgentTool, referenceAnalysisBlocksGeneration, selectCanvasAgentRoundTools, slimAgentStatePayload } from '../../services/canvasChatAgent.service';
import { buildChatAgentContextLog } from '../chatAgentContextLog';
import { resolveChatAgentIntent } from '../chatAgentIntent';
import { planProductionScopeViolation } from '../canvasProductionScopeGuard';
import { captureCanvasAgentRevision, createCanvasAgentRevisionTracker } from '../canvasAgentStateRevision';
import { compactProductionExecuteResult } from '../productionRunCheckpoint';

const node = (id: string): CanvasNode => ({ id, type: 'input-image', content: `data:image/png;base64,${id}`, x: 0, y: 0, width: 100, height: 100, settings: {} });
const snapshot = (nodes: CanvasNode[], selected = '') => buildSafeCanvasAgentStateSnapshot({ projectId: 'p', projectName: '测试',
    view: { x: 0, y: 0, zoom: 1 }, selectedNodeId: selected || null, selectedNodeIds: selected ? [selected] : [],
    nodes, connections: [], visibleApiConfigs: [] });

describe('canvas image continuity and bounded context', () => {
    it('keeps real attachment identities when materialization order differs and the log crosses many turns', () => {
        let log = '';
        for (let i = 0; i < 14; i++) {
            const step: ChatAgentToolStep = { id: `s-${i}`, tool: 'execute_canvas_action', action: 'gen_image', ok: true, summary: 'submitted',
                generation: { nodeId: `output-${i}`, title: `成品${i}`, prompt: '竖版粗描边海报', status: 'submitted', referenceIndexes: [1, 4], referenceRoles: ['style', 'character'],
                    referenceBindings: [{ nodeId: 'actual-style', refId: 'R1', role: 'style' }, { nodeId: 'actual-four', refId: 'R4', role: 'character' }] } };
            log = buildChatAgentContextLog({ userText: `第${i}轮需求：${'详细要求'.repeat(100)}`, previousLog: log,
                toolSteps: [{ id: 'wrong-order', tool: 'execute_canvas_action', action: 'create_node', summary: '插入图片', ok: true, targetNodeId: 'wrong' }, step],
                confirmedChoices: [{ selectedId: `c-${i}`, label: `确认方向${i}` }] });
        }
        expect(log.length).toBeLessThanOrEqual(2600);
        for (let i = 9; i < 14; i++) expect(log).toContain(`node output-${i}`);
        expect(log).toContain('图4  → node actual-four');
        expect(log).toContain('确认方向13');
        expect(log).not.toContain('node wrong');
    });

    it('maps added references after the immutable edit base, with a total four-image limit', () => {
        const revisionOf = { nodeId: 'result', imageRevision: 'image-v1' };
        const refs = readCanvasAgentImageReferences({ revisionOf, references: [{ refId: 'R4', use: 'character' }] });
        expect(compileCanvasAgentImagePrompt('保留 @1 背景，角色替换成图4。', [{ nodeId: 'result', use: 'primary' }, ...refs]))
            .toBe('保留 @1 背景，角色替换成@2。');
        expect(() => readCanvasAgentImageReferences({ revisionOf, references: [1, 2, 3, 4].map((i) => ({ refId: `R${i}` })) })).toThrow('including the revision image');
    });

    it('carries the current design and version through snapshots, tool compaction and persistent receipts', () => {
        const n = { ...node('result'), type: 'gen-image', settings: { _agentDesign: { texts: ['新标题'], mustKeep: ['黄色背景'] },
            _agentRevisionOf: { nodeId: 'parent', imageRevision: 'v1' }, generatedImageUrl: 'data:image/png;base64,RESULT' } };
        const state = snapshot([n], n.id);
        const compact = slimAgentStatePayload(state) as typeof state;
        expect(compact.nodes[0]).toMatchObject({ imageRevision: expect.any(String), design: { texts: ['新标题'] }, revisionOf: { nodeId: 'parent' } });
        expect(compactProductionExecuteResult({ ok: true, design: state.nodes[0].design, revisionOf: state.nodes[0].revisionOf })).toMatchObject({
            design: { texts: ['新标题'] }, revisionOf: { nodeId: 'parent', imageRevision: 'v1' } });
    });

    it('invalidates cached visual facts on media changes and advances the snapshot revision for design changes', () => {
        const n = node('ref');
        n.settings!._agentVisualFacts = { imageRevision: canvasAgentImageRevision(n), facts: '黄色背景上的黑色猫咪' };
        expect(readCanvasAgentVisualFacts(n)).toContain('黑色猫咪');
        expect(readCanvasAgentVisualFacts({ ...n, content: 'data:image/png;base64,OTHER' })).toBeUndefined();
        const tracker = createCanvasAgentRevisionTracker();
        const before = captureCanvasAgentRevision(tracker, [n], []).stateVersion;
        const after = captureCanvasAgentRevision(tracker, [{ ...n, settings: { ...n.settings, _agentDesign: { texts: ['改标题'] } } }], []).stateVersion;
        expect(after).toBeGreaterThan(before);
    });

    it('reuses general visual reads but refresh explicitly goes back to pixel preparation', async () => {
        const n = node('ref');
        n.settings!._agentVisualFacts = { imageRevision: canvasAgentImageRevision(n), facts: '黄色背景上的黑色猫咪' };
        const state = snapshot([n]);
        const resolveVisionAssets = vi.fn(async () => ({ assets: [], unavailableNodeIds: ['ref'] }));
        const bridge = { getState: () => state, getCapabilities: buildCanvasAgentCapabilities, executeAction: vi.fn(), resolveVisionAssets };
        const prefs = { auto: true, mediaType: 'image' as const };
        const cached = await executeAgentTool(bridge, 'analyze_canvas_images', { nodeIds: ['ref'] }, prefs, '', '');
        expect(JSON.parse(cached.content)).toMatchObject({ cached: true, analyzedNodeIds: ['ref'] });
        expect(resolveVisionAssets).not.toHaveBeenCalled();
        await executeAgentTool(bridge, 'analyze_canvas_images', { nodeIds: ['ref'], refresh: true }, prefs, '', '');
        expect(resolveVisionAssets).toHaveBeenCalledOnce();
    });

    it('prioritizes a selected old result over a large canvas and exposes model capabilities without credentials', () => {
        const nodes = Array.from({ length: 30 }, (_, i) => node(`n-${i}`));
        nodes[0].settings!._agentDesign = { texts: ['保留此标题'] };
        const state = snapshot(nodes, 'n-0');
        expect(buildSlimCanvasContext(state)).toContain('保留此标题');
        expect(buildSlimCanvasContext(state)).toContain(state.nodes[0].imageRevision!);
        const withModel = buildSafeCanvasAgentStateSnapshot({ projectId: 'p', projectName: 'test', view: { x: 0, y: 0, zoom: 1 },
            selectedNodeId: null, selectedNodeIds: [], nodes: [], connections: [], visibleApiConfigs: [
                { id: 'qwen-image-edit', type: 'Image', modelName: 'Qwen', provider: 'custom', key: 'DO_NOT_EXPOSE', url: 'https://private.invalid', resolutions: ['2K'] }],
        });
        const compact = JSON.stringify(slimAgentStatePayload(withModel));
        expect(compact).toContain('supportsMultipleImages');
        expect(compact).toContain('2K');
        expect(compact).not.toContain('DO_NOT_EXPOSE');
        expect(compact).not.toContain('private.invalid');
    });

    it('keeps canvas view tools on direct image turns and funnels ratio or fresh references first', () => {
        const full = selectCanvasAgentRoundTools({ loopMode: 'execute' });
        const fast = selectCanvasAgentRoundTools({ loopMode: 'execute', imageTaskOnly: true });
        expect(fast.map((tool) => tool.function.name)).toEqual([
            'get_canvas_state',
            'find_canvas_nodes',
            'analyze_canvas_images',
            'ask_user_choice',
            'execute_canvas_action',
        ]);
        expect(JSON.stringify(fast).length).toBeLessThan(JSON.stringify(full).length);
        expect(fast.map((tool) => tool.function.name)).not.toContain('upsert_creative_project_plan');
        const execute = fast.find((tool) => tool.function.name === 'execute_canvas_action');
        expect((execute?.function.parameters as { properties?: { action?: { enum?: string[] } } } | undefined)?.properties?.action?.enum).toEqual(['gen_image', 'write_text']);
        expect(selectCanvasAgentRoundTools({ loopMode: 'execute', ratioAskOnly: true }).map((tool) => tool.function.name)).toEqual(['ask_user_choice']);
        expect(selectCanvasAgentRoundTools({ loopMode: 'execute', canvasViewOnly: true }).map((tool) => tool.function.name)).toEqual([
            'get_canvas_state',
            'find_canvas_nodes',
            'analyze_canvas_images',
            'ask_user_choice',
        ]);
        expect(referenceAnalysisBlocksGeneration({ current: [{}], reason: '本轮无新附件' }, 0)).toBe(false);
        expect(referenceAnalysisBlocksGeneration({ current: [{}], reason: '本轮附件' }, 1)).toBe(true);
        expect(full.map((tool) => tool.function.name)).toContain('upsert_creative_project_plan');
        expect(resolveChatAgentIntent({ userText: '第二张角色放大一点，标题和背景别变。' })).toMatchObject({ outputKind: 'image', loopMode: 'execute', needsProjectPlanGate: false });
    });

    it('rejects an edit base outside the production scope and supports explicit design overrides', () => {
        const state = snapshot([node('allowed'), node('outside')]);
        expect(planProductionScopeViolation({ state, action: 'gen_image', payload: { revisionOf: { nodeId: 'outside', imageRevision: 'v1' }, references: [] },
            scope: { kind: 'selection', projectId: 'p', nodeIds: ['allowed'], label: 'selected' } })).toMatchObject({ outsideNodeIds: ['outside'] });
        expect(normalizeCanvasAgentImageDesign({ texts: ['新标题'], changes: ['放大角色'] }, { texts: ['旧标题'], style: '粗描边', changes: ['旧修改'] }))
            .toEqual({ texts: ['新标题'], style: '粗描边', changes: ['放大角色'] });
    });
});

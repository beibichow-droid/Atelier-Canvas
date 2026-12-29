import { vi } from 'vitest';
import type { CanvasNode } from '../../types';
import { createRecipeFromSkill } from '../../utils/productionRecipe';
import { buildSafeCanvasAgentStateSnapshot } from '../../utils/canvasAgentBridgeState';
import { compileProductionRecipeExecution } from '../../utils/productionRecipeExecution';
import type { ProductionRun } from '../../utils/productionRun';
import type { RecipeExecutionRuntime } from '../productionRecipe/recipeExecutionTypes';

export function recipeTestRuntime(kind: 'image' | 'text' = 'image') {
    const recipe = createRecipeFromSkill({ skillId: 'skill', skillName: '回归测试', now: 1 });
    recipe.projectId = 'project-a';
    recipe.goal = '生成测试素材';
    recipe.slots = [{ id: 'out', role: 'output', kind, label: '成品', required: true,
        nodeType: kind === 'text' ? 'text-node' : 'gen-image', references: [],
        generation: { model: 'gemini-3.1-flash-image-preview', resolution: '4K', ratio: '1:1', quantity: 1 } }];
    const state = { nodes: [] as CanvasNode[], active: null as ProductionRun | null, current: true, sequence: 0 };
    const runtime: RecipeExecutionRuntime = {
        isCurrent: () => state.current,
        assertCurrent: () => { if (!state.current) throw new Error('project changed'); },
        getState: () => buildSafeCanvasAgentStateSnapshot({ projectId: 'project-a', projectName: 'Canvas',
            view: { x: 0, y: 0, zoom: 1 }, selectedNodeId: null, selectedNodeIds: new Set(),
            nodes: state.nodes, connections: [], visibleApiConfigs: [] }),
        getDocument: () => ({ nodes: state.nodes, connections: [] }),
        getRecipe: () => recipe, getActiveRun: () => state.active,
        getBridge: () => bridge,
        imports: {
            assertCurrent: () => runtime.assertCurrent(), getOrigin: () => ({ x: 500, y: 300 }),
            commitNodes: (value) => { runtime.assertCurrent(); state.nodes = typeof value === 'function' ? value(state.nodes) : value; },
            generateId: () => 'import-' + ++state.sequence,
            readFile: vi.fn(async () => new Uint8Array([1, 2, 3])),
            download: vi.fn(async () => new Blob(['image'], { type: 'image/png' })),
            readTriggerText: vi.fn(async () => ({ content: '导入文案' })),
            importMedia: vi.fn(async (_file, x, y) => {
                runtime.assertCurrent();
                const id = 'media-' + ++state.sequence;
                state.nodes.push({ id, type: 'input-image', x, y, width: 200, height: 200 });
                return id;
            }),
        },
        resolveOutput: vi.fn(async (output) => output),
        needsPreview: () => true, approve: vi.fn(async () => true), openCenter: vi.fn(),
        publishRun: vi.fn((run) => { state.active = run; }), checkpoint: vi.fn(),
        success: vi.fn(), error: vi.fn(),
    };
    const bridge = { executeAction: vi.fn(async (message: { action: string; payload?: Record<string, unknown> }) => {
        const payload = message.payload || {};
        const id = String(payload.nodeId || payload.id || '');
        if (message.action === 'create_node') state.nodes.push({
            id, type: String(payload.type), x: 0, y: 0, width: 200, height: 200,
        });
        return { ok: true, nodeId: id, ...(message.action === 'run_generation' ? { submittedNodeIds: [id] } : {}) };
    }) };
    const plan = () => compileProductionRecipeExecution({ recipe, projectId: 'project-a', nodes: state.nodes, now: 10 });
    return { runtime, recipe, state, bridge, plan };
}

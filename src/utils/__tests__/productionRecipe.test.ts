import { describe, expect, it } from 'vitest';
import { beginProductionRun } from '../productionRun';
import {
    bindRecipeSlot,
    buildRecipeGhostPreview,
    buildRecipeRunBrief,
    bumpProductionRecipeVersion,
    compactRecipeFromProductionRun,
    createRecipeFromSkill,
    duplicateProductionRecipe,
    drawRecipeRuntimeBindings,
    exportProductionRecipeJson,
    importProductionRecipeJson,
    normalizeProductionRecipe,
    renameProductionRecipe,
    resetRecipePoolDrawStateForTests,
    resolveRecipeRuntimeBindings,
    reviseProductionRecipe,
} from '../productionRecipe';
import type { SafeCanvasAgentState } from '../canvasAgentBridgeState';
import {
    compileProductionRecipeExecution,
    createProductionRunFromRecipePlan,
    recipeExecutionPlanToDiffPreview,
    validateProductionRecipeExecutionPlan,
} from '../productionRecipeExecution';

function state(): SafeCanvasAgentState {
    return {
        ok: true,
        version: 1,
        projectId: 'project-1',
        stateVersion: 12,
        updatedAt: 1000,
        projectName: '测试',
        view: { zoom: 1, centerX: 0, centerY: 0 },
        selectedNodeId: null,
        selectedNodeIds: [],
        nodes: [],
        connections: [],
        visibleModels: [],
        availableWorkflows: [],
        projectIntelligence: {
            version: 1, projectId: 'project-1', projectName: '测试', stage: 'empty', updatedAt: 1000,
            canonicalReferences: [], versionGroups: [], assetIndex: [], qualityChecks: [], risks: [], nextActions: [],
        },
    } as SafeCanvasAgentState;
}

describe('productionRecipe', () => {
    it('saves a completed run as slots and steps without cost fields', () => {
        const run = {
            ...beginProductionRun({ goal: '参考图出海报', state: state(), now: 1000 }),
            status: 'completed' as const,
            artifacts: [
                { nodeId: 'in-1', kind: 'input' as const, status: 'ready' as const },
                { nodeId: 'out-1', kind: 'output' as const, status: 'ready' as const },
            ],
            tasks: [{
                id: 't1', title: '出海报', category: 'image', quantity: 1, status: 'completed' as const, nodeIds: ['out-1'],
            }],
        };
        const recipe = compactRecipeFromProductionRun({ run, now: 2000 });
        expect(recipe.slots.some((slot) => slot.role === 'input')).toBe(true);
        expect(recipe.slots.some((slot) => slot.role === 'output')).toBe(true);
        expect(recipe.steps[0]?.summary).toBe('出海报');
        expect(recipe.currentVersion).toBe(1);
        expect(JSON.stringify(recipe)).not.toMatch(/maxCost|consumedCost|token/i);
    });

    it('captures safe generation settings and exact reference ports from the canvas', () => {
        const run = {
            ...beginProductionRun({ goal: '参考图生成视频', state: state(), now: 1000 }),
            status: 'completed' as const,
            artifacts: [
                { nodeId: 'ref-start', kind: 'input' as const, status: 'ready' as const },
                { nodeId: 'video-out', kind: 'output' as const, status: 'ready' as const },
            ],
        };
        const recipe = compactRecipeFromProductionRun({
            run,
            now: 2000,
            nodes: [
                { id: 'ref-start', type: 'input-image', x: 0, y: 0, width: 100, height: 100 },
                {
                    id: 'video-out', type: 'gen-video', x: 200, y: 0, width: 180, height: 120,
                    prompt: '让 {{outputLabel}} 缓慢运镜',
                    settings: {
                        model: 'seedance-2.0', platformGroup: 'volcengine', ratio: '16:9',
                        resolution: '1080p', duration: '5s', batchSize: 2,
                        seedanceGenerateAudio: true,
                        apiKey: 'must-not-be-saved',
                    },
                },
            ],
            connections: [{
                id: 'edge-1', from: 'ref-start', to: 'video-out', inputType: 'veo_start', referenceRole: 'scene',
            }],
        });
        const output = recipe.slots.find((slot) => slot.role === 'output')!;
        expect(output.nodeType).toBe('gen-video');
        expect(output.generation).toMatchObject({
            model: 'seedance-2.0', platformGroup: 'volcengine', ratio: '16:9',
            resolution: '1080p', duration: '5s', quantity: 2,
            promptTemplate: '让 {{outputLabel}} 缓慢运镜',
            advanced: { seedanceGenerateAudio: true },
        });
        expect(output.references).toEqual([{
            inputSlotId: recipe.slots.find((slot) => slot.role === 'input')!.id,
            inputType: 'veo_start',
            referenceRole: 'scene',
        }]);
        expect(JSON.stringify(recipe)).not.toContain('must-not-be-saved');

        const imported = importProductionRecipeJson(exportProductionRecipeJson(recipe));
        expect(imported?.slots.find((slot) => slot.role === 'output')?.generation).toEqual(output.generation);
    });

    it('versions, copies, renames and round-trips export', () => {
        const recipe = compactRecipeFromProductionRun({
            run: beginProductionRun({ goal: '角色多视角', state: state(), now: 1 }),
            now: 1,
        });
        const renamed = renameProductionRecipe(recipe, '角色设定图');
        const bumped = bumpProductionRecipeVersion(renamed, '调整输出槽');
        const copy = duplicateProductionRecipe(bumped, 9);
        expect(renamed.name).toBe('角色设定图');
        expect(bumped.currentVersion).toBe(2);
        expect(copy.id).not.toBe(bumped.id);
        expect(copy.name).toContain('副本');
        expect(copy.currentVersion).toBe(1);
        const imported = importProductionRecipeJson(exportProductionRecipeJson(bumped));
        expect(imported?.id).toBe(bumped.id);
        expect(imported?.currentVersion).toBe(2);
    });

    it('keeps legacy recipes in direct reuse mode', () => {
        const normalized = normalizeProductionRecipe({
            schemaVersion: 1,
            id: 'legacy-recipe',
            name: '旧流程',
            goal: '继续复用旧参数',
            slots: [],
            steps: [],
            currentVersion: 1,
            createdAt: 1,
            updatedAt: 1,
        });

        expect(normalized?.executionMode).toBe('direct');
        expect(normalized?.analysisTemplate).toBe('');
        expect(normalized?.planningMode).toBe('manual');
        expect(normalized?.reviewMode).toBe('human');
    });

    it('keeps a fixed reference and samples a different compatible canvas image per run', () => {
        const base = createRecipeFromSkill({ skillId: 'skill-variant', skillName: '智能变种', now: 1 });
        const fixedSlot = base.slots.find((slot) => slot.role === 'input')!;
        const randomSlot = {
            id: 'slot-random',
            role: 'input' as const,
            kind: 'image' as const,
            label: '变化素材',
            required: true,
            nodeType: 'input-image',
            inputMode: 'random-canvas' as const,
            boundNodeId: 'random-b',
        };
        const recipe = {
            ...base,
            executionMode: 'agent-variant' as const,
            analysisTemplate: '固定角色造型，重新分析变化素材的动作与构图。',
            slots: [
                { ...fixedSlot, inputMode: 'fixed' as const, boundNodeId: 'fixed-ref' },
                randomSlot,
                ...base.slots.filter((slot) => slot.role === 'output'),
            ],
        };
        const nodes = [
            { id: 'fixed-ref', type: 'input-image' },
            { id: 'random-a', type: 'input-image' },
            { id: 'random-b', type: 'gen-image' },
            { id: 'not-compatible', type: 'text-node' },
        ];

        const first = resolveRecipeRuntimeBindings({ recipe, nodes, random: () => 0 });
        const second = resolveRecipeRuntimeBindings({ recipe, nodes, random: () => 0.99 });

        expect(first).toEqual({ [fixedSlot.id]: 'fixed-ref', [randomSlot.id]: 'random-a' });
        expect(second).toEqual({ [fixedSlot.id]: 'fixed-ref', [randomSlot.id]: 'random-b' });
        expect(recipe.slots.find((slot) => slot.id === randomSlot.id)?.boundNodeId).toBe('random-b');

        const plan = compileProductionRecipeExecution({
            recipe,
            projectId: 'project-1',
            nodes: nodes.filter((node) => node.id === 'fixed-ref' || node.id === 'random-a'),
            connections: [],
            now: 10,
        });
        expect(plan.valid).toBe(true);
        expect(plan.resolvedInputBindings).toEqual({
            [fixedSlot.id]: 'fixed-ref',
            [randomSlot.id]: 'random-a',
        });
        expect(plan.inputNodeIds).toEqual(['fixed-ref', 'random-a']);

        const brief = buildRecipeRunBrief(recipe, second);
        expect(brief).toContain('智能变种');
        expect(brief).toContain('固定分析模板：固定角色造型，重新分析变化素材的动作与构图。');
        expect(brief).toContain('random-b');
        expect(brief).toContain('analyze_canvas_images');
        expect(brief).toContain('禁止复用上次的图片分析或最终提示词');
    });

    it('draws only from the selected pool without repeats until the pool is exhausted', () => {
        resetRecipePoolDrawStateForTests();
        const base = createRecipeFromSkill({ skillId: 'skill-pool', skillName: '套系图', now: 2 });
        const input = base.slots.find((slot) => slot.role === 'input')!;
        const recipe = {
            ...base,
            executionMode: 'agent-variant' as const,
            planningMode: 'agent' as const,
            reviewMode: 'agent' as const,
            slots: [
                { ...input, inputMode: 'fixed' as const, boundNodeId: 'fixed' },
                {
                    id: 'pool', role: 'input' as const, kind: 'image' as const, label: '素材池',
                    required: true, inputMode: 'random-canvas' as const,
                    poolNodeIds: ['pool-a', 'pool-b', 'outside'],
                },
                ...base.slots.filter((slot) => slot.role === 'output'),
            ],
        };
        const nodes = [
            { id: 'fixed', type: 'input-image' },
            { id: 'pool-a', type: 'input-image' },
            { id: 'pool-b', type: 'gen-image' },
            { id: 'outside', type: 'text-node' },
            { id: 'not-in-pool', type: 'input-image' },
        ];

        const first = drawRecipeRuntimeBindings({ recipe, nodes, random: () => 0 });
        const second = drawRecipeRuntimeBindings({ recipe, nodes, random: () => 0 });
        const nextCycle = drawRecipeRuntimeBindings({ recipe, nodes, random: () => 0 });

        expect(first.pool).toBe('pool-a');
        expect(second.pool).toBe('pool-b');
        expect(nextCycle.pool).toBe('pool-a');
        expect([first.pool, second.pool]).not.toContain('not-in-pool');
        expect(importProductionRecipeJson(exportProductionRecipeJson(recipe))?.slots
            .find((slot) => slot.id === 'pool')?.poolNodeIds).toEqual(['pool-a', 'pool-b', 'outside']);
        const brief = buildRecipeRunBrief(recipe, first);
        expect(brief).toContain('自主决定合理张数');
        expect(brief).toContain('Agent 负责中途审核');
        expect(brief).toContain('完整详情页套图');
    });

    it('normalizes an edited draft and stores it as a new version', () => {
        const recipe = createRecipeFromSkill({ skillId: 'skill-1', skillName: '海报', now: 10 });
        const output = recipe.slots.find((slot) => slot.role === 'output')!;
        const revised = reviseProductionRecipe(recipe, {
            goal: '制作一张竖版海报',
            slots: recipe.slots.map((slot) => slot.id === output.id ? {
                ...slot,
                generation: {
                    model: 'gpt-image-2', ratio: '9:16', resolution: '2K', quantity: 2,
                    promptTemplate: '根据 {{goal}} 生成 {{outputLabel}}',
                },
                references: [{ inputSlotId: 'slot-input-1', inputType: 'oref', referenceRole: 'character' }],
            } : slot),
        }, '调整竖版参数', 20);
        expect(revised.currentVersion).toBe(2);
        expect(revised.updatedAt).toBe(20);
        expect(revised.versions.at(-1)?.summary).toBe('调整竖版参数');
        expect(revised.slots.find((slot) => slot.id === output.id)?.generation?.ratio).toBe('9:16');
    });

    it('builds a skill recipe and a ghost preview from bound slots', () => {
        const recipe = createRecipeFromSkill({
            skillId: 'skill-poster',
            skillName: '参考图成品海报',
            now: 3,
        });
        expect(recipe.sourceSkillName).toBe('参考图成品海报');
        expect(recipe.slots[0]?.role).toBe('input');
        const bound = bindRecipeSlot(recipe, recipe.slots[0].id, 'node-ref');
        const preview = buildRecipeGhostPreview(bound);
        expect(preview.operations.some((item) => item.kind === 'create')).toBe(true);
        expect(preview.operations.some((item) => item.kind === 'connect' && item.fromNodeId === 'node-ref')).toBe(true);
        expect(buildRecipeRunBrief(bound)).toContain('按生产模板');
        expect(buildRecipeRunBrief(bound)).toContain('node-ref');
    });

    it('compiles the exact create-connect-run sequence with stable ids', () => {
        const recipe = createRecipeFromSkill({
            skillId: 'skill-poster',
            skillName: '参考图成品海报',
            goal: '生成一张黄色促销海报',
            projectId: 'project-1',
            now: 3,
        });
        const inputSlot = recipe.slots.find((slot) => slot.role === 'input')!;
        const bound = bindRecipeSlot(recipe, inputSlot.id, 'node-ref');
        const nodes = [{
            id: 'node-ref', type: 'input-image', nodeName: '参考图', x: 0, y: 0,
            width: 100, height: 100,
        }];
        const plan = compileProductionRecipeExecution({
            recipe: bound,
            projectId: 'project-1',
            nodes,
            connections: [],
            now: 500,
        });
        const repeated = compileProductionRecipeExecution({
            recipe: bound,
            projectId: 'project-1',
            nodes,
            connections: [],
            now: 500,
        });

        expect(plan.valid).toBe(true);
        expect(plan.id).toBe(repeated.id);
        expect(plan.outputNodeIds).toEqual(repeated.outputNodeIds);
        expect(plan.actions.map((action) => action.action)).toEqual([
            'create_node', 'connect_nodes', 'run_generation',
        ]);
        expect(plan.actions[0]?.payload).toMatchObject({
            id: plan.outputNodeIds[0],
            type: 'gen-image',
            skipAutoRun: true,
        });
        expect(plan.actions[1]?.payload).toMatchObject({
            fromNodeId: 'node-ref',
            toNodeId: plan.outputNodeIds[0],
        });
        expect(plan.actions[2]?.dependsOn).toEqual([plan.actions[1]?.id]);
        const preview = recipeExecutionPlanToDiffPreview(plan);
        expect(preview.operations.map((operation) => operation.kind)).toEqual(['create', 'connect', 'run']);

        const run = createProductionRunFromRecipePlan(plan, {
            ...state(),
            nodes: [{
                id: 'node-ref', type: 'input-image', nodeName: '参考图', x: 0, y: 0,
                width: 100, height: 100, hasMedia: true,
            }],
        });
        expect(run.status).toBe('running');
        expect(run.tasks[0]?.nodeIds).toEqual(plan.outputNodeIds);
        expect(run.artifacts.some((artifact) => artifact.nodeId === 'node-ref' && artifact.kind === 'input')).toBe(true);
    });

    it('blocks missing or stale required bindings before execution', () => {
        const recipe = createRecipeFromSkill({
            skillId: 'skill-poster',
            skillName: '海报',
            projectId: 'project-1',
            now: 3,
        });
        const missing = compileProductionRecipeExecution({
            recipe,
            projectId: 'project-1',
            nodes: [],
            connections: [],
            now: 500,
        });
        expect(missing.valid).toBe(false);
        expect(missing.issues.some((issue) => issue.code === 'missing_required_input')).toBe(true);

        const inputSlot = recipe.slots.find((slot) => slot.role === 'input')!;
        const bound = bindRecipeSlot(recipe, inputSlot.id, 'node-ref');
        const plan = compileProductionRecipeExecution({
            recipe: bound,
            projectId: 'project-1',
            nodes: [{ id: 'node-ref', type: 'input-image', x: 0, y: 0, width: 1, height: 1 }],
            now: 501,
        });
        const staleIssues = validateProductionRecipeExecutionPlan(plan, {
            projectId: 'project-2',
            nodes: [],
        });
        expect(staleIssues.some((issue) => issue.code === 'project_mismatch' && issue.severity === 'error')).toBe(true);
        expect(staleIssues.some((issue) => issue.code === 'bound_node_missing')).toBe(true);
    });

    it('recreates a stale output binding instead of blocking the workflow', () => {
        const recipe = createRecipeFromSkill({
            skillId: 'skill-poster', skillName: '海报', projectId: 'project-1', now: 3,
        });
        const inputSlot = recipe.slots.find((slot) => slot.role === 'input')!;
        const outputSlot = recipe.slots.find((slot) => slot.role === 'output')!;
        const bound = bindRecipeSlot(
            bindRecipeSlot(recipe, inputSlot.id, 'node-ref'),
            outputSlot.id,
            'deleted-output',
        );
        const plan = compileProductionRecipeExecution({
            recipe: bound,
            projectId: 'project-1',
            nodes: [{ id: 'node-ref', type: 'input-image', x: 0, y: 0, width: 1, height: 1 }],
            now: 502,
        });

        expect(plan.valid).toBe(true);
        expect(plan.issues).toContainEqual(expect.objectContaining({
            code: 'bound_node_missing',
            severity: 'warning',
            slotId: outputSlot.id,
        }));
        expect(plan.actions.some((action) => action.action === 'create_node' && action.slotId === outputSlot.id)).toBe(true);
    });

    it('reuses a bound output and skips an existing connection', () => {
        const recipe = createRecipeFromSkill({
            skillId: 'skill-poster', skillName: '海报', projectId: 'project-1', now: 3,
        });
        const inputSlot = recipe.slots.find((slot) => slot.role === 'input')!;
        const outputSlot = recipe.slots.find((slot) => slot.role === 'output')!;
        const bound = bindRecipeSlot(
            bindRecipeSlot(recipe, inputSlot.id, 'node-ref'),
            outputSlot.id,
            'node-output',
        );
        const plan = compileProductionRecipeExecution({
            recipe: bound,
            projectId: 'project-1',
            nodes: [
                { id: 'node-ref', type: 'input-image', x: 0, y: 0, width: 1, height: 1 },
                { id: 'node-output', type: 'gen-image', x: 0, y: 0, width: 1, height: 1 },
            ],
            connections: [{ id: 'c1', from: 'node-ref', to: 'node-output' }],
            now: 502,
        });
        expect(plan.actions.map((action) => action.action)).toEqual(['update_node', 'run_generation']);
        expect(plan.outputNodeIds).toEqual(['node-output']);
    });

    it('replays stored generation parameters, prompt variables and reference semantics', () => {
        const base = createRecipeFromSkill({
            skillId: 'skill-video', skillName: '运镜视频', projectId: 'project-1', now: 3,
        });
        const inputSlot = base.slots.find((slot) => slot.role === 'input')!;
        const outputSlot = base.slots.find((slot) => slot.role === 'output')!;
        const bound = bindRecipeSlot(base, inputSlot.id, 'node-ref');
        const recipe = {
            ...bound,
            slots: bound.slots.map((slot) => slot.id === outputSlot.id ? {
                ...slot,
                kind: 'video' as const,
                nodeType: 'gen-video',
                generation: {
                    model: 'seedance-2.0', platformGroup: 'volcengine', ratio: '16:9',
                    resolution: '1080p', duration: 5, quantity: 3,
                    promptTemplate: '{{recipeName}}：制作 {{outputLabel}}，目标 {{goal}}',
                    advanced: { seedanceGenerateAudio: true },
                },
                references: [{ inputSlotId: inputSlot.id, inputType: 'veo_start', referenceRole: 'scene' as const }],
            } : slot),
        };
        const plan = compileProductionRecipeExecution({
            recipe,
            projectId: 'project-1',
            nodes: [{ id: 'node-ref', type: 'input-image', x: 0, y: 0, width: 1, height: 1 }],
            connections: [],
            now: 700,
        });
        expect(plan.actions[0]?.payload).toMatchObject({
            type: 'gen-video', model: 'seedance-2.0', platformGroup: 'volcengine', ratio: '16:9',
            resolution: '1080p', duration: 5, batchCount: 3, batchSize: 3,
            prompt: expect.stringContaining('运镜视频：制作 成品'),
            _recipeExactSettings: true,
            settings: { seedanceGenerateAudio: true },
        });
        expect(plan.actions[0]?.payload.settings).not.toHaveProperty('_recipeExactSettings');
        expect(plan.actions[1]?.payload).toMatchObject({
            inputType: 'veo_start', referenceRole: 'scene',
        });
    });

    it('allows an edited output to explicitly use no reference inputs', () => {
        const base = createRecipeFromSkill({ skillId: 'skill-1', skillName: '纯文生图', now: 1 });
        const input = base.slots.find((slot) => slot.role === 'input')!;
        const bound = bindRecipeSlot(base, input.id, 'node-ref');
        const recipe = {
            ...bound,
            slots: bound.slots.map((slot) => slot.role === 'output' ? { ...slot, references: [] } : slot),
        };
        const plan = compileProductionRecipeExecution({
            recipe,
            nodes: [{ id: 'node-ref', type: 'input-image', x: 0, y: 0, width: 1, height: 1 }],
            connections: [],
            now: 800,
        });
        expect(plan.actions.some((action) => action.action === 'connect_nodes')).toBe(false);
        expect(plan.actions.map((action) => action.action)).toEqual(['create_node', 'run_generation']);
    });
});

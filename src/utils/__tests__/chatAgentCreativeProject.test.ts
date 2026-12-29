import { describe, expect, it } from 'vitest';
import {
    approveCreativeProject,
    buildCreativeProjectContext,
    clampCreativeProjectGenerationQuantity,
    continueCreativeProjectAfterSubmit,
    createCreativeProjectFromPlan,
    markCreativeProjectTaskSubmitted,
    normalizeCreativeProject,
    syncCreativeProjectWithCanvas,
    updateCreativeProjectTask,
} from '../chatAgentCreativeProject';

const plan = {
    name: '恐怖风角色资产',
    goal: '制作一套与参考图一致的角色、场景和武器资产',
    styleBible: {
        summary: '冷色青灰底，暗红点缀，粗粝插画与等轴测游戏资产。',
        mustKeep: ['低饱和青灰', '暗红点缀'],
        avoid: ['明亮卡通渲染'],
        referenceNodeIds: ['reference-1'],
        confidence: 'high',
    },
    tasks: [
        { id: 'characters', title: '人物角色合集', category: 'character', description: '6 名角色', quantity: 1, priority: 'high' },
        { id: 'props', title: '场景道具合集', category: 'prop', description: '10 件场景道具', quantity: 1, priority: 'medium' },
    ],
};

describe('chatAgentCreativeProject', () => {
    it('normalizes a model-authored plan into an approval-gated project', () => {
        const project = createCreativeProjectFromPlan(plan);
        expect(project).toMatchObject({ phase: 'awaiting_approval', name: '恐怖风角色资产' });
        expect(project?.tasks).toHaveLength(2);
        expect(project?.styleBible.referenceNodeIds).toEqual(['reference-1']);
    });

    it('approves only the first pending batch and retains the style bible', () => {
        const project = createCreativeProjectFromPlan(plan)!;
        const approved = approveCreativeProject(project);
        expect(approved.phase).toBe('producing');
        expect(approved.tasks[0].status).toBe('approved');
        expect(approved.tasks[1].status).toBe('pending');
        expect(approved.styleBible.summary).toContain('冷色青灰');
    });

    it('can approve all pending tasks for same-turn variant batches', () => {
        const project = createCreativeProjectFromPlan(plan)!;
        const approved = approveCreativeProject(project, { allPending: true });
        expect(approved.tasks.every((task) => task.status === 'approved')).toBe(true);
    });

    it('advances the next pending task after a submit', () => {
        const approved = approveCreativeProject(createCreativeProjectFromPlan(plan)!);
        const firstDone = updateCreativeProjectTask(approved, { taskId: 'characters', status: 'completed' })!;
        const continued = continueCreativeProjectAfterSubmit(firstDone);
        expect(continued.tasks[0].status).toBe('completed');
        expect(continued.tasks[1].status).toBe('approved');
    });

    it('提交后保持生成中，同时推进下一项', () => {
        const approved = approveCreativeProject(createCreativeProjectFromPlan(plan)!);
        const submitted = markCreativeProjectTaskSubmitted(approved, 'characters', 'gen-characters');
        expect(submitted.tasks[0]).toMatchObject({
            status: 'generating',
            generationNodeIds: ['gen-characters'],
            note: '已写入提示词并发送',
        });
        expect(submitted.tasks[1].status).toBe('approved');
    });

    it('waits for every API submission before checking a multi-output task', () => {
        const project = approveCreativeProject(createCreativeProjectFromPlan({
            ...plan,
            tasks: [{ ...plan.tasks[0], quantity: 2 }],
        })!);
        const first = markCreativeProjectTaskSubmitted(project, 'characters', 'gen-1');
        expect(first.tasks[0].status).toBe('generating');
        const second = markCreativeProjectTaskSubmitted(first, 'characters', 'gen-2');
        expect(second.tasks[0].status).toBe('generating');
        expect(syncCreativeProjectWithCanvas(second, { nodes: [
            { id: 'gen-1', hasOutput: true }, { id: 'gen-2', isGenerating: true },
        ] }).tasks[0].status).toBe('generating');
        expect(syncCreativeProjectWithCanvas(second, { nodes: [
            { id: 'gen-1', hasOutput: true }, { id: 'gen-2', hasOutput: true },
        ] }).tasks[0].status).toBe('completed');
    });

    it('修正旧版空节点误完成，并保留失败状态', () => {
        const project = createCreativeProjectFromPlan({ ...plan, tasks: [{
            ...plan.tasks[0], status: 'completed', generationNodeIds: ['gen-1'],
        }] })!;
        expect(syncCreativeProjectWithCanvas(project, { nodes: [{ id: 'gen-1' }] }).tasks[0].status).toBe('generating');
        expect(syncCreativeProjectWithCanvas(project, { nodes: [{ id: 'gen-1', errorMsg: '生成失败' }] }).tasks[0].status).toBe('blocked');
        expect(syncCreativeProjectWithCanvas(project, { nodes: [] }).tasks[0].status).toBe('blocked');
    });

    it('advances tasks and marks the project complete once every task is complete', () => {
        const approved = approveCreativeProject(createCreativeProjectFromPlan(plan)!);
        const reviewed = updateCreativeProjectTask(approved, {
            taskId: 'characters', status: 'review', generationNodeIds: ['gen-characters'],
        })!;
        expect(reviewed.phase).toBe('review');
        expect(reviewed.tasks[0].generationNodeIds).toEqual(['gen-characters']);
        const oneDone = updateCreativeProjectTask(reviewed, { taskId: 'characters', status: 'completed' })!;
        const complete = updateCreativeProjectTask(oneDone, { taskId: 'props', status: 'completed' })!;
        expect(complete.phase).toBe('completed');
    });

    it('rejects empty persisted values and supplies compact model context', () => {
        expect(normalizeCreativeProject({})).toBeNull();
        const project = createCreativeProjectFromPlan(plan)!;
        const context = buildCreativeProjectContext(project);
        expect(context).toContain('awaiting_approval');
        expect(context).toContain('characters');
    });

    it('checks generate tasks when canvas outputs are ready, then review tasks', () => {
        const project = approveCreativeProject(
            createCreativeProjectFromPlan({
                name: '图一风格迁移到图二的三张变体',
                goal: '三张变体',
                styleBible: { summary: '海报风', mustKeep: [], avoid: [], referenceNodeIds: [] },
                tasks: [
                    { id: 'refs', title: '建立两张参考图节点', quantity: 2, status: 'completed' },
                    { id: 'gens', title: '生成三张风格一致变体', quantity: 3, status: 'approved' },
                    { id: 'review', title: '整理并检查三张输出', quantity: 3, status: 'approved' },
                ],
            })!,
            { allPending: true },
        );
        const generating = syncCreativeProjectWithCanvas(
            project,
            {
                nodes: [
                    { id: 'v1', type: 'gen-image', hasOutput: false, isGenerating: true },
                    { id: 'v2', type: 'gen-image', hasOutput: false, isGenerating: true },
                    { id: 'v3', type: 'gen-image', hasOutput: false, isGenerating: true },
                ],
            },
            new Set(['v1', 'v2', 'v3']),
        );
        expect(generating.tasks.find((t) => t.id === 'gens')?.status).toBe('generating');
        expect(generating.tasks.find((t) => t.id === 'review')?.status).not.toBe('completed');

        const done = syncCreativeProjectWithCanvas(generating, {
            nodes: [
                { id: 'v1', type: 'gen-image', hasOutput: true, isGenerating: false },
                { id: 'v2', type: 'gen-image', hasOutput: true, isGenerating: false },
                { id: 'v3', type: 'gen-image', hasOutput: true, isGenerating: false },
            ],
        });
        expect(done.tasks.find((t) => t.id === 'gens')?.status).toBe('completed');
        expect(done.tasks.find((t) => t.id === 'review')?.status).toBe('completed');
        expect(done.phase).toBe('completed');
    });

    it('completes generate tasks from canvas content when hasOutput is missing', () => {
        const project = approveCreativeProject(
            createCreativeProjectFromPlan({
                name: '图一风格迁移到图二的三张变体',
                goal: '三张变体',
                styleBible: { summary: '海报风', mustKeep: [], avoid: [], referenceNodeIds: [] },
                tasks: [
                    { id: 'refs', title: '建立两张参考图节点', quantity: 2, status: 'approved' },
                    { id: 'gens', title: '生成三张风格一致变体', quantity: 3, status: 'approved' },
                    { id: 'review', title: '整理并检查三张输出', quantity: 3, status: 'approved' },
                ],
            })!,
            { allPending: true },
        );
        const generating = syncCreativeProjectWithCanvas(
            project,
            {
                nodes: [
                    { id: 'r1', type: 'input-image', content: 'ref-a' },
                    { id: 'r2', type: 'input-image', content: 'ref-b' },
                    { id: 'v1', type: 'gen-image', content: '', isGenerating: true },
                    { id: 'v2', type: 'gen-image', content: '', isGenerating: true },
                    { id: 'v3', type: 'gen-image', content: '', isGenerating: true },
                ],
            },
            new Set(['v1', 'v2', 'v3']),
        );
        expect(generating.tasks.find((t) => t.id === 'refs')?.status).toBe('completed');
        expect(generating.tasks.find((t) => t.id === 'gens')?.status).toBe('generating');
        expect(generating.tasks.find((t) => t.id === 'gens')?.generationNodeIds).toEqual(['v1', 'v2', 'v3']);

        const done = syncCreativeProjectWithCanvas(generating, {
            nodes: [
                { id: 'r1', type: 'input-image', content: 'ref-a' },
                { id: 'r2', type: 'input-image', content: 'ref-b' },
                { id: 'v1', type: 'gen-image', content: 'https://oss/v1.png', isGenerating: false },
                { id: 'v2', type: 'gen-image', content: 'https://oss/v2.png', isGenerating: false },
                { id: 'v3', type: 'gen-image', content: 'https://oss/v3.png', isGenerating: false },
            ],
        });
        expect(done.tasks.find((t) => t.id === 'gens')?.status).toBe('completed');
        expect(done.tasks.find((t) => t.id === 'review')?.status).toBe('completed');
    });

    it('clamps generation task quantity to the user-stated count', () => {
        const project = createCreativeProjectFromPlan({
            name: '海报',
            goal: '做一张',
            styleBible: { summary: '海报风', mustKeep: [], avoid: [], referenceNodeIds: [] },
            tasks: [
                { id: 'refs', title: '建立本轮三张附件参考节点', quantity: 3 },
                { id: 'gens', title: '提交三张游戏界面展示变体', quantity: 3 },
            ],
        })!;
        const clamped = clampCreativeProjectGenerationQuantity(project, 1);
        expect(clamped.tasks.find((t) => t.id === 'refs')?.quantity).toBe(3);
        expect(clamped.tasks.find((t) => t.id === 'gens')?.quantity).toBe(1);
        expect(clamped.tasks.find((t) => t.id === 'gens')?.title).toContain('一张');
    });
});

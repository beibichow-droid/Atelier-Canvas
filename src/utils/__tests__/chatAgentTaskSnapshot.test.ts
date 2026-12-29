import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '../../types';
import { attachAgentTaskSnapshot, canvasApiKindLabel, deriveAgentTaskSnapshot } from '../chatAgentTaskSnapshot';
import { todosToSnapshot } from '../taskProgress.util';

const message = (patch: Partial<ChatMessage>): ChatMessage => ({
    id: 'm1',
    role: 'assistant',
    content: '',
    ...patch,
});

describe('chatAgentTaskSnapshot', () => {
    it('maps canvas node types to third-party API labels', () => {
        expect(canvasApiKindLabel('gen-image')).toBe('图片生成');
        expect(canvasApiKindLabel('fal-rembg')).toBe('抠图');
        expect(canvasApiKindLabel('virtual-try-on')).toBe('商品合图');
        expect(canvasApiKindLabel('video-relight')).toBe('光照重置');
        expect(canvasApiKindLabel('run_generation')).toBe('提交生成');
    });

    it('derives tasks from creative project instead of flattening markdown', () => {
        const snapshot = deriveAgentTaskSnapshot(message({
            agentCreativeProject: {
                version: 1,
                name: '火焰狐龙海报',
                goal: '做一张封面',
                phase: 'producing',
                styleBible: { summary: '二维平涂', mustKeep: [], avoid: [], referenceNodeIds: [] },
                updatedAt: 1,
                tasks: [
                    {
                        id: 'poster',
                        title: '火焰狐龙烈焰主视觉封面',
                        category: 'gen-image',
                        description: '保留橙色火焰系狐狸身形',
                        quantity: 1,
                        priority: 'high',
                        status: 'generating',
                        dependsOn: [],
                        generationNodeIds: ['n1'],
                    },
                ],
            },
        }));
        expect(snapshot?.plan_ready).toBe(true);
        expect(snapshot?.tasks[0]).toMatchObject({
            subject: '火焰狐龙烈焰主视觉封面',
            status: 'completed',
        });
        expect(snapshot?.tasks[0].description).toContain('图片生成');
    });

    it('keeps a creative task in progress when the linked receipt was only prepared', () => {
        const snapshot = deriveAgentTaskSnapshot(message({
            agentCreativeProject: {
                version: 1,
                name: '今晚早睡',
                goal: '海报封面',
                phase: 'completed',
                styleBible: { summary: '', mustKeep: [], avoid: [], referenceNodeIds: [] },
                updatedAt: 1,
                tasks: [{
                    id: 'poster',
                    title: '海报封面-今晚早睡',
                    category: 'gen-image',
                    description: 'poster 生成已完成，请查看画布结果',
                    quantity: 1,
                    priority: 'high',
                    status: 'completed',
                    dependsOn: [],
                    generationNodeIds: ['n1'],
                }],
            },
            toolSteps: [{
                id: 's1',
                tool: 'execute_canvas_action',
                action: 'create_node',
                summary: '已创建',
                ok: true,
                generation: {
                    nodeId: 'n1',
                    title: '海报封面-今晚早睡',
                    prompt: '黑猫与白猫今晚早睡海报',
                    status: 'prepared',
                    referenceIndexes: [1],
                    referenceRoles: ['primary'],
                },
            }],
        }));
        expect(snapshot?.tasks[0]).toMatchObject({
            subject: '海报封面-今晚早睡',
            status: 'in_progress',
        });
    });

    it('marks production-run generating tasks complete after the API is submitted', () => {
        const snapshot = deriveAgentTaskSnapshot(message({
            agentProductionRun: {
                version: 1,
                id: 'run-1',
                projectId: null,
                name: '三套海报',
                goal: '出三张',
                status: 'running',
                tasks: [
                    { id: 't1', title: '海报1-磁怪飞碟精灵', category: 'gen-image', quantity: 1, status: 'running', nodeIds: ['n1'] },
                    { id: 't2', title: '海报2-雷角飞马精灵', category: 'gen-image', quantity: 1, status: 'running', nodeIds: ['n2'] },
                    { id: 't3', title: '海报3-重炮机甲精灵', category: 'gen-image', quantity: 1, status: 'running', nodeIds: ['n3'] },
                ],
            } as import('../productionRun').ProductionRun,
        }));
        expect(snapshot?.tasks.map((task) => task.status)).toEqual(['completed', 'completed', 'completed']);
        expect(snapshot?.tasks.every((task) => !task.active_form)).toBe(true);
    });

    it('marks submitted receipts complete once the generation API is sent', () => {
        const snapshot = deriveAgentTaskSnapshot(message({
            toolSteps: [{
                id: 's1',
                tool: 'execute_canvas_action',
                action: 'run_generation',
                summary: '已提交',
                ok: true,
                generation: {
                    nodeId: 'n1',
                    title: '海报封面-今晚早睡',
                    prompt: '黑猫今晚早睡',
                    status: 'submitted',
                    referenceIndexes: [1],
                    referenceRoles: ['primary'],
                },
            }],
        }));
        expect(snapshot?.tasks[0]).toMatchObject({
            subject: '海报封面-今晚早睡',
            status: 'completed',
        });
    });

    it('todowrite snapshot is not overwritten by later generation receipts', () => {
        const locked = todosToSnapshot([{ content: '分析参考图', status: 'completed' }, { content: '提交图片生成', status: 'in_progress' }]);
        const next = attachAgentTaskSnapshot(message({
            agentTaskSnapshot: locked!,
            toolSteps: [{
                id: 's1',
                tool: 'execute_canvas_action',
                action: 'run_generation',
                summary: '已提交',
                ok: true,
                generation: {
                    nodeId: 'n1',
                    title: '图片生成',
                    prompt: '橙色狐狸',
                    status: 'submitted',
                    referenceIndexes: [],
                    referenceRoles: [],
                },
            }],
        }));
        expect(next.agentTaskSnapshot?.source).toBe('todowrite');
        expect(next.agentTaskSnapshot?.tasks.map((task) => task.subject)).toEqual(['分析参考图', '提交图片生成']);
    });
});

import { describe, expect, it } from 'vitest';
import type { SafeCanvasAgentState } from '../canvasAgentBridgeState';
import { productionDesktopNotices } from '../productionNotification';
import { beginProductionRun, type ProductionRun } from '../productionRun';

function run(overrides: Partial<ProductionRun> = {}): ProductionRun {
    const state = {
        ok: true,
        version: 1,
        projectId: 'project-notice',
        stateVersion: 1,
        updatedAt: 1,
        projectName: '通知测试',
        view: { zoom: 1, centerX: 0, centerY: 0 },
        selectedNodeId: null,
        selectedNodeIds: [],
        nodes: [],
        connections: [],
        visibleModels: [],
        availableWorkflows: [],
        projectIntelligence: {
            version: 1,
            projectId: 'project-notice',
            projectName: '通知测试',
            stage: 'empty',
            updatedAt: 1,
            canonicalReferences: [],
            versionGroups: [],
            assetIndex: [],
            qualityChecks: [],
            risks: [],
            nextActions: [],
        },
    } as SafeCanvasAgentState;
    return { ...beginProductionRun({ goal: '批量生成主图', state, now: 10 }), ...overrides };
}

describe('productionDesktopNotices', () => {
    it('points a failed run at its blocked canvas node', () => {
        const notices = productionDesktopNotices(run({
            status: 'failed',
            lastError: '网络中断',
            tasks: [{
                id: 'task-1', title: '生成主图', category: 'image', quantity: 1,
                status: 'blocked', nodeIds: ['gen-1'],
            }],
        }));
        expect(notices).toHaveLength(1);
        expect(notices[0]).toMatchObject({ kind: 'run_failed', nodeId: 'gen-1' });
        expect(notices[0]?.body).toContain('重试失败步骤');
    });

    it('waits for auto-save before announcing completion', () => {
        const pending = run({
            status: 'reviewing',
            delivery: {
                config: {
                    autoSave: true,
                    directory: 'D:\\成品',
                    fileNameTemplate: '{{index}}',
                    collisionPolicy: 'increment',
                },
                status: 'pending',
                files: [],
            },
        });
        expect(productionDesktopNotices(pending)).toEqual([]);
        expect(productionDesktopNotices({
            ...pending,
            delivery: { ...pending.delivery!, status: 'completed', files: [{
                nodeId: 'gen-1', sourceKey: 'gen-1:0', fileName: '01.png', path: 'D:\\成品\\01.png', savedAt: 20,
            }] },
        })[0]).toMatchObject({
            kind: 'delivered',
            title: '生产任务已完成',
            outputDirectory: 'D:\\成品',
        });
    });

    it('offers directory recovery when delivery fails', () => {
        const notice = productionDesktopNotices(run({
            status: 'reviewing',
            delivery: {
                config: {
                    autoSave: true,
                    directory: 'D:\\只读',
                    fileNameTemplate: '{{index}}',
                    collisionPolicy: 'increment',
                },
                status: 'failed',
                files: [],
                error: '没有写入权限',
            },
        }))[0];
        expect(notice).toMatchObject({ kind: 'delivery_failed', title: '成品保存失败' });
        expect(notice?.body).toContain('更换目录');
    });
});

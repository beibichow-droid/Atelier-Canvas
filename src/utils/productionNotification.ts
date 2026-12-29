import type { ProductionRun } from './productionRun';

export type ProductionDesktopNotice = {
    key: string;
    kind: 'run_failed' | 'delivery_failed' | 'ready' | 'delivered';
    title: string;
    body: string;
    nodeId?: string;
    outputDirectory?: string;
};

function runLabel(run: ProductionRun): string {
    return String(run.name || run.goal || '生产任务').trim() || '生产任务';
}

function failedNodeId(run: ProductionRun): string | undefined {
    return run.tasks.find((task) => task.status === 'blocked' && task.nodeIds[0])?.nodeIds[0]
        || run.artifacts.find((artifact) => artifact.status === 'failed')?.nodeId;
}

/**
 * 从同一份持久化运行状态生成通知，运行时只负责展示与去重。
 * 自动保存任务在真正落盘前不会提前报“完成”。
 */
export function productionDesktopNotices(run: ProductionRun): ProductionDesktopNotice[] {
    const notices: ProductionDesktopNotice[] = [];
    const label = runLabel(run);

    if (run.status === 'failed') {
        const error = String(run.lastError || '执行失败').trim();
        notices.push({
            key: `${run.id}:run-failed:${error}`,
            kind: 'run_failed',
            title: '生产任务失败',
            body: `${label}：${error}。点击查看并重试失败步骤`,
            nodeId: failedNodeId(run),
        });
    }

    if (run.delivery?.config.autoSave && run.delivery.status === 'failed') {
        const error = String(run.delivery.error || '无法写入输出目录').trim();
        notices.push({
            key: `${run.id}:delivery-failed:${error}:${run.delivery.files.length}`,
            kind: 'delivery_failed',
            title: '成品保存失败',
            body: `${label}：${error}。点击重试或更换目录`,
        });
    } else if (run.delivery?.config.autoSave && run.delivery.status === 'completed') {
        notices.push({
            key: `${run.id}:delivered:${run.delivery.files.length}:${run.delivery.config.directory}`,
            kind: 'delivered',
            title: '生产任务已完成',
            body: `${label}：已保存 ${run.delivery.files.length} 个成品。点击查看输出目录`,
            outputDirectory: run.delivery.config.directory,
        });
    } else if (!run.delivery?.config.autoSave && (run.status === 'reviewing' || run.status === 'completed')) {
        notices.push({
            key: `${run.id}:ready`,
            kind: 'ready',
            title: run.status === 'reviewing' ? '生产产物已就绪' : '生产任务已完成',
            body: `${label}。点击查看任务与产物`,
        });
    }

    return notices;
}

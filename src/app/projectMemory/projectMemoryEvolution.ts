import { getProjectMemoryState, upsertProjectMemoryCandidate } from '../../stores/projectMemoryStore';
import { listProductionHistory, subscribeProductionHistory, type ProductionHistoryRecord } from '../../utils/productionHistory';

function successfulSteps(record: ProductionHistoryRecord) {
    return record.events.filter(event => event.kind === 'tool.completed' && event.ok === true && event.tool && event.tool !== 'request_asset_decision');
}

function userApprovedResult(record: ProductionHistoryRecord): boolean {
    return record.events.some(event => event.kind === 'tool.completed' && event.ok === true
        && event.tool === 'request_asset_decision' && event.summary.startsWith('已确认唯一正稿'));
}

/** Repeated successful tool sequences become reviewable personal workflow memories. */
export function learnProjectMemoryWorkflows(records = listProductionHistory()): number {
    if (!getProjectMemoryState().learning.workflowEvolution) return 0;
    const groups = new Map<string, ProductionHistoryRecord[]>();
    for (const record of records) {
        if (record.status !== 'completed' || !record.taskCount || record.completedCount < record.taskCount) continue;
        if (!record.projectId || !userApprovedResult(record)) continue;
        const steps = successfulSteps(record);
        if (steps.length < 2 || record.events.some(event => event.kind === 'tool.aborted' || event.ok === false)) continue;
        // ponytail: match exact tool/action sequences; add semantic grouping when similar tasks need to share a workflow.
        const signature = JSON.stringify([record.projectId, (record.goal || record.name).trim().replace(/\s+/g, ''), steps.map(event => [event.tool, event.action || ''])]);
        const group = groups.get(signature) ?? [];
        if (!group.some(item => item.runId === record.runId)) group.push(record);
        groups.set(signature, group);
    }
    let created = 0;
    for (const [signature, samples] of groups) {
        if (samples.length < 3) continue;
        let hash = 2166136261;
        for (const char of signature) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
        const originKey = `evolved-workflow:${(hash >>> 0).toString(16)}`;
        // Confirmed, dismissed and expired suggestions remain under the user's control.
        if (getProjectMemoryState().items.some(item => item.originKey === originKey)) continue;
        samples.sort((a, b) => b.updatedAt - a.updatedAt);
        const latest = samples[0];
        const steps = successfulSteps(latest).map(event => event.summary || [event.tool, event.action].filter(Boolean).join(' · '));
        const before = new Set(getProjectMemoryState().items.map(item => item.id));
        const candidate = upsertProjectMemoryCandidate({
            scope: 'personal', category: 'workflow', originKey,
            content: `创作经验：${latest.name}。适用需求：${latest.goal || latest.name}。参考流程：${steps.join(' → ')}。复用前重新确认当前素材、模型与输出要求。`,
            experience: { kind: 'workflow', task: latest.goal || latest.name, projectId: latest.projectId!, signals: samples.slice(0, 24).map(sample => sample.runId) },
            evidence: samples.slice(0, 24).map(sample => ({ id: `workflow-${sample.runId}`, type: 'production_run', sourceId: sample.runId, label: sample.name })),
        });
        if (candidate && !before.has(candidate.id)) created++;
    }
    return created;
}

/** Event driven; starting the app does not scan or mutate old projects. */
export function startProjectMemoryEvolution(): () => void {
    const completed = new Set(listProductionHistory().filter(record => record.status === 'completed' && userApprovedResult(record)).map(record => record.runId));
    return subscribeProductionHistory(() => {
        const records = listProductionHistory();
        const fresh = records.filter(record => record.status === 'completed' && userApprovedResult(record) && !completed.has(record.runId));
        fresh.forEach(record => completed.add(record.runId));
        if (fresh.length) learnProjectMemoryWorkflows(records);
    });
}

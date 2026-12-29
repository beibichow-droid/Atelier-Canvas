import { beforeEach, expect, it } from 'vitest';
import { buildProjectMemoryPrompt, confirmProjectMemoryCandidate, getProjectMemoryState, mergeProjectMemoryStateSnapshots, purgeProjectMemoryItem, removeProjectMemoryItem, resetProjectMemoryStoreForTests, restoreProjectMemoryItem, setProjectMemoryLearning, upsertProjectMemoryItem } from '../../stores/projectMemoryStore';
import { archiveProductionHistoryRecord, resetProductionHistoryForTests, type ProductionHistoryRecord } from '../../utils/productionHistory';
import type { ProductionRun } from '../../utils/productionRun';
import { learnProjectMemoryWorkflows, startProjectMemoryEvolution } from './projectMemoryEvolution';
import { captureProjectMemoryUtterances } from './useProjectMemoryAutoCapture';

function completed(runId: string): ProductionHistoryRecord {
    return { version: 1, runId, projectId: 'p', name: '角色海报', goal: '参考角色图制作海报', status: 'completed', taskCount: 2, completedCount: 2,
        runtimeMs: 100, currentStep: '完成', occupancy: { running: 0, queued: 0, maxConcurrent: 1 }, startedAt: 1, updatedAt: 100,
        scopeLabel: '画布', artifacts: [], approvals: [], changeSets: [], jobs: [], events: [
            { id: 'a', sequence: 1, at: 2, kind: 'tool.completed', tool: 'read_image', summary: '读取参考角色图', ok: true },
            { id: 'b', sequence: 2, at: 3, kind: 'tool.completed', tool: 'generate_image', summary: '按参考图制作角色海报', ok: true },
            { id: 'c', sequence: 3, at: 4, kind: 'tool.completed', tool: 'request_asset_decision', summary: '已确认唯一正稿 Image_1', ok: true },
        ] };
}
const samples = () => ['a', 'b', 'c'].map(completed);
beforeEach(() => { resetProjectMemoryStoreForTests(); resetProductionHistoryForTests(); });

function archiveSample(id: string) {
    const record = completed(id);
    const run: ProductionRun = { version: 1, id, projectId: record.projectId, name: record.name, goal: record.goal, status: record.status,
        scope: { kind: 'project', projectId: record.projectId, nodeIds: [], label: '画布', capturedStateVersion: 0 },
        permissionProfile: 'supervised', executionLimits: { maxConcurrentJobs: 1 },
        preflight: { estimatedJobCount: 2, inputNodeCount: 1, riskLevel: 'low', requiresApproval: [], warnings: [], summary: '' },
        tasks: ['a', 'b'].map(taskId => ({ id: taskId, title: '海报', category: 'image', quantity: 1, status: 'completed', nodeIds: [] })),
        artifacts: [], approvals: [], changeSets: [], events: record.events, pendingToolCalls: [], currentStateVersion: 0, startedAt: 1, updatedAt: 100, completedAt: 100 };
    archiveProductionHistoryRecord(run);
}

it('listens to real task archival, does not scan at startup, and unsubscribes cleanly', () => {
    archiveSample('a'); archiveSample('b');
    const stop = startProjectMemoryEvolution();
    expect(getProjectMemoryState().items).toHaveLength(0);
    archiveSample('c');
    expect(getProjectMemoryState().items).toHaveLength(1);
    archiveSample('c');
    expect(getProjectMemoryState().items).toHaveLength(1);
    stop();
    resetProjectMemoryStoreForTests();
    archiveSample('d');
    expect(getProjectMemoryState().items).toHaveLength(0);
});

it('requires three distinct completed successes and keeps a suggestion out of context until confirmed', () => {
    expect(learnProjectMemoryWorkflows([completed('a'), completed('a'), completed('b')])).toBe(0);
    expect(learnProjectMemoryWorkflows([...samples().slice(0, 2), { ...completed('c'), status: 'failed' }])).toBe(0);
    expect(learnProjectMemoryWorkflows(samples())).toBe(1);
    const item = getProjectMemoryState().items[0];
    expect(item).toMatchObject({ scope: 'personal', category: 'workflow', status: 'candidate' });
    expect(item.evidence.map(source => source.sourceId)).toEqual(['a', 'b', 'c']);
    expect(buildProjectMemoryPrompt({ projectId: 'p', query: '参考角色图制作海报' })).not.toContain('创作经验');
    confirmProjectMemoryCandidate(item.id);
    expect(buildProjectMemoryPrompt({ projectId: 'p', query: '参考角色图制作海报' })).toContain('创作经验');
    expect(learnProjectMemoryWorkflows(samples())).toBe(0);
    expect(getProjectMemoryState().items).toHaveLength(1);
});

it('does not treat completion, output selection or repeated tools across different tasks as approved workflows', () => {
    expect(learnProjectMemoryWorkflows(samples().map(record => ({ ...record, events: record.events.slice(0, 2) })))).toBe(0);
    expect(learnProjectMemoryWorkflows(samples().map(record => ({ ...record, events: record.events.map(event => event.tool === 'request_asset_decision' ? { ...event, summary: '已选择成品 Image_1' } : event) })))).toBe(0);
    expect(learnProjectMemoryWorkflows(samples().map((record, i) => ({ ...record, projectId: `p${i}` })))).toBe(0);
    expect(learnProjectMemoryWorkflows(samples().map((record, i) => ({ ...record, goal: `different task ${i}` })))).toBe(0);
    expect(getProjectMemoryState().items).toHaveLength(0);
});

it('does not learn failed, incomplete, aborted or different sequences', () => {
    const records = samples();
    expect(learnProjectMemoryWorkflows([records[0], records[1], { ...records[2], completedCount: 1 }])).toBe(0);
    expect(learnProjectMemoryWorkflows([records[0], records[1], { ...records[2], events: records[2].events.map(event => ({ ...event, ok: false })) }])).toBe(0);
    expect(learnProjectMemoryWorkflows([records[0], records[1], { ...records[2], events: [...records[2].events].reverse() }])).toBe(0);
});

it('respects learning switches and does not overwrite a confirmed edited workflow', () => {
    setProjectMemoryLearning('workflowEvolution', false);
    expect(learnProjectMemoryWorkflows(samples())).toBe(0);
    setProjectMemoryLearning('workflowEvolution', true);
    learnProjectMemoryWorkflows(samples());
    const item = getProjectMemoryState().items[0];
    confirmProjectMemoryCandidate(item.id);
    upsertProjectMemoryItem({ ...item, content: '自己修改过的工作流', markUserEdited: true });
    learnProjectMemoryWorkflows(samples());
    expect(getProjectMemoryState().items[0].content).toBe('自己修改过的工作流');
});

it('keeps dismissed and purged learned workflows forgotten across recovery and rescanning', () => {
    learnProjectMemoryWorkflows(samples());
    const original = getProjectMemoryState();
    const item = original.items[0];
    removeProjectMemoryItem(item.id);
    expect(learnProjectMemoryWorkflows(samples())).toBe(0);
    purgeProjectMemoryItem(item.id);
    resetProjectMemoryStoreForTests(mergeProjectMemoryStateSnapshots(getProjectMemoryState(), original));
    expect(learnProjectMemoryWorkflows(samples())).toBe(0);
    expect(getProjectMemoryState().items).toHaveLength(0);
});

it('captures explicit preferences idempotently, respects pause, and does not refill a purged preference', () => {
    const message = { id: 'm', role: 'user' as const, content: '记住以后角色海报都保留原图配色' };
    setProjectMemoryLearning('autoCapture', false);
    captureProjectMemoryUtterances([message], 's');
    expect(getProjectMemoryState().items).toHaveLength(0);
    setProjectMemoryLearning('autoCapture', true);
    captureProjectMemoryUtterances([message], 's');
    const logCount = getProjectMemoryState().evolutionLog.length;
    captureProjectMemoryUtterances([message], 's');
    expect(getProjectMemoryState().evolutionLog).toHaveLength(logCount);
    const item = getProjectMemoryState().items[0];
    removeProjectMemoryItem(item.id);
    captureProjectMemoryUtterances([message], 's');
    expect(getProjectMemoryState().items).toHaveLength(1);
    purgeProjectMemoryItem(item.id);
    captureProjectMemoryUtterances([message], 's');
    expect(getProjectMemoryState().items).toHaveLength(0);
    resetProjectMemoryStoreForTests();
    const manual = upsertProjectMemoryItem({ scope: 'personal', category: 'user', content: message.content })!;
    removeProjectMemoryItem(manual.id);
    purgeProjectMemoryItem(manual.id);
    captureProjectMemoryUtterances([message], 's');
    expect(getProjectMemoryState().items).toHaveLength(0);
});

it('records real changes without retaining memory bodies, and merges settings and logs with SQLite snapshots', () => {
    const item = upsertProjectMemoryItem({ scope: 'personal', category: 'user', content: '记忆正文不应复制到日志' })!;
    const before = getProjectMemoryState();
    removeProjectMemoryItem(item.id);
    restoreProjectMemoryItem(item.id);
    setProjectMemoryLearning('autoCapture', false);
    expect(getProjectMemoryState().evolutionLog.map(event => event.kind)).toEqual(['remembered', 'forgotten', 'restored', 'settings']);
    expect(JSON.stringify(getProjectMemoryState().evolutionLog)).not.toContain(item.content);
    const merged = mergeProjectMemoryStateSnapshots(getProjectMemoryState(), before);
    expect(merged.learning.autoCapture).toBe(false);
    expect(merged.evolutionLog).toHaveLength(4);
    const legacy = mergeProjectMemoryStateSnapshots({ schemaVersion: 1, items: [item] }, {});
    expect(legacy.items[0].id).toBe(item.id);
    expect(legacy.learning).toEqual({ autoCapture: true, workflowEvolution: true });
});

import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { GitCompare, Pause, Play, RotateCcw, X, ListTree, Ban, Bookmark, FolderOpen, LocateFixed, Trash2 } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import type { CanvasNode } from '../../types';
import { NodeParamDropdown, type NodeDropdownActive } from '../UI/NodeParamDropdown';
import {
    archiveProductionHistoryRecord,
    describeProductionChangeSet,
    filterProductionHistory,
    formatProductionHistoryStats,
    listProductionHistory,
    subscribeProductionHistory,
    type ProductionHistoryFilter,
    type ProductionHistoryRecord,
} from '../../utils/productionHistory';
import { formatProductionDuration } from '../../utils/productionJobQueue';
import {
    cancelProductionQueue,
    pauseProductionQueue,
    resumeProductionQueue,
    retryProductionQueueJob,
    useProductionQueueJobs,
    useProductionQueueOccupancy,
} from '../../stores/productionJobQueueStore';
import {
    closeProductionHistoryPanel,
    getProductionHistoryFocusRunId,
    useProductionHistoryPanelOpen,
} from '../../stores/productionHistoryPanelOpenStore';
import { getActiveProductionRun, getRetainedProductionRun, useActiveProductionRun } from '../../stores/productionRunStore';
import { saveProductionRecipeFromHistory } from '../../stores/productionRecipeStore';
import { openProductionRecipePanel } from '../../stores/productionRecipePanelOpenStore';
import { useProductionCenterState } from '../../stores/productionCenterStore';
import { useProjectMemoryState } from '../../stores/projectMemoryStore';
import { CanvasProductionCenterNav } from './CanvasProductionCenterNav';
import { deleteProductionTask } from '../../utils/productionTaskDeletion';
import { isProductionJobRetryable } from '../../utils/productionJobQueue';
import { pickProductionOutputDirectory } from '../../utils/productionRecipeOutput';
import { requestProductionDeliveryRetry } from '../../utils/productionRecovery';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const STATUS_LABEL: Record<string, string> = {
    queued: '排队中',
    planning: '分析中',
    waiting_approval: '等待批准',
    running: '生产中',
    waiting_generation: '等待生成',
    reviewing: '质量检查',
    paused: '已暂停',
    completed: '已完成',
    failed: '失败',
    cancelled: '已取消',
};

const STATUS_OPTIONS: Array<{ value: string; label: string }> = [
    { value: 'all', label: '全部状态' },
    ...Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label })),
];

function useHistoryRecords(): ProductionHistoryRecord[] {
    return useSyncExternalStore(subscribeProductionHistory, listProductionHistory, listProductionHistory);
}

export function CanvasProductionHistoryPanel({
    isDark,
    projectId,
    nodes,
}: {
    isDark: boolean;
    projectId?: string | null;
    nodes: CanvasNode[];
}) {
    useUiLanguage();
    const open = useProductionHistoryPanelOpen();
    const center = useProductionCenterState();
    const records = useHistoryRecords();
    const activeRun = useActiveProductionRun();
    const occupancy = useProductionQueueOccupancy(activeRun?.id);
    const liveJobs = useProductionQueueJobs(activeRun?.id);
    const [status, setStatus] = useState<NonNullable<ProductionHistoryFilter['status']>>('all');
    const [range, setRange] = useState<ProductionHistoryFilter['range']>('all');
    const [projectOnly, setProjectOnly] = useState(true);
    const [selectedId, setSelectedId] = useState<string | null>(getProductionHistoryFocusRunId());
    const [statusDropdown, setStatusDropdown] = useState<NodeDropdownActive>(null);

    useEffect(() => {
        if (center.focusRunId) setSelectedId(center.focusRunId);
    }, [center.focusRunId]);

    const filtered = useMemo(
        () => filterProductionHistory(records, {
            projectId: projectOnly ? (projectId ?? activeRun?.projectId ?? null) : undefined,
            status,
            range,
        }),
        [activeRun?.projectId, projectId, projectOnly, range, records, status],
    );
    const selected = filtered.find((item) => item.runId === selectedId) ?? filtered[0] ?? null;
    const deleteRecord = (record: ProductionHistoryRecord) => {
        deleteProductionTask({ runId: record.runId, projectId: record.projectId });
        if (selectedId === record.runId) setSelectedId(null);
    };

    if (!open) return null;

    return (
        <aside className={`production-history-panel ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi("任务记录")}>
            <header className="production-history-panel__head">
                <strong><ListTree size={14} />{tUi(" 任务记录")}</strong>
                <span>
                    {occupancy.running}/{occupancy.maxConcurrent}{tUi(" 并发 · ")}{occupancy.queued}{tUi(" 排队")}</span>
                <button type="button" className="production-panel-close" onClick={closeProductionHistoryPanel} title={tUi("关闭")}>
                    <X size={14} />
                </button>
            </header>
            <CanvasProductionCenterNav />
            <div className="production-history-panel__filters">
                <button type="button" className={projectOnly ? 'is-on' : ''} onClick={() => setProjectOnly(true)}>{tUi("当前项目")}</button>
                <button type="button" className={!projectOnly ? 'is-on' : ''} onClick={() => setProjectOnly(false)}>{tUi("全部项目")}</button>
                <button type="button" className={range === 'today' ? 'is-on' : ''} onClick={() => setRange('today')}>{tUi("今天")}</button>
                <button type="button" className={range === '7d' ? 'is-on' : ''} onClick={() => setRange('7d')}>{tUi("7天")}</button>
                <button type="button" className={range === 'all' ? 'is-on' : ''} onClick={() => setRange('all')}>{tUi("全部时间")}</button>
                <NodeParamDropdown
                    scopeId="production-history-status"
                    dropdownType="status"
                    value={status}
                    options={STATUS_OPTIONS}
                    isDark={isDark}
                    activeDropdown={statusDropdown}
                    setActiveDropdown={setStatusDropdown}
                    onSelect={(value) => setStatus(value as NonNullable<ProductionHistoryFilter['status']>)}
                    className="production-history-status-filter"
                    menuPlacement="below"
                    minMenuWidth={128}
                    menuZIndex={10400}
                    maxMenuHeight={280}
                />
            </div>
            <div className="production-history-panel__body">
                <ul className="production-history-panel__list">
                    {filtered.length === 0 ? <li className="is-empty">{tUi("还没有生产记录")}</li> : null}
                    {filtered.map((record) => {
                        const stats = formatProductionHistoryStats(record);
                        return (
                            <li key={record.runId} className="production-history-record-row">
                                <button
                                    type="button"
                                    className={`production-history-record-select ${selected?.runId === record.runId ? 'is-selected' : ''}`}
                                    onClick={() => setSelectedId(record.runId)}
                                >
                                    <b>{record.name}</b>
                                    <small>
                                        {tUi(STATUS_LABEL[record.status])} · {stats.completedCount}/{stats.taskCount} · {stats.runtime}
                                    </small>
                                </button>
                                <button
                                    type="button"
                                    className="production-history-record-delete"
                                    title={tUi("删除任务")}
                                    aria-label={tUi("删除任务 {0}", record.name)}
                                    onClick={() => deleteRecord(record)}
                                >
                                    <Trash2 size={12} />
                                </button>
                            </li>
                        );
                    })}
                </ul>
                {selected ? (
                    <HistoryDetail
                        record={selected}
                        liveJobs={selected.runId === activeRun?.id ? liveJobs : []}
                        nodes={nodes}
                    />
                ) : null}
            </div>
        </aside>
    );
}

function HistoryDetail({
    record,
    liveJobs,
    nodes,
}: {
    record: ProductionHistoryRecord;
    liveJobs: ReturnType<typeof useProductionQueueJobs>;
    nodes: CanvasNode[];
}) {
    useUiLanguage();
    const memoryState = useProjectMemoryState();
    const stats = formatProductionHistoryStats(record);
    const jobs = liveJobs.length > 0
        ? liveJobs
        : record.jobs;
    const failedJobs = jobs.filter(isProductionJobRetryable);
    const canRetryDelivery = getRetainedProductionRun()?.id === record.runId;
    const usedMemories = useMemo(() => memoryState.usageRecords
        .filter((usage) => usage.runId === record.runId)
        .map((usage) => ({
            usage,
            memory: memoryState.items.find((item) => item.id === usage.memoryId),
        }))
        .sort((a, b) => b.usage.usedAt - a.usage.usedAt), [memoryState, record.runId]);
    const nodeName = (nodeId: string) => {
        const node = nodes.find((item) => item.id === nodeId);
        return node?.nodeName || node?.type || nodeId;
    };
    const focusNode = (nodeId: string) => {
        window.dispatchEvent(new CustomEvent('productionNodeFocusRequested', { detail: { nodeId } }));
    };

    return (
        <div className="production-history-panel__detail">
            <p className="production-history-panel__goal">{record.goal}</p>
            <div className="production-history-panel__stats">
                <span>{tUi("任务 ")}{stats.taskCount}</span>
                <span>{tUi("完成 ")}{stats.completedCount}</span>
                <span>{tUi("运行 ")}{stats.runtime}</span>
                <span>{tUi(STATUS_LABEL[stats.status])}</span>
                <span>{tUi("步骤 ")}{stats.currentStep}</span>
                <span>{stats.occupancy}</span>
            </div>
            {usedMemories.length > 0 ? (
                <section className="production-history-memory-usage">
                    <h4>{tUi("本次实际使用的记忆")}</h4>
                    {usedMemories.map(({ usage, memory }) => (
                        <div key={usage.id} className="production-history-memory-usage__row">
                            <span>{usage.agent === 'local-skill' ? 'Local Skill' : 'Canvas Agent'}</span>
                            <p>{memory?.content || usage.memoryContent || tUi("已删除记忆 {0}", usage.memoryId)}</p>
                            {usage.reason ? <small>{usage.reason}</small> : null}
                        </div>
                    ))}
                </section>
            ) : null}
            {record.delivery?.config.autoSave ? (
                <div className={`production-history-delivery-status is-${record.delivery.status}`}>
                    <span>
                        {tUi("成品保存 · ")}{tUi({
                            pending: '等待产物',
                            saving: '正在写入',
                            completed: `已保存 ${record.delivery.files.length} 个`,
                            failed: `失败：${record.delivery.error || '未知错误'}`,
                            disabled: '未开启',
                        }[record.delivery.status])} · {record.delivery.config.directory || tUi("未设置目录")}
                    </span>
                    {record.delivery.status === 'failed' && canRetryDelivery ? (
                        <span className="production-history-delivery-actions">
                            <button type="button" onClick={() => requestProductionDeliveryRetry(record.runId)}>
                                <RotateCcw size={11} />{tUi(" 重试")}</button>
                            <button
                                type="button"
                                onClick={() => {
                                    void pickProductionOutputDirectory().then((directory) => {
                                        if (directory) requestProductionDeliveryRetry(record.runId, directory);
                                    });
                                }}
                            >
                                <FolderOpen size={11} />{tUi(" 换目录")}</button>
                        </span>
                    ) : null}
                </div>
            ) : null}
            {record.artifacts.length > 0 ? (
                <section>
                    <h4>{tUi("输入 / 产物")}</h4>
                    {record.artifacts.map((item, index) => (
                        <div key={`${item.kind}-${item.nodeId}-${item.savedPath || index}`} className="production-history-artifact-row">
                            <button
                                type="button"
                                className="production-history-node-link"
                                onClick={() => focusNode(item.nodeId)}
                                title={tUi("在画布中定位")}
                            >
                                <LocateFixed size={11} />
                                <span>
                                    {item.kind === 'input' ? tUi("输入") : item.kind === 'delivery' ? tUi("已保存") : tUi("产物")} · {item.fileName || nodeName(item.nodeId)} · {item.status}
                                </span>
                            </button>
                            {item.savedPath ? (
                                <button
                                    type="button"
                                    className="production-history-artifact-open"
                                    title={tUi("在文件夹中显示：{0}", item.savedPath)}
                                    onClick={() => { void invoke('open_folder_in_explorer', { path: item.savedPath }); }}
                                >
                                    <FolderOpen size={11} />{tUi(" 打开")}</button>
                            ) : null}
                        </div>
                    ))}
                </section>
            ) : null}
            {record.approvals.length > 0 ? (
                <section>
                    <h4>{tUi("审批")}</h4>
                    {record.approvals.map((item) => (
                        <p key={item.id}>{item.status === 'approved' ? tUi("已批准") : item.status === 'rejected' ? tUi("已拒绝") : tUi("待审批")} · {item.question}</p>
                    ))}
                </section>
            ) : null}
            {record.changeSets.length > 0 ? (
                <section>
                    <h4><GitCompare size={12} /> Before / After</h4>
                    {record.changeSets.map((item) => (
                        <p key={item.id}>{describeProductionChangeSet(item)}</p>
                    ))}
                </section>
            ) : null}
            {record.events.length > 0 ? (
                <section>
                    <h4>{tUi("修改记录")}</h4>
                    {record.events.slice(-8).map((item) => (
                        <p key={item.id}>{item.summary}</p>
                    ))}
                </section>
            ) : null}
            {jobs.length > 0 ? (
                <section>
                    <h4>{tUi("队列任务")}</h4>
                    {jobs.map((job) => (
                        <div key={job.id} className="production-history-job">
                            <button
                                type="button"
                                className="production-history-node-link"
                                onClick={() => focusNode(job.nodeId)}
                                title={tUi("在画布中定位")}
                            >
                                <LocateFixed size={11} /> {nodeName(job.nodeId)} · {STATUS_LABEL[job.status] || job.status} · {job.currentStep}
                            </button>
                            <span className="production-history-job__actions">
                                {job.status === 'queued' || job.status === 'running' ? (
                                    <button type="button" title={tUi("暂停")} onClick={() => pauseProductionQueue({ jobId: job.id })}>
                                        <Pause size={12} />
                                    </button>
                                ) : null}
                                {job.status === 'paused' ? (
                                    <button type="button" title={tUi("继续")} onClick={() => resumeProductionQueue({ jobId: job.id })}>
                                        <Play size={12} />
                                    </button>
                                ) : null}
                                {job.status === 'queued' || job.status === 'paused' ? (
                                    <button type="button" title={tUi("取消")} onClick={() => cancelProductionQueue({ jobId: job.id })}>
                                        <Ban size={12} />
                                    </button>
                                ) : null}
                                {isProductionJobRetryable(job) ? (
                                    <button
                                        type="button"
                                        title={tUi("重试失败步骤")}
                                        onClick={() => { retryProductionQueueJob(job.id); }}
                                    >
                                        <RotateCcw size={12} />
                                    </button>
                                ) : null}
                            </span>
                        </div>
                    ))}
                    {failedJobs.length > 0 ? (
                        <p>{tUi("失败步骤可单独重跑，不会重复已成功的生成。")}</p>
                    ) : null}
                </section>
            ) : null}
            <p className="production-history-panel__runtime">
                {tUi("已运行 ")}{formatProductionDuration(record.runtimeMs)}
            </p>
            <button
                type="button"
                className="production-history-job production-recipe-save"
                onClick={() => {
                    const recipe = saveProductionRecipeFromHistory(record);
                    openProductionRecipePanel(recipe.id);
                }}
            >
                <Bookmark size={12} />{tUi(" 保存为生产模板")}</button>
        </div>
    );
}

export function snapshotActiveRunIntoHistory(): void {
    const run = getActiveProductionRun();
    if (run) archiveProductionHistoryRecord(run);
}

import { ArrowLeft, ArrowRight, BookOpen, Brain, Check, ChevronLeft, ChevronRight, Clock3, GitBranch, HardDrive, LoaderCircle, Network, Plus, RefreshCw, Search, Sparkles, Trash2, X } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import { confirmProjectMemoryCandidate, governProjectMemoryLifecycle, purgeProjectMemoryItem, removeProjectMemoryItem, removeProjectMemoryItems, restoreProjectMemoryItem, setProjectMemoryEnabled, setProjectMemoryLearning, syncProjectMemoryWithLocalCache, toggleProjectMemoryItemEnabled, toggleProjectMemoryPinned, upsertProjectMemoryItem, useProjectMemoryState, useProjectMemorySyncStatus, type ProjectMemoryCategory, type ProjectMemoryEvolutionEvent, type ProjectMemoryItem } from '../../stores/projectMemoryStore';
import { learnProjectMemoryWorkflows } from '../projectMemory/projectMemoryEvolution';
import { useStudioContentTheme } from './studioContentTheme';
import type { CanvasNode, HistoryItem } from '../../types';
import type { ProjectMemoryEvidence, ProjectBotMemory } from '../../stores/projectMemoryStore';
import { getStudioBots, loadStudioBots, selectBotConversation } from './studioBots';
import { botMemoryArchiveId, botMemoryOwnerName, repairBotMemoryEvidence } from './studioBotMemoryArchive';
import { setStudioView } from './studioShellStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { MemoryDialog } from '../projectMemory/ProjectMemoryDialog';
import { ProjectMemoryEvidencePreview } from '../../components/Canvas/projectMemory/ProjectMemoryEvidencePreview';
import { getStudioHomeThreads } from './studioHomeThreads';
import './studioMemory.css';

const MemoryGraph = lazy(() => import('../../components/Canvas/CanvasProjectMemoryPanel'));
const EMPTY_NODES: CanvasNode[] = [];
const EMPTY_HISTORY: HistoryItem[] = [];
const EMPTY_SELECTION = new Set<string>();
const CATEGORIES: Record<ProjectMemoryCategory, string> = { user: '偏好与身份', workflow: '协作与流程', projects: '项目背景', corrections: '纠正与约定', brand: '品牌', progress: '进展', rules: '规则', assets: '素材' };
const CATEGORY_OPTIONS = Object.entries(CATEGORIES).map(([value, label]) => ({ value, label }));
const EVENT_LABELS: Record<ProjectMemoryEvolutionEvent['kind'], string> = { remembered: '收录了一条记忆', proposed: '发现了一条可沉淀的经验', updated: '更新了一条记忆', confirmed: '确认了一条创作经验', forgotten: '将一条记忆移入回收站', restored: '从回收站恢复了一条记忆', purged: '永久清理了一条记忆', expired: '一条待确认记忆已过期', enabled: '启用了一条记忆', disabled: '暂停了一条记忆', settings: '更新了学习设置' };
const PAGE_SIZE = 12;
type Tab = 'memories' | 'workflows' | 'log' | 'trash';
const evolved = (item: ProjectMemoryItem) => !!item.experience || (item.category === 'workflow' && !!item.originKey?.startsWith('evolved-workflow:'));
const pending = (item: ProjectMemoryItem) => item.status === 'candidate' || item.status === 'conflict';
const isBotDuty = (item: ProjectMemoryItem) => item.botMemory?.source === 'Bot 职责设置';
const dedupeKey = (item: ProjectMemoryItem) => JSON.stringify([
    item.scope,
    item.category,
    isBotDuty(item) ? '__duty__' : item.botMemory?.owner ?? '',
    item.experience?.kind ?? '',
    item.experience?.projectId ?? '',
    item.content.toLowerCase().replace(/[\s，。；、,.!?！？：:]+/g, ''),
]);
const formatSyncTime = (at: number | null) => {
    if (!at) return '';
    if (Date.now() - at < 60_000) return '刚刚';
    return new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
};
const date = (time: number) => new Date(time).toLocaleString(undefined, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const status = (item: ProjectMemoryItem) => pending(item) ? (item.status === 'conflict' ? '有冲突 · 待确认' : '待确认') : item.status === 'expired' ? '已过期' : item.status === 'superseded' ? '已替代' : item.enabled ? '生效中' : '已暂停';

function LearningSwitch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
    return <button type="button" role="switch" aria-label={tUi(label)} aria-checked={checked} className="zm-switch" onClick={() => onChange(!checked)}><span /></button>;
}

const botLabel = (binding: ProjectBotMemory) => `${binding.owner.startsWith('group:') ? '群聊' : 'Bot'} · ${botMemoryOwnerName(getStudioBots(), binding.owner, binding.name)}`;
function MemoryEditor({ item, initialCategory, initialBotMemory, onClose }: { item?: ProjectMemoryItem; initialCategory: ProjectMemoryCategory; initialBotMemory?: ProjectBotMemory; onClose: () => void }) {
    const { isDark } = useStudioContentTheme();
    const [category, setCategory] = useState(item?.category ?? initialCategory);
    const [content, setContent] = useState(item?.content ?? '');
    const [dropdown, setDropdown] = useState<NodeDropdownActive>(null);
    const [error, setError] = useState('');
    const [task, setTask] = useState(item?.experience?.task ?? '');
    const [reuse, setReuse] = useState(item?.experience?.projectId ? 'project' : 'similar');
    const [binding] = useState(() => item?.botMemory || (initialBotMemory ? { ...initialBotMemory, entryId: crypto.randomUUID(), source: '知序面板', by: '你' } : undefined));
    const maxLength = binding?.entryId ? 300 : 1200;
    const sourceProjectId = item?.experience?.sourceProjectId ?? item?.experience?.projectId;
    return <MemoryDialog title={item ? '编辑记忆' : '让知序记住'} onClose={onClose}>
        <form onSubmit={event => {
            event.preventDefault();
            const saved = upsertProjectMemoryItem({ id: item?.id || (binding?.entryId ? botMemoryArchiveId(binding.entryId) : undefined), scope: 'personal', category, content, botMemory: binding, markUserEdited: true, experience: item?.experience ? { ...item.experience, task, sourceProjectId, projectId: reuse === 'project' ? sourceProjectId : undefined } : undefined });
            if (!saved) { setError(tUi('请填写一条有效的记忆。')); return; }
            if (item?.experience && pending(item)) confirmProjectMemoryCandidate(saved.id);
            onClose();
        }}>
            <div className="zm-field"><span>{tUi('记忆分类')}</span><div className="zm-category-pills" role="radiogroup" aria-label={tUi('记忆分类')}>{CATEGORY_OPTIONS.map(option => <button key={option.value} type="button" role="radio" aria-checked={category === option.value} className={category === option.value ? 'is-active' : undefined} onClick={() => setCategory(option.value as ProjectMemoryCategory)}>{tUi(option.label)}</button>)}</div></div>
            {binding && <div className="zm-field"><span>{tUi('来源与使用范围')}</span><span>{botLabel(binding)} · {tUi(binding.owner === 'team' ? '仅 Bot 团队共享' : binding.owner.startsWith('group:') ? '仅在本群调用' : '仅此 Bot 调用')}</span></div>}
            {item?.experience && <><label className="zm-field"><span>{tUi('适用场景')}</span><input required minLength={2} maxLength={160} value={task} onChange={event => setTask(event.target.value)} /></label><label className="zm-field"><span>{tUi('使用范围')}</span><NodeParamDropdown scopeId="memory-editor" dropdownType="reuse" value={reuse} options={[...(sourceProjectId ? [{ value: 'project', label: '仅来源画布' }] : []), { value: 'similar', label: '以后的相似创作' }]} isDark={isDark} activeDropdown={dropdown} setActiveDropdown={setDropdown} onSelect={setReuse} ariaLabel="经验使用范围" menuPlacement="auto" trackAnchorAnimation={false} /></label></>}
            <label className="zm-field"><span>{tUi('记忆内容')}</span><textarea autoFocus required maxLength={maxLength} value={content} onChange={event => { setContent(event.target.value); setError(''); }} placeholder={tUi('例如：做角色设定时保留原图的服装和配色；给我结论后，再说明原因。')} /></label>
            <div className="zm-editor-hint"><span>{tUi(binding ? '修改会同步用于对应 Bot 或群聊；暂停、遗忘后不再召回。' : '保存后与画布的个人记忆同步，任务相关时按需调用。')}</span><span>{content.length}/{maxLength}</span></div>
            {error && <p role="alert">{error}</p>}
            <footer><button type="button" className="zm-button is-quiet" onClick={onClose}>{tUi('取消')}</button><button className="zm-button is-primary" type="submit" disabled={!content.trim()}><Check size={14} strokeWidth={2} />{tUi(item?.experience && pending(item) ? '保存并确认经验' : '保存记忆')}</button></footer>
        </form>
    </MemoryDialog>;
}

export default function StudioMemoryPage() {
    useUiLanguage();
    const theme = useStudioContentTheme();
    const state = useProjectMemoryState();
    const syncStatus = useProjectMemorySyncStatus();
    const [tab, setTab] = useState<Tab>('memories');
    const [query, setQuery] = useState('');
    const [category, setCategory] = useState('all');
    const [filter, setFilter] = useState('all');
    const [sourceFilter, setSourceFilter] = useState('all');
    const [hideDuties, setHideDuties] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [dropdown, setDropdown] = useState<NodeDropdownActive>(null);
    const [editor, setEditor] = useState<{ item?: ProjectMemoryItem; category: ProjectMemoryCategory; botMemory?: ProjectBotMemory } | null>(null);
    const [purging, setPurging] = useState<ProjectMemoryItem | null>(null);
    const [page, setPage] = useState(1);
    const [notice, setNotice] = useState('');
    const [graphOpen, setGraphOpen] = useState(false);
    const [source, setSource] = useState<ProjectMemoryEvidence | null>(null);
    const graphButton = useRef<HTMLButtonElement>(null);
    const graphHost = useRef<HTMLDivElement>(null);
    const closeGraph = useCallback(() => { setGraphOpen(false); requestAnimationFrame(() => graphButton.current?.focus()); }, []);
    useEffect(() => { if (graphOpen) graphHost.current?.focus(); }, [graphOpen]);
    useEffect(() => {
        governProjectMemoryLifecycle();
        void (async () => {
            await syncProjectMemoryWithLocalCache();
            await loadStudioBots();
            repairBotMemoryEvidence(getStudioBots());
            const { learnStudioHomeHarnessMemory } = await import('./studioHomeLocalSkill');
            await learnStudioHomeHarnessMemory();
        })().catch(() => setNotice(tUi('历史记忆整理未完成，已有记忆已保留，可稍后重试。')));
    }, []);
    const syncNow = async () => {
        setSyncing(true);
        try {
            await syncProjectMemoryWithLocalCache();
            setNotice(tUi('已与本地缓存完成同步。'));
        } catch {
            setNotice(tUi('同步未完成，已保留当前本地记忆。'));
        } finally {
            setSyncing(false);
        }
    };
    useEffect(() => { setPage(1); setDropdown(null); setNotice(''); }, [tab, query, category, filter, sourceFilter, hideDuties]);
    const changeTab = (value: Tab) => { setTab(value); setCategory('all'); setFilter('all'); setQuery(''); };
    const personal = useMemo(() => state.items.filter(item => item.scope === 'personal'), [state.items]);
    const owners = new Map(personal.filter(item => item.botMemory).map(item => [item.botMemory!.owner, item.botMemory!]));
    const matchesSource = (item?: ProjectMemoryItem) => sourceFilter === 'all' || !!item && (sourceFilter === 'harness' ? item.evidence.some(source => source.type === 'harness_chat') : sourceFilter === 'canvas' ? !item.botMemory && !item.evidence.some(source => source.type === 'harness_chat') : item.botMemory?.owner === sourceFilter);
    const addMemory = () => { const owner = owners.get(sourceFilter); setEditor({ category: tab === 'workflows' ? 'workflow' : 'user', botMemory: owner ? { owner: owner.owner, name: owner.name } : undefined }); };
    const memories = personal.filter(item => item.status !== 'deleted' && item.status !== 'superseded');
    const active = memories.filter(item => (item.status ?? 'active') === 'active' && item.enabled);
    const dutyItems = memories.filter(isBotDuty);
    const pendingItems = memories.filter(pending);
    const workflows = memories.filter(evolved);
    const confirmedWorkflowCount = workflows.filter(item => (item.status ?? 'active') === 'active' && item.enabled).length;
    const learnedCount = active.filter(item => !isBotDuty(item)).length;
    const duplicateIds = useMemo(() => {
        const groups = new Map<string, ProjectMemoryItem[]>();
        for (const item of memories) {
            if (pending(item)) continue;
            const key = dedupeKey(item);
            const list = groups.get(key) ?? [];
            list.push(item);
            groups.set(key, list);
        }
        const ids: string[] = [];
        for (const list of groups.values()) {
            if (list.length < 2) continue;
            list.sort((a, b) => Number(b.pinned) - Number(a.pinned) || Number(!!b.userEdited) - Number(!!a.userEdited) || (b.useCount ?? 0) - (a.useCount ?? 0) || b.updatedAt - a.updatedAt);
            for (const extra of list.slice(1)) {
                if (!extra.pinned) ids.push(extra.id);
            }
        }
        return ids;
    }, [memories]);
    const trash = personal.filter(item => item.status === 'deleted');
    const personalIds = new Set([...personal.map(item => item.id), ...state.evolutionLog.flatMap(event => event.memoryId ? [event.memoryId] : [])]);
    const usages = state.usageRecords.filter(record => personalIds.has(record.memoryId));
    const evoScore = learnedCount + confirmedWorkflowCount * 2 + Math.min(20, Math.floor(usages.length / 5));
    const stageInfo = evoScore >= 40
        ? { label: '得心应手', progress: 100 }
        : evoScore >= 20
            ? { label: '默契渐成', progress: Math.round(((evoScore - 20) / 20) * 100) }
            : evoScore >= 6
                ? { label: '渐渐熟悉', progress: Math.round(((evoScore - 6) / 14) * 100) }
                : { label: '初识你的创作', progress: Math.max(8, Math.round((evoScore / 6) * 100)) };
    const byId = new Map(personal.map(item => [item.id, item]));
    const timeline = [
        ...state.evolutionLog.map(event => ({ id: event.id, at: event.at, title: event.detail || EVENT_LABELS[event.kind], memoryId: event.memoryId, used: false })),
        ...usages.map(record => ({ id: record.id, at: record.usedAt, title: record.runId?.startsWith('bot:') ? 'Bot 采用了一条记忆' : record.agent === 'canvas' ? '画布 Agent 采用了一条记忆' : 'Harness 采用了一条记忆', memoryId: record.memoryId, used: true })),
    ].filter(event => {
        const item = event.memoryId ? byId.get(event.memoryId) : undefined;
        return matchesSource(item) && `${tUi(event.title)} ${item?.status === 'deleted' ? '' : item?.content ?? ''}`.toLowerCase().includes(query.toLowerCase().trim());
    }).sort((a, b) => b.at - a.at);
    const filtered = (tab === 'trash' ? trash : tab === 'workflows' ? workflows : memories).filter(item => {
        if (tab === 'memories' && hideDuties && isBotDuty(item)) return false;
        const matchesStatus = filter === 'all' || (filter === 'pending' ? pending(item) : filter === 'active' ? (item.status ?? 'active') === 'active' && item.enabled : filter === 'paused' ? item.status === 'active' && !item.enabled : item.status === 'expired');
        return matchesSource(item) && (category === 'all' || item.category === category) && matchesStatus && `${item.content} ${item.botMemory ? botLabel(item.botMemory) : ''} ${item.botMemory?.topic || ''}`.toLowerCase().includes(query.toLowerCase().trim());
    }).sort((a, b) => Number(b.pinned) - Number(a.pinned) || Number(pending(b)) - Number(pending(a)) || (b.useCount ?? 0) - (a.useCount ?? 0) || b.updatedAt - a.updatedAt);
    const total = tab === 'log' ? timeline.length : filtered.length;
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const currentPage = Math.min(page, pages);
    const start = (currentPage - 1) * PAGE_SIZE;
    const tabs: { value: Tab; label: string; count: number; icon: typeof Brain }[] = [
        { value: 'memories', label: '记忆档案', count: memories.length, icon: BookOpen },
        { value: 'workflows', label: '进化经验', count: workflows.length, icon: GitBranch },
        { value: 'log', label: '成长日志', count: state.evolutionLog.length + usages.length, icon: Clock3 },
    ];
    const learn = async () => {
        await loadStudioBots();
        const count = learnProjectMemoryWorkflows() + (await import('./studioBotMemory')).learnBotMemoryExperiences() + await (await import('./studioHomeLocalSkill')).learnStudioHomeHarnessMemory();
        setNotice(count ? tUi('整理出 {0} 条记忆与经验，待确认的经验确认后即可使用。', count) : tUi('本次没有新增经验。Harness 的长期偏好、画布重复流程和对话中的重复纠正会整理到这里；也可以直接在结果右键菜单记录反馈。'));
    };
    const menu = (item: ProjectMemoryItem) => <NodeParamDropdown scopeId={item.id} dropdownType="actions" value="" unmatchedLabel="···" ariaLabel={tUi('记忆操作：{0}', item.content.slice(0, 25))} options={[
        { value: 'edit', label: '查看与编辑' },
        { value: 'pin', label: item.pinned ? '取消置顶' : '置顶记忆' },
        ...((item.status ?? 'active') === 'active' ? [{ value: 'toggle', label: item.enabled ? '暂停使用' : '恢复使用' }] : []),
        { value: 'delete', label: '移入回收站' },
    ]} isDark={theme.isDark} activeDropdown={dropdown} setActiveDropdown={setDropdown} trackAnchorAnimation={false} menuPlacement="auto" menuAlign="end" minMenuWidth={160} className="zm-row-menu" onSelect={value => {
        if (value === 'edit') setEditor({ item, category: item.category });
        if (value === 'pin') toggleProjectMemoryPinned(item.id);
        if (value === 'toggle') toggleProjectMemoryItemEnabled(item.id);
        if (value === 'delete') { removeProjectMemoryItem(item.id); setNotice(tUi('已移入回收站，30 天内可以恢复。')); }
    }} />;
    return <div className={`studio-page zm-page${graphOpen ? ' is-graph-open' : ''}`} style={theme.vars as CSSProperties} data-memory-page>
        <div className="zm-content" hidden={graphOpen}>
            <header className="zm-header">
                <div className="zm-intro"><h1 id="zm-title">{tUi('知序')}</h1><p>{tUi('记住你的偏好，也积累每一次创作的经验。')}</p></div>
                <div className="zm-header-actions">
                    <button ref={graphButton} className="zm-button zm-graph-button" onClick={() => { setDropdown(null); setGraphOpen(true); }}><Network size={14} strokeWidth={1.65} />{tUi('记忆图谱')}<ArrowRight size={13} strokeWidth={1.65} /></button>
                    <button className="zm-button is-primary" onClick={addMemory}><Plus size={14} strokeWidth={2} />{tUi('添加记忆')}</button>
                </div>
            </header>
            <div className="zm-layout">
            <aside className="zm-rail" aria-label={tUi('学习方式')}>
                <div className="zm-overview">
                    <div className="zm-stats">
                        <div><strong>{active.length}</strong><span>{tUi('生效记忆')}</span></div>
                        <div><strong>{confirmedWorkflowCount}</strong><span>{tUi('确认经验')}</span></div>
                        <div><strong>{usages.length}</strong><span>{tUi('采用次数')}</span></div>
                    </div>
                    <div className="zm-stage-row">
                        <span className="zm-stage"><span className="zm-dot" />{tUi(stageInfo.label)}</span>
                        {dutyItems.length > 0 && <small className="zm-stage-note">{tUi('含 {0} 条职责', dutyItems.length)}</small>}
                    </div>
                    <div className="zm-stage-track" aria-hidden="true"><span style={{ width: `${stageInfo.progress}%` }} /></div>
                </div>
                <div className="zm-rail-divider" aria-hidden="true" />
                <div className="zm-sync-card" title={syncStatus.dbPath || undefined}>
                    <div className="zm-sync-head">
                        <span className="zm-sync-label">
                            {syncStatus.pending || syncing ? <LoaderCircle size={12} className="studio-bot-spin" /> : <HardDrive size={12} />}
                            {tUi(syncStatus.error ? '同步异常' : syncStatus.pending || syncing ? '正在自动保存…' : syncStatus.storageMode === 'sqlite' ? '本地 SQLite 已同步' : syncStatus.storageMode === 'local-mirror' ? '缓存镜像已同步' : '本地自动保存')}
                        </span>
                        <button type="button" className="zm-icon" aria-label={tUi('立即同步本地缓存')} title={tUi('立即同步本地缓存')} disabled={syncing} onClick={() => void syncNow()}><RefreshCw size={12} /></button>
                    </div>
                    <p>{tUi(syncStatus.error || `${syncStatus.mirrorEnabled ? 'JSON 镜像已对齐' : '自动保存已开启'}${formatSyncTime(syncStatus.lastSavedAt || syncStatus.lastMirrorSavedAt) ? ` · ${formatSyncTime(syncStatus.lastSavedAt || syncStatus.lastMirrorSavedAt)}` : ''}`)}</p>
                </div>
                <div className="zm-rail-divider" aria-hidden="true" />
                <section className="zm-learning">
                    <h2 className="zm-rail-heading">{tUi('学习方式')}</h2>
                    <div className="zm-abilities">
                        <article><div className="zm-ability-top"><h3>{tUi('记住偏好')}</h3><LearningSwitch label="记住创作偏好" checked={state.learning.autoCapture} onChange={value => setProjectMemoryLearning('autoCapture', value)} /></div><p>{tUi(state.learning.autoCapture ? '自动收录对话中的偏好与纠正' : '已暂停自动收录')}</p></article>
                        <article><div className="zm-ability-top"><h3>{tUi('沉淀经验')}</h3><LearningSwitch label="沉淀创作经验" checked={state.learning.workflowEvolution} onChange={value => setProjectMemoryLearning('workflowEvolution', value)} /></div><p>{tUi(state.learning.workflowEvolution ? '整理结果反馈与重复纠正' : '已暂停自动整理')}</p></article>
                        <article><div className="zm-ability-top"><h3>{tUi('按需唤回')}</h3><LearningSwitch label="按需唤回记忆" checked={state.enabled} onChange={setProjectMemoryEnabled} /></div><p>{tUi(state.enabled ? '相关创作时按需调用' : '已暂停调用')}</p></article>
                    </div>
                </section>
            </aside>
            <section className="zm-archive">
                <div className="zm-tabs-line"><div className="zm-tabs" role="tablist" aria-label={tUi('知序档案')} onKeyDown={event => {
                    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
                    const index = buttons.indexOf(event.target as HTMLButtonElement);
                    event.preventDefault();
                    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
                    buttons[next].focus(); buttons[next].click();
                }}>{tabs.map(({ value, label, count }) => <button key={value} type="button" role="tab" id={`zm-tab-${value}`} aria-selected={tab === value} aria-controls="zm-panel" tabIndex={tab === value || (tab === 'trash' && value === 'memories') ? 0 : -1} onClick={() => changeTab(value)}>{tUi(label)}<span>{count}</span></button>)}</div><div className="zm-archive-actions"><button className={`zm-trash${tab === 'trash' ? ' is-active' : ''}`} onClick={() => changeTab(tab === 'trash' ? 'memories' : 'trash')} aria-pressed={tab === 'trash'} aria-label={tUi('回收站')}><Trash2 size={13} strokeWidth={1.65} /><span>{tUi('回收站')}{trash.length > 0 ? ` ${trash.length}` : ''}</span></button></div></div>
                <div className="zm-toolbar"><NodeParamDropdown scopeId="memory-filter" dropdownType="source" value={sourceFilter} options={[{ value: 'all', label: '全部来源' }, { value: 'canvas', label: '画布与个人' }, { value: 'harness', label: 'Harness 对话' }, ...[...owners].map(([value, binding]) => ({ value, label: botLabel(binding) }))]} isDark={theme.isDark} activeDropdown={dropdown} setActiveDropdown={setDropdown} onSelect={setSourceFilter} ariaLabel="筛选记忆来源" menuPlacement="auto" trackAnchorAnimation={false} /><label className="zm-search"><Search size={15} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder={tUi(tab === 'log' ? '搜索成长记录' : '搜索记忆内容')} aria-label={tUi('搜索记忆')} />{query && <button type="button" className="zm-icon" aria-label={tUi('清除搜索')} onClick={() => setQuery('')}><X size={13} /></button>}</label>{tab !== 'log' && <>
                    <NodeParamDropdown scopeId="memory-filter" dropdownType="category" value={category} options={[{ value: 'all', label: '全部分类' }, ...CATEGORY_OPTIONS]} isDark={theme.isDark} activeDropdown={dropdown} setActiveDropdown={setDropdown} onSelect={setCategory} ariaLabel="筛选记忆分类" menuPlacement="auto" trackAnchorAnimation={false} />
                    {tab !== 'trash' && <NodeParamDropdown scopeId="memory-filter" dropdownType="status" value={filter} options={[{ value: 'all', label: '全部状态' }, { value: 'active', label: '生效中' }, { value: 'pending', label: '待确认' }, { value: 'paused', label: '已暂停' }, { value: 'expired', label: '已过期' }]} isDark={theme.isDark} activeDropdown={dropdown} setActiveDropdown={setDropdown} onSelect={setFilter} ariaLabel="筛选记忆状态" menuPlacement="auto" trackAnchorAnimation={false} />}
                    {tab === 'memories' && dutyItems.length > 0 && <button type="button" className={`zm-duty-toggle${hideDuties ? ' is-active' : ''}`} aria-pressed={hideDuties} onClick={() => setHideDuties(value => !value)}>{tUi(hideDuties ? '已隐藏职责 {0}' : '隐藏职责', dutyItems.length)}</button>}
                </>}{tab === 'workflows' && <button className="zm-button is-quiet zm-learn" disabled={!state.learning.workflowEvolution} onClick={learn}><Sparkles size={14} />{tUi('从过往创作学习')}</button>}</div>
                {tab !== 'trash' && tab !== 'log' && pendingItems.length > 0 && filter !== 'pending' && <div className="zm-evo-banner"><span><Sparkles size={13} />{tUi('发现 {0} 条待确认经验（重复纠正或工作流），确认后立即按场景生效。', pendingItems.length)}</span><button type="button" className="zm-button" onClick={() => setFilter('pending')}>{tUi('去确认')}</button></div>}
                {tab === 'memories' && duplicateIds.length > 0 && <div className="zm-evo-banner is-subtle"><span>{tUi('检测到 {0} 条重复的记忆或模板职责，清理后保留最常用一条。', duplicateIds.length)}</span><button type="button" className="zm-button is-quiet" onClick={() => { const removed = removeProjectMemoryItems(duplicateIds); if (removed) setNotice(tUi('已将 {0} 条重复记忆移入回收站，30 天内可恢复。', removed)); }}>{tUi('一键去重')}</button></div>}
                {notice && <p className="zm-notice" role="status">{notice}<button className="zm-icon" aria-label={tUi('关闭提示')} onClick={() => setNotice('')}><X size={14} /></button></p>}
                <div id="zm-panel" role="tabpanel" aria-label={tUi(tab === 'trash' ? '回收站' : tabs.find(item => item.value === tab)!.label)} className="zm-panel">
                    {tab === 'trash' && <div className="zm-context"><ArrowLeft size={14} />{tUi('遗忘的记忆保留 30 天，可以随时恢复。')}</div>}
                    {tab === 'workflows' && <div className="zm-evo-steps" aria-label={tUi('自我进化流程')}><span>1 · {tUi('自动收录偏好')}</span><ArrowRight size={11} /><span>2 · {tUi('重复纠正待确认')}</span><ArrowRight size={11} /><span>3 · {tUi('采用越多召回越准')}</span></div>}
                    {tab === 'workflows' && <div className="zm-context"><Sparkles size={14} />{tUi('在结果右键菜单记录认可点或纠正点。Bot 与画布的重复纠正先待你确认；确认后按原使用范围和场景调用，当前要求优先。')}</div>}
                    {tab === 'log' ? timeline.slice(start, start + PAGE_SIZE).map(event => {
                        const item = event.memoryId ? byId.get(event.memoryId) : undefined;
                        return <article className="zm-log-row" key={event.id}><time dateTime={new Date(event.at).toISOString()} title={new Date(event.at).toLocaleString()}>{date(event.at)}</time><span className="zm-log-track" aria-hidden="true"><i className={`zm-log-node${event.used ? ' is-used' : ''}`} /></span><div className="zm-log-body"><strong>{tUi(event.title)}</strong>{item && item.status !== 'deleted' && <p>{item.content}</p>}</div></article>;
                    }) : filtered.slice(start, start + PAGE_SIZE).map(item => {
                        const isActiveNormal = !pending(item) && item.enabled && item.status !== 'deleted' && item.status !== 'expired' && tab !== 'trash';
                        return <article className={`zm-memory-row${pending(item) ? ' is-pending' : ''}${!item.enabled && tab !== 'trash' ? ' is-paused' : ''}`} key={item.id} data-memory-id={item.id}>
                        <div className="zm-memory-body">
                            <button className="zm-memory-text" disabled={tab === 'trash'} onClick={() => setEditor({ item, category: item.category })}>{item.content}</button>
                            <div className="zm-row-bottom">
                                {!isActiveNormal && <span className={`zm-status${pending(item) ? ' is-pending' : ''}`}>{tUi(tab === 'trash' ? '已遗忘' : status(item))}</span>}
                                {item.pinned && <span className="zm-meta-pill">{tUi('置顶')}</span>}
                                <span>{tUi(CATEGORIES[item.category])}</span>
                                <span>{item.botMemory ? `${botLabel(item.botMemory)}${item.botMemory.topic ? ` · ${item.botMemory.topic}` : ''}` : tUi(item.evidence.some(source => source.type === 'harness_chat') ? 'Harness 对话' : item.experience ? '创作反馈' : item.origin === 'manual' ? '手动添加' : evolved(item) ? '画布流程' : '画布对话')}</span>
                                <time dateTime={new Date(item.updatedAt).toISOString()}>{date(item.updatedAt)}</time>
                                {(item.useCount ?? 0) > 0 && <span className={(item.useCount ?? 0) >= 3 ? 'zm-usage-hot' : undefined}>{tUi('采用 {0}', item.useCount!)}{item.lastUsedAt ? ` · ${formatSyncTime(item.lastUsedAt)}` : ''}</span>}
                                {isBotDuty(item) && <span className="zm-meta-pill">{tUi('职责同步')}</span>}
                                {item.experience ? <span className="zm-meta-pill">{tUi(item.experience.kind === 'approved' ? '认可 · {0}' : item.experience.kind === 'correction' ? '纠正 · {0}' : '正稿 · {0}', item.experience.signals.length)}</span> : evolved(item) && <span className="zm-meta-pill">{tUi('流程建议')}</span>}
                            </div>
                            {item.experience && <div className="zm-experience-scope"><span>{tUi(item.experience.projectId ? '仅来源画布' : '相似创作')}</span>{item.experience.task}</div>}
                            {item.evidence.length > 0 && <details className="zm-sources"><summary>{tUi('{0} 条来源', item.evidence.length)}</summary><ul>{item.evidence.map(source => <li key={source.id}><button type="button" className="zm-source-link" onClick={() => setSource(source)}><span className="zm-source-thumb"><ProjectMemoryEvidencePreview source={source} /></span><span>{source.label}</span></button><small>{source.type === 'harness_chat' ? tUi('Harness 对话') : source.type === 'production_run' ? tUi('画布任务') : source.type === 'bot_chat' ? tUi('Bot 对话') : source.type === 'chat' ? tUi('画布对话') : tUi('关联资料')}</small></li>)}</ul></details>}
                        </div>
                        <div className="zm-row-actions">{tab === 'trash' ? <><button className="zm-button" onClick={() => { restoreProjectMemoryItem(item.id); setNotice(tUi('记忆已恢复。')); }}>{tUi('恢复')}</button><button className="zm-icon" title={tUi('永久清理')} aria-label={tUi('永久清理记忆')} onClick={() => setPurging(item)}><Trash2 size={14} /></button></> : <>{pending(item) && <button className="zm-button zm-confirm" onClick={() => confirmProjectMemoryCandidate(item.id)}><Check size={13} />{tUi('确认')}</button>}{menu(item)}</>}</div>
                    </article>; })}
                    {total === 0 && <div className="zm-empty"><span>{tab === 'workflows' ? <GitBranch size={27} /> : tab === 'log' ? <Clock3 size={27} /> : tab === 'trash' ? <Trash2 size={27} /> : <Brain size={27} />}</span><h3>{tUi(query || category !== 'all' || filter !== 'all' || sourceFilter !== 'all' ? '没有找到匹配的记录' : tab === 'workflows' ? '让顺手的流程，成为下一次的经验' : tab === 'log' ? '每一点成长，都会记在这里' : tab === 'trash' ? '回收站是空的' : '从一句“记住”开始')}</h3><p>{tUi(query || category !== 'all' || filter !== 'all' || sourceFilter !== 'all' ? '试试其他关键词，或清除筛选。' : tab === 'workflows' ? '在结果或生成历史上右键，选择“沉淀为创作经验”。重复出现的具体纠正也会整理到这里。' : tab === 'log' ? '记忆更新、经验确认和实际采用后，会留下真实记录。' : tab === 'trash' ? '被遗忘的记忆会暂存在这里。' : '告诉知序你的偏好、创作约定或常用流程，下次少说一遍。')}</p>{query || category !== 'all' || filter !== 'all' || sourceFilter !== 'all' ? <button className="zm-button" onClick={() => { setQuery(''); setCategory('all'); setFilter('all'); setSourceFilter('all'); }}>{tUi('清除筛选')}</button> : tab === 'memories' ? <button className="zm-button" onClick={addMemory}><Plus size={14} />{tUi('添加第一条记忆')}</button> : tab === 'workflows' ? <button className="zm-button" disabled={!state.learning.workflowEvolution} onClick={learn}><Sparkles size={14} />{tUi('从过往创作学习')}</button> : null}</div>}
                </div>
                {total > 0 && <div className="zm-pagination"><span>{tUi('共 {0} 条记录', total)}</span><div><button className="zm-icon" aria-label={tUi('上一页')} disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={15} /></button><span>{currentPage} / {pages}</span><button className="zm-icon" aria-label={tUi('下一页')} disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}><ChevronRight size={15} /></button></div></div>}
            </section>
            </div>
        </div>
        {graphOpen && <div className="zm-graph-host" ref={graphHost} tabIndex={-1} aria-label={tUi('知序记忆图谱')}><Suspense fallback={<div className="zm-graph-loading"><span role="status">{tUi('正在打开记忆图谱…')}</span><button className="zm-button" onClick={closeGraph}>{tUi('返回知序')}</button></div>}><MemoryGraph open isDark={theme.isDark} nodes={EMPTY_NODES} history={EMPTY_HISTORY} selectedNodeIds={EMPTY_SELECTION} onClose={closeGraph} returnLabel="返回知序" onInspectEvidence={setSource} /></Suspense></div>}
        {source && <MemoryDialog title="记忆来源" onClose={() => setSource(null)}><span className="zm-source-type">{tUi(source.type === 'harness_chat' ? 'Harness 对话' : source.type === 'bot_chat' ? 'Bot 对话' : source.type === 'chat' ? '画布对话' : source.type === 'production_run' ? '画布任务' : source.type === 'recipe' ? '创作流程' : source.type === 'history' ? '创作历史' : source.type === 'memory_file' ? '记忆文件' : '画布素材')}</span>{(source.assetId || source.thumbnailUrl) && <div className="zm-source-preview"><ProjectMemoryEvidencePreview source={source} /></div>}<blockquote>{source.label}</blockquote><p className="zm-source-note">{tUi(source.type === 'harness_chat' ? '这是从 Harness 对话收录的来源，长期偏好会在相关任务中召回。' : source.type === 'bot_chat' ? '这是收录时保存的 Bot 对话来源，仅在对应 Bot 或群聊中使用。' : '这是收录时保存的来源说明。原始素材与对话可在对应画布中查看。')}</p>{source.type === 'harness_chat' && source.sessionId && getStudioHomeThreads().some(thread => thread.id === source.sessionId && thread.rootPath) && <button className="zm-button" onClick={async () => { if (await (await import('./studioHarnessMemory')).openHarnessMemorySource(source.sessionId!)) setSource(null); }}>{tUi('打开来源对话')}</button>}{source.type === 'bot_chat' && source.sessionId && getStudioBots().conversations.some(chat => chat.id === source.sessionId) && <button className="zm-button" onClick={() => { selectBotConversation(source.sessionId!); setSource(null); setStudioView('bots'); }}>{tUi('打开来源对话')}</button>}</MemoryDialog>}
        {editor && <MemoryEditor key={editor.item?.id ?? 'new'} item={editor.item} initialCategory={editor.category} initialBotMemory={editor.botMemory} onClose={() => setEditor(null)} />}
        {purging && <MemoryDialog title="永久清理这条记忆？" onClose={() => setPurging(null)}><blockquote>{purging.content}</blockquote><p className="zm-purge-copy">{tUi('清理后无法恢复，不会删除原来的画布、对话或素材文件。')}</p><footer><button className="zm-button" onClick={() => setPurging(null)}>{tUi('取消')}</button><button className="zm-button is-danger" onClick={() => { purgeProjectMemoryItem(purging.id); setPurging(null); setNotice(tUi('已永久清理。')); }}>{tUi('永久清理')}</button></footer></MemoryDialog>}
    </div>;
}

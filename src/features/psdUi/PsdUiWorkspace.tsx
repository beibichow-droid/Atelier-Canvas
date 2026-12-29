import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    AlertTriangle,
    ArrowLeft,
    Check,
    ChevronDown,
    ChevronsDownUp,
    ChevronsUpDown,
    FolderOpen,
    Info,
    Layers2,
    Loader2,
    Plug,
    RefreshCw,
    RotateCcw,
    SlidersHorizontal,
    Sparkles,
    Square,
    Upload,
    Wand2,
} from 'lucide-react';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { RoundedSelect } from '../../components/UI/RoundedSelect';
import { apiConfigManager } from '../../config';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { withToolVisionChatModels } from '../../utils/toolVisionModels';
import { stageConvertFiles } from '../fileConvert/fileConvert';
import {
    DEFAULT_PSD_UI_RULES,
    MAX_DROP_COPY_BYTES,
    exportPsd,
    inspectPsd,
    openWorkdir,
    psdUiName,
    readPsdUiState,
    resolvePsdUiExportDir,
    savePsdUiConfig,
    workdirAssets,
    type PsdUiAssets,
    type PsdUiAuditIssue,
    type PsdUiExport,
    type PsdUiJob,
    type PsdUiOverrideEntry,
    type PsdUiOverrides,
    type PsdUiRules,
} from './psdUi';
import {
    ancestors,
    countKinds,
    countUnityFeatures,
    filterIds,
    findNodeIdBySrc,
    indexPlan,
    slicePlanForArtboard,
} from './psdUiModel';
import {
    applySuggestionsToOverrides,
    clearAiOverrides,
    runPsdUiVisionAnalysis,
    type AiAnalysisResult,
    type AiSuggestionCategory,
} from './psdUiVision';
import PsdUiInspector from './PsdUiInspector';
import PsdUiStage, { type StageLayers, type StageView } from './PsdUiStage';
import PsdUiTree from './PsdUiTree';
import '../eightDirections/eightDirections.css';
import './psdUi.css';

const readable = (e: unknown) => (e instanceof Error ? e.message : String(e));
const AgentConnectionDialog = lazy(() => import('../../components/Header/AgentConnectionDialog'));
const LAYER_KEYS = [['image', '图片'], ['text', '文字'], ['button', '按钮'], ['group', '组'], ['hidden', '隐藏']] as const;
const DEFAULT_LAYERS: StageLayers = { image: true, text: true, button: true, group: false, hidden: false };
type SidebarTab = 'inspector' | 'ai' | 'rules';

const RESOLUTION_PRESETS: [string, string, [number, number], 'width' | 'height'][] = [
    ['750x1334', '750 × 1334（竖屏标准）', [750, 1334], 'width'],
    ['1080x1920', '1080 × 1920（竖屏高清）', [1080, 1920], 'width'],
    ['1334x750', '1334 × 750（横屏标准）', [1334, 750], 'height'],
    ['1920x1080', '1920 × 1080（横屏高清）', [1920, 1080], 'height'],
];

const AI_PRESETS: [string, string][] = [
    ['游戏规范全检', '按【游戏切图规范】逐条检查当前切图方案：底框与动态内容（技能图标/头像/立绘）是否分开（内容用 slot 占位）、按钮/页签上的可本地化文字是否已去掉（notext）、局部压边的等级条/徽章/红点是否独立、列表重复项是否只留模板、进度条底与填充是否分开并九宫、星级等同套图标是否拆成单颗。'],
    ['九宫格与按钮', '重点识别需要九宫格/三宫格拉伸的面板底框、按钮、进度条，关闭图标/头像/圆环的误标九宫格，并准确标记交互按钮与 Unity 锚点。'],
    ['弹窗遮罩优化', '这是一个游戏弹窗界面：将全屏暗色遮罩转为纯色免切图(solid)，弹窗底框和主要按钮设九宫格，关闭叉/确认/取消标为按钮并给出清晰英文命名。'],
    ['重复卡片去重', '如果界面中存在多个结构完全相同的列表项/技能卡片/头像格子，保留第1张作为 Unity Prefab 模板，建议忽略(skip)其余重复占位项并说明原因。'],
    ['规范命名锚点', '保持现有拆分结构，重点将无意义图层名（如 矩形/组/img_xxx）规范为 Unity PascalCase 节点名、小写 ASCII 文件名，并补全响应式锚点。'],
];

const CATEGORY_LABEL: Record<AiSuggestionCategory, string> = {
    nineSlice: '九宫格',
    merge: '合图',
    split: '拆组',
    button: '按钮',
    solid: '纯色免图',
    skip: '忽略',
    slot: '动态占位',
    text: '去字',
    naming: '命名/锚点',
};

const isEditableElement = (target: EventTarget | null) =>
    target instanceof HTMLElement && (/INPUT|TEXTAREA/.test(target.tagName) || target.isContentEditable);

export default function PsdUiWorkspace({ host, onBack, incoming }: { host: HTMLElement | null; onBack: () => void; incoming?: { path: string } | null }) {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const [job, setJob] = useState<PsdUiJob | null>(null);
    const [result, setResult] = useState<PsdUiExport | null>(null);
    const [assets, setAssets] = useState<PsdUiAssets | null>(null);
    const [version, setVersion] = useState(0);
    const [busy, setBusy] = useState('');
    const [notice, setNotice] = useState('');
    const [log, setLog] = useState('');
    const [progress, setProgress] = useState<{ cur: number; total: number } | null>(null);

    const [activeArtboard, setActiveArtboard] = useState<number | null>(null);
    const [sidebarTab, setSidebarTab] = useState<SidebarTab>('inspector');
    const [selected, setSelected] = useState<string | null>(null);
    const [hovered, setHovered] = useState<string | null>(null);
    const [open, setOpen] = useState<Set<string>>(new Set());
    const [search, setSearch] = useState('');
    const [view, setView] = useState<StageView>('design');
    const [layers, setLayers] = useState<StageLayers>(DEFAULT_LAYERS);
    const [rulesDraft, setRulesDraft] = useState<PsdUiRules>(DEFAULT_PSD_UI_RULES);
    const [connectionOpen, setConnectionOpen] = useState(false);
    const connectionButton = useRef<HTMLButtonElement>(null);

    // LLM 视觉辅助识别状态
    const [modelRevision, setModelRevision] = useState(0);
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [chatModelId, setChatModelId] = useState('');
    const [chatGroup, setChatGroup] = useState('auto');
    const [aiPrompt, setAiPrompt] = useState('');
    const [aiRunning, setAiRunning] = useState(false);
    const [aiStreamText, setAiStreamText] = useState('');
    const [aiResult, setAiResult] = useState<AiAnalysisResult | null>(null);
    const [aiChecked, setAiChecked] = useState<Set<number>>(new Set());
    const aiAbortRef = useRef<AbortController | null>(null);
    const running = useRef(false);

    useEffect(() => {
        const refresh = () => setModelRevision(v => v + 1);
        const unsub = apiConfigManager.subscribe(refresh);
        return () => {
            unsub();
            aiAbortRef.current?.abort();
        };
    }, []);

    useEffect(() => {
        if (!host) setActiveDropdown(null);
    }, [host]);

    const chatModels = useMemo(
        () =>
            withToolVisionChatModels(
                apiConfigManager.getConfigsByType('Chat').filter(c => c.enabled !== false),
                [chatModelId],
                { requireImages: true },
            ),
        [modelRevision, chatModelId],
    );
    const chatConfig = chatModels.find(m => m.id === chatModelId) || chatModels[0];

    const artboards = job?.plan.artboards || [];
    const sliced = useMemo(() => slicePlanForArtboard(job?.plan || null, activeArtboard), [job, activeArtboard]);
    const index = useMemo(() => indexPlan(sliced.nodes), [sliced.nodes]);
    const counts = useMemo(() => countKinds(index), [index]);
    const features = useMemo(() => countUnityFeatures(index), [index]);
    const keep = useMemo(() => filterIds(index, search), [index, search]);

    const activeAuditStats = useMemo(() => {
        const audit = job?.plan.unityAudit;
        if (!audit) return null;
        if (activeArtboard != null) {
            return audit.byArtboard?.[String(activeArtboard)] || audit.summary;
        }
        return audit.summary;
    }, [job, activeArtboard]);

    const { warnIssues, infoIssues } = useMemo(() => {
        const list = job?.plan.unityAudit?.issues || [];
        const scoped = activeArtboard == null ? list : list.filter(i => i.artboard === activeArtboard);
        return {
            warnIssues: scoped.filter(i => i.severity === 'warn' || i.severity === 'error'),
            infoIssues: scoped.filter(i => i.severity === 'info'),
        };
    }, [job, activeArtboard]);

    const stageAssets = useMemo(() => {
        if (!assets) return null;
        return {
            preview: sliced.artboard ? assets.artboardPreview(sliced.artboard.preview) : assets.preview,
            sprite: assets.sprite,
        };
    }, [assets, sliced.artboard]);

    const [exportDirPreview, setExportDirPreview] = useState('');

    const exportFolderName = useMemo(() => {
        if (!job) return '';
        return sliced.artboard ? sliced.artboard.name : psdUiName(job.plan.psd);
    }, [job, sliced.artboard]);

    useEffect(() => {
        if (!exportFolderName) { setExportDirPreview(''); return; }
        let alive = true;
        resolvePsdUiExportDir(exportFolderName)
            .then(dir => { if (alive) setExportDirPreview(dir); })
            .catch(() => { if (alive) setExportDirPreview(''); });
        return () => { alive = false; };
    }, [exportFolderName]);

    useEffect(() => {
        if (!job) { setAssets(null); return; }
        let alive = true;
        workdirAssets(job.workdir, version, result?.outDir || null).then(a => { if (alive) setAssets(a); }).catch(e => setNotice(readable(e)));
        return () => { alive = false; };
    }, [job?.workdir, result?.outDir, version]);

    const onLog = (message: string) => {
        const p = /^PROGRESS \w+ (\d+) (\d+)/.exec(message);
        if (p) setProgress({ cur: Number(p[1]), total: Number(p[2]) });
        else setLog(message);
    };

    async function action(label: string, work: () => Promise<void>) {
        if (running.current) return;
        running.current = true; setBusy(label); setNotice('');
        try { await work(); } catch (e) { setNotice(readable(e)); }
        finally { running.current = false; setBusy(''); setProgress(null); setLog(''); }
    }

    const select = (id: string | null) => {
        setSelected(id);
        if (id) {
            setOpen(prev => new Set([...prev, ...ancestors(index, id)]));
            setSidebarTab('inspector');
        }
    };

    const focusByLayerSrc = (src: number | undefined | null) => {
        const treeId = findNodeIdBySrc(index, src);
        if (treeId) {
            setSelected(treeId);
            setOpen(prev => new Set([...prev, ...ancestors(index, treeId)]));
        }
    };

    const switchArtboard = (abId: number | null) => {
        setActiveArtboard(abId);
        setSelected(null);
        setHovered(null);
        setAiResult(null);
        setAiChecked(new Set());
        if (job) {
            const nextSlice = slicePlanForArtboard(job.plan, abId);
            setOpen(new Set(nextSlice.nodes.map((_, i) => String(i))));
        }
    };

    const inspectPath = (resolve: () => Promise<string | null>) => void action('正在读取图层结构…', async () => {
        const path = await resolve();
        if (!path) return;
        if (!/\.(psd|psb)$/i.test(path)) throw new Error('请选择 PSD 或 PSB 文件。');
        const next = await inspectPsd(path, onLog);
        const abs = next.plan.artboards || [];
        const initAb = abs.length === 1 ? abs[0].id : null;
        setJob(next);
        setRulesDraft(next.rules);
        setActiveArtboard(initAb);
        setResult(null);
        setSelected(null);
        setSearch('');
        setView('design');
        setAiResult(null);
        setAiChecked(new Set());
        setVersion(v => v + 1);
        const initSlice = slicePlanForArtboard(next.plan, initAb);
        setOpen(new Set(initSlice.nodes.map((_, i) => String(i))));
        const s = next.plan.unityAudit?.summary;
        setNotice(
            abs.length > 0
                ? `已解析 ${abs.length} 个画板：${s?.images ?? 0} 张切图、${s?.nineSlice ?? 0} 个九宫格。`
                : `已解析 ${s?.images ?? 0} 张切图、${s?.nineSlice ?? 0} 个九宫格。`,
        );
    });

    const handledTransfer = useRef<typeof incoming>(null);
    useEffect(() => {
        if (!host || !incoming || incoming === handledTransfer.current || running.current) return;
        handledTransfer.current = incoming;
        inspectPath(async () => incoming.path);
    }, [host, incoming, busy]);

    const pickFile = () => inspectPath(async () => {
        const { open: dialog } = await import('@tauri-apps/plugin-dialog');
        const path = await dialog({ multiple: false, filters: [{ name: 'PSD', extensions: ['psd', 'psb'] }] });
        return typeof path === 'string' ? path : null;
    });

    const importFile = (file: File) => {
        if (!/\.(psd|psb)$/i.test(file.name)) { setNotice('请选择 PSD 或 PSB 文件。'); return; }
        if (file.size > MAX_DROP_COPY_BYTES) { setNotice('大文件请在选择框中选中它，直接读取原文件。'); pickFile(); return; }
        inspectPath(async () => (await stageConvertFiles([file]))[0]);
    };

    const commitConfig = (label: string, patch: { overrides?: PsdUiOverrides; rules?: PsdUiRules }) =>
        void action(label, async () => {
            if (!job) return;
            const updated = await savePsdUiConfig(job.workdir, patch, onLog);
            setJob({ ...job, plan: updated.plan, overrides: updated.overrides, rules: updated.rules });
            setRulesDraft(updated.rules);
            setVersion(v => v + 1);
            setNotice('拆分方案已更新。');
        });

    const syncFromDisk = () => {
        if (!job) return;
        commitConfig('正在同步最新方案…', {});
    };

    const handleSaveOverride = (src: number, entry: PsdUiOverrideEntry) => {
        if (!job) return;
        commitConfig('正在更新节点…', { overrides: { ...job.overrides, [String(src)]: entry } });
    };

    const handleResetOverride = (src: number) => {
        if (!job) return;
        const nextOv: PsdUiOverrides = { ...job.overrides };
        delete nextOv[String(src)];
        commitConfig('正在恢复默认…', { overrides: nextOv });
    };

    const handleQuickFixIssue = (issue: PsdUiAuditIssue) => {
        if (!job || issue.src == null || !issue.quickFix) return;
        const key = String(issue.src);
        const prevRaw = job.overrides[key];
        const prev: PsdUiOverrideEntry = typeof prevRaw === 'string' ? { tags: prevRaw } : { ...(prevRaw || {}) };
        if (issue.quickFix.action === '9s') prev.nineSlice = 'auto';
        else if (issue.quickFix.action === 'merge') prev.exportMode = 'merge';
        else if (issue.quickFix.action === 'solid') prev.exportMode = 'solid';
        else if (issue.quickFix.action === 'img') prev.exportMode = 'img';
        prev.source = 'manual';
        commitConfig('正在应用优化…', { overrides: { ...job.overrides, [key]: prev } });
    };

    const runAiAnalysis = async () => {
        if (!job || !chatConfig || aiRunning || running.current) return;
        const targetAb = sliced.artboard || (artboards.length > 0 ? artboards[0] : null);
        if (artboards.length > 1 && !sliced.artboard && targetAb) {
            switchArtboard(targetAb.id);
        }
        aiAbortRef.current?.abort();
        const ac = new AbortController();
        aiAbortRef.current = ac;
        setAiRunning(true);
        setAiStreamText('');
        setNotice('');
        try {
            const state = await readPsdUiState(job.workdir);
            const res = await runPsdUiVisionAnalysis({
                workdir: job.workdir,
                plan: job.plan,
                structure: state.structure,
                artboard: targetAb,
                rules: job.rules,
                config: chatConfig,
                chatGroup,
                userInstruction: aiPrompt,
                signal: ac.signal,
                onDelta: text => setAiStreamText(text),
            });
            setAiResult(res);
            setAiChecked(new Set(res.suggestions.map(s => s.layerId)));
            setNotice(`AI 已识别 ${res.suggestions.length} 条优化建议，确认后一键应用。`);
        } catch (e) {
            if (!ac.signal.aborted) setNotice(readable(e));
        } finally {
            setAiRunning(false);
        }
    };

    const applyAiSelected = () => {
        if (!job || !aiResult || aiChecked.size === 0) return;
        const merged = applySuggestionsToOverrides(job.overrides, aiResult.suggestions, aiChecked);
        commitConfig(`正在应用 ${aiChecked.size} 条 AI 建议…`, { overrides: merged });
    };

    const undoAiChanges = () => {
        if (!job) return;
        commitConfig('正在撤销 AI 修改…', { overrides: clearAiOverrides(job.overrides) });
    };

    const hasAiOverrides = useMemo(
        () => Object.values(job?.overrides || {}).some(v => typeof v === 'object' && v && v.source === 'ai'),
        [job?.overrides],
    );

    const exportAll = () => void action(
        sliced.artboard
            ? `Photoshop 正在切图：${sliced.artboard.name}…`
            : 'Photoshop 正在切图，大文件需要几分钟…',
        async () => {
            if (!job) return;
            const outDir = await resolvePsdUiExportDir(exportFolderName || psdUiName(job.plan.psd));
            setExportDirPreview(outDir);
            const next = await exportPsd(job.workdir, onLog, sliced.artboard?.id ?? null, outDir);
            setResult(next);
            setVersion(v => v + 1);
            setView('rebuild');
            const st = next.stats;
            setNotice(
                st
                    ? `切图完成：${st.uniqueSprites ?? 0} 张贴图（九宫格 ${st.nineSlicedSprites ?? 0} 张，省像素 ${st.savedPixelsPct ?? 0}%），已保存到下载目录。`
                    : '切图完成，已保存到画布下载目录。',
            );
        },
    );

    const allBranches = () => new Set([...index.items.values()].filter(i => i.children.length).map(i => i.id));
    const currentPresetKey = useMemo(() => {
        const match = RESOLUTION_PRESETS.find(
            ([, , res]) => res[0] === rulesDraft.referenceResolution[0] && res[1] === rulesDraft.referenceResolution[1],
        );
        return match ? match[0] : 'custom';
    }, [rulesDraft.referenceResolution]);
    const [customResOpen, setCustomResOpen] = useState(false);

    if (!host) return null;
    const drop = {
        onDragOver: (e: React.DragEvent) => e.preventDefault(),
        onDrop: (e: React.DragEvent) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) importFile(f); },
    };

    return createPortal(<section
        className='ed-workspace pu-workspace'
        aria-label={tUi('PSD 转 Unity UI')}
        onContextMenu={e => { if (!isEditableElement(e.target)) e.preventDefault(); }}
    >
        <header className='ed-header'>
            <button className='ed-icon' onClick={onBack} aria-label={tUi('返回工具')}><ArrowLeft size={18} /></button>
            <span className='pu-tool-icon'><Layers2 size={20} strokeWidth={1.6} /></span>
            <div className='pu-header-title'>
                <h1>{tUi('PSD 转 Unity UI')}</h1>
                <p>{job ? <>
                    {job.plan.psd.split(/[\\/]/).pop()}
                    <span>·</span>
                    {sliced.canvas.join(' × ')}
                    <span>·</span>
                    {`目标 ${job.rules.referenceResolution.join('×')}`}
                </> : tUi('游戏工具')}</p>
            </div>
            <div className='pu-header-actions'>
                {job && (
                    <button
                        type='button'
                        className='ed-icon'
                        disabled={!!busy}
                        title={tUi('同步磁盘方案（外部 MCP / Agent 修改后刷新）')}
                        aria-label={tUi('同步磁盘方案')}
                        onClick={syncFromDisk}
                    ><RefreshCw size={14} /></button>
                )}
                <button
                    ref={connectionButton}
                    type='button'
                    aria-haspopup='dialog'
                    aria-expanded={connectionOpen}
                    onClick={() => setConnectionOpen(true)}
                ><Plug size={14} />{tUi('连接 MCP')}</button>
                {job && (
                    <>
                        <button
                            type='button'
                            className={'pu-ai-launch' + (sidebarTab === 'ai' ? ' is-active' : '')}
                            disabled={!!busy}
                            onClick={() => setSidebarTab('ai')}
                        ><Sparkles size={13} />{tUi('AI 智能识别')}</button>
                        <button disabled={!!busy} onClick={pickFile}><Upload size={14} />{tUi('换一个 PSD')}</button>
                    </>
                )}
            </div>
        </header>

        {connectionOpen && (
            <Suspense fallback={null}>
                <AgentConnectionDialog
                    isDark={isDark}
                    canvasActive={false}
                    psdUiTarget={job ? {
                        psdPath: job.plan.psd,
                        psdName: job.plan.psd.split(/[\\/]/).pop() || '',
                        workdir: job.workdir,
                        outDir: exportDirPreview || undefined,
                        artboardId: sliced.artboard?.id ?? null,
                        artboardName: sliced.artboard?.name ?? null,
                        sliceCount: counts.image,
                        nineSliceCount: features.nineSlice,
                    } : {}}
                    onClose={() => {
                        setConnectionOpen(false);
                        connectionButton.current?.focus();
                    }}
                />
            </Suspense>
        )}

        {!job ? (
            <div className='ed-body pu-empty' {...drop}>
                <button className='pu-drop' disabled={!!busy} onClick={pickFile}>
                    {busy ? <Loader2 className='ed-spin' size={22} /> : <Upload size={22} strokeWidth={1.4} />}
                    {tUi(busy || '拖入或选择 PSD 文件')}
                </button>
                {notice && !busy && <p className='pu-empty-note'>{tUi(notice)}</p>}
            </div>
        ) : (
            <div className='ed-body' {...drop}>
                <aside className='pu-layers'>
                    <div className='pu-layers-head'>
                        <h2>{tUi('图层')}</h2>
                        <small>{index.items.size}</small>
                        <button className='ed-icon' title={tUi('展开全部')} onClick={() => setOpen(allBranches())}><ChevronsUpDown size={14} /></button>
                        <button className='ed-icon' title={tUi('收起全部')} onClick={() => setOpen(new Set())}><ChevronsDownUp size={14} /></button>
                    </div>
                    <input className='pu-search' value={search} placeholder={tUi('搜索图层、文字、9宫…')} onChange={e => setSearch(e.target.value)} />
                    <PsdUiTree
                        index={index}
                        open={open}
                        keep={keep}
                        selected={selected}
                        hovered={hovered}
                        showUnityBadges
                        onHover={setHovered}
                        onSelect={select}
                        onToggle={id => setOpen(prev => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; })}
                    />
                </aside>

                <main className='pu-main'>
                    <div className='pu-toolbar'>
                        <div className='ed-segment' role='group'>
                            <button aria-pressed={view === 'design'} onClick={() => setView('design')}>{tUi('设计稿')}</button>
                            <button aria-pressed={view === 'rebuild'} disabled={!result} title={result ? undefined : tUi('切图完成后可查看')} onClick={() => setView('rebuild')}>{tUi('切图还原')}</button>
                        </div>
                        <div className='pu-chips'>
                            {LAYER_KEYS.map(([k, label]) => (
                                <button key={k} className={'pu-chip k-' + k} aria-pressed={layers[k]}
                                    onClick={() => setLayers(prev => ({ ...prev, [k]: !prev[k] }))}>
                                    <i />{tUi(label)}{k !== 'hidden' && <small>{counts[k]}</small>}
                                </button>
                            ))}
                        </div>
                    </div>

                    {artboards.length > 0 && (
                        <div className='pu-artboards'>
                            <span className='pu-ab-label'>{tUi('画板')}</span>
                            <button
                                type='button'
                                className={'pu-ab-pill' + (activeArtboard === null ? ' is-active' : '')}
                                onClick={() => switchArtboard(null)}
                            >{tUi('全部')}<small>{artboards.length}</small></button>
                            {artboards.map(ab => (
                                <button
                                    key={ab.id}
                                    type='button'
                                    className={'pu-ab-pill' + (activeArtboard === ab.id ? ' is-active' : '')}
                                    onClick={() => switchArtboard(ab.id)}
                                >
                                    {ab.name}
                                    <small>{ab.canvas[0]}×{ab.canvas[1]}</small>
                                </button>
                            ))}
                        </div>
                    )}

                    <PsdUiStage
                        canvas={sliced.canvas}
                        index={index}
                        assets={stageAssets}
                        sprites={result?.spriteMap || null}
                        view={view}
                        layers={layers}
                        stageOffset={sliced.offset}
                        selected={selected}
                        hovered={hovered}
                        onSelect={select}
                        onHover={setHovered}
                    />
                </main>

                <aside className='ed-sidebar pu-sidebar'>
                    <div className='pu-tabs' role='tablist'>
                        <button type='button' role='tab' aria-selected={sidebarTab === 'inspector'} onClick={() => setSidebarTab('inspector')}>
                            {selected ? tUi('节点') : tUi('概览')}
                        </button>
                        <button type='button' role='tab' aria-selected={sidebarTab === 'ai'} onClick={() => setSidebarTab('ai')}>
                            <Sparkles size={12} />{tUi('AI 识别')}
                            {aiResult?.suggestions.length ? <small>{aiResult.suggestions.length}</small> : null}
                        </button>
                        <button type='button' role='tab' aria-selected={sidebarTab === 'rules'} onClick={() => setSidebarTab('rules')}>
                            <SlidersHorizontal size={12} />{tUi('规则')}
                        </button>
                    </div>

                    <div className='ed-settings pu-settings-scroll'>
                        {sidebarTab === 'inspector' && (
                            selected ? (
                                <PsdUiInspector
                                    index={index}
                                    id={selected}
                                    assets={assets}
                                    sprites={result?.spriteMap || null}
                                    overrides={job.overrides}
                                    busy={!!busy}
                                    onSelect={select}
                                    onBack={() => setSelected(null)}
                                    onSaveOverride={handleSaveOverride}
                                    onResetOverride={handleResetOverride}
                                />
                            ) : (
                                <div className='pu-overview'>
                                    <div className='pu-kpi-grid'>
                                        <div className='pu-kpi'><span>{tUi('切图')}</span><strong>{counts.image}</strong></div>
                                        <div className='pu-kpi is-cyan'><span>{tUi('九宫格')}</span><strong>{features.nineSlice}</strong></div>
                                        <div className='pu-kpi is-amber'><span>{tUi('文字')}</span><strong>{counts.text}</strong></div>
                                        <div className='pu-kpi is-green'><span>{tUi('按钮')}</span><strong>{counts.button}</strong></div>
                                    </div>

                                    <p className='pu-summary-line'>
                                        {activeAuditStats ? `预估 ${activeAuditStats.estimatedAtlasSheets} 张 1024 图集 (~${activeAuditStats.estimatedVramMB}MB)` : ''}
                                        {features.solid > 0 ? ` · 纯色免图 ${features.solid}` : ''}
                                        {features.big > 0 ? ` · 大图 ${features.big}` : ''}
                                    </p>

                                    <button type='button' className='pu-ai-banner' onClick={() => setSidebarTab('ai')}>
                                        <Sparkles size={15} />
                                        <div>
                                            <strong>{tUi('AI 智能识别九宫格与 UI 规则')}</strong>
                                            <small>{tUi('自动区分底框九宫、按钮、纯色遮罩与合图')}</small>
                                        </div>
                                    </button>

                                    <section className='pu-section'>
                                        <h2>
                                            {tUi('待处理建议')}
                                            {warnIssues.length > 0 && <small className='pu-badge-cnt'>{warnIssues.length}</small>}
                                        </h2>
                                        {warnIssues.length ? (
                                            <ul className='pu-issues'>
                                                {warnIssues.map((iss, i) => (
                                                    <li key={i} className='sev-warn'>
                                                        <div className='pu-issue-body' onClick={() => focusByLayerSrc(iss.src)}>
                                                            <AlertTriangle size={12} />
                                                            <span>{iss.message}</span>
                                                        </div>
                                                        {iss.quickFix && iss.src != null && (
                                                            <button
                                                                type='button'
                                                                className='pu-quickfix'
                                                                disabled={!!busy}
                                                                onClick={() => handleQuickFixIssue(iss)}
                                                            >{tUi(iss.quickFix.label)}</button>
                                                        )}
                                                    </li>
                                                ))}
                                            </ul>
                                        ) : (
                                            <p className='pu-ok-hint'><Check size={13} />{tUi('当前符合 Unity 切图规范，点击画布元素可微调。')}</p>
                                        )}

                                        {infoIssues.length > 0 && (
                                            <details className='pu-fold pu-info-fold'>
                                                <summary>
                                                    <span>{tUi(`其他自动处理说明 (${infoIssues.length})`)}</span>
                                                    <ChevronDown size={13} />
                                                </summary>
                                                <ul className='pu-issues pu-fold-body'>
                                                    {infoIssues.slice(0, 30).map((iss, i) => (
                                                        <li key={i} className='sev-info'>
                                                            <div className='pu-issue-body' onClick={() => focusByLayerSrc(iss.src)}>
                                                                <Info size={12} />
                                                                <span>{iss.message}</span>
                                                            </div>
                                                        </li>
                                                    ))}
                                                </ul>
                                            </details>
                                        )}
                                    </section>
                                </div>
                            )
                        )}

                        {sidebarTab === 'ai' && (
                            <section className='pu-ai-pane'>
                                <div className='pu-step-head'>
                                    <strong>{tUi('1. 选择看图模型')}</strong>
                                </div>
                                <div className='pu-model-row'>
                                    {chatConfig ? (
                                        <ChatModelDropdown
                                            scopeId='psd-ui-vision'
                                            dropdownType='psd-ui-vision-model'
                                            value={chatConfig.id}
                                            models={chatModels}
                                            isDark={isDark}
                                            activeDropdown={activeDropdown}
                                            setActiveDropdown={setActiveDropdown}
                                            onSelect={id => setChatModelId(id)}
                                            logoKind='chat'
                                            showChannelBar
                                            channelKind='chat'
                                            disabled={aiRunning}
                                        />
                                    ) : <p className='pu-hint'>{tUi('请先在设置中配置看图模型')}</p>}
                                    {chatConfig && (
                                        <PlatformGroupPicker
                                            modelId={chatConfig.id}
                                            modelConfigId={chatConfig.id}
                                            modelName={chatConfig.modelName}
                                            platformGroup={chatGroup}
                                            onGroupChange={val => setChatGroup(val)}
                                            isDark={isDark}
                                            compact
                                            plainTextButtonLabel
                                            buttonVariant='bare'
                                            persistModelSettings={false}
                                            disabled={aiRunning}
                                        />
                                    )}
                                </div>

                                <div className='pu-step-head'>
                                    <strong>{tUi('2. 识别重点（可选）')}</strong>
                                </div>
                                <div className='pu-preset-grid'>
                                    {AI_PRESETS.map(([title, text]) => (
                                        <button
                                            key={title}
                                            type='button'
                                            className={aiPrompt === text ? 'is-active' : ''}
                                            disabled={aiRunning}
                                            onClick={() => setAiPrompt(aiPrompt === text ? '' : text)}
                                        >{tUi(title)}</button>
                                    ))}
                                </div>

                                <textarea
                                    className='pu-ai-input'
                                    rows={2}
                                    value={aiPrompt}
                                    disabled={aiRunning}
                                    placeholder={tUi('可补充要求，如“立绘跳过、重复卡片只留第1张”')}
                                    onChange={e => setAiPrompt(e.target.value)}
                                />

                                <div className='pu-ai-actions'>
                                    {aiRunning ? (
                                        <button type='button' className='pu-wide pu-stop-btn' onClick={() => aiAbortRef.current?.abort()}>
                                            <Square size={12} />{tUi('停止识别')}
                                        </button>
                                    ) : (
                                        <button type='button' className='pu-wide pu-ai-run-btn' disabled={!chatConfig || !!busy} onClick={() => void runAiAnalysis()}>
                                            <Wand2 size={13} />
                                            {sliced.artboard ? `识别「${sliced.artboard.name}」` : tUi('开始 AI 识别')}
                                        </button>
                                    )}
                                    {hasAiOverrides && (
                                        <button type='button' className='pu-link pu-self-center' disabled={!!busy || aiRunning} onClick={undoAiChanges}>
                                            <RotateCcw size={11} />{tUi('撤销 AI 修改')}
                                        </button>
                                    )}
                                </div>

                                {aiRunning && (
                                    <div className='pu-ai-streaming'>
                                        <Loader2 className='ed-spin' size={13} />
                                        <span>{aiStreamText ? `分析中（已接收 ${aiStreamText.length} 字）…` : tUi('正在识别画板与图层…')}</span>
                                    </div>
                                )}

                                {aiResult && !aiRunning && (
                                    <div className='pu-ai-result'>
                                        <div className='pu-ai-summary'>{aiResult.summary}</div>
                                        <div className='pu-ai-list-head'>
                                            <span>{tUi('识别结果')} ({aiChecked.size}/{aiResult.suggestions.length})</span>
                                            <button
                                                type='button'
                                                className='pu-link'
                                                onClick={() => setAiChecked(
                                                    aiChecked.size === aiResult.suggestions.length
                                                        ? new Set()
                                                        : new Set(aiResult.suggestions.map(s => s.layerId)),
                                                )}
                                            >{aiChecked.size === aiResult.suggestions.length ? tUi('取消全选') : tUi('全选')}</button>
                                        </div>

                                        <ul className='pu-ai-list'>
                                            {aiResult.suggestions.map(s => {
                                                const checked = aiChecked.has(s.layerId);
                                                return (
                                                    <li key={s.layerId} className={checked ? 'is-checked' : ''}>
                                                        <input
                                                            type='checkbox'
                                                            checked={checked}
                                                            onChange={e => {
                                                                setAiChecked(prev => {
                                                                    const next = new Set(prev);
                                                                    if (e.target.checked) next.add(s.layerId); else next.delete(s.layerId);
                                                                    return next;
                                                                });
                                                            }}
                                                        />
                                                        <div className='pu-ai-item' onClick={() => focusByLayerSrc(s.layerId)}>
                                                            <div className='pu-ai-item-top'>
                                                                <em className={'cat-' + s.category}>{CATEGORY_LABEL[s.category]}</em>
                                                                <strong>{s.name || s.currentName}</strong>
                                                                {s.nineSlice && (
                                                                    <small>{Array.isArray(s.nineSlice) ? `9s(${s.nineSlice.join(',')})` : '9s自动'}</small>
                                                                )}
                                                            </div>
                                                            <p>{s.reason}</p>
                                                        </div>
                                                    </li>
                                                );
                                            })}
                                        </ul>

                                        <button
                                            type='button'
                                            className='pu-wide pu-apply-btn'
                                            disabled={!!busy || aiChecked.size === 0}
                                            onClick={applyAiSelected}
                                        >{tUi(`应用已选 (${aiChecked.size})`)}</button>
                                    </div>
                                )}
                            </section>
                        )}

                        {sidebarTab === 'rules' && (
                            <section className='pu-rules-pane'>
                                <div className='pu-card'>
                                    <div className='pu-field'>
                                        <span>{tUi('游戏设计分辨率')}</span>
                                        <RoundedSelect
                                            className='pu-select'
                                            value={customResOpen ? 'custom' : currentPresetKey}
                                            aria-label={tUi('游戏设计分辨率')}
                                            onValueChange={val => {
                                                if (val === 'custom') {
                                                    setCustomResOpen(true);
                                                    return;
                                                }
                                                setCustomResOpen(false);
                                                const hit = RESOLUTION_PRESETS.find(p => p[0] === val);
                                                if (hit) setRulesDraft(prev => ({ ...prev, referenceResolution: [...hit[2]] as [number, number], matchMode: hit[3] }));
                                            }}
                                        >
                                            {RESOLUTION_PRESETS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                                            <option value='custom'>自定义尺寸…</option>
                                        </RoundedSelect>
                                    </div>

                                    {(customResOpen || currentPresetKey === 'custom') && (
                                        <div className='pu-two-cols'>
                                            <label className='pu-field'>
                                                <span>{tUi('宽 (px)')}</span>
                                                <input type='number' min={320} value={rulesDraft.referenceResolution[0]}
                                                    onChange={e => setRulesDraft(prev => ({ ...prev, referenceResolution: [Math.max(320, Number(e.target.value) || 750), prev.referenceResolution[1]] }))} />
                                            </label>
                                            <label className='pu-field'>
                                                <span>{tUi('高 (px)')}</span>
                                                <input type='number' min={320} value={rulesDraft.referenceResolution[1]}
                                                    onChange={e => setRulesDraft(prev => ({ ...prev, referenceResolution: [prev.referenceResolution[0], Math.max(320, Number(e.target.value) || 1334)] }))} />
                                            </label>
                                        </div>
                                    )}

                                    <div className='pu-field'>
                                        <span>{tUi('屏幕适配方式')}</span>
                                        <RoundedSelect
                                            className='pu-select'
                                            value={rulesDraft.matchMode}
                                            aria-label={tUi('屏幕适配方式')}
                                            onValueChange={val => setRulesDraft(prev => ({ ...prev, matchMode: val as PsdUiRules['matchMode'] }))}
                                        >
                                            <option value='width'>按宽度匹配（竖屏推荐）</option>
                                            <option value='height'>按高度匹配（横屏推荐）</option>
                                            <option value='fit'>等比完整适配</option>
                                        </RoundedSelect>
                                    </div>

                                    <div className='pu-field'>
                                        <span>{tUi('贴图导出尺寸')}</span>
                                        <RoundedSelect
                                            className='pu-select'
                                            value={rulesDraft.exportScaleMode}
                                            aria-label={tUi('贴图导出尺寸')}
                                            onValueChange={val => setRulesDraft(prev => ({ ...prev, exportScaleMode: val as PsdUiRules['exportScaleMode'] }))}
                                        >
                                            <option value='reference'>按目标分辨率缩放 (1x)</option>
                                            <option value='raw'>保留 PSD 原始像素</option>
                                        </RoundedSelect>
                                    </div>
                                </div>

                                <div className='pu-card'>
                                    <label className='pu-switch-row'>
                                        <div><strong>{tUi('4px 压缩对齐')}</strong><small>{tUi('适配 ASTC / ETC2 压缩')}</small></div>
                                        <input type='checkbox' className='pu-switch' checked={rulesDraft.align4}
                                            onChange={e => setRulesDraft(prev => ({ ...prev, align4: e.target.checked }))} />
                                    </label>
                                    <label className='pu-switch-row'>
                                        <div><strong>{tUi('自动识别九宫格')}</strong><small>{tUi('面板、按钮与进度条')}</small></div>
                                        <input type='checkbox' className='pu-switch' checked={rulesDraft.autoNineSlice}
                                            onChange={e => setRulesDraft(prev => ({ ...prev, autoNineSlice: e.target.checked }))} />
                                    </label>
                                    <label className='pu-switch-row'>
                                        <div><strong>{tUi('九宫格自动缩图')}</strong><small>{tUi('裁切中间拉伸区省显存')}</small></div>
                                        <input type='checkbox' className='pu-switch' checked={rulesDraft.nineSlice.shrinkManual}
                                            onChange={e => setRulesDraft(prev => ({ ...prev, nineSlice: { ...prev.nineSlice, shrinkManual: e.target.checked } }))} />
                                    </label>
                                    <label className='pu-switch-row'>
                                        <div><strong>{tUi('纯色遮罩免切图')}</strong><small>{tUi('黑底遮罩转零贴图 Image')}</small></div>
                                        <input type='checkbox' className='pu-switch' checked={rulesDraft.solidColorOpt}
                                            onChange={e => setRulesDraft(prev => ({ ...prev, solidColorOpt: e.target.checked }))} />
                                    </label>
                                </div>

                                <details className='pu-fold'>
                                    <summary><span>{tUi('高级参数阈值')}</span><ChevronDown size={13} /></summary>
                                    <div className='pu-fold-body'>
                                        <div className='pu-two-cols'>
                                            <label className='pu-field'>
                                                <span>{tUi('图集上限 (px)')}</span>
                                                <input type='number' min={128} step={64} value={rulesDraft.maxAtlasSize}
                                                    onChange={e => setRulesDraft(prev => ({ ...prev, maxAtlasSize: Math.max(128, Number(e.target.value) || 512) }))} />
                                            </label>
                                            <label className='pu-field'>
                                                <span>{tUi('大图阈值 (px)')}</span>
                                                <input type='number' min={256} step={128} value={rulesDraft.bigTextureSize}
                                                    onChange={e => setRulesDraft(prev => ({ ...prev, bigTextureSize: Math.max(256, Number(e.target.value) || 1024) }))} />
                                            </label>
                                        </div>
                                        <div className='pu-two-cols'>
                                            <label className='pu-field'>
                                                <span>{tUi('最小点击区')}</span>
                                                <input type='number' min={24} value={rulesDraft.minTouchSize}
                                                    onChange={e => setRulesDraft(prev => ({ ...prev, minTouchSize: Math.max(24, Number(e.target.value) || 44) }))} />
                                            </label>
                                            <label className='pu-field'>
                                                <span>{tUi('九宫容差')}</span>
                                                <input type='number' min={0} max={20} value={rulesDraft.nineSlice.tolerance}
                                                    onChange={e => setRulesDraft(prev => ({ ...prev, nineSlice: { ...prev.nineSlice, tolerance: Math.max(0, Number(e.target.value) || 4) } }))} />
                                            </label>
                                        </div>
                                    </div>
                                </details>

                                <button
                                    type='button'
                                    className='pu-wide pu-apply-btn'
                                    disabled={!!busy}
                                    onClick={() => commitConfig('正在刷新拆分方案…', { rules: rulesDraft })}
                                >{tUi('保存规则并刷新')}</button>
                            </section>
                        )}

                        {result && sidebarTab === 'inspector' && (
                            <section className='pu-section'>
                                <h2>{tUi('导出结果')}</h2>
                                {result.stats && (
                                    <p className='pu-export-meta'>
                                        {result.stats.uniqueSprites ?? 0} 张贴图 · 九宫格 {result.stats.nineSlicedSprites ?? 0} · 省像素 {result.stats.savedPixelsPct ?? 0}%
                                    </p>
                                )}
                                <p className='pu-path'>{result.manifest}</p>
                                {result.artboardManifests && result.artboardManifests.length > 1 && (
                                    <div className='pu-ab-manifests'>
                                        <span>{tUi('按画板导入 Unity：')}</span>
                                        {result.artboardManifests.map(am => (
                                            <button key={am.id} type='button' className='pu-link' onClick={() => void openWorkdir(am.manifest).catch(e => setNotice(readable(e)))}>
                                                <FolderOpen size={11} />{am.name}.manifest.json
                                            </button>
                                        ))}
                                    </div>
                                )}
                                <button className='pu-wide' onClick={() => void openWorkdir(result.manifest).catch(e => setNotice(readable(e)))}>
                                    <FolderOpen size={14} />{tUi('打开输出目录')}
                                </button>
                            </section>
                        )}
                    </div>

                    <div className='ed-generate-panel'>
                        {exportDirPreview && (
                            <div className='pu-out-dir' title={exportDirPreview}>
                                <FolderOpen size={12} />
                                <span>{exportDirPreview}</span>
                            </div>
                        )}
                        <div role='status' className='pu-status'>{busy && <Loader2 className='ed-spin' size={15} />}{tUi(busy || notice || '确认方案后点击切图')}</div>
                        {busy && progress && <div className='pu-bar'><i style={{ width: (progress.total ? progress.cur / progress.total * 100 : 0) + '%' }} /><span>{progress.cur} / {progress.total}</span></div>}
                        {busy && log && <small className='pu-log'>{log}</small>}
                        {result && !busy && <div className='pu-done'><Check size={15} />{tUi('切图已完成')}</div>}
                        <button className='ed-primary' disabled={!!busy || aiRunning} onClick={exportAll}>
                            {result ? <><RefreshCw size={14} />{sliced.artboard ? `重新切图 (${sliced.artboard.name})` : tUi('重新切图')}</>
                                : (sliced.artboard ? `切图：${sliced.artboard.name}` : artboards.length > 1 ? `切图：全部 ${artboards.length} 个画板` : tUi('开始切图'))}
                        </button>
                    </div>
                </aside>
            </div>
        )}
    </section>, host);
}

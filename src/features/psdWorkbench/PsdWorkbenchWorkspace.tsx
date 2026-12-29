import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    ArrowLeft,
    Check,
    ChevronDown,
    ChevronRight,
    Download,
    ExternalLink,
    Eye,
    EyeOff,
    FolderOpen,
    Image as ImageIcon,
    Layers2,
    Loader2,
    LockKeyhole,
    LockKeyholeOpen,
    MessageSquare,
    Plug,
    Plus,
    RotateCcw,
    Send,
    Sliders,
    Sparkles,
    Square,
    Trash2,
    Upload,
    WandSparkles,
    X,
} from 'lucide-react';
import { RoundedSelect } from '../../components/UI/RoundedSelect';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { ToolGenerationProgress } from '../../components/UI/ToolGenerationProgress';
import { getResolutionsForModel } from '../../config/api.constants';
import { getChatAgentQualityControls, mergeChatAgentGenPrefs, resolveChatAgentImagePolicyControls, type ChatAgentGenPrefs } from '../../utils/chatAgentGenPrefs';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';
import { usePsdVisibility } from './usePsdVisibility';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { open as pick, save } from '@tauri-apps/plugin-dialog';
import { apiConfigManager } from '../../config';
import { withToolVisionChatModels } from '../../utils/toolVisionModels';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import type { HistoryUpdater } from '../../app/history/historyWritePlan';
import { resolveEditImageDefaultModelId } from '../../components/nodes/inputImage/utils/inputImageEditImageHelpers';
import { stableDocumentSessionId } from '../../app/canvasAgent/canvasAgentDocumentSession';
import { ancestors, filterIds, indexPlan } from '../psdUi/psdUiModel';
import PsdUiStage from '../psdUi/PsdUiStage';
import PsdUiTree from '../psdUi/PsdUiTree';
import { currentPsdNodes, editPsd, parsePsdRows, psdCall, psdModels, PSD_CHANGED, type PsdDocument, type PsdEdit, type PsdRow, type PsdSummary, type WorkLayer } from './psdWorkbench';
import { readPsdReferenceFile, runPsdLayerVisionChat, type PsdChatMessage, type PsdRefImage } from './psdWorkbenchVision';
import '../eightDirections/eightDirections.css';
import '../psdUi/psdUi.css';
import './psdWorkbench.css';

type Props = { host: HTMLElement | null; projectId: string | null; run: EditImageRunner; setHistory: (update: HistoryUpdater) => void; onBack: () => void };
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);
const AgentConnectionDialog = lazy(() => import('../../components/Header/AgentConnectionDialog'));
const MAX_REF_IMAGES = 4;

export default function PsdWorkbench({ host, projectId, run, setHistory, onBack }: Props) {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const [connectionOpen, setConnectionOpen] = useState(false);
    const connectionButton = useRef<HTMLButtonElement>(null);
    const [fileMenuOpen, setFileMenuOpen] = useState(false);
    const fileMenuRef = useRef<HTMLDivElement>(null);
    const owner = stableDocumentSessionId(projectId);
    const activeFileKey = 'atelier-psd-workbench-active:' + owner;

    const [docs, setDocs] = useState<PsdSummary[]>([]), [doc, setDoc] = useState<PsdDocument | null>(null);
    const docNameCounts = useMemo(() => {
        const counts = new Map<string, number>();
        for (const file of docs) counts.set(file.name, (counts.get(file.name) ?? 0) + 1);
        return counts;
    }, [docs]);
    const formatDocTitle = (file: { id: string; name: string }) =>
        (docNameCounts.get(file.name) ?? 0) > 1 ? `${file.name} · ${file.id.slice(0, 8)}` : file.name;

    const [selected, setSelected] = useState<string | null>(null), [hover, setHover] = useState<string | null>(null);
    const [open, setOpen] = useState(new Set<string>()), [query, setQuery] = useState('');
    const [label, setLabel] = useState(''), [prompt, setPrompt] = useState(''), [batch, setBatch] = useState(false), [table, setTable] = useState('');
    const [sheetView, setSheetView] = useState(false);
    const [sidebarTab, setSidebarTab] = useState<'edit' | 'chat'>('edit');
    const [useStyleRef, setUseStyleRef] = useState(true);
    const [refImages, setRefImages] = useState<PsdRefImage[]>([]);

    // AI Vision Chat & Prompt Assistant state
    const [modelRevision, setModelRevision] = useState(0);
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [chatModelId, setChatModelId] = useState('');
    const [chatGroup, setChatGroup] = useState('auto');
    const [chatMessages, setChatMessages] = useState<PsdChatMessage[]>([]);
    const [chatInput, setChatInput] = useState('');
    const [attachPsdContext, setAttachPsdContext] = useState(true);
    const [chatStreaming, setChatStreaming] = useState(false);
    const [rewriting, setRewriting] = useState(false);
    const chatAbortRef = useRef<AbortController | null>(null);
    const chatScrollRef = useRef<HTMLDivElement>(null);

    const sheet = useMemo(() => {
        try { return { rows: parsePsdRows(table.split(/\r?\n/).map(line => line.split('\t'))), error: '' }; }
        catch (error) { return { rows: [], error: errorText(error) }; }
    }, [table]);

    const [before, setBefore] = useState(false), [busy, setBusy] = useState(''), [notice, setNotice] = useState('');
    const [genProgress, setGenProgress] = useState<number | null>(null);
    const [layerOpacities, setLayerOpacities] = useState<Record<number, number>>({});
    const [activeCompareLayerSrc, setActiveCompareLayerSrc] = useState<number | null>(null);
    const [models, setModels] = useState(psdModels);
    const [prefs, setPrefs] = useState<ChatAgentGenPrefs>({ auto: false, mediaType: 'image', ratio: 'Auto' });
    const model = useMemo(() => models.find(c => c.id === prefs.modelId)?.id || resolveEditImageDefaultModelId(models) || models[0]?.id || '', [models, prefs.modelId]);
    const imageConfig = useMemo(() => models.find(c => c.id === model) || models[0], [models, model]);
    const resolutions = useMemo(() => {
        const list = imageConfig?.resolutions?.length ? imageConfig.resolutions : getResolutionsForModel(imageConfig?.id || '');
        return list.length ? list : ['1K', '2K'];
    }, [imageConfig]);
    const imagePrefs = useMemo(() => {
        const next = mergeChatAgentGenPrefs(prefs, { modelId: model });
        if (next.ratio === '智能') next.ratio = 'Auto';
        const controls = resolveChatAgentImagePolicyControls(model);
        next.quality ??= getChatAgentQualityControls(model).selected;
        next.background ??= controls.background?.options.find(option => option.value === 'transparent')?.value || controls.background?.selected;
        next.moderation ??= controls.moderation?.selected;
        return next;
    }, [prefs, model]);
    const activeResolution = imagePrefs.resolution && resolutions.includes(imagePrefs.resolution)
        ? imagePrefs.resolution
        : resolutions.includes('2K')
            ? '2K'
            : resolutions[0] || '2K';
    const imageKeyValue = imagePrefs.platformGroup || PLATFORM_GROUP_AUTO;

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

    const imageFile = useRef<HTMLInputElement>(null);
    const refFileInput = useRef<HTMLInputElement>(null);
    const restoredPrefs = useRef(false);
    const alive = useRef(true), locked = useRef(false), ticket = useRef(0), current = useRef(''), stop = useRef(false);

    const originalIndex = useMemo(() => indexPlan(doc?.plan.nodes || []), [doc?.plan]);
    const originals = useMemo(() => new Map(Array.from(originalIndex.items.values(), ({ node }) => [node.src!, node.visible !== false])), [originalIndex]);
    const eyes = usePsdVisibility(owner, doc, originals, setDoc, setNotice);
    const index = useMemo(() => doc ? indexPlan(currentPsdNodes(doc.plan.nodes, { ...doc.visibility, ...eyes.pending }, doc.layers)) : originalIndex,
        [doc?.plan, doc?.visibility, doc?.layers, eyes.pending, originalIndex]);
    const keep = useMemo(() => filterIds(index, query), [index, query]);
    const layer = selected !== null ? originalIndex.items.get(selected)?.node as WorkLayer | undefined : undefined;
    const imageTarget = !!(layer && layer.type !== 'text');
    const variants = layer && doc?.layers[layer.src];
    const lock = layer && doc?.mcpLocks?.[layer.src];
    const preview = doc && convertFileSrc(doc.dir + '/' + (before ? 'original' : eyes.preview) + '.png');
    const originalPreview = doc ? convertFileSrc(doc.dir + '/original.png') : '';

    // 汇总当前 PSD 中所有已生成/修改过的图层，供下方卡片列表展示与透明对比
    const modifiedLayers = useMemo(() => {
        if (!doc) return [];
        const rows: Array<{
            treeId: string;
            layerSrc: number;
            layerName: string;
            activeLabel: string;
            selectedId: number;
            isOriginal: boolean;
            visible: boolean;
            variantCount: number;
            box?: [number, number, number, number];
        }> = [];
        for (const [treeId, item] of index.items.entries()) {
            const src = item.node.src;
            if (src == null) continue;
            const entry = doc.layers[src];
            if (!entry || !entry.variants.length) continue;
            const origNode = originalIndex.items.get(treeId)?.node;
            const activeVariant = entry.variants.find(v => v.id === entry.selectedId);
            rows.push({
                treeId,
                layerSrc: src,
                layerName: origNode?.name || item.node.name,
                activeLabel: activeVariant?.label || origNode?.name || item.node.name,
                selectedId: entry.selectedId,
                isOriginal: entry.selectedId === src,
                visible: item.node.visible !== false,
                variantCount: entry.variants.length,
                box: item.box ?? undefined,
            });
        }
        return rows.reverse();
    }, [doc, index, originalIndex]);

    const compareOverlay = useMemo(() => {
        if (before || !originalPreview || activeCompareLayerSrc == null) return null;
        const opacity = layerOpacities[activeCompareLayerSrc];
        if (opacity === undefined || opacity >= 0.999) return null;
        const matched = modifiedLayers.find(m => m.layerSrc === activeCompareLayerSrc);
        return { baseSrc: originalPreview, opacity, clipBox: matched?.box };
    }, [before, originalPreview, activeCompareLayerSrc, layerOpacities, modifiedLayers]);

    useEffect(() => {
        const refresh = () => { setModels(psdModels()); setModelRevision(v => v + 1); };
        const unsubscribe = apiConfigManager.subscribe(refresh);
        return () => { unsubscribe(); };
    }, []);

    useEffect(() => {
        if (chatScrollRef.current) {
            chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
        }
    }, [chatMessages]);

    useEffect(() => {
        if (!host) { setActiveDropdown(null); setFileMenuOpen(false); }
    }, [host]);

    useEffect(() => {
        if (!fileMenuOpen) return;
        const onPointerDown = (e: PointerEvent) => {
            if (fileMenuRef.current && !fileMenuRef.current.contains(e.target as Node)) setFileMenuOpen(false);
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setFileMenuOpen(false);
        };
        window.addEventListener('pointerdown', onPointerDown);
        window.addEventListener('keydown', onKeyDown);
        return () => {
            window.removeEventListener('pointerdown', onPointerDown);
            window.removeEventListener('keydown', onKeyDown);
        };
    }, [fileMenuOpen]);

    const remainingTable = (rows: PsdRow[]) => rows.map(r => [r.label, ...(r.role ? [r.role] : []), r.description ?? r.prompt].map(s => s.replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');

    const show = async (id: string, imported?: PsdDocument) => {
        const seq = ++ticket.current;
        const next = imported ?? await psdCall<PsdDocument>(owner, 'get', { id });
        if (current.current !== id) await invoke('allow_asset_protocol_directory', { path: next.dir });
        if (!alive.current || seq !== ticket.current) return;
        if (current.current !== id) {
            try { localStorage.setItem(activeFileKey, id); } catch { /* The current view still holds the selection. */ }
            setSelected(null); setHover(null); setQuery(''); setOpen(new Set(next.plan.nodes.map((_, i) => String(i))));
            setPrompt(''); setLabel(''); setTable(''); setBefore(false); setBatch(false); setSheetView(false);
            setRefImages([]); setChatMessages([]); setLayerOpacities({}); setActiveCompareLayerSrc(null);
            restoredPrefs.current = !!next.batch;
            if (next.batch) {
                const tree = indexPlan(next.plan.nodes);
                const target = tree.order.find(key => tree.items.get(key)?.node.src === next.batch!.layerId);
                if (target) {
                    setSelected(target); setOpen(new Set(ancestors(tree, target)));
                    setPrefs({ ratio: 'Auto', ...next.batch.prefs, auto: false, mediaType: 'image', modelId: next.batch.model });
                    setBatch(true); setTable(remainingTable(next.batch.rows)); setNotice('已恢复上次未完成的批量方案。');
                }
            }
        }
        current.current = id;
        setDoc(prev => prev?.id === id && prev.revision > next.revision ? prev : next);
    };

    useEffect(() => {
        alive.current = true;
        let active = true;
        psdCall<PsdSummary[]>(owner, 'list').then(async list => {
            if (!active) return;
            setDocs(prev => [...prev.filter(file => !list.some(saved => saved.id === file.id)), ...list]);
            if (list.length && !current.current && !locked.current) {
                let lastId: string | null = null;
                try { lastId = localStorage.getItem(activeFileKey); } catch { /* Fall back to the newest import. */ }
                if (lastId !== '') await show((list.find(file => file.id === lastId) ?? list[0]).id);
            }
        }).catch(e => { if (active) setNotice(errorText(e)); });
        const refresh = (event: Event) => {
            const { id, owner: scope, doc: updated } = (event as CustomEvent).detail;
            if (!locked.current && scope === owner && id === current.current) void show(id, updated).catch(e => setNotice(errorText(e)));
        };
        window.addEventListener(PSD_CHANGED, refresh);
        return () => {
            active = false; alive.current = false; stop.current = true; ++ticket.current;
            chatAbortRef.current?.abort();
            window.removeEventListener(PSD_CHANGED, refresh);
        };
    }, [owner]);

    const act = async (title: string, fn: () => Promise<void>) => {
        if (locked.current || eyes.pending) return;
        eyes.cancelWarm();
        locked.current = true; stop.current = false; setBusy(title); setNotice('');
        try { await fn(); } catch (e) {
            if (alive.current) {
                setNotice(errorText(e));
                if (current.current) await show(current.current).catch(() => {});
            }
        } finally { locked.current = false; if (alive.current) setBusy(''); }
    };

    const importPsd = () => void act(tUi('选择 PSD 文件'), async () => {
        const path = await pick({ filters: [{ name: 'Photoshop', extensions: ['psd'] }], multiple: false });
        if (typeof path !== 'string') return;
        setBusy(tUi('正在用 Photoshop 读取图层…'));
        const next = await psdCall<PsdDocument>(owner, 'import', { path });
        await show(next.id, next);
        setDocs(prev => [{ id: next.id, name: next.name, revision: next.revision }, ...prev.filter(d => d.id !== next.id)]);
    });

    const clearTask = () => {
        if (locked.current || eyes.pending) return;
        eyes.cancelWarm(); ++ticket.current; current.current = '';
        chatAbortRef.current?.abort();
        try { localStorage.setItem(activeFileKey, ''); } catch { /* Selection is still cleared in this view. */ }
        setDoc(null); setSelected(null); setHover(null); setQuery(''); setTable(''); setLabel(''); setPrompt('');
        setBefore(false); setBatch(false); setSheetView(false); setNotice(''); setRefImages([]); setChatMessages([]);
    };

    const deleteDocRecord = (targetId: string) => void act(tUi('正在清理记录…'), async () => {
        await psdCall(owner, 'delete', { id: targetId });
        const nextDocs = docs.filter(d => d.id !== targetId);
        setDocs(nextDocs);
        if (doc?.id === targetId) {
            setFileMenuOpen(false);
            eyes.cancelWarm(); ++ticket.current; current.current = '';
            chatAbortRef.current?.abort();
            setDoc(null); setSelected(null); setHover(null); setPrompt(''); setLabel(''); setTable('');
            setRefImages([]); setChatMessages([]);
            if (nextDocs.length > 0) {
                await show(nextDocs[0].id);
            } else {
                try { localStorage.setItem(activeFileKey, ''); } catch { /* ignore */ }
            }
        }
        setNotice(tUi('已删除该 PSD 记录'));
    });

    const clearAllDocRecords = () => void act(tUi('正在清理历史记录…'), async () => {
        await psdCall(owner, 'clear', {});
        setFileMenuOpen(false);
        eyes.cancelWarm(); ++ticket.current; current.current = '';
        chatAbortRef.current?.abort();
        try { localStorage.setItem(activeFileKey, ''); } catch { /* ignore */ }
        setDocs([]); setDoc(null); setSelected(null); setHover(null); setQuery(''); setTable(''); setLabel(''); setPrompt('');
        setBefore(false); setBatch(false); setSheetView(false); setRefImages([]); setChatMessages([]);
        setNotice(tUi('已清理全部 PSD 历史记录'));
    });

    const select = (id: string | null) => {
        if (locked.current || id === selected) return;
        setSelected(id); setLabel(''); setNotice('');
        const node = id !== null ? index.items.get(id)?.node : undefined;
        if (node?.src != null) eyes.warm(node.src, node.visible === false);
        const entry = doc?.layers[node?.src ?? -1], active = entry?.variants.find(v => v.id === entry.selectedId);
        setPrompt(node?.type === 'text' ? active?.text ?? node.text?.content ?? '' : '');
        if (id) setOpen(prev => new Set([...prev, ...ancestors(index, id)]));
    };

    const addRefFiles = async (files: File[]) => {
        const valid = files.filter(f => f.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(f.name));
        if (!valid.length) return;
        const remain = Math.max(0, MAX_REF_IMAGES - refImages.length);
        if (!remain) { setNotice(`最多支持上传 ${MAX_REF_IMAGES} 张参考图。`); return; }
        try {
            const added = await Promise.all(valid.slice(0, remain).map(readPsdReferenceFile));
            if (!alive.current) return;
            setRefImages(prev => [...prev, ...added].slice(0, MAX_REF_IMAGES));
            setNotice(`已添加 ${added.length} 张参考图，可点「AI 帮写」或在描述中用 @1 引用`);
        } catch (e) {
            if (alive.current) setNotice(errorText(e));
        }
    };

    const insertRefTag = (pos1: number) => {
        setPrompt(prev => {
            const sep = prev.trim() && !/\s$/.test(prev) ? ' ' : '';
            return `${prev}${sep}@${pos1} `;
        });
    };

    const removeRefAt = (idx0: number) => {
        setRefImages(prev => prev.filter((_, i) => i !== idx0));
    };

    /** AI 一键帮写（结合原稿全图 + 目标图层 + 参考图，直接填入修改描述框） */
    const runAiRewritePrompt = async () => {
        if (!doc || !layer || rewriting || chatStreaming) return;
        if (!chatConfig) {
            setNotice('请先在「AI 助手」或设置中配置看图对话模型。');
            return;
        }
        chatAbortRef.current?.abort();
        const controller = new AbortController();
        chatAbortRef.current = controller;
        setRewriting(true);
        setNotice('');
        try {
            const goal = prompt.trim()
                ? `请基于用户草稿「${prompt.trim()}」扩写并优化为高精度生图提示词。`
                : refImages.length
                    ? '请分析用户上传的参考图，结合原稿整体美术风格，写一段用于替换当前图层的精准修改描述词。'
                    : '请分析当前图层与原稿整体风格，写一段可直接用于替换或重绘当前图层的创意修改描述词。';
            const reply = await runPsdLayerVisionChat({
                owner,
                doc,
                layer,
                config: chatConfig,
                chatGroup,
                mode: 'rewrite',
                userMessage: goal,
                currentPrompt: prompt,
                attachPsdContext: true,
                userRefs: refImages,
                history: [],
                signal: controller.signal,
            });
            if (!alive.current || controller.signal.aborted) return;
            const nextPrompt = (reply.suggestedPrompt || reply.text).trim();
            if (nextPrompt) {
                setPrompt(nextPrompt);
                setNotice('AI 已为你生成修改描述，可直接微调或点击生成。');
            }
        } catch (e) {
            if (alive.current && !controller.signal.aborted) setNotice(errorText(e));
        } finally {
            if (chatAbortRef.current === controller) chatAbortRef.current = null;
            if (alive.current) setRewriting(false);
        }
    };

    /** AI 助手多轮对话 */
    const sendAiChat = async (customText?: string) => {
        const messageText = (customText ?? chatInput).trim();
        if (!messageText || chatStreaming || rewriting || !doc) return;
        if (!chatConfig) {
            setNotice('请先在设置中配置可用的看图对话模型。');
            return;
        }
        setSidebarTab('chat');
        if (!customText) setChatInput('');

        const userMsg: PsdChatMessage = {
            id: crypto.randomUUID(),
            role: 'user',
            content: messageText,
            timestamp: Date.now(),
        };
        const assistantId = crypto.randomUUID();
        const placeholder: PsdChatMessage = {
            id: assistantId,
            role: 'assistant',
            content: '正在看图分析…',
            timestamp: Date.now(),
        };
        const historyBefore = [...chatMessages];
        setChatMessages(prev => [...prev, userMsg, placeholder]);
        setChatStreaming(true);

        chatAbortRef.current?.abort();
        const controller = new AbortController();
        chatAbortRef.current = controller;

        try {
            const reply = await runPsdLayerVisionChat({
                owner,
                doc,
                layer,
                config: chatConfig,
                chatGroup,
                mode: 'chat',
                userMessage: messageText,
                currentPrompt: prompt,
                attachPsdContext,
                userRefs: refImages,
                history: historyBefore,
                signal: controller.signal,
                onDelta: (streamingText) => {
                    if (!alive.current || controller.signal.aborted) return;
                    setChatMessages(prev => prev.map(m => m.id === assistantId ? { ...m, content: streamingText } : m));
                },
            });
            if (!alive.current || controller.signal.aborted) return;
            setChatMessages(prev => prev.map(m => m.id === assistantId
                ? { ...m, content: reply.text, suggestedPrompt: reply.suggestedPrompt || undefined }
                : m));
        } catch (e) {
            if (!alive.current) return;
            const msg = controller.signal.aborted ? '已停止回复。' : errorText(e);
            setChatMessages(prev => prev.map(m => m.id === assistantId ? { ...m, content: msg } : m));
        } finally {
            if (chatAbortRef.current === controller) chatAbortRef.current = null;
            if (alive.current) setChatStreaming(false);
        }
    };

    const applySuggestedPrompt = (text: string) => {
        setPrompt(text);
        setSidebarTab('edit');
        setNotice('已填入修改描述。');
    };

    const mutate = (kind: PsdEdit['kind'], selectedId?: number, file?: File, overrideLayer?: WorkLayer) => void act('正在写入图层…', async () => {
        const targetLayer = overrideLayer ?? layer;
        if (!doc || !targetLayer) return;
        const targetVariants = doc.layers[targetLayer.src];
        const many = batch && kind === 'generate' && !overrideLayer;
        if (many && sheet.error) throw new Error(sheet.error);
        const fileLabel = file?.name.replace(/\.[^.]+$/, '').trim().slice(0, 160);
        const rows = many ? sheet.rows : [{ label: label.trim() || fileLabel || targetLayer.name + ' · 方案 ' + ((targetVariants?.variants.length ?? 0) + 1), prompt }];
        if (!rows.length) throw new Error('请粘贴或导入方案表。');
        const saved = doc.batch;
        const resuming = many && saved?.layerId === targetLayer.src && table === remainingTable(saved.rows);
        const actualRows = resuming ? saved.rows : rows;
        if (kind === 'generate') setGenProgress(8);
        try {
            const receipt = await editPsd(owner, {
                id: doc.id, revision: doc.revision, layerId: targetLayer.src, kind, selectedId,
                ...(many ? { rows: actualRows } : { label: rows[0].label }),
                ...(kind === 'text' ? { text: prompt } : kind === 'generate' ? {
                    ...(resuming && restoredPrefs.current ? saved.prefs : imagePrefs),
                    model: resuming && restoredPrefs.current ? saved.model : model,
                    prompt: many ? undefined : prompt,
                    useStyleRef,
                    refImages: many || !refImages.length ? undefined : refImages.map(r => r.dataUrl),
                } : {}),
            }, crypto.randomUUID(), run, {
                manual: true, image: file ? async () => file : undefined, stopped: () => stop.current, setHistory, projectId,
                progress: n => {
                    if (!alive.current) return;
                    const pct = Math.min(92, Math.max(8, Math.round(n)));
                    setGenProgress(pct);
                    setBusy(`正在生成 · ${pct}%`);
                },
                batchProgress: (ready, total) => {
                    if (!alive.current) return;
                    if (ready === total) {
                        setGenProgress(96);
                        setBusy(total === 1 ? '正在写入 PSD 图层…' : `正在写入 ${total} 个方案…`);
                    } else {
                        setGenProgress(Math.max(8, Math.round((ready / Math.max(1, total)) * 90)));
                        setBusy(total === 1 ? '正在准备生图素材…' : `素材已就绪 ${ready} / ${total}`);
                    }
                },
            });
            if (alive.current) {
                if (kind === 'generate') setGenProgress(100);
                await show(doc.id); setBefore(false); setSheetView(false);
                if (many) { setTable(''); restoredPrefs.current = false; }
                if (kind === 'select' && targetLayer.type === 'text') setPrompt(targetVariants?.variants.find(v => v.id === selectedId)?.text ?? targetLayer.text?.content ?? '');
                setLayerOpacities(prev => ({ ...prev, [targetLayer.src]: 1 }));
                setActiveCompareLayerSrc(targetLayer.src);
                setNotice(`已保存 ${receipt.variants?.length ?? 1} 项修改 · 修订 ${receipt.revision}`);
            }
        } finally {
            if (alive.current) setGenProgress(null);
        }
    });

    const revealInPhotoshop = (layerSrc: number, targetLayerId?: number) => void act(tUi('正在 Photoshop 中定位图层…'), async () => {
        if (!doc) return;
        await psdCall(owner, 'reveal', { id: doc.id, layerId: layerSrc, targetLayerId: targetLayerId ?? layerSrc });
        setNotice(tUi('已在 Photoshop 中打开并选中目标图层'));
    });

    const toggleVisibility = (id: string, visible: boolean) => {
        const node = index.items.get(id)?.node;
        if (locked.current || node?.src == null) return;
        setBefore(false); setSheetView(false); eyes.toggle(node.src, visible);
    };

    const toggleMcpLock = () => void act('正在保存图层保护…', async () => {
        if (!doc || !layer) return;
        const updated = await psdCall<PsdDocument>(owner, 'setMcpLock', { id: doc.id, revision: doc.revision, layerId: layer.src, locked: lock !== 'direct' });
        await show(doc.id, updated);
        window.dispatchEvent(new CustomEvent(PSD_CHANGED, { detail: { owner, id: doc.id, doc: updated } }));
    });

    const exportPsd = () => void act('正在导出…', async () => {
        if (!doc) return;
        const path = await save({ defaultPath: doc.name.replace(/\.psd$/i, '') + '-方案.psd', filters: [{ name: 'Photoshop', extensions: ['psd'] }] });
        if (!path) return;
        setBusy('正在导出…如 Photoshop 提示图层组兼容性，请确认后继续。');
        await psdCall(owner, 'export', { id: doc.id, path }); setNotice('已导出 ' + path);
    });

    if (!host) return null;
    const disabled = !!busy || !!eyes.pending;
    const canGenerate = !!layer?.editable && !(imageTarget && (!model || !(batch ? table : prompt).trim()));

    return createPortal(<section className="ed-workspace pu-workspace pw-workspace" aria-label={tUi('PSD 图层工坊')}>
        <header className="ed-header"><button className="ed-icon" onClick={onBack} aria-label={tUi('返回工具')}><ArrowLeft size={18} /></button>
            <span className="pu-tool-icon"><Layers2 size={20} /></span><div><h1>{tUi('PSD 图层工坊')}</h1><p>{doc ? doc.plan.canvas.join(' × ') + ' · ' + tUi('修订') + ' ' + doc.revision : tUi('图像与创作')}</p></div>
            {docs.length > 0 && (
                <div className="pw-file-menu-wrap" ref={fileMenuRef}>
                    <button
                        type="button"
                        className={'pw-file-trigger' + (fileMenuOpen ? ' is-open' : '')}
                        disabled={disabled}
                        aria-haspopup="menu"
                        aria-expanded={fileMenuOpen}
                        onClick={() => setFileMenuOpen(v => !v)}
                    >
                        <FolderOpen size={14} />
                        <span className="pw-file-trigger-label">{doc ? formatDocTitle(doc) : tUi('更换 PSD')}</span>
                        <ChevronDown size={13} className="pw-file-caret" />
                    </button>
                    {fileMenuOpen && (
                        <div className="pw-file-popover" role="menu">
                            <button
                                type="button"
                                role="menuitem"
                                className="pw-file-action-row"
                                onClick={() => { setFileMenuOpen(false); importPsd(); }}
                            >
                                <Plus size={13} />
                                <span>{tUi('打开本地 PSD…')}</span>
                            </button>
                            <div className="pw-file-divider" />
                            <div className="pw-file-list-head">
                                <span>{tUi('历史记录')} ({docs.length})</span>
                                <button
                                    type="button"
                                    className="pw-file-clear-all"
                                    disabled={disabled}
                                    onClick={clearAllDocRecords}
                                >
                                    <Trash2 size={11} />
                                    {tUi('清空记录')}
                                </button>
                            </div>
                            <div className="pw-file-list">
                                {docs.map(file => {
                                    const active = doc?.id === file.id;
                                    return (
                                        <div key={file.id} className={'pw-file-item' + (active ? ' is-active' : '')}>
                                            <button
                                                type="button"
                                                role="menuitem"
                                                className="pw-file-item-main"
                                                disabled={disabled}
                                                onClick={() => {
                                                    setFileMenuOpen(false);
                                                    if (!active) void act(tUi('正在打开…'), () => show(file.id));
                                                }}
                                            >
                                                <span className="pw-file-item-name" title={formatDocTitle(file)}>{formatDocTitle(file)}</span>
                                                <small className="pw-file-item-rev">r{file.revision}</small>
                                            </button>
                                            <button
                                                type="button"
                                                className="pw-file-item-del"
                                                disabled={disabled}
                                                aria-label={tUi('删除此记录')}
                                                title={tUi('删除此记录')}
                                                onClick={e => { e.stopPropagation(); deleteDocRecord(file.id); }}
                                            >
                                                <Trash2 size={12} />
                                            </button>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            )}
            {doc && <button disabled={disabled} onClick={clearTask}>{tUi('清除当前任务')}</button>}
            <button ref={connectionButton} aria-haspopup="dialog" aria-expanded={connectionOpen} onClick={() => setConnectionOpen(true)}><Plug size={14} />{tUi('连接 MCP')}</button>
            {doc && <button disabled={disabled} onClick={exportPsd}><Download size={14} />{tUi('导出分层 PSD')}</button>}</header>

        {connectionOpen && <Suspense fallback={null}><AgentConnectionDialog isDark={isDark} canvasActive psdTarget={{ projectId, documentSessionId: owner, id: doc?.id, name: doc?.name }}
            onClose={() => { setConnectionOpen(false); connectionButton.current?.focus(); }} /></Suspense>}

        {!doc ? <div className="ed-body pu-empty"><button className="pu-drop" disabled={disabled} onClick={importPsd}><Upload size={24} />{tUi('选择 PSD 文件')}</button>
            <p className="pu-empty-note" role="status">{busy || notice || tUi('使用本机 Photoshop 读取图层，修改会保存为独立副本。')}</p></div> :
        <div className="ed-body">
            <aside className="pu-layers">
                <div className="pu-layers-head"><h2>{tUi('原稿图层')}</h2><small>{index.items.size}</small></div>
                <input className="pu-search" placeholder={tUi('搜索名称或文字')} aria-label={tUi('搜索图层')} value={query} onChange={e => setQuery(e.target.value)} />
                <PsdUiTree index={index} open={open} keep={keep} selected={selected} hovered={hover} onHover={setHover} onSelect={select} onVisibility={toggleVisibility} visibilityDisabled={!!busy}
                    mcpLocks={doc.mcpLocks} onEyeIntent={eyes.warm} onEyeLeave={eyes.cancelWarm} onToggle={id => setOpen(prev => { const v = new Set(prev); if (!v.delete(id)) v.add(id); return v; })} />
            </aside>

            <main className="pu-main">
                <div className="pu-toolbar">
                    <div className="ed-segment">
                        <button aria-pressed={!before && !(batch && imageTarget && sheetView)} onClick={() => { setBefore(false); setSheetView(false); }}>{tUi('当前方案')}</button>
                        <button aria-pressed={before && !(batch && imageTarget && sheetView)} onClick={() => { setBefore(true); setSheetView(false); }}>{tUi('原稿风格参考')}</button>
                        {batch && imageTarget && <button aria-pressed={sheetView} onClick={() => setSheetView(true)}>{tUi('待生成清单')} · {sheet.rows.length}</button>}
                    </div>
                </div>
                {batch && imageTarget && sheetView ? <div className="pw-sheet">
                    {sheet.rows.length ? <table><thead><tr><th>{tUi('方案名称')}</th><th>{tUi('所属角色')}</th><th>{tUi('样式描述')}</th></tr></thead>
                        <tbody>{sheet.rows.map((r, i) => <tr key={i}><td>{r.label}</td><td>{r.role || '—'}</td><td>{r.description}</td></tr>)}</tbody></table>
                        : <p className="pu-hint">{sheet.error || tUi('待生成清单为空。')}</p>}</div> :
                <PsdUiStage key={doc.id} canvas={doc.plan.canvas} index={before ? originalIndex : index} assets={{ preview: preview!, sprite: () => '' }} sprites={null} view="design"
                    layers={{ image: false, text: false, group: false, button: false, hidden: false }} selected={selected} hovered={hover} compareOverlay={compareOverlay} onSelect={select} onHover={setHover} />}
            </main>

            <aside className="ed-sidebar pw-sidebar">
                {/* 顶部 Tab 切换：图层编辑 / AI 助手 */}
                <div className="pw-sidebar-top">
                    <div className="pw-seg" role="tablist" aria-label={tUi('面板切换')}>
                        <button type="button" role="tab" aria-selected={sidebarTab === 'edit'} onClick={() => setSidebarTab('edit')}>
                            <Sliders size={12} />{tUi('图层编辑')}
                        </button>
                        <button type="button" role="tab" aria-selected={sidebarTab === 'chat'} onClick={() => setSidebarTab('chat')}>
                            <MessageSquare size={12} />{tUi('AI 助手')}
                            {chatMessages.length > 0 && <em className="pw-seg-count">{chatMessages.length}</em>}
                        </button>
                    </div>
                </div>

                {sidebarTab === 'edit' ? (
                    <div className="ed-settings pw-settings">
                        {/* 1. 紧凑图层头 + MCP 锁定图标 */}
                        <section className="pw-section">
                            <div className="pw-layer-head">
                                <div className="pw-layer-meta">
                                    <h2 title={layer?.name}>{layer?.name || tUi('选择目标图层')}</h2>
                                    <span className="pw-layer-sub">
                                        {!layer
                                            ? tUi('在画布上点选，或从左侧图层树选择')
                                            : !layer.editable
                                                ? tUi('此图层仅可浏览，请选择图片、文字或组件组')
                                                : `ID ${layer.src} · ${layer.type === 'text' ? tUi('文字') : tUi('图片')}${layer.bbox ? ` · ${Math.round(layer.bbox[2] - layer.bbox[0])}×${Math.round(layer.bbox[3] - layer.bbox[1])}` : ''}`}
                                    </span>
                                </div>
                                {layer && (
                                    <div className="pw-layer-head-actions">
                                        <button
                                            type="button"
                                            className="pw-icon-toggle"
                                            disabled={disabled}
                                            title={tUi('在 Photoshop 中打开并定位此图层')}
                                            aria-label={tUi('在 Photoshop 中定位图层')}
                                            onClick={() => revealInPhotoshop(layer.src, variants?.selectedId ?? layer.src)}
                                        >
                                            <ExternalLink size={13} />
                                        </button>
                                        <button
                                            type="button"
                                            className={'pw-icon-toggle' + (lock ? ' is-locked' : '')}
                                            disabled={disabled}
                                            aria-pressed={lock === 'direct'}
                                            title={tUi(lock === 'direct' ? '解除本层 MCP 锁定' : lock === 'parent' ? '上级组已锁定，MCP 只读' : lock === 'child' ? '组内存在锁定图层' : '锁定本层的 MCP 编辑')}
                                            onClick={toggleMcpLock}
                                        >
                                            {lock ? <LockKeyhole size={14} /> : <LockKeyholeOpen size={14} />}
                                        </button>
                                    </div>
                                )}
                            </div>

                            {/* 仅在已有历史方案时显示方案切换，减少视觉噪音 */}
                            {layer?.editable && variants && variants.variants.length > 0 && (
                                <div className="pw-variant-row">
                                    <RoundedSelect key={layer.src} isDark={isDark} disabled={disabled} aria-label={tUi('当前图层方案')} value={variants.selectedId ?? layer.src} onValueChange={id => mutate('select', Number(id))}>
                                        <option value={layer.src}>{tUi('原始图层')} · {layer.name}</option>
                                        {variants.variants.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
                                    </RoundedSelect>
                                    {variants.selectedId !== layer.src && (
                                        <button type="button" className="pw-ghost-btn" disabled={disabled} title={tUi('恢复原图层')} onClick={() => mutate('select', layer.src)}>
                                            <RotateCcw size={13} />
                                        </button>
                                    )}
                                </div>
                            )}
                        </section>

                        {/* 2. 单图层内容修改主区 */}
                        {layer?.editable && (
                            <section className="pw-section">
                                {imageTarget && (
                                    <div className="pw-mode-bar">
                                        <div className="ed-segment pw-mode-seg">
                                            <button type="button" disabled={disabled} aria-pressed={!batch} onClick={() => setBatch(false)}>{tUi('单图修改')}</button>
                                            <button type="button" disabled={disabled} aria-pressed={batch} onClick={() => setBatch(true)}>{tUi('批量方案')}</button>
                                        </div>
                                        {!batch && (
                                            <button type="button" className="pw-ghost-btn" disabled={disabled} onClick={() => imageFile.current?.click()} title={tUi('直接用本地图片替换当前图层')}>
                                                <Upload size={12} />{tUi('本地替换')}
                                            </button>
                                        )}
                                    </div>
                                )}

                                {imageTarget && batch ? (
                                    <label>{tUi('名称、所属角色、样式描述')}
                                        <textarea disabled={disabled} value={table} onChange={e => setTable(e.target.value)} rows={8} placeholder={tUi('每行一个方案（Tab 分隔名称与描述），或直接通过 MCP 批量生成。')} />
                                    </label>
                                ) : (
                                    <>
                                        <div className="pw-sec-head">
                                            <strong>{tUi(layer.type === 'text' ? '替换文字' : '修改描述')}</strong>
                                            {imageTarget && (
                                                <div className="pw-sec-actions">
                                                    <button
                                                        type="button"
                                                        className="pw-ghost-btn is-accent"
                                                        disabled={disabled || rewriting || chatStreaming || !chatConfig}
                                                        title={chatConfig ? tUi('让 AI 结合原稿、当前图层与参考图自动撰写提示词') : tUi('请先在 AI 助手配置看图模型')}
                                                        onClick={() => void runAiRewritePrompt()}
                                                    >
                                                        {rewriting ? <Loader2 size={11} className="ed-spin" /> : <WandSparkles size={11} />}
                                                        {rewriting ? tUi('帮写中') : tUi('AI 帮写')}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="pw-ghost-btn"
                                                        disabled={disabled}
                                                        onClick={() => setSidebarTab('chat')}
                                                    >
                                                        {tUi('对话微调')}
                                                    </button>
                                                </div>
                                            )}
                                        </div>

                                        <textarea
                                            className="pw-prompt-area"
                                            aria-label={tUi(layer.type === 'text' ? '替换文字' : '修改描述')}
                                            disabled={disabled || rewriting}
                                            rows={4}
                                            placeholder={imageTarget
                                                ? tUi('描述你想把该图层改成什么内容（支持粘贴参考图，或点右上角 AI 帮写）…')
                                                : tUi('输入新的图层文字内容…')}
                                            value={prompt}
                                            onChange={e => setPrompt(e.target.value)}
                                            onPaste={e => {
                                                if (!imageTarget) return;
                                                const files = Array.from(e.clipboardData?.files || []).filter(f => f.type.startsWith('image/'));
                                                if (files.length) {
                                                    e.preventDefault();
                                                    void addRefFiles(files);
                                                }
                                            }}
                                            onKeyDown={e => {
                                                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.nativeEvent.isComposing && canGenerate && !disabled) {
                                                    e.preventDefault();
                                                    mutate(layer.type === 'text' ? 'text' : 'generate');
                                                }
                                            }}
                                        />

                                        {/* 参考图上传区（同时供给 AI 帮写 & 生图模型） */}
                                        {imageTarget && (
                                            <div className="pw-ref-block">
                                                <div className="pw-ref-strip">
                                                    {refImages.map((ref, idx) => (
                                                        <div
                                                            key={ref.id}
                                                            className="pw-ref-thumb"
                                                            title={tUi(`点击在描述中插入 @${idx + 1}（${ref.name}）`)}
                                                            onClick={() => insertRefTag(idx + 1)}
                                                        >
                                                            <img src={ref.dataUrl} alt={ref.name} draggable={false} />
                                                            <em>@{idx + 1}</em>
                                                            <button
                                                                type="button"
                                                                aria-label={tUi('移除参考图')}
                                                                onClick={e => { e.stopPropagation(); removeRefAt(idx); }}
                                                            >
                                                                <X size={10} />
                                                            </button>
                                                        </div>
                                                    ))}
                                                    {refImages.length < MAX_REF_IMAGES && (
                                                        <button
                                                            type="button"
                                                            className="pw-ref-add"
                                                            disabled={disabled}
                                                            onClick={() => refFileInput.current?.click()}
                                                        >
                                                            <Plus size={12} />
                                                            {tUi(refImages.length ? '继续添加' : '上传参考图')}
                                                        </button>
                                                    )}
                                                </div>
                                                <label className="pw-check-row">
                                                    <input type="checkbox" checked={useStyleRef} onChange={e => setUseStyleRef(e.target.checked)} />
                                                    <span>{tUi('附带原稿全图作为风格与配色参考')}</span>
                                                </label>
                                            </div>
                                        )}

                                        {/* 可选方案名折叠，不打扰常规单图层修改 */}
                                        <details className="pw-disclosure">
                                            <summary>
                                                <ChevronRight size={12} className="pw-chevron" />
                                                <span>{tUi('方案命名（可选）')}</span>
                                                <small>{label.trim() || tUi('自动命名')}</small>
                                            </summary>
                                            <div className="pw-disclosure-body">
                                                <input disabled={disabled} value={label} maxLength={160} placeholder={layer.name} onChange={e => setLabel(e.target.value)} />
                                            </div>
                                        </details>
                                    </>
                                )}
                            </section>
                        )}

                        {/* 3. 已生成/修改的图层列表（带透明对比滑块 + 点击跳转 PS 定位查看） */}
                        {modifiedLayers.length > 0 && (
                            <section className="pw-section">
                                <div className="pw-sec-head">
                                    <strong>{tUi('已生成图层')} ({modifiedLayers.length})</strong>
                                </div>
                                <div className="pw-mod-list">
                                    {modifiedLayers.map(item => {
                                        const opacity = layerOpacities[item.layerSrc] ?? 1;
                                        const isSelectedRow = selected === item.treeId;
                                        const targetNode = originalIndex.items.get(item.treeId)?.node as WorkLayer | undefined;
                                        return (
                                            <div key={item.treeId} className={'pw-mod-item' + (isSelectedRow ? ' is-active' : '')}>
                                                <div className="pw-mod-top">
                                                    <button
                                                        type="button"
                                                        disabled={disabled}
                                                        title={tUi(item.visible ? '隐藏图层' : '显示图层')}
                                                        aria-label={tUi(item.visible ? '隐藏图层' : '显示图层')}
                                                        onClick={() => toggleVisibility(item.treeId, !item.visible)}
                                                    >
                                                        {item.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                                                    </button>
                                                    <span
                                                        className="pw-mod-name"
                                                        title={`${item.activeLabel} (${item.layerName})`}
                                                        onClick={() => {
                                                            select(item.treeId);
                                                            setActiveCompareLayerSrc(item.layerSrc);
                                                        }}
                                                    >
                                                        {item.activeLabel}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        disabled={disabled}
                                                        title={tUi('在 Photoshop 中打开并定位此图层')}
                                                        aria-label={tUi('在 Photoshop 中定位')}
                                                        onClick={() => revealInPhotoshop(item.layerSrc, item.selectedId)}
                                                    >
                                                        <ExternalLink size={12} />
                                                    </button>
                                                    {!item.isOriginal && targetNode && (
                                                        <button
                                                            type="button"
                                                            disabled={disabled}
                                                            title={tUi('恢复原图层')}
                                                            aria-label={tUi('恢复原图层')}
                                                            onClick={() => mutate('select', item.layerSrc, undefined, targetNode)}
                                                        >
                                                            <RotateCcw size={12} />
                                                        </button>
                                                    )}
                                                </div>
                                                <div className="pw-mod-slider">
                                                    <em>{tUi('透明')}</em>
                                                    <input
                                                        type="range"
                                                        min={0}
                                                        max={100}
                                                        value={Math.round(opacity * 100)}
                                                        onChange={e => {
                                                            const next = Number(e.target.value) / 100;
                                                            setBefore(false);
                                                            setActiveCompareLayerSrc(item.layerSrc);
                                                            setLayerOpacities(prev => ({ ...prev, [item.layerSrc]: next }));
                                                        }}
                                                    />
                                                    <span>{Math.round(opacity * 100)}%</span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </section>
                        )}
                    </div>
                ) : (
                    /* AI 看图助手 Tab（类似地图延展重绘的 AI 对话） */
                    <div className="pw-chat-pane">
                        <div className="pw-chat-model-row">
                            {chatConfig ? (
                                <ChatModelDropdown
                                    scopeId="psd-workbench-chat"
                                    dropdownType="psd-workbench-chat-model"
                                    value={chatConfig.id}
                                    models={chatModels}
                                    isDark={isDark}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    onSelect={id => setChatModelId(id)}
                                    logoKind="chat"
                                    showChannelBar
                                    channelKind="chat"
                                    disabled={chatStreaming}
                                />
                            ) : (
                                <p className="pu-hint">{tUi('请先在设置中配置看图对话模型')}</p>
                            )}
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
                                    buttonVariant="bare"
                                    persistModelSettings={false}
                                    disabled={chatStreaming}
                                />
                            )}
                        </div>

                        <div className="pw-chip-strip">
                            <button
                                type="button"
                                disabled={!doc || !chatConfig || chatStreaming}
                                onClick={() => void sendAiChat('请分析原稿的整体画风、配色、光源和材质特点，方便我后续统一修改图层。')}
                            >
                                {tUi('分析原稿画风')}
                            </button>
                            <button
                                type="button"
                                disabled={!doc || !layer || !chatConfig || chatStreaming}
                                onClick={() => void sendAiChat(
                                    refImages.length
                                        ? `请结合我上传的 ${refImages.length} 张参考图和原稿画风，为图层「${layer?.name}」写一条高质量的替换生图提示词。`
                                        : `请观察图层「${layer?.name}」和原稿画风，帮我写一条可直接用于替换该图层的创意生图提示词。`
                                )}
                            >
                                {tUi(refImages.length ? '按参考图写词' : '帮写当前图层')}
                            </button>
                            {prompt.trim() && (
                                <button
                                    type="button"
                                    disabled={!doc || !chatConfig || chatStreaming}
                                    onClick={() => void sendAiChat(`请帮我润色优化当前修改描述，让生成效果更贴合原稿风格：${prompt.trim()}`)}
                                >
                                    {tUi('优化当前描述')}
                                </button>
                            )}
                            {chatMessages.length > 0 && (
                                <button type="button" disabled={chatStreaming} onClick={() => setChatMessages([])}>
                                    {tUi('清空')}
                                </button>
                            )}
                        </div>

                        <div className="pw-chat-messages" ref={chatScrollRef}>
                            {chatMessages.length === 0 ? (
                                <p className="pw-chat-empty">
                                    {tUi('发消息时会自动附带原稿、当前选中图层及你上传的参考图，AI 写出的提示词可一键填入「修改描述」。')}
                                </p>
                            ) : (
                                chatMessages.map(msg => (
                                    <div key={msg.id} className={`pw-chat-msg is-${msg.role}`}>
                                        <div className="pw-chat-text">{msg.content}</div>
                                        {msg.role === 'assistant' && msg.suggestedPrompt && (
                                            <button
                                                type="button"
                                                className="pw-apply-btn"
                                                onClick={() => applySuggestedPrompt(msg.suggestedPrompt!)}
                                            >
                                                <Check size={12} />
                                                {tUi('填入修改描述')}
                                            </button>
                                        )}
                                    </div>
                                ))
                            )}
                        </div>

                        <div className="pw-chat-composer">
                            <textarea
                                rows={2}
                                placeholder={tUi('告诉 AI 你想怎么修改当前图层，或让它参考上传的图片写提示词…')}
                                value={chatInput}
                                disabled={chatStreaming}
                                onChange={e => setChatInput(e.target.value)}
                                onPaste={e => {
                                    const files = Array.from(e.clipboardData?.files || []).filter(f => f.type.startsWith('image/'));
                                    if (files.length) {
                                        e.preventDefault();
                                        void addRefFiles(files);
                                    }
                                }}
                                onKeyDown={e => {
                                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                                        e.preventDefault();
                                        void sendAiChat();
                                    }
                                }}
                            />
                            <div className="pw-chat-input-bar">
                                <button
                                    type="button"
                                    className={`pw-attach-pill${attachPsdContext ? ' is-on' : ''}`}
                                    title={tUi('发消息时附带原稿全图与当前图层切片')}
                                    onClick={() => setAttachPsdContext(v => !v)}
                                >
                                    <ImageIcon size={12} />
                                    {tUi('附带原稿图层')}
                                </button>
                                <button
                                    type="button"
                                    className={`pw-attach-pill${refImages.length ? ' is-on' : ''}`}
                                    title={tUi('上传参考图供 AI 看图写词')}
                                    onClick={() => refFileInput.current?.click()}
                                >
                                    <Plus size={12} />
                                    {tUi('参考图')}{refImages.length > 0 ? ` (${refImages.length})` : ''}
                                </button>
                                <span className="pw-bar-spacer" />
                                {chatStreaming ? (
                                    <button type="button" className="pw-send-btn" onClick={() => chatAbortRef.current?.abort()} title={tUi('停止')}>
                                        <Square size={12} />
                                    </button>
                                ) : (
                                    <button type="button" className="pw-send-btn" disabled={!chatInput.trim() || !chatConfig} onClick={() => void sendAiChat()} title={tUi('发送')}>
                                        <Send size={12} />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {/* 底部固定操作区：单行模型控制栏 + 柔和主按钮（与地图延展重绘一致） */}
                <footer className="pw-footer">
                    {(!layer || imageTarget) && (
                        <div className="pw-footer-bar">
                            {imageConfig ? (
                                <ChatModelDropdown
                                    scopeId="psd-workbench-image"
                                    dropdownType="psd-workbench-image-model"
                                    value={imageConfig.id}
                                    models={models}
                                    isDark={isDark}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    onSelect={id => { restoredPrefs.current = false; setPrefs(prev => ({ ...prev, modelId: id })); }}
                                    className="pw-footer-model"
                                    logoKind="image"
                                    showChannelBar
                                    channelKind="gen"
                                    menuPlacement="above"
                                    disabled={disabled}
                                />
                            ) : (
                                <span className="pu-hint">{tUi('请先配置图像模型')}</span>
                            )}
                            {imageConfig && (
                                <PlatformGroupPicker
                                    modelId={imageConfig.id}
                                    modelConfigId={imageConfig.id}
                                    modelName={imageConfig.modelName}
                                    uiResolution={activeResolution}
                                    platformGroup={imageKeyValue}
                                    onGroupChange={val => { restoredPrefs.current = false; setPrefs(prev => ({ ...prev, platformGroup: val === PLATFORM_GROUP_AUTO ? undefined : val })); }}
                                    isDark={isDark}
                                    compact
                                    plainTextButtonLabel
                                    buttonVariant="bare"
                                    persistModelSettings={false}
                                    className="pw-footer-key"
                                    disabled={disabled}
                                />
                            )}
                            {imageConfig && (
                                <NodeParamDropdown
                                    scopeId="psd-workbench-res"
                                    dropdownType="psd-workbench-resolution"
                                    ariaLabel={tUi('输出清晰度')}
                                    value={activeResolution}
                                    options={resolutions.map(r => ({ value: r, label: r }))}
                                    onSelect={val => { restoredPrefs.current = false; setPrefs(prev => ({ ...prev, resolution: val })); }}
                                    isDark={isDark}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    disabled={disabled}
                                    className="pw-footer-res"
                                    menuPlacement="above"
                                    menuAlign="end"
                                    trackAnchorAnimation={false}
                                />
                            )}
                        </div>
                    )}
                    {genProgress !== null ? (
                        <div className="pw-progress-wrap">
                            <ToolGenerationProgress label={tUi(busy || '正在生成替换图层…')} progress={genProgress} />
                            {busy && batch && !busy.startsWith('正在写入') && (
                                <button type="button" className="pw-stop-btn" onClick={() => { stop.current = true; }}>{tUi('暂停派发新方案')}</button>
                            )}
                        </div>
                    ) : (
                        <button
                            type="button"
                            className="pw-primary-btn"
                            disabled={disabled || !canGenerate}
                            onClick={() => layer?.editable && mutate(layer.type === 'text' ? 'text' : 'generate')}
                        >
                            {busy ? <Loader2 size={14} className="ed-spin" /> : <Sparkles size={14} />}
                            <span>
                                {!layer
                                    ? tUi('请先选择目标图层')
                                    : !layer.editable
                                        ? tUi('此图层不可直接编辑')
                                        : layer.type === 'text'
                                            ? tUi('保存文字方案')
                                            : batch
                                                ? tUi('批量生成方案')
                                                : !prompt.trim()
                                                    ? tUi('请输入修改描述')
                                                    : tUi('生成替换图层')}
                            </span>
                        </button>
                    )}
                    {genProgress === null && (busy || eyes.rendering || notice) && (
                        <p className="pw-footer-notice" role="status">{busy || (eyes.rendering ? tUi('正在更新预览…') : notice)}</p>
                    )}
                </footer>
            </aside>
        </div>}

        <input hidden ref={imageFile} type="file" accept="image/*" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) mutate('image', undefined, file); }} />
        <input hidden ref={refFileInput} type="file" multiple accept="image/png,image/jpeg,image/webp,image/bmp" onChange={e => { const files = Array.from(e.target.files || []); e.target.value = ''; if (files.length) void addRefFiles(files); }} />
    </section>, host);
}

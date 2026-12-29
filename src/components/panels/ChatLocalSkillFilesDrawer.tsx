import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ExternalLink, FileText, Folder, FolderPlus, Music2, X } from 'lucide-react';
import {
    globLocalSkillFiles,
    isAbsoluteLocalPath,
    isLocalSkillImageFile,
    isLocalSkillVideoFile,
    listLocalSkillDir,
    localSkillChildFolderRel,
    LOCAL_SKILL_OUTPUT_DIR,
    mkdirLocalSkillPath,
    sameLocalSkillAbsPath,
} from '../../utils/localSkillWorkspace';
import { collectLocalSkillMentionContextPaths } from '../../utils/localSkillChatLinks';
import { LOCAL_SKILL_IMAGE_DRAG_TYPE } from '../../utils/localSkillCanvasDrop';
import { LOCAL_SKILL_CANVAS_LIST_GLOB, isLocalSkillAudioFile } from '../../utils/localSkillAssetKinds';
import { subscribeLocalSkillFileWrite } from '../../utils/localSkillFileEvents';
import {
    loadLocalSkillPreview,
    releaseLocalSkillPreview,
    type LocalSkillLoadedPreview,
} from '../../utils/localSkillPreview';
import { copyMarkdownCodeBlockFromEvent, copyTextToClipboard } from '../../utils/copyTextToClipboard';
import { LocalSkillDocumentView } from './LocalSkillDocumentView';
import { StudioDocumentPreview } from '../../app/studioShell/StudioDocumentPreview';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export type LocalSkillPreviewRequest = {
    relPath: string;
    copy?: boolean;
    token: number;
    producedText?: string;
};

type PreviewTab = {
    relPath: string;
};

type LoadedPreview = LocalSkillLoadedPreview;

export function ChatLocalSkillFilesDrawer({
    rootPath,
    isDark = false,
    rightOffset,
    sessionRelPaths,
    request,
    renderMarkdown,
    onClose,
    onRevealInExplorer,
    onAddToCanvas,
    onSendImageToCanvas,
    onSendLocalSkillImageToCanvas,
    inline = false,
    coding = false,
    focusMode = false,
    headerExtra,
}: {
    rootPath: string;
    isDark?: boolean;
    rightOffset: number;
    inline?: boolean;
    coding?: boolean;
    /** Hide redundant pathbar/folder-create controls when used as a full-workspace focus reader. */
    focusMode?: boolean;
    headerExtra?: React.ReactNode;
    sessionRelPaths?: string[];
    request?: LocalSkillPreviewRequest | null;
    renderMarkdown: (content: string) => string;
    onClose: () => void;
    onRevealInExplorer?: (absOrRel: string) => void;
    onAddToCanvas?: (file: { name: string; markdown: string }) => void;
    onSendImageToCanvas?: (imageUrls: string[]) => void | Promise<void>;
    onSendLocalSkillImageToCanvas?: (payload: { rootPath: string; relPath: string }) => void | Promise<void>;
}) {
    useUiLanguage();
    const [tabs, setTabs] = useState<PreviewTab[]>([]);
    const [activeRelPath, setActiveRelPath] = useState<string | null>(null);
    const [listPaths, setListPaths] = useState<string[]>([]);
    const [folderRels, setFolderRels] = useState<Set<string>>(() => new Set());
    const [loaded, setLoaded] = useState<LoadedPreview | null>(null);
    const documentFile = useMemo(() => ({ name: loaded?.relPath.split(/[\\/]/).pop() || '' }), [loaded?.relPath]);
    const sessionPathsKey = JSON.stringify(sessionRelPaths || []);
    const [copied, setCopied] = useState(false);
    const [sending, setSending] = useState(false);
    const [imageRetry, setImageRetry] = useState(0);
    const [previewEpoch, setPreviewEpoch] = useState(0);
    const [listEpoch, setListEpoch] = useState(0);
    const [creatingFolder, setCreatingFolder] = useState(false);
    const [folderName, setFolderName] = useState('');
    const [folderError, setFolderError] = useState('');
    const loadedRef = useRef<LoadedPreview | null>(null);
    loadedRef.current = loaded;
    const tabsRef = useRef<HTMLDivElement>(null);

    useEffect(() => () => releaseLocalSkillPreview(loadedRef.current), []);

    const chatGap = 10;
    const drawerWidth =
        typeof window === 'undefined'
            ? 360
            : Math.min(activeRelPath ? 520 : 400, Math.max(280, window.innerWidth - rightOffset - chatGap - 16));

    useEffect(() => {
        let cancelled = false;
        void (async () => {
            try {
                const [docs, agents, top] = await Promise.all([
                    coding ? Promise.resolve([]) : globLocalSkillFiles(rootPath, LOCAL_SKILL_CANVAS_LIST_GLOB),
                    coding ? Promise.resolve([]) : globLocalSkillFiles(rootPath, 'agents/**'),
                    listLocalSkillDir(rootPath, '.', 'workspace', { coding: true }),
                ]);
                const folders = top.filter((entry) => entry.kind === 'dir').map((entry) => entry.relPath);
                if (cancelled) return;
                setFolderRels(new Set(folders));
                const merged: string[] = [];
                for (const path of [
                    ...folders,
                    ...(coding ? top.filter(entry => entry.kind === 'file').map(entry => entry.relPath) : []),
                    ...(sessionRelPaths || []),
                    ...docs,
                    ...agents,
                ]) {
                    const rel = path.replace(/\\/g, '/');
                    if (!rel || merged.includes(rel)) continue;
                    merged.push(rel);
                }
                setListPaths(merged);
            } catch {
                if (!cancelled) setListPaths(sessionRelPaths || []);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [rootPath, sessionPathsKey, coding, listEpoch]);

    const openFile = useCallback((relPath: string) => {
        const normalized = relPath.replace(/\\/g, '/');
        const rel = isAbsoluteLocalPath(normalized) ? normalized : normalized.replace(/^\/+/, '');
        if (!rel) return;
        setTabs((prev) => (prev.some((tab) => tab.relPath === rel) ? prev : [...prev, { relPath: rel }]));
        setActiveRelPath(rel);
    }, []);

    useEffect(() => {
        if (!request?.relPath) return;
        openFile(request.relPath);
    }, [request?.token, request?.relPath, openFile]);

    useEffect(() => {
        setImageRetry(0);
        setPreviewEpoch(0);
    }, [activeRelPath, rootPath]);

    useEffect(() => {
        return subscribeLocalSkillFileWrite((event) => {
            if (!sameLocalSkillAbsPath(event.rootPath, rootPath)) return;
            setListEpoch(n => n + 1);
            if (!activeRelPath) return;
            const active = activeRelPath.replace(/\\/g, '/');
            const written = event.relPath.replace(/\\/g, '/');
            if (active.toLowerCase() === written.toLowerCase() || written.toLowerCase().startsWith(`${active.toLowerCase()}/`) || sameLocalSkillAbsPath(event.absPath, activeRelPath)) {
                setPreviewEpoch((n) => n + 1);
            }
        });
    }, [rootPath, activeRelPath]);

    useEffect(() => {
        if (!activeRelPath) {
            setLoaded((prev) => {
                releaseLocalSkillPreview(prev);
                return null;
            });
            return;
        }
        let cancelled = false;
        let next: LoadedPreview | null = null;
        void (async () => {
            try {
                const seeOutputs = coding || activeRelPath.replace(/\\/g, '/').split('/').includes(LOCAL_SKILL_OUTPUT_DIR);
                const requested = request?.relPath.replace(/\\/g, '/').replace(/^\/+/, '');
                next = await loadLocalSkillPreview({
                    rootPath,
                    relPath: activeRelPath,
                    renderMarkdown,
                    imageRetry,
                    sessionRelPaths,
                    coding: seeOutputs,
                    fallbackText: requested === activeRelPath.replace(/\\/g, '/').replace(/^\/+/, '') ? request?.producedText : undefined,
                });
                if (cancelled) {
                    releaseLocalSkillPreview(next);
                    return;
                }
                setLoaded((prev) => {
                    releaseLocalSkillPreview(prev);
                    return next;
                });
            } catch (error) {
                if (!cancelled) {
                    releaseLocalSkillPreview(next);
                    setLoaded({
                        kind: 'error',
                        relPath: activeRelPath,
                        message: error instanceof Error ? error.message : String(error),
                    });
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [activeRelPath, rootPath, renderMarkdown, imageRetry, previewEpoch, sessionPathsKey, coding, request?.producedText, request?.relPath]);

    useEffect(() => {
        if (!request?.copy || !loaded || loaded.kind !== 'text' || loaded.relPath !== request.relPath) return;
        void copyTextToClipboard(loaded.raw)
            .then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
            })
            .catch(() => undefined);
    }, [request?.copy, request?.relPath, request?.token, loaded]);

    const copyActive = useCallback(async () => {
        if (loaded?.kind !== 'text') return;
        try {
            await copyTextToClipboard(loaded.raw);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
        } catch {
            /* clipboard unavailable */
        }
    }, [loaded]);

    const sendActiveToCanvas = useCallback(async () => {
        if (sending) return;
        if (loaded?.kind === 'text' && onAddToCanvas) {
            onAddToCanvas({ name: loaded.relPath.split('/').pop() || loaded.relPath, markdown: loaded.raw });
            return;
        }
        if (loaded?.kind === 'image' || loaded?.kind === 'video' || loaded?.kind === 'audio') {
            setSending(true);
            try {
                if (onSendLocalSkillImageToCanvas) {
                    await onSendLocalSkillImageToCanvas({ rootPath, relPath: loaded.relPath });
                } else if (onSendImageToCanvas && loaded.kind === 'image' && loaded.src) {
                    await onSendImageToCanvas([loaded.src]);
                }
            } finally {
                setSending(false);
            }
        }
    }, [loaded, onAddToCanvas, onSendImageToCanvas, onSendLocalSkillImageToCanvas, rootPath, sending]);

    const closeTab = useCallback((relPath: string) => {
        setTabs((prev) => {
            const next = prev.filter((tab) => tab.relPath !== relPath);
            setActiveRelPath((current) => {
                if (current !== relPath) return current;
                return next[next.length - 1]?.relPath ?? null;
            });
            return next;
        });
    }, []);

    useEffect(() => {
        const el = tabsRef.current;
        if (!el) return;
        const onWheel = (event: WheelEvent) => {
            if (el.scrollWidth <= el.clientWidth + 1) return;
            const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
            if (!delta) return;
            event.preventDefault();
            el.scrollLeft += delta;
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [tabs.length]);

    const files = useMemo(() => {
        const extra = tabs.map((tab) => tab.relPath);
        const merged: string[] = [];
        for (const path of [...extra, ...listPaths]) {
            if (!merged.includes(path)) merged.push(path);
        }
        return merged;
    }, [listPaths, tabs]);

    const rootName = rootPath.replace(/\\/g, '/').split('/').filter(Boolean).pop() || 'Skill';
    const activeName = activeRelPath?.split('/').pop() || activeRelPath || '';
    const breadcrumbParts = (activeRelPath || '').split('/').filter(Boolean);
    const canSendToCanvas =
        (loaded?.kind === 'text' && !!onAddToCanvas) ||
        (loaded?.kind === 'audio' && !!onSendLocalSkillImageToCanvas) ||
        ((loaded?.kind === 'image' || loaded?.kind === 'video') &&
            (!!onSendLocalSkillImageToCanvas || (loaded.kind === 'image' && !!onSendImageToCanvas && !!loaded.src)));
    const iconBtn = `grid h-8 w-8 place-items-center rounded-lg transition-colors ${
        isDark ? 'text-zinc-400 hover:bg-white/8 hover:text-white' : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
    }`;
    const footerBtn = `h-8 min-w-0 rounded-full px-2 text-[10.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${
        isDark ? 'bg-white/10 text-zinc-100 hover:bg-white/16' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
    }`;
    const hairline = isDark ? 'border-white/10' : 'border-zinc-200';
    const titleCls = isDark ? 'text-zinc-100' : 'text-zinc-800';
    const mutedCls = isDark ? 'text-zinc-500' : 'text-zinc-400';
    const bodyCls = isDark ? 'text-zinc-300' : 'text-zinc-700';
    const rowHover = isDark ? 'hover:bg-white/7' : 'hover:bg-zinc-100';
    const newFolderParent = !activeRelPath
        ? ''
        : folderRels.has(activeRelPath) || loaded?.kind === 'dir'
            ? activeRelPath
            : activeRelPath.includes('/')
                ? activeRelPath.slice(0, activeRelPath.lastIndexOf('/'))
                : '';
    const submitNewFolder = (event: React.FormEvent) => {
        event.preventDefault();
        void (async () => {
            try {
                const rel = localSkillChildFolderRel(newFolderParent, folderName);
                await mkdirLocalSkillPath(rootPath, rel);
                setCreatingFolder(false);
                setFolderName('');
                setFolderError('');
                openFile(rel);
            } catch (error) {
                setFolderError(error instanceof Error ? error.message : String(error));
            }
        })();
    };
    const newFolderButton = (
        <button type="button" className={iconBtn} title={tUi("新建文件夹")} aria-label={tUi("新建文件夹")} onClick={() => { setFolderError(''); setFolderName(''); setCreatingFolder(true); }}>
            <FolderPlus size={14} />
        </button>
    );
    const folderForm = creatingFolder ? (
        <form className={`shrink-0 border-b px-3 py-2 ${hairline}`} onSubmit={submitNewFolder}>
            <div className="flex items-center gap-1.5">
                <input
                    autoFocus
                    value={folderName}
                    onChange={(event) => setFolderName(event.target.value)}
                    placeholder={tUi("文件夹名称")}
                    aria-label={tUi("文件夹名称")}
                    className={`h-7 min-w-0 flex-1 rounded-md border px-2 text-[12px] outline-none ${isDark ? 'border-white/10 bg-white/5 text-zinc-100' : 'border-zinc-200 bg-white text-zinc-800'}`}
                />
                <button type="submit" className={`h-7 shrink-0 rounded-md px-2 text-[11px] ${isDark ? 'bg-white/10 text-zinc-100' : 'bg-zinc-100 text-zinc-700'}`}>{tUi("新建文件夹")}</button>
                <button type="button" className={`h-7 shrink-0 rounded-md px-2 text-[11px] ${mutedCls}`} onClick={() => setCreatingFolder(false)}>{tUi("取消")}</button>
            </div>
            {folderError ? <p className="mt-1 truncate text-[11px] text-red-400">{folderError}</p> : null}
        </form>
    ) : null;

    if (!inline && typeof document === 'undefined') return null;

    const node = (
        <aside
            className={`sketch-chat-memory-files-drawer sketch-chat-canvas-files-drawer ${isDark ? 'sketch-chat-memory-files-drawer-dark dark' : ''}${inline ? ' is-inline' : ''}${coding ? ' is-code-workspace' : ''}`}
            style={inline ? undefined : { right: rightOffset + chatGap, width: drawerWidth }}
            aria-label={tUi("本地 Skill 文件")}
        >
            {activeRelPath ? (
                <>
                    <div className={`flex h-12 shrink-0 items-center gap-2 border-b px-3 ${hairline}`}>
                        <button
                            type="button"
                            className={iconBtn}
                            onClick={() => setActiveRelPath(null)}
                            title={tUi("返回文件列表")}
                        >
                            <ChevronLeft size={14} />
                        </button>
                        {loaded?.kind === 'dir' ? (
                            <Folder size={14} className={mutedCls} />
                        ) : (
                            <FileText size={14} className={mutedCls} />
                        )}
                        <span className={`min-w-0 flex-1 truncate text-[12px] font-medium ${titleCls}`}>
                            {activeName}
                        </span>
                        {loaded?.kind === 'text' ? (
                            <button
                                type="button"
                                className={`text-[10.5px] transition-opacity hover:opacity-70 ${mutedCls}`}
                                onClick={() => void copyActive()}
                                title={tUi("复制全文")}
                            >
                                {copied ? tUi("已复制 ✓") : tUi("复制")}
                            </button>
                        ) : null}
                        {!coding || canSendToCanvas ? <button
                            type="button"
                            className={`text-[10.5px] font-medium transition-opacity hover:opacity-80 disabled:opacity-35 ${isDark ? 'text-zinc-200' : 'text-zinc-700'}`}
                            disabled={!canSendToCanvas || sending}
                            onClick={() => void sendActiveToCanvas()}
                            title={tUi("发送到画布")}
                        >
                            {sending ? tUi("发送中…") : tUi("发送到画布")}
                        </button> : null}
                        {onRevealInExplorer ? (
                            <button
                                type="button"
                                className={iconBtn}
                                title={tUi("在资源管理器中显示")}
                                onClick={() => onRevealInExplorer(activeRelPath)}
                            >
                                <ExternalLink size={13} />
                            </button>
                        ) : null}
                        {!focusMode && newFolderButton}
                        {headerExtra}
                        <button
                            type="button"
                            className={iconBtn}
                            onClick={onClose}
                            title={tUi("关闭文件")}
                        >
                            <X size={15} />
                        </button>
                    </div>
                    {folderForm}
                    {tabs.length > 1 ? (
                        <div
                            ref={tabsRef}
                            className={`sketch-chat-local-skill-tabs rh-scroll-minimal ${isDark ? 'is-dark' : ''}`}
                        >
                            {tabs.map((tab) => (
                                <button
                                    key={tab.relPath}
                                    type="button"
                                    className={`sketch-chat-local-skill-tab ${tab.relPath === activeRelPath ? 'is-active' : ''}`}
                                    onClick={() => setActiveRelPath(tab.relPath)}
                                    title={tab.relPath}
                                >
                                    {folderRels.has(tab.relPath) ? (
                                        <Folder size={12} className="shrink-0 opacity-70" />
                                    ) : (
                                        <FileText size={12} className="shrink-0 opacity-70" />
                                    )}
                                    <span className="truncate">{tab.relPath.split('/').pop()}</span>
                                    <span
                                        className="sketch-chat-local-skill-tab-close"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            closeTab(tab.relPath);
                                        }}
                                    >
                                        ×
                                    </span>
                                </button>
                            ))}
                        </div>
                    ) : null}
                    {!focusMode && <div className={`sketch-chat-local-skill-pathbar ${isDark ? 'is-dark' : ''}`}>
                        <button type="button" className="sketch-chat-local-skill-pathbar-seg" onClick={() => setActiveRelPath(null)}>
                            {rootName}
                        </button>
                        {breadcrumbParts.map((part, index) => {
                            const rel = breadcrumbParts.slice(0, index + 1).join('/');
                            const last = index === breadcrumbParts.length - 1;
                            return (
                                <span key={rel} className="inline-flex min-w-0 items-center gap-1">
                                    <span className="opacity-40">/</span>
                                    <button
                                        type="button"
                                        className={`sketch-chat-local-skill-pathbar-seg ${last ? 'is-current' : ''}`}
                                        onClick={() => openFile(rel)}
                                    >
                                        {part}
                                    </button>
                                </span>
                            );
                        })}
                        {onRevealInExplorer ? (
                            <button
                                type="button"
                                className="ml-auto grid h-6 w-6 shrink-0 place-items-center rounded-md opacity-70 hover:opacity-100"
                                title={tUi("在资源管理器中显示")}
                                onClick={() => onRevealInExplorer(activeRelPath)}
                            >
                                <Folder size={12} />
                            </button>
                        ) : null}
                    </div>}
                    {loaded?.kind === 'document' ? <StudioDocumentPreview file={documentFile} source={loaded.blob} onClose={() => setActiveRelPath(null)} /> : loaded?.kind === 'image' ? (
                        <div className="sketch-chat-local-skill-preview-stage">
                            <img
                                src={loaded.src}
                                alt={loaded.relPath}
                                draggable={!!onSendLocalSkillImageToCanvas || !!onSendImageToCanvas}
                                className="sketch-chat-local-skill-preview-image"
                                title={tUi("拖到画布，或点「发送到画布」")}
                                onError={() => {
                                    if (imageRetry < 2) setImageRetry((n) => n + 1);
                                }}
                                onDragStart={(event) => {
                                    event.dataTransfer.effectAllowed = 'copy';
                                    event.dataTransfer.setData(
                                        'application/json',
                                        JSON.stringify({
                                            type: LOCAL_SKILL_IMAGE_DRAG_TYPE,
                                            rootPath,
                                            relPath: loaded.relPath,
                                        }),
                                    );
                                    event.dataTransfer.setData('text/plain', loaded.relPath);
                                }}
                            />
                        </div>
                    ) : loaded?.kind === 'video' ? (
                        <div className="sketch-chat-local-skill-preview-stage">
                            <video
                                src={loaded.src}
                                controls
                                className="sketch-chat-local-skill-preview-image"
                                title={tUi("拖到画布，或点「发送到画布」")}
                                draggable={!!onSendLocalSkillImageToCanvas}
                                onDragStart={(event) => {
                                    event.dataTransfer.effectAllowed = 'copy';
                                    event.dataTransfer.setData(
                                        'application/json',
                                        JSON.stringify({
                                            type: LOCAL_SKILL_IMAGE_DRAG_TYPE,
                                            rootPath,
                                            relPath: loaded.relPath,
                                        }),
                                    );
                                    event.dataTransfer.setData('text/plain', loaded.relPath);
                                }}
                            />
                        </div>
                    ) : loaded?.kind === 'audio' ? (
                        <div className="sketch-chat-local-skill-preview-stage">
                            <div
                                className={`flex w-full max-w-[520px] flex-col items-center gap-4 rounded-2xl border px-6 py-8 ${isDark ? 'border-white/10 bg-white/[0.03]' : 'border-zinc-200 bg-zinc-50'}`}
                                title={onSendLocalSkillImageToCanvas ? tUi("拖到画布，或点「发送到画布」") : undefined}
                                draggable={!!onSendLocalSkillImageToCanvas}
                                onDragStart={(event) => {
                                    event.dataTransfer.effectAllowed = 'copy';
                                    event.dataTransfer.setData(
                                        'application/json',
                                        JSON.stringify({ type: LOCAL_SKILL_IMAGE_DRAG_TYPE, rootPath, relPath: loaded.relPath }),
                                    );
                                    event.dataTransfer.setData('text/plain', loaded.relPath);
                                }}
                            >
                                <Music2 size={36} className={mutedCls} aria-hidden />
                                <div className="min-w-0 text-center">
                                    <div className={`truncate text-[13px] font-medium ${bodyCls}`}>{loaded.relPath.split('/').pop()}</div>
                                    <div className={`mt-1 text-[11px] ${mutedCls}`}>
                                        {(loaded.relPath.split('.').pop() || '').toUpperCase()} · {loaded.bytes >= 1024 * 1024 ? `${(loaded.bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(loaded.bytes / 1024))} KB`}
                                    </div>
                                </div>
                                <audio key={loaded.src} src={loaded.src} controls preload="metadata" className="w-full" aria-label={loaded.relPath} />
                            </div>
                        </div>
                    ) : loaded?.kind === 'dir' ? (
                        <div className="min-h-0 flex-1 space-y-1 overflow-auto px-3 py-3 rh-scroll-minimal">
                            {loaded.entries.length === 0 ? (
                                <div className={`px-3 py-6 text-[12px] ${mutedCls}`}>{tUi("这个文件夹是空的")}</div>
                            ) : (
                                loaded.entries.map((entry) => (
                                    <button
                                        key={entry.relPath}
                                        type="button"
                                        className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors ${rowHover}`}
                                        onClick={() => openFile(entry.relPath)}
                                    >
                                        {entry.kind === 'dir' ? (
                                            <Folder size={15} className={mutedCls} />
                                        ) : isLocalSkillAudioFile(entry.relPath) ? (
                                            <Music2 size={15} className={mutedCls} />
                                        ) : (
                                            <FileText size={15} className={mutedCls} />
                                        )}
                                        <span className={`min-w-0 flex-1 truncate text-[12px] ${bodyCls}`}>
                                            {entry.name}
                                            {entry.kind === 'dir' ? '/' : ''}
                                        </span>
                                        <ChevronRight size={13} className={isDark ? 'text-zinc-600' : 'text-zinc-300'} />
                                    </button>
                                ))
                            )}
                        </div>
                    ) : loaded?.kind === 'error' || loaded?.kind === 'other' ? (
                        <div className={`min-h-0 flex-1 overflow-auto px-6 py-5 text-[12px] rh-scroll-minimal ${mutedCls}`}>
                            {loaded.message}
                        </div>
                    ) : coding && loaded?.kind === 'text' ? (
                        <LocalSkillDocumentView key={loaded.relPath} file={loaded} isDark={isDark} />
                    ) : (
                        <div
                            className={`chat-markdown prose prose-sm min-h-0 max-w-none flex-1 overflow-auto px-6 py-5 text-[12px] leading-6 rh-scroll-minimal dark:prose-invert ${bodyCls}`}
                            dangerouslySetInnerHTML={{ __html: loaded?.kind === 'text' ? loaded.html : '' }}
                            onPointerDown={(e) => {
                                if (e.button !== 0) return;
                                if (!(e.target as Element | null)?.closest?.('[data-chat-block-copy]')) return;
                                // pointerdown 拦截划选；preventDefault 会吞掉后续 click，故在此复制
                                e.preventDefault();
                                e.stopPropagation();
                                copyMarkdownCodeBlockFromEvent(e.target);
                            }}
                            onClick={(e) => {
                                if (!copyMarkdownCodeBlockFromEvent(e.target)) return;
                                e.preventDefault();
                                e.stopPropagation();
                            }}
                        />
                    )}
                    {!coding ? <div className={`grid shrink-0 grid-cols-3 gap-1.5 border-t px-3 py-2.5 ${hairline}`}>
                        <button
                            type="button"
                            disabled={loaded?.kind !== 'text'}
                            className={footerBtn}
                            onClick={() => void copyActive()}
                        >
                            {copied ? tUi("已复制") : tUi("复制全文")}
                        </button>
                        <button
                            type="button"
                            disabled={!canSendToCanvas || sending}
                            className={footerBtn}
                            onClick={() => void sendActiveToCanvas()}
                        >
                            {sending ? tUi("发送中…") : tUi("发送到画布")}
                        </button>
                        <button
                            type="button"
                            disabled={!onRevealInExplorer}
                            className={footerBtn}
                            onClick={() => onRevealInExplorer?.(activeRelPath)}
                        >
                            {tUi("资源管理器")}</button>
                    </div> : null}
                </>
            ) : (
                <>
                    <div className={`flex h-12 shrink-0 items-center justify-between border-b px-4 ${hairline}`}>
                        <div className={`text-[13px] font-medium ${titleCls}`}>{tUi("文件")}</div>
                        <div className="flex items-center">
                            {!focusMode && newFolderButton}
                            {headerExtra}
                            <button
                                type="button"
                                className={iconBtn}
                                onClick={onClose}
                                title={tUi("关闭文件")}
                            >
                                <X size={15} />
                            </button>
                        </div>
                    </div>
                    {folderForm}
                    <div className="min-h-0 flex-1 space-y-1 overflow-auto p-3 rh-scroll-minimal">
                        {files.length === 0 ? (
                            <div className={`px-3 py-6 text-[12px] ${mutedCls}`}>
                                {tUi("工作区里还没有可预览的文件夹 / Markdown")}</div>
                        ) : (
                            files.map((path) => {
                                const isDir = folderRels.has(path);
                                return (
                                    <button
                                        key={path}
                                        type="button"
                                        className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors ${rowHover}`}
                                        onClick={() => openFile(path)}
                                    >
                                        {isDir ? (
                                            <Folder size={15} className={mutedCls} />
                                        ) : (
                                            <FileText size={15} className={mutedCls} />
                                        )}
                                        <span className={`min-w-0 flex-1 truncate text-[12px] ${bodyCls}`}>{path}</span>
                                        <ChevronRight size={13} className={isDark ? 'text-zinc-600' : 'text-zinc-300'} />
                                    </button>
                                );
                            })
                        )}
                    </div>
                </>
            )}
        </aside>
    );

    return inline ? node : createPortal(node, document.body);
}

export function collectLocalSkillSessionRelPaths(
    messages?: Array<{
        content?: string;
        localSkillEdits?: Array<{ relPath?: string; undone?: boolean }>;
        agentMindTrace?: Array<{ command?: string; label?: string; meta?: string }>;
        toolSteps?: Array<{ command?: string; summary?: string }>;
        taskResult?: { artifacts?: string[] };
    }>,
): string[] {
    const paths: string[] = [];
    for (const msg of messages || []) {
        for (const path of msg.taskResult?.artifacts || []) {
            const rel = path.replace(/\\/g, '/');
            if (rel && !paths.includes(rel)) paths.push(rel);
        }
        for (const edit of msg.localSkillEdits || []) {
            const rel = String(edit.relPath || '').replace(/\\/g, '/');
            if (!rel || edit.undone || paths.includes(rel)) continue;
            paths.push(rel);
        }
        for (const ctx of collectLocalSkillMentionContextPaths(msg)) {
            const rel = String(ctx || '').replace(/\\/g, '/');
            if (!rel || paths.includes(rel)) continue;
            if (isLocalSkillImageFile(rel) || isLocalSkillVideoFile(rel) || isLocalSkillAudioFile(rel)) paths.push(rel);
        }
    }
    return paths;
}

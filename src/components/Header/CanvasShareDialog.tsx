import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import {
    AlertCircle, AlertTriangle, Check, Cloud, Copy, Eye, EyeOff,
    LoaderCircle, RefreshCw, Share2, ShieldCheck, Trash2, X,
} from 'lucide-react';
import {
    openSharedCanvasPreview,
    readCurrentCanvasShareSource,
    setCanvasShareDialogTab,
    type CanvasShareTab,
} from '../../stores/canvasShareStore';
import {
    fetchCanvasShareByCode,
    getQiniuShareReadiness,
    listCanvasShareRecords,
    publishCanvasShare,
    removeCanvasShareRecord,
    subscribeCanvasShareRecords,
    unpublishCanvasShare,
    type CanvasShareRecord,
} from '../../utils/canvasShareStorage';
import { copyTextToClipboard } from '../../utils/copyTextToClipboard';
import { openSettingsPanel } from '../../utils/settingsStorageModalStore';
import { setStudioView } from '../../app/studioShell/studioShellStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

function formatRelativeTime(ts: number): string {
    const diff = Math.max(0, Date.now() - ts);
    const min = Math.floor(diff / 60000);
    if (min < 1) return tUi('刚刚');
    if (min < 60) return `${min} ${tUi('分钟前')}`;
    const hour = Math.floor(min / 60);
    if (hour < 24) return `${hour} ${tUi('小时前')}`;
    const day = Math.floor(hour / 24);
    if (day < 30) return `${day} ${tUi('天前')}`;
    return new Date(ts).toLocaleDateString();
}

export default function CanvasShareDialog({
    isDark,
    canvasActive,
    tab,
    onClose,
}: {
    isDark: boolean;
    canvasActive: boolean;
    tab: CanvasShareTab;
    onClose: () => void;
}) {
    useUiLanguage();
    const dialogRef = useRef<HTMLDialogElement>(null);
    const records = useSyncExternalStore(
        subscribeCanvasShareRecords,
        listCanvasShareRecords,
        listCanvasShareRecords,
    );

    const [busy, setBusy] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [codeInput, setCodeInput] = useState('');

    const currentSource = useMemo(() => (canvasActive ? readCurrentCanvasShareSource() : null), [canvasActive, tab]);
    const currentProjectId = currentSource?.projectId ?? null;
    const currentProjectName = currentSource?.document.projectName || tUi('未命名画布');
    const currentNodeCount = currentSource?.document.nodes.length ?? 0;

    const currentRecord = useMemo(
        () => (currentProjectId ? records.find((r) => r.projectId === currentProjectId) ?? null : null),
        [currentProjectId, records],
    );

    const readiness = useMemo(() => getQiniuShareReadiness(), [tab, records.length]);

    useEffect(() => {
        const el = dialogRef.current;
        if (!el || el.open) return;
        el.showModal();
        // Clear any accidental text selection inherited from trigger click, then focus dialog shell cleanly.
        window.getSelection?.()?.removeAllRanges();
        el.focus({ preventScroll: true });
    }, []);

    useEffect(() => {
        setError(null);
    }, [tab]);

    const handleClose = () => {
        dialogRef.current?.close();
        onClose();
    };

    const flashCopied = async (text: string, id: string) => {
        try {
            await copyTextToClipboard(text, dialogRef.current ?? undefined);
            setCopiedId(id);
            window.setTimeout(() => {
                setCopiedId((prev) => (prev === id ? null : prev));
            }, 1600);
        } catch {
            setError(tUi('复制失败，请手动选中分享码复制'));
        }
    };

    const handlePublish = async (options?: { resetCode?: boolean; existingShareId?: string }) => {
        const fresh = readCurrentCanvasShareSource();
        if (!fresh) {
            setError(tUi('请先打开需要分享的画布'));
            return;
        }
        setBusy(true);
        setError(null);
        try {
            const record = await publishCanvasShare({
                projectId: fresh.projectId,
                source: fresh.document,
                existingShareId: options?.existingShareId ?? currentRecord?.shareId,
                resetCode: options?.resetCode,
            });
            await flashCopied(record.shareCode, record.shareId);
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setBusy(false);
        }
    };

    const handleTogglePublic = async (record: CanvasShareRecord) => {
        setBusyId(record.shareId);
        setError(null);
        try {
            if (record.isPublic) {
                await unpublishCanvasShare(record.shareId);
            } else {
                const fresh = readCurrentCanvasShareSource();
                if (!fresh || fresh.projectId !== record.projectId) {
                    setError(tUi('请先切回该画布再重新公开'));
                    return;
                }
                await publishCanvasShare({
                    projectId: fresh.projectId,
                    source: fresh.document,
                    existingShareId: record.shareId,
                });
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setBusyId(null);
        }
    };

    const handleRemove = async (record: CanvasShareRecord) => {
        setBusyId(record.shareId);
        setError(null);
        try {
            await removeCanvasShareRecord(record.shareId);
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setBusyId(null);
        }
    };

    const handleOpenShare = async () => {
        const trimmed = codeInput.trim();
        if (!trimmed) {
            setError(tUi('请粘贴分享码'));
            return;
        }
        setBusy(true);
        setError(null);
        try {
            const result = await fetchCanvasShareByCode(trimmed);
            dialogRef.current?.close();
            openSharedCanvasPreview(result);
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setBusy(false);
        }
    };

    const handleOpenQiniuSettings = () => {
        dialogRef.current?.close();
        onClose();
        setStudioView('canvas');
        openSettingsPanel('Canvas');
    };

    return createPortal(
        <dialog
            ref={dialogRef}
            tabIndex={-1}
            className={`canvas-share-dialog ${isDark ? 'is-dark' : 'is-light'}`}
            onCancel={(event) => {
                event.preventDefault();
                handleClose();
            }}
            onClick={(event) => {
                if (event.target === dialogRef.current) handleClose();
            }}
            aria-label={tUi('画布分享')}
        >
            <div className="cs-shell">
                <header className="cs-head">
                    <h2>{tUi('画布分享')}</h2>
                    <button
                        type="button"
                        className="cs-close"
                        aria-label={tUi('关闭')}
                        onClick={handleClose}
                    >
                        <X size={15} strokeWidth={1.85} />
                    </button>
                </header>

                <nav className="cs-segmented" role="tablist" aria-label={tUi('画布分享')}>
                    <button
                        type="button"
                        role="tab"
                        className="cs-seg-btn"
                        aria-selected={tab === 'share'}
                        onClick={() => setCanvasShareDialogTab('share')}
                    >
                        {tUi('分享')}
                    </button>
                    <button
                        type="button"
                        role="tab"
                        className="cs-seg-btn"
                        aria-selected={tab === 'open'}
                        onClick={() => setCanvasShareDialogTab('open')}
                    >
                        {tUi('打开')}
                    </button>
                    <button
                        type="button"
                        role="tab"
                        className="cs-seg-btn"
                        aria-selected={tab === 'mine'}
                        onClick={() => setCanvasShareDialogTab('mine')}
                    >
                        <span>{tUi('管理')}</span>
                        {records.length > 0 && <span className="cs-seg-count">{records.length}</span>}
                    </button>
                </nav>

                {tab === 'share' && (
                    <div className="cs-body" key="tab-share">
                        {!canvasActive || !currentSource ? (
                            <div className="cs-hero">
                                <div className="cs-medallion">
                                    <Share2 size={21} strokeWidth={1.65} />
                                </div>
                                <p className="cs-hero-title">{tUi('先打开一个画布')}</p>
                                <p className="cs-hero-sub">{tUi('进入画布后，可一键生成公开分享码')}</p>
                                <button
                                    type="button"
                                    className="cs-cta"
                                    onClick={() => setCanvasShareDialogTab('open')}
                                >
                                    {tUi('粘贴分享码查看')}
                                </button>
                            </div>
                        ) : !readiness.ready ? (
                            <div className="cs-hero">
                                <div className="cs-medallion is-warn">
                                    <Cloud size={22} strokeWidth={1.65} />
                                </div>
                                <p className="cs-hero-title">{tUi('连接七牛云图床')}</p>
                                <p className="cs-hero-sub">{readiness.reason}</p>
                                <button
                                    type="button"
                                    className="cs-cta"
                                    onClick={handleOpenQiniuSettings}
                                >
                                    {tUi('前往设置')}
                                </button>
                            </div>
                        ) : currentRecord ? (
                            <>
                                <div className="cs-hero">
                                    <div className={`cs-medallion${currentRecord.isPublic ? ' is-live' : ''}`}>
                                        {currentRecord.isPublic ? (
                                            <Share2 size={21} strokeWidth={1.7} />
                                        ) : (
                                            <EyeOff size={21} strokeWidth={1.7} />
                                        )}
                                    </div>
                                    <span className={`cs-status-pill${currentRecord.isPublic ? ' is-live' : ''}`}>
                                        <span className={`cs-dot${currentRecord.isPublic ? ' is-live' : ''}`} />
                                        {currentRecord.isPublic ? tUi('公开中') : tUi('已不公开')}
                                    </span>
                                    <p className="cs-hero-title">{currentRecord.projectName}</p>
                                    <p className="cs-hero-sub">
                                        {`${currentRecord.nodeCount} ${tUi('节点')} · ${currentRecord.mediaCount} ${tUi('媒体')}`}
                                        {currentRecord.skippedLocalMediaCount > 0
                                            ? ` · ${currentRecord.skippedLocalMediaCount} ${tUi('仅本地或转存失败')}`
                                            : ''}
                                    </p>

                                    <div className="cs-code-pill">
                                        <span className={`cs-code-text${currentRecord.isPublic ? '' : ' is-muted'}`}>
                                            {currentRecord.shareCode}
                                        </span>
                                        <button
                                            type="button"
                                            className="cs-pill-btn"
                                            disabled={!currentRecord.isPublic}
                                            onClick={() => void flashCopied(currentRecord.shareCode, currentRecord.shareId)}
                                        >
                                            {copiedId === currentRecord.shareId ? (
                                                <>
                                                    <Check size={12.5} strokeWidth={2.2} />
                                                    <span>{tUi('已复制')}</span>
                                                </>
                                            ) : (
                                                <>
                                                    <Copy size={12.5} strokeWidth={1.8} />
                                                    <span>{tUi('复制')}</span>
                                                </>
                                            )}
                                        </button>
                                    </div>
                                </div>

                                <div className="cs-group">
                                    <div className="cs-group-row">
                                        <div className="cs-row-copy">
                                            <strong>{tUi('公开访问')}</strong>
                                            <span>{tUi('关闭后分享码立即失效')}</span>
                                        </div>
                                        <button
                                            type="button"
                                            role="switch"
                                            className="cs-switch"
                                            aria-checked={currentRecord.isPublic}
                                            aria-label={tUi('公开访问')}
                                            disabled={busy || busyId === currentRecord.shareId}
                                            onClick={() => void handleTogglePublic(currentRecord)}
                                        >
                                            <span />
                                        </button>
                                    </div>
                                </div>

                                <footer className="cs-foot">
                                    <button
                                        type="button"
                                        className="cs-text-btn is-danger"
                                        disabled={busy || busyId === currentRecord.shareId}
                                        onClick={() => void handleRemove(currentRecord)}
                                    >
                                        <span>{tUi('移除')}</span>
                                    </button>
                                    <div className="cs-foot-right">
                                        <button
                                            type="button"
                                            className="cs-pill-btn"
                                            disabled={busy || busyId === currentRecord.shareId}
                                            onClick={() => void handlePublish({ resetCode: true })}
                                        >
                                            {tUi('重置码')}
                                        </button>
                                        <button
                                            type="button"
                                            className="cs-pill-btn is-primary"
                                            disabled={busy || busyId === currentRecord.shareId}
                                            onClick={() => void handlePublish()}
                                        >
                                            {busy ? <LoaderCircle size={12.5} className="cs-spin" /> : <RefreshCw size={12.5} strokeWidth={1.9} />}
                                            <span>{currentRecord.isPublic ? tUi('更新') : tUi('重新公开')}</span>
                                        </button>
                                    </div>
                                </footer>
                            </>
                        ) : (
                            <div className="cs-hero">
                                <div className="cs-medallion">
                                    <Share2 size={21} strokeWidth={1.65} />
                                </div>
                                <p className="cs-hero-title">{currentProjectName}</p>
                                <p className="cs-hero-sub">
                                    {currentNodeCount > 0
                                        ? `${currentNodeCount} ${tUi('个节点')} · ${tUi('只读快照，可随时关闭')}`
                                        : tUi('0 个节点 · 添加内容后即可公开分享')}
                                </p>
                                <button
                                    type="button"
                                    className="cs-cta"
                                    disabled={busy || currentNodeCount === 0}
                                    onClick={() => void handlePublish()}
                                >
                                    {busy ? <LoaderCircle size={14} className="cs-spin" /> : null}
                                    <span>{busy ? tUi('正在发布…') : tUi('生成分享码')}</span>
                                </button>
                            </div>
                        )}

                        {currentRecord && currentRecord.skippedLocalMediaCount > 0 && (
                            <p className="cs-whisper is-warn">
                                <AlertTriangle size={12.5} strokeWidth={1.8} />
                                <span>{tUi('有本地大视频或转存失败的音视频未包含在公开快照中，对方仅能看到封面')}</span>
                            </p>
                        )}

                        {readiness.warning && (
                            <p className="cs-whisper is-warn">
                                <AlertTriangle size={12.5} strokeWidth={1.8} />
                                <span>{readiness.warning}</span>
                            </p>
                        )}

                        {error ? (
                            <p className="cs-whisper is-err" role="alert">
                                <AlertCircle size={12.5} strokeWidth={1.8} />
                                <span>{error}</span>
                            </p>
                        ) : (
                            <p className="cs-whisper">
                                <ShieldCheck size={12.5} strokeWidth={1.8} />
                                <span>{tUi('已隐藏密钥与生成历史 · 只读预览')}</span>
                            </p>
                        )}
                    </div>
                )}

                {tab === 'open' && (
                    <div className="cs-body" key="tab-open">
                        <textarea
                            className="cs-input-area"
                            value={codeInput}
                            placeholder={tUi('粘贴分享码（ATL1- 开头）')}
                            onChange={(e) => {
                                setCodeInput(e.target.value);
                                if (error) setError(null);
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                    e.preventDefault();
                                    void handleOpenShare();
                                }
                            }}
                            autoFocus
                        />
                        <button
                            type="button"
                            className="cs-cta"
                            disabled={busy || !codeInput.trim()}
                            onClick={() => void handleOpenShare()}
                        >
                            {busy ? <LoaderCircle size={14} className="cs-spin" /> : null}
                            <span>{busy ? tUi('正在打开…') : tUi('查看画布')}</span>
                        </button>
                        {error ? (
                            <p className="cs-whisper is-err" role="alert">
                                <AlertCircle size={12.5} strokeWidth={1.8} />
                                <span>{error}</span>
                            </p>
                        ) : (
                            <p className="cs-whisper">
                                <ShieldCheck size={12.5} strokeWidth={1.8} />
                                <span>{tUi('只读打开，不影响当前画布')}</span>
                            </p>
                        )}
                    </div>
                )}

                {tab === 'mine' && (
                    <div className="cs-body" key="tab-mine">
                        {records.length === 0 ? (
                            <div className="cs-empty">
                                <Share2 size={20} strokeWidth={1.5} />
                                <span>{tUi('暂无分享记录')}</span>
                            </div>
                        ) : (
                            <div className="cs-group">
                                {records.map((record) => {
                                    const rowBusy = busyId === record.shareId;
                                    const isCurrent = Boolean(currentProjectId && record.projectId === currentProjectId);
                                    return (
                                        <div key={record.shareId} className="cs-record-row">
                                            <div className="cs-record-main">
                                                <div className="cs-record-title">
                                                    <span className={`cs-dot${record.isPublic ? ' is-live' : ''}`} />
                                                    <span>{record.projectName}</span>
                                                </div>
                                                <div className="cs-record-meta">
                                                    {record.isPublic ? tUi('公开中') : tUi('已不公开')}
                                                    {' · '}
                                                    {`${record.nodeCount} ${tUi('节点')}`}
                                                    {' · '}
                                                    {formatRelativeTime(record.updatedAt)}
                                                </div>
                                            </div>
                                            <div className="cs-record-actions">
                                                <button
                                                    type="button"
                                                    className="cs-icon-btn"
                                                    title={tUi('复制分享码')}
                                                    aria-label={tUi('复制分享码')}
                                                    disabled={!record.isPublic || rowBusy}
                                                    onClick={() => void flashCopied(record.shareCode, record.shareId)}
                                                >
                                                    {copiedId === record.shareId ? <Check size={13.5} /> : <Copy size={13.5} />}
                                                </button>
                                                <button
                                                    type="button"
                                                    className="cs-icon-btn"
                                                    title={record.isPublic ? tUi('设为不公开') : isCurrent ? tUi('重新公开') : tUi('请先打开该画布再重新公开')}
                                                    aria-label={record.isPublic ? tUi('设为不公开') : tUi('重新公开')}
                                                    disabled={rowBusy || (!record.isPublic && !isCurrent)}
                                                    onClick={() => void handleTogglePublic(record)}
                                                >
                                                    {rowBusy ? (
                                                        <LoaderCircle size={13.5} className="cs-spin" />
                                                    ) : record.isPublic ? (
                                                        <EyeOff size={13.5} />
                                                    ) : (
                                                        <Eye size={13.5} />
                                                    )}
                                                </button>
                                                <button
                                                    type="button"
                                                    className="cs-icon-btn is-danger"
                                                    title={tUi('移除分享')}
                                                    aria-label={tUi('移除分享')}
                                                    disabled={rowBusy}
                                                    onClick={() => void handleRemove(record)}
                                                >
                                                    <Trash2 size={13.5} />
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                        {error && (
                            <p className="cs-whisper is-err" role="alert">
                                <AlertCircle size={12.5} strokeWidth={1.8} />
                                <span>{error}</span>
                            </p>
                        )}
                    </div>
                )}
            </div>
        </dialog>,
        document.body,
    );
}

import { RoundedSelect } from '../../components/UI/RoundedSelect';
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Diamond, Loader2, X } from 'lucide-react';
import type { CanvasNode, Connection } from '../../types';
import type { GenerationDocumentSession } from '../../app/generation/generationDocumentSession';
import { captureRefreshCanvasWrites } from '../../app/generation/generationDocumentCanvasWrites';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import { mediaUrl, SAMPLE_NOTICE } from './jimengWorkbench';
import { continuePromotion, loadPromotionSource, preparePromotion, readPromotionJob, savePromotionJob, withPromotionLock, type PromotionJob, type PromotionSource } from './jimengPromotion';
import '../jimengInterpolation/jimengInterpolation.css';

export default function JimengPromotionPanel({ sourceNode, taskId, generateId, setNodes, setConnections, documentSession, onClose, isDark = true }: {
    sourceNode: CanvasNode; taskId: string; generateId: () => string;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>; setConnections?: Dispatch<SetStateAction<Connection[]>>;
    documentSession?: GenerationDocumentSession; onClose: () => void; isDark?: boolean;
}) {
    const [job, setJob] = useState(() => readPromotionJob(taskId));
    const [source, setSource] = useState<PromotionSource>();
    const [resolution, setResolution] = useState(() => String(job?.request.resolution || ''));
    const [busy, setBusy] = useState(false), [error, setError] = useState('');
    const busyRef = useRef(false), mounted = useRef(true), toolbarRef = useRef<HTMLDivElement>(null);
    useApplyCanvasLockedUiScale(toolbarRef, '50% 0%', true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    useEffect(() => {
        if (job && job.phase !== 'failed') return;
        let cancelled = false;
        void loadPromotionSource(taskId).then(value => {
            if (!cancelled) { setSource(value); setResolution(value.resolutions[0]); }
        }).catch(e => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)); });
        return () => { cancelled = true; };
    }, [taskId, job?.phase]);
    useEffect(() => {
        const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } };
        document.addEventListener('keydown', close, true);
        return () => document.removeEventListener('keydown', close, true);
    }, [onClose]);
    const save = (next: PromotionJob) => { savePromotionJob(taskId, next); if (mounted.current) setJob(next); };
    const run = async (approve = false) => {
        if (!setNodes || busyRef.current) return;
        busyRef.current = true; setBusy(true); setError('');
        const writes = captureRefreshCanvasWrites(setNodes, documentSession);
        const assertCurrent = () => {
            if (!writes.isCurrent() || !mounted.current) throw new Error('面板已关闭或画布已切换，请重新打开样片转正继续查询');
        };
        try {
            await withPromotionLock(taskId, async () => {
                const saved = readPromotionJob(taskId);
                if (saved?.phase === 'confirmation' && approve) {
                    const { ask } = await import('@tauri-apps/plugin-dialog');
                    if (!await ask(`样片转正最多使用 ${saved.ceiling} 积分，是否继续？`, { title: '样片转正积分确认', kind: 'info', okLabel: '确认转正', cancelLabel: '取消' })) return;
                }
                assertCurrent();
                let next: PromotionJob;
                if (!saved || saved.phase === 'failed') {
                    if (!source) throw new Error('正在读取原始样片，请稍后再试');
                    next = await preparePromotion(source, resolution, save, assertCurrent);
                } else if (saved.phase === 'succeeded') next = saved;
                else next = await continuePromotion(saved, save, assertCurrent, approve);
                if (next.phase !== 'succeeded' || !next.urls?.[0]) return;
                assertCurrent();
                const id = next.resultNodeId || generateId();
                next = { ...next, resultNodeId: id }; save(next);
                const { getBlobFromUrl } = await import('../../hooks/useGeneration/helpers');
                const blob = await getBlobFromUrl(mediaUrl(next.urls![0]), { compressForApi: false });
                const { getVideoMetadata } = await import('../../utils/image');
                const url = URL.createObjectURL(blob);
                let meta;
                try { meta = await getVideoMetadata(url); } finally { URL.revokeObjectURL(url); }
                assertCurrent();
                const { persistDepthVideoForInputImage } = await import('../videoDepth/convertDepthVideo');
                const title = `${sourceNode.nodeName?.trim() || '样片'}_正片`;
                const persisted = await persistDepthVideoForInputImage(blob, { sourceNodeId: id, width: meta.w, height: meta.h,
                    fileName: `${title}.mp4`, source: 'jimeng_promotion', assetPrefix: 'jimeng_promotion',
                    extraSettings: { sourceNodeId: sourceNode.id, videoDuration: meta.duration, resolution: next.request.resolution } });
                assertCurrent();
                const result: CanvasNode = { id, type: 'input-image', nodeName: title,
                    x: sourceNode.x + sourceNode.width + 24, y: sourceNode.y, width: sourceNode.width, height: sourceNode.height,
                    content: persisted.content, prompt: '', videoPosterUrl: persisted.videoPosterUrl, settings: { ...persisted.settings, mediaType: 'video' } };
                writes.setNodes(previous => previous.some(n => n.id === id) || !previous.some(n => n.id === sourceNode.id) ? previous : [...previous, result]);
                setConnections?.(previous => writes.isCurrent() && !previous.some(c => c.id === `jimeng-promotion-${id}`)
                    ? [...previous, { id: `jimeng-promotion-${id}`, from: sourceNode.id, to: id }] : previous);
                onClose();
            });
        } catch (e) {
            if (mounted.current) { setJob(readPromotionJob(taskId)); setError(e instanceof Error ? e.message : String(e)); }
        } finally { busyRef.current = false; if (mounted.current) setBusy(false); }
    };
    useEffect(() => {
        if (job?.phase !== 'submitted') return;
        const timer = window.setInterval(() => { if (!busyRef.current) void run(); }, 15000);
        return () => window.clearInterval(timer);
    }, [job]);
    const pending = job?.phase === 'submitted' || job?.phase === 'confirmation';
    const status = error || job?.error || (busy ? '即梦正在处理…' : job?.phase === 'confirmation' ? `本次最多 ${job.ceiling} 积分，点击确认后继续。`
        : job?.phase === 'submitted' ? '正片生成中，可关闭面板后恢复查询。' : job?.phase === 'succeeded' ? '正片已完成，点击添加到画布。' : !source ? '正在读取样片规格…' : '');
    return <div className={`jm-interpolation-host nodrag nopan nowheel${isDark ? '' : ' jm-interpolation-light'}`}
        data-jimeng-promotion-panel onPointerDown={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
        <div ref={toolbarRef}>
            <div className="jm-interpolation-toolbar" role="toolbar" aria-label="样片转正">
                <span className="jm-interpolation-label"><Diamond size={15} />转正</span>
                <RoundedSelect isDark={isDark} aria-label="正片画质" value={resolution} disabled={busy || pending || job?.phase === 'succeeded' || !source}
                    className="min-w-0 flex-1 h-8 rounded-lg bg-transparent px-2" onValueChange={selectedValue => setResolution(selectedValue)}>
                    {(source?.resolutions || [resolution]).map(value => <option key={value} value={value}>{value || '读取规格中…'}</option>)}
                </RoundedSelect>
                <button className="jm-interpolation-confirm" disabled={busy || !setNodes || (!pending && job?.phase !== 'succeeded' && (!source || !resolution))} onClick={() => void run(job?.phase === 'confirmation')}>
                    {busy ? <Loader2 size={16} className="animate-spin" aria-label="处理中" /> : job?.phase === 'submitted' ? '查询' : job?.phase === 'succeeded' ? '添加' : '确认'}
                </button>
            </div>
            <button className="jm-interpolation-close" aria-label="关闭样片转正" onClick={onClose}><X size={14} /></button>
            <p className="jm-interpolation-status" role={error || job?.error ? 'alert' : 'status'}>{status && <>{status}<br /></>}{SAMPLE_NOTICE}</p>
        </div>
    </div>;
}

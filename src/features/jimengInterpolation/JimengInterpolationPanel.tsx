import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Diamond, Loader2, X } from 'lucide-react';
import type { CanvasNode, Connection } from '../../types';
import type { GenerationDocumentSession } from '../../app/generation/generationDocumentSession';
import { captureRefreshCanvasWrites } from '../../app/generation/generationDocumentCanvasWrites';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import { requestJimengCanvasAccount } from '../../utils/jimengCanvasAccount';
import { mediaUrl } from '../jimengWorkbench/jimengWorkbench';
import { continueInterpolation, interpolationSourceFile, interpolationSourceKey, prepareInterpolation, readInterpolationJob, readInterpolationTarget, saveInterpolationJob, withInterpolationLock, type InterpolationJob } from './jimengInterpolation';
import './jimengInterpolation.css';

export default function JimengInterpolationPanel({ sourceNode, videoUrl, generateId, setNodes, setConnections, documentSession, onClose, isDark = true }: {
    sourceNode: CanvasNode; videoUrl: string; generateId: () => string;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>; setConnections?: Dispatch<SetStateAction<Connection[]>>;
    documentSession?: GenerationDocumentSession; onClose: () => void; isDark?: boolean;
}) {
    const sourceKey = interpolationSourceKey(sourceNode, documentSession?.current().projectId || '', videoUrl);
    const [fps, setFps] = useState<'30' | '60'>(() => readInterpolationTarget(sourceKey));
    const key = `${sourceKey}:${fps}`;
    const scope = useRef(sourceKey); scope.current = sourceKey;
    const [job, setJob] = useState(() => readInterpolationJob(key));
    const [busy, setBusy] = useState(false), [error, setError] = useState('');
    const busyRef = useRef(false), mounted = useRef(true), toolbarRef = useRef<HTMLDivElement>(null);
    useApplyCanvasLockedUiScale(toolbarRef, '50% 0%', true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    useEffect(() => { setFps(readInterpolationTarget(sourceKey)); }, [sourceKey]);
    useEffect(() => { setJob(readInterpolationJob(key)); setError(''); }, [key]);
    useEffect(() => {
        const close = (event: KeyboardEvent) => {
            if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
        };
        document.addEventListener('keydown', close, true);
        return () => document.removeEventListener('keydown', close, true);
    }, [onClose]);
    const save = (next: InterpolationJob) => {
        saveInterpolationJob(key, next);
        if (mounted.current && scope.current === sourceKey) setJob(next);
    };
    const run = async (approve = false) => {
        if (!setNodes || busyRef.current) return;
        busyRef.current = true; setBusy(true); setError('');
        const writes = captureRefreshCanvasWrites(setNodes, documentSession);
        const assertCurrent = () => {
            if (!writes.isCurrent() || !mounted.current || scope.current !== sourceKey) throw new Error('补帧面板已关闭或画布已切换，请重新打开继续查询');
        };
        try {
            await withInterpolationLock(sourceKey, async () => {
                const saved = readInterpolationJob(key);
                if (saved?.phase === 'confirmation' && approve) {
                    const { ask } = await import('@tauri-apps/plugin-dialog');
                    if (!await ask(`即梦 CLI 补帧最多使用 ${saved.ceiling} 积分，是否继续？`, { title: '即梦补帧积分确认', kind: 'info', okLabel: '确认补帧', cancelLabel: '取消' })) return;
                }
                assertCurrent();
                let next: InterpolationJob;
                if (!saved || saved.phase === 'failed') {
                    const file = await interpolationSourceFile(sourceNode, videoUrl);
                    assertCurrent();
                    next = await prepareInterpolation(sourceNode, file, fps, save, assertCurrent);
                } else if (saved.phase === 'succeeded') next = saved;
                else next = await continueInterpolation(saved, save, assertCurrent, approve);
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
                const title = `${sourceNode.nodeName?.trim() || '视频'}_补帧`;
                const persisted = await persistDepthVideoForInputImage(blob, { sourceNodeId: id, width: meta.w, height: meta.h,
                    fileName: `${title}.mp4`, source: 'jimeng_interpolation', assetPrefix: 'jimeng_interpolation',
                    extraSettings: { sourceNodeId: sourceNode.id, jimengInterpolationFps: Number(fps), videoDuration: meta.duration } });
                assertCurrent();
                const result: CanvasNode = { id, type: 'input-image', nodeName: title,
                    x: sourceNode.x + sourceNode.width + 24, y: sourceNode.y, width: sourceNode.width, height: sourceNode.height,
                    content: persisted.content, prompt: '', videoPosterUrl: persisted.videoPosterUrl,
                    settings: { ...persisted.settings, mediaType: 'video' } };
                writes.setNodes(previous => previous.some(n => n.id === id) || !previous.some(n => n.id === sourceNode.id) ? previous : [...previous, result]);
                setConnections?.(previous => writes.isCurrent() && !previous.some(c => c.id === `jimeng-interpolation-${id}`)
                    ? [...previous, { id: `jimeng-interpolation-${id}`, from: sourceNode.id, to: id }] : previous);
                void requestJimengCanvasAccount('status').catch(() => {});
                onClose();
            });
        } catch (e) {
            if (mounted.current && scope.current === sourceKey) { setJob(readInterpolationJob(key)); setError(e instanceof Error ? e.message : String(e)); }
        } finally { busyRef.current = false; if (mounted.current) setBusy(false); }
    };
    useEffect(() => {
        if (job?.phase !== 'submitted') return;
        const timer = window.setInterval(() => { if (!busyRef.current) void run(); }, 15000);
        return () => window.clearInterval(timer);
    }, [job, key]);
    const pending = job?.phase === 'submitted' || job?.phase === 'confirmation';
    const reached = Number(sourceNode.settings?.jimengInterpolationFps) >= Number(fps);
    const status = error || job?.error || (busy ? '即梦正在处理…' : job?.phase === 'confirmation' ? `本次最多 ${job.ceiling} 积分，点击确认后继续。`
        : job?.phase === 'submitted' ? (job.importing ? '正在导入视频，可关闭后继续查询。' : '补帧处理中，可关闭面板后恢复查询。')
        : job?.phase === 'succeeded' ? '补帧已完成，点击确认添加到画布。' : reached ? `视频帧率已达到 ${fps} FPS。` : '');
    return <div className={`jm-interpolation-host nodrag nopan nowheel${isDark ? '' : ' jm-interpolation-light'}`}
        data-jimeng-interpolation-panel onPointerDown={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
        <div ref={toolbarRef}>
        <div className="jm-interpolation-toolbar" role="toolbar" aria-label="即梦 CLI 补帧">
            <span className="jm-interpolation-label"><Diamond size={15} />补帧</span>
            <div className="jm-interpolation-options" role="group" aria-label="目标帧率">
                {(['30', '60'] as const).map(value => <button key={value} aria-label={`${value} FPS`} aria-pressed={fps === value}
                    disabled={busy || pending || Number(sourceNode.settings?.jimengInterpolationFps) >= Number(value)} onClick={() => setFps(value)}>{value} FPS</button>)}
            </div>
            <button className="jm-interpolation-confirm" disabled={busy || !setNodes || (!pending && reached)} onClick={() => void run(job?.phase === 'confirmation')}>
                {busy ? <Loader2 size={16} className="animate-spin" aria-label="处理中" /> : job?.phase === 'submitted' ? '查询' : '确认'}
            </button>
        </div>
        <button className="jm-interpolation-close" aria-label="关闭补帧" onClick={onClose}><X size={14} /></button>
        {status && <p className="jm-interpolation-status" role={error || job?.error ? 'alert' : 'status'}>{status}</p>}
        </div>
    </div>;
}

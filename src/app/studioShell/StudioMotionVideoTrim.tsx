import { useEffect, useRef, useState } from 'react';
import { Scissors, X } from 'lucide-react';
import { setStart, setEnd, formatTimecode } from '../../features/videoTrim/trimCore';
import { convertTrimVideo } from '../../features/videoTrim/convertTrimVideo';
import { validateKlingMotionVideo } from '../../utils/klingMotionVideoValidation';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export default function StudioMotionVideoTrim({ file, duration, keepSound, onClose, onConfirm }: {
    file: File; duration: number; keepSound: boolean; onClose: () => void;
    onConfirm: (file: File, keepSound: boolean) => void;
}) {
    useUiLanguage();
    const [url, setUrl] = useState('');
    const [range, setRange] = useState({ start: 0, end: 10 });
    const [sound, setSound] = useState(keepSound);
    const [busy, setBusy] = useState(false);
    const [progress, setProgress] = useState('');
    const [error, setError] = useState('');
    const video = useRef<HTMLVideoElement>(null);
    const controller = useRef<AbortController>();
    useEffect(() => {
        const source = URL.createObjectURL(file); setUrl(source);
        return () => { controller.current?.abort(); URL.revokeObjectURL(source); };
    }, [file]);
    const updateRange = (edge: 'start' | 'end', value: number) => {
        if (!Number.isFinite(value)) return;
        const state = { ...range, total: duration, minDuration: 3, maxDuration: 10 };
        const next = edge === 'start' ? setStart(value, state) : setEnd(value, state);
        setRange(next);
        if (video.current) { video.current.pause(); video.current.currentTime = next.start; }
    };
    const confirm = async () => {
        if (busy || !url) return;
        const abort = new AbortController(); controller.current = abort;
        setBusy(true); setError(''); video.current?.pause();
        try {
            const result = await convertTrimVideo({ videoUrl: url, start: range.start, end: range.end, requireAudio: sound,
                signal: abort.signal, onProgress: value => { if (!abort.signal.aborted) setProgress(`${value.text} ${value.percent}%`); } });
            if (abort.signal.aborted) return;
            const clipped = new File([result.blob], `${file.name.replace(/\.[^.]+$/, '')}-片段.${result.fileName.endsWith('.webm') ? 'webm' : 'mp4'}`, { type: result.blob.type || 'video/mp4' });
            await validateKlingMotionVideo(clipped);
            if (!abort.signal.aborted) onConfirm(clipped, sound);
        } catch (cause) {
            if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : '裁剪失败，请重试。');
        } finally { if (!abort.signal.aborted) { setBusy(false); setProgress(''); } }
    };
    return <div className="motion-upload-backdrop" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
        <section className="motion-trim" role="dialog" aria-modal="true" aria-label={tUi("裁剪动作视频")}>
            <header><strong><Scissors size={16} />{tUi("裁剪动作视频")}</strong><button className="motion-icon" aria-label={tUi("关闭视频裁剪")} onClick={onClose}><X size={17} /></button></header>
            <p>{tUi("原片 ")}{formatTimecode(duration)}{tUi("，选取 3–10 秒的动作片段。")}</p>
            {url && <video ref={video} src={url} controls playsInline preload="metadata" onPlay={() => { if (video.current && (video.current.currentTime < range.start || video.current.currentTime >= range.end)) video.current.currentTime = range.start; }} onTimeUpdate={() => { if (video.current && video.current.currentTime >= range.end) video.current.pause(); }} />}
            <fieldset disabled={busy}>
                <label>{tUi("开始")}<input aria-label={tUi("片段开始时间")} type="range" min={0} max={duration - 3} step={0.1} value={range.start} onChange={event => updateRange('start', Number(event.target.value))} /><input aria-label={tUi("开始秒数")} type="number" min={0} max={duration - 3} step={0.1} value={range.start.toFixed(1)} onChange={event => updateRange('start', Number(event.target.value))} /></label>
                <label>{tUi("结束")}<input aria-label={tUi("片段结束时间")} type="range" min={3} max={duration} step={0.1} value={range.end} onChange={event => updateRange('end', Number(event.target.value))} /><input aria-label={tUi("结束秒数")} type="number" min={3} max={duration} step={0.1} value={range.end.toFixed(1)} onChange={event => updateRange('end', Number(event.target.value))} /></label>
                <label className="motion-trim-sound"><input type="checkbox" checked={sound} onChange={event => setSound(event.target.checked)} />{tUi("保留原声")}</label>
            </fieldset>
            <div className="motion-trim-status" role="status">{error || progress || tUi("已选 {0} 秒", (range.end - range.start).toFixed(1))}</div>
            <footer><button onClick={onClose}>{tUi("取消")}</button><button className="motion-trim-confirm" disabled={busy || !url} onClick={() => void confirm()}>{busy ? tUi("正在裁剪…") : tUi("使用此片段")}</button></footer>
        </section>
    </div>;
}

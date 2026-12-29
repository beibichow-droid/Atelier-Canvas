import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Play, Pause, X, Check } from 'lucide-react';
import { cropAudioFile } from '../../utils/audioUploader';
import {
    decodeWaveformPeaks,
    getCachedWaveformPeaks,
    normalizePeaksForDisplay,
    waveformBarHeightPx,
} from '../../utils/audioWaveformPeaks';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const WAVE_BARS = 96;

interface InputImageAudioCropPanelProps {
    audioUrl: string;
    isDark: boolean;
    minDuration?: number;
    onCancel: () => void;
    onConfirm: (croppedBlob: Blob, segment: { startTime: number; endTime: number }) => void;
}

function formatTime(seconds: number): string {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

export const InputImageAudioCropPanel: React.FC<InputImageAudioCropPanelProps> = ({
    audioUrl,
    isDark,
    minDuration = 0.5,
    onCancel,
    onConfirm,
}) => {
    useUiLanguage();
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const waveRef = useRef<HTMLDivElement>(null);
    const wavePointerRef = useRef({ active: false, moved: false, x: 0, y: 0 });
    const [dragging, setDragging] = useState<'start' | 'end' | null>(null);
    const [duration, setDuration] = useState(0);
    const [currentTime, setCurrentTime] = useState(0);
    const [isPlaying, setIsPlaying] = useState(false);
    const [startTime, setStartTime] = useState(0);
    const [endTime, setEndTime] = useState(0);
    const [busy, setBusy] = useState(false);
    const [peaks, setPeaks] = useState<number[]>(() =>
        Array.from({ length: WAVE_BARS }, (_, i) => 0.15 + Math.abs(Math.sin(i * 0.37)) * 0.7)
    );

    useEffect(() => {
        const audio = new Audio(audioUrl);
        audio.preload = 'auto';
        const applyDuration = (d: number) => {
            if (!Number.isFinite(d) || d <= 0) return;
            setDuration(d);
            setEndTime(d);
            setStartTime(0);
        };
        audio.addEventListener('loadedmetadata', () => applyDuration(audio.duration));
        audio.addEventListener('durationchange', () => applyDuration(audio.duration));
        audioRef.current = audio;
        void audio.load();
        return () => {
            audio.pause();
            audio.src = '';
            audioRef.current = null;
        };
    }, [audioUrl]);

    useEffect(() => {
        let cancelled = false;
        const cached = getCachedWaveformPeaks(audioUrl, WAVE_BARS);
        if (cached) {
            setPeaks(normalizePeaksForDisplay(cached));
            return;
        }
        void decodeWaveformPeaks(audioUrl, WAVE_BARS).then((p) => {
            if (!cancelled && p?.length) setPeaks(normalizePeaksForDisplay(p));
        });
        return () => {
            cancelled = true;
        };
    }, [audioUrl]);

    useEffect(() => {
        const audio = audioRef.current;
        if (!audio) return;
        const tick = () => setCurrentTime(audio.currentTime);
        audio.addEventListener('timeupdate', tick);
        return () => audio.removeEventListener('timeupdate', tick);
    }, [duration]);

    useEffect(() => {
        const audio = audioRef.current;
        if (!audio || !isPlaying) return;
        if (audio.currentTime >= endTime - 0.02) {
            audio.pause();
            setIsPlaying(false);
            audio.currentTime = startTime;
            setCurrentTime(startTime);
        }
    }, [isPlaying, endTime, startTime, currentTime]);

    const pct = (t: number) => (duration > 0 ? (t / duration) * 100 : 0);

    const timeFromClientX = useCallback(
        (clientX: number) => {
            const rect = waveRef.current?.getBoundingClientRect();
            if (!rect?.width || !duration) return 0;
            const p = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
            return p * duration;
        },
        [duration]
    );

    const seekTo = useCallback(
        (t: number) => {
            const audio = audioRef.current;
            if (!audio || !duration) return;
            const clamped = Math.max(0, Math.min(duration, t));
            audio.currentTime = clamped;
            setCurrentTime(clamped);
        },
        [duration]
    );

    useEffect(() => {
        if (!dragging) return;
        const onMove = (e: PointerEvent) => {
            const t = timeFromClientX(e.clientX);
            if (dragging === 'start') {
                setStartTime(Math.max(0, Math.min(t, endTime - minDuration)));
            } else {
                setEndTime(Math.min(duration, Math.max(t, startTime + minDuration)));
            }
        };
        const onUp = () => setDragging(null);
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        return () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
        };
    }, [dragging, duration, endTime, startTime, minDuration, timeFromClientX]);

    const beginDrag = (handle: 'start' | 'end', e: React.PointerEvent) => {
        e.stopPropagation();
        e.preventDefault();
        setDragging(handle);
    };

    const seekFromWaveEvent = useCallback(
        (clientX: number) => {
            seekTo(timeFromClientX(clientX));
        },
        [seekTo, timeFromClientX]
    );

    const onWavePointerDown = (e: React.PointerEvent) => {
        if ((e.target as HTMLElement).closest('[data-crop-handle]')) return;
        e.stopPropagation();
        wavePointerRef.current = { active: true, moved: false, x: e.clientX, y: e.clientY };
    };

    const onWavePointerMove = (e: React.PointerEvent) => {
        const st = wavePointerRef.current;
        if (!st.active || st.moved) return;
        const dx = e.clientX - st.x;
        const dy = e.clientY - st.y;
        if (dx * dx + dy * dy > 16) st.moved = true;
    };

    const onWavePointerUp = (e: React.PointerEvent) => {
        const st = wavePointerRef.current;
        if (st.active && !st.moved && !dragging) {
            e.stopPropagation();
            seekFromWaveEvent(e.clientX);
        }
        wavePointerRef.current.active = false;
    };

    const onWaveClick = (e: React.MouseEvent) => {
        if (dragging || wavePointerRef.current.moved) return;
        e.stopPropagation();
        seekFromWaveEvent(e.clientX);
    };

    const togglePlay = (e: React.MouseEvent) => {
        e.stopPropagation();
        const audio = audioRef.current;
        if (!audio || !duration || endTime - startTime < minDuration) return;
        if (isPlaying) {
            audio.pause();
            setIsPlaying(false);
        } else {
            if (audio.currentTime < startTime || audio.currentTime >= endTime) {
                audio.currentTime = startTime;
                setCurrentTime(startTime);
            }
            void audio.play();
            setIsPlaying(true);
        }
    };

    const handleConfirm = async (e: React.MouseEvent) => {
        e.stopPropagation();
        if (endTime - startTime < minDuration) return;
        setBusy(true);
        try {
            const res = await fetch(audioUrl);
            const blob = await res.blob();
            const file = new File([blob], 'audio-crop.wav', { type: blob.type || 'audio/wav' });
            const cropped = await cropAudioFile(file, startTime, endTime);
            onConfirm(cropped, { startTime, endTime });
        } catch {
            /* ignore */
        } finally {
            setBusy(false);
        }
    };

    const selBg = isDark ? 'bg-violet-500/25' : 'bg-violet-400/20';
    const cardBg = isDark ? 'bg-[#1a1a1e] border-zinc-700/80' : 'bg-zinc-100 border-zinc-300';
    const handleColor = isDark ? 'bg-violet-400' : 'bg-violet-600';
    const playheadColor = isDark ? 'bg-violet-300' : 'bg-violet-700';

    return (
        <div
            data-node-edge-chrome="true"
            className={`flex h-full min-h-0 w-full flex-col overflow-hidden rounded-xl border ${cardBg}`}
            data-audio-strip-interactive="crop"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
        >
            <div
                className={`grid shrink-0 grid-cols-3 items-center border-b px-2 py-1 ${
                    isDark ? 'border-zinc-700/80' : 'border-zinc-300'
                }`}
            >
                <span className={`text-[10px] font-medium ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                    {tUi("裁剪")}</span>
                <div className="flex justify-center">
                    <button
                        type="button"
                        data-audio-strip-interactive="crop-play"
                        disabled={duration <= 0 || endTime - startTime < minDuration}
                        onClick={togglePlay}
                        onMouseDown={(e) => e.stopPropagation()}
                        title={tUi("预览裁剪区间")}
                        className={`flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                            isDark
                                ? 'border-zinc-600 bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
                                : 'border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50'
                        }`}
                    >
                        {isPlaying ? (
                            <Pause size={12} fill="currentColor" />
                        ) : (
                            <Play size={12} className="ml-0.5" fill="currentColor" />
                        )}
                    </button>
                </div>
                <div className="flex items-center justify-end gap-1">
                    <button
                        type="button"
                        className={`rounded p-1 ${isDark ? 'hover:bg-zinc-800 text-zinc-400' : 'hover:bg-zinc-200 text-zinc-600'}`}
                        onClick={(e) => {
                            e.stopPropagation();
                            onCancel();
                        }}
                        title={tUi("取消")}
                    >
                        <X size={12} />
                    </button>
                    <button
                        type="button"
                        disabled={busy || duration <= 0}
                        className={`rounded p-1 ${isDark ? 'hover:bg-violet-900/50 text-violet-300' : 'hover:bg-violet-100 text-violet-700'}`}
                        onClick={handleConfirm}
                        title={tUi("应用")}
                    >
                        <Check size={12} />
                    </button>
                </div>
            </div>

            <div
                ref={waveRef}
                data-audio-strip-waveform
                className={`relative mx-2 mt-2 mb-1 flex h-14 min-h-[48px] max-h-[56px] flex-1 cursor-pointer touch-none items-end gap-[2px] overflow-visible rounded-lg px-1 ${
                    isDark ? 'bg-zinc-900' : 'bg-zinc-200/80'
                }`}
                onClick={onWaveClick}
                onPointerDown={onWavePointerDown}
                onPointerMove={onWavePointerMove}
                onPointerUp={onWavePointerUp}
                onPointerCancel={onWavePointerUp}
            >
                <div className="pointer-events-none absolute inset-0 flex items-end gap-[2px] px-1">
                    {peaks.map((h, i) => {
                        const x = (i / WAVE_BARS) * 100;
                        const inSel = x >= pct(startTime) && x <= pct(endTime);
                        const played = duration > 0 && x <= pct(currentTime);
                        return (
                            <div
                                key={i}
                                className={`min-w-0 flex-1 self-end rounded-[1px] ${
                                    inSel
                                        ? played
                                            ? isDark
                                                ? 'bg-violet-300/95'
                                                : 'bg-violet-500/95'
                                            : isDark
                                              ? 'bg-violet-400/90'
                                              : 'bg-violet-600/90'
                                        : isDark
                                          ? 'bg-zinc-600'
                                          : 'bg-zinc-400'
                                }`}
                                style={{
                                    height: `${waveformBarHeightPx(h, 56, 2)}px`,
                                    minHeight: 2,
                                }}
                            />
                        );
                    })}
                </div>
                <div
                    className={`pointer-events-none absolute bottom-0 top-0 ${selBg}`}
                    style={{ left: `${pct(startTime)}%`, width: `${Math.max(0, pct(endTime) - pct(startTime))}%` }}
                />
                <div
                    className={`pointer-events-none absolute bottom-0 top-0 z-10 w-px ${playheadColor} shadow-[0_0_6px_rgba(139,92,246,0.5)]`}
                    style={{ left: `calc(${pct(currentTime)}% - 0.5px)` }}
                />
                <div
                    data-crop-handle="start"
                    role="slider"
                    aria-label={tUi("起点")}
                    className={`absolute top-0 bottom-0 z-20 w-3 cursor-ew-resize touch-none ${handleColor} opacity-90`}
                    style={{ left: `calc(${pct(startTime)}% - 6px)` }}
                    onPointerDown={(e) => beginDrag('start', e)}
                />
                <div
                    data-crop-handle="end"
                    role="slider"
                    aria-label={tUi("终点")}
                    className={`absolute top-0 bottom-0 z-20 w-3 cursor-ew-resize touch-none ${handleColor} opacity-90`}
                    style={{ left: `calc(${pct(endTime)}% - 6px)` }}
                    onPointerDown={(e) => beginDrag('end', e)}
                />
            </div>

            <div
                className={`flex shrink-0 items-center justify-center px-2 pb-2 pt-0.5 ${
                    isDark ? 'text-zinc-400' : 'text-zinc-600'
                }`}
            >
                <span className="font-mono text-[10px] tabular-nums">
                    {formatTime(startTime)} – {formatTime(endTime)}
                    <span className={`mx-1.5 ${isDark ? 'text-zinc-600' : 'text-zinc-400'}`}>·</span>
                    {formatTime(currentTime)} / {formatTime(duration)}
                </span>
            </div>
        </div>
    );
};

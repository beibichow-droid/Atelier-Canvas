import React, { useRef, useState, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import { Play, Pause } from 'lucide-react';
import { getInputImageAudioFormatLabel, readAudioElementDurationSeconds, isSunoStreamingAudioUrl } from '../../utils/inputImageAudioStrip';
import { notifyAudioPause, requestAudioPlay } from '../../utils/audioPlaybackMutex';
import {
    decodeWaveformPeaksWithDuration,
    fallbackPeaks,
    getCachedWaveformPeaks,
    normalizePeaksForDisplay,
    waveformPeakDynamicRange,
} from '../../utils/audioWaveformPeaks';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export const WAVE_BAR_COUNT = 72;
export const WAVE_BAR_PX = 8;
const WAVE_BAR_GAP_PX = 5;
export const WAVE_BAR_RADIUS_PX = 4;
export const WAVE_PLACEHOLDER_AMP = 0.05;
const WAVE_DRAG_THRESHOLD_PX = 3;
const MOMENTUM_FRICTION = 0.97;
const MOMENTUM_MIN_VELOCITY = 0.05;
const MOMENTUM_MAX_VELOCITY = 5;
export const WAVE_STEP_PX = WAVE_BAR_PX + WAVE_BAR_GAP_PX;
const WAVE_GRAD_DIM = 'var(--studio-audio-wave-dim, rgba(153,153,153,0.6))';
const WAVE_GRAD_LIT = 'var(--studio-audio-wave, #ffffff)';
const WAVE_PLAYHEAD = '#38bdf8';

function formatClock(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
    const total = Math.floor(seconds);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** 波形条：奇偶条翻转渐变方向。 */
export function waveBarFill(odd: boolean, isDark: boolean): string {
    const dim = isDark ? WAVE_GRAD_DIM : 'var(--studio-content-text-2, #737373)';
    const lit = isDark ? WAVE_GRAD_LIT : 'var(--studio-content-text-3, #a3a3a3)';
    return odd
        ? `linear-gradient(to bottom, ${lit}, ${dim})`
        : `linear-gradient(to bottom, ${dim}, ${lit})`;
}

export function waveBarOpacity(amp: number, played: boolean, isDark: boolean): number {
    return (played ? 1 : isDark ? 0.25 : 0.4) * (0.4 + amp * 0.6);
}

/** 波形交错：每 5 根压矮第 3、第 5 根。 */
export function waveBarDisplayAmp(base: number, index: number): number {
    let amp = Math.max(0, base);
    const slot = Math.abs(index) % 5;
    if (slot === 2) amp *= 0.3;
    else if (slot === 4) amp *= 0.6;
    return amp;
}

export const SeekIcon: React.FC<{ direction: 'back' | 'forward' }> = ({ direction }) => { useUiLanguage(); return ((
    <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden
        style={direction === 'forward' ? { transform: 'scaleX(-1)' } : undefined}
    >
        <path
            d="M11.5 6.375c0-.371-.067-.734-.193-1.042-.126-.308-.305-.548-.515-.69-.209-.142-.44-.179-.663-.107-.222.072-.427.251-.587.513L6.1 10.674c-.215.352-.336.829-.336 1.326s.121.974.336 1.326l3.442 5.625c.16.262.365.441.587.513.223.072.454.035.663-.107.21-.142.389-.382.515-.69.126-.308.193-.671.193-1.042V6.375Z"
            fill="currentColor"
        />
        <path
            d="M17.235 6.375c0-.371-.067-.734-.193-1.042-.126-.308-.305-.548-.515-.69-.21-.142-.44-.179-.663-.107-.222.072-.427.251-.587.513l-3.441 5.625c-.215.352-.336.829-.336 1.326s.121.974.336 1.326l3.441 5.625c.16.262.365.441.587.513.223.072.453.035.663-.107.21-.142.389-.382.515-.69.126-.308.193-.671.193-1.042V6.375Z"
            fill="currentColor"
        />
    </svg>
)); };

interface AudioStripPlayerProps {
    audioUrl: string;
    /** 波形解码用稳定远程 URL（优先于 audioUrl，避免失效 blob 导致假波形） */
    waveformSourceUrl?: string;
    isDark: boolean;
    title?: string;
    fileName?: string;
    /** 格式转换后写入 settings，优先于 URL/文件名推断 */
    formatLabel?: string;
    /** 右下角展示文案（如歌曲名）；有值时优先于 formatLabel */
    cornerLabel?: string;
    /** API 回传时长（秒），在远程 URL 元数据/CORS 未就绪前先显示 */
    initialDuration?: number;
    /** 探测/播放得到总时长后回写节点 settings */
    onDurationResolved?: (seconds: number) => void;
    /** 全画布互斥播放 id，建议传节点 id */
    playbackId?: string;
    className?: string;
    playbackRate?: number;
}

export const AudioStripPlayer: React.FC<AudioStripPlayerProps> = ({
    audioUrl,
    waveformSourceUrl,
    isDark,
    fileName,
    formatLabel: formatLabelOverride,
    cornerLabel,
    initialDuration,
    onDurationResolved,
    playbackId,
    className = '',
    playbackRate = 1,
}) => {
    useUiLanguage();
    const audioRef = useRef<HTMLMediaElement>(null);
    const waveRef = useRef<HTMLDivElement>(null);
    const barTrackRef = useRef<HTMLDivElement>(null);
    const wavePointerRef = useRef({
        active: false,
        moved: false,
        pointerId: -1,
        x: 0,
        startTime: 0,
        velocity: 0,
    });
    const momentumRafRef = useRef(0);
    const pauseFromMutexRef = useRef(() => {});
    const playbackKey = playbackId || audioUrl;
    const trackHeightRef = useRef(0);
    const trackWidthRef = useRef(0);
    const peaksRef = useRef<number[]>([]);
    const peakTimeRef = useRef(0);
    const decodedDurationRef = useRef(0);
    const stableDurationRef = useRef(
        initialDuration && initialDuration > 0 ? initialDuration : 0,
    );
    const lastAudioUrlRef = useRef(audioUrl);
    const currentTimeRef = useRef(0);
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(() =>
        initialDuration && initialDuration > 0 ? initialDuration : 0,
    );
    const [peaks, setPeaks] = useState<number[]>(() =>
        normalizePeaksForDisplay(
            getCachedWaveformPeaks(audioUrl, WAVE_BAR_COUNT) ?? fallbackPeaks(audioUrl, WAVE_BAR_COUNT),
        ),
    );
    const [trackHeight, setTrackHeight] = useState(0);
    const [trackWidth, setTrackWidth] = useState(0);
    peaksRef.current = peaks;
    currentTimeRef.current = currentTime;

    const waveformUrl = useMemo(() => {
        const remote = (waveformSourceUrl || '').trim();
        if (remote.startsWith('http://') || remote.startsWith('https://')) return remote;
        if (audioUrl.startsWith('http://') || audioUrl.startsWith('https://')) return audioUrl;
        return '';
    }, [waveformSourceUrl, audioUrl]);

    const clampPlayhead = useCallback((t: number): number => {
        const cap = decodedDurationRef.current;
        if (cap > 0 && !isSunoStreamingAudioUrl(audioUrl) && t > cap + 0.05) {
            const audio = audioRef.current;
            if (audio && !audio.paused) {
                audio.pause();
                setIsPlaying(false);
            }
            return cap;
        }
        return t;
    }, [audioUrl]);

    const applyDuration = useCallback((seconds: number, source: 'decode' | 'other' = 'other') => {
        if (!Number.isFinite(seconds) || seconds <= 0) return;
        const url = waveformUrl || audioUrl;
        const streaming = isSunoStreamingAudioUrl(url);
        const current = stableDurationRef.current;
        if (source === 'decode') {
            decodedDurationRef.current = seconds;
            if (streaming && current > 0 && seconds + 0.5 < current) return;
            stableDurationRef.current = streaming ? Math.max(current, seconds) : seconds;
        } else if (decodedDurationRef.current > 0 && !streaming && seconds > decodedDurationRef.current + 1) {
            return;
        } else {
            stableDurationRef.current = Math.max(current, seconds);
        }
        setDuration(stableDurationRef.current);
        onDurationResolved?.(stableDurationRef.current);
    }, [onDurationResolved, waveformUrl, audioUrl]);

    const resolveDuration = useCallback(
        (audio?: HTMLAudioElement | null): number => {
            const url = waveformUrl || audioUrl;
            const streaming = isSunoStreamingAudioUrl(url);
            if (!streaming && decodedDurationRef.current > 0) {
                return decodedDurationRef.current;
            }
            const candidates: number[] = [];
            if (stableDurationRef.current > 0) candidates.push(stableDurationRef.current);
            if (initialDuration && initialDuration > 0) candidates.push(initialDuration);
            if (decodedDurationRef.current > 0) candidates.push(decodedDurationRef.current);
            if (audio) {
                const fromEl = readAudioElementDurationSeconds(audio);
                if (fromEl && fromEl > 0) candidates.push(fromEl);
            }
            const resolved = candidates.length ? Math.max(...candidates) : 0;
            if (resolved > 0) stableDurationRef.current = resolved;
            return resolved;
        },
        [initialDuration, waveformUrl, audioUrl],
    );

    const formatLabel = useMemo(
        () => getInputImageAudioFormatLabel(audioUrl, fileName, formatLabelOverride),
        [audioUrl, fileName, formatLabelOverride]
    );

    const cornerText = (cornerLabel || '').trim() || formatLabel;

    const displayPeaks = useMemo(() => normalizePeaksForDisplay(peaks), [peaks]);

    const applyPeaks = useCallback((next: number[]) => {
        const normalized = normalizePeaksForDisplay(next);
        const nextRange = waveformPeakDynamicRange(normalized);
        const curRange = waveformPeakDynamicRange(peaksRef.current);
        if (nextRange >= curRange * 0.45 || nextRange > 0.12 || curRange < 0.08) {
            setPeaks(normalized);
        }
    }, []);

    useLayoutEffect(() => {
        const el = barTrackRef.current || waveRef.current;
        if (!el) return;
        const syncSize = () => {
            const h = el.clientHeight;
            const w = el.clientWidth;
            if (h > 0) {
                trackHeightRef.current = h;
                setTrackHeight(h);
            }
            if (w > 0) {
                trackWidthRef.current = w;
                setTrackWidth(w);
            }
        };
        syncSize();
        const ro = new ResizeObserver(() => syncSize());
        ro.observe(el);
        return () => ro.disconnect();
    }, [audioUrl]);

    useEffect(() => {
        let cancelled = false;
        const sourceUrl = waveformUrl;
        if (!sourceUrl) {
            if (waveformPeakDynamicRange(peaksRef.current) < 0.08) {
                applyPeaks(fallbackPeaks(audioUrl || 'audio', WAVE_BAR_COUNT));
            }
            return;
        }

        const cached = getCachedWaveformPeaks(sourceUrl, WAVE_BAR_COUNT);
        if (cached) {
            applyPeaks(cached);
        }

        const tryDecode = async (attempt = 0) => {
            const decoded = await decodeWaveformPeaksWithDuration(sourceUrl, WAVE_BAR_COUNT);
            if (cancelled) return;
            if (decoded?.peaks.length) {
                setPeaks(normalizePeaksForDisplay(decoded.peaks));
                if (decoded.durationSeconds > 0) {
                    decodedDurationRef.current = decoded.durationSeconds;
                    applyDuration(decoded.durationSeconds, 'decode');
                }
                return;
            }
            if (attempt < 2) {
                await new Promise((resolve) => setTimeout(resolve, 1200 * (attempt + 1)));
                if (!cancelled) await tryDecode(attempt + 1);
                return;
            }
            if (waveformPeakDynamicRange(peaksRef.current) < 0.08) {
                applyPeaks(fallbackPeaks(sourceUrl, WAVE_BAR_COUNT));
            }
        };

        void tryDecode();
        return () => {
            cancelled = true;
        };
    }, [waveformUrl, audioUrl, applyPeaks, applyDuration]);

    useEffect(() => {
        const urlChanged = lastAudioUrlRef.current !== audioUrl;
        lastAudioUrlRef.current = audioUrl;
        if (urlChanged) {
            peakTimeRef.current = 0;
            setCurrentTime(0);
            decodedDurationRef.current = 0;
            if (!(initialDuration && initialDuration > 0)) {
                stableDurationRef.current = 0;
            }
        }
        if (initialDuration && initialDuration > 0) {
            const streaming = isSunoStreamingAudioUrl(waveformUrl || audioUrl);
            if (!streaming && (stableDurationRef.current <= 0 || initialDuration + 0.8 < stableDurationRef.current)) {
                stableDurationRef.current = initialDuration;
                setDuration(initialDuration);
            } else {
                applyDuration(initialDuration);
            }
        } else if (stableDurationRef.current > 0) {
            setDuration(stableDurationRef.current);
        }
    }, [audioUrl, initialDuration, applyDuration, waveformUrl]);

    useEffect(() => {
        const probeUrl = waveformUrl || audioUrl;
        if (!/^https?:\/\//i.test(probeUrl)) return;
        let cancelled = false;
        void import('../../utils/inputImageAudioStrip').then(({ probeAudioDurationSeconds }) =>
            probeAudioDurationSeconds(probeUrl).then((d) => {
                if (!cancelled && d && d > 0) {
                    const current = stableDurationRef.current;
                    if (!current || d > current + 0.5) applyDuration(d);
                }
            }),
        );
        return () => {
            cancelled = true;
        };
    }, [audioUrl, waveformUrl, applyDuration]);

    useEffect(() => {
        const audio = audioRef.current;
        if (!audio) return;

        const updateTime = () => {
            const t = clampPlayhead(audio.currentTime);
            setCurrentTime(t);
            if (t > peakTimeRef.current) peakTimeRef.current = t;
            const fromEl = readAudioElementDurationSeconds(audio);
            if (fromEl && fromEl > 0) applyDuration(fromEl);
        };
        const updateDuration = () => {
            const inferred = resolveDuration(audio);
            if (inferred > 0) applyDuration(inferred);
        };
        const handleEnded = () => {
            setIsPlaying(false);
            notifyAudioPause(playbackKey);
        };
        const handleError = () => {
            const inferred = resolveDuration(audio);
            if (inferred > 0) applyDuration(inferred);
        };

        audio.addEventListener('timeupdate', updateTime);
        audio.addEventListener('loadedmetadata', updateDuration);
        audio.addEventListener('durationchange', updateDuration);
        audio.addEventListener('progress', updateDuration);
        audio.addEventListener('ended', handleEnded);
        audio.addEventListener('error', handleError);
        updateDuration();

        return () => {
            audio.removeEventListener('timeupdate', updateTime);
            audio.removeEventListener('loadedmetadata', updateDuration);
            audio.removeEventListener('durationchange', updateDuration);
            audio.removeEventListener('progress', updateDuration);
            audio.removeEventListener('ended', handleEnded);
            audio.removeEventListener('error', handleError);
        };
    }, [audioUrl, initialDuration, resolveDuration, applyDuration, clampPlayhead, playbackKey]);

    useEffect(() => {
        const audio = audioRef.current;
        if (!audio || !isPlaying) return;
        let rafId = 0;
        const tick = () => {
            setCurrentTime(clampPlayhead(audio.currentTime));
            const fromEl = readAudioElementDurationSeconds(audio);
            if (fromEl && fromEl > 0) applyDuration(fromEl);
            rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
    }, [isPlaying, audioUrl, applyDuration, clampPlayhead]);

    useEffect(() => {
        const audio = audioRef.current;
        if (!audio) return;
        if (audioUrl) {
            audio.load();
        }
    }, [audioUrl]);

    useEffect(() => {
        const audio = audioRef.current;
        if (audio) audio.playbackRate = playbackRate;
    }, [playbackRate]);

    pauseFromMutexRef.current = () => {
        const audio = audioRef.current;
        if (audio && !audio.paused) audio.pause();
        setIsPlaying(false);
    };

    useEffect(() => {
        return () => {
            if (momentumRafRef.current) cancelAnimationFrame(momentumRafRef.current);
            pauseFromMutexRef.current();
            notifyAudioPause(playbackKey);
        };
    }, [playbackKey]);

    const stopPlayback = useCallback(() => {
        const audio = audioRef.current;
        if (audio && !audio.paused) audio.pause();
        setIsPlaying(false);
        notifyAudioPause(playbackKey);
    }, [playbackKey]);

    const startPlayback = useCallback(() => {
        const audio = audioRef.current;
        if (!audio) return;
        requestAudioPlay(playbackKey, () => pauseFromMutexRef.current());
        if (audio.duration && Number.isFinite(audio.duration) && audio.currentTime >= audio.duration - 0.05) {
            audio.currentTime = 0;
            setCurrentTime(0);
        }
        const p = audio.play();
        if (p && typeof p.then === 'function') {
            p.then(() => {
                setIsPlaying(true);
            }).catch((err) => {
                console.warn('[AudioStripPlayer] 播放失败，尝试重新加载后播放:', err);
                try {
                    audio.load();
                    void audio.play().then(() => setIsPlaying(true)).catch((e2) => {
                        console.error('[AudioStripPlayer] 重试播放仍失败:', e2);
                        setIsPlaying(false);
                        notifyAudioPause(playbackKey);
                    });
                } catch {
                    setIsPlaying(false);
                    notifyAudioPause(playbackKey);
                }
            });
        } else {
            setIsPlaying(!audio.paused);
        }
    }, [playbackKey]);

    const togglePlay = useCallback(
        (e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            if (isPlaying) stopPlayback();
            else startPlayback();
        },
        [isPlaying, startPlayback, stopPlayback],
    );

    const seekToRatio = useCallback(
        (ratio: number) => {
            const audio = audioRef.current;
            if (!audio || !duration) return;
            const t = Math.max(0, Math.min(1, ratio)) * duration;
            audio.currentTime = t;
            setCurrentTime(t);
        },
        [duration]
    );

    const seekBy = useCallback(
        (seconds: number) => (e: React.MouseEvent) => {
            e.stopPropagation();
            const audio = audioRef.current;
            if (!audio) return;
            const resolvedDuration = resolveDuration(audio);
            const nextTime = Math.max(
                0,
                Math.min(resolvedDuration || Number.POSITIVE_INFINITY, audio.currentTime + seconds),
            );
            audio.currentTime = nextTime;
            setCurrentTime(nextTime);
        },
        [resolveDuration],
    );

    const stripWidthPxForSeek = useCallback(() => {
        const barCount = Math.max(1, peaksRef.current.length || WAVE_BAR_COUNT);
        return Math.max(barCount - 1, 1) * WAVE_STEP_PX;
    }, []);

    const seekFromClientX = useCallback(
        (clientX: number) => {
            const el = waveRef.current;
            if (!el || duration <= 0) return;
            const rect = el.getBoundingClientRect();
            const style = window.getComputedStyle(el);
            const scaleX = el.clientWidth > 0 ? rect.width / el.clientWidth : 1;
            const padL = (Number.parseFloat(style.paddingLeft) || 0) * scaleX;
            const padR = (Number.parseFloat(style.paddingRight) || 0) * scaleX;
            const trackW = rect.width - padL - padR;
            if (trackW <= 0 || scaleX <= 0) return;
            const stripW = stripWidthPxForSeek();
            const clickRatio = (clientX - rect.left - padL) / trackW;
            const progressNow = Math.min(1, currentTimeRef.current / duration);
            seekToRatio(
                progressNow + ((clickRatio - 0.5) * trackW) / Math.max(stripW * scaleX, 1),
            );
        },
        [seekToRatio, duration, stripWidthPxForSeek]
    );

    const startMomentum = useCallback(() => {
        if (momentumRafRef.current) cancelAnimationFrame(momentumRafRef.current);
        let v = Math.max(-MOMENTUM_MAX_VELOCITY, Math.min(wavePointerRef.current.velocity, MOMENTUM_MAX_VELOCITY));
        if (Math.abs(v) < MOMENTUM_MIN_VELOCITY) return;
        const step = () => {
            v *= MOMENTUM_FRICTION;
            if (Math.abs(v) < MOMENTUM_MIN_VELOCITY) {
                momentumRafRef.current = 0;
                return;
            }
            const stripW = Math.max(stripWidthPxForSeek(), 1);
            const next = Math.max(0, Math.min(duration, currentTimeRef.current - (v / stripW) * duration));
            seekToRatio(duration > 0 ? next / duration : 0);
            momentumRafRef.current = requestAnimationFrame(step);
        };
        momentumRafRef.current = requestAnimationFrame(step);
    }, [duration, seekToRatio, stripWidthPxForSeek]);

    const handleWavePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        if (momentumRafRef.current) {
            cancelAnimationFrame(momentumRafRef.current);
            momentumRafRef.current = 0;
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        wavePointerRef.current = {
            active: true,
            moved: false,
            pointerId: e.pointerId,
            x: e.clientX,
            startTime: currentTime,
            velocity: 0,
        };
    }, [currentTime]);

    const handleWavePointerMove = useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            const st = wavePointerRef.current;
            if (!st.active || st.pointerId !== e.pointerId || duration <= 0) return;
            const el = waveRef.current;
            if (!el) return;
            const rect = el.getBoundingClientRect();
            const scaleX = el.clientWidth > 0 ? rect.width / el.clientWidth : 1;
            const localDx = (e.clientX - st.x) / Math.max(scaleX, 0.001);
            if (!st.moved && Math.abs(localDx) < WAVE_DRAG_THRESHOLD_PX) return;
            st.moved = true;
            st.velocity = localDx;
            e.preventDefault();
            e.stopPropagation();
            const nextTime = st.startTime - (localDx / Math.max(stripWidthPxForSeek(), 1)) * duration;
            seekToRatio(duration > 0 ? Math.max(0, Math.min(duration, nextTime)) / duration : 0);
        },
        [duration, seekToRatio, stripWidthPxForSeek],
    );

    const handleWavePointerUp = useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            const st = wavePointerRef.current;
            if (!st.active || st.pointerId !== e.pointerId) return;
            e.stopPropagation();
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
            }
            if (st.moved) startMomentum();
            else seekFromClientX(e.clientX);
            wavePointerRef.current = {
                active: false,
                moved: false,
                pointerId: -1,
                x: 0,
                startTime: 0,
                velocity: 0,
            };
        },
        [startMomentum, seekFromClientX]
    );

    const handleWavePointerCancel = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
        }
        wavePointerRef.current = {
            active: false,
            moved: false,
            pointerId: -1,
            x: 0,
            startTime: 0,
            velocity: 0,
        };
    }, []);

    const handleWaveKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            if (isPlaying) stopPlayback();
            else startPlayback();
            return;
        }
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        e.stopPropagation();
        const audio = audioRef.current;
        if (!audio || duration <= 0) return;
        const next = Math.max(0, Math.min(duration, audio.currentTime + (e.key === 'ArrowRight' ? 5 : -5)));
        audio.currentTime = next;
        setCurrentTime(next);
    }, [duration, isPlaying, startPlayback, stopPlayback]);

    const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;
    const timeLabel = `${formatClock(currentTime)}/${formatClock(duration)}`;
    const realCount = Math.max(1, displayPeaks.length);
    const viewW = trackWidthRef.current || trackWidth;
    const sidePad = Math.max(8, Math.ceil((Math.max(viewW, 260) / 2) / WAVE_STEP_PX) + 2);
    const totalCount = sidePad + realCount + sidePad;
    const stripWidthPx = totalCount * WAVE_STEP_PX - WAVE_BAR_GAP_PX;
    const stripTransform = `translateX(${-(sidePad * WAVE_STEP_PX + progress * Math.max(realCount - 1, 0) * WAVE_STEP_PX)}px)`;
    const barTrackHeight = trackHeightRef.current || trackHeight;

    const renderWaveBars = (played: boolean) => {
        const items: React.ReactNode[] = [];
        for (let i = 0; i < totalCount; i++) {
            const logical = i - sidePad;
            const inAudio = logical >= 0 && logical < realCount;
            const amp = waveBarDisplayAmp(
                inAudio ? displayPeaks[logical] ?? WAVE_PLACEHOLDER_AMP : WAVE_PLACEHOLDER_AMP,
                logical,
            );
            const h = Math.max(2, Math.round(amp * (barTrackHeight || 120) * 0.8));
            const odd = Math.abs(logical) % 2 === 1;
            items.push(
                <div
                    key={i}
                    className="shrink-0 self-center"
                    style={{
                        width: WAVE_BAR_PX,
                        height: `${h}px`,
                        minHeight: 2,
                        marginRight: i === totalCount - 1 ? 0 : WAVE_BAR_GAP_PX,
                        borderRadius: WAVE_BAR_RADIUS_PX,
                        background: waveBarFill(odd, isDark),
                        opacity: waveBarOpacity(amp, played, isDark),
                    }}
                />,
            );
        }
        return items;
    };

    const cardBg = isDark
        ? 'border-white/10 bg-[#1f1f1f]'
        : 'border-black/10 bg-[#f3f3f3]';
    const waveSurface = `var(--design-surface, ${isDark ? '#1f1f1f' : '#f3f3f3'})`;
    const waveMask = `linear-gradient(to right, ${waveSurface} 0%, transparent 15%, transparent 85%, ${waveSurface} 100%)`;
    const playheadColor = `var(--studio-design-accent, ${isDark ? WAVE_PLAYHEAD : '#0284c7'})`;

    return (
        <div
            className={`group/audio relative flex h-full min-h-0 w-full flex-col ${className}`}
            data-playing={isPlaying ? 'true' : 'false'}
            onDoubleClick={(e) => e.stopPropagation()}
        >
            <video
                ref={audioRef as React.RefObject<HTMLVideoElement>}
                src={audioUrl || undefined}
                preload="auto"
                playsInline
                style={{
                    position: 'absolute',
                    width: 1,
                    height: 1,
                    opacity: 0.01,
                    pointerEvents: 'none',
                    zIndex: -1,
                }}
            />

            <div
                data-node-edge-chrome="true"
                data-audio-strip-surface
                aria-label={tUi("音频播放器 {0}", cornerText)}
                className={`relative flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border ${cardBg}`}
            >
                <div className="relative mt-4 flex min-h-0 w-full flex-1 items-center justify-center">
                    <div
                        className="pointer-events-none absolute inset-0 z-20"
                        style={{ background: waveMask }}
                    />
                    <div
                        ref={waveRef}
                        role="slider"
                        aria-label="Audio waveform scrubber"
                        aria-valuemin={0}
                        aria-valuemax={duration || 0}
                        aria-valuenow={currentTime}
                        tabIndex={0}
                        data-audio-strip-waveform
                        className="relative z-10 h-[120px] w-full cursor-grab touch-none select-none overflow-visible px-4 active:cursor-grabbing"
                        onPointerDown={handleWavePointerDown}
                        onPointerMove={handleWavePointerMove}
                        onPointerUp={handleWavePointerUp}
                        onPointerCancel={handleWavePointerCancel}
                        onKeyDown={handleWaveKeyDown}
                    >
                        <div
                            ref={barTrackRef}
                            aria-hidden
                            className="pointer-events-none absolute inset-0 overflow-hidden"
                        >
                            <div
                                className="absolute inset-y-0 left-1/2 flex will-change-transform items-center"
                                style={{
                                    width: stripWidthPx,
                                    transform: stripTransform,
                                }}
                            >
                                {renderWaveBars(false)}
                            </div>
                            <div
                                className="absolute inset-0 overflow-hidden"
                                style={{ clipPath: 'inset(0 50% 0 0)' }}
                            >
                                <div
                                    className="absolute inset-y-0 left-1/2 flex will-change-transform items-center"
                                    style={{
                                        width: stripWidthPx,
                                        transform: stripTransform,
                                    }}
                                >
                                    {renderWaveBars(true)}
                                </div>
                            </div>
                        </div>
                        <div
                            className="group/head absolute inset-y-[10%] left-1/2 z-30 flex -translate-x-1/2 cursor-pointer flex-col items-center px-1"
                            aria-hidden
                        >
                            <svg width="10" height="6" viewBox="0 0 10 6" className="shrink-0">
                                <path d="M0 0h10L5 6z" fill={playheadColor} />
                            </svg>
                            <div
                                className="w-0.5 flex-1 rounded-full transition-[width] duration-150 group-hover/head:w-1"
                                style={{ backgroundColor: playheadColor }}
                            />
                            <div
                                className={`pointer-events-none absolute left-1/2 top-full mt-1 flex -translate-x-1/2 flex-col items-center transition-opacity duration-150 ${
                                    isPlaying ? 'opacity-100' : 'opacity-0 group-hover/head:opacity-100'
                                }`}
                            >
                                <svg width="8" height="4" viewBox="0 0 8 4" className="-mb-px">
                                    <path d="M0 4L4 0l4 4z" fill={playheadColor} />
                                </svg>
                                <span
                                    className="whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium text-white tabular-nums"
                                    style={{ backgroundColor: playheadColor, color: 'var(--studio-design-on-accent, white)' }}
                                >
                                    {timeLabel}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="flex shrink-0 cursor-default select-none flex-col items-center justify-end gap-2 pb-4 pt-2">
                    <div className="flex items-center justify-center gap-6">
                        <button
                            type="button"
                            data-audio-strip-interactive="skip-back"
                            onClick={seekBy(-10)}
                            onPointerDown={(e) => e.stopPropagation()}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`flex h-6 w-6 items-center justify-center transition-colors ${
                                isDark ? 'text-[#808080] hover:text-white/90' : 'text-zinc-500 hover:text-zinc-900'
                            }`}
                            aria-label="rewind 10s"
                            title={tUi("后退 10 秒")}
                        >
                            <SeekIcon direction="back" />
                        </button>
                        <button
                            type="button"
                            data-audio-strip-interactive="play"
                            onClick={togglePlay}
                            onPointerDown={(e) => e.stopPropagation()}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                                isDark
                                    ? 'bg-[#e5e5e5] text-[#1a1a1a] hover:bg-white'
                                    : 'bg-zinc-900 text-white hover:bg-black'
                            }`}
                            title={isPlaying ? tUi("暂停") : tUi("播放")}
                            aria-label={isPlaying ? 'pause' : 'play'}
                        >
                            {isPlaying ? (
                                <Pause size={16} fill="currentColor" />
                            ) : (
                                <Play size={16} className="ml-0.5" fill="currentColor" />
                            )}
                        </button>
                        <button
                            type="button"
                            data-audio-strip-interactive="skip-forward"
                            onClick={seekBy(10)}
                            onPointerDown={(e) => e.stopPropagation()}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`flex h-6 w-6 items-center justify-center transition-colors ${
                                isDark ? 'text-[#808080] hover:text-white/90' : 'text-zinc-500 hover:text-zinc-900'
                            }`}
                            aria-label="fast forward 10s"
                            title={tUi("前进 10 秒")}
                        >
                            <SeekIcon direction="forward" />
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

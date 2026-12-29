import React, { useState, useRef, useEffect } from 'react';
import {
    Scissors,
    ArrowLeftRight,
    Download,
    Loader2,
} from 'lucide-react';
import { canvasFloatToolbarBtnClass, canvasFloatToolbarClass, canvasFloatToolbarDividerClass } from '../../utils/selectionFrameStyles';
import { convertAudioUrlToMp3 } from '../../utils/audioToMp3';
import { showAppToast } from '../../utils/appToastBridge';
import { CanvasPinTrigger } from '../Canvas/pin/CanvasPinTrigger';
import { isPinnableNode, parseColorPins } from '../../utils/canvasColorPins';
import type { CanvasNode } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const FORMAT_OPTIONS = ['MP3', 'WAV'] as const;

type FormatOption = (typeof FORMAT_OPTIONS)[number];

interface InputImageAudioToolbarProps {
    isDark: boolean;
    audioUrl: string;
    playbackRate: number;
    onPlaybackRateChange: (rate: number) => void;
    onCropClick: () => void;
    onFormatConverted: (blob: Blob, format: FormatOption) => void;
    onDownload: () => void;
    node?: CanvasNode;
}

/** 与图片输入顶栏一致：input-node-fast-tooltip 圆形径向底 */
function IconToolBtn({
    isDark,
    active,
    onClick,
    children,
    title,
}: {
    isDark: boolean;
    active?: boolean;
    onClick: (e: React.MouseEvent) => void;
    children: React.ReactNode;
    title?: string;
}) {
    useUiLanguage();
    return (
        <button
            type="button"
            title={title}
            data-tip={title}
            data-toolbar-active={active ? 'true' : undefined}
            onClick={onClick}
            onMouseDown={(e) => e.stopPropagation()}
            className={canvasFloatToolbarBtnClass(isDark, !!active, 'shrink-0')}
        >
            {children}
        </button>
    );
}

export const InputImageAudioToolbar: React.FC<InputImageAudioToolbarProps> = ({
    isDark,
    audioUrl,
    playbackRate,
    onPlaybackRateChange,
    onCropClick,
    onFormatConverted,
    onDownload,
    node,
}) => {
    useUiLanguage();
    const [formatOpen, setFormatOpen] = useState(false);
    const [busy, setBusy] = useState<'format' | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const close = (e: MouseEvent) => {
            if (!rootRef.current?.contains(e.target as Node)) {
                setFormatOpen(false);
            }
        };
        window.addEventListener('mousedown', close);
        return () => window.removeEventListener('mousedown', close);
    }, []);

    const cycleSpeed = (e: React.MouseEvent) => {
        e.stopPropagation();
        const idx = SPEED_OPTIONS.indexOf(playbackRate as (typeof SPEED_OPTIONS)[number]);
        const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
        onPlaybackRateChange(next);
    };

    const handleFormat = async (fmt: FormatOption) => {
        setFormatOpen(false);
        setBusy('format');
        try {
            if (fmt === 'MP3') {
                const mp3 = await convertAudioUrlToMp3(audioUrl);
                if (!mp3) {
                    showAppToast('error', '转换为 MP3 失败，请检查音频是否可播放');
                    return;
                }
                onFormatConverted(mp3, 'MP3');
                showAppToast('success', '已转换为 MP3');
            } else {
                const res = await fetch(audioUrl);
                const blob = await res.blob();
                onFormatConverted(blob, 'WAV');
                showAppToast('success', '已转换为 WAV');
            }
        } catch {
            showAppToast('error', '格式转换失败');
        } finally {
            setBusy(null);
        }
    };

    const speedLabel =
        playbackRate === 1 ? '1x' : `${playbackRate % 1 === 0 ? playbackRate : playbackRate.toFixed(2).replace(/\.?0+$/, '')}x`;

    return (
        <div ref={rootRef} onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
            <div
                className={canvasFloatToolbarClass(isDark)}
                data-input-image-audio-toolbar
                data-canvas-pin-toolbar=""
                data-canvas-float-toolbar=""
            >
                <IconToolBtn isDark={isDark} title={tUi("播放速度 {0}（点击切换）", speedLabel)} onClick={cycleSpeed}>
                    <span className="text-[11px] font-semibold tabular-nums">{speedLabel}</span>
                </IconToolBtn>

                <IconToolBtn isDark={isDark} title={tUi("音频裁剪")} onClick={(e) => { e.stopPropagation(); onCropClick(); }}>
                    <Scissors size={16} />
                </IconToolBtn>

                <div className="relative flex items-center">
                    <IconToolBtn
                        isDark={isDark}
                        active={formatOpen}
                        title={tUi("格式转换")}
                        onClick={(e) => {
                            e.stopPropagation();
                            setFormatOpen((v) => !v);
                        }}
                    >
                        {busy === 'format' ? (
                            <Loader2 size={16} className="animate-spin" />
                        ) : (
                            <ArrowLeftRight size={16} />
                        )}
                    </IconToolBtn>
                    {formatOpen ? (
                        <div
                            className={`absolute left-1/2 top-full z-[130] mt-1 min-w-[64px] -translate-x-1/2 rounded-lg border py-1 shadow-xl ${
                                isDark ? 'border-zinc-700 bg-zinc-900' : 'border-zinc-200 bg-white'
                            }`}
                        >
                            {FORMAT_OPTIONS.map((fmt) => (
                                <button
                                    key={fmt}
                                    type="button"
                                    title={tUi("转为 {0}", fmt)}
                                    className={`block w-full px-3 py-1.5 text-center text-[10px] font-semibold tracking-wide ${
                                        isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-zinc-700 hover:bg-zinc-50'
                                    }`}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        void handleFormat(fmt);
                                    }}
                                >
                                    {fmt}
                                </button>
                            ))}
                        </div>
                    ) : null}
                </div>

                <IconToolBtn isDark={isDark} title={tUi("下载 MP3")} onClick={(e) => { e.stopPropagation(); onDownload(); }}>
                    <Download size={16} />
                </IconToolBtn>

                {node && isPinnableNode(node) ? (
                    <>
                        <div
                            data-toolbar-divider=""
                            className={canvasFloatToolbarDividerClass(isDark)}
                        />
                        <CanvasPinTrigger
                            nodeIds={[node.id]}
                            pins={parseColorPins(node)}
                            isDark={isDark}
                            size="compact"
                        />
                    </>
                ) : null}
            </div>
        </div>
    );
};

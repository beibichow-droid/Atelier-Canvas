import { memo, useCallback, useEffect, useRef } from 'react';
import { Loader2, Mic } from 'lucide-react';
import { toastError } from '../../utils/toastStore';
import { appendVoiceTranscriptToPrompt } from './appendVoiceText';
import {
    bindVoiceTarget,
    cancelVoiceRecording,
    startVoiceRecording,
    stopVoiceRecording,
} from './voiceInputRuntime';
import { getVoiceStatus, useVoiceSession } from './voiceInputStore';
import { VoiceWaveform } from './VoiceWaveform';
import './voiceInput.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export type VoiceInputControlProps = {
    nodeId: string;
    value: string;
    onChange: (next: string) => void;
    isDark: boolean;
    disabled?: boolean;
    className?: string;
    /** 可选：自定义转写，替代默认的浏览器识别 / Whisper。 */
    transcribe?: (file: File, signal?: AbortSignal) => Promise<string>;
};

export const VoiceInputControl = memo(function VoiceInputControl({
    nodeId,
    value,
    onChange,
    isDark,
    disabled = false,
    className = '',
    transcribe,
}: VoiceInputControlProps) {
    useUiLanguage();
    const session = useVoiceSession(nodeId);
    const expanded = session.status !== 'idle';
    const valueRef = useRef(value);
    valueRef.current = value;
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;

    const handleResult = useCallback((text: string) => {
        appendVoiceTranscriptToPrompt(nodeId, text, valueRef.current, onChangeRef.current);
    }, [nodeId]);

    const handleError = useCallback((err: Error) => {
        toastError(err.message || '语音输入失败');
    }, []);

    useEffect(
        () => bindVoiceTarget(nodeId, { onResult: handleResult, onError: handleError, transcribe }),
        [handleError, handleResult, nodeId, transcribe],
    );

    useEffect(() => () => {
        if (getVoiceStatus(nodeId) !== 'idle') cancelVoiceRecording(nodeId);
    }, [nodeId]);

    useEffect(() => {
        if (!expanded) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.stopPropagation();
                event.preventDefault();
                cancelVoiceRecording(nodeId);
                return;
            }
            if (
                event.key.toLowerCase() === 'v' &&
                !event.ctrlKey &&
                !event.metaKey &&
                !event.altKey &&
                session.status === 'recording'
            ) {
                event.stopPropagation();
                event.preventDefault();
                stopVoiceRecording(nodeId);
            }
        };
        document.addEventListener('keydown', onKey, true);
        return () => document.removeEventListener('keydown', onKey, true);
    }, [expanded, nodeId, session.status]);

    const ghostClass = `inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent shadow-none ${
        disabled
            ? isDark
                ? 'cursor-not-allowed text-white/35'
                : 'cursor-not-allowed text-zinc-400'
            : isDark
              ? 'text-white/70 hover:bg-white/[0.06] hover:text-white'
              : 'text-zinc-600 hover:bg-black/[0.05] hover:text-zinc-900'
    }`;

    return (
        <div
            className={`voice-input-control ${className}`}
            data-expanded={expanded ? 'true' : 'false'}
            data-divider="true"
            data-voice-input-control
            onMouseDown={(e) => e.stopPropagation()}
        >
            <button
                type="button"
                title={expanded ? undefined : tUi("语音输入")}
                aria-label={tUi("语音输入")}
                disabled={disabled || expanded}
                className={`${ghostClass} ${expanded ? 'pointer-events-none opacity-0' : ''}`}
                onClick={(e) => {
                    e.stopPropagation();
                    if (disabled || expanded) return;
                    startVoiceRecording(nodeId);
                }}
            >
                <Mic size={14} />
            </button>

            {session.status === 'recording' ? (
                <>
                    <VoiceWaveform analyserNode={session.analyserNode} className="mx-1" />
                    <button
                        type="button"
                        title={tUi("完成语音输入")}
                        className="voice-input-action"
                        onClick={(e) => {
                            e.stopPropagation();
                            stopVoiceRecording(nodeId);
                        }}
                    >
                        {tUi("完成")}</button>
                </>
            ) : null}

            {session.status === 'processing' ? (
                <>
                    <Loader2 size={14} className="voice-input-spinner" />
                    <span className="voice-input-breathing px-1 text-[11px] whitespace-nowrap opacity-80">
                        {tUi("识别中")}</span>
                </>
            ) : null}

            {expanded ? (
                <button
                    type="button"
                    title={tUi("取消")}
                    className="voice-input-action opacity-70"
                    onClick={(e) => {
                        e.stopPropagation();
                        cancelVoiceRecording(nodeId);
                    }}
                >
                    {tUi("取消")}</button>
            ) : null}
        </div>
    );
});

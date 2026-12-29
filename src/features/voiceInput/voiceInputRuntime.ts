import { toastError } from '../../utils/toastStore';
import { acquireMicrophoneStream, explainMicrophoneError } from './microphoneAccess';
import { startBrowserSpeechRecognition, transcribeVoiceRecording } from './voiceAsr';
import {
    getActiveVoiceNodeId,
    getVoiceStatus,
    resetVoiceSession,
    setVoiceSession,
} from './voiceInputStore';

export type VoiceTargetHandlers = {
    onResult: (text: string) => void;
    onError?: (err: Error) => void;
    /** 可选：替代默认的浏览器识别 / Whisper 转写（如官渠 DeepSeek ASR）。 */
    transcribe?: (file: File, signal?: AbortSignal) => Promise<string>;
};

const MIME_CANDIDATES = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/mpeg',
    'audio/wav',
];

const EXT_BY_MIME: Record<string, string> = {
    'audio/webm': 'webm',
    'audio/mp4': 'mp4',
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/wav': 'wav',
    'audio/x-m4a': 'm4a',
};

const handlersByNode = new Map<string, VoiceTargetHandlers>();

let activeNodeId: string | null = null;
let starting = false;
let startGeneration = 0;
let stream: MediaStream | null = null;
let audioCtx: AudioContext | null = null;
let recorder: MediaRecorder | null = null;
let chunks: Blob[] = [];
let mime = 'audio/webm';
let abortCtrl: AbortController | null = null;
let browserSpeech: ReturnType<typeof startBrowserSpeechRecognition> | null = null;

function pickMime(): string {
    if (typeof MediaRecorder === 'undefined') {
        throw new Error('当前环境不支持录音');
    }
    const found = MIME_CANDIDATES.find((item) => MediaRecorder.isTypeSupported(item));
    if (!found) throw new Error('当前环境不支持录音');
    return found;
}

function playVoiceSfx(kind: 'on' | 'off'): void {
    try {
        const Ctx = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = kind === 'on' ? 880 : 520;
        gain.gain.value = 0.045;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.07);
        osc.onended = () => {
            void ctx.close();
        };
    } catch {
        /* ignore */
    }
}

function cleanupHardware(): void {
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    if (audioCtx) {
        void audioCtx.close();
        audioCtx = null;
    }
    recorder = null;
    chunks = [];
}

function emitError(nodeId: string, err: Error): void {
    handlersByNode.get(nodeId)?.onError?.(err);
}

export function bindVoiceTarget(nodeId: string, handlers: VoiceTargetHandlers): () => void {
    handlersByNode.set(nodeId, handlers);
    return () => {
        if (handlersByNode.get(nodeId) === handlers) {
            handlersByNode.delete(nodeId);
        }
    };
}

export function startVoiceRecording(nodeId: string): void {
    void startVoiceRecordingAsync(nodeId);
}

async function startVoiceRecordingAsync(nodeId: string): Promise<void> {
    const busyId = getActiveVoiceNodeId();
    if (busyId && busyId !== nodeId) {
        cancelVoiceRecording(busyId);
    }
    if (getVoiceStatus(nodeId) !== 'idle' || starting) return;
    if (!handlersByNode.has(nodeId)) {
        toastError('请先打开该节点的提示词栏再使用语音输入');
        return;
    }
    starting = true;
    const generation = startGeneration;
    try {
        const nextStream = await acquireMicrophoneStream();
        if (generation !== startGeneration || getVoiceStatus(nodeId) !== 'idle' || !handlersByNode.has(nodeId)) {
            nextStream.getTracks().forEach((track) => track.stop());
            return;
        }
        stream = nextStream;
        const ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.minDecibels = -90;
        analyser.maxDecibels = -10;
        analyser.smoothingTimeConstant = 0.6;
        ctx.createMediaStreamSource(nextStream).connect(analyser);
        audioCtx = ctx;

        mime = pickMime();
        const nextRecorder = new MediaRecorder(nextStream, { mimeType: mime });
        recorder = nextRecorder;
        chunks = [];
        nextRecorder.ondataavailable = (event) => {
            if (event.data.size > 0) chunks.push(event.data);
        };
        nextRecorder.onerror = () => {
            cleanupHardware();
            resetVoiceSession(nodeId);
            activeNodeId = null;
            emitError(nodeId, new Error('录音出错，请重试'));
        };
        nextRecorder.start(100);
        browserSpeech = startBrowserSpeechRecognition();
        playVoiceSfx('on');
        activeNodeId = nodeId;
        setVoiceSession(nodeId, { status: 'recording', analyserNode: analyser });
    } catch (err) {
        cleanupHardware();
        browserSpeech?.cancel();
        browserSpeech = null;
        resetVoiceSession(nodeId);
        activeNodeId = null;
        emitError(nodeId, new Error(explainMicrophoneError(err)));
    } finally {
        starting = false;
    }
}

export function stopVoiceRecording(nodeId = activeNodeId): void {
    if (!nodeId || !recorder || recorder.state === 'inactive') return;
    const current = recorder;
    setVoiceSession(nodeId, { status: 'processing', analyserNode: null, volume: 0 });
    const abort = new AbortController();
    abortCtrl = abort;
    const speechHandle = browserSpeech;
    browserSpeech = null;

    current.onstop = async () => {
        try {
            if (abort.signal.aborted || chunks.length === 0) return;
            const browserText = (await speechHandle?.stop()) || '';
            if (abort.signal.aborted) return;
            const type = mime.split(';')[0];
            const ext = EXT_BY_MIME[type] ?? 'webm';
            const blob = new Blob(chunks, { type });
            const file = new File([blob], `voice-input-${Date.now()}.${ext}`, { type });
            const custom = handlersByNode.get(nodeId)?.transcribe;
            const text = custom
                ? await custom(file, abort.signal).catch((err) => {
                    // 自定义转写失败时退回浏览器实时识别的结果
                    if (browserText.trim() && !abort.signal.aborted) return browserText;
                    throw err;
                })
                : await transcribeVoiceRecording(file, browserText, abort.signal);
            if (abort.signal.aborted) return;
            if (text.trim()) handlersByNode.get(nodeId)?.onResult(text.trim());
        } catch (err) {
            if (!abort.signal.aborted) {
                emitError(nodeId, err instanceof Error ? err : new Error('语音识别失败'));
            }
        } finally {
            if (!abort.signal.aborted) {
                cleanupHardware();
                resetVoiceSession(nodeId);
                if (activeNodeId === nodeId) activeNodeId = null;
            }
            abortCtrl = null;
        }
    };

    playVoiceSfx('off');
    current.stop();
    stream?.getTracks().forEach((track) => track.stop());
}

export function cancelVoiceRecording(nodeId = activeNodeId): void {
    startGeneration += 1;
    starting = false;
    abortCtrl?.abort();
    abortCtrl = null;
    browserSpeech?.cancel();
    browserSpeech = null;
    if (recorder && recorder.state !== 'inactive') {
        recorder.onstop = null;
        recorder.stop();
    }
    playVoiceSfx('off');
    cleanupHardware();
    if (nodeId) resetVoiceSession(nodeId);
    if (activeNodeId === nodeId) activeNodeId = null;
}

export function isVoiceInputSupportedNodeType(type: string | undefined | null): boolean {
    return type === 'text-node' || type === 'gen-image' || type === 'gen-video';
}

import { apiConfigManager } from '../../config';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { listEnhanceChatModels, resolveEnhanceChatModelId } from '../../utils/promptEnhance';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';

type BrowserSpeechHandle = {
    stop: () => Promise<string>;
    cancel: () => void;
};

type SpeechRecognitionCtor = new () => {
    lang: string;
    continuous: boolean;
    interimResults: boolean;
    onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal?: boolean; 0?: { transcript?: string } }> }) => void) | null;
    onerror: (() => void) | null;
    onend: (() => void) | null;
    start: () => void;
    stop: () => void;
    abort: () => void;
};

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
    if (typeof window === 'undefined') return null;
    const w = window as Window & {
        SpeechRecognition?: SpeechRecognitionCtor;
        webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function parseTranscriptionText(raw: unknown): string {
    if (!raw || typeof raw !== 'object') return '';
    const data = raw as { text?: unknown; data?: { text?: unknown } };
    const text = data.text ?? data.data?.text;
    return typeof text === 'string' ? text.trim() : '';
}

async function transcribeWithWhisper(file: File, signal?: AbortSignal): Promise<string> {
    const modelId = resolveEnhanceChatModelId();
    const config = listEnhanceChatModels().find((item) => item.id === modelId);
    if (!config) throw new Error('请先在设置里配置 Chat 模型，再使用语音输入');

    const baseUrl = (
        apiConfigManager.getResolvedModelBaseUrl(config.id) ||
        config.url ||
        apiConfigManager.getGlobalBaseUrl()
    ).replace(/\/+$/, '');
    const apiKey = resolveNodeApiKey(config.key, apiConfigManager.getGlobalApiKey(), undefined, {
        modelId: config.id,
        modelName: config.modelName,
        baseUrl,
        modelSavedApiKeyId: config.savedApiKeyId,
    });
    if (!apiKey) throw new Error('请先在模型接口配置里填写 API Key');

    const form = new FormData();
    form.append('file', file);
    form.append('model', 'whisper-1');
    form.append('response_format', 'json');
    form.append('language', 'zh');

    const response = await fetchWithTauriProxy(`${baseUrl}/v1/audio/transcriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal,
    });
    const rawText = await response.text();
    let parsed: unknown = rawText;
    try {
        parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
        parsed = { text: rawText };
    }
    if (!response.ok) {
        const err = parsed && typeof parsed === 'object'
            ? (parsed as { error?: { message?: string }; message?: string }).error?.message
                || (parsed as { message?: string }).message
            : '';
        throw new Error(err || `语音识别失败（${response.status}）`);
    }
    const text = parseTranscriptionText(parsed);
    if (!text) throw new Error('没有识别到有效语音');
    return text;
}

export function startBrowserSpeechRecognition(): BrowserSpeechHandle | null {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return null;
    const recognition = new Ctor();
    recognition.lang = 'zh-CN';
    recognition.continuous = true;
    recognition.interimResults = true;
    let finalText = '';
    let settled = false;
    let resolveStop: ((text: string) => void) | null = null;

    recognition.onresult = (event) => {
        let chunk = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const item = event.results[i];
            const piece = item?.[0]?.transcript || '';
            if (!piece) continue;
            if (item.isFinal) finalText = `${finalText} ${piece}`.trim();
            else chunk = piece;
        }
        if (chunk) finalText = finalText || chunk;
    };
    recognition.onerror = () => {
        if (settled) return;
        settled = true;
        resolveStop?.(finalText.trim());
    };
    recognition.onend = () => {
        if (settled) return;
        settled = true;
        resolveStop?.(finalText.trim());
    };

    try {
        recognition.start();
    } catch {
        return null;
    }

    return {
        stop: () => new Promise((resolve) => {
            if (settled) {
                resolve(finalText.trim());
                return;
            }
            resolveStop = resolve;
            try {
                recognition.stop();
            } catch {
                settled = true;
                resolve(finalText.trim());
            }
        }),
        cancel: () => {
            settled = true;
            resolveStop = null;
            try {
                recognition.abort();
            } catch {
                /* ignore */
            }
        },
    };
}

export async function transcribeVoiceRecording(
    file: File,
    browserText: string,
    signal?: AbortSignal,
): Promise<string> {
    const live = String(browserText || '').trim();
    if (live) return live;
    return transcribeWithWhisper(file, signal);
}

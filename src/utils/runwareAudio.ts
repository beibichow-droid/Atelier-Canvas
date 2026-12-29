import { getRunwareModel, runwareSchemaError, type RunwareModel } from '../config/runwareModels';

type Json = Record<string, any>;
type Send = (url: string, init: RequestInit) => Promise<Response>;

export type RunwareVoice = { id: string; name: string };
export type RunwareAudioInput = {
    modelName: string;
    /** 语音：要朗读的文本；Seed Audio / 音乐：描述文本。 */
    text: string;
    voice?: string;
    /** 已转成公网 URL 的参考音频。 */
    refAudios?: string[];
    style?: string;
    lyrics?: string;
    instrumental?: boolean;
};

export const isRunwareAudioModel = (id?: string | null): boolean => {
    const type = getRunwareModel(id)?.type;
    return type === 'Speech' || type === 'Music';
};

export function getRunwareAudioVoices(id?: string | null): RunwareVoice[] {
    return getRunwareModel(id)?.voices || [];
}

/** 未选音色时的默认值：schema 默认值，其次是普通话音色（画布以中文为主），最后取第一项。 */
export function resolveRunwareAudioVoice(id: string | null | undefined, selected?: unknown): string | undefined {
    const voices = getRunwareAudioVoices(id);
    if (!voices.length) return undefined;
    const value = String(selected || '');
    if (voices.some(voice => voice.id === value)) return value;
    const schemaDefault = getRunwareModel(id)?.request.properties.speech?.properties?.voice?.default;
    if (voices.some(voice => voice.id === schemaDefault)) return schemaDefault;
    return voices.find(voice => /^Chinese \(Mandarin\)/.test(voice.id))?.id || voices[0].id;
}

/** 当前模型的文本长度上限：语音取 speech.text，Seed Audio / 音乐取 positivePrompt。 */
export function getRunwareAudioTextLimit(id?: string | null, lyrics = false): number {
    const props = getRunwareModel(id)?.request.properties || {};
    if (lyrics) return props.settings?.properties?.lyrics?.maxLength || 0;
    return props.speech?.properties?.text?.maxLength || props.positivePrompt?.maxLength || 0;
}

export function buildRunwareAudioTask(input: RunwareAudioInput): Json {
    const model = getRunwareModel(input.modelName);
    if (!model || (model.type !== 'Speech' && model.type !== 'Music')) throw new Error('未收录此 Runware 音频模型');
    const props = model.request.properties;
    const text = input.text.trim();
    const task: Json = { taskType: 'audioInference', taskUUID: crypto.randomUUID(), model: model.air, includeCost: true,
        deliveryMethod: 'async', outputType: 'URL', outputFormat: 'MP3', numberResults: 1 };
    const audios = input.refAudios || [];
    const audioField = props.inputs?.properties?.referenceAudios ? 'referenceAudios' : props.inputs?.properties?.audio ? 'audio' : '';
    if (audios.length) {
        if (!audioField) throw new Error(`${model.label} 不支持参考音频`);
        const schema = props.inputs.properties[audioField];
        if (schema.type !== 'array' && audios.length > 1) throw new Error(`${model.label} 只支持一段参考音频`);
        if (schema.maxItems && audios.length > schema.maxItems) throw new Error(`${model.label} 最多支持 ${schema.maxItems} 段参考音频`);
        task.inputs = { [audioField]: schema.type === 'array' ? audios : audios[0] };
    }
    if (model.type === 'Music') applyMusic(model, task, text, input);
    else if (props.speech?.properties?.text) {
        if (!text) throw new Error('请输入要转换为语音的文本');
        task.speech = { text };
        // HeyGen 的克隆音频和音色二选一。
        const voice = audioField === 'audio' && audios.length ? undefined : resolveRunwareAudioVoice(input.modelName, input.voice);
        if (voice) task.speech.voice = voice;
        if (input.style?.trim() && props.settings?.properties?.style) task.settings = { style: input.style.trim() };
    } else {
        // Seed Audio：一段描述生成配音 / 音效。
        if (!text) throw new Error('请输入音频描述');
        task.positivePrompt = text;
    }
    const error = runwareSchemaError(model.request, task);
    if (error) throw new Error(`${model.label}：${error}`);
    return task;
}

function applyMusic(model: RunwareModel, task: Json, text: string, input: RunwareAudioInput): void {
    const lyrics = String(input.lyrics || '').trim();
    if (input.instrumental) {
        if (!text) throw new Error('请输入纯音乐描述');
        task.positivePrompt = text;
        task.settings = { instrumental: true };
    } else if (lyrics) {
        task.settings = { lyrics };
        if (text) task.positivePrompt = text;
    } else {
        // 只有描述时让模型写歌词。
        if (!text) throw new Error('请输入音乐描述');
        task.positivePrompt = text;
        task.settings = { lyricsOptimizer: true };
    }
    if (!model.request.properties.settings) delete task.settings;
}

const audioOf = (row: Json): string => row?.audioURL || row?.audioDataURI || '';

/** 提交一次，再用 getResponse 查询同一个任务，直到返回音频或失败。 */
export async function runRunwareAudioTask(input: {
    baseUrl: string; apiKey: string; task: Json; send: Send; signal?: AbortSignal;
    onQueued?: (taskId: string) => void; onProgress?: (progress: number) => void; timeoutMs?: number;
}): Promise<{ audioUrl: string; taskId: string; cost?: number }> {
    const endpoint = `${input.baseUrl.replace(/\/+$/, '')}/v1`;
    const headers = { Authorization: `Bearer ${input.apiKey}`, 'Content-Type': 'application/json' };
    const post = async (body: unknown): Promise<Json> => {
        const response = await input.send(endpoint, { method: 'POST', headers, body: JSON.stringify(body), signal: input.signal });
        const raw = await response.text();
        let data: Json = {};
        try { data = JSON.parse(raw) || {}; } catch { /* Gateways may return plain text. */ }
        if (!response.ok) {
            const detail = data.errors?.[0]?.message || data.error?.message || data.message || raw;
            throw Object.assign(new Error(`Runware 请求失败（${response.status}）：${String(detail).replace(/\s+/g, ' ').slice(0, 300)}`), { retryable: false });
        }
        return data;
    };
    let result = await post([input.task]);
    const taskId = String(result.task_id || input.task.taskUUID);
    input.onQueued?.(taskId);
    const deadline = Date.now() + (input.timeoutMs ?? 20 * 60_000);
    let progress = 10;
    for (;;) {
        const rows: Json[] = Array.isArray(result.data) ? result.data : [];
        const audioUrl = rows.map(audioOf).find(Boolean);
        if (audioUrl) {
            const cost = rows.find(row => typeof row.cost === 'number')?.cost;
            return { audioUrl, taskId, ...(typeof cost === 'number' ? { cost } : {}) };
        }
        if (result.status === 'error') throw new Error(result.errors?.[0]?.message || `Runware 任务失败：${taskId}`);
        if (Date.now() >= deadline) throw new Error(`Runware 任务仍在处理，请稍后查询原任务 ${taskId}`);
        progress = Math.min(90, progress + 5);
        input.onProgress?.(progress);
        await wait(2000, input.signal);
        result = await post([{ taskType: 'getResponse', taskUUID: taskId }]);
    }
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        const aborted = () => { clearTimeout(timer); reject(new DOMException('已取消', 'AbortError')); };
        const timer = setTimeout(() => { signal?.removeEventListener('abort', aborted); resolve(); }, ms);
        if (signal?.aborted) aborted(); else signal?.addEventListener('abort', aborted, { once: true });
    });
}

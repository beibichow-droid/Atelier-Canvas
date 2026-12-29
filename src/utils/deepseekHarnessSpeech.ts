import { DEEPSEEK_ASR_MAX_SECONDS, DEEPSEEK_TTS_MAX_BILLED_CHARS, type DeepSeekTtsVoice } from './deepseekSpeech';

type ChatToolDef = { type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } };

/** 官渠 DeepSeek 时给 Harness 加的语音工具：走 /v1/tools/asr、/v1/tools/tts，不经过模型。 */
export const deepSeekHarnessSpeechTools: ChatToolDef[] = [
    { type: 'function', function: { name: 'transcribe_audio', description: `用 DeepSeek 语音识别把工作区里的音频转成文字。支持 WAV、Ogg、MP3、WebM、M4A 等，非 WAV/Ogg 会先在本地转成 16kHz WAV；单次最长 ${DEEPSEEK_ASR_MAX_SECONDS} 秒，语言自动识别。`, parameters: { type: 'object', properties: {
        path: { type: 'string', description: '工作区内音频文件的相对路径' },
    }, required: ['path'] } } },
    { type: 'function', function: { name: 'synthesize_speech', description: `用 DeepSeek 语音合成把文字朗读成 WAV 并保存到工作区。音色：stella（女声，默认）、tide（男声）；不支持调语速。单次最多约 ${DEEPSEEK_TTS_MAX_BILLED_CHARS} 计费字符（中文每字算 2），更长的内容请分段多次调用。默认会去掉 Markdown 标记。`, parameters: { type: 'object', properties: {
        text: { type: 'string', description: '要朗读的文字' },
        output_path: { type: 'string', description: '保存位置，需以 .wav 结尾；省略时保存到 speech/ 目录' },
        voice: { type: 'string', enum: ['stella', 'tide'] },
        filter_markdown: { type: 'boolean', description: '是否去掉 Markdown 标记，默认 true' },
    }, required: ['text'] } } },
];

export const DEEPSEEK_HARNESS_SPEECH_TOOL_NAMES = new Set(deepSeekHarnessSpeechTools.map(tool => tool.function.name));

export function resolveSpeechOutputPath(value: unknown, now = new Date()): string {
    const path = String(value ?? '').trim();
    if (path) {
        if (!/\.wav$/i.test(path)) throw new Error('synthesize_speech 只能输出 .wav 文件');
        return path;
    }
    const pad = (n: number) => String(n).padStart(2, '0');
    return `speech/tts-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.wav`;
}

export function resolveSpeechVoice(value: unknown): DeepSeekTtsVoice {
    return value === 'tide' ? 'tide' : 'stella';
}

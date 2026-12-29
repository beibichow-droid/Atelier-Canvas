import { GEMINI_WEB_MUSIC_CONFIG, GEMINI_WEB_MUSIC_MODEL, geminiMusicControls } from '../../config/geminiWebMusic';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import { apiConfigManager } from '../../config/api.manager';
import { listAudioModelsForCanvas, buildAudioModelSelectPatch, buildMusicLyricModeSettingsPatch, type AudioScene } from '../../utils/audioNodeScene';
import { MINIMAX_VOICE_PRESETS } from '../../utils/minimaxSpeech';
import { resolveModelConfigApiKey } from '../../utils/savedApiKeys';
import { createNode } from '../../utils/nodeFactory';
import { historySqliteGetById, historySqliteUpsert } from '../../utils/historySqlite';
import type { HistoryItem } from '../../types';
import { dispatchHarnessGeneration, observeHarnessImageHistory, type HarnessImageContext, type HarnessImageReference } from './studioHarnessImages';

export type BotAudioInput = { prompt: string; scene?: AudioScene; model: string; shot_id: string; voice_id?: string; speed?: number; emotion?: string; duration?: number; lyrics?: string; instrumental?: boolean; geminiMusicDuration?: string; geminiMusicVocals?: string; geminiMusicGenre?: string };
const submissions = new Map<string, Promise<HarnessImageReference>>();

export function botAudioOptions(scene?: AudioScene, modelId?: string) {
    const configs = [...apiConfigManager.getConfigs()];
    if (isTauriEnvironment() && !configs.some(model => model.id === GEMINI_WEB_MUSIC_MODEL)) configs.push(GEMINI_WEB_MUSIC_CONFIG);
    return { models: listAudioModelsForCanvas(configs).filter(item => (!scene || item.scene === scene) && (!modelId || item.id === modelId) && configs.some(config => config.id === item.id) && !/voice-(?:clone|design)/.test(item.id)).map(item => {
        const config = configs.find(config => config.id === item.id)!;
        return { ...item, ...(item.id === GEMINI_WEB_MUSIC_MODEL && { controls: Object.fromEntries(geminiMusicControls.map(({ key, options }) => [key, options.map(([value]) => value)])) }),
            configured: item.id === GEMINI_WEB_MUSIC_MODEL || !!resolveModelConfigApiKey(config, apiConfigManager.getGlobalApiKey()),
            ...(item.scene === 'speech' && /speech|^speech-/.test(item.id) ? { ...(modelId ? {voices: MINIMAX_VOICE_PRESETS.map(({id,name}) => ({id,name}))} : {}), defaultVoice: 'male-qn-qingse', speed: {min:.5,max:2} } : {}) };
    }), note: '传model读取具体音色。复用画布音乐节点的语音/音乐/音效模式。口播选择speech，普通旁白用系统音色，不擅自克隆原声。只有明确要求背景音乐时才选music。' };
}

/** One stable receipt per audio asset, using the same node runner and history as the canvas. */
export async function submitBotAudio(context: HarnessImageContext, input: BotAudioInput, signal?: AbortSignal): Promise<HarnessImageReference> {
    if (!context.workspaceRoot) throw new Error('音频任务需要绑定工作区');
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(input.shot_id || '')) throw new Error('请为音频填写固定 shot_id，如 narration-main');
    const key = JSON.stringify([context.scope, context.messageId, 'audio', input.shot_id]);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
    const requestId = `haud-${Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2,'0')).join('').slice(0,32)}`;
    if (submissions.has(requestId)) return submissions.get(requestId)!;
    const pending = (async () => {
        const reference = { requestId, historyIds: [`${requestId}-0`], shotId: input.shot_id };
        const existing = await historySqliteGetById(reference.historyIds[0]);
        if (existing) {
            if (existing.harnessImage?.scope !== context.scope || existing.harnessImage.messageId !== context.messageId) throw new Error('音频记录与会话不一致');
            observeHarnessImageHistory([existing], true, true); await context.onCreated(reference);
            if (existing.status === 'failed') throw new Error('原音频任务失败，已保留凭据，不会自动重新生成');
            return reference;
        }
        const requested = botAudioOptions(input.scene, input.model).models.find(model => model.id === input.model);
        const musicPrefId = context.musicPrefs?.modelId;
        const isMusicTask = input.scene === 'music' || requested?.scene === 'music';
        const pinned = !!musicPrefId && musicPrefId !== 'auto' && isMusicTask;
        const pinnedGemini = pinned && musicPrefId === GEMINI_WEB_MUSIC_MODEL;
        const option = pinned ? (botAudioOptions('music', musicPrefId).models[0] ?? requested) : requested;
        if (!option || !option.configured) throw new Error('请选择可用的画布音频模型');
        if (!input.prompt?.trim() || input.prompt.length > 10000) throw new Error('音频文本须为1–10000字');
        if (input.speed !== undefined && (!Number.isFinite(input.speed) || input.speed < .5 || input.speed > 2)) throw new Error('语速须在0.5–2之间');
        if (input.duration !== undefined && (!Number.isFinite(input.duration) || input.duration < 1 || input.duration > 300)) throw new Error('音频时长须在1–300秒之间');
        if (input.voice_id && option.voices && !option.voices.some(voice => voice.id === input.voice_id)) throw new Error('请从模型返回的音色中选择，不自动克隆原声');
        const webMusic = option.id === GEMINI_WEB_MUSIC_MODEL;
        const webSettings: Record<string, string> = {};
        if (webMusic) {
            if (input.duration !== undefined && !context.musicPrefs?.geminiMusicDuration && !input.geminiMusicDuration) throw new Error('Gemini 音乐请用 geminiMusicDuration 选择短版或标准');
            for (const { key, label, options } of geminiMusicControls) {
                const value = pinnedGemini ? context.musicPrefs?.[key] || options[0][0] : input[key] || (key === 'geminiMusicVocals' && input.instrumental !== undefined ? input.instrumental ? '纯音乐' : '开启人声' : options[0][0]);
                if (!options.some(([choice]) => choice === value)) throw new Error('请选择 Gemini 支持的' + label);
                webSettings[key] = value;
            }
        }
        const base = createNode(`${requestId}-node`, option.nodeType, 0, 0, option.label);
        const selected = buildAudioModelSelectPatch(base, option.id, apiConfigManager.getConfigs());
        const node = { ...base, ...selected, prompt: [input.prompt.trim(), webMusic && input.lyrics?.trim()].filter(Boolean).join('\n\n'), settings: { ...base.settings, ...selected.settings, ...webSettings,
            harnessImageHistoryId: reference.historyIds[0], model: option.id, audioScene: option.scene,
            ...(input.voice_id ? {voiceId: input.voice_id} : {}), ...(input.speed !== undefined ? {speechSpeed: input.speed} : {}),
            ...(input.emotion ? {emotion: input.emotion} : {}), ...(input.duration !== undefined ? {musicLengthSec: input.duration} : {}),
            ...(option.scene === 'music' ? { ...buildMusicLyricModeSettingsPatch(input.instrumental === false ? 'custom' : 'instrumental'), lyrics: input.lyrics || '' } : {}) } };
        const now = Date.now();
        const history: HistoryItem = { id: reference.historyIds[0], type:'audio',status:'generating',progress:0,url:'',prompt:node.prompt,modelName:option.label,sourceNodeId:node.id,
            timestamp:now,startTime:now,time:new Date(now).toLocaleTimeString(),
            harnessImage:{scope:context.scope,messageId:context.messageId,requestId,modelId:option.id,ratio:'',resolution:'',phase:'queued',prompt:node.prompt,workspaceRoot:context.workspaceRoot,workspaceSaveState:'pending'} };
        if (await historySqliteUpsert([history]) !== 1) throw new Error('音频记录保存失败，尚未调用生成服务');
        observeHarnessImageHistory([history],true);
        try { await context.onCreated(reference); await dispatchHarnessGeneration({nodes:[node],connections:[],history:[history]},signal); }
        catch(error) { const failed={...history,status:'failed' as const,errorMsg:'音频提交中止，未调用生成服务'}; await historySqliteUpsert([failed]);observeHarnessImageHistory([failed],true);throw error; }
        return reference;
    })();
    submissions.set(requestId,pending);
    try { return await pending; } catch(error) { submissions.delete(requestId); throw error; }
}

export const botAudioTools = [
    { name:'get_audio_generation', description:'读取画布音乐节点的语音、背景音乐和音效模型及已配置状态；传model读取具体音色，传request_id查询原音频任务的进展、失败原因及保存路径。只读，不生成。', properties:{scene:{type:'string',enum:['speech','music','sfx']},model:{type:'string'},request_id:{type:'string'}}, required:[] },
    { name:'generate_audio', description:'用户明确要求口播、配音、音乐或音效时，用画布原有音频节点后台生成并保存到对话及工作区。先读 get_audio_generation。每个音频须填固定shot_id，恢复复用原任务。旁白选speech，不用歌曲代替口播。', properties:{prompt:{type:'string'},model:{type:'string'},scene:{type:'string',enum:['speech','music','sfx']},shot_id:{type:'string'},voice_id:{type:'string'},speed:{type:'number'},emotion:{type:'string'},duration:{type:'number'},lyrics:{type:'string'},instrumental:{type:'boolean'},...Object.fromEntries(geminiMusicControls.map(({key, label, options}) => [key, {type:'string',description:'Gemini 音乐'+label,enum:options.map(([value]) => value)}]))},required:['prompt','model','shot_id'] },
].map(tool=>({type:'function' as const,function:{name:tool.name,description:tool.description,parameters:{type:'object',properties:tool.properties,required:tool.required,additionalProperties:false}}}));

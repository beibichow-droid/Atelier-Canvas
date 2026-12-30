import { expect, it } from 'vitest';
it('自定义与服务商模型只进入自定义渠道，不混入 API 或官渠', () => {
    const models = [{ id: 'built-in' }, { id: 'custom-a', provider: 'Gemini 官' }, { id: 'legacy', isCustom: true }, { id: 'owned', apiProviderId: 'provider-a' }];
    expect(filterModelsBySelectedChatChannel(models, 'platform').map((m) => m.id)).toEqual(['built-in']);
    expect(filterModelsBySelectedChatChannel(models, 'custom').map((m) => m.id)).toEqual(['custom-a', 'legacy', 'owned']);
    expect(filterModelsBySelectedGenChannel(models, 'custom').map((m) => m.id)).toEqual(['custom-a', 'legacy', 'owned']);
    expect(parseSelectedChatModelChannel('custom')).toBe('custom');
    expect(parseSelectedGenModelChannel('custom')).toBe('custom');
});
import { getModelProviderDisplayLabel, isOfficialChannelModelDisplay } from '../../config/api.constants';
import { TRIPO_H3_FAL_MODEL_ID } from '../tripo3dFal';
import { GROK_VOICE_FAL_MODEL_ID } from '../grokVoiceFal';
import { QWEN_AUDIO_3_TTS_FAL_MODEL_ID } from '../qwenAudio3TtsFal';
import { GEMINI_31_FLASH_TTS_FAL_MODEL_ID } from '../gemini31FlashTtsFal';
import { SEED_AUDIO_FAL_MODEL_ID } from '../seedAudioFal';
import { ELEVENLABS_MUSIC_V2_FAL_MODEL_ID, ELEVENLABS_MUSIC_V25_FAL_MODEL_ID } from '../elevenlabsMusicFal';
import { MINIMAX_MUSIC_25_FAL_MODEL_ID, MINIMAX_MUSIC_FAL_MODEL_ID } from '../minimaxMusicFal';
import { MINIMAX_SPEECH_26_HD_FAL_MODEL_ID, MINIMAX_VOICE_CLONE_FAL_MODEL_ID } from '../minimaxSpeechFal';
import {
    DEFAULT_GEN_MODEL_CHANNEL,
    filterModelsBySelectedChatChannel,
    filterModelsBySelectedGenChannel,
    isPlatformModelVisibleForGateway,
    parseSelectedChatModelChannel,
    parseSelectedGenModelChannel,
    resolveAudioModelChannel,
    resolveChatModelChannel,
    resolveGenModelChannel,
    stripChannelFromModelLabel,
    formatCustomModelLabel,
} from '../genModelChannel';

it('仅截短自定义模型按钮，完整别名与实际模型 ID 保持独立', () => {
    const config = { id: 'custom-test', provider: 'gemini-2.5-flash-image-preview', modelName: 'gemini-2.5-flash-image-preview' };
    expect(formatCustomModelLabel('ignored', config, true)).toBe('gemini-2...');
    expect(formatCustomModelLabel('ignored', config)).toBe(config.provider);
    config.provider = '我的香蕉绘图模型甲';
    expect(formatCustomModelLabel('ignored', config, true)).toBe('我的香蕉绘图模型...');
    config.provider = '🍌1234567';
    expect(formatCustomModelLabel('ignored', config, true)).toBe('🍌1234567');
    expect(config.modelName).toBe('gemini-2.5-flash-image-preview');
    expect(formatCustomModelLabel('Built in long name', { id: 'builtin' }, true)).toBe('Built in long name');
    expect(formatCustomModelLabel('ignored', { id: 'legacy', apiProviderId: 'provider', provider: '自定义 API 官' })).toBe('自定义 API 官');
});

it('classifies fal / official / jimeng / platform models', () => {
    expect(resolveGenModelChannel({ id: 'gpt-image-2-fal' })).toBe('fal');
    expect(resolveGenModelChannel({ id: 'grok-imagine-image-fal' })).toBe('fal');
    expect(resolveGenModelChannel({ id: 'grok-imagine-image-quality-fal' })).toBe('fal');
    expect(resolveGenModelChannel({ id: 'grok-imagine-image-2.0-fal' })).toBe('fal');
    expect(resolveGenModelChannel({ id: 'grok-imagine-video-fal' })).toBe('fal');
    expect(resolveGenModelChannel({ id: 'gemini-3-pro-image-official', provider: 'Nano Banana Pro · Google' })).toBe('google');
    expect(resolveGenModelChannel({ id: 'qwen-image-3.0-pro-official', provider: 'Qwen Image 3.0 Pro 官' })).toBe('official');
    expect(resolveGenModelChannel({ id: 'jimeng-cli-5.0' })).toBe('jimengCli');
    expect(resolveGenModelChannel({ id: 'gpt-image-2', provider: 'GPT Image 2' })).toBe('platform');
    expect(resolveGenModelChannel({ id: 'openrouter:openai/gpt-image-2', provider: 'GPT Image 2 · OpenRouter' })).toBe('openrouter');
    expect(resolveGenModelChannel({ id: 'openrouter:openai/gpt-image-2', provider: 'GPT Image 2 · OpenRouter' })).toBe('openrouter');
    expect(resolveGenModelChannel({ id: TRIPO_H3_FAL_MODEL_ID, provider: 'Tripo H3.1 - Fal' })).toBe('fal');
    expect(resolveGenModelChannel({ id: 'hunyuan-3d-pro-fal', provider: 'Hunyuan 3D Pro - Fal' })).toBe('fal');
});

it('shows only the selected channel', () => {
    const models = [
        { id: 'codex-image', provider: 'Codex' },
        { id: 'gpt-image-2', provider: 'GPT Image 2' },
        { id: 'gpt-image-2-fal', provider: 'GPT Image 2 - Fal' },
        { id: 'grok-imagine-image-fal', provider: 'Grok-Imagine - Fal' },
        { id: 'grok-imagine-image-quality-fal', provider: 'Grok-Quality - Fal' },
        { id: 'grok-imagine-image-2.0-fal', provider: 'Grok-Imagine 2.0 - Fal' },
        { id: 'gemini-3-pro-image-official', provider: 'Nano Banana Pro · Google' },
        { id: 'qwen-image-3.0-pro-official', provider: 'Qwen Image 3.0 Pro 官' },
        { id: 'jimeng-cli-5.0' },
    ];
    expect(filterModelsBySelectedGenChannel(models, 'platform').map((m) => m.id)).toEqual(['gpt-image-2']);
    expect(filterModelsBySelectedGenChannel(models, 'openai').map((m) => m.id)).toEqual(['codex-image']);
    expect(filterModelsBySelectedGenChannel(models, 'google').map((m) => m.id)).toEqual(['gemini-3-pro-image-official']);
    expect(filterModelsBySelectedGenChannel(models, 'fal').map((m) => m.id)).toEqual(['gpt-image-2-fal', 'grok-imagine-image-fal', 'grok-imagine-image-quality-fal', 'grok-imagine-image-2.0-fal']);
    expect(filterModelsBySelectedGenChannel(models, 'official').map((m) => m.id)).toEqual(['qwen-image-3.0-pro-official']);
    expect(filterModelsBySelectedGenChannel(models, 'jimengCli').map((m) => m.id)).toEqual(['jimeng-cli-5.0']);
});

it('defaults the selected channel to API / platform', () => {
    expect(parseSelectedGenModelChannel(undefined)).toBe(DEFAULT_GEN_MODEL_CHANNEL);
    expect(parseSelectedGenModelChannel('fal')).toBe('fal');
    expect(parseSelectedGenModelChannel('nope')).toBe('platform');
    expect(parseSelectedChatModelChannel('codex')).toBe('codex');
    expect(parseSelectedChatModelChannel('fal')).toBe('platform');
});

it('classifies chat models as API / Codex / official', () => {
    expect(resolveChatModelChannel({ id: 'codex-chat:gpt-5.5', provider: 'Codex · GPT-5.5' })).toBe('codex');
    expect(resolveChatModelChannel({ id: 'gemini-3.1', provider: 'Gemini 3.1' })).toBe('platform');
    expect(resolveChatModelChannel({ id: 'gemini-official', provider: 'Gemini 3.5 官' })).toBe('official');
    expect(resolveChatModelChannel({ id: 'mimo-v2.6-pro-official', provider: 'MiMo V2.6 Pro 官' })).toBe('official');
    expect(resolveChatModelChannel({ id: 'mimo-v2.6-flash-official', provider: 'MiMo V2.6 Flash 官' })).toBe('official');
    expect(filterModelsBySelectedChatChannel([
        { id: 'codex-chat:gpt-5.5' },
        { id: 'gemini-3.1' },
    ], 'codex').map((m) => m.id)).toEqual(['codex-chat:gpt-5.5']);
    const gatewayModels = [
        { id: 'gemini-4-hydrogen' },
        { id: 'gemini-4-neon' },
        { id: 'jev-latest' },
        { id: 'gemini-4-argon' },
        { id: 'gemini-3-flash-thinking' },
    ];
    expect(filterModelsBySelectedChatChannel(gatewayModels, 'platform', false).map((m) => m.id))
        .toEqual(['gemini-4-hydrogen', 'gemini-4-neon', 'gemini-4-argon', 'gemini-3-flash-thinking']);
    expect(filterModelsBySelectedChatChannel(gatewayModels, 'platform', true).map((m) => m.id))
        .toEqual(['gemini-4-hydrogen', 'gemini-4-neon', 'jev-latest']);
});

it('formats channel labels without suffixes and uses Seedream for 即梦 CLI', () => {
    expect(stripChannelFromModelLabel('Codex · GPT-5.6 Sol', 'codex')).toBe('GPT-5.6 Sol');
    expect(stripChannelFromModelLabel('Codex · GPT-5.3 Codex Spark', 'codex')).toBe('GPT-5.3 Codex Spark');
    expect(stripChannelFromModelLabel('Gemini 3.5 官', 'official')).toBe('Gemini 3.5');
    expect(stripChannelFromModelLabel('MiMo V2.6 Pro 官', 'official')).toBe('MiMo V2.6 Pro');
    expect(stripChannelFromModelLabel('MiMo V2.6 Flash 官', 'official')).toBe('MiMo V2.6 Flash');
    expect(stripChannelFromModelLabel('Seed 2.0 Pro', 'official')).toBe('Seedance 2.0 Pro');
    expect(stripChannelFromModelLabel('Seed 2.0 API', 'official')).toBe('Seedance 2.0 API');
    expect(stripChannelFromModelLabel('Seedance 2.0 官', 'official')).toBe('Seedance 2.0');
    expect(stripChannelFromModelLabel('Seedance 2.0 Fast 官', 'official')).toBe('Seedance 2.0 Fast');
    expect(stripChannelFromModelLabel('GPT Image 2.5 Pro - Fal', 'fal')).toBe('GPT Image 2.5 Pro');
    expect(stripChannelFromModelLabel('Grok-Imagine - Fal', 'fal')).toBe('Grok-Imagine');
    expect(stripChannelFromModelLabel('Grok-Quality - Fal', 'fal')).toBe('Grok-Quality');
    expect(stripChannelFromModelLabel('Grok-Imagine 2.0 - Fal', 'fal')).toBe('Grok-Imagine 2.0');
    expect(stripChannelFromModelLabel('Wan 3.0 Prime - Fal', 'fal')).toBe('Wan 3.0 Prime');
    expect(stripChannelFromModelLabel('Tripo H3.1 - Fal', 'fal')).toBe('Tripo H3.1');
    expect(stripChannelFromModelLabel('Hunyuan 3D Pro - Fal', 'fal')).toBe('Hunyuan 3D Pro');
    expect(stripChannelFromModelLabel('Grok Voice - Fal', 'fal')).toBe('Grok Voice');
    expect(stripChannelFromModelLabel('Qwen Audio 3.0 TTS Flash - Fal', 'fal')).toBe('Qwen Audio 3.0 TTS Flash');
    expect(stripChannelFromModelLabel('Gemini 3.1 Flash TTS - Fal', 'fal')).toBe('Gemini 3.1 Flash TTS');
    expect(stripChannelFromModelLabel('Seed Audio 1.0 - Fal', 'fal')).toBe('Seed Audio 1.0');
    expect(stripChannelFromModelLabel('Seedream 5.0 Lite - Fal', 'fal')).toBe('Seedream 5.0 Lite');
    expect(stripChannelFromModelLabel('Seedream 5.0 Pro - Fal', 'fal')).toBe('Seedream 5.0 Pro');
    expect(stripChannelFromModelLabel('Elevenlabs Music v2.5 - Fal', 'fal')).toBe('Elevenlabs Music v2.5');
    expect(stripChannelFromModelLabel('Elevenlabs Music v2 - Fal', 'fal')).toBe('Elevenlabs Music v2');
    expect(stripChannelFromModelLabel('MiniMax Music 2.5 - Fal', 'fal')).toBe('MiniMax Music 2.5');
    expect(stripChannelFromModelLabel('MiniMax Music 2.6 - Fal', 'fal')).toBe('MiniMax Music 2.6');
    expect(stripChannelFromModelLabel('Seedance 2.5 - Fal', 'fal')).toBe('Seedance 2.5');
    expect(getModelProviderDisplayLabel('Seedance 2.5 - Fal')).toBe('Seedance 2.5 - Fal');
    expect(getModelProviderDisplayLabel('Seedance 2.5 - Fal 官')).toBe('Seedance 2.5 - Fal');
    expect(getModelProviderDisplayLabel('Seedream 5.0 Lite - Fal')).toBe('Seedream 5.0 Lite - Fal');
    expect(isOfficialChannelModelDisplay('Seedance 2.5 - Fal')).toBe(false);
    expect(stripChannelFromModelLabel(getModelProviderDisplayLabel('Seedance 2.5 - Fal'), 'fal')).toBe('Seedance 2.5');
    expect(stripChannelFromModelLabel(getModelProviderDisplayLabel('Seedream 5.0 Lite - Fal'), 'fal')).toBe('Seedream 5.0 Lite');
    expect(stripChannelFromModelLabel('即梦 CLI 5.0 Pro', 'jimengCli')).toBe('Seedream 5.0 Pro');
    expect(stripChannelFromModelLabel('即梦 CLI 4.5', 'jimengCli')).toBe('Seedream 4.5');
    expect(stripChannelFromModelLabel('Seedream 4.5 API', 'platform')).toBe('Seedream 4.5');
    expect(stripChannelFromModelLabel('Seedream 5.0 Pro API', 'platform')).toBe('Seedream 5.0 Pro');
    expect(stripChannelFromModelLabel('Gemini 3.1', 'platform')).toBe('Gemini 3.1');
    expect(stripChannelFromModelLabel('Seedance 2.6 - Soon', 'platform', 'soonstudio')).toBe('Seedance 2.6');
    expect(stripChannelFromModelLabel('Seedance 2.6 Flash - Soon', 'platform', 'soonstudio')).toBe('Seedance 2.6 Flash');
    expect(stripChannelFromModelLabel('Seed Audio 1.5 - Soon', 'platform', 'soonstudio')).toBe('Seed Audio 1.5');
    expect(stripChannelFromModelLabel('Seedance 2.6 - Soon', 'platform', 'comfly')).toBe('Seedance 2.6 - Soon');
    expect(stripChannelFromModelLabel('Seedance 2.6 - Soon', 'platform')).toBe('Seedance 2.6 - Soon');
    expect(stripChannelFromModelLabel('Kling 4.0 - Comfly', 'platform', 'comfly')).toBe('Kling 4.0');
    expect(stripChannelFromModelLabel('Kling 4.0 Flash - Comfly', 'platform', 'comfly')).toBe('Kling 4.0 Flash');
    expect(stripChannelFromModelLabel('Kling 4.5 Preview - Comfly', 'platform', 'comfly')).toBe('Kling 4.5 Preview');
    expect(stripChannelFromModelLabel('Kling 4.0 - Comfly', 'platform', 't8star')).toBe('Kling 4.0');
    expect(stripChannelFromModelLabel('Kling 4.0 Flash - Comfly', 'platform', 't8star')).toBe('Kling 4.0 Flash');
    expect(stripChannelFromModelLabel('Kling 4.5 Preview - Comfly', 'platform', 't8star')).toBe('Kling 4.5 Preview');
    expect(stripChannelFromModelLabel('Kling 4.0 - Comfly', 'platform', 'soonstudio')).toBe('Kling 4.0 - Comfly');
    expect(stripChannelFromModelLabel('Kling 4.0 - Comfly', 'platform')).toBe('Kling 4.0 - Comfly');
    expect(isPlatformModelVisibleForGateway('seedance-2.6-soon', 'soonstudio')).toBe(true);
    expect(isPlatformModelVisibleForGateway('seedance-2.6-flash-soon', 'soonstudio')).toBe(true);
    expect(isPlatformModelVisibleForGateway('kling-4.0', 'soonstudio')).toBe(true);
    expect(isPlatformModelVisibleForGateway('seed-audio-1.5-soon', 'soonstudio')).toBe(true);
    expect(isPlatformModelVisibleForGateway('kling-4.0-comfly', 'soonstudio')).toBe(false);
    expect(isPlatformModelVisibleForGateway('kling-4.0-flash-comfly', 'soonstudio')).toBe(false);
    expect(isPlatformModelVisibleForGateway('kling-4.5-preview-comfly', 'soonstudio')).toBe(false);
    expect(isPlatformModelVisibleForGateway('seedance-2.6-soon', 'comfly')).toBe(false);
    expect(isPlatformModelVisibleForGateway('seedance-2.6-flash-soon', 'comfly')).toBe(false);
    expect(isPlatformModelVisibleForGateway('kling-4.0', 'comfly')).toBe(false);
    expect(isPlatformModelVisibleForGateway('seed-audio-1.5-soon', 'comfly')).toBe(false);
    expect(isPlatformModelVisibleForGateway('kling-4.0-comfly', 'comfly')).toBe(true);
    expect(isPlatformModelVisibleForGateway('kling-4.0-flash-comfly', 'comfly')).toBe(true);
    expect(isPlatformModelVisibleForGateway('kling-4.5-preview-comfly', 'comfly')).toBe(true);
    expect(isPlatformModelVisibleForGateway('seedance-2.6-soon', 't8star')).toBe(false);
    expect(isPlatformModelVisibleForGateway('kling-4.0', 't8star')).toBe(false);
    expect(isPlatformModelVisibleForGateway('kling-4.0-comfly', 't8star')).toBe(true);
    expect(isPlatformModelVisibleForGateway('kling-4.0-flash-comfly', 't8star')).toBe(true);
    expect(isPlatformModelVisibleForGateway('kling-4.5-preview-comfly', 't8star')).toBe(true);
    expect(isPlatformModelVisibleForGateway('seed-audio-1.5-soon', 't8star')).toBe(false);
    expect(isPlatformModelVisibleForGateway('kling-4.0-comfly', null)).toBe(false);
});

it('classifies audio models as API / Fal', () => {
    expect(resolveAudioModelChannel({ id: 'suno-v4' })).toBe('platform');
    expect(resolveAudioModelChannel({ id: GROK_VOICE_FAL_MODEL_ID })).toBe('fal');
    expect(resolveAudioModelChannel({ id: QWEN_AUDIO_3_TTS_FAL_MODEL_ID })).toBe('fal');
    expect(resolveAudioModelChannel({ id: GEMINI_31_FLASH_TTS_FAL_MODEL_ID })).toBe('fal');
    expect(resolveAudioModelChannel({ id: SEED_AUDIO_FAL_MODEL_ID })).toBe('fal');
    expect(resolveAudioModelChannel({ id: ELEVENLABS_MUSIC_V25_FAL_MODEL_ID })).toBe('fal');
    expect(resolveAudioModelChannel({ id: ELEVENLABS_MUSIC_V2_FAL_MODEL_ID })).toBe('fal');
    expect(resolveAudioModelChannel({ id: MINIMAX_MUSIC_25_FAL_MODEL_ID })).toBe('fal');
    expect(resolveAudioModelChannel({ id: MINIMAX_MUSIC_FAL_MODEL_ID })).toBe('fal');
    expect(resolveAudioModelChannel({ id: MINIMAX_SPEECH_26_HD_FAL_MODEL_ID })).toBe('fal');
    expect(resolveAudioModelChannel({ id: MINIMAX_VOICE_CLONE_FAL_MODEL_ID })).toBe('fal');
});

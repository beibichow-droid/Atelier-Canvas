// 统一 API 服务管理
// 处理所有模型的上传、回传、异步任务等

import { ApiConfig } from '../config/api.types';
import {
    SUNO_CALLBACK_URL_PLACEHOLDER,
    getSunoMvParam,
    getSunoOfficialModelParam,
    getSunoPromptLimit,
    getSunoStyleLimit,
    getSunoTitleLimit,
    isSunoOfficialCompatibleBaseUrl,
    normalizeSunoModelId,
    strengthenSunoInspirationPrompt,
} from '../config/api.constants';
import { getBlobFromUrl as getBlobFromUrlHelper } from '../hooks/useGeneration/helpers';

// 辅助函数：将Blob转换为DataURL
function blobToDataURL(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

// 默认 API 基础 URL
export const DEFAULT_BASE_URL = 'https://ai.comfly.chat';

// 图片上传格式类型
export type ImageFormat = 'base64' | 'url' | 'file';

// 异步任务状态
export interface AsyncTask {
    taskId: string;
    status: 'pending' | 'processing' | 'completed' | 'failed';
    progress?: number;
    result?: string;
    error?: string;
    createdAt: number;
    updatedAt: number;
}

// API 响应类型
export interface ApiResponse<T = unknown> {
    success: boolean;
    data?: T;
    error?: string;
    taskId?: string;
}

// 图片生成请求
export interface ImageGenerationRequest {
    prompt: string;
    model: string;
    size?: string;
    n?: number;
    referenceImages?: string[];
    negativePrompt?: string;
}

// 视频生成请求
export interface VideoGenerationRequest {
    prompt: string;
    model: string;
    duration?: string;
    size?: string;
    referenceImages?: string[];
    firstFrame?: string;
    lastFrame?: string;
}

// 音乐生成请求
/** 对齐 docs.sunoapi.org Generate Music；baseUrl 仍走用户配置的第三方地址 */
export interface MusicGenerationRequest {
    /** 灵感描述，或自定义模式下的歌词 */
    prompt?: string;
    /** 风格/流派 → 官方 `style` */
    tags?: string;
    style?: string;
    title?: string;
    /** 是否纯音乐 → 官方 `instrumental` */
    make_instrumental?: boolean;
    instrumental?: boolean;
    /** inspiration = customMode:false；custom = customMode:true */
    mode: 'inspiration' | 'custom' | 'extend';
    customMode?: boolean;
    model?: string;
    callBackUrl?: string;
    /** 续写相关（走 /api/v1/generate/extend） */
    continue_at?: number;
    continue_clip_id?: string;
    audioId?: string;
    task?: string;
    negativeTags?: string;
    vocalGender?: 'm' | 'f';
    styleWeight?: number;
    weirdnessConstraint?: number;
    audioWeight?: number;
    personaId?: string;
    personaModel?: 'style_persona' | 'voice_persona';
    /** 仅 customMode；V6 系列官方网关支持 10–360 秒 */
    duration?: number;
}

/** 将官方 camelCase 曲目字段归一成下游已用的 snake_case */
export function normalizeSunoSongFields(song: any): any {
    if (!song || typeof song !== 'object') return song;
    return {
        ...song,
        id: song.id,
        audio_url: song.audio_url || song.audioUrl || '',
        source_audio_url: song.source_audio_url || song.sourceAudioUrl || '',
        stream_audio_url: song.stream_audio_url || song.streamAudioUrl || '',
        source_stream_audio_url: song.source_stream_audio_url || song.sourceStreamAudioUrl || '',
        image_url: song.image_url || song.imageUrl || '',
        source_image_url: song.source_image_url || song.sourceImageUrl || '',
        prompt: song.prompt,
        model_name: song.model_name || song.modelName,
        title: song.title,
        tags: song.tags,
        createTime: song.createTime,
        duration: song.duration,
        status: song.status || song.state || '',
    };
}

/** 官方 generate / upload-cover 的自定义时长：仅 customMode，整数秒，范围 10–360。 */
function sunoCustomDurationSeconds(duration: unknown): number | undefined {
    if (typeof duration !== 'number' || !Number.isFinite(duration)) return undefined;
    if (duration < 10 || duration > 360) return undefined;
    return Math.round(duration);
}

function extractSunoSongsFromRecordInfo(taskPayload: any): any[] {
    if (!taskPayload || typeof taskPayload !== 'object') return [];
    const response = taskPayload.response;
    if (response && typeof response === 'object') {
        if (Array.isArray(response.sunoData)) {
            return response.sunoData.map(normalizeSunoSongFields);
        }
        if (Array.isArray(response.data)) {
            return response.data.map(normalizeSunoSongFields);
        }
    }
    if (Array.isArray(taskPayload.data)) {
        return taskPayload.data.map(normalizeSunoSongFields);
    }
    if (Array.isArray(taskPayload.sunoData)) {
        return taskPayload.sunoData.map(normalizeSunoSongFields);
    }
    return [];
}

// Chat 请求
export interface ChatRequest {
    model: string;
    messages: Array<{
        role: 'user' | 'assistant' | 'system';
        content: string | Array<{ type: string; text?: string; image_url?: { url: string } }>;
    }>;
    stream?: boolean;
    max_tokens?: number;
}

// API 服务类
export class ApiService {
    private baseUrl: string;
    private apiKey: string;
    private configs: ApiConfig[];

    constructor(baseUrl: string = DEFAULT_BASE_URL, apiKey: string = '', configs: ApiConfig[] = []) {
        this.baseUrl = baseUrl.replace(/\/+$/, '');
        this.apiKey = apiKey;
        this.configs = configs;
    }

    // 更新配置
    updateConfig(baseUrl?: string, apiKey?: string, configs?: ApiConfig[]) {
        if (baseUrl) this.baseUrl = baseUrl.replace(/\/+$/, '');
        if (apiKey) this.apiKey = apiKey;
        if (configs) this.configs = configs;
    }

    // 获取模型配置
    getModelConfig(modelId: string): ApiConfig | undefined {
        return this.configs.find(c => c.id === modelId);
    }

    // 获取模型的 API Key
    getApiKey(modelId: string): string {
        const config = this.getModelConfig(modelId);
        return config?.key || this.apiKey;
    }

    // 获取模型的 Base URL
    getBaseUrl(modelId: string): string {
        const config = this.getModelConfig(modelId);
        return (config?.url || this.baseUrl).replace(/\/+$/, '');
    }

    // 通用请求方法
    private async request<T>(
        endpoint: string,
        options: RequestInit = {},
        modelId?: string
    ): Promise<ApiResponse<T>> {
        const baseUrl = modelId ? this.getBaseUrl(modelId) : this.baseUrl;
        const apiKey = modelId ? this.getApiKey(modelId) : this.apiKey;

        try {
            const response = await fetch(`${baseUrl}${endpoint}`, {
                ...options,
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiKey}`,
                    ...options.headers,
                },
            });

            if (!response.ok) {
                const errorText = await response.text();
                return { success: false, error: `HTTP ${response.status}: ${errorText}` };
            }

            const data = await response.json();
            return { success: true, data };
        } catch (error) {
            return { success: false, error: String(error) };
        }
    }

    // 图片转 Base64
    async imageToBase64(imageUrl: string): Promise<string> {
        if (imageUrl.startsWith('data:')) {
            return imageUrl;
        }

        try {
            const response = await fetch(imageUrl);
            const blob = await response.blob();
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result as string);
                reader.onerror = reject;
                reader.readAsDataURL(blob);
            });
        } catch (error) {
            console.error('图片转 Base64 失败:', error);
            return imageUrl;
        }
    }

    // 文件转 Base64
    fileToBase64(file: File): Promise<string> {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    }

    // Chat 完成
    async chatCompletion(request: ChatRequest): Promise<ApiResponse<{ choices: Array<{ message: { content: string } }> }>> {
        return this.request('/v1/chat/completions', {
            method: 'POST',
            body: JSON.stringify(request),
        }, request.model);
    }

    // 图片生成（同步）
    async generateImage(request: ImageGenerationRequest): Promise<ApiResponse<{ data: Array<{ url: string }> }>> {
        const config = this.getModelConfig(request.model);
        const baseUrl = this.getBaseUrl(request.model);
        const apiKey = this.getApiKey(request.model);

        // 标准 OpenAI 格式
        return this.request('/v1/images/generations', {
            method: 'POST',
            body: JSON.stringify({
                model: config?.modelName || request.model,
                prompt: request.prompt,
                size: request.size || '1024x1024',
                n: request.n || 1,
            }),
        }, request.model);
    }

    // 图片生成（异步任务）
    async generateImageAsync(request: ImageGenerationRequest): Promise<ApiResponse<{ task_id: string }>> {
        const config = this.getModelConfig(request.model);

        return this.request('/v1/images/generations', {
            method: 'POST',
            body: JSON.stringify({
                model: config?.modelName || request.model,
                prompt: request.prompt,
                size: request.size || '1024x1024',
                n: request.n || 1,
            }),
        }, request.model);
    }

    // 视频生成（异步任务）
    async generateVideo(request: VideoGenerationRequest): Promise<ApiResponse<{ task_id: string }>> {
        const config = this.getModelConfig(request.model);
        const baseUrl = this.getBaseUrl(request.model);

        // Sora 模型 - 根据 API 提供商使用不同格式
        if (request.model.startsWith('sora')) {
            const isOpenAIOfficial = baseUrl.includes('api.openai.com');
            
            if (!isOpenAIOfficial) {
                // 第三方代理格式（默认）- 使用 JSON
                const payload: any = {
                    model: config?.modelName || request.model,
                    prompt: request.prompt,
                    aspect_ratio: request.size || '16:9',
                    duration: request.duration?.replace('s', '') || '10',
                };
                
                // 图生视频
                if (request.referenceImages && request.referenceImages.length > 0) {
                    // 将图片转换为base64或保持HTTP URL
                    const imageUrls = await Promise.all(
                        request.referenceImages.map(async (imgUrl) => {
                            if (imgUrl.startsWith('data:')) return imgUrl;
                            if (imgUrl.startsWith('http://') || imgUrl.startsWith('https://')) return imgUrl;
                            try {
                                const blob = await getBlobFromUrlHelper(imgUrl);
                                return await blobToDataURL(blob);
                            } catch (error) {
                                console.error('[API Service] 图片转换失败:', error);
                                return imgUrl;
                            }
                        })
                    );
                    payload.images = imageUrls;
                    console.log('[API Service] 图生视频，已添加图片数据');
                }
                
                return this.request('/v2/videos/generations', {
                    method: 'POST',
                    body: JSON.stringify(payload),
                }, request.model);
            } else {
                // 官方 OpenAI 格式 - 使用 FormData
                return this.request('/videos', {
                    method: 'POST',
                    body: JSON.stringify({
                        model: config?.modelName || request.model,
                        prompt: request.prompt,
                        seconds: parseInt(request.duration?.replace('s', '') || '5'),
                        size: request.size || '1920x1080',
                    }),
                }, request.model);
            }
        }

        // Veo 模型
        if (request.model.includes('veo')) {
            const images: string[] = [];
            if (request.firstFrame) images.push(request.firstFrame);
            if (request.lastFrame) images.push(request.lastFrame);

            return this.request('/v1/video/generations', {
                method: 'POST',
                body: JSON.stringify({
                    model: config?.modelName || request.model,
                    prompt: request.prompt,
                    duration: request.duration || '8s',
                    images: images.length > 0 ? images : undefined,
                }),
            }, request.model);
        }

        // 通用视频生成
        return this.request('/v1/video/generations', {
            method: 'POST',
            body: JSON.stringify({
                model: config?.modelName || request.model,
                prompt: request.prompt,
                duration: request.duration,
                size: request.size,
            }),
        }, request.model);
    }

    // 查询异步任务状态
    async getTaskStatus(taskId: string, modelId?: string): Promise<ApiResponse<AsyncTask>> {
        const config = modelId ? this.getModelConfig(modelId) : undefined;
        const baseUrl = modelId ? this.getBaseUrl(modelId) : this.baseUrl;

        // Sora 模型 - 根据 API 提供商使用不同格式
        if (modelId?.startsWith('sora')) {
            const isOpenAIOfficial = baseUrl.includes('api.openai.com');
            
            if (!isOpenAIOfficial) {
                // 第三方代理格式（默认）
                return this.request(`/v2/videos/generations/${taskId}`, {
                    method: 'GET',
                }, modelId);
            } else {
                // 官方 OpenAI 格式
                return this.request(`/videos/${taskId}`, {
                    method: 'GET',
                }, modelId);
            }
        }

        // 通用任务查询
        return this.request(`/v1/tasks/${taskId}`, {
            method: 'GET',
        }, modelId);
    }

    // 轮询任务直到完成
    async pollTaskUntilComplete(
        taskId: string,
        modelId?: string,
        onProgress?: (progress: number) => void,
        maxAttempts: number = 120,
        interval: number = 5000
    ): Promise<ApiResponse<AsyncTask>> {
        for (let i = 0; i < maxAttempts; i++) {
            const result = await this.getTaskStatus(taskId, modelId);

            if (!result.success) {
                return result;
            }

            const task = result.data;
            if (task?.progress && onProgress) {
                onProgress(task.progress);
            }

            if (task?.status === 'completed') {
                return result;
            }

            if (task?.status === 'failed') {
                return { success: false, error: task.error || '任务失败' };
            }

            await new Promise(resolve => setTimeout(resolve, interval));
        }

        return { success: false, error: '任务超时' };
    }

    // 音乐生成：业务语义对齐官方；Comfly 走 /suno/generate，官方兼容网关走 /api/v1/generate
    async generateMusic(request: MusicGenerationRequest): Promise<ApiResponse<{ task_id: string; clip_ids?: string[]; clips?: any[] }>> {
        const modelId = normalizeSunoModelId(request.model);
        const baseUrl = this.getBaseUrl(modelId);
        const apiKey = this.getApiKey(modelId);
        const instrumental = Boolean(request.instrumental ?? request.make_instrumental);
        const customMode =
            typeof request.customMode === 'boolean'
                ? request.customMode
                : request.mode === 'custom' || request.mode === 'extend';
        const style = String(request.style ?? request.tags ?? '').trim();
        const title = String(request.title ?? '').trim();
        let prompt = String(request.prompt ?? '').trim();

        if (customMode && instrumental) {
            prompt = '';
        } else if (!customMode && prompt) {
            // 灵感：先加强描述，再校验 500 字；超限则截断（语言提示已含在加强结果中）
            prompt = strengthenSunoInspirationPrompt(prompt, style);
        }

        const promptLimit = getSunoPromptLimit(modelId, customMode);
        const styleLimit = getSunoStyleLimit(modelId);
        const titleLimit = getSunoTitleLimit(modelId);

        if (!customMode && !prompt) {
            return { success: false, error: '灵感模式需要填写音乐描述（prompt）' };
        }
        if (customMode && !instrumental && !prompt) {
            return { success: false, error: '自定义模式需要填写歌词（prompt）' };
        }
        if (customMode && !style) {
            return { success: false, error: '自定义模式需要填写风格（style）' };
        }
        if (customMode && !title) {
            return { success: false, error: '自定义模式需要填写标题（title）' };
        }
        if (prompt.length > promptLimit) {
            if (!customMode) {
                prompt = prompt.slice(0, promptLimit);
            } else {
                return { success: false, error: `prompt 超出上限（${promptLimit} 字符）` };
            }
        }
        if (customMode && style.length > styleLimit) {
            return { success: false, error: `style 超出上限（${styleLimit} 字符）` };
        }
        if (customMode && title.length > titleLimit) {
            return { success: false, error: `title 超出上限（${titleLimit} 字符）` };
        }

        const useOfficial = isSunoOfficialCompatibleBaseUrl(baseUrl);
        let body: Record<string, unknown>;
        let endpoint: string;

        if (useOfficial) {
            const officialModel = getSunoOfficialModelParam(modelId);
            endpoint = '/api/v1/generate';
            body = {
                customMode,
                instrumental,
                model: officialModel,
                callBackUrl: request.callBackUrl || SUNO_CALLBACK_URL_PLACEHOLDER,
                prompt: customMode && instrumental ? '' : prompt,
                // 官方非自定义要求 style/title 留空；语言约束已写入 prompt
                style: customMode ? style : '',
                title: customMode ? title : '',
            };
            if (request.negativeTags) body.negativeTags = request.negativeTags;
            if (request.vocalGender && !instrumental) body.vocalGender = request.vocalGender;
            if (typeof request.styleWeight === 'number') body.styleWeight = request.styleWeight;
            if (typeof request.weirdnessConstraint === 'number') body.weirdnessConstraint = request.weirdnessConstraint;
            if (typeof request.audioWeight === 'number') body.audioWeight = request.audioWeight;
            if (request.personaId && customMode) {
                body.personaId = request.personaId;
                if (request.personaModel) body.personaModel = request.personaModel;
            }
            const duration = customMode ? sunoCustomDurationSeconds(request.duration) : undefined;
            if (duration !== undefined) body.duration = duration;
        } else {
            // Comfly / 同类中转：/suno/generate + mv / make_instrumental / tags
            const mvValue = getSunoMvParam(modelId);
            endpoint = '/suno/generate';
            if (!customMode) {
                // Comfly 灵感模式（第三方文档）：只用 gpt_description_prompt。
                // 若把短描述放进 prompt，会被当成「自定义歌词」→ 只有十几秒。
                // 对照：完整曲 MP3 ~4MB；错误发参时 CDN 文件仅 ~0.2–0.3MB。
                body = {
                    gpt_description_prompt: prompt,
                    mv: mvValue,
                    prompt: '',
                    make_instrumental: instrumental,
                };
            } else if (instrumental) {
                // 自定义纯音乐（≈ customMode:true + instrumental:true）
                body = {
                    prompt: '',
                    tags: style,
                    mv: mvValue,
                    title,
                    make_instrumental: true,
                };
            } else {
                // 自定义歌词（≈ customMode:true + instrumental:false）
                body = {
                    prompt,
                    mv: mvValue,
                    title,
                    tags: style,
                    make_instrumental: false,
                };
            }
        }

        const response = await this.request<any>(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            },
            body: JSON.stringify(body),
        }, modelId);

        if (!response.success) {
            return { success: false, error: response.error || '生成请求失败' };
        }

        const apiResponse = response.data as any;
        if (apiResponse && typeof apiResponse === 'object' && typeof apiResponse.code === 'number' && apiResponse.code !== 200) {
            return {
                success: false,
                error: apiResponse.msg || apiResponse.message || `API 错误 code=${apiResponse.code}`,
            };
        }

        const parsed = this.parseSunoGenerateResponse(apiResponse);
        if (parsed) return parsed;

        console.error('[generateMusic] Failed to parse response:', response.data);
        return {
            success: false,
            error: `无法解析 API 响应: ${JSON.stringify(response.data).substring(0, 200)}...`,
        };
    }

    private parseSunoGenerateResponse(
        payload: any,
    ): ApiResponse<{ task_id: string; clip_ids?: string[]; clips?: any[] }> | null {
        if (!payload) return null;

        if (typeof payload === 'object' && Array.isArray(payload.clips)) {
            const clips = payload.clips.map(normalizeSunoSongFields);
            const clipIds = clips.map((c: any) => c.id).filter(Boolean);
            if (clipIds.length > 0) {
                return { success: true, data: { task_id: '', clip_ids: clipIds, clips } };
            }
        }

        if (typeof payload === 'object' && 'data' in payload) {
            const data = payload.data;
            if (Array.isArray(data)) {
                return { success: true, data: { task_id: '', clip_ids: data.map(String) } };
            }
            if (typeof data === 'string') {
                return { success: true, data: { task_id: data } };
            }
            if (data && typeof data === 'object') {
                const taskId = data.taskId || data.task_id || data.id;
                if (taskId) {
                    return { success: true, data: { task_id: String(taskId) } };
                }
            }
        }

        if (typeof payload === 'string') {
            return { success: true, data: { task_id: payload } };
        }
        if (Array.isArray(payload)) {
            return { success: true, data: { task_id: '', clip_ids: payload.map(String) } };
        }
        if (typeof payload === 'object') {
            const possibleTaskId = payload.task_id || payload.taskId || payload.id;
            const possibleClipIds = payload.clip_ids || payload.clipIds || payload.ids;
            if (possibleTaskId) {
                return { success: true, data: { task_id: String(possibleTaskId) } };
            }
            if (Array.isArray(possibleClipIds) && possibleClipIds.length > 0) {
                return { success: true, data: { task_id: '', clip_ids: possibleClipIds } };
            }
        }
        return null;
    }

    // 查询音乐任务：Comfly /suno/fetch/{id}；官方兼容 /api/v1/generate/record-info
    async getMusicTaskStatus(taskId: string, modelId?: string): Promise<ApiResponse<{
        code: string | number;
        message?: string;
        msg?: string;
        data: {
            task_id?: string;
            taskId?: string;
            status: string;
            progress?: string;
            fail_reason?: string;
            errorMessage?: string;
            data?: any[];
            response?: any;
        };
    }>> {
        const apiKey = modelId ? this.getApiKey(modelId) : this.apiKey;
        const baseUrl = modelId ? this.getBaseUrl(modelId) : this.baseUrl;
        const useOfficial = isSunoOfficialCompatibleBaseUrl(baseUrl);
        const endpoint = useOfficial
            ? `/api/v1/generate/record-info?taskId=${encodeURIComponent(taskId)}`
            : `/suno/fetch/${encodeURIComponent(taskId)}`;

        const response = await this.request<any>(endpoint, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
            },
        }, modelId);

        if (!response.success || !response.data) {
            return response as any;
        }

        const raw = response.data as any;
        const taskPayload = raw?.data && typeof raw.data === 'object' && !Array.isArray(raw.data)
            ? raw.data
            : raw;
        const songsFromOfficial = extractSunoSongsFromRecordInfo(taskPayload);
        const songsFallback = Array.isArray(taskPayload?.data)
            ? taskPayload.data.map(normalizeSunoSongFields)
            : [];
        const songs = songsFromOfficial.length > 0 ? songsFromOfficial : songsFallback;
        const status = String(taskPayload?.status || raw?.status || '');
        const normalized = {
            code: raw?.code ?? 200,
            message: raw?.msg || raw?.message || 'success',
            msg: raw?.msg || raw?.message,
            data: {
                task_id: taskPayload?.taskId || taskPayload?.task_id || taskId,
                taskId: taskPayload?.taskId || taskPayload?.task_id || taskId,
                status,
                progress: taskPayload?.progress,
                fail_reason: taskPayload?.errorMessage || taskPayload?.fail_reason,
                errorMessage: taskPayload?.errorMessage,
                data: songs,
                response: taskPayload?.response,
            },
        };
        return { success: true, data: normalized as any };
    }

    // 通过 clip_ids 获取歌曲信息（doc-6643830.md / doc-6643831.md）
    async getMusicByClipIds(clipIds: string[], modelId?: string): Promise<ApiResponse<any>> {
        const apiKey = modelId ? this.getApiKey(modelId) : this.apiKey;
        const clipIdsStr = clipIds.join(',');
        
        return this.request(`/suno/feed/${clipIdsStr}`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
            },
        }, modelId);
    }

    // 查询后端任务状态（通过 task_id）- 用于声曲分离等任务
    async getBackendTaskStatus(taskId: string, modelId?: string): Promise<ApiResponse<{
        task_id: string;
        status: string;
        progress: string;
        data: Array<{
            audio_url: string;
            title: string;
            clip_id: string;
            metadata: {
                stem_type_group_name?: string;
                [key: string]: any;
            };
            [key: string]: any;
        }>;
        fail_reason?: string;
    }>> {
        const apiKey = modelId ? this.getApiKey(modelId) : this.apiKey;
        
        // 使用后端任务查询端点
        return this.request(`/v1/tasks/${taskId}`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
            },
        }, modelId);
    }

    // 音频上传 - 步骤1: 获取上传签名
    async getAudioUploadSignature(extension: string = 'mp3', modelId?: string): Promise<ApiResponse<{
        id: string;
        url: string;
        fields: {
            'Content-Type': string;
            key: string;
            AWSAccessKeyId: string;
            policy: string;
            signature: string;
        };
    }>> {
        const apiKey = modelId ? this.getApiKey(modelId) : this.apiKey;
        
        const response = await this.request<any>('/suno/uploads/audio', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            },
            body: JSON.stringify({ extension }),
        }, modelId);
        if (!response.success) return { success: false, error: response.error };
        const raw = response.data as any;
        const payload = (raw && typeof raw === 'object' && raw.data && typeof raw.data === 'object' && (raw.data.id || raw.data.url))
            ? raw.data
            : raw;
        if (!payload?.id || !payload?.url || !payload?.fields) {
            return { success: false, error: `无法解析上传签名: ${JSON.stringify(raw).slice(0, 200)}` };
        }
        return { success: true, data: payload };
    }

    // 音频上传 - 步骤2: 上传文件到 S3（支持进度回调）
    async uploadAudioToS3(
        uploadUrl: string, 
        fields: Record<string, string>, 
        file: File,
        onProgress?: (progress: number) => void
    ): Promise<boolean> {
        try {
            const formData = new FormData();
            // 添加所有字段
            Object.keys(fields).forEach(key => {
                formData.append(key, fields[key]);
            });
            // 添加文件
            formData.append('file', file);

            return new Promise((resolve, reject) => {
                const xhr = new XMLHttpRequest();

                // 监听上传进度
                xhr.upload.addEventListener('progress', (e) => {
                    if (e.lengthComputable && onProgress) {
                        const progress = Math.round((e.loaded / e.total) * 100);
                        onProgress(progress);
                    }
                });

                xhr.addEventListener('load', () => {
                    if (xhr.status >= 200 && xhr.status < 300) {
                        resolve(true);
                    } else {
                        reject(new Error(`Upload failed with status ${xhr.status}`));
                    }
                });

                xhr.addEventListener('error', () => {
                    reject(new Error('Upload failed'));
                });

                xhr.addEventListener('abort', () => {
                    reject(new Error('Upload aborted'));
                });

                xhr.open('POST', uploadUrl);
                xhr.send(formData);
            });
        } catch (error) {
            console.error('[Upload Audio] Error:', error);
            return false;
        }
    }

    // 音频上传 - 步骤3: 报告上传完毕
    async reportUploadFinish(audioId: string, filename: string, modelId?: string): Promise<ApiResponse<any>> {
        const apiKey = modelId ? this.getApiKey(modelId) : this.apiKey;
        
        return this.request(`/suno/uploads/audio/${audioId}/upload-finish`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                upload_type: 'file_upload',
                upload_filename: filename,
            }),
        }, modelId);
    }

    // 音频上传 - 步骤4: 查询上传处理状态
    // 网关文档：轮询直到 status 为 completed（注意不是 complete）
    async getUploadStatus(audioId: string, modelId?: string): Promise<ApiResponse<{
        id: string;
        status: string;
        error_message: string | null;
        s3_id: string;
        title: string;
        image_url: string;
    }>> {
        const apiKey = modelId ? this.getApiKey(modelId) : this.apiKey;
        
        const response = await this.request<any>(`/suno/uploads/audio/${audioId}`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
            },
        }, modelId);
        if (!response.success) return { success: false, error: response.error };
        const raw = response.data as any;
        const payload = (raw && typeof raw === 'object' && raw.data && typeof raw.data === 'object' && (raw.data.status != null || raw.data.id != null))
            ? raw.data
            : raw;
        if (!payload || typeof payload !== 'object') {
            return { success: false, error: `无法解析上传状态: ${JSON.stringify(raw).slice(0, 200)}` };
        }
        return {
            success: true,
            data: {
                id: String(payload.id ?? audioId),
                status: String(payload.status ?? '').trim(),
                error_message: payload.error_message ?? payload.error ?? null,
                s3_id: String(payload.s3_id ?? ''),
                title: String(payload.title ?? ''),
                image_url: String(payload.image_url ?? ''),
            },
        };
    }

    // 音频上传 - 步骤5: 初始化音频文件
    async initializeAudioClip(audioId: string, modelId?: string): Promise<ApiResponse<{
        clip_id: string;
    }>> {
        const apiKey = modelId ? this.getApiKey(modelId) : this.apiKey;
        
        const response = await this.request<any>(`/suno/uploads/audio/${audioId}/initialize-clip`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            },
            body: JSON.stringify({}),
        }, modelId);
        if (!response.success) return { success: false, error: response.error };
        const raw = response.data as any;
        const payload = (raw && typeof raw === 'object' && raw.data && typeof raw.data === 'object')
            ? raw.data
            : raw;
        const clipId = payload?.clip_id || payload?.clipId || payload?.id;
        if (!clipId) {
            return { success: false, error: `无法解析 clip_id: ${JSON.stringify(raw).slice(0, 200)}` };
        }
        return { success: true, data: { clip_id: String(clipId) } };
    }

    // 生成歌词
    async generateLyrics(prompt: string, modelId?: string): Promise<ApiResponse<{ task_id: string }>> {
        const apiKey = modelId ? this.getApiKey(modelId) : this.apiKey;
        
        return this.request('/suno/submit/lyrics', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                prompt: prompt,
            }),
        }, modelId);
    }

    // 续写：Comfly /suno/submit/music；官方兼容 /api/v1/generate/extend
    async extendMusic(request: {
        prompt: string;
        mv?: string;
        title: string;
        tags: string;
        continue_at: number;
        continue_clip_id: string;
        task?: string;
        make_instrumental: boolean;
        model?: string;
        callBackUrl?: string;
        defaultParamFlag?: boolean;
    }): Promise<ApiResponse<{ task_id: string }>> {
        const modelId = normalizeSunoModelId(request.model);
        const baseUrl = this.getBaseUrl(modelId);
        const apiKey = this.getApiKey(modelId);
        const instrumental = Boolean(request.make_instrumental);
        const audioId = request.continue_clip_id;

        if (!audioId) {
            return { success: false, error: '续写需要 audioId（continue_clip_id）' };
        }

        const useOfficial = isSunoOfficialCompatibleBaseUrl(baseUrl);
        let body: Record<string, unknown>;
        let endpoint: string;

        if (useOfficial) {
            const officialModel = getSunoOfficialModelParam(modelId);
            const defaultParamFlag = request.defaultParamFlag !== false;
            endpoint = '/api/v1/generate/extend';
            body = {
                defaultParamFlag,
                audioId,
                model: officialModel,
                callBackUrl: request.callBackUrl || SUNO_CALLBACK_URL_PLACEHOLDER,
                instrumental,
            };
            if (defaultParamFlag) {
                body.continueAt = request.continue_at;
                body.style = request.tags || '';
                body.title = request.title || '';
                if (!instrumental) {
                    body.prompt = request.prompt || '';
                }
            }
        } else {
            endpoint = '/suno/submit/music';
            body = {
                prompt: instrumental ? '' : (request.prompt || ''),
                mv: request.mv || getSunoMvParam(modelId),
                title: request.title || '',
                tags: request.tags || '',
                continue_at: request.continue_at,
                continue_clip_id: audioId,
                task: 'extend',
                make_instrumental: instrumental,
            };
        }

        const response = await this.request<any>(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            },
            body: JSON.stringify(body),
        }, modelId);

        if (!response.success) {
            return { success: false, error: response.error || '续写请求失败' };
        }

        const apiResponse = response.data as any;
        if (apiResponse && typeof apiResponse === 'object' && typeof apiResponse.code === 'number' && apiResponse.code !== 200) {
            return {
                success: false,
                error: apiResponse.msg || apiResponse.message || `API 错误 code=${apiResponse.code}`,
            };
        }

        if (apiResponse && typeof apiResponse === 'object' && 'data' in apiResponse) {
            const data = apiResponse.data;
            if (typeof data === 'string') {
                return { success: true, data: { task_id: data } };
            }
            if (data && typeof data === 'object') {
                const taskId = data.taskId || data.task_id || data.id;
                if (taskId) return { success: true, data: { task_id: String(taskId) } };
            }
        }
        if (typeof apiResponse === 'string') {
            return { success: true, data: { task_id: apiResponse } };
        }
        const possibleTaskId = apiResponse?.task_id || apiResponse?.taskId || apiResponse?.id;
        if (possibleTaskId) {
            return { success: true, data: { task_id: String(possibleTaskId) } };
        }
        return { success: false, error: '无法解析续写任务 ID' };
    }

    /**
     * Upload & Cover（翻唱/复刻）
     * - 官方：POST /api/v1/generate/upload-cover（需公网 HTTPS uploadUrl）
     * - Comfly：POST /suno/generate，task=cover + cover_clip_id
     * 轮询与 generateMusic 相同。
     */
    async coverMusic(request: {
        prompt?: string;
        tags?: string;
        style?: string;
        title?: string;
        make_instrumental?: boolean;
        instrumental?: boolean;
        customMode?: boolean;
        cover_clip_id?: string;
        uploadUrl?: string;
        model?: string;
        callBackUrl?: string;
        duration?: number;
    }): Promise<ApiResponse<{ task_id: string }>> {
        const modelId = normalizeSunoModelId(request.model);
        const baseUrl = this.getBaseUrl(modelId);
        const apiKey = this.getApiKey(modelId);
        const instrumental = Boolean(request.make_instrumental ?? request.instrumental);
        const customMode = Boolean(request.customMode);
        const coverClipId = String(request.cover_clip_id || '').trim();
        const uploadUrl = String(request.uploadUrl || '').trim();
        const prompt = String(request.prompt || '');
        const style = String(request.style || request.tags || '');
        const title = String(request.title || '');
        const useOfficial = isSunoOfficialCompatibleBaseUrl(baseUrl);

        let body: Record<string, unknown>;
        let endpoint: string;

        if (useOfficial) {
            if (!uploadUrl || !/^https:\/\//i.test(uploadUrl)) {
                return {
                    success: false,
                    error: '官方翻唱需要公网 HTTPS 音频地址（uploadUrl）。请连接可访问的 https 音频，或开启全局 OSS 后重新上传参考音频。',
                };
            }
            endpoint = '/api/v1/generate/upload-cover';
            body = {
                uploadUrl,
                customMode,
                instrumental,
                model: getSunoOfficialModelParam(modelId),
                callBackUrl: request.callBackUrl || SUNO_CALLBACK_URL_PLACEHOLDER,
            };
            if (customMode) {
                if (!instrumental) body.prompt = prompt;
                body.style = style;
                body.title = title;
                const duration = sunoCustomDurationSeconds(request.duration);
                if (duration !== undefined) body.duration = duration;
            } else {
                body.prompt = prompt;
            }
        } else {
            if (!coverClipId) {
                return { success: false, error: '翻唱缺少 cover_clip_id（请先上传参考音频）' };
            }
            endpoint = '/suno/generate';
            const mvValue = getSunoMvParam(modelId);
            if (customMode) {
                body = {
                    task: 'cover',
                    cover_clip_id: coverClipId,
                    prompt: instrumental ? '' : prompt,
                    tags: style,
                    title,
                    mv: mvValue,
                    make_instrumental: instrumental,
                };
            } else {
                body = {
                    task: 'cover',
                    cover_clip_id: coverClipId,
                    gpt_description_prompt: prompt,
                    prompt: '',
                    mv: mvValue,
                    make_instrumental: instrumental,
                };
            }
        }

        console.log('[API] Cover Music Request:', JSON.stringify(body, null, 2));
        const response = await this.request<any>(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            },
            body: JSON.stringify(body),
        }, modelId);

        if (!response.success) {
            return { success: false, error: response.error || '翻唱请求失败' };
        }

        const apiResponse = response.data as any;
        if (apiResponse && typeof apiResponse === 'object' && typeof apiResponse.code === 'number' && apiResponse.code !== 200) {
            return {
                success: false,
                error: apiResponse.msg || apiResponse.message || `API 错误 code=${apiResponse.code}`,
            };
        }

        if (apiResponse && typeof apiResponse === 'object' && 'data' in apiResponse) {
            const data = apiResponse.data;
            if (typeof data === 'string') {
                return { success: true, data: { task_id: data } };
            }
            if (data && typeof data === 'object') {
                const taskId = data.taskId || data.task_id || data.id;
                if (taskId) return { success: true, data: { task_id: String(taskId) } };
            }
        }
        if (typeof apiResponse === 'string') {
            return { success: true, data: { task_id: apiResponse } };
        }
        const possibleTaskId = apiResponse?.task_id || apiResponse?.taskId || apiResponse?.id;
        if (possibleTaskId) {
            return { success: true, data: { task_id: String(possibleTaskId) } };
        }
        return { success: false, error: '无法解析翻唱任务 ID' };
    }

    // 声曲分离（Split）- 使用 /suno/generate 端点（根据 doc-7457984.md）
    async splitMusic(request: {
        task: string;
        generation_type: string;
        title: string;
        mv: string;
        prompt: string;
        make_instrumental: boolean;
        continue_clip_id: string;
        continued_aligned_prompt: null;
        continue_at: null;
        stem_type_id: number;
        stem_type_group_name: string;
        stem_task: string;
        model?: string;
    }): Promise<ApiResponse<{ task_id: string; clip_ids?: string[]; clips?: any[] }>> {
        const modelId = normalizeSunoModelId(request.model);
        const baseUrl = this.getBaseUrl(modelId);
        const apiKey = this.getApiKey(modelId);
        
        const body = {
            task: request.task,
            generation_type: request.generation_type,
            title: request.title,
            mv: request.mv,
            prompt: request.prompt,
            make_instrumental: request.make_instrumental,
            continue_clip_id: request.continue_clip_id,
            continued_aligned_prompt: request.continued_aligned_prompt,
            continue_at: request.continue_at,
            stem_type_id: request.stem_type_id,
            stem_type_group_name: request.stem_type_group_name,
            stem_task: request.stem_task,
        };

        // 使用 /suno/generate 端点（根据 doc-7457984.md）
        const response = await this.request<{ code: string; message: string; data: string | string[] }>('/suno/generate', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            },
            body: JSON.stringify(body),
        }, modelId);

        // 使用与 generateMusic 相同的解析逻辑
        if (response.success && response.data) {
            const apiResponse = response.data as any;
            
            // 如果响应包含 clips 数组（直接返回生成结果）
            if (typeof apiResponse === 'object' && Array.isArray(apiResponse.clips)) {
                const clips = apiResponse.clips;
                const clipIds = clips.map((clip: any) => clip.id).filter((id: any) => id);
                
                if (clipIds.length > 0) {
                    return {
                        success: true,
                        data: { task_id: '', clip_ids: clipIds, clips: clips }
                    };
                }
            }
            
            // 检查是否有嵌套的 data 字段
            if (typeof apiResponse === 'object' && 'data' in apiResponse) {
                const data = apiResponse.data;
                
                if (Array.isArray(data)) {
                    return {
                        success: true,
                        data: { task_id: '', clip_ids: data }
                    };
                }
                
                if (typeof data === 'string') {
                    return {
                        success: true,
                        data: { task_id: data }
                    };
                }
            }
            
            if (typeof apiResponse === 'string') {
                return {
                    success: true,
                    data: { task_id: apiResponse }
                };
            }
            
            if (Array.isArray(apiResponse)) {
                return {
                    success: true,
                    data: { task_id: '', clip_ids: apiResponse }
                };
            }
            
            // 尝试从其他字段中提取信息
            if (typeof apiResponse === 'object') {
                const possibleTaskId = apiResponse.task_id || apiResponse.taskId || apiResponse.id;
                const possibleClipIds = apiResponse.clip_ids || apiResponse.clipIds || apiResponse.ids;
                
                if (possibleTaskId) {
                    return {
                        success: true,
                        data: { task_id: String(possibleTaskId) }
                    };
                }
                
                if (Array.isArray(possibleClipIds) && possibleClipIds.length > 0) {
                    return {
                        success: true,
                        data: { task_id: '', clip_ids: possibleClipIds }
                    };
                }
            }
        }
        
        return {
            success: false,
            error: `无法解析声曲分离 API 响应: ${JSON.stringify(response.data).substring(0, 200)}...`
        };
    }

    // 获取歌词时间线（Timing）
    async getMusicTiming(clipId: string, modelId?: string): Promise<ApiResponse<any>> {
        const apiKey = modelId ? this.getApiKey(modelId) : this.apiKey;
        
        return this.request(`/suno/act/timing/${clipId}`, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            },
        }, modelId);
    }

    // 测试连接
    async testConnection(modelId?: string): Promise<boolean> {
        try {
            const result = await this.request<{ data: unknown[] }>('/v1/models', {
                method: 'GET',
            }, modelId);
            return result.success;
        } catch {
            return false;
        }
    }
}

// 创建默认实例
export const apiService = new ApiService();

// 导出便捷方法
export const testApiConnection = (modelId: string, configs: ApiConfig[], globalApiKey: string) => {
    const service = new ApiService(DEFAULT_BASE_URL, globalApiKey, configs);
    return service.testConnection(modelId);
};

export const generateImage = (request: ImageGenerationRequest, configs: ApiConfig[], globalApiKey: string) => {
    const service = new ApiService(DEFAULT_BASE_URL, globalApiKey, configs);
    return service.generateImage(request);
};

export const generateVideo = (request: VideoGenerationRequest, configs: ApiConfig[], globalApiKey: string) => {
    const service = new ApiService(DEFAULT_BASE_URL, globalApiKey, configs);
    return service.generateVideo(request);
};

export const chatCompletion = (request: ChatRequest, configs: ApiConfig[], globalApiKey: string) => {
    const service = new ApiService(DEFAULT_BASE_URL, globalApiKey, configs);
    return service.chatCompletion(request);
};

// 音乐生成服务 - Suno API集成

export interface MusicGenerationParams {
    scene: string; // 场景类型
    prompt?: string; // 提示词/描述
    title?: string; // 歌名
    lyrics?: string; // 歌词
    style?: string[]; // 风格标签
    personaId?: string; // Persona ID
    clipId?: string; // 用于续写、编辑的clip_id
    musicVersion?: string; // 音乐版本
    duration?: number; // 时长（秒）
    customParams?: Record<string, unknown>; // 自定义参数
}

export interface MusicTaskResult {
    taskId: string;
    clipId?: string;
    status: 'pending' | 'generating' | 'completed' | 'failed';
    progress?: number;
    audioUrl?: string;
    lyrics?: string;
    error?: string;
}

// 根据场景获取API端点
function getEndpointByScene(scene: string): string {
    const endpointMap: Record<string, string> = {
        'inspiration': '/v1/music/generate/inspiration',
        'custom': '/v1/music/generate/custom',
        'instrumental-custom': '/v1/music/generate/instrumental-custom',
        'instrumental-inspiration': '/v1/music/generate/instrumental-inspiration',
        'persona': '/v1/music/generate/persona',
        'continue-custom': '/v1/music/continue/custom',
        'continue-inspiration': '/v1/music/continue/inspiration',
        'upload-continue': '/v1/music/continue/upload',
        'cover': '/v1/music/edit/cover',
        'replace-section': '/v1/music/edit/replace-section',
        'concatenate': '/v1/music/edit/concatenate',
        'stems': '/v1/music/tools/stems',
        'timing': '/v1/music/tools/timing',
    };
    return endpointMap[scene] || '/v1/music/generate/inspiration';
}

// 构建请求体
function buildPayload(scene: string, params: MusicGenerationParams): Record<string, unknown> {
    const basePayload: Record<string, unknown> = {};

    switch (scene) {
        case 'inspiration':
        case 'instrumental-inspiration':
            basePayload.prompt = params.prompt || '';
            if (params.style && params.style.length > 0) {
                basePayload.style = params.style;
            }
            break;

        case 'custom':
            basePayload.title = params.title || '';
            basePayload.lyrics = params.lyrics || '';
            if (params.style && params.style.length > 0) {
                basePayload.style = params.style;
            }
            break;

        case 'instrumental-custom':
            basePayload.prompt = params.prompt || '';
            if (params.style && params.style.length > 0) {
                basePayload.style = params.style;
            }
            break;

        case 'persona':
            basePayload.prompt = params.prompt || '';
            basePayload.persona_id = params.personaId || '';
            break;

        case 'continue-custom':
            basePayload.clip_id = params.clipId || '';
            basePayload.lyrics = params.lyrics || '';
            break;

        case 'continue-inspiration':
            basePayload.clip_id = params.clipId || '';
            basePayload.prompt = params.prompt || '';
            break;

        case 'upload-continue':
            basePayload.clip_id = params.clipId || ''; // 上传后返回的clip_id
            basePayload.prompt = params.prompt || '';
            basePayload.lyrics = params.lyrics || '';
            break;

        case 'cover':
            basePayload.clip_id = params.clipId || '';
            if (params.style && params.style.length > 0) {
                basePayload.style = params.style;
            }
            break;

        case 'replace-section':
            basePayload.clip_id = params.clipId || '';
            // 需要更多参数，这里简化处理
            break;

        case 'concatenate':
            // 需要多个clip_id
            break;

        case 'stems':
            basePayload.clip_id = params.clipId || '';
            break;

        case 'timing':
            basePayload.clip_id = params.clipId || '';
            break;
    }

    // 添加通用参数
    if (params.musicVersion) {
        basePayload.version = params.musicVersion;
    }
    if (params.duration) {
        basePayload.duration = params.duration;
    }

    // 合并自定义参数
    if (params.customParams) {
        Object.assign(basePayload, params.customParams);
    }

    return basePayload;
}

// 生成音乐
export async function generateMusic(
    scene: string,
    params: MusicGenerationParams,
    baseUrl: string,
    apiKey: string
): Promise<MusicTaskResult> {
    const endpoint = getEndpointByScene(scene);
    const payload = buildPayload(scene, params);

    console.log('[Music Generation] Request:', { endpoint, payload });

    const response = await fetch(`${baseUrl}${endpoint}`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`API错误 (${response.status}): ${errorText}`);
    }

    const data = await response.json();
    console.log('[Music Generation] Response:', data);

    // 解析响应，提取taskId或clipId
    const taskId = data.task_id || data.id || data.data?.task_id || data.data?.id;
    const clipId = data.clip_id || data.data?.clip_id;

    if (!taskId && !clipId) {
        throw new Error('未返回任务ID或Clip ID');
    }

    return {
        taskId: taskId || clipId || '',
        clipId,
        status: 'pending',
        progress: 0
    };
}

// 轮询任务状态
export async function pollMusicTask(
    taskId: string,
    baseUrl: string,
    apiKey: string,
    onProgress?: (progress: number) => void,
    maxAttempts = 120 // 最多轮询10分钟（5秒间隔）
): Promise<MusicTaskResult> {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 5000)); // 5秒间隔

        try {
            const response = await fetch(`${baseUrl}/v1/music/tasks/${taskId}`, {
                headers: { 'Authorization': `Bearer ${apiKey}` }
            });

            if (!response.ok) {
                if (attempt < maxAttempts - 1) continue;
                throw new Error(`轮询失败 (${response.status})`);
            }

            const data = await response.json();
            console.log(`[Music Poll] Attempt ${attempt + 1}:`, data);

            const status = (data.status || data.data?.status || '').toUpperCase();
            const progress = data.progress || data.data?.progress || Math.min(10 + attempt * 2, 95);

            if (onProgress) {
                onProgress(typeof progress === 'number' ? progress : parseInt(progress) || 0);
            }

            if (status === 'COMPLETED' || status === 'SUCCESS' || status === 'SUCCEEDED') {
                const audioUrl = data.audio_url || data.url || data.data?.audio_url || data.data?.url;
                const lyrics = data.lyrics || data.data?.lyrics;
                const clipId = data.clip_id || data.data?.clip_id;

                if (!audioUrl) {
                    throw new Error('任务完成但未返回音频URL');
                }

                return {
                    taskId,
                    clipId,
                    status: 'completed',
                    progress: 100,
                    audioUrl,
                    lyrics
                };
            }

            if (status === 'FAILED' || status === 'ERROR') {
                const error = data.error || data.message || '音乐生成失败';
                return {
                    taskId,
                    status: 'failed',
                    progress: 0,
                    error: typeof error === 'string' ? error : JSON.stringify(error)
                };
            }

            // 继续轮询
        } catch (error) {
            console.error(`[Music Poll] Attempt ${attempt + 1} error:`, error);
            if (attempt === maxAttempts - 1) {
                throw error;
            }
        }
    }

    throw new Error('轮询超时');
}

// 查询歌曲详情
export async function queryMusic(
    clipId: string,
    baseUrl: string,
    apiKey: string
): Promise<{
    audioUrl?: string;
    lyrics?: string;
    title?: string;
    duration?: number;
}> {
    const response = await fetch(`${baseUrl}/v1/music/query/${clipId}`, {
        headers: { 'Authorization': `Bearer ${apiKey}` }
    });

    if (!response.ok) {
        throw new Error(`查询失败 (${response.status})`);
    }

    const data = await response.json();
    return {
        audioUrl: data.audio_url || data.url || data.data?.audio_url,
        lyrics: data.lyrics || data.data?.lyrics,
        title: data.title || data.data?.title,
        duration: data.duration || data.data?.duration
    };
}


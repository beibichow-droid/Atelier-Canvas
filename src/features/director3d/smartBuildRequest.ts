import type { ApiConfig } from '../../config/api.types';
import { streamDirectorChat } from './directorChatTransport';
import { SMART_BLOCKOUT_PROMPT, SMART_BUILD_PROMPT, SMART_CAMERA_PROMPT, type SmartBuildMode, type SmartBuildStyle } from './smartBuildScene';
import type { Director3DPersistedState } from './director3dPersistence';

export type SmartBuildProgress = { stage: 'connecting' | 'thinking' | 'generating' | 'validating'; reasoning?: string; receivedChars?: number; summary?: string };
export type SmartBuildRequestOptions = { mode?: SmartBuildMode; style?: SmartBuildStyle; scene?: Director3DPersistedState; execution?: 'local' | 'jimeng'; platformGroup?: string; onProgress?: (progress: SmartBuildProgress) => void };

export async function requestSmartBuild(config: ApiConfig, prompt: string, globalApiKey: string, signal: AbortSignal, options: SmartBuildRequestOptions = {}): Promise<string> {
    signal.throwIfAborted();
    const report = (progress: SmartBuildProgress) => { if (!signal.aborted) options.onProgress?.(progress); };
    const onContent = (content: string) => {
        const summaryMatch = content.match(/"summary"\s*:\s*("(?:[^"\\]|\\.)*")/);
        let summary: string | undefined;
        if (summaryMatch) { try { summary = String(JSON.parse(summaryMatch[1])).slice(0, 500); } catch { /* 等待完整的摘要 */ } }
        report({ stage: 'generating', receivedChars: content.length, ...(summary ? { summary } : {}) });
    };
    report({ stage: 'connecting' });
    const context = options.mode === 'camera' && options.scene ? '\n当前场景：' + JSON.stringify({
        selectedId: options.scene.selectedId, activeShotId: options.scene.activeShotId,
        shots: options.scene.shots?.map(s => ({ id: s.id, name: s.name, cameraId: s.cameraId })),
        fps: options.scene.timeline?.fps, durationSeconds: options.scene.timeline?.durationSeconds,
        objects: options.scene.objects.slice(0, 120).map(o => ({ id: o.id, kind: o.kind, name: o.name, position: o.position, rotation: o.rotation,
            ...(o.kind === 'camera' ? { lookAt: o.lookAt, fov: o.fov, keyframeCount: options.scene?.timeline?.keyframes.filter(k => k.cameraId === o.id).length ?? 0 } : {}) })),
    }) : '';
    const messages = [
        { role: 'system' as const, content: (options.mode === 'camera' ? SMART_CAMERA_PROMPT : options.style === 'blockout' ? SMART_BLOCKOUT_PROMPT : SMART_BUILD_PROMPT)
            + (options.execution === 'jimeng' ? '\n即梦互通限制：搭景只允许geometry，geometry仅可选box/sphere/cylinder/cone/ring。不要使用prism、light、角色、道具、外部素材或父级。镜头沿用上述cameraPlans格式；不输出CLI命令。' : '') },
        { role: 'user' as const, content: prompt.trim() + context },
    ];
    const { content, truncated } = await streamDirectorChat(config, messages, globalApiKey, signal, {
        platformGroup: options.platformGroup, onContent,
        onReasoning: reasoning => report(reasoning ? { stage: 'thinking', reasoning } : { stage: 'thinking' }),
    });
    signal.throwIfAborted();
    if (truncated) throw new Error('场景数据未生成完整，请简化描述后重试');
    report({ stage: 'validating' });
    return content;
}

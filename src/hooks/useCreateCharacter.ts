// 新建角色逻辑 Hook
// 提取新建角色相关的状态和提交逻辑

import { useState, useCallback } from 'react';
import type { Character, HistoryItem } from '../types';
import type { ApiConfig } from '../config/api.types';
import { tUi } from '../i18n/uiLanguage';


interface UseCreateCharacterProps {
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    history: HistoryItem[];
    setCharacterLibrary: React.Dispatch<React.SetStateAction<Character[]>>;
    setCreateCharacterOpen: (open: boolean) => void;
}

export function useCreateCharacter({
    apiConfigs,
    globalApiKey,
    history,
    setCharacterLibrary,
    setCreateCharacterOpen,
}: UseCreateCharacterProps) {
    
    // 默认 API 端点
    const DEFAULT_CHARACTER_ENDPOINT = 'https://ai.comfly.chat/sora/v1/characters';
    
    // 新建角色状态
    const [createCharacterVideoUrl, setCreateCharacterVideoUrl] = useState('');
    const [createCharacterVideoSourceType, setCreateCharacterVideoSourceType] = useState<'url' | 'history'>('url');
    const [createCharacterStartSecond, setCreateCharacterStartSecond] = useState(1);
    const [createCharacterEndSecond, setCreateCharacterEndSecond] = useState(3);
    const [createCharacterSubmitting, setCreateCharacterSubmitting] = useState(false);
    const [createCharacterEndpoint, setCreateCharacterEndpoint] = useState('');
    const [createCharacterSelectedTaskId, setCreateCharacterSelectedTaskId] = useState('');
    const [createCharacterHistoryDropdownOpen, setCreateCharacterHistoryDropdownOpen] = useState(false);

    // 提交创建角色
    const handleCreateCharacter = useCallback(async () => {
        // 验证视频源
        if (createCharacterVideoSourceType === 'url' && !createCharacterVideoUrl.trim()) {
            alert(tUi("请输入视频 URL"));
            return;
        }
        if (createCharacterVideoSourceType === 'history' && !createCharacterSelectedTaskId) {
            alert(tUi("请选择历史记录中的视频"));
            return;
        }
        // 验证时间范围
        const duration = createCharacterEndSecond - createCharacterStartSecond;
        if (duration < 1 || duration > 3) {
            alert(tUi("时间范围必须在 1-3 秒之间"));
            return;
        }
        
        setCreateCharacterSubmitting(true);
        
        try {
            // 获取 Sora API 配置（优先sora-2-pro，其次sora-2）
            const soraConfig = apiConfigs.find(c => c.type === 'Video' && c.id === 'sora-2-pro') ||
                apiConfigs.find(c => c.type === 'Video' && c.id === 'sora-2');
            console.log('[Create Character] Sora config:', soraConfig);
            
            if (!soraConfig) {
                alert(tUi("未找到 Sora 2 模型配置，请先在设置中配置 Sora 2 或 Sora 2 Pro"));
                setCreateCharacterSubmitting(false);
                return;
            }
            
            // 优先使用模型配置的key，其次使用全局key
            const apiKey = soraConfig.key || globalApiKey;
            if (!apiKey) {
                alert(tUi("请先配置 API Key"));
                setCreateCharacterSubmitting(false);
                return;
            }
            
            // 获取视频 URL 和 taskId
            let videoUrl = createCharacterVideoUrl;
            let fromTaskId: string | null = null;
            
            if (createCharacterVideoSourceType === 'history' && createCharacterSelectedTaskId) {
                const selectedItem = history.find(h => h.id === createCharacterSelectedTaskId);
                if (selectedItem?.url) {
                    videoUrl = selectedItem.url;
                }
                const taskForCharacter =
                    selectedItem?.characterSourceTaskId || selectedItem?.remoteTaskId;
                if (taskForCharacter) {
                    fromTaskId = taskForCharacter;
                }
            }
            
            // 构造 API 端点
            const baseUrl = (soraConfig.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
            const endpoint = createCharacterEndpoint.trim() || `${baseUrl}/sora/v1/characters`;
            
            const timestamps = `${createCharacterStartSecond},${createCharacterEndSecond}`;
            const urlTrimmed = videoUrl.trim();
            const useFromTask =
                createCharacterVideoSourceType === 'history' && !!fromTaskId;
            let payload: { from_task: string; timestamps: string } | { url: string; timestamps: string } =
                useFromTask
                    ? { from_task: fromTaskId!, timestamps }
                    : { url: urlTrimmed, timestamps };

            console.log('[Create Character] Request:', { endpoint, payload });

            let resp = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(payload),
            });

            if (!resp.ok) {
                let errText = await resp.text();
                console.error('[Create Character] API Error:', { status: resp.status, errText });
                const taskMissing = /任务不存在|get_origin_task_failed/i.test(errText);
                if (
                    useFromTask &&
                    taskMissing &&
                    urlTrimmed.startsWith('http') &&
                    !urlTrimmed.startsWith('blob:')
                ) {
                    payload = { url: urlTrimmed, timestamps };
                    resp = await fetch(endpoint, {
                        method: 'POST',
                        headers: {
                            Authorization: `Bearer ${apiKey}`,
                            'Content-Type': 'application/json',
                        },
                        body: JSON.stringify(payload),
                    });
                    if (!resp.ok) {
                        errText = await resp.text();
                        console.error('[Create Character] url 重试仍失败:', errText);
                    }
                }
                if (!resp.ok) {
                    if (
                        resp.status === 500 ||
                        errText.includes('get_origin_task_failed') ||
                        errText.includes('任务不存在')
                    ) {
                        alert(
                            tUi("创建失败：服务端无法根据任务 ID 找到原视频，或任务已过期。\n\n请确认视频含音频、外链 mp4 公网可访问，或换时段重试。", ),
                        );
                        return;
                    }
                    throw new Error(`API错误 (${resp.status}): ${errText}`);
                }
            }
            
            const data = await resp.json();
            console.log('[Create Character] Success:', data);
            
            if (data.id && data.username) {
                // 辅助函数：将URL转为DataURL以本地保存
                const urlToDataURL = async (url: string): Promise<string> => {
                    if (!url || url.startsWith('data:')) return url;
                    try {
                        const res = await fetch(url);
                        const blob = await res.blob();
                        return new Promise((resolve) => {
                            const reader = new FileReader();
                            reader.onloadend = () => resolve(reader.result as string);
                            reader.onerror = () => resolve(url);
                            reader.readAsDataURL(blob);
                        });
                    } catch {
                        return url;
                    }
                };
                
                // 将角色图片转为DataURL保存到本地，防止后端清理后丢失
                let localImageUrl = data.profile_picture_url || '';
                if (localImageUrl && localImageUrl.startsWith('http')) {
                    try {
                        localImageUrl = await urlToDataURL(localImageUrl);
                        console.log('[角色库] 图片已转为本地DataURL');
                    } catch (imgErr) {
                        console.warn('[角色库] 图片转换失败，使用原URL:', imgErr);
                    }
                }
                
                const newCharacter: Character = {
                    id: data.id,
                    name: data.username,
                    imageUrl: localImageUrl,
                };
                setCharacterLibrary(prev => [...prev, newCharacter]);
                
                // 重置表单
                setCreateCharacterOpen(false);
                setCreateCharacterVideoUrl('');
                setCreateCharacterSelectedTaskId('');
                setCreateCharacterEndpoint('');
                setCreateCharacterStartSecond(1);
                setCreateCharacterEndSecond(3);
                
                alert(tUi("角色 \"{0}\" 创建成功！", data.username));
            } else {
                throw new Error('返回数据缺少 id 或 username');
            }
        } catch (error) {
            console.error('创建角色失败:', error);
            alert(tUi("创建角色失败，请重试"));
        } finally {
            setCreateCharacterSubmitting(false);
        }
    }, [
        createCharacterVideoUrl,
        createCharacterVideoSourceType,
        createCharacterStartSecond,
        createCharacterEndSecond,
        createCharacterEndpoint,
        createCharacterSelectedTaskId,
        apiConfigs,
        globalApiKey,
        history,
        setCharacterLibrary,
        setCreateCharacterOpen,
    ]);

    return {
        // 状态
        createCharacterVideoUrl,
        createCharacterVideoSourceType,
        createCharacterStartSecond,
        createCharacterEndSecond,
        createCharacterSubmitting,
        createCharacterEndpoint,
        createCharacterSelectedTaskId,
        createCharacterHistoryDropdownOpen,
        DEFAULT_CHARACTER_ENDPOINT,
        
        // 设置器
        setCreateCharacterVideoUrl,
        setCreateCharacterVideoSourceType,
        setCreateCharacterStartSecond,
        setCreateCharacterEndSecond,
        setCreateCharacterEndpoint,
        setCreateCharacterSelectedTaskId,
        setCreateCharacterHistoryDropdownOpen,
        
        // 方法
        handleCreateCharacter,
    };
}

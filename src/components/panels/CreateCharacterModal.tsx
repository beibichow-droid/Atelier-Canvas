import React, { useState } from 'react';
import { X, ChevronRight } from 'lucide-react';
import type { HistoryItem, Character } from '../../types';
import type { ApiConfig } from '../../config/api.types';
import {
    findSoraCharacterApiConfig,
    isFalSoraCharacterEndpoint,
    parseSoraCharacterCreateResponse,
    resolveSoraCharacterEndpoint,
    type SoraCharacterChannel,
} from '../../utils/soraCharacterApi';
import { getDefaultSora2FalCharacterEndpoint } from '../../utils/sora2VideoFal';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface CreateCharacterModalProps {
    isOpen: boolean;
    onClose: () => void;
    isDark: boolean;
    history: HistoryItem[];
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    onSetCharacterLibrary: React.Dispatch<React.SetStateAction<Character[]>>;
}

const DEFAULT_CHARACTER_ENDPOINT = 'https://ai.comfly.chat/sora/v1/characters';

export const CreateCharacterModal: React.FC<CreateCharacterModalProps> = ({
    isOpen,
    onClose,
    isDark,
    history,
    apiConfigs,
    globalApiKey,
    onSetCharacterLibrary,
}) => {
    useUiLanguage();
    const [createCharacterVideoSourceType, setCreateCharacterVideoSourceType] = useState<'url' | 'history'>('url');
    const [createCharacterVideoUrl, setCreateCharacterVideoUrl] = useState('');
    const [createCharacterSelectedTaskId, setCreateCharacterSelectedTaskId] = useState('');
    const [createCharacterStartSecond, setCreateCharacterStartSecond] = useState(1);
    const [createCharacterEndSecond, setCreateCharacterEndSecond] = useState(3);
    const [createCharacterEndpoint, setCreateCharacterEndpoint] = useState('');
    const [createCharacterName, setCreateCharacterName] = useState('');
    const [createCharacterChannel, setCreateCharacterChannel] = useState<SoraCharacterChannel>('auto');
    const [createCharacterSubmitting, setCreateCharacterSubmitting] = useState(false);
    const [createCharacterHistoryDropdownOpen, setCreateCharacterHistoryDropdownOpen] = useState(false);
    const [showSuccessAnimation, setShowSuccessAnimation] = useState(false);

    if (!isOpen) return null;

    const endpointTrimmed = createCharacterEndpoint.trim();
    const useFalChannel =
        createCharacterChannel === 'fal' ||
        (createCharacterChannel === 'auto' && isFalSoraCharacterEndpoint(endpointTrimmed));

    const handleSubmit = async () => {
        if (createCharacterVideoSourceType === 'url' && !createCharacterVideoUrl.trim()) {
            alert(tUi("请输入视频 URL"));
            return;
        }
        if (createCharacterVideoSourceType === 'history' && !createCharacterSelectedTaskId) {
            alert(tUi("请选择历史记录中的视频"));
            return;
        }

        const soraResolved = findSoraCharacterApiConfig(
            apiConfigs,
            createCharacterChannel === 'fal' ? 'fal' : createCharacterChannel === 'comfly' ? 'comfly' : 'auto',
        );
        const useFal =
            createCharacterChannel === 'fal' ||
            (createCharacterChannel !== 'comfly' &&
                (isFalSoraCharacterEndpoint(endpointTrimmed) || !!soraResolved?.isFal));

        if (useFal) {
            const name = createCharacterName.trim();
            if (!name || name.length > 80) {
                alert(tUi("请填写角色名称（1–80 个字符）"));
                return;
            }
        } else {
            const duration = createCharacterEndSecond - createCharacterStartSecond;
            if (duration < 1 || duration > 3) {
                alert(tUi("时间范围必须在 1-3 秒之间"));
                return;
            }
        }

        setCreateCharacterSubmitting(true);

        try {
            if (!soraResolved) {
                alert(tUi("未找到 Sora 模型配置，请先在设置中配置 Sora 2 / Sora 2 Pro 或 Fal 渠道"));
                setCreateCharacterSubmitting(false);
                return;
            }
            const { config: soraConfig } = soraResolved;

            const apiKey = soraConfig.key || globalApiKey;
            if (!apiKey) {
                alert(tUi("请先配置 API Key"));
                setCreateCharacterSubmitting(false);
                return;
            }

            let videoUrl = createCharacterVideoUrl;
            let fromTaskId: string | null = null;

            if (createCharacterVideoSourceType === 'history' && createCharacterSelectedTaskId) {
                const selectedItem = history.find((h) => h.id === createCharacterSelectedTaskId);
                if (selectedItem?.url) {
                    videoUrl = selectedItem.url;
                }
                if (!useFal) {
                    const taskForCharacter =
                        selectedItem?.characterSourceTaskId || selectedItem?.remoteTaskId;
                    if (taskForCharacter) {
                        fromTaskId = taskForCharacter;
                    }
                }
            }

            const baseUrl = (soraConfig.url || 'https://ai.comfly.org').replace(/\/+$/, '');
            const endpoint = resolveSoraCharacterEndpoint(baseUrl, useFal, createCharacterEndpoint);
            const urlTrimmed = videoUrl.trim();

            if (!urlTrimmed.startsWith('http') || urlTrimmed.startsWith('blob:')) {
                alert(tUi("请提供可公网访问的 MP4 视频 URL（Fal 渠道不支持 blob 本地地址）"));
                setCreateCharacterSubmitting(false);
                return;
            }

            let payload: Record<string, unknown>;
            if (useFal) {
                payload = {
                    video_url: urlTrimmed,
                    name: createCharacterName.trim(),
                };
            } else {
                const timestamps = `${createCharacterStartSecond},${createCharacterEndSecond}`;
                const useFromTask =
                    createCharacterVideoSourceType === 'history' && !!fromTaskId;
                payload = useFromTask
                    ? { from_task: fromTaskId!, timestamps }
                    : { url: urlTrimmed, timestamps };
            }

            console.log('[Create Character] Request:', { endpoint, useFal, payload });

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

                if (!useFal) {
                    const taskMissing = /任务不存在|get_origin_task_failed/i.test(errText);
                    const useFromTask =
                        createCharacterVideoSourceType === 'history' && !!fromTaskId;
                    if (
                        useFromTask &&
                        taskMissing &&
                        urlTrimmed.startsWith('http') &&
                        !urlTrimmed.startsWith('blob:')
                    ) {
                        const timestamps = `${createCharacterStartSecond},${createCharacterEndSecond}`;
                        resp = await fetch(endpoint, {
                            method: 'POST',
                            headers: {
                                Authorization: `Bearer ${apiKey}`,
                                'Content-Type': 'application/json',
                            },
                            body: JSON.stringify({ url: urlTrimmed, timestamps }),
                        });
                        if (!resp.ok) {
                            errText = await resp.text();
                        }
                    }
                }

                if (!resp.ok) {
                    if (
                        !useFal &&
                        (resp.status === 500 ||
                            errText.includes('get_origin_task_failed') ||
                            errText.includes('任务不存在'))
                    ) {
                        alert(
                            tUi("创建失败：服务端无法根据任务 ID 找到原视频，或任务已过期。\n\n请确认：1）视频为 Sora2 生成且含音频；2）外链 mp4 须公网可访问；3）换时段重试。", ),
                        );
                        setCreateCharacterSubmitting(false);
                        return;
                    }
                    throw new Error(`API错误 (${resp.status}): ${errText}`);
                }
            }

            const data = (await resp.json()) as Record<string, unknown>;
            console.log('[Create Character] Success:', data);

            const parsed = parseSoraCharacterCreateResponse(data);
            if (parsed) {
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
                let localImageUrl = parsed.imageUrl || '';
                if (localImageUrl && localImageUrl.startsWith('http')) {
                    try {
                        localImageUrl = await urlToDataURL(localImageUrl);
                        console.log('[角色库] 图片已转为本地DataURL');
                    } catch (imgErr) {
                        console.warn('[角色库] 图片转换失败，使用原URL:', imgErr);
                    }
                }
                
                const newCharacter: Character = {
                    id: parsed.id,
                    name: parsed.name,
                    imageUrl: localImageUrl,
                };
                onSetCharacterLibrary(prev => [...prev, newCharacter]);
                
                // 显示成功动画
                setShowSuccessAnimation(true);
                
                // 1秒后关闭弹窗
                setTimeout(() => {
                    // 重置表单
                    onClose();
                    setCreateCharacterVideoUrl('');
                    setCreateCharacterSelectedTaskId('');
                    setCreateCharacterEndpoint('');
                    setCreateCharacterName('');
                    setCreateCharacterChannel('auto');
                    setCreateCharacterStartSecond(1);
                    setCreateCharacterEndSecond(3);
                    setShowSuccessAnimation(false);
                }, 1000);
            } else {
                throw new Error('返回数据缺少 id 或角色名');
            }
        } catch (error) {
            console.error('创建角色失败:', error);
            alert(tUi("创建角色失败，请重试"));
        } finally {
            setCreateCharacterSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center" onClick={onClose}>
            <div 
                className={`w-[500px] max-h-[90vh] overflow-y-auto rounded-lg shadow-2xl flex flex-col relative ${
                    isDark ? 'bg-[#121214] border-zinc-800' : 'bg-white border-zinc-200'
                } border`}
                onClick={(e) => e.stopPropagation()}
            >
                {/* 成功动画遮罩 */}
                {showSuccessAnimation && (
                    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 rounded-lg backdrop-blur-sm">
                        <div className="text-center">
                            <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-green-500 mb-4 animate-bounce">
                                <svg className="w-10 h-10 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                                </svg>
                            </div>
                            <div className="text-white text-lg font-bold">
                                {tUi("角色创建成功！")}</div>
                        </div>
                    </div>
                )}
                
                <div className={`p-4 border-b flex justify-between items-center ${
                    isDark ? 'border-zinc-800' : 'border-zinc-200'
                }`}>
                    <h3 className={`font-bold text-sm ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                        {tUi("新建角色")}</h3>
                    <button onClick={onClose}>
                        <X size={16} className={isDark ? 'text-zinc-500' : 'text-zinc-400'} />
                    </button>
                </div>
                <div className="p-4 space-y-4">
                    {/* 视频源选择 */}
                    <div>
                        <label className={`block text-xs mb-2 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                            {tUi("视频源")}</label>
                        <div className="flex gap-2 mb-2">
                            <button
                                type="button"
                                onClick={() => setCreateCharacterVideoSourceType('url')}
                                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                                    createCharacterVideoSourceType === 'url'
                                        ? isDark
                                            ? 'border-zinc-500 bg-transparent text-zinc-100 hover:bg-zinc-800/60'
                                            : 'border-zinc-900 bg-zinc-900 text-white hover:bg-black'
                                        : isDark
                                            ? 'border-transparent bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
                                            : 'border-transparent bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                                }`}
                            >
                                {tUi("输入视频 URL")}</button>
                            <button
                                type="button"
                                onClick={() => setCreateCharacterVideoSourceType('history')}
                                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                                    createCharacterVideoSourceType === 'history'
                                        ? isDark
                                            ? 'border-zinc-500 bg-transparent text-zinc-100 hover:bg-zinc-800/60'
                                            : 'border-zinc-900 bg-zinc-900 text-white hover:bg-black'
                                        : isDark
                                            ? 'border-transparent bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
                                            : 'border-transparent bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                                }`}
                            >
                                {tUi("从历史记录选择")}</button>
                        </div>
                        
                        {createCharacterVideoSourceType === 'url' ? (
                            <input
                                type="text"
                                value={createCharacterVideoUrl}
                                onChange={(e) => setCreateCharacterVideoUrl(e.target.value)}
                                placeholder={tUi("输入视频 URL...")}
                                className={`w-full px-3 py-2 text-xs rounded border outline-none ${
                                    isDark
                                        ? 'bg-zinc-900 border-zinc-700 text-zinc-200 placeholder-zinc-600'
                                        : 'bg-white border-zinc-300 text-zinc-800 placeholder-zinc-400'
                                }`}
                            />
                        ) : (
                            <div className="relative">
                                {/* 自定义下拉框触发器 */}
                                <div
                                    onClick={() => setCreateCharacterHistoryDropdownOpen(!createCharacterHistoryDropdownOpen)}
                                    className={`w-full px-3 py-2 text-xs rounded border outline-none cursor-pointer flex items-center justify-between ${
                                        isDark
                                            ? 'bg-zinc-900 border-zinc-700 text-zinc-200'
                                            : 'bg-white border-zinc-300 text-zinc-800'
                                    }`}
                                >
                                    <span className={createCharacterSelectedTaskId ? '' : 'opacity-60'}>
                                        {createCharacterSelectedTaskId 
                                            ? (() => {
                                                const item = history.find(h => h.id === createCharacterSelectedTaskId);
                                                return item ? `${(item.prompt || '未命名').slice(0, 40)}... - ${item.time}` : '选择历史记录中的视频...';
                                            })()
                                            : tUi("选择历史记录中的视频...")
                                        }
                                    </span>
                                    <ChevronRight size={14} className={`transition-transform ${createCharacterHistoryDropdownOpen ? 'rotate-90' : ''}`} />
                                </div>
                                
                                {/* 下拉列表 - 带缩略图 */}
                                {createCharacterHistoryDropdownOpen && (
                                    <div className={`absolute z-50 w-full mt-1 rounded-lg border shadow-xl max-h-80 overflow-y-auto custom-scrollbar ${
                                        isDark
                                            ? 'bg-zinc-900 border-zinc-700'
                                            : 'bg-white border-zinc-300'
                                    }`}>
                                        {history.filter(h => h.type === 'video' && h.status === 'completed' && h.url).length === 0 ? (
                                            <div className={`p-4 text-xs text-center ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                                {tUi("暂无已完成的视频")}</div>
                                        ) : (
                                            history.filter(h => h.type === 'video' && h.status === 'completed' && h.url).map(item => (
                                                <div
                                                    key={item.id}
                                                    onClick={() => {
                                                        setCreateCharacterSelectedTaskId(item.id);
                                                        setCreateCharacterHistoryDropdownOpen(false);
                                                        if (item.url) {
                                                            setCreateCharacterVideoUrl(item.url);
                                                        }
                                                    }}
                                                    className={`flex items-center gap-3 p-2 cursor-pointer transition-colors ${
                                                        isDark ? 'hover:bg-zinc-800' : 'hover:bg-zinc-100'
                                                    }`}
                                                >
                                                    {/* 视频缩略图 */}
                                                    <div className={`w-20 h-12 flex-shrink-0 rounded overflow-hidden ${
                                                        isDark ? 'bg-zinc-800' : 'bg-zinc-200'
                                                    }`}>
                                                        <video
                                                            src={item.url}
                                                            className="w-full h-full object-cover"
                                                            muted
                                                            preload="metadata"
                                                        />
                                                    </div>
                                                    {/* 视频信息 */}
                                                    <div className="flex-1 min-w-0">
                                                        <div className={`text-xs font-medium truncate ${
                                                            isDark ? 'text-zinc-200' : 'text-zinc-800'
                                                        }`}>
                                                            {(item.prompt || '未命名视频').slice(0, 50)}
                                                        </div>
                                                        <div className={`text-[10px] mt-0.5 flex items-center gap-2 ${
                                                            isDark ? 'text-zinc-500' : 'text-zinc-400'
                                                        }`}>
                                                            <span>{item.modelName || tUi("未知模型")}</span>
                                                            <span>•</span>
                                                            <span>{item.time}</span>
                                                        </div>
                                                    </div>
                                                </div>
                                            ))
                                        )}
                                    </div>
                                )}
                                
                                {/* 点击外部关闭下拉框 */}
                                {createCharacterHistoryDropdownOpen && (
                                    <div 
                                        className="fixed inset-0 z-40" 
                                        onClick={() => setCreateCharacterHistoryDropdownOpen(false)}
                                    />
                                )}
                            </div>
                        )}
                        
                        {/* 视频预览 */}
                        {createCharacterVideoUrl && (
                            <div className="mt-2" onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
                                <video 
                                    controls 
                                    className="w-full h-40 object-contain bg-black rounded-lg" 
                                    src={createCharacterVideoUrl}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                    }}
                                    onMouseDown={(e) => {
                                        e.stopPropagation();
                                    }}
                                    onPlay={(e) => {
                                        const video = e.currentTarget;
                                        video.setAttribute('data-user-controlled', 'true');
                                        video.setAttribute('data-user-playing', 'true');
                                    }}
                                    onPause={(e) => {
                                        const video = e.currentTarget;
                                        video.setAttribute('data-user-controlled', 'true');
                                        video.setAttribute('data-user-playing', 'false');
                                    }}
                                    onDoubleClick={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                    }}
                                />
                            </div>
                        )}
                    </div>
                    
                    <div>
                        <label className={`block text-xs mb-2 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                            {tUi("角色渠道")}</label>
                        <div className="flex gap-2 flex-wrap mb-2">
                            {(
                                [
                                    ['auto', '自动'],
                                    ['comfly', 'Comfly'],
                                    ['fal', 'Fal'],
                                ] as const
                            ).map(([id, label]) => (
                                <button
                                    key={id}
                                    type="button"
                                    onClick={() => setCreateCharacterChannel(id)}
                                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                                        createCharacterChannel === id
                                            ? isDark
                                                ? 'border-zinc-500 bg-transparent text-zinc-100'
                                                : 'border-zinc-900 bg-zinc-900 text-white'
                                            : isDark
                                              ? 'border-transparent bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
                                              : 'border-transparent bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                                    }`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {useFalChannel && (
                        <div>
                            <label className={`block text-xs mb-2 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                {tUi("角色名称（提示词中用 @名称 引用，1–80 字符）")}</label>
                            <input
                                type="text"
                                value={createCharacterName}
                                onChange={(e) => setCreateCharacterName(e.target.value)}
                                placeholder={tUi("例如：Alex")}
                                maxLength={80}
                                className={`w-full px-3 py-2 text-xs rounded border outline-none ${
                                    isDark
                                        ? 'bg-zinc-900 border-zinc-700 text-zinc-200 placeholder-zinc-600'
                                        : 'bg-white border-zinc-300 text-zinc-800 placeholder-zinc-400'
                                }`}
                            />
                            <p className={`text-[10px] mt-1 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                {tUi("Fal 使用整段视频（最长 4 秒、720p+）；无需选择时间片段")}</p>
                        </div>
                    )}

                    {/* 时间范围 */}
                    {!useFalChannel && (
                    <div>
                        <label className={`block text-xs mb-2 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                            {tUi("时间范围（秒，间隔需在 1-3 秒之间）")}</label>
                        <div className="flex gap-2 items-center">
                            <input
                                type="number"
                                min="0"
                                step="0.1"
                                value={createCharacterStartSecond}
                                onChange={(e) => setCreateCharacterStartSecond(parseFloat(e.target.value) || 0)}
                                className={`w-20 px-2 py-1.5 text-xs rounded border outline-none ${
                                    isDark
                                        ? 'bg-zinc-900 border-zinc-700 text-zinc-200'
                                        : 'bg-white border-zinc-300 text-zinc-800'
                                }`}
                            />
                            <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{tUi("到")}</span>
                            <input
                                type="number"
                                min="0"
                                step="0.1"
                                value={createCharacterEndSecond}
                                onChange={(e) => setCreateCharacterEndSecond(parseFloat(e.target.value) || 0)}
                                className={`w-20 px-2 py-1.5 text-xs rounded border outline-none ${
                                    isDark
                                        ? 'bg-zinc-900 border-zinc-700 text-zinc-200'
                                        : 'bg-white border-zinc-300 text-zinc-800'
                                }`}
                            />
                            <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {tUi("秒（间隔: ")}{(createCharacterEndSecond - createCharacterStartSecond).toFixed(1)}s）
                            </span>
                        </div>
                    </div>
                    )}

                    {/* API 接口地址 */}
                    <div>
                        <label className={`block text-xs mb-2 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                            {tUi("API 接口地址 (API Endpoint)")}</label>
                        <input
                            type="text"
                            value={createCharacterEndpoint}
                            onChange={(e) => setCreateCharacterEndpoint(e.target.value)}
                            placeholder={
                                useFalChannel
                                    ? getDefaultSora2FalCharacterEndpoint('https://ai.comfly.org')
                                    : DEFAULT_CHARACTER_ENDPOINT
                            }
                            className={`w-full px-3 py-2 text-xs rounded border outline-none font-mono ${
                                isDark
                                    ? 'bg-zinc-900 border-zinc-700 text-zinc-200 placeholder-zinc-600'
                                    : 'bg-white border-zinc-300 text-zinc-800 placeholder-zinc-400'
                            }`}
                            onFocus={(e) => {
                                if (!e.target.value) {
                                    setCreateCharacterEndpoint(DEFAULT_CHARACTER_ENDPOINT);
                                }
                            }}
                        />
                        <p className={`text-[10px] mt-1 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                            {tUi("默认自动填充，可根据服务商要求修改路径")}</p>
                    </div>
                    
                    {/* 提交按钮 */}
                    <div className="flex justify-end gap-2 pt-2">
                        <button
                            onClick={onClose}
                            className={`px-4 py-2 text-xs rounded transition-colors ${
                                isDark
                                    ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                                    : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                            }`}
                        >
                            {tUi("取消")}</button>
                        <button
                            type="button"
                            onClick={handleSubmit}
                            disabled={createCharacterSubmitting}
                            className={`px-4 py-2 text-xs font-medium rounded-lg border transition-all transform active:scale-95 ${
                                createCharacterSubmitting
                                    ? 'border-zinc-600 bg-zinc-600 text-zinc-300 cursor-not-allowed'
                                    : isDark
                                        ? 'border-zinc-500 bg-transparent text-zinc-100 hover:bg-zinc-800/60'
                                        : 'border-zinc-900 bg-zinc-900 text-white hover:bg-black'
                            }`}
                        >
                            {createCharacterSubmitting ? (
                                <span className="flex items-center gap-2">
                                    <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24">
                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                                    </svg>
                                    {tUi("创建中...")}</span>
                            ) : tUi("创建角色")}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default CreateCharacterModal;

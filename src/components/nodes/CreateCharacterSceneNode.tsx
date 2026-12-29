import React from 'react';
import { User } from 'lucide-react';
import type { CanvasNode, Connection, Character } from '../../types';
import type { ApiConfig } from './types';
import {
    findSoraCharacterApiConfig,
    parseSoraCharacterCreateResponse,
    resolveSoraCharacterEndpoint,
} from '../../utils/soraCharacterApi';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface CreateCharacterSceneNodeProps {
    node: CanvasNode;
    nodes: CanvasNode[];
    connections: Connection[];
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    setCharacterLibrary: React.Dispatch<React.SetStateAction<Character[]>>;
}

export const CreateCharacterSceneNode: React.FC<CreateCharacterSceneNodeProps> = ({
    node,
    nodes,
    connections,
    isDark,
    updateNode,
    apiConfigs,
    globalApiKey,
    setCharacterLibrary
}) => {
    useUiLanguage();
    const isCharacter = node.type === 'create-character';
    const title = isCharacter ? '创建角色' : '创建场景';
    
    // 获取时间范围
    const uiStartSecond = (node.settings?.startSecond as number) ?? 1;
    const uiEndSecond = (node.settings?.endSecond as number) ?? 3;
    
    // 从连接的视频节点获取视频URL
    const nodesMap = new Map(nodes.map(n => [n.id, n]));
    const videoNode = connections
        .filter(c => c.to === node.id)
        .map(c => nodesMap.get(c.from))
        .find(n => n?.type === 'generate-character-video' || n?.type === 'generate-scene-video');
    const videoUrl = (videoNode?.settings?.videoUrl as string) || videoNode?.content || '';

    // 创建角色/场景的处理函数
    const handleCreate = async () => {
        const name = (node.settings?.name as string) || '';
        if (!name || name.trim().length === 0) {
            alert(tUi("请填写{0}名称", isCharacter ? '角色' : '场景'));
            return;
        }
        
        if (isCharacter) {
            const soraResolved = findSoraCharacterApiConfig(apiConfigs, 'auto');
            const useFal = soraResolved?.isFal ?? false;

            if (!useFal) {
                if (uiEndSecond - uiStartSecond < 1 || uiEndSecond - uiStartSecond > 3) {
                    alert(tUi("时间范围必须在 1-3 秒之间"));
                    return;
                }
            }

            if (!videoUrl) {
                alert(tUi("找不到关联的视频节点或视频URL"));
                return;
            }

            if (!soraResolved) {
                alert(tUi("未找到 Sora 模型配置，请先在设置中配置 Sora 2 / Fal 渠道"));
                return;
            }

            const { config: soraConfig } = soraResolved;
            const apiKey = soraConfig.key || globalApiKey;
            if (!apiKey) {
                alert(tUi("请先配置 API Key"));
                return;
            }

            const urlTrimmed = String(videoUrl).trim();
            if (!urlTrimmed.startsWith('http') || urlTrimmed.startsWith('blob:')) {
                alert(tUi("请提供可公网访问的 MP4 视频 URL"));
                return;
            }

            updateNode(node.id, { settings: { ...node.settings, isCreating: true, createProgress: 10, createError: null } });

            try {
                const baseUrl = (soraConfig.url || 'https://ai.comfly.org').replace(/\/+$/, '');
                const endpoint = resolveSoraCharacterEndpoint(baseUrl, useFal);
                const payload = useFal
                    ? { video_url: urlTrimmed, name: name.trim() }
                    : { url: urlTrimmed, timestamps: `${uiStartSecond},${uiEndSecond}` };
                
                updateNode(node.id, { settings: { ...node.settings, isCreating: true, createProgress: 50 } });
                
                const resp = await fetch(endpoint, {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                
                updateNode(node.id, { settings: { ...node.settings, isCreating: true, createProgress: 90 } });
                
                if (!resp.ok) {
                    const errText = await resp.text();
                    throw new Error(`API错误 (${resp.status}): ${errText || resp.statusText}`);
                }
                
                const data = await resp.json();
                console.log('[Create Character Node] Success:', data);
                
                updateNode(node.id, { settings: { ...node.settings, isCreating: true, createProgress: 100 } });
                
                const parsed = parseSoraCharacterCreateResponse(data as Record<string, unknown>);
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
                        description: String((data as Record<string, unknown>).permalink || ''),
                    };
                    
                    // 更新状态和localStorage
                    setCharacterLibrary(prev => {
                        const updated = [...prev, newCharacter];
                        try {
                            localStorage.setItem('qiaodoumayi_characters', JSON.stringify(updated));
                        } catch (err) {
                            console.error('保存角色库失败:', err);
                        }
                        return updated;
                    });
                    
                    setTimeout(() => {
                        updateNode(node.id, { settings: { ...node.settings, isCreating: false, createProgress: 0, createError: null } });
                        alert(tUi("角色 \"{0}\" 创建成功！已添加到 Sora 角色库", parsed.name));
                    }, 500);
                } else {
                    throw new Error('返回数据缺少 id 或角色名');
                }
            } catch (err) {
                console.error('[Create Character Node] Failed:', err);
                const msg = (err as Error).message || '创建失败';
                updateNode(node.id, { settings: { ...node.settings, isCreating: false, createProgress: 0, createError: msg } });
                alert(tUi("创建角色失败: {0}", msg));
            }
        } else {
            // 场景创建逻辑
            console.log('创建场景', { name, startSecond: uiStartSecond, endSecond: uiEndSecond });
            alert(tUi("场景创建功能待实现"));
        }
    };

    return (
        <div className={`relative w-full h-full flex flex-col transition-colors pointer-events-auto ${
            isDark ? 'bg-[#1f1f1f]/80' : 'bg-zinc-100'
        }`}>
            <div className={`flex items-center gap-1.5 px-3 py-2 border-b text-xs font-semibold shrink-0 ${
                isDark ? 'text-zinc-300 border-zinc-800' : 'text-zinc-700 border-zinc-200'
            }`}>
                <User size={12} className={isCharacter ? "text-blue-500" : "text-green-500"} />
                <span>{tUi(title)}</span>
            </div>
            
            <div className="flex-1 flex flex-col gap-3 p-3 overflow-y-auto min-h-0">
                {/* 名称输入 */}
                <div>
                    <label className="text-[10px] block mb-1 text-zinc-500">{isCharacter ? tUi("角色名称") : tUi("场景名称")}</label>
                    <input
                        type="text"
                        value={(node.settings?.name as string) || ''}
                        onChange={(e) => updateNode(node.id, { settings: { ...node.settings, name: e.target.value } })}
                        placeholder={isCharacter ? tUi("输入角色名称...") : tUi("输入场景名称...")}
                        className={`w-full px-2 py-1 rounded text-xs border ${
                            isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-200' : 'bg-white border-zinc-300 text-zinc-800'
                        }`}
                        onMouseDown={(e) => e.stopPropagation()}
                    />
                </div>
                
                {/* 时间范围 */}
                <div>
                    <label className="text-[10px] block mb-1 text-zinc-500">{tUi("时间范围（秒，间隔需在 1-3 秒之间）")}</label>
                    <div className="flex gap-2 items-center flex-wrap">
                        <input
                            type="number"
                            min="0"
                            step="0.1"
                            value={uiStartSecond}
                            onChange={(e) => updateNode(node.id, { settings: { ...node.settings, startSecond: parseFloat(e.target.value) || 0 } })}
                            className={`w-20 px-2 py-1 rounded text-xs border ${
                                isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-200' : 'bg-white border-zinc-300 text-zinc-800'
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                        />
                        <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{tUi("到")}</span>
                        <input
                            type="number"
                            min="0"
                            step="0.1"
                            value={uiEndSecond}
                            onChange={(e) => updateNode(node.id, { settings: { ...node.settings, endSecond: parseFloat(e.target.value) || 0 } })}
                            className={`w-20 px-2 py-1 rounded text-xs border ${
                                isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-200' : 'bg-white border-zinc-300 text-zinc-800'
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                        />
                        <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                            {tUi("秒（间隔: ")}{(uiEndSecond - uiStartSecond).toFixed(1)}s）
                        </span>
                    </div>
                </div>
                
                {/* 视频预览 */}
                {videoUrl ? (
                    <div className="relative w-full aspect-video bg-black rounded-lg overflow-hidden">
                        <video
                            src={videoUrl}
                            controls
                            className="w-full h-full object-contain"
                            preload="metadata"
                            onMouseDown={(e) => e.stopPropagation()}
                        />
                    </div>
                ) : (
                    <div className={`w-full aspect-video rounded border-2 border-dashed flex items-center justify-center ${
                        isDark ? 'border-zinc-700' : 'border-zinc-300'
                    }`}>
                        <span className={`text-sm ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                            {tUi("请先在视频节点生成视频")}</span>
                    </div>
                )}
            </div>
            
            {/* 进度条显示 */}
            {!!node.settings?.isCreating && (
                <div className={`px-3 py-2 border-t shrink-0 ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                    <div className="flex items-center gap-2 mb-2">
                        <div className="flex-1">
                            <div className="flex items-center justify-between mb-1">
                                <span className="text-[10px] text-zinc-500">{tUi(title)}{tUi("中...")}</span>
                                <span className="text-[10px] text-zinc-500">{`${Number(node.settings?.createProgress ?? 0)}%`}</span>
                            </div>
                            <div className={`w-full h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'}`}>
                                <div className="h-full bg-blue-500 transition-all duration-300" style={{ width: `${(node.settings?.createProgress as number) || 0}%` }} />
                            </div>
                        </div>
                    </div>
                    {typeof node.settings?.createError === 'string' && node.settings.createError && (
                        <div className="text-[10px] text-red-500 mt-1">{node.settings.createError}</div>
                    )}
                </div>
            )}
            
            {/* 创建按钮 */}
            <div className={`px-3 py-2 border-t shrink-0 ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                <button
                    className={`w-full py-2 rounded text-xs font-medium transition-colors ${
                        node.settings?.isCreating
                            ? 'bg-zinc-400 cursor-not-allowed text-white'
                            : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white'
                    }`}
                    disabled={!!node.settings?.isCreating}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={handleCreate}
                >
                    {tUi("创建")}{isCharacter ? tUi("角色") : tUi("场景")}
                </button>
            </div>
        </div>
    );
};

export default CreateCharacterSceneNode;

import { RoundedSelect } from '../UI/RoundedSelect';
import { resolveModelConfigApiKey } from '../../utils/savedApiKeys';
import React, { useEffect, useRef } from 'react';
import { FileText } from 'lucide-react';
import type { CanvasNode, Connection, NodeType } from '../../types';
import type { ApiConfig } from '../../config/api.types';
import { getModelProviderDisplayLabel } from '../../config/api.constants';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface DescriptionNodeProps {
    node: CanvasNode;
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
}

const DescriptionNode: React.FC<DescriptionNodeProps> = ({
    node,
    isDark,
    updateNode,
    setNodes,
    setConnections,
    apiConfigs,
    globalApiKey,
}) => {
    useUiLanguage();
    const isCharacter = node.type === 'character-description';
    const title = isCharacter ? '角色描述' : '场景描述';
    const containerRef = useRef<HTMLDivElement>(null);
    const refImageAreaRef = useRef<HTMLDivElement>(null);
    
    // 添加全局粘贴事件监听
    useEffect(() => {
        const handleGlobalPaste = async (e: ClipboardEvent) => {
            // 检查是否在当前节点的参考图区域内
            if (!refImageAreaRef.current) return;
            
            const activeElement = document.activeElement;
            const isRefAreaFocused = refImageAreaRef.current === activeElement || refImageAreaRef.current.contains(activeElement);
            
            // 只有当参考图区域获得焦点时才处理粘贴
            if (!isRefAreaFocused) return;
            
            console.log('[DescriptionNode] Global paste event triggered');
            
            const items = Array.from(e.clipboardData?.items || []);
            const imageItems = items.filter(it => it.type && it.type.startsWith('image/'));
            
            console.log('[DescriptionNode] Found image items:', imageItems.length);
            
            if (imageItems.length === 0) {
                console.log('[DescriptionNode] No image items in clipboard');
                return;
            }
            
            // 阻止默认粘贴行为
            e.preventDefault();
            e.stopPropagation();
            
            const currentImages = (node.settings?.referenceImages as string[]) || [];
            const remaining = Math.max(0, 4 - currentImages.length);
            const toAdd = imageItems.slice(0, remaining);
            
            if (toAdd.length === 0) {
                console.log('[DescriptionNode] Already have 4 images, cannot add more');
                return;
            }
            
            console.log('[DescriptionNode] Processing', toAdd.length, 'images');
            
            try {
                const newImages = await Promise.all(
                    toAdd.map((item) => {
                        return new Promise<string>((resolve, reject) => {
                            const file = item.getAsFile();
                            if (!file) {
                                reject(new Error('Failed to get file'));
                                return;
                            }
                            const reader = new FileReader();
                            reader.onload = (ev) => {
                                resolve(ev.target?.result as string);
                            };
                            reader.onerror = () => {
                                reject(new Error('Failed to read file'));
                            };
                            reader.readAsDataURL(file);
                        });
                    })
                );
                
                console.log('[DescriptionNode] Successfully processed', newImages.length, 'images');
                
                updateNode(node.id, { 
                    settings: { 
                        ...node.settings, 
                        referenceImages: [...currentImages, ...newImages] 
                    } 
                });
            } catch (error) {
                console.error('[DescriptionNode] Failed to process images:', error);
            }
        };
        
        document.addEventListener('paste', handleGlobalPaste);
        return () => {
            document.removeEventListener('paste', handleGlobalPaste);
        };
    }, [node.id, node.settings, updateNode]);
    
    const styles = [
        { value: 'none', label: '无' },
        { value: '2d-anime', label: '2D动漫' },
        { value: '3d-anime', label: '3D动漫' },
        { value: 'realistic', label: '写实' },
        { value: 'selfie', label: '自拍' },
        { value: 'news', label: '新闻' },
        { value: 'manga', label: '漫画' }
    ];
    const durations = ['10s', '15s'];
    
    const getStylePrefix = (style: string) => {
        switch(style) {
            case '2d-anime': return '2D动漫风格';
            case '3d-anime': return '3D动漫风格';
            case 'realistic': return '写实风格';
            case 'selfie': return '自拍风格';
            case 'news': return '新闻风格';
            case 'manga': return '漫画风格';
            default: return '动漫风格';
        }
    };
    
    const defaultPrompt = isCharacter
        ? `动漫风格，全身视角，名叫${node.settings?.characterName || '{角色名}'}的角色站在白色背景前，${node.settings?.description || ''}，正在用中文普通话面向镜头做自我介绍`
        : node.settings?.description as string || '';
    
    const filterCharacterPromptLocal = (prompt: string) => {
        if (!prompt) return '';
        let filtered = prompt.replace(/["'""「」](.*?)[^,，。；！？、\s]["'""「」]/g, '');
        filtered = filtered.replace(/利用《.*?》游戏.*?/g, '');
        filtered = filtered.replace(/内心(.*?)(?=[，。；！？、\s])/g, '');
        filtered = filtered.replace(/(推动|拉动|操作|转身|站立|走动|说|介绍|正在|负责|穿着|站在|面对|做)(.*?)(?=[，。；！？、\s])/g, '');
        filtered = filtered.replace(/(天命杠杆|战舰|游戏|操作|控制|推进|推动|极低速度|以极低速度|最终|最后|现在|正在|目前|此前|起先|起初)/g, '');
        filtered = filtered.replace(/，然后缓慢转一圈360度全方位展示身体/g, '');
        filtered = filtered.replace(/(背景|场景|环境|建筑|地点|位置|周围|附近|后面|前面|旁边)(.*?)(?=[，。；！？、\s])/g, '');
        filtered = filtered.replace(/，+/g, '，').replace(/^，|，$/g, '').trim();
        return filtered;
    };
    
    const handleRefDrop = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const files = Array.from(e.dataTransfer.files || []);
        if (files.length === 0) return;
        const currentImages = (node.settings?.referenceImages as string[]) || [];
        const newImages: string[] = [];
        files.slice(0, 4 - currentImages.length).forEach(file => {
            if (file.type.startsWith('image/')) {
                const reader = new FileReader();
                reader.onload = (ev) => {
                    newImages.push(ev.target?.result as string);
                    if (newImages.length === files.slice(0, 4 - currentImages.length).length) {
                        updateNode(node.id, { settings: { ...node.settings, referenceImages: [...currentImages, ...newImages] } });
                    }
                };
                reader.readAsDataURL(file);
            }
        });
    };
    
    const handleRefPaste = async (e: React.ClipboardEvent) => {
        e.preventDefault();
        e.stopPropagation();
        
        console.log('[DescriptionNode] Paste event triggered');
        
        const items = Array.from(e.clipboardData?.items || []);
        const imageItems = items.filter(it => it.type && it.type.startsWith('image/'));
        
        console.log('[DescriptionNode] Found image items:', imageItems.length);
        
        if (imageItems.length === 0) {
            console.log('[DescriptionNode] No image items in clipboard');
            return;
        }
        
        const currentImages = (node.settings?.referenceImages as string[]) || [];
        const remaining = Math.max(0, 4 - currentImages.length);
        const toAdd = imageItems.slice(0, remaining);
        
        if (toAdd.length === 0) {
            console.log('[DescriptionNode] Already have 4 images, cannot add more');
            return;
        }
        
        console.log('[DescriptionNode] Processing', toAdd.length, 'images');
        
        // 使用 Promise.all 来并行处理所有图片
        const newImages = await Promise.all(
            toAdd.map((item) => {
                return new Promise<string>((resolve, reject) => {
                    const file = item.getAsFile();
                    if (!file) {
                        reject(new Error('Failed to get file'));
                        return;
                    }
                    const reader = new FileReader();
                    reader.onload = (ev) => {
                        resolve(ev.target?.result as string);
                    };
                    reader.onerror = () => {
                        reject(new Error('Failed to read file'));
                    };
                    reader.readAsDataURL(file);
                });
            })
        );
        
        console.log('[DescriptionNode] Successfully processed', newImages.length, 'images');
        
        updateNode(node.id, { 
            settings: { 
                ...node.settings, 
                referenceImages: [...currentImages, ...newImages] 
            } 
        });
    };

    const handleEnhancePrompt = async () => {
        const currentPrompt = (node.settings?.prompt as string) || defaultPrompt;
        if (!currentPrompt || currentPrompt.trim().length === 0) {
            alert(tUi("请先输入提示词"));
            return;
        }
        const chatModelId = (node.settings?.chatModel as string) || apiConfigs.find(c => c.type === 'Chat')?.id;
        if (!chatModelId) {
            alert(tUi("请先选择大模型"));
            return;
        }
        const chatConfig = apiConfigs.find(c => c.id === chatModelId);
        if (!chatConfig) {
            alert(tUi("未找到大模型配置"));
            return;
        }
        const apiKey = resolveModelConfigApiKey(chatConfig, globalApiKey);
        if (!apiKey) {
            alert(tUi("请先配置API Key"));
            return;
        }
        updateNode(node.id, { settings: { ...node.settings, isEnhancing: true } });
        try {
            const baseUrl = (chatConfig.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
            const response = await fetch(`${baseUrl}/v1/chat/completions`, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    model: chatConfig.modelName || 'gpt-5.5',
                    messages: [
                        { role: 'system', content: '你是一个场景描述增强专家。请根据用户提供的场景描述，增加更多细节，包括环境氛围、光线、材质、色彩、空间布局等，但必须确保不包含任何人物、角色、字符。输出应详细且生动，只包含场景特征描述。' },
                        { role: 'user', content: currentPrompt }
                    ],
                    temperature: 0.7
                })
            });
            if (!response.ok) throw new Error('增强场景描述失败');
            const data = await response.json();
            const enhanced = data.choices?.[0]?.message?.content?.trim() || currentPrompt;
            updateNode(node.id, { settings: { ...node.settings, prompt: enhanced, isEnhancing: false } });
        } catch (error) {
            console.error('增强场景描述失败:', error);
            updateNode(node.id, { settings: { ...node.settings, isEnhancing: false } });
            alert(tUi("增强场景描述失败，请重试"));
        }
    };

    const handleGenerate = () => {
        const currentMode = (node.settings?.mode as string) || 'video';
        const currentPrompt = (node.settings?.prompt as string) || defaultPrompt;
        const referenceImages = (node.settings?.referenceImages as string[]) || [];
        
        if (!currentPrompt.trim()) {
            alert(tUi("请输入提示词"));
            return;
        }
        
        if (currentMode === 'image') {
            const worldX = node.x + node.width + 100;
            const worldY = node.y + node.height / 2;
            const imageNodeId = `node-${Date.now()}`;
            const imageNode = {
                id: imageNodeId,
                type: (isCharacter ? 'generate-character-image' : 'generate-scene-image') as NodeType,
                x: worldX - 200,
                y: worldY - 200,
                width: 400,
                height: 450,
                settings: {
                    model: (node.settings?.imageModel as string) || apiConfigs.find(c => c.type === 'Image')?.id || '',
                    prompt: currentPrompt,
                    chatModel: node.settings?.chatModel,
                    ratio: (node.settings?.imageRatio as string) || '16:9',
                    resolution: (node.settings?.imageResolution as string) || '2K',
                    referenceImages: referenceImages,
                    sourceType: node.type,
                    sourceId: node.id
                }
            };
            setNodes(prev => [...prev, imageNode]);
            setConnections(prev => [...prev, {
                id: `conn-${Date.now()}`,
                from: node.id,
                to: imageNodeId
            }]);
            return;
        }
        
        // 视频模式
        const worldX = node.x + node.width + 100;
        const worldY = node.y + node.height / 2;
        const videoNodeId = `node-${Date.now()}`;
        const videoNode = {
            id: videoNodeId,
            type: (isCharacter ? 'generate-character-video' : 'generate-scene-video') as NodeType,
            x: worldX - 200,
            y: worldY - 200,
            width: 400,
            height: 450,
            settings: {
                model: 'sora-2',
                duration: (node.settings?.duration as string) || '15s',
                ratio: '16:9',
                videoPrompt: currentPrompt,
                referenceImages: referenceImages,
                sourceType: node.type,
                sourceId: node.id
            }
        };
        setNodes(prev => [...prev, videoNode]);
        setConnections(prev => [...prev, {
            id: `conn-${Date.now()}`,
            from: node.id,
            to: videoNodeId
        }]);
    };

    return (
        <div 
            ref={containerRef}
            className={`relative w-full h-full flex flex-col transition-colors pointer-events-auto ${
                isDark ? 'bg-[#1f1f1f]/80' : 'bg-zinc-100'
            }`}
        >
            {/* 标题栏 */}
            <div className={`flex items-center justify-between px-3 py-2 border-b text-xs font-semibold shrink-0 ${
                isDark ? 'text-zinc-300 border-zinc-800' : 'text-zinc-700 border-zinc-200'
            }`}>
                <div className="flex items-center gap-1.5">
                    <FileText size={12} className={isCharacter ? "text-red-500" : "text-green-500"} />
                    <span>{tUi(title)}</span>
                </div>
                {isCharacter && (node.settings?.characterName as string) && (
                    <div className="text-[10px] text-zinc-500">{tUi("角色: ")}{node.settings?.characterName as string}</div>
                )}
            </div>
            
            <div className="flex-1 flex flex-col gap-2 p-3 overflow-hidden min-h-0">
                {/* 模式切换 */}
                <div className="flex items-center gap-2 shrink-0">
                    <button
                        className={`px-2 py-1 rounded text-[10px] transition-colors ${
                            (node.settings?.mode || 'video') === 'video'
                                ? 'bg-blue-500 text-white'
                                : isDark
                                    ? 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
                                    : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                        }`}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={() => {
                            const currentPrompt = (node.settings?.prompt as string) || defaultPrompt;
                            if (isCharacter) {
                                const newPrompt = currentPrompt.includes('360度') 
                                    ? currentPrompt 
                                    : currentPrompt + '，然后缓慢转一圈360度全方位展示身体';
                                updateNode(node.id, { settings: { ...node.settings, mode: 'video', prompt: newPrompt } });
                            } else {
                                updateNode(node.id, { settings: { ...node.settings, mode: 'video' } });
                            }
                        }}
                    >
                        {tUi("视频模式")}</button>
                    <button
                        className={`px-2 py-1 rounded text-[10px] transition-colors ${
                            node.settings?.mode === 'image'
                                ? 'bg-blue-500 text-white'
                                : isDark
                                    ? 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
                                    : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                        }`}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={() => {
                            const currentPrompt = (node.settings?.prompt as string) || defaultPrompt;
                            if (isCharacter) {
                                const newPrompt = currentPrompt.replace(/，然后缓慢转一圈360度全方位展示身体/g, '');
                                updateNode(node.id, { settings: { ...node.settings, mode: 'image', prompt: newPrompt } });
                            } else {
                                updateNode(node.id, { settings: { ...node.settings, mode: 'image' } });
                            }
                        }}
                    >
                        {tUi("图片模式")}</button>
                </div>
                
                {/* 提示词输入区域 */}
                <div className="flex-1 flex flex-col gap-1 min-h-0">
                    <div className="flex items-center justify-between shrink-0">
                        <span className="text-[10px] text-zinc-500">{tUi("提示词")}</span>
                        <div className="flex items-center gap-2">
                            {!isCharacter && (
                                <button
                                    className="text-[10px] text-purple-500 hover:text-purple-400"
                                    onMouseDown={(e) => e.stopPropagation()}
                                    disabled={!!node.settings?.isEnhancing}
                                    onClick={handleEnhancePrompt}
                                >
                                    {node.settings?.isEnhancing ? tUi("增强中...") : tUi("增强提示词")}
                                </button>
                            )}
                            <button
                                className="text-[10px] text-blue-500 hover:text-blue-400"
                                onMouseDown={(e) => e.stopPropagation()}
                                disabled={!!node.settings?.isFiltering}
                                onClick={() => {
                                    const currentPrompt = (node.settings?.prompt as string) || defaultPrompt;
                                    if (!currentPrompt) {
                                        alert(tUi("请先输入提示词"));
                                        return;
                                    }
                                    updateNode(node.id, { settings: { ...node.settings, isFiltering: true } });
                                    try {
                                        const filtered = filterCharacterPromptLocal(currentPrompt);
                                        updateNode(node.id, { settings: { ...node.settings, prompt: filtered, isFiltering: false } });
                                    } catch {
                                        updateNode(node.id, { settings: { ...node.settings, isFiltering: false } });
                                        alert(tUi("过滤提示词失败"));
                                    }
                                }}
                            >
                                {node.settings?.isFiltering ? tUi("过滤中...") : tUi("过滤提示词")}
                            </button>
                        </div>
                    </div>
                    <textarea
                        value={(node.settings?.prompt as string) || defaultPrompt}
                        onChange={(e) => {
                            updateNode(node.id, { settings: { ...node.settings, prompt: e.target.value } });
                        }}
                        placeholder={tUi("输入{0}描述...", isCharacter ? '角色' : '场景')}
                        className={`flex-1 w-full p-2 rounded text-xs resize-none outline-none min-h-[80px] ${
                            isDark
                                ? 'bg-zinc-800 text-zinc-200 placeholder-zinc-500 border border-zinc-700'
                                : 'bg-white text-zinc-800 placeholder-zinc-400 border border-zinc-300'
                        }`}
                        style={{ minHeight: '100px', maxHeight: '200px', overflowY: 'auto', resize: 'vertical' }}
                        onMouseDown={(e) => e.stopPropagation()}
                    />
                </div>
                
                {/* 模式特定设置 */}
                {(node.settings?.mode || 'video') === 'video' ? (
                    <div className="flex items-center justify-between shrink-0">
                        <div className="flex items-center gap-2">
                            <span className="text-[10px] text-zinc-500">{tUi("时长")}</span>
                            {durations.map(d => (
                                <button
                                    key={d}
                                    className={`px-2 py-0.5 rounded text-[10px] ${
                                        (node.settings?.duration || '15s') === d
                                            ? 'bg-blue-500 text-white'
                                            : isDark ? 'bg-zinc-800 text-zinc-400' : 'bg-zinc-200 text-zinc-600'
                                    }`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onClick={() => updateNode(node.id, { settings: { ...node.settings, duration: d } })}
                                >
                                    {d}
                                </button>
                            ))}
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="text-[10px] text-zinc-500">{tUi("风格")}</span>
                            <RoundedSelect isDark={isDark}
                                value={(node.settings?.style as string) || 'none'}
                                onValueChange={(selectedValue) => {
                                    const newStyle = selectedValue;
                                    const stylePrefix = getStylePrefix(newStyle);
                                    const currentPrompt = (node.settings?.prompt as string) || defaultPrompt;
                                    const updatedPrompt = currentPrompt.replace(/^[^，]+，/, `${stylePrefix}，`);
                                    updateNode(node.id, { settings: { ...node.settings, style: newStyle, prompt: updatedPrompt } });
                                }}
                                className={`px-2 py-0.5 rounded text-[10px] ${
                                    isDark ? 'bg-zinc-800 text-zinc-300 border-zinc-700' : 'bg-white text-zinc-700 border-zinc-300'
                                } border`}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                {styles.map(s => (
                                    <option key={s.value} value={s.value}>{tUi(s.label)}</option>
                                ))}
                            </RoundedSelect>
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-col gap-2 shrink-0">
                        <div>
                            <span className="text-[10px] block mb-1 text-zinc-500">{tUi("模型")}</span>
                            <RoundedSelect isDark={isDark}
                                value={(node.settings?.imageModel as string) || ''}
                                onValueChange={(selectedValue) => updateNode(node.id, { settings: { ...node.settings, imageModel: selectedValue } })}
                                className={`w-full text-[10px] px-2 py-1 rounded border ${
                                    isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-200' : 'bg-white border-zinc-300 text-zinc-800'
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                <option value="">{tUi("选择模型")}</option>
                                {apiConfigs.filter(c => c.type === 'Image').map(c => (
                                    <option key={c.id} value={c.id}>{getModelProviderDisplayLabel(c.provider)}</option>
                                ))}
                            </RoundedSelect>
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="flex-1">
                                <span className="text-[10px] block mb-1 text-zinc-500">{tUi("比例")}</span>
                                <RoundedSelect isDark={isDark}
                                    value={(node.settings?.imageRatio as string) || '16:9'}
                                    onValueChange={(selectedValue) => updateNode(node.id, { settings: { ...node.settings, imageRatio: selectedValue } })}
                                    className={`w-full text-[10px] px-2 py-1 rounded border ${
                                        isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-200' : 'bg-white border-zinc-300 text-zinc-800'
                                    }`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    <option value="Auto">Auto</option>
                                    <option value="1:1">1:1</option>
                                    <option value="16:9">16:9</option>
                                    <option value="9:16">9:16</option>
                                    <option value="4:3">4:3</option>
                                    <option value="3:4">3:4</option>
                                    <option value="21:9">21:9</option>
                                    <option value="3:2">3:2</option>
                                    <option value="2:3">2:3</option>
                                </RoundedSelect>
                            </div>
                            <div className="flex-1">
                                <span className="text-[10px] block mb-1 text-zinc-500">{tUi("分辨率")}</span>
                                <RoundedSelect isDark={isDark}
                                    value={(node.settings?.imageResolution as string) || '2K'}
                                    onValueChange={(selectedValue) => updateNode(node.id, { settings: { ...node.settings, imageResolution: selectedValue } })}
                                    className={`w-full text-[10px] px-2 py-1 rounded border ${
                                        isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-200' : 'bg-white border-zinc-300 text-zinc-800'
                                    }`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    <option value="2K">2K</option>
                                    <option value="4K">4K</option>
                                </RoundedSelect>
                            </div>
                        </div>
                    </div>
                )}
                
                {/* 参考图区域 */}
                <div className="shrink-0">
                    <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] text-zinc-500">{tUi("参考图")}</span>
                        <button
                            className="text-[10px] text-blue-500 hover:text-blue-400"
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                document.getElementById(`ref-upload-${node.id}`)?.click();
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            {tUi("+ 添加参考图")}</button>
                        <input
                            id={`ref-upload-${node.id}`}
                            type="file"
                            multiple
                            accept="image/*,.jpg,.jpeg,.png,.gif,.webp,.bmp,.svg"
                            className="hidden"
                            onChange={(e) => {
                                const files = Array.from(e.target.files || []);
                                if (files.length === 0) return;
                                const currentImages = (node.settings?.referenceImages as string[]) || [];
                                const newImages: string[] = [];
                                files.slice(0, 4 - currentImages.length).forEach(file => {
                                    if (file.type.startsWith('image/')) {
                                        const reader = new FileReader();
                                        reader.onload = (ev) => {
                                            newImages.push(ev.target?.result as string);
                                            if (newImages.length === files.slice(0, 4 - currentImages.length).length) {
                                                updateNode(node.id, { settings: { ...node.settings, referenceImages: [...currentImages, ...newImages] } });
                                            }
                                        };
                                        reader.readAsDataURL(file);
                                    }
                                });
                            }}
                        />
                    </div>
                    <div
                        ref={refImageAreaRef}
                        tabIndex={0}
                        className={`h-20 border rounded overflow-hidden flex items-center justify-center outline-none focus:ring-2 focus:ring-blue-500 ${
                            isDark ? 'border-zinc-700' : 'border-zinc-300'
                        }`}
                        onClick={(e) => { 
                            e.stopPropagation(); 
                            e.currentTarget.focus(); 
                        }}
                        onPaste={handleRefPaste}
                        onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
                        onDrop={handleRefDrop}
                        onMouseDown={(e) => {
                            // 确保点击时获得焦点
                            e.currentTarget.focus();
                        }}
                    >
                        {((node.settings?.referenceImages as string[]) || []).length > 0 ? (
                            <div className="flex gap-1 overflow-x-auto w-full h-full p-1">
                                {((node.settings?.referenceImages as string[]) || []).map((src, idx) => (
                                    <div key={idx} className="relative w-16 h-16 flex-shrink-0">
                                        <img src={src} alt={`Reference ${idx + 1}`} className="w-full h-full object-cover rounded" onMouseDown={(e) => e.stopPropagation()} />
                                        <button
                                            className="absolute top-0 right-0 bg-red-500 text-white text-[10px] p-0.5 rounded-bl"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                const newImages = ((node.settings?.referenceImages as string[]) || []).filter((_, i) => i !== idx);
                                                updateNode(node.id, { settings: { ...node.settings, referenceImages: newImages } });
                                            }}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        >
                                            ×
                                        </button>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {tUi("拖放图片到此处、点击添加，或 Ctrl+V 粘贴")}</span>
                        )}
                    </div>
                </div>
                
                {/* 生成图片预览区域 */}
                {node.settings?.mode === 'image' && (node.settings?.generatedImage as string) && (
                    <div className="shrink-0">
                        <div className="flex items-center justify-between mb-1">
                            <span className="text-[10px] text-zinc-500">{tUi("生成结果")}</span>
                            <button
                                className="text-[10px] text-red-500 hover:text-red-400"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    updateNode(node.id, { settings: { ...node.settings, generatedImage: undefined } });
                                }}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                {tUi("清除")}</button>
                        </div>
                        <div 
                            className={`relative h-32 border rounded overflow-hidden ${
                                isDark ? 'border-green-700 bg-green-900/20' : 'border-green-300 bg-green-50'
                            }`}
                        >
                            <img 
                                src={node.settings?.generatedImage as string} 
                                alt="Generated" 
                                className="w-full h-full object-contain"
                                onMouseDown={(e) => e.stopPropagation()}
                            />
                            <div className="absolute bottom-1 right-1 text-[9px] text-green-500 bg-black/50 px-1 rounded">
                                {tUi("右键可发送到画布")}</div>
                        </div>
                    </div>
                )}
            </div>
            
            {/* 生成按钮 */}
            <div className={`px-3 py-2 border-t shrink-0 ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                <button
                    className={`w-full py-2 rounded text-xs font-medium text-white transition-colors ${
                        node.settings?.isGenerating
                            ? 'bg-zinc-500 cursor-not-allowed'
                            : 'bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-500 hover:to-emerald-500'
                    }`}
                    onMouseDown={(e) => e.stopPropagation()}
                    disabled={!!node.settings?.isGenerating}
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleGenerate();
                    }}
                >
                    {node.settings?.mode === 'image' 
                        ? (isCharacter ? tUi("生成角色图片") : tUi("生成场景图片"))
                        : tUi("生成视频")
                    }
                </button>
            </div>
        </div>
    );
};

export default DescriptionNode;

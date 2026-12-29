import { RoundedSelect } from '../UI/RoundedSelect';
import { resolveModelConfigApiKey } from '../../utils/savedApiKeys';
import React from 'react';
import { Wand2 } from 'lucide-react';
import type { CanvasNode, Connection } from '../../types';
import type { ApiConfig } from '../../config/api.types';
import { getChatModelProviderDisplayLabel } from '../../config/api.constants';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface ExtractCharactersScenesNodeProps {
    node: CanvasNode;
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
}

const ExtractCharactersScenesNode: React.FC<ExtractCharactersScenesNodeProps> = ({
    node,
    isDark,
    updateNode,
    setNodes,
    setConnections,
    apiConfigs,
    globalApiKey
}) => {
    useUiLanguage();
    const handleExtract = async () => {
        // 获取小说内容（从连接的小说节点或自身）
        const novelContent = node.settings?.content as string || '';
        if (!novelContent || novelContent.trim().length === 0) {
            alert(tUi("没有找到小说内容，请先连接小说输入节点"));
            return;
        }
        
        // 开始分析
        updateNode(node.id, { 
            settings: { 
                ...node.settings, 
                isAnalyzing: true, 
                progress: 0 
            } 
        });
        
        try {
            const modelId = node.settings?.model as string || apiConfigs.find(c => c.type === 'Chat')?.id || '';
            const config = apiConfigs.find(c => c.id === modelId);
            const apiKey = resolveModelConfigApiKey(config, globalApiKey);
            const baseUrl = (config?.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
            
            if (!apiKey) {
                throw new Error('请先配置 API Key');
            }
            
            // 模拟进度
            const progressInterval = setInterval(() => {
                updateNode(node.id, { 
                    settings: { 
                        ...node.settings, 
                        isAnalyzing: true,
                        progress: Math.min((node.settings?.progress as number || 0) + 10, 90)
                    } 
                });
            }, 500);
            
            const response = await fetch(`${baseUrl}/v1/chat/completions`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: config?.modelName || 'gemini-3-pro-preview',
                    messages: [
                        {
                            role: 'system',
                            content: '你是一个专业的小说分析助手。请分析以下小说内容，提取其中的角色和场景。以JSON格式返回，格式为：{"characters": [{"id": "char1", "name": "角色名", "role": "主角/配角/反派"}], "scenes": [{"id": "scene1", "name": "场景名"}]}'
                        },
                        {
                            role: 'user',
                            content: `请分析以下小说内容，提取角色和场景：\n\n${novelContent.substring(0, 5000)}`
                        }
                    ],
                    stream: false
                })
            });
            
            clearInterval(progressInterval);
            
            if (!response.ok) {
                throw new Error(`API Error: ${response.status}`);
            }
            
            const data = await response.json();
            let aiContent = data.choices?.[0]?.message?.content || data.content || data.text || '';
            
            // 尝试解析 JSON
            let analysisResults: { characters: Array<{id: string; name: string; role?: string; description?: string}>; scenes: Array<{id: string; name: string; description?: string}> } = { characters: [], scenes: [] };
            try {
                const jsonMatch = aiContent.match(/\{[\s\S]*\}/);
                if (jsonMatch) {
                    analysisResults = JSON.parse(jsonMatch[0]);
                }
            } catch {
                console.error('解析分析结果失败');
            }
            
            updateNode(node.id, { 
                settings: { 
                    ...node.settings, 
                    isAnalyzing: false, 
                    progress: 100,
                    analysisResults
                } 
            });
            
            // 自动创建角色描述和场景描述节点
            const worldX = node.x + node.width + 100;
            const worldY = node.y;
            const timestamp = Date.now();
            const newNodes: CanvasNode[] = [];
            const newConns: Array<{id: string; from: string; to: string}> = [];
            
            // 创建角色描述节点
            if (analysisResults.characters && analysisResults.characters.length > 0) {
                analysisResults.characters.forEach((char, idx) => {
                    const descNodeId = `node-char-desc-${timestamp}-${idx}`;
                    newNodes.push({
                        id: descNodeId,
                        type: 'character-description',
                        x: worldX,
                        y: worldY + (idx * 450),
                        width: 400,
                        height: 400,
                        content: '',
                        prompt: '',
                        settings: {
                            characterId: char.id,
                            characterName: char.name,
                            role: char.role,
                            description: char.description,
                            duration: '15s',
                            style: 'none',
                            mode: 'video',
                            prompt: `动漫风格，全身视角，名叫${char.name}的角色站在白色背景前，${char.description || ''}，正在用中文普通话面向镜头做自我介绍`
                        }
                    });
                    
                    // 创建视频生成节点
                    const videoNodeId = `node-char-video-${timestamp}-${idx}`;
                    newNodes.push({
                        id: videoNodeId,
                        type: 'generate-character-video',
                        x: worldX + 420,
                        y: worldY + (idx * 450),
                        width: 400,
                        height: 450,
                        content: '',
                        prompt: '',
                        settings: {
                            model: 'sora-2',
                            duration: '15s',
                            ratio: '16:9'
                        }
                    });
                    
                    // 创建角色节点
                    const createNodeId = `node-char-create-${timestamp}-${idx}`;
                    newNodes.push({
                        id: createNodeId,
                        type: 'create-character',
                        x: worldX + 840,
                        y: worldY + (idx * 450),
                        width: 350,
                        height: 300,
                        content: '',
                        prompt: '',
                        settings: {
                            name: char.name,
                            startSecond: 1,
                            endSecond: 3
                        }
                    });
                    
                    // 创建连接
                    newConns.push({ id: `conn-char-${timestamp}-${idx}`, from: node.id, to: descNodeId });
                    newConns.push({ id: `conn-video-${timestamp}-${idx}`, from: descNodeId, to: videoNodeId });
                    newConns.push({ id: `conn-create-${timestamp}-${idx}`, from: videoNodeId, to: createNodeId });
                });
            }
            
            // 创建场景描述节点
            if (analysisResults.scenes && analysisResults.scenes.length > 0) {
                const characterCount = analysisResults.characters ? analysisResults.characters.length : 0;
                analysisResults.scenes.forEach((scene, idx) => {
                    const descNodeId = `node-scene-desc-${timestamp}-${idx}`;
                    newNodes.push({
                        id: descNodeId,
                        type: 'scene-description',
                        x: worldX,
                        y: worldY + ((characterCount + idx) * 450),
                        width: 400,
                        height: 400,
                        content: '',
                        prompt: '',
                        settings: {
                            sceneId: scene.id,
                            sceneName: scene.name,
                            description: scene.description,
                            duration: '15s',
                            style: 'none',
                            mode: 'video',
                            prompt: scene.description || scene.name
                        }
                    });
                    
                    // 创建视频生成节点
                    const videoNodeId = `node-scene-video-${timestamp}-${idx}`;
                    newNodes.push({
                        id: videoNodeId,
                        type: 'generate-scene-video',
                        x: worldX + 420,
                        y: worldY + ((characterCount + idx) * 450),
                        width: 400,
                        height: 450,
                        content: '',
                        prompt: '',
                        settings: {
                            model: 'sora-2',
                            duration: '15s',
                            ratio: '16:9'
                        }
                    });
                    
                    // 创建场景节点
                    const createNodeId = `node-scene-create-${timestamp}-${idx}`;
                    newNodes.push({
                        id: createNodeId,
                        type: 'create-scene',
                        x: worldX + 840,
                        y: worldY + ((characterCount + idx) * 450),
                        width: 350,
                        height: 300,
                        content: '',
                        prompt: '',
                        settings: {
                            name: scene.name,
                            startSecond: 1,
                            endSecond: 3
                        }
                    });
                    
                    // 创建连接
                    newConns.push({ id: `conn-scene-${timestamp}-${idx}`, from: node.id, to: descNodeId });
                    newConns.push({ id: `conn-scene-video-${timestamp}-${idx}`, from: descNodeId, to: videoNodeId });
                    newConns.push({ id: `conn-scene-create-${timestamp}-${idx}`, from: videoNodeId, to: createNodeId });
                });
            }
            
            // 添加新节点和连接
            if (newNodes.length > 0) {
                setNodes(prev => [...prev, ...newNodes]);
                setConnections(prev => [...prev, ...newConns]);
            }
        } catch (error) {
            console.error('分析失败:', error);
            updateNode(node.id, { 
                settings: { 
                    ...node.settings, 
                    isAnalyzing: false, 
                    progress: 0 
                } 
            });
            alert(tUi("分析失败: {0}", error instanceof Error ? error.message : '未知错误'));
        }
    };

    return (
        <div className={`relative w-full h-full flex flex-col transition-colors pointer-events-auto ${
            isDark ? 'bg-[#1f1f1f]/80' : 'bg-zinc-100'
        }`}>
            <div className={`flex items-center gap-1.5 px-3 py-2 border-b text-xs font-semibold shrink-0 ${
                isDark ? 'border-zinc-800' : 'border-zinc-200'
            }`}>
                <Wand2 size={12} className="text-yellow-500" />
                <span>{tUi("提取角色和场景")}</span>
            </div>
            
            {/* 模型选择 */}
            <div className="px-3 py-2 shrink-0">
                <div className="text-[10px] text-zinc-500 mb-1">{tUi("选择分析模型")}</div>
                <RoundedSelect isDark={isDark}
                    value={node.settings?.model as string || ''}
                    onValueChange={(selectedValue) => updateNode(node.id, { 
                        settings: { ...(node.settings || {}), model: selectedValue }
                    })}
                    className={`w-full px-2 py-1.5 rounded text-xs border ${
                        isDark
                            ? 'bg-zinc-800 border-zinc-700 text-zinc-200'
                            : 'bg-white border-zinc-300 text-zinc-800'
                    }`}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    {apiConfigs.filter(c => c.type === 'Chat').map(config => (
                        <option key={config.id} value={config.id}>{getChatModelProviderDisplayLabel(config.provider, config.id)}</option>
                    ))}
                </RoundedSelect>
            </div>
            
            {/* 结果显示区域 */}
            <div className="flex-1 overflow-auto p-3 min-h-0">
                {node.settings?.analysisResults ? (
                    (() => {
                        const results = node.settings.analysisResults as { 
                            characters?: Array<{ id: string; name: string; role?: string }>;
                            scenes?: Array<{ id: string; name: string }>;
                        };
                        return (
                            <>
                                {/* 角色列表 */}
                                {results.characters && results.characters.length > 0 && (
                                    <div className="mb-3">
                                        <div className="text-[10px] font-medium mb-1 text-zinc-500">
                                            {tUi("角色 (")}{results.characters.length})
                                        </div>
                                        {results.characters.map((char, idx) => (
                                            <div key={char.id} className={`p-2 rounded mb-1 ${
                                                isDark ? 'bg-zinc-800' : 'bg-zinc-50'
                                            }`}>
                                                <div className="flex items-center gap-1">
                                                    <span className={`w-2 h-2 rounded-full shrink-0 ${
                                                        idx === 0 ? 'bg-red-500' : idx === 1 ? 'bg-purple-500' : 'bg-blue-500'
                                                    }`}></span>
                                                    <span className="text-[11px]">{char.name} ({char.role || tUi("未知")})</span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                                
                                {/* 场景列表 */}
                                {results.scenes && results.scenes.length > 0 && (
                                    <div>
                                        <div className="text-[10px] font-medium mb-1 text-zinc-500">
                                            {tUi("场景 (")}{results.scenes.length})
                                        </div>
                                        {results.scenes.map((scene) => (
                                            <div key={scene.id} className={`p-2 rounded mb-1 ${
                                                isDark ? 'bg-zinc-800' : 'bg-zinc-50'
                                            }`}>
                                                <div className="flex items-center gap-1">
                                                    <span className="w-2 h-2 rounded-full bg-green-500 shrink-0"></span>
                                                    <span className="text-[11px]">{scene.name}</span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </>
                        );
                    })()
                ) : (
                    <div className="flex flex-col items-center justify-center flex-1 gap-2 text-[11px] text-zinc-500 h-full">
                        <Wand2 size={24} className="text-zinc-400" />
                        <span>{tUi("点击\"提取\"按钮开始分析")}</span>
                    </div>
                )}
            </div>
            
            {/* 底部按钮 */}
            <div className={`px-3 py-2 border-t shrink-0 ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                {/* 进度条 */}
                {Boolean(node.settings?.isAnalyzing) && (
                    <div className="mb-2">
                        <div className="text-[10px] mb-1 text-zinc-500">{tUi("正在分析小说内容...")}</div>
                        <div className={`w-full h-1.5 rounded-full overflow-hidden ${
                            isDark ? 'bg-zinc-800' : 'bg-zinc-200'
                        }`}>
                            <div 
                                className="h-full bg-blue-500 transition-all duration-300"
                                style={{ width: `${(node.settings?.progress as number) || 0}%` }}
                            />
                        </div>
                        <div className="text-[10px] text-zinc-500 mt-1">
                            {(node.settings?.progress as number) || 0}{tUi("% 完成")}</div>
                    </div>
                )}
                
                <button
                    id={`extract-button-${node.id}`}
                    className={`w-full py-2 rounded text-xs font-medium transition-colors ${
                        node.settings?.isAnalyzing
                            ? 'bg-zinc-400 cursor-not-allowed text-white'
                            : isDark
                                ? 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white'
                                : 'bg-blue-600 hover:bg-blue-500 text-white'
                    }`}
                    disabled={!!node.settings?.isAnalyzing}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={handleExtract}
                >
                    {node.settings?.isAnalyzing ? tUi("分析中...") : tUi("提取")}
                </button>
            </div>
        </div>
    );
};

export default ExtractCharactersScenesNode;

// @ts-nocheck NodeSettings [key:string]:unknown 导致模型选择块被误判为 unknown
import { RoundedSelect } from '../UI/RoundedSelect';
import React, { useMemo, useEffect, useRef, useState } from 'react';
import { Video } from 'lucide-react';
import { UpstreamConnectionBanner } from '../UI/UpstreamConnectionBanner';
import { Node, ApiConfig, HistoryItem, Connection, Character } from './types';
import { getModelProviderDisplayLabel, getRatiosForModel } from '../../config/api.constants';
import { withWireFingerWorldOffset } from '../../utils/connectingWireFingerOffset';
import { useNodeRuntimeGenerating } from '../../stores/taskRuntimeStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


// Helper function types - these should match what's exported from config
type GetDurationsForModel = (model: string) => string[];
type GetDefaultDurationForModel = (model: string) => string;
type IsGrokVideoModel = (model: string) => boolean;
type IsVeoModel = (model: string) => boolean;
type IsHailuoModel = (model: string) => boolean;
type SupportsStartEndFrames = (model: string) => boolean;

interface GenerateVideoNodeProps {
    node: Node;
    nodes: Node[];
    connections: Connection[];
    isDark: boolean;
    updateNode: (id: string, updates: Partial<Node>) => void;
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    characterLibrary: Character[];
    // Helper functions
    getDurationsForModel: GetDurationsForModel;
    getDefaultDurationForModel: GetDefaultDurationForModel;
    isGrokVideoModel: IsGrokVideoModel;
    isVeoModel: IsVeoModel;
    isHailuoModel: IsHailuoModel;
    supportsStartEndFrames: SupportsStartEndFrames;
    GROK_VIDEO_RATIOS: string[];
    // Connection handling
    connectingSource?: string | null;
    connectingTarget: string | null;
    connectingInputType: string | null;
    setConnectingTarget: React.Dispatch<React.SetStateAction<string | null>>;
    setConnectingInputType: React.Dispatch<React.SetStateAction<string | null>>;
    setMousePos: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
    // Canvas ref and view
    canvasRef: React.RefObject<HTMLDivElement>;
    view: { x: number; y: number; zoom: number };
    // Helper function for getting connected images
    getConnectedImageForInput: (nodeId: string, inputType: string) => string | null;
    // Generate function from useGeneration hook
    generate: (node: Node) => void;
}

export const GenerateVideoNode: React.FC<GenerateVideoNodeProps> = ({
    node,
    nodes,
    connections,
    isDark,
    updateNode,
    setHistory,
    apiConfigs,
    globalApiKey,
    characterLibrary,
    getDurationsForModel,
    getDefaultDurationForModel,
    isGrokVideoModel,
    isVeoModel,
    isHailuoModel,
    supportsStartEndFrames,
    GROK_VIDEO_RATIOS,
    connectingSource,
    connectingTarget,
    connectingInputType,
    setConnectingTarget,
    setConnectingInputType,
    setMousePos,
    canvasRef,
    view,
    getConnectedImageForInput,
    generate
}) => {
    useUiLanguage();
    const isCharacter = node.type === 'generate-character-video';
    const title = isCharacter ? '生成角色视频' : '生成场景视频';
    const runtimeGenerating = useNodeRuntimeGenerating(node.id);
    const isGenerating = runtimeGenerating || !!node.isGenerating;

    const videoPromptTextareaRef = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        const textarea = videoPromptTextareaRef.current;
        if (!textarea) return;
        const handleWheel = (e: WheelEvent) => {
            e.stopPropagation();
            e.preventDefault();
            textarea.scrollTop += e.deltaY;
        };
        textarea.addEventListener('wheel', handleWheel, { passive: false, capture: true });
        return () => textarea.removeEventListener('wheel', handleWheel, { capture: true });
    }, []);
    
    // 从连接的描述节点获取提示词
    const nodesMap = useMemo(() => new Map(nodes.map(n => [n.id, n])), [nodes]);
    const descriptionNode = useMemo(
        () =>
            connections
                .filter(c => c.to === node.id)
                .map(c => nodesMap.get(c.from))
                .find(n => n?.type === (isCharacter ? 'character-description' : 'scene-description')),
        [node.id, connections, nodesMap],
    );

    // 本地可编辑提示词；描述节点提示词仅作生成回退，不再作为 textarea 的显示值（否则无法清空）
    const localVideoPrompt = (node.settings?.videoPrompt as string) || '';
    const descriptionPrompt = ((descriptionNode?.settings?.prompt as string) || '').trim();
    
    // 获取直接连接的上游文字节点 - 使用连接映射表和节点映射表优化查找
    const connectedTextNodes = useMemo(() => {
        if (!connections || !nodes) return [];
        
        // 使用reduce构建连接映射表，按目标节点和输入类型分组
        const connectionMap = connections.reduce<Map<string, Connection[]>>((acc, conn) => {
            if (conn.to === node.id && (!conn.inputType || conn.inputType === 'default')) {
                const key = conn.to;
                if (!acc.has(key)) {
                    acc.set(key, []);
                }
                acc.get(key)!.push(conn);
            }
            return acc;
        }, new Map());
        
        // 从连接映射表中收集所有文字节点
        const textNodes: Node[] = [];
        const targetConnections = connectionMap.get(node.id) || [];
        for (const conn of targetConnections) {
            const sourceNode = nodesMap.get(conn.from);
            if (sourceNode?.type === 'text-node') {
                textNodes.push(sourceNode);
            }
        }
        
        return textNodes;
    }, [node.id, connections, nodes, nodesMap]);

    // 获取直接连接的上游 Agent 节点 - 使用连接映射表和节点映射表优化查找
    const connectedAgentNodes = useMemo(() => {
        if (!connections || !nodes) return [];
        
        // 使用reduce构建连接映射表，按目标节点和输入类型分组
        const connectionMap = connections.reduce<Map<string, Connection[]>>((acc, conn) => {
            if (conn.to === node.id && (!conn.inputType || conn.inputType === 'default')) {
                const key = conn.to;
                if (!acc.has(key)) {
                    acc.set(key, []);
                }
                acc.get(key)!.push(conn);
            }
            return acc;
        }, new Map());
        
        // 从连接映射表中收集所有Agent节点
        const agentNodes: Node[] = [];
        const targetConnections = connectionMap.get(node.id) || [];
        for (const conn of targetConnections) {
            const sourceNode = nodesMap.get(conn.from);
            if (sourceNode?.type === 'custom-agent') {
                agentNodes.push(sourceNode);
            }
        }
        
        return agentNodes;
    }, [node.id, connections, nodes, nodesMap]);

    // 从直接连接的文字节点和 Agent 节点获取内容 - 使用节点映射表优化查找
    const textFromUpstream = useMemo(() => {
        const textParts: string[] = [];
        
        // 获取文字节点内容 - 使用for循环遍历
        if (connectedTextNodes.length > 0) {
            for (const textNode of connectedTextNodes) {
                const latestNode = nodesMap.get(textNode.id) || textNode;
                
                // 按优先级读取多个字段，使用逻辑或运算符获取第一个非空值
                const textValue = (latestNode.settings?.text as string) || '';
                const promptValue = latestNode.prompt || '';
                const textContent = (textValue || promptValue).trim();
                
                if (textContent.length > 0) {
                    textParts.push(textContent);
                }
            }
        }
        
        // 获取 Agent 节点的 outputContent - 使用for循环遍历
        if (connectedAgentNodes.length > 0) {
            for (const agentNode of connectedAgentNodes) {
                const latestNode = nodesMap.get(agentNode.id) || agentNode;
                const outputContent = ((latestNode.settings?.outputContent as string) || '').trim();
                
                if (outputContent.length > 0) {
                    textParts.push(outputContent);
                }
            }
        }
        
        return textParts.join('\n\n');
    }, [connectedTextNodes, connectedAgentNodes, nodesMap]);

    const [showUpstreamTextPreview, setShowUpstreamTextPreview] = useState(false);
    const upstreamPromptTrimmed = textFromUpstream.trim();
    const hasUpstreamConnection = connectedTextNodes.length > 0 || connectedAgentNodes.length > 0;
    const showUpstreamPromptPreview = showUpstreamTextPreview && Boolean(upstreamPromptTrimmed);

    useEffect(() => {
        if (!upstreamPromptTrimmed) {
            setShowUpstreamTextPreview(false);
        }
    }, [upstreamPromptTrimmed]);

    const promptTextareaValue = showUpstreamPromptPreview
        ? upstreamPromptTrimmed
        : hasUpstreamConnection && !localVideoPrompt.trim()
          ? ''
          : localVideoPrompt;
    
    // 【修复】使用 getConnectedImageForInput 获取默认连接的图片，而不是从 settings 中读取
    // 这样可以正确过滤掉首尾帧连接（veo_start/veo_end）
    const defaultConnections = connections.filter(c => 
        c.to === node.id && (!c.inputType || c.inputType === 'default')
    );
    const referenceImages: string[] = [];
    defaultConnections.forEach(conn => {
        const sourceNode = nodesMap.get(conn.from);
        if (sourceNode?.content) {
            referenceImages.push(sourceNode.content);
        }
    });
    
    // 如果没有默认连接，尝试从 settings 或描述节点获取（向后兼容）
    if (referenceImages.length === 0) {
        const settingsImages = (node.settings?.referenceImages as string[]) || (descriptionNode?.settings?.referenceImages as string[]) || [];
        referenceImages.push(...settingsImages);
    }

    return (
        <div className={`relative w-full h-full flex flex-col transition-colors pointer-events-auto ${
            isDark ? 'bg-[#1f1f1f]/80' : 'bg-zinc-100'
        }`}>
            <>
                <div className={`flex items-center gap-1.5 px-3 py-2 border-b text-xs font-semibold shrink-0 ${
                    isDark ? 'text-zinc-300 border-zinc-800' : 'text-zinc-700 border-zinc-200'
                }`}>
                    <Video size={12} className="text-green-500" />
                    <span>{tUi(title)}</span>
                </div>
                
                <div className="flex-1 flex flex-col gap-3 p-3 overflow-y-auto min-h-0 rh-scroll-minimal">
                    {/* 引用参考图提示和缩略图 */}
                    {referenceImages.length > 0 && (
                        <div className={`flex flex-col gap-2 px-2 py-2 rounded text-[10px] ${
                            isDark ? 'bg-green-900/30 border border-green-700' : 'bg-green-50 border border-green-200'
                        }`}>
                            <div className="flex items-center gap-1.5">
                                <span className="text-green-500">✅</span>
                                <span className={isDark ? 'text-green-400' : 'text-green-700'}>
                                    {tUi("引用图片成功 (")}{referenceImages.length}{tUi("张)")}</span>
                            </div>
                            <div className="flex gap-2 overflow-x-auto">
                                {referenceImages.slice(0, 4).map((img, idx) => (
                                    <div key={idx} className="relative w-16 h-16 flex-shrink-0 rounded overflow-hidden border border-green-500">
                                        <img src={img} alt={`Reference ${idx + 1}`} className="w-full h-full object-cover" onMouseDown={(e) => e.stopPropagation()} />
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                    
                    {/* 上游文字节点和 Agent 节点连接提示 */}
                    {hasUpstreamConnection ? (
                        <UpstreamConnectionBanner
                            isDark={isDark}
                            textNodeCount={connectedTextNodes.length}
                            agentNodeCount={connectedAgentNodes.length}
                            showPreview={showUpstreamTextPreview}
                            onTogglePreview={() => setShowUpstreamTextPreview((open) => !open)}
                            icon="emoji"
                        />
                    ) : null}
                    
                    {/* 模型选择 */}
                    <div>
                        <label className="text-[10px] block mb-1 text-zinc-500">{tUi("选择模型")}</label>
                        <RoundedSelect isDark={isDark}
                            value={String(node.settings?.model ?? 'sora-2')}
                            onValueChange={(selectedValue) => updateNode(node.id, { settings: { ...node.settings, model: selectedValue } })}
                            className={`w-full px-2 py-1 rounded text-xs border ${
                                isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-200' : 'bg-white border-zinc-300 text-zinc-800'
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            {apiConfigs.filter(c => c.type === 'Video').map(config => (
                                <option key={config.id} value={config.id}>{getModelProviderDisplayLabel(config.provider)}</option>
                            ))}
                        </RoundedSelect>
                    </div>
                    
                    {/* 角色选择器 - 已隐藏，默认不使用角色客串 */}
                    {/* {(() => {
                        const currentModel = (node.settings?.model as string) || 'sora-2';
                        const isSora2 = currentModel.includes('sora-2') || currentModel.includes('sora-pro');
                        
                        if (!isSora2 || characterLibrary.length === 0) return null;
                        
                        return (
                            <div>
                                <label className="text-[10px] block mb-1 text-zinc-500">
                                    角色客串 (可选)
                                </label>
                                <select
                                    value={(node.settings?.characterId as string) || ''}
                                    onChange={(e) => updateNode(node.id, { settings: { ...node.settings, characterId: e.target.value || undefined } })}
                                    className={`w-full px-2 py-1 rounded text-xs border ${
                                        isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-200' : 'bg-white border-zinc-300 text-zinc-800'
                                    }`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    <option value="">不使用角色</option>
                                    {characterLibrary.map(char => (
                                        <option key={char.id} value={char.id}>
                                            @{char.name}
                                        </option>
                                    ))}
                                </select>
                                {node.settings?.characterId && (() => {
                                    const selectedChar = characterLibrary.find(c => c.id === node.settings?.characterId);
                                    return selectedChar ? (
                                        <div className={`mt-2 flex items-center gap-2 p-2 rounded ${
                                            isDark ? 'bg-purple-900/20 border border-purple-700/30' : 'bg-purple-50 border border-purple-200'
                                        }`}>
                                            {selectedChar.imageUrl && (
                                                <img 
                                                    src={selectedChar.imageUrl} 
                                                    alt={selectedChar.name}
                                                    className="w-8 h-8 rounded-full object-cover"
                                                    onMouseDown={(e) => e.stopPropagation()}
                                                />
                                            )}
                                            <div className="flex-1">
                                                <div className={`text-[10px] font-medium ${isDark ? 'text-purple-300' : 'text-purple-700'}`}>
                                                    @{selectedChar.name}
                                                </div>
                                                <div className={`text-[9px] ${isDark ? 'text-purple-400/60' : 'text-purple-600/60'}`}>
                                                    角色将出现在视频中
                                                </div>
                                            </div>
                                        </div>
                                    ) : null;
                                })()}
                            </div>
                        );
                    })()} */}
                    
                    {/* 时长选择 - 根据模型动态显示 */}
                    {(() => {
                        const currentVideoModel = (node.settings?.model as string) || 'sora-2';
                        const durations = getDurationsForModel(currentVideoModel);
                        const defaultDuration = getDefaultDurationForModel(currentVideoModel);
                        return (
                            <div>
                                <label className="text-[10px] block mb-1 text-zinc-500">{tUi("时长")}</label>
                                <RoundedSelect isDark={isDark}
                                    value={(node.settings?.duration as string) || defaultDuration}
                                    onValueChange={(selectedValue) => updateNode(node.id, { settings: { ...node.settings, duration: selectedValue } })}
                                    className={`w-full px-2 py-1 rounded text-xs border ${
                                        isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-200' : 'bg-white border-zinc-300 text-zinc-800'
                                    }`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    {durations.map(d => (
                                        <option key={d} value={d}>{d.replace('s', '秒')}</option>
                                    ))}
                                </RoundedSelect>
                            </div>
                        );
                    })()}
                    
                    {/* 比例选择 - 根据模型动态显示 */}
                    {(() => {
                        const currentVideoModel = (node.settings?.model as string) || 'sora-2';
                        const ratioOptions = getRatiosForModel(currentVideoModel);
                        return (
                            <div>
                                <label className="text-[10px] block mb-1 text-zinc-500">{tUi("比例")}</label>
                                <RoundedSelect isDark={isDark}
                                    value={(node.settings?.ratio as string) || ratioOptions[0]}
                                    onValueChange={(selectedValue) => updateNode(node.id, { settings: { ...node.settings, ratio: selectedValue } })}
                                    className={`w-full px-2 py-1 rounded text-xs border ${
                                        isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-200' : 'bg-white border-zinc-300 text-zinc-800'
                                    }`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    {ratioOptions.map(r => (
                                        <option key={r} value={r}>{r}</option>
                                    ))}
                                </RoundedSelect>
                            </div>
                        );
                    })()}
                    
                    {/* Veo 3 / Hailuo 2.0 / Kling v2.5 Turbo 首尾帧设置（仅当开启veoFramesMode时显示） */}
                    {supportsStartEndFrames((node.settings?.model as string) || '') && node.settings?.veoFramesMode && (() => {
                        const startFrame = getConnectedImageForInput(node.id, 'veo_start');
                        const endFrame = getConnectedImageForInput(node.id, 'veo_end');
                        const currentModel = (node.settings?.model as string) || '';
                        
                        // 根据模型显示不同的标题
                        let frameTitle = 'Veo 3 首尾帧';
                        if (isHailuoModel(currentModel)) {
                            frameTitle = 'Hailuo 2.0 首尾帧';
                        } else if (currentModel.includes('kling-v2-5-turbo')) {
                            frameTitle = 'Kling v2.5 Turbo 首尾帧';
                        } else if (currentModel.includes('kling-v3')) {
                            frameTitle = 'Kling v3 首尾帧';
                        }
                        
                        // Kling v2.5 Turbo 使用首尾帧时会自动切换到 pro 模式
                        const isKlingV25Turbo = currentModel.includes('kling-v2-5-turbo');
                        const hasFrames = startFrame || endFrame;
                        
                        return (
                            <div 
                                className={`p-3 rounded-lg border space-y-2 ${
                                    isDark ? 'bg-[#1f1f1f]/40 border-emerald-500/20' : 'bg-emerald-50 border-emerald-200'
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                <div className={`text-[11px] font-semibold ${isDark ? 'text-zinc-200' : 'text-zinc-700'}`}>
                                    {tUi(frameTitle)}
                                </div>
                                <div className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                                    {tUi("第一张为首帧，第二张为尾帧（最多 2 张）")}</div>
                                {isKlingV25Turbo && hasFrames && (
                                    <div className={`text-[10px] px-2 py-1 rounded ${
                                        isDark ? 'bg-blue-900/30 text-blue-300 border border-blue-700/50' : 'bg-blue-50 text-blue-700 border border-blue-200'
                                    }`}>
                                        {tUi("⚡ 使用首尾帧时将自动切换到 ")}<span className="font-semibold">pro</span>{tUi(" 模式")}</div>
                                )}
                                
                                {/* 首帧 */}
                                <div className="relative flex items-center gap-2">
                                    {/* 超大透明热区容器 - 使用负边距补偿策略 */}
                                    <div
                                        className="absolute left-[-4px] top-1/2 -translate-y-1/2 w-12 h-12 -m-4 flex items-center justify-center cursor-pointer z-20"
                                        style={{ zIndex: 20 }}
                                        title={tUi("首帧输入 - 点击开始连接")}
                                        data-input-type="veo_start"
                                        onMouseDown={(e) => {
                                            e.stopPropagation();
                                            e.preventDefault();
                                            const rect = canvasRef.current?.getBoundingClientRect();
                                            if (rect) {
                                                const worldX = (e.clientX - rect.left - view.x) / view.zoom;
                                                const worldY = (e.clientY - rect.top - view.y) / view.zoom;
                                                setMousePos(withWireFingerWorldOffset(worldX, worldY, view.zoom));
                                            }
                                            setConnectingTarget(node.id);
                                            setConnectingInputType('veo_start');
                                        }}
                                        onMouseUp={(e) => {
                                            e.stopPropagation();
                                            e.preventDefault();
                                        }}
                                    >
                                        {/* 内部视觉小圆点 - 保持原有大小 */}
                                        <div
                                            className={`w-2 h-2 rounded-full transition-all pointer-events-none ${
                                                connectingTarget === node.id && connectingInputType === 'veo_start'
                                                    ? 'bg-emerald-500 ring-2 ring-emerald-400 scale-150'
                                                    : connectingSource && connectingSource !== node.id
                                                        ? 'scale-150 bg-blue-500 ring-2 ring-blue-400 z-50' // 👈 新增：拖拽时放大并高亮
                                                        : startFrame 
                                                            ? 'bg-green-500' 
                                                            : isDark ? 'bg-zinc-600 hover:bg-zinc-500' : 'bg-zinc-400 hover:bg-zinc-500'
                                            }`}
                                        />
                                    </div>
                                    <div className="flex items-center justify-between flex-1 ml-2">
                                        <div className="flex items-center gap-2">
                                            <span className={`text-[10px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{tUi("● 首帧")}</span>
                                            {startFrame && <div className="w-1.5 h-1.5 rounded-full bg-green-500"></div>}
                                        </div>
                                        {startFrame ? (
                                            <div className="w-8 h-8 rounded overflow-hidden border border-zinc-700/40">
                                                <img src={startFrame} className="w-full h-full object-cover" alt={tUi("首帧")} />
                                            </div>
                                        ) : (
                                            <span className={`text-[10px] ${isDark ? 'text-zinc-600' : 'text-zinc-400'}`}>{tUi("未连接")}</span>
                                        )}
                                    </div>
                                </div>
                                
                                {/* 尾帧 */}
                                <div className="relative flex items-center gap-2">
                                    {/* 超大透明热区容器 - 使用负边距补偿策略 */}
                                    <div
                                        className="absolute left-[-4px] top-1/2 -translate-y-1/2 w-12 h-12 -m-4 flex items-center justify-center cursor-pointer z-20"
                                        style={{ zIndex: 20 }}
                                        title={tUi("尾帧输入 - 点击开始连接")}
                                        data-input-type="veo_end"
                                        onMouseDown={(e) => {
                                            e.stopPropagation();
                                            e.preventDefault();
                                            const rect = canvasRef.current?.getBoundingClientRect();
                                            if (rect) {
                                                const worldX = (e.clientX - rect.left - view.x) / view.zoom;
                                                const worldY = (e.clientY - rect.top - view.y) / view.zoom;
                                                setMousePos(withWireFingerWorldOffset(worldX, worldY, view.zoom));
                                            }
                                            setConnectingTarget(node.id);
                                            setConnectingInputType('veo_end');
                                        }}
                                        onMouseUp={(e) => {
                                            e.stopPropagation();
                                            e.preventDefault();
                                        }}
                                    >
                                        {/* 内部视觉小圆点 - 保持原有大小 */}
                                        <div
                                            className={`w-2 h-2 rounded-full transition-all pointer-events-none ${
                                                connectingTarget === node.id && connectingInputType === 'veo_end'
                                                    ? 'bg-emerald-500 ring-2 ring-emerald-400 scale-150'
                                                    : connectingSource && connectingSource !== node.id
                                                        ? 'scale-150 bg-blue-500 ring-2 ring-blue-400 z-50' // 👈 新增：拖拽时放大并高亮
                                                        : endFrame 
                                                            ? 'bg-green-500' 
                                                            : isDark ? 'bg-zinc-600 hover:bg-zinc-500' : 'bg-zinc-400 hover:bg-zinc-500'
                                            }`}
                                        />
                                    </div>
                                    <div className="flex items-center justify-between flex-1 ml-2">
                                        <div className="flex items-center gap-2">
                                            <span className={`text-[10px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{tUi("● 尾帧")}</span>
                                            {endFrame && <div className="w-1.5 h-1.5 rounded-full bg-green-500"></div>}
                                        </div>
                                        {endFrame ? (
                                            <div className="w-8 h-8 rounded overflow-hidden border border-zinc-700/40">
                                                <img src={endFrame} className="w-full h-full object-cover" alt={tUi("尾帧")} />
                                            </div>
                                        ) : (
                                            <span className={`text-[10px] ${isDark ? 'text-zinc-600' : 'text-zinc-400'}`}>{tUi("未连接")}</span>
                                        )}
                                    </div>
                                </div>
                            </div>
                        );
                    })()}
                    
                    {/* Veo 3 首尾帧开关 */}
                    {isVeoModel((node.settings?.model as string) || '') && (
                        <div className="flex items-center justify-between">
                            <span className={`text-[10px] ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{tUi("启用首尾帧")}</span>
                            <button
                                className={`w-8 h-4 rounded-full transition-colors ${
                                    node.settings?.veoFramesMode
                                        ? 'bg-emerald-500'
                                        : isDark ? 'bg-zinc-700' : 'bg-zinc-300'
                                }`}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    updateNode(node.id, { settings: { ...node.settings, veoFramesMode: !node.settings?.veoFramesMode } });
                                }}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                <div className={`w-3 h-3 rounded-full bg-white transition-transform ${
                                    node.settings?.veoFramesMode ? 'translate-x-4' : 'translate-x-0.5'
                                }`} />
                            </button>
                        </div>
                    )}
                    
                    {/* Hailuo 2.0 首尾帧开关（仅Hailuo 2.0模型显示） */}
                    {supportsStartEndFrames((node.settings?.model as string) || '') && !isVeoModel((node.settings?.model as string) || '') && (
                        <div className="flex items-center justify-between">
                            <span className={`text-[10px] ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{tUi("启用首尾帧")}</span>
                            <button
                                className={`w-8 h-4 rounded-full transition-colors ${
                                    node.settings?.veoFramesMode
                                        ? 'bg-emerald-500'
                                        : isDark ? 'bg-zinc-700' : 'bg-zinc-300'
                                }`}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    updateNode(node.id, { settings: { ...node.settings, veoFramesMode: !node.settings?.veoFramesMode } });
                                }}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                <div className={`w-3 h-3 rounded-full bg-white transition-transform ${
                                    node.settings?.veoFramesMode ? 'translate-x-4' : 'translate-x-0.5'
                                }`} />
                            </button>
                        </div>
                    )}
                    
                    {/* 提示词 */}
                    <div>
                        <textarea
                            ref={videoPromptTextareaRef}
                            data-node-id={node.id}
                            data-scrollable="true"
                            value={promptTextareaValue}
                            readOnly={showUpstreamPromptPreview}
                            onChange={(e) => {
                                if (showUpstreamPromptPreview) return;
                                updateNode(node.id, { settings: { ...node.settings, videoPrompt: e.target.value } });
                            }}
                            placeholder={
                                hasUpstreamConnection
                                    ? tUi("提示词由上游节点提供")
                                    : descriptionPrompt
                                      ? tUi("提示词由描述节点提供（当前：{0}{1}）", descriptionPrompt.slice(0, 24), descriptionPrompt.length > 24 ? '…' : '')
                                      : tUi("输入提示词...")
                            }
                            className={`w-full h-20 resize-none outline-none text-base p-3 rounded overflow-y-auto scrollbar-hide ${
                                isDark 
                                    ? 'bg-[#1f1f1f]/50 text-zinc-200 placeholder-zinc-600' 
                                    : 'bg-transparent text-zinc-800 placeholder-zinc-400'
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                        />
                    </div>
                    
                    {/* 视频预览区域 */}
                    {(node.content || node.settings?.videoUrl) ? (
                        <div className="relative w-full aspect-video bg-black rounded-lg overflow-hidden">
                            <video
                                src={(node.content as string) || (node.settings?.videoUrl as string)}
                                controls
                                className="w-full h-full object-contain"
                                onMouseDown={(e) => e.stopPropagation()}
                                onPlay={(e) => {
                                    const v = e.currentTarget;
                                    v.setAttribute('data-user-controlled', 'true');
                                    v.setAttribute('data-user-playing', 'true');
                                }}
                                onPause={(e) => {
                                    const v = e.currentTarget;
                                    v.setAttribute('data-user-controlled', 'true');
                                    v.setAttribute('data-user-playing', 'false');
                                }}
                            />
                        </div>
                    ) : (
                        <div className={`w-full aspect-video rounded border-2 border-dashed flex items-center justify-center ${
                            isDark ? 'border-zinc-700' : 'border-zinc-300'
                        }`}>
                            <span className={`text-sm ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {tUi("点击\"生成\"按钮开始生成")}</span>
                        </div>
                    )}
                    
                    {/* 错误显示 */}
                    {node.errorMsg && (
                        <div className="text-[10px] text-red-500">
                            {String(node.errorMsg)}
                        </div>
                    )}
                </div>
                
                <div className={`px-3 py-2 border-t shrink-0 ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                    <button
                        className={`w-full py-2 rounded text-xs font-medium transition-colors ${
                            isGenerating
                                ? 'bg-zinc-400 cursor-not-allowed text-white'
                                : 'bg-green-600 hover:bg-green-500 text-white'
                        }`}
                        disabled={isGenerating}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={() => {
                            // 本地提示词优先，其次描述节点提示词；上游文字/Agent 内容交由 useGeneration 统一合并，避免二次拼接
                            const currentVideoPrompt = localVideoPrompt.trim() || descriptionPrompt;
                            
                            if (!currentVideoPrompt.trim() && !textFromUpstream.trim()) {
                                alert(tUi("请输入视频提示词或连接上游文字节点/Agent节点"));
                                return;
                            }
                            
                            const model = (node.settings?.model as string) || 'sora-2';
                            const apiConfig = apiConfigs.find(c => c.id === model);
                            if (!apiConfig) {
                                alert(tUi("请选择视频模型"));
                                return;
                            }
                            
                            const apiKey = apiConfig.key || globalApiKey;
                            if (!apiKey) {
                                alert(tUi("请配置API Key"));
                                return;
                            }
                            
                            console.log('[GenerateVideoNode] 使用的提示词:', currentVideoPrompt.substring(0, 100) + '...');
                            
                            // 确保节点设置正确，以便 generate 函数可以使用
                            const duration = (node.settings?.duration as string) || getDefaultDurationForModel(model);
                            const ratio = (node.settings?.ratio as string) || (isGrokVideoModel(model) ? GROK_VIDEO_RATIOS[0] : '16:9');
                            
                            // 更新节点设置和提示词（prompt 只写本地/描述提示词，上游由 useGeneration 合并）
                            updateNode(node.id, {
                                prompt: currentVideoPrompt,
                                settings: {
                                    ...node.settings,
                                    model,
                                    duration,
                                    ratio,
                                    videoPrompt: currentVideoPrompt,
                                    // 如果有参考图片，设置 referenceImages
                                    ...(referenceImages.length > 0 ? { referenceImages } : {})
                                }
                            });
                            
                            // 使用 generate 函数（来自 useGeneration hook）
                            // 需要在下一帧调用，确保节点更新已完成
                            setTimeout(() => {
                                generate({
                                    ...node,
                                    prompt: currentVideoPrompt,
                                    settings: {
                                        ...node.settings,
                                        model,
                                        duration,
                                        ratio,
                                        videoPrompt: currentVideoPrompt,
                                        ...(referenceImages.length > 0 ? { referenceImages } : {})
                                    }
                                });
                            }, 0);
                        }}
                    >
                        {isGenerating ? tUi("生成中...") : tUi("生成视频")}
                    </button>
                </div>
            </>
        </div>
    );
};

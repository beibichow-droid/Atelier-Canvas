// @ts-nocheck NodeSettings [key:string]:unknown 导致比例/批量选择块被误判为 unknown
import { RoundedSelect } from '../UI/RoundedSelect';
import { resolveModelConfigApiKey } from '../../utils/savedApiKeys';
import React, { useMemo, useEffect, useState } from 'react';
import { UpstreamConnectionBanner } from '../UI/UpstreamConnectionBanner';
import { Node, ApiConfig, HistoryItem, Connection } from './types';

function getRatioValue(settings: Node['settings']): string {
    return String(settings?.ratio ?? 'Auto');
}
function getBatchSizeValue(settings: Node['settings']): string {
    return String(settings?.batchSize ?? 1);
}
import { MJ_VERSIONS, getModelProviderDisplayLabel, isMidjourneyImageModel } from '../../config/api.constants';
import { apiConfigManager } from '../../config';
import { isSoonStudioMjBaseUrl } from '../../utils/midjourneyV9Soon';
import { MjV9Controls } from './genImageVideo/GenMjInstructionsPanel';
import { saveModelSettings } from '../../utils/modelSettingsMemory';
import { withWireFingerWorldOffset } from '../../utils/connectingWireFingerOffset';
import { formatGenerationFailureAlert } from '../../utils/apiGenerationErrorMessage';
import { useNodeRuntimeGenerating, useNodeRuntimeTask } from '../../stores/taskRuntimeStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const RuntimeGenerationProgress: React.FC<{
    nodeId: string;
    fallbackProgress: number;
    isDark: boolean;
}> = ({ nodeId, fallbackProgress, isDark }) => {
    useUiLanguage();
    const runtimeTask = useNodeRuntimeTask(nodeId);
    const progress = runtimeTask.status === 'generating' ? runtimeTask.progress : fallbackProgress;
    return (
        <div className="mb-2">
            <div className="text-[10px] mb-1 text-zinc-500">{tUi("正在生成图片...")}</div>
            <div className={`w-full h-1.5 rounded-full overflow-hidden ${
                isDark ? 'bg-zinc-800' : 'bg-zinc-200'
            }`}>
                <div
                    className="h-full bg-blue-500 transition-all duration-300"
                    style={{ width: `${progress}%` }}
                />
            </div>
            <div className="text-[10px] text-zinc-500 mt-1">{progress}{tUi("% 完成")}</div>
        </div>
    );
};

// 支持批量生成的模型列表（快速模型）
const BATCH_SUPPORTED_MODELS = [
    'nano-banana',      // Nano Banana
    'nano-banana-2',    // Nano Banana 2
    'gemini-nano-banana-2.1', // Nano Banana 2.1
    'gemini-nano-banana-2.1-fal',
    'gemini-nano-banana-3', // Nano Banana 3
    'nano-banana-3-fal',
    'gpt-image',        // GPT-4o Image
    'gpt-image-1.5',    // GPT Image 1.5
    'gpt-image-2',      // GPT Image 2
    'gpt-image-2.5-sunburst',
    'gpt-image-2.5-flare',
    'gpt-image-2.6-sunburst',
    'gpt-image-2.6-flare',
    'gpt-image-2.6-soon',
    'gpt-image-2.6-1k-soon',
    'gpt-image-2.5-1k-soon',
    'gpt-image-2.5-sunburst-fal',
    'gpt-image-2.5-flare-fal',
    'gpt-image-2.6-sunburst-fal',
    'gpt-image-2.6-flare-fal',
    'gpt-image-2-all',  // GPT Image 2 -All
    'flux-kontext',     // Flux Kontext
    'z-image-official',  // Z-Image Official (官方)
    'z-image-turbo-fal', // Z-Image Turbo - Fal
    'moss-image-fal', // MOSS Image - Fal
];

interface GenerateImageNodeProps {
    node: Node;
    nodes: Node[];
    connections: Connection[];
    isDark: boolean;
    updateNode: (id: string, updates: Partial<Node>) => void;
    setNodes: React.Dispatch<React.SetStateAction<Node[]>>;
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    // MJ 相关
    connectingSource: string | null;
    connectingTarget: string | null;
    connectingInputType: string | null;
    setConnectingSource: React.Dispatch<React.SetStateAction<string | null>>;
    setConnectingTarget: React.Dispatch<React.SetStateAction<string | null>>;
    setConnectingInputType: React.Dispatch<React.SetStateAction<string | null>>;
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    setMousePos: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
    canvasRef: React.RefObject<HTMLDivElement>;
    view: { x: number; y: number; zoom: number };
    getConnectedImageForInput: (nodeId: string, inputType: string) => string | null;
    generate: (node: Node) => void;
    generateId: () => string;
}

export const GenerateImageNode: React.FC<GenerateImageNodeProps> = ({
    node,
    nodes,
    connections,
    isDark,
    updateNode,
    setNodes,
    setHistory,
    apiConfigs,
    globalApiKey,
    connectingSource,
    connectingTarget,
    connectingInputType,
    setConnectingSource,
    setConnectingTarget,
    setConnectingInputType,
    setConnections,
    setMousePos,
    canvasRef,
    view,
    getConnectedImageForInput,
    generate,
    generateId
}) => {
    useUiLanguage();
    const isCharacterImage = node.type === 'generate-character-image';
    const title = isCharacterImage ? '生成角色图片' : '生成场景图片';
    const runtimeGenerating = useNodeRuntimeGenerating(node.id);
    const isGenerating = runtimeGenerating || !!node.settings?.isGenerating;
    
    // 添加 ref 来保存光标位置
    const textareaRef = React.useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        const textarea = textareaRef.current;
        if (!textarea) return;
        const handleWheel = (e: WheelEvent) => {
            e.stopPropagation();
            e.preventDefault();
            textarea.scrollTop += e.deltaY;
        };
        textarea.addEventListener('wheel', handleWheel, { passive: false, capture: true });
        return () => textarea.removeEventListener('wheel', handleWheel, { capture: true });
    }, []);
    
    // 获取直接连接的上游文字节点 - 使用连接映射表和节点映射表优化查找
    const connectedTextNodes = useMemo(() => {
        if (!connections || !nodes) {
            return [];
        }
        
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
        
        // 构建节点ID到节点的映射表
        const nodeIdMap = new Map(nodes.map(n => [n.id, n]));
        
        // 从连接映射表中收集所有文字节点
        const textNodes: Node[] = [];
        const targetConnections = connectionMap.get(node.id) || [];
        for (const conn of targetConnections) {
            const sourceNode = nodeIdMap.get(conn.from);
            if (sourceNode?.type === 'text-node') {
                textNodes.push(sourceNode);
            }
        }
        
        return textNodes;
    }, [node.id, connections, nodes]);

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
        
        // 构建节点ID到节点的映射表
        const nodeIdMap = new Map(nodes.map(n => [n.id, n]));
        
        // 从连接映射表中收集所有Agent节点
        const agentNodes: Node[] = [];
        const targetConnections = connectionMap.get(node.id) || [];
        for (const conn of targetConnections) {
            const sourceNode = nodeIdMap.get(conn.from);
            if (sourceNode?.type === 'custom-agent') {
                agentNodes.push(sourceNode);
            }
        }
        
        return agentNodes;
    }, [node.id, connections, nodes]);

    // 从直接连接的文字节点和 Agent 节点获取内容 - 使用节点映射表优化查找
    const textFromUpstream = useMemo(() => {
        // 构建节点ID到节点的映射表，用于快速查找最新节点
        const nodeIdMap = new Map(nodes.map(n => [n.id, n]));
        const textParts: string[] = [];
        
        // 获取文字节点内容 - 使用for循环遍历
        if (connectedTextNodes.length > 0) {
            for (const textNode of connectedTextNodes) {
                const latestNode = nodeIdMap.get(textNode.id) || textNode;
                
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
                const latestNode = nodeIdMap.get(agentNode.id) || agentNode;
                const outputContent = ((latestNode.settings?.outputContent as string) || '').trim();
                
                if (outputContent.length > 0) {
                    textParts.push(outputContent);
                }
            }
        }
        
        return textParts.join('\n\n');
    }, [connectedTextNodes, connectedAgentNodes, nodes]);

    const [showUpstreamTextPreview, setShowUpstreamTextPreview] = useState(false);
    const upstreamPromptTrimmed = textFromUpstream.trim();
    const hasUpstreamConnection = connectedTextNodes.length > 0 || connectedAgentNodes.length > 0;
    const showUpstreamPromptPreview = showUpstreamTextPreview && Boolean(upstreamPromptTrimmed);
    const localPromptTrimmed = ((node.settings?.prompt as string) || '').trim();
    const hidePromptWhenUpstreamConnected = hasUpstreamConnection && !localPromptTrimmed;
    const promptTextareaValue = showUpstreamPromptPreview
        ? upstreamPromptTrimmed
        : hidePromptWhenUpstreamConnected
          ? ''
          : ((node.settings?.prompt as string) || '');

    useEffect(() => {
        if (!upstreamPromptTrimmed) {
            setShowUpstreamTextPreview(false);
        }
    }, [upstreamPromptTrimmed]);
    
    // 处理输入端口的鼠标按下事件
    const handleInputMouseDown = (e: React.MouseEvent, inputType: string) => {
        e.stopPropagation();
        e.preventDefault();
        const rect = canvasRef.current?.getBoundingClientRect();
        if (rect) {
            const worldX = (e.clientX - rect.left - view.x) / view.zoom;
            const worldY = (e.clientY - rect.top - view.y) / view.zoom;
            setMousePos(withWireFingerWorldOffset(worldX, worldY, view.zoom));
        }
        setConnectingTarget(node.id);
        setConnectingInputType(inputType);
    };

    // 处理输入端口的鼠标释放事件
    const handleInputMouseUp = (e: React.MouseEvent, inputType: string) => {
        e.stopPropagation();
        if (connectingSource && connectingSource !== node.id) {
            const exists = connections.some(c => 
                c.from === connectingSource && c.to === node.id && c.inputType === inputType
            );
            if (!exists) {
                // 先删除该输入点的旧连接
                setConnections(prev => prev.filter(c => 
                    !(c.to === node.id && c.inputType === inputType)
                ));
                // 添加新连接
                setConnections(prev => [...prev, {
                    id: inputType === 'oref' || inputType === 'sref' ? generateId() : `conn-${Date.now()}`,
                    from: connectingSource,
                    to: node.id,
                    inputType: inputType as Connection['inputType']
                }]);
            }
            setConnectingSource(null);
        }
    };
    
    // 检查是否选择了 MJ 模型
    const selectedModel = (node.settings?.model as string) || 'qwen-image-edit';
    const selectedModelConfig = apiConfigs.find(c => c.id === selectedModel);
    const isMJModel = selectedModel.includes('mj-') || selectedModel.toLowerCase().includes('midjourney');
    
    // 获取 MJ 相关连接
    const isMjV9 = isMidjourneyImageModel(selectedModel) && node.settings?.mjVersion === '--v 9';
    const isSoonMjGateway = isSoonStudioMjBaseUrl(selectedModelConfig?.url || apiConfigManager.getGlobalBaseUrl());
    const orefImage = isMJModel ? getConnectedImageForInput(node.id, 'oref') : null;
    const srefImage = isMJModel ? getConnectedImageForInput(node.id, 'sref') : null;
    
    // 获取图片URLs - 支持最多4张图片
    const imageUrls = (node.settings?.imageUrls as string[]) || (node.settings?.imageUrl || node.content ? [node.settings?.imageUrl || node.content] : []) as string[];
    const selectedImageIndex = (node.settings?.selectedImageIndex as number | null) ?? null;

    return (
        <div className={`relative w-full h-full flex flex-col transition-colors pointer-events-auto overflow-hidden ${
            isDark ? 'bg-[#1f1f1f]/80' : 'bg-zinc-100'
        }`}>
            <>
                <div className={`flex items-center gap-1.5 px-3 py-2 border-b text-xs font-semibold shrink-0 ${
                    isDark ? 'text-zinc-300 border-zinc-800' : 'text-zinc-700 border-zinc-200'
                }`}>
                    <FileText size={12} className="text-blue-500" />
                    <span>{tUi(title)}</span>
                </div>
                
                <div className="flex-1 flex flex-col gap-3 p-3 overflow-y-auto min-h-0">
                    {/* 大模型选择 - 用于提示词过滤 */}
                    <div>
                        <label className="text-[10px] block mb-1 text-zinc-500">
                            {isCharacterImage ? tUi("大模型选择（用于提示词过滤）") : tUi("大模型选择（用于过滤人物、字符描述）")}
                        </label>
                        <RoundedSelect isDark={isDark}
                            value={(node.settings?.chatModel as string) || ''}
                            onValueChange={(selectedValue) => updateNode(node.id, { settings: { ...node.settings, chatModel: selectedValue } })}
                            className={`w-full px-2 py-1 rounded text-xs border ${
                                isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-200' : 'bg-white border-zinc-300 text-zinc-800'
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            <option value="">{tUi("选择大模型（可选）")}</option>
                            {apiConfigs.filter(c => c.type === 'Chat').map(c => (
                                <option key={c.id} value={c.id}>{getModelProviderDisplayLabel(c.provider)}</option>
                            ))}
                        </RoundedSelect>
                    </div>
                    
                    {/* 绘画模型选择 */}
                    <div>
                        <label className="text-[10px] block mb-1 text-zinc-500">{tUi("选择模型")}</label>
                        <RoundedSelect isDark={isDark}
                            value={(node.settings?.model as string) || 'qwen-image-edit'}
                            onValueChange={(selectedValue) => updateNode(node.id, { settings: { ...node.settings, model: selectedValue } })}
                            className={`w-full px-2 py-1 rounded text-xs border ${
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
                    
                    {/* 参考图引用标识 */}
                    {((node.settings?.referenceImages as string[] | undefined) ?? []).length > 0 ? (
                        <div className={`flex items-center gap-1.5 px-2 py-1 rounded text-[10px] ${
                            isDark ? 'bg-green-900/30 border border-green-700' : 'bg-green-50 border border-green-200'
                        }`}>
                            <span className="text-green-500">✅</span>
                            <span className={isDark ? 'text-green-400' : 'text-green-700'}>
                                {tUi("引用图片成功 (")}{String(((node.settings?.referenceImages as string[] | undefined) ?? []).length)}{tUi("张)")}</span>
                        </div>
                    ) : null}
                    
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
                    
                    {/* 比例与批量选择 */}
                    <div className="space-y-3">
                    <div>
                        <label className="text-[10px] block mb-1 text-zinc-500">{tUi("比例")}</label>
                        <RoundedSelect isDark={isDark}
                            value={getRatioValue(node.settings)}
                            onValueChange={(selectedValue) => updateNode(node.id, { settings: { ...(node.settings || {}), ratio: selectedValue } })}
                            className={`w-full px-2 py-1 rounded text-xs border ${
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
                    {BATCH_SUPPORTED_MODELS.includes(String(node.settings?.model ?? '')) ? (
                        <div>
                            <label className="text-[10px] block mb-1 text-zinc-500">{tUi("AP 任务窗口")}</label>
                            <RoundedSelect isDark={isDark}
                                value={getBatchSizeValue(node.settings)}
                                onValueChange={(selectedValue) => updateNode(node.id, { settings: { ...(node.settings || {}), batchSize: parseInt(selectedValue) } })}
                                className={`w-full px-2 py-1 rounded text-xs border ${
                                    isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-200' : 'bg-white border-zinc-300 text-zinc-800'
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                <option value={1}>{tUi("1× (默认)")}</option>
                                <option value={2}>2×</option>
                                <option value={4}>4×</option>
                                <option value={9}>9×</option>
                            </RoundedSelect>
                        </div>
                    ) : null}
                    </div>
                    
                    {/* MJ 特有设置 */}
                    {isMJModel && (
                        <>
                            {/* MJ 版本选择 */}
                            <div>
                                <label className="text-[10px] block mb-1 text-zinc-500">{tUi("MJ 版本")}</label>
                                <RoundedSelect isDark={isDark}
                                    value={(node.settings?.mjVersion as string) || '--v 7'}
                                    onValueChange={(selectedValue) => {
                                        const next = selectedValue;
                                        updateNode(node.id, { settings: { ...node.settings, mjVersion: next } });
                                        saveModelSettings(String(node.settings?.model || 'mj-v6'), { mjVersion: next });
                                    }}
                                    className={`w-full px-2 py-1 rounded text-xs border ${
                                        isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-200' : 'bg-white border-zinc-300 text-zinc-800'
                                    }`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    {MJ_VERSIONS.filter(v => v.value !== '--v 9' || isMidjourneyImageModel(selectedModel)).map(v => (
                                        <option key={v.value} value={v.value}>{tUi(v.label)}</option>
                                    ))}
                                </RoundedSelect>
                            </div>
                            
                            {/* MJ 参考图 */}
                            <div className="flex flex-col gap-1.5 overflow-visible pl-2">
                                {isMjV9 && (
                                    <MjV9Controls settings={node.settings || {}} isDark={isDark} isSoonGateway={isSoonMjGateway}
                                        onChange={patch => updateNode(node.id, { settings: { ...node.settings, ...patch } })} />
                                )}
                                {!isMjV9 && <div className="relative flex items-center gap-1.5">
                                    <div 
                                        className={`w-2 h-2 rounded-full cursor-crosshair transition-all ${
                                            connectingTarget === node.id && connectingInputType === 'oref'
                                                ? 'bg-blue-500 ring-2 ring-blue-400'
                                                : isDark ? 'bg-zinc-600 hover:bg-zinc-500' : 'bg-zinc-400 hover:bg-zinc-500'
                                        }`}
                                        style={{ position: 'absolute', left: 0, top: '50%', transform: 'translateY(-50%)', zIndex: 20 }}
                                        title={tUi("oref输入 - 点击开始连接")}
                                        data-input-type="oref"
                                        onMouseDown={(e) => handleInputMouseDown(e, 'oref')}
                                        onMouseUp={(e) => handleInputMouseUp(e, 'oref')}
                                    />
                                    <div className="flex items-center gap-1.5 flex-1 ml-2 min-w-0">
                                        <span className={`text-[10px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>oref</span>
                                        {orefImage && (
                                            <div className="w-1.5 h-1.5 rounded-full bg-green-500"></div>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                                        <span className={`text-[10px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>ow</span>
                                        {(node.settings?.mjOw as number) > 0 && (
                                            <div className="w-1.5 h-1.5 rounded-full bg-green-500"></div>
                                        )}
                                        <input
                                            type="number"
                                            min="1"
                                            max="1000"
                                            placeholder="1-1000"
                                            value={(node.settings?.mjOw as number) || ''}
                                            onChange={(e) => {
                                                const val = parseInt(e.target.value, 10);
                                                if (isNaN(val) || val < 1) {
                                                    updateNode(node.id, { settings: { ...node.settings, mjOw: undefined } });
                                                } else if (val > 1000) {
                                                    updateNode(node.id, { settings: { ...node.settings, mjOw: 1000 } });
                                                } else {
                                                    updateNode(node.id, { settings: { ...node.settings, mjOw: val } });
                                                }
                                            }}
                                            onMouseDown={(e) => e.stopPropagation()}
                                            className={`w-16 px-2 py-1 rounded text-[10px] border outline-none focus:border-blue-500/50 text-right tabular-nums [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                                                isDark
                                                    ? 'bg-[#1f1f1f]/50 border-zinc-700 text-zinc-300 placeholder-zinc-600'
                                                    : 'bg-white border-zinc-300 text-zinc-800 placeholder-zinc-400'
                                            }`}
                                        />
                                    </div>
                                </div>}
                                
                                {/* sref 指令 */}
                                <div className="relative flex items-center gap-1.5">
                                    <div 
                                        className={`w-2 h-2 rounded-full cursor-crosshair transition-all ${
                                            connectingTarget === node.id && connectingInputType === 'sref'
                                                ? 'bg-blue-500 ring-2 ring-blue-400'
                                                : isDark ? 'bg-zinc-600 hover:bg-zinc-500' : 'bg-zinc-400 hover:bg-zinc-500'
                                        }`}
                                        style={{ position: 'absolute', left: 0, top: '50%', transform: 'translateY(-50%)', zIndex: 20 }}
                                        title={tUi("sref输入 - 点击开始连接")}
                                        data-input-type="sref"
                                        onMouseDown={(e) => handleInputMouseDown(e, 'sref')}
                                        onMouseUp={(e) => handleInputMouseUp(e, 'sref')}
                                    />
                                    <div className="flex items-center gap-1.5 flex-1 ml-2">
                                        <span className={`text-[10px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>sref</span>
                                        {srefImage && (
                                            <div className="w-1.5 h-1.5 rounded-full bg-green-500"></div>
                                        )}
                                    </div>
                                </div>
                                
                            </div>
                        </>
                    )}
                    
                    {/* 提示词 */}
                    <div>
                        <label className="text-[10px] block mb-1 text-zinc-500">{tUi("提示词")}</label>
                        <textarea
                            ref={textareaRef}
                            data-node-id={node.id}
                            data-scrollable="true"
                            value={promptTextareaValue}
                            readOnly={showUpstreamPromptPreview}
                            onChange={(e) => {
                                if (showUpstreamPromptPreview) return;
                                const newValue = e.target.value;
                                updateNode(node.id, { 
                                    settings: { ...node.settings, prompt: newValue }
                                });
                            }}
                            placeholder={hasUpstreamConnection ? tUi("提示词由上游节点提供") : tUi("输入提示词...")}
                            className={`w-full h-20 resize-none outline-none text-base p-3 rounded overflow-y-auto scrollbar-hide ${
                                isDark 
                                    ? 'bg-[#1f1f1f]/50 text-zinc-200 placeholder-zinc-600' 
                                    : 'bg-transparent text-zinc-800 placeholder-zinc-400'
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                        />
                    </div>
                    
                    {/* 预览区域 */}
                    {imageUrls.length > 0 ? (
                        <div className="relative w-full">
                            {imageUrls.length > 1 ? (
                                <div className="grid grid-cols-2 gap-2">
                                    {imageUrls.map((url, idx) => (
                                        <div 
                                            key={idx} 
                                            className={`relative aspect-square bg-black rounded-lg overflow-hidden cursor-pointer transition-all ${
                                                selectedImageIndex === idx
                                                    ? 'ring-2 ring-blue-500 ring-offset-2'
                                                    : 'hover:ring-1 hover:ring-zinc-400'
                                            }`}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                const newIndex = selectedImageIndex === idx ? null : idx;
                                                updateNode(node.id, { settings: { ...node.settings, selectedImageIndex: newIndex } });
                                            }}
                                            onContextMenu={async (e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                const { buildGenNodeInputImageDrop } = await import(
                                                    '../../utils/inputImageCanvasDrop'
                                                );
                                                const resolved = await buildGenNodeInputImageDrop(node, url);
                                                if (!resolved) return;
                                                const newNodeId = `node-${Date.now()}`;
                                                const newNode = {
                                                    id: newNodeId,
                                                    type: 'input-image' as const,
                                                    x: node.x + node.width + 50,
                                                    y: node.y,
                                                    width: 400,
                                                    height: 300,
                                                    content: resolved.content,
                                                    prompt: '',
                                                    settings: resolved.settings,
                                                };
                                                setNodes((prev) => [...prev, newNode]);
                                            }}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        >
                                            <img src={url} alt={`Generated ${idx + 1}`} className="w-full h-full object-contain" />
                                            <div className="absolute top-1 left-1 bg-black/50 text-white text-[10px] px-1 py-0.5 rounded">
                                                {idx + 1}/{imageUrls.length}
                                            </div>
                                            {selectedImageIndex === idx && (
                                                <div className="absolute top-1 right-1 bg-blue-500 text-white text-[10px] px-1 py-0.5 rounded">
                                                    {tUi("✓ 已选中")}</div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div 
                                    className="relative w-full aspect-video bg-black rounded-lg overflow-hidden cursor-pointer"
                                    onContextMenu={async (e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        const { buildGenNodeInputImageDrop } = await import(
                                            '../../utils/inputImageCanvasDrop'
                                        );
                                        const resolved = await buildGenNodeInputImageDrop(
                                            node,
                                            imageUrls[0]
                                        );
                                        if (!resolved) return;
                                        const newNodeId = `node-${Date.now()}`;
                                        const newNode = {
                                            id: newNodeId,
                                            type: 'input-image' as const,
                                            x: node.x + node.width + 50,
                                            y: node.y,
                                            width: 400,
                                            height: 300,
                                            content: resolved.content,
                                            prompt: '',
                                            settings: resolved.settings,
                                        };
                                        setNodes((prev) => [...prev, newNode]);
                                    }}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    <img src={imageUrls[0]} alt="Generated" className="w-full h-full object-contain" />
                                </div>
                            )}
                            {imageUrls.length > 1 && (
                                <div className={`mt-2 px-2 py-1 rounded text-[10px] ${
                                    isDark ? 'bg-zinc-800/50 border border-zinc-700' : 'bg-zinc-100 border border-zinc-300'
                                }`}>
                                    <span className={isDark ? 'text-zinc-400' : 'text-zinc-600'}>
                                        {tUi("💡 右键图片可发送到画布")}</span>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className={`w-full aspect-video rounded border-2 border-dashed flex items-center justify-center ${
                            isDark ? 'border-zinc-700' : 'border-zinc-300'
                        }`}>
                            <span className={`text-sm ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {tUi("点击\"生成\"按钮开始生成")}</span>
                        </div>
                    )}
                    
                    {/* 进度条显示 */}
                    {isGenerating && (
                        <RuntimeGenerationProgress
                            nodeId={node.id}
                            fallbackProgress={(node.settings?.progress as number) || 0}
                            isDark={isDark}
                        />
                    )}
                    
                    {/* 错误显示 */}
                    {node.settings?.error && (
                        <div className="text-[10px] text-red-500">
                            {node.settings.error as string}
                        </div>
                    )}
                </div>
                
                <div className={`px-3 py-2 border-t shrink-0 ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                    <button
                        className={`w-full py-2 rounded text-xs font-medium transition-colors ${
                            isGenerating
                                ? 'bg-zinc-400 cursor-not-allowed text-white'
                                : 'bg-blue-600 hover:bg-blue-500 text-white'
                        }`}
                        disabled={isGenerating}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={async () => {
                            const prompt = (node.settings?.prompt as string) || '';
                            const model = (node.settings?.model as string) || 'qwen-image-edit';
                            const ratio = (node.settings?.ratio as string) || '16:9';
                            const referenceImagesInner = (node.settings?.referenceImages as string[]) || [];
                            const isSceneImage = node.type === 'generate-scene-image';
                            
                            // 合并当前提示词和上游文字节点/Agent节点内容
                            let mergedPrompt = '';
                            if (prompt.trim() && textFromUpstream.trim()) {
                                // 两者都有，合并使用（当前提示词在前，上游内容作为补充）
                                mergedPrompt = `${prompt.trim()}\n\n${textFromUpstream.trim()}`;
                            } else if (prompt.trim()) {
                                // 只有当前提示词
                                mergedPrompt = prompt.trim();
                            } else if (textFromUpstream.trim()) {
                                // 只有上游文字节点/Agent节点内容
                                mergedPrompt = textFromUpstream.trim();
                            }
                            
                            if (!mergedPrompt.trim()) {
                                alert(tUi("请先输入提示词或连接上游文字节点/Agent节点"));
                                return;
                            }
                            
                            const apiConfig = apiConfigs.find(c => c.id === model);
                            if (!apiConfig) {
                                alert(tUi("请先选择模型"));
                                return;
                            }
                            
                            const apiKeyInner = apiConfig.key || globalApiKey;
                            if (!apiKeyInner) {
                                alert(tUi("请先配置API Key"));
                                return;
                            }
                            
                            updateNode(node.id, { settings: { ...node.settings, isGenerating: true, error: null } });
                            
                            try {
                                console.log(`[生成${isSceneImage ? '场景' : '角色'}图片] 开始生成，模型:`, model, '比例:', ratio);
                                console.log(`[生成${isSceneImage ? '场景' : '角色'}图片] 合并后的提示词:`, mergedPrompt.substring(0, 100) + '...');
                                
                                // 处理提示词
                                let finalPrompt = mergedPrompt;
                                const chatModelId = (node.settings?.chatModel as string) || '';
                                const chatConfig = chatModelId ? apiConfigs.find(c => c.id === chatModelId) : apiConfigs.find(c => c.type === 'Chat');
                                
                                if (chatConfig) {
                                    const chatApiKey = resolveModelConfigApiKey(chatConfig, globalApiKey);
                                    if (chatApiKey) {
                                        try {
                                            const chatBaseUrl = (chatConfig.url || 'https://ai.comfly.org').replace(/\/+$/, '');
                                            
                                            let systemPrompt: string;
                                            if (isMJModel) {
                                                // MJ 模型：将中文转换为英文，并过滤无关词汇
                                                systemPrompt = isSceneImage
                                                    ? '你是一个 Midjourney 提示词专家。请将以下中文场景描述转换为简洁的英文 Midjourney 提示词。只保留关键的场景、环境、建筑、背景特征，去除所有人物、角色、对话和动作描述。输出格式：简洁的英文关键词，用逗号分隔，不要有多余的解释。'
                                                    : '你是一个 Midjourney 提示词专家。请将以下中文角色描述转换为简洁的英文 Midjourney 提示词。只保留关键的人物外貌、服装、姿态特征，去除所有剧情、动作、对话和背景信息。输出格式：简洁的英文关键词，用逗号分隔，必须包含 "white background"，不要有多余的解释。';
                                            } else {
                                                // 非 MJ 模型：只过滤内容
                                                systemPrompt = isSceneImage 
                                                    ? '你是一个场景描述优化专家。请分析以下提示词，只保留关于场景、环境、建筑、背景等场景特征的描述，去除所有人物、角色、字符、对话和动作描述。输出应简洁，只包含场景特征描述，不能包含任何人物或角色。'
                                                    : '你是一个提示词优化专家。请分析以下提示词，只保留关于人物外貌、服装、姿态等角色特征的描述，去除所有剧情、动作、对话和背景信息。输出应简洁，只包含角色特征描述，格式为"全身视角，[人物特征描述]，站在纯白色背景前"。必须确保背景始终是纯白色，不能有任何场景描述。';
                                            }
                                            
                                            const filterResponse = await fetch(`${chatBaseUrl}/v1/chat/completions`, {
                                                method: 'POST',
                                                headers: {
                                                    'Authorization': `Bearer ${chatApiKey}`,
                                                    'Content-Type': 'application/json'
                                                },
                                                body: JSON.stringify({
                                                    model: chatConfig.modelName || chatConfig.id || 'gpt-5.5',
                                                    messages: [
                                                        { role: 'system', content: systemPrompt },
                                                        { role: 'user', content: mergedPrompt }
                                                    ],
                                                    temperature: 0.3
                                                })
                                            });
                                            
                                            if (filterResponse.ok) {
                                                const filterData = await filterResponse.json();
                                                const filtered = filterData.choices?.[0]?.message?.content?.trim();
                                                if (filtered) {
                                                    finalPrompt = filtered;
                                                    console.log(`[生成${isSceneImage ? '场景' : '角色'}图片] ${isMJModel ? '转换为英文' : '过滤后'}的提示词:`, finalPrompt);
                                                }
                                            }
                                        } catch (filterError) {
                                            console.warn('提示词处理失败，使用原始提示词:', filterError);
                                        }
                                    }
                                }
                                
                                // 角色图片确保白色背景（本地降级方案，仅非 MJ 模型）
                                if (!isSceneImage && !isMJModel) {
                                    if (!finalPrompt.includes('白色背景') && !finalPrompt.includes('纯白色背景') && !finalPrompt.includes('white background')) {
                                        finalPrompt = finalPrompt + '，纯白色背景';
                                    }
                                }
                                
                                // 更新节点的 prompt 和设置，然后调用 generate 函数
                                updateNode(node.id, {
                                    prompt: finalPrompt,
                                    settings: {
                                        ...node.settings,
                                        model,
                                        ratio,
                                        prompt: finalPrompt,
                                        ...(referenceImagesInner.length > 0 ? { referenceImages: referenceImagesInner } : {})
                                    }
                                });
                                
                                // 使用 generate 函数（来自 useGeneration hook）
                                setTimeout(() => {
                                    generate({
                                        ...node,
                                        prompt: finalPrompt,
                                        settings: {
                                            ...node.settings,
                                            model,
                                            ratio,
                                            prompt: finalPrompt,
                                            ...(referenceImagesInner.length > 0 ? { referenceImages: referenceImagesInner } : {})
                                        }
                                    });
                                }, 0);
                                
                            } catch (error) {
                                console.error(`[生成${node.type === 'generate-scene-image' ? '场景' : '角色'}图片] 失败:`, error);
                                const errorMsg = error instanceof Error ? error.message : '生成失败';
                                
                                updateNode(node.id, { 
                                    settings: { ...node.settings, isGenerating: false, progress: 0, error: errorMsg }
                                });
                                
                                alert(tUi(formatGenerationFailureAlert(errorMsg)));
                            }
                        }}
                    >
                        {isGenerating
                            ? tUi("生成中...") 
                            : (isCharacterImage ? tUi("生成角色图片") : tUi("生成场景图片"))
                        }
                    </button>
                </div>
            </>
        </div>
    );
};

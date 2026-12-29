/**
 * CameraMovementNode - 镜头运镜节点
 * 提供专业的摄影运镜选择，包含机位运动、方向、角度、速度、风格、设备模拟
 */

import React, { memo, useEffect, useRef } from 'react';
import { 
    Video, Pause, MoveRight, MoveLeft, RotateCw, MoveHorizontal, User, Circle, Zap, Target,
    ArrowRight, ArrowLeft, ArrowUp, ArrowDown,
    Eye, TrendingUp, TrendingDown, Maximize, Navigation, RotateCcw,
    FastForward, Rewind, CornerUpRight, CornerRightDown, RefreshCw,
    Box, Maximize2, ZoomIn, RefreshCcw, Clock,
    Navigation2, Plane, Smartphone, GitBranch, Cpu
} from 'lucide-react';
import type { CanvasNode, Connection } from '../../types';
import {
    CAMERA_MOVEMENTS,
    MOVEMENT_DIRECTIONS,
    CAMERA_ANGLES,
    MOVEMENT_SPEEDS,
    SIGNATURE_STYLES,
    DEVICE_SIMULATIONS,
    buildMovementPrompt,
    buildMovementDisplayText,
    type CameraMovementConfig
} from '../../config/cameraMovements';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface CameraMovementNodeProps {
    node: CanvasNode;
    nodes: CanvasNode[];
    connections: Connection[];
    isDark: boolean;
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
}

// 图标映射 - 使用any避免Lucide类型复杂性
const iconMap: Record<string, any> = {
    'pause': Pause,
    'move-right': MoveRight,
    'move-left': MoveLeft,
    'rotate-cw': RotateCw,
    'move-horizontal': MoveHorizontal,
    'user': User,
    'circle': Circle,
    'zap': Zap,
    'target': Target,
    'arrow-right': ArrowRight,
    'arrow-left': ArrowLeft,
    'arrow-up': ArrowUp,
    'arrow-down': ArrowDown,
    'eye': Eye,
    'trending-up': TrendingUp,
    'trending-down': TrendingDown,
    'maximize': Maximize,
    'navigation': Navigation,
    'rotate-ccw': RotateCcw,
    'fast-forward': FastForward,
    'rewind': Rewind,
    'corner-up-right': CornerUpRight,
    'corner-right-down': CornerRightDown,
    'refresh-cw': RefreshCw,
    'box': Box,
    'maximize-2': Maximize2,
    'zoom-in': ZoomIn,
    'refresh-ccw': RefreshCcw,
    'clock': Clock,
    'navigation-2': Navigation2,
    'plane': Plane,
    'smartphone': Smartphone,
    'git-branch': GitBranch,
    'cpu': Cpu,
    'video': Video,
};

const CameraMovementNodeComponent: React.FC<CameraMovementNodeProps> = ({
    node,
    nodes,
    connections,
    isDark,
    updateNode
}) => {
    useUiLanguage();
    // 找到连接的AI节点（gen-image 或 gen-video）
    const getConnectedAINode = (): CanvasNode | null => {
        const outgoingConnection = connections.find(c => c.from === node.id);
        if (!outgoingConnection) return null;
        const targetNode = nodes.find(n => n.id === outgoingConnection.to);
        if (targetNode && (targetNode.type === 'gen-image' || targetNode.type === 'gen-video')) {
            return targetNode;
        }
        return null;
    };

    // 插入运镜标签到连接的AI节点提示词（在光标位置插入）
    const insertTagToConnectedNode = (tagName: string) => {
        const connectedNode = getConnectedAINode();
        if (connectedNode) {
            // 查找 contenteditable div 而不是 textarea
            const editableDiv = document.querySelector(`div[contenteditable][data-node-id="${connectedNode.id}"]`) as HTMLDivElement;
            
            // 【修复】直接从 DOM 获取当前文本，而不是从 node.prompt
            // 因为用户输入的文字可能还没有通过 onChange 保存到 node.prompt
            let currentPrompt = '';
            if (editableDiv) {
                // 从 DOM 提取文本
                const extractText = (element: HTMLElement): string => {
                    let text = '';
                    element.childNodes.forEach(node => {
                        if (node.nodeType === Node.TEXT_NODE) {
                            text += node.textContent || '';
                        } else if (node.nodeType === Node.ELEMENT_NODE) {
                            const el = node as HTMLElement;
                            if (el.hasAttribute('data-tag')) {
                                const tagContent = el.getAttribute('data-tag-content') || '';
                                text += `【${tagContent}】`;
                            } else if (el.tagName === 'BR') {
                                text += '\n';
                            } else if (el.tagName === 'DIV') {
                                text += '\n' + extractText(el);
                            } else {
                                text += el.textContent || '';
                            }
                        }
                    });
                    return text;
                };
                currentPrompt = extractText(editableDiv);
            } else {
                // 如果找不到 div，使用 node.prompt 作为备用
                currentPrompt = connectedNode.prompt || '';
            }
            
            const tag = `【${tagName}】`;
            
            // 如果提示词已包含该标签，则不重复添加
            if (!currentPrompt.includes(tag)) {
                let newPrompt: string;
                let cursorPos = currentPrompt.length; // 默认在末尾
                
                // 【修复】优先从 data 属性获取保存的光标位置
                if (editableDiv && editableDiv.dataset.cursorPos) {
                    const savedPos = parseInt(editableDiv.dataset.cursorPos, 10);
                    if (!isNaN(savedPos) && savedPos >= 0 && savedPos <= currentPrompt.length) {
                        cursorPos = savedPos;
                    }
                } else if (editableDiv && document.activeElement === editableDiv) {
                    // 如果 div 有焦点，尝试获取实际光标位置
                    try {
                        const selection = window.getSelection();
                        if (selection && selection.rangeCount > 0) {
                            const range = selection.getRangeAt(0);
                            const preCaretRange = range.cloneRange();
                            preCaretRange.selectNodeContents(editableDiv);
                            preCaretRange.setEnd(range.endContainer, range.endOffset);
                            const textContent = preCaretRange.toString();
                            cursorPos = textContent.length;
                        }
                    } catch (e) {
                        console.warn('[CameraMovement] 获取光标位置失败:', e);
                    }
                }
                
                // 在光标位置插入标签（前后加空格）
                const beforeText = currentPrompt.slice(0, cursorPos);
                const afterText = currentPrompt.slice(cursorPos);
                
                // 智能添加空格：如果前面有内容且不是空格，添加前置空格
                const needSpaceBefore = beforeText.length > 0 && !beforeText.endsWith(' ');
                // 如果后面有内容且不是空格，添加后置空格
                const needSpaceAfter = afterText.length > 0 && !afterText.startsWith(' ');
                
                newPrompt = beforeText + 
                    (needSpaceBefore ? ' ' : '') + 
                    tag + 
                    (needSpaceAfter ? ' ' : '') + 
                    afterText;
                
                updateNode(connectedNode.id, { prompt: newPrompt });
                
                // 更新光标位置到标签后面
                if (editableDiv) {
                    const newCursorPos = cursorPos + tag.length + (needSpaceBefore ? 1 : 0) + (needSpaceAfter ? 1 : 0);
                    editableDiv.dataset.cursorPos = String(newCursorPos);
                }
            }
        }
    };
    
    // 从连接的AI节点提示词中移除标签
    const removeTagFromConnectedNode = (tagName: string) => {
        const connectedNode = getConnectedAINode();
        if (connectedNode) {
            const currentPrompt = connectedNode.prompt || '';
            const tag = `【${tagName}】`;
            
            if (currentPrompt.includes(tag)) {
                // 移除标签，同时清理多余的空格
                let newPrompt = currentPrompt.replace(tag, '');
                // 清理连续的空格
                newPrompt = newPrompt.replace(/\s+/g, ' ').trim();
                updateNode(connectedNode.id, { prompt: newPrompt });
            }
        }
    };
    // 获取当前配置 - 改为数组形式支持多选
    const config: CameraMovementConfig = (node.settings?.movementConfig as CameraMovementConfig) || {
        movementId: null,
        directionId: null,
        angleId: null,
        speedId: null,
        styleId: null,
        deviceId: null
    };
    
    // 新增：将配置值转换为数组（支持多选）
    const getConfigArray = (key: keyof CameraMovementConfig): string[] => {
        const value = config[key];
        if (!value) return [];
        if (typeof value === 'string') return [value];
        if (Array.isArray(value)) return value;
        return [];
    };
    
    // 新增：检查某个选项是否被选中
    const isOptionSelected = (key: keyof CameraMovementConfig, optionId: string): boolean => {
        const arr = getConfigArray(key);
        return arr.includes(optionId);
    };
    
    // 获取连接的AI节点的提示词（用于依赖监听）
    const connectedNode = getConnectedAINode();
    const connectedPrompt = connectedNode?.prompt || '';
    
    // 监听连接的AI节点提示词变化，同步删除的标签 - 支持多选数组
    useEffect(() => {
        if (!connectedNode) return;
        
        const currentPrompt = connectedPrompt;
        
        // 检查每个选中的配置项对应的标签是否在当前提示词中
        // 如果选中了某项但对应标签不在提示词中，则取消选中
        // 标签格式为 【分类名：选项名】，如【机位运动：拉】
        const allItems = [
            { key: 'movementId' as const, items: CAMERA_MOVEMENTS, title: '机位运动' },
            { key: 'directionId' as const, items: MOVEMENT_DIRECTIONS, title: '运动方向' },
            { key: 'angleId' as const, items: CAMERA_ANGLES, title: '机位角度' },
            { key: 'speedId' as const, items: MOVEMENT_SPEEDS, title: '速度/幅度' },
            { key: 'styleId' as const, items: SIGNATURE_STYLES, title: '经典风格' },
            { key: 'deviceId' as const, items: DEVICE_SIMULATIONS, title: '模拟设备' },
        ];
        
        let configChanged = false;
        const newConfig = { ...config };
        
        for (const { key, items, title } of allItems) {
            const selectedArray = getConfigArray(key);
            if (selectedArray.length > 0) {
                // 过滤掉标签不在提示词中的选项
                const filteredArray = selectedArray.filter(selectedId => {
                    const item = items.find(i => i.id === selectedId);
                    if (item) {
                        const tag = `【${title}：${item.name}】`;
                        return currentPrompt.includes(tag);
                    }
                    return false;
                });
                
                // 如果数组发生变化，更新配置
                if (filteredArray.length !== selectedArray.length) {
                    (newConfig as Record<string, string | string[] | null>)[key] = filteredArray.length > 0 ? filteredArray : null;
                    configChanged = true;
                }
            }
        }
        
        if (configChanged) {
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    movementConfig: newConfig
                },
                content: buildMovementPrompt(newConfig)
            });
        }
    }, [connectedPrompt, config, node.id, node.settings, updateNode]);

    // 更新配置并插入/移除标签到连接的AI节点 - 支持多选
    const handleConfigChange = (key: keyof CameraMovementConfig, value: string | null, itemName?: string) => {
        if (!value || !itemName) return;
        
        const currentArray = getConfigArray(key);
        const isSelected = currentArray.includes(value);
        
        let newArray: string[];
        if (isSelected) {
            // 取消选中：从数组中移除
            newArray = currentArray.filter(id => id !== value);
            removeTagFromConnectedNode(itemName);
        } else {
            // 选中：添加到数组
            newArray = [...currentArray, value];
            insertTagToConnectedNode(itemName);
        }
        
        // 更新配置（如果数组为空则设为null，否则保存数组）
        const newConfig = {
            ...config,
            [key]: newArray.length > 0 ? newArray : null
        };
        
        updateNode(node.id, {
            settings: {
                ...node.settings,
                movementConfig: newConfig
            },
            content: buildMovementPrompt(newConfig)
        });
    };

    // 渲染选项按钮 - 使用isOptionSelected检查多选状态
    const renderOptionButton = (
        item: { id: string; name: string; nameEn: string; icon: string },
        configKey: keyof CameraMovementConfig,
        onSelect: (id: string) => void,
        color: string
    ) => {
        const IconComponent = iconMap[item.icon] || Video;
        const isSelected = isOptionSelected(configKey, item.id);
        
        const selectedClass = isSelected && isDark
            ? 'border-white/50 bg-white/5 ring-1 ring-white/30'
            : isSelected
                ? `border-${color}-500 bg-${color}-500/20 ring-1 ring-${color}-500/50`
                : isDark
                    ? 'border-zinc-700/50 bg-zinc-800/50 hover:border-zinc-600 hover:bg-zinc-700/50'
                    : 'border-zinc-300 bg-zinc-100 hover:border-zinc-400 hover:bg-zinc-200';
        const iconClass = isSelected && isDark ? 'text-white/80' : isSelected ? `text-${color}-400` : isDark ? 'text-zinc-400' : 'text-zinc-600';
        const textClass = isSelected && isDark ? 'text-white/80' : isSelected ? `text-${color}-400` : isDark ? 'text-zinc-500' : 'text-zinc-600';

        return (
            <button
                key={item.id}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => onSelect(item.id)}
                className={`flex flex-col items-center justify-center p-1.5 rounded-lg border min-w-[52px] ${selectedClass}`}
                title={`${item.name} (${item.nameEn})`}
            >
                <IconComponent size={16} className={iconClass} />
                <span className={`text-[9px] mt-0.5 leading-tight ${textClass}`}>
                    {item.name}
                </span>
            </button>
        );
    };

    // 渲染分类区块 - 传递configKey而不是selectedId
    const renderSection = (
        title: string,
        titleEn: string,
        items: Array<{ id: string; name: string; nameEn: string; icon: string }>,
        configKey: keyof CameraMovementConfig,
        color: string
    ) => (
        <div className="mb-3">
            <div className={`text-[10px] mb-1.5 flex items-center gap-1 ${isDark ? 'text-zinc-500' : 'text-zinc-600'}`}>
                <span className="font-medium">{title}</span>
                <span className="text-[8px] opacity-60">({titleEn})</span>
            </div>
            <div className="flex gap-1 overflow-x-auto pb-2 director-scrollbar">
                {items.map(item => renderOptionButton(
                    item,
                    configKey,
                    (id) => handleConfigChange(configKey, id, `${title}：${item.name}`),
                    color
                ))}
            </div>
        </div>
    );

    // 当前选择的显示文本
    const displayText = buildMovementDisplayText(config);
    const promptText = buildMovementPrompt(config);

    return (
        <div className={`h-full flex flex-col ${isDark ? 'bg-[#1f1f1f]' : 'bg-white'}`}>
            {/* 内容区 - 滚动（隐藏垂直滚动条） */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1 hide-scrollbar">
                {/* 第一排：机位运动 */}
                {renderSection('机位运动', 'Movement', CAMERA_MOVEMENTS, 'movementId', 'cyan')}
                
                {/* 第二排：运动方向 */}
                {renderSection('运动方向', 'Direction', MOVEMENT_DIRECTIONS, 'directionId', 'blue')}
                
                {/* 第三排：机位角度 */}
                {renderSection('机位角度', 'Angle', CAMERA_ANGLES, 'angleId', 'purple')}
                
                {/* 第四排：运动速度 */}
                {renderSection('速度/幅度', 'Speed', MOVEMENT_SPEEDS, 'speedId', 'green')}
                
                {/* 第五排：经典风格 */}
                {renderSection('经典风格', 'Style', SIGNATURE_STYLES, 'styleId', 'amber')}
                
                {/* 第六排：模拟设备 */}
                {renderSection('模拟设备', 'Device', DEVICE_SIMULATIONS, 'deviceId', 'rose')}
            </div>

            {/* 底部预览 */}
            {promptText && (
                <div className={`px-2 py-1.5 border-t ${
                    isDark ? 'border-zinc-800 bg-zinc-800/50' : 'border-zinc-200 bg-zinc-50'
                }`}>
                    <div className={`text-[9px] mb-0.5 ${isDark ? 'text-zinc-500' : 'text-zinc-600'}`}>
                        {tUi("生成的运镜提示词:")}</div>
                    <div className="text-[10px] text-cyan-400 font-mono leading-relaxed break-all">
                        {promptText}
                    </div>
                </div>
            )}
        </div>
    );
};

// 不使用memo以确保nodes变化时立即同步
export const CameraMovementNode = CameraMovementNodeComponent;
export default CameraMovementNode;

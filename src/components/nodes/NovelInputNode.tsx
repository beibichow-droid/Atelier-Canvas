import React from 'react';
import type { CanvasNode, Connection } from '../../types';
import type { ApiConfig } from '../../config/api.types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface NovelInputNodeProps {
    node: CanvasNode;
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    apiConfigs: ApiConfig[];
}

const NovelInputNode: React.FC<NovelInputNodeProps> = ({
    node,
    isDark,
    updateNode,
    setNodes,
    setConnections,
    apiConfigs
}) => {
    useUiLanguage();
    
    return (
        <div className={`relative w-full h-full flex flex-col transition-colors pointer-events-auto ${
            isDark ? 'bg-[#1f1f1f]/80' : 'bg-zinc-100'
        }`}>
            {/* 简约布局：主输入区 + 底部操作栏 */}
            <div className="flex-1 flex flex-col p-3 overflow-hidden min-h-0 gap-2">
                <textarea
                    data-node-type="novel-input"
                    data-node-id={node.id}
                    data-scrollable="true"
                    value={(node.settings?.content as string) || node.prompt || ''}
                    onChange={(e) => {
                        const newValue = e.target.value;
                        if (newValue.length <= 10000) {
                            updateNode(node.id, { 
                                settings: { ...(node.settings || {}), content: newValue },
                                prompt: newValue // 同时更新 prompt 字段
                            });
                        }
                    }}
                    placeholder={tUi("输入小说内容（最多10,000字）...")}
                    maxLength={10000}
                    className={`w-full h-full resize-none outline-none text-sm p-2 rounded border overflow-y-auto custom-scrollbar ${
                        isDark
                            ? 'bg-zinc-800/50 border-zinc-700/50 text-zinc-200 placeholder-zinc-500'
                            : 'bg-white/80 border-zinc-300/80 text-zinc-800 placeholder-zinc-400'
                    }`}
                    onMouseDown={(e) => e.stopPropagation()}
                />
                <div className="flex items-center justify-between gap-2 shrink-0">
                    <span className="text-[10px] text-zinc-500">
                        {((node.settings?.content as string) || '').length.toLocaleString()}/10,000
                    </span>
                    <button
                        className={`flex-1 px-3 py-2 rounded text-xs font-medium transition-colors ${
                            isDark
                                ? 'bg-blue-600 hover:bg-blue-500 text-white'
                                : 'bg-blue-500 hover:bg-blue-600 text-white'
                        }`}
                        onMouseDown={(e) => e.stopPropagation()}
                        type="button"
                        onClick={() => {
                            const content = node.settings?.content as string || node.prompt || '';
                            if (!content || content.trim().length === 0) {
                                alert(tUi("请先输入小说内容"));
                                return;
                            }
                            const worldX = node.x + node.width + 100;
                            const worldY = node.y + node.height / 2;
                            const extractNodeId = `node-${Date.now()}`;
                            const extractNode: CanvasNode = {
                                id: extractNodeId,
                                type: 'extract-characters-scenes',
                                x: worldX - 200,
                                y: worldY - 200,
                                width: 400,
                                height: 500,
                                settings: {
                                    model: apiConfigs.find(c => c.type === 'Chat')?.id || '',
                                    content: content
                                }
                            };
                            setNodes(prev => [...prev, extractNode]);
                            setConnections(prev => [...prev, {
                                id: `conn-${Date.now()}`,
                                from: node.id,
                                to: extractNodeId
                            }]);
                        }}
                >
                    {tUi("提取角色和场景")}</button>
                </div>
            </div>
        </div>
    );
};

export default NovelInputNode;

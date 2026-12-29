import { getCanvasIncomingConnections } from '../app/nodeServices/canvasConnectionIndex';
// 节点查询逻辑 Hook
// 提取所有节点关系查询和辅助函数

import { useCallback } from 'react';
import type { CanvasNode, Connection } from '../types';
import { isVideoUrl } from '../utils/image';
import { getGenImageVideoOutputUrlAndAssetId } from '../utils/genNodeOutputUrl';
import { resolveInputImageUrlForDownstream } from '../utils/globalOssMaterial';
import { resolveInputImageAssetIdForDownstream } from '../utils/editImageHistoryLocalCache';
import { resolveInputImageConnectedAttachment, LOCAL_ASSET_REF_PREFIX } from '../utils/connectedReferenceStripUtils';
import { isShotBreakdownVideoSourceNode } from '../utils/shotBreakdownVideoSource';
import { mergeGenerationConnections } from '../utils/generationConnectionsLive';

interface UseNodeQueriesProps {
    connections: Connection[];
    nodesMap: Map<string, CanvasNode>;
    dataVersion: number; // 【新增】全局数据版本，用于强制重新计算
}

export function useNodeQueries({
    connections,
    nodesMap,
    dataVersion, // 【新增】接收数据版本
}: UseNodeQueriesProps) {
    
    // 获取连接的视频源节点：优先返回真正有视频地址的源节点，避免空视频节点遮挡有效源
    const getConnectedVideoInputNode = useCallback((targetNodeId: string) => {
        const incoming = getCanvasIncomingConnections(connections, targetNodeId);
        let firstCandidate: CanvasNode | null = null;
        for (const conn of incoming) {
            if (conn.to !== targetNodeId) continue;
            const sourceNode = nodesMap.get(conn.from);
            if (!sourceNode) continue;
            if (!isShotBreakdownVideoSourceNode(sourceNode)) continue;
            if (!firstCandidate) firstCandidate = sourceNode;
            if (typeof sourceNode.content === 'string' && sourceNode.content.trim()) {
                return sourceNode;
            }
            const st = (sourceNode.settings || {}) as Record<string, unknown>;
            if (
                (typeof st._ossRemoteUrl === 'string' && st._ossRemoteUrl.trim()) ||
                (typeof st.ossRemoteUrl === 'string' && st.ossRemoteUrl.trim())
            ) {
                return sourceNode;
            }
        }
        return firstCandidate;
    }, [connections, nodesMap, dataVersion]);

    // 获取连接的视频拆解节点
    const getConnectedVideoAnalyzeNode = useCallback((targetNodeId: string) => {
        for (const conn of getCanvasIncomingConnections(connections, targetNodeId)) {
            if (conn.to === targetNodeId) {
                const sourceNode = nodesMap.get(conn.from);
                if (sourceNode?.type === 'video-analyze') {
                    return sourceNode;
                }
            }
        }
        return null;
    }, [connections, nodesMap, dataVersion]); // 【修复】添加 dataVersion 依赖

    // 按时间段分组关键帧
    const groupKeyframesByTime = useCallback((keyframes: Array<{ url: string; time: number }>, segmentDuration: number) => {
        if (!keyframes || keyframes.length === 0) return [];
        const sorted = [...keyframes].sort((a, b) => a.time - b.time);
        const groups: Array<Array<{ url: string; time: number }>> = [];
        let currentGroup: Array<{ url: string; time: number }> = [];
        let currentGroupStart = sorted[0].time;
        
        sorted.forEach((frame) => {
            if (frame.time - currentGroupStart >= segmentDuration && currentGroup.length > 0) {
                groups.push([...currentGroup]);
                currentGroup = [frame];
                currentGroupStart = frame.time;
            } else {
                currentGroup.push(frame);
            }
        });
        
        if (currentGroup.length > 0) {
            groups.push(currentGroup);
        }
        
        return groups;
    }, []);

    // 获取连接的输入图片
    const getConnectedInputImages = useCallback((nodeId: string): string[] => {
        // 并发拆窗后 React connections 可能还没跟上，并上 extras 才能读到克隆窗口入边
        const liveConnections = mergeGenerationConnections(connections);
        // 只获取default类型的连接，过滤掉oref/sref类型的连接
        const incomingConnections = getCanvasIncomingConnections(liveConnections, nodeId).filter(c => 
            (!c.inputType || c.inputType === 'default')
        );
        
        const images: string[] = [];
        // 同一上游节点多条连线只计入一次（缩略图/生成参考按源节点去重）
        const seenSourceIds = new Set<string>();
        
        incomingConnections.forEach(conn => {
            const sourceIds = conn.fromGroupNodeIds?.length ? conn.fromGroupNodeIds : [conn.from];
            sourceIds.forEach((sourceId) => {
                if (!sourceId || seenSourceIds.has(sourceId)) return;
                const sourceNode = nodesMap.get(sourceId);
                if (!sourceNode) return;
                
                // 过滤掉导演模式节点（camera-movement, professional-camera）
                if (sourceNode.type === 'camera-movement' || sourceNode.type === 'professional-camera') {
                    return; // 跳过导演模式节点，不作为图片引用
                }
                seenSourceIds.add(sourceId);
                
                // 预览节点特殊处理：优先使用selectedPreviewImage
                if (sourceNode.type === 'preview') {
                    if (sourceNode.selectedPreviewImage) {
                        images.push(sourceNode.selectedPreviewImage as string);
                    } else if (sourceNode.previewMjImages && (sourceNode.previewMjImages as string[]).length > 0) {
                        images.push((sourceNode.previewMjImages as string[])[0]);
                    } else if (sourceNode.content) {
                        images.push(sourceNode.content);
                    }
                } else if (sourceNode.type === 'canvas-node') {
                    // 【新增】画板节点：导出画板内容为图片
                    // 如果画板节点有 content（已导出的图片），直接使用
                    // 否则，需要异步导出（这里先返回空，实际导出在 API 发送时处理）
                    if (sourceNode.content) {
                        images.push(sourceNode.content);
                    } else if (sourceNode.settings?.canvasData) {
                        // 画板节点有数据但未导出，返回一个特殊标记
                        // 实际导出会在 API 发送时通过 processImageForAPI 处理
                        images.push(`canvas-node:${sourceNode.id}`);
                    }
                } else if (sourceNode.type === 'rh-app') {
                    // 【新增】RH 应用节点：优先使用 generatedImages，其次 content
                    const genImages = sourceNode.settings?.generatedImages as Array<{ fullUrl: string }> | undefined;
                    if (genImages && genImages.length > 0) {
                        genImages.forEach((img) => images.push(img.fullUrl));
                    } else if (sourceNode.content) {
                        images.push(sourceNode.content);
                    }
                } else if (sourceNode.type === 'gen-music' || sourceNode.type === 'gen-speech') {
                    const audioUrl = sourceNode.settings?.audioUrl as string | undefined;
                    if (audioUrl) images.push(audioUrl);
                    else if (sourceNode.content) images.push(sourceNode.content as string);
                } else if (sourceNode.type === 'inpaint-crop' || sourceNode.type === 'inpaint-stitch') {
                    // 【新增】裁剪局部重绘 / 无缝拼回：输出 content
                    if (sourceNode.content) images.push(sourceNode.content as string);
                } else if (sourceNode.type === 'input-image') {
                    const url = resolveInputImageUrlForDownstream(sourceNode);
                    if (url) images.push(url);
                } else if (sourceNode.type === 'gen-image' || sourceNode.type === 'gen-video') {
                    const out = getGenImageVideoOutputUrlAndAssetId(sourceNode);
                    if (out) images.push(out.url);
                } else if (sourceNode.type === 'text-node') {
                    // 文本节点作为上游时只提供文本，不把自身 content 当作素材图传给下游生成节点。
                    return;
                } else if (sourceNode.content) {
                    images.push(sourceNode.content);
                }
            });
        });
        
        return images;
    }, [connections, nodesMap, dataVersion]); // 【修复】添加 dataVersion 依赖

    // 获取连接的输入项（含类型、assetId 供本地保存优先取原图）
    const getConnectedInputItems = useCallback((nodeId: string): Array<{ url: string; type: 'image' | 'video' | 'audio'; assetId?: string }> => {
        const liveConnections = mergeGenerationConnections(connections);
        const incomingConnections = getCanvasIncomingConnections(liveConnections, nodeId).filter(c =>
            (!c.inputType || c.inputType === 'default')
        );
        const items: Array<{ url: string; type: 'image' | 'video' | 'audio'; assetId?: string }> = [];
        // 同一上游节点多条连线只计入一次（缩略图/生成参考按源节点去重）
        const seenSourceIds = new Set<string>();
        // 【修复】判断是否为视频URL - 移除 blob: 的自动判定，因为裁切后的图片也可能是 blob URL
        const isVideoUrl = (url: string) => {
            if (!url) return false;
            // data URL 通过 MIME 类型判断
            if (url.startsWith('data:video/')) return true;
            if (url.startsWith('data:image/') || url.startsWith('data:audio/')) return false;
            const lower = url.toLowerCase();
            return lower.includes('.mp4') || lower.includes('.webm') || lower.includes('.mov') ||
                lower.includes('/v1/videos/');
        };
        // 【新增】判断是否为音频URL
        const isAudioUrl = (url: string) => {
            if (!url) return false;
            if (url.startsWith('data:audio/')) return true;
            if (url.startsWith('data:video/') || url.startsWith('data:image/')) return false;
            const lower = url.toLowerCase();
            return lower.includes('.mp3') || lower.includes('.wav') || lower.includes('.ogg') ||
                lower.includes('.m4a') || lower.includes('.aac');
        };
        incomingConnections.forEach(conn => {
            const sourceIds = conn.fromGroupNodeIds?.length ? conn.fromGroupNodeIds : [conn.from];
            sourceIds.forEach((sourceId) => {
                if (!sourceId || seenSourceIds.has(sourceId)) return;
                const sourceNode = nodesMap.get(sourceId);
                if (!sourceNode) return;
                if (sourceNode.type === 'camera-movement' || sourceNode.type === 'professional-camera') return;
                seenSourceIds.add(sourceId);
                if (sourceNode.type === 'preview') {
                    let url: string | undefined;
                    let assetId: string | undefined;
                    if (sourceNode.selectedPreviewImage) {
                        url = sourceNode.selectedPreviewImage as string;
                        assetId = (sourceNode as any)._selectedImageAssetId;
                    } else if ((sourceNode.previewMjImages as string[])?.[0]) {
                        url = (sourceNode.previewMjImages as string[])[0];
                        assetId = ((sourceNode as any)._previewMjAssetIds as (string | undefined)[])?.[0];
                    } else if (sourceNode.content) {
                        url = sourceNode.content;
                        assetId = (sourceNode as any)._contentAssetId;
                    }
                    if (url) items.push({ url, type: sourceNode.previewType === 'video' ? 'video' : 'image', assetId });
                } else if (sourceNode.type === 'canvas-node') {
                    const url = sourceNode.content ? (sourceNode.content as string) : (sourceNode.settings?.canvasData ? `canvas-node:${sourceNode.id}` : undefined);
                    const assetId = (sourceNode.settings as any)?._assetId;
                    if (url) items.push({ url, type: 'image', assetId });
                } else if (sourceNode.type === 'rh-app') {
                    const genImages = sourceNode.settings?.generatedImages as Array<{ fullUrl: string; assetId?: string }> | undefined;
                    if (genImages?.length) {
                        genImages.forEach((img) => items.push({ url: img.fullUrl, type: 'image', assetId: img.assetId }));
                    } else if (sourceNode.content) {
                        items.push({ url: sourceNode.content as string, type: 'image', assetId: (sourceNode.settings as any)?._assetId });
                    }
                } else if (sourceNode.type === 'gen-music' || sourceNode.type === 'gen-speech') {
                    const audioUrl =
                        (sourceNode.settings?.audioUrl as string | undefined) ||
                        (typeof sourceNode.content === 'string' ? sourceNode.content.trim() : '');
                    const assetId = (sourceNode.settings as any)?._audioAssetId;
                    if (audioUrl) items.push({ url: audioUrl, type: 'audio', assetId });
                } else if (sourceNode.type === 'video-input') {
                    const assetId = (sourceNode.settings as { _assetId?: string })?._assetId;
                    const content = typeof sourceNode.content === 'string' ? sourceNode.content.trim() : '';
                    const url =
                        content ||
                        (assetId ? `${LOCAL_ASSET_REF_PREFIX}${assetId}` : '');
                    if (url) items.push({ url, type: 'video', assetId });
                } else if (sourceNode.type === 'gen-image' || sourceNode.type === 'gen-video') {
                    const out = getGenImageVideoOutputUrlAndAssetId(sourceNode);
                    if (out) {
                        const url = out.url;
                        const assetId = out.assetId || (sourceNode.settings as any)?._assetId;
                        let type: 'image' | 'video' | 'audio' =
                            sourceNode.type === 'gen-video' ? 'video' : 'image';
                        if (isVideoUrl(url)) type = 'video';
                        else if (isAudioUrl(url)) type = 'audio';
                        else if (sourceNode.type === 'gen-image') type = 'image';
                        else if (sourceNode.settings?.mediaType === 'audio') type = 'audio';
                        items.push({ url, type, assetId });
                    }
                } else if (sourceNode.type === 'input-image') {
                    const attachment = resolveInputImageConnectedAttachment(sourceNode);
                    if (attachment) {
                        const assetId = resolveInputImageAssetIdForDownstream(sourceNode);
                        items.push({ url: attachment.url, type: attachment.type, assetId });
                    }
                } else if (sourceNode.type === 'text-node') {
                    // 文本节点的图片/视频引用只用于本节点多模态分析，不向下游透传为素材。
                    return;
                } else if (sourceNode.content) {
                    const url = sourceNode.content as string;
                    const st = sourceNode.settings as { _assetId?: string; _contentAssetId?: string } | undefined;
                    const assetId = st?._assetId || st?._contentAssetId;
                    const mediaType = sourceNode.settings?.mediaType as 'image' | 'video' | 'audio' | undefined;
                    let type: 'image' | 'video' | 'audio' = 'image';
                    if (mediaType) {
                        type = mediaType;
                    } else {
                        if (isVideoUrl(url)) type = 'video';
                        else if (isAudioUrl(url)) type = 'audio';
                    }
                    items.push({ url, type, assetId });
                }
            });
        });
        return items;
    }, [connections, nodesMap, dataVersion]);

    // 检查连接的源节点是否有多图需要选择（用于本地保存节点判断是否自动保存）
    const hasMultiImageSource = useCallback((nodeId: string): boolean => {
        const incomingConnections = getCanvasIncomingConnections(connections, nodeId).filter(c => 
            (!c.inputType || c.inputType === 'default')
        );
        for (const conn of incomingConnections) {
            const sourceNode = nodesMap.get(conn.from);
            if (sourceNode?.type === 'preview') {
                const mjImages = sourceNode.previewMjImages as string[] | undefined;
                // 如果有多张图片且用户还没有选择，返回true
                if (mjImages && mjImages.length > 1 && !sourceNode.selectedPreviewImage) {
                    return true;
                }
            }
        }
        return false;
    }, [connections, nodesMap, dataVersion]); // 【修复】添加 dataVersion 依赖

    // 获取连接到特定输入点的文本内容（用于 RH 应用各文本框独立连接）
    const getConnectedTextForInput = useCallback((targetNodeId: string, inputType: string): string | null => {
        const conn = getCanvasIncomingConnections(connections, targetNodeId).find(c => (c.inputType || 'default') === inputType);
        if (!conn) return null;
        const sourceNode = nodesMap.get(conn.from);
        if (!sourceNode) return null;
        if (sourceNode.type === 'text-node' || sourceNode.type === 'custom-agent' || sourceNode.type === 'novel-input') {
            const text =
                (sourceNode.settings?.text as string) ||
                sourceNode.prompt ||
                (sourceNode.content as string) ||
                (sourceNode.settings?.outputContent as string) ||
                (sourceNode.settings?.novelContent as string) ||
                '';
            return text.trim() || null;
        }
        return null;
    }, [connections, nodesMap, dataVersion]);

    // 获取连接到特定输入点的图片URL（用于MJ的oref/sref）
    const getConnectedImageForInput = useCallback((targetNodeId: string, inputType: string): string | null => {
        const conn = getCanvasIncomingConnections(connections, targetNodeId).find(c => (c.inputType || 'default') === inputType);
        if (!conn) return null;
        const sourceNode = nodesMap.get(conn.from);
        if (!sourceNode) return null;
        
        // 预览节点特殊处理：优先使用selectedPreviewImage
        if (sourceNode.type === 'preview') {
            if (sourceNode.selectedPreviewImage) {
                return sourceNode.selectedPreviewImage as string;
            } else if (sourceNode.previewMjImages && (sourceNode.previewMjImages as string[]).length > 0) {
                return (sourceNode.previewMjImages as string[])[0];
            }
        }
        if (sourceNode.type === 'gen-image' || sourceNode.type === 'gen-video') {
            const out = getGenImageVideoOutputUrlAndAssetId(sourceNode);
            if (out) return out.url;
        }
        if (sourceNode.type === 'input-image') {
            const url = resolveInputImageUrlForDownstream(sourceNode);
            return url || null;
        }
        return sourceNode.content || null;
    }, [connections, nodesMap, dataVersion]); // 【修复】添加 dataVersion 依赖

    // 获取连接的导演模式节点（camera-movement, professional-camera）
    const getConnectedDirectorNodes = useCallback((nodeId: string): CanvasNode[] => {
        const incomingConnections = getCanvasIncomingConnections(connections, nodeId).filter(c => 
            (!c.inputType || c.inputType === 'default')
        );
        const directorNodes: CanvasNode[] = [];
        const seenSourceIds = new Set<string>();
        
        incomingConnections.forEach(conn => {
            const fromId = conn.from;
            if (!fromId || seenSourceIds.has(fromId)) return;
            const sourceNode = nodesMap.get(fromId);
            if (sourceNode && (sourceNode.type === 'camera-movement' || sourceNode.type === 'professional-camera')) {
                seenSourceIds.add(fromId);
                directorNodes.push(sourceNode);
            }
        });
        
        return directorNodes;
    }, [connections, nodesMap, dataVersion]); // 【修复】添加 dataVersion 依赖

    // 获取直接连接的上游文字节点（仅直接关联，不包括间接关联）
    const getConnectedTextNodes = useCallback((nodeId: string): CanvasNode[] => {
        // 只获取直接连接的默认类型连接
        const incomingConnections = getCanvasIncomingConnections(connections, nodeId).filter(c => 
            (!c.inputType || c.inputType === 'default')
        );
        const textNodes: CanvasNode[] = [];
        const seenSourceIds = new Set<string>();
        
        incomingConnections.forEach(conn => {
            const fromId = conn.from;
            if (!fromId || seenSourceIds.has(fromId)) return;
            const sourceNode = nodesMap.get(fromId);
            // 只返回直接连接的文字节点
            if (sourceNode && sourceNode.type === 'text-node') {
                seenSourceIds.add(fromId);
                textNodes.push(sourceNode);
            }
        });
        
        return textNodes;
    }, [connections, nodesMap, dataVersion]); // 【修复】添加 dataVersion 依赖

    // 获取直接连接的上游 Agent 节点
    const getConnectedAgentNodes = useCallback((nodeId: string): CanvasNode[] => {
        const incomingConnections = getCanvasIncomingConnections(connections, nodeId).filter(c => 
            (!c.inputType || c.inputType === 'default')
        );
        const agentNodes: CanvasNode[] = [];
        const seenSourceIds = new Set<string>();
        
        incomingConnections.forEach(conn => {
            const fromId = conn.from;
            if (!fromId || seenSourceIds.has(fromId)) return;
            const sourceNode = nodesMap.get(fromId);
            if (sourceNode && sourceNode.type === 'custom-agent') {
                seenSourceIds.add(fromId);
                agentNodes.push(sourceNode);
            }
        });
        
        return agentNodes;
    }, [connections, nodesMap, dataVersion]); // 【修复】添加 dataVersion 依赖

    return {
        getConnectedVideoInputNode,
        getConnectedVideoAnalyzeNode,
        groupKeyframesByTime,
        getConnectedInputImages,
        getConnectedInputItems,
        hasMultiImageSource,
        getConnectedImageForInput,
        getConnectedTextForInput,
        getConnectedDirectorNodes,
        getConnectedTextNodes,
        getConnectedAgentNodes,
    };
}

// Ctrl+V 粘贴图片/视频功能 Hook
// 提取粘贴事件处理逻辑

import { useEffect } from 'react';
import { canCanvasReceiveMediaEvent } from '../utils/canvasImportScope';
import type { CanvasNode } from '../types';
import { assetStore } from '../utils/assetStore';
import { mergeInputImageLocalCacheAssetSettings } from '../utils/editImageHistoryLocalCache';
import { decideCanvasPasteTarget, isPastedAudioFile } from '../app/canvasNodes/canvasPastePolicy';

/** 剪贴板/粘贴文件写入资源缓存 local/，并写入节点 _assetId 供自动保存与恢复 */
function persistPastedFileToLocalCache(
    targetNodeId: string,
    file: File,
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>
): void {
    const assetId = `local_clip_${targetNodeId}_${Date.now()}`;
    void (async () => {
        try {
            await assetStore.init();
            const fallbackName = file.type.startsWith('video/')
                ? 'pasted-video.mp4'
                : file.type.startsWith('audio/')
                  ? 'pasted-audio.mp3'
                  : 'pasted.png';
            const name = file.name || fallbackName;
            const ok = await assetStore.saveBlobAsset(
                assetId,
                file,
                `file://clipboard-paste/${encodeURIComponent(name)}`,
                'local',
            );
            if (!ok) return;
            setNodes((prev) =>
                prev.map((n) =>
                    n.id === targetNodeId
                        ? {
                              ...n,
                              _contentAssetId: assetId,
                              settings: mergeInputImageLocalCacheAssetSettings(n.settings, assetId),
                          }
                        : n
                )
            );
        } catch (e) {
            console.warn('[usePasteHandler] local cache for paste failed:', e);
        }
    })();
}

interface UsePasteHandlerProps {
    selectedNodeIdRef: React.MutableRefObject<string | null>;
    nodesRef: React.MutableRefObject<CanvasNode[]>;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    /** 画布级粘贴：当剪贴板包含文件/图片时，用它来创建新节点（通常复用 handleFileDrop） */
    onFilesPasted?: (files: File[]) => void | Promise<void>;
}

export function usePasteHandler({
    selectedNodeIdRef,
    nodesRef,
    setNodes,
    onFilesPasted,
}: UsePasteHandlerProps) {
    
    useEffect(() => {
        let isProcessing = false; // 防抖标志，防止重复处理
        
        const handlePaste = async (e: ClipboardEvent) => {
            if (!canCanvasReceiveMediaEvent(e)) return;
            const target = e.target as HTMLElement;
            const isTextInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
            
            // 文本输入框使用浏览器默认行为
            if (isTextInput) return;
            
            // 防抖：如果正在处理，直接返回
            if (isProcessing) return;

            const clipboard = e.clipboardData;
            const hasFiles = (clipboard?.files?.length || 0) > 0;
            const filesFromItems = Array.from(clipboard?.items || [])
                .filter((it) => it.kind === 'file')
                .map((it) => it.getAsFile())
                .filter((f): f is File => !!f);
            const files = hasFiles ? Array.from(clipboard?.files || []) : filesFromItems;
            
            const currentSelectedId = selectedNodeIdRef.current;
            const targetNode = currentSelectedId
                ? nodesRef.current.find(n => n.id === currentSelectedId) ?? null
                : null;
            const items = Array.from(e.clipboardData?.items || []);
            const imageItem = items.find(item => item.type.startsWith('image/'));
            const videoItem = items.find(item => item.type.startsWith('video/'));
            const audioItem = items.find(item => item.type.startsWith('audio/'));
            const mediaNodeType =
                targetNode && (targetNode.type === 'input-image' || targetNode.type === 'video-input')
                    ? targetNode.type
                    : null;
            const pasteTarget = decideCanvasPasteTarget({
                isTextInput: false,
                isProcessing: false,
                selectedNodeType: mediaNodeType,
                hasImageItem: Boolean(imageItem),
                hasVideoItem: Boolean(videoItem),
                hasAudioItem: Boolean(audioItem),
                singleAudioFile: files.length === 1 && isPastedAudioFile(files[0]),
                hasCanvasFiles: files.length > 0 && Boolean(onFilesPasted),
            });
            if (pasteTarget === 'ignore' || pasteTarget === 'none') return;

            if (pasteTarget === 'into-media-image' && targetNode && imageItem) {
                    e.preventDefault();
                    isProcessing = true;
                    
                    const targetNodeId = targetNode.id;
                    const targetNodeType = targetNode.type;
                    
                    const file = imageItem.getAsFile();
                    if (file) {
                        // 【内存优化】使用Blob URL代替DataURL
                        const blobUrl = URL.createObjectURL(file);
                        
                        setNodes(prev => {
                            const currentTargetNode = nodesRef.current.find(n => n.id === targetNodeId);
                            if (!currentTargetNode) return prev;
                            
                            // 清理旧的Blob URL
                            if (currentTargetNode.content && typeof currentTargetNode.content === 'string' && currentTargetNode.content.startsWith('blob:')) {
                                URL.revokeObjectURL(currentTargetNode.content);
                            }
                            
                            // input-image 节点：直接更新 content
                            if (targetNodeType === 'input-image') {
                                return prev.map(n => 
                                    n.id === targetNodeId && n.type === 'input-image'
                                        ? { 
                                            ...n, 
                                            content: blobUrl, 
                                            _tick: Date.now(),
                                            settings: {
                                                ...(n.settings || {}),
                                                _blobUrl: blobUrl,
                                                _originalFile: file
                                            }
                                        } 
                                        : n
                                );
                            }
                            
                            // video-input 节点：也可以接受图片（作为封面或参考）
                            if (targetNodeType === 'video-input') {
                                return prev.map(n => 
                                    n.id === targetNodeId && n.type === 'video-input'
                                        ? { 
                                            ...n, 
                                            content: blobUrl, 
                                            _tick: Date.now(),
                                            settings: {
                                                ...(n.settings || {}),
                                                _blobUrl: blobUrl,
                                                _originalFile: file
                                            }
                                        } 
                                        : n
                                );
                            }
                            
                            return prev;
                        });

                        persistPastedFileToLocalCache(targetNodeId, file, setNodes);
                        
                        // 立即重置处理标志，无需延迟
                        isProcessing = false;
                    } else {
                        isProcessing = false;
                    }
                    return;
                }

            if (pasteTarget === 'into-media-video' && targetNode && videoItem) {
                    e.preventDefault();
                    isProcessing = true;
                    
                    const targetNodeId = targetNode.id;
                    const targetNodeType = targetNode.type;
                    
                    const file = videoItem.getAsFile();
                    if (file) {
                        // 【内存优化】使用Blob URL代替DataURL
                        const blobUrl = URL.createObjectURL(file);
                        
                        setNodes(prev => {
                            const currentTargetNode = nodesRef.current.find(n => n.id === targetNodeId);
                            if (!currentTargetNode) return prev;
                            
                            // 清理旧的Blob URL
                            if (currentTargetNode.content && typeof currentTargetNode.content === 'string' && currentTargetNode.content.startsWith('blob:')) {
                                URL.revokeObjectURL(currentTargetNode.content);
                            }
                            
                            // video-input 节点：更新视频内容
                            if (targetNodeType === 'video-input') {
                                return prev.map(n => 
                                    n.id === targetNodeId && n.type === 'video-input'
                                        ? { 
                                            ...n, 
                                            content: blobUrl, 
                                            videoFileName: file.name || 'pasted-video.mp4',
                                            _tick: Date.now(),
                                            settings: {
                                                ...(n.settings || {}),
                                                _blobUrl: blobUrl,
                                                _originalFile: file
                                            }
                                        } 
                                        : n
                                );
                            }
                            
                            // input-image 节点：也可以接受视频
                            if (targetNodeType === 'input-image') {
                                return prev.map(n => 
                                    n.id === targetNodeId && n.type === 'input-image'
                                        ? { 
                                            ...n, 
                                            content: blobUrl, 
                                            settings: { 
                                                ...(n.settings || {}), 
                                                mediaType: 'video',
                                                videoFileName: file.name || 'pasted-video.mp4',
                                                _blobUrl: blobUrl,
                                                _originalFile: file
                                            },
                                            _tick: Date.now() 
                                        } 
                                        : n
                                );
                            }
                            
                            return prev;
                        });

                        persistPastedFileToLocalCache(targetNodeId, file, setNodes);
                        
                        // 立即重置处理标志，无需延迟
                        isProcessing = false;
                    } else {
                        isProcessing = false;
                    }
                    return;
            }

            if (pasteTarget === 'into-media-audio' && targetNode && audioItem) {
                    e.preventDefault();
                    isProcessing = true;

                    const targetNodeId = targetNode.id;

                    const file = audioItem.getAsFile();
                    if (file) {
                        const blobUrl = URL.createObjectURL(file);

                        setNodes(prev => {
                            const currentTargetNode = nodesRef.current.find(n => n.id === targetNodeId);
                            if (!currentTargetNode) return prev;

                            if (currentTargetNode.content && typeof currentTargetNode.content === 'string' && currentTargetNode.content.startsWith('blob:')) {
                                URL.revokeObjectURL(currentTargetNode.content);
                            }

                            return prev.map(n =>
                                n.id === targetNodeId && n.type === 'input-image'
                                    ? {
                                          ...n,
                                          content: blobUrl,
                                          prompt: file.name || 'pasted-audio',
                                          nodeName: file.name ? file.name.replace(/\.[^/.]+$/, '') : n.nodeName,
                                          _tick: Date.now(),
                                          settings: {
                                              ...(n.settings || {}),
                                              mediaType: 'audio',
                                              musicTitle: file.name ? file.name.replace(/\.[^/.]+$/, '') : (n.settings?.musicTitle as string | undefined),
                                              _blobUrl: blobUrl,
                                              _originalFile: file,
                                          },
                                      }
                                    : n
                            );
                        });

                        persistPastedFileToLocalCache(targetNodeId, file, setNodes);
                        isProcessing = false;
                    } else {
                        isProcessing = false;
                    }
                    return;
            }

            if (pasteTarget === 'into-media-audio-file' && targetNode && files.length === 1) {
                    const f = files[0];
                    const looksAudio =
                        f.type.startsWith('audio/') ||
                        /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(f.name);
                    if (looksAudio) {
                        e.preventDefault();
                        isProcessing = true;
                        const targetNodeId = targetNode.id;
                        const blobUrl = URL.createObjectURL(f);

                        setNodes((prev) => {
                            const currentTargetNode = nodesRef.current.find((n) => n.id === targetNodeId);
                            if (!currentTargetNode) return prev;

                            if (
                                currentTargetNode.content &&
                                typeof currentTargetNode.content === 'string' &&
                                currentTargetNode.content.startsWith('blob:')
                            ) {
                                URL.revokeObjectURL(currentTargetNode.content);
                            }

                            return prev.map((n) =>
                                n.id === targetNodeId && n.type === 'input-image'
                                    ? {
                                          ...n,
                                          content: blobUrl,
                                          prompt: f.name || 'pasted-audio',
                                          nodeName: f.name ? f.name.replace(/\.[^/.]+$/, '') : n.nodeName,
                                          _tick: Date.now(),
                                          settings: {
                                              ...(n.settings || {}),
                                              mediaType: 'audio',
                                              musicTitle: f.name
                                                  ? f.name.replace(/\.[^/.]+$/, '')
                                                  : (n.settings?.musicTitle as string | undefined),
                                              _blobUrl: blobUrl,
                                              _originalFile: f,
                                          },
                                      }
                                    : n
                            );
                        });

                        persistPastedFileToLocalCache(targetNodeId, f, setNodes);
                        isProcessing = false;
                    }
                    return;
            }

            if (pasteTarget === 'canvas-files' && onFilesPasted) {
                e.preventDefault();
                isProcessing = true;
                try {
                    await onFilesPasted(files);
                } finally {
                    isProcessing = false;
                }
            }
        };
        
        window.addEventListener('paste', handlePaste);
        return () => window.removeEventListener('paste', handlePaste);
    }, [selectedNodeIdRef, nodesRef, setNodes, onFilesPasted]);
}

// @ts-nocheck NodeSettings [key:string]:unknown 导致条件渲染被误判为 unknown
import React, { useEffect, useRef, useCallback, useState, useMemo } from 'react';
import { Save, Video, Play, Image as ImageIcon, Music } from 'lucide-react';
import type { CanvasNode } from '../../types';

import { localCacheManager } from '../../hooks/useCacheDirectory';
import { assetStore } from '../../utils/assetStore';
import { invoke } from '@tauri-apps/api/core';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const BUILTIN_LOCAL_SERVER_URL = 'http://127.0.0.1:9528';

// 检测是否在Tauri环境中
const isTauriEnv = () => {
    try {
        // 检查多个Tauri特征
        return (
            typeof window !== 'undefined' && 
            (
                '__TAURI_INTERNALS__' in window ||
                '__TAURI__' in window ||
                window.location.protocol === 'tauri:'
            )
        );
    } catch {
        return false;
    }
};

// localStorage key for folder history (与HTML版本保持一致)
const FOLDER_HISTORY_KEY = 'qiaodoumayi_saved_folder_history';
const MAX_FOLDER_HISTORY = 10;

// 获取文件夹历史
const getFolderHistory = (): string[] => {
    try {
        const history = localStorage.getItem(FOLDER_HISTORY_KEY);
        return history ? JSON.parse(history) : [];
    } catch {
        return [];
    }
};

// 保存文件夹到历史
const saveFolderToHistory = (folder: string) => {
    if (!folder.trim()) return;
    try {
        let history = getFolderHistory();
        // 移除已存在的相同路径
        history = history.filter(f => f !== folder);
        // 添加到开头
        history.unshift(folder);
        // 限制数量
        if (history.length > MAX_FOLDER_HISTORY) {
            history = history.slice(0, MAX_FOLDER_HISTORY);
        }
        localStorage.setItem(FOLDER_HISTORY_KEY, JSON.stringify(history));
    } catch (e) {
        console.error('保存文件夹历史失败:', e);
    }
};

// 从历史中删除文件夹
const removeFolderFromHistory = (folder: string) => {
    try {
        let history = getFolderHistory();
        history = history.filter(f => f !== folder);
        localStorage.setItem(FOLDER_HISTORY_KEY, JSON.stringify(history));
    } catch (e) {
        console.error('删除文件夹历史失败:', e);
    }
};

type InputItemType = 'image' | 'video' | 'audio';

interface LocalSaveNodeInlineProps {
    node: CanvasNode;
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    getConnectedInputImages: (nodeId: string) => string[];
    getConnectedInputItems?: (nodeId: string) => Array<{ url: string; type: InputItemType; assetId?: string }>;
    hasMultiImageSource: (nodeId: string) => boolean;
}

export const LocalSaveNodeInline: React.FC<LocalSaveNodeInlineProps> = ({
    node,
    isDark,
    updateNode,
    getConnectedInputImages,
    getConnectedInputItems,
    hasMultiImageSource
}) => {
    useUiLanguage();
    // 获取连接的项（含类型），供正确显示图标并保存为对应格式
    const saveConnectedItems = useMemo(() => {
        if (getConnectedInputItems) return getConnectedInputItems(node.id);
        const urls = getConnectedInputImages(node.id);
        return urls.map(url => {
            let type: InputItemType = 'image';
            if (!url) return { url, type };
            const lower = url.toLowerCase();
            // 【修复】data URL 需要通过 MIME 类型判断，不能简单将 blob: 视为视频
            // data URL 格式：data:image/png;base64,... 或 data:video/mp4;base64,...
            if (url.startsWith('data:')) {
                if (url.startsWith('data:video/')) type = 'video';
                else if (url.startsWith('data:audio/')) type = 'audio';
                // data:image/* 保持默认的 'image' 类型
            } else if (lower.includes('.mp4') || lower.includes('.webm') || lower.includes('.mov') || lower.includes('/v1/videos/')) {
                type = 'video';
            } else if (lower.includes('.mp3') || lower.includes('.wav') || lower.includes('.m4a') || lower.includes('.aac') || lower.includes('.ogg') || lower.includes('.flac') || lower.includes('audio/') || lower.includes('/v1/audio/')) {
                type = 'audio';
            }
            // 注意：blob: URL 不再自动判定为视频，因为裁切后的图片也可能是 blob URL
            return { url, type };
        });
    }, [getConnectedInputItems, getConnectedInputImages, node.id]);

    const saveConnectedImages = useMemo(() => saveConnectedItems.map(i => i.url), [saveConnectedItems]);
    
    // 检查源节点是否有多图需要选择
    const needsManualSelection = hasMultiImageSource(node.id);
    
    // 用于追踪上次保存的图片URL，避免重复保存
    const lastSavedUrlsRef = useRef<string[]>([]);
    // 用于追踪autoSave是否刚被开启（用于首次开启时立即保存）
    const prevAutoSaveRef = useRef<boolean>(!!node.settings?.autoSave);
    
    // 文件夹历史状态
    const [folderHistory, setFolderHistory] = useState<string[]>(getFolderHistory());
    
    // 视频缩略图缓存
    const videoThumbnailsRef = useRef<Map<string, string>>(new Map());
    const [videoThumbnails, setVideoThumbnails] = useState<Map<string, string>>(new Map());
    
    // 判断是否是视频URL
    // 【修复】移除 blob: 的自动判定，因为裁切后的图片也可能是 blob URL
    const isVideoUrl = (url: string) => {
        if (!url) return false;
        // data URL 通过 MIME 类型判断
        if (url.startsWith('data:video/')) return true;
        if (url.startsWith('data:image/') || url.startsWith('data:audio/')) return false;
        const lower = url.toLowerCase();
        return lower.includes('.mp4') || lower.includes('.webm') || lower.includes('.mov') ||
               lower.includes('/v1/videos/');
    };

    // 判断是否是音频/音乐URL（AI 音乐节点等）
    const isAudioUrl = (url: string) => {
        if (!url) return false;
        const lower = url.toLowerCase();
        return lower.includes('.mp3') || lower.includes('.wav') || lower.includes('.m4a') ||
               lower.includes('.aac') || lower.includes('.ogg') || lower.includes('.flac') ||
               lower.includes('audio/') || lower.includes('/v1/audio/');
    };

    // 图片加载失败时显示占位，避免裂开
    const [failedImageUrls, setFailedImageUrls] = useState<Set<string>>(new Set());
    
    // 视频缩略图占位符（用于无法生成缩略图的视频）
    const VIDEO_PLACEHOLDER = 'VIDEO_PLACEHOLDER';
    
    // 生成视频缩略图（与图片输入节点一致：首帧 0.1s 截取，避免裂开/黑屏）
    const generateVideoThumbnail = useCallback((videoUrl: string) => {
        if (videoThumbnailsRef.current.has(videoUrl)) return;
        videoThumbnailsRef.current.set(videoUrl, VIDEO_PLACEHOLDER);

        const video = document.createElement('video');
        video.crossOrigin = 'anonymous';
        video.muted = true;
        video.preload = 'metadata';

        video.onloadedmetadata = () => {
            video.currentTime = 0.1; // 首帧显示，与图片输入节点一致
        };

        video.onseeked = () => {
            try {
                const canvas = document.createElement('canvas');
                canvas.width = 64;
                canvas.height = 64;
                const ctx = canvas.getContext('2d');
                if (ctx && video.videoWidth && video.videoHeight) {
                    const size = Math.min(video.videoWidth, video.videoHeight);
                    const sx = (video.videoWidth - size) / 2;
                    const sy = (video.videoHeight - size) / 2;
                    ctx.drawImage(video, sx, sy, size, size, 0, 0, 64, 64);
                    const thumbnail = canvas.toDataURL('image/jpeg', 0.7);
                    videoThumbnailsRef.current.set(videoUrl, thumbnail);
                    setVideoThumbnails(new Map(videoThumbnailsRef.current));
                }
            } catch {
                // 失败时保持占位符
            }
        };

        video.onerror = () => {};
        video.src = videoUrl;
    }, []);
    
    // 为所有视频生成缩略图
    useEffect(() => {
        saveConnectedImages.forEach(url => {
            if (isVideoUrl(url) && !videoThumbnailsRef.current.has(url)) {
                generateVideoThumbnail(url);
            }
        });
    }, [saveConnectedImages, generateVideoThumbnail]);

    // 连接列表变化时清理已不在列表中的失败记录
    useEffect(() => {
        const urlSet = new Set(saveConnectedImages);
        setFailedImageUrls(prev => {
            const next = new Set(prev);
            next.forEach(u => { if (!urlSet.has(u)) next.delete(u); });
            return next.size === prev.size ? prev : next;
        });
    }, [saveConnectedImages]);
    
    const isTauri = isTauriEnv();
    const serverUrl = (node.settings?.serverUrl as string) || BUILTIN_LOCAL_SERVER_URL;

    const fetchServerStatus = useCallback(async (url: string) => {
        const parsePingData = async (data: Record<string, unknown>) => {
            let convertPngToJpg = node.settings?.convertPngToJpg ?? true;
            try {
                const configResponse = await fetch(`${url}/config`, { method: 'GET' });
                if (configResponse.ok) {
                    const configData = await configResponse.json();
                    convertPngToJpg = configData.convert_png_to_jpg === true;
                }
            } catch {
                if (typeof data.convert_png_to_jpg === 'boolean') {
                    convertPngToJpg = data.convert_png_to_jpg;
                }
            }
            return {
                savePath: String(data.save_path || ''),
                convertPngToJpg,
                builtin: data.receiver === 'tauri-builtin',
            };
        };

        if (isTauri) {
            try {
                await invoke('ensure_builtin_local_receiver');
                const data = await invoke<Record<string, unknown>>('ping_local_server', { port: 9528 });
                if (data?.status === 'running') {
                    return parsePingData(data);
                }
            } catch {
                // 回退 fetch
            }
        }

        const response = await fetch(`${url}/ping`, { method: 'GET' });
        if (!response.ok) return null;
        const data = await response.json();
        return parsePingData(data);
    }, [isTauri, node.settings?.convertPngToJpg]);

    const applyConnectedStatus = useCallback((status: { savePath: string; convertPngToJpg: boolean }) => {
        updateNode(node.id, {
            settings: {
                ...node.settings,
                serverStatus: 'connected',
                serverUrl: BUILTIN_LOCAL_SERVER_URL,
                savePath: status.savePath,
                convertPngToJpg: status.convertPngToJpg,
            },
        });
    }, [node.id, node.settings, updateNode]);

    // 组件挂载时检测内置本地接收器（Tauri 下自动重试，无需手动启动）
    useEffect(() => {
        if (node.settings?.serverStatus === 'connected') return;

        updateNode(node.id, { settings: { ...node.settings, serverStatus: 'checking' } });

        let cancelled = false;
        let attempt = 0;
        const maxAttempts = isTauri ? 30 : 3;

        const tryConnect = async () => {
            if (cancelled) return;
            try {
                const status = await fetchServerStatus(serverUrl);
                if (status && !cancelled) {
                    applyConnectedStatus(status);
                    return;
                }
            } catch {
                // 内置服务可能尚未就绪，Tauri 下继续重试
            }
            attempt += 1;
            if (!cancelled && attempt < maxAttempts) {
                setTimeout(tryConnect, isTauri ? 400 : 1200);
            } else if (!cancelled) {
                updateNode(node.id, { settings: { ...node.settings, serverStatus: 'error' } });
            }
        };

        tryConnect();

        return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    
    // 选择历史文件夹
    const selectFolder = (folder: string) => {
        updateNode(node.id, { settings: { ...node.settings, subfolder: folder } });
    };
    
    // 删除历史文件夹
    const deleteHistoryFolder = (folder: string, e: React.MouseEvent) => {
        e.stopPropagation();
        removeFolderFromHistory(folder);
        setFolderHistory(getFolderHistory());
    };

    // 测试服务器连接（浏览器版备用）
    const handleTestConnection = async () => {
        updateNode(node.id, { settings: { ...node.settings, serverStatus: 'checking' } });
        try {
            const status = await fetchServerStatus(serverUrl);
            if (status) {
                applyConnectedStatus(status);
            } else {
                updateNode(node.id, { settings: { ...node.settings, serverStatus: 'error' } });
            }
        } catch {
            updateNode(node.id, { settings: { ...node.settings, serverStatus: 'error' } });
        }
    };

    // 保存文件到本地 (silent参数用于自动保存时不显示弹窗)
    const handleSave = useCallback(async (silent = false) => {
        if (node.settings?.serverStatus !== 'connected') {
            if (!silent) {
                alert(isTauri ? tUi("本地保存服务尚未就绪，请稍候再试。") : tUi("请先连接本地服务器！\n\n运行 \"启动本地接收器.bat\" 启动服务。"));
            }
            return;
        }
        if (saveConnectedImages.length === 0) {
            if (!silent) alert(tUi("没有可保存的图片。请将图片节点连接到此节点。"));
            return;
        }
        
        const saveServerUrl = (node.settings?.serverUrl as string) || BUILTIN_LOCAL_SERVER_URL;
        const subfolder = (node.settings?.subfolder as string) || '';
        // 明确读取用户选择：如果未设置则默认为true，否则使用用户设置的值
        const convertPngToJpg = node.settings?.convertPngToJpg ?? true;
        
        // 先更新服务器配置，确保服务器使用正确的设置
        try {
            const configResponse = await fetch(`${saveServerUrl}/config`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ convert_png_to_jpg: convertPngToJpg })
            });
            if (!configResponse.ok) {
                console.warn(`[保存] 更新服务器配置失败，状态码: ${configResponse.status}，将使用当前配置`);
            } else {
                const configResult = await configResponse.json();
                console.log(`[保存] 服务器配置已更新: convert_png_to_jpg=${configResult.config?.convert_png_to_jpg ?? configResult.convert_png_to_jpg}`);
            }
        } catch (e) {
            console.warn('[保存] 更新服务器配置失败:', e);
        }
        
        const files: Array<{filename: string; content: string}> = [];

        const blobToDataUrl = (blob: Blob): Promise<string> =>
            new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(reader.result as string);
                reader.onerror = () => reject(new Error('FileReader failed'));
                reader.readAsDataURL(blob);
            });

        for (let i = 0; i < saveConnectedItems.length; i++) {
            const { url: imgUrl, type: itemType, assetId } = saveConnectedItems[i];
            const isVideo = itemType === 'video';
            const isAudio = itemType === 'audio';
            try {
                let content = imgUrl;
                let ext = '.png';

                const tryGetOriginalFromCache = async (): Promise<Blob | null> => {
                    if (!assetId) return null;
                    try {
                        const local = await localCacheManager.readAsset(assetId);
                        if (local) return local.blob;
                        const idb = await assetStore.getAssetBlob(assetId);
                        return idb || null;
                    } catch {
                        return null;
                    }
                };

                if (isVideo) {
                    ext = '.mp4';
                    if (!imgUrl.startsWith('data:')) {
                        try {
                            const cached = await tryGetOriginalFromCache();
                            if (cached) {
                                content = await blobToDataUrl(cached);
                            } else {
                                const response = await fetch(imgUrl, { mode: 'cors' });
                                if (!response.ok) throw new Error('Fetch failed');
                                const blob = await response.blob();
                                content = await blobToDataUrl(blob);
                            }
                        } catch (fetchError) {
                            content = imgUrl;
                        }
                    }
                } else if (isAudio) {
                    // 音乐文件：按音频格式保存，不转为图片
                    if (imgUrl.toLowerCase().includes('.mp3')) ext = '.mp3';
                    else if (imgUrl.toLowerCase().includes('.wav')) ext = '.wav';
                    else if (imgUrl.toLowerCase().includes('.m4a')) ext = '.m4a';
                    else if (imgUrl.toLowerCase().includes('.aac')) ext = '.aac';
                    else if (imgUrl.toLowerCase().includes('.ogg')) ext = '.ogg';
                    else if (imgUrl.toLowerCase().includes('.flac')) ext = '.flac';
                    else ext = '.mp3';
                    if (!imgUrl.startsWith('data:')) {
                        try {
                            const cached = await tryGetOriginalFromCache();
                            let blob: Blob;
                            if (cached) {
                                blob = cached;
                            } else {
                                const response = await fetch(imgUrl);
                                blob = await response.blob();
                            }
                            if (blob.type.startsWith('audio/')) {
                                const mimeExt: Record<string, string> = {
                                    'audio/mpeg': '.mp3', 'audio/wav': '.wav', 'audio/x-wav': '.wav',
                                    'audio/mp4': '.m4a', 'audio/aac': '.aac', 'audio/ogg': '.ogg', 'audio/flac': '.flac'
                                };
                                ext = mimeExt[blob.type] || ext;
                            }
                            content = await blobToDataUrl(blob);
                        } catch (fetchError) {
                            content = imgUrl;
                        }
                    } else if (imgUrl.includes('data:audio/')) {
                        const m = imgUrl.match(/data:audio\/(\w+)/);
                        if (m) {
                            const map: Record<string, string> = { mpeg: '.mp3', wav: '.wav', mp4: '.m4a', aac: '.aac', ogg: '.ogg', flac: '.flac' };
                            ext = map[m[1]] || ext;
                        }
                    }
                } else {
                    // 图片文件：优先从本地缓存/assetStore 取原图，保证保存原图而非缩略图
                    if (!imgUrl.startsWith('data:')) {
                        try {
                            const cached = await tryGetOriginalFromCache();
                            let blob: Blob;
                            if (cached) {
                                blob = cached;
                            } else {
                                const response = await fetch(imgUrl);
                                blob = await response.blob();
                            }
                            content = await blobToDataUrl(blob);
                            if (blob.type === 'image/jpeg' || imgUrl.toLowerCase().includes('.jpg') || imgUrl.toLowerCase().includes('.jpeg')) ext = '.jpg';
                            else if (blob.type === 'image/png' || imgUrl.toLowerCase().includes('.png')) ext = '.png';
                            else if (blob.type === 'image/webp' || imgUrl.toLowerCase().includes('.webp')) ext = '.webp';
                        } catch (fetchError) {
                            content = imgUrl;
                        }
                    } else {
                        if (imgUrl.includes('data:image/jpeg') || imgUrl.includes('data:image/jpg')) ext = '.jpg';
                        else if (imgUrl.includes('data:image/png')) ext = '.png';
                        else if (imgUrl.includes('data:image/webp')) ext = '.webp';
                    }
                }
                const timestamp = Date.now();
                files.push({
                    filename: `Qiaodoumayi_${timestamp}_${i}${ext}`,
                    content: content
                });
            } catch (e) {
                console.error('处理文件失败:', e);
            }
        }
        
        if (files.length === 0) {
            alert(tUi("没有可保存的文件"));
            return;
        }
        
        try {
            const response = await fetch(`${saveServerUrl}/save-batch`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ files, subfolder })
            });
            const result = await response.json();
            if (result.success) {
                // 保存成功后，将当前文件夹添加到历史
                const currentSubfolder = (node.settings?.subfolder as string) || '';
                if (currentSubfolder) {
                    saveFolderToHistory(currentSubfolder);
                    setFolderHistory(getFolderHistory());
                }
                
                updateNode(node.id, { 
                    settings: { 
                        ...node.settings, 
                        lastSaved: new Date().toISOString(),
                        savedFiles: result.results || [],
                        lastSavedUrls: [...saveConnectedImages]
                    } 
                });
                if (silent) console.log('[自动保存] 保存成功:', result.message);
            } else {
                if (!silent) alert(tUi("保存失败: {0}", result.error || '未知错误'));
                else console.error('[自动保存] 保存失败:', result.error);
            }
        } catch (e) {
            console.error('保存请求失败:', e);
            if (!silent) alert(tUi("保存失败: 无法连接到本地服务器"));
            updateNode(node.id, { settings: { ...node.settings, serverStatus: 'error' } });
        }
    }, [node.id, node.settings, saveConnectedImages, updateNode]);

    // 自动保存逻辑：当有新图片/视频输入且autoSave为true时自动保存
    // 使用stringify后的URL作为依赖，避免数组引用变化导致的无限循环
    const connectedImagesKey = JSON.stringify(saveConnectedImages);
    
    useEffect(() => {
        const currentAutoSave = !!node.settings?.autoSave;
        const wasJustEnabled = currentAutoSave && !prevAutoSaveRef.current;
        prevAutoSaveRef.current = currentAutoSave;
        
        // 检查是否满足自动保存条件
        if (!currentAutoSave) return;
        if (node.settings?.serverStatus !== 'connected') return;
        if (saveConnectedImages.length === 0) return;
        if (needsManualSelection) return;
        
        // 检查是否有新的图片需要保存（避免重复保存）
        const currentUrls = connectedImagesKey;
        const lastUrls = JSON.stringify(lastSavedUrlsRef.current);
        const savedUrls = JSON.stringify(node.settings?.lastSavedUrls || []);
        
        // 如果刚刚启用自动保存，强制执行一次保存（即使URL相同）
        const shouldSave = wasJustEnabled || (currentUrls !== lastUrls && currentUrls !== savedUrls);
        
        if (!shouldSave) return;
        
        // 更新追踪的URL
        lastSavedUrlsRef.current = [...saveConnectedImages];
        
        console.log('[自动保存] 触发保存，文件数:', saveConnectedImages.length);
        
        // 延迟执行保存
        const timer = setTimeout(() => {
            handleSave(true);
        }, 1000);
        
        return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [connectedImagesKey, node.settings?.autoSave, node.settings?.serverStatus, needsManualSelection]);

    return (
        <div className="flex flex-col h-full pointer-events-auto">
            {/* 主体内容 - 简约滚动条 */}
            <div className="flex-1 flex flex-col p-3 gap-2 overflow-auto rh-scroll-minimal">
                {/* 服务状态：Tauri 内置 / 浏览器需外部接收器 */}
                {isTauri ? (
                    <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                            <label className={`text-[10px] font-medium ${isDark ? 'text-white/80' : 'text-zinc-600'}`}>
                                {tUi("本地保存")}</label>
                            <span className={`flex items-center gap-1 text-[10px] font-medium ${
                                node.settings?.serverStatus === 'connected'
                                    ? isDark ? 'text-white/80' : 'text-green-600'
                                    : node.settings?.serverStatus === 'error'
                                        ? isDark ? 'text-red-400' : 'text-red-600'
                                        : isDark ? 'text-white/60' : 'text-zinc-500'
                            }`}>
                                <span className={`w-1 h-1 rounded-full flex-shrink-0 ${
                                    node.settings?.serverStatus === 'connected'
                                        ? isDark ? 'bg-white/80' : 'bg-green-500'
                                        : node.settings?.serverStatus === 'error'
                                            ? 'bg-red-400'
                                            : isDark ? 'bg-white/50' : 'bg-zinc-400'
                                }`} />
                                {node.settings?.serverStatus === 'connected' ? tUi("已就绪") :
                                 node.settings?.serverStatus === 'error' ? tUi("未就绪") : tUi("启动中")}
                            </span>
                        </div>
                        <div className={`text-[9px] ${isDark ? 'text-white/50' : 'text-zinc-500'}`}>
                            {tUi("已内置在应用中，无需单独运行本地接收器")}</div>
                        {node.settings?.serverStatus === 'error' && (
                            <button
                                type="button"
                                className={`text-[9px] underline ${isDark ? 'text-white/70 hover:text-white' : 'text-blue-600 hover:text-blue-700'}`}
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    handleTestConnection();
                                }}
                            >
                                {tUi("重新检测")}</button>
                        )}
                    </div>
                ) : (
                    <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                            <label className={`text-[10px] font-medium ${isDark ? 'text-white/80' : 'text-zinc-600'}`}>
                                {tUi("服务器地址")}</label>
                            <span className={`flex items-center gap-1 text-[10px] font-medium ${
                                node.settings?.serverStatus === 'connected'
                                    ? isDark ? 'text-white/80' : 'text-green-600'
                                    : node.settings?.serverStatus === 'error'
                                        ? isDark ? 'text-red-400' : 'text-red-600'
                                        : isDark ? 'text-white/60' : 'text-zinc-500'
                            }`}>
                                <span className={`w-1 h-1 rounded-full flex-shrink-0 ${
                                    node.settings?.serverStatus === 'connected'
                                        ? isDark ? 'bg-white/80' : 'bg-green-500'
                                        : node.settings?.serverStatus === 'error'
                                            ? 'bg-red-400'
                                            : isDark ? 'bg-white/50' : 'bg-zinc-400'
                                }`} />
                                {node.settings?.serverStatus === 'connected' ? tUi("已连接") :
                                 node.settings?.serverStatus === 'error' ? tUi("未连接") : tUi("检测中")}
                            </span>
                        </div>
                        <div className="flex gap-1">
                            <input
                                type="text"
                                value={(node.settings?.serverUrl as string) || BUILTIN_LOCAL_SERVER_URL}
                                onChange={(e) => updateNode(node.id, { settings: { ...node.settings, serverUrl: e.target.value } })}
                                placeholder={BUILTIN_LOCAL_SERVER_URL}
                                className={`flex-1 px-2 py-1.5 text-xs rounded border outline-none ${
                                    isDark ? 'bg-transparent border-white/30 text-white placeholder:text-white/40' : 'bg-white border-zinc-300 text-zinc-800'
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                            />
                            <button
                                className={`px-2 py-1 text-xs rounded border transition-colors ${
                                    isDark ? 'border-white/30 text-white/80 hover:bg-white/5' : 'border-zinc-300 text-zinc-700 hover:bg-zinc-100'
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    handleTestConnection();
                                }}
                            >
                                {tUi("测试")}</button>
                        </div>
                    </div>
                )}
                
                {/* 子文件夹 */}
                <div className="space-y-1">
                    <label className={`text-[10px] font-medium ${isDark ? 'text-white/80' : 'text-zinc-600'}`}>
                        {tUi("子文件夹（可选）")}</label>
                    <input
                        type="text"
                        value={(node.settings?.subfolder as string) || ''}
                        onChange={(e) => updateNode(node.id, { settings: { ...node.settings, subfolder: e.target.value } })}
                        placeholder={tUi("例如: project1/images")}
                        className={`w-full px-2 py-1.5 text-xs rounded border outline-none ${
                            isDark ? 'bg-transparent border-white/30 text-white placeholder:text-white/40' : 'bg-white border-zinc-300 text-zinc-800'
                        }`}
                        onMouseDown={(e) => e.stopPropagation()}
                    />
                    
                    {/* 历史目录列表 - 简洁按钮样式 */}
                    {folderHistory.length > 0 ? (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                            {folderHistory.slice(0, 5).map((folder, idx) => (
                                <button
                                    key={idx}
                                    className={`px-1.5 py-0.5 text-[9px] rounded border transition-colors ${
                                        isDark
                                            ? 'bg-transparent border-white/30 text-white/80 hover:bg-white/5'
                                            : 'bg-zinc-200 text-zinc-700 hover:bg-zinc-300 border-transparent'
                                    } ${(node.settings?.subfolder as string) === folder ? (isDark ? 'ring-1 ring-white/50' : 'ring-1 ring-green-500') : ''}`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onClick={() => selectFolder(folder)}
                                    onContextMenu={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        deleteHistoryFolder(folder, e);
                                    }}
                                    title={tUi("{0}\n右键删除", folder)}
                                >
                                    {folder.length > 12 ? folder.slice(0, 12) + '...' : folder}
                                </button>
                            ))}
                        </div>
                    ) : null}
                </div>
                
                {/* 自动保存选项 */}
                <div className="flex items-center gap-2">
                    <input
                        type="checkbox"
                        id={`auto-save-${node.id}`}
                        checked={!!node.settings?.autoSave}
                        onChange={(e) => updateNode(node.id, { settings: { ...node.settings, autoSave: e.target.checked } })}
                        className="w-3.5 h-3.5 rounded"
                        onMouseDown={(e) => e.stopPropagation()}
                    />
                    <label 
                        htmlFor={`auto-save-${node.id}`}
                        className={`text-[10px] ${isDark ? 'text-white/80' : 'text-zinc-600'}`}
                    >
                        {tUi("有新输入时自动保存")}</label>
                </div>
                
                {/* PNG转JPG选项 */}
                <div className="flex items-center gap-2">
                    <input
                        type="checkbox"
                        id={`convert-png-${node.id}`}
                        checked={!!(node.settings?.convertPngToJpg ?? true)}
                        onChange={async (e) => {
                            const convertPngToJpg = e.target.checked;
                            updateNode(node.id, { settings: { ...node.settings, convertPngToJpg } });
                            // 同步更新服务器配置
                            const pngServerUrl = (node.settings?.serverUrl as string) || BUILTIN_LOCAL_SERVER_URL;
                            try {
                                const response = await fetch(`${pngServerUrl}/config`, {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({ convert_png_to_jpg: convertPngToJpg })
                                });
                                if (!response.ok) {
                                    console.warn('更新服务器配置失败');
                                }
                            } catch (err) {
                                console.warn('更新服务器配置失败:', err);
                            }
                        }}
                        className="w-3.5 h-3.5 rounded"
                        onMouseDown={(e) => e.stopPropagation()}
                    />
                    <label 
                        htmlFor={`convert-png-${node.id}`}
                        className={`text-[10px] ${isDark ? 'text-white/80' : 'text-zinc-600'}`}
                    >
                        {tUi("PNG图片压缩为JPG")}</label>
                </div>
                
                {/* 保存路径显示 */}
                {node.settings?.savePath && (
                    <div className={`text-[10px] p-2 rounded border ${isDark ? 'bg-transparent border-white/30 text-white/70' : 'bg-zinc-100 text-zinc-600 border-transparent'}`}>
                        {tUi("保存路径: ")}{String(node.settings.savePath)}
                    </div>
                )}
                
                {/* 待保存文件预览 */}
                {saveConnectedItems.length > 0 && (
                    <div className={`p-2 rounded border ${isDark ? 'bg-transparent border-white/30' : 'bg-zinc-50 border-zinc-200'}`}>
                        <div className={`text-[10px] font-medium mb-1.5 ${isDark ? 'text-white/80' : 'text-zinc-700'}`}>
                            {tUi("待保存文件 (")}{saveConnectedItems.length})
                        </div>
                        <div className="flex flex-wrap gap-1">
                            {saveConnectedItems.slice(0, 6).map((item, idx) => {
                                const { url, type } = item;
                                const isVideo = type === 'video';
                                const isAudio = type === 'audio';
                                const thumbnail = videoThumbnails.get(url);
                                const hasValidThumbnail = thumbnail && thumbnail !== 'VIDEO_PLACEHOLDER' && thumbnail.startsWith('data:');

                                if (isVideo) {
                                    return hasValidThumbnail ? (
                                        <div key={idx} className="relative w-8 h-8 rounded overflow-hidden">
                                            <img src={thumbnail} className="w-full h-full object-cover" alt={tUi("视频 {0}", idx + 1)} />
                                            <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                                                <Play size={10} className="text-white" fill="white" />
                                            </div>
                                        </div>
                                    ) : (
                                        <div key={idx} className={`w-8 h-8 rounded border flex items-center justify-center ${isDark ? 'bg-transparent border-white/30' : 'bg-zinc-300 border-transparent'}`}>
                                            <Video size={14} className={isDark ? 'text-white/60' : 'text-blue-400'} />
                                        </div>
                                    );
                                }
                                if (isAudio) {
                                    return (
                                        <div key={idx} className={`w-8 h-8 rounded border flex items-center justify-center ${isDark ? 'bg-transparent border-white/30' : 'bg-zinc-300 border-transparent'}`}>
                                            <Music size={14} className={isDark ? 'text-white/60' : 'text-amber-400'} />
                                        </div>
                                    );
                                }
                                const loadFailed = failedImageUrls.has(url);
                                return (
                                    <div key={idx} className={`relative w-8 h-8 rounded overflow-hidden border ${isDark ? 'bg-transparent border-white/30' : 'bg-zinc-200 border-transparent'}`}>
                                        {!loadFailed && (
                                            <img
                                                src={url}
                                                className="w-full h-full object-cover"
                                                alt={tUi("待保存 {0}", idx + 1)}
                                                onError={() => setFailedImageUrls(prev => new Set(prev).add(url))}
                                            />
                                        )}
                                        {loadFailed && (
                                            <div className="absolute inset-0 flex items-center justify-center">
                                                <ImageIcon size={14} className={isDark ? 'text-white/50' : 'text-zinc-400'} />
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                            {saveConnectedItems.length > 6 && (
                                <div className={`w-8 h-8 rounded border flex items-center justify-center text-[10px] ${isDark ? 'bg-transparent border-white/30 text-white/60' : 'bg-zinc-200 text-zinc-600 border-transparent'}`}>
                                    +{saveConnectedItems.length - 6}
                                </div>
                            )}
                        </div>
                    </div>
                )}
                
                {/* 上次保存时间 */}
                {node.settings?.lastSaved && (
                    <div className={`text-[10px] ${isDark ? 'text-white/70' : 'text-green-600'}`}>
                        {tUi("✓ 上次保存: ")}{new Date(String(node.settings.lastSaved)).toLocaleTimeString()}
                    </div>
                )}
            </div>
            
            {/* 保存按钮 */}
            <div className={`px-3 py-2 border-t ${isDark ? 'border-white/30' : 'border-zinc-200'}`}>
                <button
                    className={`w-full px-3 py-2 rounded border text-xs font-medium transition-colors flex items-center justify-center gap-1.5 ${
                        node.settings?.serverStatus === 'connected'
                            ? isDark
                                ? 'bg-transparent border-white/30 hover:bg-white/5 text-white'
                                : 'bg-green-500 hover:bg-green-600 text-white border-transparent'
                            : isDark
                                ? 'bg-transparent border-white/20 text-white/50 cursor-not-allowed'
                                : 'bg-zinc-200 text-zinc-500 cursor-not-allowed border-transparent'
                    }`}
                    disabled={node.settings?.serverStatus !== 'connected'}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={() => handleSave(false)}
                >
                    <Save size={14} />
                    {tUi("保存到本地")}</button>
            </div>
        </div>
    );
};

export default LocalSaveNodeInline;

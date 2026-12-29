/**
 * 资源下载状态检查 Hook
 * 用于在历史记录中显示下载状态指示器
 */

import { useState, useEffect } from 'react';
import { assetStore } from '../utils/assetStore';
import type { HistoryItem } from '../types';

export interface AssetDownloadStatus {
    mainUrlDownloaded: boolean;
    audioUrlDownloaded: boolean;
    mjImagesDownloaded: boolean[];
    allDownloaded: boolean;
    isChecking: boolean;
}

/**
 * 检查历史记录项的资源下载状态
 */
export function useAssetDownloadStatus(item: HistoryItem): AssetDownloadStatus {
    const [status, setStatus] = useState<AssetDownloadStatus>({
        mainUrlDownloaded: false,
        audioUrlDownloaded: false,
        mjImagesDownloaded: [],
        allDownloaded: false,
        isChecking: true,
    });

    useEffect(() => {
        let cancelled = false;

        const checkStatus = async () => {
            try {
                // 检查主URL
                let mainUrlDownloaded = false;
                if (item.url) {
                    // data URL 和 blob URL 视为已下载
                    if (item.url.startsWith('data:') || item.url.startsWith('blob:')) {
                        mainUrlDownloaded = true;
                    } else if (item.url.startsWith('http://') || item.url.startsWith('https://')) {
                        // 使用 item.id 作为 assetId
                        mainUrlDownloaded = await assetStore.hasAsset(item.id);
                    }
                }

                // 检查音频URL
                let audioUrlDownloaded = false;
                if (item.audioUrl && item.audioUrl !== item.url) {
                    if (item.audioUrl.startsWith('data:') || item.audioUrl.startsWith('blob:')) {
                        audioUrlDownloaded = true;
                    } else if (item.audioUrl.startsWith('http://') || item.audioUrl.startsWith('https://')) {
                        audioUrlDownloaded = await assetStore.hasAsset(`${item.id}_audio`);
                    }
                } else {
                    // 没有单独的音频URL，视为已下载
                    audioUrlDownloaded = true;
                }

                // 检查MJ多图
                const mjImages = (item.mjImages as string[]) || [];
                const mjImagesDownloaded: boolean[] = [];
                
                for (let i = 0; i < mjImages.length; i++) {
                    const imgUrl = mjImages[i];
                    if (!imgUrl) {
                        mjImagesDownloaded.push(false);
                        continue;
                    }
                    
                    if (imgUrl.startsWith('data:') || imgUrl.startsWith('blob:')) {
                        mjImagesDownloaded.push(true);
                    } else if (imgUrl.startsWith('http://') || imgUrl.startsWith('https://')) {
                        const downloaded = await assetStore.hasAsset(`${item.id}_mj_${i}`);
                        mjImagesDownloaded.push(downloaded);
                    } else {
                        mjImagesDownloaded.push(false);
                    }
                }

                // 计算是否全部下载
                const allMjDownloaded = mjImagesDownloaded.length === 0 || mjImagesDownloaded.every(d => d);
                const allDownloaded = mainUrlDownloaded && audioUrlDownloaded && allMjDownloaded;

                if (!cancelled) {
                    setStatus({
                        mainUrlDownloaded,
                        audioUrlDownloaded,
                        mjImagesDownloaded,
                        allDownloaded,
                        isChecking: false,
                    });
                }
            } catch (error) {
                console.error('[useAssetDownloadStatus] Error checking status:', error);
                if (!cancelled) {
                    setStatus(prev => ({ ...prev, isChecking: false }));
                }
            }
        };

        checkStatus();

        // 监听资源保存事件，实时更新状态
        const unsubscribe = assetStore.addListener((assetId) => {
            // 检查是否是当前项的资源
            if (assetId === item.id || 
                assetId === `${item.id}_audio` || 
                assetId.startsWith(`${item.id}_mj_`)) {
                checkStatus();
            }
        });

        return () => {
            cancelled = true;
            unsubscribe();
        };
    }, [item.id, item.url, item.audioUrl, item.mjImages]);

    return status;
}

export default useAssetDownloadStatus;

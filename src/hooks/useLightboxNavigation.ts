import { useCallback } from 'react';
import type { LightboxItem } from '../components/UI';
import type { HistoryItem } from '../types';

interface UseLightboxNavigationProps {
    lightboxItem: LightboxItem | null;
    setLightboxItem: (item: LightboxItem | null) => void;
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
}

/**
 * Lightbox导航逻辑Hook
 * 
 * 处理Lightbox中MJ多图导航的逻辑，包括：
 * - 验证导航索引的有效性
 * - 更新历史记录中的选中图片索引
 * - 更新Lightbox显示的图片
 */
export const useLightboxNavigation = ({
    lightboxItem,
    setLightboxItem,
    setHistory,
}: UseLightboxNavigationProps) => {
    const handleNavigate = useCallback((newIndex: number) => {
        if (
            lightboxItem && 
            'mjImages' in lightboxItem &&
            lightboxItem.mjImages && 
            lightboxItem.mjImages.length > newIndex && 
            newIndex >= 0 &&
            lightboxItem.type !== "audio"
        ) {
            const validIndex = Math.max(0, Math.min(newIndex, lightboxItem.mjImages.length - 1));
            
            // 只更新槽位索引。不要把 history.url 改成当前原图：
            // url 是列表封面，改动它会让 Lightbox key 变化并整组件 remount，
            // 连续翻页时旧图先被清空，OSS 新图稍慢就会出现黑屏。
            if ('id' in lightboxItem && lightboxItem.id) {
                setHistory((prev) => prev.map((hItem) => 
                    hItem.id === lightboxItem.id 
                        ? { ...hItem, selectedMjImageIndex: validIndex } 
                        : hItem
                ));
            }
            
            // Lightbox 按 selectedMjImageIndex 从 mjImages 取图；保持 url / originalUrl 稳定。
            setLightboxItem({ 
                ...lightboxItem, 
                selectedMjImageIndex: validIndex
            } as any);
        }
    }, [lightboxItem, setLightboxItem, setHistory]);

    return {
        handleNavigate,
    };
};

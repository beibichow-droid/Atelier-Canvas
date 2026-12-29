/**
 * 角色库工具函数
 * 用于处理角色库的合并和本地保存
 */

import type { Character } from '../types';
import type React from 'react';
import { assetStore } from './assetStore';

/**
 * 将 URL 转换为 Blob URL 并保存到 assetStore
 * 【内存优化】不再使用 Base64，改用 Blob URL + IndexedDB
 */
export const convertImageUrlToBlob = async (url: string, characterId: string): Promise<string> => {
    if (!url) {
        return url;
    }
    
    // 如果已经是 Blob URL，直接返回
    if (url.startsWith('blob:')) {
        return url;
    }
    
    try {
        // 如果是 Base64 DataURL，转换为 Blob
        if (url.startsWith('data:')) {
            const response = await fetch(url);
            const blob = await response.blob();
            
            // 保存到 assetStore
            const assetId = `character_${characterId}`;
            await assetStore.saveBlobAsset(assetId, blob, url);
            
            // 返回 Blob URL
            return URL.createObjectURL(blob);
        }
        
        // HTTP URL，下载并转换为 Blob
        const response = await fetch(url);
        if (!response.ok) {
            console.warn('无法获取角色缩略图:', url);
            return url; // 失败时返回原 URL
        }
        
        const blob = await response.blob();
        
        // 保存到 assetStore
        const assetId = `character_${characterId}`;
        await assetStore.saveBlobAsset(assetId, blob, url);
        
        // 返回 Blob URL
        return URL.createObjectURL(blob);
        
    } catch (error) {
        console.warn('转换角色缩略图失败:', url, error);
        return url; // 失败时返回原 URL
    }
};

// 进度回调类型
type ProgressCallback = (progress: number, status: string, type?: 'import' | 'export') => void;

// 合并角色库：检查新角色并保存缩略图到 IndexedDB
export const mergeCharacterLibrary = async (
    importedCharacters: Character[],
    setCharacterLibrary: React.Dispatch<React.SetStateAction<Character[]>>,
    onProgress?: ProgressCallback,
    isCurrent: () => boolean = () => true,
): Promise<void> => {
    try {
        if (!isCurrent()) return;
        // 获取当前本地角色库
        const currentLibrary: Character[] = (() => {
            try {
                const saved = localStorage.getItem('qiaodoumayi_characters');
                return saved ? JSON.parse(saved) : [];
            } catch {
                return [];
            }
        })();

        // 创建现有角色的 ID 集合
        const existingIds = new Set(currentLibrary.map(char => char.id));
        
        // 找出新角色
        const newCharacters = importedCharacters.filter(char => !existingIds.has(char.id));
        
        if (newCharacters.length === 0) {
            onProgress?.(95, '角色库已是最新，无需更新', 'import');
            // 即使没有新角色，也更新状态以确保同步
            setCharacterLibrary(currentLibrary);
            return;
        }

        onProgress?.(92, `发现 ${newCharacters.length} 个新角色，正在保存到本地缓存...`, 'import');

        // 【内存优化】转换新角色的缩略图为 Blob URL
        const processedCharacters: Character[] = [];
        for (let i = 0; i < newCharacters.length; i++) {
            const char = newCharacters[i];
            onProgress?.(92 + (i / newCharacters.length) * 3, `正在处理角色 ${i + 1}/${newCharacters.length}: ${char.name}`, 'import');
            
            // 转换缩略图 URL 为 Blob URL 并保存到 assetStore
            const blobUrl = await convertImageUrlToBlob(char.imageUrl, char.id);
            if (!isCurrent()) return;
            
            processedCharacters.push({
                ...char,
                imageUrl: blobUrl, // 使用 Blob URL
                _assetId: `character_${char.id}`, // 保存 asset ID 用于后续恢复
            });
        }

        if (!isCurrent()) return;
        // 合并到本地角色库
        const updatedLibrary = [...currentLibrary, ...processedCharacters];
        
        // 【注意】localStorage 现在只存储元数据（Blob URL 是短字符串）
        // 实际图片数据在 assetStore (IndexedDB) 中
        try {
            localStorage.setItem('qiaodoumayi_characters', JSON.stringify(updatedLibrary));
        } catch (err) {
            console.error('保存角色库到 localStorage 失败:', err);
        }
        
        // 更新状态
        setCharacterLibrary(updatedLibrary);
        
        onProgress?.(95, `成功添加 ${newCharacters.length} 个新角色到本地角色库`, 'import');
    } catch (error) {
        if (!isCurrent()) return;
        console.error('合并角色库失败:', error);
        // 即使失败，也尝试直接设置（降级处理）
        try {
            const currentLibrary: Character[] = (() => {
                try {
                    const saved = localStorage.getItem('qiaodoumayi_characters');
                    return saved ? JSON.parse(saved) : [];
                } catch {
                    return [];
                }
            })();
            const existingIds = new Set(currentLibrary.map(char => char.id));
            const newCharacters = importedCharacters.filter(char => !existingIds.has(char.id));
            if (newCharacters.length > 0) {
                const updatedLibrary = [...currentLibrary, ...newCharacters];
                localStorage.setItem('qiaodoumayi_characters', JSON.stringify(updatedLibrary));
                setCharacterLibrary(updatedLibrary);
            } else {
                setCharacterLibrary(currentLibrary);
            }
        } catch (fallbackError) {
            console.error('降级处理也失败:', fallbackError);
            setCharacterLibrary(importedCharacters);
        }
    }
};



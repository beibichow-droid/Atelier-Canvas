/**
 * useHistoryAssetSync - 历史记录资源同步 Hook
 *
 * 功能：
 * 1. 监听资源缓存完成事件
 * 2. 确保条目带上 _assetId / _audioAssetId（面板按需从磁盘/OSS 解析）
 * 3. 生成中条目做 stale heal
 *
 * 对齐 historyListLoadPolicy：不再把 http 改写为 blob: 写入 React history 数组
 * （关面板仍常驻；blob 字符串会持续顶 JS 堆，且列表封面本身拒绝 blob:）。
 */

import { useEffect } from 'react';
import { assetStore } from '../utils/assetStore';
import type { HistoryItem } from '../types';
import { healStaleGeneratingHistoryItem } from '../utils/historyTaskLifecycle';
import { commitCanvasHistoryUpdate } from '../utils/canvasTaskStateCommit';

interface UseHistoryAssetSyncProps {
    history: HistoryItem[];
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
}

/** 统一比较 id（兼容 localStorage 解析后 id 可能为 number 的情况） */
function idMatches(a: string | number, b: string): boolean {
    return String(a) === String(b);
}

function historyItemMatchesAssetId(item: HistoryItem, assetId: string): boolean {
    if (idMatches(item.id, assetId)) return true;
    const audioAssetId = String((item as { _audioAssetId?: string })._audioAssetId || '');
    const mainAssetId = String(item._assetId || '');
    return audioAssetId === assetId || mainAssetId === assetId;
}

/** 仅「任务派生的结果资产」做前缀定位：主图为 taskId（无下划线），多图/缩略图/音频/视频/预览/MJ/切图
 * 为 taskId_xxx。导入素材等任意含 `_` 的 id 禁止前缀匹配，避免与历史项 id 前缀碰撞误挂 _assetId。 */
function taskBaseIdFromAssetId(assetId: string): string {
    if (!assetId) return '';
    if (!assetId.includes('_')) return assetId;
    if (/_?(?:audio|thumbnail|video)$/.test(assetId)) return assetId.replace(/_(?:audio|thumbnail|video)$/, '');
    if (/_\d+$/.test(assetId)) return assetId.replace(/_\d+$/, '');
    if (/_preview_\d+$/.test(assetId)) return assetId.replace(/_preview_\d+$/, '');
    if (/_mj_\d+$/.test(assetId)) return assetId.replace(/_mj_\d+$/, '');
    if (/_split_\d+$/.test(assetId)) return assetId.replace(/_split_\d+$/, '');
    return '';
}

export function useHistoryAssetSync({ setHistory }: UseHistoryAssetSyncProps) {
    useEffect(() => {
        const unsubscribe = assetStore.addListener(async (assetId, _record) => {
            const baseTaskId = taskBaseIdFromAssetId(assetId);

            // 资源落盘回调常与节点拖动叠帧；走 commit 以免交互中同步抬起整树 history→nodes 重渲染漂移
            commitCanvasHistoryUpdate(setHistory, (prev) => {
                const historyItem = prev.find(
                    (h) => idMatches(h.id, baseTaskId) || historyItemMatchesAssetId(h, assetId),
                );
                if (!historyItem) {
                    return prev;
                }

                let changed = false;
                const next = prev.map((h) => {
                    const isTarget =
                        idMatches(h.id, baseTaskId) || historyItemMatchesAssetId(h, assetId);
                    if (!isTarget) return h;

                    const updated = { ...h };
                    let itemChanged = false;

                    // 纯云端 OSS URL 项勿回挂本地 assetId（语音/音乐会因此串进本地历史）
                    // 【M5】仅 `_globalOssUrlOnly` 不足：仅 `ossUploaded` 的云端项同样禁止回挂，
                    // 否则 IDB 同 assetId 常是列表写入的 256px 缩略图，导致显示退化。
                    const ossUrlOnly = Boolean(
                        (h as { _globalOssUrlOnly?: boolean })._globalOssUrlOnly ||
                            (h as { ossUploaded?: boolean }).ossUploaded,
                    );

                    // 只补元数据引用，不注入会话 blob:（列表/关面板常驻均走 _assetId 解析）
                    if (
                        !ossUrlOnly &&
                        (assetId === baseTaskId ||
                            assetId === h.id ||
                            assetId === String(h._assetId || '')) &&
                        !h._assetId
                    ) {
                        updated._assetId = assetId;
                        itemChanged = true;
                    }

                    const audioAssetId = String((h as { _audioAssetId?: string })._audioAssetId || '');
                    if (
                        !ossUrlOnly &&
                        (assetId === `${baseTaskId}_audio` ||
                            (h.type === 'audio' &&
                                (assetId === audioAssetId || assetId === String(h._assetId || '')))) &&
                        !(h as { _audioAssetId?: string })._audioAssetId
                    ) {
                        (updated as { _audioAssetId?: string })._audioAssetId = assetId;
                        itemChanged = true;
                    }

                    if (assetId === `${baseTaskId}_thumbnail` && !(h as { _thumbnailAssetId?: string })._thumbnailAssetId) {
                        (updated as { _thumbnailAssetId?: string })._thumbnailAssetId = assetId;
                        itemChanged = true;
                    }

                    if (!itemChanged) {
                        if (h.status === 'generating') {
                            const healed = healStaleGeneratingHistoryItem(h);
                            if (healed !== h) {
                                changed = true;
                                return healed;
                            }
                        }
                        return h;
                    }

                    changed = true;
                    if (updated.status === 'generating') {
                        return healStaleGeneratingHistoryItem(updated);
                    }
                    return updated;
                });
                return changed ? next : prev;
            });
        });

        return () => unsubscribe();
    }, [setHistory]);
}

export default useHistoryAssetSync;

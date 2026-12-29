/**
 * 本地缓存落盘失败文案。
 * 展示仍按画布原规则：安全远程地址继续上屏，不把磁盘故障报成生成失败。
 * 这里只统一原因：目录权限、磁盘满等写不进去时，不再说成「继续使用远程结果」。
 */

const PERMANENT_CACHE_WRITE =
    /本地缓存目录不可用|not_writable|insufficient_space|无写入权限|磁盘已满|磁盘空间不足|no space left|not enough space|access is denied|拒绝访问|os error 112|os error 5/i;

export function localCachePersistFailureMessage(error: unknown): string {
    const detail = (error instanceof Error ? error.message : String(error || ''))
        .slice(0, 600)
        .trim();
    if (!detail) return '生成成功但本地缓存落盘失败，请重试或切换存储模式';
    if (detail.startsWith('生成成功')) return detail;
    if (PERMANENT_CACHE_WRITE.test(detail)) {
        return `生成成功但本地缓存无法写入。${detail}`;
    }
    return `生成成功但本地缓存落盘失败：${detail}`;
}

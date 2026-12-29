export type CompactMediaEmptyKind = 'image' | 'video';

/**
 * qiaodomayi 放大节点空态：有上游「配置并生成」，无上游「请先连接图片源」。
 * 视频增强沿用同一句式。
 */
export function getCompactMediaEmptyHint(
    kind: CompactMediaEmptyKind,
    hasUpstream: boolean,
): string {
    if (hasUpstream) return '配置并生成';
    return kind === 'video' ? '请先连接视频源' : '请先连接图片源';
}

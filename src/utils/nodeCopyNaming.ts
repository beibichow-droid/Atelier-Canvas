import type { CanvasNode } from '../types';
import { getNodeTypeName } from './nodeFactory';

/** 转义正则中的特殊字符 */
function escapeRegExp(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 复制节点时继承原名称并递增数字（Ctrl+V 粘贴与 Alt+拖拽复制共用）。
 * 例如: "Sc2" -> "Sc3", "生成图片_4" -> "生成图片_5", "foo" -> "foo_1"
 */
export function getInheritedCopyName(originalName: string, existingNodeNames: string[]): string {
    const trimmed = (originalName || '').trim();
    if (!trimmed) return '';

    const matchUnderscore = trimmed.match(/^(.+)_(\d+)$/);
    if (matchUnderscore) {
        const base = matchUnderscore[1];
        const num = parseInt(matchUnderscore[2], 10);
        const existingNumbers = existingNodeNames
            .filter((name) => name === base || name.startsWith(base + '_'))
            .map((name) => {
                if (name === base) return 0;
                const m = name.match(new RegExp(`^${escapeRegExp(base)}_(\\d+)$`));
                return m ? parseInt(m[1], 10) : -1;
            })
            .filter((n) => n >= 0);
        const nextNum = Math.max(num, ...existingNumbers, 0) + 1;
        return `${base}_${nextNum}`;
    }

    const matchTrailingNum = trimmed.match(/^(.+?)(\d+)$/);
    if (matchTrailingNum) {
        const base = matchTrailingNum[1];
        const num = parseInt(matchTrailingNum[2], 10);
        const re = new RegExp(`^${escapeRegExp(base)}(\\d+)$`);
        const existingNumbers = existingNodeNames
            .map((name) => {
                const m = name.match(re);
                return m ? parseInt(m[1], 10) : -1;
            })
            .filter((n) => n >= 0);
        const nextNum = Math.max(num, ...existingNumbers, 0) + 1;
        return base + nextNum;
    }

    const existingNumbers = existingNodeNames
        .filter((name) => name === trimmed || name.startsWith(trimmed + '_'))
        .map((name) => {
            if (name === trimmed) return 0;
            const m = name.match(new RegExp(`^${escapeRegExp(trimmed)}_(\\d+)$`));
            return m ? parseInt(m[1], 10) : -1;
        })
        .filter((n) => n >= 0);
    const nextNum = existingNumbers.length > 0 ? Math.max(...existingNumbers) + 1 : 1;
    return `${trimmed}_${nextNum}`;
}

/**
 * 为一批复制节点计算与 Ctrl+V 一致的 nodeName 列表（按顺序递增去重）。
 * @param duplicatedNodes 复制出的节点（仍保留源节点的 nodeName）
 * @param existingCanvasNamesSource 当前画布已有节点，用于检测重名
 */
export function computeInheritedDuplicateNames(
    duplicatedNodes: CanvasNode[],
    existingCanvasNodes: CanvasNode[]
): string[] {
    const existingNames = existingCanvasNodes.map((n) => (n.nodeName || '').trim()).filter(Boolean);
    const currentNodes = existingCanvasNodes;

    return duplicatedNodes.map((node) => {
        const sourceName = (node.nodeName || '').trim();
        let finalNodeName: string;

        if (sourceName) {
            finalNodeName = getInheritedCopyName(sourceName, existingNames);
            existingNames.push(finalNodeName);
        } else {
            const baseNodeName = getNodeTypeName(node.type);
            const sameTypeNodes = currentNodes.filter((n) => n.type === node.type);
            finalNodeName = baseNodeName;
            if (sameTypeNodes.length > 0) {
                const existingNumbers = sameTypeNodes
                    .map((n) => {
                        const name = n.nodeName || '';
                        const match = name.match(new RegExp(`^${escapeRegExp(baseNodeName)}_(\\d+)$`));
                        if (match) return parseInt(match[1], 10);
                        if (name === baseNodeName) return 0;
                        return -1;
                    })
                    .filter((num) => num >= 0);
                const maxNumber = existingNumbers.length > 0 ? Math.max(...existingNumbers) : -1;
                const newNumber = maxNumber + 1;
                if (newNumber > 0) finalNodeName = `${baseNodeName}_${newNumber}`;
            }
            existingNames.push(finalNodeName);
        }
        return finalNodeName;
    });
}

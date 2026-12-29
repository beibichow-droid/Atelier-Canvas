import type { Connection } from '../types';

export const EMPTY_CANVAS_NODE_CONNECTION_SIGNATURE = '';

function connectionSignature(connection: Connection): string {
    return JSON.stringify([
        connection.id,
        connection.from,
        connection.to,
        connection.inputType ?? 'default',
        connection.referenceRole ?? '',
        connection.fromGroupId ?? '',
        connection.fromGroupNodeIds ?? [],
    ]);
}

/**
 * 为每个连线端点生成独立签名。
 *
 * connections 的数组引用变化时 App 必须重算连线层，但画布节点内容只需要在自身入边/出边
 * 变化时失效。签名保留相关连线的原始顺序，确保有序输入仍能即时刷新。
 */
export function buildCanvasNodeConnectionSignatures(
    connections: readonly Connection[],
): Map<string, string> {
    const partsByNodeId = new Map<string, string[]>();

    for (const connection of connections) {
        const signature = connectionSignature(connection);
        const fromParts = partsByNodeId.get(connection.from);
        if (fromParts) fromParts.push(signature);
        else partsByNodeId.set(connection.from, [signature]);

        if (connection.to !== connection.from) {
            const toParts = partsByNodeId.get(connection.to);
            if (toParts) toParts.push(signature);
            else partsByNodeId.set(connection.to, [signature]);
        }
    }

    const signatures = new Map<string, string>();
    partsByNodeId.forEach((parts, nodeId) => {
        signatures.set(nodeId, parts.join('\u001e'));
    });
    return signatures;
}


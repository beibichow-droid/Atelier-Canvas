import type { CanvasNode } from '../../types';

export const nodeUpdateScope = Symbol('node-update-scope');
export type NodeUpdateScope = {
    isCurrent: () => boolean;
    update: (patch: Partial<CanvasNode>) => void;
};
type Update = (id: string, patch: Partial<CanvasNode>) => void;

/** 异步命令只使用原节点队列捕获的身份，不把旧结果重新绑定到当前项目。 */
export function captureNodeUpdate(update: Update, id: string, accept: (node: CanvasNode) => boolean): NodeUpdateScope | undefined {
    return (update as Update & {
        [nodeUpdateScope]?: (id: string, accept: (node: CanvasNode) => boolean) => NodeUpdateScope;
    })[nodeUpdateScope]?.(id, accept);
}

import type { CanvasNode, NodeGroup } from '../../types';
import type { ProjectMeta } from '../../utils/projectStore';
import type { BoardSendPlan } from './workspaceBoardSend';

/**
 * 工作台对画布的全部依赖。工作台只读节点，写入由这些命令完成。
 */
export type WorkspaceCanvasPorts = {
    projectId: string | null;
    projectName: string;
    nodes: readonly CanvasNode[];
    groups: readonly NodeGroup[];
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
    /** 回到画布并选中、居中该节点。 */
    locateNode: (nodeId: string) => void;
    /** 高清放大走画布图片增强节点（与节点顶栏 HD 相同）。 */
    upscaleNode: (nodeId: string) => void;
    upscaleWorkspaceImage: (rootPath: string, relPath: string) => Promise<void>;
    sendToCanvas: (target: ProjectMeta, rootPath: string, plan: BoardSendPlan, isWorkspaceCurrent: () => boolean) =>
        Promise<{ created: number; linked: number; videosCreated: number; saved: boolean }>;
};

export type ProjectWorkspaceProps = {
    canvas: WorkspaceCanvasPorts;
    isDark: boolean;
};

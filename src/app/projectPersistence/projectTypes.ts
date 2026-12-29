import type { CanvasNode, Connection, ViewState, NodeGroup } from '../../types';
import type { LocalRefProjectFields } from '../../utils/projectLocalRefPersist';

export interface ProjectPayload extends LocalRefProjectFields {
  /** Identifies the payload.json base used by autosave-patch.json. */
  __snapshotId?: string;
  nodes: CanvasNode[];
  connections: Connection[];
  view: ViewState;
  groups: NodeGroup[];
  canvasTextBoxes?: any[];
  canvasDoodleStrokes?: any[];
}

/** 项目保存模式：工作流+图片 / 工作流+图片+视频（全局 OSS）/ 仅工作流 */
export type ProjectSaveMode = 'workflow+assets' | 'workflow+assets+video' | 'workflow-only';

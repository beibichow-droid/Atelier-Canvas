import React, { memo } from "react";
import type { CanvasNode, Connection, HistoryItem } from "../../../types";
import { type EditImageRunner } from "../../../app/generation/editImage/editImageExecution";
import type { GenerationDocumentSession } from "../../../app/generation/generationDocumentSession";
import type { ApiConfig } from "../../../config/api.types";
import { generateId } from "../../../utils/helpers";
import type { LightboxItem } from "../../UI/Lightbox";
import type { MaterialLibraryAsset, MaterialLibraryFolder } from "../../../config/materialLibrary";

export interface InputImageNodeProps {
  /** 非画布宿主可直接进入现有工具，节点编辑与提交逻辑保持一致。 */
  toolEntry?: { tool: 'region' | 'repair' | 'eraser' | 'angle'; active?: boolean; onClose?: () => void; onSubmitted?: () => void };
  documentSession?: GenerationDocumentSession;
  node: CanvasNode;
  isDark: boolean;
  updateNode: (id: string, updates: Partial<CanvasNode>) => void;
  viewZoom: number;
  view?: { x: number; y: number; zoom: number };
  canvasRef?: React.RefObject<HTMLDivElement | null>;
  canvasPortalRef?: React.RefObject<HTMLDivElement | null>;
  // 【性能优化】渲染质量等级
  renderQuality?: "low" | "medium" | "high";
  /** Comfy 风格 dirty：上游/连线变更时递增，驱动 memo 刷新 */
  nodeDirtyVersion?: number;
  /** 节点是否在屏幕视口内；屏内始终挂载媒体，屏外走视窗剪裁简壳（与绘画节点一致） */
  mediaContentInView?: boolean;
  setInputImageContextMenu: React.Dispatch<
    React.SetStateAction<{
      visible: boolean;
      x: number;
      y: number;
      nodeId: string | null;
    }>
  >;
  setLightboxItem?: (item: LightboxItem | null) => void;
  setLightboxOpen?: (open: boolean) => void;
  // 【新增】画板节点相关 props
  nodes?: CanvasNode[];
  connections?: Connection[];
  setNodes?: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
  setConnections?: React.Dispatch<React.SetStateAction<Connection[]>>;
  setSelectedNodeId?: React.Dispatch<React.SetStateAction<string | null>>;
  setSelectedNodeIds?: React.Dispatch<React.SetStateAction<Set<string>>>;
  generateId?: () => string;
  // 【新增】API 配置
  apiConfigs?: ApiConfig[];
  globalApiKey?: string;
  // 【橡皮擦】历史记录
  setHistory?: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
  /** 画布内改图：复用现有 Image API 模型 */
  runEditImage?: EditImageRunner;
  runExpandImage?: (
    originalImageUrl: string,
    targetRatio: string,
    prompt: string,
    config: ApiConfig,
    scale?: number,
    scaleW?: number,
    scaleH?: number,
    resolution?: string,
  ) => Promise<string[] | null>;
  setCroppingNodeId?: React.Dispatch<React.SetStateAction<string | null>>;
  visibleImageConfigs?: ApiConfig[];
  /** 智能扩图模型列表（可含不常用模型，与 NodeContent.expandImageConfigs 对齐） */
  expandImageConfigs?: ApiConfig[];
  /** 【简洁模式】当前是否处于简洁模式；为 true 时单击图片显示上游提示词面板 */
  isCompactMode?: boolean;
  /** 全局 UI 紧凑形态（区别于单节点简洁形态） */
  isCompactUiMode?: boolean;
  /** 【简洁模式】单击图片时的回调 */
  onCompactModeImageClick?: (nodeId: string) => void;
  /** 与右上角「隐图」一致：全局隐藏所有图片输入节点画布预览 */
  hideAllInputImagePreviews?: boolean;
  /** 素材库拖入本节点：按路径解析缩略图 / OSS（与画布空白处拖入一致） */
  resolveMaterialLibraryDrop?: (
    assetPath: string,
    parentPath: string,
  ) => Promise<{
    content: string;
    settingsExtras: Record<string, unknown>;
  } | null>;
  /** 与 AI 绘画节点一致：解析连到本节点的参考图 */
  getConnectedInputImages?: (nodeId: string) => string[];
  getConnectedInputItems?: (
    nodeId: string,
  ) => Array<{
    url: string;
    type: "image" | "video" | "audio";
    assetId?: string;
  }>;
  materialLibraryTree?: MaterialLibraryFolder | null;
  getMaterialLibraryPreviewUrl?: (
    asset: MaterialLibraryAsset,
  ) => Promise<string | null>;
  activeDropdown?: { nodeId: string; type: string } | null;
  setActiveDropdown?: React.Dispatch<
    React.SetStateAction<{ nodeId: string; type: string } | null>
  >;
  /** 画布当前单选节点：用于切换节点时收起本节点工具栏 */
  selectedNodeId?: string | null;
  /** 焦点编辑：本节点为当前选源时加载原图（退出后恢复缩略图） */
  focusEditActiveSourceNodeId?: string | null;
  /** 从画布点选参考图连到本节点（与绘画/会话提示词「+」同一套） */
  onStartCompactRefCanvasPick?: (nodeId: string, mode?: "default" | "oref" | "sref") => void;
  compactRefCanvasPickTargetId?: string | null;
  /** 与右上角「下载」同一套：保存到用户指定下载目录、本地缓存直拷、进度 Toast */
  onDownloadSelected?: (nodeIds?: string[] | Set<string>) => void | Promise<void>;
}


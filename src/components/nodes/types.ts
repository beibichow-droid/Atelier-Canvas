import type { CanvasNode, Connection, HistoryItem, Character, StoryboardShot } from '../../types';
import type { ApiConfig } from '../../config/api.types';

// Re-export types for convenience
export type { CanvasNode as Node, Connection, HistoryItem, Character, StoryboardShot };
export type { ApiConfig };

// 基础节点Props - 所有节点共用
export interface BaseNodeProps {
    node: CanvasNode;
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
}

// 扩展节点Props - 需要更多功能的节点
export interface ExtendedNodeProps extends BaseNodeProps {
    nodes: CanvasNode[];
    connections: Connection[];
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    nodesMap: Map<string, CanvasNode>;
}

// 图片生成节点Props
export interface ImageGenerationNodeProps extends ExtendedNodeProps {
    history: HistoryItem[];
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    setLightboxItem: (item: HistoryItem | null) => void;
    setSettingsOpen: (open: boolean) => void;
    characterLibrary: Character[];
    localCacheServerConnected: boolean;
    localServerConfig: {
        imageSavePath: string;
        videoSavePath: string;
        convertPngToJpg: boolean;
        jpgQuality: number;
    };
}

// 视频生成节点Props
export interface VideoGenerationNodeProps extends ExtendedNodeProps {
    history: HistoryItem[];
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    setLightboxItem: (item: HistoryItem | null) => void;
    setSettingsOpen: (open: boolean) => void;
    characterLibrary: Character[];
}

// 角色/场景描述节点Props
export interface DescriptionNodeProps extends ExtendedNodeProps {
    history: HistoryItem[];
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    setLightboxItem: (item: HistoryItem | null) => void;
    setSettingsOpen: (open: boolean) => void;
}

// 提取角色场景节点Props
export interface ExtractNodeProps extends BaseNodeProps {
    nodes: CanvasNode[];
    connections: Connection[];
    setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    view: { x: number; y: number; zoom: number };
}

// 创建角色节点Props
export interface CreateCharacterNodeProps extends ExtendedNodeProps {
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    characterLibrary: Character[];
    setCharacterLibrary: React.Dispatch<React.SetStateAction<Character[]>>;
}

// 分镜节点Props
export interface StoryboardNodeProps extends ExtendedNodeProps {
    history: HistoryItem[];
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    activeShot: { nodeId: string | null; shotId: string | null };
    setActiveShot: React.Dispatch<React.SetStateAction<{ nodeId: string | null; shotId: string | null }>>;
    frameSelectionRef: React.MutableRefObject<Record<string, number>>;
    setFrameContextMenu: React.Dispatch<React.SetStateAction<{
        visible: boolean;
        x: number;
        y: number;
        nodeId: string | null;
        frame: { url: string; time: number } | null;
    }>>;
}

// 保存到本地节点Props
export interface SaveToLocalNodeProps extends ExtendedNodeProps {
    localCacheServerConnected: boolean;
    localServerConfig: {
        imageSavePath: string;
        videoSavePath: string;
        convertPngToJpg: boolean;
        jpgQuality: number;
    };
}

// 视频输入节点Props
export interface VideoInputNodeProps extends BaseNodeProps {
    setFrameContextMenu: React.Dispatch<React.SetStateAction<{
        visible: boolean;
        x: number;
        y: number;
        nodeId: string | null;
        frame: { url: string; time: number } | null;
    }>>;
}

// 视频预览节点Props
export interface VideoPreviewNodeProps extends BaseNodeProps {
    setLightboxItem: (item: HistoryItem | null) => void;
}

// 小说输入节点Props
export interface NovelInputNodeProps extends BaseNodeProps {
    // 基础props已足够
}

// 文本节点Props
export interface TextNodeProps extends BaseNodeProps {
    // 基础props已足够
}

// 图片输入节点Props
export interface InputImageNodeProps extends BaseNodeProps {
    selectedNodeId: string | null;
}

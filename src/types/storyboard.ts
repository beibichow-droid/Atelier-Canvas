// Storyboard Studio 数据模型类型定义

export interface StrokePoint {
    x: number;
    y: number;
    pressure?: number;
    timestamp: number;
}

export interface DrawingStroke {
    id: string;
    points: StrokePoint[];
    color: string;
    width: number;
    opacity: number;
    tool: 'pen' | 'pencil' | 'brush' | 'eraser';
    timestamp: number;
}

export interface Shot {
    id: string;
    index: number;
    title: string;
    scene: string;
    prompt: string;
    dialogue: string;
    action: string;
    notes: string;
    durationMs: number;
    
    // 参考图片（用于图生图/视频）
    refImages: string[];
    
    // AI生成结果
    resultImage: string | null;
    resultVideo: string | null;
    
    // 手绘内容
    strokes: DrawingStroke[];
    
    // 与现有节点系统的关联
    linkedNodes: {
        imageNodeId?: string;
        videoNodeId?: string;
    };
    
    // 生成状态
    status: {
        image: 'idle' | 'generating' | 'success' | 'error';
        video: 'idle' | 'generating' | 'success' | 'error';
    };
    
    // 元数据
    metadata: {
        created: number;
        modified: number;
        thumbnailCache?: string; // Base64 缓存缩略图
    };
}

export interface StoryboardProject {
    id: string;
    title: string;
    shots: Shot[];
    activeShotId: string | null;
    
    // 显示模式
    mode: 'boards' | 'timeline';
    
    // 项目设置
    settings: {
        fps: number;
        aspectRatio: string; // '16:9', '4:3', '1:1', etc.
        resolution: {
            width: number;
            height: number;
        };
        defaultDuration: number; // 默认镜头时长（毫秒）
    };
    
    // 音频轨道（预留）
    audio?: {
        url: string;
        duration: number;
    };
    
    // 项目元数据
    metadata: {
        created: number;
        modified: number;
        version: string;
    };
}

export interface StoryboardViewState {
    // 画布状态
    canvasZoom: number;
    canvasPan: { x: number; y: number };
    
    // 工具状态
    activeTool: 'pen' | 'pencil' | 'brush' | 'eraser' | 'select' | 'pan';
    brushSettings: {
        size: number;
        color: string;
        opacity: number;
    };
    
    // UI状态
    showGrid: boolean;
    showOnionSkin: boolean;
    onionSkinOpacity: number;
    
    // 面板状态
    inspectorCollapsed: boolean;
    boardStripHeight: number;
    
    // 选择状态
    selectedStrokes: string[];
}

export interface StoryboardHistory {
    past: StoryboardProject[];
    present: StoryboardProject;
    future: StoryboardProject[];
}

// Bridge 接口 - 与现有节点系统集成
export interface StoryboardBridge {
    // 创建隐藏的生成节点
    createImageNode: (shot: Shot) => Promise<string>; // 返回节点ID
    createVideoNode: (shot: Shot) => Promise<string>;
    
    // 更新节点参数
    updateNodePrompt: (nodeId: string, prompt: string) => void;
    updateNodeRefImages: (nodeId: string, images: string[]) => void;
    updateNodeSettings: (nodeId: string, settings: Record<string, any>) => void;
    
    // 触发生成
    triggerGeneration: (nodeId: string) => Promise<void>;
    
    // 监听生成结果
    onGenerationComplete: (nodeId: string, callback: (result: string) => void) => void;
    onGenerationError: (nodeId: string, callback: (error: string) => void) => void;
    
    // 清理节点
    cleanupNode: (nodeId: string) => void;
}

// 导出工具
export interface StoryboardExportOptions {
    format: 'pdf' | 'images' | 'video' | 'json';
    includeNotes: boolean;
    includeDialogue: boolean;
    resolution?: {
        width: number;
        height: number;
    };
    fps?: number;
}

// 快捷键配置
export interface StoryboardShortcuts {
    newShot: string;
    duplicateShot: string;
    deleteShot: string;
    previousShot: string;
    nextShot: string;
    undo: string;
    redo: string;
    toggleMode: string;
    generateImage: string;
    generateVideo: string;
}

// 默认配置
export const DEFAULT_STORYBOARD_PROJECT: Omit<StoryboardProject, 'id' | 'metadata'> = {
    title: '新分镜项目',
    shots: [],
    activeShotId: null,
    mode: 'boards',
    settings: {
        fps: 24,
        aspectRatio: '16:9',
        resolution: {
            width: 1920,
            height: 1080
        },
        defaultDuration: 3000 // 3秒
    }
};

export const DEFAULT_VIEW_STATE: StoryboardViewState = {
    canvasZoom: 1,
    canvasPan: { x: 0, y: 0 },
    activeTool: 'pen',
    brushSettings: {
        size: 3,
        color: '#000000',
        opacity: 1
    },
    showGrid: true,
    showOnionSkin: false,
    onionSkinOpacity: 0.3,
    inspectorCollapsed: false,
    boardStripHeight: 120,
    selectedStrokes: []
};

export const DEFAULT_SHORTCUTS: StoryboardShortcuts = {
    newShot: 'Ctrl+N',
    duplicateShot: 'Ctrl+D',
    deleteShot: 'Delete',
    previousShot: 'ArrowLeft',
    nextShot: 'ArrowRight',
    undo: 'Ctrl+Z',
    redo: 'Ctrl+Y',
    toggleMode: 'Tab',
    generateImage: 'Ctrl+I',
    generateVideo: 'Ctrl+V'
};

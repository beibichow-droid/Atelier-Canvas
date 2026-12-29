export interface VideoTimelineSource {
    id: string;
    kind?: 'video' | 'image';
    url: string;
    /** 画布编辑预览优先使用的小规格视频；导出仍使用 url 原始源。 */
    previewUrl?: string;
    posterUrl?: string;
    fileName: string;
    duration: number;
    width: number;
    height: number;
    assetId?: string;
    sourceNodeId?: string;
    /** 桌面端原始文件路径；预览 URL 可能是 blob/代理地址，合并导出应优先读取原文件。 */
    localFilePath?: string;
}

export interface VideoTimelineClip {
    id: string;
    sourceId: string;
    sourceStart: number;
    sourceEnd: number;
}

export interface VideoTimelineThumbnail {
    time: number;
    url: string;
}

export interface VideoTimelineRestoreGeometry {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface VideoTimelineSettings {
    sources: VideoTimelineSource[];
    clips: VideoTimelineClip[];
    activeClipId: string | null;
    pixelsPerSecond: number;
    workspacePixelsPerSecond?: number;
    currentTime: number;
    previewOpen: boolean;
    muted: boolean;
    objectFit: 'contain' | 'cover';
    fitToViewport: boolean;
    workspaceOpen?: boolean;
    restoreGeometry?: VideoTimelineRestoreGeometry;
}

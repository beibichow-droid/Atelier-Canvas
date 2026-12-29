/**
 * Phase3-A：模型素材传输层类型。
 * CanvasStorageMode（素材长期存哪）与 ApiAssetTransportMode（某次任务怎么发）分离。
 */

/** 与 canvasStorageMode.ts 对齐；此处仅作文档/再导出，避免调用方混淆 */
export type CanvasStorageMode = 'local' | 'oss';

/**
 * 某一次生成任务如何把素材发给模型。
 * 与「素材存在本地还是 OSS」无关：本地存储仍可临时上传 OSS。
 */
export type ApiAssetTransportMode =
    | 'auto'
    | 'direct-file'
    | 'temporary-oss'
    | 'base64';

/** 模型侧真实输入能力（按代码实测登记；不确定标 unknown） */
export type ModelAssetInputType = 'url' | 'multipart' | 'base64' | 'file-id' | 'unknown';

export interface ModelAssetCapability {
    modelId: string;
    /** 展示名 / 系列 */
    label: string;
    inputType: ModelAssetInputType;
    supportsMultipleImages: boolean;
    supportsVideo: boolean;
    requiresPublicUrl?: boolean;
    requiresCompression?: boolean;
    maxFileSize?: number;
    supportedMimeTypes?: string[];
    /**
     * 当前代码真实走的传输路径摘要（勿猜测）。
     * 含关键函数 / 文件位置，便于对照迁移。
     */
    actualTransportNotes: string;
    /** 主要代码位置（相对 src/） */
    codeLocations: string[];
    /** Phase3-A 是否已走统一 prepare + transport */
    migratedPhase3A?: boolean;
}

export type PrepareAssetPurpose =
    | 'image-reference'
    | 'video-reference'
    | 'audio-reference'
    | 'mask'
    | 'other';

export interface PrepareAssetForModelOptions {
    /** 原始引用：local-asset://、assetId、blob:、data:、https、asset.localhost 等 */
    assetRef: string;
    modelId: string;
    purpose?: PrepareAssetPurpose;
    /** 调用方显式请求；默认读全局 ApiAssetTransportMode */
    requestedTransportMode?: ApiAssetTransportMode;
    /** 本地资产提示。图片参考以其公网原图 URL 或 local-asset:// 标识为准。 */
    assetId?: string;
    /**
     * 仅用于失效 blob 恢复 / 与画布映射对齐。
     * 禁止用 sourceNode.id 抢先读盘旧文件（换图一致性）。
     */
    assetIdHints?: string[];
    /** 可选：上游节点，供 resolveOriginalImageBlobForGenApi 同源选项 */
    sourceNode?: unknown;
    nodes?: unknown[];
    /** 视频：禁止为「检查」而读入 JS Blob */
    allowReadVideoBlob?: boolean;
}

/**
 * 统一准备结果。禁止写入 React state / 节点长期字段。
 * 有磁盘文件时优先 local-file，勿提前读成 Blob。
 */
export type PreparedModelAsset =
    | {
          type: 'local-file';
          assetId: string;
          absolutePath: string;
          mimeType: string;
          size: number;
      }
    | {
          type: 'url';
          assetId?: string;
          url: string;
          temporary: boolean;
          expiresAt?: number;
          cleanupToken?: string;
          objectKey?: string;
      }
    | {
          type: 'blob';
          blob: Blob;
          fileName: string;
          mimeType: string;
          /** 活 blob 优先于旧磁盘文件时标记 */
          liveDisplayBlob?: boolean;
          assetId?: string;
      }
    | {
          type: 'base64';
          dataUrl: string;
          mimeType: string;
      }
    | {
          type: 'file-id';
          fileId: string;
      };

/** 临时 OSS：不得混用普通 remoteUrl / 节点主展示地址 */
export interface TemporaryOssUploadResult {
    url: string;
    objectKey?: string;
    temporary: true;
    expiresAt?: number;
    cleanupToken?: string;
}

/** manifest 可选临时恢复元数据（带过期；禁止当长期展示源） */
export type ManifestTemporaryOssRestore = TemporaryOssUploadResult & {
    /** 仅恢复用，过期后忽略 */
    recordedAt: number;
};

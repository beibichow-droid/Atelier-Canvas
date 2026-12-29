/**
 * 文字编辑功能 - 类型定义
 */

/**
 * AI识别的文字区域（无ID，只有位置和文字）
 * bbox 保留给下游改图提示词使用，侧栏 UI 不再展示框选/旋转。
 */
export interface DetectedRegion {
  text: string;           // 识别出的文字
  bbox: {                 // 边界框（相对坐标 0-1）
    x: number;
    y: number;
    width: number;
    height: number;
    rotation?: number;    // 旋转角度（度数，可选；兼容旧草稿）
  };
}

/**
 * 可编辑的文字区域（识别后自动全部纳入编辑列表）
 */
export interface SelectedRegion {
  id: string;              // 唯一ID，如 "text_001"
  displayId: number;       // 显示用ID，如 1, 2, 3
  originalText: string;    // 原始文字
  newText: string;         // 修改后的文字
  bbox: {                  // 边界框（传给下游，UI 不再编辑）
    x: number;
    y: number;
    width: number;
    height: number;
    rotation?: number;
  };
  originalBbox: {          // 原始边界框（兼容旧草稿）
    x: number;
    y: number;
    width: number;
    height: number;
  };
  isModified: boolean;     // 是否被修改
}

/**
 * 图像尺寸类型
 */
export type ImageSize = '1K' | '2K' | '4K';

/**
 * 文字编辑配置（保存在节点设置中）
 */
export interface TextEditSettings {
  detectedRegions: DetectedRegion[];
  selectedRegions: SelectedRegion[];
  generatedImageUrl: string | null;
  selectedLLMModel: string;
  selectedImageModel: string;
  imageSize: ImageSize;
  inputQuality: number;
}

/**
 * 文字编辑数据（传递给下游AI绘画节点）
 */
export interface TextEditData {
  originalImage: string;  // 原始图片的 base64 或 URL
  modifications: Array<{
    originalText: string;
    newText: string;
    bbox: {
      x: number;
      y: number;
      width: number;
      height: number;
      rotation?: number;
    };
  }>;
}

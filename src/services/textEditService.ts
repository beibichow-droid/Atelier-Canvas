/**
 * 文字编辑服务
 * 使用现有画布的 API 配置
 */
import { DetectedRegion, SelectedRegion, ImageSize } from '../types/textEdit';
import { normalizeB64JsonFieldToDataUrl } from '../utils/helpers';

// 模型ID映射
const MODEL_ID_MAP: Record<string, string> = {
  'comfly-gemini-3-thinking': 'gemini-3-pro-preview-thinking-128',
  'comfly-gemini-3-flash': 'gemini-3-flash-preview',
  'comfly-nano-banana': 'nano-banana',
  'comfly-nano-banana-2': 'nano-banana-2',
};

// 默认OCR识别提示词
const DEFAULT_OCR_PROMPT = `你是一个专业的OCR文字识别助手。请分析图片中的所有文字区域。

要求：
1. 识别图片中所有可见的文字
2. 按完整语义单元分割（标题、句子、列表项等）
3. 返回每个文字区域的边界框坐标（相对坐标0-1）

返回JSON格式：
{
  "regions": [
    {
      "text": "识别出的文字",
      "bbox": { "x": 0.1, "y": 0.1, "width": 0.3, "height": 0.08 }
    }
  ]
}

注意：
- x, y 是左上角坐标（相对于图片宽高的比例，0-1之间）
- width, height 是区域宽高（相对于图片宽高的比例）
- 只返回JSON，不要其他文字`;

/**
 * 压缩图片
 */
export async function compressImage(
  base64: string,
  maxSize: number = 500,
  quality: number = 0.7
): Promise<{ base64: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let { width, height } = img;

      if (width > maxSize || height > maxSize) {
        const ratio = Math.min(maxSize / width, maxSize / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }

      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('无法创建Canvas上下文'));
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);
      const compressed = canvas.toDataURL('image/jpeg', quality).split(',')[1];

      resolve({ base64: compressed, width, height });
    };
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = `data:image/png;base64,${base64}`;
  });
}

/**
 * 生成蒙版图片
 */
export function generateMask(
  imageWidth: number,
  imageHeight: number,
  selectedRegions: SelectedRegion[]
): string {
  const canvas = document.createElement('canvas');
  canvas.width = imageWidth;
  canvas.height = imageHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建Canvas上下文');

  ctx.fillStyle = 'black';
  ctx.fillRect(0, 0, imageWidth, imageHeight);

  ctx.fillStyle = 'white';
  for (const region of selectedRegions) {
    ctx.fillRect(
      region.bbox.x * imageWidth,
      region.bbox.y * imageHeight,
      region.bbox.width * imageWidth,
      region.bbox.height * imageHeight
    );
  }

  return canvas.toDataURL('image/png').split(',')[1];
}

/**
 * 构建修改提示词
 */
export function buildEditPrompt(modifications: SelectedRegion[]): string {
  const changes = modifications
    .filter(m => m.isModified)
    .map(m => `将"${m.originalText}"改为"${m.newText}"`)
    .join('；');

  return `严格按照蒙版白色区域修改图片中的文字：${changes}。
重要规则：
1. 只修改蒙版白色区域内的文字，黑色区域保持完全不变
2. 即使其他位置有相同的文字，也不要修改
3. 保持原有字体风格、大小和排版不变`;
}

/**
 * 解析LLM返回的文字区域
 */
export function parseTextRegions(response: string): DetectedRegion[] {
  try {
    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return [];

    const data = JSON.parse(jsonMatch[0]);
    if (!data.regions || !Array.isArray(data.regions)) return [];

    return data.regions.map((r: any) => ({
      text: r.text || '',
      bbox: {
        x: Number(r.bbox?.x) || 0,
        y: Number(r.bbox?.y) || 0,
        width: Number(r.bbox?.width) || 0.1,
        height: Number(r.bbox?.height) || 0.05,
      },
    }));
  } catch (error) {
    console.error('解析文字区域失败:', error);
    return [];
  }
}

/**
 * 计算智能适配比例
 */
function calculateSmartAspectRatio(width: number, height: number): string {
  const gcd = (a: number, b: number): number => {
    return b === 0 ? a : gcd(b, a % b);
  };

  const divisor = gcd(width, height);
  return `${width / divisor}:${height / divisor}`;
}

/**
 * 调用LLM识别图片中的文字区域
 */
export async function analyzeTextRegions(
  imageBase64: string,
  mimeType: string,
  modelId: string,
  apiKey: string,
  baseUrl: string
): Promise<DetectedRegion[]> {
  if (!apiKey) {
    throw new Error('请先配置 API Key');
  }

  const apiModelName = MODEL_ID_MAP[modelId] || modelId;

  const messages = [
    { role: 'system', content: DEFAULT_OCR_PROMPT },
    {
      role: 'user',
      content: [
        { type: 'text', text: '请识别这张图片中的所有文字区域' },
        { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } }
      ]
    }
  ];

  const payload = {
    model: apiModelName,
    messages,
    stream: false,
    temperature: 0.3,
    response_format: { type: 'json_object' }
  };

  const response = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`文字识别失败 (${response.status}): ${err}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;

  if (!content) {
    throw new Error('LLM未返回识别结果');
  }

  const regions = parseTextRegions(content);
  return regions;
}

/**
 * 生成修改后的图片
 */
export async function generateEditedImage(
  imageBase64: string,
  mimeType: string,
  imageWidth: number,
  imageHeight: number,
  modifications: SelectedRegion[],
  inputQuality: number = 0.7,
  imageModel: string = 'comfly-nano-banana-2',
  outputSize: ImageSize = '2K',
  apiKey: string,
  baseUrl: string,
  onProgress?: (progress: number, status: string) => void
): Promise<string> {
  if (!apiKey) {
    throw new Error('请先配置 API Key');
  }

  const modifiedRegions = modifications.filter(m => m.isModified);
  if (modifiedRegions.length === 0) {
    throw new Error('没有需要修改的文字');
  }

  const compressed = await compressImage(imageBase64, 10000, inputQuality);
  const maskBase64 = generateMask(compressed.width, compressed.height, modifiedRegions);
  const prompt = buildEditPrompt(modifiedRegions);
  const aspectRatio = calculateSmartAspectRatio(compressed.width, compressed.height);
  const apiModelName = MODEL_ID_MAP[imageModel] || imageModel;

  onProgress?.(10, '正在生成...');

  const formData = new FormData();
  formData.append('model', apiModelName);
  formData.append('prompt', prompt);
  formData.append('aspect_ratio', aspectRatio);
  formData.append('image_size', outputSize);

  const base64ToBlob = (base64: string, type: string): Blob => {
    const byteCharacters = atob(base64);
    const byteNumbers = new Array(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i);
    }
    const byteArray = new Uint8Array(byteNumbers);
    return new Blob([byteArray], { type });
  };

  const imageBlob = base64ToBlob(compressed.base64, mimeType);
  formData.append('image', imageBlob, 'image.png');

  const maskBlob = base64ToBlob(maskBase64, 'image/png');
  formData.append('mask', maskBlob, 'mask.png');

  const response = await fetch(`${baseUrl}/v1/images/edits`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`
    },
    body: formData
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`图片生成失败 (${response.status}): ${err}`);
  }

  const data = await response.json();
  onProgress?.(100, '生成完成');

  if (data.data?.[0]?.url) {
    return data.data[0].url;
  } else if (data.data?.[0]?.b64_json) {
    return normalizeB64JsonFieldToDataUrl(String(data.data[0].b64_json));
  }

  throw new Error('API未返回图片数据');
}

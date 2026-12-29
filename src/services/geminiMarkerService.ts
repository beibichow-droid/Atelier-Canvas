/**
 * Gemini 标记分析服务
 * 用于 AI 自动分析图片标记点的内容
 * 使用现有的 Chat API 实现
 */

import type { ImageMarker } from '../types';
import type { ApiConfig } from '../config/api.types';
import { ApiService } from './api.service';

// 语言类型
export type Language = 'en' | 'zh';

// 全局 API 配置（从外部注入）
let globalApiConfigs: ApiConfig[] = [];
let globalApiKey: string = '';

/**
 * 初始化 API 配置
 * 需要在应用启动时调用
 */
export function initGeminiMarkerService(configs: ApiConfig[], apiKey: string) {
    globalApiConfigs = configs;
    globalApiKey = apiKey;
}

/**
 * 获取 Chat 模型配置
 */
function getChatModelConfig(): ApiConfig | null {
    // 优先使用 Gemini 3 Pro
    let config = globalApiConfigs.find(c => c.id === 'gemini-3-pro' && c.type === 'Chat');
    
    // 如果没有，使用任意 Chat 模型
    if (!config) {
        config = globalApiConfigs.find(c => c.type === 'Chat');
    }
    
    return config || null;
}

/**
 * 调用 Chat API 进行分析
 */
async function callChatAPI(prompt: string, imageBase64?: string): Promise<string> {
    const config = getChatModelConfig();
    
    if (!config) {
        console.warn('[GeminiMarker] 未找到可用的 Chat 模型配置');
        return '';
    }
    
    const apiService = new ApiService('https://ai.comfly.chat', globalApiKey, globalApiConfigs);
    
    try {
        // 构建消息
        const messages: Array<{
            role: 'user' | 'assistant' | 'system';
            content: string | Array<{ type: string; text?: string; image_url?: { url: string } }>;
        }> = [];
        
        if (imageBase64) {
            // 包含图片的消息
            messages.push({
                role: 'user',
                content: [
                    {
                        type: 'image_url',
                        image_url: { url: imageBase64 }
                    },
                    {
                        type: 'text',
                        text: prompt
                    }
                ]
            });
        } else {
            // 纯文本消息
            messages.push({
                role: 'user',
                content: prompt
            });
        }
        
        const response = await apiService.chatCompletion({
            model: config.id,
            messages: messages,
            max_tokens: 500
        });
        
        if (response.success && response.data?.choices?.[0]?.message?.content) {
            return response.data.choices[0].message.content.trim();
        }
        
        console.error('[GeminiMarker] API 响应格式错误:', response);
        return '';
    } catch (error) {
        console.error('[GeminiMarker] API 调用失败:', error);
        return '';
    }
}

/**
 * 分析图片整体主题（第1层）
 * @param imageUrl 图片 URL 或 base64
 * @param language 语言
 * @returns 主题标签（如"平衡车"）
 */
export async function analyzeImageSubject(
    imageUrl: string,
    language: Language = 'zh'
): Promise<string> {
    try {
        const langInstruction = language === 'zh' ? 'Chinese (Simplified)' : 'English';
        const prompt = `
Identify the single main subject of this image.
Return ONLY a short noun (1-2 words) in ${langInstruction} (e.g., "${language === 'zh' ? '儿童平衡车' : 'Balance Bike'}", "${language === 'zh' ? '跑鞋' : 'Running Shoe'}").
Do NOT include prefixes like "Subject:" or "Image:". Just the noun.
        `.trim();
        
        console.log('[GeminiMarker] 分析图片主题:', imageUrl.substring(0, 50));
        
        const result = await callChatAPI(prompt, imageUrl);
        
        if (result) {
            // 清理结果，移除可能的前缀
            const cleaned = result
                .replace(/^(Subject|Image|主题|图片)[:：]\s*/i, '')
                .replace(/^["']|["']$/g, '')
                .trim();
            
            return cleaned || (language === 'zh' ? '图片主体' : 'Image Subject');
        }
        
        return language === 'zh' ? '图片主体' : 'Image Subject';
    } catch (error) {
        console.error('[GeminiMarker] 分析主题失败:', error);
        return language === 'zh' ? '图片' : 'Image';
    }
}

/**
 * 分析图片区域（第2层和第3层）
 * @param imageUrl 图片 URL 或 base64
 * @param x 相对 X 坐标（0-100）
 * @param y 相对 Y 坐标（0-100）
 * @param language 语言
 * @returns 部件名称和细节描述
 */
export async function analyzeImageRegion(
    imageUrl: string,
    x: number,
    y: number,
    language: Language = 'zh'
): Promise<{ part: string; detail: string }> {
    try {
        const langInstruction = language === 'zh' ? 'Chinese (Simplified)' : 'English';
        
        const prompt = `
Analyze the visual element at relative coordinates X:${Math.round(x)}%, Y:${Math.round(y)}% of this image.
Provide two levels of detail in ${langInstruction}.

1. "part": The functional component name (e.g., "Seat", "Handlebar"). 
   CRITICAL: Return ONLY the noun. Do NOT include prefixes like "Part:", "Category:", "部件：".
2. "detail": The specific visual characteristic (e.g., "Red Anchor Pattern", "Metal Texture"). 
   CRITICAL: Return ONLY the noun/phrase. Do NOT include prefixes like "Detail:", "Pattern:", "细节：".

Return the result as a valid JSON object with keys "part" and "detail".
Example: {"part": "Seat", "detail": "Red Anchor Pattern"}
        `.trim();
        
        console.log('[GeminiMarker] 分析区域:', { x, y, url: imageUrl.substring(0, 50) });
        
        const result = await callChatAPI(prompt, imageUrl);
        
        if (result) {
            try {
                // 尝试解析 JSON
                const json = JSON.parse(result);
                return {
                    part: json.part || (language === 'zh' ? '部件' : 'Part'),
                    detail: json.detail || (language === 'zh' ? '细节描述' : 'Detail Description')
                };
            } catch (e) {
                // 如果不是 JSON，尝试从文本中提取
                console.warn('[GeminiMarker] 响应不是 JSON，尝试解析文本:', result);
                
                // 简单的文本解析
                const partMatch = result.match(/part[":：\s]+([^,}\n]+)/i);
                const detailMatch = result.match(/detail[":：\s]+([^,}\n]+)/i);
                
                return {
                    part: partMatch?.[1]?.trim().replace(/^["']|["']$/g, '') || (language === 'zh' ? '部件' : 'Part'),
                    detail: detailMatch?.[1]?.trim().replace(/^["']|["']$/g, '') || (language === 'zh' ? '细节描述' : 'Detail Description')
                };
            }
        }
        
        return {
            part: language === 'zh' ? '部件' : 'Part',
            detail: language === 'zh' ? '细节描述' : 'Detail Description'
        };
    } catch (error) {
        console.error('[GeminiMarker] 分析区域失败:', error);
        return {
            part: language === 'zh' ? '区域' : 'Region',
            detail: language === 'zh' ? '内容' : 'Content'
        };
    }
}

export {
    buildMarkerPrompt,
    resolveMarkerInstruction,
    isMarkerPlaceholderLabel,
} from '../utils/markerMask';

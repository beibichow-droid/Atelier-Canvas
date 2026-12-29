import { stripChatAgentReasoningMarkup } from './chatAgentReferenceSemantics';

/**
 * 对话可见正文：剥模型思考标签，再清 Agent「执行内容：…」元数据。
 * 不要按行首「提示词：」或行长裁剪——那会误删用户索要的 MJ / 绘画提示词正文。
 */
export function sanitizeAgentChatContent(content: string): string {
    return stripChatAgentReasoningMarkup(String(content || ''))
        .replace(/(?:\n)?执行内容：[\s\S]*?(?=\n## |\s*$)/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

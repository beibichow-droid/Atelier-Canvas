import type { CanvasNode } from '../types';

/** Keep saved conversations readable after the experimental workflow node is removed. */
export function normalizeRetiredCanvasNode(node: CanvasNode): CanvasNode {
    if (String(node.type) !== 'harness-node') return node;
    const settings = { ...node.settings };
    const state = settings.harness as { messages?: Array<{ role?: string; text?: string }> } | undefined;
    const messages = Array.isArray(state?.messages) ? state.messages : [];
    const transcript = messages.filter(m => m && typeof m.text === 'string').map(m => `${m.role === 'user' ? '用户' : '助手'}：\n${m.text}`).join('\n\n');
    const text = [transcript, node.prompt?.trim() ? `草稿：\n${node.prompt}` : ''].filter(Boolean).join('\n\n')
        || (typeof settings.outputContent === 'string' ? settings.outputContent : '') || node.content || '';
    delete settings.harness;
    delete settings._executeTrigger;
    return { ...node, type: 'text-node', nodeName: `${node.nodeName || '对话'}（记录）`, content: text, prompt: '',
        isGenerating: false, errorMsg: undefined,
        settings: { ...settings, text, textNodeComposerOpen: false } };
}

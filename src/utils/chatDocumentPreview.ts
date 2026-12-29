/** DOCX 在隔离阅读页中渲染；文档内容不获得应用脚本和网络权限。 */
export async function renderChatWordDocument(blob: Blob): Promise<{ html: string; width: number }> {
    const { renderAsync } = await import('docx-preview');
    const body = document.createElement('div');
    const styles = document.createElement('div');
    await renderAsync(await blob.arrayBuffer(), body, styles, {
        useBase64URL: true,
        renderAltChunks: false,
        ignoreLastRenderedPageBreak: false,
    });
    body.querySelectorAll('script, iframe, object, embed, form, link, meta').forEach(node => node.remove());
    body.querySelectorAll('a').forEach(node => node.removeAttribute('href'));
    const pages = Array.from(body.querySelectorAll<HTMLElement>('section.docx'));
    if (!pages.length) throw new Error('无法生成 Word 页面');
    const width = Math.max(...pages.map(page => {
        const value = parseFloat(page.style.width);
        return Number.isFinite(value) ? value * (page.style.width.endsWith('pt') ? 4 / 3 : 1) : 794;
    })) + 96;
    return {
        width,
        html: `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">${styles.innerHTML}<style>html{color-scheme:dark}html,body{margin:0;background:#080808}.docx-wrapper{padding:48px;gap:24px;background:transparent;width:max-content;min-width:100%;box-sizing:border-box}.docx-wrapper>section.docx{color-scheme:light;background:white;color:#111;margin:0;box-shadow:0 1px 4px #0004;flex-shrink:0}a{pointer-events:none}</style></head><body>${body.innerHTML}</body></html>`,
    };
}
import { assetStore } from './assetStore';
import { extractLocalSkillDocumentText } from './localSkillDocumentRead';
import { readLocalSkillRecord, writeLocalSkillRecord } from './localSkillSessionDb';

type DocumentSource = { name: string; content?: string; _documentAssetId?: string };

/** 原件属于会话数据，不进入可清理的素材缓存；事务提交后才允许发布附件。 */
export async function saveChatDocumentSource(id: string, blob: Blob): Promise<void> {
    try {
        await writeLocalSkillRecord(`document-source:${id}`, blob);
    } catch {
        throw new Error('原文件未能保存，附件尚未添加。请检查本地存储空间后重试。');
    }
}

export async function readChatDocumentSource(file: DocumentSource): Promise<Blob | null> {
    const id = await chatDocumentSourceId(file);
    let storageError: unknown;
    const stored = await readLocalSkillRecord<Blob>(`document-source:${id}`).catch(error => {
        storageError = error;
        return undefined;
    });
    if (stored) return stored;
    // 兼容已经保存到素材库的附件，打开时迁入会话存储；迁移失败仍可阅读现有原件。
    const legacy = await assetStore.getAssetBlob(id);
    if (legacy) {
        await saveChatDocumentSource(id, legacy).catch(() => undefined);
        return legacy;
    }
    if (storageError) throw new Error('本地文档存储暂时无法读取，请重新打开阅读器后重试。');
    return null;
}

/** 旧消息没有原件 ID，以文件名和正文生成稳定键，补选一次后重开仍能阅读。 */
export async function chatDocumentSourceId(file: DocumentSource): Promise<string> {
    if (file._documentAssetId) return file._documentAssetId;
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${file.name}\0${file.content || ''}`));
    return `chat_document_${Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

export async function restoreChatWordSource(file: DocumentSource, original: File): Promise<Blob> {
    const accepted = /\.pdf$/i.test(file.name) ? /\.pdf$/i : /\.(docx|docm|dotx|dotm)$/i;
    if (!accepted.test(original.name)) throw new Error('请选择对应格式的文档原文件');
    if (original.size > 20 * 1024 * 1024) throw new Error('原文件超过 20MB，请先缩小文件后重试');
    const content = await extractLocalSkillDocumentText(original.name, new Uint8Array(await original.arrayBuffer()));
    if (!file.content || content.replace(/\s+/g, '') !== file.content.replace(/\s+/g, '')) {
        throw new Error('所选文件正文与这个附件不一致，请选择对应的原文件');
    }
    await saveChatDocumentSource(await chatDocumentSourceId(file), original);
    return original;
}

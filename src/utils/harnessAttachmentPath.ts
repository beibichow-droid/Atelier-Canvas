/** 对话图片附件在工作区里的副本位置（Harness 发消息时保存，生图参考也按这个路径记录）。 */
export const HARNESS_ATTACHMENT_DIR = 'inputs/attachments';

export function harnessAttachmentRelPath(file: { _assetId?: string; _ossRemoteUrl?: string; url?: string; content?: string; name?: string; type?: string }, index: number): string {
    const key = file._assetId || file._ossRemoteUrl || file.url || (file.content || '').slice(0, 256) || `${index}`;
    let hash = 5381;
    for (let i = 0; i < key.length; i += 1) hash = ((hash * 33) ^ key.charCodeAt(i)) >>> 0;
    const raw = (String(file.name || '').split(/[\/]/).pop() || '').replace(/[<>:"|?*\u0000-\u001f]/g, '_').trim();
    const match = /^(.*?)(\.[a-z0-9]{2,5})?$/i.exec(raw);
    const stem = (match?.[1] || `image-${index + 1}`).slice(0, 60);
    const ext = match?.[2] || `.${(file.type || 'image/png').split('/')[1]?.replace('jpeg', 'jpg') || 'png'}`;
    return `${HARNESS_ATTACHMENT_DIR}/${stem}-${hash.toString(36)}${ext}`;
}

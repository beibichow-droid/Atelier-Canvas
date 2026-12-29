import { expect, it, vi } from 'vitest';
import { resolveChatAttachmentPreviewAfterSave, saveChatMediaBlobLocally } from '../../../utils/chatLocalMedia';
import { localSkillPathExists, readLocalSkillImageFile, writeLocalSkillBlob } from '../../../utils/localSkillWorkspace';
import { appendChatAttachmentFiles, type ChatPanelAttachmentFile } from '../../../components/panels/chatAttachmentFiles';
import { persistableMessages, workspaceAudioContext } from '../../../app/studioShell/studioHomeChatMessages';
import { toLocalSkillHistory } from '../../../app/studioShell/studioHomeLocalSkillMessages';
import { workspaceAudioAttachment, workspaceImageAttachment } from '../workspaceChatReference';
import { toDiskFile } from '../workspaceDiskFiles';

vi.mock('../../../utils/localSkillWorkspace', { spy: true });
vi.mock('../../../utils/chatLocalMedia', { spy: true });

it('uses the original URL for a project image and keeps its cover as the preview', async () => {
    const file = { ...toDiskFile('场景/厨房/平面图.png')!, name: '厨房',
        mediaUrl: 'https://assets.example/images/floor-plan.png', thumbUrl: 'https://assets.example/thumbnails/floor-plan.webp' };
    const attachment = await workspaceImageAttachment('D:/project', file, 1);
    expect(attachment).toMatchObject({ displayName: '厨房', name: '平面图.png', type: 'image/png', isImage: true, url: file.mediaUrl, preview: file.thumbUrl });
    expect(readLocalSkillImageFile).not.toHaveBeenCalled();
});

it('keeps the local original when the project only has a cloud cover', async () => {
    const file = { ...toDiskFile('场景/厨房/平面图.png')!, mediaUrl: 'https://assets.example/thumbnails/floor-plan.webp' };
    const original = new File(['original'], '平面图.png', { type: 'image/png' });
    vi.mocked(readLocalSkillImageFile).mockResolvedValueOnce(original);
    vi.mocked(saveChatMediaBlobLocally).mockResolvedValueOnce('original-id');
    vi.mocked(resolveChatAttachmentPreviewAfterSave).mockResolvedValueOnce('http://asset.localhost/preview_original-id.jpg');
    const attachment = await workspaceImageAttachment('D:/project', file, 1);
    expect(readLocalSkillImageFile).toHaveBeenCalledWith('D:/project', file.relPath);
    expect(saveChatMediaBlobLocally).toHaveBeenCalledWith(original, original, 1);
    expect(attachment).toMatchObject({ isImage: true, _assetId: 'original-id', preview: 'http://asset.localhost/preview_original-id.jpg' });
    expect(attachment.url).toBeUndefined();
});

it('adds an uploaded audio file, saves its original bytes, and restores the path for future turns', async () => {
    const source = new File(['original wave bytes'], '旁白.wav');
    let files: ChatPanelAttachmentFile[] = [];
    await appendChatAttachmentFiles([source], 0, update => { files = typeof update === 'function' ? update(files) : update; }, { allowAudio: true });
    expect(files).toEqual([source]);
    expect(files[0].isAudio).toBe(true);
    vi.mocked(writeLocalSkillBlob).mockImplementationOnce(async (root, path, blob) => ({ toRel: path, toAbs: `${root}/${path}`, bytes: blob.size }));
    const audio = await workspaceAudioAttachment('D:/project', files[0], 'message-1', 1);
    expect(audio).toMatchObject({ name: '旁白.wav', type: 'audio/wav', workspaceAudioPath: expect.stringMatching(/^inputs\/attachments\/旁白-.+\.wav$/) });
    expect(writeLocalSkillBlob).toHaveBeenCalledWith('D:/project', audio.workspaceAudioPath, source);
    const [restored] = persistableMessages([{ id: 'message-1', role: 'user', content: '', timestamp: 1, files: [audio] }]);
    expect(restored.files?.[0].workspaceAudioPath).toBe(audio.workspaceAudioPath);
    expect(toLocalSkillHistory([restored])[0].content).toBe(workspaceAudioContext([audio]));
    expect(workspaceAudioContext([audio])).toContain(audio.workspaceAudioPath);
});

it('references an existing project audio file without copying it', async () => {
    const file = toDiskFile('outputs/audio/音乐.flac')!;
    vi.mocked(localSkillPathExists).mockResolvedValueOnce(true);
    vi.mocked(writeLocalSkillBlob).mockClear();
    expect(await workspaceAudioAttachment('D:/project', file, 'message-2', 1)).toEqual({
        name: '音乐.flac', type: 'audio/flac', workspaceAudioPath: 'outputs/audio/音乐.flac',
    });
    expect(writeLocalSkillBlob).not.toHaveBeenCalled();
});

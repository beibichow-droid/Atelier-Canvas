import { describe, expect, it } from 'vitest';
import { changeMotionChannel, createMotionDraft, createMotionTask, mergeMotionHistory, motionDraftFromHistory, motionTaskView } from './studioMotionControl';
import type { HistoryItem } from '../../types';

describe('standalone motion transfer', () => {
    it('renders a returned motion video as video before history writeback, including extensionless URLs', () => {
        const node = createMotionTask({ ...createMotionDraft(), image: 'data:image/png;base64,test', videoUrl: 'https://test.invalid/input.mp4' }, 'result');
        const url = 'https://media.example/kling/result-token?signature=test';
        node.content = url;
        node.isGenerating = false;
        const result = motionTaskView(node);
        expect(result).toMatchObject({ running: false, entries: [{ mediaType: 'video', originalUrl: url, thumbnailUrl: '' }] });
        // Older versions may already have persisted the incorrect image classification.
        node.settings = { ...node.settings, generationVersions: [{ ...result!.entries[0], mediaType: 'image', thumbnailUrl: url }] };
        expect(motionTaskView(node)?.entries[0]).toMatchObject({ mediaType: 'video', originalUrl: url, thumbnailUrl: '' });
    });
    it('requires both source media before preparing a task', () => {
        expect(() => createMotionTask(createMotionDraft(), 'task')).toThrow('角色图');
        expect(() => createMotionTask({ ...createMotionDraft(), image: 'data:image/png;base64,test' }, 'task')).toThrow('动作视频');
    });
    it('passes both media and all parameters to the existing adapter without canvas connections', () => {
        const draft = { ...createMotionDraft(), image: 'data:image/png;base64,test', videoUrl: 'https://test.invalid/action.mp4', orientation: 'video' as const, keepSound: 'no' as const, watermark: true, useHosting: true };
        const node = createMotionTask(draft, 'tool-task');
        expect(node.id).toBe('tool-task');
        expect(node.type).toBe('motion-control');
        expect(node.prompt?.length).toBeGreaterThan(0);
        expect(node.settings).toMatchObject({ klingImages: [{ url: draft.image }], klingVideoUrl: draft.videoUrl, klingMotionControlCharacterOrientation: 'video', klingVideoKeepSound: 'no', klingMotionControlWatermarkEnabled: true, genUseAliyunOss: true });
        expect(draft.prompt).toBe('');
    });
    it('keeps the version while changing channel and prevents the unsupported Fal 4K route', () => {
        const draft = { ...createMotionDraft(), model: 'kling-v3', quality: '4k' as const };
        const fal = changeMotionChannel(draft, 'fal');
        expect(fal.model).toBe('kling-v3-fal');
        expect(fal.quality).toBe('pro');
        expect(changeMotionChannel(fal, 'platform').model).toBe('kling-v3');
        expect(draft.quality).toBe('4k');
    });
    it('reuses the automatically hosted video URL instead of uploading its File again', () => {
        const file = new File(['video'], 'motion.mp4', { type: 'video/mp4' });
        const draft = { ...createMotionDraft(), image: 'data:image/png;base64,test', videoFile: file, videoUrl: 'https://oss.invalid/motion.mp4' };
        const node = createMotionTask(draft, 'hosted');
        expect(node.settings?.klingVideoUrl).toBe(draft.videoUrl);
        expect(node.settings?.klingVideoFile).toBeUndefined();
        expect(createMotionTask({ ...draft, videoUrl: '' }, 'local', 'blob:local').settings?.klingVideoFile).toBe(file);
    });
    it('keeps a submitted task live until its shared history reaches a terminal state', () => {
        const node = createMotionTask({ ...createMotionDraft(), image: 'data:image/png;base64,test', videoUrl: 'https://test.invalid/action.mp4' }, 'task');
        const record = { id: 'job', sourceNodeId: 'task', type: 'video', status: 'generating', progress: 35 } as HistoryItem;
        expect(motionTaskView(node, record)?.running).toBe(true);
        const completed = motionTaskView(node, { ...record, status: 'completed', url: 'https://test.invalid/result.mp4' });
        expect(completed?.running).toBe(false);
        expect(completed?.entries[0].originalUrl).toBe('https://test.invalid/result.mp4');
        expect(motionTaskView(node, { ...record, status: 'failed', errorMsg: '服务暂不可用' })).toMatchObject({ running: false, error: '服务暂不可用' });
    });
    it('keeps the hosted video when a later memory copy only has the poster', () => {
        const disk = { id: 'job', type: 'video', time: '', status: 'completed', progress: 100, modelName: 'kling', url: 'https://cdn.example/videos/job.mp4', originalUrl: 'https://cdn.example/videos/job.mp4', _ossRemoteUrl: 'https://cdn.example/videos/job.mp4', motionRecipe: { image: 'https://cdn.example/role.jpg', videoPoster: 'https://cdn.example/move.jpg' } } as HistoryItem;
        const memory = { ...disk, url: 'https://cdn.example/thumbnails/job-poster-list.webp', originalUrl: undefined, _ossRemoteUrl: undefined, motionRecipe: undefined, prompt: '跳舞' };
        const merged = mergeMotionHistory(disk, memory);
        expect(merged.originalUrl).toBe(disk.originalUrl);
        expect(merged._ossRemoteUrl).toBe(disk._ossRemoteUrl);
        expect(merged.motionRecipe?.image).toBe('https://cdn.example/role.jpg');
        expect(motionDraftFromHistory(merged).image).toBe('https://cdn.example/role.jpg');
        expect(motionDraftFromHistory(merged).prompt).toBe('跳舞');
    });
});

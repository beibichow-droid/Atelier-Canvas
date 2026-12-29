import { expect, it } from 'vitest';
import { formatInputImageResolutionLabel, formatPreviewNodeHeaderSizeLabel, formatNodeNameLabelDisplay,
    isDefaultPreviewNodeTitle, resolveCanonicalNodeHeaderLabel, resolveDenseOverviewHeaderLabel, resolveInputImageHeaderKind, resolveInputImageHeaderLabel } from '../nodeTitleLabels';

it.each(['3072x5504', '3072×5504', '3072 X 5504'])('formats resolution %s', value => {
    expect(formatInputImageResolutionLabel(value)).toBe('3072 × 5504');
});
it('accepts legacy dimensions and falls back from invalid data', () => {
    expect(formatPreviewNodeHeaderSizeLabel({ width: 4096, height: 2048 }, '')).toBe('4096 × 2048');
    expect(formatPreviewNodeHeaderSizeLabel({ width: -1, height: 0 }, '1024x768')).toBe('1024 × 768');
    expect(formatPreviewNodeHeaderSizeLabel(null, null)).toBe('');
});
it('truncates Unicode by codepoints and preserves empty-name fallback', () => {
    expect(formatNodeNameLabelDisplay('😀😀😀😀😀😀😀😀😀')).toBe('😀😀😀😀😀😀😀😀...');
    expect(formatNodeNameLabelDisplay('')).toBe('未命名节点');
});
it('keeps workflow/custom/numbered titles and folds automatic filenames', () => {
    for (const nodeName of ['首帧', '尾帧', '当前帧', 'Image_10', '我的角色']) {
        expect(resolveInputImageHeaderLabel({ content: 'blob:x', nodeName })).toBe(nodeName);
    }
    expect(resolveInputImageHeaderLabel({ content: 'blob:x', nodeName: 'photo.png' })).toBe('Image');
    expect(resolveInputImageHeaderLabel({ content: '', nodeName: '上传' })).toBe('Upload');
});
it('resolves media hints without requesting original images', () => {
    expect(resolveInputImageHeaderKind({ content: '' })).toBe('empty');
    expect(resolveInputImageHeaderKind({ content: 'blob:x', settings: { mediaType: 'audio' } })).toBe('audio');
    expect(resolveInputImageHeaderKind({ content: 'thumb.jpg', settings: { _ossRemoteUrl: 'https://example.test/videos/a.mp4' } })).toBe('video');
});
it('overview stubs reuse the short header badge', () => {
    expect(resolveDenseOverviewHeaderLabel({ type: 'input-image', content: 'blob:x', nodeName: 'photo.png' })).toBe('图片');
    expect(resolveDenseOverviewHeaderLabel({ type: 'gen-image', nodeName: '绘画' })).toBe('图片');
    expect(resolveDenseOverviewHeaderLabel({ type: 'gen-image', nodeName: '场景主视觉稿件名称' })).toBe('场景主视觉稿件名...');
    expect(resolveDenseOverviewHeaderLabel({ type: 'text-node' })).toBe('文本');
    expect(resolveDenseOverviewHeaderLabel({ type: 'director-3d', nodeName: '机位' })).toBe('3D导演台');
    expect(resolveDenseOverviewHeaderLabel({ type: 'director-3d', settings: { smartBuild: true } })).toBe('智能搭建');
    expect(resolveDenseOverviewHeaderLabel({ type: 'preview', nodeName: '预览与拼图' })).toBe('');
    expect(resolveDenseOverviewHeaderLabel({ type: 'preview', nodeName: '预览与拼图_2' })).toBe('');
    expect(resolveDenseOverviewHeaderLabel({ type: 'preview', nodeName: '海报拼版' })).toBe('海报拼版');
});
it('hides the default preview title and keeps a renamed one', () => {
    expect(isDefaultPreviewNodeTitle('预览与拼图')).toBe(true);
    expect(isDefaultPreviewNodeTitle('预览与拼图_12')).toBe(true);
    expect(isDefaultPreviewNodeTitle(undefined)).toBe(true);
    expect(isDefaultPreviewNodeTitle('主视觉')).toBe(false);
});
it('canonical names do not overwrite numbered or user names', () => {
    expect(resolveCanonicalNodeHeaderLabel({ type: 'gen-image', nodeName: '绘画' })).toBe('Image');
    expect(resolveCanonicalNodeHeaderLabel({ type: 'gen-image', nodeName: '图片_3' })).toBe('图片_3');
    expect(resolveCanonicalNodeHeaderLabel({ type: 'gen-image', nodeName: '场景' })).toBeNull();
    expect(resolveCanonicalNodeHeaderLabel({ type: 'gen-music', nodeName: '音乐' })).toBe('Audio');
    expect(resolveCanonicalNodeHeaderLabel({ type: 'gen-speech', nodeName: '语音' })).toBe('Audio');
});

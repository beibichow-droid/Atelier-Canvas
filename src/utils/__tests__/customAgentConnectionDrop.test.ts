import { describe, expect, it } from 'vitest';
import {
    isCustomAgentMediaSource,
    resolveCustomAgentDropInputType,
} from '../customAgentConnectionDrop';

describe('resolveCustomAgentDropInputType', () => {
    it('图片松在 Agent 任意区域时接入引用媒体', () => {
        expect(resolveCustomAgentDropInputType({ type: 'input-image' }, 'agent_user_input')).toBe(
            'default',
        );
    });

    it('由 mediaType 标记的音视频节点接入引用媒体', () => {
        expect(
            isCustomAgentMediaSource({
                type: 'unknown',
                settings: { mediaType: 'video' },
            }),
        ).toBe(true);
    });

    it('文字松在 Agent 非专用区域时默认接入用户需求', () => {
        expect(resolveCustomAgentDropInputType({ type: 'text-node' }, 'default')).toBe(
            'agent_user_input',
        );
    });

    it('非媒体命中元提示词行时保留显式输入类型', () => {
        expect(
            resolveCustomAgentDropInputType({ type: 'text-node' }, 'agent_meta_prompt'),
        ).toBe('agent_meta_prompt');
    });

    it('Agent 输出松在节点主体时接入用户需求', () => {
        expect(resolveCustomAgentDropInputType({ type: 'custom-agent' }, 'default')).toBe(
            'agent_user_input',
        );
    });
});

import { describe, expect, it } from 'vitest';
import { isCanvasNodeCreationOnlyRequest } from './canvasChatAgentNodeCreation';

describe('canvas node creation requests', () => {
    it.each([
        '帮我给Image_5 创建一个下游节点',
        '给 Image_5 新建下游生图节点，不要运行生成',
        '只创建一个视频节点，先不要生成',
        '给选中的图片添加一个下游文字节点',
        '给 Image_5 创建一个生成图片节点，不自动生成',
        '给 Image_5 创建一个下游节点，提示词为“生成一只猫咪在夕阳下的海报”',
        '给 Image_5 创建一个下游节点，提示词为生成一只猫咪在夕阳下的海报',
    ])('recognizes an edit without authorizing generation: %s', (text) => {
        expect(isCanvasNodeCreationOnlyRequest(text)).toBe(true);
    });

    it.each([
        '看看画布有什么内容',
        '帮我设计一张猫咪海报',
        '给 Image_5 创建下游节点并生成一张海报',
        '创建一个视频节点，然后运行',
        '不要创建下游节点，只看看图片',
        '为什么创建下游节点没有成功',
        '创建一个表格节点',
    ])('leaves other requests on the existing path: %s', (text) => {
        expect(isCanvasNodeCreationOnlyRequest(text)).toBe(false);
    });
});

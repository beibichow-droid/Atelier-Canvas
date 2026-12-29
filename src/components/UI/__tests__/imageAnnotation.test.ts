import { describe, expect, it } from 'vitest';
import type { ImageAnnotationElement } from '../../../utils/imageAnnotationTypes';
import {
    annotationElementHitTest,
    eraseAnnotationElementsAtPoint,
    imageAnnotationDocumentsEqual,
} from '../../../utils/imageAnnotation';

describe('imageAnnotation', () => {
    const elements: ImageAnnotationElement[] = [
        {
            id: 'stroke',
            type: 'stroke',
            color: '#f00',
            width: 4,
            points: [
                { x: 10, y: 10 },
                { x: 50, y: 10 },
            ],
        },
        {
            id: 'rect',
            type: 'rectangle',
            color: '#f00',
            x: 100,
            y: 100,
            width: 50,
            height: 40,
            strokeWidth: 4,
            dash: 5,
        },
        {
            id: 'text',
            type: 'text',
            color: '#f00',
            x: 200,
            y: 120,
            text: '我的文本',
            fontSize: 24,
        },
    ];

    it('命中自由画笔线段', () => {
        expect(annotationElementHitTest(elements[0], { x: 30, y: 12 }, 3)).toBe(true);
        expect(annotationElementHitTest(elements[0], { x: 30, y: 30 }, 3)).toBe(false);
    });

    it('命中矩形边缘但不命中中心', () => {
        expect(annotationElementHitTest(elements[1], { x: 125, y: 101 }, 3)).toBe(true);
        expect(annotationElementHitTest(elements[1], { x: 125, y: 120 }, 3)).toBe(false);
    });

    it('支持命中多行文字的第二行', () => {
        const multiline: ImageAnnotationElement = {
            id: 'multiline',
            type: 'text',
            color: '#f00',
            x: 20,
            y: 30,
            text: '第一行\n第二行',
            fontSize: 20,
        };
        expect(annotationElementHitTest(multiline, { x: 35, y: 54 }, 2)).toBe(true);
        expect(annotationElementHitTest(multiline, { x: 35, y: 82 }, 2)).toBe(false);
    });

    it('橡皮按命中删除完整矢量元素', () => {
        const next = eraseAnnotationElementsAtPoint(elements, { x: 30, y: 10 }, 4);
        expect(next.map((element) => element.id)).toEqual(['rect', 'text']);
    });

    it('比较文档内容而不是数组引用', () => {
        expect(imageAnnotationDocumentsEqual(elements, [...elements])).toBe(true);
        expect(imageAnnotationDocumentsEqual(elements, elements.slice(1))).toBe(false);
    });
});

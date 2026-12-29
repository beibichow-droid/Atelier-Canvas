import type { ImgHTMLAttributes } from 'react';

/** 画布 <img> 解码优先级：选中/编辑 eager+high，其余 lazy+low 减轻 WebView2 解码排队 */
export type CanvasImageLoadingProps = Pick<
    ImgHTMLAttributes<HTMLImageElement>,
    'loading' | 'decoding'
> & {
    /** DOM 小写属性；React 18 不识别 camelCase fetchPriority，须用 fetchpriority */
    fetchpriority?: 'high' | 'low' | 'auto';
};

export function getCanvasImageLoadingProps(preferEager = false): CanvasImageLoadingProps {
    return {
        loading: preferEager ? 'eager' : 'lazy',
        decoding: 'async',
        fetchpriority: preferEager ? 'high' : 'low',
    };
}

import { useLayoutEffect, useRef, useState } from 'react';

/** 容器内容宽度（排等高行用）。拖动分隔条时随 ResizeObserver 更新。 */
export function useElementWidth<T extends HTMLElement>() {
    const ref = useRef<T>(null);
    const [width, setWidth] = useState(0);
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        const measure = () => setWidth(Math.floor(el.clientWidth));
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);
    return [ref, width] as const;
}

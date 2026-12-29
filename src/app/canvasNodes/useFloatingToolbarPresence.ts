import { useEffect, useState } from 'react';

/** 只为刚关闭的工具栏保留 160ms，供顶部浮层播放退场动画。 */
export function useFloatingToolbarPresence(visible: boolean): boolean {
    const [mounted, setMounted] = useState(visible);

    useEffect(() => {
        if (visible) {
            setMounted(true);
            return undefined;
        }
        if (!mounted) return undefined;
        const timer = window.setTimeout(() => setMounted(false), 160);
        return () => window.clearTimeout(timer);
    }, [visible, mounted]);

    return visible || mounted;
}

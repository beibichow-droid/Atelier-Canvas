import { useEffect, useState } from 'react';
import {
    isGenerationVisualAutoDegraded,
    subscribeGenerationVisualDensity,
} from '../utils/canvasNodeGeneratingVisual';

/** ≥6 个生成中节点时自动降为静态占位，避免粒子/毛玻璃把空闲 FPS 打穿。 */
export function useGenerationVisualAutoDegraded(): boolean {
    const [degraded, setDegraded] = useState(isGenerationVisualAutoDegraded);
    useEffect(() => {
        return subscribeGenerationVisualDensity((next) => {
            setDegraded(next);
        });
    }, []);
    return degraded;
}

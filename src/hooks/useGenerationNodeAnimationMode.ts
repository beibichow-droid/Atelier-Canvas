import { useSyncExternalStore } from 'react';
import {
    getGenerationNodeAnimationMode,
    subscribeGenerationNodeAnimationMode,
} from '../utils/canvasNodeGeneratingVisual';
import type { GenerationNodeAnimationMode } from '../utils/generationNodeAnimationMode';

export function useGenerationNodeAnimationMode(): GenerationNodeAnimationMode {
    return useSyncExternalStore(
        subscribeGenerationNodeAnimationMode,
        getGenerationNodeAnimationMode,
        getGenerationNodeAnimationMode,
    );
}

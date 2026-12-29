import { useEffect, useRef, useState } from 'react';
import { useAgentRuntimeApproval } from '../../stores/agentRuntimeApprovalStore';
import { taskRuntimeStore, useGlobalGeneratingVersion } from '../../stores/taskRuntimeStore';
import type { DesktopPetLinkMode } from './desktopPetStore';
import type { PetMood } from './desktopPetRuntime';

const SUCCESS_HOLD_MS = 2800;
const FAILED_HOLD_MS = 3600;

export function useDesktopPetMood(linkMode: DesktopPetLinkMode): PetMood {
    const version = useGlobalGeneratingVersion();
    const approval = useAgentRuntimeApproval();
    const [hold, setHold] = useState<{ mood: 'success' | 'failed'; until: number } | null>(null);
    const wasGenerating = useRef(false);

    useEffect(() => {
        if (linkMode === 'off') {
            wasGenerating.current = false;
            setHold(null);
            return;
        }
        const generating = taskRuntimeStore.hasActiveGeneratingTasks();
        if (generating) {
            wasGenerating.current = true;
            setHold(null);
            return;
        }
        if (!wasGenerating.current) return;
        wasGenerating.current = false;
        const terminal = taskRuntimeStore.getLatestTerminalSnapshot();
        if (terminal?.status === 'failed') {
            setHold({ mood: 'failed', until: Date.now() + FAILED_HOLD_MS });
        } else if (terminal?.status === 'completed') {
            setHold({ mood: 'success', until: Date.now() + SUCCESS_HOLD_MS });
        }
    }, [linkMode, version]);

    useEffect(() => {
        if (!hold) return;
        const wait = Math.max(0, hold.until - Date.now());
        const timer = window.setTimeout(() => setHold(null), wait);
        return () => window.clearTimeout(timer);
    }, [hold]);

    if (linkMode === 'off') return 'idle';
    if (taskRuntimeStore.hasActiveGeneratingTasks()) return 'generating';
    if (linkMode === 'all' && approval) return 'waiting';
    if (hold && hold.until > Date.now()) return hold.mood;
    return 'idle';
}

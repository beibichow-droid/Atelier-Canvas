import { useEffect, useState } from 'react';
import { createProjectIOProgress } from './projectIOProgress';

export function useProjectIOProgress() {
    // App 只持有稳定命令，进度快照由浮层订阅，避免逐次唤醒画布装配。
    const [controller] = useState(() => createProjectIOProgress());
    useEffect(() => () => controller.dispose(), [controller]);
    return controller;
}

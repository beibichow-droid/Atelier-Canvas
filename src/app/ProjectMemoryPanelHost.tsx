import { memo, useEffect, useState, type ComponentProps } from 'react';
import { useIsProjectMemoryPanelOpen } from '../stores/projectMemoryPanelStore';
import { lazyWithRetry } from './lazyWithRetry';
import { MountWhen } from './lazyDeferredUi';

const LazyProjectMemoryPanel = lazyWithRetry(() => import('../components/Canvas/CanvasProjectMemoryPanel'));
type Props = ComponentProps<typeof LazyProjectMemoryPanel>;

/** Load on first use, then retain the existing panel state across close/reopen. */
export const ProjectMemoryPanelHost = memo(function ProjectMemoryPanelHost(props: Props) {
    const open = useIsProjectMemoryPanelOpen();
    const [opened, setOpened] = useState(open);
    useEffect(() => { if (open) setOpened(true); }, [open]);
    return <MountWhen show={open || opened}><LazyProjectMemoryPanel {...props} /></MountWhen>;
});

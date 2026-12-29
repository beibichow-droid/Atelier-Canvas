import { memo, type ComponentProps } from 'react';
import { closeRhAppLibraryPanel, useLibraryPanelOpen } from '../stores/libraryPanelStore';
import { LazyRhAppLibrarySidebar, MountWhen } from './lazyDeferredUi';

type Props = Omit<ComponentProps<typeof LazyRhAppLibrarySidebar>, 'isOpen' | 'onClose'>;
export const RhAppLibraryPanelHost = memo(function RhAppLibraryPanelHost(props: Props) {
    const open = useLibraryPanelOpen('rh');
    return <MountWhen show={open}><LazyRhAppLibrarySidebar {...props} isOpen={open} onClose={closeRhAppLibraryPanel} /></MountWhen>;
});

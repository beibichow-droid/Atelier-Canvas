import { memo, type ComponentProps } from 'react';
import { closeKlingSubjectsPanel, useLibraryPanelOpen } from '../stores/libraryPanelStore';
import { LazyKlingSubjectsSidebar, MountWhen } from './lazyDeferredUi';

type Props = Omit<ComponentProps<typeof LazyKlingSubjectsSidebar>, 'isOpen' | 'onClose'>;
export const KlingSubjectsPanelHost = memo(function KlingSubjectsPanelHost(props: Props) {
    const open = useLibraryPanelOpen('kling');
    return <MountWhen show={open}><LazyKlingSubjectsSidebar {...props} isOpen={open} onClose={closeKlingSubjectsPanel} /></MountWhen>;
});

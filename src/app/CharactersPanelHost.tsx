import { memo, type ComponentProps } from 'react';
import { closeCharactersPanel, useIsCharactersOpen } from '../stores/charactersPanelStore';
import { LazyCharactersSidebar, MountWhen } from './lazyDeferredUi';

type Props = Omit<ComponentProps<typeof LazyCharactersSidebar>, 'isOpen' | 'onClose'>;

/** Only visibility is owned here; character data and mutations retain their existing owners. */
export const CharactersPanelHost = memo(function CharactersPanelHost(props: Props) {
    const open = useIsCharactersOpen();
    return (
        <MountWhen show={open}>
            <LazyCharactersSidebar {...props} isOpen={open} onClose={closeCharactersPanel} />
        </MountWhen>
    );
});

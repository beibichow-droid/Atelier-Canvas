import { memo, useEffect, useSyncExternalStore, type ComponentProps } from 'react';
import { MountWhen, LazySkillToWorkflowModal } from './lazyDeferredUi';
import type { SkillWorkflowSession } from './externalInput/skillWorkflowSession';
import type { SkillToWorkflowResult } from '../services/skillToWorkflow.service';

type Props = Pick<ComponentProps<typeof LazySkillToWorkflowModal>, 'isDark' | 'apiConfigs' | 'chatModel' | 'globalApiKey' | 'onError'> & {
    session: SkillWorkflowSession;
    onCreateWorkflow: (result: SkillToWorkflowResult, isCurrent: () => boolean) => void | Promise<void>;
};

export const SkillToWorkflowHost = memo(function SkillToWorkflowHost({ session, onCreateWorkflow, onError, ...props }: Props) {
    const current = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
    useEffect(() => () => session.close(), [session]);
    if (!current) return null;
    const isCurrent = () => session.isCurrent(current);
    return <MountWhen show>
        <LazySkillToWorkflowModal {...props} key={current.id} isOpen initialText={current.initialText}
            onClose={() => session.close(current)}
            onError={message => { if (isCurrent()) onError(message); }}
            onCreateWorkflow={async result => {
                if (!isCurrent()) return;
                await onCreateWorkflow(result, isCurrent);
                if (isCurrent()) session.close(current);
            }} />
    </MountWhen>;
});

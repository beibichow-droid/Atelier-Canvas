import { SmartEditEditor } from './SmartEditEditor';
import { useSmartEditSession } from './store';

export function SmartEditHost() {
    const session = useSmartEditSession();
    if (!session) return null;
    return <SmartEditEditor session={session} />;
}

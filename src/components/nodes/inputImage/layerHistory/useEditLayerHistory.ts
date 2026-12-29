import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { mediaIdentity } from '../media/mediaDocument';
import { createEditLayerHistoryStore, getEditLayerHistoryStore } from './editLayerHistoryStore';
import { createEditLayerCommands, type EditLayerPorts } from './createEditLayerCommands';

export function useEditLayerHistory(p: EditLayerPorts) {
    const latest = useRef(p);
    useLayoutEffect(() => { latest.current = p; });
    const store = useMemo(() => p.document ? getEditLayerHistoryStore(p.document) : createEditLayerHistoryStore(), [p.document]);
    const media = mediaIdentity(p.node), id = p.node.id;
    const channel = useMemo(() => ({ subscribe: (callback: () => void) => store.subscribe(id, callback), read: () => store.read(id, media) }), [store, id, media]);
    const state = useSyncExternalStore(channel.subscribe, channel.read, channel.read);
    const commands = useMemo(() => createEditLayerCommands(() => latest.current, store), [store]);
    useLayoutEffect(() => { store.reconcile(p.node); }, [store, p.node]);
    useLayoutEffect(() => commands.endOpacityGesture, [commands, id, media]);
    return { ...state, ...commands };
}

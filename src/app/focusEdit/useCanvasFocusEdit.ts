import { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { loadFocusEditSettings, saveFocusEditSettings } from '../../utils/focusEditSettings';
import { requestCompactGenPromptAutoOpen } from '../../utils/compactGenPromptAutoOpen';
import { createFocusEditSession } from './focusEditSession';
import { createFocusEditActions } from './createFocusEditActions';
import { defaultFocusEditIO, type FocusEditIO, type FocusEditPorts } from './focusEditPorts';

type Snap = { genNodeId: string; t: number } | null;
type Props = Omit<FocusEditPorts, 'modelId' | 'platformGroup' | 'active' | 'io' | 'openPrompt'> & {
    selectNode: Dispatch<SetStateAction<string | null>>;
    resumePrompt: Dispatch<SetStateAction<Snap>>;
    registerPrompt: (nodeId: string, active: boolean) => void;
    io?: FocusEditIO;
    preferences?: { load: typeof loadFocusEditSettings; save: typeof saveFocusEditSettings };
};
export function useCanvasFocusEdit(props: Props) {
    const [session] = useState(createFocusEditSession);
    const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
    const [settings, setSettings] = useState(() => (props.preferences?.load ?? loadFocusEditSettings)()), settingsRef = useRef(settings);
    const [focusEditPromptOpenSnap, setPromptOpenSnap] = useState<Snap>(null);
    const active = useRef(false), propsRef = useRef(props); propsRef.current = props;
    const portsRef = useRef<FocusEditPorts>(null!);
    portsRef.current = { ...props, ...settings, active: active.current, io: props.io ?? defaultFocusEditIO,
        openPrompt(targetId, mode) {
            const p = propsRef.current, snap = { genNodeId: targetId, t: Date.now() };
            if (mode !== 'refresh') { p.selectNode(targetId); p.resumePrompt(snap); }
            if (mode === 'explicit') { p.registerPrompt(targetId, true); setPromptOpenSnap(snap); }
            requestCompactGenPromptAutoOpen(targetId);
        } };
    const actions = useMemo(() => createFocusEditActions(session, () => ({ ...portsRef.current, ...settingsRef.current, active: active.current })), [session]);
    useLayoutEffect(() => {
        active.current = true;
        const off = props.document.subscribe(() => { session.dismiss(); setPromptOpenSnap(null); });
        return () => { active.current = false; off(); session.dismiss(); };
    }, [session, props.document]);
    useLayoutEffect(() => {
        const target = session.getSnapshot().targetId;
        if (target && !props.nodes.some(node => node.id === target && node.type === 'gen-image')) session.dismiss();
        session.prune(new Set(props.nodes.map(node => node.id)));
    }, [session, props.nodes]);
    const setModel = useCallback((modelId: string) => {
        const next = { ...settingsRef.current, modelId };
        settingsRef.current = next; setSettings(next); (propsRef.current.preferences?.save ?? saveFocusEditSettings)(next);
    }, []);
    const setPlatformGroup = useCallback((platformGroup: string) => {
        const next = { ...settingsRef.current, platformGroup };
        settingsRef.current = next; setSettings(next); (propsRef.current.preferences?.save ?? saveFocusEditSettings)(next);
    }, []);
    return { ...actions, state, focusEditPromptOpenSnap, modelId: settings.modelId, platformGroup: settings.platformGroup, setModel, setPlatformGroup };
}

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode, type ComponentProps } from 'react';
import { CanvasHelpPanel } from '../components/UI/CanvasHelpPanel';

const CanvasHelpContext = createContext<{ expanded: boolean; toggle: () => void; close: () => void } | null>(null);

/** 每个应用实例独立拥有帮助状态；子树由调用方传入，切换不重渲染 App 装配层。 */
export function CanvasHelpProvider({ children }: { children: ReactNode }) {
    const [expanded, setExpanded] = useState(false);
    const toggle = useCallback(() => setExpanded(value => !value), []);
    const close = useCallback(() => setExpanded(false), []);
    const value = useMemo(() => ({ expanded, toggle, close }), [expanded, toggle, close]);
    return <CanvasHelpContext.Provider value={value}>{children}</CanvasHelpContext.Provider>;
}

export function useCanvasHelpState() {
    return useContext(CanvasHelpContext);
}

/** 只让帮助面板订阅展开状态，浮层装配不订阅。 */
export function CanvasHelpPanelHost(props: Omit<ComponentProps<typeof CanvasHelpPanel>, 'isExpanded' | 'onClose'>) {
    const state = useCanvasHelpState();
    return <CanvasHelpPanel {...props} isExpanded={state?.expanded ?? false} onClose={state?.close} />;
}
import { expect, it, vi } from 'vitest';
import { createTopNavbarActionsForwarder, type TopNavbarActions } from '../topNavbarActionsStore';
import { toCanvasViewportHeaderWireActions } from '../../app/sidebar/toCanvasViewportHeaderActions';
import { CONNECTION_FLOW_DEFAULTS } from '../connectionFlowAppearance';

it('forwards flow settings through the existing header bus to the latest owner', () => {
    const first = vi.fn(), next = vi.fn();
    const actions = toCanvasViewportHeaderWireActions({ setConnectionFlowSettings: first } as never);
    const latest = { current: actions as TopNavbarActions };
    const forwarder = createTopNavbarActionsForwarder(latest);
    forwarder.onConnectionFlowSettingsChange!(CONNECTION_FLOW_DEFAULTS);
    expect(first).toHaveBeenCalledWith(CONNECTION_FLOW_DEFAULTS);
    latest.current = { ...latest.current, onConnectionFlowSettingsChange: next };
    forwarder.onConnectionFlowSettingsChange!({ ...CONNECTION_FLOW_DEFAULTS, speed: 2 });
    expect(next).toHaveBeenCalledWith({ ...CONNECTION_FLOW_DEFAULTS, speed: 2 });
    expect(first).toHaveBeenCalledTimes(1);
});

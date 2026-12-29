import { beforeEach, describe, expect, it } from 'vitest';
import {
    closeProductionCenter,
    getProductionCenterState,
    openProductionCenter,
    resetProductionCenterForTests,
} from '../productionCenterStore';
import { openProductionHistoryPanel } from '../productionHistoryPanelOpenStore';
import { openProductionRecipePanel } from '../productionRecipePanelOpenStore';
import { openProductionTriggerPanel } from '../productionTriggerPanelOpenStore';

describe('productionCenterStore', () => {
    beforeEach(resetProductionCenterForTests);

    it('旧任务记录、模板和自动运行入口统一回到开始', () => {
        openProductionHistoryPanel('run-1');
        expect(getProductionCenterState()).toMatchObject({ open: true, tab: 'current', focusRunId: 'run-1' });

        openProductionRecipePanel('recipe-1');
        expect(getProductionCenterState()).toMatchObject({ open: true, tab: 'current', focusRecipeId: 'recipe-1' });

        openProductionTriggerPanel();
        expect(getProductionCenterState()).toMatchObject({ open: true, tab: 'current' });
    });

    it('preserves focus targets and closes the whole center', () => {
        openProductionCenter('current', { runId: 'run-2' });
        openProductionCenter('permissions');
        expect(getProductionCenterState()).toMatchObject({ tab: 'permissions', focusRunId: 'run-2' });
        closeProductionCenter();
        expect(getProductionCenterState().open).toBe(false);
    });
});

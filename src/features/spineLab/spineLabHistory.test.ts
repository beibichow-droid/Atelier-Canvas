import { expect, it } from 'vitest';
import { planHistoryPersistence } from '../../app/history/historyPersistencePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import type { HistoryItem } from '../../types';
import { emptySpineProject } from './spineLab';

it('keeps the editable Spine recipe when history is compacted, and persists recipe-only edits', () => {
    const item: HistoryItem = { id: 'spine-history', type: 'image', status: 'completed', time: '', url: '', _assetId: 'pose-original', thumbnailUrl: 'data:image/png;base64,AA==', studioTool: 'spine-lab',
        spineLab: { project: emptySpineProject(), clipId: 'walk', time: .5, animate: true } };
    expect(packHistoryForClosedPanelMemory([item])[0]).toMatchObject({ studioTool: 'spine-lab', spineLab: item.spineLab, _assetId: 'pose-original' });
    expect(planHistoryPersistence([item], [{ ...item, spineLab: { ...item.spineLab!, time: .8 } }]).changed).toBe(true);
});

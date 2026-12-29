import { expect, it } from 'vitest';
import { atMentionNavItemKey, buildAtMentionNavItems, filterAtMentionConnectors, filterAtMentionConnected } from '../atMentionDropdownNav';

const connectors = [{ id: 'photoshop', name: 'Photoshop', token: '@Photoshop', icon: null, searchText: 'PS Adobe 修图' }];
const base = { categoryView: null, connectedNodes: [{ position1Based: 1, mediaType: 'image' as const, nodeName: '参考图' }], folderCategories: [{ id: 'people', label: '人物', count: 1 }], assetItems: [], searchQuery: '', connectors };

it('keeps reference, connector and folder rows in the same order as keyboard navigation', () => {
    expect(buildAtMentionNavItems(base).map(atMentionNavItemKey)).toEqual(['conn-1', 'connector-photoshop', 'folder-people']);
    expect(buildAtMentionNavItems({ ...base, connectors: [] }).map(atMentionNavItemKey)).toEqual(['conn-1', 'folder-people']);
});

it('finds Photoshop by name, PS alias and Chinese keyword without matching unrelated queries', () => {
    for (const query of ['Photoshop', 'PHOTOSHOP', 'ps', '修图']) expect(filterAtMentionConnectors(connectors, query)).toEqual(connectors);
    expect(filterAtMentionConnectors(connectors, 'Blender')).toEqual([]);
});

it('keeps connector rows out of media folder contents', () => {
    expect(buildAtMentionNavItems({ ...base, categoryView: 'people' }).map(atMentionNavItemKey)).toEqual(['back']);
});

it('searches by media type and its ordinal without changing slot identities', () => {
    const refs = (['video', 'image', 'audio', 'image'] as const).map((mediaType, index) => ({
        mediaType, position1Based: index + 1, nodeName: `素材${index + 1}`,
    }));
    expect(filterAtMentionConnected(refs, '@图片1').map(item => item.position1Based)).toEqual([2]);
    expect(filterAtMentionConnected(refs, '图片2').map(item => item.position1Based)).toEqual([4]);
    expect(filterAtMentionConnected(refs, '音频1').map(item => item.position1Based)).toEqual([3]);
});

import { expect, it } from 'vitest';
import { collectionCardHostZIndex } from '../CollectionFolderLayer';

it('raises only the dragged or last-clicked collection, not the whole stack layer', () => {
    expect(collectionCardHostZIndex(false, false)).toBe(10);
    expect(collectionCardHostZIndex(false, true)).toBe(15);
    expect(collectionCardHostZIndex(true, true)).toBe(100);
});

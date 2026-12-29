import { describe, expect, it } from 'vitest';
import type { MaterialLibraryAsset, MaterialLibraryFolder } from '../../config/materialLibrary';
import {
    buildMaterialBreadcrumbs,
    collectMaterialBrowseView,
    dispatchMaterialLibraryBrowseEffects,
    folderHasListMatch,
    initialMaterialLibraryBrowseState,
    materialLibraryBrowseReducer,
    mergeFavoriteAssets,
    remapFavoritePaths,
} from './materialLibraryBrowse';

const asset = (name: string, path: string, kind: MaterialLibraryAsset['kind'] = 'image'): MaterialLibraryAsset => ({
    id: path,
    name,
    path,
    kind,
});

const folder = (
    name: string,
    path: string,
    extras?: Partial<MaterialLibraryFolder>
): MaterialLibraryFolder => ({
    id: path,
    name,
    path,
    children: extras?.children ?? [],
    assets: extras?.assets ?? [],
});

const tree = folder('root', 'D:/lib', {
    children: [
        folder('收藏', 'D:/lib/收藏', { assets: [asset('keep.png', 'D:/lib/收藏/keep.png')] }),
        folder('角色', 'D:/lib/角色', {
            assets: [asset('hero.png', 'D:/lib/角色/hero.png'), asset('theme.mp3', 'D:/lib/角色/theme.mp3', 'audio')],
            children: [folder('近景', 'D:/lib/角色/近景', { assets: [asset('close.png', 'D:/lib/角色/近景/close.png')] })],
        }),
        folder('场景', 'D:/lib/场景', { assets: [asset('street.mp4', 'D:/lib/场景/street.mp4', 'video')] }),
    ],
});

describe('material library browse reducer', () => {
    it('normalizes folder clicks into drill / back / preview without mixing concerns', () => {
        const opened = materialLibraryBrowseReducer(initialMaterialLibraryBrowseState(), {
            type: 'openFolder',
            path: 'D:/lib/角色',
        });
        expect(opened).toEqual({ drillPath: 'D:/lib/角色', previewAsset: null });

        const previewed = materialLibraryBrowseReducer(opened, { type: 'selectAsset', asset: tree.children[1].assets[0] });
        expect(previewed.previewAsset?.path).toBe('D:/lib/角色/hero.png');
        expect(previewed.drillPath).toBe('D:/lib/角色');

        const closed = materialLibraryBrowseReducer(previewed, { type: 'closePreview' });
        expect(closed.previewAsset).toBeNull();
        expect(closed.drillPath).toBe('D:/lib/角色');

        const back = materialLibraryBrowseReducer(closed, { type: 'backToFolders' });
        expect(back).toEqual({ drillPath: null, previewAsset: null });
    });

    it('dispatches folder selection as a side effect, not inside the reducer', () => {
        const selected: Array<string | null> = [];
        dispatchMaterialLibraryBrowseEffects({ type: 'openFolder', path: 'D:/lib/场景' }, {
            selectFolder: (path) => selected.push(path),
        });
        dispatchMaterialLibraryBrowseEffects({ type: 'backToParent', parentPath: 'D:/lib/角色' }, {
            selectFolder: (path) => selected.push(path),
        });
        dispatchMaterialLibraryBrowseEffects({ type: 'backToFolders' }, {
            selectFolder: (path) => selected.push(path),
        });
        expect(selected).toEqual(['D:/lib/场景', 'D:/lib/角色', null]);
    });
});

describe('material library browse view', () => {
    it('shows directly imported root assets and filters them without hiding folders', () => {
        const withRootAssets = { ...tree, assets: [asset('root.png', 'D:/lib/root.png'), asset('root.mp3', 'D:/lib/root.mp3', 'audio')] };
        const view = collectMaterialBrowseView({ tree: withRootAssets, drillPath: null, searchTerms: [], kindFilter: 'audio', favoritePaths: new Set() });
        expect(view.assets.map(({ asset, parentPath }) => [asset.name, parentPath])).toEqual([['root.mp3', 'D:/lib']]);
        expect(view.folders.map((folder) => folder.name)).toEqual(['角色']);
    });

    it('keeps favorites inside moved folders and does not touch similarly named siblings', () => {
        const paths = new Set(['D:/lib/角色/hero.png', 'D:/lib/角色/近景/close.png', 'D:/lib/角色2/other.png']);
        expect([...remapFavoritePaths(paths, 'D:/lib/角色', 'D:/lib/人物', true)]).toEqual([
            'D:/lib/人物/hero.png', 'D:/lib/人物/近景/close.png', 'D:/lib/角色2/other.png',
        ]);
        expect([...remapFavoritePaths(paths, 'D:/lib/角色', null, true)]).toEqual(['D:/lib/角色2/other.png']);
        expect(remapFavoritePaths(paths, 'missing', null, true)).toBe(paths);
    });
    it('keeps the root as a folder list and only reveals assets after drill-down', () => {
        const root = collectMaterialBrowseView({
            tree,
            drillPath: null,
            searchTerms: [],
            kindFilter: 'all',
            favoritePaths: new Set(),
        });
        expect(root.isDrillDown).toBe(false);
        expect(root.folders.map((item) => item.name)).toEqual(['收藏', '角色', '场景']);
        expect(root.assets).toEqual([]);

        const drilled = collectMaterialBrowseView({
            tree,
            drillPath: 'D:/lib/角色',
            searchTerms: [],
            kindFilter: 'all',
            favoritePaths: new Set(),
        });
        expect(drilled.isDrillDown).toBe(true);
        expect(drilled.folders.map((item) => item.name)).toEqual(['近景']);
        expect(drilled.assets.map((item) => item.asset.name)).toEqual(['hero.png', 'theme.mp3']);
        expect(buildMaterialBreadcrumbs(tree, 'D:/lib/角色/近景').map((crumb) => crumb.name)).toEqual(['角色', '近景']);
    });

    it('flattens search across folders and filters by media kind', () => {
        const search = collectMaterialBrowseView({
            tree,
            drillPath: 'D:/lib/角色',
            searchTerms: ['hero'],
            kindFilter: 'all',
            favoritePaths: new Set(),
        });
        expect(search.isSearching).toBe(true);
        expect(search.assets.map((item) => item.asset.path)).toEqual(['D:/lib/角色/hero.png']);

        const videos = collectMaterialBrowseView({
            tree,
            drillPath: null,
            searchTerms: [],
            kindFilter: 'video',
            favoritePaths: new Set(),
        });
        expect(videos.folders.map((item) => item.name)).toEqual(['场景']);
        expect(folderHasListMatch(tree.children[1], [], 'video')).toBe(false);
    });

    it('merges the favorites folder with starred assets from elsewhere', () => {
        const merged = mergeFavoriteAssets(
            tree.children[0],
            new Set(['D:/lib/角色/hero.png', 'D:/lib/收藏/keep.png']),
            [
                { asset: tree.children[0].assets[0], parentPath: 'D:/lib/收藏' },
                { asset: tree.children[1].assets[0], parentPath: 'D:/lib/角色' },
            ]
        );
        expect(merged.map((item) => item.asset.path)).toEqual(['D:/lib/收藏/keep.png', 'D:/lib/角色/hero.png']);

        const view = collectMaterialBrowseView({
            tree,
            drillPath: 'D:/lib/收藏',
            searchTerms: [],
            kindFilter: 'all',
            favoritePaths: new Set(['D:/lib/场景/street.mp4']),
        });
        expect(view.assets.map((item) => item.asset.path)).toEqual(['D:/lib/收藏/keep.png', 'D:/lib/场景/street.mp4']);
    });

    it('remaps favorite paths after rename or delete', () => {
        const paths = new Set(['D:/lib/角色/hero.png']);
        expect([...remapFavoritePaths(paths, 'D:/lib/角色/hero.png', 'D:/lib/角色/lead.png')]).toEqual([
            'D:/lib/角色/lead.png',
        ]);
        expect([...remapFavoritePaths(paths, 'D:/lib/角色/hero.png', null)]).toEqual([]);
        expect(remapFavoritePaths(paths, 'missing', 'x')).toBe(paths);
    });
});

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    LOCAL_FILE_SKILLS_CHANGED_EVENT,
    LOCAL_FILE_SKILL_SLASH_LIMIT,
    chooseLocalFileSkillsFolder,
    ensureLocalFileSkillIndex,
    filterBrowsableSkills,
    folderDisplayName,
    getLocalFileSkillIndex,
    getLocalFileSkillsFolders,
    getLocalFileSkillsRoot,
    listLocalFileSkillDir,
    refreshLocalFileSkillIndex,
    removeLocalFileSkillsFolder,
    setLocalFileSkillsRoot,
    type LocalFileSkillDirListing,
    type LocalFileSkillEntry,
} from '../config/localFileSkills';

export function useLocalFileSkills() {
    const [folders, setFolders] = useState<string[]>(() => getLocalFileSkillsFolders());
    const [rootPath, setRootPath] = useState<string | null>(() => getLocalFileSkillsRoot());
    const [relPath, setRelPath] = useState('.');
    const [listing, setListing] = useState<LocalFileSkillDirListing>({ folders: [], files: [] });
    const [indexEpoch, setIndexEpoch] = useState(0);
    const [query, setQuery] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const syncIndex = useCallback(() => {
        setFolders(getLocalFileSkillsFolders());
        setRootPath(getLocalFileSkillsRoot());
        setIndexEpoch((n) => n + 1);
    }, []);

    const loadListing = useCallback(async (root: string | null, folderRel: string) => {
        if (!root) {
            setListing({ folders: [], files: [] });
            return;
        }
        setLoading(true);
        setError(null);
        try {
            const next = await listLocalFileSkillDir(root, folderRel);
            setListing(next);
        } catch (err) {
            setListing({ folders: [], files: [] });
            setError(err instanceof Error ? err.message : String(err));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const onChanged = () => syncIndex();
        window.addEventListener(LOCAL_FILE_SKILLS_CHANGED_EVENT, onChanged);
        return () => window.removeEventListener(LOCAL_FILE_SKILLS_CHANGED_EVENT, onChanged);
    }, [syncIndex]);

    useEffect(() => {
        if (!query.trim()) return;
        let cancelled = false;
        void ensureLocalFileSkillIndex()
            .then(() => {
                if (!cancelled) setIndexEpoch((n) => n + 1);
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [query]);

    useEffect(() => {
        void loadListing(rootPath, relPath);
    }, [loadListing, relPath, rootPath]);

    useEffect(() => {
        setRelPath('.');
        setQuery('');
    }, [rootPath]);

    const addFolders = useCallback(async () => {
        setError(null);
        try {
            const paths = await chooseLocalFileSkillsFolder();
            if (!paths?.length) return;
            setRelPath('.');
            setQuery('');
            syncIndex();
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    }, [syncIndex]);

    const switchFolder = useCallback((path: string) => {
        setLocalFileSkillsRoot(path);
        setRootPath(path);
        setRelPath('.');
        setQuery('');
    }, []);

    const removeFolder = useCallback((path: string) => {
        removeLocalFileSkillsFolder(path);
        setRelPath('.');
        setQuery('');
        syncIndex();
    }, [syncIndex]);

    const clearFolder = useCallback(() => {
        setLocalFileSkillsRoot(null);
        setFolders([]);
        setRootPath(null);
        setRelPath('.');
        setListing({ folders: [], files: [] });
        setIndexEpoch((n) => n + 1);
        setQuery('');
        setError(null);
    }, []);

    const refresh = useCallback(async () => {
        setError(null);
        try {
            await refreshLocalFileSkillIndex();
            syncIndex();
            await loadListing(getLocalFileSkillsRoot(), relPath);
        } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
    }, [loadListing, relPath, syncIndex]);

    const navigate = useCallback((nextRel: string) => {
        setRelPath(nextRel || '.');
        setQuery('');
    }, []);

    const goUp = useCallback(() => {
        if (!relPath || relPath === '.') return;
        const parts = relPath.split('/').filter(Boolean);
        parts.pop();
        setRelPath(parts.length ? parts.join('/') : '.');
        setQuery('');
    }, [relPath]);

    const libraries = useMemo(
        () => folders.map((path) => ({
            path,
            name: folderDisplayName(path),
            active: Boolean(rootPath && path.toLowerCase() === rootPath.toLowerCase()),
        })),
        [folders, rootPath],
    );

    const crumbs = useMemo(() => {
        if (!rootPath) return [];
        const parts = relPath === '.' ? [] : relPath.split('/').filter(Boolean);
        const items = [{ name: folderDisplayName(rootPath), relPath: '.' }];
        let acc = '';
        for (const part of parts) {
            acc = acc ? `${acc}/${part}` : part;
            items.push({ name: part, relPath: acc });
        }
        return items;
    }, [relPath, rootPath]);

    const searchMatches = useMemo(() => {
        void indexEpoch;
        return filterBrowsableSkills(getLocalFileSkillIndex(), query).slice(0, LOCAL_FILE_SKILL_SLASH_LIMIT);
    }, [indexEpoch, query]);

    const searching = query.trim().length > 0;

    return {
        rootPath,
        folders,
        libraries,
        relPath,
        listing,
        query,
        setQuery,
        loading,
        error,
        crumbs,
        searching,
        searchMatches,
        addFolders,
        switchFolder,
        removeFolder,
        chooseFolder: addFolders,
        clearFolder,
        refresh,
        navigate,
        goUp,
    };
}

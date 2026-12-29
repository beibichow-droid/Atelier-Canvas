import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ScriptWriterHistory } from './ScriptWriterHistory';

vi.mock('../../hooks/useScreenwritingOssBackup', () => ({
    useScreenwritingOssBackup: () => ({
        listTab: 'local', setListTab: vi.fn(), settings: { enabled: false }, updateSettings: vi.fn(),
        ossAvailable: false, ossBusy: false, ossMessage: '', ossProgress: { percent: 0, kind: null, scriptId: null },
        cloudScripts: [], cloudListFetched: false, refreshCloudList: vi.fn(), isBackedUpOnOss: () => false,
        uploadToCloud: vi.fn(), downloadFromCloud: vi.fn(), deleteFromOss: vi.fn(),
    }),
}));
vi.mock('../../hooks/useMediaHostingBackupUi', () => ({ useMediaHostingBackupUi: () => ({ getEnableLabel: () => '启用备份', configHint: '' }) }));
vi.mock('../../hooks/useCacheDirectory', () => ({ localCacheManager: { isAvailable: () => true } }));

it('renders script history as a project-library page instead of a side rail', () => {
    const html = renderToStaticMarkup(createElement(ScriptWriterHistory, {
        projects: [{ id: 'script-1', name: '未命名剧本', episodeCount: 1, updatedAt: 1 }],
        currentId: 'script-1', busy: false, revisions: [],
        onNew: vi.fn(), onSwitch: vi.fn(), onDelete: vi.fn(), onBack: vi.fn(), onOpenRevision: vi.fn(),
    }));
    expect(html).toContain('studio-library-toolbar');
    expect(html).toContain('studio-project-tile');
    expect(html).toContain('未命名剧本');
    expect(html).toContain('新建剧本');
    expect(html).toContain('云端备份');
    expect(html).not.toContain('收起创作历史');
});

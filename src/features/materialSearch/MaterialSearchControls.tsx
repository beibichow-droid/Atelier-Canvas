import { LocalModelDownloadPanel } from '../../components/UI/LocalModelDownloadPanel';
import { tUi } from '../../i18n/uiLanguage';
import { useId, useState } from 'react';
import { NodeParamDropdown, type NodeDropdownActive } from '../../components/UI/NodeParamDropdown';
import type { useMaterialSearch } from './useMaterialSearch';
import './materialSearch.css';

type Props = { search: ReturnType<typeof useMaterialSearch> };

export function MaterialSearchMode({ search, isDark = false }: Props & { isDark?: boolean }) {
    const scopeId = useId();
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    return <NodeParamDropdown scopeId={scopeId} dropdownType="material-search" ariaLabel="搜索方式"
        value={search.enabled ? 'visual' : 'keyword'} options={[{ value: 'keyword', label: '关键词' }, { value: 'visual', label: '画面搜索' }]}
        isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown}
        disabled={!search.available} onSelect={value => search.setEnabled(value === 'visual')}
        className="material-search-mode" buttonVariant="bare" buttonClassName="material-search-mode-button"
        menuClassName="material-search-mode-menu" minMenuWidth={128} menuAlign="end" trackAnchorAnimation={false} />;
}

export function MaterialSearchControls({ search }: Props) {
    if (!search.enabled) return null;
    return <div className="material-search-controls">
            <span role="status" aria-live="polite">{search.preparing
                ? tUi('正在准备画面搜索…')
                : search.building
                ? tUi('正在索引 {0}/{1} · 失败 {2}', search.total - search.missing, search.total, search.progress.failed)
                : search.searching ? tUi('正在寻找相似画面…') : tUi('已索引 {0}/{1}', search.total - search.missing, search.total)}</span>
            {search.status?.ready && <button type="button" className="sketch-assets-lib-chip" disabled={!search.total || search.stopping}
                onClick={() => void (search.building ? search.pause() : search.build())}>
                {search.stopping ? tUi('正在暂停…') : search.building ? tUi('暂停') : search.missing ? tUi('建立 / 更新索引') : tUi('检查索引')}</button>}
            {!search.preparing && !search.status?.ready && search.error && <button type="button" className="sketch-assets-lib-chip" onClick={() => void search.prepare()}>{tUi('重试下载')}</button>}
            <small title={search.status?.root || undefined}>{search.preparing
                ? tUi('自动保存至本地缓存目录 · 首次约 905 MB')
                : search.missing ? tUi('索引尚未完整，当前仅搜索已索引的画面') : tUi('仅图片与视频封面 · 相似画面按相关度排列')}</small>
            {search.preparing && <LocalModelDownloadPanel progress={{
                phase: search.download?.total && /\.(exe|gguf)$/.test(search.download.phase) ? 'downloading' : 'preparing',
                message: search.download?.phase || '正在准备画面搜索模型…',
                receivedBytes: search.download?.downloaded || 0, totalBytes: search.download?.total || 0,
                root: search.download?.root || search.status?.root,
            }} onCancel={() => void search.pauseDownload()} />}
            {search.error && <span className="material-search-error" role="alert" title={search.error}>{search.error}</span>}
    </div>;
}

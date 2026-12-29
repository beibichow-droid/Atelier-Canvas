/**
 * ProjectPanel - 项目管理侧边栏
 * 仅保存/打开工作流 + 画布素材，不保存生成历史
 * 【OSS】可选备份到阿里云 OSS，列表支持本地 / 云端切换
 */

import React, { memo, useState, useEffect } from 'react';
import {
  X,
  FolderOpen,
  Save,
  FolderPlus,
  Trash2,
  Loader2,
  Plus,
  AlertTriangle,
  Settings,
  Cloud,
  HardDrive,
  Upload,
  Download,
  RefreshCw,
  CloudDownload,
} from 'lucide-react';
import type { ProjectMeta } from '../../utils/projectStore';
import type { ProjectSaveMode } from '../../hooks/useProjectManager';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import type { ProjectOssBackupSettings, ProjectListTab, CloudProjectMeta } from '../../utils/projectOssBackup';
import type { ProjectOssProgress } from '../../hooks/useProjectOssBackup';
import { useMediaHostingBackupUi } from '../../hooks/useMediaHostingBackupUi';
import { useProjectPrivacy, privateProjectName } from '../../utils/projectPrivacy';
import { StudioFileThumbnail } from '../../app/studioShell/StudioFileThumbnail';
import { loadStudioProjectCover } from '../../app/studioShell/studioProjectCover';
import { useStudioProjectCovers } from '../../app/studioShell/useStudioProjectCovers';
import { getUiLocale, tUi, useUiLanguage } from '../../i18n/uiLanguage';


function formatDate(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  if (isToday) {
    return d.toLocaleTimeString(getUiLocale(), { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString(getUiLocale(), { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

interface ProjectPanelProps {
  isOpen: boolean;
  isDark: boolean;
  projects: ProjectMeta[];
  currentProjectId: string | null;
  currentProjectName: string | null;
  isSaving: boolean;
  isLoading: boolean;
  progress?: { percent: number; message: string };
  onClose: () => void;
  onRefreshList: () => Promise<ProjectMeta[]>;
  onSaveCurrent: (saveMode?: ProjectSaveMode) => void;
  onSaveAs: (name: string, saveMode?: ProjectSaveMode) => Promise<boolean | void>;
  onOpen: (id: string, projectNameForSync?: string) => Promise<void | boolean>;
  onInsert?: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<boolean | void>;
  projectName?: string;
  /** OSS 备份 */
  ossSettings: ProjectOssBackupSettings;
  onOssSettingsChange: (patch: Partial<ProjectOssBackupSettings>) => void;
  listTab: ProjectListTab;
  onListTabChange: (tab: ProjectListTab) => void;
  cloudProjects: CloudProjectMeta[];
  ossBusy: boolean;
  ossMessage: string;
  ossProgress: ProjectOssProgress;
  ossAvailable: boolean;
  onRefreshCloudList: () => Promise<unknown>;
  onUploadToCloud: (projectId: string) => Promise<void>;
  onDownloadFromCloud: (projectId: string) => Promise<void>;
  /** 永久删除 OSS 上该项目目录内全部文件，并更新云端索引 */
  onDeleteFromCloud?: (projectId: string) => Promise<boolean | void>;
  /** 强制从 OSS 下载最新版再打开（用于测试云端数据，会覆盖本地副本） */
  onOpenFromCloud?: (projectId: string, projectName?: string) => Promise<void | boolean>;
  /** 是否已在 OSS 备份（上传记录或用户手动刷新云端后校正） */
  isBackedUpOnOss: (projectId: string) => boolean;
  /** 是否已手动刷新过云端列表 */
  cloudListFetched?: boolean;
}

const ProjectPanelComponent: React.FC<ProjectPanelProps> = ({
  isOpen,
  isDark,
  projects,
  currentProjectId,
  currentProjectName,
  isSaving,
  isLoading,
  progress = { percent: 0, message: '' },
  onClose,
  onRefreshList,
  onSaveCurrent,
  onSaveAs,
  onOpen,
  onInsert,
  onDelete,
  projectName = '',
  ossSettings,
  onOssSettingsChange,
  listTab,
  onListTabChange,
  cloudProjects,
  ossBusy,
  ossMessage,
  ossProgress,
  ossAvailable,
  onRefreshCloudList,
  onUploadToCloud,
  onDownloadFromCloud,
  onDeleteFromCloud,
  onOpenFromCloud,
  isBackedUpOnOss,
  cloudListFetched = false,
}) => {
    useUiLanguage();
  const privacy = useProjectPrivacy();
  const localCovers = useStudioProjectCovers(listTab === 'local' ? projects : []);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saveAsName, setSaveAsName] = useState('');
  const [showSaveAsInput, setShowSaveAsInput] = useState(false);
  const [projectStorageReady, setProjectStorageReady] = useState(false);
  const [showOssSettings, setShowOssSettings] = useState(false);
  const { getEnableLabel: getBackupEnableLabel, configHint: backupConfigHint, providerName } =
    useMediaHostingBackupUi();

  useEffect(() => {
    if (isOpen) {
      onRefreshList();
    }
  }, [isOpen, onRefreshList]);

  useEffect(() => {
    if (!isOpen) return;
    const syncStorage = () => setProjectStorageReady(localCacheManager.isAvailable());
    syncStorage();
    window.addEventListener('focus', syncStorage);
    return () => window.removeEventListener('focus', syncStorage);
  }, [isOpen]);

  const handleSaveAsSubmit = async () => {
    const name = (saveAsName || projectName || '未命名项目').trim();
    if (!name) return;
    try {
      if (await onSaveAs(name, 'workflow+assets') === false) return;
      setShowSaveAsInput(false);
      setSaveAsName('');
    } catch (e) {
      console.error('[ProjectPanel] Save as failed:', e);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      if (await onDelete(id) === false) return;
      if (selectedId === id) setSelectedId(null);
    } catch (e) {
      console.error('[ProjectPanel] Delete failed:', e);
    }
  };

  /** 云端 Tab：真实删除 OSS 项目文件夹（非仅改 projects-index.json） */
  const handleDeleteFromCloud = async (id: string) => {
    if (!onDeleteFromCloud) return;
    try {
      if (await onDeleteFromCloud(id) === false) return;
      if (selectedId === id) setSelectedId(null);
    } catch (e) {
      console.error('[ProjectPanel] Delete from cloud failed:', e);
    }
  };

  const displayProjects =
    listTab === 'local'
      ? projects.map((p) => ({ ...p, source: 'local' as const, hasLocal: true }))
      : cloudProjects;

  if (!isOpen) return null;

  return (
    <div
      className={`side-panel-shell absolute left-0 top-2 bottom-2 w-[240px] z-40 flex flex-col rounded-2xl ${
        isDark ? 'bg-[#121214] border border-zinc-800 shadow-none' : 'bg-zinc-50 border border-[rgba(0,0,0,0.18)] shadow-none'
      }`}
      style={{ pointerEvents: 'auto' }}
    >
      <div className={`p-3 border-b flex justify-between items-center gap-1 ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
        <h3 className={`font-bold text-xs flex items-center gap-2 min-w-0 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
          <FolderOpen size={16} className={`shrink-0 ${isDark ? 'text-zinc-400' : 'text-zinc-900'}`} />
          <span className="truncate">{tUi("项目管理")}</span>
        </h3>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowOssSettings((v) => !v)}
            className={`p-1 rounded ${showOssSettings ? (isDark ? 'bg-zinc-700 text-zinc-100' : 'bg-zinc-200 text-zinc-900') : isDark ? 'text-zinc-500 hover:text-zinc-300' : 'text-zinc-400 hover:text-zinc-600'}`}
            title={tUi("{0} 云端备份设置", providerName)}
          >
            <Settings size={14} />
          </button>
          <button aria-label={tUi("关闭项目管理")} onClick={onClose} className={isDark ? 'text-zinc-500 hover:text-zinc-300 p-1' : 'text-zinc-400 hover:text-zinc-600 p-1'}>
            <X size={12} />
          </button>
        </div>
      </div>

      {showOssSettings && (
        <div className={`px-3 py-2 border-b text-[10px] space-y-2 ${isDark ? 'border-zinc-800 bg-zinc-900/50' : 'border-zinc-200 bg-zinc-100/80'}`}>
          <label className={`flex items-center gap-2 cursor-pointer ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
            <input
              type="checkbox"
              checked={ossSettings.enabled}
              onChange={(e) => onOssSettingsChange({ enabled: e.target.checked })}
              className="rounded"
            />
            <Cloud size={12} />
            {getBackupEnableLabel('')}
          </label>
          {!ossAvailable && ossSettings.enabled && (
            <p className={isDark ? 'text-amber-400' : 'text-amber-700'}>{backupConfigHint}</p>
          )}
        </div>
      )}

      {(isSaving || isLoading) && (
        <div className={`px-3 py-3 border-b space-y-2 ${isDark ? 'border-zinc-800 bg-zinc-900/50' : 'border-zinc-200 bg-zinc-100/30'}`}>
          <div className="flex justify-between items-center">
            <span className={`text-[11px] font-medium flex items-center gap-1.5 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
              <Loader2 size={12} className="animate-spin" />
              {isSaving ? tUi("保存中") : tUi("加载中")}
            </span>
            <span className={`text-[11px] font-semibold tabular-nums ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
              {Math.round(progress.percent)}%
            </span>
          </div>
          
          {/* 主进度条 */}
          <div className={`h-2 rounded-full overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-zinc-200'}`}>
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                isDark 
                  ? 'bg-gradient-to-r from-blue-500 to-cyan-400' 
                  : 'bg-gradient-to-r from-blue-600 to-cyan-500'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, progress.percent))}%` }}
            />
          </div>
          
          {/* 详细消息 */}
          {progress.message && (
            <p
              className={`text-[10px] truncate leading-relaxed ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}
              title={progress.message}
            >
              {progress.message}
            </p>
          )}
          
          {/* 进度文本 */}
          <div className={`text-[9px] flex justify-between ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
            <span>
              {isSaving ? (
                progress.percent < 30 ? tUi("准备数据中...") :
                progress.percent < 60 ? tUi("转换素材中...") :
                progress.percent < 90 ? tUi("保存到磁盘...") : tUi("完成")
              ) : (
                progress.percent < 20 ? tUi("加载项目文件...") :
                progress.percent < 40 ? tUi("处理资源引用...") :
                progress.percent < 65 ? tUi("恢复画布素材...") :
                progress.percent < 80 ? tUi("同步元数据...") : tUi("应用到画布...")
              )}
            </span>
          </div>
        </div>
      )}

      {ossSettings.enabled && ossAvailable && (
        <div className={`px-2 py-1.5 border-b flex gap-1 items-center ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
          <button
            type="button"
            onClick={() => onListTabChange('local')}
            className={`flex-1 flex items-center justify-center gap-1 py-1 rounded text-[10px] font-medium ${
              listTab === 'local'
                ? isDark
                  ? 'bg-zinc-700 text-zinc-100'
                  : 'bg-zinc-900 text-white'
                : isDark
                  ? 'text-zinc-500 hover:bg-zinc-800'
                  : 'text-zinc-500 hover:bg-zinc-200'
            }`}
          >
            <HardDrive size={11} />
            {tUi("本地")}</button>
          <button
            type="button"
            onClick={() => onListTabChange('cloud')}
            className={`flex-1 flex items-center justify-center gap-1 py-1 rounded text-[10px] font-medium ${
              listTab === 'cloud'
                ? isDark
                  ? 'bg-zinc-700 text-zinc-100'
                  : 'bg-zinc-900 text-white'
                : isDark
                  ? 'text-zinc-500 hover:bg-zinc-800'
                  : 'text-zinc-500 hover:bg-zinc-200'
            }`}
          >
            <Cloud size={11} />
            {tUi("云端")}</button>
          {listTab === 'cloud' && (
            <button
              type="button"
              onClick={() => void onRefreshCloudList()}
              disabled={ossBusy}
              className={`p-1 rounded ${isDark ? 'text-zinc-400 hover:bg-zinc-800' : 'text-zinc-500 hover:bg-zinc-200'}`}
              title={tUi("刷新云端列表")}
            >
              <RefreshCw size={12} className={ossBusy ? 'animate-spin' : ''} />
            </button>
          )}
        </div>
      )}

      <div className={`p-2 flex flex-col gap-1.5 border-b ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
        {!projectStorageReady && (
          <div
            className={`flex items-start gap-2 p-2 rounded-lg text-[10px] leading-relaxed ${
              isDark ? 'bg-zinc-800/90 text-zinc-200 border border-zinc-600' : 'bg-zinc-100 text-zinc-800 border border-zinc-300'
            }`}
          >
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span>
              {tUi("请先在「本地存储管理」中启用")}<strong className="font-semibold">{tUi("资源缓存目录")}</strong>{tUi("。项目将保存到该目录下的")}{' '}
              <span className="font-mono">project management</span>{tUi(" 文件夹。")}</span>
          </div>
        )}
        {listTab === 'local' && (
          <>
            {/* 本地 / 全局 OSS 均固定全量保存，不再展示「保存内容」分流 */}
            <button
              onClick={() => onSaveCurrent('workflow+assets')}
              disabled={isSaving || !currentProjectId || !projectStorageReady}
              className={`flex items-center justify-center gap-1.5 py-2 px-4 rounded-lg text-xs font-medium transition-colors border ${
                isSaving || !currentProjectId || !projectStorageReady
                  ? isDark
                    ? 'bg-zinc-800 text-zinc-500 border-zinc-800 cursor-not-allowed'
                    : 'bg-zinc-200 text-zinc-400 border-zinc-200 cursor-not-allowed'
                  : isDark
                    ? 'cursor-pointer bg-transparent text-zinc-100 border-zinc-500 hover:bg-zinc-800/60'
                    : 'cursor-pointer bg-zinc-900 text-white border-zinc-900 hover:bg-black'
              }`}
            >
              {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              {tUi("保存当前")}</button>
            {showSaveAsInput ? (
              <div className="flex flex-col gap-1">
                <input
                  type={privacy ? 'password' : 'text'}
                  value={saveAsName}
                  onChange={(e) => setSaveAsName(e.target.value)}
                  placeholder={privateProjectName(projectName || '未命名项目', privacy)}
                  className={`w-full px-2 py-1.5 text-xs rounded border ${isDark ? 'bg-zinc-800 border-zinc-600 text-zinc-200' : 'bg-white border-zinc-300 text-zinc-800'}`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveAsSubmit();
                    if (e.key === 'Escape') setShowSaveAsInput(false);
                  }}
                  autoFocus
                />
                <div className="flex gap-1">
                  <button
                    onClick={handleSaveAsSubmit}
                    className={`flex-1 py-1.5 text-xs rounded-lg font-medium border ${
                      isDark ? 'text-zinc-100 border-zinc-500' : 'bg-zinc-900 text-white border-zinc-900'
                    }`}
                  >
                    {tUi("保存")}</button>
                  <button
                    onClick={() => {
                      setShowSaveAsInput(false);
                      setSaveAsName('');
                    }}
                    className={`flex-1 py-1 text-xs rounded ${isDark ? 'bg-zinc-700 text-zinc-300' : 'bg-zinc-200 text-zinc-600'}`}
                  >
                    {tUi("取消")}</button>
                </div>
              </div>
            ) : (
              <button
                onClick={() => setShowSaveAsInput(true)}
                disabled={isSaving || !projectStorageReady}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-medium ${
                  isSaving || !projectStorageReady
                    ? isDark
                      ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                      : 'bg-zinc-200 text-zinc-400 cursor-not-allowed'
                    : isDark
                      ? 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                      : 'bg-zinc-200 text-zinc-600 hover:bg-zinc-300'
                }`}
              >
                <FolderPlus size={14} />
                {tUi("另存为")}</button>
            )}
          </>
        )}
      </div>

      <div className={`flex-1 overflow-y-auto p-2 ${isDark ? 'rh-scroll-minimal' : ''}`}>
        {listTab === 'local' && currentProjectName && (
          <p className={`text-[10px] mb-2 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("当前：")}{privateProjectName(currentProjectName, privacy)}</p>
        )}
        {listTab === 'cloud' && !cloudListFetched && (ossMessage ? (
          <p className={`text-[10px] mb-2 ${isDark ? 'text-red-400/90' : 'text-red-600'}`}>{ossMessage}</p>
        ) : null)}
        {displayProjects.length === 0 ? (
          <div className={`text-center py-8 text-xs ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
            {listTab === 'local' ? (
              <>
                {tUi("暂无已保存项目")}<br />
                {tUi("点击「另存为」保存当前工作流")}</>
            ) : !cloudListFetched ? (
              <>{tUi("点击右上角刷新，从 ")}{providerName}{tUi(" 拉取云端项目列表")}</>
            ) : (
              <>{tUi("云端暂无项目，请先在本地保存并上传")}</>
            )}
          </div>
        ) : (
            <ul className="space-y-1.5">
            {displayProjects.map((p) => {
              const backedUpOnOss = listTab === 'local' && isBackedUpOnOss(p.id);
              const isCloud = listTab === 'cloud';
              const cloudMeta = isCloud ? (p as CloudProjectMeta) : null;
              return (
                <li
                  key={`${listTab}-${p.id}`}
                  className={`rounded-lg border transition-colors ${
                    selectedId === p.id
                      ? isDark
                        ? 'border-zinc-400 bg-zinc-700/45'
                        : 'border-zinc-900 bg-zinc-100'
                      : isDark
                        ? 'border-zinc-800 hover:border-zinc-600'
                        : 'border-zinc-200 hover:border-zinc-300'
                  }`}
                >
                  <div
                    className="p-2 cursor-pointer"
                    onClick={() => setSelectedId(selectedId === p.id ? null : p.id)}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <StudioFileThumbnail
                        url={privacy || isCloud ? null : localCovers[p.id]?.url}
                        name={privateProjectName(p.name, privacy)}
                        isVideo={localCovers[p.id]?.isVideo}
                        fallback={privacy ? '◇' : p.name.slice(0, 1) || '画'}
                        onForceRetry={privacy || isCloud ? undefined : () => loadStudioProjectCover(p.id, p.updatedAt, { force: true })}
                      />
                      <p className={`text-xs font-medium truncate flex-1 ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`} title={privateProjectName(p.name, privacy)}>
                        {privateProjectName(p.name, privacy)}
                      </p>
                      {backedUpOnOss && ossSettings.enabled && (
                        <span className={`shrink-0 text-[9px] px-1 rounded ${isDark ? 'bg-emerald-900/40 text-emerald-400' : 'bg-emerald-100 text-emerald-700'}`}>
                          {tUi("已备份")}</span>
                      )}
                      {isCloud && (
                        <span
                          className={`shrink-0 text-[9px] px-1 rounded ${
                            cloudMeta?.hasLocal
                              ? isDark
                                ? 'bg-blue-900/40 text-blue-300'
                                : 'bg-blue-100 text-blue-700'
                              : isDark
                                ? 'bg-zinc-700 text-zinc-400'
                                : 'bg-zinc-200 text-zinc-600'
                          }`}
                        >
                          {cloudMeta?.hasLocal ? tUi("本地+云") : tUi("仅云端")}
                        </span>
                      )}
                    </div>
                    <p className={`text-[10px] mt-0.5 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                      {formatDate(p.updatedAt)} · {p.nodeCount}{tUi(" 节点")}</p>
                  </div>
                  {selectedId === p.id &&
                    ossBusy &&
                    ossProgress.projectId === p.id &&
                    (ossProgress.kind === 'upload' ||
                      ossProgress.kind === 'download' ||
                      ossProgress.kind === 'delete') && (
                    <div className={`px-2 py-1.5 border-t ${isDark ? 'border-zinc-800 bg-zinc-800/40' : 'border-zinc-200 bg-sky-50/80'}`}>
                      <div className="flex justify-between items-center mb-0.5">
                        <span className={`text-[9px] ${isDark ? 'text-sky-300' : 'text-sky-700'}`}>
                          {ossProgress.kind === 'upload'
                            ? tUi("上传中")
                            : ossProgress.kind === 'delete'
                              ? tUi("删除云端")
                              : tUi("同步中")}
                        </span>
                        <span className={`text-[9px] ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                          {Math.round(ossProgress.percent)}%
                        </span>
                      </div>
                      <div className={`h-1 rounded-full overflow-hidden ${isDark ? 'bg-zinc-700' : 'bg-zinc-200'}`}>
                        <div
                          className={`h-full rounded-full transition-all ${isDark ? 'bg-sky-400' : 'bg-sky-500'}`}
                          style={{ width: `${Math.min(100, Math.max(0, ossProgress.percent))}%` }}
                        />
                      </div>
                      {ossProgress.message && (
                        <p className={`mt-0.5 text-[9px] truncate ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`} title={ossProgress.message}>
                          {ossProgress.message}
                        </p>
                      )}
                    </div>
                  )}
                  {selectedId === p.id && (
                    <div className={`flex flex-wrap border-t ${isDark ? 'border-zinc-800' : 'border-zinc-200'}`}>
                      {listTab === 'local' && (
                        <>
                          <button
                            onClick={() => onOpen(p.id, p.name)}
                            disabled={isLoading || ossBusy}
                            className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-[10px] min-w-[33%] ${
                              isDark ? 'hover:bg-zinc-700 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-600'
                            }`}
                          >
                            <FolderOpen size={10} />
                            {tUi("打开")}</button>
                          {onInsert && (
                            <button
                              onClick={() => onInsert(p.id)}
                              disabled={isLoading || ossBusy}
                              className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-[10px] min-w-[33%] ${
                                isDark ? 'hover:bg-zinc-700 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-600'
                              }`}
                            >
                              <Plus size={10} />
                              {tUi("插入")}</button>
                          )}
                          {ossSettings.enabled && ossAvailable && (
                            <button
                              onClick={() => void onUploadToCloud(p.id)}
                              disabled={ossBusy || isSaving}
                              className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-[10px] min-w-[33%] ${
                                isDark ? 'hover:bg-zinc-700 text-sky-400' : 'hover:bg-sky-50 text-sky-600'
                              }`}
                              title={tUi("上传到 {0}", providerName)}
                            >
                              {ossBusy && ossProgress.projectId === p.id && ossProgress.kind === 'upload' ? (
                                <Loader2 size={10} className="animate-spin" />
                              ) : (
                                <Upload size={10} />
                              )}
                              {tUi("上传")}</button>
                          )}
                          <button
                            onClick={() => handleDelete(p.id)}
                            className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-[10px] min-w-[33%] ${
                              isDark ? 'hover:bg-red-900/30 text-red-400' : 'hover:bg-red-50 text-red-600'
                            }`}
                            title={tUi("仅删除本地 project management 中的副本，不删除 {0} 云端", providerName)}
                          >
                            <Trash2 size={10} />
                            {tUi("删本地")}</button>
                        </>
                      )}
                      {listTab === 'cloud' && (
                        <>
                          {cloudMeta?.hasLocal ? (
                            <button
                              onClick={() => void onOpen(p.id, p.name)}
                              disabled={isLoading || ossBusy}
                              className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-[10px] min-w-[50%] ${
                                isDark ? 'hover:bg-zinc-700 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-600'
                              }`}
                              title={tUi("使用本地 project management 目录中的副本打开")}
                            >
                              {isLoading ? <Loader2 size={10} className="animate-spin" /> : <FolderOpen size={10} />}
                              {tUi("本地打开")}</button>
                          ) : (
                            onOpenFromCloud && (
                              <button
                                onClick={() => void onOpenFromCloud(p.id, p.name)}
                                disabled={isLoading || ossBusy}
                                className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-[10px] min-w-[50%] ${
                                  isDark ? 'hover:bg-zinc-700 text-sky-400' : 'hover:bg-sky-50 text-sky-600'
                                }`}
                                title={tUi("从 {0} 下载到本地并打开；完成后将显示「本地打开」", providerName)}
                              >
                                {ossBusy && ossProgress.projectId === p.id && ossProgress.kind === 'download' ? (
                                  <Loader2 size={10} className="animate-spin" />
                                ) : (
                                  <CloudDownload size={10} />
                                )}
                                {tUi("云端打开")}</button>
                            )
                          )}
                          {cloudMeta?.hasLocal && ossAvailable && (
                            <button
                              onClick={() => void onUploadToCloud(p.id)}
                              disabled={ossBusy}
                              className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-[10px] min-w-[25%] ${
                                isDark ? 'hover:bg-zinc-700 text-sky-400' : 'hover:bg-sky-50 text-sky-600'
                              }`}
                              title={tUi("将本地项目重新上传到云端")}
                            >
                              {ossBusy && ossProgress.projectId === p.id && ossProgress.kind === 'upload' ? (
                                <Loader2 size={10} className="animate-spin" />
                              ) : (
                                <Upload size={10} />
                              )}
                              {tUi("上传")}</button>
                          )}
                          {ossAvailable && ossSettings.enabled && onDeleteFromCloud && (
                            <button
                              onClick={() => void handleDeleteFromCloud(p.id)}
                              disabled={ossBusy || isSaving}
                              className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-[10px] min-w-[25%] ${
                                isDark ? 'hover:bg-red-900/30 text-red-400' : 'hover:bg-red-50 text-red-600'
                              }`}
                              title={tUi("永久删除 {0} 上该项目文件夹内的全部文件（真删，非仅改索引）", providerName)}
                            >
                              {ossBusy && ossProgress.projectId === p.id && ossProgress.kind === 'delete' ? (
                                <Loader2 size={10} className="animate-spin" />
                              ) : (
                                <Trash2 size={10} />
                              )}
                              {tUi("删云端")}</button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};

export const ProjectPanel = memo(ProjectPanelComponent);
export default ProjectPanel;

/**
 * 剧本创作 OSS 备份 Hook（按单个剧本，对齐项目管理）
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ScreenwritingScriptMeta } from '../utils/screenwritingFileStore';
import {
  loadScreenwritingOssBackupSettings,
  saveScreenwritingOssBackupSettings,
  SCREENWRITING_OSS_BACKUP_CHANGED_EVENT,
  fetchCloudScriptsIndex,
  formatScreenwritingOssInvokeError,
  uploadScriptToOss,
  downloadScriptFromOss,
  deleteScriptFromOss,
  syncScriptOssBackupMarksFromIds,
  markScriptOssSynced,
  clearScriptOssSynced,
  getScriptOssSyncedAt,
  type ScreenwritingOssBackupSettings,
  type ScriptListTab,
  type CloudScriptMeta,
} from '../utils/screenwritingOssBackup';
import { isMediaHostingBackupConfigured } from '../utils/mediaHostingBackupStorage';
import { isTauriEnvironment } from '../utils/tauriProxy';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT } from '../utils/mediaHostingOss';

export type ScreenwritingOssOperationKind = 'upload' | 'download' | 'refresh' | 'delete' | null;

export type ScreenwritingOssBackupProgress = {
  percent: number;
  message: string;
  kind: ScreenwritingOssOperationKind;
  scriptId: string | null;
};

const idleProgress = (): ScreenwritingOssBackupProgress => ({
  percent: 0,
  message: '',
  kind: null,
  scriptId: null,
});

export function useScreenwritingOssBackup(localScripts: ScreenwritingScriptMeta[]) {
  const [settings, setSettings] = useState<ScreenwritingOssBackupSettings>(() =>
    loadScreenwritingOssBackupSettings()
  );
  const [listTab, setListTab] = useState<ScriptListTab>('local');
  const [cloudScripts, setCloudScripts] = useState<CloudScriptMeta[]>([]);
  const [cloudListFetched, setCloudListFetched] = useState(false);
  const [ossUploadedIds, setOssUploadedIds] = useState<Set<string>>(() => new Set());
  const [ossBusy, setOssBusy] = useState(false);
  const [ossMessage, setOssMessage] = useState('');
  const [ossProgress, setOssProgress] = useState<ScreenwritingOssBackupProgress>(idleProgress);

  const localScriptsRef = useRef(localScripts);
  localScriptsRef.current = localScripts;

  const [cloudBackupReady, setCloudBackupReady] = useState(() => isMediaHostingBackupConfigured());

  useEffect(() => {
    const refresh = () => setCloudBackupReady(isMediaHostingBackupConfigured());
    refresh();
    window.addEventListener(SCREENWRITING_OSS_BACKUP_CHANGED_EVENT, refresh);
    window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener(SCREENWRITING_OSS_BACKUP_CHANGED_EVENT, refresh);
      window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, refresh);
    };
  }, []);

  const ossAvailable = cloudBackupReady && settings.enabled;

  const reloadSettings = useCallback(() => {
    setSettings(loadScreenwritingOssBackupSettings());
  }, []);

  useEffect(() => {
    window.addEventListener(SCREENWRITING_OSS_BACKUP_CHANGED_EVENT, reloadSettings);
    window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, reloadSettings);
    return () => {
      window.removeEventListener(SCREENWRITING_OSS_BACKUP_CHANGED_EVENT, reloadSettings);
      window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, reloadSettings);
    };
  }, [reloadSettings]);

  const updateSettings = useCallback((patch: Partial<ScreenwritingOssBackupSettings>) => {
    const next = { ...loadScreenwritingOssBackupSettings(), ...patch };
    saveScreenwritingOssBackupSettings(next);
    setSettings(next);
  }, []);

  const refreshCloudList = useCallback(async () => {
    if (!settings.enabled || !isMediaHostingBackupConfigured()) {
      setCloudScripts([]);
      setCloudListFetched(false);
      setOssUploadedIds(new Set());
      setOssMessage('');
      return [];
    }
    setOssBusy(true);
    setOssProgress({ percent: 15, message: '正在扫描云端剧本...', kind: 'refresh', scriptId: null });
    setOssMessage('');
    try {
      const locals = localScriptsRef.current;
      setOssProgress({ percent: 45, message: '正在合并云端列表...', kind: 'refresh', scriptId: null });
      const { scripts: list, uploadedIds, listScanOk, listScanError } = await fetchCloudScriptsIndex(locals);
      syncScriptOssBackupMarksFromIds(uploadedIds, locals, { clearMissing: listScanOk });
      setOssUploadedIds(uploadedIds);
      setCloudScripts(list);
      setCloudListFetched(true);
      setOssProgress({ percent: 100, message: '刷新完成', kind: 'refresh', scriptId: null });
      if (!listScanOk && listScanError) {
        setOssMessage(
          list.length > 0
            ? `目录扫描失败，已显示索引内 ${list.length} 个剧本。${listScanError.slice(0, 100)}`
            : `目录扫描失败：${listScanError.slice(0, 120)}。请完全退出后重新运行 tauri dev 再试`
        );
      } else if (list.length === 0) {
        const folder = loadScreenwritingOssBackupSettings().folderName || 'Screenwriting';
        setOssMessage(
          listScanOk
            ? `云端目录 ${folder}/ 下暂无剧本，请先在本地点击「上传」`
            : '云端暂无剧本，请先在本地点击「上传」'
        );
      } else {
        setOssMessage('');
      }
      return list;
    } catch (e) {
      setOssMessage(formatScreenwritingOssInvokeError(e).slice(0, 200));
      setCloudListFetched(false);
      setOssProgress(idleProgress());
      return [];
    } finally {
      setOssBusy(false);
      setTimeout(() => setOssProgress(idleProgress()), 400);
    }
  }, [settings.enabled]);

  const uploadToCloud = useCallback(async (scriptId: string) => {
    setOssBusy(true);
    setOssProgress({ percent: 0, message: '准备上传...', kind: 'upload', scriptId });
    setOssMessage('');
    try {
      await uploadScriptToOss(scriptId, localScriptsRef.current, (p) => {
        setOssProgress({ percent: p.percent, message: p.message, kind: 'upload', scriptId });
        setOssMessage(p.message);
      });
      markScriptOssSynced(scriptId);
      setOssUploadedIds((prev) => new Set(prev).add(scriptId));
      const localMeta = localScriptsRef.current.find((s) => s.id === scriptId);
      if (localMeta) {
        setCloudScripts((prev) => {
          const next = prev.filter((s) => s.id !== scriptId);
          next.unshift({ ...localMeta, source: 'cloud', hasLocal: true });
          return next.sort((a, b) => b.updatedAt - a.updatedAt);
        });
        setCloudListFetched(true);
      }
      setOssMessage('已上传到云端');
    } catch (e) {
      const msg = formatScreenwritingOssInvokeError(e).slice(0, 240);
      setOssMessage(msg);
      throw e;
    } finally {
      setOssBusy(false);
      setTimeout(() => setOssProgress(idleProgress()), 600);
    }
  }, []);

  const downloadFromCloud = useCallback(async (scriptId: string) => {
    setOssBusy(true);
    setOssProgress({ percent: 0, message: '准备同步到本地...', kind: 'download', scriptId });
    setOssMessage('');
    try {
      await downloadScriptFromOss(scriptId, (p) => {
        setOssProgress({ percent: p.percent, message: p.message, kind: 'download', scriptId });
        setOssMessage(p.message);
      });
      markScriptOssSynced(scriptId);
      setCloudScripts((prev) =>
        prev.map((s) => (s.id === scriptId ? { ...s, hasLocal: true } : s))
      );
      setOssMessage('已同步到本地');
    } finally {
      setOssBusy(false);
      setTimeout(() => setOssProgress(idleProgress()), 600);
    }
  }, []);

  const deleteFromOss = useCallback(
    async (scriptId: string) => {
      if (!isTauriEnvironment()) {
        throw new Error('删除云端剧本需在 Tauri 桌面端使用');
      }
      if (!settings.enabled) {
        throw new Error('请先在剧本创作设置中启用 OSS 备份');
      }
      setOssBusy(true);
      setOssProgress({ percent: 0, message: '正在删除云端文件...', kind: 'delete', scriptId });
      try {
        await deleteScriptFromOss(scriptId, localScriptsRef.current, (msg) => {
          setOssMessage(msg);
          setOssProgress((prev) => ({ ...prev, message: msg, kind: 'delete', scriptId }));
        });
        clearScriptOssSynced(scriptId);
        setOssUploadedIds((prev) => {
          const next = new Set(prev);
          next.delete(scriptId);
          return next;
        });
        setCloudScripts((prev) => prev.filter((s) => s.id !== scriptId));
        if (cloudListFetched) {
          await refreshCloudList();
        }
      } finally {
        setOssBusy(false);
        setTimeout(() => setOssProgress(idleProgress()), 400);
      }
    },
    [settings.enabled, cloudListFetched, refreshCloudList]
  );

  const isBackedUpOnOss = useCallback(
    (scriptId: string) => ossUploadedIds.has(scriptId) || getScriptOssSyncedAt(scriptId) != null,
    [ossUploadedIds]
  );

  return {
    settings,
    updateSettings,
    listTab,
    setListTab,
    cloudScripts,
    cloudListFetched,
    ossBusy,
    ossMessage,
    ossProgress,
    ossAvailable,
    refreshCloudList,
    uploadToCloud,
    downloadFromCloud,
    deleteFromOss,
    isBackedUpOnOss,
  };
}

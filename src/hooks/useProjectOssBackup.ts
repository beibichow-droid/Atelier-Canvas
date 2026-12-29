/**
 * 项目管理 OSS 备份 Hook
 * 云端列表仅在用户点击「刷新」时拉取；上传/下载/同步展示进度。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectMeta } from '../utils/projectStore';
import {
  loadProjectOssBackupSettings,
  saveProjectOssBackupSettings,
  PROJECT_OSS_BACKUP_CHANGED_EVENT,
  fetchCloudProjectsIndex,
  formatOssInvokeError,
  uploadProjectToOss,
  downloadProjectFromOss,
  deleteProjectFromOss,
  syncOssBackupMarksFromIds,
  markProjectOssSynced,
  clearProjectOssSynced,
  getProjectOssSyncedAt,
  type ProjectOssBackupSettings,
  type ProjectListTab,
  type CloudProjectMeta,
} from '../utils/projectOssBackup';
import { isMediaHostingBackupConfigured } from '../utils/mediaHostingBackupStorage';
import { isTauriEnvironment } from '../utils/tauriProxy';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT } from '../utils/mediaHostingOss';

export type OssOperationKind = 'upload' | 'download' | 'refresh' | 'delete' | null;

export type ProjectOssProgress = {
  percent: number;
  message: string;
  kind: OssOperationKind;
  projectId: string | null;
};

const idleOssProgress = (): ProjectOssProgress => ({
  percent: 0,
  message: '',
  kind: null,
  projectId: null,
});

export function useProjectOssBackup(localProjects: ProjectMeta[]) {
  const [settings, setSettings] = useState<ProjectOssBackupSettings>(() => loadProjectOssBackupSettings());
  const [listTab, setListTab] = useState<ProjectListTab>('local');
  const [cloudProjects, setCloudProjects] = useState<CloudProjectMeta[]>([]);
  const [cloudListFetched, setCloudListFetched] = useState(false);
  const [ossUploadedIds, setOssUploadedIds] = useState<Set<string>>(() => new Set());
  const [ossBusy, setOssBusy] = useState(false);
  const [ossMessage, setOssMessage] = useState('');
  const [ossProgress, setOssProgress] = useState<ProjectOssProgress>(idleOssProgress);

  const localProjectsRef = useRef(localProjects);
  localProjectsRef.current = localProjects;

  const [cloudBackupReady, setCloudBackupReady] = useState(() => isMediaHostingBackupConfigured());

  useEffect(() => {
    const refresh = () => setCloudBackupReady(isMediaHostingBackupConfigured());
    refresh();
    window.addEventListener(PROJECT_OSS_BACKUP_CHANGED_EVENT, refresh);
    window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener(PROJECT_OSS_BACKUP_CHANGED_EVENT, refresh);
      window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, refresh);
    };
  }, []);

  const ossAvailable = cloudBackupReady && settings.enabled;

  const reloadSettings = useCallback(() => {
    setSettings(loadProjectOssBackupSettings());
  }, []);

  useEffect(() => {
    const onChange = () => reloadSettings();
    window.addEventListener(PROJECT_OSS_BACKUP_CHANGED_EVENT, onChange);
    window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, onChange);
    return () => {
      window.removeEventListener(PROJECT_OSS_BACKUP_CHANGED_EVENT, onChange);
      window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, onChange);
    };
  }, [reloadSettings]);

  const updateSettings = useCallback((patch: Partial<ProjectOssBackupSettings>) => {
    const next = { ...loadProjectOssBackupSettings(), ...patch };
    saveProjectOssBackupSettings(next);
    setSettings(next);
  }, []);

  const refreshCloudList = useCallback(async () => {
    if (!settings.enabled || !isTauriEnvironment()) {
      setCloudProjects([]);
      setCloudListFetched(false);
      setOssUploadedIds(new Set());
      return [];
    }
    setOssBusy(true);
    setOssProgress({ percent: 15, message: '正在扫描云端项目...', kind: 'refresh', projectId: null });
    setOssMessage('正在扫描云端项目目录...');
    try {
      const locals = localProjectsRef.current;
      setOssProgress({ percent: 45, message: '正在校验并合并云端列表...', kind: 'refresh', projectId: null });
      const { projects: list, uploadedIds, listScanOk, listScanError } = await fetchCloudProjectsIndex(locals);
      syncOssBackupMarksFromIds(uploadedIds, locals);
      setOssUploadedIds(uploadedIds);
      setCloudProjects(list);
      setCloudListFetched(true);
      setOssProgress({ percent: 100, message: '刷新完成', kind: 'refresh', projectId: null });
      if (!listScanOk && listScanError) {
        setOssMessage(
          `目录扫描未成功（仍显示索引内 ${list.length} 项）。请完全退出后重新运行 tauri dev 再点刷新。${listScanError.slice(0, 80)}`
        );
      } else {
        setOssMessage('');
      }
      return list;
    } catch (e) {
      setOssMessage(formatOssInvokeError(e).slice(0, 200));
      setCloudListFetched(false);
      setOssProgress(idleOssProgress());
      return [];
    } finally {
      setOssBusy(false);
      setTimeout(() => setOssProgress(idleOssProgress()), 400);
    }
  }, [settings.enabled]);

  const uploadToCloud = useCallback(async (projectId: string) => {
    setOssBusy(true);
    setOssProgress({ percent: 0, message: '准备上传...', kind: 'upload', projectId });
    setOssMessage('');
    try {
      await uploadProjectToOss(projectId, localProjectsRef.current, (p) => {
        setOssProgress({ percent: p.percent, message: p.message, kind: 'upload', projectId });
        setOssMessage(p.message);
      });
      markProjectOssSynced(projectId);
      setOssUploadedIds((prev) => new Set(prev).add(projectId));
      setOssMessage('已上传到云端');
    } finally {
      setOssBusy(false);
      setTimeout(() => setOssProgress(idleOssProgress()), 600);
    }
  }, []);

  const downloadFromCloud = useCallback(async (projectId: string) => {
    setOssBusy(true);
    setOssProgress({ percent: 0, message: '准备同步到本地...', kind: 'download', projectId });
    setOssMessage('');
    try {
      await downloadProjectFromOss(projectId, (p) => {
        setOssProgress({ percent: p.percent, message: p.message, kind: 'download', projectId });
        setOssMessage(p.message);
      });
      markProjectOssSynced(projectId);
      setCloudProjects((prev) =>
        prev.map((p) => (p.id === projectId ? { ...p, hasLocal: true } : p))
      );
      setOssMessage('已同步到本地');
    } finally {
      setOssBusy(false);
      setTimeout(() => setOssProgress(idleOssProgress()), 600);
    }
  }, []);

  const deleteFromOss = useCallback(
    async (projectId: string) => {
      if (!isTauriEnvironment()) {
        throw new Error('删除云端项目需在 Tauri 桌面端使用');
      }
      if (!settings.enabled) {
        throw new Error('请先在项目管理设置中启用 OSS 备份');
      }
      setOssBusy(true);
      setOssProgress({ percent: 0, message: '正在删除云端文件...', kind: 'delete', projectId });
      try {
        await deleteProjectFromOss(projectId, localProjectsRef.current, (msg) => {
          setOssMessage(msg);
          setOssProgress((prev) => ({ ...prev, message: msg, kind: 'delete', projectId }));
        });
        clearProjectOssSynced(projectId);
        setOssUploadedIds((prev) => {
          const next = new Set(prev);
          next.delete(projectId);
          return next;
        });
        setCloudProjects((prev) => prev.filter((p) => p.id !== projectId));
        if (cloudListFetched) {
          await refreshCloudList();
        }
      } finally {
        setOssBusy(false);
        setTimeout(() => setOssProgress(idleOssProgress()), 400);
      }
    },
    [settings.enabled, cloudListFetched, refreshCloudList]
  );

  const isBackedUpOnOss = useCallback(
    (projectId: string) => ossUploadedIds.has(projectId) || getProjectOssSyncedAt(projectId) != null,
    [ossUploadedIds]
  );

  return {
    settings,
    updateSettings,
    listTab,
    setListTab,
    cloudProjects,
    cloudListFetched,
    ossBusy,
    ossMessage,
    ossProgress,
    ossAvailable,
    refreshCloudList,
    uploadToCloud,
    uploadAvailable: cloudBackupReady,
    downloadFromCloud,
    deleteFromOss,
    isBackedUpOnOss,
  };
}

import { useState, useEffect, useCallback } from 'react';
import {
  loadHistoryOssBackupSettings,
  saveHistoryOssBackupSettings,
  uploadHistoryToOss,
  downloadHistoryFromOss,
  registerHistoryQueueCallback,
  type HistoryOssBackupSettings,
  type HistoryOssProgress,
  HISTORY_OSS_BACKUP_CHANGED_EVENT,
} from '../utils/historyOssBackup';
import { assertMediaHostingBackupReady } from '../utils/mediaHostingBackupStorage';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT } from '../utils/mediaHostingOss';

export function useHistoryOssBackup() {
  const [settings, setSettings] = useState<HistoryOssBackupSettings>(() => loadHistoryOssBackupSettings());
  const [ossBusy, setOssBusy] = useState(false);
  const [ossMessage, setOssMessage] = useState('');
  const [ossProgress, setOssProgress] = useState(0);
  const [ossAvailable, setOssAvailable] = useState(false);

  // 队列同步状态
  const [pendingQueueCount, setPendingQueueCount] = useState(0);
  const [activeQueueTaskId, setActiveTaskId] = useState<string | undefined>(undefined);

  // 监听设置变化
  useEffect(() => {
    const handleChanged = () => {
      setSettings(loadHistoryOssBackupSettings());
    };
    window.addEventListener(HISTORY_OSS_BACKUP_CHANGED_EVENT, handleChanged);
    return () => {
      window.removeEventListener(HISTORY_OSS_BACKUP_CHANGED_EVENT, handleChanged);
    };
  }, []);

  // 检查凭证是否准备就绪（OSS 配置变更时重检）
  useEffect(() => {
    const refresh = () => {
      try {
        assertMediaHostingBackupReady();
        setOssAvailable(true);
      } catch {
        setOssAvailable(false);
      }
    };
    refresh();
    window.addEventListener(HISTORY_OSS_BACKUP_CHANGED_EVENT, refresh);
    window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener(HISTORY_OSS_BACKUP_CHANGED_EVENT, refresh);
      window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, refresh);
    };
  }, []);

  // 监听后台队列状态
  useEffect(() => {
    const unsubscribe = registerHistoryQueueCallback((pendingCount, activeId) => {
      setPendingQueueCount(pendingCount);
      setActiveTaskId(activeId);
    });
    return unsubscribe;
  }, []);

  const updateSettings = useCallback((next: Partial<HistoryOssBackupSettings>) => {
    setSettings((prev) => {
      const merged = { ...prev, ...next };
      saveHistoryOssBackupSettings(merged);
      return merged;
    });
  }, []);

  const uploadToCloud = useCallback(async () => {
    if (ossBusy) return;
    setOssBusy(true);
    setOssProgress(0);
    setOssMessage('准备上传...');
    try {
      await uploadHistoryToOss((p: HistoryOssProgress) => {
        setOssProgress(p.percent);
        setOssMessage(p.message);
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setOssMessage(`备份失败: ${msg}`);
      setOssProgress(0);
    } finally {
      setOssBusy(false);
    }
  }, [ossBusy]);

  const downloadFromCloud = useCallback(async () => {
    if (ossBusy) return;
    setOssBusy(true);
    setOssProgress(0);
    setOssMessage('准备拉取...');
    try {
      await downloadHistoryFromOss((p: HistoryOssProgress) => {
        setOssProgress(p.percent);
        setOssMessage(p.message);
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setOssMessage(`拉取失败: ${msg}`);
      setOssProgress(0);
    } finally {
      setOssBusy(false);
    }
  }, [ossBusy]);

  return {
    settings,
    updateSettings,
    ossBusy,
    ossMessage,
    ossProgress,
    ossAvailable,
    uploadToCloud,
    downloadFromCloud,
    pendingQueueCount,
    activeQueueTaskId,
  };
}

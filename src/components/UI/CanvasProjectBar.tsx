/**
 * CanvasProjectBar - 空画布项目管理快捷栏
 * 显示 4 个极简文件夹横排：前 3 个为最近项目，第 4 个为「新建」
 */

import React, { useEffect, useRef } from 'react';
import { Folder, FolderPlus, ChevronRight } from 'lucide-react';
import type { ProjectMeta } from '../../utils/projectStore';
import { ensureCacheRootReadyForWrite, localCacheManager } from '../../hooks/useCacheDirectory';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface CanvasProjectBarProps {
  isDark: boolean;
  projects: ProjectMeta[];
  isLoading: boolean;
  onRefreshList: () => Promise<ProjectMeta[]>;
  onOpenProject: (id: string, projectNameForSync?: string) => Promise<void>;
  onCreateNew: () => void;
}

export const CanvasProjectBar: React.FC<CanvasProjectBarProps> = ({
  isDark,
  projects,
  isLoading,
  onRefreshList,
  onOpenProject,
  onCreateNew,
}) => {
    useUiLanguage();
  const refreshAttemptRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const tryRefresh = async () => {
      if (cancelled) return;
      refreshAttemptRef.current += 1;
      await ensureCacheRootReadyForWrite();
      await onRefreshList();
    };

    void tryRefresh();

    const interval = window.setInterval(() => {
      if (cancelled || localCacheManager.isAvailable()) {
        if (localCacheManager.isAvailable()) {
          void tryRefresh();
        }
        window.clearInterval(interval);
        return;
      }
      if (refreshAttemptRef.current >= 40) {
        window.clearInterval(interval);
      }
    }, 250);

    const onFocus = () => {
      void tryRefresh();
    };
    window.addEventListener('focus', onFocus);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [onRefreshList]);

  const recentProjects = projects.slice(0, 3);

  const truncateName = (name: string, maxLen = 12) => {
    if (name.length <= maxLen) return name;
    return name.slice(0, maxLen - 1) + '…';
  };

  const cardClass = (interactive: boolean) => `
    sketch-card group flex h-[44px] w-[130px] items-center
    transition-[border-color,background-color] duration-200 ease-out
    ${isDark ? 'sketch-card-dark' : ''}
    ${interactive ? 'cursor-pointer' : 'cursor-default'}
    disabled:cursor-not-allowed disabled:opacity-50
  `;

  const textMuted = isDark ? 'text-zinc-500' : 'text-zinc-400';
  const textMain = isDark ? 'text-zinc-300' : 'text-zinc-800';
  const iconMuted = isDark ? 'text-zinc-500' : 'text-zinc-400';

  return (
    <div className="flex flex-col items-center gap-2 animate-in fade-in duration-500 slide-in-from-bottom-2">
      <div className="flex items-center gap-2">
        {[0, 1, 2].map((i) => {
          const project = recentProjects[i];
          const isEmpty = !project;

          return (
            <button
              key={project?.id ?? `empty-${i}`}
              type="button"
              disabled={isEmpty || isLoading}
              onClick={(e) => {
                e.stopPropagation();
                if (project) onOpenProject(project.id, project.name);
              }}
              className={cardClass(!isEmpty)}
            >
              <Folder size={16} className={`flex-shrink-0 ml-3 ${isEmpty ? iconMuted : textMain}`} />
              <span className={`flex-1 text-xs font-medium truncate mx-2 ${isEmpty ? textMuted : textMain}`}>
                {isEmpty ? tUi("暂无") : truncateName(project.name)}
              </span>
              {!isEmpty && <ChevronRight size={14} className={`flex-shrink-0 mr-2 ${iconMuted}`} />}
            </button>
          );
        })}

        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onCreateNew(); }}
          className={cardClass(true)}
        >
          <FolderPlus size={16} className={`flex-shrink-0 ml-3 ${textMain}`} />
          <span className={`flex-1 text-xs font-medium mx-2 ${textMain}`}>{tUi("新建")}</span>
          <ChevronRight size={14} className={`flex-shrink-0 mr-2 ${iconMuted}`} />
        </button>
      </div>
    </div>
  );
};

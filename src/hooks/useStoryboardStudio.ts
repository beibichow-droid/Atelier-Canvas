// Storyboard Studio 核心状态管理 Hook

import { useState, useCallback, useRef, useEffect } from 'react';
import type {
    StoryboardProject,
    Shot,
    StoryboardViewState,
    StoryboardHistory,
    DrawingStroke,
} from '../types/storyboard';
import { DEFAULT_STORYBOARD_PROJECT, DEFAULT_VIEW_STATE } from '../types/storyboard';

const STORAGE_KEY = 'qiaodoumayi_storyboard_projects';
const MAX_HISTORY = 50;

export function useStoryboardStudio() {
    // 项目状态
    const [project, setProject] = useState<StoryboardProject>(() => {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
            try {
                const projects = JSON.parse(saved);
                if (projects.length > 0) {
                    return projects[0]; // 暂时只支持一个项目
                }
            } catch (e) {
                console.error('Failed to load storyboard project:', e);
            }
        }
        
        // 创建默认项目
        return {
            ...DEFAULT_STORYBOARD_PROJECT,
            id: `project_${Date.now()}`,
            metadata: {
                created: Date.now(),
                modified: Date.now(),
                version: '1.0.0'
            }
        };
    });

    // 视图状态
    const [viewState, setViewState] = useState<StoryboardViewState>(DEFAULT_VIEW_STATE);

    // 历史记录（undo/redo）
    const historyRef = useRef<StoryboardHistory>({
        past: [],
        present: project,
        future: []
    });

    // 自动保存
    useEffect(() => {
        const timer = setTimeout(() => {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify([project]));
            } catch (e) {
                console.error('Failed to save storyboard project:', e);
            }
        }, 1000);

        return () => clearTimeout(timer);
    }, [project]);

    // 添加到历史记录
    const addToHistory = useCallback((newProject: StoryboardProject) => {
        historyRef.current = {
            past: [...historyRef.current.past, historyRef.current.present].slice(-MAX_HISTORY),
            present: newProject,
            future: []
        };
    }, []);

    // 生成新的Shot ID
    const generateShotId = useCallback(() => {
        return `shot_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    }, []);

    // 创建新镜头
    const createShot = useCallback((insertIndex?: number) => {
        const newShot: Shot = {
            id: generateShotId(),
            index: insertIndex ?? project.shots.length,
            title: `镜头 ${(insertIndex ?? project.shots.length) + 1}`,
            scene: '',
            prompt: '',
            dialogue: '',
            action: '',
            notes: '',
            durationMs: project.settings.defaultDuration,
            refImages: [],
            resultImage: null,
            resultVideo: null,
            strokes: [],
            linkedNodes: {},
            status: {
                image: 'idle',
                video: 'idle'
            },
            metadata: {
                created: Date.now(),
                modified: Date.now()
            }
        };

        const newShots = [...project.shots];
        if (insertIndex !== undefined) {
            // 插入到指定位置
            newShots.splice(insertIndex, 0, newShot);
            // 更新后续镜头的index
            for (let i = insertIndex + 1; i < newShots.length; i++) {
                newShots[i].index = i;
            }
        } else {
            // 添加到末尾
            newShots.push(newShot);
        }

        const updatedProject = {
            ...project,
            shots: newShots,
            activeShotId: newShot.id,
            metadata: {
                ...project.metadata,
                modified: Date.now()
            }
        };

        addToHistory(updatedProject);
        setProject(updatedProject);
        
        return newShot.id;
    }, [project, generateShotId, addToHistory]);

    // 删除镜头
    const deleteShot = useCallback((shotId: string) => {
        const shotIndex = project.shots.findIndex(s => s.id === shotId);
        if (shotIndex === -1) return;

        const newShots = project.shots.filter(s => s.id !== shotId);
        
        // 更新后续镜头的index
        for (let i = shotIndex; i < newShots.length; i++) {
            newShots[i].index = i;
        }

        // 如果删除的是当前镜头，选择相邻镜头
        let newActiveShotId = project.activeShotId;
        if (project.activeShotId === shotId) {
            if (newShots.length > 0) {
                const newIndex = Math.min(shotIndex, newShots.length - 1);
                newActiveShotId = newShots[newIndex]?.id || null;
            } else {
                newActiveShotId = null;
            }
        }

        const updatedProject = {
            ...project,
            shots: newShots,
            activeShotId: newActiveShotId,
            metadata: {
                ...project.metadata,
                modified: Date.now()
            }
        };

        addToHistory(updatedProject);
        setProject(updatedProject);
    }, [project, addToHistory]);

    // 复制镜头
    const duplicateShot = useCallback((shotId: string) => {
        const originalShot = project.shots.find(s => s.id === shotId);
        if (!originalShot) return;

        const newShot: Shot = {
            ...originalShot,
            id: generateShotId(),
            index: originalShot.index + 1,
            title: `${originalShot.title} 副本`,
            linkedNodes: {}, // 不复制节点关联
            status: {
                image: 'idle',
                video: 'idle'
            },
            resultImage: null,
            resultVideo: null,
            metadata: {
                created: Date.now(),
                modified: Date.now()
            }
        };

        const newShots = [...project.shots];
        newShots.splice(originalShot.index + 1, 0, newShot);
        
        // 更新后续镜头的index
        for (let i = originalShot.index + 2; i < newShots.length; i++) {
            newShots[i].index = i;
        }

        const updatedProject = {
            ...project,
            shots: newShots,
            activeShotId: newShot.id,
            metadata: {
                ...project.metadata,
                modified: Date.now()
            }
        };

        addToHistory(updatedProject);
        setProject(updatedProject);
        
        return newShot.id;
    }, [project, generateShotId, addToHistory]);

    // 更新镜头
    const updateShot = useCallback((shotId: string, updates: Partial<Shot>) => {
        const updatedProject = {
            ...project,
            shots: project.shots.map(shot => 
                shot.id === shotId 
                    ? { 
                        ...shot, 
                        ...updates,
                        metadata: {
                            ...shot.metadata,
                            modified: Date.now()
                        }
                    }
                    : shot
            ),
            metadata: {
                ...project.metadata,
                modified: Date.now()
            }
        };

        // 只有重要更改才添加到历史记录
        const importantFields = ['prompt', 'dialogue', 'action', 'strokes', 'durationMs'];
        const hasImportantChange = importantFields.some(field => field in updates);
        
        if (hasImportantChange) {
            addToHistory(updatedProject);
        }
        
        setProject(updatedProject);
    }, [project, addToHistory]);

    // 移动镜头
    const moveShot = useCallback((shotId: string, newIndex: number) => {
        const currentIndex = project.shots.findIndex(s => s.id === shotId);
        if (currentIndex === -1 || newIndex === currentIndex) return;

        const newShots = [...project.shots];
        const [movedShot] = newShots.splice(currentIndex, 1);
        newShots.splice(newIndex, 0, movedShot);

        // 更新所有镜头的index
        newShots.forEach((shot, index) => {
            shot.index = index;
        });

        const updatedProject = {
            ...project,
            shots: newShots,
            metadata: {
                ...project.metadata,
                modified: Date.now()
            }
        };

        addToHistory(updatedProject);
        setProject(updatedProject);
    }, [project, addToHistory]);

    // 设置当前镜头
    const setActiveShot = useCallback((shotId: string | null) => {
        if (project.activeShotId !== shotId) {
            setProject(prev => ({
                ...prev,
                activeShotId: shotId
            }));
        }
    }, [project.activeShotId]);

    // 添加笔画到当前镜头
    const addStrokeToShot = useCallback((shotId: string, stroke: DrawingStroke) => {
        updateShot(shotId, {
            strokes: [...(project.shots.find(s => s.id === shotId)?.strokes || []), stroke]
        });
    }, [project.shots, updateShot]);

    // 删除笔画
    const removeStrokeFromShot = useCallback((shotId: string, strokeId: string) => {
        const shot = project.shots.find(s => s.id === shotId);
        if (!shot) return;

        updateShot(shotId, {
            strokes: shot.strokes.filter(s => s.id !== strokeId)
        });
    }, [project.shots, updateShot]);

    // 清空镜头绘图
    const clearShotStrokes = useCallback((shotId: string) => {
        updateShot(shotId, { strokes: [] });
    }, [updateShot]);

    // Undo/Redo
    const undo = useCallback(() => {
        const { past, present, future } = historyRef.current;
        if (past.length === 0) return;

        const previous = past[past.length - 1];
        const newPast = past.slice(0, past.length - 1);

        historyRef.current = {
            past: newPast,
            present: previous,
            future: [present, ...future]
        };

        setProject(previous);
    }, []);

    const redo = useCallback(() => {
        const { past, present, future } = historyRef.current;
        if (future.length === 0) return;

        const next = future[0];
        const newFuture = future.slice(1);

        historyRef.current = {
            past: [...past, present],
            present: next,
            future: newFuture
        };

        setProject(next);
    }, []);

    // 切换显示模式
    const toggleMode = useCallback(() => {
        setProject(prev => ({
            ...prev,
            mode: prev.mode === 'boards' ? 'timeline' : 'boards'
        }));
    }, []);

    // 更新项目设置
    const updateProjectSettings = useCallback((updates: Partial<StoryboardProject['settings']>) => {
        const updatedProject = {
            ...project,
            settings: {
                ...project.settings,
                ...updates
            },
            metadata: {
                ...project.metadata,
                modified: Date.now()
            }
        };

        setProject(updatedProject);
    }, [project]);

    // 获取当前镜头
    const activeShot = project.shots.find(s => s.id === project.activeShotId) || null;

    // 导航
    const goToNextShot = useCallback(() => {
        if (!activeShot) return;
        const nextIndex = activeShot.index + 1;
        const nextShot = project.shots.find(s => s.index === nextIndex);
        if (nextShot) {
            setActiveShot(nextShot.id);
        }
    }, [activeShot, project.shots, setActiveShot]);

    const goToPreviousShot = useCallback(() => {
        if (!activeShot) return;
        const prevIndex = activeShot.index - 1;
        const prevShot = project.shots.find(s => s.index === prevIndex);
        if (prevShot) {
            setActiveShot(prevShot.id);
        }
    }, [activeShot, project.shots, setActiveShot]);

    // 历史状态
    const canUndo = historyRef.current.past.length > 0;
    const canRedo = historyRef.current.future.length > 0;

    return {
        // 状态
        project,
        viewState,
        setViewState,
        activeShot,
        
        // 镜头操作
        createShot,
        deleteShot,
        duplicateShot,
        updateShot,
        moveShot,
        setActiveShot,
        
        // 绘图操作
        addStrokeToShot,
        removeStrokeFromShot,
        clearShotStrokes,
        
        // 历史操作
        undo,
        redo,
        canUndo,
        canRedo,
        
        // 导航
        goToNextShot,
        goToPreviousShot,
        
        // 项目操作
        toggleMode,
        updateProjectSettings,
        
        // 工具函数
        generateShotId
    };
}

export default useStoryboardStudio;

import { useCallback, useEffect, useRef, useState } from 'react';

export function useProjectNameEditor() {
    const [projectNameComprehensive, setProjectNameComprehensive] = useState('未命名项目');
    const [, setProjectNameCompact] = useState('未命名项目');
    const [isEditingProjectName, setIsEditingProjectName] = useState(false);
    const [showNewProjectSaveHint, setShowNewProjectSaveHint] = useState(false);
    const projectNameInputRef = useRef<HTMLInputElement>(null);
    const isEditingProjectNameRef = useRef(false);
    const projectNameComprehensiveRef = useRef(projectNameComprehensive);
    const syncProjectNameToManagerRef = useRef<(name: string) => void>(() => undefined);

    useEffect(() => {
        isEditingProjectNameRef.current = isEditingProjectName;
    }, [isEditingProjectName]);
    useEffect(() => {
        projectNameComprehensiveRef.current = projectNameComprehensive;
    }, [projectNameComprehensive]);

    const finishEditingProjectName = useCallback(() => {
        if (!isEditingProjectNameRef.current) return;
        const name = (projectNameInputRef.current?.value || projectNameComprehensiveRef.current).trim() || '未命名项目';
        projectNameInputRef.current?.blur();
        setIsEditingProjectName(false);
        setShowNewProjectSaveHint(false);
        syncProjectNameToManagerRef.current(name);
    }, []);

    return {
        projectNameComprehensive,
        setProjectNameComprehensive,
        setProjectNameCompact,
        isEditingProjectName,
        setIsEditingProjectName,
        showNewProjectSaveHint,
        setShowNewProjectSaveHint,
        projectNameInputRef,
        isEditingProjectNameRef,
        syncProjectNameToManagerRef,
        finishEditingProjectName,
    };
}

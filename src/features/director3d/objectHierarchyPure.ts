import type { SceneObject } from './types';

/** 纯拓扑环路检测（零 three.js 依赖，供持久化加载路径使用，避免将 three-vendor 拖入画布首屏）。 */
export const wouldCreateParentCycle = (
    objects: SceneObject[],
    childId: string,
    parentId: string | null,
): boolean => {
    if (!parentId) return false;
    if (parentId === childId) return true;
    const byId = new Map(objects.map((object) => [object.id, object]));
    const seen = new Set<string>();
    let current = byId.get(parentId);
    while (current && !seen.has(current.id)) {
        if (current.id === childId) return true;
        seen.add(current.id);
        current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    return false;
};

/** 旧项目/损坏数据兼容：移除不存在、自引用或成环的父级（零 three.js 依赖）。 */
export const normalizeObjectHierarchy = (objects: SceneObject[]): SceneObject[] => {
    const ids = new Set(objects.map((object) => object.id));
    let next = objects.map((object) => (
        object.parentId && (object.parentId === object.id || !ids.has(object.parentId))
            ? { ...object, parentId: null }
            : object
    )) as SceneObject[];
    next.forEach((object) => {
        if (object.parentId && wouldCreateParentCycle(next, object.id, object.parentId)) {
            next = next.map((item) => item.id === object.id ? { ...item, parentId: null } as SceneObject : item);
        }
    });
    return next;
};

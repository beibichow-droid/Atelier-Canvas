type Open = () => void;

let openMaterialLibrary: Open | null = null;
let closeRoleLibrary: Open | null = null;

/** 素材库面板常驻宿主登记开关。资源库返回时不经过 App 根组件传参。 */
export function bindMaterialLibraryNavigation(bindings: { openMaterial: Open; closeRoles: Open }) {
    openMaterialLibrary = bindings.openMaterial;
    closeRoleLibrary = bindings.closeRoles;
    return () => {
        if (openMaterialLibrary === bindings.openMaterial) openMaterialLibrary = null;
        if (closeRoleLibrary === bindings.closeRoles) closeRoleLibrary = null;
    };
}

export function backToMaterialLibrary() {
    closeRoleLibrary?.();
    openMaterialLibrary?.();
}

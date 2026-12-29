import { Brush } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { WorkspaceToolbarButton } from './WorkspaceToolbarButton';

/**
 * 预览工具条里的图片工具。高清放大、抠图、裁切、多角度等与画布节点顶栏重复，统一在画布上做；
 * 这里只保留画布没有的涂鸦编辑。
 */
export function WorkspaceImageTools({ onDoodle }: { onDoodle: () => void }) {
    useUiLanguage();
    return (
        <>
            <span className="pw-action-divider" aria-hidden />
            <WorkspaceToolbarButton icon={Brush} label={tUi('涂鸦编辑')} onClick={onDoodle} />
        </>
    );
}

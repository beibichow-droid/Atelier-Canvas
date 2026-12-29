import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { FileKindIcon, WorkspaceTypeTag } from './WorkspaceFileTile';
import type { WorkspaceFile } from './workspaceFiles';

/** 文档预览左侧的同组目录：在一组文档之间来回翻，不用回到文件栏。 */
export function WorkspaceDocSidebar({ title, files, selectedId, onSelect }: {
    title: string; files: readonly WorkspaceFile[]; selectedId: string; onSelect: (id: string) => void;
}) {
    useUiLanguage();
    return (
        <nav className="pw-doc-sidebar" aria-label={tUi('同组文件')}>
            <p className="pw-doc-sidebar__title">{tUi(title)}</p>
            {files.map(file => (
                <button key={file.id} type="button" className={`pw-tree__item${file.id === selectedId ? ' is-active' : ''}`}
                    aria-current={file.id === selectedId} title={file.relPath || file.name} onClick={() => onSelect(file.id)}>
                    {file.tag ? <WorkspaceTypeTag tag={file.tag} /> : <FileKindIcon kind={file.kind} />}
                    <span>{file.name}</span>
                </button>
            ))}
        </nav>
    );
}

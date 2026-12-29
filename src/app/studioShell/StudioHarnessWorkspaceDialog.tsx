import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { harnessWorkspaceParent } from '../../utils/harnessWorkspace';
import { createStudioHomeLocalSkillWorkspace } from './studioHomeLocalSkill';
import { tUi } from '../../i18n/uiLanguage';

export function StudioHarnessWorkspaceDialog({ onClose, onCreate = createStudioHomeLocalSkillWorkspace }: { onClose: () => void; onCreate?: (name: string) => Promise<unknown> }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [name, setName] = useState('');
    const [parent, setParent] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        const element = dialog.current;
        const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        element?.showModal();
        void harnessWorkspaceParent().then(setParent).catch(cause => setError(String(cause)));
        return () => { element?.close(); if (previous?.isConnected) previous.focus(); };
    }, []);
    return createPortal(<dialog ref={dialog} className="studio-project-dialog" aria-labelledby="harness-create-workspace" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
        <form onSubmit={event => {
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            void onCreate(name).then(onClose).catch(cause => setError(cause instanceof Error ? cause.message : String(cause))).finally(() => setBusy(false));
        }}>
            <h2 id="harness-create-workspace">{tUi('新建工作区')}</h2>
            <label>{tUi('工作区名称')}<input autoFocus required maxLength={80} value={name} disabled={busy} onChange={event => setName(event.target.value)} /></label>
            <p style={{ overflowWrap: 'anywhere' }}>{parent}</p>
            {error && <p role="alert">{error}</p>}
            <footer className="studio-project-dialog-actions"><button type="button" disabled={busy} onClick={onClose}>{tUi('取消')}</button><button type="submit" className="is-primary" disabled={busy || !name.trim()}>{tUi(busy ? '正在创建…' : '创建')}</button></footer>
        </form>
    </dialog>, document.body);
}

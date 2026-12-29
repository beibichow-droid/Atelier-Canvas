const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const recent = document.getElementById('recent-items');
const error = document.getElementById('error');
let choosing = false;
let revision = 0;

function render(snapshot) {
    const active = document.activeElement;
    const selected = active?.dataset;
    for (const [key, value] of Object.entries(snapshot.theme || {})) {
        if (key.startsWith('--studio-')) document.documentElement.style.setProperty(key, value);
    }
    document.documentElement.style.colorScheme = snapshot.theme?.['--studio-content-scheme'] || 'dark';
    const groups = [['project', '最近项目'], ['chat', '最近对话'], ['harness', 'Harness 对话']];
    const fragment = document.createDocumentFragment();
    for (const [kind, label] of groups) {
        const section = document.createElement('section');
        section.className = 'group';
        section.setAttribute('role', 'group');
        section.setAttribute('aria-label', label);
        const title = document.createElement('h2');
        title.className = 'group-title';
        title.textContent = label;
        section.append(title);
        const items = (snapshot.items || []).filter(item => item.kind === kind).slice(0, 3);
        for (const item of items) {
            const button = document.createElement('button');
            button.setAttribute('role', 'menuitem');
            button.dataset.kind = kind;
            button.dataset.id = item.id;
            button.title = item.title;
            button.className = item.busy ? 'is-busy' : '';
            const dot = document.createElement('span');
            dot.className = 'dot';
            dot.setAttribute('aria-hidden', 'true');
            const name = document.createElement('span');
            name.className = 'item-title';
            name.textContent = item.title;
            button.append(dot, name);
            if (item.busy) {
                const status = document.createElement('span');
                status.className = 'hint';
                status.textContent = '进行中';
                button.append(status);
            }
            section.append(button);
        }
        if (!items.length) {
            const empty = document.createElement('div');
            empty.className = 'empty';
            empty.textContent = '暂无记录';
            section.append(empty);
        }
        fragment.append(section);
    }
    recent.replaceChildren(fragment);
    if (selected?.id) {
        const match = [...recent.querySelectorAll('button')].find(button => button.dataset.id === selected.id && button.dataset.kind === selected.kind);
        (match || recent.querySelector('button') || document.querySelector('footer button'))?.focus();
    }
}

function showError(reason) { error.textContent = String(reason); error.hidden = false; }
async function refresh() {
    const started = ++revision;
    error.hidden = true;
    try {
        const snapshot = await invoke('system_tray_snapshot');
        if (started === revision) render(snapshot);
    } catch (reason) { showError(reason); }
}
document.addEventListener('click', async event => {
    const button = event.target.closest('button[data-kind]');
    if (!button || choosing) return;
    choosing = true;
    try { await invoke('system_tray_action', { kind: button.dataset.kind, id: button.dataset.id || null }); }
    catch (reason) { showError(reason); }
    finally { choosing = false; }
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        event.preventDefault();
        void invoke('dismiss_system_tray').catch(showError);
        return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Tab'].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...document.querySelectorAll('button')];
    const index = buttons.indexOf(document.activeElement);
    const step = event.key === 'ArrowUp' || (event.key === 'Tab' && event.shiftKey) ? -1 : 1;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + step + buttons.length) % buttons.length;
    buttons[next]?.focus();
});
document.addEventListener('contextmenu', event => event.preventDefault());
await listen('atelier-tray-update', ({ payload }) => { revision++; render(payload); });
await listen('atelier-tray-shown', () => { choosing = false; document.activeElement?.blur(); void refresh(); });
await refresh();

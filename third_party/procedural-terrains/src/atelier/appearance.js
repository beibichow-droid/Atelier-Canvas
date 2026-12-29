const tokens = {
  '--bg-main': '--studio-content-bg',
  '--bg-panel': '--studio-content-surface',
  '--bg-panel-soft': '--studio-content-surface',
  '--bg-control': '--studio-content-raised',
  '--bg-elevated': '--studio-content-raised',
  '--border-subtle': '--studio-content-border',
  '--border-strong': '--studio-content-border-strong',
  '--text-main': '--studio-content-text-1',
  '--text-bright': '--studio-content-text-1',
  '--text-muted': '--studio-content-text-2',
  '--text-dim': '--studio-content-text-3',
  '--success': '--studio-content-success',
  '--warning': '--studio-content-warning',
  '--danger': '--studio-content-error',
};

export function applyAtelierAppearance({ vars = {}, isDark = true } = {}) {
  const root = document.documentElement;
  root.classList.add('atelier-embedded');
  root.dataset.atelierTone = isDark ? 'dark' : 'light';
  root.style.colorScheme = isDark ? 'dark' : 'light';
  for (const [target, source] of Object.entries(tokens)) {
    if (typeof vars[source] === 'string' && CSS.supports('color', vars[source])) root.style.setProperty(target, vars[source]);
  }
  const accent = vars['--studio-design-accent'];
  root.style.setProperty('--accent', typeof accent === 'string' && CSS.supports('color', accent) ? accent : isDark ? '#d4d4dd' : '#45454f');
  root.style.setProperty('--atelier-on-accent', vars['--studio-design-on-accent'] || (isDark ? '#171719' : '#ffffff'));
}

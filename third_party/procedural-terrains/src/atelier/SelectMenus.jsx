import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Search } from 'lucide-react';
import { translateText, useLanguage } from '../i18n/LanguageContext.jsx';

// Keep the original controlled selects and their change handlers. Only their
// embedded popup presentation is replaced, including selects in lazy panels.
export default function SelectMenus() {
  useLanguage();
  const [select, setSelect] = useState(null), [query, setQuery] = useState('');
  const menu = useRef(null), current = useRef(null); current.current = select;
  const close = (focus = false) => { if (focus) current.current?.focus({ preventScroll: true }); setSelect(null); };
  useEffect(() => {
    document.documentElement.dataset.atelierInput = 'pointer';
    const open = element => { setQuery(''); setSelect(current.current === element ? null : element); };
    const pointer = event => {
      document.documentElement.dataset.atelierInput = 'pointer';
      if (menu.current?.contains(event.target)) return;
      const element = event.target.closest?.('select');
      if (!element || element.disabled || element.multiple || element.size > 1) { close(); return; }
      event.preventDefault(); event.stopPropagation(); element.focus({ preventScroll: true }); open(element);
    };
    const key = event => {
      if (event.key === 'Tab' || event.key.startsWith('Arrow')) document.documentElement.dataset.atelierInput = 'keyboard';
      if (event.target.tagName === 'SELECT' && !event.target.disabled && !event.target.multiple && event.target.size <= 1 && ['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault(); event.stopPropagation(); open(event.target);
      }
      if (event.key === 'Escape' && current.current) { event.preventDefault(); event.stopPropagation(); close(true); }
      if (event.key === 'Tab') close();
    };
    const scroll = event => { if (!menu.current?.contains(event.target)) close(); };
    const hide = event => { if (event.data?.action === 'active' && event.data.active === false) close(); };
    document.addEventListener('pointerdown', pointer, true); document.addEventListener('keydown', key, true);
    document.addEventListener('scroll', scroll, true); window.addEventListener('resize', close); window.addEventListener('message', hide);
    return () => {
      document.removeEventListener('pointerdown', pointer, true); document.removeEventListener('keydown', key, true);
      document.removeEventListener('scroll', scroll, true); window.removeEventListener('resize', close); window.removeEventListener('message', hide);
    };
  }, []);
  useEffect(() => {
    if (!select) return;
    const expanded = select.getAttribute('aria-expanded'), controls = select.getAttribute('aria-controls');
    select.setAttribute('aria-expanded', 'true'); select.setAttribute('aria-controls', 'atelier-select-options');
    const target = menu.current?.querySelector('input, [aria-selected="true"]:not(:disabled), [role="option"]:not(:disabled)');
    target?.focus({ preventScroll: true });
    menu.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    return () => {
      expanded === null ? select.removeAttribute('aria-expanded') : select.setAttribute('aria-expanded', expanded);
      controls === null ? select.removeAttribute('aria-controls') : select.setAttribute('aria-controls', controls);
    };
  }, [select]);
  if (!select || !select.isConnected) return null;
  const options = [...select.options], rect = select.getBoundingClientRect();
  const width = Math.min(Math.max(rect.width, 210), innerWidth - 16);
  const below = innerHeight - rect.bottom - 8, above = rect.top - 8;
  const upwards = below < 180 && above > below, height = Math.min(360, upwards ? above : below);
  const label = select.getAttribute('aria-label') || select.closest('label')?.querySelector('span')?.textContent || translateText('Select an option');
  const filtered = options.filter(option => option.textContent.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const choose = option => {
    if (option.disabled || option.parentElement.disabled) return;
    select.value = option.value;
    select.dispatchEvent(new Event('change', { bubbles: true })); close(true);
  };
  const navigate = event => {
    const buttons = [...menu.current.querySelectorAll('[role="option"]:not(:disabled)')];
    const index = buttons.indexOf(document.activeElement);
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault(); event.stopPropagation();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next]?.focus();
    }
  };
  return createPortal(<div ref={menu} className="atelier-select-menu" style={{ width, maxHeight: height, left: Math.max(8, Math.min(rect.left, innerWidth - width - 8)), ...(upwards ? { bottom: innerHeight - rect.top + 5 } : { top: rect.bottom + 5 }) }} onKeyDown={navigate}>
    {options.length > 10 && <label className="atelier-select-search"><Search size={13} /><input aria-label={translateText('Search options')} placeholder={translateText('Search options…')} value={query} onChange={event => setQuery(event.target.value)} /></label>}
    <div id="atelier-select-options" role="listbox" aria-label={label} className="atelier-select-options">{filtered.map((option, index) => <button key={index} type="button" role="option" disabled={option.disabled || option.parentElement.disabled} aria-selected={option.value === select.value} onClick={() => choose(option)}><span>{option.textContent.trim()}</span>{option.value === select.value && <Check size={14} />}</button>)}{!filtered.length && <p>{translateText('No matching options')}</p>}</div>
  </div>, document.body);
}

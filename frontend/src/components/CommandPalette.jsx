import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons.jsx';

// Búsqueda rápida estilo Spotlight: Ctrl/Cmd + K para saltar a cualquier pantalla.
export default function CommandPalette({ tabs, onGo, open, setOpen }) {
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const input = useRef(null);
  const list = tabs.filter((t) => t.label.toLowerCase().includes(q.toLowerCase()));

  useEffect(() => {
    const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen((o) => !o); } else if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);
  useEffect(() => { if (open) { setQ(''); setI(0); setTimeout(() => input.current?.focus(), 0); } }, [open]);
  if (!open) return null;

  const pick = (t) => { if (t) { onGo(t.key); setOpen(false); } };
  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(list.length - 1, x + 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
    if (e.key === 'Enter') pick(list[i]);
  };
  return (
    <div className="anim-veil fixed inset-0 z-[90] flex items-start justify-center bg-black/30 px-4 pt-[18vh] backdrop-blur-sm" onClick={() => setOpen(false)}>
      <div className="glass-card anim-pop w-full max-w-md overflow-hidden rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-line px-5 py-4">
          <Icon name="buscar" size={20} className="text-greige" />
          <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setI(0); }} onKeyDown={onKeyDown} placeholder="Ir a…" className="w-full bg-transparent text-[15px] outline-none placeholder:text-greige" />
          <kbd className="rounded-md border border-line px-1.5 py-0.5 text-[10px] text-greige">esc</kbd>
        </div>
        <ul className="p-2">
          {list.map((t, n) => (
            <li key={t.key}>
              <button onMouseEnter={() => setI(n)} onClick={() => pick(t)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${n === i ? 'bg-accent text-white' : ''}`}>
                <Icon name={t.key} size={18} />{t.label}
              </button>
            </li>
          ))}
          {!list.length && <li className="px-3 py-6 text-center text-sm text-greige">Nada coincide.</li>}
        </ul>
      </div>
    </div>
  );
}

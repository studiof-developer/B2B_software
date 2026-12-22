import { useEffect } from 'react';
import { Icon } from './icons.jsx';

// Panel lateral de vidrio (como la ficha de Persiinova): cierra con Esc o tocando fuera.
export default function Sheet({ title, subtitle, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="anim-veil fixed inset-0 z-[80] bg-black/40 backdrop-blur-sm" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className="glass-card absolute inset-y-0 right-0 flex w-full max-w-xl flex-col !rounded-none sm:!rounded-l-3xl" style={{ animation: 'sheet-in .28s cubic-bezier(.2,.8,.2,1)' }}>
        <header className="flex items-start gap-3 border-b border-line p-5 pr-4">
          <div className="min-w-0 flex-1"><h2 className="break-words text-xl font-bold leading-tight">{title}</h2>{subtitle && <p className="mt-1 text-sm text-greige-ink">{subtitle}</p>}</div>
          <button onClick={onClose} aria-label="Cerrar" className="rounded-lg p-1 text-greige transition hover:bg-accent-soft hover:text-accent"><Icon name="cerrar" size={20} /></button>
        </header>
        {children}
      </aside>
      <style>{'@keyframes sheet-in{from{transform:translateX(40px);opacity:0}to{transform:none;opacity:1}}'}</style>
    </div>
  );
}

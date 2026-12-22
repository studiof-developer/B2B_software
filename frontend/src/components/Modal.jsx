import { useEffect } from 'react';
import { Icon } from './icons.jsx';

// Ventana de vidrio genérica: cierra con Esc o tocando fuera.
export default function Modal({ title, subtitle, onClose, wide = false, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="anim-veil fixed inset-0 z-[90] flex items-end justify-center overflow-y-auto bg-black/40 p-4 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`glass-card anim-pop w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} rounded-3xl p-6`} onClick={(e) => e.stopPropagation()}>
        <div className="mb-5 flex items-start gap-3">
          <div className="min-w-0 flex-1"><h2 className="text-xl font-bold">{title}</h2>{subtitle && <p className="mt-1 text-sm text-greige-ink">{subtitle}</p>}</div>
          <button onClick={onClose} aria-label="Cerrar" className="rounded-lg p-1 text-greige transition hover:bg-accent-soft hover:text-accent"><Icon name="cerrar" size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

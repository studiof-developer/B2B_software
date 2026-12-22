import { useEffect, useState } from 'react';
import { Icon } from '../components/icons.jsx';

// Reemplaza window.confirm por una hoja de vidrio. askConfirm(texto) devuelve una promesa con true/false.
let show = () => Promise.resolve(window.confirm('?'));
export const askConfirm = (message, { title = '¿Seguro?', confirmLabel = 'Confirmar', danger = true } = {}) => show({ message, title, confirmLabel, danger });

export function ConfirmHost() {
  const [req, setReq] = useState(null);
  useEffect(() => { show = (r) => new Promise((resolve) => setReq({ ...r, resolve })); return () => { show = () => Promise.resolve(false); }; }, []);
  useEffect(() => {
    if (!req) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') close(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  if (!req) return null;
  const close = (v) => { req.resolve(v); setReq(null); };
  return (
    <div className="anim-veil fixed inset-0 z-[100] flex items-end justify-center bg-black/40 p-4 backdrop-blur-sm sm:items-center" onClick={() => close(false)}>
      <div role="alertdialog" aria-modal="true" className="glass-card anim-pop w-full max-w-sm rounded-3xl p-6" onClick={(e) => e.stopPropagation()}>
        <div className={`mb-4 flex h-12 w-12 items-center justify-center rounded-2xl ${req.danger ? 'bg-danger-bg text-danger' : 'bg-accent-soft text-accent'}`}><Icon name="alerta" size={24} /></div>
        <h2 className="text-lg font-bold">{req.title}</h2>
        <p className="mt-2 whitespace-pre-line text-sm text-greige-ink">{req.message}</p>
        <div className="mt-6 flex gap-3">
          <button onClick={() => close(false)} className="flex-1 rounded-xl border border-line py-2.5 text-sm font-semibold transition hover:bg-accent-soft">Cancelar</button>
          <button autoFocus onClick={() => close(true)} className={`flex-1 rounded-xl py-2.5 text-sm font-semibold text-white transition active:scale-[0.97] ${req.danger ? 'bg-danger' : 'bg-accent'}`}>{req.confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { checkReplies, fetchReplies, updateReply } from './api.js';
import { Badge, Button, Card, PageHeader } from './components/ui.jsx';

const BOX = 'rounded-xl border border-line bg-paper/70 px-3 py-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30';
const LABEL = { interesado: 'Interesado', pregunta: 'Pregunta', no_interesado: 'No interesado', baja: 'Pide baja', derivado: 'Nos deriva', otro: 'Otro', rebote: 'Rebote' };
const TONE = { interesado: 'ok', pregunta: 'accent', no_interesado: 'neutral', baja: 'danger', derivado: 'warn', otro: 'neutral', rebote: 'danger' };
const SRC = { regla: 'por regla', ia: 'por IA', persona: 'corregida' };
const when = (d) => new Date(d).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' });

export default function Respuestas({ onChange }) {
  const [rows, setRows] = useState(null);
  const [status, setStatus] = useState('nueva');
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    const q = new URLSearchParams(); if (status) q.set('status', status); if (category) q.set('category', category);
    fetchReplies(q.toString() ? `?${q}` : '').then(setRows).catch((e) => toast.error(e.message));
    onChange?.();
  }, [status, category, onChange]);
  useEffect(() => { load(); }, [load]);

  const patch = (id, body) => updateReply(id, body).then(load).catch((e) => toast.error(e.message));
  async function check() {
    setBusy(true);
    try {
      const r = await checkReplies();
      if (r.skipped) toast(`Lectura apagada: ${r.skipped}`);
      else if (r.boxes.some((b) => b.error)) toast.error(r.boxes.find((b) => b.error).error);
      else toast.success('Buzones revisados');
      load();
    } catch (e) { toast.error(e.message); }
    setBusy(false);
  }

  return (
    <>
      <PageHeader title="Respuestas" subtitle="Lo que contestan los compradores, ya clasificado. Al responder, su secuencia se detiene sola."
        action={<Button onClick={check} disabled={busy}>{busy ? 'Revisando…' : 'Revisar ahora'}</Button>} />
      <div className="mb-4 flex flex-wrap gap-3">
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={BOX}><option value="nueva">Nuevas</option><option value="revisada">Revisadas</option><option value="">Todas</option></select>
        <select value={category} onChange={(e) => setCategory(e.target.value)} className={BOX}><option value="">Todas las categorías</option>{Object.entries(LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </div>
      <div className="grid gap-4">
        {(rows ?? []).map((r) => (
          <Card key={r.id} className="lift anim-rise">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold">{r.contactName || 'Contacto'}</h2>
              <span className="text-sm text-greige">{r.title ? `${r.title} · ` : ''}{r.companyName || 'sin empresa'}</span>
              <Badge tone={TONE[r.category]}>{LABEL[r.category]}</Badge>
              <span className="text-xs text-greige">{SRC[r.categorySource]}</span>
              <span className="ml-auto text-xs text-greige">{when(r.receivedAt)}</span>
            </div>
            {r.summary && <p className="mt-2 text-sm font-medium">{r.summary}</p>}
            {r.kind === 'respuesta' && <p className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-page/60 p-3 text-sm text-greige-ink">{r.body || '(sin texto)'}</p>}
            {r.kind === 'rebote' && <p className="mt-2 text-sm text-greige">{r.summary}. Si fue definitivo, el contacto quedó como rebotado y no se le escribe más.</p>}
            {r.kind === 'respuesta' && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <select value={r.category} onChange={(e) => patch(r.id, { category: e.target.value })} className={BOX} aria-label="Corregir categoría">
                  {Object.entries(LABEL).filter(([k]) => k !== 'rebote').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                {r.status === 'nueva' && <Button variant="ghost" onClick={() => patch(r.id, { status: 'revisada' })}>Marcar revisada</Button>}
              </div>
            )}
          </Card>
        ))}
        {rows && !rows.length && <Card><p className="text-center text-sm text-greige">No hay respuestas con este filtro. Se leen solo de buzones activos con IMAP, con el envío encendido.</p></Card>}
      </div>
    </>
  );
}

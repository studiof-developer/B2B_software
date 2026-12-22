import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { createActivity, createQuote, deleteActivity, deleteQuote, doneActivity, fetchActivities, fetchCompanyDetail, fetchPipeline, fetchQuotes, setCompanyStage, updateQuote } from './api.js';
import { Badge, Button, Card, PageHeader, Skeleton } from './components/ui.jsx';
import Modal from './components/Modal.jsx';
import { askConfirm } from './lib/confirm.jsx';

const LABEL = { nuevo: 'Nuevo', calificado: 'Calificado', contactado: 'Contactado', respondio: 'Respondió', cotizando: 'Cotizando', pedido_prueba: 'Pedido de prueba', cliente: 'Cliente' };
const BOX = 'rounded-xl border border-line bg-paper/70 px-3 py-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30';
const money = (n, c = 'USD') => new Intl.NumberFormat('es', { style: 'currency', currency: c, maximumFractionDigits: 0 }).format(n);
const when = (d) => new Date(d).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' });
const QTONE = { borrador: 'neutral', enviada: 'accent', aceptada: 'ok', rechazada: 'danger' };
const KIND = { nota: 'Nota', llamada: 'Llamada', reunion: 'Reunión', tarea: 'Tarea' };

export default function Pipeline() {
  const [cols, setCols] = useState(null);
  const [open, setOpen] = useState(null);
  const [over, setOver] = useState(null);
  const load = useCallback(() => fetchPipeline().then(setCols).catch((e) => toast.error(e.message)), []);
  useEffect(() => { load(); }, [load]);

  async function drop(stage, e) {
    e.preventDefault(); setOver(null);
    const id = Number(e.dataTransfer.getData('text/plain'));
    if (!id) return;
    try { await setCompanyStage(id, stage); load(); } catch (err) { toast.error(err.message); }
  }

  return (
    <>
      <PageHeader title="Pipeline" subtitle="Arrastra cada empresa a su etapa. Haz clic para ver cotizaciones, notas y tareas." />
      <div className="-mx-2 flex gap-4 overflow-x-auto px-2 pb-4">
        {!cols && [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-72 w-72 shrink-0 rounded-3xl" />)}
        {cols?.map((col) => (
          <section key={col.stage} onDragOver={(e) => { e.preventDefault(); setOver(col.stage); }} onDragLeave={() => setOver(null)} onDrop={(e) => drop(col.stage, e)}
            className={`glass w-72 shrink-0 rounded-3xl p-3 transition ${over === col.stage ? 'ring-2 ring-accent' : ''}`}>
            <h2 className="mb-3 flex items-center justify-between px-1 text-sm font-bold">{LABEL[col.stage]}<span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent">{col.total}</span></h2>
            <div className="flex max-h-[68vh] flex-col gap-2 overflow-y-auto">
              {col.cards.map((c) => (
                <button key={c.id} draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', String(c.id))} onClick={() => setOpen(c.id)}
                  className="lift rounded-2xl border border-line bg-paper/80 p-3 text-left active:scale-[0.98]">
                  <div className="flex items-start justify-between gap-2"><span className="text-sm font-semibold leading-tight">{c.name}</span><span className="text-xs text-greige">{c.country}</span></div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="rounded-md bg-accent-soft px-1.5 py-0.5 font-semibold text-accent">{c.score} pts</span>
                    {c.openQuote > 0 && <span className="rounded-md bg-ok-bg px-1.5 py-0.5 font-semibold text-ok">{money(c.openQuote)}</span>}
                    {c.newReplies > 0 && <span className="rounded-md bg-danger-bg px-1.5 py-0.5 font-semibold text-danger">{c.newReplies} resp.</span>}
                    {c.pendingTasks > 0 && <span className={`rounded-md px-1.5 py-0.5 font-semibold ${c.overdueTasks ? 'bg-danger-bg text-danger' : 'bg-warn-bg text-warn'}`}>{c.pendingTasks} tarea{c.pendingTasks > 1 ? 's' : ''}</span>}
                  </div>
                </button>
              ))}
              {!col.cards.length && <p className="p-4 text-center text-xs text-greige">Vacío</p>}
              {col.total > col.cards.length && <p className="p-2 text-center text-xs text-greige">+{col.total - col.cards.length} más (se muestran las de mayor puntaje)</p>}
            </div>
          </section>
        ))}
      </div>
      {open && <CompanyPanel id={open} onClose={() => { setOpen(null); load(); }} />}
    </>
  );
}

function CompanyPanel({ id, onClose }) {
  const [d, setD] = useState(null);
  const [quotes, setQuotes] = useState([]);
  const [acts, setActs] = useState([]);
  const [q, setQ] = useState(null);
  const [a, setA] = useState({ kind: 'nota', text: '', dueAt: '' });
  const reload = useCallback(() => {
    fetchCompanyDetail(id).then(setD).catch((e) => toast.error(e.message));
    fetchQuotes(id).then(setQuotes).catch(() => {});
    fetchActivities(`?companyId=${id}`).then(setActs).catch(() => {});
  }, [id]);
  useEffect(() => { reload(); }, [reload]);
  const run = (p) => p.then(reload).catch((e) => toast.error(e.message));

  async function saveQuote(e) {
    e.preventDefault();
    try {
      const body = { companyId: id, product: q.product, quantity: Number(q.quantity), unitPrice: Number(q.unitPrice), validUntil: q.validUntil || undefined, notes: q.notes || undefined };
      if (q.paymentTerms) body.paymentTerms = q.paymentTerms; if (q.leadDays) body.leadDays = Number(q.leadDays); if (q.incoterm) body.incoterm = q.incoterm;
      await createQuote(body); setQ(null); toast.success('Cotización creada como borrador'); reload();
    } catch (err) { toast.error(err.message); }
  }
  async function addAct(e) {
    e.preventDefault();
    try { await createActivity({ companyId: id, kind: a.kind, text: a.text, dueAt: a.dueAt ? new Date(a.dueAt).toISOString() : undefined }); setA({ kind: 'nota', text: '', dueAt: '' }); reload(); } catch (err) { toast.error(err.message); }
  }
  async function move(quote, status) {
    const label = { enviada: 'Se marca como enviada y la empresa pasa a "Cotizando". Recuerda que el sistema no manda el PDF: envíala tú por correo.', aceptada: 'Se marca como aceptada y la empresa pasa a "Pedido de prueba".', rechazada: 'Se marca como rechazada.' }[status];
    if (await askConfirm(label, { title: `¿Marcar ${status}?`, confirmLabel: 'Sí, marcar', danger: false })) run(updateQuote(quote.id, { status }));
  }

  return (
    <Modal title={d?.company.name ?? 'Cargando…'} subtitle={d && `${d.company.country} · ${LABEL[d.company.stage] ?? d.company.stage} · ${d.company.score} pts`} onClose={onClose} wide>
      {!d ? <Skeleton className="h-40" /> : (
        <div className="space-y-6">
          <section>
            <h3 className="mb-2 text-sm font-bold">Contactos</h3>
            {d.contacts.map((c) => <p key={c.id} className="text-sm"><span className="font-medium">{c.name || c.email}</span> <span className="text-greige">{c.title} · {c.email} {c.isPurchasing ? '· compras' : ''}</span></p>)}
            {!d.contacts.length && <p className="text-sm text-greige">Sin contactos todavía.</p>}
            {d.replies.map((r) => <p key={r.id} className="mt-1 text-sm"><Badge tone={r.status === 'nueva' ? 'danger' : 'neutral'}>{r.category}</Badge> {r.summary ?? 'Respuesta'} <span className="text-xs text-greige">{when(r.receivedAt)}</span></p>)}
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-bold">Cotizaciones</h3><Button variant="ghost" onClick={() => setQ(q ? null : { product: '', quantity: '', unitPrice: '', paymentTerms: '', leadDays: '', incoterm: '', validUntil: '', notes: '' })}>{q ? 'Cancelar' : 'Nueva cotización'}</Button></div>
            {q && (
              <form onSubmit={saveQuote} className="mb-3 grid gap-3 rounded-2xl border border-line p-3 sm:grid-cols-3">
                <input className={`${BOX} sm:col-span-3`} placeholder="Producto (p. ej. Drill 8 oz)" value={q.product} onChange={(e) => setQ({ ...q, product: e.target.value })} required />
                <input className={BOX} type="number" min="1" placeholder="Cantidad" value={q.quantity} onChange={(e) => setQ({ ...q, quantity: e.target.value })} required />
                <input className={BOX} type="number" min="0" step="0.01" placeholder="Precio unitario (USD)" value={q.unitPrice} onChange={(e) => setQ({ ...q, unitPrice: e.target.value })} required />
                <input className={BOX} type="date" title="Válida hasta" value={q.validUntil} onChange={(e) => setQ({ ...q, validUntil: e.target.value })} />
                <input className={BOX} placeholder="Incoterm (si no, el configurado)" value={q.incoterm} onChange={(e) => setQ({ ...q, incoterm: e.target.value })} />
                <input className={BOX} placeholder="Condiciones de pago (opcional)" value={q.paymentTerms} onChange={(e) => setQ({ ...q, paymentTerms: e.target.value })} />
                <input className={BOX} type="number" min="0" placeholder="Días de entrega (opcional)" value={q.leadDays} onChange={(e) => setQ({ ...q, leadDays: e.target.value })} />
                <textarea className={`${BOX} sm:col-span-3`} rows={2} placeholder="Notas internas" value={q.notes} onChange={(e) => setQ({ ...q, notes: e.target.value })} />
                <div className="sm:col-span-3"><Button>Guardar borrador</Button></div>
              </form>
            )}
            {quotes.map((x) => (
              <Card key={x.id} className="mb-2 !p-4">
                <div className="flex flex-wrap items-center gap-2"><span className="font-bold">{x.number}</span><Badge tone={QTONE[x.status]}>{x.status}</Badge><span className="ml-auto text-lg font-bold">{money(x.total, x.currency)}</span></div>
                <p className="mt-1 text-sm">{x.product} · {x.quantity} u. × {x.unitPrice} · {x.incoterm} · {x.paymentTerms} · {x.leadDays} días</p>
                {x.warnings.map((w) => <p key={w} className="mt-1 text-xs text-warn">⚠ {w}</p>)}
                <div className="mt-2 flex gap-2">
                  {x.status === 'borrador' && <><Button variant="ghost" onClick={() => move(x, 'enviada')}>Marcar enviada</Button><Button variant="ghost" onClick={async () => { if (await askConfirm('Se borra este borrador.', { title: '¿Borrar borrador?', confirmLabel: 'Borrar' })) run(deleteQuote(x.id)); }}>Borrar</Button></>}
                  {x.status === 'enviada' && <><Button variant="ghost" onClick={() => move(x, 'aceptada')}>Aceptada</Button><Button variant="ghost" onClick={() => move(x, 'rechazada')}>Rechazada</Button></>}
                </div>
              </Card>
            ))}
            {!quotes.length && !q && <p className="text-sm text-greige">Sin cotizaciones.</p>}
          </section>

          <section>
            <h3 className="mb-2 text-sm font-bold">Notas y tareas</h3>
            <form onSubmit={addAct} className="mb-3 flex flex-wrap gap-2">
              <select className={BOX} value={a.kind} onChange={(e) => setA({ ...a, kind: e.target.value })}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <input className={`${BOX} min-w-48 flex-1`} placeholder="Qué pasó o qué hay que hacer" value={a.text} onChange={(e) => setA({ ...a, text: e.target.value })} required />
              {a.kind === 'tarea' && <input className={BOX} type="datetime-local" value={a.dueAt} onChange={(e) => setA({ ...a, dueAt: e.target.value })} required />}
              <Button>Agregar</Button>
            </form>
            {acts.map((x) => (
              <div key={x.id} className="flex items-start gap-2 border-b border-line py-2 text-sm last:border-0">
                {x.kind === 'tarea' ? <input type="checkbox" className="mt-1" checked={Boolean(x.doneAt)} onChange={(e) => run(doneActivity(x.id, e.target.checked))} /> : <span className="mt-0.5 w-4" />}
                <div className="min-w-0 flex-1"><span className={x.doneAt ? 'line-through opacity-60' : ''}>{x.text}</span>
                  <div className="text-xs text-greige">{KIND[x.kind]} · {x.author ?? '—'} · {when(x.createdAt)}{x.dueAt ? ` · vence ${when(x.dueAt)}` : ''}</div></div>
                <button onClick={() => run(deleteActivity(x.id))} className="text-xs text-greige transition hover:text-danger">Borrar</button>
              </div>
            ))}
            {!acts.length && <p className="text-sm text-greige">Aún no hay notas ni tareas.</p>}
          </section>
        </div>
      )}
    </Modal>
  );
}

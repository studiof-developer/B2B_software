import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { createActivity, createQuote, deleteActivity, deleteQuote, doneActivity, fetchActivities, fetchAssignees, fetchCompanyDetail, fetchQuotes, fetchTimeline, patchCompany, updateQuote } from './api.js';
import { Badge, Button, Card, Skeleton, Title } from './components/ui.jsx';
import Sheet from './components/Sheet.jsx';
import { askConfirm } from './lib/confirm.jsx';

export const STAGE_LABEL = { nuevo: 'Nuevo', calificado: 'Calificado', contactado: 'Contactado', respondio: 'Respondió', cotizando: 'Cotizando', pedido_prueba: 'Pedido de prueba', cliente: 'Cliente' };
export const BOX = 'rounded-xl border border-line bg-paper/70 px-3 py-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30';
export const money = (n, c = 'USD') => new Intl.NumberFormat('es', { style: 'currency', currency: c, maximumFractionDigits: 0 }).format(n ?? 0);
const when = (d) => new Date(d).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' });
const QTONE = { borrador: 'neutral', enviada: 'accent', aceptada: 'ok', rechazada: 'danger' };
const OUTCOME = { contesto: 'Contestó', no_contesto: 'No contestó', buzon: 'Buzón de voz', numero_equivocado: 'Número equivocado' };
const TL = { etapa: ['Etapa', 'accent'], nota: ['Nota', 'neutral'], llamada: ['Llamada', 'neutral'], reunion: ['Reunión', 'neutral'], tarea: ['Tarea', 'warn'], correo: ['Correo', 'neutral'], respuesta: ['Respuesta', 'ok'], cotizacion: ['Cotización', 'accent'] };

export default function PipelineDrawer({ id, onClose, onRequestMove }) {
  const [d, setD] = useState(null);
  const [tab, setTab] = useState('resumen');
  const [people, setPeople] = useState([]);
  const [tl, setTl] = useState([]);
  const [acts, setActs] = useState([]);
  const [quotes, setQuotes] = useState([]);
  const reload = useCallback(() => {
    fetchCompanyDetail(id).then(setD).catch((e) => toast.error(e.message));
    fetchTimeline(id).then(setTl).catch(() => {});
    fetchActivities(`?companyId=${id}`).then(setActs).catch(() => {});
    fetchQuotes(id).then(setQuotes).catch(() => {});
  }, [id]);
  useEffect(() => { reload(); fetchAssignees().then(setPeople).catch(() => {}); }, [reload]);
  const run = (p, ok) => p.then(() => { if (ok) toast.success(ok); reload(); }).catch((e) => toast.error(e.message));
  const pending = acts.filter((a) => a.kind === 'tarea' && !a.doneAt).length;
  const c = d?.company;

  return (
    <Sheet title={c?.name ?? 'Cargando…'} subtitle={c && `${c.country} · ${c.score} pts`} onClose={onClose}>
      {!d ? <div className="space-y-3 p-5"><Skeleton className="h-10" /><Skeleton className="h-40" /></div> : (
        <>
          <div className="grid gap-3 border-b border-line p-5 sm:grid-cols-2">
            <label className="text-xs text-greige">Etapa
              <select className={`${BOX} mt-1 w-full`} value={c.stage} onChange={(e) => onRequestMove({ id: c.id, name: c.name, from: c.stage, to: e.target.value, value: c.estimatedValue, done: reload })}>
                {Object.entries(STAGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}<option value="descartado">Perdida / descartada</option>
              </select></label>
            <label className="text-xs text-greige">Responsable
              <select className={`${BOX} mt-1 w-full`} value={c.ownerId ?? ''} onChange={(e) => run(patchCompany(id, { ownerId: e.target.value ? Number(e.target.value) : null }), 'Responsable actualizado')}>
                <option value="">Sin asignar</option>{people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
              </select></label>
          </div>
          <nav className="flex gap-1 overflow-x-auto border-b border-line px-3" role="tablist">
            {[['resumen', 'Resumen'], ['actividad', 'Actividad'], ['tareas', `Tareas${pending ? ` (${pending})` : ''}`], ['cotizaciones', `Cotizaciones${quotes.length ? ` (${quotes.length})` : ''}`]].map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition ${tab === k ? 'border-accent text-accent' : 'border-transparent text-greige-ink hover:text-accent'}`}>{l}</button>
            ))}
          </nav>
          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {tab === 'resumen' && <Resumen d={d} id={id} run={run} />}
            {tab === 'actividad' && <Actividad id={id} tl={tl} reload={reload} />}
            {tab === 'tareas' && <Tareas id={id} acts={acts} run={run} reload={reload} />}
            {tab === 'cotizaciones' && <Cotizaciones id={id} quotes={quotes} run={run} reload={reload} />}
          </div>
        </>
      )}
    </Sheet>
  );
}

function Resumen({ d, id, run }) {
  const c = d.company;
  const [value, setValue] = useState(c.estimatedValue || '');
  const [tag, setTag] = useState('');
  const addTag = (e) => { e.preventDefault(); if (!tag.trim()) return; run(patchCompany(id, { tags: [...c.tags, tag] })); setTag(''); };
  return (
    <div className="space-y-6">
      <section>
        <Title icon="dinero" size="sm" className="mb-2">Valor estimado de la oportunidad</Title>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); run(patchCompany(id, { estimatedValue: Number(value) || 0 }), 'Valor guardado'); }}>
          <input className={`${BOX} w-44`} type="number" min="0" step="100" placeholder="USD" value={value} onChange={(e) => setValue(e.target.value)} />
          <Button variant="ghost">Guardar</Button>
        </form>
        <p className="mt-1 text-xs text-greige">Si hay una cotización abierta, el tablero usa su total; si no, este valor.</p>
        {c.stage === 'cliente' && c.wonValue != null && <p className="mt-2 text-sm">Venta registrada: <b>{money(c.wonValue)}</b></p>}
        {c.discardReason && <p className="mt-2 text-sm text-danger">Perdida: {c.discardReason}</p>}
      </section>
      <section>
        <Title icon="etiqueta" size="sm" className="mb-2">Etiquetas</Title>
        <div className="flex flex-wrap items-center gap-2">
          {c.tags.map((t) => <span key={t} className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent">{t}<button aria-label={`Quitar ${t}`} onClick={() => run(patchCompany(id, { tags: c.tags.filter((x) => x !== t) }))}>×</button></span>)}
          <form onSubmit={addTag}><input className={`${BOX} !py-1 text-xs`} placeholder="Nueva etiqueta…" maxLength={30} value={tag} onChange={(e) => setTag(e.target.value)} /></form>
        </div>
      </section>
      <section>
        <Title icon="contactos" size="sm" className="mb-2">Contactos</Title>
        {d.contacts.map((x) => <p key={x.id} className="py-0.5 text-sm"><span className="font-medium">{x.name || x.email}</span> <span className="text-greige">{x.title} · {x.email} {x.isPurchasing ? '· compras' : ''}</span></p>)}
        {!d.contacts.length && <p className="text-sm text-greige">Sin contactos todavía.</p>}
        {d.replies.map((r) => <p key={r.id} className="mt-1 text-sm"><Badge tone={r.status === 'nueva' ? 'danger' : 'neutral'}>{r.category}</Badge> {r.summary ?? 'Respuesta'} <span className="text-xs text-greige">{when(r.receivedAt)}</span></p>)}
      </section>
      <section className="text-sm text-greige-ink">
        <Title icon="importadores" size="sm" className="mb-2">Datos de aduana</Title>
        <p>{c.totalUnits?.toLocaleString('es')} unidades importadas · valor unitario {c.unitValue ? money(c.unitValue) : '—'}</p>
        {c.domain && <p>{c.domain}</p>}
      </section>
    </div>
  );
}

function Actividad({ id, tl, reload }) {
  const [mode, setMode] = useState('nota');
  const [text, setText] = useState('');
  const [outcome, setOutcome] = useState('contesto');
  async function save(e) {
    e.preventDefault();
    try { await createActivity({ companyId: id, kind: mode, text, outcome: mode === 'llamada' ? outcome : undefined }); setText(''); toast.success(mode === 'nota' ? 'Nota guardada' : 'Llamada registrada'); reload(); } catch (err) { toast.error(err.message); }
  }
  return (
    <div className="space-y-5">
      <form onSubmit={save} className="space-y-2 rounded-2xl border border-line p-3">
        <div className="flex gap-2">{[['nota', 'Nota'], ['llamada', 'Registrar llamada']].map(([k, l]) => <button type="button" key={k} onClick={() => setMode(k)} className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${mode === k ? 'bg-accent text-white' : 'bg-accent-soft text-accent'}`}>{l}</button>)}</div>
        {mode === 'llamada' && <select className={BOX} value={outcome} onChange={(e) => setOutcome(e.target.value)}>{Object.entries(OUTCOME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}
        <textarea className={`${BOX} w-full`} rows={3} required maxLength={2000} placeholder={mode === 'nota' ? 'Nota interna sobre la empresa o la negociación…' : 'Qué se habló…'} value={text} onChange={(e) => setText(e.target.value)} />
        <Button>Guardar</Button>
      </form>
      <ol className="relative space-y-4 border-l border-line pl-5">
        {tl.map((t, i) => { const [label, tone] = TL[t.type] ?? [t.type, 'neutral']; return (
          <li key={i} className="relative"><span className="absolute -left-[1.62rem] top-1.5 h-2.5 w-2.5 rounded-full bg-accent" />
            <div className="flex flex-wrap items-center gap-2 text-xs text-greige"><Badge tone={tone}>{label}</Badge>{when(t.at)}{t.by && <span>· {t.by}</span>}</div>
            <p className="mt-1 whitespace-pre-wrap text-sm">{t.text}</p></li>); })}
        {!tl.length && <p className="text-sm text-greige">Todavía no hay actividad.</p>}
      </ol>
    </div>
  );
}

function Tareas({ id, acts, run, reload }) {
  const [a, setA] = useState({ text: '', dueAt: '' });
  const tasks = acts.filter((x) => x.kind === 'tarea');
  async function add(e) {
    e.preventDefault();
    try { await createActivity({ companyId: id, kind: 'tarea', text: a.text, dueAt: new Date(a.dueAt).toISOString() }); setA({ text: '', dueAt: '' }); reload(); } catch (err) { toast.error(err.message); }
  }
  return (
    <div className="space-y-4">
      <form onSubmit={add} className="flex flex-wrap gap-2">
        <input className={`${BOX} min-w-48 flex-1`} required placeholder="Qué hay que hacer" value={a.text} onChange={(e) => setA({ ...a, text: e.target.value })} />
        <input className={BOX} type="datetime-local" required value={a.dueAt} onChange={(e) => setA({ ...a, dueAt: e.target.value })} />
        <Button>Agregar</Button>
      </form>
      {tasks.map((x) => { const late = !x.doneAt && new Date(x.dueAt) < new Date(); return (
        <div key={x.id} className="flex items-start gap-3 border-b border-line py-2 text-sm last:border-0">
          <input type="checkbox" className="mt-1" checked={Boolean(x.doneAt)} onChange={(e) => run(doneActivity(x.id, e.target.checked))} aria-label="Marcar hecha" />
          <div className="min-w-0 flex-1"><span className={x.doneAt ? 'line-through opacity-60' : ''}>{x.text}</span>
            <div className={`text-xs ${late ? 'font-semibold text-danger' : 'text-greige'}`}>{late ? 'Vencida · ' : ''}{when(x.dueAt)} · {x.author ?? '—'}</div></div>
          <button onClick={() => run(deleteActivity(x.id))} className="text-xs text-greige transition hover:text-danger">Borrar</button>
        </div>); })}
      {!tasks.length && <p className="text-sm text-greige">Sin tareas. Agrega el próximo seguimiento.</p>}
    </div>
  );
}

function Cotizaciones({ id, quotes, run, reload }) {
  const [q, setQ] = useState(null);
  async function save(e) {
    e.preventDefault();
    try {
      const body = { companyId: id, product: q.product, quantity: Number(q.quantity), unitPrice: Number(q.unitPrice), validUntil: q.validUntil || undefined, notes: q.notes || undefined };
      if (q.paymentTerms) body.paymentTerms = q.paymentTerms; if (q.leadDays) body.leadDays = Number(q.leadDays); if (q.incoterm) body.incoterm = q.incoterm;
      await createQuote(body); setQ(null); toast.success('Cotización creada como borrador'); reload();
    } catch (err) { toast.error(err.message); }
  }
  async function move(x, status) {
    const label = { enviada: 'Se marca como enviada y la empresa pasa a "Cotizando". El sistema no manda el PDF: envíala tú por correo.', aceptada: 'Se marca como aceptada y la empresa pasa a "Pedido de prueba".', rechazada: 'Se marca como rechazada.' }[status];
    if (await askConfirm(label, { title: `¿Marcar ${status}?`, confirmLabel: 'Sí, marcar', danger: false })) run(updateQuote(x.id, { status }));
  }
  return (
    <div className="space-y-3">
      <Button variant="ghost" onClick={() => setQ(q ? null : { product: '', quantity: '', unitPrice: '', paymentTerms: '', leadDays: '', incoterm: '', validUntil: '', notes: '' })}>{q ? 'Cancelar' : 'Nueva cotización'}</Button>
      {q && (
        <form onSubmit={save} className="grid gap-3 rounded-2xl border border-line p-3 sm:grid-cols-3">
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
        <Card key={x.id} className="!p-4">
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
    </div>
  );
}

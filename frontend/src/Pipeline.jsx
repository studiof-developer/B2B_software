import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { bulkAssign, fetchAssignees, fetchPipeline, fetchPipelineConfig, movePipeline, savePipelineConfig } from './api.js';
import { Badge, Button, Card, PageHeader, Skeleton } from './components/ui.jsx';
import Modal from './components/Modal.jsx';
import { Icon } from './components/icons.jsx';
import PipelineDrawer, { BOX, STAGE_LABEL, money } from './PipelineDrawer.jsx';

const COLOR = { nuevo: '#94a3b8', calificado: '#60a5fa', contactado: '#a78bfa', respondio: '#f59e0b', cotizando: '#6366f1', pedido_prueba: '#14b8a6', cliente: '#22c55e' };
const EMPTY = { q: '', owner: '', tag: '', stale: false, overdue: false };
const daysIn = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
const short = (d) => new Date(d).toLocaleDateString('es', { day: 'numeric', month: 'short' });

function applyMove(board, id, to) {
  let card; const stages = board.stages.map((s) => { const c = s.cards.find((x) => x.id === id); if (c) card = c; return { ...s, cards: s.cards.filter((x) => x.id !== id), total: c ? s.total - 1 : s.total, value: c ? s.value - c.value : s.value }; });
  if (!card) return board;
  return { ...board, stages: stages.map((s) => (s.stage === to ? { ...s, cards: [{ ...card, stage: to, stale: false, stageChangedAt: new Date().toISOString() }, ...s.cards], total: s.total + 1, value: s.value + card.value } : s)) };
}

export default function Pipeline({ me }) {
  const [board, setBoard] = useState(null);
  const [filters, setFilters] = useState(EMPTY);
  const [search, setSearch] = useState('');
  const [view, setView] = useState('board');
  const [open, setOpen] = useState(null);
  const [move, setMove] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [over, setOver] = useState(null);
  const [people, setPeople] = useState([]);
  const [settings, setSettings] = useState(false);
  const [picked, setPicked] = useState(new Set());
  const [sort, setSort] = useState({ key: 'lastActivityAt', dir: 'desc' });

  const qs = useMemo(() => {
    const p = new URLSearchParams();
    if (filters.q) p.set('q', filters.q); if (filters.owner) p.set('owner', filters.owner); if (filters.tag) p.set('tag', filters.tag);
    if (filters.stale) p.set('stale', '1'); if (filters.overdue) p.set('overdue', '1');
    if (view === 'list') p.set('perStage', '300');
    return p.toString() ? `?${p}` : '';
  }, [filters, view]);
  const load = useCallback(() => fetchPipeline(qs).then(setBoard).catch((e) => toast.error(e.message)), [qs]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { fetchAssignees().then(setPeople).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(() => setFilters((f) => (f.q === search.trim() ? f : { ...f, q: search.trim() })), 300); return () => clearTimeout(t); }, [search]);

  const tags = useMemo(() => [...new Set((board?.stages ?? []).flatMap((s) => s.cards.flatMap((c) => c.tags)))].sort(), [board]);
  const dirty = JSON.stringify(filters) !== JSON.stringify(EMPTY) || search !== '';

  async function perform(req, extras = {}) {
    setMove(null);
    const before = board;
    if (req.to !== 'descartado') setBoard((b) => applyMove(b, req.id, req.to)); // optimista: se revierte si falla
    try { await movePipeline(req.id, { stage: req.to, ...extras }); if (req.to === 'cliente') toast.success('¡Venta registrada! 🎉'); else if (req.to === 'descartado') toast('Marcada como perdida'); req.done?.(); }
    catch (e) { setBoard(before); toast.error(e.message); }
    load();
  }
  function requestMove(req) {
    if (req.to === req.from) return;
    if (req.to === 'cliente' || req.to === 'descartado') setMove(req); else perform(req);
  }
  function drop(to, e) {
    e.preventDefault(); setOver(null); setDragging(false);
    const id = Number(e.dataTransfer.getData('text/plain'));
    const from = board.stages.find((s) => s.cards.some((c) => c.id === id));
    const card = from?.cards.find((c) => c.id === id);
    if (card) requestMove({ id, name: card.name, from: from.stage, to, value: card.value });
  }

  const s = board?.summary;
  const rows = useMemo(() => {
    const all = (board?.stages ?? []).flatMap((st) => st.cards.map((c) => ({ ...c, stage: st.stage })));
    const get = (c) => (sort.key === 'daysIn' ? -new Date(c.stageChangedAt).getTime() : c[sort.key] ?? '');
    return all.sort((a, b) => { const x = get(a); const y = get(b); return (x < y ? -1 : x > y ? 1 : 0) * (sort.dir === 'asc' ? 1 : -1); });
  }, [board, sort]);
  const th = (key, label) => <th><button onClick={() => setSort((o) => ({ key, dir: o.key === key && o.dir === 'desc' ? 'asc' : 'desc' }))} className="font-semibold">{label}{sort.key === key ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}</button></th>;

  async function assignPicked(v) {
    try { await bulkAssign([...picked], v === '' ? null : Number(v)); toast.success('Responsable actualizado'); setPicked(new Set()); load(); } catch (e) { toast.error(e.message); }
  }

  return (
    <>
      <PageHeader title="Pipeline"
        subtitle={s ? `${s.count} en juego · ${money(s.value)}${s.weighted !== null ? ` · ${money(s.weighted)} ponderado` : ''}${s.won ? ` · ${money(s.won)} ganado` : ''}` : 'Tus oportunidades de exportación, de principio a fin.'}
        action={<div className="flex flex-wrap items-center gap-2">
          <div className="glass flex rounded-xl p-1" role="group" aria-label="Tipo de vista">{[['board', 'Tablero'], ['list', 'Lista']].map(([k, l]) => <button key={k} aria-pressed={view === k} onClick={() => setView(k)} className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${view === k ? 'bg-accent text-white shadow' : 'text-greige-ink hover:text-accent'}`}>{l}</button>)}</div>
          <a href={`/api/pipeline/export.csv${qs.replace('&perStage=300', '').replace('?perStage=300', '')}`} className="rounded-xl border border-line px-3 py-2 text-sm font-medium text-greige-ink transition hover:border-accent/40 hover:text-accent">Exportar CSV</a>
          {me?.role === 'admin' && <Button variant="ghost" onClick={() => setSettings(true)}>Ajustes</Button>}
        </div>} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input className={`${BOX} w-64`} placeholder="Buscar empresa…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar empresa" />
        <select className={BOX} value={filters.owner} onChange={(e) => setFilters({ ...filters, owner: e.target.value })} aria-label="Filtrar por responsable">
          <option value="">Todos los responsables</option><option value="me">Mis oportunidades</option><option value="unassigned">Sin asignar</option>
          {people.filter((p) => p.id !== me?.id).map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
        </select>
        {tags.length > 0 && <select className={BOX} value={filters.tag} onChange={(e) => setFilters({ ...filters, tag: e.target.value })} aria-label="Filtrar por etiqueta"><option value="">Todas las etiquetas</option>{tags.map((t) => <option key={t} value={t}>{t}</option>)}</select>}
        <label className={`${BOX} flex cursor-pointer items-center gap-2`}><input type="checkbox" checked={filters.stale} onChange={(e) => setFilters({ ...filters, stale: e.target.checked })} />Desatendidas{board ? ` (${board.staleDays} d)` : ''}</label>
        <label className={`${BOX} flex cursor-pointer items-center gap-2`}><input type="checkbox" checked={filters.overdue} onChange={(e) => setFilters({ ...filters, overdue: e.target.checked })} />Tareas vencidas</label>
        {dirty && <Button variant="ghost" onClick={() => { setFilters(EMPTY); setSearch(''); }}>Limpiar</Button>}
      </div>

      {!board && <div className="flex gap-4 overflow-hidden">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-72 w-72 shrink-0 rounded-3xl" />)}</div>}

      {board && view === 'board' && (
        <div className="-mx-2 flex gap-4 overflow-x-auto px-2 pb-4">
          {board.stages.map((col) => (
            <section key={col.stage} aria-label={`Etapa ${STAGE_LABEL[col.stage]}`} onDragOver={(e) => { e.preventDefault(); setOver(col.stage); }} onDragLeave={() => setOver(null)} onDrop={(e) => drop(col.stage, e)}
              className={`glass w-72 shrink-0 rounded-3xl p-3 transition ${over === col.stage ? 'ring-2 ring-accent' : ''}`}>
              <header className="mb-1 flex items-center gap-2 px-1"><span className="h-2.5 w-2.5 rounded-full" style={{ background: COLOR[col.stage] }} /><h2 className="flex-1 truncate text-sm font-bold">{STAGE_LABEL[col.stage]}</h2><span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">{col.total}</span></header>
              <p className="mb-2 px-1 text-xs text-greige">{col.value > 0 ? money(col.value) : '—'}{col.probability !== null && col.stage !== 'cliente' ? ` · ${col.probability}%${col.weighted ? ` → ${money(col.weighted)}` : ''}` : ''}</p>
              <div className="flex max-h-[64vh] min-h-24 flex-col gap-2 overflow-y-auto">
                {col.cards.map((c) => <Tarjeta key={c.id} c={c} stage={col.stage} onOpen={setOpen} onDragStart={() => setDragging(true)} onDragEnd={() => setDragging(false)} onMove={(to) => requestMove({ id: c.id, name: c.name, from: col.stage, to, value: c.value })} />)}
                {!col.cards.length && <p className="rounded-xl border border-dashed border-line p-5 text-center text-xs text-greige">Arrastra empresas aquí</p>}
                {col.total > col.cards.length && <p className="p-2 text-center text-xs text-greige">+{col.total - col.cards.length} más: usa la vista Lista o afina los filtros</p>}
              </div>
            </section>
          ))}
          {dragging && (
            <section onDragOver={(e) => { e.preventDefault(); setOver('descartado'); }} onDragLeave={() => setOver(null)} onDrop={(e) => drop('descartado', e)}
              className={`anim-pop flex w-56 shrink-0 flex-col items-center justify-center rounded-3xl border-2 border-dashed p-6 text-center text-sm font-semibold transition ${over === 'descartado' ? 'border-danger bg-danger-bg text-danger' : 'border-line text-greige'}`}>
              Suelta aquí para marcar como perdida
            </section>
          )}
        </div>
      )}

      {board && view === 'list' && (
        <Card className="!p-0 overflow-x-auto">
          {picked.size > 0 && <div className="flex items-center gap-3 border-b border-line p-3 text-sm"><b>{picked.size} seleccionadas</b>
            <select className={BOX} defaultValue="__" onChange={(e) => { if (e.target.value !== '__') assignPicked(e.target.value); }}><option value="__" disabled>Asignar a…</option><option value="">Sin asignar</option>{people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</select>
            <Button variant="ghost" onClick={() => setPicked(new Set())}>Quitar selección</Button></div>}
          <table className="dt"><thead><tr>
            <th><input type="checkbox" aria-label="Seleccionar todas" checked={rows.length > 0 && picked.size === rows.length} onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /></th>
            {th('name', 'Empresa')}{th('country', 'País')}{th('stage', 'Etapa')}{th('value', 'Valor')}{th('ownerName', 'Responsable')}{th('daysIn', 'En etapa')}{th('pendingTasks', 'Tareas')}{th('lastActivityAt', 'Última actividad')}
          </tr></thead><tbody>
            {rows.map((r) => (
              <tr key={r.id} className="cursor-pointer" onClick={() => setOpen(r.id)}>
                <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Seleccionar ${r.name}`} checked={picked.has(r.id)} onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })} /></td>
                <td className="font-medium">{r.name}{r.stale && <span className="ml-2 text-xs text-warn">desatendida</span>}</td><td>{r.country}</td>
                <td><span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: COLOR[r.stage] }} />{STAGE_LABEL[r.stage]}</span></td>
                <td>{r.value > 0 ? money(r.value) : '—'}</td><td>{r.ownerName ?? <span className="text-greige">Sin asignar</span>}</td><td>{daysIn(r.stageChangedAt)} d</td>
                <td>{r.overdueTasks ? <span className="font-semibold text-danger">{r.overdueTasks} vencida{r.overdueTasks > 1 ? 's' : ''}</span> : r.pendingTasks || '—'}</td><td>{short(r.lastActivityAt)}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={9} className="!py-8 text-center text-greige">Ninguna empresa con estos filtros.</td></tr>}
          </tbody></table>
        </Card>
      )}

      {open && <PipelineDrawer id={open} onClose={() => { setOpen(null); load(); }} onRequestMove={requestMove} />}
      {move && <MoveDialog req={move} reasons={board?.lostReasons ?? []} onCancel={() => setMove(null)} onConfirm={perform} />}
      {settings && <SettingsDialog onClose={() => { setSettings(false); load(); }} />}
    </>
  );
}

function Tarjeta({ c, stage, onOpen, onMove, onDragStart, onDragEnd }) {
  const late = c.overdueTasks > 0;
  return (
    <article draggable onDragStart={(e) => { e.dataTransfer.setData('text/plain', String(c.id)); onDragStart(); }} onDragEnd={onDragEnd} tabIndex={0}
      onClick={() => onOpen(c.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key.toLowerCase() === 'o') onOpen(c.id); }}
      className={`lift group relative cursor-grab rounded-2xl border border-line bg-paper/80 p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent/40 active:cursor-grabbing ${c.stale ? 'border-l-[3px] !border-l-warn' : ''}`}>
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1 text-sm font-semibold leading-tight [overflow-wrap:anywhere]">{c.name}</span>
        {c.newReplies > 0 && <span title="Respuestas sin leer" className="mt-0.5 text-accent"><Icon name="respuestas" size={15} /></span>}
        <details className="relative" onClick={(e) => e.stopPropagation()}>
          <summary aria-label={`Acciones de ${c.name}`} className="-mr-1 -mt-1 flex h-7 w-7 cursor-pointer list-none items-center justify-center rounded-lg text-greige transition hover:bg-accent-soft hover:text-accent">⋯</summary>
          <div className="glass-card absolute right-0 z-20 mt-1 w-48 rounded-2xl p-1.5 text-sm shadow-xl">
            <button className="w-full rounded-lg px-3 py-2 text-left hover:bg-accent-soft" onClick={(e) => { e.currentTarget.closest('details').removeAttribute('open'); onOpen(c.id); }}>Abrir ficha</button>
            <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase text-greige">Mover a</p>
            {Object.entries(STAGE_LABEL).filter(([k]) => k !== stage).map(([k, v]) => <button key={k} className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left hover:bg-accent-soft" onClick={(e) => { e.currentTarget.closest('details').removeAttribute('open'); onMove(k); }}><span className="h-2 w-2 rounded-full" style={{ background: COLOR[k] }} />{v}</button>)}
            <button className="w-full rounded-lg px-3 py-1.5 text-left text-danger hover:bg-danger-bg" onClick={(e) => { e.currentTarget.closest('details').removeAttribute('open'); onMove('descartado'); }}>Marcar como perdida</button>
          </div>
        </details>
      </div>
      <p className="mt-0.5 text-xs text-greige">{c.country} · {c.score} pts</p>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-sm font-bold">{c.value > 0 ? money(c.value) : <span className="font-normal text-greige">Sin valor</span>}</span>
        {c.ownerName ? <span title={c.ownerName} className="grid h-6 w-6 place-items-center rounded-full bg-accent-soft text-[10px] font-bold text-accent">{c.ownerName.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span> : <span className="text-[11px] italic text-greige">Sin responsable</span>}
      </div>
      {c.tags.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{c.tags.slice(0, 2).map((t) => <span key={t} className="max-w-24 truncate rounded bg-line/60 px-1.5 py-0.5 text-[11px] text-greige-ink">{t}</span>)}{c.tags.length > 2 && <span className="text-[11px] text-greige">+{c.tags.length - 2}</span>}</div>}
      <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2 text-[11px] text-greige">
        {late ? <span className="font-semibold text-danger" title="Tareas vencidas">⏰ {c.overdueTasks} vencida{c.overdueTasks > 1 ? 's' : ''}</span> : c.nextDue ? <span title="Próximo seguimiento">⏰ {short(c.nextDue)}</span> : <span />}
        {stage !== 'cliente' && <span className={c.stale ? 'font-semibold text-warn' : ''} title="Días en esta etapa">{daysIn(c.stageChangedAt) === 0 ? 'hoy' : `${daysIn(c.stageChangedAt)} d`}</span>}
      </div>
    </article>
  );
}

const OTHER = '__otro__';
function MoveDialog({ req, reasons, onCancel, onConfirm }) {
  const lost = req.to === 'descartado';
  const [reason, setReason] = useState('');
  const [other, setOther] = useState('');
  const [value, setValue] = useState(req.value > 0 ? req.value : '');
  const [err, setErr] = useState('');
  function submit(e) {
    e.preventDefault();
    if (lost) { const r = reason === OTHER ? other.trim() : reason; if (!r) return setErr('Indica el motivo para poder aprender de las pérdidas.'); onConfirm(req, { lostReason: r }); } else onConfirm(req, value === '' ? {} : { wonValue: Number(value) });
  }
  return (
    <Modal title={lost ? 'Marcar como perdida' : 'Marcar como cliente'} subtitle={`${req.name} → ${lost ? 'perdida' : STAGE_LABEL[req.to]}`} onClose={onCancel}>
      <form onSubmit={submit} className="space-y-4">
        {lost ? (<>
          <label className="block text-sm font-medium">Motivo
            <select className={`${BOX} mt-1 w-full`} value={reason} onChange={(e) => { setReason(e.target.value); setErr(''); }} autoFocus><option value="">Selecciona el motivo…</option>{reasons.map((r) => <option key={r} value={r}>{r}</option>)}<option value={OTHER}>Otro (escribirlo)</option></select></label>
          {reason === OTHER && <input className={`${BOX} w-full`} maxLength={200} placeholder="¿Cuál fue el motivo?" value={other} onChange={(e) => { setOther(e.target.value); setErr(''); }} autoFocus />}
        </>) : (
          <label className="block text-sm font-medium">Valor de la venta (USD)
            <input className={`${BOX} mt-1 w-full`} type="number" min="0" step="100" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
            <span className="mt-1 block text-xs font-normal text-greige">Por defecto, el valor que tenía la tarjeta; ajústalo si cambió al negociar.</span></label>
        )}
        {err && <p role="alert" className="text-sm text-danger">{err}</p>}
        <div className="flex gap-3"><Button>{lost ? 'Marcar como perdida' : 'Confirmar venta'}</Button><Button type="button" variant="ghost" onClick={onCancel}>Cancelar</Button></div>
      </form>
    </Modal>
  );
}

function SettingsDialog({ onClose }) {
  const [f, setF] = useState(null);
  useEffect(() => { fetchPipelineConfig().then((c) => setF({ staleDays: c.staleDays, reasons: c.lostReasons.join('\n'), probabilities: c.probabilities })).catch((e) => toast.error(e.message)); }, []);
  async function save(e) {
    e.preventDefault();
    try { await savePipelineConfig({ staleDays: Number(f.staleDays), lostReasons: f.reasons.split('\n'), probabilities: f.probabilities }); toast.success('Ajustes guardados'); onClose(); } catch (err) { toast.error(err.message); }
  }
  if (!f) return <Modal title="Ajustes del pipeline" onClose={onClose}><Skeleton className="h-40" /></Modal>;
  return (
    <Modal title="Ajustes del pipeline" subtitle="Lo que cuenta como desatendida, por qué se pierde una venta y qué tan probable es cerrar en cada etapa." onClose={onClose} wide>
      <form onSubmit={save} className="space-y-5">
        <label className="block text-sm font-medium">Días sin actividad para marcar una empresa como desatendida
          <input className={`${BOX} mt-1 w-28`} type="number" min="1" max="90" value={f.staleDays} onChange={(e) => setF({ ...f, staleDays: e.target.value })} required /></label>
        <label className="block text-sm font-medium">Motivos de pérdida (uno por línea)
          <textarea className={`${BOX} mt-1 w-full`} rows={6} value={f.reasons} onChange={(e) => setF({ ...f, reasons: e.target.value })} required /></label>
        <div><p className="mb-2 text-sm font-medium">Probabilidad de cierre por etapa (%)</p>
          <div className="grid gap-2 sm:grid-cols-3">{Object.entries(STAGE_LABEL).filter(([k]) => k !== 'cliente').map(([k, l]) => (
            <label key={k} className="text-xs text-greige">{l}<input className={`${BOX} mt-1 w-full`} type="number" min="0" max="100" placeholder="sin dato" value={f.probabilities[k] ?? ''} onChange={(e) => setF({ ...f, probabilities: { ...f.probabilities, [k]: e.target.value } })} /></label>))}</div>
          <p className="mt-2 text-xs text-greige">Déjalo vacío si no tienes el dato: el pronóstico ponderado solo suma las etapas con probabilidad.</p></div>
        <div className="flex gap-3"><Button>Guardar</Button><Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button></div>
      </form>
    </Modal>
  );
}

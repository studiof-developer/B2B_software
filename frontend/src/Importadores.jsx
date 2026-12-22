import { Fragment, useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { fetchCompanies, fetchImports, previewImport, runImport, setCompanyStage, undoImport } from './api.js';
import { askConfirm } from './lib/confirm.jsx';
import { Button, Card, PageHeader, Title } from './components/ui.jsx';

const SOURCES = [['importyeti', 'ImportYeti'], ['veritrade', 'Veritrade'], ['datasur', 'Datasur'], ['otro', 'Otra fuente']];
const FIELDS = [
  ['company', 'Empresa *'], ['country', 'País'], ['units', 'Unidades *'], ['valueUsd', 'Valor USD'], ['hsCode', 'Partida'],
  ['supplier', 'Proveedor'], ['origin', 'País de origen'], ['date', 'Fecha'], ['domain', 'Sitio web'],
];
const STAGES = { nuevo: 'Nuevo', calificado: 'Calificado', contactado: 'Contactado', respondio: 'Respondió', cotizando: 'Cotizando', pedido_prueba: 'Pedido de prueba', cliente: 'Cliente', descartado: 'Descartado' };
const BOX = 'rounded-xl border border-line bg-paper px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent/70';
const nf = new Intl.NumberFormat('es');
const scoreColor = (s) => (s >= 70 ? 'bg-ok text-white' : s >= 40 ? 'bg-amber-500 text-white' : 'bg-line text-greige-ink');

function Importer({ onDone }) {
  const [source, setSource] = useState('veritrade');
  const [defaultCountry, setDefaultCountry] = useState('');
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [mapping, setMapping] = useState({});
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  async function pick(f, src = source) {
    setFile(f); setPreview(null); setResult(null);
    if (!f) return;
    setBusy(true);
    try { const p = await previewImport(f, src); setPreview(p); setMapping(p.mapping); }
    catch (e) { toast.error(e.message); setFile(null); }
    setBusy(false);
  }

  async function confirm() {
    setBusy(true);
    try {
      setResult(await runImport(file, source, mapping, defaultCountry.trim()));
      setPreview(null); setFile(null); onDone();
      toast.success('Archivo importado');
    } catch (e) { toast.error(e.message); }
    setBusy(false);
  }

  return (
    <Card className="mb-6">
      <Title icon="subir" className="mb-4">Cargar archivo de aduana (CSV)</Title>
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1.5"><span className="text-[12px] font-medium text-greige-ink">Fuente</span>
          <select value={source} onChange={(e) => { setSource(e.target.value); if (file) pick(file, e.target.value); }} className={BOX}>{SOURCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="flex flex-col gap-1.5"><span className="text-[12px] font-medium text-greige-ink">País si el archivo no lo trae (ej. US)</span>
          <input value={defaultCountry} onChange={(e) => setDefaultCountry(e.target.value)} className={`${BOX} w-24`} maxLength={2} /></label>
        <label className="flex flex-col gap-1.5"><span className="text-[12px] font-medium text-greige-ink">Archivo</span>
          <input key={file ? 'f' : 'n'} type="file" accept=".csv,.txt" onChange={(e) => pick(e.target.files[0])} className="text-sm" /></label>
      </div>
      <p className="mt-3 text-xs text-greige">¿Tienes Excel? Archivo → Guardar como → CSV.</p>

      {preview && (
        <div className="mt-6">
          <Title icon="ok" size="sm" className="mb-1">Revisa cómo se leerá ({preview.total} filas)</Title>
          <p className="mb-3 text-sm text-greige-ink">{preview.fromSaved ? 'Usé el mapeo que guardaste para esta fuente.' : 'Propuse las columnas por su nombre.'} Corrige lo que no esté bien; se recordará para la próxima vez.</p>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            {FIELDS.map(([f, label]) => (
              <label key={f} className="flex flex-col gap-1">
                <span className="text-[12px] font-medium text-greige-ink">{label}</span>
                <select value={mapping[f] ?? ''} onChange={(e) => setMapping({ ...mapping, [f]: e.target.value || null })} className={BOX}>
                  <option value="">(no viene)</option>{preview.headers.map((h) => <option key={h}>{h}</option>)}
                </select>
              </label>
            ))}
          </div>
          <div className="mb-4 overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-left text-xs">
              <thead className="bg-page text-greige-ink"><tr>{preview.headers.map((h) => <th key={h} className="whitespace-nowrap p-2">{h}</th>)}</tr></thead>
              <tbody>{preview.sample.map((r, i) => <tr key={i} className="border-t border-line">{preview.headers.map((h) => <td key={h} className="whitespace-nowrap p-2">{r[h]}</td>)}</tr>)}</tbody>
            </table>
          </div>
          <Button onClick={confirm} disabled={busy}>{busy ? 'Importando…' : `Importar ${preview.total} filas`}</Button>
        </div>
      )}

      {result && (
        <div className="mt-6 rounded-xl border border-line bg-page p-4 text-sm">
          <div className="font-semibold">Se importaron {result.rowsOk} de {result.rowsTotal} filas · {result.companies} empresas</div>
          {result.warnings.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-greige-ink">
              {result.warnings.map((w) => <li key={w.reason}>{w.reason}: {w.count} {w.count === 1 ? 'fila' : 'filas'} (ej. {w.rows.join(', ')})</li>)}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}

export default function Importadores({ me }) {
  const [filters, setFilters] = useState({ q: '', country: '', minUnits: '', minScore: '', stage: '', passes: true, sort: 'score' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], total: 0, pageSize: 25 });
  const [open, setOpen] = useState(null);
  const [batches, setBatches] = useState([]);

  const load = useCallback(() => {
    const params = { page, sort: filters.sort, passes: filters.passes ? '1' : '0' };
    for (const k of ['q', 'country', 'minUnits', 'minScore', 'stage']) if (filters[k]) params[k] = filters[k];
    fetchCompanies(params).then(setData).catch((e) => toast.error(e.message));
  }, [filters, page]);
  const loadBatches = useCallback(() => fetchImports().then(setBatches).catch(() => {}), []);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  useEffect(() => { loadBatches(); }, [loadBatches]);

  const set = (k) => (e) => { setPage(1); setFilters({ ...filters, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }); };
  const refresh = () => { setPage(1); load(); loadBatches(); };

  async function stage(c, next) {
    let reason;
    if (next === 'descartado') { reason = window.prompt(`Motivo para descartar a ${c.name}`); if (!reason?.trim()) return; }
    try { await setCompanyStage(c.id, next, reason); load(); } catch (e) { toast.error(e.message); }
  }
  async function undo(b) {
    if (!(await askConfirm(`¿Deshacer la importación de "${b.filename}"? Se borran sus filas y se recalculan las empresas.`, { title: 'Confirma la acción', confirmLabel: 'Sí, continuar' }))) return;
    try { await undoImport(b.id); toast.success('Importación deshecha'); refresh(); } catch (e) { toast.error(e.message); }
  }

  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  return (
    <>
      <PageHeader title="Importadores" subtitle="Empresas que importan lo que fabricas, según datos de aduana" />
      <p className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        El valor unitario es <b>aproximado</b>: sale de valor ÷ unidades, y un embarque mezcla productos (y puede incluir flete y seguro). Úsalo para comparar, no como precio exacto.
      </p>
      <Importer onDone={refresh} />

      <Card className="mb-6 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <input placeholder="Buscar empresa…" value={filters.q} onChange={set('q')} className={`${BOX} w-52`} />
          <input placeholder="País (US)" value={filters.country} onChange={set('country')} maxLength={2} className={`${BOX} w-24`} />
          <input placeholder="Unidades mín." type="number" value={filters.minUnits} onChange={set('minUnits')} className={`${BOX} w-32`} />
          <input placeholder="Puntaje mín." type="number" value={filters.minScore} onChange={set('minScore')} className={`${BOX} w-32`} />
          <select value={filters.stage} onChange={set('stage')} className={BOX}><option value="">Etapa: activas</option>{Object.entries(STAGES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <select value={filters.sort} onChange={set('sort')} className={BOX}>
            <option value="score">Orden: puntaje</option><option value="units">Unidades</option><option value="unitValue">Valor unitario</option><option value="recent">Último envío</option><option value="name">Nombre</option>
          </select>
          <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={filters.passes} onChange={set('passes')} />Solo los que cumplen el filtro de aduana</label>
        </div>
      </Card>

      <Card className="mb-6 overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-greige-ink">
            <tr><th className="p-4">Empresa</th><th className="p-4">Unidades</th><th className="p-4">Valor unit. aprox.</th><th className="p-4">Registros</th><th className="p-4">Último</th><th className="p-4">Puntaje</th><th className="p-4">Etapa</th><th className="p-4" /></tr>
          </thead>
          <tbody>
            {data.items.map((c) => (
              <Fragment key={c.id}>
                <tr className="cursor-pointer border-b border-line hover:bg-page" onClick={() => setOpen(open === c.id ? null : c.id)}>
                  <td className="p-4 font-medium">{c.name} <span className="text-greige">· {c.country}</span></td>
                  <td className="p-4">{nf.format(c.totalUnits)}</td>
                  <td className="p-4">{c.unitValue == null ? '—' : `$${c.unitValue.toFixed(2)}`}</td>
                  <td className="p-4">{c.shipments}</td>
                  <td className="p-4">{c.lastShipment ?? '—'}</td>
                  <td className="p-4"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${scoreColor(c.score)}`}>{c.score}</span></td>
                  <td className="p-4">{STAGES[c.stage]}</td>
                  <td className="whitespace-nowrap p-4 text-right" onClick={(e) => e.stopPropagation()}>
                    {c.stage === 'nuevo' && <Button variant="ghost" onClick={() => stage(c, 'calificado')}>Calificar</Button>}{' '}
                    {c.stage === 'descartado' ? <Button variant="ghost" onClick={() => stage(c, 'nuevo')}>Reabrir</Button>
                      : ['nuevo', 'calificado'].includes(c.stage) && <Button variant="ghost" onClick={() => stage(c, 'descartado')}>Descartar</Button>}
                  </td>
                </tr>
                {open === c.id && (
                  <tr className="border-b border-line bg-page">
                    <td colSpan={8} className="p-4">
                      <div className="mb-2 font-semibold">Por qué este puntaje</div>
                      <ul className="grid gap-1 text-sm sm:grid-cols-2">
                        {c.reasons.map((r) => <li key={r.factor}><b>{r.points}/{r.max}</b> · {r.text}</li>)}
                      </ul>
                      {c.suppliers.length > 0 && <p className="mt-2 text-sm text-greige-ink">Proveedores: {c.suppliers.map((s) => `${s.name} (${Math.round(s.share * 100)}%)`).join(', ')}</p>}
                      {c.discardReason && <p className="mt-2 text-sm text-danger">Descartado: {c.discardReason}</p>}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
            {!data.items.length && <tr><td colSpan={8} className="p-8 text-center text-greige">Sin empresas con estos filtros. Carga un archivo de aduana arriba.</td></tr>}
          </tbody>
        </table>
        <div className="flex items-center justify-between p-4 text-sm text-greige-ink">
          <span>{data.total} empresas</span>
          <span className="flex items-center gap-3">
            <Button variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</Button>
            Página {page} de {pages}
            <Button variant="ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Siguiente</Button>
          </span>
        </div>
      </Card>

      {batches.length > 0 && (
        <Card>
          <Title icon="archivo" className="mb-3">Archivos importados</Title>
          <ul className="divide-y divide-line text-sm">
            {batches.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-4 py-2">
                <span><b>{b.filename}</b> · {b.source} · {b.rowsOk}/{b.rowsTotal} filas · {new Date(b.createdAt).toLocaleDateString('es')} · {b.username}</span>
                {me.role === 'admin' && <Button variant="ghost" onClick={() => undo(b)}>Deshacer</Button>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

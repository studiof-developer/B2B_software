import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { checkContacts, deleteContact, fetchContactExport, fetchContacts, importContacts } from './api.js';
import { askConfirm } from './lib/confirm.jsx';
import { Button, Card, PageHeader, Title } from './components/ui.jsx';

const BASES = [['interes_legitimo', 'Interés legítimo (B2B)'], ['consentimiento', 'Consentimiento'], ['contrato', 'Relación contractual'], ['otra', 'Otra']];
const STATUS = { revisado: 'Revisado', rebotado: 'Rebotó', baja: 'Baja', invalido: 'Inválido' };
const BOX = 'rounded-xl border border-line bg-paper px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent/70';

function Loader({ onDone }) {
  const [file, setFile] = useState(null);
  const [legalBasis, setLegalBasis] = useState('interes_legitimo');
  const [source, setSource] = useState('apollo');
  const [review, setReview] = useState(null);
  const [allowed, setAllowed] = useState(new Set());
  const [busy, setBusy] = useState(false);

  async function pick(f) {
    setFile(f); setReview(null); setAllowed(new Set());
    if (!f) return;
    setBusy(true);
    try { setReview(await checkContacts(f)); } catch (e) { toast.error(e.message); setFile(null); }
    setBusy(false);
  }
  const toggle = (email) => { const s = new Set(allowed); s.has(email) ? s.delete(email) : s.add(email); setAllowed(s); };

  async function confirm() {
    setBusy(true);
    try {
      const r = await importContacts(file, { legalBasis, source, allowPersonal: [...allowed] });
      toast.success(`${r.imported} contactos importados`);
      setReview(null); setFile(null); setAllowed(new Set()); onDone();
    } catch (e) { toast.error(e.message); }
    setBusy(false);
  }

  const s = review?.summary;
  const willImport = s ? s.accepted + allowed.size : 0;
  return (
    <Card className="mb-6">
      <Title icon="subir" className="mb-4">Cargar contactos (CSV de Apollo o simple)</Title>
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1.5"><span className="text-[12px] font-medium text-greige-ink">Base legal</span>
          <select value={legalBasis} onChange={(e) => setLegalBasis(e.target.value)} className={BOX}>{BASES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="flex flex-col gap-1.5"><span className="text-[12px] font-medium text-greige-ink">Fuente</span>
          <input value={source} onChange={(e) => setSource(e.target.value)} className={`${BOX} w-40`} maxLength={60} /></label>
        <label className="flex flex-col gap-1.5"><span className="text-[12px] font-medium text-greige-ink">Archivo</span>
          <input key={file ? 'f' : 'n'} type="file" accept=".csv,.txt" onChange={(e) => pick(e.target.files[0])} className="text-sm" /></label>
      </div>
      <p className="mt-3 text-xs text-greige">Solo correos corporativos. Se revisa el formato y que el dominio reciba correo antes de guardar nada.</p>

      {busy && !review && <p className="mt-4 text-sm text-greige-ink">Revisando…</p>}
      {review && (
        <div className="mt-6">
          <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            <span className="font-semibold text-ok">Se aceptan {willImport}</span>
            <span className="font-semibold text-danger">Se excluyen {s.excluded - allowed.size}</span>
            {s.nonPurchasing > 0 && <span className="text-greige-ink">{s.nonPurchasing} no son cargo de compras</span>}
            {s.noCompany > 0 && <span className="text-greige-ink">{s.noCompany} sin empresa asociada</span>}
          </div>
          {Object.keys(s.byReason).length > 0 && <p className="mb-3 text-sm text-greige-ink">Motivos: {Object.entries(s.byReason).map(([k, v]) => `${k} (${v})`).join(' · ')}</p>}
          <div className="mb-4 max-h-96 overflow-auto rounded-xl border border-line">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-page text-greige-ink"><tr><th className="p-2">Fila</th><th className="p-2">Correo</th><th className="p-2">Nombre y cargo</th><th className="p-2">Empresa</th><th className="p-2">Resultado</th></tr></thead>
              <tbody>
                {review.rows.map((r) => {
                  const ok = r.status === 'accept' || (r.personalOnly && allowed.has(r.email.toLowerCase()));
                  return (
                    <tr key={r.row} className="border-t border-line align-top">
                      <td className="p-2">{r.row}</td>
                      <td className="p-2">{r.email || '—'}</td>
                      <td className="p-2">{r.name}<div className="text-greige">{r.title}</div></td>
                      <td className="p-2">{r.companyName}</td>
                      <td className="p-2">
                        <span className={ok ? 'font-semibold text-ok' : 'font-semibold text-danger'}>{ok ? 'Se acepta' : 'Se excluye'}</span>
                        {r.reasons.map((x) => <div key={x.code} className="text-danger">{x.text}</div>)}
                        {r.notes.map((x) => <div key={x} className="text-greige-ink">{x}</div>)}
                        {r.personalOnly && <label className="mt-1 flex items-center gap-1"><input type="checkbox" checked={allowed.has(r.email.toLowerCase())} onChange={() => toggle(r.email.toLowerCase())} />Permitir este correo personal</label>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {review.truncated && <p className="mb-3 text-xs text-greige">Se muestran las primeras 1000 filas (primero las excluidas). La importación procesa todas.</p>}
          <Button onClick={confirm} disabled={busy || willImport === 0}>{busy ? 'Importando…' : `Importar ${willImport} contactos`}</Button>
        </div>
      )}
    </Card>
  );
}

function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

export default function Contactos() {
  const [filters, setFilters] = useState({ q: '', status: '', purchasing: '', noCompany: false });
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], total: 0, pageSize: 25 });

  const load = useCallback(() => {
    const params = { page };
    for (const k of ['q', 'status', 'purchasing']) if (filters[k]) params[k] = filters[k];
    if (filters.noCompany) params.noCompany = '1';
    fetchContacts(params).then(setData).catch((e) => toast.error(e.message));
  }, [filters, page]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const set = (k) => (e) => { setPage(1); setFilters({ ...filters, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }); };

  async function exportOne(c) {
    try { download(`contacto-${c.id}.json`, await fetchContactExport(c.id)); } catch (e) { toast.error(e.message); }
  }
  async function remove(c) {
    if (!(await askConfirm(`¿Eliminar los datos de ${c.name || c.email}?\n\nSe borra el contacto y su correo queda en la lista de bajas para que no vuelva a cargarse ni a recibir correos.`, { title: 'Confirma la acción', confirmLabel: 'Sí, continuar' }))) return;
    try { await deleteContact(c.id); toast.success('Contacto eliminado'); load(); } catch (e) { toast.error(e.message); }
  }

  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  return (
    <>
      <PageHeader title="Contactos" subtitle="Compradores de las empresas importadoras" />
      <Loader onDone={() => { setPage(1); load(); }} />

      <Card className="mb-6 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <input placeholder="Buscar nombre, correo o cargo…" value={filters.q} onChange={set('q')} className={`${BOX} w-64`} />
          <select value={filters.status} onChange={set('status')} className={BOX}><option value="">Estado: todos</option>{Object.entries(STATUS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <select value={filters.purchasing} onChange={set('purchasing')} className={BOX}><option value="">Cargo: todos</option><option value="1">De compras</option><option value="0">No es de compras</option></select>
          <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={filters.noCompany} onChange={set('noCompany')} />Sin empresa asociada</label>
        </div>
      </Card>

      <Card className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-greige-ink">
            <tr><th className="p-4">Nombre</th><th className="p-4">Cargo</th><th className="p-4">Empresa</th><th className="p-4">Correo</th><th className="p-4">Idioma</th><th className="p-4">Estado</th><th className="p-4">Origen</th><th className="p-4" /></tr>
          </thead>
          <tbody>
            {data.items.map((c) => (
              <tr key={c.id} className="border-b border-line">
                <td className="p-4 font-medium">{c.name || '—'}</td>
                <td className="p-4">{c.title || '—'}{!c.isPurchasing && <span className="ml-2 rounded-full bg-line px-2 py-0.5 text-xs">No es de compras</span>}</td>
                <td className="p-4">{c.companyName || <span className="text-greige">Sin empresa</span>}</td>
                <td className="p-4">{c.email}{c.personalAllowed && <span className="ml-2 text-xs text-greige">(personal)</span>}</td>
                <td className="p-4 uppercase">{c.language}</td>
                <td className="p-4">{STATUS[c.emailStatus]}</td>
                <td className="p-4 text-xs text-greige-ink">{c.source}<br />{BASES.find(([v]) => v === c.legalBasis)?.[1]}</td>
                <td className="whitespace-nowrap p-4 text-right">
                  <Button variant="ghost" onClick={() => exportOne(c)}>Exportar datos</Button>{' '}
                  <Button variant="ghost" onClick={() => remove(c)}>Eliminar</Button>
                </td>
              </tr>
            ))}
            {!data.items.length && <tr><td colSpan={8} className="p-8 text-center text-greige">Sin contactos. Carga un archivo arriba.</td></tr>}
          </tbody>
        </table>
        <div className="flex items-center justify-between p-4 text-sm text-greige-ink">
          <span>{data.total} contactos</span>
          <span className="flex items-center gap-3">
            <Button variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</Button>
            Página {page} de {pages}
            <Button variant="ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Siguiente</Button>
          </span>
        </div>
      </Card>
    </>
  );
}

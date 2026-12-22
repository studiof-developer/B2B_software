import { useCallback, useEffect, useState } from 'react';
import ProviderLogo from './components/ProviderLogo.jsx';
import toast from 'react-hot-toast';
import {
  createSequence, deleteFirstLine, deleteSequence, fetchAiStatus, fetchContacts, fetchFirstLines, fetchSequences, fetchVariables,
  generateFirstLines, previewSequence, saveFirstLine, saveSequence,
} from './api.js';
import { askConfirm } from './lib/confirm.jsx';
import { Button, Card, PageHeader, Title } from './components/ui.jsx';

const BOX = 'rounded-xl border border-line bg-paper px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent/70';
const LANGS = [['es', 'Español'], ['en', 'Inglés'], ['pt', 'Portugués']];

function Plantillas() {
  const [list, setList] = useState([]);
  const [vars, setVars] = useState({});
  const [sel, setSel] = useState(null);       // id de la secuencia abierta
  const [name, setName] = useState('');
  const [steps, setSteps] = useState([]);
  const [newName, setNewName] = useState('');
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [contactId, setContactId] = useState('');
  const [pv, setPv] = useState({ step: 1, language: '' });
  const [preview, setPreview] = useState(null);

  const load = useCallback(async (keep) => {
    const l = await fetchSequences();
    setList(l);
    const s = l.find((x) => x.id === (keep ?? sel));
    if (s) { setSel(s.id); setName(s.name); setSteps(s.steps); }
  }, [sel]);
  useEffect(() => { fetchVariables().then(setVars).catch(() => {}); load().catch((e) => toast.error(e.message)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!q.trim()) { setFound([]); return undefined; }
    const t = setTimeout(() => fetchContacts({ q }).then((d) => setFound(d.items)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);

  const open = (s) => { setSel(s.id); setName(s.name); setSteps(s.steps); setPreview(null); };
  const setStep = (i, patch) => setSteps(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const nextNo = steps.length ? Math.max(...steps.map((s) => s.step)) : 1;

  async function create() {
    try { const s = await createSequence(newName); setNewName(''); await load(s.id); } catch (e) { toast.error(e.message); }
  }
  async function save() {
    try { await saveSequence(sel, name, steps); toast.success('Secuencia guardada'); await load(sel); } catch (e) { toast.error(e.message); }
  }
  async function remove() {
    if (!(await askConfirm(`¿Eliminar la secuencia "${name}" con todos sus pasos?`, { title: 'Confirma la acción', confirmLabel: 'Sí, continuar' }))) return;
    try { await deleteSequence(sel); setSel(null); setSteps([]); await load(); } catch (e) { toast.error(e.message); }
  }
  async function runPreview() {
    try { setPreview(await previewSequence(sel, { contactId: Number(contactId), step: Number(pv.step), ...(pv.language && { language: pv.language }) })); }
    catch (e) { setPreview(null); toast.error(e.message); }
  }

  return (
    <Card className="mb-6">
      <Title icon="secuencias" className="mb-4">Plantillas y secuencias</Title>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <select value={sel ?? ''} onChange={(e) => { const s = list.find((x) => x.id === Number(e.target.value)); if (s) open(s); }} className={BOX}>
          <option value="">Elige una secuencia…</option>
          {list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <input placeholder="Nombre de una secuencia nueva" value={newName} onChange={(e) => setNewName(e.target.value)} className={`${BOX} w-64`} />
        <Button onClick={create} disabled={!newName.trim()}>Crear</Button>
      </div>

      {sel && (
        <>
          <input value={name} onChange={(e) => setName(e.target.value)} className={`${BOX} mb-4 w-full max-w-md font-semibold`} maxLength={100} />
          <p className="mb-3 text-xs text-greige">
            Variables: {Object.entries(vars).map(([k, l]) => <span key={k} title={l} className="mr-2 inline-block rounded bg-line px-1.5 py-0.5 font-mono">{`{{${k}}}`}</span>)}
            <br />Los días entre pasos se definen en Configuración. Sin un dato (por ejemplo condiciones de pago o primera línea aprobada) el mensaje no se arma.
          </p>
          {steps.map((s, i) => (
            <div key={`${s.step}-${s.language}-${i}`} className="mb-4 rounded-xl border border-line p-4">
              <div className="mb-2 flex flex-wrap items-center gap-3">
                <label className="text-sm">Paso <input type="number" min={1} max={10} value={s.step} onChange={(e) => setStep(i, { step: Number(e.target.value) })} className={`${BOX} w-16`} /></label>
                <select value={s.language} onChange={(e) => setStep(i, { language: e.target.value })} className={BOX}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                <Button variant="ghost" onClick={() => setSteps(steps.filter((_, j) => j !== i))}>Quitar</Button>
              </div>
              <input placeholder="Asunto" value={s.subject} onChange={(e) => setStep(i, { subject: e.target.value })} className={`${BOX} mb-2 w-full`} maxLength={200} />
              <textarea placeholder="Cuerpo del correo" value={s.body} onChange={(e) => setStep(i, { body: e.target.value })} rows={7} className={`${BOX} w-full font-mono`} maxLength={5000} />
            </div>
          ))}
          <div className="mb-6 flex flex-wrap gap-3">
            <Button variant="ghost" onClick={() => setSteps([...steps, { step: nextNo, language: 'es', subject: '', body: '' }])}>Agregar paso</Button>
            <Button onClick={save}>Guardar secuencia</Button>
            <Button variant="ghost" onClick={remove}>Eliminar secuencia</Button>
          </div>

          <Title icon="buscar" size="sm" className="mb-2">Vista previa con un contacto real</Title>
          <div className="flex flex-wrap items-end gap-3">
            <input placeholder="Buscar contacto…" value={q} onChange={(e) => setQ(e.target.value)} className={`${BOX} w-52`} />
            <select value={contactId} onChange={(e) => setContactId(e.target.value)} className={BOX}>
              <option value="">Contacto…</option>
              {found.map((c) => <option key={c.id} value={c.id}>{c.name || c.email} · {c.companyName || 'sin empresa'}</option>)}
            </select>
            <label className="text-sm">Paso <input type="number" min={1} max={10} value={pv.step} onChange={(e) => setPv({ ...pv, step: e.target.value })} className={`${BOX} w-16`} /></label>
            <select value={pv.language} onChange={(e) => setPv({ ...pv, language: e.target.value })} className={BOX}><option value="">Idioma del contacto</option>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <Button onClick={runPreview} disabled={!contactId}>Ver</Button>
          </div>
          {preview && (
            <div className="mt-4 rounded-xl border border-line bg-page p-4 text-sm">
              <p className={`mb-2 font-semibold ${preview.ready ? 'text-ok' : 'text-danger'}`}>{preview.ready ? 'Lista para enviar' : 'No se enviaría todavía'}</p>
              {preview.missing.length > 0 && <p className="mb-2 text-danger">Falta: {preview.missing.map((m) => m.label).join(', ')}</p>}
              {preview.firstLineDraft && <p className="mb-2 text-danger">La primera línea está en borrador: hay que aprobarla.</p>}
              <p className="mb-2"><b>Asunto:</b> {preview.subject}</p>
              <pre className="whitespace-pre-wrap font-sans">{preview.body}</pre>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function PrimerasLineas() {
  const [ai, setAi] = useState({ aiEnabled: false, model: '' });
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [picked, setPicked] = useState(new Set());
  const [lines, setLines] = useState([]);
  const [edits, setEdits] = useState({});
  const [busy, setBusy] = useState(false);

  const loadLines = useCallback(() => fetchFirstLines().then((l) => { setLines(l); setEdits({}); }).catch((e) => toast.error(e.message)), []);
  useEffect(() => { fetchAiStatus().then(setAi).catch(() => {}); loadLines(); }, [loadLines]);
  useEffect(() => {
    const t = setTimeout(() => fetchContacts({ q, purchasing: '1' }).then((d) => setFound(d.items)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);

  const toggle = (id) => { const s = new Set(picked); if (s.has(id)) s.delete(id); else if (s.size < 20) s.add(id); setPicked(s); };
  async function generate() {
    setBusy(true);
    try {
      const r = await generateFirstLines([...picked]);
      toast.success(`${r.generated} generadas${r.skipped ? `, ${r.skipped} ya aprobadas` : ''}${r.failed.length ? `, ${r.failed.length} sin resultado` : ''}`);
      if (r.failed.length) toast(r.failed[0].reason);
      setPicked(new Set()); await loadLines();
    } catch (e) { toast.error(e.message); }
    setBusy(false);
  }
  async function save(l, approve) {
    try { await saveFirstLine(l.contactId, edits[l.contactId] ?? l.text, approve); await loadLines(); } catch (e) { toast.error(e.message); }
  }

  return (
    <Card>
      <div className="mb-2 flex items-center gap-3"><ProviderLogo name="claude" size={36} /><h2 className="text-lg font-semibold">Primera línea personalizada (IA)</h2></div>
      <p className="mb-4 text-xs text-greige">
        Claude redacta una frase con el nombre de la empresa, país, cargo y datos de aduana (nunca el correo ni precios). Una persona la revisa y la aprueba; solo las aprobadas salen en un envío.
        {ai.aiEnabled ? ` Modelo: ${ai.model}.` : ' La IA está apagada: falta ANTHROPIC_API_KEY en el servidor.'}
      </p>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input placeholder="Buscar contactos de compras…" value={q} onChange={(e) => setQ(e.target.value)} className={`${BOX} w-64`} />
        <Button onClick={generate} disabled={busy || !ai.aiEnabled || picked.size === 0}>{busy ? 'Generando…' : `Generar para ${picked.size} (máx. 20)`}</Button>
      </div>
      <div className="mb-6 max-h-56 overflow-auto rounded-xl border border-line">
        {found.map((c) => (
          <label key={c.id} className="flex items-center gap-3 border-b border-line px-3 py-2 text-sm last:border-0">
            <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
            <span className="font-medium">{c.name || c.email}</span><span className="text-greige">{c.title} · {c.companyName || 'sin empresa'}</span>
          </label>
        ))}
        {!found.length && <p className="p-4 text-sm text-greige">Sin contactos de compras.</p>}
      </div>

      {lines.map((l) => (
        <div key={l.contactId} className="mb-3 rounded-xl border border-line p-3">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-sm">
            <span><b>{l.name}</b> <span className="text-greige">{l.title} · {l.companyName || 'sin empresa'}</span></span>
            <span className={l.status === 'aprobada' ? 'font-semibold text-ok' : 'font-semibold text-danger'}>{l.status === 'aprobada' ? 'Aprobada' : 'Borrador'}{l.model ? '' : ' (escrita a mano)'}</span>
          </div>
          <textarea value={edits[l.contactId] ?? l.text} onChange={(e) => setEdits({ ...edits, [l.contactId]: e.target.value })} rows={2} className={`${BOX} w-full`} maxLength={300} />
          <div className="mt-2 flex gap-2">
            <Button onClick={() => save(l, true)}>Aprobar</Button>
            <Button variant="ghost" onClick={() => save(l, false)}>Guardar borrador</Button>
            <Button variant="ghost" onClick={async () => { await deleteFirstLine(l.contactId); loadLines(); }}>Quitar</Button>
          </div>
        </div>
      ))}
      {!lines.length && <p className="text-sm text-greige">Aún no hay primeras líneas.</p>}
    </Card>
  );
}

export default function Secuencias() {
  return (
    <>
      <PageHeader title="Secuencias" subtitle="Plantillas por idioma y primera línea personalizada" />
      <Plantillas />
      <PrimerasLineas />
    </>
  );
}

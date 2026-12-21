import { createContext, useContext, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { fetchConfig, fetchStatus, saveConfig, setEnabled } from './api.js';
import { Button, Card, PageHeader } from './components/ui.jsx';
import { fromDraft, getPath, setPath, toDraft } from './lib/configForm.js';

const BOX = 'rounded-xl border bg-paper px-3 py-2 text-[15px] outline-none focus:ring-2 focus:ring-accent/70';
const LANGS = ['en', 'es', 'pt'];
const Ctx = createContext(null);

// Un campo ligado a una ruta; en rojo si gerencia aún no lo entregó (según lo último guardado).
function Input({ path, label, type = 'text', hint, className = '' }) {
  const { draft, pending, dirty, edit } = useContext(Ctx);
  const miss = pending.has(path) && !dirty;
  return (
    <label className={`flex flex-col gap-1.5 ${className}`}>
      <span className={`text-[12px] font-medium ${miss ? 'text-danger' : 'text-greige-ink'}`}>{label}{miss && ' — pendiente'}</span>
      <input type={type} value={getPath(draft, path) ?? ''} onChange={(e) => edit(path, e.target.value)} className={`${BOX} ${miss ? 'border-danger' : 'border-line'}`} />
      {hint && <span className="text-[11px] text-greige">{hint}</span>}
    </label>
  );
}

export default function Configuracion() {
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([fetchConfig(), fetchStatus()]).then(([c, s]) => { setDraft(toDraft(c)); setStatus(s); }).catch((e) => toast.error(e.message));
  }, []);
  if (!draft || !status) return null;

  const pending = new Set(status.missing.map((m) => m.path));
  const edit = (path, value) => { setDraft((d) => setPath(d, path, value)); setDirty(true); };

  const save = async () => {
    setBusy(true);
    try {
      const r = await saveConfig(fromDraft(draft));
      setDraft(toDraft(r.config)); setStatus(r.status); setDirty(false);
      toast.success('Configuración guardada');
    } catch (e) { toast.error(e.message); }
    setBusy(false);
  };

  const toggle = async () => {
    try { setStatus(await setEnabled(!status.enabled)); toast.success(status.enabled ? 'Envío apagado' : 'Envío encendido'); }
    catch (e) { toast.error(e.message); }
  };

  const markets = draft.markets;
  const setMarket = (i, k, v) => edit('markets', markets.map((m, j) => (j === i ? { ...m, [k]: v } : m)));
  const canToggle = status.enabled || (status.ready && !dirty);

  return (
    <Ctx.Provider value={{ draft, pending, dirty, edit }}>
      <PageHeader title="Configuración" subtitle="Valores comerciales y de envío. Nada de esto está escrito en el código." action={<Button onClick={save} disabled={busy || !dirty}>Guardar cambios</Button>} />

      <Card className="mb-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-lg font-semibold">Envío y lectura de correos: {status.enabled ? 'ENCENDIDO' : 'apagado'}</div>
            {status.enabled && !status.ready && <p className="text-sm text-danger">Está encendido pero NO envía: falta completar parámetros.</p>}
            {!status.enabled && status.missing.length > 0 && <p className="mt-1 text-sm text-danger">Para encender faltan: {status.missing.map((m) => m.label).join(', ')}.</p>}
            {dirty && <p className="mt-1 text-sm text-greige-ink">Guarda los cambios antes de encender.</p>}
          </div>
          <Button variant={status.enabled ? 'ghost' : 'primary'} disabled={!canToggle} onClick={toggle}>{status.enabled ? 'Apagar envío' : 'Encender envío'}</Button>
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-4 text-lg font-semibold">Producto y precio</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input path="moq" label="Pedido mínimo (unidades)" type="number" />
            <Input path="incoterm" label="Incoterm" />
            <Input path="fobRange.min" label="FOB mínimo" type="number" />
            <Input path="fobRange.max" label="FOB máximo" type="number" />
            <Input path="fobRange.currency" label="Moneda" />
            <Input path="paymentTerms" label="Condiciones de pago" />
            <Input path="products" label="Productos" hint="Separados por comas" className="sm:col-span-2" />
            <Input path="hsCodes" label="Partidas arancelarias" hint="Separadas por comas" className="sm:col-span-2" />
          </div>
        </Card>

        <Card>
          <h2 className="mb-4 text-lg font-semibold">Capacidad y tiempos</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input path="capacityPerWeek" label="Capacidad por semana (unidades)" type="number" className="sm:col-span-2" />
            <Input path="leadTimes.sampleDays" label="Días para muestras" type="number" />
            <Input path="leadTimes.productionDays" label="Días de producción" type="number" />
          </div>
          <h2 className="mb-2 mt-6 text-lg font-semibold">Remitente (pie de cada correo)</h2>
          <div className="grid gap-4">
            <Input path="sender.companyName" label="Empresa remitente" />
            <Input path="sender.physicalAddress" label="Dirección física" />
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Mercados</h2>
            <Button variant="ghost" onClick={() => edit('markets', [...markets, { code: '', name: '', language: 'en', phase: 2 }])}>Agregar mercado</Button>
          </div>
          {pending.has('markets') && !dirty && <p className="mb-2 text-sm text-danger">Agrega al menos un mercado.</p>}
          <div className="flex flex-col gap-2">
            {markets.map((m, i) => (
              <div key={i} className="grid grid-cols-[5rem_1fr_6rem_5rem_auto] items-center gap-2">
                <input aria-label="Código" placeholder="US" value={m.code} maxLength={2} onChange={(e) => setMarket(i, 'code', e.target.value.toUpperCase())} className={`${BOX} border-line`} />
                <input aria-label="Nombre" placeholder="Nombre" value={m.name} onChange={(e) => setMarket(i, 'name', e.target.value)} className={`${BOX} border-line`} />
                <select aria-label="Idioma" value={m.language} onChange={(e) => setMarket(i, 'language', e.target.value)} className={`${BOX} border-line`}>{LANGS.map((l) => <option key={l}>{l}</option>)}</select>
                <input aria-label="Fase" type="number" value={m.phase} onChange={(e) => setMarket(i, 'phase', e.target.value)} className={`${BOX} border-line`} />
                <Button variant="ghost" onClick={() => edit('markets', markets.filter((_, j) => j !== i))}>Quitar</Button>
              </div>
            ))}
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <h2 className="mb-1 text-lg font-semibold">Frases que los correos pueden afirmar</h2>
          <p className="mb-4 text-sm text-greige-ink">Un correo solo usa una frase si está escrita y marcada como confirmada por gerencia por escrito.</p>
          {[['claims.tariffAdvantage', 'Ventaja arancelaria'], ['claims.capacity', 'Capacidad']].map(([path, label]) => (
            <div key={path} className="mb-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
              <Input path={`${path}.text`} label={label} />
              <label className="flex items-center gap-2 pb-2 text-sm">
                <input type="checkbox" checked={getPath(draft, `${path}.confirmed`) === true} disabled={!String(getPath(draft, `${path}.text`) ?? '').trim()} onChange={(e) => edit(`${path}.confirmed`, e.target.checked)} />
                Confirmada
              </label>
            </div>
          ))}
        </Card>

        <Card>
          <h2 className="mb-4 text-lg font-semibold">Envío</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input path="sending.windowStart" label="Ventana: inicio" type="time" />
            <Input path="sending.windowEnd" label="Ventana: fin" type="time" />
            <Input path="sending.pacingSeconds" label="Pausa entre correos (s)" type="number" />
            <Input path="sequence.daysBetweenSteps" label="Días de los 4 pasos" hint="Ej.: 0, 3, 7, 13" />
          </div>
          <h2 className="mb-4 mt-6 text-lg font-semibold">Calentamiento de buzones</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input path="warmup.startPerDay" label="Inicio por día" type="number" />
            <Input path="warmup.stepPerDay" label="Aumento por escalón" type="number" />
            <Input path="warmup.maxPerDay" label="Máximo por día" type="number" />
            <Input path="warmup.daysPerStep" label="Días por escalón" type="number" />
          </div>
        </Card>

        <Card>
          <h2 className="mb-1 text-lg font-semibold">Filtro de aduana</h2>
          <div className="mb-6 mt-3 grid gap-4 sm:grid-cols-3">
            <Input path="customsFilter.minUnits" label="Unidades mínimas" type="number" />
            <Input path="customsFilter.minUnitValue" label="Valor unitario mín." type="number" />
            <Input path="customsFilter.maxUnitValue" label="Valor unitario máx." type="number" />
          </div>
          <h2 className="mb-1 text-lg font-semibold">Referencia del embudo</h2>
          <p className="mb-3 text-sm text-greige-ink">Supuestos de planeación (0 a 1), no resultados.</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Input path="funnelReference.contactVerified" label="Contacto verificado" type="number" />
            <Input path="funnelReference.reply" label="Respuesta" type="number" />
            <Input path="funnelReference.interest" label="Interés" type="number" />
            <Input path="funnelReference.quote" label="Cotización" type="number" />
            <Input path="funnelReference.trialOrder" label="Pedido de prueba" type="number" />
          </div>
        </Card>
      </div>
    </Ctx.Provider>
  );
}

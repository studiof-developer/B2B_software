import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { fetchMetrics } from './api.js';
import { Icon } from './components/icons.jsx';
import { Card, PageHeader, Skeleton, Title } from './components/ui.jsx';

const LABEL = { nuevo: 'Nuevas', calificado: 'Calificadas', contactado: 'Contactadas', respondio: 'Respondieron', cotizando: 'Cotizando', pedido_prueba: 'Pedido de prueba', cliente: 'Clientes' };
const CAT = { interesado: 'Interesados', pregunta: 'Preguntas', no_interesado: 'No interesados', baja: 'Piden baja', derivado: 'Nos derivan', otro: 'Otros', rebote: 'Rebotes' };
const CAT_COLOR = { interesado: 'var(--ok)', pregunta: 'var(--accent)', no_interesado: 'var(--greige)', baja: 'var(--danger)', derivado: 'var(--warn)', otro: 'var(--line)', rebote: 'var(--danger)' };
const fmtPct = (v) => (v === null || v === undefined ? '—' : `${v}%`);
const money = (n) => new Intl.NumberFormat('es', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);

function Stat({ icon, label, value, hint }) {
  return (
    <Card className="flex items-start gap-3.5 !p-5">
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Icon name={icon} size={18} /></div>
      <div><p className="text-[13px] text-greige-ink">{label}</p><p className="text-2xl font-semibold tracking-tight">{value}</p>{hint && <p className="mt-0.5 text-xs text-greige">{hint}</p>}</div>
    </Card>
  );
}

// Barras por día en SVG: sin librerías. Cada barra lleva su <title> con la fecha y la cifra (accesible y con tooltip nativo).
function DayBars({ data }) {
  const max = Math.max(1, ...data.map((d) => d.n));
  const w = 100 / data.length;
  return (
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-40 w-full" role="img" aria-label="Correos enviados por día">
      {[0.25, 0.5, 0.75].map((g) => <line key={g} x1="0" x2="100" y1={40 - 40 * g} y2={40 - 40 * g} stroke="var(--line)" strokeWidth="0.15" vectorEffect="non-scaling-stroke" />)}
      {data.map((d, i) => { const h = (d.n / max) * 38; return <rect key={d.day} x={i * w + w * 0.15} y={40 - h} width={w * 0.7} height={Math.max(h, d.n ? 0.6 : 0)} rx="0.4" fill="var(--accent)"><title>{`${d.day}: ${d.n}`}</title></rect>; })}
    </svg>
  );
}

export default function Metricas() {
  const [days, setDays] = useState(30);
  const [m, setM] = useState(null);
  useEffect(() => { setM(null); fetchMetrics(days).then(setM).catch((e) => toast.error(e.message)); }, [days]);

  const catTotal = m ? Object.entries(m.replies.byCategory).filter(([k]) => k !== 'auto').reduce((a, [, n]) => a + n, 0) : 0;
  return (
    <>
      <PageHeader title="Métricas" subtitle="Cómo va el embudo y qué rinde cada envío"
        action={<div className="glass flex rounded-xl p-1">{[7, 30, 90].map((d) => <button key={d} onClick={() => setDays(d)} className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${days === d ? 'bg-accent text-white shadow' : 'text-greige-ink hover:text-accent'}`}>{d} días</button>)}</div>} />
      {!m ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-3xl" />)}</div> : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat icon="envios" label="Correos enviados" value={m.emails.sent} hint={`${m.emails.contacts} personas · ${m.emails.failed} fallidos`} />
            <Stat icon="respuestas" label="Tasa de respuesta" value={fmtPct(m.replies.replyRate)} hint={`${m.replies.total} respuestas`} />
            <Stat icon="estrella" label="Respuestas con interés" value={fmtPct(m.replies.positiveRate)} hint="interesados o con preguntas" />
            <Stat icon="alerta" label="Rebotes / bajas" value={`${fmtPct(m.replies.bounceRate)} / ${fmtPct(m.replies.unsubRate)}`} hint="sobre enviados / sobre personas" />
          </div>

          <Card>
            <Title icon="metricas" className="mb-1">Envíos por día</Title>
            <p className="mb-3 text-xs text-greige">Correos entregados al servidor de salida, por fecha local.</p>
            <DayBars data={m.emails.perDay} />
            <div className="mt-1 flex justify-between text-xs text-greige"><span>{m.emails.perDay[0].day}</span><span>{m.emails.perDay.at(-1).day}</span></div>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <Title icon="embudo" className="mb-1">Embudo</Title>
              <p className="mb-4 text-xs text-greige">Empresas que llegaron a cada etapa (o más lejos). {m.discarded > 0 && `${m.discarded} descartadas no se cuentan.`}</p>
              {m.funnel.map((f) => (
                <div key={f.stage} className="mb-3">
                  <div className="mb-1 flex items-baseline justify-between text-sm"><span className="font-medium">{LABEL[f.stage]}</span><span><b>{f.reached}</b> <span className="text-xs text-greige">{f.pctOfPrev !== null ? `· ${fmtPct(f.pctOfPrev)} de la anterior` : ''}</span></span></div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-accent transition-all duration-700" style={{ width: `${f.pctOfFirst ?? 0}%` }} /></div>
                </div>
              ))}
            </Card>

            <Card>
              <Title icon="respuestas" className="mb-1">Qué contestan</Title>
              <p className="mb-4 text-xs text-greige">Respuestas humanas y rebotes del periodo (no cuenta autorrespuestas).</p>
              {catTotal === 0 ? <p className="text-sm text-greige">Aún no hay respuestas en este periodo.</p> : (
                <>
                  <div className="mb-4 flex h-4 overflow-hidden rounded-full bg-line" role="img" aria-label="Reparto de respuestas por categoría">
                    {Object.entries(m.replies.byCategory).filter(([k, n]) => k !== 'auto' && n > 0).map(([k, n]) => <div key={k} title={`${CAT[k]}: ${n}`} style={{ width: `${(n / catTotal) * 100}%`, background: CAT_COLOR[k] }} />)}
                  </div>
                  {Object.entries(m.replies.byCategory).filter(([k, n]) => k !== 'auto' && n > 0).map(([k, n]) => (
                    <p key={k} className="flex items-center gap-2 py-1 text-sm"><span className="h-2.5 w-2.5 rounded-full" style={{ background: CAT_COLOR[k] }} />{CAT[k]}<span className="ml-auto font-semibold">{n}</span></p>
                  ))}
                </>
              )}
              <div className="mt-5 border-t border-line pt-4">
                <Title icon="archivo" size="sm" className="mb-2">Cotizaciones del periodo</Title>
                <p className="text-sm text-greige-ink">{['borrador', 'enviada', 'aceptada', 'rechazada'].map((s) => `${m.quotes.byStatus[s]?.n ?? 0} ${s}${(m.quotes.byStatus[s]?.n ?? 0) === 1 ? '' : 's'}`).join(' · ')}</p>
                <p className="mt-1 text-sm">Aceptado: <b>{money(m.quotes.accepted)}</b> · éxito sobre cerradas: <b>{fmtPct(m.quotes.winRate)}</b></p>
              </div>
            </Card>
          </div>

          <Card className="!p-0 overflow-x-auto">
            <Title icon="secuencias" className="p-6 pb-3">Por secuencia</Title>
            <table className="dt"><thead><tr><th>Secuencia</th><th>Enviados</th><th>Respondieron</th><th>% respuesta</th><th>Con interés</th></tr></thead>
              <tbody>
                {m.sequences.map((s) => <tr key={s.id}><td className="font-medium">{s.name}</td><td>{s.sent}</td><td>{s.replied}</td><td>{fmtPct(s.replyRate)}</td><td>{s.positive} <span className="text-xs text-greige">({fmtPct(s.positiveRate)})</span></td></tr>)}
                {!m.sequences.length && <tr><td colSpan={5} className="!py-8 text-center text-greige">Sin secuencias.</td></tr>}
              </tbody></table>
          </Card>

          <Card className="!p-0 overflow-x-auto">
            <Title icon="buzones" className="p-6 pb-3">Por buzón</Title>
            <table className="dt"><thead><tr><th>Buzón</th><th>Enviados</th><th>Fallidos</th></tr></thead>
              <tbody>
                {m.mailboxes.map((b) => <tr key={b.id}><td className="font-medium">{b.email}</td><td>{b.sent}</td><td>{b.failed}</td></tr>)}
                {!m.mailboxes.length && <tr><td colSpan={3} className="!py-8 text-center text-greige">Sin buzones.</td></tr>}
              </tbody></table>
          </Card>
          <p className="text-xs text-greige">Las tasas de respuesta se calculan sobre personas distintas contactadas en el periodo. El embudo usa la etapa actual de cada empresa, no su historial.</p>
        </div>
      )}
    </>
  );
}

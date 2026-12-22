import { useEffect, useState } from 'react';
import { fetchDashboard } from './api.js';
import { Badge, Card, PageHeader, Ring, Skeleton, Title } from './components/ui.jsx';
import { Icon } from './components/icons.jsx';
import { ROLE_LABELS } from './lib/nav.js';
import { useCountUp } from './lib/anim.js';

const STAGES = [['nuevo', 'Nuevos'], ['calificado', 'Calificados'], ['contactado', 'Contactados'], ['respondio', 'Respondieron'], ['cotizando', 'Cotizando'], ['pedido_prueba', 'Pedido de prueba'], ['cliente', 'Clientes']];

function Stat({ icon, label, value, hint }) {
  const n = useCountUp(value);
  return (
    <Card className="flex items-start gap-3.5 !p-5">
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Icon name={icon} size={18} /></div>
      <div>
        <div className="text-[13px] text-greige-ink">{label}</div>
        <div className="text-2xl font-semibold tracking-tight">{n}</div>
        {hint && <div className="mt-0.5 text-xs text-greige">{hint}</div>}
      </div>
    </Card>
  );
}

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches'; };

export default function Inicio({ me, go }) {
  const [d, setD] = useState(null);
  useEffect(() => { fetchDashboard().then(setD).catch(() => {}); }, []);
  if (!d) return (
    <>
      <PageHeader title={`${greeting()}, ${me.fullName.split(' ')[0]}`} subtitle="Cargando tu tablero…" />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((k) => <Skeleton key={k} className="h-28" />)}</div>
      <Skeleton className="h-72" />
    </>
  );

  const max = Math.max(1, ...STAGES.map(([k]) => d.companies.byStage[k] ?? 0));
  const { status } = d;
  const steps = [
    ['Completar la configuración comercial', status.ready, 'configuracion'],
    ['Cargar importadores desde aduana', d.companies.total > 0, 'importadores'],
    ['Cargar contactos de compradores', d.contacts.total > 0, 'contactos'],
    ['Crear una secuencia de correos', d.sequences > 0, 'secuencias'],
    ['Aprobar primeras líneas personalizadas', d.firstLines.approved > 0, 'secuencias'],
  ];

  return (
    <>
      <PageHeader title={`Hola, ${me.fullName.split(' ')[0]}`} subtitle={`${ROLE_LABELS[me.role]} · así va tu prospección hoy`}
        action={<Badge tone={status.sending ? 'ok' : 'warn'}>{status.sending ? 'Envío encendido' : 'Envío apagado'}</Badge>} />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon="importadores" label="Importadores" value={d.companies.total} hint={`${d.companies.byStage.calificado ?? 0} calificados`} />
        <Stat icon="contactos" label="Contactos" value={d.contacts.total} hint={`${d.contacts.purchasing} de compras`} />
        <Stat icon="secuencias" label="Secuencias" value={d.sequences} hint="plantillas por idioma" />
        <Stat icon="estrella" label="Primeras líneas" value={d.firstLines.approved} hint={`${d.firstLines.draft} en borrador`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <Title icon="embudo" className="mb-5">Embudo de importadores</Title>
          <div className="flex flex-col gap-3">
            {STAGES.map(([k, label], i) => {
              const n = d.companies.byStage[k] ?? 0;
              return (
                <div key={k} className="flex items-center gap-3 text-sm">
                  <span className="w-36 shrink-0 text-greige-ink">{label}</span>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-line">
                    <div className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-accent transition-all duration-700" style={{ width: `${(n / max) * 100}%`, transitionDelay: `${i * 70}ms` }} />
                  </div>
                  <span className="w-10 text-right font-semibold">{n}</span>
                </div>
              );
            })}
          </div>
          {d.companies.byStage.descartado > 0 && <p className="mt-4 text-xs text-greige">{d.companies.byStage.descartado} descartados no se cuentan.</p>}
        </Card>

        <Card>
          <div className="mb-4 flex items-center justify-between"><Title icon="ok">Primeros pasos</Title><Ring value={steps.filter((s) => s[1]).length / steps.length} label={`${steps.filter((s) => s[1]).length}/${steps.length}`} /></div>
          <ul className="flex flex-col gap-2.5">
            {steps.map(([text, done, tab]) => (
              <li key={text}>
                <button onClick={() => go(tab)} className="flex w-full items-center gap-3 rounded-xl p-2 text-left text-sm transition hover:bg-accent-soft">
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${done ? 'bg-ok-bg text-ok' : 'border border-line text-transparent'}`}><Icon name="ok" size={14} /></span>
                  <span className={done ? 'text-greige line-through' : ''}>{text}</span>
                </button>
              </li>
            ))}
          </ul>
          {!status.ready && <p className="mt-3 flex gap-2 rounded-xl bg-warn-bg p-3 text-xs text-warn"><Icon name="alerta" size={16} className="shrink-0" />Para encender el envío faltan: {status.missing.map((m) => m.label).join(', ')}.</p>}
        </Card>
      </div>

      {d.top.length > 0 && (
        <Card className="mt-6 !p-0">
          <Title icon="estrella" className="p-6 pb-3">Mejores importadores por puntaje</Title>
          <table className="dt">
            <thead><tr><th>Empresa</th><th>País</th><th>Etapa</th><th className="text-right">Puntaje</th></tr></thead>
            <tbody>
              {d.top.map((c) => (
                <tr key={c.id}><td className="font-medium">{c.name}</td><td>{c.country}</td><td><Badge tone="accent">{c.stage}</Badge></td><td className="text-right font-bold">{c.score}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}

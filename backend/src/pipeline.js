// Reglas del pipeline. Pura: sin base de datos ni red. Las probabilidades y los motivos vienen de configuración, no del código.
import { bad } from './userRules.js';
import { FUNNEL_STAGES } from './metrics.js';

export const DEFAULT_PIPELINE = {
  staleDays: 7,
  lostReasons: ['Precio muy alto', 'Pedido mínimo muy alto', 'Ya tiene proveedor', 'No importa nuestro producto', 'No responde', 'Otro'],
  probabilities: Object.fromEntries(FUNNEL_STAGES.map((s) => [s, null])), // sin dato no se inventa un pronóstico
};

export function withPipelineDefaults(stored) {
  return {
    staleDays: stored?.staleDays ?? DEFAULT_PIPELINE.staleDays,
    lostReasons: Array.isArray(stored?.lostReasons) && stored.lostReasons.length ? stored.lostReasons : DEFAULT_PIPELINE.lostReasons,
    probabilities: { ...DEFAULT_PIPELINE.probabilities, ...(stored?.probabilities ?? {}) },
  };
}

export function validatePipelineConfig(b) {
  const staleDays = Number(b?.staleDays);
  if (!Number.isInteger(staleDays) || staleDays < 1 || staleDays > 90) throw bad('Los días sin actividad deben ser entre 1 y 90');
  const reasons = [...new Set((Array.isArray(b?.lostReasons) ? b.lostReasons : []).map((r) => String(r).trim()).filter(Boolean))];
  if (!reasons.length || reasons.length > 15 || reasons.some((r) => r.length < 2 || r.length > 80)) throw bad('Indica de 1 a 15 motivos de pérdida (2 a 80 letras)');
  const probabilities = {};
  for (const s of FUNNEL_STAGES) {
    const v = b?.probabilities?.[s];
    if (v === null || v === undefined || v === '') { probabilities[s] = null; continue; }
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 100) throw bad(`Probabilidad de ${s} no válida (0 a 100)`);
    probabilities[s] = n;
  }
  return { staleDays, lostReasons: reasons, probabilities };
}

// Lo que vale una empresa en el tablero: la cotización abierta si hay; si no, lo estimado.
export const cardValue = ({ openQuote = 0, estimatedValue = 0 }) => (openQuote > 0 ? openQuote : estimatedValue);

// Ponderado = valor × probabilidad de la etapa; null si la etapa no tiene probabilidad configurada.
export const weighted = (value, probability) => (probability === null || probability === undefined ? null : Math.round((value * probability) / 100 * 100) / 100);

// Desatendida: sin ninguna actividad (correo, respuesta, nota, cambio de etapa) en `staleDays`. Los clientes ya cerrados no cuentan.
export const isStale = (lastActivityAt, now, staleDays, stage) => stage !== 'cliente' && now.getTime() - new Date(lastActivityAt).getTime() > staleDays * 86400000;

export const daysSince = (iso, now = new Date()) => Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 86400000));

// CSV seguro para Excel: se neutraliza el inicio de fórmula (= + - @) y se entrecomilla lo necesario.
export function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (columns, rows) => [columns.map((c) => csvCell(c.label)).join(','), ...rows.map((r) => columns.map((c) => csvCell(c.get(r))).join(','))].join('\r\n');

// Reglas de cotizaciones. Pura: sin base de datos ni red. Los límites comerciales vienen de b2b_config, nunca del código.
export const QUOTE_STATUS = ['borrador', 'enviada', 'aceptada', 'rechazada'];
const NEXT = { borrador: ['enviada'], enviada: ['aceptada', 'rechazada'], aceptada: [], rechazada: [] };
export const canMove = (from, to) => NEXT[from]?.includes(to) ?? false;

// Avisos (no bloquean): una cotización fuera de lo configurado se puede hacer, pero se ve.
export function quoteWarnings(q, config) {
  const w = [];
  const moq = config?.moq;
  if (moq != null && q.quantity < moq) w.push(`Cantidad menor al pedido mínimo (${moq})`);
  const { min, max } = config?.fobRange ?? {};
  if (min != null && q.unitPrice < min) w.push(`Precio por debajo del rango FOB (${min}–${max ?? '?'})`);
  if (max != null && q.unitPrice > max) w.push(`Precio por encima del rango FOB (${min ?? '?'}–${max})`);
  if (config?.incoterm && q.incoterm && q.incoterm !== config.incoterm) w.push(`Incoterm distinto al configurado (${config.incoterm})`);
  return w;
}

const EARLY = ['nuevo', 'calificado', 'contactado', 'respondio'];
// Etapa de la empresa tras cambiar una cotización. Solo avanza; nunca retrocede una empresa que ya es cliente o está descartada.
export function stageAfterQuote(stage, status) {
  if (status === 'enviada' && EARLY.includes(stage)) return 'cotizando';
  if (status === 'aceptada' && [...EARLY, 'cotizando'].includes(stage)) return 'pedido_prueba';
  return stage;
}

export const quoteTotal = (q) => Math.round(q.quantity * q.unitPrice * 100) / 100;

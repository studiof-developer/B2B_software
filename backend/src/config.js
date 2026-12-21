// Panel de configuración (app_settings, clave b2b_config). Lógica pura: sin base de datos ni red.
// Ningún valor comercial vive en el código: aquí solo están los valores por defecto del SPEC y las reglas para validarlos.
import { bad } from './userRules.js';

export const DEFAULT_CONFIG = {
  products: ['hombre', 'mujer', 'niño', 'drill'],
  hsCodes: ['6203.42', '6204.62'],
  moq: 300,
  fobRange: { min: 18, max: 30, currency: 'USD' },
  customsFilter: { minUnitValue: null, maxUnitValue: null, minUnits: 300 },
  markets: [
    { code: 'US', name: 'Estados Unidos', language: 'en', phase: 1 },
    { code: 'MX', name: 'México', language: 'es', phase: 1 },
    { code: 'BR', name: 'Brasil', language: 'pt', phase: 1 },
  ],
  incoterm: 'FOB',
  paymentTerms: null,
  capacityPerWeek: null,
  leadTimes: { sampleDays: null, productionDays: null },
  claims: { tariffAdvantage: { text: null, confirmed: false }, capacity: { text: null, confirmed: false } },
  sender: { physicalAddress: null, companyName: null },
  sending: { windowStart: '08:00', windowEnd: '17:00', pacingSeconds: 90 },
  sequence: { daysBetweenSteps: [0, 3, 7, 13] },
  warmup: { startPerDay: 5, stepPerDay: 5, maxPerDay: 40, daysPerStep: 3 },
  // Supuestos de planeación del documento de propuesta, no resultados.
  funnelReference: { contactVerified: 0.8, reply: 0.05, interest: 0.5, quote: 0.6, trialOrder: 0.33 },
};

// Parámetros sin los cuales no se envía: valor comercial, remitente legal y condiciones que gerencia debe entregar.
const REQUIRED = [
  ['moq', 'Pedido mínimo'],
  ['fobRange.min', 'Precio FOB mínimo'],
  ['fobRange.max', 'Precio FOB máximo'],
  ['incoterm', 'Incoterm'],
  ['markets', 'Mercados'],
  ['paymentTerms', 'Condiciones de pago'],
  ['capacityPerWeek', 'Capacidad por semana'],
  ['leadTimes.sampleDays', 'Días para muestras'],
  ['leadTimes.productionDays', 'Días de producción'],
  ['sender.physicalAddress', 'Dirección física del remitente'],
  ['sender.companyName', 'Nombre de la empresa remitente'],
];

export const getPath = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
// Mezcla en profundidad (los arreglos se reemplazan enteros): lo guardado gana sobre los valores por defecto.
export function withDefaults(stored, base = DEFAULT_CONFIG) {
  const out = {};
  for (const k of Object.keys(base)) {
    out[k] = isObj(base[k]) && isObj(stored?.[k]) ? withDefaults(stored[k], base[k]) : (stored?.[k] !== undefined ? stored[k] : base[k]);
  }
  return out;
}

export function missingFields(config) {
  return REQUIRED.filter(([path]) => {
    const v = getPath(config, path);
    return v === null || v === undefined || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length);
  }).map(([path, label]) => ({ path, label }));
}

export const isReadyToSend = (config) => missingFields(config).length === 0;

// --- validación: devuelve una copia limpia (sin claves desconocidas) o lanza un error 400 en español ---
const num = (v, label, { min = 0, max = Infinity, int = false, nullable = false } = {}) => {
  if ((v === null || v === '' || v === undefined) && nullable) return null;
  const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
  if (!Number.isFinite(n) || n < min || n > max || (int && !Number.isInteger(n))) {
    throw bad(`${label}: debe ser un número${int ? ' entero' : ''} entre ${min} y ${max === Infinity ? 'sin límite' : max}`);
  }
  return n;
};
const str = (v, label, { nullable = false, max = 500 } = {}) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) { if (nullable) return null; throw bad(`${label}: no puede estar vacío`); }
  if (s.length > max) throw bad(`${label}: máximo ${max} caracteres`);
  return s;
};
const list = (v, label, max = 50) => {
  if (!Array.isArray(v) || v.length > max) throw bad(`${label}: debe ser una lista de hasta ${max} elementos`);
  return [...new Set(v.map((x) => str(x, label, { max: 40 })))];
};
const time = (v, label) => {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v ?? '')) throw bad(`${label}: usa el formato HH:MM`);
  return v;
};
const claim = (v, label) => {
  const text = str(v?.text, label, { nullable: true, max: 300 });
  const confirmed = v?.confirmed === true;
  // Una frase solo se puede usar en correos si existe y gerencia la confirmó.
  if (confirmed && !text) throw bad(`${label}: no se puede confirmar sin texto`);
  return { text, confirmed };
};

const LANGUAGES = ['en', 'es', 'pt'];

export function validateConfig(input) {
  if (!isObj(input)) throw bad('La configuración debe ser un objeto');
  const c = withDefaults(input);
  const fob = { min: num(c.fobRange?.min, 'Precio FOB mínimo'), max: num(c.fobRange?.max, 'Precio FOB máximo'), currency: str(c.fobRange?.currency, 'Moneda', { max: 3 }).toUpperCase() };
  if (fob.min > fob.max) throw bad('El precio FOB mínimo no puede ser mayor que el máximo');

  if (!Array.isArray(c.markets) || !c.markets.length || c.markets.length > 20) throw bad('Mercados: agrega al menos uno (máximo 20)');
  const markets = c.markets.map((m) => {
    if (!/^[A-Z]{2}$/.test(m?.code ?? '')) throw bad('Mercados: el código son 2 letras mayúsculas, por ejemplo US');
    if (!LANGUAGES.includes(m.language)) throw bad(`Mercado ${m.code}: el idioma debe ser en, es o pt`);
    return { code: m.code, name: str(m.name, `Nombre del mercado ${m.code}`, { max: 60 }), language: m.language, phase: num(m.phase, `Fase del mercado ${m.code}`, { min: 1, max: 9, int: true }) };
  });
  if (new Set(markets.map((m) => m.code)).size !== markets.length) throw bad('Mercados: hay un código repetido');

  const days = c.sequence?.daysBetweenSteps;
  if (!Array.isArray(days) || days.length !== 4) throw bad('La secuencia debe tener exactamente 4 pasos');
  const daysBetweenSteps = days.map((d, i) => num(d, `Día del paso ${i + 1}`, { max: 90, int: true }));
  if (daysBetweenSteps[0] !== 0 || daysBetweenSteps.some((d, i) => i && d <= daysBetweenSteps[i - 1])) throw bad('Los días de la secuencia deben empezar en 0 y crecer en cada paso');

  const sending = { windowStart: time(c.sending?.windowStart, 'Inicio de la ventana'), windowEnd: time(c.sending?.windowEnd, 'Fin de la ventana'), pacingSeconds: num(c.sending?.pacingSeconds, 'Pausa entre correos (segundos)', { min: 1, max: 3600, int: true }) };
  if (sending.windowStart >= sending.windowEnd) throw bad('La ventana de envío debe terminar después de empezar');

  const w = c.warmup ?? {};
  const warmup = { startPerDay: num(w.startPerDay, 'Calentamiento: inicio por día', { min: 1, max: 1000, int: true }), stepPerDay: num(w.stepPerDay, 'Calentamiento: aumento', { min: 1, max: 1000, int: true }), maxPerDay: num(w.maxPerDay, 'Calentamiento: máximo por día', { min: 1, max: 1000, int: true }), daysPerStep: num(w.daysPerStep, 'Calentamiento: días por escalón', { min: 1, max: 30, int: true }) };
  if (warmup.startPerDay > warmup.maxPerDay) throw bad('Calentamiento: el inicio no puede superar el máximo diario');

  const f = c.funnelReference ?? {};
  const rate = (k, label) => num(f[k], `Referencia del embudo (${label})`, { max: 1 });
  const cf = c.customsFilter ?? {};
  const customsFilter = { minUnitValue: num(cf.minUnitValue, 'Valor unitario mínimo (aduana)', { nullable: true }), maxUnitValue: num(cf.maxUnitValue, 'Valor unitario máximo (aduana)', { nullable: true }), minUnits: num(cf.minUnits, 'Unidades mínimas (aduana)', { nullable: true, int: true }) };
  if (customsFilter.minUnitValue !== null && customsFilter.maxUnitValue !== null && customsFilter.minUnitValue > customsFilter.maxUnitValue) throw bad('Aduana: el valor unitario mínimo no puede superar el máximo');

  return {
    products: list(c.products, 'Productos'),
    hsCodes: list(c.hsCodes, 'Partidas arancelarias'),
    moq: num(c.moq, 'Pedido mínimo', { min: 1, int: true, nullable: true }),
    fobRange: fob,
    customsFilter,
    markets,
    incoterm: str(c.incoterm, 'Incoterm', { nullable: true, max: 20 }),
    paymentTerms: str(c.paymentTerms, 'Condiciones de pago', { nullable: true }),
    capacityPerWeek: num(c.capacityPerWeek, 'Capacidad por semana', { min: 1, int: true, nullable: true }),
    leadTimes: { sampleDays: num(c.leadTimes?.sampleDays, 'Días para muestras', { min: 1, max: 365, int: true, nullable: true }), productionDays: num(c.leadTimes?.productionDays, 'Días de producción', { min: 1, max: 365, int: true, nullable: true }) },
    claims: { tariffAdvantage: claim(c.claims?.tariffAdvantage, 'Ventaja arancelaria'), capacity: claim(c.claims?.capacity, 'Capacidad (frase)') },
    sender: { physicalAddress: str(c.sender?.physicalAddress, 'Dirección física', { nullable: true, max: 300 }), companyName: str(c.sender?.companyName, 'Empresa remitente', { nullable: true, max: 100 }) },
    sending,
    sequence: { daysBetweenSteps },
    warmup,
    funnelReference: { contactVerified: rate('contactVerified', 'contacto verificado'), reply: rate('reply', 'respuesta'), interest: rate('interest', 'interés'), quote: rate('quote', 'cotización'), trialOrder: rate('trialOrder', 'pedido de prueba') },
  };
}

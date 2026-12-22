// Plantillas de correo: variables, validación y armado del mensaje. Lógica pura: sin base de datos ni red.
// Ningún dato comercial vive aquí: los valores salen de b2b_config y del contacto; si falta uno, el mensaje NO se arma.
import { bad } from './userRules.js';
import { LANGUAGES } from './contacts.js';

// nombre -> etiqueta para mostrar al usuario
export const VARIABLES = {
  firstName: 'Nombre del contacto',
  name: 'Nombre completo del contacto',
  title: 'Cargo del contacto',
  company: 'Empresa del contacto',
  country: 'País del contacto',
  firstLine: 'Primera línea personalizada (aprobada)',
  senderName: 'Nombre de quien firma',
  senderCompany: 'Empresa remitente',
  senderAddress: 'Dirección física del remitente',
  moq: 'Pedido mínimo',
  fobMin: 'Precio FOB mínimo',
  fobMax: 'Precio FOB máximo',
  currency: 'Moneda del precio',
  incoterm: 'Incoterm',
  paymentTerms: 'Condiciones de pago',
  capacityPerWeek: 'Capacidad por semana',
  sampleDays: 'Días para muestras',
  productionDays: 'Días de producción',
  tariffClaim: 'Frase de ventaja arancelaria (solo si está confirmada)',
  capacityClaim: 'Frase de capacidad (solo si está confirmada)',
};

const VAR_RE = /\{\{\s*([A-Za-z]+)\s*\}\}/g;
export const extractVars = (text) => [...new Set([...String(text).matchAll(VAR_RE)].map((m) => m[1]))];

// Afirmaciones que solo pueden entrar por las variables de claims (que exigen confirmed:true), nunca escritas a mano.
export const CLAIM_RE = /arancel(?:es)?\s*(de\s*)?(0|cero)\s*%|(0|cero)\s*%\s*(de\s*)?(arancel(?:es)?|tariffs?|duty|duties|impuestos?)|\b(zero|0\s*%)[ -]+(tariff|duty)|libre de aranceles|duty[- ]free|tariff[- ]free|isento de (tarifas|impostos)/i;

export function validateTemplate({ subject, body }) {
  const s = String(subject ?? '').trim();
  const b = String(body ?? '').trim();
  if (!s) throw bad('El asunto no puede estar vacío');
  if (!b) throw bad('El cuerpo no puede estar vacío');
  if (s.length > 200) throw bad('El asunto pasa de 200 caracteres');
  if (b.length > 5000) throw bad('El cuerpo pasa de 5000 caracteres');
  const unknown = [...extractVars(s), ...extractVars(b)].filter((v) => !(v in VARIABLES));
  if (unknown.length) throw bad(`Variable desconocida: ${unknown.map((v) => `{{${v}}}`).join(', ')}`);
  if (CLAIM_RE.test(s) || CLAIM_RE.test(b)) throw bad('No escribas afirmaciones de arancel a mano: usa {{tariffClaim}}, que solo sale si gerencia la confirmó en Configuración');
  return { subject: s, body: b };
}

export function validateSteps(steps) {
  if (!Array.isArray(steps) || !steps.length) throw bad('Agrega al menos un paso');
  if (steps.length > 40) throw bad('Demasiados pasos');
  const seen = new Set();
  return steps.map((raw, i) => {
    const step = Number(raw?.step);
    if (!Number.isInteger(step) || step < 1 || step > 10) throw bad(`Paso ${i + 1}: el número de paso va de 1 a 10`);
    if (!LANGUAGES.includes(raw.language)) throw bad(`Paso ${step}: idioma no válido`);
    const key = `${step}/${raw.language}`;
    if (seen.has(key)) throw bad(`Paso ${step} repetido en ${raw.language}`);
    seen.add(key);
    try { return { step, language: raw.language, ...validateTemplate(raw) }; }
    catch (e) { throw bad(`Paso ${step} (${raw.language}): ${e.message}`); }
  });
}

const str = (v) => (v === null || v === undefined || v === '' ? null : String(v));

// Valores de todas las variables; null si no hay dato (eso bloquea el armado).
export function buildValues({ contact, company, config, firstLine, senderName }) {
  const claim = (c) => (c?.confirmed && c.text?.trim() ? c.text.trim() : null); // sin confirmar no existe
  return {
    firstName: str(contact?.firstName), name: str(contact?.name), title: str(contact?.title),
    company: str(company?.name), country: str(contact?.country),
    firstLine: str(firstLine),
    senderName: str(senderName), senderCompany: str(config.sender.companyName), senderAddress: str(config.sender.physicalAddress),
    moq: str(config.moq), fobMin: str(config.fobRange.min), fobMax: str(config.fobRange.max), currency: str(config.fobRange.currency),
    incoterm: str(config.incoterm), paymentTerms: str(config.paymentTerms), capacityPerWeek: str(config.capacityPerWeek),
    sampleDays: str(config.leadTimes.sampleDays), productionDays: str(config.leadTimes.productionDays),
    tariffClaim: claim(config.claims.tariffAdvantage), capacityClaim: claim(config.claims.capacity),
  };
}

export function renderText(text, values) {
  const missing = new Set();
  const out = text.replace(VAR_RE, (_, name) => {
    if (values[name] === null || values[name] === undefined) { missing.add(name); return ''; }
    return values[name];
  });
  return { text: out, missing: [...missing] };
}

const FOOTER = {
  en: (u) => `If you prefer not to receive more emails from us, unsubscribe here: ${u}`,
  es: (u) => `Si no deseas recibir más correos nuestros, date de baja aquí: ${u}`,
  pt: (u) => `Se não deseja receber mais e-mails nossos, cancele aqui: ${u}`,
};

// Pie obligatorio: remitente, dirección física y baja. Sin enlace de baja o sin dirección, el mensaje no se arma.
export function renderMessage({ subject, body, language }, values, unsubscribeUrl) {
  const s = renderText(subject, values);
  const b = renderText(body, values);
  const missing = new Set([...s.missing, ...b.missing]);
  if (!values.senderCompany) missing.add('senderCompany');
  if (!values.senderAddress) missing.add('senderAddress');
  if (!unsubscribeUrl) missing.add('unsubscribeUrl');
  const footer = `-- \n${values.senderCompany ?? ''}\n${values.senderAddress ?? ''}\n${(FOOTER[language] ?? FOOTER.en)(unsubscribeUrl ?? '')}`;
  return {
    ready: missing.size === 0,
    subject: s.text, body: `${b.text}\n\n${footer}`,
    missing: [...missing].map((name) => ({ name, label: VARIABLES[name] ?? (name === 'unsubscribeUrl' ? 'Enlace de baja' : name) })),
  };
}

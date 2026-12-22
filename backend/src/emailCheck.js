// Revisión de direcciones: formato, errores de dominio y dominios que no reciben correo. Adaptado del CRM de referencia.
// Sin base de datos; solo DNS, que se puede sustituir en las pruebas.
import { resolve4, resolveMx } from 'dns/promises';

// sin puntos al inicio, al final ni seguidos, y cada parte del dominio empieza y termina en letra o número
const EMAIL_RE = /^[^\s@<>(),;:"[\]\\.]+(\.[^\s@<>(),;:"[\]\\.]+)*@([\p{L}\p{N}]([\p{L}\p{N}_-]*[\p{L}\p{N}])?\.)+[a-z]{2,}$/u;

export function normalizeEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  return email.length <= 254 && EMAIL_RE.test(email) ? email : null;
}

const TYPOS = {
  'gmail.com': ['gmail.con', 'gmail.co', 'gmail.comm', 'gmail.cm', 'gmial.com', 'gmai.com', 'gmal.com', 'gamil.com', 'gnail.com', 'gmaill.com', 'gmil.com'],
  'hotmail.com': ['hotmail.con', 'hotmail.cm', 'hotmial.com', 'hotmai.com', 'hotmal.com', 'hormail.com', 'hotamil.com', 'homail.com', 'hotmil.com'],
  'yahoo.com': ['yahoo.con', 'yaho.com', 'yahooo.com', 'yhaoo.com'],
  'outlook.com': ['outlook.con', 'outlok.com', 'outloo.com', 'otlook.com'],
  'icloud.com': ['icloud.con', 'iclod.com', 'icoud.com', 'iclud.com'],
};
const TYPO_OF = new Map(Object.entries(TYPOS).flatMap(([good, wrong]) => wrong.map((w) => [w, good])));

// Si el dominio parece un error de tipeo de uno conocido, devuelve la dirección corregida.
export function domainSuggestion(email) {
  const [user, domain] = email.split('@');
  return TYPO_OF.has(domain) ? `${user}@${TYPO_OF.get(domain)}` : null;
}

// Dominios de correo masivo: en B2B se prefiere el correo corporativo.
const PERSONAL = /^(gmail|googlemail|hotmail|outlook|live|msn|yahoo|icloud|aol|proton|protonmail|gmx|uol|bol)(\.com|\.net|\.co)?(\.[a-z]{2})?$/;
export const isPersonalDomain = (domain) => PERSONAL.test(domain);

export const dnsClient = { resolveMx, resolve4 };

// false solo cuando el dominio con seguridad no recibe correo; ante una falla de red se deja pasar.
async function receivesMail(domain, dns) {
  const missing = (err) => ['ENOTFOUND', 'ENODATA'].includes(err.code);
  try {
    const mx = await dns.resolveMx(domain);
    if (mx.length) return mx.some((r) => r.exchange && r.exchange !== '.');
  } catch (err) { if (!missing(err)) return true; }
  try { return (await dns.resolve4(domain)).length > 0; } catch (err) { return !missing(err); }
}

// Devuelve el conjunto de dominios que no reciben correo. De a 20 para no saturar el DNS con listas grandes.
export async function findDeadDomains(domains, dns = dnsClient) {
  const list = [...new Set(domains)];
  const dead = new Set();
  for (let i = 0; i < list.length; i += 20) {
    await Promise.all(list.slice(i, i + 20).map(async (d) => { if (!(await receivesMail(d, dns))) dead.add(d); }));
  }
  return dead;
}

// Contactos de compradores: normalizar un CSV (Apollo o simple), detectar cargos de compras, asociar a empresa y revisar.
// Lógica pura: sin base de datos ni red (el DNS llega ya resuelto en `deadDomains`).
import { cleanDomain, countryCode, matchHeaders, normalizeName } from './customs.js';
import { domainSuggestion, isPersonalDomain, normalizeEmail } from './emailCheck.js';

export const LEGAL_BASES = ['interes_legitimo', 'consentimiento', 'contrato', 'otra'];
export const LANGUAGES = ['en', 'es', 'pt'];
export const REASON_LABELS = {
  sin_correo: 'Sin correo', formato: 'Correo mal escrito', typo: 'Dominio mal escrito', personal: 'Correo personal',
  baja: 'En la lista de bajas', existe: 'Ya estaba guardado', repetido: 'Repetido en el archivo', mx: 'Dominio sin correo',
};

// Encabezados de la exportación de Apollo ("First Name", "Person Linkedin Url", "Website"...) y del formato simple.
export const CONTACT_ALIASES = {
  email: ['email', 'correo', 'mail', 'emailaddress', 'correoelectronico'],
  firstName: ['firstname', 'primernombre', 'nombredepila'],
  lastName: ['lastname', 'apellido', 'apellidos'],
  name: ['name', 'fullname', 'nombre', 'nombrecompleto', 'contacto'],
  title: ['title', 'cargo', 'jobtitle', 'puesto', 'position'],
  company: ['company', 'companyname', 'empresa', 'organization', 'companynameforemails'],
  domain: ['website', 'domain', 'companydomain', 'sitioweb', 'companywebsite', 'dominio'],
  country: ['country', 'pais', 'personcountry', 'companycountry'],
  linkedin: ['personlinkedinurl', 'linkedin', 'linkedinurl', 'linkedinprofile'],
  language: ['language', 'idioma'],
};
export const suggestContactMapping = (headers) => matchHeaders(CONTACT_ALIASES, headers);

const strip = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Cargos de compras en inglés, español y portugués (sin tildes). La lista es corta a propósito: mejor marcar de más que perder compradores.
const PURCHASING = [
  /\bbuyer/, /\bbuying\b/, /purchas/, /procure/, /sourcing/, /merchandis/, /head of product/, /product (manager|director|development|buyer)/,
  /category manager/, /private label/, /supply chain/,
  /comprador/, /\bcompras\b/, /abastecimiento/, /aprovisionamiento/, /adquisicion/, /abastos/, /surtido/,
  /(jefe|gerente|director|directora|jefa|encargado|encargada) (de )?producto/,
  /suprimentos/, /abastecimento/, /(gerente|diretor|diretora|coordenador|coordenadora) (de )?produto/,
];
export const isPurchasingTitle = (title) => PURCHASING.some((re) => re.test(strip(title)));

// Qué idioma usar si el archivo no lo trae: el del mercado del país; si no, inglés.
export function contactLanguage(rawLanguage, country, markets = []) {
  const l = strip(rawLanguage); // "en", "English", "Inglés", "Español", "Portugués"...
  const known = /^(en|ing)/.test(l) ? 'en' : /^(es|spa)/.test(l) ? 'es' : /^(pt|por)/.test(l) ? 'pt' : null;
  if (known) return known;
  return markets.find((m) => m.code === country)?.language ?? 'en';
}

const firstToken = (s) => String(s ?? '').trim().split(/\s+/)[0] || null;

// Filas crudas → contactos en un formato común. No valida el correo: eso lo hace reviewContacts.
export function normalizeContacts(rows, mapping, { markets = [] } = {}) {
  const get = (r, f) => (mapping[f] ? String(r[mapping[f]] ?? '').trim() : '');
  return rows.map((r, i) => {
    const firstName = get(r, 'firstName') || null;
    const name = [firstName, get(r, 'lastName')].filter(Boolean).join(' ') || get(r, 'name') || null;
    const country = countryCode(get(r, 'country'), markets);
    const company = get(r, 'company');
    return {
      row: i + 2,
      rawEmail: get(r, 'email'),
      email: normalizeEmail(get(r, 'email')),
      firstName: firstName ?? firstToken(name),
      name,
      title: get(r, 'title') || null,
      companyName: company || null,
      nameNorm: company ? normalizeName(company) : null,
      domain: cleanDomain(get(r, 'domain')),
      country,
      linkedin: /^https?:\/\//i.test(get(r, 'linkedin')) ? get(r, 'linkedin').slice(0, 300) : null,
      language: contactLanguage(get(r, 'language'), country, markets),
    };
  });
}

// Empresa del contacto: primero por dominio (su sitio web o su correo corporativo), luego por nombre.
// Con país conocido el nombre debe coincidir en ese país; sin país solo vale si el nombre apunta a una única empresa.
export function matchCompany(contact, companies) {
  const emailDomain = contact.email ? contact.email.split('@')[1] : null;
  const domains = [contact.domain, emailDomain && !isPersonalDomain(emailDomain) ? emailDomain : null].filter(Boolean);
  for (const d of domains) {
    const byDomain = companies.filter((c) => c.domain === d && (!contact.country || c.country === contact.country));
    if (byDomain.length === 1) return byDomain[0].id;
  }
  if (!contact.nameNorm) return null;
  const byName = companies.filter((c) => c.nameNorm === contact.nameNorm && (!contact.country || c.country === contact.country));
  return byName.length === 1 ? byName[0].id : null;
}

// Decide qué contactos salen y cuáles no, siempre con el motivo.
// ctx: companies [{id,nameNorm,country,domain}], suppressedEmails/suppressedDomains (Map → motivo), existingEmails (Set),
//      deadDomains (Set), allowPersonal (Set de correos admitidos caso por caso).
export function reviewContacts(contacts, ctx) {
  const { companies = [], suppressedEmails = new Map(), suppressedDomains = new Map(), existingEmails = new Set(), deadDomains = new Set(), allowPersonal = new Set() } = ctx;
  const seen = new Set();
  return contacts.map((c) => {
    const reasons = [];
    const notes = [];
    const no = (code, text) => reasons.push({ code, text });
    const domain = c.email?.split('@')[1];

    if (!c.rawEmail) no('sin_correo', 'No trae correo');
    else if (!c.email) no('formato', 'El correo está mal escrito');
    else {
      const fixed = domainSuggestion(c.email);
      if (fixed) no('typo', `Dominio mal escrito: ¿será ${fixed}?`);
      const baja = suppressedEmails.get(c.email) ?? suppressedDomains.get(domain);
      if (baja) no('baja', `Está en la lista de bajas (${baja})`);
      if (existingEmails.has(c.email)) no('existe', 'Ya está guardado');
      else if (seen.has(c.email)) no('repetido', 'Repetido en el archivo');
      seen.add(c.email);
      if (isPersonalDomain(domain)) {
        if (allowPersonal.has(c.email)) notes.push('Correo personal permitido');
        else no('personal', `Correo personal (${domain}): se prefiere el corporativo`);
      }
      if (deadDomains.has(domain)) no('mx', 'El dominio no recibe correos');
    }

    const isPurchasing = isPurchasingTitle(c.title);
    if (!c.title) notes.push('Sin cargo');
    else if (!isPurchasing) notes.push('No es un cargo de compras');
    const companyId = matchCompany(c, companies);
    if (!companyId) notes.push('Sin empresa asociada');
    return { ...c, isPurchasing, companyId, status: reasons.length ? 'exclude' : 'accept', reasons, notes };
  });
}

// Reglas para entender el correo entrante. Lógica pura: sin base de datos ni red.
export const CATEGORIES = ['interesado', 'pregunta', 'no_interesado', 'baja', 'derivado', 'otro'];
export const CATEGORY_LABELS = { interesado: 'Interesado', pregunta: 'Pregunta', no_interesado: 'No interesado', baja: 'Pide baja', derivado: 'Nos deriva a otra persona', otro: 'Otro', auto: 'Respuesta automática', rebote: 'Rebote' };

// Quita lo citado (líneas con ">" y todo desde "El ... escribió:" / "On ... wrote:"), para clasificar solo lo nuevo.
export function stripQuoted(text) {
  const lines = String(text ?? '').replace(/\r/g, '').split('\n');
  const out = [];
  for (const l of lines) {
    if (/^\s*(on .{5,200} wrote:|el .{5,200} escribi[óo]:|em .{5,200} escreveu:|-{2,}\s*(original message|mensaje original|mensagem original)|from:\s.+@)/i.test(l)) break;
    if (/^\s*>/.test(l)) continue;
    out.push(l);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const AUTO_SUBJECT = /^\s*(auto(matic)?[- ]?(reply|response)|out of office|fuera de (la )?oficina|respuesta autom[áa]tica|ausente|resposta autom[áa]tica|fora do escrit[óo]rio)/i;
export function isAutoReply({ headers = {}, subject = '' }) {
  const h = (k) => String(headers[k] ?? '').toLowerCase();
  return (h('auto-submitted') && h('auto-submitted') !== 'no') || Boolean(h('x-autoreply') || h('x-autorespond')) || /auto_?reply|auto-?generated|bulk|junk/.test(h('precedence')) || AUTO_SUBJECT.test(subject);
}

// Rebote (DSN). Devuelve null si no lo es; hard=true solo con código 5.x.x (el 4.x es temporal: buzón lleno, etc.).
export function bounceInfo({ from = '', subject = '', text = '', contentType = '' }) {
  const isDsn = /mailer-daemon|postmaster/i.test(from) || /multipart\/report/i.test(contentType) || /^(undeliverable|delivery status|returned mail|mail delivery failed|failure notice|no se pudo entregar)/i.test(subject);
  if (!isDsn) return null;
  const rcpt = text.match(/(?:final|original)-recipient:\s*rfc822;\s*<?([^\s<>;]+@[^\s<>;]+)/i)?.[1] ?? text.match(/(?:to|para)\s+(?:the )?(?:address|recipient)?\s*<?([^\s<>@]+@[^\s<>]+)>?/i)?.[1] ?? null;
  const hard = /status:\s*5\.\d+\.\d+/i.test(text) || (!/status:\s*4\./i.test(text) && /(user unknown|no such user|does not exist|mailbox unavailable|address rejected|unknown recipient|invalid recipient|recipient address rejected)/i.test(text));
  return { recipient: rcpt?.toLowerCase() ?? null, hard };
}

const UNSUB = /\b(unsubscribe|remove me|take me off|stop (emailing|sending|contacting)|do not (contact|email)|don'?t (contact|email)|darme? de baja|d[ée]jen de (escribir|enviar)|no (me )?(escriban|env[ií]en|contacten|molesten)|elimin(en|ar)(me)? (de )?(su|la|sus) (lista|base)|cancelar (la )?suscripci[óo]n|n[ãa]o (me )?(envie|escreva|contate)|remova|descadastr)/i;
// Solo lo que se puede afirmar sin IA: la petición de baja. Todo lo demás lo decide la IA o una persona.
export const ruleCategory = (text) => (UNSUB.test(text) ? 'baja' : null);

// Ids de los correos a los que responde este mensaje.
export function referencedIds({ inReplyTo, references }) {
  const raw = [inReplyTo, ...(Array.isArray(references) ? references : [references])].filter(Boolean).join(' ');
  return [...new Set(raw.match(/<[^<>\s]+>/g) ?? [])];
}

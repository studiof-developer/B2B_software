// Reglas de ritmo de envío. Lógica pura: sin base de datos ni red.
const DAY = 86400000;

// Tope diario de un buzón: sube por escalones desde el inicio del calentamiento, nunca pasa de maxPerDay ni del tope manual.
export function dailyLimit(mailbox, warmup, now = new Date()) {
  const days = Math.max(0, Math.floor((now - new Date(mailbox.warmupStartedAt)) / DAY));
  const steps = Math.floor(days / Math.max(1, warmup.daysPerStep));
  const limit = Math.min(warmup.maxPerDay, warmup.startPerDay + warmup.stepPerDay * steps);
  return mailbox.dailyLimit ? Math.min(limit, mailbox.dailyLimit) : limit;
}

// Hora local (HH:MM) en la zona dada. shortcut: una sola zona horaria para todo el envío; si hay mercados en husos muy distintos, ventana por mercado.
export function localHHMM(now, tz) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  return p === '24:00' ? '00:00' : p;
}
export const inWindow = (now, { windowStart, windowEnd }, tz) => { const t = localHHMM(now, tz); return t >= windowStart && t < windowEnd; };

// Cuándo toca el paso n (1-based): daysBetweenSteps son días desde el inicio de la inscripción.
export function dueAt(startedAt, step, daysBetweenSteps) {
  const offset = daysBetweenSteps[Math.min(step, daysBetweenSteps.length) - 1] ?? 0;
  return new Date(new Date(startedAt).getTime() + offset * DAY);
}

// Elige buzón: el que menos ha usado de su tope (reparte carga), solo entre los que tienen cupo y ya pasó la pausa entre correos.
export function pickMailbox(boxes, now, pacingSeconds) {
  return boxes
    .filter((b) => b.sentToday < b.limit && (!b.lastSentAt || now - new Date(b.lastSentAt) >= pacingSeconds * 1000))
    .sort((a, b) => a.sentToday / a.limit - b.sentToday / b.limit)[0] ?? null;
}

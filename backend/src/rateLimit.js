// Límite de intentos en ventana deslizante. Lógica pura: el reloj se inyecta para las pruebas.
// shortcut: en memoria de un solo proceso (se reinicia al desplegar), pasar a Postgres/Redis si hay varias instancias.
export function createLimiter({ max, windowMs, now = Date.now }) {
  const hits = new Map(); // clave -> [marcas de tiempo]
  const recent = (key) => {
    const list = (hits.get(key) ?? []).filter((t) => now() - t < windowMs);
    if (list.length) hits.set(key, list); else hits.delete(key);
    return list;
  };
  return {
    blocked: (key) => recent(key).length >= max,
    fail: (key) => { hits.set(key, [...recent(key), now()]); },
    reset: (key) => { hits.delete(key); },
  };
}

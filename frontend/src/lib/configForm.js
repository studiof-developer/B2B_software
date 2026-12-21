// Ayudas del formulario de configuración (puras): leer y escribir por ruta ("fobRange.min") sin mutar, y convertir texto a número o null.
export const getPath = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);

export function setPath(obj, path, value) {
  const [head, ...rest] = path.split('.');
  return { ...obj, [head]: rest.length ? setPath(obj[head] ?? {}, rest.join('.'), value) : value };
}

export const toNumberOrNull = (text) => (String(text).trim() === '' ? null : Number(text));
export const toList = (text) => String(text).split(',').map((s) => s.trim()).filter(Boolean);

// El formulario edita listas como texto separado por comas; se convierten al abrir y al guardar.
// Los números se dejan como texto mientras se escribe ("18." no debe perder el punto): el backend los valida y convierte.
export const toDraft = (c) => ({ ...c, products: c.products.join(', '), hsCodes: c.hsCodes.join(', '), sequence: { daysBetweenSteps: c.sequence.daysBetweenSteps.join(', ') } });
export const fromDraft = (d) => ({ ...d, products: toList(d.products), hsCodes: toList(d.hsCodes), sequence: { daysBetweenSteps: toList(d.sequence.daysBetweenSteps) } });

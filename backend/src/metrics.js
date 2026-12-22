// Cálculos de métricas. Pura: sin base de datos ni red.
export const FUNNEL_STAGES = ['nuevo', 'calificado', 'contactado', 'respondio', 'cotizando', 'pedido_prueba', 'cliente'];

// Porcentaje con un decimal; null si no hay base (así la pantalla muestra "—" y no un 0 engañoso).
export const pct = (n, d) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

// Embudo acumulado: "llegó a X" = está en X o en una etapa posterior.
// Límite: se calcula con la etapa actual; una empresa descartada no cuenta (se perdió su historial).
export function funnel(stageCounts) {
  const counts = FUNNEL_STAGES.map((s) => stageCounts[s] ?? 0);
  const reached = counts.map((_, i) => counts.slice(i).reduce((a, b) => a + b, 0));
  return FUNNEL_STAGES.map((stage, i) => ({ stage, reached: reached[i], pctOfPrev: i === 0 ? null : pct(reached[i], reached[i - 1]), pctOfFirst: pct(reached[i], reached[0]) }));
}

// Serie diaria sin huecos: los días sin envíos valen 0. `rows` = [{ day: 'YYYY-MM-DD', n }], `endDay` = último día incluido.
export function fillDays(rows, days, endDay) {
  const byDay = new Map(rows.map((r) => [r.day, r.n]));
  const end = new Date(`${endDay}T00:00:00Z`);
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(end.getTime() - (days - 1 - i) * 86400000).toISOString().slice(0, 10);
    return { day: d, n: byDay.get(d) ?? 0 };
  });
}

export const PERIODS = { 7: 7, 30: 30, 90: 90 };
export const periodDays = (v) => PERIODS[Number(v)] ?? 30;

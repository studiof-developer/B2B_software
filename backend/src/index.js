import { runMigrations } from './migrate.js';
import { createApp } from './app.js';

// Falla al arrancar, no al primer login, si falta el secreto.
if ((process.env.JWT_SECRET ?? '').length < 32) throw new Error('JWT_SECRET debe tener al menos 32 caracteres');

await runMigrations();
// Los trabajadores de envío y lectura de correo (fases 6 y 7) se arrancarán aquí, solo si b2b_enabled es true.

const port = Number(process.env.PORT) || 4000;
createApp().listen(port, () => console.log(`API escuchando en :${port}`));

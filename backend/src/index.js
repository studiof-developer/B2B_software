import { runMigrations } from './migrate.js';
import { createApp } from './app.js';
import { startSender } from './sender.js';
import { startInbox } from './inbox.js';

// Falla al arrancar, no al primer login, si falta el secreto.
if ((process.env.JWT_SECRET ?? '').length < 32) throw new Error('JWT_SECRET debe tener al menos 32 caracteres');

await runMigrations();
// El ciclo de envío corre siempre, pero cada vuelta no hace nada si b2b_enabled está apagado o falta configuración. La lectura de correo (fase 7) se arrancará igual.
startSender();
startInbox();

const port = Number(process.env.PORT) || 4000;
createApp().listen(port, () => console.log(`API escuchando en :${port}`));

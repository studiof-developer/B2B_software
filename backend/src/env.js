// Revisión del entorno al arrancar. Pura: recibe el objeto de variables y devuelve problemas, sin imprimir valores (nunca secretos).
import { loadKey } from './mailCrypto.js';

export function checkEnv(env) {
  const errors = []; const warnings = [];
  const prod = env.NODE_ENV === 'production';
  if ((env.JWT_SECRET ?? '').length < 32) errors.push('JWT_SECRET debe tener al menos 32 caracteres');
  if (prod && /^(cambia|changeme|secret|password)/i.test(env.JWT_SECRET ?? '')) errors.push('JWT_SECRET es un valor de ejemplo');
  if (prod && /^(cambia-esto|postgres|password|b2b)$/i.test(env.PGPASSWORD ?? '')) errors.push('La contraseña de la base de datos es un valor de ejemplo');
  if (env.MAIL_ENC_KEY && !loadKey(env.MAIL_ENC_KEY)) errors.push('MAIL_ENC_KEY no es válida: debe ser de 32 bytes (64 hex o base64)');
  if (!env.MAIL_ENC_KEY) warnings.push('Sin MAIL_ENC_KEY no se pueden guardar buzones');
  if (prod) {
    if (!/^https:\/\//.test(env.PUBLIC_BASE_URL ?? '')) errors.push('PUBLIC_BASE_URL debe ser https en producción (se usa en el enlace de baja de cada correo)');
    if (/localhost|127\.0\.0\.1/.test(env.PUBLIC_BASE_URL ?? '')) errors.push('PUBLIC_BASE_URL apunta a localhost');
    if (!env.FRONTEND_ORIGIN || /localhost/.test(env.FRONTEND_ORIGIN)) errors.push('FRONTEND_ORIGIN debe ser la URL pública de la app');
  }
  if (!env.ANTHROPIC_API_KEY) warnings.push('Sin ANTHROPIC_API_KEY la IA (primeras líneas y clasificación de respuestas) queda apagada');
  return { errors, warnings };
}

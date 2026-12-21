// Reglas de usuarios, compartidas por la ruta y el script de creación del admin. Lógica pura.
export const ROLES = ['admin', 'comercial', 'lectura'];
export const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
export const MIN_PASSWORD = 10;

export const bad = (message) => Object.assign(new Error(message), { status: 400 });

export function validateNewUser({ username, fullName, password, role }) {
  if (!USERNAME_RE.test(username ?? '')) throw bad('El usuario va de 3 a 32 caracteres: minúsculas, números, punto, guion o guion bajo');
  if (!String(fullName ?? '').trim()) throw bad('Escribe el nombre completo');
  if (!ROLES.includes(role)) throw bad('Rol no válido');
  validatePassword(password);
  return { username, fullName: String(fullName).trim().slice(0, 100), role };
}

export function validatePassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) throw bad(`La contraseña debe tener al menos ${MIN_PASSWORD} caracteres`);
  if (password.length > 72) throw bad('La contraseña no puede pasar de 72 caracteres'); // límite de bcrypt
}

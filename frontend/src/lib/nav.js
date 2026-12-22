// Menú y permisos por rol. Las fases siguientes agregan sus pantallas aquí.
// Esto solo decide qué se muestra: el permiso real lo exige siempre el backend (requireRole).
export const TABS = [
  { key: 'inicio', label: 'Inicio', roles: ['admin', 'comercial', 'lectura'] },
  { key: 'pipeline', label: 'Pipeline', roles: ['admin', 'comercial'] },
  { key: 'importadores', label: 'Importadores', roles: ['admin', 'comercial'] },
  { key: 'contactos', label: 'Contactos', roles: ['admin', 'comercial'] },
  { key: 'secuencias', label: 'Secuencias', roles: ['admin', 'comercial'] },
  { key: 'envios', label: 'Envíos', roles: ['admin', 'comercial'] },
  { key: 'respuestas', label: 'Respuestas', roles: ['admin', 'comercial'] },
  { key: 'metricas', label: 'Métricas', roles: ['admin', 'comercial'] },
  { key: 'buzones', label: 'Buzones', roles: ['admin'] },
  { key: 'configuracion', label: 'Configuración', roles: ['admin'] },
  { key: 'usuarios', label: 'Usuarios', roles: ['admin'] },
];

export const ROLE_LABELS = { admin: 'Administrador', comercial: 'Comercial', lectura: 'Solo lectura' };

export const visibleTabs = (role) => TABS.filter((t) => t.roles.includes(role));
export const canOpen = (role, key) => visibleTabs(role).some((t) => t.key === key);

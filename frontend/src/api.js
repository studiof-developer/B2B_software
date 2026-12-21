// Cliente de la API: misma ruta /api, cookie de sesión automática. Los errores llevan el mensaje del servidor.
async function request(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method, credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.error || 'Error de conexión'), { status: res.status });
  return data;
}

export const login = (username, password) => request('/auth/login', { method: 'POST', body: { username, password } });
export const logout = () => request('/auth/logout', { method: 'POST' });
export const fetchMe = () => request('/auth/me');
export const fetchUsers = () => request('/users');
export const createUser = (u) => request('/users', { method: 'POST', body: u });
export const updateUser = (id, patch) => request(`/users/${id}`, { method: 'PATCH', body: patch });
export const fetchStatus = () => request('/status');
export const fetchConfig = () => request('/config');
export const saveConfig = (config) => request('/config', { method: 'PUT', body: config });
export const setEnabled = (enabled) => request('/enabled', { method: 'PUT', body: { enabled } });

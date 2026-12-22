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

// Subida de archivo (multipart): el navegador pone el Content-Type con su frontera.
async function upload(path, fields, file) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  fd.append('file', file);
  const res = await fetch(`/api${path}`, { method: 'POST', credentials: 'same-origin', body: fd });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.error || 'Error de conexión'), { status: res.status });
  return data;
}
export const previewImport = (file, source) => upload('/imports/preview', { source }, file);
export const runImport = (file, source, mapping, defaultCountry) => upload('/imports', { source, mapping: JSON.stringify(mapping), defaultCountry }, file);
export const fetchImports = () => request('/imports');
export const undoImport = (id) => request(`/imports/${id}`, { method: 'DELETE' });
export const fetchCompanies = (params) => request(`/companies?${new URLSearchParams(params)}`);
export const setCompanyStage = (id, stage, discardReason) => request(`/companies/${id}`, { method: 'PATCH', body: { stage, discardReason } });

export const checkContacts = (file, allowPersonal = []) => upload('/contacts/check', { allowPersonal: JSON.stringify(allowPersonal) }, file);
export const importContacts = (file, { legalBasis, source, allowPersonal = [] }) => upload('/contacts/import', { legalBasis, source, allowPersonal: JSON.stringify(allowPersonal) }, file);
export const fetchContacts = (params) => request(`/contacts?${new URLSearchParams(params)}`);
export const deleteContact = (id, block = true) => request(`/contacts/${id}${block ? '' : '?block=0'}`, { method: 'DELETE' });
export const fetchContactExport = (id) => request(`/contacts/${id}/export`);

export const fetchVariables = () => request('/sequences/variables');
export const fetchSequences = () => request('/sequences');
export const createSequence = (name) => request('/sequences', { method: 'POST', body: { name } });
export const saveSequence = (id, name, steps) => request(`/sequences/${id}`, { method: 'PUT', body: { name, steps } });
export const deleteSequence = (id) => request(`/sequences/${id}`, { method: 'DELETE' });
export const previewSequence = (id, body) => request(`/sequences/${id}/preview`, { method: 'POST', body });
export const fetchAiStatus = () => request('/first-lines/status');
export const fetchFirstLines = () => request('/first-lines');
export const generateFirstLines = (contactIds) => request('/first-lines/generate', { method: 'POST', body: { contactIds } });
export const saveFirstLine = (contactId, text, approve) => request(`/first-lines/${contactId}`, { method: 'PUT', body: { text, approve } });
export const deleteFirstLine = (contactId) => request(`/first-lines/${contactId}`, { method: 'DELETE' });

export const fetchDashboard = () => request('/dashboard');

export const fetchMailboxes = () => request('/mailboxes');
export const createMailbox = (b) => request('/mailboxes', { method: 'POST', body: b });
export const updateMailbox = (id, patch) => request(`/mailboxes/${id}`, { method: 'PATCH', body: patch });
export const deleteMailbox = (id) => request(`/mailboxes/${id}`, { method: 'DELETE' });
export const testMailbox = (id) => request(`/mailboxes/${id}/test`, { method: 'POST' });
export const enrollContacts = (sequenceId, contactIds) => request('/enrollments', { method: 'POST', body: { sequenceId, contactIds } });
export const fetchEnrollments = (status) => request(`/enrollments${status ? `?status=${status}` : ''}`);
export const actEnrollment = (id, action) => request(`/enrollments/${id}`, { method: 'PATCH', body: { action } });
export const fetchSentEmails = () => request('/enrollments/emails');

export const fetchReplies = (q = '') => request(`/replies${q}`);
export const fetchReplyCount = () => request('/replies/count');
export const updateReply = (id, patch) => request(`/replies/${id}`, { method: 'PATCH', body: patch });
export const checkReplies = () => request('/replies/check', { method: 'POST' });
export const testMailboxImap = (id) => request(`/mailboxes/${id}/test-imap`, { method: 'POST' });

export const fetchPipeline = (qs = '') => request(`/pipeline${qs}`);
export const fetchCompanyDetail = (id) => request(`/pipeline/${id}`);
export const fetchQuotes = (companyId) => request(`/quotes?companyId=${companyId}`);
export const createQuote = (b) => request('/quotes', { method: 'POST', body: b });
export const updateQuote = (id, b) => request(`/quotes/${id}`, { method: 'PATCH', body: b });
export const deleteQuote = (id) => request(`/quotes/${id}`, { method: 'DELETE' });
export const fetchActivities = (q = '') => request(`/activities${q}`);
export const createActivity = (b) => request('/activities', { method: 'POST', body: b });
export const doneActivity = (id, done) => request(`/activities/${id}`, { method: 'PATCH', body: { done } });
export const deleteActivity = (id) => request(`/activities/${id}`, { method: 'DELETE' });

export const fetchMetrics = (days) => request(`/metrics?days=${days}`);
export const movePipeline = (id, body) => request(`/pipeline/${id}/move`, { method: 'POST', body });
export const patchCompany = (id, body) => request(`/pipeline/${id}`, { method: 'PATCH', body });
export const bulkAssign = (ids, userId) => request('/pipeline/bulk-assign', { method: 'POST', body: { ids, userId } });
export const fetchTimeline = (id) => request(`/pipeline/${id}/timeline`);
export const fetchAssignees = () => request('/pipeline/assignees');
export const fetchPipelineConfig = () => request('/pipeline/config');
export const savePipelineConfig = (b) => request('/pipeline/config', { method: 'PUT', body: b });

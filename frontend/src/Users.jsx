import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { createUser, fetchUsers, updateUser } from './api.js';
import { Button, Card, Field, PageHeader, SelectField } from './components/ui.jsx';
import { ROLE_LABELS } from './lib/nav.js';

const ROLE_OPTIONS = Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }));
const EMPTY = { username: '', fullName: '', password: '', role: 'comercial' };

export default function Users({ me }) {
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const load = useCallback(() => fetchUsers().then(setUsers).catch((e) => toast.error(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const run = async (fn, okMsg) => {
    try { await fn(); toast.success(okMsg); load(); return true; }
    catch (e) { toast.error(e.message); return false; }
  };

  async function add(e) {
    e.preventDefault();
    if (await run(() => createUser(form), 'Usuario creado')) setForm(EMPTY);
  }

  function resetPassword(u) {
    const password = window.prompt(`Nueva contraseña para ${u.username} (mínimo 10 caracteres)`);
    if (password) run(() => updateUser(u.id, { password }), 'Contraseña cambiada');
  }

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <>
      <PageHeader title="Usuarios" subtitle="Quién entra a la app y qué puede hacer" />
      <Card className="mb-6">
        <form onSubmit={add} className="grid gap-4 md:grid-cols-5 md:items-end">
          <Field label="Usuario" value={form.username} onChange={set('username')} required />
          <Field label="Nombre completo" value={form.fullName} onChange={set('fullName')} required />
          <Field label="Contraseña" type="password" value={form.password} onChange={set('password')} autoComplete="new-password" required />
          <SelectField label="Rol" value={form.role} onChange={set('role')} options={ROLE_OPTIONS} />
          <Button>Crear usuario</Button>
        </form>
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-greige-ink">
            <tr><th className="p-4">Usuario</th><th className="p-4">Nombre</th><th className="p-4">Rol</th><th className="p-4">Estado</th><th className="p-4" /></tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const self = u.id === me.id;
              return (
                <tr key={u.id} className="border-b border-line last:border-0">
                  <td className="p-4 font-medium">{u.username}</td>
                  <td className="p-4">{u.fullName}</td>
                  <td className="p-4">
                    <select value={u.role} disabled={self} onChange={(e) => run(() => updateUser(u.id, { role: e.target.value }), 'Rol cambiado')}
                      className="rounded-lg border border-line bg-paper px-2 py-1">
                      {ROLE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </td>
                  <td className={`p-4 ${u.active ? 'text-ok' : 'text-danger'}`}>{u.active ? 'Activo' : 'Desactivado'}</td>
                  <td className="flex justify-end gap-2 p-4">
                    <Button variant="ghost" onClick={() => resetPassword(u)}>Cambiar contraseña</Button>
                    {!self && <Button variant="ghost" onClick={() => run(() => updateUser(u.id, { active: !u.active }), u.active ? 'Usuario desactivado' : 'Usuario activado')}>{u.active ? 'Desactivar' : 'Activar'}</Button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </>
  );
}

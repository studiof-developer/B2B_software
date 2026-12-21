import { useState } from 'react';
import toast from 'react-hot-toast';
import { login } from './api.js';
import { Button, Card, Field } from './components/ui.jsx';

export default function Login({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try { onLogin(await login(username, password)); }
    catch (err) { toast.error(err.message); setBusy(false); }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <h1 className="mb-1 text-2xl font-bold">Ventas B2B</h1>
        <p className="mb-6 text-sm text-greige-ink">Inicia sesión para continuar</p>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Usuario" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus required />
          <Field label="Contraseña" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          <Button disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</Button>
        </form>
      </Card>
    </div>
  );
}

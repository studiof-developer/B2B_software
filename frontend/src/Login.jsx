import { useState } from 'react';
import toast from 'react-hot-toast';
import { login } from './api.js';
import { Button, Field } from './components/ui.jsx';
import { Logo } from './components/Logo.jsx';
import { Icon } from './components/icons.jsx';
import { useTheme } from './lib/theme.js';

export default function Login({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [dark, toggleTheme] = useTheme();

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try { onLogin(await login(username, password)); }
    catch (err) { toast.error(err.message); setBusy(false); }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center p-4">
      <button onClick={toggleTheme} aria-label="Cambiar tema" className="glass absolute right-5 top-5 rounded-xl p-2.5 text-greige-ink transition hover:text-accent">
        <Icon name={dark ? 'sol' : 'luna'} />
      </button>
      <div className="glass-card anim-pop w-full max-w-sm rounded-3xl p-8">
        <Logo size={44} />
        <h1 className="mb-1 mt-8 text-2xl font-extrabold tracking-tight">Bienvenido</h1>
        <p className="mb-6 text-sm text-greige-ink">Inicia sesión para continuar.</p>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Usuario" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus required />
          <Field label="Contraseña" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          <Button disabled={busy} className="mt-2 py-3">{busy ? 'Entrando…' : 'Entrar'}</Button>
        </form>
      </div>
    </div>
  );
}

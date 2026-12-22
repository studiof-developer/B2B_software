import { useEffect, useState } from 'react';
import { Toaster } from 'react-hot-toast';
import { fetchMe, logout } from './api.js';
import Login from './Login.jsx';
import Users from './Users.jsx';
import Configuracion from './Configuracion.jsx';
import Importadores from './Importadores.jsx';
import Contactos from './Contactos.jsx';
import Secuencias from './Secuencias.jsx';
import Inicio from './Inicio.jsx';
import { Logo } from './components/Logo.jsx';
import { Icon } from './components/icons.jsx';
import { ROLE_LABELS, canOpen, visibleTabs } from './lib/nav.js';
import { useTheme } from './lib/theme.js';

const toastStyle = { style: { background: 'var(--paper)', color: 'var(--ink)', border: '1px solid var(--line)', borderRadius: '14px' } };

export default function App() {
  const [me, setMe] = useState(undefined); // undefined = cargando, null = sin sesión
  const [tab, setTab] = useState(() => location.hash.slice(1) || 'inicio');
  const [open, setOpen] = useState(false); // menú en móvil
  const [dark, toggleTheme] = useTheme();
  useEffect(() => { fetchMe().then(setMe).catch(() => setMe(null)); }, []);
  const go = (key) => { setTab(key); setOpen(false); history.replaceState(null, '', `#${key}`); window.scrollTo(0, 0); };

  if (me === undefined) return null;
  if (!me) return <><Login onLogin={setMe} /><Toaster {...{ toastOptions: toastStyle }} /></>;

  const current = canOpen(me.role, tab) ? tab : 'inicio'; // una pestaña sin permiso cae en Inicio
  const exit = () => logout().finally(() => { setMe(null); go('inicio'); });
  const initials = me.fullName.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  return (
    <div className="min-h-screen">
      {/* Barra superior en móvil */}
      <header className="glass sticky top-0 z-30 flex items-center justify-between px-4 py-3 md:hidden">
        <Logo size={32} />
        <button onClick={() => setOpen(true)} aria-label="Abrir menú" className="rounded-xl p-2 text-greige-ink"><Icon name="menu" /></button>
      </header>
      {open && <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm md:hidden" onClick={() => setOpen(false)} />}

      {/* Sidebar fijo: no se mueve con el contenido */}
      <aside className={`glass fixed inset-y-0 left-0 z-50 flex w-64 flex-col p-4 transition-transform duration-300 md:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="mb-8 flex items-center justify-between px-2 pt-2">
          <Logo />
          <button onClick={() => setOpen(false)} aria-label="Cerrar menú" className="rounded-lg p-1 text-greige md:hidden"><Icon name="cerrar" size={18} /></button>
        </div>
        <nav className="flex flex-1 flex-col gap-1">
          {visibleTabs(me.role).map((t) => (
            <button key={t.key} onClick={() => go(t.key)} aria-current={current === t.key ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${current === t.key ? 'bg-accent text-white shadow-md shadow-accent/30' : 'text-greige-ink hover:bg-accent-soft hover:text-accent'}`}>
              <Icon name={t.key} size={19} />{t.label}
            </button>
          ))}
        </nav>
        <div className="border-t border-line pt-4">
          <div className="mb-3 flex items-center gap-3 px-1">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-bold text-accent">{initials}</div>
            <div className="min-w-0"><div className="truncate text-sm font-semibold">{me.fullName}</div><div className="text-xs text-greige">{ROLE_LABELS[me.role]}</div></div>
          </div>
          <div className="flex gap-2">
            <button onClick={toggleTheme} aria-label="Cambiar tema" title={dark ? 'Modo claro' : 'Modo oscuro'} className="rounded-xl border border-line p-2.5 text-greige-ink transition hover:border-accent/40 hover:text-accent"><Icon name={dark ? 'sol' : 'luna'} size={18} /></button>
            <button onClick={exit} className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-line px-3 py-2.5 text-sm font-medium text-greige-ink transition hover:border-danger/40 hover:bg-danger-bg hover:text-danger"><Icon name="salir" size={17} />Cerrar sesión</button>
          </div>
        </div>
      </aside>

      <main className="px-4 py-6 md:ml-64 md:px-10 md:py-10">
        <div className="mx-auto max-w-7xl" key={current}>
          {current === 'usuarios' ? <Users me={me} /> : current === 'configuracion' ? <Configuracion /> : current === 'importadores' ? <Importadores me={me} /> : current === 'contactos' ? <Contactos /> : current === 'secuencias' ? <Secuencias /> : <Inicio me={me} go={go} />}
        </div>
      </main>
      <Toaster toastOptions={toastStyle} />
    </div>
  );
}

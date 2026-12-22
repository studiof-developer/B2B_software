import { useEffect, useState } from 'react';
import { Toaster } from 'react-hot-toast';
import { fetchMe, fetchReplyCount, logout } from './api.js';
import Login from './Login.jsx';
import Users from './Users.jsx';
import Configuracion from './Configuracion.jsx';
import Importadores from './Importadores.jsx';
import Contactos from './Contactos.jsx';
import Secuencias from './Secuencias.jsx';
import Inicio from './Inicio.jsx';
import Envios from './Envios.jsx';
import Buzones from './Buzones.jsx';
import Respuestas from './Respuestas.jsx';
import Pipeline from './Pipeline.jsx';
import Metricas from './Metricas.jsx';
import { Logo } from './components/Logo.jsx';
import { Icon } from './components/icons.jsx';
import { ROLE_LABELS, canOpen, visibleTabs } from './lib/nav.js';
import { useTheme } from './lib/theme.js';
import { ConfirmHost } from './lib/confirm.jsx';
import CommandPalette from './components/CommandPalette.jsx';

const toastOptions = {
  duration: 3500,
  className: 'glass-card',
  style: { background: 'color-mix(in srgb, var(--paper) 80%, transparent)', color: 'var(--ink)', border: '1px solid var(--line)', borderRadius: '18px', padding: '12px 16px', fontSize: '14px', fontWeight: 500, backdropFilter: 'blur(20px)' },
  success: { iconTheme: { primary: '#22c55e', secondary: '#fff' } },
  error: { iconTheme: { primary: '#ef4444', secondary: '#fff' } },
};

export default function App() {
  const [me, setMe] = useState(undefined); // undefined = cargando, null = sin sesión
  const [tab, setTab] = useState(() => location.hash.slice(1) || 'inicio');
  const [open, setOpen] = useState(false); // menú en móvil
  const [palette, setPalette] = useState(false);
  const [dark, toggleTheme] = useTheme();
  const [newReplies, setNewReplies] = useState(0);
  const refreshNew = () => fetchReplyCount().then((r) => setNewReplies(r.new)).catch(() => {});
  useEffect(() => {
    if (!me || !canOpen(me.role, 'respuestas')) return undefined;
    refreshNew();
    const t = setInterval(refreshNew, 30000);
    return () => clearInterval(t);
  }, [me]);
  useEffect(() => { fetchMe().then(setMe).catch(() => setMe(null)); }, []);
  const go = (key) => { setTab(key); setOpen(false); history.replaceState(null, '', `#${key}`); window.scrollTo(0, 0); };

  if (me === undefined) return null;
  if (!me) return <><Login onLogin={setMe} /><Toaster position="top-center" toastOptions={toastOptions} /></>;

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
        <button onClick={() => setPalette(true)} className="mb-4 flex items-center gap-3 rounded-xl border border-line bg-paper/50 px-3 py-2 text-sm text-greige transition hover:border-accent/40">
          <Icon name="buscar" size={17} />Buscar…<kbd className="ml-auto rounded-md border border-line px-1.5 py-0.5 text-[10px]">Ctrl K</kbd>
        </button>
        <nav className="flex flex-1 flex-col gap-1">
          {visibleTabs(me.role).map((t) => (
            <button key={t.key} onClick={() => go(t.key)} aria-current={current === t.key ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition duration-200 active:scale-[0.97] ${current === t.key ? 'bg-accent text-white shadow-md shadow-accent/30' : 'text-greige-ink hover:bg-accent-soft hover:text-accent'}`}>
              <Icon name={t.key} size={19} />{t.label}{t.key === 'respuestas' && newReplies > 0 && <span className="ml-auto grid min-w-5 place-items-center rounded-full bg-danger px-1.5 text-[11px] font-bold leading-5 text-white anim-pop">{newReplies}</span>}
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
          {current === 'usuarios' ? <Users me={me} /> : current === 'configuracion' ? <Configuracion /> : current === 'importadores' ? <Importadores me={me} /> : current === 'contactos' ? <Contactos /> : current === 'secuencias' ? <Secuencias /> : current === 'metricas' ? <Metricas /> : current === 'pipeline' ? <Pipeline me={me} /> : current === 'envios' ? <Envios /> : current === 'buzones' ? <Buzones /> : current === 'respuestas' ? <Respuestas onChange={refreshNew} /> : <Inicio me={me} go={go} />}
        </div>
      </main>
      <Toaster position="top-center" toastOptions={toastOptions} />
      <ConfirmHost />
      <CommandPalette tabs={visibleTabs(me.role)} onGo={go} open={palette} setOpen={setPalette} />
    </div>
  );
}

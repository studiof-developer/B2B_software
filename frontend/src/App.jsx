import { useEffect, useState } from 'react';
import { Toaster } from 'react-hot-toast';
import { fetchMe, logout } from './api.js';
import Login from './Login.jsx';
import Users from './Users.jsx';
import Configuracion from './Configuracion.jsx';
import Importadores from './Importadores.jsx';
import Contactos from './Contactos.jsx';
import Secuencias from './Secuencias.jsx';
import { Card, PageHeader } from './components/ui.jsx';
import { ROLE_LABELS, canOpen, visibleTabs } from './lib/nav.js';

const Inicio = ({ me }) => (
  <>
    <PageHeader title={`Hola, ${me.fullName}`} subtitle="Las pantallas de importadores, contactos y secuencias llegan en las próximas fases." />
    <Card>Rol: {ROLE_LABELS[me.role]}</Card>
  </>
);

export default function App() {
  const [me, setMe] = useState(undefined); // undefined = cargando, null = sin sesión
  const [tab, setTab] = useState('inicio');
  useEffect(() => { fetchMe().then(setMe).catch(() => setMe(null)); }, []);

  if (me === undefined) return null;
  if (!me) return <><Login onLogin={setMe} /><Toaster /></>;

  const current = canOpen(me.role, tab) ? tab : 'inicio'; // una pestaña sin permiso cae en Inicio
  const exit = () => logout().finally(() => { setMe(null); setTab('inicio'); });

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-60 flex-col border-r border-line bg-paper p-4">
        <div className="mb-6 px-2 text-lg font-bold">Ventas B2B</div>
        <nav className="flex flex-1 flex-col gap-1">
          {visibleTabs(me.role).map((t) => (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={`rounded-xl px-3 py-2 text-left text-sm font-medium transition ${current === t.key ? 'bg-accent text-white' : 'text-greige-ink hover:bg-page'}`}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="border-t border-line px-2 pt-3 text-sm">
          <div className="font-medium">{me.fullName}</div>
          <div className="mb-2 text-greige">{ROLE_LABELS[me.role]}</div>
          <button onClick={exit} className="text-danger hover:underline">Cerrar sesión</button>
        </div>
      </aside>
      <main className="flex-1 overflow-y-auto p-8">
        {current === 'usuarios' ? <Users me={me} /> : current === 'configuracion' ? <Configuracion /> : current === 'importadores' ? <Importadores me={me} /> : current === 'contactos' ? <Contactos /> : current === 'secuencias' ? <Secuencias /> : <Inicio me={me} />}
      </main>
      <Toaster />
    </div>
  );
}

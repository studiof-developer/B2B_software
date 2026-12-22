import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { createMailbox, deleteMailbox, fetchMailboxes, testMailbox, testMailboxImap, updateMailbox } from './api.js';
import { Badge, Button, Card, Field, PageHeader, Ring } from './components/ui.jsx';
import { askConfirm } from './lib/confirm.jsx';
import Modal from './components/Modal.jsx';
import ProviderLogo from './components/ProviderLogo.jsx';
import { PROVIDERS, providerOf } from './lib/providers.js';

const EMPTY = { email: '', displayName: '', smtpHost: '', smtpPort: 465, smtpSecure: true, smtpUser: '', password: '', imapHost: '', imapPort: 993, dailyLimit: '' };

export default function Buzones() {
  const [boxes, setBoxes] = useState([]);
  const [form, setForm] = useState(null);
  const [picking, setPicking] = useState(false);
  const [provider, setProvider] = useState(null);
  const [busy, setBusy] = useState(null);
  const load = useCallback(() => fetchMailboxes().then(setBoxes).catch((e) => toast.error(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const choose = (p) => {
    setProvider(p); setPicking(false);
    setForm({ ...EMPTY, smtpHost: p.smtpHost, smtpPort: p.smtpPort, smtpSecure: p.smtpSecure, imapHost: p.imapHost, imapPort: p.imapPort });
  };
  const closeForm = () => { setForm(null); setProvider(null); };
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  async function add(e) {
    e.preventDefault();
    try {
      await createMailbox({ ...form, smtpPort: Number(form.smtpPort), imapPort: Number(form.imapPort), imapHost: form.imapHost || undefined, dailyLimit: form.dailyLimit === '' ? undefined : Number(form.dailyLimit) });
      toast.success('Buzón guardado (apagado). Pruébalo y luego actívalo.'); closeForm(); load();
    } catch (err) { toast.error(err.message); }
  }
  async function test(b) {
    setBusy(b.id);
    try { await testMailbox(b.id); toast.success('Conexión correcta'); } catch (e) { toast.error(`No conecta: ${e.message}`); }
    setBusy(null);
  }
  async function testImap(b) {
    setBusy(`i${b.id}`);
    try { await testMailboxImap(b.id); toast.success('Lectura de respuestas: login correcto'); } catch (e) { toast.error(`IMAP no conecta: ${e.message}`); }
    setBusy(null);
  }
  async function toggle(b) { try { await updateMailbox(b.id, { active: !b.active }); load(); } catch (e) { toast.error(e.message); } }
  async function remove(b) {
    if (!(await askConfirm(`Se borra el buzón ${b.email}. Los correos ya enviados se conservan.`, { title: '¿Eliminar buzón?', confirmLabel: 'Eliminar' }))) return;
    try { await deleteMailbox(b.id); load(); } catch (e) { toast.error(e.message); }
  }

  return (
    <>
      <PageHeader title="Buzones" subtitle="Cuentas desde las que salen los correos, con calentamiento progresivo"
        action={<Button onClick={() => setPicking(true)}>Agregar buzón</Button>} />

      {picking && (
        <Modal title="Elige tu proveedor de correo" subtitle="Rellenamos los servidores por ti; solo pones tu cuenta." onClose={() => setPicking(false)} wide>
          <div className="grid gap-3 sm:grid-cols-2">
            {PROVIDERS.map((p) => (
              <button key={p.key} onClick={() => choose(p)} className="lift flex items-center gap-3 rounded-2xl border border-line bg-paper/60 p-3 text-left transition hover:border-accent/50 hover:bg-accent-soft active:scale-[0.98]">
                <ProviderLogo name={p.key} size={44} />
                <span className="min-w-0"><span className="block font-semibold">{p.name}</span><span className="block truncate text-xs text-greige">{p.hint}</span></span>
              </button>
            ))}
          </div>
          <p className="mt-4 text-xs text-greige">Solo IMAP: POP3 no sirve para detectar respuestas.</p>
        </Modal>
      )}
      {form && provider && (
        <Modal title={`Conectar ${provider.name}`} onClose={closeForm} wide>
          <div className="mb-4 flex items-center gap-3"><ProviderLogo name={provider.key} size={44} />{provider.note && <p className="rounded-xl bg-warn-bg p-3 text-xs text-warn">{provider.note}</p>}</div>
          <form onSubmit={add} className="grid gap-4 sm:grid-cols-2">
            <Field label="Correo del buzón" type="email" value={form.email} onChange={set('email')} required />
            <Field label="Nombre que verá el comprador" value={form.displayName} onChange={set('displayName')} required />
            <Field label="Usuario" value={form.smtpUser} onChange={set('smtpUser')} placeholder="normalmente el mismo correo" required autoComplete="off" />
            <Field label="Contraseña (se guarda cifrada)" type="password" value={form.password} onChange={set('password')} required autoComplete="new-password" />
            {provider.key === 'custom' && <>
              <Field label="Servidor SMTP" placeholder="smtp.tudominio.com" value={form.smtpHost} onChange={set('smtpHost')} required />
              <Field label="Puerto SMTP" type="number" value={form.smtpPort} onChange={set('smtpPort')} required />
              <Field label="Servidor IMAP" placeholder="imap.tudominio.com" value={form.imapHost} onChange={set('imapHost')} />
              <Field label="Puerto IMAP" type="number" value={form.imapPort} onChange={set('imapPort')} />
              <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={form.smtpSecure} onChange={set('smtpSecure')} />Conexión segura directa (SSL/TLS, puerto 465)</label>
            </>}
            <Field label="Tope diario manual (opcional)" type="number" value={form.dailyLimit} onChange={set('dailyLimit')} />
            <div className="flex items-end gap-3"><Button>Guardar buzón</Button><Button type="button" variant="ghost" onClick={closeForm}>Cancelar</Button></div>
          </form>
        </Modal>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {boxes.map((b) => (
          <Card key={b.id} className="lift">
            <div className="flex items-start gap-4">
              <div className="flex flex-col items-center gap-2"><ProviderLogo name={providerOf(b.smtpHost)} size={44} /><Ring value={Math.min(1, b.sentToday / b.limitToday)} label={`${b.sentToday}/${b.limitToday}`} size={64} /></div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><h2 className="truncate text-base font-bold">{b.email}</h2><Badge tone={b.active ? 'ok' : 'neutral'}>{b.active ? 'Activo' : 'Apagado'}</Badge></div>
                <p className="text-sm text-greige-ink">{b.displayName}</p>
                <p className="mt-1 text-xs text-greige">Calentamiento: día {b.warmupDay} · hoy {b.sentToday} de {b.limitToday} · {b.sentTotal} enviados en total</p>
                {b.imapHost ? <p className="mt-1 text-xs text-greige">Lee respuestas de {b.imapHost}{b.imapReadAt ? ` · última lectura ${new Date(b.imapReadAt).toLocaleTimeString('es', { timeStyle: 'short' })}` : ''}</p> : <p className="mt-1 text-xs text-warn">Sin IMAP: no se detectarán respuestas de este buzón.</p>}
                {b.imapError && <p className="mt-2 rounded-xl bg-warn-bg p-2 text-xs text-warn">Lectura: {b.imapError}</p>}
                {b.lastError && <p className="mt-2 rounded-xl bg-danger-bg p-2 text-xs text-danger">Último error ({b.failCount}): {b.lastError}</p>}
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="ghost" onClick={() => test(b)} disabled={busy === b.id}>{busy === b.id ? 'Probando…' : 'Probar conexión'}</Button>
              {b.imapHost && <Button variant="ghost" onClick={() => testImap(b)} disabled={busy === `i${b.id}`}>Probar IMAP</Button>}
              <Button variant="ghost" onClick={() => toggle(b)}>{b.active ? 'Apagar' : 'Activar'}</Button>
              <Button variant="ghost" onClick={() => remove(b)}>Eliminar</Button>
            </div>
          </Card>
        ))}
        {!boxes.length && <Card className="lg:col-span-2"><p className="text-center text-sm text-greige">Aún no hay buzones. Agrega el primero; nace apagado y no envía nada hasta que lo actives y enciendas el envío en Configuración.</p></Card>}
      </div>
    </>
  );
}

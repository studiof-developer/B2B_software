import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { createMailbox, deleteMailbox, fetchMailboxes, testMailbox, testMailboxImap, updateMailbox } from './api.js';
import { Badge, Button, Card, Field, PageHeader, Ring } from './components/ui.jsx';
import { askConfirm } from './lib/confirm.jsx';

const EMPTY = { email: '', displayName: '', smtpHost: '', smtpPort: 465, smtpSecure: true, smtpUser: '', password: '', imapHost: '', imapPort: 993, dailyLimit: '' };

export default function Buzones() {
  const [boxes, setBoxes] = useState([]);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(null);
  const load = useCallback(() => fetchMailboxes().then(setBoxes).catch((e) => toast.error(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  async function add(e) {
    e.preventDefault();
    try {
      await createMailbox({ ...form, smtpPort: Number(form.smtpPort), imapPort: Number(form.imapPort), imapHost: form.imapHost || undefined, dailyLimit: form.dailyLimit === '' ? undefined : Number(form.dailyLimit) });
      toast.success('Buzón guardado (apagado). Pruébalo y luego actívalo.'); setForm(null); load();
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
        action={<Button onClick={() => setForm(form ? null : EMPTY)}>{form ? 'Cancelar' : 'Agregar buzón'}</Button>} />

      {form && (
        <Card className="mb-6">
          <form onSubmit={add} className="grid gap-4 sm:grid-cols-2">
            <Field label="Correo del buzón" type="email" value={form.email} onChange={set('email')} required />
            <Field label="Nombre que verá el comprador" value={form.displayName} onChange={set('displayName')} required />
            <Field label="Servidor SMTP" placeholder="smtp.tudominio.com" value={form.smtpHost} onChange={set('smtpHost')} required />
            <Field label="Puerto" type="number" value={form.smtpPort} onChange={set('smtpPort')} required />
            <Field label="Usuario SMTP" value={form.smtpUser} onChange={set('smtpUser')} required autoComplete="off" />
            <Field label="Contraseña (se guarda cifrada)" type="password" value={form.password} onChange={set('password')} required autoComplete="new-password" />
            <Field label="Tope diario manual (opcional)" type="number" value={form.dailyLimit} onChange={set('dailyLimit')} />
            <Field label="Servidor IMAP (para leer respuestas)" placeholder="imap.tudominio.com" value={form.imapHost} onChange={set('imapHost')} />
            <Field label="Puerto IMAP" type="number" value={form.imapPort} onChange={set('imapPort')} />
            <label className="flex items-center gap-2 self-end pb-3 text-sm"><input type="checkbox" checked={form.smtpSecure} onChange={set('smtpSecure')} />Conexión segura (SSL/TLS, puerto 465)</label>
            <div className="sm:col-span-2"><Button>Guardar buzón</Button></div>
          </form>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {boxes.map((b) => (
          <Card key={b.id} className="lift">
            <div className="flex items-start gap-4">
              <Ring value={Math.min(1, b.sentToday / b.limitToday)} label={`${b.sentToday}/${b.limitToday}`} size={72} />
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

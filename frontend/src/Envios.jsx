import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { actEnrollment, enrollContacts, fetchContacts, fetchEnrollments, fetchSentEmails, fetchSequences, fetchStatus } from './api.js';
import { Badge, Button, Card, PageHeader, Title } from './components/ui.jsx';

const BOX = 'rounded-xl border border-line bg-paper/70 px-3 py-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30';
const TONE = { activa: 'accent', pausada: 'neutral', completada: 'ok', detenida: 'neutral', bloqueada: 'warn', enviado: 'ok', fallido: 'danger' };
const when = (d) => new Date(d).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' });

export default function Envios() {
  const [status, setStatus] = useState(null);
  const [seqs, setSeqs] = useState([]);
  const [seq, setSeq] = useState('');
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [picked, setPicked] = useState(new Set());
  const [rows, setRows] = useState([]);
  const [emails, setEmails] = useState([]);
  const [filter, setFilter] = useState('');

  const load = useCallback(() => {
    fetchEnrollments(filter).then(setRows).catch(() => {});
    fetchSentEmails().then(setEmails).catch(() => {});
  }, [filter]);
  useEffect(() => { fetchStatus().then(setStatus).catch(() => {}); fetchSequences().then(setSeqs).catch(() => {}); }, []);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  useEffect(() => {
    const t = setTimeout(() => fetchContacts({ q, purchasing: '1', status: 'revisado' }).then((d) => setFound(d.items)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);

  const toggle = (id) => { const s = new Set(picked); if (s.has(id)) s.delete(id); else s.add(id); setPicked(s); };
  async function enroll() {
    try {
      const r = await enrollContacts(Number(seq), [...picked]);
      toast.success(`${r.enrolled} inscritos${r.skipped.length ? `, ${r.skipped.length} omitidos` : ''}`);
      if (r.skipped.length) toast(r.skipped[0].reason);
      setPicked(new Set()); load();
    } catch (e) { toast.error(e.message); }
  }
  const act = (id, action) => actEnrollment(id, action).then(load).catch((e) => toast.error(e.message));

  return (
    <>
      <PageHeader title="Envíos" subtitle="Inscribe contactos en una secuencia y sigue cada correo"
        action={status && <Badge tone={status.sending ? 'ok' : 'warn'}>{status.sending ? 'Envío encendido' : 'Envío apagado'}</Badge>} />
      {status && !status.sending && (
        <Card className="mb-6 !border-warn/40">
          <p className="text-sm">{status.enabled ? `El envío está encendido pero falta configuración: ${status.missing.map((m) => m.label).join(', ')}.` : 'El envío está apagado: puedes inscribir contactos, pero no sale ningún correo hasta que un administrador lo encienda en Configuración.'}</p>
        </Card>
      )}

      <Card className="mb-6">
        <Title icon="contactos" className="mb-4">Inscribir contactos</Title>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <select value={seq} onChange={(e) => setSeq(e.target.value)} className={BOX}><option value="">Secuencia…</option>{seqs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <input placeholder="Buscar contactos de compras…" value={q} onChange={(e) => setQ(e.target.value)} className={`${BOX} w-64`} />
          <Button onClick={enroll} disabled={!seq || !picked.size}>Inscribir {picked.size || ''}</Button>
        </div>
        <div className="max-h-52 overflow-auto rounded-xl border border-line">
          {found.map((c) => (
            <label key={c.id} className="flex items-center gap-3 border-b border-line px-3 py-2 text-sm last:border-0">
              <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
              <span className="font-medium">{c.name || c.email}</span><span className="text-greige">{c.title} · {c.companyName || 'sin empresa'} · {c.language.toUpperCase()}</span>
            </label>
          ))}
          {!found.length && <p className="p-4 text-sm text-greige">Sin contactos de compras con correo revisado.</p>}
        </div>
      </Card>

      <Card className="mb-6 !p-0 overflow-x-auto">
        <div className="flex items-center justify-between p-6 pb-3">
          <Title icon="lista">Inscripciones</Title>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} className={BOX}><option value="">Todas</option>{['activa', 'pausada', 'bloqueada', 'completada', 'detenida'].map((s) => <option key={s} value={s}>{s}</option>)}</select>
        </div>
        <table className="dt">
          <thead><tr><th>Contacto</th><th>Empresa</th><th>Secuencia</th><th>Paso</th><th>Próximo envío</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="font-medium">{r.contactName}</td><td>{r.companyName || '—'}</td><td>{r.sequenceName}</td><td>{r.currentStep}</td>
                <td>{r.status === 'activa' ? when(r.nextSendAt) : '—'}</td>
                <td><Badge tone={TONE[r.status]}>{r.status}</Badge>{r.lastError && <div className="mt-1 text-xs text-greige">{r.lastError}</div>}</td>
                <td className="whitespace-nowrap text-right">
                  {r.status === 'activa' && <Button variant="ghost" onClick={() => act(r.id, 'pausar')}>Pausar</Button>}
                  {(r.status === 'pausada' || r.status === 'bloqueada') && <Button variant="ghost" onClick={() => act(r.id, 'reanudar')}>Reanudar</Button>}{' '}
                  {['activa', 'pausada', 'bloqueada'].includes(r.status) && <Button variant="ghost" onClick={() => act(r.id, 'detener')}>Detener</Button>}
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className="!py-8 text-center text-greige">Sin inscripciones.</td></tr>}
          </tbody>
        </table>
      </Card>

      <Card className="!p-0 overflow-x-auto">
        <Title icon="secuencias" className="p-6 pb-3">Últimos correos</Title>
        <table className="dt">
          <thead><tr><th>Fecha</th><th>Contacto</th><th>Asunto</th><th>Paso</th><th>Buzón</th><th>Resultado</th></tr></thead>
          <tbody>
            {emails.map((m) => (
              <tr key={m.id}><td>{when(m.sentAt)}</td><td>{m.contactName || '—'}<div className="text-xs text-greige">{m.companyName}</div></td><td>{m.subject}</td><td>{m.step}</td><td>{m.mailbox || '—'}</td>
                <td><Badge tone={TONE[m.status]}>{m.status}</Badge>{m.error && <div className="mt-1 text-xs text-danger">{m.error}</div>}</td></tr>
            ))}
            {!emails.length && <tr><td colSpan={6} className="!py-8 text-center text-greige">Aún no ha salido ningún correo.</td></tr>}
          </tbody>
        </table>
      </Card>
    </>
  );
}

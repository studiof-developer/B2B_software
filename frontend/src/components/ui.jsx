import { Icon } from './icons.jsx';

export const PageHeader = ({ title, subtitle, action }) => (
  <div className="anim-rise mb-8 flex flex-wrap items-start justify-between gap-4">
    <div>
      <h1 className="text-[28px] font-semibold tracking-tight">{title}</h1>
      {subtitle && <p className="mt-1.5 text-sm text-greige-ink">{subtitle}</p>}
    </div>
    {action}
  </div>
);

// Título de contenedor: icono en una pastilla suave + texto. Los márgenes vienen de className.
export const Title = ({ icon, children, className = '', size = 'md' }) => (
  <h2 className={`flex items-center gap-2.5 ${size === 'sm' ? 'text-sm' : 'text-[15px]'} font-semibold text-ink ${className}`}>
    {icon && <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent"><Icon name={icon} size={size === 'sm' ? 15 : 16} /></span>}
    {children}
  </h2>
);

export const Card = ({ children, className = '' }) => (
  <div className={`glass-card anim-rise rounded-2xl p-6 ${className}`}>{children}</div>
);

const INPUT = 'rounded-xl border border-line bg-paper/70 px-4 py-2.5 text-[15px] outline-none transition placeholder:text-greige focus:border-accent focus:ring-2 focus:ring-accent/30';

export const Field = ({ label, ...props }) => (
  <label className="flex flex-col gap-1.5">
    <span className="text-[12px] font-medium text-greige-ink">{label}</span>
    <input {...props} className={INPUT} />
  </label>
);

export const SelectField = ({ label, options, ...props }) => (
  <label className="flex flex-col gap-1.5">
    <span className="text-[12px] font-medium text-greige-ink">{label}</span>
    <select {...props} className={INPUT}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </label>
);

export const Button = ({ variant = 'primary', className = '', ...props }) => (
  <button
    {...props}
    className={`rounded-xl px-4 py-2.5 text-sm font-medium transition duration-200 active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-50 ${
      variant === 'primary'
        ? 'bg-accent text-white hover:bg-accent-hover'
        : 'border border-line bg-paper/60 text-ink hover:border-accent/40 hover:bg-accent-soft'
    } ${className}`}
  />
);

const TONES = { ok: 'bg-ok-bg text-ok', warn: 'bg-warn-bg text-warn', danger: 'bg-danger-bg text-danger', accent: 'bg-accent-soft text-accent', neutral: 'bg-line text-greige-ink' };
export const Badge = ({ tone = 'neutral', children }) => (
  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${TONES[tone]}`}>{children}</span>
);

export const Skeleton = ({ className = '' }) => <div className={`skeleton ${className}`} />;

// Anillo de progreso (como los de actividad de Apple).
export function Ring({ value, size = 64, label }) {
  const r = (size - 10) / 2; const c = 2 * Math.PI * r;
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth="7" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--accent)" strokeWidth="7" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value)} style={{ transition: 'stroke-dashoffset 1s cubic-bezier(.22,1,.36,1)' }} />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-sm font-bold">{label}</div>
    </div>
  );
}

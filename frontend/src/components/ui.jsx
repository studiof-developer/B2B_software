export const PageHeader = ({ title, subtitle, action }) => (
  <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
    <div>
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      {subtitle && <p className="mt-1.5 text-sm text-greige-ink">{subtitle}</p>}
    </div>
    {action}
  </div>
);

export const Card = ({ children, className = '' }) => (
  <div className={`rounded-2xl border border-line bg-paper p-6 shadow-sm ${className}`}>{children}</div>
);

const INPUT = 'rounded-xl border border-line bg-paper px-4 py-2.5 text-[15px] outline-none focus:ring-2 focus:ring-accent/70';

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
    className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:opacity-50 ${
      variant === 'primary' ? 'bg-accent text-white hover:bg-accent-hover' : 'border border-line bg-paper hover:bg-page'
    } ${className}`}
  />
);

// Marca "Bagneres B2B": una B geométrica con una flecha de exportación.
export function LogoMark({ size = 36, className = '' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#818cf8" /><stop offset="1" stopColor="#4338ca" /></linearGradient></defs>
      <rect width="64" height="64" rx="16" fill="url(#lg)" />
      <path d="M20 15h14a9 9 0 0 1 5.4 16.2A9.5 9.5 0 0 1 35 49H20z M28 22v6h6a3 3 0 0 0 0-6z M28 35v7h7a3.5 3.5 0 0 0 0-7z" fill="#fff" fillRule="evenodd" />
      <path d="M42 24l8-8m0 0h-6m6 0v6" stroke="#c7d2fe" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

export function Logo({ size = 36 }) {
  return (
    <div className="flex items-center gap-3">
      <LogoMark size={size} />
      <div className="leading-none">
        <div className="text-[17px] font-extrabold tracking-tight">Bagneres</div>
        <div className="mt-1 text-[10px] font-bold tracking-[0.28em] text-accent">B2B</div>
      </div>
    </div>
  );
}

import { useId } from 'react';

// Marca "Bagneres B2B": una B de trazo geométrico con flecha de exportación, sobre un squircle con brillo tipo cristal.
// Los ids del degradado son únicos por instancia: con ids repetidos el navegador resolvía el relleno contra un SVG oculto y el logo desaparecía en modo claro.
export function LogoMark({ size = 36, className = '' }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden="true" style={{ filter: 'drop-shadow(0 6px 14px rgba(79,70,229,.45))' }}>
      <defs>
        <linearGradient id={`${id}b`} x1="8" y1="0" x2="56" y2="64" gradientUnits="userSpaceOnUse"><stop stopColor="#8b8cf8" /><stop offset=".55" stopColor="#5b4fe0" /><stop offset="1" stopColor="#3b2fb8" /></linearGradient>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="40" gradientUnits="userSpaceOnUse"><stop stopColor="#fff" stopOpacity=".55" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
      </defs>
      <rect width="64" height="64" rx="18" fill={`url(#${id}b)`} />
      <path d="M2 24C2 10 10 2 24 2h16c14 0 22 8 22 22C50 18 40 14 32 14H20C10 14 4 18 2 24Z" fill={`url(#${id}g)`} />
      <rect x=".5" y=".5" width="63" height="63" rx="17.5" fill="none" stroke="#fff" strokeOpacity=".25" />
      <path d="M20 16h13.5a8.5 8.5 0 0 1 5 15.4A9.5 9.5 0 0 1 34.5 49H20zM28 23.5v5.5h5.5a2.75 2.75 0 0 0 0-5.5zM28 36v6.5h6.5a3.25 3.25 0 0 0 0-6.5z" fill="#fff" fillRule="evenodd" />
      <path d="M43 22.5 51 14.5m0 0h-6.2m6.2 0v6.2" stroke="#e0e7ff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </svg>
  );
}

export function Logo({ size = 36 }) {
  return (
    <div className="flex items-center gap-3">
      <LogoMark size={size} />
      <div className="leading-none">
        <div className="text-[18px] font-extrabold tracking-tight">Bagneres</div>
        <div className="mt-1.5 inline-flex rounded-md bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold tracking-[0.3em] text-accent">B2B</div>
      </div>
    </div>
  );
}

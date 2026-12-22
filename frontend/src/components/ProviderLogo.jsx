import { useId } from 'react';

// Marcas simplificadas dibujadas aquí (no son los archivos oficiales de cada empresa): reconocibles, ligeras y sin pedir nada a internet.
// Para usar el arte oficial, reemplaza el contenido de cada caso por el SVG que entregue la marca.
export default function ProviderLogo({ name, size = 40 }) {
  const id = useId();
  const box = { width: size, height: size };
  const tile = (children, bg = 'var(--paper)') => (
    <span className="inline-grid shrink-0 place-items-center rounded-2xl border border-line shadow-sm" style={{ ...box, background: bg }}>
      <svg viewBox="0 0 32 32" width={size * 0.62} height={size * 0.62} aria-hidden="true">{children}</svg>
    </span>
  );
  switch (name) {
    case 'gmail':
      return tile(<>
        <path d="M4 9.5 16 18l12-8.5V24a2 2 0 0 1-2 2h-3V14.2L16 19.5 9 14.2V26H6a2 2 0 0 1-2-2z" fill="#EA4335" />
        <path d="M4 9.5C4 7.2 6.6 5.9 8.4 7.3L16 13l7.6-5.7C25.4 5.9 28 7.2 28 9.5L16 18z" fill="#EA4335" />
        <path d="M23 14.2V26h3a2 2 0 0 0 2-2V9.5z" fill="#4285F4" /><path d="M9 14.2V26H6a2 2 0 0 1-2-2V9.5z" fill="#34A853" /><path d="M23 8.5V14l5-4.5c0-1.6-1.5-2.600-2.900-2.200z" fill="#FBBC04" />
      </>);
    case 'm365':
      return tile(<><rect x="4" y="4" width="11.5" height="11.5" fill="#F25022" /><rect x="16.500" y="4" width="11.500" height="11.500" fill="#7FBA00" /><rect x="4" y="16.500" width="11.500" height="11.500" fill="#00A4EF" /><rect x="16.500" y="16.500" width="11.500" height="11.500" fill="#FFB900" /></>);
    case 'outlook':
      return tile(<>
        <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#28A8EA" /><stop offset="1" stopColor="#0364B8" /></linearGradient></defs>
        <rect x="11" y="6" width="17" height="20" rx="2.500" fill="#50D9FF" opacity=".85" /><rect x="3" y="8" width="16" height="16" rx="3" fill={`url(#${id})`} />
        <ellipse cx="11" cy="16" rx="3.800" ry="4.500" fill="none" stroke="#fff" strokeWidth="2.200" />
      </>);
    case 'zoho':
      return tile(<><rect x="3" y="7" width="26" height="18" rx="4" fill="#E42527" /><path d="m5 10 11 8 11-8" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></>);
    case 'yahoo':
      return tile(<><rect x="2" y="2" width="28" height="28" rx="8" fill="#6001D2" /><path d="M9 9h4l3 6 3-6h4l-5.500 10v5h-3.500v-5z" fill="#fff" /></>);
    case 'claude':
      return tile(<g transform="translate(16 16)" stroke="#D97757" strokeWidth="3.600" strokeLinecap="round">{[0, 30, 60, 90, 120, 150].map((a) => <line key={a} x1="0" y1="-11" x2="0" y2="11" transform={`rotate(${a})`} />)}</g>);
    case 'ia':
      return tile(<g fill="none" stroke="var(--accent)" strokeWidth="2.200" strokeLinecap="round"><path d="M16 5v5M16 22v5M5 16h5M22 16h5" /><circle cx="16" cy="16" r="4.500" /></g>);
    default: // servidor SMTP/IMAP genérico
      return tile(<g fill="none" stroke="var(--accent)" strokeWidth="2.200" strokeLinecap="round" strokeLinejoin="round"><rect x="4.500" y="6" width="23" height="8" rx="2.500" /><rect x="4.500" y="18" width="23" height="8" rx="2.500" /><path d="M9 10h.01M9 22h.01" /></g>);
  }
}

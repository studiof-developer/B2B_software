import { useEffect, useState } from 'react';

// Claro u oscuro; sin elección guardada sigue al sistema. index.html ya aplicó la clase antes de pintar.
export function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => { document.documentElement.classList.toggle('dark', dark); }, [dark]);
  const toggle = () => setDark((d) => { try { localStorage.setItem('theme', d ? 'light' : 'dark'); } catch { /* modo privado */ } return !d; });
  return [dark, toggle];
}

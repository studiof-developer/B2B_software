// Antes de pintar: evita el destello blanco al abrir en modo oscuro. Va en archivo aparte para que la CSP no permita scripts en línea.
try { var t = localStorage.getItem('theme'); if (t === 'dark' || (!t && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.classList.add('dark'); } catch (e) {}

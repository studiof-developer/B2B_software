import pg from 'pg';

// pg.Pool lee PGHOST/PGPORT/PGDATABASE/PGUSER/PGPASSWORD del entorno.
// connectionTimeoutMillis convierte "espera infinita" en un error claro si el pool se satura.
export const pool = new pg.Pool({ max: 20, connectionTimeoutMillis: 10000 });

// Un cliente inactivo que muere emite 'error' en el pool; sin escucha tumbaría el proceso.
pool.on('error', (err) => console.error('error en cliente inactivo del pool', err.message));

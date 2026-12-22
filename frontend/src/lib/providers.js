// Proveedores de correo con sus servidores. Solo datos: sin red ni React (se prueba aparte).
// POP3 no se ofrece: no permite seguir hilos ni leer varias carpetas de forma fiable; para leer respuestas hace falta IMAP.
export const PROVIDERS = [
  { key: 'gmail', name: 'Gmail', hint: 'Google Workspace o cuenta @gmail.com', smtpHost: 'smtp.gmail.com', smtpPort: 465, smtpSecure: true, imapHost: 'imap.gmail.com', imapPort: 993,
    note: 'Gmail pide una contraseña de aplicación (verificación en dos pasos activada), no la contraseña normal.' },
  { key: 'm365', name: 'Microsoft 365', hint: 'Correo de empresa en Microsoft', smtpHost: 'smtp.office365.com', smtpPort: 587, smtpSecure: false, imapHost: 'outlook.office365.com', imapPort: 993,
    note: 'Microsoft puede tener desactivado el envío SMTP con contraseña: si la prueba falla, el administrador del tenant debe habilitar "SMTP AUTH" para este buzón.' },
  { key: 'outlook', name: 'Outlook.com', hint: 'Hotmail, Live y Outlook personal', smtpHost: 'smtp-mail.outlook.com', smtpPort: 587, smtpSecure: false, imapHost: 'outlook.office365.com', imapPort: 993,
    note: 'Las cuentas personales de Microsoft suelen exigir contraseña de aplicación.' },
  { key: 'zoho', name: 'Zoho Mail', hint: 'Zoho Mail (centro de datos .com)', smtpHost: 'smtp.zoho.com', smtpPort: 465, smtpSecure: true, imapHost: 'imap.zoho.com', imapPort: 993,
    note: 'Si tu cuenta es de otra región (.eu, .in…), usa "Otro proveedor" con sus servidores.' },
  { key: 'yahoo', name: 'Yahoo Mail', hint: 'Cuentas @yahoo', smtpHost: 'smtp.mail.yahoo.com', smtpPort: 465, smtpSecure: true, imapHost: 'imap.mail.yahoo.com', imapPort: 993,
    note: 'Yahoo exige una contraseña de aplicación.' },
  { key: 'custom', name: 'Otro proveedor', hint: 'Cualquier servidor SMTP + IMAP (cPanel, Hostinger, propio…)', smtpHost: '', smtpPort: 465, smtpSecure: true, imapHost: '', imapPort: 993, note: null },
];

// A qué proveedor pertenece un buzón ya guardado (para mostrar su logo).
export const providerOf = (smtpHost) => PROVIDERS.find((p) => p.smtpHost && p.smtpHost === String(smtpHost ?? '').toLowerCase())?.key ?? 'custom';
export const providerByKey = (key) => PROVIDERS.find((p) => p.key === key) ?? PROVIDERS.at(-1);

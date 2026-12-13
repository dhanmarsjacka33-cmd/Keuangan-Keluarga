const APP_CONFIG = Object.freeze({
  name: 'Keuangan Keluarga',
  timezone: 'Asia/Jakarta',
  databaseProperty: 'DATABASE_SPREADSHEET_ID',
  adminEmailProperty: 'ADMIN_EMAIL',
  allowedEmailsProperty: 'ALLOWED_EMAILS'
});

function getDatabase_() {
  const id = PropertiesService.getScriptProperties().getProperty(APP_CONFIG.databaseProperty);
  if (!id) throw new Error('Database belum dibuat. Jalankan initializeDatabase().');
  return SpreadsheetApp.openById(id);
}

function getCurrentUser_() {
  const email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  if (!email) throw new Error('Email akun Google tidak terbaca. Periksa deployment web app.');
  const p = PropertiesService.getScriptProperties();
  const allowed = String(p.getProperty(APP_CONFIG.allowedEmailsProperty) || '')
    .split(',').map(v => v.trim().toLowerCase()).filter(Boolean);
  if (!allowed.includes(email)) throw new Error('Akun Google ini belum diizinkan.');
  return {
    email,
    isAdmin: email === String(p.getProperty(APP_CONFIG.adminEmailProperty) || '').trim().toLowerCase()
  };
}

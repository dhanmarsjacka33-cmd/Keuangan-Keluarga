const KK_APP_CONFIG = Object.freeze({
  name: 'Keuangan Keluarga',
  timezone: 'Asia/Jakarta',
  databaseProperty: 'DATABASE_SPREADSHEET_ID',
  adminEmailProperty: 'ADMIN_EMAIL',
  allowedEmailsProperty: 'ALLOWED_EMAILS',
  // Origin only: the project path (/Keuangan-Keluarga/) is not part of an origin.
  frontendOrigins: ['https://dhanmarsjacka33-cmd.github.io'],
  frontendUrl: 'https://dhanmarsjacka33-cmd.github.io/Keuangan-Keluarga/'
});

function getDatabase_() {
  const id = PropertiesService.getScriptProperties().getProperty(KK_APP_CONFIG.databaseProperty);
  if (!id) throw new Error('Database belum dibuat. Jalankan initializeDatabase().');
  return SpreadsheetApp.openById(id);
}

function getCurrentUser_() {
  const email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  if (!email) throw new Error('Email akun Google tidak terbaca. Pastikan pengguna sudah login dan deployment GAS benar.');
  const p = PropertiesService.getScriptProperties();
  const allowed = String(p.getProperty(KK_APP_CONFIG.allowedEmailsProperty) || '')
    .split(',').map(v => v.trim().toLowerCase()).filter(Boolean);
  if (!allowed.includes(email)) throw new Error('Akun Google ini belum diizinkan.');
  return {
    email,
    isAdmin: email === String(p.getProperty(KK_APP_CONFIG.adminEmailProperty) || '').trim().toLowerCase()
  };
}

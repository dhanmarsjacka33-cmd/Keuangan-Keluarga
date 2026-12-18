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

// Set only inside rpc() after a valid email-code session has been verified.
// Apps Script creates a separate execution context for each server request.
var KK_REQUEST_USER = null;

function getCurrentUser_() {
  if (!KK_REQUEST_USER || !KK_REQUEST_USER.email) {
    throw new Error('SESSION_INVALID: Sesi aplikasi belum terverifikasi. Silakan masuk kembali.');
  }
  return {
    email: String(KK_REQUEST_USER.email),
    displayName: String(KK_REQUEST_USER.displayName || KK_REQUEST_USER.email),
    isAdmin: Boolean(KK_REQUEST_USER.isAdmin)
  };
}

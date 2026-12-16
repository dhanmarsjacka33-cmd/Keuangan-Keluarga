/**
 * GAS no longer serves the user interface.
 * It serves a small HTML bridge used by the GitHub Pages frontend.
 */
/**
 * Google Apps Script is the top-level app shell. It embeds the GitHub Pages
 * frontend and relays its allowlisted RPC requests through google.script.run.
 * This avoids embedding an Apps Script Web App inside a cross-origin iframe.
 */
function doGet(e) {
  const template = HtmlService.createTemplateFromFile('Bridge');
  template.frontendOrigins = APP_CONFIG.frontendOrigins;
  template.frontendUrl = APP_CONFIG.frontendUrl;
  template.appUrl = ScriptApp.getService().getUrl();
  template.isSetupPage = Boolean(e && e.parameter && e.parameter.setup === '1');

  // The GAS host owns this nonce and passes it to the GitHub Pages child frame.
  template.bridgeNonce = Utilities.getUuid().replace(/-/g, '').toLowerCase();

  return template.evaluate()
    .setTitle(APP_CONFIG.name)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * The only RPC entry point exposed to the bridge.
 * Keep this allowlist explicit; never call an arbitrary function name sent by the browser.
 * Each routed service performs its own server-side identity and input validation.
 */
/**
 * Safe, self-only connection diagnostics for first-time family members.
 * This exposes only the current visitor's own email and access flags.
 */
function getLoginDiagnostics() {
  const email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  const properties = PropertiesService.getScriptProperties();
  const allowedEmails = String(properties.getProperty(APP_CONFIG.allowedEmailsProperty) || '')
    .split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
  const result = {
    email: email,
    emailReadable: Boolean(email),
    allowed: false,
    profileFound: false,
    databaseReadable: false,
    ready: false,
    message: ''
  };

  if (!email) {
    result.message = 'Google belum memberikan identitas akun. Pastikan istri login ke akun Google miliknya, lalu buka halaman Hubungkan akun Google secara langsung dan tekan tombol periksa akses.';
    return result;
  }

  result.allowed = allowedEmails.includes(email);
  if (!result.allowed) {
    result.message = 'Akun Google yang sedang digunakan belum masuk daftar anggota aplikasi. Admin keluarga perlu mendaftarkan akun ini.';
    return result;
  }

  try {
    const profile = getTableObjects_('USERS').find(row =>
      String(row.email || '').trim().toLowerCase() === email
    );
    result.databaseReadable = true;
    result.profileFound = Boolean(profile && isActiveRow_(profile));
    if (!result.profileFound) {
      result.message = 'Akun sudah diizinkan, tetapi profilnya belum aktif/terdaftar pada tabel USERS. Admin keluarga perlu memeriksa pendaftaran anggota.';
      return result;
    }
  } catch (error) {
    result.message = 'Akun sudah dikenali, tetapi belum dapat membaca database. Pastikan spreadsheet Keuangan Keluarga dibagikan sebagai Editor kepada akun ini. Detail: ' +
      String(error && error.message || error);
    return result;
  }

  result.ready = true;
  result.message = 'Akun Google dikenali, sudah terdaftar, dan dapat membaca database. Sedang memeriksa koneksi aplikasi...';
  return result;
}

function rpc(method, payload) {
  switch (String(method || '')) {
    case 'getLoginDiagnostics':
      return getLoginDiagnostics();
    case 'getBootstrapData':
      return getBootstrapData();
    case 'createTransaction':
      return createTransaction(payload || {});
    case 'createSavingGoal':
      return createSavingGoal(payload || {});
    case 'getTransactionHistory':
      return getTransactionHistory(payload || {});
    case 'cancelTransaction':
      return cancelTransaction(payload || {});
    case 'correctTransaction':
      return correctTransaction(payload || {});
    case 'getHabitData':
      return getHabitData(payload || {});
    case 'saveHabitOrder':
      return saveHabitOrder(payload || {});
    case 'saveHabit':
      return saveHabit(payload || {});
    case 'setHabitCompletion':
      return setHabitCompletion(payload || {});
    case 'archiveHabit':
      return archiveHabit(payload || {});
    default:
      throw new Error('Aksi backend tidak tersedia.');
  }
}

function getAuthenticatedProfile() {
  const user = getCurrentUser_();
  const profile = getTableObjects_('USERS').find(r => String(r.email).toLowerCase() === user.email);
  return {
    email: user.email,
    displayName: profile ? profile.display_name : user.email,
    isAdmin: user.isAdmin
  };
}

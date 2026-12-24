/**
 * Keuangan Keluarga authentication.
 * The public PWA stays on GitHub Pages. GAS runs as the deployer and
 * accepts anonymous transport requests only through this session-checked RPC.
 */

function doGet(e) {
  const params = (e && e.parameter) || {};

  if (params.bridge === '1') {
    const nonce = String(params.nonce || '');
    if (!/^[a-f0-9]{32}$/i.test(nonce)) {
      return HtmlService.createHtmlOutput('Koneksi aplikasi tidak valid. Muat ulang aplikasi dari halaman resminya.');
    }

    const bridge = HtmlService.createTemplateFromFile('RpcBridge');
    bridge.frontendOrigins = KK_APP_CONFIG.frontendOrigins;
    bridge.bridgeNonce = nonce;

    return bridge.evaluate()
      .setTitle(KK_APP_CONFIG.name + ' - Koneksi')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }

  const target = JSON.stringify(KK_APP_CONFIG.frontendUrl);
  const html = '<!doctype html><html lang="id"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + KK_APP_CONFIG.name + '</title></head><body>' +
    '<p>Membuka Keuangan Keluarga...</p>' +
    '<p><a href="' + KK_APP_CONFIG.frontendUrl + '">Buka aplikasi</a></p>' +
    '<script>window.location.replace(' + target + ');</script>' +
    '</body></html>';
  return HtmlService.createHtmlOutput(html).setTitle(KK_APP_CONFIG.name);
}

/**
 * Cross-origin JSON API used by the GitHub Pages PWA.
 * The request uses text/plain so browsers can send a simple CORS POST
 * without an OPTIONS preflight. Authentication remains inside rpc().
  */
function doPost(e) {
  try {
    const raw = String(e && e.postData && e.postData.contents || '');
    if (!raw) throw new Error('Permintaan kosong.');
    if (raw.length > 262144) throw new Error('Permintaan terlalu besar.');

    const request = JSON.parse(raw);
    const method = String(request.method || '');
    if (!method || method.length > 80) throw new Error('Metode permintaan tidak valid.');

    const payload = request.payload && typeof request.payload === 'object'
      ? request.payload : {};
    const result = rpc(method, payload);
    return ContentService.createTextOutput(JSON.stringify({
      ok: true,
      result: result
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({
      ok: false,
      error: String(error && error.message ? error.message : error)
    })).setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * Run once from the Apps Script editor as the administrator:
 * Set Script Property KK_INITIAL_PASSWORD in Apps Script Project Settings,
 * then run initializeFamilyPasswords() once as the administrator.
 * Only salted password hashes are stored; the property can be deleted afterward.
 */
function initializeFamilyPasswords() {
  requireAdminEditorAccess_();
  const password = String(PropertiesService.getScriptProperties().getProperty('KK_INITIAL_PASSWORD') || '');
  if (password.length < 6 || password.length > 128) {
    throw new Error('Atur Script Property KK_INITIAL_PASSWORD (6-128 karakter) sebelum menjalankan inisialisasi.');
  }
  const sheet = getTableSheet_('USERS');
  const width = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, width).getValues()[0].map(String);
  const emailCol = headers.indexOf('email') + 1;
  const activeCol = headers.indexOf('is_active') + 1;
  const saltCol = headers.indexOf('password_salt') + 1;
  const hashCol = headers.indexOf('password_hash') + 1;
  const changeCol = headers.indexOf('must_change_password') + 1;
  if (![emailCol, activeCol, saltCol, hashCol, changeCol].every(Boolean)) {
    throw new Error('Kolom password belum tersedia. Simpan Database.gs terbaru lalu coba lagi.');
  }
  let initialized = 0;
  let alreadyConfigured = 0;
  if (sheet.getLastRow() > 1) {
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getValues();
    rows.forEach((row, index) => {
      if (!row[emailCol - 1] || !isActiveRow_({is_active: row[activeCol - 1]})) return;
      if (String(row[hashCol - 1] || '')) {
        alreadyConfigured++;
        return;
      }
      const salt = Utilities.getUuid().replace(/-/g, '');
      sheet.getRange(index + 2, saltCol).setValue(salt);
      sheet.getRange(index + 2, hashCol).setValue(hashAuthValue_(salt, password));
      sheet.getRange(index + 2, changeCol).setValue(true);
      initialized++;
    });
  }
  return {
    ok: true,
    initialized: initialized,
    alreadyConfigured: alreadyConfigured,
    message: initialized + ' akun disiapkan. Setiap pengguna wajib mengganti kata sandi awal saat masuk pertama kali.'
  };
}

/** Public login endpoint; all other RPC calls require an app session token. */
function rpc(method, payload) {
  const action = String(method || '');
  const input = payload && typeof payload === 'object' ? payload : {};
  if (action === 'loginWithPassword') return loginWithPassword_(input);

  const user = authenticateAppSession_(input.authToken);
  if (user.mustChangePassword && action !== 'changePassword' && action !== 'logout') {
    throw new Error('PASSWORD_CHANGE_REQUIRED: Ganti kata sandi awal sebelum menggunakan aplikasi.');
  }
  if (action === 'logout') {
    revokeAppSession_(input.authToken);
    return { ok: true, message: 'Sesi berhasil diakhiri.' };
  }
  if (action === 'changePassword') return changeAppPassword_(user, input.newPassword);

  const safePayload = Object.assign({}, input);
  delete safePayload.authToken;
  KK_REQUEST_USER = user;
  try {
    switch (action) {
      case 'getBootstrapData': return getBootstrapData();
      case 'getReceivableBootstrapData': return getReceivableBootstrapData();
      case 'createReceivableSale': return createReceivableSale(safePayload);
      case 'createCustomer': return createCustomer(safePayload);
      case 'recordReceivablePayment': return recordReceivablePayment(safePayload);
      case 'createTransaction': return createTransaction(safePayload);
      case 'createCashSale': return createCashSale(safePayload);
      case 'createSavingGoal': return createSavingGoal(safePayload);
      case 'getTransactionHistory': return getTransactionHistory(safePayload);
      case 'cancelTransaction': return cancelTransaction(safePayload);
      case 'correctTransaction': return correctTransaction(safePayload);
      case 'getHabitData': return getHabitData(safePayload);
      case 'saveHabitOrder': return saveHabitOrder(safePayload);
      case 'saveHabit': return saveHabit(safePayload);
      case 'setHabitCompletion': return setHabitCompletion(safePayload);
      case 'archiveHabit': return archiveHabit(safePayload);
      default: throw new Error('Aksi backend tidak tersedia.');
    }
  } finally {
    KK_REQUEST_USER = null;
  }
}

/** Checks credentials and creates a 30-day app session. */
function loginWithPassword_(payload) {
  const email = normalizeAuthEmail_(payload.email);
  const password = String(payload.password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length > 128) {
    throw new Error('Email atau kata sandi tidak valid.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const member = getTableObjects_('USERS').find(row =>
      String(row.email || '').trim().toLowerCase() === email && isActiveRow_(row)
    );
    if (!member || !member.password_salt || !member.password_hash) {
      throw new Error('Email atau kata sandi salah, atau akun belum diaktifkan admin.');
    }
    const actualHash = hashAuthValue_(String(member.password_salt), password);
    if (!constantTimeAuthEquals_(String(member.password_hash), actualHash)) {
      throw new Error('Email atau kata sandi salah.');
    }
    const now = new Date();
    const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    appendObject_('AUTH_SESSIONS', {
      session_id: Utilities.getUuid(), email: email,
      token_hash: hashAuthValue_('session', token),
      created_at: now, expires_at: expiresAt, revoked_at: ''
    });
    const adminEmail = String(PropertiesService.getScriptProperties()
      .getProperty(KK_APP_CONFIG.adminEmailProperty) || '').trim().toLowerCase();
    return {
      ok: true, token: token, expiresAt: expiresAt.toISOString(),
      mustChangePassword: member.must_change_password === true ||
        String(member.must_change_password).toLowerCase() === 'true',
      profile: {
        email: email, displayName: String(member.display_name || email),
        isAdmin: email === adminEmail
      }
    };
  } finally {
    lock.releaseLock();
  }
}

/** Requires a new password after first sign-in. */
function changeAppPassword_(user, newPasswordValue) {
  const newPassword = String(newPasswordValue || '');
  if (newPassword.length < 8 || newPassword.length > 128) {
    throw new Error('Kata sandi baru minimal 8 karakter.');
  }
  const sheet = getTableSheet_('USERS');
  const width = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, width).getValues()[0].map(String);
  const emailCol = headers.indexOf('email') + 1;
  const saltCol = headers.indexOf('password_salt') + 1;
  const hashCol = headers.indexOf('password_hash') + 1;
  const changeCol = headers.indexOf('must_change_password') + 1;
  if (![emailCol, saltCol, hashCol, changeCol].every(Boolean)) throw new Error('Kolom kata sandi tidak ditemukan.');
  const rows = sheet.getLastRow() > 1
    ? sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getValues() : [];
  const index = rows.findIndex(row => String(row[emailCol - 1] || '').trim().toLowerCase() === user.email);
  if (index < 0) throw new Error('Profil pengguna tidak ditemukan.');
  const salt = Utilities.getUuid().replace(/-/g, '');
  sheet.getRange(index + 2, saltCol).setValue(salt);
  sheet.getRange(index + 2, hashCol).setValue(hashAuthValue_(salt, newPassword));
  sheet.getRange(index + 2, changeCol).setValue(false);
  return {ok: true, message: 'Kata sandi berhasil diperbarui.'};
}

function authenticateAppSession_(tokenValue) {
  const token = String(tokenValue || '');
  if (!/^[a-f0-9]{64}$/i.test(token)) {
    throw new Error('SESSION_INVALID: Sesi aplikasi tidak ditemukan. Silakan masuk kembali.');
  }
  const tokenHash = hashAuthValue_('session', token);
  const session = getTableObjects_('AUTH_SESSIONS').find(row =>
    constantTimeAuthEquals_(String(row.token_hash || ''), tokenHash) &&
    !row.revoked_at &&
    row.expires_at instanceof Date &&
    row.expires_at.getTime() > Date.now()
  );
  if (!session) throw new Error('SESSION_INVALID: Sesi aplikasi sudah berakhir. Silakan masuk kembali.');

  const email = String(session.email || '').trim().toLowerCase();
  const member = getTableObjects_('USERS').find(row =>
    String(row.email || '').trim().toLowerCase() === email && isActiveRow_(row)
  );
  if (!member) throw new Error('SESSION_INVALID: Akun sudah tidak aktif. Hubungi admin keluarga.');

  const adminEmail = String(PropertiesService.getScriptProperties()
    .getProperty(KK_APP_CONFIG.adminEmailProperty) || '').trim().toLowerCase();
  return {
    email: email,
    displayName: String(member.display_name || email),
    isAdmin: email === adminEmail,
    mustChangePassword: member.must_change_password === true ||
      String(member.must_change_password).toLowerCase() === 'true'
  };
}

function revokeAppSession_(tokenValue) {
  const tokenHash = hashAuthValue_('session', String(tokenValue || ''));
  const session = getTableObjects_('AUTH_SESSIONS').find(row =>
    constantTimeAuthEquals_(String(row.token_hash || ''), tokenHash) && !row.revoked_at
  );
  if (session) updateAuthRowById_('AUTH_SESSIONS', 'session_id', session.session_id, 'revoked_at', new Date());
}

function updateAuthRowById_(tableName, idColumnName, idValue, targetColumnName, value) {
  const sheet = getTableSheet_(tableName);
  const width = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, width).getValues()[0].map(v => String(v || ''));
  const idColumn = headers.indexOf(idColumnName) + 1;
  const targetColumn = headers.indexOf(targetColumnName) + 1;
  if (!idColumn || !targetColumn || sheet.getLastRow() < 2) throw new Error('Kolom autentikasi tidak ditemukan.');

  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getValues();
  for (let i = values.length - 1; i >= 0; i--) {
    if (String(values[i][idColumn - 1]) === String(idValue)) {
      sheet.getRange(i + 2, targetColumn).setValue(value);
      return true;
    }
  }
  return false;
}

function hashAuthValue_(salt, value) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(salt) + ':' + String(value),
    Utilities.Charset.UTF_8
  );
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/g, '');
}

function constantTimeAuthEquals_(left, right) {
  const a = String(left || '');
  const b = String(right || '');
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function normalizeAuthEmail_(value) {
  return String(value || '').trim().toLowerCase();
}

/** This function is callable from the editor only, not from anonymous app visitors. */
function requireAdminEditorAccess_() {
  const activeEmail = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  const effectiveEmail = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
  const adminEmail = String(PropertiesService.getScriptProperties()
    .getProperty(KK_APP_CONFIG.adminEmailProperty) || '').trim().toLowerCase();

  if (!activeEmail || !effectiveEmail || activeEmail !== effectiveEmail ||
      (adminEmail && activeEmail !== adminEmail)) {
    throw new Error('Fungsi ini hanya dapat dijalankan oleh admin dari editor Apps Script.');
  }
  return activeEmail;
}

function getAuthenticatedProfile() {
  const user = getCurrentUser_();
  return {
    email: user.email,
    displayName: user.displayName || user.email,
    isAdmin: user.isAdmin
  };
}

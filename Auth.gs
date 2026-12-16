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
 * One-time owner authorization. Run this function manually from the Apps Script
 * editor as the admin after adding the MailApp scope to appsscript.json.
 */
function authorizeEmailLogin() {
  requireAdminEditorAccess_();
  const remaining = MailApp.getRemainingDailyQuota();
  return {
    ok: true,
    message: 'Layanan kode email sudah diotorisasi. Sisa kuota email hari ini: ' + remaining
  };
}

/**
 * Only these two unauthenticated methods are available:
 * requestLoginCode and verifyLoginCode.
 * Every other route requires a valid, unexpired app session token.
 */
function rpc(method, payload) {
  const action = String(method || '');
  const input = payload && typeof payload === 'object' ? payload : {};

  if (action === 'requestLoginCode') return requestEmailLoginCode_(input);
  if (action === 'verifyLoginCode') return verifyEmailLoginCode_(input);

  const user = authenticateAppSession_(input.authToken);

  if (action === 'logout') {
    revokeAppSession_(input.authToken);
    return { ok: true, message: 'Sesi berhasil diakhiri.' };
  }

  const safePayload = Object.assign({}, input);
  delete safePayload.authToken;

  KK_REQUEST_USER = user;
  try {
    switch (action) {
      case 'getBootstrapData':
        return getBootstrapData();
      case 'createTransaction':
        return createTransaction(safePayload);
      case 'createSavingGoal':
        return createSavingGoal(safePayload);
      case 'getTransactionHistory':
        return getTransactionHistory(safePayload);
      case 'cancelTransaction':
        return cancelTransaction(safePayload);
      case 'correctTransaction':
        return correctTransaction(safePayload);
      case 'getHabitData':
        return getHabitData(safePayload);
      case 'saveHabitOrder':
        return saveHabitOrder(safePayload);
      case 'saveHabit':
        return saveHabit(safePayload);
      case 'setHabitCompletion':
        return setHabitCompletion(safePayload);
      case 'archiveHabit':
        return archiveHabit(safePayload);
      default:
        throw new Error('Aksi backend tidak tersedia.');
    }
  } finally {
    KK_REQUEST_USER = null;
  }
}

/**
 * Sends a short-lived verification code only to an active family member email.
 * Unknown addresses receive the same generic response to avoid user enumeration.
 */
function requestEmailLoginCode_(payload) {
  const email = normalizeAuthEmail_(payload.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Masukkan alamat email yang valid.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const member = getTableObjects_('USERS').find(row =>
      String(row.email || '').trim().toLowerCase() === email &&
      isActiveRow_(row)
    );

    if (!member) {
      return {
        ok: true,
        message: 'Jika email tersebut terdaftar, kode masuk akan dikirim. Periksa Kotak Masuk dan Spam.'
      };
    }

    const now = new Date();
    const existing = getTableObjects_('AUTH_CODES').filter(row =>
      String(row.email || '').toLowerCase() === email &&
      row.created_at instanceof Date &&
      now.getTime() - row.created_at.getTime() < 60 * 60 * 1000
    );
    const sentRecently = existing.some(row =>
      now.getTime() - row.created_at.getTime() < 60 * 1000
    );
    if (sentRecently || existing.length >= 5) {
      return {
        ok: true,
        message: 'Permintaan kode terlalu sering. Periksa email atau tunggu beberapa menit sebelum meminta kode baru.'
      };
    }

    const sheet = getTableSheet_('AUTH_CODES');
    const header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
    const emailColumn = header.indexOf('email') + 1;
    const consumedColumn = header.indexOf('consumed_at') + 1;
    const rows = sheet.getLastRow() > 1
      ? sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues()
      : [];

    // A newly requested code invalidates all older unused codes for the same email.
    rows.forEach((row, index) => {
      if (String(row[emailColumn - 1] || '').toLowerCase() === email && !row[consumedColumn - 1]) {
        sheet.getRange(index + 2, consumedColumn).setValue(now);
      }
    });

    const raw = Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    const code = String(parseInt(raw, 16) % 1000000).padStart(6, '0');
    const salt = Utilities.getUuid().replace(/-/g, '');
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000);
    appendObject_('AUTH_CODES', {
      challenge_id: Utilities.getUuid(),
      email: email,
      code_hash: hashAuthValue_(salt, code),
      salt: salt,
      created_at: now,
      expires_at: expiresAt,
      attempts: 0,
      consumed_at: ''
    });

    try {
      MailApp.sendEmail({
        to: email,
        subject: 'Kode masuk Keuangan Keluarga',
        body: 'Kode masuk Keuangan Keluarga Anda adalah: ' + code +
          '\n\nKode berlaku selama 10 menit dan hanya dapat digunakan sekali.' +
          '\nJangan berikan kode ini kepada siapa pun. Jika Anda tidak meminta kode, abaikan email ini.',
        htmlBody: '<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#173a32">' +
          '<h2>Keuangan Keluarga</h2><p>Gunakan kode berikut untuk masuk:</p>' +
          '<div style="font-size:30px;font-weight:700;letter-spacing:8px;padding:16px;background:#edf5ef;border-radius:12px;text-align:center">' +
          code + '</div><p>Kode berlaku selama <b>10 menit</b> dan hanya dapat digunakan sekali.</p>' +
          '<p>Jangan berikan kode ini kepada siapa pun. Abaikan email ini jika Anda tidak meminta kode.</p></div>',
        name: 'Keuangan Keluarga'
      });
    } catch (error) {
      const latest = getTableObjects_('AUTH_CODES').filter(row =>
        String(row.email || '').toLowerCase() === email
      ).sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];
      if (latest) updateAuthRowById_('AUTH_CODES', 'challenge_id', latest.challenge_id, 'consumed_at', now);
      throw new Error('Email kode masuk belum dapat dikirim. Pastikan admin sudah mengotorisasi layanan email. Detail: ' +
        String(error && error.message || error));
    }

    return {
      ok: true,
      message: 'Kode verifikasi sudah dikirim ke email yang terdaftar. Periksa Kotak Masuk dan Spam. Kode berlaku 10 menit.'
    };
  } finally {
    lock.releaseLock();
  }
}

/** Verifies a one-time email code and creates a 30-day app session. */
function verifyEmailLoginCode_(payload) {
  const email = normalizeAuthEmail_(payload.email);
  const code = String(payload.code || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(code)) {
    throw new Error('Email atau kode verifikasi tidak valid.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const challenges = getTableObjects_('AUTH_CODES')
      .filter(row => String(row.email || '').toLowerCase() === email)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    const challenge = challenges[0];
    const now = new Date();

    if (!challenge || challenge.consumed_at ||
        !(challenge.expires_at instanceof Date) ||
        challenge.expires_at.getTime() <= now.getTime()) {
      throw new Error('Kode verifikasi tidak valid atau sudah kedaluwarsa. Minta kode baru.');
    }

    const sheet = getTableSheet_('AUTH_CODES');
    const attempts = Number(challenge.attempts || 0);
    if (attempts >= 5) throw new Error('Batas percobaan kode tercapai. Minta kode baru.');
    const expectedHash = String(challenge.code_hash || '');
    const actualHash = hashAuthValue_(String(challenge.salt || ''), code);

    if (!constantTimeAuthEquals_(expectedHash, actualHash)) {
      updateAuthRowById_('AUTH_CODES', 'challenge_id', challenge.challenge_id, 'attempts', attempts + 1);
      throw new Error(attempts + 1 >= 5
        ? 'Batas percobaan kode tercapai. Minta kode baru.'
        : 'Kode verifikasi salah. Periksa kembali email Anda.');
    }

    const member = getTableObjects_('USERS').find(row =>
      String(row.email || '').trim().toLowerCase() === email &&
      isActiveRow_(row)
    );
    if (!member) throw new Error('Akun ini tidak aktif. Hubungi admin keluarga.');

    updateAuthRowById_('AUTH_CODES', 'challenge_id', challenge.challenge_id, 'consumed_at', now);

    const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    appendObject_('AUTH_SESSIONS', {
      session_id: Utilities.getUuid(),
      email: email,
      token_hash: hashAuthValue_('session', token),
      created_at: now,
      expires_at: expiresAt,
      revoked_at: ''
    });

    const adminEmail = String(PropertiesService.getScriptProperties()
      .getProperty(KK_APP_CONFIG.adminEmailProperty) || '').trim().toLowerCase();

    return {
      ok: true,
      token: token,
      expiresAt: expiresAt.toISOString(),
      profile: {
        email: email,
        displayName: String(member.display_name || email),
        isAdmin: email === adminEmail
      }
    };
  } finally {
    lock.releaseLock();
  }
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
  return { email: email, isAdmin: email === adminEmail };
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
  const profile = getTableObjects_('USERS').find(r =>
    String(r.email || '').trim().toLowerCase() === user.email
  );
  return {
    email: user.email,
    displayName: profile ? profile.display_name : user.email,
    isAdmin: user.isAdmin
  };
}

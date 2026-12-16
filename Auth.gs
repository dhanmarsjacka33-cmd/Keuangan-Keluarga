/**
 * Apps Script entry points:
 * - ?bridge=1&nonce=... : hidden RPC frame used by the installable GitHub Pages PWA.
 * - ?setup=1 : account diagnostics page.
 * - /exec : redirects users to the installable frontend origin.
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

  if (params.setup === '1') {
    const template = HtmlService.createTemplateFromFile('Bridge');
    template.frontendOrigins = KK_APP_CONFIG.frontendOrigins;
    template.frontendUrl = KK_APP_CONFIG.frontendUrl;
    template.appUrl = ScriptApp.getService().getUrl();
    template.isSetupPage = true;
    template.bridgeNonce = Utilities.getUuid().replace(/-/g, '').toLowerCase();

    return template.evaluate()
      .setTitle(KK_APP_CONFIG.name)
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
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

/**
 * GAS no longer serves the user interface.
 * It serves a small HTML bridge used by the GitHub Pages frontend.
 */
function doGet(e) {
  const template = HtmlService.createTemplateFromFile('Bridge');
  template.frontendOrigins = APP_CONFIG.frontendOrigins;
  template.isSetupPage = Boolean(e && e.parameter && e.parameter.setup === '1');

  // The frontend supplies a per-page nonce so the nested HtmlService frame
  // can communicate safely with the top-level GitHub Pages window.
  const requestedNonce = String(e && e.parameter && e.parameter.bridgeNonce || '');
  template.bridgeNonce = /^[a-f0-9]{32}$/i.test(requestedNonce) ? requestedNonce : '';

  return template.evaluate()
    .setTitle(APP_CONFIG.name + ' - Backend Bridge')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * The only RPC entry point exposed to the bridge.
 * Keep this allowlist explicit; never call an arbitrary function name sent by the browser.
 * Each routed service performs its own server-side identity and input validation.
 */
function rpc(method, payload) {
  switch (String(method || '')) {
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

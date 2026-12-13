/**
 * GAS no longer serves the user interface.
 * It serves a small HTML bridge used by the GitHub Pages frontend.
 */
function doGet(e) {
  const template = HtmlService.createTemplateFromFile('Bridge');
  template.frontendOrigins = APP_CONFIG.frontendOrigins;
  template.isSetupPage = Boolean(e && e.parameter && e.parameter.setup === '1');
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

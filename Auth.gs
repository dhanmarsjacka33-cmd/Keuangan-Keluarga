function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate().setTitle(APP_CONFIG.name).addMetaTag('viewport','width=device-width, initial-scale=1');
}
function include(filename) { return HtmlService.createHtmlOutputFromFile(filename).getContent(); }
function getAuthenticatedProfile() {
  const user=getCurrentUser_();
  const profile=getTableObjects_('USERS').find(r=>String(r.email).toLowerCase()===user.email);
  return {email:user.email,displayName:profile?profile.display_name:user.email,isAdmin:user.isAdmin};
}

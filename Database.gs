const TABLE_SCHEMAS = Object.freeze({
  USERS: ['user_id','email','display_name','role','is_active','created_at','password_salt','password_hash','must_change_password'],
  AUTH_CODES: ['challenge_id','email','code_hash','salt','created_at','expires_at','attempts','consumed_at'],
  AUTH_SESSIONS: ['session_id','email','token_hash','created_at','expires_at','revoked_at'],
  ACCOUNTS: ['account_id','account_type','account_name','goal_id','is_active','created_by','created_at'],
  CATEGORIES: ['category_id','category_type','category_name','is_active','created_at'],
  SAVING_GOALS: ['goal_id','goal_name','target_amount','target_date','account_id','is_active','created_by','created_at'],
  TRANSACTIONS: ['transaction_id','transaction_date','transaction_type','amount','from_account_id','to_account_id','category_id','description','created_by','created_at','reversal_of','status','request_id','receivable_id'],
  CUSTOMERS: ['customer_id','customer_name','whatsapp','notes','is_active','created_by','created_at','updated_at'],
  RECEIVABLES: ['receivable_id','sale_date','customer_name','whatsapp','description','original_amount','created_by','created_at','request_id','customer_id','cost_amount','cost_account_id','cost_date','cost_already_recorded','cost_transaction_id'],
  AUDIT_LOGS: ['log_id','entity_type','entity_id','action','actor_email','created_at','details_json'],
  HABITS: ['habit_id','owner_email','name','description','category','frequency_days','visibility','is_active','created_at','updated_at','archived_at','request_id','habit_scope','scheduled_time'],
  HABIT_LOGS: ['log_id','habit_id','habit_date','owner_email','status','note','completed_at','updated_at'],
  HABIT_ORDER: ['order_id','user_email','list_key','habit_ids_json','updated_at']
});

function initializeDatabase() {
  requireAdminEditorAccess_();
  const p = PropertiesService.getScriptProperties();
  const saved = p.getProperty(KK_APP_CONFIG.databaseProperty);
  if (saved) {
    const ss = SpreadsheetApp.openById(saved);
    return {ok:true, message:'Database sudah ada; tidak dibuat ulang.', url:ss.getUrl(), spreadsheetId:ss.getId()};
  }
  const email = String(Session.getEffectiveUser().getEmail() || Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  if (!email) throw new Error('Email pemilik tidak terbaca. Jalankan dari editor Apps Script.');
  const ss = SpreadsheetApp.create('Keuangan Keluarga - Database');
  p.setProperties({
    [KK_APP_CONFIG.databaseProperty]: ss.getId(),
    [KK_APP_CONFIG.adminEmailProperty]: email,
    [KK_APP_CONFIG.allowedEmailsProperty]: email
  });
  Object.keys(TABLE_SCHEMAS).forEach((name, i) => {
    const sh = i === 0 ? ss.getSheets()[0] : ss.insertSheet();
    sh.setName(name);
    const headers = TABLE_SCHEMAS[name];
    sh.getRange(1,1,1,headers.length).setValues([headers]).setFontWeight('bold').setBackground('#173C35').setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
  });
  [['HUSBAND_WALLET','Dompet Suami'],['WIFE_WALLET','Dompet Istri'],['BUSINESS_CAPITAL','Modal Dagang']].forEach(([type,name]) =>
    appendObject_('ACCOUNTS',{account_id:Utilities.getUuid(),account_type:type,account_name:name,goal_id:'',is_active:true,created_by:email,created_at:new Date()}));
  [['INCOME','Gaji'],['INCOME','Pendapatan Usaha'],['INCOME','Bonus'],['INCOME','Pemasukan Lainnya'],
   ['EXPENSE','Makanan dan Dapur'],['EXPENSE','Belanja Rumah Tangga'],['EXPENSE','Transportasi'],
   ['EXPENSE','Tagihan dan Utilitas'],['EXPENSE','Pendidikan'],['EXPENSE','Kesehatan'],
   ['EXPENSE','Operasional Dagang'],['EXPENSE','Pembelian Stok Dagang'],['EXPENSE','Pengeluaran Lainnya']].forEach(([type,name]) =>
    appendObject_('CATEGORIES',{category_id:Utilities.getUuid(),category_type:type,category_name:name,is_active:true,created_at:new Date()}));
  upsertUser_(email,'Admin Keluarga','ADMIN');
  return {ok:true,message:'Database berhasil dibuat.',url:ss.getUrl(),spreadsheetId:ss.getId()};
}

function addFamilyMember(email, displayName) {
  const actor = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  const p = PropertiesService.getScriptProperties();
  const admin = String(p.getProperty(KK_APP_CONFIG.adminEmailProperty) || '').trim().toLowerCase();
  if (!admin || actor !== admin) throw new Error('Hanya admin keluarga yang dapat menambahkan pengguna.');
  const normalized = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new Error('Email tidak valid.');
  const allowed = String(p.getProperty(KK_APP_CONFIG.allowedEmailsProperty) || '').split(',').map(v=>v.trim().toLowerCase()).filter(Boolean);
  if (!allowed.includes(normalized)) allowed.push(normalized);
  p.setProperty(KK_APP_CONFIG.allowedEmailsProperty,allowed.join(','));
  upsertUser_(normalized,displayName || 'Anggota Keluarga','MEMBER');
  return {ok:true,email:normalized,message:'Pengguna diizinkan. Bagikan spreadsheet database sebagai Editor ke akun tersebut.'};
}

function upsertUser_(email,name,role) {
  if (getTableObjects_('USERS').some(r=>String(r.email).toLowerCase()===String(email).toLowerCase())) return;
  appendObject_('USERS',{user_id:Utilities.getUuid(),email,display_name:name,role,is_active:true,created_at:new Date()});
}
function getTableSheet_(name) {
  const ss=getDatabase_();
  let sh=ss.getSheetByName(name);
  if(!sh) {
    const schema=TABLE_SCHEMAS[name];
    if(!schema) throw new Error('Tabel tidak ditemukan: '+name);
    sh=ss.insertSheet(name);
    sh.getRange(1,1,1,schema.length).setValues([schema])
      .setFontWeight('bold').setBackground('#173C35').setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
  }
  ensureTableColumns_(sh,name);
  return sh;
}

/**
 * Add newly introduced columns at the end of an existing table.
 * This migration is additive only: existing columns, rows, and values are preserved.
 */
function ensureTableColumns_(sheet,name) {
  const schema=TABLE_SCHEMAS[name];
  if(!schema) return;
  const width=Math.max(sheet.getLastColumn(),schema.length,1);
  const existing=sheet.getRange(1,1,1,width).getValues()[0].map(v=>String(v||''));
  const lastHeader=existing.reduce((last,value,index)=>value?index+1:last,0);
  const missing=schema.filter(column=>!existing.includes(column));
  if(!missing.length) return;
  const start=lastHeader+1;
  sheet.getRange(1,start,1,missing.length).setValues([missing])
    .setFontWeight('bold').setBackground('#173C35').setFontColor('#FFFFFF');
}
function getTableObjects_(name) {
  const values=getTableSheet_(name).getDataRange().getValues();
  if(values.length<2) return [];
  const headers=values[0];
  return values.slice(1).filter(r=>r.some(v=>v!=='')).map(r=>{
    const o={}; headers.forEach((h,i)=>o[h]=r[i]); return o;
  });
}
function appendObject_(name,obj) {
  appendObjects_(name,[obj]);
}
function appendObjects_(name,objects) {
  if(!objects || !objects.length) return;
  const headers=TABLE_SCHEMAS[name];
  const sheet=getTableSheet_(name);
  const rows=objects.map(obj=>headers.map(h=>Object.prototype.hasOwnProperty.call(obj,h)?obj[h]:''));
  const start=sheet.getLastRow()+1;
  sheet.getRange(start,1,rows.length,headers.length).setValues(rows);
}
function writeAuditLog_(entity,id,action,details,actor) {
  appendObject_('AUDIT_LOGS',{log_id:Utilities.getUuid(),entity_type:entity,entity_id:id,action,actor_email:actor,created_at:new Date(),details_json:JSON.stringify(details||{})});
}

/**
 * One-time admin correction for a family member's mistyped Google email.
 * Preserves user IDs, financial rows, habit IDs, logs, and historical values;
 * only replaces exact email references and the member login/profile key.
 */
function correctFamilyMemberEmail(oldEmail, newEmail, displayName) {
  const actor = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  const p = PropertiesService.getScriptProperties();
  const admin = String(p.getProperty(KK_APP_CONFIG.adminEmailProperty) || '').trim().toLowerCase();
  if (!admin || actor !== admin) throw new Error('Hanya admin keluarga yang dapat mengoreksi email anggota.');

  const oldValue = String(oldEmail || '').trim().toLowerCase();
  const newValue = String(newEmail || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(oldValue) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newValue)) {
    throw new Error('Email lama atau email baru tidak valid.');
  }
  if (oldValue === newValue) throw new Error('Email lama dan email baru sama.');
  if (oldValue === admin) throw new Error('Email administrator tidak boleh dikoreksi dengan fungsi anggota keluarga.');

  const ss = getDatabase_();
  const users = ss.getSheetByName('USERS');
  if (!users || users.getLastRow() < 1) throw new Error('Tabel USERS tidak ditemukan.');
  const headers = users.getRange(1, 1, 1, users.getLastColumn()).getValues()[0].map(v => String(v || ''));
  const emailCol = headers.indexOf('email') + 1;
  const activeCol = headers.indexOf('is_active') + 1;
  if (!emailCol || !activeCol) throw new Error('Kolom email/is_active pada USERS tidak ditemukan.');

  const lastRow = users.getLastRow();
  const rows = lastRow > 1 ? users.getRange(2, 1, lastRow - 1, users.getLastColumn()).getValues() : [];
  const oldRows = [];
  const newRows = [];
  rows.forEach((row, i) => {
    const value = String(row[emailCol - 1] || '').trim().toLowerCase();
    if (value === oldValue) oldRows.push(i + 2);
    if (value === newValue) newRows.push(i + 2);
  });

  // Reuse the existing member row when possible. If the corrected email
  // already has a profile, keep it active and retain the typo row as inactive history.
  if (newRows.length) {
    newRows.forEach((row, i) => users.getRange(row, activeCol).setValue(i === 0));
    oldRows.forEach(row => users.getRange(row, activeCol).setValue(false));
    if (displayName) users.getRange(newRows[0], headers.indexOf('display_name') + 1).setValue(displayName);
  } else if (oldRows.length) {
    users.getRange(oldRows[0], emailCol).setValue(newValue);
    users.getRange(oldRows[0], activeCol).setValue(true);
    oldRows.slice(1).forEach(row => users.getRange(row, activeCol).setValue(false));
    if (displayName && headers.indexOf('display_name') >= 0) {
      users.getRange(oldRows[0], headers.indexOf('display_name') + 1).setValue(displayName);
    }
  } else {
    upsertUser_(newValue, displayName || 'Istri', 'MEMBER');
  }

  const updates = [
    ['ACCOUNTS', 'created_by'],
    ['SAVING_GOALS', 'created_by'],
    ['TRANSACTIONS', 'created_by'],
    ['AUDIT_LOGS', 'actor_email'],
    ['HABITS', 'owner_email'],
    ['HABIT_LOGS', 'owner_email'],
    ['HABIT_ORDER', 'user_email']
  ];
  const changed = {};
  updates.forEach(([sheetName, columnName]) => {
    changed[sheetName + '.' + columnName] =
      replaceFamilyEmailInColumn_(ss, sheetName, columnName, oldValue, newValue, false);
  });
  changed['HABIT_ORDER.order_id'] =
    replaceFamilyEmailInColumn_(ss, 'HABIT_ORDER', 'order_id', oldValue, newValue, true);

  const allowed = String(p.getProperty(KK_APP_CONFIG.allowedEmailsProperty) || '')
    .split(',').map(v => v.trim().toLowerCase()).filter(Boolean);
  const normalizedAllowed = allowed.filter(value => value !== oldValue);
  if (!normalizedAllowed.includes(newValue)) normalizedAllowed.push(newValue);
  p.setProperty(KK_APP_CONFIG.allowedEmailsProperty, normalizedAllowed.join(','));

  return {
    ok: true,
    oldEmail: oldValue,
    newEmail: newValue,
    migratedReferences: changed,
    message: 'Email anggota berhasil dikoreksi. Bagikan spreadsheet database sebagai Editor kepada email baru, lalu anggota dapat masuk menggunakan email tersebut.'
  };
}

/**
 * Replaces exact email values. For HABIT_ORDER.order_id, also replaces
 * the email prefix in IDs such as old@email|OWN.
 */
function replaceFamilyEmailInColumn_(ss, sheetName, columnName, oldEmail, newEmail, prefixMatch) {
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() < 2 || sheet.getLastColumn() < 1) return 0;
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(v => String(v || ''));
  const column = headers.indexOf(columnName) + 1;
  if (!column) return 0;

  const range = sheet.getRange(2, column, sheet.getLastRow() - 1, 1);
  const values = range.getValues();
  let changed = 0;
  values.forEach(row => {
    const value = String(row[0] || '').trim();
    const normalized = value.toLowerCase();
    if (normalized === oldEmail || (prefixMatch && normalized.indexOf(oldEmail + '|') === 0)) {
      row[0] = prefixMatch ? newEmail + value.slice(oldEmail.length) : newEmail;
      changed++;
    }
  });
  if (changed) range.setValues(values);
  return changed;
}
/**
 * Run once from the Apps Script editor as the family administrator.
 * Corrects the previously entered typo to the verified wife's email.
 */
function correctWifeEmailAfterTypo() {
  return correctFamilyMemberEmail(
    'sintagustinur516@gmail.com',
    'sintaagustinur516@gmail.com',
    'Istri'
  );
}


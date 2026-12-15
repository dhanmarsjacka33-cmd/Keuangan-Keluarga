const TABLE_SCHEMAS = Object.freeze({
  USERS: ['user_id','email','display_name','role','is_active','created_at'],
  ACCOUNTS: ['account_id','account_type','account_name','goal_id','is_active','created_by','created_at'],
  CATEGORIES: ['category_id','category_type','category_name','is_active','created_at'],
  SAVING_GOALS: ['goal_id','goal_name','target_amount','target_date','account_id','is_active','created_by','created_at'],
  TRANSACTIONS: ['transaction_id','transaction_date','transaction_type','amount','from_account_id','to_account_id','category_id','description','created_by','created_at','reversal_of','status','request_id'],
  AUDIT_LOGS: ['log_id','entity_type','entity_id','action','actor_email','created_at','details_json'],
  HABITS: ['habit_id','owner_email','name','description','category','frequency_days','visibility','is_active','created_at','updated_at','archived_at','request_id','habit_scope'],
  HABIT_LOGS: ['log_id','habit_id','habit_date','owner_email','status','note','completed_at','updated_at'],
  HABIT_ORDER: ['order_id','user_email','list_key','habit_ids_json','updated_at']
});

function initializeDatabase() {
  const p = PropertiesService.getScriptProperties();
  const saved = p.getProperty(APP_CONFIG.databaseProperty);
  if (saved) {
    const ss = SpreadsheetApp.openById(saved);
    return {ok:true, message:'Database sudah ada; tidak dibuat ulang.', url:ss.getUrl(), spreadsheetId:ss.getId()};
  }
  const email = String(Session.getEffectiveUser().getEmail() || Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  if (!email) throw new Error('Email pemilik tidak terbaca. Jalankan dari editor Apps Script.');
  const ss = SpreadsheetApp.create('Keuangan Keluarga - Database');
  p.setProperties({
    [APP_CONFIG.databaseProperty]: ss.getId(),
    [APP_CONFIG.adminEmailProperty]: email,
    [APP_CONFIG.allowedEmailsProperty]: email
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
  const admin = String(p.getProperty(APP_CONFIG.adminEmailProperty) || '').trim().toLowerCase();
  if (!admin || actor !== admin) throw new Error('Hanya admin keluarga yang dapat menambahkan pengguna.');
  const normalized = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new Error('Email tidak valid.');
  const allowed = String(p.getProperty(APP_CONFIG.allowedEmailsProperty) || '').split(',').map(v=>v.trim().toLowerCase()).filter(Boolean);
  if (!allowed.includes(normalized)) allowed.push(normalized);
  p.setProperty(APP_CONFIG.allowedEmailsProperty,allowed.join(','));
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

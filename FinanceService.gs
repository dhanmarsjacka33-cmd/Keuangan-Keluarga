function isActiveRow_(r) { return r.is_active===true || String(r.is_active).toUpperCase()==='TRUE'; }

function getBootstrapData() {
  getCurrentUser_();
  const accounts=getTableObjects_('ACCOUNTS').filter(isActiveRow_);
  const categories=getTableObjects_('CATEGORIES').filter(isActiveRow_);
  const goals=getTableObjects_('SAVING_GOALS').filter(isActiveRow_);
  const transactions=getTableObjects_('TRANSACTIONS').filter(r=>r.status==='POSTED');
  const dashboard=buildDashboard_(accounts,goals,transactions);
  const names={}; accounts.forEach(a=>names[a.account_id]=a.account_name);
  const recent=transactions.slice().sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)).slice(0,30).map(r=>({
    transactionId:r.transaction_id,date:formatDate_(r.transaction_date),type:r.transaction_type,amount:Number(r.amount),
    fromAccountName:names[r.from_account_id]||'',toAccountName:names[r.to_account_id]||'',
    description:String(r.description||''),createdBy:String(r.created_by||'')
  }));
  return {
    appName:APP_CONFIG.name,profile:getAuthenticatedProfile(),dashboard,
    accounts:accounts.map(a=>({id:a.account_id,type:a.account_type,name:a.account_name,goalId:a.goal_id||'',balance:dashboard.accountBalances[a.account_id]||0})),
    categories:categories.map(c=>({id:c.category_id,type:c.category_type,name:c.category_name})),
    savingGoals:goals.map(g=>({id:g.goal_id,name:g.goal_name,targetAmount:Number(g.target_amount||0),targetDate:formatDate_(g.target_date),accountId:g.account_id,balance:dashboard.accountBalances[g.account_id]||0})),
    recentTransactions:recent
  };
}

function calculateBalances_(accounts,transactions) {
  const b={}; accounts.forEach(a=>b[a.account_id]=0);
  transactions.forEach(r=>{
    if(r.status!=='POSTED') return;
    const n=Number(r.amount||0),from=String(r.from_account_id||''),to=String(r.to_account_id||'');
    if(r.transaction_type==='INCOME'||r.transaction_type==='OPENING_BALANCE') { if(to)b[to]=(b[to]||0)+n; }
    else if(r.transaction_type==='EXPENSE') { if(from)b[from]=(b[from]||0)-n; }
    else if(r.transaction_type==='TRANSFER') { if(from)b[from]=(b[from]||0)-n; if(to)b[to]=(b[to]||0)+n; }
  });
  return b;
}

function buildDashboard_(accounts,goals,transactions) {
  const balances=calculateBalances_(accounts,transactions);
  const month=Utilities.formatDate(new Date(),APP_CONFIG.timezone,'yyyy-MM');
  let income=0,expense=0;
  transactions.forEach(r=>{
    if(monthKey_(r.transaction_date)!==month)return;
    if(r.transaction_type==='INCOME')income+=Number(r.amount||0);
    if(r.transaction_type==='EXPENSE')expense+=Number(r.amount||0);
  });
  const groups={husbandWallet:0,wifeWallet:0,savings:0,businessCapital:0};
  accounts.forEach(a=>{
    const n=balances[a.account_id]||0;
    if(a.account_type==='HUSBAND_WALLET')groups.husbandWallet+=n;
    if(a.account_type==='WIFE_WALLET')groups.wifeWallet+=n;
    if(a.account_type==='SAVINGS')groups.savings+=n;
    if(a.account_type==='BUSINESS_CAPITAL')groups.businessCapital+=n;
  });
  return {totalWealth:Object.values(balances).reduce((s,n)=>s+n,0),monthIncome:income,monthExpense:expense,monthNet:income-expense,groups,accountBalances:balances,savingGoals:goals.length};
}

function createTransaction(payload) {
  const user=getCurrentUser_(),d=payload||{},type=String(d.type||'').toUpperCase(),amount=Number(d.amount);
  if(!['INCOME','EXPENSE','TRANSFER'].includes(type))throw new Error('Jenis transaksi tidak valid.');
  if(!Number.isSafeInteger(amount)||amount<=0)throw new Error('Nominal harus bilangan bulat rupiah lebih dari nol.');
  const lock=LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const accounts=getTableObjects_('ACCOUNTS').filter(isActiveRow_),categories=getTableObjects_('CATEGORIES').filter(isActiveRow_);
    const ids=accounts.map(a=>String(a.account_id)),from=String(d.fromAccountId||''),to=String(d.toAccountId||'');
    if(type==='INCOME'&&(!to||!ids.includes(to)))throw new Error('Akun penerima pemasukan tidak valid.');
    if(type==='EXPENSE'&&(!from||!ids.includes(from)))throw new Error('Akun sumber pengeluaran tidak valid.');
    if(type==='TRANSFER'&&(!from||!to||from===to||!ids.includes(from)||!ids.includes(to)))throw new Error('Akun asal dan tujuan transfer harus valid dan berbeda.');
    const category=String(d.categoryId||'');
    if(type!=='TRANSFER'&&!categories.some(c=>String(c.category_id)===category&&c.category_type===type))throw new Error('Kategori transaksi tidak valid.');
    const date=parseDate_(d.date);
    if(type==='EXPENSE'||type==='TRANSFER') {
      const balances=calculateBalances_(accounts,getTableObjects_('TRANSACTIONS'));
      if((balances[from]||0)<amount)throw new Error('Saldo akun sumber tidak mencukupi.');
    }
    const id=Utilities.getUuid(),record={
      transaction_id:id,transaction_date:date,transaction_type:type,amount,
      from_account_id:type==='INCOME'?'':from,to_account_id:type==='EXPENSE'?'':to,
      category_id:category,description:String(d.description||'').trim().slice(0,500),
      created_by:user.email,created_at:new Date(),reversal_of:'',status:'POSTED'
    };
    appendObject_('TRANSACTIONS',record);
    writeAuditLog_('TRANSACTION',id,'CREATE',{type,amount,fromAccountId:record.from_account_id,toAccountId:record.to_account_id},user.email);
    return {ok:true,transactionId:id};
  } finally { lock.releaseLock(); }
}

function setOpeningBalance(accountId,amount,date) {
  const user=getCurrentUser_(),id=String(accountId||''),value=Number(amount);
  if(!id||!Number.isSafeInteger(value)||value<0)throw new Error('Akun atau saldo awal tidak valid.');
  const lock=LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const accounts=getTableObjects_('ACCOUNTS');
    if(!accounts.some(a=>String(a.account_id)===id&&isActiveRow_(a)))throw new Error('Akun tidak ditemukan.');
    const rows=getTableObjects_('TRANSACTIONS');
    if(rows.some(r=>r.transaction_type==='OPENING_BALANCE'&&String(r.to_account_id)===id&&r.status==='POSTED'))throw new Error('Saldo awal akun ini sudah pernah dimasukkan.');
    const tx=Utilities.getUuid();
    appendObject_('TRANSACTIONS',{transaction_id:tx,transaction_date:parseDate_(date),transaction_type:'OPENING_BALANCE',amount:value,from_account_id:'',to_account_id:id,category_id:'',description:'Saldo awal saat mulai menggunakan aplikasi',created_by:user.email,created_at:new Date(),reversal_of:'',status:'POSTED'});
    writeAuditLog_('TRANSACTION',tx,'OPENING_BALANCE',{accountId:id,amount:value},user.email);
    return {ok:true,transactionId:tx};
  } finally { lock.releaseLock(); }
}

function createSavingGoal(payload) {
  const user=getCurrentUser_(),d=payload||{},name=String(d.name||'').trim(),target=Number(d.targetAmount||0);
  if(!name||name.length>100)throw new Error('Nama tujuan tabungan wajib diisi (maksimal 100 karakter).');
  if(!Number.isSafeInteger(target)||target<0)throw new Error('Target harus bilangan bulat rupiah nol atau lebih.');
  const lock=LockService.getScriptLock();lock.waitLock(10000);
  try {
    const goal=Utilities.getUuid(),account=Utilities.getUuid(),now=new Date();
    appendObject_('SAVING_GOALS',{goal_id:goal,goal_name:name,target_amount:target,target_date:d.targetDate?parseDate_(d.targetDate):'',account_id:account,is_active:true,created_by:user.email,created_at:now});
    appendObject_('ACCOUNTS',{account_id:account,account_type:'SAVINGS',account_name:'Tabungan - '+name,goal_id:goal,is_active:true,created_by:user.email,created_at:now});
    writeAuditLog_('SAVING_GOAL',goal,'CREATE',{name,targetAmount:target,accountId:account},user.email);
    return {ok:true,goalId:goal,accountId:account};
  } finally { lock.releaseLock(); }
}

function parseDate_(v) {
  if(!v)return new Date();
  const p=String(v).split('-'); if(p.length!==3)throw new Error('Format tanggal tidak valid.');
  const y=+p[0],m=+p[1],d=+p[2],date=new Date(y,m-1,d);
  if(date.getFullYear()!==y||date.getMonth()!==m-1||date.getDate()!==d)throw new Error('Tanggal tidak valid.');
  date.setHours(12,0,0,0);return date;
}
function formatDate_(v) {
  if(!v)return '';
  const d=v instanceof Date?v:new Date(v);
  return isNaN(d.getTime())?String(v):Utilities.formatDate(d,APP_CONFIG.timezone,'yyyy-MM-dd');
}
function monthKey_(v) {
  if(!v)return '';
  const d=v instanceof Date?v:new Date(v);
  return isNaN(d.getTime())?'':Utilities.formatDate(d,APP_CONFIG.timezone,'yyyy-MM');
}

function isActiveRow_(r) { return r.is_active===true || String(r.is_active).toUpperCase()==='TRUE'; }

function getBootstrapData() {
  getCurrentUser_();
  const accounts=getTableObjects_('ACCOUNTS').filter(isActiveRow_);
  const categories=getTableObjects_('CATEGORIES').filter(isActiveRow_);
  const goals=getTableObjects_('SAVING_GOALS').filter(isActiveRow_);
  const transactions=getTableObjects_('TRANSACTIONS').filter(r=>r.status==='POSTED');
  const dashboard=buildDashboard_(accounts,goals,transactions);
  return {
    appName:KK_APP_CONFIG.name,profile:getAuthenticatedProfile(),dashboard,
    accounts:accounts.map(a=>({id:a.account_id,type:a.account_type,name:a.account_name,goalId:a.goal_id||'',balance:dashboard.accountBalances[a.account_id]||0})),
    categories:categories.map(c=>({id:c.category_id,type:c.category_type,name:c.category_name})),
    savingGoals:goals.map(g=>({id:g.goal_id,name:g.goal_name,targetAmount:Number(g.target_amount||0),targetDate:formatDate_(g.target_date),accountId:g.account_id,balance:dashboard.accountBalances[g.account_id]||0}))
  };
}

function getReceivableBootstrapData() {
  getCurrentUser_();
  syncLegacyReceivableCustomers_();
  const transactions=getTableObjects_('TRANSACTIONS');
  const receivables=buildReceivablesList_(getTableObjects_('RECEIVABLES'),transactions);
  const customers=buildCustomersList_(
    getTableObjects_('CUSTOMERS').filter(isActiveRow_), receivables
  );
  return {receivables:receivables,customers:customers,costTrackingEnabled:true};
}
/**
 * Complete, server-filtered transaction history. Pagination is applied after filters.
 * Only rows posted to the ledger are returned; cancellation and correction entries
 * are preserved as separate rows linked by reversal_of.
 */
function isLinkedCashSaleGroup_(rows, requestId) {
  const key = String(requestId || '');
  if (!key) return false;
  const group = (rows || []).filter(r =>
    String(r.request_id || '') === key && !String(r.reversal_of || '')
  );
  return group.length === 2 &&
    group.some(r => String(r.description || '').indexOf('Penjualan tunai · Harga jual ') === 0) &&
    group.some(r => String(r.description || '').indexOf('Modal barang penjualan tunai · ') === 0);
}

function getTransactionHistory(filters) {
  getCurrentUser_();
  const f=filters||{};
  const accounts=getTableObjects_('ACCOUNTS').filter(isActiveRow_);
  const categories=getTableObjects_('CATEGORIES').filter(isActiveRow_);
  const users=getTableObjects_('USERS');
  const allRows=getTableObjects_('TRANSACTIONS').filter(r=>r.status==='POSTED');

  const accountNames={}; accounts.forEach(a=>accountNames[String(a.account_id)]=String(a.account_name));
  const categoryNames={}; categories.forEach(c=>categoryNames[String(c.category_id)]=String(c.category_name));
  const userNames={}; users.forEach(u=>userNames[String(u.email||'').toLowerCase()]=String(u.display_name||u.email||''));
  const cancelledBy={};
  allRows.forEach(r=>{
    const original=String(r.reversal_of||'');
    if(original) cancelledBy[original]=String(r.transaction_id);
  });

  const search=String(f.search||'').trim().toLowerCase().slice(0,120);
  const type=String(f.type||'').toUpperCase();
  const accountId=String(f.accountId||'');
  const categoryId=String(f.categoryId||'');
  const dateFrom=String(f.dateFrom||'');
  const dateTo=String(f.dateTo||'');

  let rows=allRows.filter(r=>{
    const date=formatDate_(r.transaction_date);
    if(dateFrom && date<dateFrom) return false;
    if(dateTo && date>dateTo) return false;
    if(type && r.transaction_type!==type) return false;
    if(accountId && String(r.from_account_id||'')!==accountId && String(r.to_account_id||'')!==accountId) return false;
    if(categoryId && String(r.category_id||'')!==categoryId) return false;
    if(search) {
      const email=String(r.created_by||'').toLowerCase();
      const haystack=[
        r.description,accountNames[String(r.from_account_id||'')],
        accountNames[String(r.to_account_id||'')],categoryNames[String(r.category_id||'')],
        userNames[email],email,r.transaction_id
      ].join(' ').toLowerCase();
      if(haystack.indexOf(search)===-1) return false;
    }
    return true;
  });

  rows.sort((a,b)=>{
    const created=new Date(b.created_at)-new Date(a.created_at);
    return created || (new Date(b.transaction_date)-new Date(a.transaction_date));
  });

  const page=Math.max(1,Math.floor(Number(f.page)||1));
  const pageSize=Math.min(50,Math.max(5,Math.floor(Number(f.pageSize)||20)));
  const total=rows.length;
  const totalPages=Math.max(1,Math.ceil(total/pageSize));
  const start=(page-1)*pageSize;
  const pageRows=rows.slice(start,start+pageSize);

  const items=pageRows.map(r=>{
    const id=String(r.transaction_id||'');
    const reversalOf=String(r.reversal_of||'');
    const requestId=String(r.request_id||'');
    const isLinkedCashSale=isLinkedCashSaleGroup_(allRows,requestId);
    const isCancelled=Boolean(cancelledBy[id]);
    const isReversal=Boolean(reversalOf);
    const typeLabel={INCOME:'Pemasukan',EXPENSE:'Pengeluaran',TRANSFER:'Transfer',OPENING_BALANCE:'Saldo awal'}[r.transaction_type]||r.transaction_type;
    return {
      transactionId:id,date:formatDate_(r.transaction_date),type:String(r.transaction_type),
      typeLabel,amount:Number(r.amount||0),
      fromAccountId:String(r.from_account_id||''),toAccountId:String(r.to_account_id||''),
      fromAccountName:accountNames[String(r.from_account_id||'')]||'',
      toAccountName:accountNames[String(r.to_account_id||'')]||'',
      categoryId:String(r.category_id||''),categoryName:categoryNames[String(r.category_id||'')]||'',
      description:String(r.description||''),createdBy:String(r.created_by||''),
      createdByName:userNames[String(r.created_by||'').toLowerCase()]||String(r.created_by||''),
      createdAt:formatDateTime_(r.created_at),reversalOf,
      receivableId:String(r.receivable_id||''),
      isCancelled,isReversal,isLinkedCashSale,
      canModify:!isCancelled&&!isReversal&&!isLinkedCashSale&&!String(r.receivable_id||'')&&['INCOME','EXPENSE','TRANSFER'].includes(String(r.transaction_type)),
      canCorrect:!isCancelled&&!isReversal&&!isLinkedCashSale&&!String(r.receivable_id||'')&&['INCOME','EXPENSE','TRANSFER'].includes(String(r.transaction_type)),
      canCancel:!isCancelled&&!isReversal&&!String(r.receivable_id||'')&&['INCOME','EXPENSE','TRANSFER'].includes(String(r.transaction_type))
    };
  });

  return {items,total,page,pageSize,totalPages,hasPrevious:page>1,hasNext:page<totalPages};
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
  const month=Utilities.formatDate(new Date(),KK_APP_CONFIG.timezone,'yyyy-MM');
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

function normalizeTransactionInput_(d,accounts,categories,transactions) {
  const type=String(d.type||'').toUpperCase(),amount=Number(d.amount);
  if(!['INCOME','EXPENSE','TRANSFER'].includes(type)) throw new Error('Jenis transaksi tidak valid.');
  if(!Number.isSafeInteger(amount)||amount<=0) throw new Error('Nominal harus bilangan bulat rupiah lebih dari nol.');

  const ids=accounts.map(a=>String(a.account_id));
  const from=String(d.fromAccountId||''),to=String(d.toAccountId||'');
  if(type==='INCOME'&&(!to||!ids.includes(to))) throw new Error('Akun penerima pemasukan tidak valid.');
  if(type==='EXPENSE'&&(!from||!ids.includes(from))) throw new Error('Akun sumber pengeluaran tidak valid.');
  if(type==='TRANSFER'&&(!from||!to||from===to||!ids.includes(from)||!ids.includes(to))) throw new Error('Akun asal dan tujuan transfer harus valid dan berbeda.');

  const category=String(d.categoryId||'');
  if(type!=='TRANSFER'&&!categories.some(c=>String(c.category_id)===category&&c.category_type===type)) {
    throw new Error('Kategori transaksi tidak valid.');
  }
  const date=parseDate_(d.date);
  if(type==='EXPENSE'||type==='TRANSFER') {
    const balances=calculateBalances_(accounts,transactions);
    if((balances[from]||0)<amount) throw new Error('Saldo akun sumber tidak mencukupi.');
  }
  return {
    transaction_date:date,transaction_type:type,amount,
    from_account_id:type==='INCOME'?'':from,
    to_account_id:type==='EXPENSE'?'':to,
    category_id:category,
    description:String(d.description||'').trim().slice(0,500)
  };
}

function createTransactionRecord_(normalized,user,requestId) {
  return {
    transaction_id:Utilities.getUuid(),
    transaction_date:normalized.transaction_date,
    transaction_type:normalized.transaction_type,
    amount:normalized.amount,
    from_account_id:normalized.from_account_id,
    to_account_id:normalized.to_account_id,
    category_id:normalized.category_id,
    description:normalized.description,
    created_by:user.email,
    created_at:new Date(),
    reversal_of:'',
    status:'POSTED',
    request_id:requestId||'',
    receivable_id:''
  };
}

function createTransaction(payload) {
  const user=getCurrentUser_(),d=payload||{},requestId=normalizeRequestId_(d.requestId);
  const lock=LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const existing=findRequestTransaction_(requestId);
    if(existing) return {ok:true,transactionId:existing.transaction_id,duplicate:true};

    const accounts=getTableObjects_('ACCOUNTS').filter(isActiveRow_);
    const categories=getTableObjects_('CATEGORIES').filter(isActiveRow_);
    const transactions=getTableObjects_('TRANSACTIONS');
    const normalized=normalizeTransactionInput_(d,accounts,categories,transactions);
    const record=createTransactionRecord_(normalized,user,requestId);
    appendObject_('TRANSACTIONS',record);
    writeAuditLog_('TRANSACTION',record.transaction_id,'CREATE',{
      type:record.transaction_type,amount:record.amount,
      fromAccountId:record.from_account_id,toAccountId:record.to_account_id,
      requestId
    },user.email);
    return {ok:true,transactionId:record.transaction_id};
  } finally { lock.releaseLock(); }
}

function createCashSale(payload) {
  const user=getCurrentUser_(),d=payload||{};
  const requestId=normalizeRequestId_(d.requestId);
  if(!requestId) throw new Error('Identitas penjualan tidak ditemukan. Muat ulang lalu coba lagi.');
  const saleAmount=Number(d.saleAmount),costAmount=Number(d.costAmount);
  const to=String(d.toAccountId||''),from=String(d.fromAccountId||'');
  if(!Number.isSafeInteger(saleAmount)||saleAmount<=0) throw new Error('Harga jual harus bilangan bulat rupiah lebih dari nol.');
  if(!Number.isSafeInteger(costAmount)||costAmount<0) throw new Error('Modal barang harus bilangan bulat rupiah nol atau lebih.');
  if(!to) throw new Error('Pilih akun penerima uang penjualan.');
  if(costAmount>0&&!from) throw new Error('Pilih akun sumber pembayaran modal barang.');
  const date=parseDate_(d.date);
  const note=String(d.description||'').trim().slice(0,300);

  const lock=LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const existing=findRequestTransaction_(requestId);
    if(existing) {
      const prior=getTableObjects_('TRANSACTIONS').filter(r=>String(r.request_id||'')===requestId);
      return {ok:true,duplicate:true,transactionIds:prior.map(r=>String(r.transaction_id))};
    }

    const accounts=getTableObjects_('ACCOUNTS').filter(isActiveRow_);
    const receiver=accounts.find(a=>String(a.account_id)===to);
    if(!receiver) throw new Error('Akun penerima uang penjualan tidak valid.');
    const source=costAmount>0?accounts.find(a=>String(a.account_id)===from):null;
    if(costAmount>0&&!source) throw new Error('Akun sumber modal barang tidak valid.');

    const categories=getTableObjects_('CATEGORIES').filter(isActiveRow_);
    const incomeCategory=categories.find(c=>c.category_type==='INCOME'&&String(c.category_name||'').trim().toLowerCase()==='pendapatan usaha')
      ||categories.find(c=>c.category_type==='INCOME');
    if(!incomeCategory) throw new Error('Kategori Pendapatan Usaha belum tersedia.');
    const expenseCategory=costAmount>0?categories.find(c=>c.category_type==='EXPENSE'&&String(c.category_name||'').trim().toLowerCase()==='pembelian stok dagang'):null;
    if(costAmount>0&&!expenseCategory) throw new Error('Kategori Pembelian Stok Dagang belum tersedia.');

    const transactions=getTableObjects_('TRANSACTIONS');
    if(costAmount>0) {
      const balances=calculateBalances_(accounts,transactions);
      if((balances[from]||0)<costAmount) {
        throw new Error('Saldo akun sumber modal barang tidak mencukupi. Pilih akun tempat modal benar-benar dibayarkan.');
      }
    }

    const profit=saleAmount-costAmount;
    const moneyLabel=value=>'Rp '+Number(value).toLocaleString('id-ID');
    const resultLabel=profit<0?'Rugi kotor ':'Laba kotor ';
    const saleDescription='Penjualan tunai · Harga jual '+moneyLabel(saleAmount)+
      ' · Modal barang '+moneyLabel(costAmount)+' · '+resultLabel+moneyLabel(Math.abs(profit))+
      (note?' · '+note:'');
    const incomeRecord=createTransactionRecord_({
      transaction_date:date,transaction_type:'INCOME',amount:saleAmount,
      from_account_id:'',to_account_id:to,category_id:incomeCategory.category_id,
      description:saleDescription
    },user,requestId);

    const records=[incomeRecord];
    if(costAmount>0) {
      records.push(createTransactionRecord_({
        transaction_date:date,transaction_type:'EXPENSE',amount:costAmount,
        from_account_id:from,to_account_id:'',category_id:expenseCategory.category_id,
        description:'Modal barang penjualan tunai · '+(note||'Penjualan tunai')
      },user,requestId));
    }

    // The sale receipt and its cost are committed to the ledger in one append operation.
    appendObjects_('TRANSACTIONS',records);
    writeAuditLog_('CASH_SALE',requestId,'CREATE',{
      saleTransactionId:incomeRecord.transaction_id,
      costTransactionId:records.length>1?records[1].transaction_id:'',
      saleAmount:saleAmount,costAmount:costAmount,profit:profit,
      fromAccountId:from,toAccountId:to,requestId
    },user.email);
    return {
      ok:true,duplicate:false,
      saleTransactionId:incomeRecord.transaction_id,
      costTransactionId:records.length>1?records[1].transaction_id:'',
      transactionIds:records.map(r=>r.transaction_id),
      saleAmount:saleAmount,costAmount:costAmount,profit:profit
    };
  } finally { lock.releaseLock(); }
}

function cancelTransaction(payload) {
  const user=getCurrentUser_(),d=payload||{},transactionId=String(d.transactionId||'');
  const requestId=normalizeRequestId_(d.requestId);
  if(!transactionId) throw new Error('Transaksi yang akan dibatalkan tidak ditemukan.');
  const lock=LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const existing=findRequestTransaction_(requestId);
    if(existing) return {ok:true,reversalTransactionId:existing.transaction_id,duplicate:true};

    const rows=getTableObjects_('TRANSACTIONS');
    const original=rows.find(r=>String(r.transaction_id)===transactionId);
    validateModifiableTransaction_(original,rows,true);
    const originals=isLinkedCashSaleGroup_(rows,String(original.request_id||''))
      ? rows.filter(r=>String(r.request_id||'')===String(original.request_id||'')&&!String(r.reversal_of||''))
      : [original];
    originals.forEach(r=>validateModifiableTransaction_(r,rows,true));
    const reversals=originals.map(r=>buildReversalRecord_(r,user,requestId,d.reason));
    appendObjects_('TRANSACTIONS',reversals);
    writeAuditLog_('TRANSACTION',transactionId,'CANCEL',{
      reversalTransactionIds:reversals.map(r=>r.transaction_id),
      cancelledTransactionIds:originals.map(r=>r.transaction_id),
      groupedCashSale:originals.length>1,
      reason:String(d.reason||'').trim(),requestId
    },user.email);
    return {
      ok:true,reversalTransactionId:reversals[0].transaction_id,
      reversalTransactionIds:reversals.map(r=>r.transaction_id),
      cancelledTransactionIds:originals.map(r=>r.transaction_id),
      groupedCashSale:originals.length>1
    };
  } finally { lock.releaseLock(); }
}

function correctTransaction(payload) {
  const user=getCurrentUser_(),d=payload||{},transactionId=String(d.transactionId||'');
  const requestId=normalizeRequestId_(d.requestId);
  if(!transactionId) throw new Error('Transaksi yang akan dikoreksi tidak ditemukan.');
  const lock=LockService.getScriptLock(); lock.waitLock(10000);
  try {
    const existing=findRequestTransaction_(requestId,true);
    if(existing) return {ok:true,replacementTransactionId:existing.transaction_id,duplicate:true};

    const rows=getTableObjects_('TRANSACTIONS');
    const original=rows.find(r=>String(r.transaction_id)===transactionId);
    validateModifiableTransaction_(original,rows);
    const reversal=buildReversalRecord_(original,user,requestId,'Koreksi transaksi');
    const accounts=getTableObjects_('ACCOUNTS').filter(isActiveRow_);
    const categories=getTableObjects_('CATEGORIES').filter(isActiveRow_);
    const normalized=normalizeTransactionInput_(d,accounts,categories,rows.concat([reversal]));
    const replacement=createTransactionRecord_(normalized,user,requestId);

    // Both ledger entries are appended together. The original row is never deleted or overwritten.
    appendObjects_('TRANSACTIONS',[reversal,replacement]);
    writeAuditLog_('TRANSACTION',transactionId,'CORRECT',{
      reversalTransactionId:reversal.transaction_id,
      replacementTransactionId:replacement.transaction_id,
      requestId
    },user.email);
    return {
      ok:true,originalTransactionId:transactionId,
      reversalTransactionId:reversal.transaction_id,
      replacementTransactionId:replacement.transaction_id
    };
  } finally { lock.releaseLock(); }
}

function normalizeRequestId_(value) {
  const id=String(value||'').trim();
  if(!id) return '';
  if(!/^[A-Za-z0-9._:-]{8,100}$/.test(id)) throw new Error('Identitas permintaan tidak valid. Muat ulang halaman lalu coba lagi.');
  return id;
}

function findRequestTransaction_(requestId,preferReplacement) {
  if(!requestId) return null;
  const rows=getTableObjects_('TRANSACTIONS').filter(r=>String(r.request_id||'')===requestId);
  if(!rows.length) return null;
  if(preferReplacement) return rows.find(r=>!String(r.reversal_of||''))||rows[0];
  return rows[0];
}

function validateModifiableTransaction_(original,rows,allowLinkedCashSale) {
  if(!original) throw new Error('Transaksi tidak ditemukan.');
  if(original.status!=='POSTED') throw new Error('Transaksi ini sudah tidak aktif.');
  if(!['INCOME','EXPENSE','TRANSFER'].includes(String(original.transaction_type))) {
    throw new Error('Saldo awal tidak dapat dikoreksi atau dibatalkan dari riwayat transaksi.');
  }
  if(String(original.reversal_of||'')) throw new Error('Catatan pembalik tidak dapat dikoreksi atau dibatalkan lagi.');
  if(rows.some(r=>String(r.reversal_of||'')===String(original.transaction_id))) {
    throw new Error('Transaksi ini sudah pernah dibatalkan atau dikoreksi.');
  }
  if(!allowLinkedCashSale&&isLinkedCashSaleGroup_(rows,String(original.request_id||''))) {
    throw new Error('Penjualan tunai otomatis harus dibatalkan sebagai satu kesatuan. Koreksi per baris tidak diizinkan.');
  }
}

function buildReversalRecord_(original,user,requestId,reason) {
  const type=String(original.transaction_type);
  let reversalType='',from='',to='';
  if(type==='INCOME') { reversalType='EXPENSE'; from=String(original.to_account_id||''); }
  else if(type==='EXPENSE') { reversalType='INCOME'; to=String(original.from_account_id||''); }
  else if(type==='TRANSFER') {
    reversalType='TRANSFER'; from=String(original.to_account_id||''); to=String(original.from_account_id||'');
  }
  if(!reversalType||(!from&&!to)) throw new Error('Data transaksi tidak lengkap sehingga tidak dapat dibalik.');
  const note=String(reason||'').trim().slice(0,300);
  const oldText=String(original.description||type);
  const isCorrection=note==='Koreksi transaksi';
  const prefix=type==='TRANSFER'
    ? (isCorrection?'Pembalikan koreksi transfer: ':'Pembatalan transfer: ')
    : (isCorrection?'Pembalikan koreksi: ':'Pembatalan: ');
  return {
    transaction_id:Utilities.getUuid(),
    transaction_date:isCorrection
      ? parseDate_(formatDate_(original.transaction_date))
      : parseDate_(formatDate_(new Date())),
    transaction_type:reversalType,
    amount:Number(original.amount),
    from_account_id:from,
    to_account_id:to,
    category_id:'',
    description:prefix+oldText+(note&&!isCorrection?' · '+note:''),
    created_by:user.email,
    created_at:new Date(),
    reversal_of:String(original.transaction_id),
    status:'POSTED',
    request_id:requestId||'',
    receivable_id:String(original.receivable_id||'')
  };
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
    appendObject_('TRANSACTIONS',{transaction_id:tx,transaction_date:parseDate_(date),transaction_type:'OPENING_BALANCE',amount:value,from_account_id:'',to_account_id:id,category_id:'',description:'Saldo awal saat mulai menggunakan aplikasi',created_by:user.email,created_at:new Date(),reversal_of:'',status:'POSTED',request_id:''});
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
  return isNaN(d.getTime())?String(v):Utilities.formatDate(d,KK_APP_CONFIG.timezone,'yyyy-MM-dd');
}
function formatDateTime_(v) {
  if(!v)return '';
  const d=v instanceof Date?v:new Date(v);
  return isNaN(d.getTime())?String(v):Utilities.formatDate(d,KK_APP_CONFIG.timezone,'dd MMM yyyy HH:mm');
}
function monthKey_(v) {
  if(!v)return '';
  const d=v instanceof Date?v:new Date(v);
  return isNaN(d.getTime())?'':Utilities.formatDate(d,KK_APP_CONFIG.timezone,'yyyy-MM');
}

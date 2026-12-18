/**
 * Piutang Modal Dagang.
 * Penjualan kredit belum diakui sebagai pemasukan. Pemasukan baru dicatat
 * sebagai transaksi INCOME ketika pembayaran benar-benar diterima.
 */

function normalizeWhatsAppNumber_(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.indexOf('0') === 0) digits = '62' + digits.slice(1);
  else if (digits.indexOf('8') === 0) digits = '62' + digits;
  if (!/^62[0-9]{8,13}$/.test(digits)) {
    throw new Error('Nomor WhatsApp tidak valid. Gunakan nomor Indonesia, misalnya 081234567890.');
  }
  return digits;
}

function createReceivableSale(payload) {
  const user = getCurrentUser_();
  const d = payload || {};
  const name = String(d.customerName || '').trim().slice(0, 120);
  const description = String(d.description || '').trim().slice(0, 300);
  const amount = Number(d.amount);
  const requestId = normalizeRequestId_(d.requestId);
  if (!name) throw new Error('Nama pelanggan wajib diisi.');
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Nominal penjualan harus bilangan bulat rupiah lebih dari nol.');
  const whatsapp = normalizeWhatsAppNumber_(d.whatsapp);
  const saleDate = parseDate_(d.date);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const existing = getTableObjects_('RECEIVABLES').find(r => String(r.request_id || '') === requestId && requestId);
    if (existing) return { ok: true, receivableId: existing.receivable_id, duplicate: true };
    const row = {
      receivable_id: Utilities.getUuid(),
      sale_date: saleDate,
      customer_name: name,
      whatsapp: whatsapp,
      description: description,
      original_amount: amount,
      created_by: user.email,
      created_at: new Date(),
      request_id: requestId || ''
    };
    appendObject_('RECEIVABLES', row);
    writeAuditLog_('RECEIVABLE', row.receivable_id, 'CREATE', {
      customerName: name, amount: amount, saleDate: formatDate_(saleDate)
    }, user.email);
    return { ok: true, receivableId: row.receivable_id };
  } finally {
    lock.releaseLock();
  }
}

function getReceivables() {
  getCurrentUser_();
  const rows = getTableObjects_('RECEIVABLES');
  const transactions = getTableObjects_('TRANSACTIONS').filter(r => r.status === 'POSTED' && String(r.receivable_id || ''));
  const accounts = getTableObjects_('ACCOUNTS').filter(isActiveRow_);
  const accountNames = {};
  accounts.forEach(a => accountNames[String(a.account_id)] = String(a.account_name));
  const paidById = {};
  transactions.forEach(t => {
    const id = String(t.receivable_id || '');
    if (!id) return;
    const amount = Number(t.amount || 0);
    if (t.transaction_type === 'INCOME') paidById[id] = (paidById[id] || 0) + amount;
    else if (t.transaction_type === 'EXPENSE') paidById[id] = (paidById[id] || 0) - amount;
  });
  return rows.map(r => {
    const original = Number(r.original_amount || 0);
    const paid = Math.max(0, Math.min(original, paidById[String(r.receivable_id)] || 0));
    const outstanding = Math.max(0, original - paid);
    return {
      id: String(r.receivable_id),
      date: formatDate_(r.sale_date),
      customerName: String(r.customer_name || ''),
      whatsapp: String(r.whatsapp || ''),
      description: String(r.description || ''),
      originalAmount: original,
      paidAmount: paid,
      outstanding: outstanding,
      status: outstanding <= 0 ? 'LUNAS' : (paid > 0 ? 'PARTIAL' : 'UNPAID')
    };
  }).sort((a, b) => b.date.localeCompare(a.date));
}

function recordReceivablePayment(payload) {
  const user = getCurrentUser_();
  const d = payload || {};
  const receivableId = String(d.receivableId || '');
  const amount = Number(d.amount);
  const accountId = String(d.accountId || '');
  const paymentDate = parseDate_(d.date);
  const requestId = normalizeRequestId_(d.requestId);
  if (!receivableId) throw new Error('Piutang tidak ditemukan.');
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Nominal pembayaran harus bilangan bulat rupiah lebih dari nol.');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const duplicate = findRequestTransaction_(requestId);
    if (duplicate) return { ok: true, transactionId: duplicate.transaction_id, duplicate: true };
    const receivable = getTableObjects_('RECEIVABLES').find(r => String(r.receivable_id) === receivableId);
    if (!receivable) throw new Error('Data piutang tidak ditemukan.');
    const paidRows = getTableObjects_('TRANSACTIONS').filter(r =>
      r.status === 'POSTED' && String(r.receivable_id || '') === receivableId
    );
    const paid = paidRows.reduce((sum, row) => {
      if (row.transaction_type === 'INCOME') return sum + Number(row.amount || 0);
      if (row.transaction_type === 'EXPENSE') return sum - Number(row.amount || 0);
      return sum;
    }, 0);
    const outstanding = Math.max(0, Number(receivable.original_amount || 0) - paid);
    if (outstanding <= 0) throw new Error('Piutang ini sudah lunas.');
    if (amount > outstanding) throw new Error('Pembayaran melebihi sisa piutang ' + outstanding + '.');
    const accounts = getTableObjects_('ACCOUNTS').filter(isActiveRow_);
    if (!accounts.some(a => String(a.account_id) === accountId)) throw new Error('Pilih akun penerima pembayaran yang valid.');
    const categories = getTableObjects_('CATEGORIES').filter(c => c.category_type === 'INCOME' && isActiveRow_(c));
    const incomeCategory = categories.find(c => String(c.category_name).toLowerCase() === 'pendapatan usaha') || categories[0];
    if (!incomeCategory) throw new Error('Kategori pemasukan belum tersedia. Periksa tabel CATEGORIES.');
    const transactionId = Utilities.getUuid();
    const record = {
      transaction_id: transactionId,
      transaction_date: paymentDate,
      transaction_type: 'INCOME',
      amount: amount,
      from_account_id: '',
      to_account_id: accountId,
      category_id: incomeCategory.category_id,
      description: 'Pembayaran piutang - ' + String(receivable.customer_name || '') +
        (String(receivable.description || '') ? ' · ' + String(receivable.description) : ''),
      created_by: user.email,
      created_at: new Date(),
      reversal_of: '',
      status: 'POSTED',
      request_id: requestId || '',
      receivable_id: receivableId
    };
    appendObject_('TRANSACTIONS', record);
    writeAuditLog_('RECEIVABLE', receivableId, 'PAYMENT', {
      transactionId: transactionId, amount: amount, accountId: accountId,
      remainingAfterPayment: outstanding - amount
    }, user.email);
    return { ok: true, transactionId: transactionId, remaining: outstanding - amount };
  } finally {
    lock.releaseLock();
  }
}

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

function normalizeCustomerName_(value) {
  return String(value || '').trim().replace(/\\s+/g, ' ').slice(0, 120);
}

function findCustomer_(customerId) {
  return getTableObjects_('CUSTOMERS').find(r =>
    String(r.customer_id || '') === String(customerId || '') && isActiveRow_(r)
  ) || null;
}

function createCustomer(payload) {
  const user = getCurrentUser_();
  const d = payload || {};
  const name = normalizeCustomerName_(d.customerName);
  const whatsapp = normalizeWhatsAppNumber_(d.whatsapp);
  const notes = String(d.notes || '').trim().slice(0, 300);
  if (!name) throw new Error('Nama pelanggan wajib diisi.');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const rows = getTableObjects_('CUSTOMERS');
    const existing = rows.find(r => String(r.whatsapp || '') === whatsapp && isActiveRow_(r));
    if (existing) {
      if (String(existing.customer_name || '').toLowerCase() !== name.toLowerCase()) {
        throw new Error('Nomor WhatsApp sudah terdaftar atas nama ' + existing.customer_name + '. Periksa data pelanggan.');
      }
      return { ok: true, customerId: String(existing.customer_id), duplicate: true };
    }
    const now = new Date();
    const row = {
      customer_id: Utilities.getUuid(), customer_name: name, whatsapp: whatsapp,
      notes: notes, is_active: true, created_by: user.email, created_at: now, updated_at: now
    };
    appendObject_('CUSTOMERS', row);
    writeAuditLog_('CUSTOMER', row.customer_id, 'CREATE', { customerName: name, whatsapp: whatsapp }, user.email);
    return { ok: true, customerId: row.customer_id };
  } finally {
    lock.releaseLock();
  }
}

/** Imports customers already present in historical receivables without changing sales or payments. */
function syncLegacyReceivableCustomers_() {
  const sheet = getTableSheet_('RECEIVABLES');
  const width = sheet.getLastColumn();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2 || width < 1) return;

  const headers = sheet.getRange(1, 1, 1, width).getValues()[0].map(String);
  const idCol = headers.indexOf('customer_id') + 1;
  const nameCol = headers.indexOf('customer_name') + 1;
  const phoneCol = headers.indexOf('whatsapp') + 1;
  const creatorCol = headers.indexOf('created_by') + 1;
  if (!idCol || !nameCol || !phoneCol) return;

  const rows = sheet.getRange(2, 1, lastRow - 1, width).getValues();
  const pending = [];
  rows.forEach((row, index) => {
    if (String(row[idCol - 1] || '')) return;
    const name = normalizeCustomerName_(row[nameCol - 1]);
    if (name) pending.push({ row: row, sheetRow: index + 2, name: name });
  });
  // Most installations have already completed this migration. Avoid reading
  // the CUSTOMERS sheet at all when no legacy rows need a customer_id.
  if (!pending.length) return;

  const customerRows = getTableObjects_('CUSTOMERS');
  const byPhone = {};
  customerRows.forEach(r => { if (r.whatsapp) byPhone[String(r.whatsapp)] = r; });

  pending.forEach(item => {
    let phone = '';
    try { phone = normalizeWhatsAppNumber_(item.row[phoneCol - 1]); } catch (e) {}
    let customer = phone ? byPhone[phone] : null;
    if (!customer) {
      const now = new Date();
      customer = {
        customer_id: Utilities.getUuid(), customer_name: item.name, whatsapp: phone,
        notes: 'Diimpor otomatis dari riwayat piutang lama',
        is_active: true, created_by: creatorCol ? String(item.row[creatorCol - 1] || '') : '',
        created_at: now, updated_at: now
      };
      appendObject_('CUSTOMERS', customer);
      if (phone) byPhone[phone] = customer;
    }
    sheet.getRange(item.sheetRow, idCol).setValue(customer.customer_id);
  });
}

function buildCustomersList_(rows, receivables) {
  return rows.map(customer => {
    const history = receivables.filter(item => item.customerId === String(customer.customer_id));
    return {
      id: String(customer.customer_id),
      name: String(customer.customer_name || ''),
      whatsapp: String(customer.whatsapp || ''),
      notes: String(customer.notes || ''),
      saleCount: history.length,
      totalSales: history.reduce((sum, item) => sum + Number(item.originalAmount || 0), 0),
      totalPaid: history.reduce((sum, item) => sum + Number(item.paidAmount || 0), 0),
      outstanding: history.reduce((sum, item) => sum + Number(item.outstanding || 0), 0),
      history: history.map(item => ({
        date: item.date, description: item.description,
        originalAmount: item.originalAmount, paidAmount: item.paidAmount,
        outstanding: item.outstanding, costAmount: item.costAmount,
        grossProfit: item.grossProfit, costStatus: item.costStatus, status: item.status
      }))
    };
  }).sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

function getCustomers() {
  getCurrentUser_();
  syncLegacyReceivableCustomers_();
  const receivables = getReceivables();
  const rows = getTableObjects_('CUSTOMERS').filter(isActiveRow_);
  return buildCustomersList_(rows, receivables);
}

function receivableCostAlreadyRecorded_(value) {
  return value === true || String(value || '').toLowerCase() === 'true' || String(value || '') === '1';
}

function hasReceivableCostMetadata_(row) {
  return !!row && row.cost_amount !== undefined && row.cost_amount !== null && String(row.cost_amount) !== '';
}

function updateReceivableCostMetadata_(receivableId, metadata) {
  const sheet = getTableSheet_('RECEIVABLES');
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) throw new Error('Data piutang tidak ditemukan saat menyimpan detail modal.');
  const headers = values[0].map(value => String(value || ''));
  const idIndex = headers.indexOf('receivable_id');
  const keys = ['cost_amount', 'cost_account_id', 'cost_date', 'cost_already_recorded', 'cost_transaction_id'];
  const startIndex = headers.indexOf(keys[0]);
  if (idIndex < 0 || startIndex < 0 || keys.some((key, index) => headers[startIndex + index] !== key)) {
    throw new Error('Kolom detail modal piutang belum siap. Periksa Database.gs dan muat ulang backend.');
  }
  const rowIndex = values.findIndex((row, index) => index > 0 && String(row[idIndex] || '') === String(receivableId));
  if (rowIndex < 1) throw new Error('Data piutang tidak ditemukan saat menyimpan detail modal.');
  sheet.getRange(rowIndex + 1, startIndex + 1, 1, keys.length)
    .setValues([keys.map(key => Object.prototype.hasOwnProperty.call(metadata, key) ? metadata[key] : '')]);
}

function buildReceivablesList_(rows, transactions) {
  const paidById = {};
  transactions.forEach(t => {
    if (t.status !== 'POSTED') return;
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
    const hasCost = hasReceivableCostMetadata_(r);
    const costAmount = hasCost ? Number(r.cost_amount || 0) : null;
    const costAlreadyRecorded = receivableCostAlreadyRecorded_(r.cost_already_recorded);
    return {
      id: String(r.receivable_id),
      customerId: String(r.customer_id || ''),
      date: formatDate_(r.sale_date),
      customerName: String(r.customer_name || ''),
      whatsapp: String(r.whatsapp || ''),
      description: String(r.description || ''),
      originalAmount: original,
      paidAmount: paid,
      outstanding: outstanding,
      costAmount: costAmount,
      grossProfit: hasCost ? original - costAmount : null,
      costAlreadyRecorded: costAlreadyRecorded,
      costDate: r.cost_date ? formatDate_(r.cost_date) : '',
      costStatus: !hasCost ? 'UNKNOWN' : (costAmount <= 0 ? 'NO_COST' : (costAlreadyRecorded ? 'ALREADY_RECORDED' : 'RECORDED')),
      status: outstanding <= 0 ? 'LUNAS' : (paid > 0 ? 'PARTIAL' : 'UNPAID')
    };
  }).sort((a, b) => b.date.localeCompare(a.date));
}

function getReceivables() {
  getCurrentUser_();
  return buildReceivablesList_(
    getTableObjects_('RECEIVABLES'),
    getTableObjects_('TRANSACTIONS')
  );
}

function createReceivableSale(payload) {
  const user = getCurrentUser_();
  const d = payload || {};
  const name = normalizeCustomerName_(d.customerName);
  const description = String(d.description || '').trim().slice(0, 300);
  const amount = Number(d.amount);
  const requestId = normalizeRequestId_(d.requestId);
  const costAmount = d.costAmount === undefined || d.costAmount === null || d.costAmount === ''
    ? 0 : Number(d.costAmount);
  const costAlreadyRecorded = receivableCostAlreadyRecorded_(d.costAlreadyRecorded);
  const requestedCostAccountId = String(d.costAccountId || '');
  if (!name) throw new Error('Nama pelanggan wajib diisi.');
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Nominal penjualan harus bilangan bulat rupiah lebih dari nol.');
  if (!Number.isSafeInteger(costAmount) || costAmount < 0) throw new Error('Modal barang harus bilangan bulat rupiah nol atau lebih.');
  const whatsapp = normalizeWhatsAppNumber_(d.whatsapp);
  const customerId = String(d.customerId || '');
  const customer = customerId ? findCustomer_(customerId) : null;
  if (customerId && !customer) throw new Error('Pelanggan yang dipilih tidak ditemukan. Muat ulang data pelanggan.');
  if (customer && (String(customer.whatsapp) !== whatsapp || String(customer.customer_name) !== name)) {
    throw new Error('Data pelanggan berubah. Pilih kembali pelanggan dari daftar.');
  }
  const saleDate = parseDate_(d.date);
  const requestedCostDate = costAmount > 0 && !costAlreadyRecorded
    ? parseDate_(d.costDate || d.date) : '';
  if (costAmount > 0 && !costAlreadyRecorded && !requestedCostAccountId) {
    throw new Error('Pilih akun sumber pembayaran modal barang.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const existing = getTableObjects_('RECEIVABLES').find(r => String(r.request_id || '') === requestId && requestId);
    const receivableId = existing ? String(existing.receivable_id) : Utilities.getUuid();
    const transactions = getTableObjects_('TRANSACTIONS');
    const hadCostMetadata = hasReceivableCostMetadata_(existing);
    const costMeta = hadCostMetadata ? {
      cost_amount: Number(existing.cost_amount || 0),
      cost_account_id: String(existing.cost_account_id || ''),
      cost_date: existing.cost_date || '',
      cost_already_recorded: receivableCostAlreadyRecorded_(existing.cost_already_recorded),
      cost_transaction_id: String(existing.cost_transaction_id || '')
    } : {
      cost_amount: costAmount,
      cost_account_id: costAmount > 0 && !costAlreadyRecorded ? requestedCostAccountId : '',
      cost_date: requestedCostDate,
      cost_already_recorded: costAlreadyRecorded,
      cost_transaction_id: ''
    };

    let costTransaction = null;
    let costTransactionId = String(costMeta.cost_transaction_id || '');
    if (Number(costMeta.cost_amount || 0) > 0 && !costMeta.cost_already_recorded) {
      const costRequestId = requestId ? requestId + ':RCOST' : '';
      costTransaction = transactions.find(t =>
        (costTransactionId && String(t.transaction_id || '') === costTransactionId && t.status === 'POSTED') ||
        (costRequestId && String(t.request_id || '') === costRequestId &&
          t.transaction_type === 'EXPENSE' && t.status === 'POSTED' &&
          String(t.description || '').indexOf('Modal barang penjualan kredit · ') === 0)
      ) || null;

      if (costTransaction) {
        costTransactionId = String(costTransaction.transaction_id);
        costMeta.cost_amount = Number(costTransaction.amount || costMeta.cost_amount);
        costMeta.cost_account_id = String(costTransaction.from_account_id || costMeta.cost_account_id);
        costMeta.cost_date = costTransaction.transaction_date || costMeta.cost_date;
      } else {
        const accounts = getTableObjects_('ACCOUNTS').filter(isActiveRow_);
        const source = accounts.find(a => String(a.account_id) === String(costMeta.cost_account_id));
        if (!source) throw new Error('Akun sumber modal barang tidak valid atau sudah tidak aktif.');
        const categories = getTableObjects_('CATEGORIES').filter(isActiveRow_);
        const expenseCategory = categories.find(c =>
          c.category_type === 'EXPENSE' &&
          String(c.category_name || '').trim().toLowerCase() === 'pembelian stok dagang'
        );
        if (!expenseCategory) throw new Error('Kategori Pembelian Stok Dagang belum tersedia.');
        const balances = calculateBalances_(accounts, transactions);
        if ((balances[String(source.account_id)] || 0) < Number(costMeta.cost_amount || 0)) {
          throw new Error('Saldo akun sumber modal barang tidak mencukupi. Pilih akun tempat modal benar-benar dibayarkan.');
        }
        costTransactionId = costTransactionId || Utilities.getUuid();
        const costDescription = 'Modal barang penjualan kredit · ' + name +
          (description ? ' · ' + description : '');
        costTransaction = {
          transaction_id: costTransactionId,
          transaction_date: costMeta.cost_date || saleDate,
          transaction_type: 'EXPENSE',
          amount: Number(costMeta.cost_amount),
          from_account_id: String(costMeta.cost_account_id),
          to_account_id: '',
          category_id: expenseCategory.category_id,
          description: costDescription,
          created_by: user.email,
          created_at: new Date(),
          reversal_of: '',
          status: 'POSTED',
          request_id: costRequestId,
          receivable_id: ''
        };
        appendObject_('TRANSACTIONS', costTransaction);
        writeAuditLog_('RECEIVABLE', receivableId, 'COST_POSTED', {
          transactionId: costTransactionId,
          amount: Number(costMeta.cost_amount),
          accountId: String(costMeta.cost_account_id),
          costDate: formatDate_(costTransaction.transaction_date)
        }, user.email);
      }
      costMeta.cost_transaction_id = costTransactionId;
    }

    const metadataChanged = !hadCostMetadata ||
      String((existing && existing.cost_account_id) || '') !== String(costMeta.cost_account_id || '') ||
      String((existing && existing.cost_transaction_id) || '') !== String(costMeta.cost_transaction_id || '') ||
      receivableCostAlreadyRecorded_(existing && existing.cost_already_recorded) !== !!costMeta.cost_already_recorded;
    if (existing) {
      if (metadataChanged) updateReceivableCostMetadata_(receivableId, costMeta);
    } else {
      const row = {
        receivable_id: receivableId,
        sale_date: saleDate,
        customer_name: name,
        whatsapp: whatsapp,
        description: description,
        original_amount: amount,
        created_by: user.email,
        created_at: new Date(),
        request_id: requestId || '',
        customer_id: customerId,
        cost_amount: Number(costMeta.cost_amount || 0),
        cost_account_id: String(costMeta.cost_account_id || ''),
        cost_date: costMeta.cost_date || '',
        cost_already_recorded: !!costMeta.cost_already_recorded,
        cost_transaction_id: String(costMeta.cost_transaction_id || '')
      };
      appendObject_('RECEIVABLES', row);
      writeAuditLog_('RECEIVABLE', row.receivable_id, 'CREATE', {
        customerName: name, amount: amount, saleDate: formatDate_(saleDate),
        costAmount: Number(costMeta.cost_amount || 0),
        costAlreadyRecorded: !!costMeta.cost_already_recorded,
        costTransactionId: String(costMeta.cost_transaction_id || '')
      }, user.email);
    }

    return {
      ok: true,
      receivableId: receivableId,
      duplicate: !!existing,
      costHandled: true,
      costAmount: Number(costMeta.cost_amount || 0),
      costAlreadyRecorded: !!costMeta.cost_already_recorded,
      costExpenseRecorded: Number(costMeta.cost_amount || 0) > 0 && !costMeta.cost_already_recorded
    };
  } finally {
    lock.releaseLock();
  }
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

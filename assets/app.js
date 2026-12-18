(function () {
  'use strict';

  var config = window.KK_CONFIG || {};
  var backendUrl = String(config.backendUrl || '').trim();
  var backendUrlIsValid = /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec(?:\?.*)?$/.test(backendUrl);
  var data = null;
  var historyPage = 1;
  var historyPageSize = 20;
  var historyAttempt = null;
  var historyLatestItems = [];
  var editingTransactionId = '';
  var requestAttempts = {};
  var preferences = readPreferences();
  var AUTH_SESSION_KEY = 'kk_app_session_v2';
  var authToken = readAuthToken();
  var pendingLoginEmail = '';
  var historyLoaded = false;
  var receivablesLoaded = false;
  var historyRequest = null;
  var receivablesRequest = null;
  var supplementalObserver = null;

  function byId(id) { return document.getElementById(id); }

  function readAuthToken() {
    try {
      return String(localStorage.getItem(AUTH_SESSION_KEY) || '');
    } catch (error) {
      return '';
    }
  }

  function saveAuthToken(token) {
    authToken = String(token || '');
    try { localStorage.setItem(AUTH_SESSION_KEY, authToken); } catch (error) {}
  }

  function clearAuthToken() {
    authToken = '';
    try { localStorage.removeItem(AUTH_SESSION_KEY); } catch (error) {}
  }

  function showLoginScreen(message, isError) {
    document.documentElement.classList.remove('kk-session-pending');
    byId('login-screen').hidden = false;
    byId('app-shell').hidden = true;
    byId('logout-app').hidden = true;
    if (message !== undefined) {
      byId('login-message').textContent = message || '';
      byId('login-message').classList.toggle('is-error', !!isError);
    }
  }

  function showApplicationScreen() {
    document.documentElement.classList.remove('kk-session-pending');
    byId('login-screen').hidden = true;
    byId('app-shell').hidden = false;
    byId('logout-app').hidden = false;
  }

  function todayString() {
    var now = new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') +
      '-' + String(now.getDate()).padStart(2, '0');
  }

  function readPreferences() {
    try {
      var saved = JSON.parse(localStorage.getItem('kk_form_preferences_v1') || '{}');
      return {
        type: ['INCOME', 'EXPENSE', 'TRANSFER'].includes(saved.type) ? saved.type : 'EXPENSE',
        fromAccountId: String(saved.fromAccountId || ''),
        toAccountId: String(saved.toAccountId || ''),
        categories: saved.categories && typeof saved.categories === 'object' ? saved.categories : {}
      };
    } catch (error) {
      return { type: 'EXPENSE', fromAccountId: '', toAccountId: '', categories: {} };
    }
  }

  function savePreferences() {
    preferences.type = byId('type').value;
    preferences.fromAccountId = byId('from').value;
    preferences.toAccountId = byId('to').value;
    if (preferences.type !== 'TRANSFER' && byId('category').value) {
      preferences.categories[preferences.type] = byId('category').value;
    }
    try { localStorage.setItem('kk_form_preferences_v1', JSON.stringify(preferences)); } catch (error) {}
  }

  function makeRequestId() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'req-' + Date.now() + '-' + Math.random().toString(36).slice(2, 14);
  }

  function requestIdFor(key, payload) {
    var fingerprint = JSON.stringify(payload || {});
    var old = requestAttempts[key];
    if (old && old.fingerprint === fingerprint) return old.id;
    var id = makeRequestId();
    requestAttempts[key] = { fingerprint: fingerprint, id: id };
    return id;
  }

  function clearRequestId(key) { delete requestAttempts[key]; }

  function setTransactionFormBusy(busy) {
    byId('amount').disabled = busy;
    byId('from').disabled = busy;
    byId('to').disabled = busy;
    byId('category').disabled = busy;
    byId('date').disabled = busy;
    byId('description').disabled = busy;
    byId('save').disabled = busy || !data;
    byId('cancel-edit').disabled = busy;
    document.querySelectorAll('.type-button').forEach(function (button) {
      button.disabled = busy || Boolean(editingTransactionId);
    });
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char];
    });
  }

  function money(value) {
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(value || 0));
  }

  function formatRupiahInput(value) {
    var digits = String(value || '').replace(/\D/g, '');
    if (!digits) return '';
    var number = Number(digits);
    if (!Number.isSafeInteger(number)) return digits;
    return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(number);
  }

  function parseRupiahInput(value) {
    var digits = String(value || '').replace(/\D/g, '');
    return digits ? Number(digits) : 0;
  }

  function setConnection(title, detail, state) {
    byId('connection-title').textContent = title;
    byId('connection-text').textContent = detail;
    byId('connection-dot').className = 'connection-dot' + (state ? ' is-' + state : '');
  }

  function setMessage(id, text, isError) {
    var node = byId(id);
    node.textContent = text || '';
    node.classList.toggle('is-error', !!isError);
  }

  /**
   * Simple POST transport to Apps Script ContentService.
   * text/plain avoids CORS preflight; Apps Script returns JSON after redirect.
   * Session tokens stay in the request body and never enter the URL.
   */
  function rpc(method, payload) {
    var requestPayload = Object.assign({}, payload || {});
    if (method !== 'loginWithPassword') {
      if (!authToken) {
        return Promise.reject(new Error('SESSION_INVALID: Silakan masuk menggunakan email anggota keluarga.'));
      }
      requestPayload.authToken = authToken;
    }

    return fetch(backendUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ method: method, payload: requestPayload }),
      redirect: 'follow',
      cache: 'no-store'
    }).then(function (response) {
      if (!response.ok) {
        setConnection('Koneksi backend gagal', 'Layanan mengembalikan HTTP ' + response.status + '.', 'error');
        throw new Error('Koneksi backend gagal (HTTP ' + response.status + ').');
      }
      return response.text();
    }).then(function (raw) {
      var body;
      try {
        body = JSON.parse(raw);
      } catch (error) {
        setConnection('Respons backend tidak dikenali',
          'Pastikan Auth.gs versi API POST sudah disimpan dan di-deploy.', 'error');
        throw new Error('Respons backend tidak dikenali. Periksa deployment GAS terbaru.');
      }

      if (!body || typeof body !== 'object') {
        setConnection('Respons backend tidak valid', 'Layanan mengirim jawaban yang tidak sesuai.', 'error');
        throw new Error('Respons backend tidak valid.');
      }

      setConnection('Terhubung ke backend', 'Koneksi database keluarga aktif.', 'online');
      if (body.ok !== true) {
        throw new Error(String(body.error || 'Permintaan backend ditolak.'));
      }
      return body.result;
    }).catch(function (error) {
      if (error && (error.name === 'TypeError' || error.name === 'AbortError')) {
        setConnection('Backend belum terjangkau',
          'Periksa internet dan pastikan deployment GAS mengizinkan akses siapa saja.', 'error');
      }
      throw error;
    });
  }

  function fillSelect(selectId, options, firstLabel, selectedValue) {
    var select = byId(selectId);
    var html = '<option value="">' + escapeHtml(firstLabel) + '</option>';
    html += options.map(function (item) {
      return '<option value="' + escapeHtml(item.id) + '">' + escapeHtml(item.name) + '</option>';
    }).join('');
    select.innerHTML = html;
    if (selectedValue && Array.prototype.some.call(select.options, function (option) {
      return option.value === selectedValue;
    })) select.value = selectedValue;
  }

  function populateHistoryFilters() {
    if (!data) return;
    var oldAccount = byId('history-account').value;
    var oldCategory = byId('history-category').value;
    fillSelect('history-account', (data.accounts || []).map(function (a) {
      return { id: a.id, name: a.name };
    }), 'Semua akun', oldAccount);
    fillSelect('history-category', (data.categories || []).map(function (c) {
      return { id: c.id, name: c.name };
    }), 'Semua kategori', oldCategory);
  }

  function renderHistoryEntry(row, includeActions) {
    var title = row.description || row.typeLabel || row.type;
    var details = [row.date, row.categoryName, row.fromAccountName && row.toAccountName ?
      row.fromAccountName + ' → ' + row.toAccountName :
      (row.fromAccountName || row.toAccountName), row.createdByName].filter(Boolean).join(' · ');
    var amountClass = row.type === 'INCOME' || row.type === 'OPENING_BALANCE' ? 'is-income' :
      (row.type === 'EXPENSE' ? 'is-expense' : '');
    var amountPrefix = row.type === 'INCOME' || row.type === 'OPENING_BALANCE' ? '+' :
      (row.type === 'EXPENSE' ? '−' : '↔ ');
    var badge = '';
    if (row.isCancelled) badge = '<span class="history-badge is-warning">SUDAH DIBATALKAN / DIKOREKSI</span>';
    else if (row.isReversal) badge = '<span class="history-badge is-success">CATATAN PEMBALIK</span>';
    else if (row.type === 'OPENING_BALANCE') badge = '<span class="history-badge">SALDO AWAL</span>';

    var actions = '';
    if (includeActions && row.canModify) {
      actions = '<div class="history-actions">' +
        '<button type="button" data-action="correct" data-id="' + escapeHtml(row.transactionId) + '">Koreksi</button>' +
        '<button type="button" class="danger" data-action="cancel" data-id="' + escapeHtml(row.transactionId) + '">Batalkan</button>' +
        '</div>';
    }

    return '<article class="history-entry">' +
      '<div class="history-entry-top">' +
        '<div class="history-entry-title"><strong>' + escapeHtml(title) + '</strong>' +
        '<small class="history-entry-meta">' + escapeHtml(row.typeLabel) + ' · ' + escapeHtml(details) +
        (includeActions && row.createdAt ? '<br>Dicatat: ' + escapeHtml(row.createdAt) : '') +
        '</small>' + badge + '</div>' +
        '<b class="history-entry-amount ' + amountClass + '">' + amountPrefix + money(row.amount) + '</b>' +
      '</div>' + actions +
    '</article>';
  }

  function renderHistory(response) {
    var items = response.items || [];
    var filtersActive = ['history-search', 'history-type', 'history-account', 'history-category',
      'history-from', 'history-to'].some(function (id) { return Boolean(byId(id).value); });
    if (Number(response.page || 1) === 1 && !filtersActive) {
      historyLatestItems = items.slice(0, 5);
    }

    byId('history-count').textContent = response.total + ' transaksi';
    byId('history-page-info').textContent = 'Halaman ' + response.page + ' dari ' + response.totalPages;
    byId('history-prev').disabled = !response.hasPrevious;
    byId('history-next').disabled = !response.hasNext;

    var previewHtml = historyLatestItems.map(function (row) {
      return renderHistoryEntry(row, false);
    }).join('');
    byId('history-preview-list').innerHTML = previewHtml ||
      '<p class="empty-state history-empty">Belum ada transaksi yang dapat ditampilkan.</p>';

    var html = items.map(function (row) { return renderHistoryEntry(row, true); }).join('');
    byId('history-list').innerHTML = html ||
      '<p class="empty-state history-empty">Tidak ada transaksi yang cocok dengan filter ini.</p>';
  }

  function renderCustomers(items) {
    var customers = Array.isArray(items) ? items : [];
    var select = byId('receivable-customer-select');
    var selected = select.value;
    select.innerHTML = '<option value="">Pilih pelanggan atau isi data baru</option>' +
      customers.map(function (customer) {
        return '<option value="' + escapeHtml(customer.id) + '">' +
          escapeHtml(customer.name) + ' · ' + escapeHtml(customer.whatsapp) + '</option>';
      }).join('');
    if (customers.some(function (customer) { return customer.id === selected; })) select.value = selected;
    byId('customer-count').textContent = customers.length + ' pelanggan';
    byId('customer-list').innerHTML = customers.map(function (customer) {
      return '<article class="receivable-card customer-card"><div class="receivable-card-top"><div><strong>' +
        escapeHtml(customer.name) + '</strong><small>' + escapeHtml(customer.whatsapp) +
        (customer.notes ? ' · ' + escapeHtml(customer.notes) : '') + '</small></div>' +
        '<span class="receivable-status is-paid">' + customer.saleCount + ' transaksi</span></div>' +
        '<div class="receivable-amount-grid"><div><small>Total penjualan</small><b>' + money(customer.totalSales) +
        '</b></div><div><small>Sudah dibayar</small><b>' + money(customer.totalPaid) +
        '</b></div><div><small>Sisa piutang</small><b class="receivable-outstanding">' + money(customer.outstanding) +
        '</b></div></div>' +
        (customer.history && customer.history.length
          ? '<details class="customer-history"><summary>Riwayat pembelian (' + customer.history.length + ')</summary>' +
            customer.history.map(function (sale) {
              return '<div class="customer-history-row"><span>' + escapeHtml(sale.date) + ' · ' +
                escapeHtml(sale.description || 'Penjualan') + '</span><b>' + money(sale.originalAmount) +
                '</b><small>Terbayar ' + money(sale.paidAmount) + ' · Sisa ' + money(sale.outstanding) + '</small></div>';
            }).join('') + '</details>'
          : '<p class="receivable-description">Belum ada riwayat pembelian.</p>') +
        '</article>';
    }).join('') || '<p class="empty-state">Belum ada pelanggan tersimpan.</p>';
  }

  function renderReceivables(items) {
    var rows = Array.isArray(items) ? items : [];
    var total = rows.reduce(function (sum, item) { return sum + Number(item.outstanding || 0); }, 0);
    byId('receivable-total').textContent = money(total);
    var accounts = (data && data.accounts || []);
    var accountOptions = accounts.map(function (account) {
      return '<option value="' + escapeHtml(account.id) + '">' + escapeHtml(account.name) + '</option>';
    }).join('');
    byId('receivable-list').innerHTML = rows.map(function (item) {
      var statusLabel = item.status === 'LUNAS' ? 'LUNAS' : (item.status === 'PARTIAL' ? 'DIBAYAR SEBAGIAN' : 'BELUM LUNAS');
      var statusClass = item.status === 'LUNAS' ? 'is-paid' : (item.status === 'PARTIAL' ? 'is-partial' : 'is-unpaid');
      var message = 'Assalamu’alaikum ' + item.customerName + ', izin mengingatkan pembayaran penjualan ' +
        (item.description || 'Modal Dagang') + '. Sisa tagihan saat ini ' + money(item.outstanding) +
        '. Mohon kabari jika sudah melakukan pembayaran. Terima kasih.';
      var whatsappUrl = 'https://wa.me/' + encodeURIComponent(item.whatsapp) + '?text=' + encodeURIComponent(message);
      var paymentForm = item.outstanding > 0
        ? '<details class="receivable-payment"><summary>＋ Catat pembayaran</summary><form data-receivable-payment="' + escapeHtml(item.id) +
          '" class="receivable-payment-form"><label>Nominal diterima (Rp)<input name="amount" type="number" min="1" max="' + item.outstanding +
          '" step="1" inputmode="numeric" required placeholder="Maks. ' + item.outstanding + '"></label>' +
          '<label>Uang diterima ke<select name="accountId" required>' + accountOptions + '</select></label>' +
          '<button class="button button-secondary" type="submit">Simpan pembayaran</button></form></details>'
        : '';
      return '<article class="receivable-card"><div class="receivable-card-top"><div><strong>' +
        escapeHtml(item.customerName) + '</strong><small>' + escapeHtml(item.date) + ' · ' +
        escapeHtml(item.whatsapp) + '</small></div><span class="receivable-status ' + statusClass + '">' + statusLabel + '</span></div>' +
        (item.description ? '<p class="receivable-description">' + escapeHtml(item.description) + '</p>' : '') +
        '<div class="receivable-amount-grid"><div><small>Total penjualan</small><b>' + money(item.originalAmount) +
        '</b></div><div><small>Sudah dibayar</small><b>' + money(item.paidAmount) +
        '</b></div><div><small>Sisa piutang</small><b class="receivable-outstanding">' + money(item.outstanding) +
        '</b></div></div>' +
        (item.outstanding > 0 ? '<div class="receivable-actions"><a class="button button-secondary whatsapp-reminder" href="' +
          whatsappUrl + '" target="_blank" rel="noopener">Ingatkan via WhatsApp</a></div>' + paymentForm : '') +
        '</article>';
    }).join('') || '<p class="empty-state">Belum ada penjualan yang tercatat sebagai piutang.</p>';
  }

  function getHistoryFilters() {
    return {
      search: byId('history-search').value.trim(),
      type: byId('history-type').value,
      accountId: byId('history-account').value,
      categoryId: byId('history-category').value,
      dateFrom: byId('history-from').value,
      dateTo: byId('history-to').value,
      page: historyPage,
      pageSize: historyPageSize
    };
  }

  function loadTransactionHistory(force) {
    if (!data) return Promise.resolve();
    if (historyLoaded && !force) return Promise.resolve();
    if (historyRequest) return historyRequest;
    setMessage('history-message', 'Memuat riwayat...', false);
    historyRequest = rpc('getTransactionHistory', getHistoryFilters()).then(function (result) {
      historyAttempt = result;
      historyLoaded = true;
      renderHistory(result);
      setMessage('history-message', '', false);
    }).catch(function (error) {
      historyLoaded = false;
      setMessage('history-message', error.message || 'Riwayat belum berhasil dimuat.', true);
      byId('history-list').innerHTML = '<p class="empty-state">Riwayat belum dapat dimuat. Tekan Perbarui untuk mencoba lagi.</p>';
    }).finally(function () {
      historyRequest = null;
    });
    return historyRequest;
  }

  function loadReceivableData(force) {
    if (!data) return Promise.resolve();
    if (receivablesLoaded && !force) return Promise.resolve();
    if (receivablesRequest) return receivablesRequest;
    receivablesRequest = rpc('getReceivableBootstrapData').then(function (result) {
      if (!data) return;
      data.receivables = Array.isArray(result && result.receivables) ? result.receivables : [];
      data.customers = Array.isArray(result && result.customers) ? result.customers : [];
      receivablesLoaded = true;
      renderReceivables(data.receivables);
      renderCustomers(data.customers);
      setMessage('receivable-message', '', false);
    }).catch(function (error) {
      receivablesLoaded = false;
      setMessage('receivable-message',
        error.message || 'Data piutang belum berhasil dimuat. Tekan Perbarui untuk mencoba lagi.', true);
      byId('receivable-list').innerHTML =
        '<p class="empty-state">Data piutang belum berhasil dimuat.</p>';
      byId('customer-list').innerHTML =
        '<p class="empty-state">Database pelanggan belum berhasil dimuat.</p>';
    }).finally(function () {
      receivablesRequest = null;
    });
    return receivablesRequest;
  }

  function setupDeferredDataLoading() {
    if (supplementalObserver) return;
    var historyPanel = byId('history-panel');
    var receivablesPanel = byId('receivables-panel');
    if (!historyPanel || !receivablesPanel) return;

    if (!('IntersectionObserver' in window)) {
      loadTransactionHistory();
      loadReceivableData();
      return;
    }

    supplementalObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        if (entry.target.id === 'history-panel') loadTransactionHistory();
        if (entry.target.id === 'receivables-panel') loadReceivableData();
      });
    }, { rootMargin: '260px 0px' });

    supplementalObserver.observe(historyPanel);
    supplementalObserver.observe(receivablesPanel);
  }

  function selectDifferentDestination() {
    var from = byId('from').value;
    var to = byId('to');
    var alternative = Array.prototype.find.call(to.options, function (option) {
      return option.value && option.value !== from;
    });
    if (alternative) to.value = alternative.value;
  }

  function updateTypeButtons() {
    var current = byId('type').value;
    document.querySelectorAll('.type-button').forEach(function (button) {
      var active = button.getAttribute('data-type') === current;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function updateTransactionFields() {
    if (!data) return;
    var type = byId('type').value;
    var categorySelect = byId('category');
    var oldCategory = preferences.categories[type] || '';
    byId('from-wrap').hidden = type === 'INCOME';
    byId('to-wrap').hidden = type === 'EXPENSE';
    byId('category-wrap').hidden = type === 'TRANSFER';
    byId('from').required = type !== 'INCOME';
    byId('to').required = type !== 'EXPENSE';
    byId('category').required = type !== 'TRANSFER';
    byId('from-label').textContent = type === 'TRANSFER' ? 'Pindahkan uang dari' : 'Uang diambil dari';
    byId('to-label').textContent = type === 'TRANSFER' ? 'Pindahkan uang ke' : 'Uang masuk ke';
    categorySelect.innerHTML = (data.categories || []).filter(function (category) {
      return category.type === type;
    }).map(function (category) {
      return '<option value="' + escapeHtml(category.id) + '">' + escapeHtml(category.name) + '</option>';
    }).join('');
    if (Array.prototype.some.call(categorySelect.options, function (option) {
      return option.value === oldCategory;
    })) categorySelect.value = oldCategory;
    categorySelect.setAttribute('data-type', type);
    updateTypeButtons();
    savePreferences();
  }

  function render(dataFromServer) {
    var previousCustomers = data && Array.isArray(data.customers) ? data.customers : null;
    var previousReceivables = data && Array.isArray(data.receivables) ? data.receivables : null;
    data = dataFromServer;
    if (!Array.isArray(data.customers) && previousCustomers) data.customers = previousCustomers;
    if (!Array.isArray(data.receivables) && previousReceivables) data.receivables = previousReceivables;
    showApplicationScreen();
    var dashboard = data.dashboard || {};
    var profile = data.profile || {};
    byId('profile').textContent = (profile.displayName || profile.email || 'Pengguna') +
      (profile.email ? ' · ' + profile.email : '');
    byId('wealth').textContent = money(dashboard.totalWealth);
    byId('income').textContent = money(dashboard.monthIncome);
    byId('expense').textContent = money(dashboard.monthExpense);

    var previousFrom = byId('from').value || preferences.fromAccountId;
    var previousTo = byId('to').value || preferences.toAccountId;
    var accountTypes = {
      HUSBAND_WALLET: 'Dompet Suami',
      WIFE_WALLET: 'Dompet Istri',
      SAVINGS: 'Tabungan',
      BUSINESS_CAPITAL: 'Modal Dagang'
    };
    byId('accounts').innerHTML = (data.accounts || []).map(function (account) {
      return '<article class="account-card"><div><strong>' + escapeHtml(account.name) +
        '</strong><small>' + escapeHtml(accountTypes[account.type] || account.type) +
        '</small></div><b>' + money(account.balance) + '</b></article>';
    }).join('') || '<p class="empty-state">Belum ada akun.</p>';

    var accountOptions = (data.accounts || []).map(function (account) {
      return '<option value="' + escapeHtml(account.id) + '">' + escapeHtml(account.name) +
        ' · ' + money(account.balance) + '</option>';
    }).join('');
    byId('from').innerHTML = accountOptions;
    byId('to').innerHTML = accountOptions;
    if ((data.accounts || []).some(function (a) { return a.id === previousFrom; })) byId('from').value = previousFrom;
    else if ((data.accounts || []).length) byId('from').value = data.accounts[0].id;
    if ((data.accounts || []).some(function (a) { return a.id === previousTo; })) byId('to').value = previousTo;
    else if ((data.accounts || []).length > 1) byId('to').value = data.accounts[1].id;
    else if ((data.accounts || []).length) byId('to').value = data.accounts[0].id;

    updateTransactionFields();
    if (byId('type').value === 'TRANSFER' && byId('from').value === byId('to').value) {
      selectDifferentDestination();
    }

    if (Array.isArray(data.customers)) renderCustomers(data.customers);
    if (Array.isArray(data.receivables)) renderReceivables(data.receivables);

    populateHistoryFilters();

    byId('goals').innerHTML = (data.savingGoals || []).map(function (goal) {
      var percent = goal.targetAmount > 0 ? Math.min(100, Math.round(goal.balance / goal.targetAmount * 100)) : 0;
      return '<article class="goal-item"><strong>' + escapeHtml(goal.name) +
        '</strong><small>' + money(goal.balance) + ' terkumpul dari ' +
        money(goal.targetAmount) + (goal.targetAmount > 0 ? ' · ' + percent + '%' : '') + '</small></article>';
    }).join('') || '<p class="empty-state">Belum ada tujuan tabungan.</p>';

    byId('save').disabled = false;
    byId('goal-save').disabled = false;
    byId('receivable-save').disabled = false;
    byId('refresh').disabled = false;
    setConnection('Aplikasi siap digunakan', 'Sesi keluarga terverifikasi dan data berhasil dimuat.', 'online');
    byId('backend-link').hidden = true;
    savePreferences();
  }

  function loadDashboard(options) {
    var opts = options || {};
    if (!opts.silent) {
      setConnection('Mengambil data keluarga', 'Memperbarui saldo dan riwayat transaksi...', '');
      byId('refresh').disabled = true;
    }
    return rpc('getBootstrapData').then(function (result) {
      render(result);
      // Fetch heavier supporting sections only when they approach the viewport.
      // Already-opened sections are refreshed after ledger changes.
      setupDeferredDataLoading();
      if (opts.refreshSupplemental) {
        loadTransactionHistory(true);
        loadReceivableData(true);
      } else {
        if (historyLoaded) loadTransactionHistory(true);
        if (receivablesLoaded) loadReceivableData(true);
      }
      return result;
    }).catch(function (error) {
      var reason = String(error && error.message || 'Kesalahan koneksi yang tidak diketahui.');
      if (reason.indexOf('SESSION_INVALID:') >= 0) {
        clearAuthToken();
        showLoginScreen('Sesi masuk sudah berakhir. Masuk kembali menggunakan email dan kata sandi.', true);
      } else if (reason.indexOf('PASSWORD_CHANGE_REQUIRED:') >= 0) {
        byId('login-form').hidden = true;
        byId('password-change-wrap').hidden = false;
        byId('password-change-message').textContent = 'Ganti kata sandi awal sebelum menggunakan aplikasi.';
        showLoginScreen('', false);
      } else if (!opts.silent) {
        setConnection('Koneksi belum siap', reason, 'error');
        byId('backend-link').hidden = true;
        if (!authToken) showLoginScreen(reason, true);
      }
      byId('save').disabled = !data;
      byId('goal-save').disabled = !data;
      byId('refresh').disabled = false;
      throw error;
    });
  }

  function setCorrectionMode(row) {
    editingTransactionId = row.transactionId;
    byId('quick-title').textContent = 'Koreksi transaksi';
    byId('save-label').textContent = 'Simpan koreksi';
    byId('cancel-edit').hidden = false;
    document.querySelectorAll('.type-button').forEach(function (button) { button.disabled = true; });

    byId('type').value = row.type;
    if (row.type !== 'INCOME') byId('from').value = row.fromAccountId;
    if (row.type !== 'EXPENSE') byId('to').value = row.toAccountId;
    if (row.type !== 'TRANSFER') preferences.categories[row.type] = row.categoryId;
    updateTransactionFields();
    byId('amount').value = formatRupiahInput(row.amount);
    byId('date').value = row.date;
    byId('description').value = row.description || '';
    var optional = document.querySelector('.optional-fields');
    if (optional) optional.open = true;
    setMessage('tx-message', 'Mode koreksi: transaksi lama tetap tersimpan dan akan dibuatkan catatan pembalik.', false);
    byId('quick-title').scrollIntoView({ behavior: 'smooth', block: 'center' });
    byId('amount').focus();
  }

  function clearCorrectionMode() {
    editingTransactionId = '';
    byId('quick-title').textContent = 'Catat transaksi';
    byId('save-label').textContent = 'Catat transaksi';
    byId('cancel-edit').hidden = true;
    document.querySelectorAll('.type-button').forEach(function (button) { button.disabled = false; });
    byId('amount').value = '';
    byId('description').value = '';
    byId('date').value = todayString();
  }

  function refreshAfterLedgerChange(successMessage) {
    setMessage('tx-message', successMessage, false);
    loadDashboard({ silent: true }).then(function () {
      setMessage('tx-message', successMessage, false);
    }).catch(function () {
      setMessage('tx-message', successMessage + ' Saldo belum termuat ulang; tekan Perbarui.', false);
    });
  }


  // ----- Habit Keluarga -----
  var habitData = null;
  var habitRequest = null;
  var habitRequestDate = '';
  var habitRequestVersion = 0;
  var editingHabitId = '';
  var habitSaving = new Set();
  var habitOrderSaving = new Set();
  var habitOrderMode = false;
  var habitDayNames = { 1: 'Sen', 2: 'Sel', 3: 'Rab', 4: 'Kam', 5: 'Jum', 6: 'Sab', 7: 'Min' };

  function habitDateLabel(value) {
    var date = new Date(value + 'T12:00:00');
    return date.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  function habitDaysLabel(days) {
    return (days || []).map(function (day) { return habitDayNames[day]; }).filter(Boolean).join(', ');
  }

  function scheduledOnSelectedDate(habit) {
    var value = byId('habit-date').value || todayString();
    var parts = value.split('-').map(Number);
    var day = new Date(parts[0], parts[1] - 1, parts[2]).getDay() || 7;
    return (habit.frequencyDays || []).includes(day);
  }

  function updateHabitProgress(prefix, done, total, week) {
    var percent = total ? Math.round(done / total * 100) : 0;
    byId(prefix + '-ratio').textContent = done + '/' + total;
    byId(prefix + '-progress').style.width = percent + '%';
    byId(prefix + '-week').textContent = (week && week.rate || 0) + '% (' +
      (week && week.completed || 0) + '/' + (week && week.scheduled || 0) + ')';
  }

  function habitOrderControlsHtml(listKey, id, index, total) {
    var saving = habitOrderSaving.has(listKey);
    return '<div class="habit-order-tools">' +
      '<button type="button" class="habit-reorder-handle" data-habit-drag="' + listKey +
        '" aria-label="Tekan lalu geser untuk menyusun urutan" title="Tekan lalu geser untuk menyusun urutan"' +
        (saving ? ' disabled' : '') + '>≡</button>' +
      '<span class="habit-order-moves">' +
        '<button type="button" data-habit-order-move="up" data-order-list="' + listKey + '" data-id="' + escapeHtml(id) +
          '" aria-label="Pindah ke atas" title="Pindah ke atas" ' + ((saving || index <= 0) ? 'disabled' : '') + '>↑</button>' +
        '<button type="button" data-habit-order-move="down" data-order-list="' + listKey + '" data-id="' + escapeHtml(id) +
          '" aria-label="Pindah ke bawah" title="Pindah ke bawah" ' + ((saving || index >= total - 1) ? 'disabled' : '') + '>↓</button>' +
      '</span></div>';
  }

  function habitActionsMenuHtml(habit, family) {
    if (family ? !habit.createdByMe : !habit.createdByMe) return '';
    var actionAttribute = family ? 'data-family-action' : 'data-habit-action';
    return '<details class="habit-actions-menu"><summary aria-label="Tindakan kebiasaan" title="Tindakan lainnya">•••</summary>' +
      '<div class="habit-actions-popover">' +
      '<button type="button" class="habit-menu-action" ' + actionAttribute + '="edit" data-id="' + escapeHtml(habit.id) + '">Edit</button>' +
      '<button type="button" class="habit-menu-action is-danger" ' + actionAttribute + '="archive" data-id="' + escapeHtml(habit.id) + '">Arsip</button>' +
      '</div></details>';
  }

  function habitCardHtml(habit, mine, index, total) {
    var listKey = mine ? 'OWN' : 'SHARED';
    var saving = habitSaving.has('personal:' + habit.id);
    var status = '<span class="habit-status ' + (habit.isDone ? 'is-done' : '') + '">' +
      (habit.isDone ? 'Selesai' : 'Belum') + '</span>';
    var actions = mine ? habitActionsMenuHtml(habit, false) : '';
    var tools = habitOrderControlsHtml(listKey, habit.id, index, total);
    return '<article class="habit-row ' + (habit.isDone ? 'is-complete' : '') +
      '" data-order-row="' + listKey + '" data-order-id="' + escapeHtml(habit.id) + '">' +
      '<label class="habit-checkline"><input class="habit-checkbox" type="checkbox" data-habit-check="personal" data-id="' + escapeHtml(habit.id) +
      '" aria-label="Tandai ' + escapeHtml(habit.name) + ' selesai" ' + (habit.isDone ? 'checked ' : '') +
      ((!mine || saving) ? 'disabled ' : '') + '><span class="habit-row-copy"><strong>' + escapeHtml(habit.name) +
      '</strong><small>' + escapeHtml(habit.categoryLabel) + ' · ' + escapeHtml(habitDaysLabel(habit.frequencyDays)) + '</small></span></label>' +
      '<div class="habit-row-tools">' + status + tools + actions + '</div></article>';
  }

  function familyHabitCardHtml(habit, index, total) {
    var saving = habitSaving.has('family:' + habit.id);
    var ownCheck = '<label class="family-check-item"><span>' + escapeHtml(habit.myName || 'Saya') +
      '</span><input type="checkbox" data-habit-check="family" data-id="' + escapeHtml(habit.id) +
      '" aria-label="Tandai kebiasaan bersama saya selesai" ' + (habit.doneByMe ? 'checked ' : '') +
      (saving ? 'disabled ' : '') + '></label>';
    var partnerCheck = habit.partnerExists
      ? '<label class="family-check-item"><span>' + escapeHtml(habit.partnerName || 'Pasangan') +
        '</span><input type="checkbox" aria-label="Status kebiasaan pasangan" ' +
        (habit.doneByPartner ? 'checked ' : '') + 'disabled></label>'
      : '<small class="family-no-partner">Akun pasangan belum aktif</small>';
    var actions = habitActionsMenuHtml(habit, true);
    var orderTools = habitOrderControlsHtml('FAMILY', habit.id, index, total);
    return '<article class="family-habit-row" data-order-row="FAMILY" data-order-id="' + escapeHtml(habit.id) + '">' +
      '<div class="family-habit-copy"><strong>' + escapeHtml(habit.name) + '</strong><small>' +
      escapeHtml(habit.categoryLabel) + ' · ' + escapeHtml(habitDaysLabel(habit.frequencyDays)) + '</small></div>' +
      '<div class="family-habit-right"><div class="family-checks">' + ownCheck + partnerCheck +
      '</div><div class="family-row-tools">' + orderTools + actions + '</div></div></article>';
  }

  function adjustHabitStat(stat, delta) {
    if (!stat) return;
    stat.completed = Math.max(0, Math.min(Number(stat.scheduled || 0), Number(stat.completed || 0) + delta));
    stat.rate = stat.scheduled ? Math.round(stat.completed / stat.scheduled * 100) : 0;
  }

  function updateHabitCompletionSnapshot(snapshot, scope, id, done) {
    var personal = scope === 'personal';
    var list = personal ? (snapshot.ownHabits || []) : (snapshot.familyHabits || []);
    var habit = list.find(function (item) { return item.id === id; });
    if (!habit) return null;
    var previous = personal ? Boolean(habit.isDone) : Boolean(habit.doneByMe);
    if (previous === done) return null;
    if (personal) {
      habit.isDone = done;
      adjustHabitStat(snapshot.week && snapshot.week.own, done ? 1 : -1);
    } else {
      habit.doneByMe = done;
      adjustHabitStat(snapshot.week && snapshot.week.own, done ? 1 : -1);
      adjustHabitStat(snapshot.week && snapshot.week.family, done ? 1 : -1);
      if (snapshot.today) {
        snapshot.today.familyDone = Math.max(0, Math.min(Number(snapshot.today.familyTotal || 0),
          Number(snapshot.today.familyDone || 0) + (done ? 1 : -1)));
      }
    }
    if (snapshot.today) {
      snapshot.today.ownDone = Math.max(0, Math.min(Number(snapshot.today.ownTotal || 0),
        Number(snapshot.today.ownDone || 0) + (done ? 1 : -1)));
    }
    return { previous: previous };
  }

  function releaseHabitCheckControl(scope, id) {
    document.querySelectorAll('input[data-habit-check="' + scope + '"]').forEach(function (input) {
      if (input.getAttribute('data-id') === id) input.disabled = false;
    });
  }

  function saveHabitCheck(scope, id, done) {
    if (!habitData) return;
    var snapshot = habitData;
    var savingKey = scope + ':' + id;
    if (habitSaving.has(savingKey)) return;
    var change = updateHabitCompletionSnapshot(snapshot, scope, id, done);
    if (!change) return;
    habitSaving.add(savingKey);
    renderHabitData(snapshot);
    setMessage('habit-message', 'Menyimpan pencapaian...', false);
    rpc('setHabitCompletion', { habitId: id, date: snapshot.date, done: done }).then(function () {
      habitSaving.delete(savingKey);
      releaseHabitCheckControl(scope, id);
      if (habitData === snapshot) setMessage('habit-message', '✓ Pencapaian tersimpan.', false);
    }).catch(function (error) {
      if (habitData === snapshot) updateHabitCompletionSnapshot(snapshot, scope, id, change.previous);
      habitSaving.delete(savingKey);
      if (habitData === snapshot) renderHabitData(snapshot);
      releaseHabitCheckControl(scope, id);
      setMessage('habit-message', error.message || 'Pencapaian belum berhasil disimpan. Status telah dikembalikan.', true);
    });
  }

  function selectedHabitScope() {
    var selected = document.querySelector('input[name="habit-scope"]:checked');
    return selected ? selected.value : 'PERSONAL';
  }

  function setHabitScope(value) {
    var selected = document.querySelector('input[name="habit-scope"][value="' + value + '"]');
    if (selected) selected.checked = true;
  }

  function updateHabitScopeFields() {
    var isFamily = selectedHabitScope() === 'FAMILY';
    byId('habit-visibility-wrap').hidden = isFamily;
  }

  function renderHabitData(result) {
    habitData = result;
    if (byId('habit-date').value !== result.date) byId('habit-date').value = result.date;
    byId('habit-own-name').textContent = result.profile.displayName || 'Kebiasaan saya';
    byId('habit-partner-name').textContent = 'Kebiasaan ' + (result.partnerName || 'pasangan');
    byId('habit-shared-heading').textContent = 'Kebiasaan ' + (result.partnerName || 'pasangan');

    var ownToday = (result.ownHabits || []).filter(scheduledOnSelectedDate);
    var partnerToday = (result.sharedHabits || []).filter(scheduledOnSelectedDate);
    var familyToday = (result.familyHabits || []).filter(scheduledOnSelectedDate);
    var ownFamilyDone = familyToday.filter(function (h) { return h.doneByMe; }).length;
    var partnerFamilyDone = familyToday.filter(function (h) { return h.doneByPartner; }).length;
    var familyTodayTotal = familyToday.length;
    updateHabitProgress('habit-own',
      ownToday.filter(function (h) { return h.isDone; }).length + ownFamilyDone,
      ownToday.length + familyTodayTotal, result.week && result.week.own);
    updateHabitProgress('habit-partner',
      partnerToday.filter(function (h) { return h.isDone; }).length + partnerFamilyDone,
      partnerToday.length + (result.partnerName ? familyTodayTotal : 0), result.week && result.week.partner);
    updateHabitProgress('habit-family', result.today && result.today.familyDone || 0,
      result.today && result.today.familyTotal || 0, result.week && result.week.family);

    var ownScheduled = (result.ownHabits || []).filter(scheduledOnSelectedDate);
    var partnerScheduled = (result.sharedHabits || []).filter(scheduledOnSelectedDate);
    byId('habit-own-list').innerHTML = ownScheduled.map(function (h, index) {
      return habitCardHtml(h, true, index, ownScheduled.length);
    }).join('') || '<p class="empty-state">Tidak ada kebiasaan pribadi yang dijadwalkan pada tanggal ini. Target bersama tetap masuk ke progres pribadi Anda.</p>';
    byId('habit-shared-list').innerHTML = partnerScheduled.map(function (h, index) {
      return habitCardHtml(h, false, index, partnerScheduled.length);
    }).join('') || '<p class="empty-state">Tidak ada kebiasaan pasangan yang dibagikan untuk tanggal ini.</p>';
    var familyScheduled = (result.familyHabits || []).filter(scheduledOnSelectedDate);
    byId('habit-family-list').innerHTML = familyScheduled.map(function (h, index) { return familyHabitCardHtml(h, index, familyScheduled.length); }).join('') ||
      '<p class="empty-state">Belum ada target keluarga bersama. Tambahkan satu melalui formulir dan pilih “Kebiasaan bersama”.</p>';

    setMessage('habit-message', 'Menampilkan aktivitas ' + habitDateLabel(result.date) + '.', false);
  }

  function loadHabitData(options) {
    if (!data) return Promise.resolve();
    var silent = Boolean(options && options.silent);
    var requestedDate = byId('habit-date').value || todayString();
    if (habitRequest && habitRequestDate === requestedDate) return habitRequest;

    var requestVersion = ++habitRequestVersion;
    habitRequestDate = requestedDate;
    if (!silent) setMessage('habit-message',
      habitData ? 'Memperbarui kebiasaan keluarga...' : 'Memuat kebiasaan keluarga...', false);

    habitRequest = rpc('getHabitData', { date: requestedDate }).then(function (result) {
      if (requestVersion === habitRequestVersion) renderHabitData(result);
    }).catch(function (error) {
      if (requestVersion !== habitRequestVersion || silent) return;
      setMessage('habit-message', error.message || 'Data Habit belum berhasil dimuat.', true);
      byId('habit-own-list').innerHTML = '<p class="empty-state">Habit belum dapat dimuat. Periksa pendaftaran akun keluarga dan deployment backend.</p>';
      byId('habit-shared-list').innerHTML = '<p class="empty-state">Data pasangan belum dapat dimuat.</p>';
    }).finally(function () {
      if (requestVersion === habitRequestVersion) {
        habitRequest = null;
        habitRequestDate = '';
      }
    });
    return habitRequest;
  }

  function habitOrderProperty(listKey) {
    return listKey === 'OWN' ? 'ownHabits' : (listKey === 'SHARED' ? 'sharedHabits' : 'familyHabits');
  }

  function applyHabitOrderResponse(snapshot, listKey, ids) {
    var property = habitOrderProperty(listKey);
    var items = snapshot[property] || [];
    var byId = new Map(items.map(function (item) { return [String(item.id), item]; }));
    var ordered = [];
    var used = new Set();
    (Array.isArray(ids) ? ids : []).forEach(function (id) {
      id = String(id);
      if (byId.has(id) && !used.has(id)) {
        ordered.push(byId.get(id));
        used.add(id);
      }
    });
    items.forEach(function (item) {
      if (!used.has(String(item.id))) ordered.push(item);
    });
    snapshot[property] = ordered;
  }

  function persistHabitOrder(listKey, orderedVisibleIds) {
    if (!habitData || habitOrderSaving.has(listKey)) return;
    var snapshot = habitData;
    var property = habitOrderProperty(listKey);
    var previousItems = (snapshot[property] || []).slice();
    var visibleItems = previousItems.filter(scheduledOnSelectedDate);
    var visibleById = new Map(visibleItems.map(function (item) { return [String(item.id), item]; }));
    var requested = (orderedVisibleIds || []).map(String);
    if (requested.length !== visibleById.size || requested.some(function (id) { return !visibleById.has(id); }) ||
        new Set(requested).size !== requested.length) return;

    var cursor = 0;
    var visibleSet = new Set(requested);
    var byId = new Map(visibleItems.map(function (item) { return [String(item.id), item]; }));
    var reordered = previousItems.map(function (item) {
      return visibleSet.has(String(item.id)) ? byId.get(requested[cursor++]) : item;
    });
    if (reordered.every(function (item, index) { return item.id === previousItems[index].id; })) return;

    snapshot[property] = reordered;
    habitOrderSaving.add(listKey);
    renderHabitData(snapshot);
    setMessage('habit-message', 'Menyimpan urutan kebiasaan...', false);

    rpc('saveHabitOrder', { listKey: listKey, habitIds: requested }).then(function (result) {
      habitOrderSaving.delete(listKey);
      if (habitData !== snapshot) {
        renderHabitData(habitData);
        return;
      }
      applyHabitOrderResponse(snapshot, listKey, result && result.habitIds);
      renderHabitData(snapshot);
      setMessage('habit-message', '✓ Urutan kebiasaan tersimpan.', false);
    }).catch(function (error) {
      habitOrderSaving.delete(listKey);
      if (habitData !== snapshot) {
        renderHabitData(habitData);
        return;
      }
      snapshot[property] = previousItems;
      renderHabitData(snapshot);
      setMessage('habit-message', error.message || 'Urutan belum berhasil disimpan. Urutan sebelumnya dikembalikan.', true);
    });
  }

  function moveHabitOrderItem(listKey, id, direction) {
    if (!habitData || habitOrderSaving.has(listKey)) return;
    var property = habitOrderProperty(listKey);
    var visibleIds = (habitData[property] || []).filter(scheduledOnSelectedDate).map(function (item) { return String(item.id); });
    var index = visibleIds.indexOf(String(id));
    var target = index + (direction === 'up' ? -1 : 1);
    if (index < 0 || target < 0 || target >= visibleIds.length) return;
    var moved = visibleIds[index];
    visibleIds[index] = visibleIds[target];
    visibleIds[target] = moved;
    persistHabitOrder(listKey, visibleIds);
  }

  function setupHabitOrderList(containerId, listKey) {
    var container = byId(containerId);
    if (!container) return;
    var draggedRow = null;

    container.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-habit-order-move]');
      if (!button || button.getAttribute('data-order-list') !== listKey) return;
      moveHabitOrderItem(listKey, button.getAttribute('data-id'), button.getAttribute('data-habit-order-move'));
    });

    var activePointerId = null;
    var pointerStartY = 0;
    var pointerMoved = false;

    function finishPointerReorder(save) {
      if (!draggedRow) return;
      var row = draggedRow;
      row.classList.remove('is-dragging');
      draggedRow = null;
      activePointerId = null;
      if (save && pointerMoved) {
        var ids = Array.prototype.map.call(container.querySelectorAll('[data-order-row="' + listKey + '"]'), function (item) {
          return item.getAttribute('data-order-id');
        });
        persistHabitOrder(listKey, ids);
      } else if (habitData) {
        renderHabitData(habitData);
      }
      pointerMoved = false;
    }

    container.addEventListener('pointerdown', function (event) {
      var handle = event.target.closest('[data-habit-drag="' + listKey + '"]');
      if (!handle || habitOrderSaving.has(listKey) || event.button !== 0) return;
      draggedRow = handle.closest('[data-order-row="' + listKey + '"]');
      if (!draggedRow) return;
      activePointerId = event.pointerId;
      pointerStartY = event.clientY;
      pointerMoved = false;
      draggedRow.classList.add('is-dragging');
      if (handle.setPointerCapture) {
        try { handle.setPointerCapture(event.pointerId); } catch (error) {}
      }
      event.preventDefault();
    });

    container.addEventListener('pointermove', function (event) {
      if (!draggedRow || activePointerId !== event.pointerId) return;
      if (Math.abs(event.clientY - pointerStartY) > 4) pointerMoved = true;
      if (!pointerMoved) return;
      var underPointer = document.elementFromPoint(event.clientX, event.clientY);
      var target = underPointer && underPointer.closest('[data-order-row="' + listKey + '"]');
      if (!target || target === draggedRow || !container.contains(target)) return;
      var rect = target.getBoundingClientRect();
      var after = event.clientY > rect.top + rect.height / 2;
      if (after) {
        if (target.nextElementSibling !== draggedRow) container.insertBefore(draggedRow, target.nextElementSibling);
      } else if (draggedRow.nextElementSibling !== target) {
        container.insertBefore(draggedRow, target);
      }
    });

    container.addEventListener('pointerup', function (event) {
      if (activePointerId !== event.pointerId) return;
      finishPointerReorder(true);
    });
    container.addEventListener('pointercancel', function (event) {
      if (activePointerId !== event.pointerId) return;
      finishPointerReorder(false);
    });
    container.addEventListener('lostpointercapture', function (event) {
      if (activePointerId !== event.pointerId) return;
      finishPointerReorder(false);
    });
  }

  function resetHabitForm() {
    byId('habit-form').reset();
    byId('habit-id').value = '';
    editingHabitId = '';
    byId('habit-form-title').textContent = '＋ Tambah kebiasaan';
    byId('habit-save').textContent = 'Simpan kebiasaan';
    byId('habit-cancel-edit').hidden = true;
    document.querySelectorAll('input[name="habit-day"]').forEach(function (input) { input.checked = true; });
    byId('habit-visibility').value = 'PRIVATE';
    setHabitScope('PERSONAL');
    updateHabitScopeFields();
  }

  function editHabit(habit) {
    editingHabitId = habit.id;
    byId('habit-id').value = habit.id;
    byId('habit-name').value = habit.name;
    byId('habit-description').value = habit.description || '';
    byId('habit-category').value = habit.category;
    byId('habit-visibility').value = habit.visibility;
    setHabitScope(habit.scope || 'PERSONAL');
    updateHabitScopeFields();
    document.querySelectorAll('input[name="habit-day"]').forEach(function (input) {
      input.checked = (habit.frequencyDays || []).includes(Number(input.value));
    });
    byId('habit-form-title').textContent = 'Edit kebiasaan';
    byId('habit-save').textContent = 'Simpan perubahan';
    byId('habit-cancel-edit').hidden = false;
    byId('habit-create').open = true;
    byId('habit-name').scrollIntoView({ behavior: 'smooth', block: 'center' });
    byId('habit-name').focus();
  }

  document.querySelectorAll('.view-nav-button').forEach(function (button) {
    button.addEventListener('click', function () {
      var selected = button.getAttribute('data-view');
      document.querySelectorAll('.view-nav-button').forEach(function (item) {
        var active = item === button;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      byId('finance-view').hidden = selected !== 'finance';
      byId('habit-view').hidden = selected !== 'habits';
      if (selected === 'habits') loadHabitData();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  byId('habit-date').max = todayString();
  byId('habit-date').value = todayString();
  document.querySelectorAll('input[name="habit-scope"]').forEach(function (input) {
    input.addEventListener('change', updateHabitScopeFields);
  });
  updateHabitScopeFields();
  byId('habit-date').addEventListener('change', loadHabitData);
  byId('habit-refresh').addEventListener('click', loadHabitData);
  byId('habit-order-toggle').addEventListener('click', function () {
    habitOrderMode = !habitOrderMode;
    byId('habit-view').classList.toggle('is-order-mode', habitOrderMode);
    byId('habit-order-toggle').setAttribute('aria-pressed', habitOrderMode ? 'true' : 'false');
    byId('habit-order-toggle').textContent = habitOrderMode ? 'Selesai mengatur' : 'Atur urutan';
    setMessage('habit-message', habitOrderMode
      ? 'Mode pengurutan aktif. Geser ikon ≡ atau gunakan tombol naik/turun.'
      : 'Mode pengurutan selesai.', false);
  });
  byId('habit-cancel-edit').addEventListener('click', resetHabitForm);

  byId('habit-form').addEventListener('submit', function (event) {
    event.preventDefault();
    if (!data) return;
    var selectedDays = Array.prototype.map.call(
      document.querySelectorAll('input[name="habit-day"]:checked'),
      function (input) { return Number(input.value); }
    );
    if (!selectedDays.length) {
      setMessage('habit-message', 'Pilih minimal satu hari untuk kebiasaan ini.', true);
      return;
    }
    var payload = {
      id: editingHabitId,
      name: byId('habit-name').value.trim(),
      description: byId('habit-description').value.trim(),
      category: byId('habit-category').value,
      scope: selectedHabitScope(),
      frequencyDays: selectedDays,
      visibility: byId('habit-visibility').value
    };
    var requestFingerprint = Object.assign({}, payload);
    if (!editingHabitId) payload.requestId = requestIdFor('habit-create', requestFingerprint);
    var button = byId('habit-save');
    button.disabled = true;
    button.textContent = editingHabitId ? 'Menyimpan...' : 'Menambahkan...';
    rpc('saveHabit', payload).then(function () {
      clearRequestId('habit-create');
      resetHabitForm();
      byId('habit-create').open = false;
      button.disabled = false;
      setMessage('habit-message', '✓ Kebiasaan berhasil disimpan.', false);
      loadHabitData({ silent: true });
    }).catch(function (error) {
      button.disabled = false;
      button.textContent = editingHabitId ? 'Simpan perubahan' : 'Simpan kebiasaan';
      setMessage('habit-message', error.message || 'Kebiasaan belum berhasil disimpan.', true);
    });
  });

  setupHabitOrderList('habit-own-list', 'OWN');
  setupHabitOrderList('habit-shared-list', 'SHARED');
  setupHabitOrderList('habit-family-list', 'FAMILY');

  byId('habit-own-list').addEventListener('change', function (event) {
    var checkbox = event.target.closest('input[data-habit-check="personal"]');
    if (!checkbox) return;
    saveHabitCheck('personal', checkbox.getAttribute('data-id'), checkbox.checked);
  });

  byId('habit-own-list').addEventListener('click', function (event) {
    var button = event.target.closest('button[data-habit-action]');
    if (!button || !habitData) return;
    var id = button.getAttribute('data-id');
    var action = button.getAttribute('data-habit-action');
    var actionMenu = button.closest('.habit-actions-menu');
    if (actionMenu) actionMenu.open = false;
    var habit = (habitData.ownHabits || []).find(function (item) { return item.id === id; });
    if (!habit) return;
    if (action === 'edit') { editHabit(habit); return; }
    if (action === 'archive') {
      if (!window.confirm('Arsipkan kebiasaan ini? Riwayat pencapaiannya tetap disimpan, tetapi target tidak lagi muncul pada daftar harian.')) return;
      button.disabled = true;
      rpc('archiveHabit', { habitId: id }).then(function () {
        setMessage('habit-message', 'Kebiasaan diarsipkan. Riwayatnya tetap tersimpan.', false);
        loadHabitData({ silent: true });
      }).catch(function (error) {
        button.disabled = false;
        setMessage('habit-message', error.message || 'Kebiasaan belum berhasil diarsipkan.', true);
      });
    }
  });

  document.querySelectorAll('.type-button').forEach(function (button) {
    button.addEventListener('click', function () {
      if (editingTransactionId) return;
      var previousType = byId('type').value;
      if (previousType !== 'TRANSFER' && byId('category').value) {
        preferences.categories[previousType] = byId('category').value;
      }
      byId('type').value = button.getAttribute('data-type');
      updateTransactionFields();
      if (byId('type').value === 'TRANSFER' && byId('from').value === byId('to').value) {
        selectDifferentDestination();
      }
      setMessage('tx-message', '', false);
    });
  });

  byId('amount').addEventListener('input', function () {
    var formatted = formatRupiahInput(this.value);
    if (this.value !== formatted) this.value = formatted;
  });

  document.querySelectorAll('[data-amount]').forEach(function (button) {
    button.addEventListener('click', function () {
      byId('amount').value = formatRupiahInput(button.getAttribute('data-amount'));
      byId('amount').focus();
    });
  });

  byId('from').addEventListener('change', function () {
    if (byId('type').value === 'TRANSFER' && byId('from').value === byId('to').value) {
      selectDifferentDestination();
    }
    savePreferences();
  });
  byId('to').addEventListener('change', savePreferences);
  byId('category').addEventListener('change', function () {
    preferences.categories[byId('type').value] = byId('category').value;
    savePreferences();
  });

  byId('cancel-edit').addEventListener('click', function () {
    clearCorrectionMode();
    setMessage('tx-message', 'Koreksi dibatalkan. Transaksi lama tidak berubah.', false);
  });

  byId('tx-form').addEventListener('submit', function (event) {
    event.preventDefault();
    if (!data) return;

    var type = byId('type').value;
    var amount = parseRupiahInput(byId('amount').value);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      setMessage('tx-message', 'Masukkan nominal rupiah yang valid.', true);
      byId('amount').focus();
      return;
    }
    if ((type === 'EXPENSE' || type === 'TRANSFER') && !byId('from').value) {
      setMessage('tx-message', 'Pilih akun sumber dana.', true);
      return;
    }
    if ((type === 'INCOME' || type === 'TRANSFER') && !byId('to').value) {
      setMessage('tx-message', 'Pilih akun tujuan.', true);
      return;
    }
    if (type === 'TRANSFER' && byId('from').value === byId('to').value) {
      setMessage('tx-message', 'Akun asal dan tujuan harus berbeda.', true);
      return;
    }

    var payload = {
      type: type,
      amount: amount,
      date: byId('date').value || todayString(),
      fromAccountId: type === 'INCOME' ? '' : byId('from').value,
      toAccountId: type === 'EXPENSE' ? '' : byId('to').value,
      categoryId: type === 'TRANSFER' ? '' : byId('category').value,
      description: byId('description').value
    };

    var actionKey = editingTransactionId ? 'correct:' + editingTransactionId : 'create';
    var idempotencyFingerprint = Object.assign({}, payload);
    if (editingTransactionId) idempotencyFingerprint.transactionId = editingTransactionId;
    payload.requestId = requestIdFor(actionKey, idempotencyFingerprint);
    if (editingTransactionId) payload.transactionId = editingTransactionId;

    var button = byId('save');
    setTransactionFormBusy(true);
    byId('save-label').textContent = editingTransactionId ? 'Menyimpan koreksi...' : 'Menyimpan...';
    setMessage('tx-message', '', false);
    savePreferences();

    var action = editingTransactionId ? 'correctTransaction' : 'createTransaction';
    rpc(action, payload).then(function () {
      clearRequestId(actionKey);
      var wasCorrection = Boolean(editingTransactionId);
      if (wasCorrection) clearCorrectionMode();
      else {
        byId('amount').value = '';
        byId('description').value = '';
        byId('date').value = todayString();
      }
      historyPage = 1;
      byId('save-label').textContent = 'Catat transaksi';
      setTransactionFormBusy(false);
      byId('amount').focus();
      refreshAfterLedgerChange(wasCorrection ?
        '✓ Koreksi tersimpan. Transaksi lama tetap tercatat dengan jejak pembalik.' :
        '✓ Tersimpan. Saldo dan riwayat sedang diperbarui.');
    }).catch(function (error) {
      byId('save-label').textContent = editingTransactionId ? 'Simpan koreksi' : 'Catat transaksi';
      setTransactionFormBusy(false);
      setMessage('tx-message', error.message || 'Transaksi belum berhasil disimpan.', true);
    });
  });

  byId('receivable-customer-select').addEventListener('change', function () {
    var customer = (data && data.customers || []).find(function (item) { return item.id === this.value; }, this);
    if (customer) {
      byId('receivable-customer').value = customer.name;
      byId('receivable-whatsapp').value = customer.whatsapp;
    }
  });

  byId('customer-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var payload = {
      customerName: byId('customer-name').value.trim(),
      whatsapp: byId('customer-whatsapp').value.trim(),
      notes: byId('customer-notes').value.trim()
    };
    var button = byId('customer-save');
    button.disabled = true;
    button.textContent = 'Menyimpan...';
    setMessage('customer-message', '', false);
    rpc('createCustomer', payload).then(function () {
      byId('customer-form').reset();
      setMessage('customer-message', '✓ Pelanggan tersimpan di database.', false);
      return loadReceivableData(true);
    }).catch(function (error) {
      setMessage('customer-message', error.message || 'Pelanggan belum berhasil disimpan.', true);
    }).finally(function () {
      button.disabled = false;
      button.textContent = 'Simpan pelanggan';
    });
  });

  byId('receivable-date').value = todayString();
  byId('receivable-form').addEventListener('submit', function (event) {
    event.preventDefault();
    if (!data) return;
    var payload = {
      customerId: byId('receivable-customer-select').value,
      customerName: byId('receivable-customer').value.trim(),
      whatsapp: byId('receivable-whatsapp').value.trim(),
      amount: Number(byId('receivable-amount').value),
      date: byId('receivable-date').value || todayString(),
      description: byId('receivable-description').value.trim()
    };
    if (!Number.isSafeInteger(payload.amount) || payload.amount <= 0) {
      setMessage('receivable-message', 'Masukkan nominal penjualan yang valid.', true);
      return;
    }
    payload.requestId = requestIdFor('receivable-create', payload);
    var button = byId('receivable-save');
    button.disabled = true;
    button.textContent = 'Menyimpan...';
    setMessage('receivable-message', '', false);
    rpc('createReceivableSale', payload).then(function () {
      clearRequestId('receivable-create');
      byId('receivable-form').reset();
      byId('receivable-date').value = todayString();
      setMessage('receivable-message', '✓ Piutang tersimpan. Belum ada pemasukan atau perubahan saldo kas.', false);
      return loadReceivableData(true).catch(function () {
        setMessage('receivable-message', '✓ Piutang tersimpan. Data belum termuat ulang; tekan Perbarui.', false);
      });
    }).catch(function (error) {
      setMessage('receivable-message', error.message || 'Piutang belum berhasil disimpan.', true);
    }).finally(function () {
      button.disabled = false;
      button.textContent = 'Simpan piutang';
    });
  });

  byId('receivable-list').addEventListener('submit', function (event) {
    var form = event.target.closest('form[data-receivable-payment]');
    if (!form) return;
    event.preventDefault();
    var receivableId = form.getAttribute('data-receivable-payment');
    var amount = Number(form.querySelector('[name="amount"]').value);
    var accountId = form.querySelector('[name="accountId"]').value;
    if (!Number.isSafeInteger(amount) || amount <= 0 || !accountId) {
      window.alert('Periksa nominal dan akun penerima pembayaran.');
      return;
    }
    var payload = { receivableId: receivableId, amount: amount, accountId: accountId, date: todayString() };
    var actionKey = 'receivable-payment:' + receivableId;
    payload.requestId = requestIdFor(actionKey, payload);
    var button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    button.textContent = 'Menyimpan...';
    rpc('recordReceivablePayment', payload).then(function () {
      clearRequestId(actionKey);
      setMessage('receivable-message', '✓ Pembayaran dicatat sebagai pemasukan dan saldo akun penerima bertambah.', false);
      return loadDashboard({ silent: true }).catch(function () {
        setMessage('receivable-message', '✓ Pembayaran tersimpan. Data belum termuat ulang; tekan Perbarui.', false);
      });
    }).catch(function (error) {
      button.disabled = false;
      button.textContent = 'Simpan pembayaran';
      setMessage('receivable-message', error.message || 'Pembayaran belum berhasil disimpan.', true);
    });
  });

  byId('history-filter').addEventListener('submit', function (event) {
    event.preventDefault();
    historyPage = 1;
    loadTransactionHistory(true);
  });

  byId('history-reset').addEventListener('click', function () {
    byId('history-filter').reset();
    historyPage = 1;
    loadTransactionHistory(true);
  });

  byId('history-prev').addEventListener('click', function () {
    if (historyPage > 1) {
      historyPage -= 1;
      loadTransactionHistory(true);
    }
  });

  byId('history-next').addEventListener('click', function () {
    if (historyAttempt && historyAttempt.hasNext) {
      historyPage += 1;
      loadTransactionHistory(true);
    }
  });

  byId('history-list').addEventListener('click', function (event) {
    var button = event.target.closest('button[data-action]');
    if (!button || !historyAttempt) return;
    var transactionId = button.getAttribute('data-id');
    var row = (historyAttempt.items || []).find(function (item) {
      return item.transactionId === transactionId;
    });
    if (!row) return;

    if (button.getAttribute('data-action') === 'correct') {
      setCorrectionMode(row);
      return;
    }

    if (button.getAttribute('data-action') === 'cancel') {
      var okay = window.confirm('Batalkan transaksi ini? Saldo akan disesuaikan dengan transaksi pembalik dan catatan lama tetap disimpan.');
      if (!okay) return;
      button.disabled = true;
      var cancelPayload = { transactionId: transactionId, reason: 'Dibatalkan melalui aplikasi' };
      cancelPayload.requestId = requestIdFor('cancel:' + transactionId, cancelPayload);
      rpc('cancelTransaction', cancelPayload).then(function () {
        clearRequestId('cancel:' + transactionId);
        setMessage('history-message', '✓ Transaksi berhasil dibatalkan. Catatan lama tetap tersimpan.', false);
        historyPage = 1;
        return loadDashboard({ silent: true });
      }).catch(function (error) {
        button.disabled = false;
        setMessage('history-message', error.message || 'Transaksi belum berhasil dibatalkan.', true);
      });
    }
  });

  byId('refresh').addEventListener('click', function () {
    loadDashboard({ refreshSupplemental: true }).catch(function () {});
  });

  byId('goal-form').addEventListener('submit', function (event) {
    event.preventDefault();
    if (!data) return;
    var button = byId('goal-save');
    button.disabled = true;
    button.textContent = 'Membuat...';
    setMessage('goal-message', '', false);
    rpc('createSavingGoal', {
      name: byId('goal-name').value,
      targetAmount: Number(byId('goal-target').value || 0),
      targetDate: byId('goal-date').value
    }).then(function () {
      byId('goal-form').reset();
      button.textContent = 'Buat tujuan';
      button.disabled = false;
      setMessage('goal-message', '✓ Tujuan tabungan berhasil dibuat.', false);
      loadDashboard({ silent: true }).catch(function () {
        setMessage('goal-message', '✓ Tujuan tersimpan. Tekan Perbarui untuk memuat saldo terbaru.', false);
      });
    }).catch(function (error) {
      button.textContent = 'Buat tujuan';
      button.disabled = false;
      setMessage('goal-message', error.message || 'Tujuan belum berhasil dibuat.', true);
    });
  });


  byId('habit-family-list').addEventListener('change', function (event) {
    var checkbox = event.target.closest('input[data-habit-check="family"]');
    if (!checkbox) return;
    saveHabitCheck('family', checkbox.getAttribute('data-id'), checkbox.checked);
  });

  byId('habit-family-list').addEventListener('click', function (event) {
    var button = event.target.closest('button[data-family-action]');
    if (!button || !habitData) return;
    var id = button.getAttribute('data-id');
    var action = button.getAttribute('data-family-action');
    var actionMenu = button.closest('.habit-actions-menu');
    if (actionMenu) actionMenu.open = false;
    var habit = (habitData.familyHabits || []).find(function (item) { return item.id === id; });
    if (!habit) return;
    if (action === 'edit') { if (!habit.createdByMe) return; editHabit(habit); return; }
    if (action === 'archive') {
      if (!habit.createdByMe) return;
      if (!window.confirm('Arsipkan target bersama ini? Riwayat pencapaian Suami dan Istri tetap disimpan.')) return;
      button.disabled = true;
      rpc('archiveHabit', { habitId: id }).then(function () {
        setMessage('habit-message', 'Target bersama diarsipkan. Riwayatnya tetap tersimpan.', false);
        loadHabitData({ silent: true });
      }).catch(function (error) {
        button.disabled = false;
        setMessage('habit-message', error.message || 'Target belum berhasil diarsipkan.', true);
      });
    }
  });



  // Email/password login; force replacement of the initial password on first use.
  byId('login-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var button = byId('login-submit');
    var message = byId('login-message');
    var email = byId('login-email').value.trim().toLowerCase();
    var password = byId('login-password').value;
    button.disabled = true;
    message.textContent = 'Memeriksa akun...';
    message.classList.remove('is-error');
    rpc('loginWithPassword', { email: email, password: password }).then(function (result) {
      if (!result || !result.token) throw new Error('Sesi masuk tidak berhasil dibuat. Coba lagi.');
      byId('login-password').value = '';
      if (result.mustChangePassword) {
        authToken = String(result.token || '');
        byId('login-form').hidden = true;
        byId('password-change-wrap').hidden = false;
        byId('password-change-message').textContent = 'Silakan buat kata sandi baru untuk keamanan akun.';
        byId('new-password').focus();
        return;
      }
      saveAuthToken(result.token);
      showApplicationScreen();
      byId('profile').textContent = 'Membuka data keluarga...';
      setConnection('Membuka aplikasi', 'Memuat saldo dan akun keluarga...', '');
      message.textContent = 'Berhasil masuk. Memuat data keluarga...';
      return loadDashboard();
    }).catch(function (error) {
      message.textContent = error.message || 'Login belum berhasil.';
      message.classList.add('is-error');
      if (String(error.message || '').indexOf('SESSION_INVALID:') >= 0) clearAuthToken();
    }).finally(function () { button.disabled = false; });
  });

  byId('password-change-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var nextPassword = byId('new-password').value;
    var confirmation = byId('confirm-password').value;
    var message = byId('password-change-message');
    var button = byId('password-change-submit');
    if (nextPassword.length < 8) {
      message.textContent = 'Kata sandi baru minimal 8 karakter.';
      message.classList.add('is-error');
      return;
    }
    if (nextPassword !== confirmation) {
      message.textContent = 'Ulangi kata sandi dengan benar; kedua isian belum sama.';
      message.classList.add('is-error');
      return;
    }
    button.disabled = true;
    message.textContent = 'Menyimpan kata sandi baru...';
    message.classList.remove('is-error');
    rpc('changePassword', { newPassword: nextPassword }).then(function () {
      saveAuthToken(authToken);
      byId('new-password').value = '';
      byId('confirm-password').value = '';
      byId('password-change-wrap').hidden = true;
      byId('login-form').hidden = false;
      message.textContent = 'Kata sandi berhasil diperbarui. Memuat data keluarga...';
      return loadDashboard();
    }).catch(function (error) {
      message.textContent = error.message || 'Kata sandi belum berhasil diperbarui.';
      message.classList.add('is-error');
    }).finally(function () { button.disabled = false; });
  });

  byId('logout-app').addEventListener('click', function () {
    var button = this;
    button.disabled = true;
    rpc('logout', {}).catch(function () {}).finally(function () {
      clearAuthToken();
      data = null;
      showLoginScreen('Anda sudah keluar dari aplikasi. Masuk kembali menggunakan email dan kata sandi.', false);
      byId('login-form').hidden = false;
      byId('password-change-wrap').hidden = true;
      byId('login-form').reset();
      byId('password-change-form').reset();
      byId('login-submit').textContent = 'Masuk';
      button.disabled = false;
    });
  });

  // Progressive Web App installation. The financial data still syncs to GAS online.
  (function setupInstallSupport() {
    var installButton = byId('install-app');
    var deferredPrompt = null;
    if (!installButton) return;

    var isStandalone = window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.navigator.standalone === true;
    installButton.hidden = isStandalone;

    window.addEventListener('beforeinstallprompt', function (event) {
      event.preventDefault();
      deferredPrompt = event;
      installButton.textContent = 'Pasang aplikasi';
      installButton.hidden = false;
    });

    installButton.addEventListener('click', function () {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        deferredPrompt.userChoice.then(function (choice) {
          if (choice && choice.outcome === 'accepted') installButton.hidden = true;
          deferredPrompt = null;
        }).catch(function () { deferredPrompt = null; });
        return;
      }

      var ua = String(navigator.userAgent || '');
      var isAppleMobile = /iphone|ipad|ipod/i.test(ua);
      window.alert(isAppleMobile
        ? 'Untuk memasang aplikasi: tekan tombol Bagikan di Safari, lalu pilih Tambahkan ke Layar Utama.'
        : 'Untuk memasang aplikasi: buka menu Chrome (⋮), lalu pilih Instal aplikasi atau Tambahkan ke layar utama.');
    });

    window.addEventListener('appinstalled', function () {
      installButton.hidden = true;
      deferredPrompt = null;
    });
  })();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      // Registration is non-blocking. The browser performs normal update checks;
      // do not force an extra network round-trip on every app opening.
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
        .catch(function () {
          // The app remains usable online even when service workers are unavailable.
        });
    });
  }

  if (!backendUrlIsValid) {
    showLoginScreen('Alamat backend belum dikonfigurasi. Hubungi admin aplikasi.', true);
    setConnection('Backend belum dikonfigurasi', 'Periksa URL Web App GAS di assets/config.js.', 'error');
    byId('profile').textContent = 'Backend belum dikonfigurasi';
    byId('save').disabled = true;
    byId('goal-save').disabled = true;
    byId('refresh').disabled = true;
  } else {
    byId('backend-link').hidden = true;
    byId('type').value = preferences.type;
    byId('date').value = todayString();
    updateTypeButtons();
    if (authToken) {
      // Open the app shell immediately for a remembered session. The server
      // validates the token in the background; an expired session returns to login.
      showApplicationScreen();
      byId('profile').textContent = 'Membuka data keluarga...';
      setConnection('Membuka aplikasi', 'Memulihkan sesi dan memuat data terbaru...', '');
      loadDashboard().catch(function () {});
    } else {
      setConnection('Siap terhubung', 'Masuk untuk menyinkronkan data keluarga.', '');
      showLoginScreen('Masuk menggunakan email dan kata sandi akun keluarga.', false);
    }
  }
})();

(function () {
  'use strict';

  var NAMESPACE = 'KEUANGAN_KELUARGA';
  var config = window.KK_CONFIG || {};
  var backendUrl = String(config.backendUrl || '').trim();
  var backendUrlIsValid = /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec(?:\?.*)?$/.test(backendUrl);
  var frame = document.getElementById('gas-bridge');
  var bridgeOrigin = '';
  var bridgeWindow = null;
  var bridgeNonce = createBridgeNonce();
  var requestNumber = 0;
  var pending = new Map();
  var readyWaiters = [];
  var data = null;
  var historyPage = 1;
  var historyPageSize = 20;
  var historyAttempt = null;
  var editingTransactionId = '';
  var requestAttempts = {};
  var preferences = readPreferences();

  function createBridgeNonce() {
    var bytes = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (var i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.prototype.map.call(bytes, function (value) {
      return value.toString(16).padStart(2, '0');
    }).join('');
  }

  function withBridgeNonce(url, nonce) {
    return url + (url.indexOf('?') === -1 ? '?' : '&') +
      'bridgeNonce=' + encodeURIComponent(nonce);
  }

  function byId(id) { return document.getElementById(id); }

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

  function isGoogleBridgeOrigin(origin) {
    try {
      var url = new URL(origin);
      return url.protocol === 'https:' &&
        (url.hostname === 'script.google.com' || url.hostname.endsWith('.googleusercontent.com'));
    } catch (error) {
      return false;
    }
  }

  window.addEventListener('message', function (event) {
    if (!frame || !isGoogleBridgeOrigin(event.origin)) return;
    var message = event.data;
    if (!message || message.namespace !== NAMESPACE || message.nonce !== bridgeNonce) return;

    if (message.type === 'READY') {
      if (bridgeWindow && bridgeWindow !== event.source) return;
      bridgeWindow = event.source;
      bridgeOrigin = event.origin;
      setConnection('Terhubung ke backend', 'Memeriksa izin akun Google...', 'online');
      readyWaiters.splice(0).forEach(function (waiter) {
        clearTimeout(waiter.timer);
        waiter.resolve();
      });
      return;
    }

    if (message.type !== 'RESPONSE' || event.source !== bridgeWindow ||
        event.origin !== bridgeOrigin) return;
    var task = pending.get(message.id);
    if (!task) return;
    clearTimeout(task.timer);
    pending.delete(message.id);
    if (message.ok) task.resolve(message.result);
    else task.reject(new Error(message.error || 'Backend menolak permintaan.'));
  });

  function waitForBridge() {
    if (bridgeWindow) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var waiter = { resolve: resolve, reject: reject, timer: null };
      waiter.timer = setTimeout(function () {
        readyWaiters = readyWaiters.filter(function (item) { return item !== waiter; });
        reject(new Error('Jembatan GAS belum mengirim sinyal siap. Periksa deployment backend.'));
      }, 18000);
      readyWaiters.push(waiter);
    });
  }

  function rpc(method, payload) {
    return waitForBridge().then(function () {
      return new Promise(function (resolve, reject) {
        requestNumber += 1;
        var id = 'req-' + Date.now() + '-' + requestNumber;
        var timer = setTimeout(function () {
          pending.delete(id);
          reject(new Error('Backend belum memberi jawaban. Periksa riwayat sebelum mencoba ulang.'));
        }, 30000);
        pending.set(id, { resolve: resolve, reject: reject, timer: timer });
        bridgeWindow.postMessage({
          namespace: NAMESPACE,
          nonce: bridgeNonce,
          type: 'REQUEST',
          id: id,
          method: method,
          payload: payload || {}
        }, bridgeOrigin);
      });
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

  function renderHistory(response) {
    var items = response.items || [];
    byId('history-count').textContent = response.total + ' transaksi';
    byId('history-page-info').textContent = 'Halaman ' + response.page + ' dari ' + response.totalPages;
    byId('history-prev').disabled = !response.hasPrevious;
    byId('history-next').disabled = !response.hasNext;

    var html = items.map(function (row) {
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
      if (row.canModify) {
        actions = '<div class="history-actions">' +
          '<button type="button" data-action="correct" data-id="' + escapeHtml(row.transactionId) + '">Koreksi</button>' +
          '<button type="button" class="danger" data-action="cancel" data-id="' + escapeHtml(row.transactionId) + '">Batalkan</button>' +
          '</div>';
      }

      return '<article class="history-entry">' +
        '<div class="history-entry-top">' +
          '<div class="history-entry-title"><strong>' + escapeHtml(title) + '</strong>' +
          '<small class="history-entry-meta">' + escapeHtml(row.typeLabel) + ' · ' + escapeHtml(details) +
          (row.createdAt ? '<br>Dicatat: ' + escapeHtml(row.createdAt) : '') + '</small>' + badge + '</div>' +
          '<b class="history-entry-amount ' + amountClass + '">' + amountPrefix + money(row.amount) + '</b>' +
        '</div>' + actions +
      '</article>';
    }).join('');

    byId('history-list').innerHTML = html || '<p class="empty-state history-empty">Tidak ada transaksi yang cocok dengan filter ini.</p>';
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

  function loadTransactionHistory() {
    if (!data) return Promise.resolve();
    setMessage('history-message', 'Memuat riwayat...', false);
    return rpc('getTransactionHistory', getHistoryFilters()).then(function (result) {
      historyAttempt = result;
      renderHistory(result);
      setMessage('history-message', '', false);
    }).catch(function (error) {
      setMessage('history-message', error.message || 'Riwayat belum berhasil dimuat.', true);
      byId('history-list').innerHTML = '<p class="empty-state">Riwayat belum dapat dimuat. Coba tekan Perbarui.</p>';
    });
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
    data = dataFromServer;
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

    populateHistoryFilters();

    byId('goals').innerHTML = (data.savingGoals || []).map(function (goal) {
      var percent = goal.targetAmount > 0 ? Math.min(100, Math.round(goal.balance / goal.targetAmount * 100)) : 0;
      return '<article class="goal-item"><strong>' + escapeHtml(goal.name) +
        '</strong><small>' + money(goal.balance) + ' terkumpul dari ' +
        money(goal.targetAmount) + (goal.targetAmount > 0 ? ' · ' + percent + '%' : '') + '</small></article>';
    }).join('') || '<p class="empty-state">Belum ada tujuan tabungan.</p>';

    byId('save').disabled = false;
    byId('goal-save').disabled = false;
    byId('refresh').disabled = false;
    setConnection('Aplikasi siap digunakan', 'Akun Google terverifikasi dan data keluarga berhasil dimuat.', 'online');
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
      return loadTransactionHistory();
    }).catch(function (error) {
      if (!opts.silent) {
        setConnection('Belum dapat memuat data', error.message, 'error');
        byId('profile').textContent = 'Koneksi backend bermasalah';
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

  byId('history-filter').addEventListener('submit', function (event) {
    event.preventDefault();
    historyPage = 1;
    loadTransactionHistory();
  });

  byId('history-reset').addEventListener('click', function () {
    byId('history-filter').reset();
    historyPage = 1;
    loadTransactionHistory();
  });

  byId('history-prev').addEventListener('click', function () {
    if (historyPage > 1) {
      historyPage -= 1;
      loadTransactionHistory();
    }
  });

  byId('history-next').addEventListener('click', function () {
    if (historyAttempt && historyAttempt.hasNext) {
      historyPage += 1;
      loadTransactionHistory();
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
    loadDashboard().catch(function () {});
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

  if (!backendUrlIsValid) {
    setConnection('Backend belum dikonfigurasi', 'Isi assets/config.js dengan URL Web App GAS yang berakhiran /exec.', 'error');
    byId('profile').textContent = 'Menunggu URL backend';
    byId('save').disabled = true;
    byId('goal-save').disabled = true;
    byId('refresh').disabled = true;
  } else {
    byId('backend-link').href = backendUrl + (backendUrl.indexOf('?') === -1 ? '?setup=1' : '&setup=1');
    byId('backend-link').hidden = false;
    byId('type').value = preferences.type;
    byId('date').value = todayString();
    updateTypeButtons();
    frame.src = withBridgeNonce(backendUrl, bridgeNonce);
    setConnection('Menghubungkan ke Google Apps Script', 'Menunggu jembatan backend mengirim sinyal siap...', '');
    loadDashboard().catch(function () {});
  }
})();

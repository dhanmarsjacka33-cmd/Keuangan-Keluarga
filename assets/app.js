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
  var historyExpanded = false;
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
  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char];
    });
  }
  function money(value) {
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(value || 0));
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
        reject(new Error('Jembatan GAS belum mengirim sinyal siap. Pastikan Bridge.html versi terbaru sudah dipasang di Apps Script dan deployment sudah diperbarui.'));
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
          reject(new Error('Backend tidak merespons dalam batas waktu. Coba muat ulang halaman.'));
        }, 25000);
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

  function renderHistory(rows) {
    var list = rows || [];
    var visible = historyExpanded ? list : list.slice(0, 5);
    var labels = {
      INCOME: 'Pemasukan',
      EXPENSE: 'Pengeluaran',
      TRANSFER: 'Transfer',
      OPENING_BALANCE: 'Saldo awal'
    };
    byId('history').innerHTML = visible.map(function (row) {
      var route = row.fromAccountName || '';
      if (row.type === 'TRANSFER') route += ' → ';
      route += row.toAccountName || '';
      return '<article class="history-item"><div><strong>' +
        escapeHtml(row.description || labels[row.type] || row.type) +
        '</strong><small>' + escapeHtml(labels[row.type] || row.type) + ' · ' +
        escapeHtml(row.date) + (route ? '<br>' + escapeHtml(route) : '') +
        '</small></div><b>' + money(row.amount) + '</b></article>';
    }).join('') || '<p class="empty-state">Belum ada transaksi.</p>';

    var toggle = byId('history-toggle');
    toggle.hidden = list.length <= 5;
    toggle.textContent = historyExpanded ? 'Tampilkan lebih sedikit' : 'Tampilkan semua (' + list.length + ')';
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

    var options = (data.accounts || []).map(function (account) {
      return '<option value="' + escapeHtml(account.id) + '">' + escapeHtml(account.name) +
        ' · ' + money(account.balance) + '</option>';
    }).join('');
    byId('from').innerHTML = options;
    byId('to').innerHTML = options;
    if ((data.accounts || []).some(function (account) { return account.id === previousFrom; })) {
      byId('from').value = previousFrom;
    } else if ((data.accounts || []).length) {
      byId('from').value = data.accounts[0].id;
    }
    if ((data.accounts || []).some(function (account) { return account.id === previousTo; })) {
      byId('to').value = previousTo;
    } else if ((data.accounts || []).length > 1) {
      byId('to').value = data.accounts[1].id;
    } else if ((data.accounts || []).length) {
      byId('to').value = data.accounts[0].id;
    }

    updateTransactionFields();
    if (byId('type').value === 'TRANSFER' && byId('from').value === byId('to').value) {
      selectDifferentDestination();
    }

    byId('goals').innerHTML = (data.savingGoals || []).map(function (goal) {
      return '<article class="goal-item"><strong>' + escapeHtml(goal.name) +
        '</strong><small>' + money(goal.balance) + ' terkumpul dari ' +
        money(goal.targetAmount) + '</small></article>';
    }).join('') || '<p class="empty-state">Belum ada tujuan tabungan.</p>';

    renderHistory(data.recentTransactions || []);
    byId('save').disabled = false;
    byId('goal-save').disabled = false;
    byId('refresh').disabled = false;
    setConnection('Aplikasi siap digunakan', 'Akun Google terverifikasi dan data keluarga berhasil dimuat.', 'online');
    savePreferences();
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
    var previousCategoryType = categorySelect.getAttribute('data-type') || '';
    if (previousCategoryType === type && categorySelect.value) {
      preferences.categories[type] = categorySelect.value;
    }
    var oldCategory = preferences.categories[type] || '';
    byId('from-wrap').hidden = type === 'INCOME';
    byId('to-wrap').hidden = type === 'EXPENSE';
    byId('category-wrap').hidden = type === 'TRANSFER';
    byId('from-label').textContent = type === 'TRANSFER' ? 'Pindahkan uang dari' : 'Uang diambil dari';
    byId('to-label').textContent = type === 'TRANSFER' ? 'Pindahkan uang ke' : 'Uang masuk ke';
    categorySelect.innerHTML = (data.categories || []).filter(function (category) {
      return category.type === type;
    }).map(function (category) {
      return '<option value="' + escapeHtml(category.id) + '">' + escapeHtml(category.name) + '</option>';
    }).join('');
    if (Array.prototype.some.call(categorySelect.options, function (option) { return option.value === oldCategory; })) {
      categorySelect.value = oldCategory;
    }
    categorySelect.setAttribute('data-type', type);
    updateTypeButtons();
    savePreferences();
  }

  function loadDashboard(options) {
    var opts = options || {};
    if (!opts.silent) {
      setConnection('Mengambil data keluarga', 'Memperbarui saldo dan riwayat transaksi...', '');
      byId('refresh').disabled = true;
    }
    return rpc('getBootstrapData').then(render).catch(function (error) {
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

  document.querySelectorAll('.type-button').forEach(function (button) {
    button.addEventListener('click', function () {
      var previousType = byId('type').value;
      var nextType = button.getAttribute('data-type');
      if (previousType !== 'TRANSFER' && byId('category').value) {
        preferences.categories[previousType] = byId('category').value;
      }
      byId('type').value = nextType;
      updateTransactionFields();
      if (nextType === 'TRANSFER' && byId('from').value === byId('to').value) {
        selectDifferentDestination();
      }
      savePreferences();
      setMessage('tx-message', '', false);
    });
  });

  document.querySelectorAll('[data-amount]').forEach(function (button) {
    button.addEventListener('click', function () {
      byId('amount').value = button.getAttribute('data-amount');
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

  byId('history-toggle').addEventListener('click', function () {
    historyExpanded = !historyExpanded;
    renderHistory(data ? data.recentTransactions : []);
  });

  byId('refresh').addEventListener('click', function () {
    loadDashboard().catch(function () {});
  });

  byId('tx-form').addEventListener('submit', function (event) {
    event.preventDefault();
    if (!data) return;

    var type = byId('type').value;
    var amount = Number(byId('amount').value);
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
    var button = byId('save');
    button.disabled = true;
    byId('save-label').textContent = 'Menyimpan...';
    setMessage('tx-message', '', false);
    savePreferences();

    rpc('createTransaction', payload).then(function () {
      byId('amount').value = '';
      byId('description').value = '';
      byId('date').value = todayString();
      byId('save-label').textContent = 'Catat transaksi';
      button.disabled = false;
      setMessage('tx-message', '✓ Tersimpan. Saldo sedang diperbarui.', false);
      byId('amount').focus();

      loadDashboard({ silent: true }).then(function () {
        setMessage('tx-message', '✓ Tersimpan.', false);
      }).catch(function () {
        setMessage('tx-message', '✓ Transaksi tersimpan. Saldo belum berhasil diperbarui; tekan Perbarui.', false);
      });
    }).catch(function (error) {
      byId('save-label').textContent = 'Catat transaksi';
      button.disabled = false;
      setMessage('tx-message', error.message || 'Transaksi belum berhasil disimpan.', true);
    });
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

(function () {
  'use strict';

  var NAMESPACE = 'KEUANGAN_KELUARGA';
  var config = window.KK_CONFIG || {};
  var backendUrl = String(config.backendUrl || '').trim();
  var backendUrlIsValid = /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec(?:\?.*)?$/.test(backendUrl);
  var frame = document.getElementById('gas-bridge');
  var bridgeOrigin = '';
  var requestNumber = 0;
  var pending = new Map();
  var readyWaiters = [];
  var data = null;

  function byId(id) { return document.getElementById(id); }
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
  function sendHello() {
    if (frame && frame.contentWindow) {
      frame.contentWindow.postMessage({ namespace: NAMESPACE, type: 'HELLO' }, '*');
    }
  }

  window.addEventListener('message', function (event) {
    if (!frame || event.source !== frame.contentWindow || !isGoogleBridgeOrigin(event.origin)) return;
    var message = event.data;
    if (!message || message.namespace !== NAMESPACE) return;

    if (message.type === 'READY') {
      bridgeOrigin = event.origin;
      setConnection('Terhubung ke backend', 'Memeriksa izin akun Google...', 'online');
      readyWaiters.splice(0).forEach(function (waiter) {
        clearTimeout(waiter.timer);
        waiter.resolve();
      });
      return;
    }

    if (message.type !== 'RESPONSE' || event.origin !== bridgeOrigin) return;
    var task = pending.get(message.id);
    if (!task) return;
    clearTimeout(task.timer);
    pending.delete(message.id);
    if (message.ok) task.resolve(message.result);
    else task.reject(new Error(message.error || 'Backend menolak permintaan.'));
  });

  function waitForBridge() {
    if (bridgeOrigin) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var waiter = { resolve: resolve, reject: reject, timer: null };
      waiter.timer = setTimeout(function () {
        readyWaiters = readyWaiters.filter(function (item) { return item !== waiter; });
        reject(new Error('Jembatan GAS belum merespons. Periksa URL deployment dan autentikasi Google.'));
      }, 18000);
      readyWaiters.push(waiter);
      sendHello();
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
        frame.contentWindow.postMessage({
          namespace: NAMESPACE,
          type: 'REQUEST',
          id: id,
          method: method,
          payload: payload || {}
        }, bridgeOrigin);
      });
    });
  }

  function render(dataFromServer) {
    data = dataFromServer;
    var dashboard = data.dashboard || {};
    byId('profile').textContent = (data.profile.displayName || data.profile.email) + ' · ' + data.profile.email;
    byId('wealth').textContent = money(dashboard.totalWealth);
    byId('income').textContent = money(dashboard.monthIncome);
    byId('expense').textContent = money(dashboard.monthExpense);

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
    updateTransactionFields();

    byId('goals').innerHTML = (data.savingGoals || []).map(function (goal) {
      return '<article class="goal-item"><strong>' + escapeHtml(goal.name) +
        '</strong><small>' + money(goal.balance) + ' terkumpul dari ' +
        money(goal.targetAmount) + '</small></article>';
    }).join('') || '<p class="empty-state">Belum ada tujuan tabungan.</p>';

    var labels = { INCOME: 'Pemasukan', EXPENSE: 'Pengeluaran', TRANSFER: 'Transfer', OPENING_BALANCE: 'Saldo awal' };
    byId('history').innerHTML = (data.recentTransactions || []).map(function (row) {
      var route = row.fromAccountName || '';
      if (row.type === 'TRANSFER') route += ' → ';
      route += row.toAccountName || '';
      return '<article class="history-item"><div><strong>' +
        escapeHtml(row.description || labels[row.type] || row.type) +
        '</strong><small>' + escapeHtml(labels[row.type] || row.type) + ' · ' +
        escapeHtml(row.date) + (route ? '<br>' + escapeHtml(route) : '') +
        '</small></div><b>' + money(row.amount) + '</b></article>';
    }).join('') || '<p class="empty-state">Belum ada transaksi.</p>';

    byId('save').disabled = false;
    byId('goal-save').disabled = false;
    byId('refresh').disabled = false;
    setConnection('Aplikasi siap digunakan', 'Akun Google terverifikasi oleh backend.', 'online');
  }

  function loadDashboard() {
    setConnection('Mengambil data keluarga', 'Meminta ringkasan dari Google Apps Script...', '');
    return rpc('getBootstrapData').then(render).catch(function (error) {
      setConnection('Belum dapat memuat data', error.message, 'error');
      byId('profile').textContent = 'Akun belum terverifikasi';
      byId('save').disabled = true;
      byId('goal-save').disabled = true;
      byId('refresh').disabled = false;
      throw error;
    });
  }

  function updateTransactionFields() {
    if (!data) return;
    var type = byId('type').value;
    byId('from-wrap').hidden = type === 'INCOME';
    byId('to-wrap').hidden = type === 'EXPENSE';
    byId('category-wrap').hidden = type === 'TRANSFER';
    byId('category').innerHTML = (data.categories || []).filter(function (category) {
      return category.type === type;
    }).map(function (category) {
      return '<option value="' + escapeHtml(category.id) + '">' + escapeHtml(category.name) + '</option>';
    }).join('');
  }

  byId('type').addEventListener('change', updateTransactionFields);
  byId('refresh').addEventListener('click', function () {
    byId('refresh').disabled = true;
    loadDashboard().catch(function () {}).finally(function () {
      byId('refresh').disabled = false;
    });
  });

  byId('tx-form').addEventListener('submit', function (event) {
    event.preventDefault();
    if (!data) return;
    var type = byId('type').value;
    var payload = {
      type: type,
      amount: Number(byId('amount').value),
      date: byId('date').value,
      fromAccountId: type === 'INCOME' ? '' : byId('from').value,
      toAccountId: type === 'EXPENSE' ? '' : byId('to').value,
      categoryId: type === 'TRANSFER' ? '' : byId('category').value,
      description: byId('description').value
    };
    var button = byId('save');
    button.disabled = true;
    button.textContent = 'Menyimpan...';
    setMessage('tx-message', '', false);
    rpc('createTransaction', payload).then(function () {
      byId('amount').value = '';
      byId('description').value = '';
      setMessage('tx-message', 'Transaksi tersimpan.', false);
      return loadDashboard();
    }).catch(function (error) {
      setMessage('tx-message', error.message, true);
    }).finally(function () {
      button.textContent = 'Simpan transaksi';
      button.disabled = !data;
    });
  });

  byId('goal-form').addEventListener('submit', function (event) {
    event.preventDefault();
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
      setMessage('goal-message', 'Tujuan tabungan dibuat. Pindahkan dana melalui transaksi transfer.', false);
      return loadDashboard();
    }).catch(function (error) {
      setMessage('goal-message', error.message, true);
    }).finally(function () {
      button.textContent = 'Buat tujuan tabungan';
      button.disabled = !data;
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
    frame.addEventListener('load', sendHello);
    frame.src = backendUrl;
    byId('date').value = new Date().toLocaleDateString('en-CA');
    setConnection('Menghubungkan ke Google Apps Script', 'Jika Google meminta izin, selesaikan proses autentikasi lalu muat ulang halaman.', '');
    loadDashboard().catch(function () {});
  }
})();

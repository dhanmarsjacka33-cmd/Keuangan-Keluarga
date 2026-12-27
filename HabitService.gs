/**
 * Habit Keluarga
 * Private habits and their daily logs are only returned to their owner.
 * Shared habits are visible to both family accounts; only the owner can edit or mark them.
 */

const HABIT_CATEGORY_LABELS_ = Object.freeze({
  SPIRITUAL: 'Ibadah & spiritual',
  HEALTH: 'Kesehatan',
  GROWTH: 'Pengembangan diri',
  FAMILY: 'Keluarga',
  HOME: 'Rumah tangga',
  OTHER: 'Lainnya'
});

function getHabitData(payload) {
  const user = getCurrentUser_();
  const requestedDate = normalizeHabitDate_(payload && payload.date);
  const weekSeed = normalizeHabitDate_(payload && payload.weekStart || requestedDate);
  const seedParts = weekSeed.split('-').map(Number);
  const seedWeekday = new Date(seedParts[0], seedParts[1] - 1, seedParts[2]).getDay() || 7;
  const weekStart = addHabitDays_(weekSeed, 1 - seedWeekday);
  const weekDates = [];
  for (let i = 0; i < 7; i++) weekDates.push(addHabitDays_(weekStart, i));
  const weekEnd = weekDates[6];
  const date = requestedDate >= weekStart && requestedDate <= weekEnd ? requestedDate : weekStart;
  const activeUsers = getTableObjects_('USERS').filter(isActiveRow_);
  const ownProfile = activeUsers.find(r => String(r.email || '').toLowerCase() === user.email);
  if (!ownProfile) throw new Error('Profil pengguna belum terdaftar di tabel USERS. Hubungi admin keluarga.');

  const partnerProfile = activeUsers.find(r => String(r.email || '').toLowerCase() !== user.email) || null;
  const partnerEmail = partnerProfile ? String(partnerProfile.email || '').toLowerCase() : '';
  const partnerName = partnerProfile ? String(partnerProfile.display_name || 'Pasangan') : 'Pasangan';
  const familyMemberEmails = activeUsers.map(r => String(r.email || '').toLowerCase()).filter(Boolean);

  const allHabits = getTableObjects_('HABITS').filter(isActiveRow_);
  const visibleHabits = allHabits.filter(h => {
    const owner = String(h.owner_email || '').toLowerCase();
    const scope = String(h.habit_scope || 'PERSONAL').toUpperCase();
    return owner === user.email ||
      scope === 'FAMILY' ||
      (scope === 'PERSONAL' && owner !== user.email && String(h.visibility || '').toUpperCase() === 'SHARED');
  });
  const habitById = {};
  visibleHabits.forEach(h => { habitById[String(h.habit_id)] = h; });

  const visibleLogs = getTableObjects_('HABIT_LOGS').filter(log => {
    const habit = habitById[String(log.habit_id)];
    if (!habit || !String(log.habit_date || '').trim()) return false;
    const logDate = normalizeHabitDate_(log.habit_date);
    if (logDate < weekStart || logDate > weekEnd) return false;
    const logOwner = String(log.owner_email || '').toLowerCase();
    const habitOwner = String(habit.owner_email || '').toLowerCase();
    const scope = String(habit.habit_scope || 'PERSONAL').toUpperCase();
    return scope === 'FAMILY' ? familyMemberEmails.includes(logOwner) : logOwner === habitOwner;
  });
  const logMap = {};
  visibleLogs.forEach(log => {
    const key = String(log.habit_id) + '|' + normalizeHabitDate_(log.habit_date) + '|' +
      String(log.owner_email || '').toLowerCase();
    logMap[key] = log;
  });

  const ownHabits = visibleHabits.filter(h =>
    String(h.habit_scope || 'PERSONAL').toUpperCase() === 'PERSONAL' &&
    String(h.owner_email || '').toLowerCase() === user.email
  );
  const sharedHabits = visibleHabits.filter(h =>
    String(h.habit_scope || 'PERSONAL').toUpperCase() === 'PERSONAL' &&
    String(h.owner_email || '').toLowerCase() !== user.email &&
    String(h.visibility || '').toUpperCase() === 'SHARED'
  );
  const familyHabits = visibleHabits.filter(h =>
    String(h.habit_scope || 'PERSONAL').toUpperCase() === 'FAMILY'
  );

  function personalWeekCompletions_(habitId, ownerEmail) {
    const result = {};
    weekDates.forEach(day => {
      const log = logMap[String(habitId) + '|' + day + '|' + String(ownerEmail || '').toLowerCase()] || null;
      result[day] = Boolean(log && String(log.status || '') === 'DONE');
    });
    return result;
  }

  function mapHabit(habit, isMine) {
    const id = String(habit.habit_id || '');
    const owner = String(habit.owner_email || '').toLowerCase();
    const log = logMap[id + '|' + date + '|' + owner] || null;
    return {
      id,
      name: String(habit.name || ''),
      description: String(habit.description || ''),
      plannedTime: normalizeHabitTime_(habit.scheduled_time || ''),
      category: String(habit.category || 'OTHER'),
      categoryLabel: HABIT_CATEGORY_LABELS_[String(habit.category || 'OTHER')] || 'Lainnya',
      frequencyDays: normalizeHabitDays_(habit.frequency_days),
      scope: 'PERSONAL',
      visibility: String(habit.visibility || 'SHARED').toUpperCase(),
      ownerEmail: owner,
      ownerName: isMine ? String(ownProfile.display_name || 'Saya') : partnerName,
      isMine,
      isDone: Boolean(log && String(log.status || '') === 'DONE'),
      completions: personalWeekCompletions_(id, owner),
      completionNote: log && String(log.status || '') === 'DONE' ? String(log.note || '') : ''
    };
  }

  function mapFamilyHabit(habit) {
    const id = String(habit.habit_id || '');
    const mineLog = logMap[id + '|' + date + '|' + user.email] || null;
    const partnerLog = partnerEmail ? (logMap[id + '|' + date + '|' + partnerEmail] || null) : null;
    const completions = {};
    weekDates.forEach(day => {
      const mine = logMap[id + '|' + day + '|' + user.email] || null;
      const partner = partnerEmail ? (logMap[id + '|' + day + '|' + partnerEmail] || null) : null;
      completions[day] = {
        mine: Boolean(mine && String(mine.status || '') === 'DONE'),
        partner: Boolean(partner && String(partner.status || '') === 'DONE')
      };
    });
    return {
      id,
      name: String(habit.name || ''),
      description: String(habit.description || ''),
      plannedTime: normalizeHabitTime_(habit.scheduled_time || ''),
      category: String(habit.category || 'OTHER'),
      categoryLabel: HABIT_CATEGORY_LABELS_[String(habit.category || 'OTHER')] || 'Lainnya',
      frequencyDays: normalizeHabitDays_(habit.frequency_days),
      scope: 'FAMILY',
      visibility: 'SHARED',
      ownerEmail: String(habit.owner_email || '').toLowerCase(),
      createdByMe: String(habit.owner_email || '').toLowerCase() === user.email,
      doneByMe: Boolean(mineLog && String(mineLog.status || '') === 'DONE'),
      doneByPartner: Boolean(partnerLog && String(partnerLog.status || '') === 'DONE'),
      completions,
      myName: String(ownProfile.display_name || 'Saya'),
      partnerName,
      partnerExists: Boolean(partnerProfile)
    };
  }

  const mappedOwn = ownHabits.map(h => mapHabit(h, true));
  const mappedShared = sharedHabits.map(h => mapHabit(h, false));
  const mappedFamily = familyHabits.map(mapFamilyHabit);
  const habitOrderRows = getTableObjects_('HABIT_ORDER');
  const orderedOwn = applyHabitOrder_(mappedOwn, habitOrderRows, user.email, 'OWN');
  const orderedShared = applyHabitOrder_(mappedShared, habitOrderRows, user.email, 'SHARED');
  const orderedFamily = applyHabitOrder_(mappedFamily, habitOrderRows, user.email, 'FAMILY');
  const ownStats = calculateHabitStats_(ownHabits, familyHabits, visibleLogs, weekDates, user.email);
  const partnerStats = partnerEmail
    ? calculateHabitStats_(sharedHabits, familyHabits, visibleLogs, weekDates, partnerEmail)
    : { completed: 0, scheduled: 0, rate: 0 };
  const familyStats = calculateFamilyHabitStats_(familyHabits, visibleLogs, weekDates, familyMemberEmails);
  const scheduledFamily = familyHabits.filter(h => isHabitScheduled_(normalizeHabitDays_(h.frequency_days), date));
  let familyDone = 0;
  let ownFamilyDone = 0;
  let partnerFamilyDone = 0;
  scheduledFamily.forEach(h => {
    familyMemberEmails.forEach(email => {
      const log = logMap[String(h.habit_id) + '|' + date + '|' + email];
      if (log && String(log.status || '') === 'DONE') {
        familyDone += 1;
        if (email === user.email) ownFamilyDone += 1;
        if (email === partnerEmail) partnerFamilyDone += 1;
      }
    });
  });
  const ownPersonalDone = mappedOwn.filter(h => isHabitScheduled_(h.frequencyDays, date) && h.isDone).length;
  const ownPersonalTotal = mappedOwn.filter(h => isHabitScheduled_(h.frequencyDays, date)).length;
  const partnerPersonalDone = mappedShared.filter(h => isHabitScheduled_(h.frequencyDays, date) && h.isDone).length;
  const partnerPersonalTotal = mappedShared.filter(h => isHabitScheduled_(h.frequencyDays, date)).length;

  return {
    date,
    weekStart,
    weekEnd,
    weekDates,
    profile: {
      email: user.email,
      displayName: String(ownProfile.display_name || user.email)
    },
    partnerName,
    ownHabits: orderedOwn,
    sharedHabits: orderedShared,
    familyHabits: orderedFamily,
    today: {
      ownDone: ownPersonalDone + ownFamilyDone,
      ownTotal: ownPersonalTotal + scheduledFamily.length,
      partnerDone: partnerPersonalDone + partnerFamilyDone,
      partnerTotal: partnerPersonalTotal + (partnerEmail ? scheduledFamily.length : 0),
      familyDone,
      familyTotal: scheduledFamily.length * familyMemberEmails.length
    },
    week: { own: ownStats, partner: partnerStats, family: familyStats }
  };
}

/**
 * Return a user's personal display order for one Habit list.
 * Missing/new habits are appended without changing existing saved preferences.
 */
function applyHabitOrder_(items, orderRows, email, listKey) {
  const row = (orderRows || []).find(r =>
    String(r.user_email || '').toLowerCase() === String(email || '').toLowerCase() &&
    String(r.list_key || '').toUpperCase() === listKey
  );
  let savedIds = [];
  if (row && row.habit_ids_json) {
    try {
      const parsed = JSON.parse(String(row.habit_ids_json));
      if (Array.isArray(parsed)) savedIds = parsed.map(String);
    } catch (error) {
      savedIds = [];
    }
  }

  const byId = new Map(items.map(item => [String(item.id), item]));
  const ordered = [];
  const included = new Set();
  savedIds.forEach(id => {
    if (byId.has(id) && !included.has(id)) {
      ordered.push(byId.get(id));
      included.add(id);
    }
  });
  items.forEach(item => {
    const id = String(item.id);
    if (!included.has(id)) {
      ordered.push(item);
      included.add(id);
    }
  });
  return ordered;
}

/**
 * Save only the current user's view order. The order is a preference and is
 * deliberately separate from HABITS ownership and completion history.
 */
function saveHabitOrder(payload) {
  const user = getCurrentUser_();
  const d = payload || {};
  const listKey = String(d.listKey || '').toUpperCase();
  if (!['OWN', 'SHARED', 'FAMILY'].includes(listKey)) {
    throw new Error('Jenis daftar kebiasaan tidak valid.');
  }

  const incomingIds = Array.isArray(d.habitIds) ? d.habitIds.map(id => String(id || '').trim()).filter(Boolean) : [];
  if (incomingIds.length > 300) throw new Error('Daftar kebiasaan terlalu banyak untuk disusun.');
  if (new Set(incomingIds).size !== incomingIds.length) throw new Error('Urutan kebiasaan mengandung data ganda.');

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const eligibleHabits = getTableObjects_('HABITS').filter(h => {
      if (!isActiveRow_(h)) return false;
      const owner = String(h.owner_email || '').toLowerCase();
      const scope = String(h.habit_scope || 'PERSONAL').toUpperCase();
      if (listKey === 'OWN') return scope === 'PERSONAL' && owner === user.email;
      if (listKey === 'SHARED') {
        return scope === 'PERSONAL' && owner !== user.email &&
          String(h.visibility || '').toUpperCase() === 'SHARED';
      }
      return scope === 'FAMILY';
    });
    const eligibleIds = eligibleHabits.map(h => String(h.habit_id || '')).filter(Boolean);
    const eligibleSet = new Set(eligibleIds);
    incomingIds.forEach(id => {
      if (!eligibleSet.has(id)) throw new Error('Ada kebiasaan yang tidak termasuk daftar ini. Muat ulang Habit lalu coba lagi.');
    });

    const email = String(user.email || '').toLowerCase();
    const orderId = email + '|' + listKey;
    const orderRows = getTableObjects_('HABIT_ORDER');
    const existing = orderRows.find(r => String(r.order_id || '') === orderId);
    let baseOrder = [];
    if (existing && existing.habit_ids_json) {
      try {
        const parsed = JSON.parse(String(existing.habit_ids_json));
        if (Array.isArray(parsed)) baseOrder = parsed.map(String);
      } catch (error) {
        baseOrder = [];
      }
    }

    const baseSeen = new Set();
    baseOrder = baseOrder.filter(id => {
      if (!eligibleSet.has(id) || baseSeen.has(id)) return false;
      baseSeen.add(id);
      return true;
    });
    eligibleIds.forEach(id => {
      if (!baseSeen.has(id)) {
        baseOrder.push(id);
        baseSeen.add(id);
      }
    });

    const incomingSet = new Set(incomingIds);
    let incomingIndex = 0;
    const mergedOrder = baseOrder.map(id => {
      if (!incomingSet.has(id)) return id;
      const replacement = incomingIds[incomingIndex];
      incomingIndex += 1;
      return replacement;
    });
    while (incomingIndex < incomingIds.length) {
      mergedOrder.push(incomingIds[incomingIndex]);
      incomingIndex += 1;
    }

    const now = new Date();
    if (existing) {
      updateHabitRowFields_('HABIT_ORDER', 'order_id', orderId, {
        habit_ids_json: JSON.stringify(mergedOrder),
        updated_at: now
      });
    } else {
      appendObject_('HABIT_ORDER', {
        order_id: orderId,
        user_email: email,
        list_key: listKey,
        habit_ids_json: JSON.stringify(mergedOrder),
        updated_at: now
      });
    }
    return { ok: true, listKey, habitIds: mergedOrder };
  } finally {
    lock.releaseLock();
  }
}

function saveHabit(payload) {
  const user = getCurrentUser_();
  const d = payload || {};
  const id = String(d.id || '').trim();
  const name = String(d.name || '').trim();
  const description = String(d.description || '').trim().slice(0, 300);
  const plannedTime = normalizeHabitTime_(d.plannedTime || '');
  const category = String(d.category || 'OTHER').toUpperCase();
  const scope = String(d.scope || 'PERSONAL').toUpperCase();
  const visibility = scope === 'FAMILY' ? 'SHARED' : String(d.visibility || 'PRIVATE').toUpperCase();
  const frequencyDays = normalizeHabitDays_(d.frequencyDays);

  if (!name || name.length > 80) throw new Error('Nama kebiasaan wajib diisi (maksimal 80 karakter).');
  if (!HABIT_CATEGORY_LABELS_[category]) throw new Error('Kategori kebiasaan tidak valid.');
  if (!['PERSONAL', 'FAMILY'].includes(scope)) throw new Error('Jenis kebiasaan tidak valid.');
  if (!['SHARED', 'PRIVATE'].includes(visibility)) throw new Error('Pilihan visibilitas tidak valid.');
  if (!frequencyDays.length) throw new Error('Pilih minimal satu hari pengulangan.');

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (id) {
      const habit = getTableObjects_('HABITS').find(h => String(h.habit_id) === id);
      if (!habit || !isActiveRow_(habit)) throw new Error('Kebiasaan tidak ditemukan atau sudah diarsipkan.');
      if (String(habit.owner_email || '').toLowerCase() !== user.email) {
        throw new Error('Hanya pembuat kebiasaan yang dapat mengubah pengaturan target.');
      }
      updateHabitRowFields_('HABITS', 'habit_id', id, {
        name,
        description,
        scheduled_time: plannedTime,
        category,
        frequency_days: frequencyDays.join(','),
        habit_scope: scope,
        visibility,
        updated_at: new Date()
      });
      writeAuditLog_('HABIT', id, 'UPDATE', { name, category, scope, visibility }, user.email);
      return { ok: true, habitId: id, updated: true };
    }

    const requestId = normalizeRequestId_(d.requestId);
    if (requestId) {
      const duplicate = getTableObjects_('HABITS').find(h =>
        String(h.owner_email || '').toLowerCase() === user.email &&
        String(h.request_id || '') === requestId
      );
      if (duplicate) return { ok: true, habitId: String(duplicate.habit_id), duplicate: true };
    }

    const habitId = Utilities.getUuid();
    const now = new Date();
    appendObject_('HABITS', {
      habit_id: habitId,
      owner_email: user.email,
      name,
      description,
      scheduled_time: plannedTime,
      category,
      frequency_days: frequencyDays.join(','),
      visibility,
      is_active: true,
      created_at: now,
      updated_at: now,
      archived_at: '',
      request_id: requestId,
      habit_scope: scope
    });
    writeAuditLog_('HABIT', habitId, 'CREATE', { name, category, scope, visibility, frequencyDays }, user.email);
    return { ok: true, habitId };
  } finally {
    lock.releaseLock();
  }
}

function setHabitCompletion(payload) {
  const user = getCurrentUser_();
  const d = payload || {};
  const habitId = String(d.habitId || '').trim();
  const date = normalizeHabitDate_(d.date);
  const done = d.done === true;
  const note = String(d.note || '').trim().slice(0, 300);

  if (!habitId) throw new Error('Kebiasaan tidak ditemukan.');
  const today = Utilities.formatDate(new Date(), KK_APP_CONFIG.timezone, 'yyyy-MM-dd');
  if (date > today) throw new Error('Kebiasaan untuk tanggal mendatang belum dapat ditandai.');

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const habit = getTableObjects_('HABITS').find(h => String(h.habit_id) === habitId);
    if (!habit || !isActiveRow_(habit)) throw new Error('Kebiasaan tidak ditemukan atau sudah diarsipkan.');
    const scope = String(habit.habit_scope || 'PERSONAL').toUpperCase();
    if (scope !== 'FAMILY' && String(habit.owner_email || '').toLowerCase() !== user.email) {
      throw new Error('Hanya pemilik kebiasaan pribadi yang dapat menandai pencapaian.');
    }
    if (scope === 'FAMILY') {
      const activeEmails = getTableObjects_('USERS').filter(isActiveRow_)
        .map(r => String(r.email || '').toLowerCase());
      if (!activeEmails.includes(user.email)) throw new Error('Akun Anda tidak terdaftar sebagai anggota keluarga aktif.');
    }
    if (!isHabitScheduled_(normalizeHabitDays_(habit.frequency_days), date)) {
      throw new Error('Kebiasaan ini tidak dijadwalkan pada hari tersebut.');
    }

    const existing = getTableObjects_('HABIT_LOGS').find(log =>
      String(log.habit_id) === habitId && normalizeHabitDate_(log.habit_date) === date &&
      String(log.owner_email || '').toLowerCase() === user.email
    );
    const now = new Date();
    if (existing) {
      updateHabitRowFields_('HABIT_LOGS', 'log_id', String(existing.log_id), {
        status: done ? 'DONE' : 'UNDONE',
        note: done ? note : '',
        completed_at: done ? (existing.completed_at || now) : '',
        updated_at: now
      });
    } else if (done) {
      appendObject_('HABIT_LOGS', {
        log_id: Utilities.getUuid(),
        habit_id: habitId,
        habit_date: date,
        owner_email: user.email,
        status: 'DONE',
        note,
        completed_at: now,
        updated_at: now
      });
    }
    return { ok: true, habitId, date, done, scope };
  } finally {
    lock.releaseLock();
  }
}

function archiveHabit(payload) {
  const user = getCurrentUser_();
  const habitId = String(payload && payload.habitId || '').trim();
  if (!habitId) throw new Error('Kebiasaan yang akan diarsipkan tidak ditemukan.');

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const habit = getTableObjects_('HABITS').find(h => String(h.habit_id) === habitId);
    if (!habit || !isActiveRow_(habit)) throw new Error('Kebiasaan tidak ditemukan atau sudah diarsipkan.');
    if (String(habit.owner_email || '').toLowerCase() !== user.email) {
      throw new Error('Hanya pemilik kebiasaan yang dapat mengarsipkannya.');
    }
    const now = new Date();
    updateHabitRowFields_('HABITS', 'habit_id', habitId, {
      is_active: false,
      archived_at: now,
      updated_at: now
    });
    writeAuditLog_('HABIT', habitId, 'ARCHIVE', { name: String(habit.name || '') }, user.email);
    return { ok: true, habitId };
  } finally {
    lock.releaseLock();
  }
}

function normalizeHabitTime_(value) {
  const time = String(value || '').trim();
  if (!time) return '';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new Error('Perkiraan waktu harus menggunakan format jam 00:00 sampai 23:59.');
  }
  return time;
}

function normalizeHabitDate_(value) {
  const fallback = Utilities.formatDate(new Date(), KK_APP_CONFIG.timezone, 'yyyy-MM-dd');
  if (value === null || value === undefined || value === '') value = fallback;

  let date = '';
  if (value instanceof Date) {
    if (isNaN(value.getTime())) throw new Error('Tanggal habit tidak valid.');
    date = Utilities.formatDate(value, KK_APP_CONFIG.timezone, 'yyyy-MM-dd');
  } else {
    const raw = String(value).trim();
    // Date-only values are already calendar dates. Timestamps are parsed as
    // instants and formatted in the application's Asia/Jakarta time zone.
    const dateOnlyMatch = raw.match(/^(\d{4}-\d{2}-\d{2})$/);
    if (dateOnlyMatch) {
      date = dateOnlyMatch[1];
    } else {
      const parsed = new Date(raw);
      if (isNaN(parsed.getTime())) throw new Error('Tanggal habit tidak valid.');
      date = Utilities.formatDate(parsed, KK_APP_CONFIG.timezone, 'yyyy-MM-dd');
    }
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Tanggal habit tidak valid.');
  const parts = date.split('-').map(Number);
  const check = new Date(parts[0], parts[1] - 1, parts[2]);
  if (check.getFullYear() !== parts[0] || check.getMonth() !== parts[1] - 1 || check.getDate() !== parts[2]) {
    throw new Error('Tanggal habit tidak valid.');
  }
  return date;
}

function normalizeHabitDays_(value) {
  const raw = Array.isArray(value) ? value : String(value || '1,2,3,4,5,6,7').split(',');
  return Array.from(new Set(raw.map(Number).filter(day => Number.isInteger(day) && day >= 1 && day <= 7))).sort();
}

function isHabitScheduled_(days, date) {
  const parts = String(date).split('-').map(Number);
  const weekday = new Date(parts[0], parts[1] - 1, parts[2]).getDay() || 7;
  return normalizeHabitDays_(days).includes(weekday);
}

function addHabitDays_(date, offset) {
  const parts = String(date).split('-').map(Number);
  const value = new Date(parts[0], parts[1] - 1, parts[2] + offset);
  return Utilities.formatString('%04d-%02d-%02d', value.getFullYear(), value.getMonth() + 1, value.getDate());
}

function calculateHabitStats_(personalHabits, familyHabits, logs, dates, memberEmail) {
  const doneMap = {};
  logs.forEach(log => {
    if (String(log.status || '') === 'DONE') {
      const key = String(log.habit_id) + '|' + normalizeHabitDate_(log.habit_date) + '|' +
        String(log.owner_email || '').toLowerCase();
      doneMap[key] = true;
    }
  });

  let scheduled = 0;
  let completed = 0;

  // Personal habits count against their own creator's check-in.
  personalHabits.forEach(habit => {
    const days = normalizeHabitDays_(habit.frequency_days);
    const owner = String(habit.owner_email || '').toLowerCase();
    dates.forEach(date => {
      if (!isHabitScheduled_(days, date)) return;
      scheduled += 1;
      if (doneMap[String(habit.habit_id) + '|' + date + '|' + owner]) completed += 1;
    });
  });

  // A joint habit also contributes one individual target to each member's
  // own progress, using only that member's independent completion log.
  familyHabits.forEach(habit => {
    const days = normalizeHabitDays_(habit.frequency_days);
    dates.forEach(date => {
      if (!isHabitScheduled_(days, date)) return;
      scheduled += 1;
      if (doneMap[String(habit.habit_id) + '|' + date + '|' + memberEmail]) completed += 1;
    });
  });

  return {
    completed,
    scheduled,
    rate: scheduled ? Math.round(completed / scheduled * 100) : 0
  };
}

function calculateFamilyHabitStats_(habits, logs, dates, memberEmails) {
  const doneMap = {};
  logs.forEach(log => {
    if (String(log.status || '') === 'DONE') {
      doneMap[String(log.habit_id) + '|' + normalizeHabitDate_(log.habit_date) + '|' +
        String(log.owner_email || '').toLowerCase()] = true;
    }
  });
  let scheduled = 0;
  let completed = 0;
  habits.forEach(habit => {
    const days = normalizeHabitDays_(habit.frequency_days);
    dates.forEach(date => {
      if (!isHabitScheduled_(days, date)) return;
      memberEmails.forEach(email => {
        scheduled += 1;
        if (doneMap[String(habit.habit_id) + '|' + date + '|' + email]) completed += 1;
      });
    });
  });
  return {
    completed,
    scheduled,
    rate: scheduled ? Math.round(completed / scheduled * 100) : 0
  };
}

function updateHabitRowFields_(tableName, keyName, keyValue, updates) {
  const sheet = getTableSheet_(tableName);
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();
  if (lastRow < 2 || lastColumn < 1) throw new Error('Baris data tidak ditemukan pada tabel ' + tableName + '.');

  const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(String);
  const keyIndex = headers.indexOf(keyName);
  if (keyIndex < 0) throw new Error('Kolom identitas tidak ditemukan pada tabel ' + tableName + '.');

  const matches = sheet.getRange(2, keyIndex + 1, lastRow - 1, 1)
    .createTextFinder(String(keyValue))
    .matchEntireCell(true)
    .findNext();
  if (!matches) throw new Error('Baris data tidak ditemukan pada tabel ' + tableName + '.');

  const rowNumber = matches.getRow();
  const changes = Object.keys(updates).map(key => ({
    column: headers.indexOf(key),
    value: updates[key]
  })).filter(item => item.column >= 0).sort((a, b) => a.column - b.column);

  if (!changes.length) return;
  let group = [changes[0]];
  const groups = [];
  for (let i = 1; i < changes.length; i += 1) {
    if (changes[i].column === changes[i - 1].column + 1) group.push(changes[i]);
    else {
      groups.push(group);
      group = [changes[i]];
    }
  }
  groups.push(group);

  groups.forEach(items => {
    const startColumn = items[0].column + 1;
    const values = items.map(item => item.value);
    sheet.getRange(rowNumber, startColumn, 1, values.length).setValues([values]);
  });
}

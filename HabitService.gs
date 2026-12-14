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
  const date = normalizeHabitDate_(payload && payload.date);
  const activeUsers = getTableObjects_('USERS').filter(isActiveRow_);
  const ownProfile = activeUsers.find(r => String(r.email || '').toLowerCase() === user.email);
  if (!ownProfile) throw new Error('Profil pengguna belum terdaftar di tabel USERS. Hubungi admin keluarga.');

  const partnerProfile = activeUsers.find(r => String(r.email || '').toLowerCase() !== user.email) || null;
  const partnerName = partnerProfile ? String(partnerProfile.display_name || 'Pasangan') : 'Pasangan';

  const allHabits = getTableObjects_('HABITS').filter(isActiveRow_);
  const visibleHabits = allHabits.filter(h => {
    const owner = String(h.owner_email || '').toLowerCase();
    return owner === user.email || (owner !== user.email && String(h.visibility || '').toUpperCase() === 'SHARED');
  });
  const visibleIds = {};
  visibleHabits.forEach(h => { visibleIds[String(h.habit_id)] = true; });

  const visibleLogs = getTableObjects_('HABIT_LOGS').filter(log => {
    if (!visibleIds[String(log.habit_id)] || !String(log.habit_date || '').trim()) return false;
    const ownerHabit = visibleHabits.find(h => String(h.habit_id) === String(log.habit_id));
    return ownerHabit && String(log.owner_email || '').toLowerCase() === String(ownerHabit.owner_email || '').toLowerCase();
  });
  const logMap = {};
  visibleLogs.forEach(log => {
    logMap[String(log.habit_id) + '|' + normalizeHabitDate_(log.habit_date)] = log;
  });

  const ownHabits = visibleHabits.filter(h => String(h.owner_email || '').toLowerCase() === user.email);
  const sharedHabits = visibleHabits.filter(h => String(h.owner_email || '').toLowerCase() !== user.email &&
    String(h.visibility || '').toUpperCase() === 'SHARED');

  function mapHabit(habit, isMine) {
    const id = String(habit.habit_id || '');
    const log = logMap[id + '|' + date] || null;
    return {
      id,
      name: String(habit.name || ''),
      description: String(habit.description || ''),
      category: String(habit.category || 'OTHER'),
      categoryLabel: HABIT_CATEGORY_LABELS_[String(habit.category || 'OTHER')] || 'Lainnya',
      frequencyDays: normalizeHabitDays_(habit.frequency_days),
      visibility: String(habit.visibility || 'SHARED').toUpperCase(),
      ownerEmail: String(habit.owner_email || '').toLowerCase(),
      ownerName: isMine ? String(ownProfile.display_name || 'Saya') : partnerName,
      isMine,
      isDone: Boolean(log && String(log.status || '') === 'DONE'),
      completionNote: log && String(log.status || '') === 'DONE' ? String(log.note || '') : ''
    };
  }

  const mappedOwn = ownHabits.map(h => mapHabit(h, true));
  const mappedShared = sharedHabits.map(h => mapHabit(h, false));
  const weekDates = [];
  for (let i = 6; i >= 0; i--) weekDates.push(addHabitDays_(date, -i));

  const ownStats = calculateHabitStats_(ownHabits, visibleLogs, weekDates);
  const partnerStats = calculateHabitStats_(sharedHabits, visibleLogs, weekDates);

  return {
    date,
    profile: {
      email: user.email,
      displayName: String(ownProfile.display_name || user.email)
    },
    partnerName,
    ownHabits: mappedOwn,
    sharedHabits: mappedShared,
    today: {
      ownDone: mappedOwn.filter(h => isHabitScheduled_(h.frequencyDays, date) && h.isDone).length,
      ownTotal: mappedOwn.filter(h => isHabitScheduled_(h.frequencyDays, date)).length,
      partnerDone: mappedShared.filter(h => isHabitScheduled_(h.frequencyDays, date) && h.isDone).length,
      partnerTotal: mappedShared.filter(h => isHabitScheduled_(h.frequencyDays, date)).length
    },
    week: { own: ownStats, partner: partnerStats }
  };
}

function saveHabit(payload) {
  const user = getCurrentUser_();
  const d = payload || {};
  const id = String(d.id || '').trim();
  const name = String(d.name || '').trim();
  const description = String(d.description || '').trim().slice(0, 300);
  const category = String(d.category || 'OTHER').toUpperCase();
  const visibility = String(d.visibility || 'PRIVATE').toUpperCase();
  const frequencyDays = normalizeHabitDays_(d.frequencyDays);

  if (!name || name.length > 80) throw new Error('Nama kebiasaan wajib diisi (maksimal 80 karakter).');
  if (!HABIT_CATEGORY_LABELS_[category]) throw new Error('Kategori kebiasaan tidak valid.');
  if (!['SHARED', 'PRIVATE'].includes(visibility)) throw new Error('Pilihan visibilitas tidak valid.');
  if (!frequencyDays.length) throw new Error('Pilih minimal satu hari pengulangan.');

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (id) {
      const habit = getTableObjects_('HABITS').find(h => String(h.habit_id) === id);
      if (!habit || !isActiveRow_(habit)) throw new Error('Kebiasaan tidak ditemukan atau sudah diarsipkan.');
      if (String(habit.owner_email || '').toLowerCase() !== user.email) {
        throw new Error('Hanya pemilik kebiasaan yang dapat mengubahnya.');
      }
      updateHabitRowFields_('HABITS', 'habit_id', id, {
        name,
        description,
        category,
        frequency_days: frequencyDays.join(','),
        visibility,
        updated_at: new Date()
      });
      writeAuditLog_('HABIT', id, 'UPDATE', { name, category, visibility }, user.email);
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
      category,
      frequency_days: frequencyDays.join(','),
      visibility,
      is_active: true,
      created_at: now,
      updated_at: now,
      archived_at: '',
      request_id: requestId
    });
    writeAuditLog_('HABIT', habitId, 'CREATE', { name, category, visibility, frequencyDays }, user.email);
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
  const today = Utilities.formatDate(new Date(), APP_CONFIG.timezone, 'yyyy-MM-dd');
  if (date > today) throw new Error('Kebiasaan untuk tanggal mendatang belum dapat ditandai.');
  
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const habit = getTableObjects_('HABITS').find(h => String(h.habit_id) === habitId);
    if (!habit || !isActiveRow_(habit)) throw new Error('Kebiasaan tidak ditemukan atau sudah diarsipkan.');
    if (String(habit.owner_email || '').toLowerCase() !== user.email) {
      throw new Error('Hanya pemilik kebiasaan yang dapat menandai pencapaian.');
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
    return { ok: true, habitId, date, done };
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

function normalizeHabitDate_(value) {
  const date = String(value || Utilities.formatDate(new Date(), APP_CONFIG.timezone, 'yyyy-MM-dd')).trim();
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

function calculateHabitStats_(habits, logs, dates) {
  const doneMap = {};
  logs.forEach(log => {
    if (String(log.status || '') === 'DONE') {
      doneMap[String(log.habit_id) + '|' + normalizeHabitDate_(log.habit_date)] = true;
    }
  });
  let scheduled = 0;
  let completed = 0;
  habits.forEach(habit => {
    const days = normalizeHabitDays_(habit.frequency_days);
    dates.forEach(date => {
      if (!isHabitScheduled_(days, date)) return;
      scheduled += 1;
      if (doneMap[String(habit.habit_id) + '|' + date]) completed += 1;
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
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) throw new Error('Baris data tidak ditemukan pada tabel ' + tableName + '.');
  const headers = values[0].map(String);
  const keyIndex = headers.indexOf(keyName);
  if (keyIndex < 0) throw new Error('Kolom identitas tidak ditemukan pada tabel ' + tableName + '.');
  const rowOffset = values.slice(1).findIndex(row => String(row[keyIndex]) === String(keyValue));
  if (rowOffset < 0) throw new Error('Baris data tidak ditemukan pada tabel ' + tableName + '.');
  const rowNumber = rowOffset + 2;
  Object.keys(updates).forEach(key => {
    const column = headers.indexOf(key);
    if (column >= 0) sheet.getRange(rowNumber, column + 1).setValue(updates[key]);
  });
}

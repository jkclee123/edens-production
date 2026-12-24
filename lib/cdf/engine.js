'use strict';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Keep the engine CommonJS for the Node migration CLI.
const { holidayName } = require('./holidays.js');

const DAY = 86400000;
const WEEK = 7 * DAY;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const PAID = new Set(['出席', '缺席']);
const TEACHER_ABSENT = '老師請假';
const CLOSURES = ['假期', '天氣'];
const UNPAID = new Set(['學生請假', TEACHER_ABSENT]);
const attendanceProblems = {
  closurePaid: {
    diagnostic: 'mixes a class closure with paid attendance.',
    message: '同一堂課不能同時記錄假期或天氣停課與學生出席或缺席。',
  },
  teacherAbsencePaid: {
    diagnostic: 'mixes teacher absence with a taught lesson. Record the substitute as actual_teacher if taught.',
    message: '同一堂課不能同時記錄老師請假與學生出席或缺席。',
  },
  teacherAbsenceSubstitute: {
    diagnostic: 'records teacher absence with a substitute. Mark the students\' actual attendance.',
    message: '有代課老師時，請按學生實際出席情況點名。',
  },
};
const BUCKETS = ['students', 'teachers', 'timetable', 'lessons', 'historical_hours', 'historical_attendance'];
const hkDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit',
});

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function nonblank(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function identifier(value) {
  return nonblank(value) && value.trim() === value && !value.includes(':');
}

function dateNumber(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && isoDate(timestamp) === value ? timestamp : NaN;
}

function isoDate(timestamp) {
  return new Date(timestamp).toISOString().split('T')[0];
}

function today(now = new Date()) {
  const { year, month, day } = Object.fromEntries(hkDate.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${year.padStart(4, '0')}-${month}-${day}`;
}

function weekday(timestamp) {
  return new Date(timestamp).getUTCDay();
}

function firstOccurrence(start, day) {
  const offset = (day - weekday(start) + 7) % 7;
  return start + offset * DAY;
}

function lessonId(date, classId) {
  return `${date}:${classId}`;
}

function actualTeacher(lesson) {
  return lesson.actual_teacher ?? lesson.scheduled_teacher;
}

function closureStatus(lesson) {
  if (holidayName(lesson.date)) return '假期';
  const statuses = Object.values(lesson.attendance ?? {});
  return CLOSURES.find(status => statuses.includes(status));
}

function attendanceProblem(attendance, hasSubstitute) {
  const statuses = Object.values(attendance);
  const paid = statuses.some(status => PAID.has(status));
  if (paid && CLOSURES.some(status => statuses.includes(status))) return attendanceProblems.closurePaid;
  if (!statuses.includes(TEACHER_ABSENT)) return;
  if (paid) return attendanceProblems.teacherAbsencePaid;
  if (hasSubstitute) return attendanceProblems.teacherAbsenceSubstitute;
}

function hours(lesson) {
  if (lesson.cancelled || closureStatus(lesson)) return 0;
  const statuses = Object.values(lesson.attendance ?? {});
  if (statuses.includes(TEACHER_ABSENT)) return 0;
  if (statuses.some(status => PAID.has(status))) return 1;
  if (statuses.length && statuses.every(status => UNPAID.has(status))) return 0;
  return null;
}

function plannedLesson(slot, date) {
  return {
    id: lessonId(date, slot.class_id),
    date,
    class_id: slot.class_id,
    subject: slot.subject,
    start: slot.start,
    end: slot.end,
    scheduled_teacher: slot.teacher,
    actual_teacher: slot.teacher,
    attendance: Object.fromEntries(slot.students.map(id => [id, null])),
    notes: '',
    cancelled: false,
    planned: true,
  };
}

function lessons(data, fromISO, untilISO) {
  const start = dateNumber(fromISO);
  const end = dateNumber(untilISO);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return [];

  const byId = new Map();
  for (const lesson of data.lessons) {
    if (lesson.date >= fromISO && lesson.date <= untilISO) byId.set(lesson.id, lesson);
  }

  for (const slot of data.timetable) {
    const effectiveStart = Math.max(start, dateNumber(slot.from));
    const effectiveEnd = slot.until === null ? end : Math.min(end, dateNumber(slot.until));
    const day = WEEKDAYS.indexOf(slot.day);
    for (let timestamp = firstOccurrence(effectiveStart, day); timestamp <= effectiveEnd; timestamp += WEEK) {
      const date = isoDate(timestamp);
      if (holidayName(date)) continue;
      const id = lessonId(date, slot.class_id);
      if (!byId.has(id)) byId.set(id, plannedLesson(slot, date));
    }
  }
  return [...byId.values()].sort((a, b) =>
    a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.id.localeCompare(b.id)
  );
}

function week(data, mondayISO) {
  const monday = dateNumber(mondayISO);
  return Number.isFinite(monday) ? lessons(data, mondayISO, isoDate(monday + 6 * DAY)) : [];
}

function hourKey(teacherId, date) {
  return JSON.stringify([teacherId, date]);
}

function paidByDate(savedLessons) {
  const totalsByDate = new Map();
  const seen = new Set();
  for (const lesson of savedLessons) {
    if (seen.has(lesson.id)) continue;
    seen.add(lesson.id);
    const paidHours = hours(lesson);
    if (paidHours === null) continue;
    const teacherId = actualTeacher(lesson);
    const key = hourKey(teacherId, lesson.date);
    const row = totalsByDate.get(key);
    if (row) {
      row.hours += paidHours;
    } else {
      totalsByDate.set(key, { teacher_id: teacherId, date: lesson.date, hours: paidHours, source: 'lesson' });
    }
  }
  return totalsByDate;
}

function totals(data, month) {
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return [];
  const prefix = `${month}-`;
  const byDate = paidByDate(data.lessons.filter(lesson => lesson.date.startsWith(prefix)));
  for (const row of data.historical_hours) {
    if (!row.superseded && row.date.startsWith(prefix) && !byDate.has(hourKey(row.teacher_id, row.date))) {
      byDate.set(hourKey(row.teacher_id, row.date), {
        teacher_id: row.teacher_id, date: row.date,
        hours: holidayName(row.date) ? 0 : row.hours, source: 'historical',
      });
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date) || a.teacher_id.localeCompare(b.teacher_id));
}

function supersedeHistoricalHours(before, after, date) {
  const rows = before.historical_hours;
  if (!rows.some(row => row.date === date && !row.superseded)) return rows;

  const priorTotals = paidByDate(before.lessons.filter(lesson => lesson.date === date));
  const nextTotals = paidByDate(after.lessons.filter(lesson => lesson.date === date));
  return rows.map(row => {
    if (row.date !== date || row.superseded) return row;
    const key = hourKey(row.teacher_id, row.date);
    // Standalone imported hours have no matching dated lesson total to retire.
    return priorTotals.get(key)?.hours === row.hours && nextTotals.get(key)?.hours !== row.hours
      ? { ...row, superseded: true }
      : row;
  });
}

function validTime(time) {
  return typeof time === 'string' && /^(0\d|1\d|2[0-3]):[0-5]\d$/.test(time);
}

function validateTimes(row, label, errors) {
  if (!validTime(row.start) || !validTime(row.end) || row.start >= row.end) {
    errors.push(`${label} must have a valid start time before its end time.`);
    return false;
  }
  return true;
}

function validatePeople(rows, kind, errors) {
  const ids = new Set();
  for (const [index, person] of rows.entries()) {
    const label = `${kind} row ${index + 1}`;
    if (!record(person)) {
      errors.push(`${label} must be an object.`);
      continue;
    }
    if (!identifier(person.id)) {
      errors.push(`${label} has an invalid ID.`);
    } else if (ids.has(person.id)) {
      errors.push(`Duplicate ${kind.toLowerCase()} ID ${person.id}.`);
    } else {
      ids.add(person.id);
    }
    if (!nonblank(person.name)) errors.push(`${label} must have a name.`);
    if (typeof person.active !== 'boolean') errors.push(`${label} must have a boolean active flag.`);
  }
  return ids;
}

function validateAttendance(attendance, label, studentIds, errors, historical = false) {
  if (!record(attendance)) {
    errors.push(`${label} must have an attendance object.`);
    return false;
  }
  for (const [id, status] of Object.entries(attendance)) {
    if (!studentIds.has(id)) errors.push(`${label} refers to unknown student ${id}.`);
    const knownStatus = status === null || PAID.has(status) || UNPAID.has(status) || CLOSURES.includes(status);
    if (!knownStatus && !(historical && nonblank(status) && !/^(?:N\/?A|沒有出席|請假|老師沒有出席)$/i.test(status.trim()))) {
      errors.push(`${label} has an invalid attendance status for ${id}.`);
    }
  }
  return true;
}

function overlappingResources(a, b) {
  if (a.start >= b.end || b.start >= a.end) return [];
  const shared = [];
  if (a.teacher && a.teacher === b.teacher) shared.push(`teacher ${a.teacher}`);
  for (const id of b.students) {
    if (a.students.has(id)) shared.push(`student ${id}`);
  }
  return shared;
}

function reportClash(a, b, date, shared, errors) {
  if (shared.length) {
    const when = date ? ` on ${date}` : '';
    errors.push(`Time clash${when} between classes ${a.class_id} and ${b.class_id} for ${shared.join(', ')}.`);
  }
}

function validateClashes(slots, appointments, errors, changedLessonIds, timetableFrom) {
  const byClass = new Map();
  const byWeekday = new Map();
  const savedByDate = new Map();

  for (const lesson of appointments) {
    if (!savedByDate.has(lesson.date)) savedByDate.set(lesson.date, new Map());
    const byId = savedByDate.get(lesson.date);
    byId.set(lesson.class_id, lesson);
  }

  for (const slot of slots) {
    if (!byWeekday.has(slot.day)) byWeekday.set(slot.day, []);
    const daySlots = byWeekday.get(slot.day);
    // A dated edit leaves recurrence intact, and its input may omit snapshots on other dates.
    if (changedLessonIds) {
      daySlots.push(slot);
      continue;
    }
    if (!byClass.has(slot.class_id)) byClass.set(slot.class_id, []);
    for (const previous of byClass.get(slot.class_id)) {
      if (slot.from <= previous.until && previous.from <= slot.until) {
        errors.push(`Class ${slot.class_id} has overlapping timetable versions.`);
      }
    }
    byClass.get(slot.class_id).push(slot);

    for (const previous of daySlots) {
      if (previous.class_id === slot.class_id) continue;
      const start = Math.max(previous.from, slot.from, timetableFrom);
      const end = Math.min(previous.until, slot.until);
      if (start > end) continue;
      const shared = overlappingResources(slot, previous);
      if (!shared.length) continue;

      // A dated snapshot replaces its slot, so check the first occurrence still using both slots.
      for (let time = firstOccurrence(start, slot.day); time <= end; time += WEEK) {
        const date = isoDate(time);
        if (holidayName(date)) continue;
        const saved = savedByDate.get(date);
        if (saved?.has(slot.class_id) || saved?.has(previous.class_id)) continue;
        reportClash(previous, slot, date, shared, errors);
        break;
      }
    }
    daySlots.push(slot);
  }

  for (const [date, saved] of savedByDate) {
    if (holidayName(date)) continue;
    const time = dateNumber(date);
    const daySlots = byWeekday.get(weekday(time)) ?? [];
    const planned = daySlots.filter(slot => slot.from <= time && time <= slot.until && !saved.has(slot.class_id));
    const dated = [];
    for (const lesson of saved.values()) {
      if (lesson.cancelled || closureStatus(lesson)) continue;
      for (const other of planned.concat(dated)) {
        if (changedLessonIds && !changedLessonIds.has(lesson.id) && !changedLessonIds.has(other.id)) continue;
        reportClash(other, lesson, date, overlappingResources(other, lesson), errors);
      }
      dated.push(lesson);
    }
  }
}

function validate(data, { changedLessonIds, timetableFrom } = {}) {
  if (!record(data)) return ['Data must be an object.'];
  const errors = [];
  const buckets = {};
  for (const bucket of BUCKETS) {
    if (Array.isArray(data[bucket])) {
      buckets[bucket] = data[bucket];
    } else {
      errors.push(`${bucket} must be an array.`);
      buckets[bucket] = [];
    }
  }

  const studentIds = validatePeople(buckets.students, 'Student', errors);
  const teacherIds = validatePeople(buckets.teachers, 'Teacher', errors);
  const slots = [];
  for (const [index, slot] of buckets.timetable.entries()) {
    const label = `Timetable row ${index + 1}`;
    if (!record(slot)) {
      errors.push(`${label} must be an object.`);
      continue;
    }
    const day = WEEKDAYS.indexOf(slot.day);
    const from = dateNumber(slot.from);
    const until = slot.until === null ? Infinity : dateNumber(slot.until);
    const validDates = Number.isFinite(from) && until >= from;
    const validClass = identifier(slot.class_id);
    const validTimes = validateTimes(slot, label, errors);
    if (!validDates) errors.push(`${label} has an invalid effective date range.`);
    if (!validClass) errors.push(`${label} has an invalid class ID.`);
    if (day < 0) errors.push(`${label} has an invalid weekday.`);
    if (!nonblank(slot.subject)) errors.push(`${label} must have a subject.`);
    if (!teacherIds.has(slot.teacher)) errors.push(`${label} refers to an unknown teacher.`);
    if (!Array.isArray(slot.students)) {
      errors.push(`${label} must have a student list.`);
      continue;
    }
    const students = new Set(slot.students);
    if (students.size !== slot.students.length) errors.push(`${label} has duplicate students.`);
    for (const id of students) {
      if (!studentIds.has(id)) errors.push(`${label} refers to an unknown student.`);
    }
    if (validDates && validClass && validTimes && day >= 0) {
      slots.push({ ...slot, day, from, until, students });
    }
  }

  const appointmentIds = new Set();
  const appointments = [];
  const savedLessons = [];
  for (const [index, lesson] of buckets.lessons.entries()) {
    const label = `Lesson row ${index + 1}`;
    if (!record(lesson)) {
      errors.push(`${label} must be an object.`);
      continue;
    }
    const validDate = Number.isFinite(dateNumber(lesson.date));
    const validClass = identifier(lesson.class_id);
    const validId = validDate && validClass && lesson.id === lessonId(lesson.date, lesson.class_id);
    const validTimes = validateTimes(lesson, label, errors);
    if (!validDate) errors.push(`${label} has an invalid date.`);
    if (!validClass) errors.push(`${label} has an invalid class ID.`);
    if (!validId) errors.push(`${label} ID must match its date and class ID.`);
    if (nonblank(lesson.id)) {
      if (appointmentIds.has(lesson.id)) errors.push(`Duplicate lesson ID ${lesson.id}.`);
      appointmentIds.add(lesson.id);
    }
    if (!nonblank(lesson.subject)) errors.push(`${label} must have a subject.`);
    if (!teacherIds.has(lesson.scheduled_teacher)) errors.push(`${label} refers to an unknown scheduled teacher.`);
    if (lesson.actual_teacher != null && !teacherIds.has(lesson.actual_teacher)) {
      errors.push(`${label} refers to an unknown actual teacher.`);
    }
    if (typeof lesson.cancelled !== 'boolean') errors.push(`${label} must have a boolean cancelled flag.`);
    if (lesson.notes !== undefined && typeof lesson.notes !== 'string') errors.push(`${label} notes must be text.`);
    const validAttendance = validateAttendance(lesson.attendance, label, studentIds, errors);
    // Check attendance on imports and on the lessons being saved. Timetable edits
    // only need the saved appointments for scheduling, including legacy records.
    if (validAttendance && !lesson.cancelled && timetableFrom === undefined &&
        (!changedLessonIds || changedLessonIds.has(lesson.id))) {
      const problem = attendanceProblem(lesson.attendance, actualTeacher(lesson) !== lesson.scheduled_teacher);
      if (problem) errors.push(`${label} ${problem.diagnostic}`);
    }
    if (validId && validTimes && validAttendance) {
      appointments.push({
        ...lesson,
        teacher: actualTeacher(lesson),
        students: new Set(Object.keys(lesson.attendance)),
      });
      savedLessons.push(lesson);
    }
  }
  validateClashes(slots, appointments, errors, changedLessonIds,
    timetableFrom === undefined ? -Infinity : dateNumber(timetableFrom));

  const derived = paidByDate(savedLessons);
  const historicalKeys = new Set();
  for (const [index, row] of buckets.historical_hours.entries()) {
    const label = `Historical hours row ${index + 1}`;
    if (!record(row)) {
      errors.push(`${label} must be an object.`);
      continue;
    }
    const validDate = Number.isFinite(dateNumber(row.date));
    const validHours = Number.isFinite(row.hours) && row.hours >= 0;
    if (!validDate) errors.push(`${label} has an invalid date.`);
    if (!validHours) errors.push(`${label} must have nonnegative numeric hours.`);
    if (row.superseded !== undefined && typeof row.superseded !== 'boolean') {
      errors.push(`${label} must have a boolean superseded flag.`);
    }
    if (!teacherIds.has(row.teacher_id)) {
      errors.push(`${label} refers to an unknown teacher.`);
    } else if (validDate) {
      const key = hourKey(row.teacher_id, row.date);
      if (historicalKeys.has(key)) errors.push(`Duplicate historical hours for ${row.teacher_id} on ${row.date}.`);
      historicalKeys.add(key);
      if (validHours && !row.superseded && !holidayName(row.date) && derived.has(key) && derived.get(key).hours !== row.hours) {
        errors.push(`Conflicting teacher hours for ${row.teacher_id} on ${row.date}.`);
      }
    }
  }

  const historicalDates = new Set();
  for (const [index, row] of buckets.historical_attendance.entries()) {
    const label = `Historical attendance row ${index + 1}`;
    if (!record(row)) {
      errors.push(`${label} must be an object.`);
      continue;
    }
    if (!Number.isFinite(dateNumber(row.date))) {
      errors.push(`${label} has an invalid date.`);
    } else if (historicalDates.has(row.date)) {
      errors.push(`Duplicate historical attendance on ${row.date}.`);
    } else {
      historicalDates.add(row.date);
    }
    if (!validateAttendance(row.attendance, label, studentIds, errors, true)) continue;
    const absent = row.absent_teachers === undefined ? {} : row.absent_teachers;
    if (!record(absent)) {
      errors.push(`${label} must map teacher absences by student ID.`);
      continue;
    }
    for (const [id, status] of Object.entries(row.attendance)) {
      if (status === TEACHER_ABSENT && !teacherIds.has(absent[id])) {
        errors.push(`${label} needs a valid absent teacher for ${id}.`);
      }
    }
    for (const id of Object.keys(absent)) {
      if (row.attendance[id] !== TEACHER_ABSENT) {
        errors.push(`${label} has an absent teacher without a matching status for ${id}.`);
      }
    }
  }

  return errors;
}

exports.validate = validate;
exports.week = week;
exports.lessons = lessons;
exports.hours = hours;
exports.closureStatus = closureStatus;
exports.attendanceProblem = attendanceProblem;
exports.attendanceProblems = attendanceProblems;
exports.totals = totals;
exports.supersedeHistoricalHours = supersedeHistoricalHours;
exports.today = today;

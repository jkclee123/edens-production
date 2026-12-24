import assert from "node:assert/strict";
import { test } from "node:test";
import { validate, week, lessons, hours, totals, today } from "./engine.js";
import { applyChange } from "./changes.ts";
import { holidayName } from "./holidays.js";

function data(overrides = {}) {
  return {
    students: [
      { id: 'S001', name: 'One', grade: 'P1', active: true },
      { id: 'S002', name: 'Two', grade: 'P2', active: true },
      { id: 'S003', name: 'Three', grade: 'P2', active: false },
    ],
    teachers: [
      { id: 'T001', name: 'First', active: true },
      { id: 'T002', name: 'Second', active: true },
      { id: 'T003', name: 'Third', active: false },
    ],
    timetable: [slot()],
    lessons: [],
    historical_hours: [],
    historical_attendance: [],
    ...overrides,
  };
}

function slot(overrides = {}) {
  return {
    class_id: 'C001', day: 'Tue', start: '16:30', end: '17:25',
    subject: 'Math', teacher: 'T001', students: ['S001', 'S002'],
    from: '2026-12-01', until: null,
    ...overrides,
  };
}

function saved(overrides = {}) {
  const lesson = {
    date: '2026-12-08', class_id: 'C001', subject: 'Math', start: '16:30', end: '17:25',
    scheduled_teacher: 'T001', actual_teacher: 'T001', attendance: { S001: '出席', S002: null },
    notes: '', cancelled: false,
    ...overrides,
  };
  return { id: `${lesson.date}:${lesson.class_id}`, ...lesson };
}

test('expands the week from Monday through Sunday with null planned attendance', () => {
  const state = data({ timetable: [
    slot({ day: 'Sun', class_id: 'C002', from: '2026-12-13' }),
    slot(),
    slot({ day: 'Mon', class_id: 'C003', until: '2026-12-07' }),
  ] });
  assert.deepEqual(validate(state), []);
  const rows = week(state, '2026-12-07');
  assert.deepEqual(rows.map(row => row.id), ['2026-12-07:C003', '2026-12-08:C001', '2026-12-13:C002']);
  assert.deepEqual(rows[1].attendance, { S001: null, S002: null });
  assert.equal(rows[1].actual_teacher, 'T001');
  assert.equal(rows[1].planned, true);
  assert.deepEqual(lessons(state, '2026-12-08', '2026-12-08'), [rows[1]]);
  assert.deepEqual(lessons(state, '2026-02-29', '2026-03-02'), []);
  assert.deepEqual(lessons(state, '2026-12-09', '2026-12-08'), []);
});

test('saved snapshots replace recurring lessons even after permanent timetable changes', () => {
  const original = saved({ attendance: { S001: '出席', S003: '學生請假' }, notes: 'Old roster' });
  const oneOff = saved({
    date: '2026-12-10', class_id: 'Extra', actual_teacher: 'T003',
    start: '17:30', end: '18:30', attendance: { S003: '缺席' },
  });
  const state = data({
    timetable: [
      slot({ until: '2026-12-07' }),
      slot({ day: 'Thu', from: '2026-12-09', teacher: 'T002', students: ['S002'] }),
    ],
    lessons: [oneOff, original],
  });
  assert.deepEqual(validate(state), []);
  const rows = week(state, '2026-12-07');
  assert.deepEqual(rows.map(row => row.id), [original.id, '2026-12-10:C001', oneOff.id]);
  assert.deepEqual(rows[0], original);
  assert.deepEqual(rows[1].attendance, { S002: null });
  assert.equal(rows[1].scheduled_teacher, 'T002');
  assert.deepEqual(rows[2], oneOff);
});

test('a temporary roster change applies only to its saved date', () => {
  const transferOut = saved({ attendance: { S001: '出席' } });
  const transferIn = saved({
    class_id: 'C002', scheduled_teacher: 'T002', actual_teacher: 'T002', attendance: { S002: '出席', S003: '出席' },
  });
  const state = data({
    timetable: [slot(), slot({ class_id: 'C002', teacher: 'T002', students: ['S003'] })],
    lessons: [transferOut, transferIn],
  });
  assert.deepEqual(validate(state), []);
  assert.deepEqual(week(state, '2026-12-07'), [transferOut, transferIn]);
  assert.deepEqual(week(state, '2026-12-14').map(row => Object.keys(row.attendance)), [
    ['S001', 'S002'], ['S003'],
  ]);
});

test('marks unresolved attendance pending and pays only qualifying lessons', () => {
  const cases = [
    ['出席', null, 1],
    ['缺席', '學生請假', 1],
    ['學生請假', '學生請假', 0],
    ['學生請假', null, null],
    [null, null, null],
  ];
  for (const [first, second, expected] of cases) {
    assert.equal(hours(saved({ attendance: { S001: first, S002: second } })), expected);
  }
  assert.equal(hours(saved({ attendance: {} })), null);
  assert.equal(hours(saved({ cancelled: true })), 0);
});

test('one closure mark finalizes the whole lesson and cannot coexist with a paid mark', () => {
  for (const closure of ['假期', '天氣']) {
    const lesson = saved({ attendance: { S001: closure, S002: null } });
    const state = data({ lessons: [lesson] });
    assert.deepEqual(validate(state), []);
    assert.equal(hours(lesson), 0);
    assert.equal(totals(state, '2026-12')[0].hours, 0);
    for (const paid of ['出席', '缺席']) {
      const change = { kind: 'lesson', value: { ...lesson, attendance: { S001: closure, S002: paid } } };
      assert.throws(() => applyChange(state, change), /mixes a class closure with paid attendance/);
    }
    const overlapping = saved({ class_id: 'C002' });
    assert.deepEqual(validate(data({ lessons: [lesson, overlapping] })), []);
  }
});

test('festival Sundays and substitutes skip recurring lessons while ordinary Sundays continue', () => {
  const state = data({ timetable: ['Sun', 'Mon', 'Tue', 'Fri', 'Sat'].map(day =>
    slot({ class_id: day, day, from: '2026-01-01' })
  ) });
  for (const date of ['2026-04-05', '2026-04-06', '2026-05-24', '2026-05-25',
    '2026-10-18', '2026-10-19', '2026-12-25', '2026-12-26', '2027-01-01',
    '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09', '2027-12-27']) {
    assert.ok(holidayName(date), date);
    assert.deepEqual(lessons(state, date, date), [], date);
  }
  for (const date of ['2026-12-27', '2027-01-03', '2027-02-14']) {
    assert.equal(lessons(state, date, date)[0]?.id, `${date}:Sun`);
  }
});

test('holiday records survive with zero hours and skipped occurrences do not clash', () => {
  const date = '2026-12-25';
  const original = saved({ date, notes: 'Retained record' });
  const overlapping = slot({ class_id: 'C002', day: 'Fri', from: date, until: date });
  const state = data({
    timetable: [overlapping, { ...overlapping, class_id: 'C003' }],
    lessons: [original],
    historical_hours: [
      { teacher_id: 'T001', date, hours: 2 },
      { teacher_id: 'T002', date: '2026-10-01', hours: 3 },
    ],
  });
  assert.deepEqual(validate(state), []);
  assert.deepEqual(lessons(state, date, date), [original]);
  assert.equal(hours(original), 0);
  assert.equal(totals(state, '2026-12')[0].hours, 0);
  assert.equal(totals(state, '2026-10')[0].hours, 0);
  assert.equal(state.historical_hours[0].hours, 2);
  assert.deepEqual(validate({ ...state, lessons: [] }), []);
  const later = '2027-01-08';
  const timetable = state.timetable.map(row => ({ ...row, until: later }));
  assert.match(validate({ ...state, timetable }).join('\n'), new RegExp(`Time clash on ${later}`));
});

test('aggregates consecutive classes once each for their actual teacher and retains finalized zeroes', () => {
  const state = data({ lessons: [
    saved({ actual_teacher: 'T002' }),
    saved({ class_id: 'C002', scheduled_teacher: 'T002', actual_teacher: null, start: '17:25', end: '18:25' }),
    saved({ date: '2026-12-09', attendance: { S001: null } }),
    saved({ date: '2026-12-10', cancelled: true }),
    saved({ date: '2027-01-01' }),
  ] });
  assert.deepEqual(validate(state), []);
  assert.deepEqual(totals(state, '2026-12'), [
    { teacher_id: 'T002', date: '2026-12-08', hours: 2, source: 'lesson' },
    { teacher_id: 'T001', date: '2026-12-10', hours: 0, source: 'lesson' },
  ]);
  assert.deepEqual(totals(state, '2026-13'), []);
});

test('lesson marks win over duplicate historical totals and daily marks never create pay', () => {
  const state = data({
    historical_hours: [
      { teacher_id: 'T003', date: '2026-12-01', hours: 0.5 },
      { teacher_id: 'T001', date: '2026-12-08', hours: 1 },
    ],
    historical_attendance: [{
      date: '2026-12-01', attendance: { S001: '出席', S002: 'On leave\noriginal note', S003: null },
    }],
    lessons: [saved()],
  });
  assert.deepEqual(validate(state), []);
  assert.deepEqual(totals(state, '2026-12'), [
    { teacher_id: 'T003', date: '2026-12-01', hours: 0.5, source: 'historical' },
    { teacher_id: 'T001', date: '2026-12-08', hours: 1, source: 'lesson' },
  ]);
  state.historical_hours[1].hours = 2;
  assert.match(validate(state).join('\n'), /Conflicting teacher hours/);
  assert.equal(totals(state, '2026-12')[1].hours, 1);
  state.lessons[0].attendance = {S001: '學生請假', S002: '學生請假'};
  assert.equal(totals(state, '2026-12')[1].hours, 0);
});

test('reports shared students and effective teachers while allowing back-to-back lessons', () => {
  const state = data({
    timetable: [
      slot(),
      slot({ class_id: 'C002', end: '17:30', students: ['S002'] }),
      slot({ class_id: 'C003', start: '17:30', end: '18:30' }),
    ],
  });
  const errors = validate(state);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /2026-12-01.*C001 and C002.*teacher T001, student S002/);
  state.timetable[1].from = '2026-12-02';
  state.timetable[1].until = '2026-12-07';
  assert.deepEqual(validate(state), []);
});

test('validates actual substitutes and ignores cancelled sessions for clashes', () => {
  const state = data({ timetable: [
    slot({ until: '2026-12-08' }),
    slot({ class_id: 'C002', from: '2026-12-08', teacher: 'T002', students: ['S003'] }),
  ], lessons: [saved({ actual_teacher: 'T002' })] });
  assert.match(validate(state).join('\n'), /2026-12-08.*teacher T002/);
  const replacement = saved({ cancelled: true });
  state.lessons = [replacement];
  assert.deepEqual(validate(state), []);
  assert.deepEqual(week(state, '2026-12-07')[0], replacement);

  state.timetable[1].teacher = 'T001';
  assert.deepEqual(validate(state), []);
  state.timetable[0].until = null;
  assert.match(validate(state).join('\n'), /2026-12-15.*teacher T001/);
});

test('checks duplicate IDs, overlapping versions, invalid dates and references', () => {
  const state = data({
    students: [{ id: 'S001', name: 'One', active: true }, { id: 'S001', name: 'Duplicate', active: true }],
    timetable: [
      slot({ students: ['S001'], until: '2026-12-08' }),
      slot({ day: 'Wed', from: '2026-12-08', teacher: 'missing', students: ['S001', 'S001', 'S009'] }),
      slot({ class_id: 'C003', from: '2026-02-30', students: [] }),
    ],
    lessons: [
      saved({ attendance: { S001: 'unknown', S009: null }, actual_teacher: 'missing' }),
      saved({ attendance: { S001: '出席' } }),
      saved({ date: '2026-12-32' }),
    ],
    historical_hours: [
      { teacher_id: 'T001', date: '2026-12-01', hours: 1 },
      { teacher_id: 'T001', date: '2026-12-01', hours: 1 },
      { teacher_id: 'T001', date: '2026-12-03', hours: -1 },
    ],
    historical_attendance: [
      { date: '2026-12-05', attendance: { S001: null } },
      { date: '2026-12-05', attendance: { S001: null } },
    ],
  });
  const errors = validate(state).join('\n');
  for (const expected of [
    /Duplicate student ID/, /duplicate students/, /overlapping timetable versions/,
    /invalid effective date range/, /invalid date/, /Duplicate lesson ID/,
    /unknown teacher/, /unknown actual teacher/, /unknown student/,
    /invalid attendance status/, /Duplicate historical hours/, /nonnegative numeric hours/,
    /Duplicate historical attendance/,
  ]) assert.match(errors, expected);
});

test('uses Hong Kong midnight independently of the local system time zone', () => {
  assert.equal(today(new Date('2026-12-08T15:59:59Z')), '2026-12-08');
  assert.equal(today(new Date('2026-12-08T16:00:00Z')), '2026-12-09');
});

test('rejects retired attendance labels in both live and imported attendance', () => {
  for (const status of ['NA', 'N/A', '沒有出席', '請假', '老師沒有出席']) {
    const attendance = { S001: status };
    const errors = validate(data({
      lessons: [saved({ attendance })],
      historical_attendance: [{ date: '2026-12-01', attendance }],
    }));
    assert.equal(errors.filter(error => error.includes('invalid attendance status')).length, 2);
  }
});

test('a confirmed dated lesson credits one hour and responds to attendance and substitutions', () => {
  const lesson = saved({ date: '2026-12-23', attendance: { S001: '出席', S002: '學生請假' } });
  const state = data({ lessons: [lesson], timetable: [slot({from: '2026-12-24'})] });
  const monthly = () => totals(state, '2026-12');
  assert.deepEqual(validate(state), []);
  assert.deepEqual(monthly(), [{ teacher_id: 'T001', date: lesson.date, hours: 1, source: 'lesson' }]);
  lesson.attendance.S002 = '缺席';
  assert.equal(monthly()[0].hours, 1);
  lesson.actual_teacher = 'T002';
  assert.equal(monthly()[0].teacher_id, 'T002');
  lesson.attendance = { S001: '學生請假', S002: '學生請假' };
  assert.equal(monthly()[0].hours, 0);
  lesson.attendance = { S001: '老師請假', S002: null };
  assert.equal(monthly()[0].hours, 0);
  lesson.attendance.S002 = '缺席';
  assert.match(validate(state).join('\n'), /mixes teacher absence/);
});

test('an imported teacher absence needs a real teacher and matching status', () => {
  const row = {date: '2026-12-02', attendance: {S001: '老師請假'}};
  const state = data({ historical_attendance: [row] });
  assert.match(validate(state).join('\n'), /valid absent teacher/);
  row.absent_teachers = {S001: 'T001'};
  assert.deepEqual(validate(state), []);
  assert.deepEqual(totals(state, '2026-12'), []);
  row.absent_teachers.S001 = 'T999';
  assert.match(validate(state).join('\n'), /valid absent teacher/);
  row.attendance.S001 = '出席';
  assert.match(validate(state).join('\n'), /without a matching status/);
});

test('one day can have independent attendance, teacher leave and consecutive teaching hours', () => {
  const english = saved({ attendance: { S001: '出席', S002: '缺席' } });
  const math = saved({
    class_id: 'C002', start: '17:30', end: '18:25',
    scheduled_teacher: 'T002', actual_teacher: 'T002',
    attendance: { S001: '老師請假', S002: '老師請假' },
  });
  const state = data({ lessons: [english, math] });
  function byTeacher() {
    assert.deepEqual(validate(state), []);
    return Object.fromEntries(totals(state, '2026-12').map(row => [row.teacher_id, row.hours]));
  }

  assert.deepEqual(byTeacher(), { T001: 1, T002: 0 });
  math.actual_teacher = 'T001';
  math.attendance = { S001: '缺席', S002: '學生請假' };
  assert.deepEqual(byTeacher(), { T001: 2 });
  math.attendance.S001 = '學生請假';
  assert.deepEqual(byTeacher(), { T001: 1 });
  assert.equal(english.attendance.S001, '出席');
});

test('splits a timetable version without changing prior versions, later versions or snapshots', () => {
  const prior = slot({ until: '2026-12-07' });
  const original = slot({ from: '2026-12-08', until: '2026-12-28' });
  const later = slot({ from: '2026-12-29' });
  const snapshot = saved({ date: '2026-12-15', notes: 'Saved before timetable change' });
  const state = data({ timetable: [prior, original, later], lessons: [snapshot] });

  const next = applyChange(state, {
    kind: 'slot',
    originalFrom: original.from,
    value: { ...original, from: '2026-12-15', until: null, teacher: 'T002' },
  });
  assert.deepEqual(next.timetable, [
    prior,
    { ...original, until: '2026-12-14' },
    later,
    { ...original, from: '2026-12-15', teacher: 'T002' },
  ]);
  assert.equal(week(next, '2026-12-14')[0], snapshot);
  assert.equal(week(next, '2026-12-21')[0].scheduled_teacher, 'T002');
  assert.equal(original.until, '2026-12-28');
});

test('validates the finished timetable for a coordinated permanent move', () => {
  const source = slot();
  const destination = slot({ class_id: 'C002', teacher: 'T002', students: ['S003'] });
  const state = data({ timetable: [source, destination] });

  const values = [
    { originalFrom: destination.from, value: { ...destination, students: ['S003', 'S002'] } },
    { originalFrom: source.from, value: { ...source, students: ['S001'] } },
  ];
  assert.throws(() => applyChange(state, { kind: 'slot', ...values[0] }), /Time clash/);
  const next = applyChange(state, { kind: 'slots', values });
  assert.deepEqual(next.timetable.map(({ students }) => students), [['S001'], ['S003', 'S002']]);
});

test('timetable validation ignores earlier exceptions but checks every edit from its first affected date', () => {
  // The omitted cancelled snapshot on December 8 prevented a clash in the old timetable.
  const old = slot({ from: '2026-12-08', until: '2026-12-08' });
  const current = slot({ from: '2026-12-15' });
  const state = data({ timetable: [old, { ...old, class_id: 'C002' }, current] });
  const later = { value: slot({ from: '2026-12-29', class_id: 'C003', teacher: 'T003', students: [] }) };
  assert.doesNotThrow(() => applyChange(state, { kind: 'slot', ...later }));
  const earlier = { value: slot({ from: '2026-12-15', class_id: 'C004', until: '2026-12-15' }) };
  assert.throws(() => applyChange(state, { kind: 'slots', values: [later, earlier] }), /Time clash on 2026-12-15/);
  const cancelled = saved({ date: '2026-12-15', cancelled: true });
  assert.doesNotThrow(() => applyChange({ ...state, lessons: [cancelled] }, {
    kind: 'slots', values: [later, earlier],
  }));
  const future = saved({ date: '2026-12-30', class_id: 'C005', actual_teacher: 'T003' });
  assert.throws(() => applyChange({ ...state, lessons: [future] }, {
    kind: 'slot', value: { ...later.value, day: 'Wed' },
  }), /Time clash on 2026-12-30/);
});

test('saves both dated transfer snapshots together and leaves other dates alone', () => {
  const destination = slot({ class_id: 'C002', teacher: 'T002', students: ['S003'] });
  const state = data({ timetable: [slot(), destination] });
  const [from, to] = week(state, '2026-12-07');

  const change = {
    kind: 'transfer',
    value: { ...from, attendance: { S001: '出席' } },
    destination: { ...to, attendance: { S003: null, S002: null } },
  };
  const next = applyChange(state, change);
  assert.deepEqual(next.lessons.map(({ attendance }) => attendance), [
    { S001: '出席' },
    { S003: null, S002: null },
  ]);
  assert.ok(next.lessons.every((lesson) => !Object.hasOwn(lesson, 'planned')));
  assert.equal(week(next, '2026-12-14').filter(({ planned }) => planned).length, 2);
  assert.equal(state.lessons.length, 0);

  change.destination.attendance.S002 = '出席';
  assert.throws(() => applyChange(state, change), /unmarked/);
});

test('edits roster records in place and appends new IDs without reordering', () => {
  const state = data();
  const changed = applyChange(state, {
    kind: 'student',
    value: { ...state.students[1], name: 'Updated name' },
  });
  const next = applyChange(changed, {
    kind: 'student',
    value: { id: 'S020', name: 'New name', grade: 'F.2', active: true },
  });
  assert.deepEqual(next.students.map(({ id }) => id), ['S001', 'S002', 'S003', 'S020']);
  assert.equal(next.students[1].name, 'Updated name');
  assert.equal(state.students[1].name, 'Two');
});

test('records a planned lesson as a saved snapshot and calculates hours immediately', () => {
  const state = data();
  const [planned] = week(state, '2026-12-07');
  const next = applyChange(state, {
    kind: 'lesson',
    value: { ...planned, attendance: { S001: '出席', S002: null } },
  });
  assert.equal(Object.hasOwn(week(next, '2026-12-07')[0], 'planned'), false);
  assert.equal(totals(next, '2026-12')[0].hours, 1);
});

test('retires matching imported pay when the saved amount changes or is cleared', () => {
  const lesson = saved();
  const separate = saved({ class_id: 'C002', start: '17:25', end: '18:25' });
  const duplicate = { teacher_id: 'T001', date: lesson.date, hours: 2 };
  const standalone = { teacher_id: 'T003', date: lesson.date, hours: 0.5 };
  const otherDate = { teacher_id: 'T001', date: '2026-12-09', hours: 1 };
  const state = data({ lessons: [lesson, separate], historical_hours: [duplicate, standalone, otherDate] });

  function edit(current, value) {
    return applyChange(current, { kind: 'lesson', value });
  }

  const annotated = edit(state, { ...lesson, notes: 'Corrected note' });
  assert.deepEqual(annotated.historical_hours, state.historical_hours);
  const reassigned = edit(annotated, { ...lesson, actual_teacher: 'T002' });
  assert.deepEqual(reassigned.historical_hours, [{ ...duplicate, superseded: true }, standalone, otherDate]);
  assert.equal(reassigned.historical_hours[1], standalone);
  assert.deepEqual(validate(reassigned), []);
  assert.deepEqual(totals(reassigned, '2026-12').map(({ teacher_id, date, hours: count }) => [teacher_id, date, count]), [
    ['T001', lesson.date, 1], ['T002', lesson.date, 1], ['T003', lesson.date, 0.5], ['T001', otherDate.date, 1],
  ]);

  const cleared = edit(reassigned, { ...separate, attendance: { S001: null } });
  assert.deepEqual(totals(cleared, '2026-12').map(({ teacher_id, date }) => [teacher_id, date]), [
    ['T002', lesson.date], ['T003', lesson.date], ['T001', otherDate.date],
  ]);
  assert.equal(duplicate.superseded, undefined);
});

test('reassigning, clearing or cancelling a paid lesson never revives matching imported pay', () => {
  const lesson = saved();
  const duplicate = { teacher_id: 'T001', date: lesson.date, hours: 1 };
  const state = data({ lessons: [lesson], historical_hours: [duplicate] });

  for (const [change, expected] of [
    [{ actual_teacher: 'T002' }, [{ ...duplicate, teacher_id: 'T002', source: 'lesson' }]],
    [{ attendance: { S001: null, S002: null } }, []],
    [{ cancelled: true, attendance: { S001: '老師請假', S002: '出席' } }, [{ ...duplicate, hours: 0, source: 'lesson' }]],
  ]) {
    const next = applyChange(state, { kind: 'lesson', value: { ...lesson, ...change } });
    assert.deepEqual(next.historical_hours, [{ ...duplicate, superseded: true }]);
    assert.deepEqual(totals(next, '2026-12'), expected);
    assert.deepEqual(validate(next), []);
  }
});

test('a transfer retires source pay when its only paid mark moves out', () => {
  const source = saved();
  const destination = saved({
    class_id: 'C002', start: '17:25', end: '18:25', scheduled_teacher: 'T002', actual_teacher: 'T002',
    attendance: { S003: null },
  });
  const duplicate = { teacher_id: 'T001', date: source.date, hours: 1 };
  const state = data({ lessons: [source, destination], historical_hours: [duplicate] });
  const next = applyChange(state, {
    kind: 'transfer', value: { ...source, attendance: { S002: null } },
    destination: { ...destination, attendance: { S003: null, S001: null } },
  });
  assert.deepEqual(next.historical_hours, [{ ...duplicate, superseded: true }]);
  assert.deepEqual(totals(next, '2026-12'), []);
});

test('active lesson changes enforce teacher leave rules for saved lessons and transfers', () => {
  const source = saved();
  const destination = saved({
    class_id: 'C002', start: '17:25', end: '18:25', scheduled_teacher: 'T002', actual_teacher: 'T002',
    attendance: { S003: '老師請假' },
  });
  const state = data({ lessons: [source, { ...destination, actual_teacher: 'T003' }] });
  const leave = { ...source, attendance: { S001: '老師請假', S002: null } };
  const substitution = { ...leave, actual_teacher: 'T002' };
  assert.match(validate(data({ lessons: [substitution] })).join('\n'), /teacher absence with a substitute/);
  assert.deepEqual(validate(data({ lessons: [{ ...substitution, cancelled: true }] })), []);
  assert.throws(() => applyChange(state, { kind: 'lesson', value: substitution }), /teacher absence with a substitute/);
  assert.throws(() => applyChange(state, {
    kind: 'lesson', value: { ...leave, attendance: { S001: '老師請假', S002: '缺席' } },
  }), /mixes teacher absence/);
  assert.doesNotThrow(() => applyChange(state, { kind: 'lesson', value: leave }));
  assert.doesNotThrow(() => applyChange(state, { kind: 'lesson', value: { ...substitution, cancelled: true } }));
  assert.throws(() => applyChange(state, {
    kind: 'transfer', value: { ...source, attendance: { S001: '出席' } },
    destination: { ...destination, actual_teacher: 'T003', attendance: { S003: '老師請假', S002: null } },
  }), /teacher absence with a substitute/);
});

test('a scoped lesson edit checks its day without validating recurring clashes with omitted snapshots', () => {
  const original = slot({ from: '2026-12-08', until: '2026-12-15' });
  const overlap = slot({ class_id: 'C002', from: original.from, until: original.until });
  const snapshot = saved({ cancelled: true });
  const state = data({ timetable: [original, overlap], lessons: [snapshot] });
  assert.match(validate(state).join('\n'), /Time clash on 2026-12-15/);
  assert.doesNotThrow(() => applyChange(state, { kind: 'lesson', value: { ...snapshot, notes: 'Cancelled' } }));
  assert.throws(() => applyChange(state, { kind: 'lesson', value: { ...snapshot, cancelled: false } }), /Time clash on 2026-12-08/);
});

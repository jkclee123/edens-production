CREATE TABLE cdfStudents (
  _id TEXT PRIMARY KEY NOT NULL,
  _creationTime REAL,
  position INTEGER NOT NULL,
  value TEXT NOT NULL,
  changedRevision INTEGER
);
CREATE INDEX cdfStudents_by_position ON cdfStudents(position);
CREATE INDEX cdfStudents_by_person_id ON cdfStudents(json_extract(value, '$.id'));
CREATE INDEX cdfStudents_by_changed_revision ON cdfStudents(changedRevision);

CREATE TABLE cdfTeachers (
  _id TEXT PRIMARY KEY NOT NULL,
  _creationTime REAL,
  position INTEGER NOT NULL,
  value TEXT NOT NULL,
  changedRevision INTEGER
);
CREATE INDEX cdfTeachers_by_position ON cdfTeachers(position);
CREATE INDEX cdfTeachers_by_person_id ON cdfTeachers(json_extract(value, '$.id'));
CREATE INDEX cdfTeachers_by_changed_revision ON cdfTeachers(changedRevision);

CREATE TABLE cdfTimetable (
  _id TEXT PRIMARY KEY NOT NULL,
  _creationTime REAL,
  position INTEGER NOT NULL,
  value TEXT NOT NULL,
  changedRevision INTEGER
);
CREATE INDEX cdfTimetable_by_position ON cdfTimetable(position);
CREATE INDEX cdfTimetable_by_day_position ON cdfTimetable(json_extract(value, '$.day'), position);
CREATE INDEX cdfTimetable_by_changed_revision ON cdfTimetable(changedRevision);

CREATE TABLE cdfLessons (
  _id TEXT PRIMARY KEY NOT NULL,
  _creationTime REAL,
  position INTEGER NOT NULL,
  value TEXT NOT NULL,
  changedRevision INTEGER
);
CREATE INDEX cdfLessons_by_position ON cdfLessons(position);
CREATE INDEX cdfLessons_by_date_position ON cdfLessons(json_extract(value, '$.date'), position);
CREATE INDEX cdfLessons_by_changed_revision ON cdfLessons(changedRevision);

CREATE TABLE cdfHistoricalHours (
  _id TEXT PRIMARY KEY NOT NULL,
  _creationTime REAL,
  position INTEGER NOT NULL,
  value TEXT NOT NULL,
  changedRevision INTEGER
);
CREATE INDEX cdfHistoricalHours_by_position ON cdfHistoricalHours(position);
CREATE INDEX cdfHistoricalHours_by_date_position ON cdfHistoricalHours(json_extract(value, '$.date'), position);
CREATE INDEX cdfHistoricalHours_by_changed_revision ON cdfHistoricalHours(changedRevision);

CREATE TABLE cdfHistoricalAttendance (
  _id TEXT PRIMARY KEY NOT NULL,
  _creationTime REAL,
  position INTEGER NOT NULL,
  value TEXT NOT NULL
);
CREATE INDEX cdfHistoricalAttendance_by_position ON cdfHistoricalAttendance(position);

CREATE TABLE cdfTeacherAssignments (
  _id TEXT PRIMARY KEY NOT NULL,
  _creationTime REAL,
  teacherId TEXT NOT NULL UNIQUE,
  normalizedEmail TEXT NOT NULL UNIQUE
);

CREATE TABLE cdfState (
  _id TEXT PRIMARY KEY NOT NULL,
  _creationTime REAL,
  revision INTEGER NOT NULL,
  deltaBaseRevision INTEGER
);
CREATE UNIQUE INDEX cdfState_singleton ON cdfState((1));

CREATE TABLE cdfAudit (
  _id TEXT PRIMARY KEY NOT NULL,
  _creationTime REAL,
  revision INTEGER NOT NULL,
  actor TEXT NOT NULL,
  kind TEXT NOT NULL,
  targets TEXT NOT NULL,
  at REAL NOT NULL,
  date TEXT NOT NULL
);
CREATE INDEX cdfAudit_by_revision ON cdfAudit(revision);

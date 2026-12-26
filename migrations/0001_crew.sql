CREATE TABLE crewEmails (
  _id TEXT PRIMARY KEY NOT NULL,
  _creationTime REAL NOT NULL,
  email TEXT NOT NULL,
  normalizedEmail TEXT NOT NULL UNIQUE,
  createdAt REAL NOT NULL,
  cdfEditor INTEGER CHECK (cdfEditor IN (0, 1))
);

CREATE TABLE users (
  _id TEXT PRIMARY KEY NOT NULL,
  _creationTime REAL NOT NULL,
  email TEXT NOT NULL,
  normalizedEmail TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  imageUrl TEXT,
  createdAt REAL NOT NULL,
  lastSeenAt REAL NOT NULL
);

CREATE TABLE locations (
  _id TEXT PRIMARY KEY NOT NULL,
  _creationTime REAL NOT NULL,
  name TEXT NOT NULL,
  createdAt REAL NOT NULL,
  isActive INTEGER NOT NULL CHECK (isActive IN (0, 1))
);
CREATE INDEX locations_active ON locations (isActive, _creationTime);

CREATE TABLE inventory (
  _id TEXT PRIMARY KEY NOT NULL,
  _creationTime REAL NOT NULL,
  name TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty >= 0),
  locationId TEXT,
  isActive INTEGER NOT NULL CHECK (isActive IN (0, 1)),
  updatedAt REAL NOT NULL,
  updatedByUserId TEXT NOT NULL,
  remarks TEXT,
  updatedByEmail TEXT NOT NULL
);
CREATE INDEX inventory_active_location ON inventory (isActive, locationId);

CREATE TABLE locationOrders (
  _id TEXT PRIMARY KEY NOT NULL,
  _creationTime REAL NOT NULL,
  userId TEXT NOT NULL,
  locationId TEXT NOT NULL,
  "order" INTEGER NOT NULL,
  updatedAt REAL NOT NULL,
  UNIQUE (userId, locationId)
);

CREATE TABLE notices (
  _id TEXT PRIMARY KEY NOT NULL,
  _creationTime REAL NOT NULL,
  content TEXT NOT NULL,
  isActive INTEGER NOT NULL CHECK (isActive IN (0, 1)),
  createdAt REAL NOT NULL,
  updatedAt REAL NOT NULL,
  createdByUserId TEXT NOT NULL,
  createdByEmail TEXT NOT NULL
);
CREATE INDEX notices_active_created ON notices (isActive, createdAt);

CREATE TABLE dailyVerse (
  _id TEXT PRIMARY KEY NOT NULL,
  _creationTime REAL NOT NULL,
  date TEXT NOT NULL UNIQUE,
  text TEXT NOT NULL,
  reference TEXT NOT NULL,
  updatedAt REAL NOT NULL
);

CREATE TABLE todos (
  _id TEXT PRIMARY KEY NOT NULL,
  _creationTime REAL NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('NOT_STARTED', 'IN_PROGRESS', 'REVIEW', 'DONE')),
  remarks TEXT,
  photoId TEXT,
  reminderDate REAL,
  priority TEXT CHECK (priority IN ('CRITICAL', 'URGENT', 'MEDIUM_URGENT', 'LOW')),
  assigneeId TEXT,
  assigneeName TEXT,
  assigneeImageUrl TEXT,
  parentId TEXT,
  isActive INTEGER NOT NULL CHECK (isActive IN (0, 1)),
  createdAt REAL NOT NULL,
  updatedAt REAL NOT NULL,
  createdByUserId TEXT NOT NULL,
  createdByEmail TEXT NOT NULL
);
CREATE INDEX todos_active_parent ON todos (isActive, parentId);
CREATE INDEX todos_active_reminder ON todos (isActive, reminderDate);
CREATE INDEX todos_photo ON todos (photoId) WHERE photoId IS NOT NULL;

CREATE TABLE todoPhotoUploads (
  photoId TEXT PRIMARY KEY NOT NULL,
  normalizedEmail TEXT NOT NULL,
  expiresAt REAL NOT NULL,
  uploadStarted INTEGER NOT NULL DEFAULT 0 CHECK (uploadStarted IN (0, 1))
);

CREATE TABLE push_subscriptions (
  id TEXT NOT NULL PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  email TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth_key TEXT NOT NULL,
  todo_enabled INTEGER NOT NULL DEFAULT 0 CHECK (todo_enabled IN (0, 1)),
  cdf_enabled INTEGER NOT NULL DEFAULT 0 CHECK (cdf_enabled IN (0, 1)),
  last_todo_reminder_date TEXT,
  last_cdf_reminder_date TEXT
);

CREATE INDEX push_subscriptions_email ON push_subscriptions (email);

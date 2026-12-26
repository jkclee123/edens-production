ALTER TABLE todos ADD COLUMN reminderTime TEXT
  CHECK (reminderTime GLOB '[0-2][0-9]:[0-5][0-9]' AND reminderTime <= '23:59');

CREATE INDEX todos_scheduled_reminders
  ON todos (COALESCE(reminderTime, '07:00'), reminderDate, assigneeId)
  WHERE isActive = 1 AND status <> 'DONE'
    AND reminderDate IS NOT NULL AND assigneeId IS NOT NULL;

CREATE TABLE push_todo_claims (
  subscription_id TEXT NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
  scheduled_minute INTEGER NOT NULL,
  token TEXT NOT NULL,
  PRIMARY KEY (subscription_id, scheduled_minute)
) WITHOUT ROWID;

CREATE INDEX push_todo_claims_token ON push_todo_claims (token);
CREATE INDEX push_todo_claims_minute ON push_todo_claims (scheduled_minute);

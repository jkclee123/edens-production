ALTER TABLE push_subscriptions ADD COLUMN todo_time TEXT NOT NULL DEFAULT '07:00'
  CHECK (todo_time GLOB '[0-2][0-9]:[0-5][0-9]' AND todo_time <= '23:59');

CREATE INDEX push_subscriptions_todo_time ON push_subscriptions (todo_time)
  WHERE todo_enabled = 1;

-- One-off calendar items and manual routine actuals never create projects or progress.
CREATE TABLE agenda_items (
 id TEXT PRIMARY KEY NOT NULL,
 title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 500),
 scheduled_date TEXT CHECK(scheduled_date IS NULL OR (length(scheduled_date)=10 AND date(scheduled_date,'+0 days') IS NOT NULL AND date(scheduled_date,'+0 days')=scheduled_date)),
 start_minute INTEGER CHECK(start_minute IS NULL OR (typeof(start_minute)='integer' AND start_minute BETWEEN 0 AND 1439)),
 end_minute INTEGER CHECK(end_minute IS NULL OR (typeof(end_minute)='integer' AND end_minute BETWEEN 1 AND 1440 AND end_minute>start_minute)),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','scheduled','cancelled')),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 CHECK((status='pending' AND scheduled_date IS NULL AND start_minute IS NULL AND end_minute IS NULL) OR (status='scheduled' AND scheduled_date IS NOT NULL AND start_minute IS NOT NULL) OR status='cancelled')
);
CREATE INDEX idx_agenda_items_date ON agenda_items(status,scheduled_date,start_minute);
CREATE TABLE routine_checkins (
 scheduled_date TEXT PRIMARY KEY NOT NULL CHECK(length(scheduled_date)=10 AND date(scheduled_date,'+0 days') IS NOT NULL AND date(scheduled_date,'+0 days')=scheduled_date),
 recorded_at TEXT NOT NULL
);
CREATE TRIGGER routine_no_future_checkin BEFORE INSERT ON routine_checkins WHEN NEW.scheduled_date>date('now','localtime')
BEGIN SELECT RAISE(ABORT,'future routine actuals are not allowed'); END;
CREATE TRIGGER routine_checkin_immutable BEFORE UPDATE ON routine_checkins
BEGIN SELECT RAISE(ABORT,'routine actuals are immutable'); END;
CREATE TRIGGER agenda_revision_insert AFTER INSERT ON agenda_items
BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER agenda_revision_update AFTER UPDATE ON agenda_items
BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER routine_revision_insert AFTER INSERT ON routine_checkins
BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
PRAGMA user_version = 13;

-- A date may be known before its start time; duration is independent of clock time.
DROP TRIGGER agenda_revision_insert;
DROP TRIGGER agenda_revision_update;
CREATE TABLE agenda_items_v14 (
 id TEXT PRIMARY KEY NOT NULL,
 title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 500),
 scheduled_date TEXT CHECK(scheduled_date IS NULL OR (length(scheduled_date)=10 AND date(scheduled_date,'+0 days') IS NOT NULL AND date(scheduled_date,'+0 days')=scheduled_date)),
 start_minute INTEGER CHECK(start_minute IS NULL OR (typeof(start_minute)='integer' AND start_minute BETWEEN 0 AND 1439)),
 end_minute INTEGER CHECK(end_minute IS NULL OR (typeof(end_minute)='integer' AND start_minute IS NOT NULL AND end_minute BETWEEN 1 AND 1440 AND end_minute>start_minute)),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','scheduled','cancelled')),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 duration_minutes INTEGER CHECK(duration_minutes IS NULL OR (typeof(duration_minutes)='integer' AND duration_minutes BETWEEN 30 AND 1440 AND duration_minutes % 30=0)),
 CHECK((status='pending' AND scheduled_date IS NULL AND start_minute IS NULL AND end_minute IS NULL) OR (status='scheduled' AND scheduled_date IS NOT NULL) OR status='cancelled'),
 CHECK(start_minute IS NULL OR duration_minutes IS NULL OR (start_minute+duration_minutes<=1440 AND end_minute IS NOT NULL AND end_minute=start_minute+duration_minutes))
);
INSERT INTO agenda_items_v14 (id,title,scheduled_date,start_minute,end_minute,status,created_at,updated_at)
 SELECT id,title,scheduled_date,start_minute,end_minute,status,created_at,updated_at FROM agenda_items;
DROP TABLE agenda_items;
ALTER TABLE agenda_items_v14 RENAME TO agenda_items;
CREATE INDEX idx_agenda_items_date ON agenda_items(status,scheduled_date,start_minute);
CREATE TRIGGER agenda_revision_insert AFTER INSERT ON agenda_items
BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER agenda_revision_update AFTER UPDATE ON agenda_items
BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
PRAGMA user_version = 14;

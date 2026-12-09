-- One opt-in profile, with no binding or write permission on upgrade.
CREATE TABLE dot_binding (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 project_id TEXT NOT NULL,
 agenda_id TEXT NOT NULL,
 allow_write INTEGER NOT NULL DEFAULT 0 CHECK(allow_write IN (0,1))
);
CREATE TABLE dot_reference_receipts (
 request_id TEXT PRIMARY KEY NOT NULL,
 request_json TEXT NOT NULL,
 receipt_json TEXT NOT NULL
);
CREATE TRIGGER dot_binding_revision_insert AFTER INSERT ON dot_binding
BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER dot_binding_revision_update AFTER UPDATE ON dot_binding
BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER dot_binding_revision_delete AFTER DELETE ON dot_binding
BEGIN UPDATE planning_state SET revision=revision+1 WHERE singleton=1; END;
PRAGMA user_version = 15;

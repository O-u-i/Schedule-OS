use rusqlite::Connection;

#[test]
fn temporary_agenda_and_manual_checkins_are_separate_from_project_progress() {
    let db = Connection::open_in_memory().unwrap();
    db.execute_batch("CREATE TABLE planning_state(singleton INTEGER PRIMARY KEY, revision INTEGER NOT NULL); INSERT INTO planning_state VALUES(1,0);")
        .unwrap();
    db.execute_batch(include_str!("../migrations/0013_temporary_agenda.sql")).unwrap();
    db.execute("INSERT INTO agenda_items(id,title,created_at,updated_at) VALUES('pending','One-time meeting','now','now')", []).unwrap();
    db.execute("UPDATE agenda_items SET scheduled_date='2026-10-22',start_minute=1200,status='scheduled',updated_at='later' WHERE id='pending' AND status='pending'", []).unwrap();
    let revision: i64 = db.query_row("SELECT revision FROM planning_state WHERE singleton=1", [], |row| row.get(0)).unwrap();
    assert_eq!(revision, 2);
    assert!(db.execute("UPDATE agenda_items SET scheduled_date='2026-10-23' WHERE id='pending' AND status='pending'", []).unwrap() == 0);
    assert!(db.execute("INSERT INTO agenda_items(id,title,scheduled_date,start_minute,status,created_at,updated_at) VALUES('bad','bad','2026-02-30',1,'scheduled','now','now')", []).is_err());
    assert!(db.execute("INSERT INTO agenda_items(id,title,scheduled_date,start_minute,status,created_at,updated_at) VALUES('bad-format','bad','2026-xx-xx',1,'scheduled','now','now')", []).is_err());
    db.execute("INSERT INTO routine_checkins VALUES('2000-01-01','first')", []).unwrap();
    db.execute("INSERT OR IGNORE INTO routine_checkins VALUES('2000-01-01','second')", []).unwrap();
    let stamp: String = db.query_row("SELECT recorded_at FROM routine_checkins WHERE scheduled_date='2000-01-01'", [], |row| row.get(0)).unwrap();
    assert_eq!(stamp, "first");
    assert!(db.execute("UPDATE routine_checkins SET recorded_at='changed' WHERE scheduled_date='2000-01-01'", []).is_err());
    assert_eq!(db.query_row::<i64,_,_>("SELECT revision FROM planning_state WHERE singleton=1", [], |row| row.get(0)).unwrap(), 3);
}

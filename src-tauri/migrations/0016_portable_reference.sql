CREATE TABLE reference_state (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  state_json TEXT NOT NULL CHECK (json_valid(state_json) AND json_type(state_json) = 'object')
);

PRAGMA user_version = 16;

PRAGMA foreign_keys = ON;

CREATE TRIGGER work_nodes_detach_schedules_before_delete
BEFORE DELETE ON work_nodes
BEGIN
  UPDATE project_schedules
  SET work_node_id = NULL,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE work_node_id = OLD.id;
END;

CREATE TABLE work_tree_restore_requests (
  id TEXT PRIMARY KEY NOT NULL,
  tree_id TEXT NOT NULL REFERENCES work_trees(id) ON DELETE CASCADE,
  nodes_json TEXT NOT NULL CHECK (json_valid(nodes_json)),
  edges_json TEXT NOT NULL CHECK (json_valid(edges_json)),
  created_at TEXT NOT NULL
);

CREATE TRIGGER work_tree_restore_request_apply
AFTER INSERT ON work_tree_restore_requests
BEGIN
  DELETE FROM work_nodes WHERE tree_id = NEW.tree_id;

  INSERT INTO work_nodes
    (id, tree_id, title, description, status, weight, include_in_progress,
     is_optional, node_type, position_x, position_y, deadline, metadata,
     created_at, updated_at)
  SELECT
    json_extract(value, '$.id'),
    NEW.tree_id,
    json_extract(value, '$.title'),
    COALESCE(json_extract(value, '$.description'), ''),
    json_extract(value, '$.status'),
    COALESCE(json_extract(value, '$.weight'), 1),
    COALESCE(json_extract(value, '$.includeInProgress'), 1),
    COALESCE(json_extract(value, '$.isOptional'), 0),
    COALESCE(json_extract(value, '$.nodeType'), 'task'),
    json_extract(value, '$.positionX'),
    json_extract(value, '$.positionY'),
    json_extract(value, '$.deadline'),
    COALESCE(json_extract(value, '$.metadata'), '{}'),
    json_extract(value, '$.createdAt'),
    json_extract(value, '$.updatedAt')
  FROM json_each(NEW.nodes_json);

  INSERT INTO work_edges
    (id, tree_id, source_node_id, target_node_id, relation_type, is_required,
     label, metadata, created_at, updated_at)
  SELECT
    json_extract(value, '$.id'),
    NEW.tree_id,
    json_extract(value, '$.sourceNodeId'),
    json_extract(value, '$.targetNodeId'),
    json_extract(value, '$.relationType'),
    COALESCE(json_extract(value, '$.isRequired'), 1),
    json_extract(value, '$.label'),
    COALESCE(json_extract(value, '$.metadata'), '{}'),
    json_extract(value, '$.createdAt'),
    json_extract(value, '$.updatedAt')
  FROM json_each(NEW.edges_json);

  UPDATE project_schedules
  SET work_node_id = (
        SELECT json_extract(value, '$.id')
        FROM json_each(NEW.nodes_json)
        WHERE json_extract(value, '$.scheduleEntryId') = project_schedules.id
        LIMIT 1
      ),
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id IN (
    SELECT json_extract(value, '$.scheduleEntryId')
    FROM json_each(NEW.nodes_json)
    WHERE json_extract(value, '$.scheduleEntryId') IS NOT NULL
  );

  DELETE FROM work_tree_restore_requests WHERE id = NEW.id;
END;

CREATE TABLE work_node_position_requests (
  id TEXT PRIMARY KEY NOT NULL,
  tree_id TEXT NOT NULL REFERENCES work_trees(id) ON DELETE CASCADE,
  positions_json TEXT NOT NULL CHECK (json_valid(positions_json)),
  created_at TEXT NOT NULL
);

CREATE TRIGGER work_node_position_request_apply
AFTER INSERT ON work_node_position_requests
BEGIN
  UPDATE work_nodes
  SET position_x = (
        SELECT json_extract(value, '$.x')
        FROM json_each(NEW.positions_json)
        WHERE json_extract(value, '$.id') = work_nodes.id
      ),
      position_y = (
        SELECT json_extract(value, '$.y')
        FROM json_each(NEW.positions_json)
        WHERE json_extract(value, '$.id') = work_nodes.id
      ),
      updated_at = NEW.created_at
  WHERE tree_id = NEW.tree_id
    AND id IN (
      SELECT json_extract(value, '$.id')
      FROM json_each(NEW.positions_json)
    );

  DELETE FROM work_node_position_requests WHERE id = NEW.id;
END;

PRAGMA user_version = 5;

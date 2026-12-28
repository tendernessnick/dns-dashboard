-- 原始发布目录负责原样回放。这里单独保存可查询的结构化事实，未变化的对象仅存一份。
CREATE TABLE IF NOT EXISTS board_release(
 build_id TEXT PRIMARY KEY, made_at TEXT NOT NULL, as_of TEXT NOT NULL, data_as_of TEXT,
 gate TEXT NOT NULL, manifest_sha TEXT NOT NULL UNIQUE, manifest_json TEXT NOT NULL,
 source_dir TEXT NOT NULL, recorded_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS board_event(
 event_id TEXT PRIMARY KEY, built TEXT NOT NULL REFERENCES board_release(build_id),
 event_time TEXT NOT NULL, event_kind TEXT NOT NULL, receipt TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_event_time ON board_event(event_time,built);
CREATE TABLE IF NOT EXISTS payload(
 sha TEXT PRIMARY KEY, codec TEXT NOT NULL CHECK(codec='zlib-json-utf8'), bytes INTEGER NOT NULL,
 content BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS report_asset(
 build_id TEXT NOT NULL REFERENCES board_release(build_id), part TEXT NOT NULL, source_key TEXT NOT NULL,
 sha TEXT NOT NULL REFERENCES payload(sha), PRIMARY KEY(build_id,part,source_key));
CREATE TABLE IF NOT EXISTS module_view(
 build_id TEXT NOT NULL REFERENCES board_release(build_id), page TEXT NOT NULL, module_id TEXT NOT NULL,
 legacy TEXT NOT NULL, sources TEXT NOT NULL, card_kind TEXT NOT NULL, page_sha TEXT NOT NULL,
 PRIMARY KEY(build_id,page,module_id));
CREATE TABLE IF NOT EXISTS metric_series(
 build_id TEXT NOT NULL REFERENCES board_release(build_id), pid TEXT NOT NULL, series_sha TEXT NOT NULL REFERENCES payload(sha),
 label TEXT NOT NULL, key_type TEXT, source TEXT, columns_json TEXT NOT NULL, PRIMARY KEY(build_id,pid));
CREATE INDEX IF NOT EXISTS ix_metric_pid ON metric_series(pid,build_id);
CREATE TABLE IF NOT EXISTS metric_row(
 series_sha TEXT NOT NULL REFERENCES payload(sha), pos INTEGER NOT NULL, raw_key TEXT, observed_on TEXT,
 value_json TEXT NOT NULL, PRIMARY KEY(series_sha,pos));
CREATE INDEX IF NOT EXISTS ix_metric_date ON metric_row(observed_on,series_sha);
CREATE VIEW IF NOT EXISTS metric_history AS SELECT s.build_id,b.made_at,b.as_of,s.pid,s.label,
 s.key_type,s.source,s.columns_json,r.pos,r.raw_key,r.observed_on,r.value_json
 FROM metric_series s JOIN board_release b USING(build_id) JOIN metric_row r USING(series_sha);


PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS raw_document (
 digest TEXT NOT NULL, source TEXT NOT NULL, station TEXT NOT NULL, year INT NOT NULL,
 url TEXT NOT NULL, raw_path TEXT NOT NULL, first_received TEXT NOT NULL, records INT NOT NULL,
 PRIMARY KEY (source, station, year, digest)
);
CREATE TABLE IF NOT EXISTS receipt (
 received TEXT NOT NULL, source TEXT NOT NULL, station TEXT NOT NULL, year INT NOT NULL,
 status TEXT NOT NULL, digest TEXT, error TEXT, PRIMARY KEY(received,source,station,year)
);
CREATE TABLE IF NOT EXISTS day_value (
 station TEXT NOT NULL, day_utc TEXT NOT NULL, kind TEXT NOT NULL, digest TEXT NOT NULL,
 max_wind_ms REAL, mean_vis_km REAL, precipitation_mm REAL, weather_flags TEXT, max_wave_m REAL,
 wind_obs INT, wave_obs INT, vis_obs INT, precip_flag TEXT, PRIMARY KEY (station, day_utc, digest)
);
CREATE INDEX IF NOT EXISTS idx_day ON day_value(station,day_utc);
CREATE TABLE IF NOT EXISTS wx_signal (
 kind TEXT NOT NULL, station TEXT NOT NULL, issued TEXT NOT NULL, valid_from TEXT, valid_to TEXT,
 digest TEXT NOT NULL, normalized_json TEXT NOT NULL, PRIMARY KEY(kind,station,issued,digest)
);
-- 解析规则变动后保留修订痕迹。正式查询通过 verified_signal 跳过已纠正的旧时刻。
CREATE TABLE IF NOT EXISTS signal_correction (
 kind TEXT NOT NULL, station TEXT NOT NULL, previous_issue TEXT NOT NULL, digest TEXT NOT NULL,
 corrected_issue TEXT NOT NULL, reason TEXT NOT NULL, verified_at TEXT NOT NULL,
 PRIMARY KEY(kind,station,previous_issue,digest),
 FOREIGN KEY(kind,station,previous_issue,digest) REFERENCES wx_signal(kind,station,issued,digest),
 FOREIGN KEY(kind,station,corrected_issue,digest) REFERENCES wx_signal(kind,station,issued,digest)
);
CREATE VIEW IF NOT EXISTS verified_signal AS
 SELECT w.* FROM wx_signal w WHERE NOT EXISTS (
   SELECT 1 FROM signal_correction c WHERE c.kind=w.kind AND c.station=w.station
   AND c.previous_issue=w.issued AND c.digest=w.digest
 );
CREATE TABLE IF NOT EXISTS cyclone_visit (
 point TEXT NOT NULL, month_utc TEXT NOT NULL, storm TEXT NOT NULL,
 event_utc TEXT NOT NULL, nearest_km REAL NOT NULL, max_grade INT NOT NULL, name TEXT NOT NULL,
 digest TEXT NOT NULL, rule TEXT NOT NULL, PRIMARY KEY(point,month_utc,storm,digest,rule)
);
CREATE TABLE IF NOT EXISTS wx_run (
 batch TEXT PRIMARY KEY, built_at TEXT NOT NULL, rule TEXT NOT NULL, policy_json TEXT NOT NULL,
 source_refs TEXT NOT NULL, result_sha TEXT NOT NULL, payload BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS monthly_rate (
 batch TEXT NOT NULL REFERENCES wx_run(batch), station TEXT NOT NULL, ym TEXT NOT NULL,
 measure TEXT NOT NULL, hits INT NOT NULL, observed INT NOT NULL, possible INT NOT NULL,
 eligible INT NOT NULL, PRIMARY KEY(batch,station,ym,measure)
);
CREATE INDEX IF NOT EXISTS idx_month ON monthly_rate(station,measure,ym);
CREATE TABLE IF NOT EXISTS batch_review (
 batch TEXT NOT NULL REFERENCES wx_run(batch), checked_at TEXT NOT NULL, state TEXT NOT NULL,
 notes TEXT NOT NULL, PRIMARY KEY(batch,checked_at,state),
 CHECK(state IN ('checked','superseded','mismatch'))
);

CREATE TABLE IF NOT EXISTS thermal_value (
 station TEXT NOT NULL, day_utc TEXT NOT NULL, digest TEXT NOT NULL, high_c REAL, low_c REAL,
 PRIMARY KEY(station,day_utc,digest),
 FOREIGN KEY(station,day_utc,digest) REFERENCES day_value(station,day_utc,digest)
);
CREATE TABLE IF NOT EXISTS shipment_version(
 event_id TEXT NOT NULL, as_of TEXT NOT NULL, mode TEXT NOT NULL, station TEXT NOT NULL, planned_utc TEXT NOT NULL,
 actual_utc TEXT, cause TEXT NOT NULL, extra_minor INT, currency TEXT, note_ref TEXT,
 digest TEXT NOT NULL, imported TEXT NOT NULL, PRIMARY KEY(event_id,as_of)
);

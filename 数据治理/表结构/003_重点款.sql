-- 选品名单与复查事实分开维护。同一 ASIN 可以跨期复查，也可以同时属于多个关注角色。
CREATE TABLE IF NOT EXISTS watch_item(
 run_id TEXT NOT NULL REFERENCES market_run(run_id), site TEXT NOT NULL, asin TEXT NOT NULL, segment TEXT NOT NULL,
 brand TEXT NOT NULL, leaf TEXT NOT NULL, roles TEXT NOT NULL, picked_from TEXT NOT NULL, picked_at TEXT NOT NULL,
 source_id TEXT NOT NULL REFERENCES evidence(source_id), source_line INTEGER NOT NULL, observed_price NUMERIC,
 observed_units INTEGER NOT NULL CHECK(observed_units>0), currency TEXT NOT NULL,
 detail_id TEXT REFERENCES evidence(source_id), PRIMARY KEY(run_id,site,asin));
CREATE TABLE IF NOT EXISTS detail_observation(
 source_id TEXT PRIMARY KEY REFERENCES evidence(source_id), fetched TEXT NOT NULL, site TEXT NOT NULL, asin TEXT NOT NULL,
 brand TEXT NOT NULL, parent TEXT NOT NULL, price NUMERIC, currency TEXT NOT NULL, units INTEGER, raw_volume TEXT NOT NULL,
 seller_type TEXT NOT NULL, fba INTEGER CHECK(fba IS NULL OR fba IN (0,1)), nodes TEXT NOT NULL,
 CHECK(units IS NULL OR units>0), CHECK(price IS NULL OR price>0));
CREATE INDEX IF NOT EXISTS ix_detail_track ON detail_observation(site,asin,fetched);
CREATE VIEW IF NOT EXISTS watch_history AS
 SELECT w.run_id,w.site,w.asin,w.segment,w.leaf,w.brand,w.roles,w.picked_at,w.picked_from,w.observed_units,
        w.observed_price,w.currency AS source_currency,w.source_id AS initial_source,d.source_id AS detail_source,
        d.fetched,d.price,d.currency,d.units,d.raw_volume,d.seller_type,d.fba,d.nodes,d.parent,d.brand AS detail_brand
 FROM watch_item w LEFT JOIN detail_observation d ON w.site=d.site AND w.asin=d.asin AND substr(d.fetched,1,10)>=w.picked_at;

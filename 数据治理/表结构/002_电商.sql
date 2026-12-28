-- 保留同一次查询的重复行和异常值，在独立判定表管理去留。原件可由相对路径和摘要复验。
CREATE TABLE IF NOT EXISTS evidence(
 source_id TEXT PRIMARY KEY, source_type TEXT NOT NULL, fetched TEXT NOT NULL, source_path TEXT NOT NULL,
 source_sha TEXT NOT NULL, arguments TEXT NOT NULL, received INTEGER NOT NULL, UNIQUE(source_path,source_sha,arguments));
CREATE TABLE IF NOT EXISTS product_observation(
 source_id TEXT NOT NULL REFERENCES evidence(source_id), line INTEGER NOT NULL, site TEXT NOT NULL,
 node TEXT NOT NULL, as_of TEXT NOT NULL, period TEXT NOT NULL, pool TEXT NOT NULL,
 asin TEXT NOT NULL,parent TEXT,brand TEXT,title TEXT,price NUMERIC,currency TEXT,units INTEGER,amount NUMERIC,
 merchant TEXT,delivery TEXT,store INTEGER,vendors INTEGER,listed TEXT,category_label TEXT,
 PRIMARY KEY(source_id,line,node));
CREATE INDEX IF NOT EXISTS ix_selection ON product_observation(site,as_of,pool,node,asin);
CREATE INDEX IF NOT EXISTS ix_asin ON product_observation(asin,site,period);
CREATE TABLE IF NOT EXISTS node_metric(
 source_id TEXT NOT NULL REFERENCES evidence(source_id),site TEXT NOT NULL,node TEXT NOT NULL,
 period TEXT NOT NULL,measure TEXT NOT NULL,raw_value REAL, unit TEXT NOT NULL,
 PRIMARY KEY(source_id,site,node,period,measure));
CREATE TABLE IF NOT EXISTS asin_metric(
 source_id TEXT NOT NULL REFERENCES evidence(source_id),site TEXT NOT NULL,asin TEXT NOT NULL,
 period TEXT NOT NULL,measure TEXT NOT NULL,raw_value REAL,unit TEXT NOT NULL,
 PRIMARY KEY(source_id,site,asin,period,measure));
CREATE TABLE IF NOT EXISTS market_run(
 run_id TEXT PRIMARY KEY,as_of TEXT NOT NULL,rule_version TEXT NOT NULL,rule_sha TEXT NOT NULL,
 rule_json TEXT NOT NULL,source_manifest TEXT NOT NULL,summary_sha TEXT NOT NULL REFERENCES payload(sha),
 created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS coverage(
 run_id TEXT NOT NULL REFERENCES market_run(run_id),source_id TEXT NOT NULL REFERENCES evidence(source_id),
 PRIMARY KEY(run_id,source_id));
CREATE TABLE IF NOT EXISTS selection(
 run_id TEXT NOT NULL REFERENCES market_run(run_id),source_id TEXT NOT NULL,line INTEGER NOT NULL,node TEXT NOT NULL,
 segment TEXT NOT NULL,leaf TEXT NOT NULL,state TEXT NOT NULL,reason TEXT NOT NULL,signal TEXT,
 PRIMARY KEY(run_id,source_id,line,node),
 FOREIGN KEY(source_id,line,node) REFERENCES product_observation(source_id,line,node));
CREATE INDEX IF NOT EXISTS ix_state ON selection(run_id,state,segment);
CREATE VIEW IF NOT EXISTS selected_products AS
 SELECT d.run_id,d.segment,d.leaf,d.state,d.reason,d.signal,p.* FROM selection d
 JOIN product_observation p USING(source_id,line,node);
CREATE TABLE IF NOT EXISTS taxonomy_history(
 run_id TEXT NOT NULL REFERENCES market_run(run_id),site TEXT NOT NULL,node TEXT NOT NULL,segment TEXT NOT NULL,
 leaf TEXT NOT NULL,leaf_label TEXT NOT NULL,local_name TEXT,parents TEXT NOT NULL,evidence_type TEXT NOT NULL,
 PRIMARY KEY(run_id,site,node));
CREATE TABLE IF NOT EXISTS market_summary(
 run_id TEXT NOT NULL REFERENCES market_run(run_id),site TEXT NOT NULL,segment TEXT NOT NULL,
 block TEXT NOT NULL,period TEXT NOT NULL,row_key TEXT NOT NULL,summary TEXT NOT NULL,
 PRIMARY KEY(run_id,site,segment,block,period,row_key));
CREATE VIEW IF NOT EXISTS price_history AS
 SELECT m.run_id,r.as_of,m.site,m.segment,m.period,m.row_key,m.summary
 FROM market_summary m JOIN market_run r USING(run_id) WHERE block='band';


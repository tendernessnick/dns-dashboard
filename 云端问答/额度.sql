-- 只创建本看板专用的额度表及 RPC。普通客户端没有表权限，函数使用调用方权限。
-- 版本 1 仅首次安装时运行。重复安装会在 CREATE 时安全失败。
BEGIN;
CREATE SCHEMA dns_board_ai;
REVOKE ALL ON SCHEMA dns_board_ai FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA dns_board_ai TO service_role;
CREATE TABLE dns_board_ai.turns (
  day date NOT NULL,
  ticket uuid NOT NULL,
  peer text NOT NULL CHECK (length(peer)=24),
  opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','answered','unavailable','empty','withheld')),
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  elapsed_ms integer NOT NULL DEFAULT 0,
  external_count smallint NOT NULL DEFAULT 0,
  PRIMARY KEY(day,ticket)
);
ALTER TABLE dns_board_ai.turns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON dns_board_ai.turns FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON dns_board_ai.turns TO service_role;

CREATE FUNCTION public.dns_board_ai_quota_v1(
  p_action text, p_ticket uuid, p_peer text,
  p_input integer DEFAULT 0, p_output integer DEFAULT 0,
  p_elapsed integer DEFAULT 0, p_web integer DEFAULT 0
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $q$
DECLARE
  today date := (clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date;
  v_count integer; v_minute integer; v_client integer; v_reason text := 'ok';
BEGIN
  IF p_action IS NULL OR p_peer IS NULL OR p_peer !~ '^[a-f0-9]{24}$' OR p_ticket IS NULL
    OR p_action NOT IN ('reserve','answered','unavailable','empty','withheld')
  THEN RAISE EXCEPTION 'invalid request'; END IF;
  -- 在数据库内串行化额度变更。锁在事务结束时自动释放，不占用模型推理时间。
  PERFORM pg_advisory_xact_lock(741375291, 20481206);
  IF p_action <> 'reserve' THEN
    IF p_input NOT BETWEEN 0 AND 1000000
      OR p_output NOT BETWEEN 0 AND 100000 OR p_elapsed NOT BETWEEN 0 AND 180000
      OR p_web NOT BETWEEN 0 AND 4 THEN RAISE EXCEPTION 'invalid accounting'; END IF;
    UPDATE dns_board_ai.turns SET state=p_action, input_tokens=p_input,
      output_tokens=p_output, elapsed_ms=p_elapsed, external_count=p_web
    WHERE day IN (today, today - 1) AND ticket=p_ticket AND peer=p_peer AND state='pending';
    IF NOT FOUND THEN v_reason:='unknown'; END IF;
  END IF;
  SELECT count(*) FILTER (WHERE day=today),
    count(*) FILTER (WHERE opened_at>clock_timestamp()-interval '1 minute'),
    count(*) FILTER (WHERE peer=p_peer AND opened_at>clock_timestamp()-interval '1 minute')
    INTO v_count,v_minute,v_client FROM dns_board_ai.turns WHERE day >= today-1;
  IF p_action='reserve' THEN
    IF EXISTS(SELECT 1 FROM dns_board_ai.turns WHERE day>=today-1 AND ticket=p_ticket) THEN v_reason:='duplicate';
    ELSIF v_count >= 100 THEN v_reason:='day';
    ELSIF v_minute>=20 OR v_client>=8 THEN v_reason:='pace';
    ELSE
      IF v_count=0 THEN DELETE FROM dns_board_ai.turns WHERE day<today-30; END IF;
      INSERT INTO dns_board_ai.turns(day,ticket,peer) VALUES(today,p_ticket,p_peer);
      v_count:=v_count+1;
    END IF;
  END IF;
  RETURN jsonb_build_object('code',v_reason,'day',today,'used',v_count,'limit',100);
END;
$q$;
REVOKE ALL ON FUNCTION public.dns_board_ai_quota_v1(text,uuid,text,integer,integer,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dns_board_ai_quota_v1(text,uuid,text,integer,integer,integer,integer) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;

BEGIN;
DO $test$
DECLARE k uuid; r jsonb; i int; t text := repeat('a',24);
BEGIN
 IF EXISTS(SELECT 1 FROM dns_board_ai.turns) THEN RAISE EXCEPTION 'not isolated'; END IF;
 IF has_function_privilege('anon','public.dns_board_ai_quota_v1(text,uuid,text,integer,integer,integer,integer)','execute') OR has_function_privilege('authenticated','public.dns_board_ai_quota_v1(text,uuid,text,integer,integer,integer,integer)','execute') OR has_table_privilege('anon','dns_board_ai.turns','select') OR NOT has_function_privilege('service_role','public.dns_board_ai_quota_v1(text,uuid,text,integer,integer,integer,integer)','execute') THEN RAISE EXCEPTION 'permissions'; END IF;
 FOR i IN 1..100 LOOP
    k:=gen_random_uuid(); r:= public.dns_board_ai_quota_v1('reserve',k,t);
    IF r->>'code' <> 'ok' OR (r->>'used')::int<>i THEN RAISE EXCEPTION 'reserve % %',i,r; END IF;
    IF i=1 AND public.dns_board_ai_quota_v1('reserve',k,t)->>'code'<>'duplicate' THEN RAISE EXCEPTION 'replay'; END IF;
    IF i=8 AND public.dns_board_ai_quota_v1('reserve',gen_random_uuid(),t)->>'code'<>'pace' THEN RAISE EXCEPTION 'pace'; END IF;
    IF public.dns_board_ai_quota_v1('answered',k,t,2000,350,5200,2)->>'code'<>'ok' THEN RAISE EXCEPTION 'settle'; END IF;
    IF (i % 8)=0 THEN UPDATE dns_board_ai.turns SET opened_at=clock_timestamp()-interval '2 minutes'; END IF;
 END LOOP;
 IF public.dns_board_ai_quota_v1('reserve',gen_random_uuid(),t)->>'code'<>'day' THEN RAISE EXCEPTION '101'; END IF;
END
$test$;
ROLLBACK;

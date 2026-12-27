-- Rolled-back production test: a second pass with the same run key must enqueue nothing (needs a fresh SUCCESS probe, <6 h).
-- Expected: 'RESULT: pass1_enqueued=8 pass2_enqueued=0 pass2_skip_already=8 duplicate_keys=0 ; PASS'
DO $t$
DECLARE r record; d date; cutoff date := (now() at time zone 'Asia/Kolkata')::date-1; k text := 'redo-daily-ZZTEST'; p1 int:=0; p2 int:=0; sk2 int:=0; dup int;
BEGIN
  FOR pass IN 1..2 LOOP
    FOR r IN SELECT company,fy_from,fy_to FROM public.inv_movement_company WHERE active AND fy_from<=cutoff AND fy_to>=cutoff-7 LOOP
      IF NOT public.inv_company_probe_ok(r.company) THEN RAISE EXCEPTION 'RESULT: probe not fresh for % (cannot test now)', r.company; END IF;
      FOR d IN SELECT g::date FROM generate_series(greatest(r.fy_from,cutoff-7),least(r.fy_to,cutoff),interval '1 day') g LOOP
        IF pass=1 THEN SELECT p1 + count(*) FILTER (WHERE action='ENQUEUED') INTO p1 FROM public.enqueue_inv_movement_range(r.company,d,d,k,8,0,500,false,false);
        ELSE SELECT p2 + count(*) FILTER (WHERE action='ENQUEUED'), sk2 + count(*) FILTER (WHERE action='SKIP_ALREADY_ENQUEUED') INTO p2, sk2 FROM public.enqueue_inv_movement_range(r.company,d,d,k,8,0,500,false,false);
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  SELECT count(*) - count(distinct idempotency_key) INTO dup FROM public.etl_jobs WHERE idempotency_key like '%|run='||k;
  RAISE EXCEPTION 'RESULT: pass1_enqueued=% pass2_enqueued=% pass2_skip_already=% duplicate_keys=% ; %', p1, p2, sk2, dup, CASE WHEN p1>0 AND p2=0 AND sk2=p1 AND dup=0 THEN 'PASS' ELSE 'FAIL' END;
END $t$;

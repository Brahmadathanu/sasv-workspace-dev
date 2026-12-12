BEGIN; SELECT pg_advisory_xact_lock(60120261211::bigint); SELECT pg_sleep(6); COMMIT;

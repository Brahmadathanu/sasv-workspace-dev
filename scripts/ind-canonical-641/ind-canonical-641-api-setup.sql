-- Disposable fixture only (never a linked database): the PostgREST connection role for the signed-HTTP test of the IND publishers.
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='fixture_api_ind641') THEN CREATE ROLE fixture_api_ind641 LOGIN NOINHERIT PASSWORD 'fixture-only'; END IF; END $$;
GRANT anon, authenticated, service_role TO fixture_api_ind641;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

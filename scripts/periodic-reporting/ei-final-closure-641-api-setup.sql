-- Disposable fixture only (never a linked database): API principals for the signed-HTTP test of the final-closure candidate.
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='fixture_api_641') THEN CREATE ROLE fixture_api_641 LOGIN NOINHERIT PASSWORD 'fixture-only'; END IF; END $$;
GRANT anon, authenticated TO fixture_api_641;
-- PostgREST publishes claims as request.jwt.claims (JSON); production auth.uid() reads the same
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
$$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

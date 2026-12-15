-- Only on the disposable fixture after run.sql.
CREATE ROLE fixture_api LOGIN NOINHERIT PASSWORD 'fixture-only';
GRANT anon,authenticated,service_role TO fixture_api;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
$$;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT (auth.jwt()->>'sub')::uuid
$$;

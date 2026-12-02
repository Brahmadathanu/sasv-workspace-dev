-- Run as DBA before R4. Bind the dedicated credential out of band via the orchestrator.
\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE sasv_retention_executor NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
ALTER ROLE sasv_retention_executor SET lock_timeout='5s';
ALTER ROLE sasv_retention_executor SET statement_timeout='60s';
ALTER ROLE sasv_retention_executor SET idle_in_transaction_session_timeout='30s';
COMMIT;
-- R4/R5 grant only named function execution and schema usage.
-- DBA enables LOGIN after provisioning the credential and testing direct DML denial.

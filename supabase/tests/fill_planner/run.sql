\set ON_ERROR_STOP on
-- Dedicated disposable empty local cluster ONLY.
\ir fixture.sql
\ir ../../migrations/20261215153000_fill_planner_canonical.sql
\ir ../../../docs/fill-planner/sql/canonical_allocation_regression.sql
\ir extra.sql
\ir integration.sql
\ir roles.sql
\ir fixed.sql
\ir cohort.sql
\ir exposure.sql

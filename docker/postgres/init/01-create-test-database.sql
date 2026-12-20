-- Runs once, when the db volume is first initialised.
-- Integration tests use a separate database so they can freely truncate tables.
CREATE DATABASE vanguard_test OWNER vanguard;

-- Users who have signed up. A row is made the first time someone calls the API with a valid
-- Firebase ID token for a verified email.
--
-- Conventions for every table:
--   * STRICT, so column types are enforced.
--   * IDs are TEXT, made by the application.
--   * Timestamps are UTC, always YYYY-MM-DDTHH:MM:SSZ, so text order is time order.
CREATE TABLE users (
  id           TEXT NOT NULL PRIMARY KEY,
  auth_subject TEXT NOT NULL UNIQUE,                             -- the Firebase uid
  email        TEXT NOT NULL UNIQUE CHECK (email LIKE '%_@_%'),  -- refreshed from the token on each visit
  created_at   TEXT NOT NULL CHECK (created_at LIKE '____-__-__T__:__:__Z')
) STRICT;
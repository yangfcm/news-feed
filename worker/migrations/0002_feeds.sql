-- Sources, the items fetched from them, and who follows which.
--
-- Sources and their items are shared: a source is fetched once, whoever follows it. A user
-- sees every item of every source they follow, including those fetched before they followed it.
-- Same conventions as 0001: STRICT tables, TEXT ids made by the application, UTC timestamps
-- as YYYY-MM-DDTHH:MM:SSZ.

-- A source: a blog's or podcast's RSS/Atom feed, or a YouTube channel. One row per address.
CREATE TABLE feeds (
  id              TEXT    NOT NULL PRIMARY KEY,
  type            TEXT    NOT NULL CHECK (type IN ('Blog', 'Podcast', 'YouTube')),
  url             TEXT    NOT NULL UNIQUE CHECK (url LIKE 'https://%' OR url LIKE 'http://%'),  -- what is fetched
  slug            TEXT    NOT NULL UNIQUE CHECK (slug <> ''),       -- the source page's address: /source/<slug>/
  title           TEXT    NOT NULL CHECK (title <> ''),
  site_url        TEXT,                                             -- the source's own home page
  image_url       TEXT,
  youtube_channel TEXT    UNIQUE,                                   -- the UC… id, for YouTube only
  -- Fetching. etag and last_modified make the next request conditional: an unchanged feed
  -- answers 304 with no body. error_count, reset on success, lets a failing feed back off.
  etag            TEXT,
  last_modified   TEXT,
  fetched_at      TEXT    CHECK (fetched_at IS NULL OR fetched_at LIKE '____-__-__T__:__:__Z'),
  last_error      TEXT,
  error_count     INTEGER NOT NULL DEFAULT 0 CHECK (error_count >= 0),
  created_at      TEXT    NOT NULL CHECK (created_at LIKE '____-__-__T__:__:__Z'),
  CHECK ((type = 'YouTube') = (youtube_channel IS NOT NULL))
) STRICT;

-- An item of a source: a post, an episode or a video.
CREATE TABLE items (
  id           TEXT    NOT NULL PRIMARY KEY,
  feed_id      TEXT    NOT NULL REFERENCES feeds (id) ON DELETE CASCADE,
  guid         TEXT    NOT NULL CHECK (guid <> ''),  -- its id in the feed: RSS guid, Atom id, YouTube video id
  title        TEXT    NOT NULL CHECK (title <> ''),
  url          TEXT    NOT NULL CHECK (url <> ''),
  published_at TEXT    NOT NULL CHECK (published_at LIKE '____-__-__T__:__:__Z'),
  excerpt      TEXT,                                 -- the feed's own description, as plain text, shortened
  image_url    TEXT,
  audio_url    TEXT,                                 -- podcasts
  video_id     TEXT,                                 -- YouTube
  duration     INTEGER CHECK (duration IS NULL OR duration >= 0),  -- seconds
  created_at   TEXT    NOT NULL CHECK (created_at LIKE '____-__-__T__:__:__Z'),  -- when first fetched
  UNIQUE (feed_id, guid)
) STRICT;
-- A day's or a month's items of a user's sources, and a source's page, newest first.
CREATE INDEX items_by_feed ON items (feed_id, published_at, id);

-- A user following a source, with their own name and categories for it.
CREATE TABLE subscriptions (
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  feed_id    TEXT NOT NULL REFERENCES feeds (id) ON DELETE CASCADE,
  title      TEXT CHECK (title IS NULL OR title <> ''),         -- the user's own name for it; NULL: the source's
  categories TEXT NOT NULL DEFAULT '[]' CHECK (categories LIKE '[%]'),  -- JSON array of strings
  created_at TEXT NOT NULL CHECK (created_at LIKE '____-__-__T__:__:__Z'),
  PRIMARY KEY (user_id, feed_id)
) STRICT;
-- The fetcher: which sources anyone follows.
CREATE INDEX subscriptions_by_feed ON subscriptions (feed_id);
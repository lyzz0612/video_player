/**
 * 表结构。没有存量数据，幂等建表即可，不引入迁移框架。
 * 结构参考 Kodi 的 movie / actor_link / genre_link / sets / art / bookmark，主键换成番号。
 */
export const SCHEMA_VERSION = 2;

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS account (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  kind          TEXT NOT NULL CHECK (kind IN ('webdav', 'jellyfin')),
  name          TEXT NOT NULL,
  base_url      TEXT NOT NULL,
  username      TEXT NOT NULL DEFAULT '',
  roots_json    TEXT NOT NULL DEFAULT '["/"]',
  created_at    INTEGER NOT NULL,
  last_scan_at  INTEGER,
  last_error    TEXT
);

CREATE TABLE IF NOT EXISTS item (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  code            TEXT NOT NULL UNIQUE,
  title           TEXT,
  original_title  TEXT,
  plot            TEXT,
  release_date    TEXT,
  duration_min    REAL,
  studio          TEXT,
  rating          REAL,
  poster_url      TEXT,
  fanart_url      TEXT,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS media (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id    INTEGER NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  remote_path   TEXT NOT NULL,
  size          INTEGER NOT NULL DEFAULT 0,
  etag          TEXT,
  modified_at   INTEGER,
  part          INTEGER,
  mods_json     TEXT NOT NULL DEFAULT '[]',
  width         INTEGER,
  height        INTEGER,
  duration_sec  REAL,
  status        TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'missing')),
  seen_at       INTEGER NOT NULL,
  UNIQUE (account_id, remote_path)
);

CREATE TABLE IF NOT EXISTS item_media (
  item_id   INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
  media_id  INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  PRIMARY KEY (item_id, media_id)
);

CREATE TABLE IF NOT EXISTS person (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  name   TEXT NOT NULL UNIQUE,
  thumb  TEXT
);

CREATE TABLE IF NOT EXISTS credit (
  item_id    INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
  person_id  INTEGER NOT NULL REFERENCES person(id) ON DELETE CASCADE,
  role       TEXT NOT NULL DEFAULT 'actor',
  ord        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (item_id, person_id, role)
);

CREATE TABLE IF NOT EXISTS tag (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  name  TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS item_tag (
  item_id  INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
  tag_id   INTEGER NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
  PRIMARY KEY (item_id, tag_id)
);

CREATE TABLE IF NOT EXISTS collection (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  name  TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS collection_item (
  collection_id  INTEGER NOT NULL REFERENCES collection(id) ON DELETE CASCADE,
  item_id        INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
  PRIMARY KEY (collection_id, item_id)
);

CREATE TABLE IF NOT EXISTS user_state (
  item_id         INTEGER PRIMARY KEY REFERENCES item(id) ON DELETE CASCADE,
  favorite        INTEGER NOT NULL DEFAULT 0,
  played          INTEGER NOT NULL DEFAULT 0,
  position_sec    REAL NOT NULL DEFAULT 0,
  duration_sec    REAL,
  last_media_id   INTEGER,
  updated_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS import_payload (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id      INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
  origin       TEXT NOT NULL,
  raw          TEXT NOT NULL,
  imported_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS setting (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);

-- 额外剧照：片商目录里的 extrafanart/ 下的图片，没有就不插行
CREATE TABLE IF NOT EXISTS item_image (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id  INTEGER NOT NULL REFERENCES item(id) ON DELETE CASCADE,
  media_id INTEGER REFERENCES media(id) ON DELETE CASCADE,
  url      TEXT NOT NULL,
  ord      INTEGER NOT NULL DEFAULT 0,
  UNIQUE(item_id, url)
);

CREATE INDEX IF NOT EXISTS idx_item_image_item ON item_image(item_id);

CREATE INDEX IF NOT EXISTS idx_item_created ON item(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_credit_person ON credit(person_id);
CREATE INDEX IF NOT EXISTS idx_item_tag_tag ON item_tag(tag_id);
CREATE INDEX IF NOT EXISTS idx_collection_item_item ON collection_item(item_id);
CREATE INDEX IF NOT EXISTS idx_media_account ON media(account_id);
CREATE INDEX IF NOT EXISTS idx_user_state_updated ON user_state(updated_at DESC);
`;

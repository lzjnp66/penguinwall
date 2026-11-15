/* The sidecar's only state: one SQLite file under <exe>\data (the kernel passes --db; a standalone run
 * falls back to %LOCALAPPDATA%\penguin-wall).
 *
 * node:sqlite ships with Node itself, so there is no native module to compile and nothing to
 * install next to the wallpaper. Everything the panel and the desktop need to agree on - the
 * current track, the queue, cached lyrics - ends up in these tables.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA_VERSION = 1;

const DDL = `
create table if not exists meta (key text primary key, value text not null);

create table if not exists track (
  id          text primary key,
  source      text not null,               -- local | url | lx:netease | ...
  source_id   text,
  title       text not null default '',
  artist      text not null default '',
  album       text not null default '',
  duration_ms integer not null default 0,
  path        text,                        -- local file, or the resolved stream url
  added_at    integer not null
);

create table if not exists playlist (
  id         text primary key,
  name       text not null default '',
  kind       text not null default 'queue', -- queue | library | folder
  updated_at integer not null
);

create table if not exists playlist_track (
  playlist_id text not null,
  position    integer not null,
  track_id    text not null,
  primary key (playlist_id, position)
);

-- one row per cached lyric document, keyed by track
create table if not exists lyric (
  track_id  text primary key,
  doc       text not null,
  fetched_at integer not null
);

-- free-form json values: playback state, ui preferences the panel shares with the desktop
create table if not exists state (key text primary key, value text not null);
`;

const UPSERT = 'insert into state(key, value) values(?, ?) '
             + 'on conflict(key) do update set value = excluded.value';

export function openStore(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('pragma journal_mode = wal');
  db.exec('pragma synchronous = normal');
  db.exec(DDL);
  stampSchema(db);

  return {
    file,
    db,

    getState(key, fallback = null) {
      const row = db.prepare('select value from state where key = ?').get(key);
      if (!row) return fallback;
      try { return JSON.parse(row.value); } catch { return fallback; }
    },

    setState(key, value) {
      db.prepare(UPSERT).run(key, JSON.stringify(value));
      return value;
    },

    countTracks() {
      return Number(db.prepare('select count(*) as n from track').get().n);
    },

    tracks(limit = 100) {
      return db.prepare('select * from track order by added_at desc limit ?').all(limit);
    },

    getLyric(trackId) {
      const row = db.prepare('select doc from lyric where track_id = ?').get(trackId);
      if (!row) return null;
      try { return JSON.parse(row.doc); } catch { return null; }
    },

    putLyric(trackId, doc) {
      db.prepare('insert into lyric(track_id, doc, fetched_at) values(?, ?, ?) '
               + 'on conflict(track_id) do update set doc = excluded.doc, fetched_at = excluded.fetched_at')
        .run(trackId, JSON.stringify(doc), Date.now());
    },

    close() {
      try { db.close(); } catch { /* already closed */ }
    },
  };
}

function stampSchema(db) {
  const row = db.prepare('select value from meta where key = ?').get('schema_version');
  const version = row ? Number(row.value) : 0;
  if (version === SCHEMA_VERSION) return;
  db.prepare('insert into meta(key, value) values(?, ?) '
           + 'on conflict(key) do update set value = excluded.value')
    .run('schema_version', String(SCHEMA_VERSION));
}

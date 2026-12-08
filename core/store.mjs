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

-- 导入/解析出来的歌单（链接解析的、.lxmc 文件导入的），整份歌单存成一段 JSON
create table if not exists saved_playlist (
  id         text primary key,             -- 'tx:7687969803' / 'lx:love:1794…'
  name       text not null default '',
  source     text not null default '',
  source_id  text not null default '',
  tracks     text not null,                -- json: [{source,id,name,singer,album,durationMs}]
  added_at   integer not null
);

-- 我的喜欢：一首歌一行，key 是 source:id
create table if not exists favorite (
  id          text primary key,
  source      text not null default '',
  source_id   text not null default '',
  name        text not null default '',
  singer      text not null default '',
  album       text not null default '',
  duration_ms integer not null default 0,
  added_at    integer not null
);

-- free-form json values: playback state, ui preferences the panel shares with the desktop
create table if not exists state (key text primary key, value text not null);
`;

const UPSERT = 'insert into state(key, value) values(?, ?) '
             + 'on conflict(key) do update set value = excluded.value';

// 懒建表：没导过手工歌词时不动既有 core.db 表结构（保持历史 Z5 表数基线）。
const MANUAL_LYRIC_DDL = `
create table if not exists lyric_manual (
  track_id   text primary key,
  title_key  text not null default '',
  doc        text not null,
  updated_at integer not null
);`;

// 懒建表：首次使用影视栏目写入操作时才建 4 张表；未用/关闭时 core.db 保持零变化。
const VIDEO_DDL = `
create table if not exists video_history (
  key          text primary key,
  source_id    text not null,
  detail_id    text not null,
  name         text not null default '',
  cover        text not null default '',
  line_index   integer not null default 0,
  ep_index     integer not null default 0,
  ep_name      text not null default '',
  position_sec real not null default 0,
  duration_sec real not null default 0,
  updated_at   integer not null
);

create table if not exists video_favorite (
  key        text primary key,
  source_id  text not null,
  detail_id  text not null,
  name       text not null default '',
  cover      text not null default '',
  remark     text not null default '',
  added_at   integer not null
);

create table if not exists video_subscription (
  id         text primary key,
  url        text not null,
  name       text not null default '',
  source_ids text not null default '[]',
  updated_at integer not null,
  last_error text not null default ''
);

create table if not exists video_skip (
  key        text primary key,
  intro_sec  real not null default 0,
  outro_sec  real not null default 0,
  updated_at integer not null
);`;

export function openStore(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('pragma journal_mode = wal');
  db.exec('pragma synchronous = normal');
  db.exec(DDL);
  stampSchema(db);

  let manualTableReady = false;
  function hasManualTable() {
    if (manualTableReady) return true;
    const row = db.prepare("select 1 from sqlite_master where type = 'table' and name = 'lyric_manual'").get();
    if (row) { manualTableReady = true; return true; }
    return false;
  }
  function ensureManualTable() {
    if (manualTableReady) return;
    db.exec(MANUAL_LYRIC_DDL);
    manualTableReady = true;
  }

  let videoTablesReady = false;
  function hasVideoTables() {
    if (videoTablesReady) return true;
    const row = db.prepare("select 1 from sqlite_master where type = 'table' and name = 'video_history'").get();
    if (row) { videoTablesReady = true; return true; }
    return false;
  }
  function ensureVideoTables() {
    if (videoTablesReady) return;
    db.exec(VIDEO_DDL);
    videoTablesReady = true;
  }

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

    getManualLyric(trackId) {
      if (!hasManualTable()) return null;
      const row = db.prepare('select doc, title_key, updated_at from lyric_manual where track_id = ?').get(trackId);
      if (!row) return null;
      try { return JSON.parse(row.doc); } catch { return null; }
    },

    putManualLyric(trackId, doc, titleKey = '') {
      ensureManualTable();
      db.prepare('insert into lyric_manual(track_id, title_key, doc, updated_at) values(?, ?, ?, ?) '
               + 'on conflict(track_id) do update set title_key = excluded.title_key, '
               + 'doc = excluded.doc, updated_at = excluded.updated_at')
        .run(String(trackId), String(titleKey || ''), JSON.stringify(doc), Date.now());
    },

    deleteManualLyric(trackId) {
      if (!hasManualTable()) return false;
      const info = db.prepare('delete from lyric_manual where track_id = ?').run(String(trackId));
      return Number(info.changes) > 0;
    },

    close() {
      try { db.close(); } catch { /* already closed */ }
    },

    // ---------------------------------------------------------------- 歌单 / 喜欢

    /** 存过的歌单，新的在前（面板上那排 chips 就是它）。 */
    savedPlaylists() {
      return db.prepare('select id, name, source, source_id as sourceId, added_at as addedAt '
                      + 'from saved_playlist order by added_at desc').all()
        .map((row) => ({ ...row, count: countTracksCell(db, row.id) }));
    },

    savedPlaylist(id) {
      const row = db.prepare('select * from saved_playlist where id = ?').get(String(id || ''));
      if (!row) return null;
      let tracks = [];
      try { tracks = JSON.parse(row.tracks); } catch { tracks = []; }
      return { id: row.id, name: row.name, source: row.source, sourceId: row.source_id,
        addedAt: row.added_at, tracks, count: tracks.length };
    },

    putPlaylist(row) {
      db.prepare('insert into saved_playlist(id, name, source, source_id, tracks, added_at) '
               + 'values(?, ?, ?, ?, ?, ?) on conflict(id) do update set name = excluded.name, '
               + 'source = excluded.source, source_id = excluded.source_id, '
               + 'tracks = excluded.tracks, added_at = excluded.added_at')
        .run(String(row.id), String(row.name || ''), String(row.source || ''),
          String(row.sourceId || ''), JSON.stringify(row.tracks || []), row.addedAt || Date.now());
    },

    removePlaylist(id) {
      const info = db.prepare('delete from saved_playlist where id = ?').run(String(id || ''));
      return Number(info.changes) > 0;
    },

    /** 改名只动 name：id 是「从哪来的」那个键（tx:xxx、lx:文件:时间），改了就找不回原来的歌单了。 */
    renamePlaylist(id, name) {
      const info = db.prepare('update saved_playlist set name = ? where id = ?')
        .run(String(name || ''), String(id || ''));
      return Number(info.changes) > 0;
    },

    // `id` returns the platform id, not the table key: the panel plays straight from this list,
    // and every play path wants source + platform id (the key is source:id, rebuilt on the way in).
    favorites() {
      return db.prepare('select source, source_id as id, source_id as sourceId, name, singer, album, '
                      + 'duration_ms as durationMs, added_at as addedAt from favorite '
                      + 'order by added_at desc').all();
    },

    putFavorite(track) {
      db.prepare('insert into favorite(id, source, source_id, name, singer, album, duration_ms, added_at) '
               + 'values(?, ?, ?, ?, ?, ?, ?, ?) on conflict(id) do update set name = excluded.name, '
               + 'singer = excluded.singer, album = excluded.album, duration_ms = excluded.duration_ms')
        .run(String(track.id), String(track.source || ''), String(track.sourceId || ''),
          String(track.name || ''), String(track.singer || ''), String(track.album || ''),
          Number(track.durationMs) || 0, Date.now());
    },

    removeFavorite(id) {
      const info = db.prepare('delete from favorite where id = ?').run(String(id || ''));
      return Number(info.changes) > 0;
    },

    // ---------------------------------------------------------------- 影视懒建表 CRUD

    listVideoHistory(limit = 100) {
      if (!hasVideoTables()) return [];
      return db.prepare('select key, source_id as sourceId, detail_id as detailId, name, cover, '
                      + 'line_index as lineIndex, ep_index as epIndex, ep_name as epName, '
                      + 'position_sec as positionSec, duration_sec as durationSec, updated_at as updatedAt '
                      + 'from video_history order by updated_at desc limit ?').all(limit);
    },

    getVideoHistory(key) {
      if (!hasVideoTables()) return null;
      return db.prepare('select key, source_id as sourceId, detail_id as detailId, name, cover, '
                      + 'line_index as lineIndex, ep_index as epIndex, ep_name as epName, '
                      + 'position_sec as positionSec, duration_sec as durationSec, updated_at as updatedAt '
                      + 'from video_history where key = ?').get(String(key || '')) || null;
    },

    putVideoHistory(entry) {
      ensureVideoTables();
      const key = String(entry.key || `${entry.sourceId || ''}:${entry.detailId || ''}`);
      const now = Number(entry.updatedAt) || Date.now();
      db.prepare('insert into video_history(key, source_id, detail_id, name, cover, line_index, ep_index, ep_name, position_sec, duration_sec, updated_at) '
               + 'values(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) on conflict(key) do update set '
               + 'name = excluded.name, cover = excluded.cover, line_index = excluded.line_index, '
               + 'ep_index = excluded.ep_index, ep_name = excluded.ep_name, position_sec = excluded.position_sec, '
               + 'duration_sec = excluded.duration_sec, updated_at = excluded.updated_at')
        .run(
          key,
          String(entry.sourceId || ''),
          String(entry.detailId || ''),
          String(entry.name || ''),
          String(entry.cover || ''),
          Number(entry.lineIndex) || 0,
          Number(entry.epIndex) || 0,
          String(entry.epName || ''),
          Number(entry.positionSec) || 0,
          Number(entry.durationSec) || 0,
          now
        );
      return key;
    },

    removeVideoHistory(key) {
      if (!hasVideoTables()) return false;
      const info = db.prepare('delete from video_history where key = ?').run(String(key || ''));
      return Number(info.changes) > 0;
    },

    clearVideoHistory() {
      if (!hasVideoTables()) return 0;
      const info = db.prepare('delete from video_history').run();
      return Number(info.changes) || 0;
    },

    listVideoFavorites() {
      if (!hasVideoTables()) return [];
      return db.prepare('select key, source_id as sourceId, detail_id as detailId, name, cover, remark, added_at as addedAt '
                      + 'from video_favorite order by added_at desc').all();
    },

    isVideoFavorite(key) {
      if (!hasVideoTables()) return false;
      return !!db.prepare('select 1 from video_favorite where key = ?').get(String(key || ''));
    },

    putVideoFavorite(item) {
      ensureVideoTables();
      const key = String(item.key || `${item.sourceId || ''}:${item.detailId || ''}`);
      db.prepare('insert into video_favorite(key, source_id, detail_id, name, cover, remark, added_at) '
               + 'values(?, ?, ?, ?, ?, ?, ?) on conflict(key) do update set '
               + 'name = excluded.name, cover = excluded.cover, remark = excluded.remark')
        .run(
          key,
          String(item.sourceId || ''),
          String(item.detailId || ''),
          String(item.name || ''),
          String(item.cover || ''),
          String(item.remark || ''),
          Number(item.addedAt) || Date.now()
        );
      return key;
    },

    removeVideoFavorite(key) {
      if (!hasVideoTables()) return false;
      const info = db.prepare('delete from video_favorite where key = ?').run(String(key || ''));
      return Number(info.changes) > 0;
    },

    listVideoSubscriptions() {
      if (!hasVideoTables()) return [];
      return db.prepare('select id, url, name, source_ids as sourceIds, updated_at as updatedAt, last_error as lastError '
                      + 'from video_subscription order by updated_at desc').all()
        .map((row) => {
          let ids = [];
          try { ids = JSON.parse(row.sourceIds); } catch { ids = []; }
          return { ...row, sourceIds: Array.isArray(ids) ? ids : [] };
        });
    },

    putVideoSubscription(sub) {
      ensureVideoTables();
      db.prepare('insert into video_subscription(id, url, name, source_ids, updated_at, last_error) '
               + 'values(?, ?, ?, ?, ?, ?) on conflict(id) do update set '
               + 'url = excluded.url, name = excluded.name, source_ids = excluded.source_ids, '
               + 'updated_at = excluded.updated_at, last_error = excluded.last_error')
        .run(
          String(sub.id),
          String(sub.url || ''),
          String(sub.name || ''),
          JSON.stringify(sub.sourceIds || []),
          Number(sub.updatedAt) || Date.now(),
          String(sub.lastError || '')
        );
    },

    removeVideoSubscription(id) {
      if (!hasVideoTables()) return false;
      const info = db.prepare('delete from video_subscription where id = ?').run(String(id || ''));
      return Number(info.changes) > 0;
    },

    getVideoSkip(key) {
      if (!hasVideoTables()) return null;
      return db.prepare('select key, intro_sec as introSec, outro_sec as outroSec, updated_at as updatedAt '
                      + 'from video_skip where key = ?').get(String(key || '')) || null;
    },

    putVideoSkip(key, introSec = 0, outroSec = 0) {
      ensureVideoTables();
      db.prepare('insert into video_skip(key, intro_sec, outro_sec, updated_at) values(?, ?, ?, ?) '
               + 'on conflict(key) do update set intro_sec = excluded.intro_sec, '
               + 'outro_sec = excluded.outro_sec, updated_at = excluded.updated_at')
        .run(String(key), Number(introSec) || 0, Number(outroSec) || 0, Date.now());
    },
  };
}

/** 歌单里有多少首：整份 JSON 读出来数，比多存一列不容易对不上。 */
function countTracksCell(db, id) {
  const row = db.prepare('select tracks from saved_playlist where id = ?').get(id);
  if (!row) return 0;
  try { return JSON.parse(row.tracks).length; } catch { return 0; }
}

function stampSchema(db) {
  const row = db.prepare('select value from meta where key = ?').get('schema_version');
  const version = row ? Number(row.value) : 0;
  if (version === SCHEMA_VERSION) return;
  db.prepare('insert into meta(key, value) values(?, ?) '
           + 'on conflict(key) do update set value = excluded.value')
    .run('schema_version', String(SCHEMA_VERSION));
}

// Live lyric sync -- only the song QQ Music is playing right now.
//
// watch-title.ps1 writes the QQ Music window title ("Song - Artist") to qq-title.txt.
// This reads that title, finds the matching encrypted QRC in the lyric cache, decrypts it
// and rewrites web/js/live-lyrics.js with just that one song. Nothing is pre-generated,
// so the file stays a few KB instead of many MB.
import fs from 'fs';
import path from 'path';
import { decryptLocalQrc } from './decrypt-local.mjs';

const TOOLS_DIR = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'));
const TITLE_FILE = path.join(TOOLS_DIR, 'qq-title.txt');
const LIVE_OUT = path.join(TOOLS_DIR, '..', 'web', 'js', 'live-lyrics.js');
const VER_OUT = path.join(TOOLS_DIR, '..', 'web', 'js', 'live-version.js');
const TICK_MS = 700;

function detectCache() {
  try {
    const ini = path.join(process.env.APPDATA || '', 'Tencent', 'QQMusic', 'WebkitCachePath.ini');
    const txt = fs.readFileSync(ini, 'utf8');
    const m = txt.match(/Path=([^\r\n]+)/);
    if (m) {
      const c = path.join(path.dirname(m[1].trim()), 'QQMusicLyricNew');
      if (fs.existsSync(c)) return c;
    }
  } catch (_) {}
  for (const d of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
    const c = `${d}:\\QQMusicCache\\QQMusicLyricNew`;
    try { if (fs.statSync(c).isDirectory()) return c; } catch (_) {}
  }
  throw new Error('QQ Music lyric cache not found');
}

/* Decrypted QRC -> [[lineStartMs, "text", [charStartMs,...]], ...] */
function qrcToLines(xml) {
  const m = xml.match(/LyricContent="([\s\S]*?)"\s*\/>/);
  let content = m ? m[1] : xml;
  content = content
    .replace(/&#10;/g, '\n').replace(/&#13;/g, '\n')
    .replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'");
  const lines = [];
  // QRC files come with either \n or \r\n line endings depending on the track, and a
  // trailing \r makes every "[start,duration]" row fail to match.
  for (const row of content.split(/\r?\n/)) {
    const lm = row.match(/^\[(\d+),(\d+)\](.*)$/);
    if (!lm) continue;
    const lineStart = parseInt(lm[1], 10);
    const body = lm[3];
    let text = '';
    const charTimes = [];
    const wm = /([^()]*)\((\d+),(\d+)\)/g;
    let mt, lastIdx = 0;
    while ((mt = wm.exec(body)) !== null) {
      const wStart = parseInt(mt[2], 10);
      const wDur = parseInt(mt[3], 10);
      const frag = mt[1];
      const n = frag.length;
      // Distribute the fragment's duration across its characters so the sweep
      // glides through every letter instead of snapping fragment-by-fragment.
      // (Chinese QRC puts one character per fragment; English packs whole words
      // into one, which used to give every letter the same start time.)
      for (let k = 0; k < n; k++) {
        text += frag[k];
        charTimes.push(n > 1 && wDur > 0 ? wStart + Math.round((wDur * k) / n) : wStart);
      }
      lastIdx = wm.lastIndex;
    }
    const rest = body.slice(lastIdx);
    if (rest) {
      // Untimed remainder: step each character a little after the last timed one
      // so it still sweeps smoothly rather than lighting up all at once.
      const t0 = charTimes.length ? charTimes[charTimes.length - 1] : lineStart;
      for (let k = 0; k < rest.length; k++) { text += rest[k]; charTimes.push(t0 + 120 * (k + 1)); }
    }
    const lead = text.length - text.replace(/^\s+/, '').length;
    const tail = text.replace(/\s+$/, '').length;
    const clean = text.slice(lead, tail);
    if (!clean) continue;
    // Skip credit lines at the top of most QRC files. A colon is required, so a real
    // lyric line that merely starts with one of these words is kept.
    if (/^\s*(作?词|作?曲|编曲|制作人|监制|出品|发行|混音|母带|录音|和声|配唱|吉他|贝斯|鼓|弦乐|键盘|词曲|OP|SP)\s*[:：]/i.test(clean)) continue;
    // English credit lines: "Lyrics by X", "Composed by X", "Written by X", ...
    if (/^\s*(lyrics?|composed?|written|music|arranged?|produced?|performed|mixed|mastered|recorded|guitar|bass|drums|strings|keyboard|backing\s*vocals?)\s+by\b/i.test(clean)) continue;
    lines.push([lineStart, clean, charTimes.slice(lead, tail)]);
  }
  return lines;
}

const jsEscape = (s) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n');
const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/* Split a window title into { title, artist }. Titles look like "Song - Artist";
 * the last " - " separates the artist, so song names containing "-" still work. */
function parseTitle(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const cut = s.lastIndexOf(' - ');
  if (cut <= 0) return { title: s, artist: '' };
  return { title: s.slice(0, cut).trim(), artist: s.slice(cut + 3).trim() };
}

let cacheDir;
try {
  cacheDir = detectCache();
} catch (e) {
  console.error('[lyric-sync] ' + e.message);
  process.exit(1);
}

/* Single instance: if another sync is already running, stop quietly.
 * Without this, launching at login plus a manual double-click would leave
 * two watchers writing the same file. */
const LOCK = path.join(TOOLS_DIR, '.sync.pid');
try {
  const old = parseInt(fs.readFileSync(LOCK, 'utf8'), 10);
  if (old && old !== process.pid) {
    process.kill(old, 0);                  // throws if the old process is gone
    console.log('[lyric-sync] already running (pid ' + old + '), exiting.');
    process.exit(0);
  }
} catch (_) { /* no lock, or the old process is gone */ }
fs.writeFileSync(LOCK, String(process.pid));
function releaseLock() { try { if (parseInt(fs.readFileSync(LOCK, 'utf8'), 10) === process.pid) fs.unlinkSync(LOCK); } catch (_) {} }
process.on('exit', releaseLock);
process.on('SIGINT', function () { releaseLock(); process.exit(0); });
process.on('SIGTERM', function () { releaseLock(); process.exit(0); });

/* Index the QRC filenames once. The cache holds ~1400 files; rescanning and
 * splitting every filename on each tick was the main source of "slow lyrics".
 * Rebuild the index only when the directory actually changes.
 *
 * Filenames look like "Artist - Title - <seconds> - Album_qm.qrc". Title and album
 * may themselves contain " - ", so a plain split() picks the wrong field for
 * those songs. The duration field is always a bare number, which makes it a
 * reliable anchor: artist is everything before the first " - ", album everything
 * after the duration, and the title is whatever sits in between. */
let qrcIndex = null, qrcIndexAt = 0;
const NAME_RE = /^(.*?) - (.*) - (\d+) - (.*)$/;

function splitName(base) {
  const m = base.match(NAME_RE);
  if (m) return { artist: m[1], title: m[2] };
  // Older / odd entries without a duration field: fall back to the simple split.
  const parts = base.split(' - ');
  if (parts.length < 2) return null;
  return { artist: parts[0], title: parts[1] };
}

function buildIndex() {
  let entries;
  try { entries = fs.readdirSync(cacheDir); } catch (_) { return; }
  const map = new Map();
  for (const f of entries) {
    if (!f.endsWith('_qm.qrc')) continue;
    const sp = splitName(f.replace(/_qm\.qrc$/, ''));
    if (!sp) continue;
    const key = norm(sp.title), v = { file: f, artist: norm(sp.artist) };
    // Keep every entry for a title: different artists can share the same song name.
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(v);
  }
  qrcIndex = map;
  qrcIndexAt = Date.now();
}

/* Find the QRC file for this song by title, preferring a matching artist. */
function findQrc(title, artist) {
  if (!qrcIndex || Date.now() - qrcIndexAt > 30000) buildIndex();
  if (!qrcIndex) return null;
  let hit = findInIndex(title, artist);
  // A freshly downloaded QRC may not be in the (30s-cached) index yet. If the
  // first lookup missed, rebuild once and retry so new songs show immediately.
  if (!hit) {
    buildIndex();
    hit = findInIndex(title, artist);
  }
  return hit;
}

function findInIndex(title, artist) {
  const wt = norm(title), wa = norm(artist);
  if (!wt) return null;
  function artistOK(v) {
    return !wa || !v.artist || v.artist === wa || v.artist.includes(wa) || wa.includes(v.artist);
  }
  // Exact title: prefer the entry whose artist matches, else the first one.
  let hit = qrcIndex.get(wt);
  if (hit && hit.length) {
    let pick = wa ? hit.find(artistOK) : null;
    if (pick) return pick.file;
    if (artistOK(hit[0])) return hit[0].file;
    // QQ Music rewrites some characters in the cached filename ("/" and ":" become
    // "_") and the media session sometimes lists guest artists the cache omits, so
    // an artist mismatch is common. When exactly one file carries this title there
    // is nothing to confuse it with -- take it rather than showing no lyrics.
    if (hit.length === 1) return hit[0].file;
  }
  // Loose contains fallback over the (small) indexed keys.
  let best = null, bestScore = 0;
  for (const [t, list] of qrcIndex) {
    if (!(t.includes(wt) || wt.includes(t))) continue;
    for (const v of list) {
      if (!artistOK(v)) continue;
      let score = 55;
      if (wa && v.artist === wa) score += 50;
      else if (wa && (v.artist.includes(wa) || wa.includes(v.artist))) score += 25;
      else if (list.length === 1) score += 25;   // unambiguous title, artist just differs
      if (score > bestScore) { bestScore = score; best = v.file; }
    }
  }
  return bestScore >= 80 ? best : null;
}

/* Decrypted translation QRC is plain LRC: [mm:ss.xx]text. -> [[startMs, text], ...] */
function lrcToLines(raw) {
  const out = [];
  for (const row of String(raw || '').split(/\r?\n/)) {
    const re = /\[(\d+):(\d+(?:[.:]\d+)?)\]/g;
    let m, times = [], last = 0;
    while ((m = re.exec(row))) {
      times.push(Math.round(parseInt(m[1], 10) * 60000 + parseFloat(m[2].replace(':', '.')) * 1000));
      last = re.lastIndex;
    }
    if (!times.length) continue;
    const text = row.slice(last).trim();
    if (!text || /^QQ音乐|^by:|^offset:/i.test(text)) continue;
    times.forEach(t => out.push([t, text]));
  }
  out.sort((a, b) => a[0] - b[0]);
  return out;
}

/* The translation file sits next to the main QRC with a _qmts suffix. */
function findTranslation(mainFile) {
  if (!mainFile || !mainFile.endsWith('_qm.qrc')) return null;
  const t = mainFile.replace(/_qm\.qrc$/, '_qmts.qrc');
  try { fs.statSync(path.join(cacheDir, t)); return t; } catch (_) { return null; }
}

/* Write a file so readers never see a half-written one. The WebView loads
 * live-lyrics.js with a <script> tag; a truncated file parses as a syntax error,
 * the load looks successful, and the page then waits forever for a version bump
 * that has already been consumed. Writing to a temp file and renaming makes the
 * swap atomic, so the page always gets a complete file. */
function writeAtomic(file, text) {
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

function publish(title, artist, rows, trans, fresh) {
  const ver = Date.now();
  const body = [
    '/* Live lyrics: the song QQ Music is playing right now. Auto-generated, do not edit. */',
    // "fresh" drops the previous song entirely. Only the song that is playing is
    // ever needed -- the sync republishes on every track change -- so the file
    // stays a few KB instead of growing into megabytes over a long session.
    'window.LOCAL_LYRIC_LINES = ' + (fresh ? '{}' : 'window.LOCAL_LYRIC_LINES || {}') + ';',
  ];
  if (rows) {
    const keys = new Set([title]);
    if (artist) keys.add(artist + '|' + title);
    for (const k of keys) {
      body.push(`window.LOCAL_LYRIC_LINES["${jsEscape(k)}"]=${JSON.stringify(rows)};`);
    }
  }
  // Translation lines, keyed the same way; may be null when QQ Music has none.
  body.push('window.LOCAL_TRANSLATIONS = ' + (fresh ? '{}' : 'window.LOCAL_TRANSLATIONS || {}') + ';');
  if (trans) {
    const keys = new Set([title]);
    if (artist) keys.add(artist + '|' + title);
    for (const k of keys) {
      body.push(`window.LOCAL_TRANSLATIONS["${jsEscape(k)}"]=${JSON.stringify(trans)};`);
    }
  }
  // Sentinel: the page checks this after loading the file. If it is missing, the
  // script did not actually execute (truncated / blocked) and the page retries.
  body.push('window.__LIVE_LYRIC_LOADED = ' + ver + ';');
  // Kept for pages still running an older lyrics.js that reads the version here.
  body.push('window.__LIVE_LYRIC_VERSION = ' + ver + ';');
  try {
    // Lyrics first, version second: the page polls the tiny version file, so it must
    // never see a new version before the big file it points at is on disk.
    writeAtomic(LIVE_OUT, body.join('\n') + '\n');
    writeAtomic(VER_OUT, 'window.__LIVE_LYRIC_VERSION = ' + ver + ';\n');
  } catch (e) {
    console.error('[lyric-sync] write failed:', e.message);
  }
  return ver;
}

let currentKey = '';        // last song we looked at
let haveRows = false;       // did we publish lyrics for currentKey?
let haveTrans = false;      // did we publish a translation for currentKey?
let publishedForKey = false;// have we written anything for currentKey yet?
let songAt = 0;             // when currentKey first appeared
let nextCheckAt = 0;        // earliest time we look at currentKey again
let loggedMiss = false;

function tick() {
  let raw = '';
  try { raw = fs.readFileSync(TITLE_FILE, 'utf8'); } catch (_) { return; }
  const parsed = parseTitle(raw);
  if (!parsed || !parsed.title) return;

  const now = Date.now();
  const key = parsed.title + '\n' + parsed.artist;
  if (key !== currentKey) {
    currentKey = key;
    haveRows = false;
    haveTrans = false;
    publishedForKey = false;
    loggedMiss = false;
    songAt = now;
    nextCheckAt = 0;               // a new song: resolve immediately
  } else if (now < nextCheckAt) {
    return;
  }

  const file = findQrc(parsed.title, parsed.artist);
  let rows = null, trans = null;
  if (file) {
    try {
      const got = qrcToLines(decryptLocalQrc(path.join(cacheDir, file)));
      // Drop a leading "Title - Artist" header line: the card already shows both.
      const head = (parsed.title + ' - ' + parsed.artist).trim();
      if (got.length && (got[0][1] === head || got[0][1] === parsed.title)) got.shift();
      if (got.length >= 3) rows = got;
    } catch (_) { /* mid-write; retry later */ }
    // QQ Music's own translation (same timestamps, plain LRC).
    const tf = findTranslation(file);
    if (tf) {
      try {
        const t = lrcToLines(decryptLocalQrc(path.join(cacheDir, tf)));
        if (t.length) trans = t;
      } catch (_) { /* translation not ready / not encrypted the same way */ }
    }
  }

  const label = parsed.artist ? parsed.artist + ' - ' : '';

  if (!rows) {
    // Nothing to show yet: instrumental, or QQ Music is still downloading the QRC.
    // Drop the previous song once so the file stays small, then stay quiet --
    // republishing an empty result on every retry is what made the page reload
    // live-lyrics.js and re-run its online fallback every couple of seconds.
    nextCheckAt = now + (now - songAt < 30000 ? 2000 : 10000);
    if (!publishedForKey) {
      publishedForKey = true;
      publish(parsed.title, parsed.artist, null, null, true);
    }
    if (!loggedMiss) {
      loggedMiss = true;
      console.log(`[lyric-sync] ${label}${parsed.title} (no lyrics yet)`);
    }
    return;
  }

  // Publish on the first success, and again if a translation shows up later
  // (QQ Music writes _qmts.qrc a little after the main QRC).
  const improved = !haveRows || (!!trans && !haveTrans);
  const fresh = !publishedForKey;
  haveRows = true;
  publishedForKey = true;
  if (trans) haveTrans = true;

  if (improved) {
    publish(parsed.title, parsed.artist, rows, trans, fresh);
    console.log(`[lyric-sync] ${label}${parsed.title} (${rows.length} lines${trans ? ', translated' : ''})`);
    nextCheckAt = now + (haveTrans ? 60000 : 4000);
  } else {
    nextCheckAt = now + 60000;     // everything found; cheap idle re-check
  }
}

console.log('[lyric-sync] cache: ' + cacheDir);
console.log('[lyric-sync] live mode: only the currently playing song is loaded.');

/* Seeking lives in its own process (seek-server.mjs) so that stopping lyrics does
 * not stop the progress bar from working. Nothing to serve here. */

tick();
// --once: regenerate the current song and exit (used after changing the parser).
if (process.argv.includes('--once')) process.exit(0);
// Watch the title file for changes (cutting songs) and react immediately instead
// of waiting for the next poll. Keep a slow poll as a safety net for platforms
// where fs.watch does not fire (network drives, editor-style atomic renames).
var watchDebounce;
try {
  fs.watch(TITLE_FILE, function () { clearTimeout(watchDebounce); watchDebounce = setTimeout(tick, 80); });
} catch (_) { /* polling below still covers it */ }
// QQ Music writes the QRC (and a moment later the translation) into the cache while
// the song is already playing. Watching the directory lets the lyrics appear as soon
// as the file lands instead of waiting for the next retry.
var cacheDebounce;
try {
  fs.watch(cacheDir, function (_ev, name) {
    if (name && !/\.qrc$/.test(name)) return;
    clearTimeout(cacheDebounce);
    cacheDebounce = setTimeout(function () {
      qrcIndex = null;             // force a fresh index
      nextCheckAt = 0;             // and re-resolve the current song right away
      tick();
    }, 250);
  });
} catch (_) { /* retry timer below still covers it */ }
// Safety net for platforms where fs.watch misses atomic renames.
setInterval(tick, 2500);

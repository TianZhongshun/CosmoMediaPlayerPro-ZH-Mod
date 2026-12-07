/* Karaoke-style synced lyrics.
 * Lookup order: 1) local LRC data (window.LOCAL_LYRICS in js/local-lyrics.js),
 * 2) LRCLIB (https://lrclib.net). Only the track title and artist are sent online.
 * Local entries win so any song can have lyrics without depending on a web database.
 * Lines advance with the playback position; the sweep inside a line is interpolated
 * between two line timestamps (data is line-synced, not word-synced). */
window.Lyrics = (function () {
  'use strict';

  var API = 'https://lrclib.net/api/search';

  /* Small traditional -> simplified map for matching Chinese titles/artists.
   * Best-effort only: a miss here never blocks a match on the unchanged title. */
  var T2S = {
    '們':'们','倫':'伦','傑':'杰','偉':'伟','強':'强','麗':'丽','華':'华','國':'国',
    '學':'学','電':'电','視':'视','聽':'听','說':'说','話':'话','語':'语','詩':'诗',
    '詞':'词','書':'书','畫':'画','藝':'艺','業':'业','東':'东','陽':'阳','陰':'阴',
    '臺':'台','灣':'湾','愛':'爱','時':'时','夢':'梦','淚':'泪','聲':'声','樂':'乐',
    '飛':'飞','遠':'远','開':'开','關':'关','門':'门','車':'车','馬':'马','鳥':'鸟',
    '魚':'鱼','樹':'树','葉':'叶','風':'风','雲':'云','邊':'边','長':'长','為':'为',
    '會':'会','個':'个','這':'这','裡':'里','檸':'柠','蘇':'苏','亞':'亚','團':'团',
    '樣':'样','覺':'觉','讓':'让','與':'与','體':'体','導':'导','應':'应','該':'该',
    '現':'现','實':'实','過':'过','還':'还','進':'进','駕':'驾','駛':'驶','張':'张',
    '彈':'弹','鋼':'钢','鐵':'铁','銀':'银','錢':'钱','輕':'轻','財':'财','歸':'归',
    '續':'续','斷':'断','舊':'旧','歲':'岁','親':'亲','嬌':'娇','溫':'温','涼':'凉',
    '漁':'渔','龍':'龙','鳳':'凤','點':'点','種':'种','類':'类','總':'总','數':'数',
    '級':'级','線':'线','紀':'纪','緣':'缘','纖':'纤','純':'纯','潔':'洁','淨':'净',
    '島':'岛','嶼':'屿','峽':'峡','穎':'颖','曉':'晓','麗':'丽','鳳':'凤','節':'节',
    '軌':'轨','轉':'转','華':'华','淺':'浅','淺':'浅','種':'种','發':'发','髮':'发'
  };
  function toSimplified(s) {
    return String(s || '').replace(/./g, function (c) { return T2S[c] || c; });
  }
  var box = document.getElementById('lyrics');
  var curEl = document.getElementById('lyCur');
  var nextEl = document.getElementById('lyNext');

  var enabled = true;
  var offset = 0;            // seconds; positive = lyrics appear earlier
  var getDuration = function () { return 0; };

  var lines = null;          // [{ t, text }]
  var translations = null;   // [[startMs, text], ...] from QQ Music's _qmts.qrc
  var showTranslation = false;   // follows QQ Music only when the user opts in here
  var idx = -2;
  var key = '';
  var cache = {};
  var timer = 0, reqId = 0, swapTimer = 0;
  var gen = 0;                // bumped by clear(); stale swap callbacks bail out

  /* Match a lyric line to its translation by timestamp (within 1.2s). QQ Music's
   * translation LRC uses the same time base as the main QRC, so this is reliable. */
  function translationFor(line) {
    if (!showTranslation || !translations || !line) return '';
    var t = line.t * 1000, best = '', bestGap = 1200;
    for (var i = 0; i < translations.length; i++) {
      var gap = Math.abs(translations[i][0] - t);
      if (gap < bestGap) { bestGap = gap; best = translations[i][1]; }
    }
    return best;
  }

  /* Pick up translations for the current track from the live lyric library. */
  function resolveTranslation(title, artist) {
    var dict = window.LOCAL_TRANSLATIONS;
    if (!dict) return null;
    return dict[title] || dict[artist + '|' + title] || null;
  }

  function parse(lrc) {
    var out = [];
    String(lrc || '').split(/\r?\n/).forEach(function (row) {
      var re = /\[(\d+):(\d+(?:[.:]\d+)?)\]/g, m, times = [], last = 0;
      while ((m = re.exec(row))) {
        times.push(parseInt(m[1], 10) * 60 + parseFloat(m[2].replace(':', '.')));
        last = re.lastIndex;
      }
      if (!times.length) return;
      var text = row.slice(last).replace(/<\d+:\d+(?:\.\d+)?>/g, '').trim();
      times.forEach(function (t) { out.push({ t: t, text: text }); });
    });
    out.sort(function (a, b) { return a.t - b.t; });
    return out.length >= 3 ? out : null;
  }

  function simplify(s) {
    return s
      .replace(/\s*[\(\[][^\)\]]*(feat|ft\.|with |remaster|version|edit|live|bonus|deluxe|mix|from )[^\)\]]*[\)\]]/ig, '')
      .replace(/\s+-\s+[^-]*(remaster|version|edit|single|live|mix)[^-]*$/i, '')
      .trim();
  }
  function norm(s) {
    return toSimplified(String(s || '')).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  }

  /* Look up a locally supplied LRC before going online.
   * window.LOCAL_LYRICS is built in js/local-lyrics.js as:
   *   { "title|artist": "<lrc text>", "title": { lrc: "<lrc>", offset: 0 } }
   * Keys are matched on normalized text (case / punctuation / traditional-simplified
   * insensitive); "title|artist" keys are tried first, then title-only keys. */
  function localLookup(title, artist) {
    var dict = window.LOCAL_LYRICS;
    if (!dict) return null;
    var lt = norm(title), la = norm(artist);
    var keys = Object.keys(dict);
    function valueOf(v) {
      if (typeof v === 'string') return { lrc: v, offset: 0 };
      if (v && typeof v.lrc === 'string') return { lrc: v.lrc, offset: Number(v.offset) || 0 };
      return null;
    }
    // Pass 0: "title|artist"; pass 1: bare "title"; pass 2: "artist|title" (reverse).
    for (var pass = 0; pass < 3; pass++) {
      for (var i = 0; i < keys.length; i++) {
        var parts = String(keys[i]).split('|');
        var kt = norm(parts[0]), ka = parts.length > 1 ? norm(parts[1]) : '';
        if (pass === 0 && !ka) continue;        // needs a full key
        if (pass === 1 && ka) continue;         // bare title only
        if (pass === 2 && !ka) continue;        // needs a full key
        var keyTitle = pass === 2 ? ka : kt;
        var keyArtist = pass === 2 ? kt : ka;
        if (keyTitle !== lt) continue;
        if (keyArtist && la && keyArtist !== la) continue; // artist on both sides must match
        var found = valueOf(dict[keys[i]]);
        if (found) return found;
      }
    }
    return null;
  }

  function pick(items, title, dur) {
    var want = norm(title), best = null, bestScore = -1e9;
    (items || []).forEach(function (it) {
      if (!it || !it.syncedLyrics) return;
      var score = 0;
      var name = norm(it.trackName);
      if (name === want) score += 50; else if (name.indexOf(want) >= 0 || want.indexOf(name) >= 0) score += 20;
      if (dur > 0 && it.duration > 0) {
        var d = Math.abs(it.duration - dur);
        if (d > 12) return;           // a different cut: its timing would be wrong
        score -= d * 4;
      }
      if (score > bestScore) { bestScore = score; best = it; }
    });
    return best;
  }

  function query(title, artist, cb) {
    var url = API + '?track_name=' + encodeURIComponent(title) + '&artist_name=' + encodeURIComponent(artist);
    fetch(url).then(function (r) { return r.ok ? r.json() : []; }).then(cb).catch(function () { cb([]); });
  }

  /* Word-timed lookup against window.LOCAL_LYRIC_LINES (built from QQ Music's QRC).
   * Shape: { "title": [[lineStartMs, "text", [charStartMs, ...]], ...] } */
  function wordLookup(title, artist) {
    var dict = window.LOCAL_LYRIC_LINES;
    if (!dict) return null;
    var lt = norm(title), la = norm(artist);
    var keys = Object.keys(dict);
    function toLines(rows) {
      if (!rows || rows.length < 3) return null;
      var out = [];
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (!r || !r[1]) continue;
        var line = { t: r[0] / 1000, text: r[1] };
        // Keep word timings only when they line up with the characters.
        if (r[2] && r[2].length === r[1].length) line.chars = r[2];
        out.push(line);
      }
      return out.length >= 3 ? out : null;
    }
    for (var pass = 0; pass < 3; pass++) {
      for (var i = 0; i < keys.length; i++) {
        var parts = String(keys[i]).split('|');
        var kt = norm(parts[0]), ka = parts.length > 1 ? norm(parts[1]) : '';
        if (pass === 0 && !ka) continue;
        if (pass === 1 && ka) continue;
        if (pass === 2 && !ka) continue;
        var keyTitle = pass === 2 ? ka : kt;
        var keyArtist = pass === 2 ? kt : ka;
        if (keyTitle !== lt) continue;
        if (keyArtist && la && keyArtist !== la) continue;
        var lines = toLines(dict[keys[i]]);
        if (lines) return lines;
      }
    }
    return null;
  }

  /* Resolve a local entry to parseable lines, applying its optional offset. */
  function localLines(title, artist) {
    // Word-timed data wins: it drives the per-character sweep.
    var wl = wordLookup(title, artist);
    if (wl) return wl;
    var local = localLookup(title, artist);
    if (!local) return null;
    var parsed = parse(local.lrc);
    // An empty parse must not count as "found" -- it would block the LRCLIB fallback.
    if (!parsed || !parsed.length) return null;
    if (local.offset) {
      parsed.forEach(function (ln) { ln.t = Math.max(0, ln.t + local.offset); });
    }
    return parsed;
  }

  function lookup(title, artist, myReq, myKey) {
    var dur = getDuration();
    function done(found) {
      if (myReq !== reqId) return;
      cache[myKey] = found;
      apply(found);
    }
    // Lookup order: local LRC library (from QQ Music cache) -> LRCLIB fallback.
    var parsed = localLines(title, artist);
    if (parsed) return done(parsed);
    query(title, artist, function (items) {
      if (myReq !== reqId) return;
      var hit = pick(items, title, dur);
      if (hit) return done(parse(hit.syncedLyrics));
      var t2 = simplify(title);
      if (t2 && t2 !== title) {
        query(t2, artist, function (items2) {
          var hit2 = pick(items2, t2, dur);
          done(hit2 ? parse(hit2.syncedLyrics) : null);
        });
      } else done(null);
    });
  }

  function apply(found) {
    lines = found || null;
    idx = -2;
    if (!lines) hide();
  }

  function hide() {
    box.classList.remove('on');
  }

  function clear() {
    clearTimeout(timer);
    // The 200 ms swap below is scheduled per line; if it survives a track change
    // it writes the previous song's text back into the box and lights it up again.
    clearTimeout(swapTimer);
    swapTimer = 0;
    gen++;
    reqId++;
    lines = null;
    translations = null;
    idx = -2;
    charEls = [];
    charMetrics = [];
    lineWidth = 0;
    lastScan = -1;
    hide();
  }

  function setTrack(title, artist) {
    var k = (title || '') + '\n' + (artist || '');
    if (k === key) return;
    key = k;
    clear();
    if (!enabled || !title) return;
    translations = resolveTranslation(title, artist);
    // Local lyrics beat a cached "not found" from a previous online lookup.
    var parsed = localLines(title, artist);
    if (parsed) { cache[k] = parsed; return apply(parsed); }
    if (cache.hasOwnProperty(k)) { apply(cache[k]); return; }
    var myReq = reqId;
    // Short delay: skips tracks the user flips past and lets the duration arrive first.
    timer = setTimeout(function () { lookup(title, artist, myReq, k); }, 900);
  }

  /* Direct injection (demo mode / tests). lineList: [{ t, text }] */
  function setLines(lineList) {
    clearTimeout(timer);
    reqId++;
    apply(lineList);
  }

  function nextText(i) {
    for (var j = i + 1; j < lines.length; j++) if (lines[j].text) return lines[j].text;
    return '';
  }

  var charEls = [];          // per-character spans of the current line (word-timed mode)
  var charMetrics = [];      // [{left, width}] of each span, measured once per line
  var lineWidth = 0;         // total pixel width of the line's characters
  var lastScan = -1;         // last scan position in percent (avoids redundant writes)
  var lastT = 0;             // last playback position passed to frame()

  /* Measure the spans so the sweep can move by pixels, not by whole characters.
   * Called once per line, right after the spans are in the DOM. */
  function measureChars() {
    charMetrics = [];
    lineWidth = 0;
    if (!charEls.length) return;
    var base = curEl.getBoundingClientRect().left;
    var maxRight = 0;
    for (var i = 0; i < charEls.length; i++) {
      var r = charEls[i].getBoundingClientRect();
      charMetrics.push({ left: r.left - base, width: r.width });
      if (r.right - base > maxRight) maxRight = r.right - base;
    }
    lineWidth = maxRight || 1;
  }

  /* Continuous sweep: a single gradient whose edge sits at the sung position.
   * Between two character timestamps the position is interpolated, so the edge
   * glides instead of snapping from one character to the next. The final
   * character has no following timestamp, so its duration is inferred from the
   * recent inter-character gaps -- otherwise it snaps to the end instantly. */
  function paintScan(ch, t) {
    if (!charEls.length || !ch || !lineWidth) return;
    var ms = t * 1000, i = 0;
    while (i < ch.length && ch[i] <= ms) i++;
    var idx = Math.min(i - 1, ch.length - 1);   // character currently being sung
    if (idx < 0) { curEl.style.setProperty('--scan', '0.00%'); return; }
    var m = charMetrics[idx];
    if (!m) return;
    var t0 = ch[idx], t1;
    if (idx + 1 < ch.length) {
      t1 = ch[idx + 1];                          // next character's start
    } else {
      // Last character: infer its length from the last few real gaps.
      var gaps = 0, n = 0;
      for (var k = Math.max(1, ch.length - 6); k < ch.length; k++) {
        if (ch[k] > ch[k - 1]) { gaps += ch[k] - ch[k - 1]; n++; }
      }
      var avg = n ? gaps / n : 300;
      t1 = t0 + Math.max(80, Math.min(avg, 900));
    }
    var frac = t1 > t0 ? (ms - t0) / (t1 - t0) : 1;
    if (frac < 0) frac = 0;
    if (frac > 1) frac = 1;
    var px = m.left + m.width * frac;
    var pct = px / lineWidth * 100;
    if (Math.abs(pct - lastScan) < 0.05) return;
    lastScan = pct;
    curEl.style.setProperty('--scan', pct.toFixed(2) + '%');
  }

  function show(i) {
    var line = i >= 0 ? lines[i] : null;
    var text = line ? line.text : '';
    clearTimeout(swapTimer);
    var myGen = gen;
    curEl.classList.add('swap');
    nextEl.classList.add('swap');
    swapTimer = setTimeout(function () {
      // A track change (or a newer line) happened while we were fading out.
      if (myGen !== gen) return;
      charEls = [];
      charMetrics = [];
      lineWidth = 0;
      lastScan = -1;
      curEl.textContent = '';
      if (!text) {
        curEl.textContent = '♪';
        curEl.classList.remove('word-mode');
      } else if (line.chars && line.chars.length === text.length) {
        // Word-timed data: one span per character, swept by a moving gradient edge.
        curEl.classList.add('word-mode');
        var frag = document.createDocumentFragment();
        for (var c = 0; c < text.length; c++) {
          var sp = document.createElement('span');
          sp.className = 'ch';
          sp.textContent = text[c];
          frag.appendChild(sp);
          charEls.push(sp);
        }
        curEl.appendChild(frag);
      } else {
        // No word timing: fall back to the whole-line sweep.
        curEl.classList.remove('word-mode');
        curEl.textContent = text;
      }
      curEl.style.setProperty('--p', '0%');
      // Second line: translation when available, otherwise the next lyric line.
      var tr = translationFor(line);
      nextEl.textContent = tr || (lines ? nextText(i) : '');   // lines can be cleared meanwhile
      nextEl.classList.toggle('is-translation', !!tr);
      // Commit the faded-out state, then release both lines so they fade back in.
      void curEl.offsetWidth;
      curEl.classList.remove('swap');
      void nextEl.offsetWidth;
      nextEl.classList.remove('swap');
      if (charEls.length && line.chars) {
        measureChars();               // spans are in the layout now
        curEl.style.setProperty('--scan', '0%');
        paintScan(line.chars, lastT); // catch up if the line is already partly sung
      }
    }, 200);
    box.classList.add('on');
  }

  function frame(pos) {
    if (!enabled || !lines) return;
    var t = pos + offset;
    lastT = t;
    var i = idx < -1 ? -1 : idx;
    if (i >= 0 && lines[i].t > t) i = -1;                 // seek backwards
    while (i + 1 < lines.length && lines[i + 1].t <= t) i++;
    if (i !== idx) { idx = i; show(i); }

    if (i >= 0 && lines[i].text && !curEl.classList.contains('swap')) {
      var line = lines[i];
      if (charEls.length && line.chars) {
        paintScan(line.chars, t);
      } else {
        var end = i + 1 < lines.length ? lines[i + 1].t : line.t + 5;
        // Sing the line over its own span, capped so a long instrumental gap does not slow the sweep.
        var span = Math.min(end - line.t, Math.max(2.5, line.text.length * 0.22));
        var p = Math.max(0, Math.min(1, (t - line.t) / (span * 0.92)));
        curEl.style.setProperty('--p', (p * 103 - 3).toFixed(1) + '%');
      }
    }
    // Past the last line for a while: fade out.
    if (i === lines.length - 1 && t - lines[i].t > 12) hide();
  }

  function setEnabled(on) {
    on = !!on;
    if (on === enabled) return;
    enabled = on;
    var k = key;
    key = '';
    clear();
    if (on && k) { var parts = k.split('\n'); setTrack(parts[0], parts[1]); }
  }

  /* ---- Live reload of live-lyrics.js ------------------------------------
   * The sync helper rewrites js/live-lyrics.js whenever QQ Music caches a new
   * song, and updates js/live-version.js (a few dozen bytes). We poll that tiny
   * file; when its version changes we inject the big one as a <script>, which
   * works under file:// where fetch() would be blocked, then re-resolve the
   * current track so a freshly cached song shows up without a restart.
   *
   * Three things used to lose a song's lyrics until the user switched tracks:
   *   1. a reload that arrived while another one was in flight was dropped, and
   *      its version had already been marked as seen;
   *   2. a half-written live-lyrics.js parses as a syntax error -- onload still
   *      fires, so the failure looked like a success;
   *   3. nothing re-checked the library except a version bump.
   * So: queue overlapping reloads, verify the file actually ran, and re-resolve
   * on a timer as well. */
  var liveVersion = window.__LIVE_LYRIC_LOADED || 0;   // version we have in memory
  var liveLoading = false;                             // a load is in flight
  var liveAgain = false;                               // a newer version arrived meanwhile
  var liveHold = 0;                                    // back off after a failed load

  /* Cheap fingerprint of a line list, so re-resolving can tell "same data" from
   * "better data" without rebuilding the DOM. */
  function sig(l) {
    return l && l.length ? l[0].t + '|' + l.length + '|' + l[l.length - 1].t : '';
  }

  /* The live library changed (or we are just re-checking): pick up translations
   * and word-timed lyrics for the track that is playing right now. This runs
   * unconditionally -- the song may already be showing online fallback lines,
   * and a freshly cached QRC is strictly better than those. */
  function onLiveData() {
    if (!enabled || !key) return;
    var parts = key.split('\n');
    var title = parts[0], artist = parts[1];
    var freshTrans = resolveTranslation(title, artist);
    if (freshTrans && freshTrans !== translations) {
      translations = freshTrans;
      if (lines && idx >= 0) {
        var tr = translationFor(lines[idx]);
        if (tr) { nextEl.textContent = tr; nextEl.classList.add('is-translation'); }
      }
    }
    var parsed = localLines(title, artist);
    if (!parsed || sig(parsed) === sig(lines)) return;
    cache[key] = parsed;
    apply(parsed);
  }

  function reloadLive() {
    if (liveLoading) { liveAgain = true; return; }
    liveLoading = true;
    var s = document.createElement('script');
    s.src = 'js/live-lyrics.js?v=' + Date.now() + '-' + Math.floor(Math.random() * 1e6);
    var settled = false;
    function finish(ok) {
      if (settled) return;
      settled = true;
      if (s.parentNode) s.parentNode.removeChild(s);
      liveLoading = false;
      if (ok) {
        liveVersion = Math.max(liveVersion, window.__LIVE_LYRIC_LOADED || 0);
        onLiveData();
      } else {
        // Leave liveVersion alone so the next poll tries again, but do not hammer
        // a file that keeps failing.
        liveHold = Date.now() + 1500;
      }
      if (liveAgain) { liveAgain = false; reloadLive(); }
    }
    // The sync helper stamps every file it writes. A stamp newer than what we
    // hold proves the script really executed; an unchanged stamp means the load
    // silently failed (truncated file, blocked request) and must be retried.
    s.onload = function () { finish((window.__LIVE_LYRIC_LOADED || 0) > liveVersion); };
    s.onerror = function () { finish(false); };
    document.head.appendChild(s);
  }

  function pollLive() {
    if (Date.now() < liveHold) return;
    var s = document.createElement('script');
    s.src = 'js/live-version.js?v=' + Date.now() + '-' + Math.floor(Math.random() * 1e6);
    s.onload = s.onerror = function () {
      if (s.parentNode) s.parentNode.removeChild(s);
      var v = window.__LIVE_LYRIC_VERSION;
      if (v && v > liveVersion) reloadLive();
    };
    document.head.appendChild(s);
  }
  setInterval(pollLive, 800);
  // Safety net: a lost version bump must never cost a song its lyrics, and
  // re-resolving is one dictionary lookup, so simply do it on a timer too.
  setInterval(onLiveData, 1500);

  return {
    setTrack: setTrack, setLines: setLines, frame: frame, setEnabled: setEnabled,
    setOffset: function (s) { offset = Number(s) || 0; },
    setTranslation: function (on) {
      var next = !!on;
      if (next === showTranslation) return;
      showTranslation = next;
      // Re-render the second line for the current row without a full swap.
      if (lines && idx >= 0) {
        var tr = translationFor(lines[idx]);
        nextEl.textContent = tr || (idx + 1 < lines.length ? lines[idx + 1].text : '');
        nextEl.classList.toggle('is-translation', !!tr);
      }
    },
    init: function (o) { if (o && o.getDuration) getDuration = o.getDuration; }
  };
})();

/* Procedural characters -- no image assets, two generative looks:
 *
 *   particles : a few thousand points forming a human silhouette. They breathe,
 *               drift on a slow noise field and scatter on the beat, then settle.
 *   liquid    : the same silhouette drawn as soft blobs that flow and merge.
 *
 * Both react to the audio spectrum and the beat. Everything is Canvas 2D.
 */
window.CharProc = (function () {
  'use strict';

  var cv = null, ctx = null, W = 0, H = 0, dpr = 1;
  var accent = [150, 180, 255];
  var enabled = false, mode = 'particles';
  var t0 = 0, energy = 0, beatPulse = 0, scatter = 0;
  var parts = [];           // particle pool
  var needsRebuild = true;
  var blobs = [];           // liquid blobs

  function resize() {
    if (!cv) return;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = cv.clientWidth || 1280; H = cv.clientHeight || 720;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    needsRebuild = true;
  }

  /* Silhouette test: is (x,y) inside head / shoulders / torso?
   * Defined analytically so we can scatter points without any artwork. */
  function insideFigure(x, y, g) {
    var cx = g.cx, top = g.top, w = g.w, h = g.h;
    var headR = w * 0.155;
    var headCY = top + headR * 1.05;
    var dx = x - cx, dy = y - headCY;
    if (dx * dx + dy * dy <= headR * headR) return 1;

    var neckY = headCY + headR * 0.92;
    if (y < neckY) return 0;

    var u = (y - neckY) / (top + h - neckY);         // 0 at neck, 1 at bottom
    if (u > 1 || u < 0) return 0;
    var shoulder = 1 - Math.pow(1 - Math.min(1, u / 0.16), 2);  // quick flare
    var halfW = w * (0.10 + 0.30 * shoulder) * (1 - 0.10 * Math.max(0, u - 0.55));
    if (Math.abs(x - cx) <= halfW) {
      if (y < neckY + h * 0.02 && Math.abs(x - cx) > headR * 0.42) return 0;
      return 2;
    }
    return 0;
  }

  function buildParticles() {
    parts = [];
    blobs = [];
    var w = Math.min(W * 0.26, H * 0.28);
    var h = H * 0.70;
    var cx = W - w * 0.55;
    var top = H - h * 0.99;
    var g = { cx: cx, top: top, w: w, h: h };

    var target = Math.min(2600, Math.round(w * h * 0.035));
    var tries = 0;
    while (parts.length < target && tries < target * 40) {
      tries++;
      var rx = cx - w * 0.55 + Math.random() * w * 1.1;
      var ry = top + Math.random() * h;
      var zone = insideFigure(rx, ry, g);
      if (!zone) continue;
      parts.push({
        x: rx, y: ry,
        r: zone === 1 ? 0.9 + Math.random() * 1.4 : 0.7 + Math.random() * 1.3,
        ph: Math.random() * Math.PI * 2,
        sp: 0.25 + Math.random() * 0.9,
        b: 0.45 + Math.random() * 0.55,
        ox: (rx - cx) / (w * 0.5), oy: (ry - top) / h
      });
    }

    for (var i = 0; i < 26; i++) {
      var a = Math.random() * Math.PI * 2;
      var rr = Math.random();
      blobs.push({
        x: cx + Math.cos(a) * w * 0.28 * rr,
        y: top + h * (0.12 + 0.75 * Math.random()),
        r: w * (0.10 + Math.random() * 0.14),
        ph: Math.random() * Math.PI * 2
      });
    }
    needsRebuild = false;
  }

  /* The host passes {bass,mid,high,energy}; older demo code passed a band array.
     Accept both so the particles actually react to the music. */
  function audioLevel(audio) {
    if (!audio) return 0;
    if (!audio.length) {
      if (typeof audio.energy === 'number') return Math.min(1, audio.energy);
      if (typeof audio.bass === 'number') return Math.min(1, audio.bass * 0.7 + (audio.mid || 0) * 0.3);
      return 0;
    }
    var n = Math.min(24, audio.length), s = 0;
    for (var i = 0; i < n; i++) s += audio[i];
    return Math.min(1, (s / n) * 1.7);
  }

  function drawParticles(t, lvl) {
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';

    var R = accent[0], G = accent[1], B = accent[2];
    var amp = 1.2 + lvl * 4.5 + scatter * 14;
    var drift = 0.6 + lvl * 1.8;

    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      var wob = Math.sin(t * p.sp + p.ph) * amp;
      var wob2 = Math.cos(t * p.sp * 0.8 + p.ph * 1.7) * amp * 0.8;

      // beat scatter pushes points outward, then springs back
      var sx = p.ox * scatter * 22;
      var sy = p.oy * scatter * 26;

      var x = p.x + wob + sx + Math.sin(t * 0.6 + p.ph) * drift;
      var y = p.y + wob2 + sy + Math.cos(t * 0.5 + p.ph) * drift;

      var a = p.b * (0.5 + lvl * 0.7 + scatter * 0.5);
      if (a > 1) a = 1;
      ctx.fillStyle = 'rgba(' + R + ',' + G + ',' + B + ',' + a.toFixed(3) + ')';
      var s = p.r * (1 + lvl * 0.9);
      ctx.fillRect(x - s * 0.5, y - s * 0.5, s, s);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawLiquid(t, lvl) {
    ctx.clearRect(0, 0, W, H);
    var R = accent[0], G = accent[1], B = accent[2];
    ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < blobs.length; i++) {
      var b = blobs[i];
      var x = b.x + Math.sin(t * 0.5 + b.ph) * (2 + lvl * 6);
      var y = b.y + Math.cos(t * 0.42 + b.ph) * (2 + lvl * 5);
      var r = b.r * (1 + lvl * 0.22 + scatter * 0.18);
      var g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(' + R + ',' + G + ',' + B + ',0.16)');
      g.addColorStop(0.6, 'rgba(' + R + ',' + G + ',' + B + ',0.07)');
      g.addColorStop(1, 'rgba(' + R + ',' + G + ',' + B + ',0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function frame(dt, audio, beat) {
    if (!enabled || !ctx) return;
    if (!t0) t0 = performance.now();
    var t = (performance.now() - t0) / 1000;
    if (needsRebuild) buildParticles();

    var lvl = audioLevel(audio);
    energy += (lvl - energy) * 0.12;

    beatPulse *= Math.pow(0.88, dt * 60);
    // getBeat() always returns an object; only its onset field is the transient
    // beat level (1 at the hit, decaying to 0). Trigger on that, not on the
    // object's truthiness, which scattered the particles every single frame.
    if (beat && beat.onset > 0.15) {
      beatPulse = Math.min(1, beatPulse + 0.6 * beat.onset);
      scatter = Math.min(1, scatter + 0.85 * beat.onset);
    }
    scatter *= Math.pow(0.86, dt * 60);

    if (mode === 'liquid') drawLiquid(t, energy);
    else drawParticles(t, energy);
  }

  function init(canvas) {
    cv = canvas;
    if (!cv) return false;
    ctx = cv.getContext('2d');
    if (!ctx) return false;
    resize();
    window.addEventListener('resize', resize);
    return true;
  }

  return {
    init: init,
    frame: frame,
    setAccent: function (rgb) { if (rgb && rgb.length === 3) accent = rgb; },
    setMode: function (m) { if (m && m !== mode) { mode = m; needsRebuild = true; } },
    setEnabled: function (on) {
      enabled = !!on;
      if (cv) cv.classList.toggle('on', enabled);
      if (enabled) { resize(); needsRebuild = true; }
    }
  };
})();

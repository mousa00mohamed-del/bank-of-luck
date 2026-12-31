// UI + room wiring for Bank of Luck
(function () {
  const $ = (id) => document.getElementById(id);
  const fmt = (n) => n.toLocaleString('en-US');
  const params = new URLSearchParams(location.search);
  const urlCode = (params.get('r') || '').toUpperCase().trim();

  let me = { role: null, name: '', code: '', pid: 0 };
  let game = null;
  let host = null, guest = null;
  let lastRenderedSeq = -1;
  let seenCard = 0;

  // ---------- helpers ----------
  const neg = (n) => '\u2066−' + n + '\u2069';
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function toast(msg, ms) {
    const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(t._t); t._t = setTimeout(() => t.classList.add('hidden'), ms || 2600);
  }
  // ---------- sound: WebAudio only, unlocked by the player's tap ----------
  let AC = null;
  function ensureAudio() {
    if (!soundOn) return null;            // لو الأصوات مقفولة من الإعدادات
    try {
      if (!AC) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; AC = new C(); }
      if (AC.state === 'suspended') AC.resume();
    } catch (e) { return null; }
    return AC;
  }
  document.addEventListener('pointerdown', ensureAudio, true);
  document.addEventListener('touchstart', ensureAudio, true);
  document.addEventListener('pointerdown', unlockRx, true);
  document.addEventListener('touchstart', unlockRx, true);

  function noiseBurst(ac, t, dur, freq, gain) {
    const len = Math.max(1, Math.floor(ac.sampleRate * dur));
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const src = ac.createBufferSource(); src.buffer = buf;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = 1.1;
    const g = ac.createGain(); g.gain.value = gain;
    src.connect(bp); bp.connect(g); g.connect(ac.destination);
    src.start(t); src.stop(t + dur + 0.02);
  }

  // the last ten seconds, a tick that climbs as time runs out
  function tickSound(n) {
    const ac = ensureAudio(); if (!ac) return;
    const t = ac.currentTime;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(600 + (10 - Math.max(0, Math.min(10, n))) * 60, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.17, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.10);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + 0.12);
  }

  // the turn is gone
  function timeoutSound() {
    const ac = ensureAudio(); if (!ac) return;
    const t = ac.currentTime;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(360, t);
    o.frequency.exponentialRampToValueAtTime(90, t + 0.55);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + 0.64);
    noiseBurst(ac, t, 0.2, 380, 0.14);
  }

  // dice rattling in the cup, then a thud as it lands
  function diceSound(ms) {
    const ac = ensureAudio(); if (!ac) return;
    const t0 = ac.currentTime, dur = (ms || 900) / 1000;
    const n = 16;
    for (let i = 0; i < n; i++) {
      const t = t0 + (i / n) * dur * 0.92 + Math.random() * 0.02;
      noiseBurst(ac, t, 0.05, 1200 + Math.random() * 2200, 0.12 + Math.random() * 0.1);
    }
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(190, t0 + dur);
    o.frequency.exponentialRampToValueAtTime(70, t0 + dur + 0.16);
    g.gain.setValueAtTime(0.0001, t0 + dur);
    g.gain.exponentialRampToValueAtTime(0.3, t0 + dur + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + 0.22);
    o.connect(g); g.connect(ac.destination);
    o.start(t0 + dur); o.stop(t0 + dur + 0.24);
    noiseBurst(ac, t0 + dur, 0.06, 900, 0.22);
  }

  // one short click per square as the token walks
  function stepSound() {
    const ac = ensureAudio(); if (!ac) return;
    const t = ac.currentTime;
    noiseBurst(ac, t, 0.035, 1800 + Math.random() * 600, 0.16);
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(520, t);
    o.frequency.exponentialRampToValueAtTime(240, t + 0.07);
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + 0.1);
  }

  // شراء أو بناء: نغمة قصيرة لطيفة بتتسمع عند الاتنين
  function chime(notes, dur, gain) {
    const ac = ensureAudio(); if (!ac) return;
    const t0 = ac.currentTime;
    notes.forEach((f, k) => {
      const t = t0 + k * dur * 0.72;
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(ac.destination);
      o.start(t); o.stop(t + dur + 0.02);
    });
  }
  function buySound(kind) {
    if (kind === 'build') chime([784, 988, 1319], 0.17, 0.10);
    else chime([880, 1319], 0.19, 0.11);
  }

  // نهيق الحمار: صوت متولّد، مش كليب مسجّل
  function braySound() {
    const ac = ensureAudio(); if (!ac) return;
    const t0 = ac.currentTime;
    const o = ac.createOscillator(), g = ac.createGain(), lfo = ac.createOscillator(), lg = ac.createGain(), f = ac.createBiquadFilter();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(440, t0);
    o.frequency.exponentialRampToValueAtTime(265, t0 + 0.15);
    o.frequency.setValueAtTime(450, t0 + 0.18);
    o.frequency.exponentialRampToValueAtTime(240, t0 + 0.42);
    lfo.type = 'sine'; lfo.frequency.value = 12; lg.gain.value = 38;
    lfo.connect(lg); lg.connect(o.frequency);
    f.type = 'lowpass'; f.frequency.value = 1300;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.44);
    o.connect(f); f.connect(g); g.connect(ac.destination);
    o.start(t0); o.stop(t0 + 0.45); lfo.start(t0); lfo.stop(t0 + 0.45);
    noiseBurst(ac, t0 + 0.10, 0.18, 640, 0.045);
  }

  // ---------- أصوات التفاعلات السبعة: كلها متولّدة بـ WebAudio، قصيرة وطريفة ومن غير أي ملف ----------
  function blip(ac, t, freq, dur, gain, type) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  // مقاطع صوتية قصيرة: نغمة بتروح من تردد لتردد، مع رعشة اختيارية وفلتر
  function vox(ac, t, o) {
    const osc = ac.createOscillator(), g = ac.createGain();
    const dur = o.dur || 0.1;
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.from, t);
    if (o.to && o.to !== o.from) osc.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    let node = osc;
    if (o.lp) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; f.Q.value = 0.9; osc.connect(f); node = f; }
    if (o.bp) { const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = o.bp; f.Q.value = o.q || 1.2; osc.connect(f); node = f; }
    if (o.vib) {
      const lfo = ac.createOscillator(), lg = ac.createGain();
      lfo.type = 'sine'; lfo.frequency.value = o.vib; lg.gain.value = o.vibAmt || 20;
      lfo.connect(lg); lg.connect(osc.frequency);
      lfo.start(t); lfo.stop(t + dur + 0.03);
    }
    const peak = o.gain == null ? 0.07 : o.gain;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + Math.min(0.02, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    node.connect(g); g.connect(ac.destination);
    osc.start(t); osc.stop(t + dur + 0.03);
  }
  function synthReact(e) {
    const ac = ensureAudio(); if (!ac) return;
    const t0 = ac.currentTime + 0.02;
    if (e === 'laugh') {
      // ضحكة كرتونية مبالغ فيها: خمس «ها» بتنزل في الدرجة
      const steps = [[660, 630], [570, 545], [480, 455], [400, 380]];
      steps.forEach((f, i) => {
        vox(ac, t0 + i * 0.062, { from: f[0], to: f[1], dur: 0.048, type: 'sawtooth', bp: 900, q: 2.4, gain: 0.075 });
        if (i % 2 === 0) noiseBurst(ac, t0 + i * 0.062, 0.026, 2200, 0.02);
      });
      vox(ac, t0 + 0.26, { from: 320, to: 235, dur: 0.075, type: 'sawtooth', bp: 820, q: 2.2, gain: 0.06 });
    } else if (e === 'cry') {
      // نحيب: تلات «وااااه» نازلة مع شهقة صغيرة
      [0, 0.13, 0.26].forEach((d, i) => {
        vox(ac, t0 + d, { from: 720 - i * 45, to: 400 - i * 30, dur: 0.12, type: 'sine', vib: 7, vibAmt: 26, gain: 0.07 });
        noiseBurst(ac, t0 + d, 0.04, 900, 0.022);
      });
    } else if (e === 'angry') {
      // زعيق: همهمة غضب بتعلى، وبعدها «همف» قصير
      vox(ac, t0, { from: 95, to: 155, dur: 0.26, type: 'sawtooth', lp: 620, vib: 22, vibAmt: 12, gain: 0.085 });
      noiseBurst(ac, t0 + 0.02, 0.18, 320, 0.03);
      vox(ac, t0 + 0.26, { from: 205, to: 115, dur: 0.08, type: 'triangle', lp: 900, gain: 0.07 });
    } else if (e === 'donkey') {
      braySound();
    } else if (e === 'tongue') {
      // بزبزة: نفخة لسان بترعش، وبعدها «بلات» صغيرة
      const ac2 = ac, t = t0;
      const len = Math.floor(ac2.sampleRate * 0.26);
      const buf = ac2.createBuffer(1, len, ac2.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const am = 0.5 + 0.5 * Math.sin(2 * Math.PI * 26 * (i / ac2.sampleRate));
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.6) * (0.35 + 0.65 * am);
      }
      const src = ac2.createBufferSource(); src.buffer = buf;
      const lp = ac2.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
      const g = ac2.createGain(); g.gain.value = 0.09;
      src.connect(lp); lp.connect(g); g.connect(ac2.destination);
      src.start(t); src.stop(t + 0.28);
      vox(ac2, t + 0.26, { from: 300, to: 180, dur: 0.07, type: 'square', lp: 1100, gain: 0.045 });
    } else if (e === 'wait') {
      // تكة ساعة: تك..تاك
      [[0, 2100], [0.14, 1650]].forEach((k) => {
        noiseBurst(ac, t0 + k[0], 0.018, k[1], 0.05);
        vox(ac, t0 + k[0], { from: k[1], to: k[1] * 0.85, dur: 0.035, type: 'triangle', gain: 0.05 });
      });
    } else if (e === 'move') {
      // وش الزهر: رجرجة خشب قصيرة وبعدها استقرار
      [0, 0.05, 0.1].forEach((d, i) => noiseBurst(ac, t0 + d, 0.022, 1500 + i * 380, 0.05));
      vox(ac, t0 + 0.16, { from: 190, to: 140, dur: 0.07, type: 'triangle', lp: 800, gain: 0.07 });
    }
  }

  // ---------- أصوات التفاعلات السبعة: تسجيلات حقيقية من مصادر مفتوحة ----------
  // كل ملف تسجيل حقيقي (Mixkit / OpenGameArt)، ثانية واحدة أو أقل، ومصدره وترخيصه في sounds/SOURCES.txt
  const RX = {
    laugh:  'sounds/laugh.v57.mp3',   // Mixkit "Human male casual laugh" - Mixkit Free License
    cry:    'sounds/cry.v57.mp3',     // Mixkit "Lost kid sobbing" - Mixkit Free License
    angry:  'sounds/angry.v57.mp3',   // Mixkit "Falling male scream" - Mixkit Free License
    donkey: 'sounds/donkey.v57.mp3',  // Mixkit "Sad donkey crying" - Mixkit Free License
    tongue: 'sounds/tongue.v57.mp3',  // Mixkit "Human mouth fast blow" - Mixkit Free License
    wait:   'sounds/wait.v57.mp3',    // Mixkit "Tick tock clock timer" - Mixkit Free License
    move:   'sounds/move.v57.mp3',    // OpenGameArt "2 dice roll (29 throws)" - CC0
  };
  let rxEls = null, rxReady = false;
  function primeRx() {
    if (rxEls) return;
    rxEls = {};
    Object.keys(RX).forEach((k) => {
      const a = new Audio();
      a.preload = 'auto';
      a.src = RX[k];
      rxEls[k] = a;
    });
  }
  // فك قفل الصوت في أول لمسة: التليفونات بتمنع أي صوت قبل لمسة من اللاعب
  function unlockRx() {
    primeRx();
    if (rxReady) return;
    const a = rxEls.move; if (!a) return;
    try {
      a.muted = true;
      const p = a.play();
      if (p && p.then) {
        p.then(() => { a.pause(); a.currentTime = 0; a.muted = false; rxReady = true; }).catch(() => { a.muted = false; });
      }
    } catch (e) {}
  }
  function playRx(name) {
    if (!soundOn) return;
    primeRx();
    const base = rxEls[name]; if (!base) return;
    try {
      const el = base.cloneNode(true);   // نسخة لكل تشغيل عشان صوتين مايقطعوش بعض
      el.volume = 1; el.muted = false;
      const p = el.play();
      if (p && p.catch) p.catch(() => { if (!rxReady) synthReact(name); });
    } catch (e) { synthReact(name); }
  }
  function reactSound(e) {
    playRx(e);
  }

  // ---------- الأصوات: مفيش موسيقى خلفية خالص، كل صوت بيشتغل بعد لمسة من اللاعب ----------
  let soundOn = store('belk_sound') !== 'off';

  // ---------- إشعار «دورك» ----------
  function notifyState() { return ('Notification' in window) ? Notification.permission : 'unsupported'; }
  function paintNotify() {
    const b = $('notifyBtn'); if (!b) return;
    const st = notifyState();
    b.textContent = st === 'granted' ? 'إشعارات الدور ✓' : st === 'denied' ? 'الإشعارات مرفوضة' : 'إشعارات الدور';
    b.classList.toggle('on', st === 'granted');
    b.disabled = (st === 'denied' || st === 'unsupported');
  }
  function pingNotification(title, body) {
    if (notifyState() !== 'granted') return false;
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.ready) {
        navigator.serviceWorker.ready
          .then((r) => r.showNotification(title, { body, icon: 'icon-192.png', badge: 'icon-192.png', tag: 'belk-turn', renotify: true, vibrate: [140, 70, 140] }))
          .catch(() => { try { new Notification(title, { body }); } catch (e) {} });
        return true;
      }
      new Notification(title, { body });
      return true;
    } catch (e) { return false; }
  }
  async function askNotify() {
    if (notifyState() === 'unsupported') { toast('المتصفح ده مش بيدعم الإشعارات'); return; }
    try { await Notification.requestPermission(); } catch (e) {}
    paintNotify();
    if (notifyState() === 'granted') { toast('تمام · هنبلغك أول ما يجي دورك'); pingNotification('إشعارات بنك الحظ شغالة', 'هنقولك أول ما يجي دورك'); }
    else toast('الإشعارات مقفولة · هنبهك جوه اللعبة مع اهتزاز');
  }
  let wasMyTurn = false;
  function checkTurnNotify(myTurn) {
    if (game && myTurn && !wasMyTurn && game.phase !== 'waiting' && game.phase !== 'over') {
      if (document.hidden) pingNotification('دورك إنت في بنك الحظ', 'ارمي الزهر وابدأ');
      if (navigator.vibrate) { try { navigator.vibrate([150, 70, 150]); } catch (e) {} }
    }
    wasMyTurn = !!myTurn;
  }

  // ---------- the die: tumble, then settle ----------
  let anim = null, landAt = 0, shownDice = null, localRoll = 0;
  const randFace = () => 1 + Math.floor(Math.random() * 6);

  // real die pips: 3x3 grid, [row, col] of the dots for each face
  const PIPS = {
    1: [[2, 2]],
    2: [[1, 1], [3, 3]],
    3: [[1, 1], [2, 2], [3, 3]],
    4: [[1, 1], [1, 3], [3, 1], [3, 3]],
    5: [[1, 1], [1, 3], [2, 2], [3, 1], [3, 3]],
    6: [[1, 1], [1, 3], [2, 1], [2, 3], [3, 1], [3, 3]],
  };
  function pipsHTML(n) {
    const on = new Set((PIPS[n] || []).map(([r, c]) => r * 10 + c));
    let h = '';
    for (let r = 1; r <= 3; r++) for (let c = 1; c <= 3; c++) {
      h += '<i class="pip' + (on.has(r * 10 + c) ? ' on' : '') + '"></i>';
    }
    return h;
  }

  function paintDice() {
    const box = $('dice'); if (!box) return;
    if (anim) { box.innerHTML = '<div class="die rolling">' + pipsHTML(anim.face) + '</div>'; return; }
    if (game && game.dice) {
      const landed = Date.now() - landAt < 520;
      box.innerHTML = '<div class="die' + (landed ? ' landed' : '') + '">' + pipsHTML(game.dice) + '</div>';
      shownDice = game.dice;
    } else { box.innerHTML = ''; shownDice = null; }
  }

  // opts: { target: final face or null, ms, sound, then: fn }
  function tumble(opts) {
    if (anim) return;
    const ms = opts.ms || 900;
    if (opts.sound) diceSound(ms);
    anim = { face: randFace(), target: opts.target == null ? null : opts.target };
    paintDice();
    const t0 = Date.now();
    anim.timer = setInterval(() => {
      if (!anim) return;
      anim.face = randFace();
      const d = $('dice') && $('dice').querySelector('.die');
      if (d) d.innerHTML = pipsHTML(anim.face);
      if (Date.now() - t0 >= ms) {
        clearInterval(anim.timer);
        const target = anim.target;
        anim = null;
        landAt = Date.now();
        if (opts.then) opts.then();
        else if (target != null) shownDice = target;
        paintDice();
        setTimeout(() => {
          landAt = 0;
          const el = $('dice') && $('dice').querySelector('.die');
          if (el) el.classList.remove('landed');
        }, 560);
      }
    }, 65);
  }

  function rollTap(a) {
    if (anim) return;
    ensureAudio();
    localRoll = Date.now();
    tumble({ ms: 950, sound: true, then: () => { act(a); } });
  }

  function newCode() {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = ''; for (let i = 0; i < 5; i++) s += abc[Math.floor(Math.random() * abc.length)];
    return s;
  }
  function inviteLink(code) { return location.origin + location.pathname + '?r=' + code; }

  // ---------- lobby ----------
  const nameInput = $('nameInput');
  nameInput.value = store('belk_name') || '';

  // gender: the player's own pick wins; if they skip, guess from a known female name
  const FEM_NAMES = ['دعاء', 'فاطمة', 'مريم', 'سارة', 'نور', 'هبة', 'منى', 'أمل', 'ياسمين', 'رنا', 'لمى',
    'شيماء', 'إيمان', 'ايمان', 'سلمى', 'حبيبة', 'نادية', 'هدى', 'رحمة', 'ملك', 'جنى', 'تسنيم', 'آية', 'اية',
    'مي', 'مى', 'روان', 'دينا', 'ساندى', 'سندس', 'أسماء', 'اسماء', 'بسنت', 'نهى', 'شروق', 'إسراء', 'اسراء'];
  function guessG(name) {
    const n = (name || '').trim();
    if (!n) return 'm';
    return FEM_NAMES.some((f) => n.startsWith(f)) ? 'f' : 'm';
  }
  function pickedG() { return store('belk_gender') || ''; }
  function myG() { return pickedG() || guessG(nameInput.value); }
  const segBtns = Array.from(document.querySelectorAll('#genderSeg .seg-btn'));
  function paintSeg() {
    const g = myG();
    segBtns.forEach((b) => b.classList.toggle('on', b.dataset.g === g));
  }
  segBtns.forEach((b) => {
    b.onclick = () => { store('belk_gender', b.dataset.g); paintSeg(); };
  });
  paintSeg();
  nameInput.addEventListener('input', () => { if (!pickedG()) paintSeg(); });

  // حد الخسارة: بيختاره اللي بيعمل الغرفة
  const debtBtns = Array.from(document.querySelectorAll('#debtSeg .seg-btn'));
  function chosenDebt() { return +(store('belk_debt') || '1000'); }
  function paintDebt() { const d = chosenDebt(); debtBtns.forEach((b) => b.classList.toggle('on', +b.dataset.d === d)); }
  debtBtns.forEach((b) => { b.onclick = () => { store('belk_debt', b.dataset.d); paintDebt(); }; });
  if ($('debtInfo')) $('debtInfo').onclick = () => { $('debtHint').classList.toggle('hidden'); };
  paintDebt();

  function normCode(v) { return (Net.normCode ? Net.normCode(v) : String(v || '').toUpperCase().trim()); }
  function myOldCode(code) {
    const c = normCode(code);
    if (!c) return false;
    try { const s = JSON.parse(localStorage.getItem('belk_save') || 'null'); if (s && normCode(s.code) === c) return true; } catch (e) {}
    return normCode(store('belk_room') || '') === c;
  }
  function joinMsg(reason, code) {
    if (reason === 'offline') return 'النت عندك ضعيف · جرب تاني بعد شوية.';
    if (reason === 'version') return 'النسخة عند صاحب الغرفة قديمة · لازم يقفل الصفحة ويفتحها تاني عشان تتحدّث، وبعدها اعملوا غرفة.';
    if (reason === 'stale' || reason === 'notfound') {
      if (myOldCode(code)) return 'غرفتك القديمة قفلت · ابدأ جيم جديد.';
      if (reason === 'stale') return 'الغرفة قفلت · اعمل غرفة جديدة وابعت الكود.';
    }
    return 'مفيش غرفة مفتوحة بالكود ده · اتأكد من الكود، ولو صاحبك قفل الصفحة اعملوا غرفة جديدة.';
  }
  // الكود بيتظبط وانت بتكتبه: حروف كبيرة من غير مسافات ولا رموز
  $('codeInput').addEventListener('input', () => {
    const v = normCode($('codeInput').value);
    if ($('codeInput').value !== v) $('codeInput').value = v;
  });
  if (urlCode) { $('codeInput').value = normCode(urlCode); }

  $('createBtn').onclick = async () => {
    const name = (nameInput.value || '').trim() || 'لاعب 1';
    store('belk_name', name);
    const g = myG();
    let code = newCode();
    const busy = [normCode((savedGame() || {}).code || ''), normCode(store('belk_room') || '')];
    for (let i = 0; i < 20 && busy.indexOf(code) >= 0; i++) code = newCode();
    $('lobbyMsg').textContent = 'بنعمل الغرفة...';
    try {
      await startHost(code, name, g);
      game.debtLimit = chosenDebt();
      game.log.push({ n: ++game.seq, text: 'حد الخسارة: ' + neg(game.debtLimit) + ' جنيه · اللي مديونيته تعدّيه بيخرج' });
      publish();
      enterRoom();
    } catch (e) {
      $('lobbyMsg').textContent = 'مش قادر أوصل للسيرفر، جرب تاني.';
    }
  };

  $('joinBtn').onclick = async () => {
    const name = (nameInput.value || '').trim() || 'لاعب 2';
    const code = normCode($('codeInput').value);
    if (code.length < 4) { $('lobbyMsg').textContent = 'اكتب كود الغرفة صح'; return; }
    store('belk_name', name);
    $('lobbyMsg').textContent = 'بندور على الغرفة...';
    const res = await startGuest(code, name, myG());
    if (!res || !res.ok) { $('lobbyMsg').textContent = joinMsg(res && res.reason, code); return; }
    enterRoom();
  };

  // ---------- رجوع للعبة محفوظة ----------
  // أزرار التفاعل السريع + الموسيقى + الإشعارات
  // زرار واحد يفتح شبكة 7 أيقونات، ويقفل بالاختيار أو بالضغط برّه
  const reactBtn = $('reactBtn'), reactPanel = $('reactPanel');
  function closeReacts() {
    if (!reactPanel) return;
    reactPanel.classList.add('hidden');
    if (reactBtn) reactBtn.classList.remove('open');
  }
  if (reactBtn && reactPanel) {
    reactBtn.onclick = (ev) => {
      ev.stopPropagation();
      ensureAudio();
      const opening = reactPanel.classList.contains('hidden');
      reactPanel.classList.toggle('hidden', !opening);
      reactBtn.classList.toggle('open', opening);
    };
    reactPanel.querySelectorAll('.react-pick').forEach((b) => {
      b.onclick = (ev) => { ev.stopPropagation(); closeReacts(); sendReact(b.dataset.e); };
    });
    document.addEventListener('click', (ev) => {
      if (reactPanel.classList.contains('hidden')) return;
      if (reactPanel.contains(ev.target) || reactBtn.contains(ev.target)) return;
      closeReacts();
    });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeReacts(); });
  }
  if ($('notifyBtn')) $('notifyBtn').onclick = askNotify;
  paintNotify();

  function enterRoom() {
    $('lobby').classList.add('hidden');
    $('room').classList.remove('hidden');
    const ib = $('installBtn'); if (ib) ib.classList.add('in-room');
    $('roomCode').textContent = me.code;
    paintNotify();
    render();
  }

  // ---------- networking ----------
  async function startHost(code, name, g) {
    code = normCode(code);
    me.role = 'host'; me.name = name; me.code = code; me.pid = 0; me.g = g || 'm';
    game = Engine.newState([{ name, g: me.g }]);
    game.phase = 'waiting';
    host = await Net.hostRoom(code, name, onGuestMessage, onHostLost);
    publish();
  }

  function onGuestMessage(msg) {
    if (!msg) return;
    if (msg.k === 'knock') { publish(); return; }
    if (msg.k === 'ctl') {
      if (msg.c === 'hold') { guestHold = !!msg.on; return; }
      applyPause(msg.c === 'pause');
      return;
    }
    if (msg.k === 'join') {
      if (game.players.length === 1) {
        const gg = msg.g === 'f' ? 'f' : 'm';
        game.players.push({ id: 1, name: msg.name || 'الضيف', g: gg, cash: Engine.START_CASH, pos: 0, inJail: false, jailTurns: 0, jailCards: 0, bankrupt: false, props: {}, doubles: 0 });
        game.log.push({ n: ++game.seq, text: msg.name + (gg === 'f' ? ' دخلت الغرفة · يلا نبدأ!' : ' دخل الغرفة · يلا نبدأ!') });
        game.phase = 'roll';
        game.turn = Math.floor(Math.random() * 2);
        game.log.push({ n: ++game.seq, text: 'الدور على ' + game.players[game.turn].name });
        publish();
      } else {
        publish();
      }
    } else if (msg.k === 'react') {
      addReact(1, msg.e);
    } else if (msg.k === 'act') {
      const a = msg.a || {};
      if (game.phase === 'over') return;
      const trade = (a.type === 'offer' || a.type === 'offerReply' || a.type === 'offerCancel');
      if (trade) a.pid = 1;
      else if (game.turn !== 1) return; // only the guest controls player 1
      Engine.apply(game, a);
      publish();
      driveWalk();
    }
  }

  function onHostLost() {
    toast('الاتصال قطع · بنحاول نرجع');
    setTimeout(async () => {
      try {
        host = await Net.hostRoom(me.code, me.name, onGuestMessage, onHostLost);
        publish();
      } catch (e) { setTimeout(onHostLost, 4000); }
    }, 1500);
  }

  async function startGuest(code, name, g) {
    code = normCode(code);
    me.role = 'guest'; me.name = name; me.code = code; me.pid = 1; me.g = g || 'm';
    store('belk_room', code);
    const res = await Net.joinRoom(code, name, onHostState);
    if (!res || !res.ok) return res || { ok: false, reason: 'offline' };
    guest = res;
    setTimeout(() => guest && guest.mqtt.publish(guest.T.m, { k: 'join', name, g: me.g }), 200);
    return res;
  }

  function onHostState(payload) {
    let msg; try { msg = JSON.parse(payload); } catch (e) { return; }
    if (msg.k === 'lost') { toast('الاتصال قطع، بنحاول نرجع'); reconnectGuest(); return; }
    if (msg.k !== 'state') return;
    const wasSeq = game ? game.seq : -1;
    game = msg.g;
    if (game && game.seq !== wasSeq) render();
    else render();
  }

  async function reconnectGuest() {
    setTimeout(async () => {
      const res = await Net.joinRoom(me.code, me.name, onHostState);
      if (res && res.ok) { guest = res; toast('رجعنا تاني ✅'); render(); }
      else reconnectGuest();
    }, 2500);
  }

  function publish() {
    if (me.role !== 'host' || !host || !host.connected()) return;
    const light = JSON.parse(JSON.stringify(game));
    light.log = light.log.slice(-40);
    host.send({ k: 'state', g: light }, true);
    saveGame();
    render();
  }

  // ---------- حفظ اللعبة: ترجع من نفس المكان لو الصفحة قفلت ----------
  function saveGame() {
    if (me.role !== 'host' || !game) return;
    try {
      if (game.phase === 'over') { localStorage.removeItem('belk_save'); return; }
      localStorage.setItem('belk_save', JSON.stringify({ code: me.code, name: me.name, g: me.g, game, at: Date.now() }));
    } catch (e) {}
  }
  function savedGame() {
    try {
      const o = JSON.parse(localStorage.getItem('belk_save') || 'null');
      return (o && o.code && o.game) ? o : null;
    } catch (e) { return null; }
  }

  // ---------- تفاعل سريع بين اللاعبين ----------
  const REACT_ICON = {
    wait: 'icons/react-wait.webp', move: 'icons/react-move.webp', donkey: 'icons/react-donkey.webp',
    laugh: 'icons/react-laugh.webp', tongue: 'icons/react-tongue.webp', cry: 'icons/react-cry.webp',
    angry: 'icons/react-angry.webp',
  };
  function sendReact(e) {
    if (!game || game.phase === 'waiting' || game.phase === 'over') return;
    if (me.role === 'host') addReact(0, e);
    else if (guest && guest.mqtt.connected) guest.mqtt.publish(guest.T.m, { k: 'react', e });
  }
  function addReact(pid, e) {
    if (!game || !REACT_ICON[e]) return;
    game.reacts = (game.reacts || []).concat({ id: ++game.seq, from: pid, e });
    if (game.reacts.length > 12) game.reacts = game.reacts.slice(-12);
    publish();
  }
  let seenReact = 0;
  function renderReacts() {
    const list = (game && game.reacts) || [];
    if (!list.length) { seenReact = 0; return; }
    list.forEach((r) => {
      if (r.id <= seenReact) return;
      seenReact = r.id;
      floatReact(r);
    });
  }
  // فقاعة واحدة بس: كل تفاعل جديد بيبدّل الأيقونة ويعيد الحركة، مش بيتكوّم
  let reactBubble = null, reactTimer = null;
  function reactBubbleEl() {
    const layer = $('reactLayer'); if (!layer) return null;
    if (reactBubble && reactBubble.parentNode === layer) return reactBubble;
    reactBubble = document.createElement('div');
    reactBubble.className = 'react-pop';
    reactBubble.innerHTML = '<img class="rico" alt="">';
    layer.appendChild(reactBubble);
    return reactBubble;
  }
  function placeReactBubble(bub) {
    const layer = $('reactLayer');
    const center = document.querySelector('#board .center');
    if (!layer || !bub || !center) return;
    const lr = layer.getBoundingClientRect(), cr = center.getBoundingClientRect();
    const clock = $('clock'), hint = $('centerHint');
    const clockBottom = (clock && !clock.classList.contains('hidden')) ? clock.getBoundingClientRect().bottom : null;
    const hintRect = hint ? hint.getBoundingClientRect() : null;
    const bubH = bub.offsetHeight || 46;
    // تحت العداد مباشرة، وجوه المساحة الفاضية: مش بيغطي خانة ولا زرار ولا سطر الكلام
    let top = clockBottom ? clockBottom + 6 : (hintRect && hintRect.height ? hintRect.top : cr.top + cr.height * .58);
    if (top + bubH > cr.bottom - 6) top = cr.bottom - 6 - bubH;
    if (top < cr.top + 6) top = cr.top + 6;
    bub.style.left = Math.round(cr.left + cr.width / 2 - lr.left) + 'px';
    bub.style.top = Math.round(top - lr.top) + 'px';
  }
  function floatReact(r) {
    const bub = reactBubbleEl();
    if (!bub) return;
    const img = bub.querySelector('img');
    img.className = 'rico rico-' + r.e;
    img.src = REACT_ICON[r.e] || '';
    placeReactBubble(bub);
    const bw = $('boardWrap'); if (bw) bw.classList.add('react-live');
    bub.classList.remove('show');
    void bub.offsetWidth;
    bub.classList.add('show');
    clearTimeout(reactTimer);
    reactTimer = setTimeout(() => {
      if (reactBubble) reactBubble.classList.remove('show');
      const w = $('boardWrap'); if (w) w.classList.remove('react-live');
    }, 1950);
    reactSound(r.e);
  }

  // ---------- أي نافذة مفتوحة = الوقت واقف على التليفونين ----------
  let guestHold = false, holdAt = 0, sentHold = null;
  function modalOpen() {
    const m = $('modal'), c = $('cardOverlay');
    return !!((m && !m.classList.contains('hidden')) || (c && !c.classList.contains('hidden')));
  }
  function syncHold() {
    if (me.role !== 'guest' || !guest || !guest.mqtt.connected) return;
    const on = modalOpen();
    if (on === sentHold) return;
    sentHold = on;
    guest.mqtt.publish(guest.T.m, { k: 'ctl', c: 'hold', on });
  }
  function watchOverlays() {
    const m = $('modal'), c = $('cardOverlay');
    if (typeof MutationObserver === 'undefined' || !m || !c) return;
    const mo = new MutationObserver(syncHold);
    [m, c].forEach((el) => mo.observe(el, { attributes: true, attributeFilter: ['class'] }));
  }

  // ---------- صوت الشراء والبناء: من فرق الملكية بين حالتين ----------
  let propSnap = null;
  function snapProps() {
    if (!game || !game.players) return null;
    const m = {};
    game.players.forEach((p) => {
      Object.keys(p.props || {}).forEach((k) => { m[p.id + ':' + k] = (p.props[k] && p.props[k].houses) || 0; });
    });
    return m;
  }
  function watchBuys() {
    const now = snapProps();
    if (!now) { propSnap = null; return; }
    if (propSnap) {
      let bought = false, built = false;
      Object.keys(now).forEach((k) => {
        if (!(k in propSnap)) bought = true;
        else if (now[k] > propSnap[k]) built = true;
      });
      if (bought || built) buySound(bought ? 'buy' : 'build');
    }
    propSnap = now;
  }

  function act(a) {
    if (!game || game.phase === 'over') return;
    if (me.role === 'host') {
      if (game.turn !== 0) { toast('مش دورك'); return; }
      const r = Engine.apply(game, a);
      if (r && r.error) toast(r.error);
      publish();
      driveWalk();
    } else {
      if (game.turn !== 1) { toast('مش دورك'); return; }
      guest && guest.mqtt.publish(guest.T.m, { k: 'act', a });
    }
  }

  // the host owns the state, so it drives the token one square at a time;
  // every step is published, so both phones watch the same walk
  let walkTimer = null;
  function driveWalk() {
    if (walkTimer) return;
    if (!game || game.phase !== 'walking') return;
    walkTimer = setInterval(() => {
      if (!game || game.phase !== 'walking' || me.role !== 'host') {
        clearInterval(walkTimer); walkTimer = null; return;
      }
      if (game.paused) return;
      Engine.apply(game, { type: 'step' });
      publish();
    }, 430);
  }

  // ---------- the 30-second turn clock: the host owns it, both phones show it ----------
  function tickClock() {
    if (me.role !== 'host' || !game || !host) return;
    if (game.paused) return;
    // حد فاتح نافذة؟ الوقت يقف، ولما يقفلها يكمّل من نفس الرقم
    const held = modalOpen() || guestHold;
    if (held) {
      if (!holdAt) holdAt = Date.now();
      if (!game.held) { game.held = true; publish(); }
      return;
    }
    if (holdAt) {
      if (game.turnStart) game.turnStart += Date.now() - holdAt;
      holdAt = 0;
    }
    if (game.held) { game.held = false; publish(); }
    // the turn ends by itself: after the walk and any decision, no extra tap
    if (game.phase === 'end') {
      if (!endAt) { endAt = Date.now(); return; }
      if (Date.now() - endAt > 900) { endAt = 0; Engine.apply(game, { type: 'end' }); publish(); }
      return;
    }
    endAt = 0;
    if (game.phase !== 'roll' && game.phase !== 'jail' && game.phase !== 'buy') {
      if (game.turnLeft != null) { game.turnLeft = null; publish(); }
      return;
    }
    if (game.turnOwner !== game.turn || !game.turnStart) {
      game.turnStart = Date.now(); game.turnOwner = game.turn; game.turnLeft = TURN_SEC;
      publish(); return;
    }
    if (forfeiting) return;
    const left = Math.max(0, Math.ceil(TURN_SEC - (Date.now() - game.turnStart) / 1000));
    if (left !== game.turnLeft) { game.turnLeft = left; publish(); }
    if (left === 0 && !anim && Date.now() - localRoll > 1500) forfeitTurn();
  }
  setInterval(tickClock, 200);
  watchOverlays();

  function forfeitTurn() {
    const ph = game && game.phase;
    if (!game || (ph !== 'roll' && ph !== 'jail' && ph !== 'buy') || forfeiting) return;
    forfeiting = true;
    game.turnLeft = 0;
    publish();
    setTimeout(() => {
      const ph2 = game && game.phase;
      if (!game || (ph2 !== 'roll' && ph2 !== 'jail' && ph2 !== 'buy')) { forfeiting = false; return; }
      const p = game.players[game.turn];
      game.log.push({ n: ++game.seq, text: p.name + (p.g === 'f' ? ' خسرت الدور · الوقت خلص' : ' خسر الدور · الوقت خلص') });
      if (ph2 === 'buy') Engine.apply(game, { type: 'decline' });
      Engine.apply(game, { type: 'end' });
      game.dice = null;
      game.turnStart = Date.now(); game.turnOwner = game.turn; game.turnLeft = TURN_SEC;
      forfeiting = false;
      publish();
    }, 1100);
  }

  // ---------- pause: either phone can stop the clock for both ----------
  function togglePause() {
    if (!game || game.phase === 'waiting' || game.phase === 'over') return;
    const want = !game.paused;
    if (me.role === 'host') applyPause(want);
    else if (guest && guest.mqtt.connected) guest.mqtt.publish(guest.T.m, { k: 'ctl', c: want ? 'pause' : 'resume' });
  }
  function applyPause(on) {
    if (!game || game.phase === 'waiting' || game.phase === 'over') return;
    if (on && !game.paused) { game.paused = true; game.pauseAt = Date.now(); }
    else if (!on && game.paused) {
      if (game.turnStart) game.turnStart += Date.now() - (game.pauseAt || Date.now());
      game.paused = false; game.pauseAt = 0;
    }
    publish();
  }
  $('pauseBtn').onclick = togglePause;
  $('holdToggle').onclick = () => { $('holdings').classList.toggle('open'); };

  // ---------- trading: offer, accept, decline, counter ----------
  let seenOffer = 0;

  function tradeAct(a) {
    if (!game) return;
    if (game.paused) { toast('اللعبة متوقفة'); return; }
    if (me.role === 'host') {
      a.pid = 0;
      const r = Engine.apply(game, a);
      if (r && r.error) toast(r.error);
      publish();
    } else if (guest && guest.mqtt.connected) {
      a.pid = 1;
      guest.mqtt.publish(guest.T.m, { k: 'act', a });
    }
  }

  function tradeRow(i, owner, pref) {
    const sq = SQUARES[i], pr = owner.props[i];
    const col = sq.g ? GROUPS[sq.g].color : (sq.ccol || '#B08A3E');
    const r = rentNow(i);
    const right = sq.t === 'prop' ? fmt(r) + ' ج' : (sq.t === 'station' ? 'محطة' : 'مرفق');
    return '<label class="trow"><input type="checkbox" data-p="' + i + '" id="' + pref + i + '">' +
      '<span class="dot" style="background:' + col + '"></span><span class="nm2">' + esc(sq.name) +
      (pr.houses ? ' <span class="mort">' + Engine.levelName(pr) + '</span>' : '') +
      '</span><span class="rt">' + right + '</span></label>';
  }

  function openTrade(pre) {
    if (!game || game.phase === 'over' || game.phase === 'waiting') return;
    if (game.paused) { toast('اللعبة متوقفة'); return; }
    const mine = game.players[me.pid], other = game.players.find((p) => p.id !== me.pid);
    if (!other) return;
    const myKeys = Object.keys(mine.props).map(Number).sort((a, b) => a - b);
    const otKeys = Object.keys(other.props).map(Number).sort((a, b) => a - b);
    const g = (pre && pre.give) || { cash: 0, props: [] };
    const w = (pre && pre.want) || { cash: 0, props: [] };
    showModal('<h3>اقترح تبادل</h3>' +
      '<div class="tsub">هتدّي إيه؟</div>' +
      '<label class="tcash"><span>فلوس (جنيه)</span><input id="giveCash" type="number" inputmode="numeric" min="0" step="10" value="' + (g.cash || 0) + '"></label>' +
      '<div class="tlist">' + (myKeys.length ? myKeys.map((i) => tradeRow(i, mine, 'g')).join('') : '<div class="hempty">معندكش عقارات</div>') + '</div>' +
      '<div class="tsub">هتاخد إيه؟</div>' +
      '<label class="tcash"><span>فلوس (جنيه)</span><input id="wantCash" type="number" inputmode="numeric" min="0" step="10" value="' + (w.cash || 0) + '"></label>' +
      '<div class="tlist">' + (otKeys.length ? otKeys.map((i) => tradeRow(i, other, 'w')).join('') : '<div class="hempty">معندوش عقارات</div>') + '</div>' +
      '<button class="btn primary wide" id="sendOffer">ابعت العرض</button>');
    (g.props || []).forEach((i) => { const el = $('g' + i); if (el) el.checked = true; });
    (w.props || []).forEach((i) => { const el = $('w' + i); if (el) el.checked = true; });
    $('sendOffer').onclick = () => {
      const pick = (pref) => Array.from(document.querySelectorAll('#modalBody input[data-p]'))
        .filter((el) => el.checked && el.id.charAt(0) === pref).map((el) => +el.dataset.p);
      tradeAct({ type: 'offer', offer: {
        give: { cash: +$('giveCash').value || 0, props: pick('g') },
        want: { cash: +$('wantCash').value || 0, props: pick('w') },
      } });
      $('modal').classList.add('hidden');
    };
  }

  function offerLine(x) {
    const a = x.props.map((i) => SQUARES[i].name);
    if (x.cash) a.push(fmt(x.cash) + ' جنيه');
    return a.join(' و ') || 'ولا حاجة';
  }

  function openIncoming() {
    const o = game && game.offer; if (!o) return;
    const from = game.players[o.from];
    showModal('<h3>عرض تبادل من ' + esc(from.name) + '</h3>' +
      '<div class="mrow"><span class="grow">هتدّيك</span><span>' + esc(offerLine(o.give)) + '</span></div>' +
      '<div class="mrow"><span class="grow">هتاخد ' + (from.g === 'f' ? 'منها' : 'منه') + '</span><span>' + esc(offerLine(o.want)) + '</span></div>' +
      '<div class="tbtns"><button class="btn primary" id="offAccept">اقبل</button>' +
      '<button class="btn" id="offDecline">ارفض</button>' +
      '<button class="btn" id="offCounter">عدّل</button></div>');
    $('offAccept').onclick = () => { tradeAct({ type: 'offerReply', do: 'accept' }); $('modal').classList.add('hidden'); };
    $('offDecline').onclick = () => { tradeAct({ type: 'offerReply', do: 'decline' }); $('modal').classList.add('hidden'); };
    $('offCounter').onclick = () => { openTrade({ give: { cash: o.want.cash, props: o.want.props }, want: { cash: o.give.cash, props: o.give.props } }); };
  }

  function renderOffer() {
    const b = $('tradeBtn');
    if (b) {
      const live = game && game.phase !== 'waiting' && game.phase !== 'over';
      b.classList.toggle('hidden', !live);
      const inc = !!(game && game.offer && game.offer.to === me.pid);
      b.textContent = inc ? 'عرض مستني' : '⇄ تبادل';
      b.classList.toggle('has-offer', inc);
    }
    if (!game || !game.offer) return;
    if (game.offer.to !== me.pid || game.offer.id === seenOffer) return;
    seenOffer = game.offer.id;
    openIncoming();
  }

  $('tradeBtn').onclick = () => {
    if (!game || game.phase === 'waiting' || game.phase === 'over') return;
    const o = game.offer;
    if (o && o.to === me.pid) { openIncoming(); return; }
    if (o && o.from === me.pid) {
      showModal('<h3>عرضك مستني رد</h3><div class="mrow"><span class="grow">هتدّي</span><span>' + esc(offerLine(o.give)) + '</span></div>' +
        '<div class="mrow"><span class="grow">هتاخد</span><span>' + esc(offerLine(o.want)) + '</span></div>' +
        '<div class="tbtns"><button class="btn primary" id="cancelOffer">الغي العرض</button></div>');
      $('cancelOffer').onclick = () => { tradeAct({ type: 'offerCancel' }); $('modal').classList.add('hidden'); };
      return;
    }
    openTrade(null);
  };

  $('shareBtn').onclick = async () => {
    const link = inviteLink(me.code);
    const text = 'يلا نلعب بنك الحظ! كود الغرفة: ' + me.code + '\n' + link;
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) {} }
    try { await navigator.clipboard.writeText(text); toast('اللينك اتنسخ ✅'); }
    catch (e) { showModal('<h3>ابعت اللينك ده</h3><div class="mrow"><span class="grow" style="word-break:break-all">' + link + '</span></div>'); }
  };

  // ---------- rendering ----------
  // البداية sits bottom-right; play runs up the right column, across the top right to left,
  // down the left column and along the bottom left to right, like the printed board.
  function sqPos(i) {
    if (i <= 7) return { col: 11, row: 8 - i };
    if (i <= 16) return { col: 18 - i, row: 1 };
    if (i === 17) return { col: 1, row: 1 };
    if (i <= 23) return { col: 1, row: i - 16 };
    if (i === 24) return { col: 1, row: 8 };
    return { col: i - 23, row: 8 };
  }

  function ownerOf(i) { return game.players.find(p => p.props[i]); }

  const TURN_SEC = 30;
  let lastClock = null, arrivedAt = 0, lastPhase = '', forfeiting = false, endAt = 0;

  let prevPos = [];
  function render() {
    if (!game) return;
    if (lastPhase === 'walking' && game.phase !== 'walking') arrivedAt = Date.now();
    lastPhase = game.phase;
    const now = game.players.map(p => p.pos);
    if (game.phase === 'walking' && prevPos.length === now.length && now.some((v, k) => v !== prevPos[k])) stepSound();
    prevPos = now;
    window.__game = game; window.__me = me; window.__render = render;
    window.__netInfo = () => ({ role: me.role, broker: me.role === 'host' ? (host && host.broker) : (guest && guest.broker) });
    renderPlayers();
    renderBoard();
    renderCenter();
    renderControls();
    renderLog();
    renderCard();
    renderHoldings();
    renderOffer();
    renderPauseBtn();
    renderReacts();
    if (reactBubble && reactBubble.classList.contains('show')) placeReactBubble(reactBubble);
    watchBuys();
    syncHold();
  }

  function renderPauseBtn() {
    const b = $('pauseBtn'); if (!b) return;
    const live = game && game.phase !== 'waiting' && game.phase !== 'over';
    b.classList.toggle('hidden', !live);
    b.textContent = game && game.paused ? '▶ كمّل' : '⏸ وقف';
    b.classList.toggle('is-paused', !!(game && game.paused));
  }

  function renderPlayers() {
    const bar = $('playersBar');
    bar.innerHTML = game.players.map((p, idx) => {
      const isTurn = idx === game.turn && game.phase !== 'over';
      const tag = idx === me.pid ? (me.g === 'f' ? ' (إنتي)' : ' (إنت)') : '';
      return '<div class="pchip' + (isTurn ? ' active' : '') + (p.bankrupt ? ' out' : '') + '">' +
        '<span>' + esc(p.name) + tag + '</span><span class="cash">' + fmt(p.cash) + ' ج</span></div>';
    }).join('');
  }

  const SVG = (d, extra) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + d + (extra || '') + '</svg>';
  const ICONS = {
    dice: SVG('<rect x="3" y="3" width="18" height="18" rx="4"/>' +
      '<circle cx="8.4" cy="8.4" r="1.3" fill="currentColor" stroke="none"/>' +
      '<circle cx="15.6" cy="8.4" r="1.3" fill="currentColor" stroke="none"/>' +
      '<circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>' +
      '<circle cx="8.4" cy="15.6" r="1.3" fill="currentColor" stroke="none"/>' +
      '<circle cx="15.6" cy="15.6" r="1.3" fill="currentColor" stroke="none"/>'),
    scales: SVG('<path d="M12 3.5v17M6.5 20.5h11M3.5 7h17"/>' +
      '<path d="M3.5 7l-2.2 4.6h4.4z" fill="currentColor" stroke="none"/>' +
      '<path d="M20.5 7l-2.2 4.6h4.4z" fill="currentColor" stroke="none"/>'),
    pump: SVG('<rect x="3.5" y="6.5" width="10" height="14" rx="1.5"/><path d="M3.5 3.5h10"/>' +
      '<path d="M13.5 11h3.2a2 2 0 0 1 2 2v6.5"/><path d="M6 10.5h5v3.5H6z"/>'),
    train: SVG('<rect x="4" y="3" width="16" height="13" rx="3"/><path d="M4 9.5h16"/>' +
      '<path d="M6.5 20.5l1.6-3M17.5 20.5l-1.6-3"/>'),
    cup: SVG('<path d="M4 8.5h11.5v5.5a5.5 5.5 0 0 1-5.5 5.5H9.5A5.5 5.5 0 0 1 4 14z"/>' +
      '<path d="M15.5 9.5h2a3 3 0 0 1 0 6h-2"/><path d="M7.5 4.5c0 1 1 1.2 1 2.2M11 4c0 1 1 1.2 1 2.2"/>'),
    bars: SVG('<rect x="3" y="3.5" width="18" height="17" rx="2"/><path d="M7.5 3.5v17M12 3.5v17M16.5 3.5v17"/>'),
    go: SVG('<path d="M3.5 12h15"/><path d="M13 6.5l6 5.5-6 5.5"/>'),
    crown: SVG('<path d="M3 8l4 4 5-7 5 7 4-4v9H3z" fill="currentColor" stroke="none"/>'),
    // landmarks: one per country square, thin line style like the rest
    qubba: SVG('<path d="M12 2.8v2"/><path d="M6.5 12a5.5 5.5 0 0 1 11 0"/><path d="M5.5 12h13"/><path d="M6.5 12v6h11v-6"/><path d="M4.5 18h15"/><path d="M10 18v-3h4v3"/>'),
    port: SVG('<path d="M3.6 13.6h16.8l-2.5 4.6H6.1z"/><path d="M12 13.6V3.8"/><path d="M12.6 5.2l5 6.4h-5z"/><path d="M4 20.4c1.3 0 1.3-1 2.6-1s1.3 1 2.6 1 1.3-1 2.6-1 1.3 1 2.6 1 1.3-1 2.6-1 1.3 1 2.6 1"/>'),
    raouche: SVG('<path d="M6.2 18.6c-.4-6.2 2.5-11.6 7.4-11.6 4.4 0 6.7 4.8 6.4 11.6"/><path d="M10.2 18.6c0-3.2 1-5 2.9-5s2.7 1.8 2.7 5"/><path d="M2.5 19.7c1.5 0 1.5-1 3-1s1.5 1 3 1 1.5-1 3-1 1.5 1 3 1 1.5-1 3-1 1.5 1 3 1"/>'),
    kaaba: SVG('<path d="M5.4 7.4h13.2v13.1H5.4z"/><path d="M5.4 7.4l2.6-2.9h13.2l-2.6 2.9"/><path d="M18.6 7.4l2.6-2.9v13.1l-2.6 2.9"/><path d="M5.4 10.4h13.2"/><path d="M11.2 13.4h3.6v7.1h-3.6z"/>'),
    arch: SVG('<path d="M8.5 20.5V6.4h7v14.1"/><circle cx="12" cy="10" r="2.6"/><path d="M12 8.6V10l1 1"/><path d="M6.6 20.5h10.8"/><path d="M8.5 6.4L12 3.6l3.5 2.8"/>'),
    palm: SVG('<path d="M12.6 20.5c0-4.4.3-7.6.3-9.8"/><path d="M13 10.7c-2.6-2-4.6-1.8-6 .4"/><path d="M13 10.7c2.6-2 4.6-1.8 6 .4"/><path d="M13 10.7c-.6-2.8-2-4.2-4-4.4"/><path d="M13 10.7c.6-2.8 2-4.2 4-4.4"/><path d="M9.5 20.5h6"/>'),
    pyramids: SVG('<path d="M2.5 19.5h19"/><path d="M3.6 19.5l5.6-10 5.6 10"/><path d="M12.4 19.5l4.4-6.6 4.4 6.6"/>'),
    meroe: SVG('<path d="M2.5 19.5h19"/><path d="M4 19.5l2.6-7 2.6 7"/><path d="M10 19.5l2.8-8.4 2.8 8.4"/><path d="M16.4 19.5l2.2-6.2 2.2 6.2"/>'),
    pearl: SVG('<path d="M3.5 14.6a8.5 8.5 0 0 0 17 0"/><path d="M3.5 14.6h17"/><circle cx="12" cy="10.6" r="3.3"/>'),
    hassan: SVG('<path d="M9.2 20.5V7.6h5.6v12.9"/><path d="M9.2 7.6L12 4.4l2.8 3.2"/><path d="M9.2 11.4h5.6"/><path d="M6 20.5h12"/>'),
    sidi: SVG('<path d="M3.5 20.5h17"/><path d="M6.2 20.5v-7a5.8 5.8 0 0 1 11.6 0v7"/><path d="M10.4 20.5v-4a1.6 1.6 0 0 1 3.2 0v4"/><path d="M12 7.7V5"/>'),
    maqam: SVG('<path d="M12 13.4c0-4.6-4.4-5-4.4-9.2"/><path d="M12 13.4c0-4.6 4.4-5 4.4-9.2"/><path d="M12 13.4V4.2"/><path d="M5.4 20.6l2-7.2h9.2l2 7.2z"/>'),
    fort: SVG('<path d="M4 20.5V11h3.2V8.8h2.4V11h4.8V8.8h2.4V11H20v9.5z"/><path d="M10.2 20.5v-3.8a1.8 1.8 0 0 1 3.6 0v3.8"/>'),
    citadel: SVG('<path d="M2.5 20.5h19"/><path d="M5.5 20.5c0-4.2 2.9-6.6 6.5-6.6s6.5 2.4 6.5 6.6"/><path d="M9 8.4h6v5.5"/><path d="M9 10.6h6"/>'),
    temple: SVG('<path d="M4 9.2L12 5l8 4.2z"/><path d="M5.6 9.2v10.2M9.6 9.2v10.2M14.4 9.2v10.2M18.4 9.2v10.2"/><path d="M3.4 20.5h17.2"/>'),
    umayyad: SVG('<path d="M7 20.5v-5.4a5 5 0 0 1 10 0v5.4"/><path d="M12 9.9V8"/><path d="M4.6 20.5v-8.6"/><path d="M3.2 11.9a1.4 1.4 0 0 1 2.8 0"/><path d="M19.4 20.5v-8.6"/><path d="M18 11.9a1.4 1.4 0 0 1 2.8 0"/><path d="M2.6 20.5h18.8"/>'),
    niles: SVG('<path d="M6.2 3.5c0 6.2 2.2 8.4 5.8 10"/><path d="M17.8 3.5c0 6.2-2.2 8.4-5.8 10"/><path d="M12 13.5v7"/><path d="M9 20.5h6"/>'),
    roman: SVG('<path d="M3.5 19.8h17"/><path d="M4.8 19.8a7.2 7.2 0 0 1 14.4 0"/><path d="M8.4 19.8a3.6 3.6 0 0 1 7.2 0"/>'),
    karnak: SVG('<path d="M3.5 20.5h17"/><path d="M6.2 20.5V10M12 20.5V10M17.8 20.5V10"/><path d="M4 10h16"/><path d="M12 10V6.5"/>'),
    ship: SVG('<path d="M3 16.8h18l-2.4 3.2H5.4z"/><path d="M7.6 16.8v-5h8.8v5"/><path d="M11 11.8V7.6h3v4.2"/><path d="M4.6 20c1.4 0 1.4-1 2.8-1s1.4 1 2.8 1 1.4-1 2.8-1 1.4 1 2.8 1 1.4-1 2.8-1"/>'),
    sanaa: SVG('<path d="M7 20.5V6.2h10v14.3z"/><path d="M9.6 9h1.8M12.9 9h1.8M9.6 12.4h1.8M12.9 12.4h1.8"/><path d="M10.8 20.5v-3.4h2.4v3.4"/>'),
    kuwait: SVG('<path d="M5 20.5V9.2M12 20.5V6.4M19 20.5V9.2"/><circle cx="5" cy="7" r="2.1"/><circle cx="12" cy="4.2" r="2.1"/><circle cx="19" cy="7" r="2.1"/>'),
    kingdom: SVG('<path d="M7.6 20.5V4.6h8.8v15.9"/><path d="M7.6 10.2c0-2.6 1.9-4.2 4.4-4.2s4.4 1.6 4.4 4.2"/><path d="M10.2 4.6c0 1.8 1 2.8 1.8 2.8s1.8-1 1.8-2.8"/><path d="M5 20.5h14"/>'),
  };

  // bdi isolation, so numbers never reorder inside Arabic text
  // numbers stay in Latin digits everywhere; arNum is kept as a pass-through hook
  function arNum(s) { return String(s); }
  function bdiNums(s) { return String(s).replace(/[0-9]+(?:[.,][0-9]+)?/g, m => '<bdi>' + m + '</bdi>'); }
  function rich(s) { return bdiNums(arNum(esc(s))); }
  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  function renderBoard() {
    const board = $('board');
    const html = [];
    for (let i = 0; i < SQUARES.length; i++) {
      const sq = SQUARES[i], pos = sqPos(i), o = ownerOf(i);
      const cls = ['sq'];
      if (['go', 'jail', 'free', 'gojail'].includes(sq.t) || sq.corner) cls.push('corner');
      if (o) cls.push(o.id === me.pid ? 'mine' : 'theirs');
      const ownedCol = (o && sq.g && GROUPS[sq.g]) ? GROUPS[sq.g].color : null;
      if (ownedCol) cls.push('owned');
      if (o && o.props[i].mortgaged) cls.push('mortgaged');
      if (o && sq.g && Engine.ownsGroup(o, sq.g)) cls.push('setdone');
      let inner = '';
      const bandCol = sq.g && GROUPS[sq.g] ? GROUPS[sq.g].color : null;
      const iconSvg = (sq.icon && ICONS[sq.icon]) ? ICONS[sq.icon] : '';
      const toks = game.players.filter(p => p.pos === i && !p.bankrupt);
      const tokHtml = toks.length ? '<div class="tok' + (toks.length > 1 ? ' two' : '') + '">' + toks.map(p => {
        const active = game.turn === p.id && game.phase !== 'over' && game.phase !== 'waiting';
        const ini = String(p.name || '؟').trim().charAt(0) || '؟';
        return '<i class="p' + p.id + (active ? ' active' : '') + '" style="background:' + (p.id === 0 ? '#0EA5E9' : '#EC4899') + '">' + esc(ini) + '</i>';
      }).join('') + '</div>' : '';
      if (sq.corner) {
        inner += '<div class="ic">' + iconSvg + '</div>' + tokHtml;
      } else if (bandCol) {
        inner += '<div class="band" style="background:' + bandCol + '">' + (tokHtml || (iconSvg ? '<span class="bic">' + iconSvg + '</span>' : '')) + '</div>';
      } else if (iconSvg) {
        inner += '<div class="ic">' + iconSvg + '</div>' + tokHtml;
      } else {
        inner += tokHtml;
      }
      const nm = sq.short || sq.name;
      inner += '<div class="nm"><span>' + esc(nm) + '</span></div>';
      if (sq.price) inner += '<div class="pr">' + sq.price + ' ج</div>';
      if (o && o.props[i].houses) inner += Engine.CARD_MODE()
        ? '<div class="lvbadge">' + o.props[i].houses + '</div>'
        : '<div class="houses">' + (o.props[i].houses === 5 ? '<i class="hotel"></i>' : '<i></i>'.repeat(o.props[i].houses)) + '</div>';
      if (o) inner += '<i class="od" style="background:' + (o.id === 0 ? '#0EA5E9' : '#EC4899') + '"></i>';
      html.push('<div class="' + cls.join(' ') + '" style="grid-column:' + pos.col + ';grid-row:' + pos.row + ';' +
        (sq.ccol ? 'background:' + sq.ccol + ';' : '') + (ownedCol ? 'background:' + ownedCol : '') + '" data-i="' + i + '">' + inner + '</div>');
    }
    html.push('<div class="center"><div class="brand">بنك الحظ</div><div class="brand-en">BANK ELHAZ</div>' +
      '<div class="turn" id="centerTurn"></div><div class="dice" id="dice"></div><div class="clock hidden" id="clock"></div><div id="centerHint"></div></div>');
    board.innerHTML = html.join('');
    board.querySelectorAll('.sq').forEach(el => {
      el.onclick = () => showSquare(+el.dataset.i);
    });
    fitLabels();
  }

  // fonts change the label widths, so refit once the webfont is in
  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { try { fitLabels(); } catch (e) {} });
  }
  if (typeof window !== 'undefined') window.addEventListener('resize', () => { try { fitLabels(); } catch (e) {} });

  // fit every label inside its tile with a visible margin; long names wrap instead of shrinking to nothing
  function fitLabels() {
    const labels = Array.from(document.querySelectorAll('#board .sq .nm span'));
    labels.forEach((sp) => {
      const tile = sp.closest('.sq');
      const box = sp.parentElement;
      sp.style.fontSize = ''; sp.style.whiteSpace = ''; sp.style.width = ''; sp.style.letterSpacing = '';
      const rng = () => { const r = document.createRange(); r.selectNodeContents(sp); return r.getBoundingClientRect(); };
      const avail = tile.clientWidth - 8;
      let fs = parseFloat(getComputedStyle(sp).fontSize), guard = 0;
      while (rng().width > avail && fs > 5.6 && guard++ < 60) { fs -= 0.2; sp.style.fontSize = fs + 'px'; }
      if (rng().width > avail) {
        // still too wide for one line: wrap it, the way the printed board breaks a long name
        sp.style.whiteSpace = 'normal';
        sp.style.width = avail + 'px';
        let g2 = 0;
        while (rng().height > box.clientHeight - 1 && fs > 5.2 && g2++ < 40) { fs -= 0.2; sp.style.fontSize = fs + 'px'; }
      }
      // last guard: never let a descender run into the price line
      const price = tile.querySelector('.pr');
      if (price) {
        let g3 = 0;
        while (rng().bottom > price.getBoundingClientRect().top - 0.5 && fs > 5.2 && g3++ < 40) {
          fs -= 0.2; sp.style.fontSize = fs + 'px';
        }
      }
    });
  }

  function renderCenter() {
    const turn = $('centerTurn'), dice = $('dice'), hint = $('centerHint');
    if (!turn) return;
    if (game.paused) { turn.innerHTML = '⏸ اللعبة متوقفة'; }
    else if (game.phase === 'waiting') { turn.textContent = 'مستنيين اللاعب التاني...'; }
    else if (game.phase === 'over') { turn.textContent = 'خلصت اللعبة'; }
    else { turn.innerHTML = '<span class="crown">' + ICONS.crown + '</span>الدور على: ' + esc(game.players[game.turn].name); }
    // a roll that arrives from the other phone also tumbles here
    if (!anim && game.dice && game.dice !== shownDice && Date.now() - localRoll > 1600 && game.phase !== 'waiting') {
      tumble({ target: game.dice, ms: 520, sound: true });
    }
    paintDice();
    const myTurn = (me.role === 'host' && game.turn === 0) || (me.role === 'guest' && game.turn === 1);
    hint.textContent = game.phase === 'waiting' ? 'ابعت الكود لصاحبك'
      : game.phase === 'over' ? ''
      : (myTurn ? (me.g === 'f' ? 'دورك إنتي!' : 'دورك إنت!') : '');
    hint.classList.toggle('mine', !!myTurn);
    const dchip = $('debtChip');
    if (dchip) dchip.innerHTML = 'حد الخسارة <span dir="ltr">' + neg(game.debtLimit != null ? game.debtLimit : 1000) + '</span>';
    checkTurnNotify(myTurn);

    // 30-second turn clock: the same number on both phones, because it comes from the state
    const clock = $('clock');
    const showClock = (game.phase === 'roll' || game.phase === 'jail' || game.phase === 'buy') && game.turnLeft != null;
    if (clock) {
      clock.classList.toggle('hidden', !showClock);
      if (showClock) {
        clock.textContent = game.turnLeft;
        clock.classList.toggle('low', game.turnLeft <= 10);
      }
    }
    const chip = $('holdChip');
    if (chip) {
      chip.classList.toggle('hidden', !game.held);
      if (game.held) chip.textContent = game.turnLeft != null ? 'الوقت واقف · ' + game.turnLeft : 'الوقت واقف';
    }
    if (showClock) {
      const v = game.turnLeft;
      if (v !== lastClock) {
        if (lastClock != null) {
          if (v === 0) timeoutSound();
          else if (v <= 10) tickSound(v);
        }
        lastClock = v;
      }
    } else { lastClock = null; }
  }

  function statsHtml() {
    const st = game.stats || {};
    const buys = st.buys || [];
    let top = null;
    game.players.forEach((p) => { const n = buys[p.id] || 0; if (!top || n > top.n) top = { p, n }; });
    const br = st.bigRent || { amount: 0 };
    const fromP = br.from != null ? game.players[br.from] : null;
    const toP = br.to != null ? game.players[br.to] : null;
    const outs = (st.out || []).map((o) => game.players[o.id]).filter(Boolean)
      .map((p) => p.name + (p.g === 'f' ? ' استسلمت' : ' استسلم'));
    const laps = st.laps || 0;
    const row = (k, v) => '<div class="stats-row"><span>' + k + '</span><span class="v">' + v + '</span></div>';
    return '<div class="stats-box"><h4>إحصائيات اللعبة</h4>' +
      row('اشترى أكتر', top && top.n ? esc(top.p.name) + ' · ' + top.n + (top.n === 1 ? ' عقار' : ' عقارات') : 'محدش اشترى') +
      row('أكبر إيجار اتدفع', br.amount ? fmt(br.amount) + ' ج' + (fromP ? ' · ' + esc(fromP.name) + (toP ? ' لـ ' + esc(toP.name) : '') : '') + (br.sq ? ' (' + esc(br.sq) + ')' : '') : 'مفيش') +
      row('عدد اللفات', String(laps)) +
      row('مين استسلم', outs.length ? outs.join(' و ') : 'محدش') +
      '</div>';
  }

  function renderControls() {
    const c = $('controls');
    if (!game) return;
    if (game.paused) {
      c.innerHTML = '<div class="wait paused">⏸ اللعبة متوقفة · الوقت واقف</div>' +
        '<button class="btn primary wide" id="resumeBtn">كمّل اللعب</button>';
      $('resumeBtn').onclick = togglePause;
      return;
    }
    // a short beat after the token lands, before the next decision
    if (arrivedAt && Date.now() - arrivedAt < 700) {
      c.innerHTML = '<div class="wait">· · ·</div>';
      const left = 720 - (Date.now() - arrivedAt);
      setTimeout(() => { if (game) render(); }, left > 0 ? left : 20);
      return;
    }
    if (game.phase === 'waiting') {
      c.innerHTML = '<div class="wait">الغرفة جاهزة · حد الخسارة <span dir="ltr">' + neg(game.debtLimit != null ? game.debtLimit : 1000) + '</span> جنيه</div>' +
        '<div class="wait">ابعت الكود <b>' + me.code + '</b> لصاحبك يفتح اللينك</div>' +
        '<button class="btn wide" id="copyBtn">انسخ اللينك</button>';
      $('copyBtn').onclick = () => $('shareBtn').click();
      return;
    }
    if (game.phase === 'over') {
      const w = game.winner != null ? game.players[game.winner].name : '';
      const wg = (game.players.find((x) => x.name === w) || {}).g === 'f' ? ' كسبت' : ' كسب';
      c.innerHTML = '<div class="wait">🏆 ' + esc(w) + wg + ' اللعبة!</div>' + statsHtml() +
        (me.role === 'host' ? '<button class="btn primary wide" id="againBtn">لعبة جديدة</button>' : '');
      if (me.role === 'host') $('againBtn').onclick = () => { resetGame(); };
      return;
    }
    const myTurn = (me.role === 'host' && game.turn === 0) || (me.role === 'guest' && game.turn === 1);
    if (!myTurn) {
      const wpl = game.players[game.turn];
      c.innerHTML = '<div class="wait">مستنيين ' + esc(wpl.name) + (wpl.g === 'f' ? ' تلعب...' : ' يلعب...') + '</div>';
      return;
    }
    const p = game.players[me.pid];
    const btns = [];
    if (game.phase === 'jail') {
      btns.push('<button class="btn primary wide" data-a="roll">ارمي الزهر</button>');
      const f = p.g === 'f';
      if (p.cash >= Engine.JAIL_FINE) btns.push('<button class="btn" data-a="payJail">' + (f ? 'ادفعي ' : 'ادفع ') + Engine.JAIL_FINE + (f ? ' واخرجي' : ' واخرج') + '</button>');
      if (p.jailCards > 0) btns.push('<button class="btn" data-a="jailCard">' + (f ? 'استخدمي كارت الخروج' : 'استخدم كارت الخروج') + '</button>');
      btns.push('<button class="btn" id="manageBtn">ملخّص أصولي</button>');
    } else if (game.phase === 'roll') {
      btns.push('<button class="btn primary wide" data-a="roll">ارمي الزهر</button>');
      btns.push('<button class="btn" id="manageBtn">ملخّص أصولي</button>');
    } else if (game.phase === 'buy') {
      const sq = SQUARES[p.pos];
      btns.push('<button class="btn primary" data-a="buy"' + (p.cash < sq.price ? ' disabled' : '') + '>اشتري ' + esc(sq.name) + ' بـ ' + fmt(sq.price) + '</button>');
      btns.push('<button class="btn" data-a="decline">' + (p.g === 'f' ? 'سيبيه' : 'سيبه') + '</button>');
    } else if (game.phase === 'settle') {
      btns.push('<div class="wait" style="color:#ffb4a2">عليك ' + fmt(Math.abs(p.cash)) + ' جنيه · بيع أو ارهن</div>');
      btns.push('<button class="btn" id="manageBtn2">ملخّص أصولي</button>');
      if (p.cash >= 0) btns.push('<button class="btn primary" data-a="settle">سدد</button>');
      else btns.push('<button class="btn" data-a="bankrupt">' + (p.g === 'f' ? 'أعلني إفلاس' : 'أعلن إفلاس') + '</button>');
    } else if (game.phase === 'end') {
      btns.push('<div class="wait">الدور بيعدّي للاعب التاني...</div>');
    } else if (game.phase === 'walking') {
      btns.push('<div class="wait">' + esc(game.players[game.turn].name) + ' بيمشي...</div>');
    } else {
      btns.push('<div class="wait">استنى لحظة...</div>');
    }
    c.innerHTML = btns.join('');
    c.querySelectorAll('[data-a]').forEach(b => {
      b.onclick = () => {
        b.disabled = true;
        const a = { type: b.dataset.a };
        if (a.type === 'roll') rollTap(a);
        else act(a);
      };
    });
    const ar = $('againRoll');
    if (ar) ar.onclick = () => { ar.disabled = true; act({ type: 'end' }); setTimeout(() => { if (game && game.phase === 'roll') rollTap({ type: 'roll' }); }, 500); };
    const mb = $('manageBtn') || $('manageBtn2');
    if (mb) mb.onclick = showManage;
  }

  // ---------- my properties drawer: countries + what each one pays right now ----------
  function rentNow(i) {
    const sq = SQUARES[i], owner = ownerOf(i);
    if (!owner || !sq.rents) return null;
    const pr = owner.props[i];
    let r = Engine.levelRent(sq, pr);
    if (sq.g) {
      const inGroup = SQUARES.map((x, j) => j).filter(j => SQUARES[j].g === sq.g);
      if (inGroup.length && inGroup.every(j => owner.props[j])) r = Math.round(r * 1.5);
    }
    return r;
  }

  function holdRows(pl) {
    const keys = Object.keys(pl.props).map(Number).sort((a, b) => a - b);
    if (!keys.length) return '<div class="hempty">' + (pl.id === me.pid ? 'لسه معندكش عقارات' : (pl.g === 'f' ? 'لسه معندهاش عقارات' : 'لسه معندوش عقارات')) + '</div>';
    return keys.map((i) => {
      const sq = SQUARES[i], pr = pl.props[i];
      const col = sq.g ? GROUPS[sq.g].color : (sq.ccol || '#B08A3E');
      let right;
      if (sq.t === 'prop') {
        const r = rentNow(i);
        right = fmt(r) + ' ج';
        if (pr.houses) right = Engine.levelName(pr) + ' · ' + right;
      } else if (sq.t === 'station') right = 'محطة';
      else right = 'مرفق';
      const mort = pr.mortgaged ? ' <span class="mort">مرهون</span>' : '';
      const setMark = (sq.t === 'prop' && pl.props[i] && Engine.ownsGroup(pl, sq.g)) ? ' <span class="setmark">مجموعة كاملة ×1.5</span>' : '';
      return '<div class="hrow"><span class="dot" style="background:' + col + '"></span>' +
        '<span class="nm2">' + esc(sq.name) + mort + setMark + '</span><span class="rt">' + right + '</span></div>';
    }).join('');
  }

  function renderHoldings() {
    const list = $('holdList'), cnt = $('holdCount');
    if (!list || !game || !game.players) return;
    const mine = game.players[me.pid];
    if (!mine) return;
    const n = Object.keys(mine.props).length;
    if (cnt) cnt.textContent = n;
    const others = game.players.filter((p) => p.id !== mine.id);
    let h = holdRows(mine);
    others.forEach((o) => {
      const on = Object.keys(o.props).length;
      const ct = on === 0 ? 'مفيش عقارات' : on === 1 ? 'عقار واحد' : on === 2 ? 'عقارين' : on + ' عقارات';
      h += '<div class="hsep">' + esc(o.name) + ' · ' + ct + '</div>' + holdRows(o);
    });
    list.innerHTML = h;
  }

  function renderLog() {
    const l = $('log');
    l.innerHTML = game.log.slice().reverse().slice(0, 40).map(e => '<div>' + rich(e.text) + '</div>').join('');
  }

  function renderCard() {
    const queue = (game.cards || []).filter((c) => c.id > seenCard && (c.pid == null || c.pid === me.pid));
    if (!queue.length) { $('cardOverlay').classList.add('hidden'); return; }
    const card = queue[0];
    const face = $('cardFace');
    face.className = 'card-face ' + (card.deck === 'chance' ? 'is-chance' : 'is-court');
    $('cardDeck').textContent = card.deck === 'chance' ? 'بطاقة حظك' : 'بطاقة محاكمة';
    $('cardText').innerHTML = rich(card.text);
    $('cardEffect').innerHTML = card.effect ? rich(card.effect) : '';
    $('cardOverlay').classList.remove('hidden');
    $('cardOk').onclick = () => { seenCard = card.id; renderCard(); };
  }

  // ---------- modals ----------
  function showModal(html) { $('modalBody').innerHTML = html; $('modal').classList.remove('hidden'); }
  globalThis.__act = act; globalThis.__pub = publish; globalThis.__game = () => game;
  globalThis.__hold = () => ({ role: me.role, open: modalOpen(), guestHold, sentHold, held: game && game.held, left: game && game.turnLeft, turnStart: game && game.turnStart });
  $('modalClose').onclick = () => $('modal').classList.add('hidden');

  function showSquare(i) {
    const sq = SQUARES[i], o = ownerOf(i);
    let h = '<h3>' + esc(sq.name) + '</h3>';
    if (sq.price) h += '<div class="mrow"><span>السعر</span><span>' + fmt(sq.price) + ' ج</span></div>';
    if (sq.t === 'prop') {
      h += '<div class="mrow"><span>المجموعة</span><span>' + GROUPS[sq.g].name + '</span></div>';
      const setDone = o && sq.g && Engine.ownsGroup(o, sq.g);
      if (Engine.CARD_MODE() && sq.card) {
        const c = sq.card;
        h += '<div class="mrow"><span>إيجار المرور</span><span>' + fmt(c.pass) + ' ج</span></div>';
        Engine.LEVEL_NAMES.forEach((nm, k) => {
          const rent = c.pass + c.rent[k];
          h += '<div class="mrow"><span>' + nm + ' · شراء ' + fmt(c.build[k]) + '</span><span>' +
            fmt(setDone ? Math.round(rent * 1.5) : rent) + ' ج' + (setDone ? ' ×1.5' : '') + '</span></div>';
        });
        if (setDone) h += '<div class="mrow"><span>المجموعة كاملة</span><span>إيجار ×1.5</span></div>';
      } else {
        const labels = ['أرض فاضية', 'بيت', '2 بيوت', '3 بيوت', '4 بيوت', 'فندق'];
        sq.rents.forEach((r, k) => {
          const v = setDone ? Math.round(r * 1.5) : r;
          h += '<div class="mrow"><span>' + labels[k] + (setDone ? ' ×1.5' : '') + '</span><span>' + fmt(v) + ' ج</span></div>';
        });
        if (setDone) h += '<div class="mrow"><span>المجموعة كاملة</span><span>إيجار ×1.5</span></div>';
        h += '<div class="mrow"><span>تكلفة البناء</span><span>' + fmt(sq.house) + ' ج</span></div>';
      }
    }
    if (sq.t === 'station') h += '<div class="mrow"><span>إيجار</span><span>30 / 75 / 150 حسب عدد المحطات اللي معاك</span></div>';
    if (sq.t === 'utility') h += '<div class="mrow"><span>إيجار</span><span>4× أو 10× مجموع الزهر</span></div>';
    h += '<div class="mrow"><span>المالك</span><span>' + (o ? esc(o.name) : 'لسه فاضي') + '</span></div>';
    if (o && o.props[i].houses) h += '<div class="mrow"><span>البناء</span><span>' + Engine.levelName(o.props[i]) + '</span></div>';
    if (o && o.props[i].mortgaged) h += '<div class="mrow"><span>الحالة</span><span>مرهون</span></div>';
    if (sq.t === 'both') h += '<div class="mrow"><span>اسحب ورقة حظك وورقة محاكمة</span><span></span></div>';
    if (sq.note) h += '<div class="mrow"><span>' + esc(sq.note) + '</span><span></span></div>';
    // البناء والتطوير من هنا، على المدينة نفسها
    let acts = '';
    if (o && o.id === me.pid && sq.t === 'prop') {
      const pr = o.props[i];
      const lv = pr.houses || 0;
      const maxLv = Engine.maxLevel(sq);
      const groupOK = Engine.ownsGroup(o, sq.g);
      const mortInGroup = Engine.groupSquares(sq.g).some(j => o.props[j] && o.props[j].mortgaged);
      const canBuild = !pr.mortgaged && lv < maxLv && groupOK && !mortInGroup;
      const nextCost = Engine.buildCost(sq, pr);
      const nextName = (Engine.CARD_MODE() && sq.card) ? Engine.LEVEL_NAMES[lv] : '';
      const myTurn = game.turn === me.pid && game.phase !== 'over' && game.phase !== 'waiting' && !game.paused;
      acts += '<div class="sacts">';
      if (!myTurn) acts += '<span class="tblock2">مش دورك · استنى دورك تعدّل</span>';
      else {
        if (canBuild) acts += '<button class="tbtn gold" data-b="' + i + '">' + (nextName ? 'بني ' + nextName + ' ' : 'بني ') + fmt(nextCost) + '</button>';
        else if (!pr.mortgaged && lv < maxLv && !groupOK) acts += '<span class="tblock">لازم كل بلاد ' + (GROUPS[sq.g] ? GROUPS[sq.g].name : 'المجموعة') + '</span>';
        if (lv > 0) acts += '<button class="tbtn" data-s="' + i + '">بيع البناء</button>';
        if (pr.mortgaged) acts += '<button class="tbtn" data-u="' + i + '">فك رهن</button>';
        else if (!lv) acts += '<button class="tbtn" data-m="' + i + '">رهن ' + fmt(Math.floor(sq.price / 2)) + '</button>';
        if (!lv) acts += '<button class="tbtn sell" data-x="' + i + '">بيع للبنك ' + fmt(Math.round(sq.price * (pr.mortgaged ? 0.25 : 0.5))) + '</button>';
      }
      acts += '</div>';
    }
    if (o && o.id !== me.pid) h += '<div class="mhint">دي مش بتاعتك · بتشوف تفاصيلها بس</div>';
    showModal(h + acts);
    const redo = () => setTimeout(() => { if (game && game.phase !== 'over') showSquare(i); }, 80);
    [['b', 'build'], ['s', 'sellHouse'], ['m', 'mortgage'], ['u', 'unmortgage'], ['x', 'sellToBank']].forEach(([attr, type]) => {
      $('modalBody').querySelectorAll('[data-' + attr + ']').forEach(btn => {
        btn.onclick = () => { act({ type, i: +btn.dataset[attr] }); redo(); };
      });
    });
  }

  function showManage() {
    const mine = game.players[me.pid];
    const other = game.players.find((p) => p.id !== mine.id);
    const valueOf = (pl) => Object.keys(pl.props).reduce((a, k) => {
      const sq = SQUARES[+k], pr = pl.props[+k];
      const base = pr.mortgaged ? Math.floor(sq.price / 2) : sq.price;
      return a + base + Engine.builtValue(sq, pr);
    }, 0);
    const countOf = (pl) => Object.keys(pl.props).length;
    const boardProps = SQUARES.filter((s) => s.t === 'prop' || s.t === 'station' || s.t === 'utility').length;
    const owned = countOf(mine) + (other ? countOf(other) : 0);
    const line = (label, val, cls) => '<div class="mrow' + (cls ? ' ' + cls : '') + '"><span>' + label + '</span><span>' + val + '</span></div>';
    let h = '<h3>ملخّص أصولي</h3>';
    h += line('عقاراتك', countOf(mine) + ' من ' + boardProps);
    h += line('قيمة عقاراتك', fmt(valueOf(mine)) + ' ج');
    h += line('كاشك', fmt(mine.cash) + ' ج');
    h += line('إجمالي أصولك', fmt(mine.cash + valueOf(mine)) + ' ج', 'strong');
    h += line('متاح في اللوحة', (boardProps - owned) + ' عقار');
    if (other) {
      h += '<div class="msep">' + esc(other.name) + '</div>';
      h += line('عقاراته', countOf(other) + ' من ' + boardProps);
      h += line('قيمة عقاراته', fmt(valueOf(other)) + ' ج');
      h += line('كاشه', fmt(other.cash) + ' ج');
      h += line('إجمالي أصوله', fmt(other.cash + valueOf(other)) + ' ج', 'strong');
    }
    h += '<div class="mhint">تبني وتطوّر من الضغط على المدينة نفسها في اللوحة</div>';
    showModal(h);
  }

  function resetGame() {
    if (me.role !== 'host') return;
    const names = game.players.map(p => ({ name: p.name, g: p.g }));
    game = Engine.newState(names);
    game.turn = Math.floor(Math.random() * names.length);
    game.log.push({ n: ++game.seq, text: 'الدور على ' + game.players[game.turn].name });
    publish();
  }

  // auto-fill join if link has a code
  if (urlCode) $('lobbyMsg').textContent = 'في دعوة لغرفة ' + urlCode + ' · اكتب اسمك وادخل';
})();

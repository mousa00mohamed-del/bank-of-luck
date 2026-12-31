// Minimal MQTT 3.1.1 over WebSocket client + room transport. No dependencies.
(function (root) {
  // ترتيب المسارات: اللي اتأكد إنه شغال الأول، وبعده الاحتياطي، وآخر واحد على منفذ 443
  const BROKERS = [
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://broker.emqx.io:8084/mqtt',
    'wss://mqtt.eclipseprojects.io:443/mqtt',
  ];
  const PROTO = 2;                       // نسخة بروتوكول الغرفة: بتتبعت في الهيلو عشان نكتشف النسخ القديمة
  const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const FRESH_MS = 90000;                // الغرفة تعتبر مفتوحة لو صاحبها بعت نبضة خلال آخر 90 ثانية
  const dbg = [];
  const enc = new TextEncoder(), dec = new TextDecoder();

  function mqttLen(n) { const out = []; do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; out.push(d); } while (n > 0); return out; }
  function mqttStr(s) { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; }
  function pkt(type, flags, body) {
    const fixed = [(type << 4) | (flags || 0), ...mqttLen(body.length)];
    return new Uint8Array([...fixed, ...body]);
  }

  class Mqtt {
    constructor(url, clientId) {
      this.url = url; this.clientId = clientId; this.ws = null; this.buf = new Uint8Array(0);
      this.handlers = {}; this.subs = []; this.connected = false; this.pingTimer = null;
      this.onClose = null; this.onOpen = null;
    }
    connect(timeoutMs) {
      return new Promise((resolve, reject) => {
        let done = false;
        const t = setTimeout(() => { if (!done) { done = true; try { this.ws && this.ws.close(); } catch (e) {} reject(new Error('timeout')); } }, timeoutMs || 9000);
        let ws;
        try { ws = new WebSocket(this.url, 'mqtt'); } catch (e) { clearTimeout(t); reject(e); return; }
        ws.binaryType = 'arraybuffer';
        this.ws = ws;
        ws.onopen = () => {
          const body = [...mqttStr('MQTT'), 4, 2, 0, 30, ...mqttStr(this.clientId)];
          ws.send(pkt(1, 0, body));
        };
        ws.onmessage = (ev) => {
          this.buf = new Uint8Array([...this.buf, ...new Uint8Array(ev.data)]);
          let packets;
          try { packets = this.drain(); } catch (e) { packets = []; }
          for (const p of packets) {
            if (p.type === 2) { // CONNACK
              if (p.body[1] === 0) {
                this.connected = true;
                if (!done) { done = true; clearTimeout(t); resolve(true); }
                this.subs.forEach(s => this.subscribe(s));
                this.startPing();
                if (this.onOpen) this.onOpen();
              } else { if (!done) { done = true; clearTimeout(t); reject(new Error('connack ' + p.body[1])); } }
            } else if (p.type === 3) { this.handlePublish(p); }
          }
        };
        ws.onerror = () => { if (!done) { done = true; clearTimeout(t); reject(new Error('ws error')); } };
        ws.onclose = () => { this.connected = false; clearInterval(this.pingTimer); if (!done) { done = true; clearTimeout(t); reject(new Error('closed')); } if (this.onClose) this.onClose(); };
      });
    }
    drain() {
      const out = [];
      while (this.buf.length >= 2) {
        let mult = 1, len = 0, i = 1, d;
        do { if (i >= this.buf.length) return out; d = this.buf[i++]; len += (d & 127) * mult; mult *= 128; } while (d & 128);
        if (this.buf.length < i + len) return out;
        const type = this.buf[0] >> 4, flags = this.buf[0] & 15;
        out.push({ type, flags, body: this.buf.slice(i, i + len) });
        this.buf = this.buf.slice(i + len);
      }
      return out;
    }
    handlePublish(p) {
      let i = 0;
      const tlen = (p.body[i] << 8) | p.body[i + 1]; i += 2;
      const topic = dec.decode(p.body.slice(i, i + tlen)); i += tlen;
      const payload = dec.decode(p.body.slice(i));
      const h = this.handlers[topic];
      if (h) h(payload);
    }
    subscribe(topic) {
      if (!this.subs.includes(topic)) this.subs.push(topic);
      if (!this.connected) return;
      const body = [0, 1, ...mqttStr(topic), 0];
      this.ws.send(pkt(8, 2, body));
    }
    on(topic, fn) { this.handlers[topic] = fn; this.subscribe(topic); }
    publish(topic, obj, retain) {
      if (!this.connected) return false;
      const body = [...mqttStr(topic), ...enc.encode(JSON.stringify(obj))];
      this.ws.send(pkt(3, retain ? 1 : 0, body));
      return true;
    }
    startPing() {
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => { if (this.connected) { try { this.ws.send(pkt(12, 0, [])); } catch (e) {} } }, 25000);
    }
    close() { clearInterval(this.pingTimer); this.connected = false; try { this.ws.close(); } catch (e) {} }
  }

  // توحيد الكود: حروف كبيرة، من غير مسافات ولا رموز، وبس حروف الأبجدية اللي بنولّد بيها
  function normCode(v) {
    return String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '')
      .split('').filter(c => CODE_ABC.indexOf(c) >= 0).join('').slice(0, 5);
  }

  // Room transport: host is authoritative, guest sends actions.
  function topics(code) { return { h: 'belk/' + code + '/h', s: 'belk/' + code + '/s', m: 'belk/' + code + '/m' }; }

  async function hostRoom(code, name, onGuest, onLost) {
    code = normCode(code) || code;
    const T = topics(code);
    const conns = [];
    const attach = (m, bi) => {
      const hello = (retain) => m.publish(T.h, { n: name, t: Date.now(), b: bi, p: PROTO }, !!retain);
      hello(true);
      // نبضة كل 15 ثانية على كل بروكر متصل: الغرفة تفضل معلنة طول ما الصفحة مفتوحة
      const beat = setInterval(() => { if (m.connected) hello(true); }, 15000);
      m.on(T.m, (payload) => {
        let msg; try { msg = JSON.parse(payload); } catch (e) { return; }
        if (msg.k === 'knock') hello(false);
        onGuest(msg);
      });
      m.onClose = () => { clearInterval(beat); if (onLost) onLost(); };
      conns.push({ mqtt: m, bi });
    };
    // بنوصل بكل البروكرات مع بعض، وأول ما واحد ينجح الغرفة تفتح، والباقي ينضم في الخلفية
    await new Promise((resolve) => {
      let pending = BROKERS.length, opened = false;
      const done = () => { if (!opened) { opened = true; resolve(); } };
      BROKERS.forEach((url, bi) => {
        const m = new Mqtt(url, 'host' + code + Math.random().toString(36).slice(2, 7));
        m.connect(9000).then(() => { attach(m, bi); done(); })
          .catch((e) => { dbg.push('host ' + url + ': ' + e.message); })
          .then(() => { if (--pending === 0) done(); });
      });
      setTimeout(done, 9500);
    });
    if (!conns.length) throw new Error('no-broker');
    return {
      T: T, code: code, conns: conns, broker: 'multi:' + conns.map((c) => c.bi).join(','),
      connected: () => conns.some((c) => c.mqtt.connected),
      send: (obj, retain) => { conns.forEach((c) => { try { c.mqtt.publish(T.s, obj, !!retain); } catch (e) {} }); },
    };
  }

  async function joinRoom(code, name, onMsg) {
    code = normCode(code);
    if (!code) return { ok: false, reason: 'notfound' };
    const T = topics(code);
    const conns = [];
    const started = Date.now();
    const found = await new Promise((resolve) => {
      let done = false, live = 0, best = null;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      BROKERS.forEach((url, bi) => {
        const m = new Mqtt(url, 'guest' + code + Math.random().toString(36).slice(2, 7));
        conns.push(m);
        m.connect().then(() => {
          live++;
          m.on(T.h, (payload) => {
            let msg; try { msg = JSON.parse(payload); } catch (e) { return; }
            if (msg.p != null && msg.p !== PROTO) { if (!best) best = { ok: false, reason: 'version' }; return; }
            if (Date.now() - (msg.t || 0) > FRESH_MS) { if (!best) best = { ok: false, reason: 'stale' }; return; }
            finish({ ok: true, mqtt: m, T, broker: bi, host: msg.n, code });
          });
          const knock = () => m.publish(T.m, { k: 'knock', name: name });
          knock(); setTimeout(knock, 700); setTimeout(knock, 1800);
        }).catch((e) => { dbg.push('join ' + url + ': ' + e.message); });
      });
      let firstLive = 0;
      const tick = setInterval(() => {
        if (live > 0 && !firstLive) firstLive = Date.now();
      }, 100);
      // لو مفيش أي بروكر اتصل: النت ضعيف. لو فيه واحد اتصل: نستنى 4.5 ثانية على إعلان الغرفة
      const deadline = setInterval(() => {
        const now = Date.now();
        if (!firstLive && now - started > 11000) { clearInterval(tick); clearInterval(deadline); finish({ ok: false, reason: 'offline' }); }
        else if (firstLive && now - firstLive > 4500) { clearInterval(tick); clearInterval(deadline); finish(best || { ok: false, reason: 'notfound' }); }
        else if (now - started > 16000) { clearInterval(tick); clearInterval(deadline); finish(live === 0 ? { ok: false, reason: 'offline' } : (best || { ok: false, reason: 'notfound' })); }
      }, 200);
    });
    conns.forEach((m) => { if (!found.ok || m !== found.mqtt) { try { m.close(); } catch (e) {} } });
    if (!found.ok) return found;
    found.mqtt.on(T.s, onMsg);
    found.mqtt.onClose = () => onMsg({ k: 'lost' });
    return found;
  }

  const api = { hostRoom, joinRoom, topics, BROKERS, dbg, Mqtt, normCode, PROTO };
  if (typeof module !== 'undefined') module.exports = api; else root.Net = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

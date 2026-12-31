// Bank of Luck engine: pure state machine. No DOM, no network.
(function (root) {
  const B = (typeof module !== 'undefined') ? require('./board.js') : root.Board;
  const { SQUARES, CHANCE, MONEY, STATION_RENT, UTILITY_MULT, GROUPS } = B;
  const START_CASH = 2000, GO_SALARY = 200, JAIL_FINE = 50;

  const clone = (o) => JSON.parse(JSON.stringify(o));
  // Arabic agreement: pick the feminine wording when the player is a woman
  const gx = (p, m, f) => (p && p.g === 'f' ? f : m);
  const cardText = (c, p) => (p && p.g === 'f' && c.f) ? c.f : c.text;
  const shuffle = (a, rnd) => { const x = a.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };

  function groupSquares(g) { return SQUARES.map((s, i) => ({ s, i })).filter(o => o.s.g === g).map(o => o.i); }
  function ownsGroup(p, g) { return groupSquares(g).every(i => p.props[i]); }
  function countType(p, t) { return Object.keys(p.props).map(Number).filter(i => SQUARES[i].t === t).length; }
  // ---------- أرقام الكروت: جراج / استراحة / سوق بسعر شراء وإيجار لكل مستوى ----------
  const LEVEL_NAMES = ['جراج', 'استراحة', 'سوق'];
  const CARD_MODE = () => !!(B.CARDS_READY && B.CARDS);
  function maxLevel(sq) { return (CARD_MODE() && sq.card) ? 3 : 5; }
  function buildCost(sq, pr) {
    const lv = pr.houses || 0;
    if (CARD_MODE() && sq.card) return lv < 3 ? sq.card.build[lv] : 0;
    return sq.house || 0;
  }
  function levelRent(sq, pr) {
    const lv = pr.houses || 0;
    if (CARD_MODE() && sq.card) return sq.card.pass + (lv ? (sq.card.rent[lv - 1] || 0) : 0);
    return (sq.rents || [0])[lv] || 0;
  }
  function builtValue(sq, pr) {
    const lv = pr.houses || 0;
    if (CARD_MODE() && sq.card) return sq.card.build.slice(0, lv).reduce((a, b) => a + b, 0);
    return lv * (sq.house || 0);
  }
  function levelName(pr) {
    const lv = pr.houses || 0;
    if (CARD_MODE()) return lv ? LEVEL_NAMES[lv - 1] : 'أرض فاضية';
    return lv === 5 ? 'فندق' : (lv ? lv + ' بيت' : 'أرض فاضية');
  }
  function netWorth(p) {
    let w = p.cash;
    for (const k of Object.keys(p.props)) {
      const i = +k, sq = SQUARES[i], pr = p.props[i];
      w += pr.mortgaged ? Math.floor(sq.price / 2) : sq.price;
      w += builtValue(sq, pr);
    }
    return w;
  }

  function newState(playerNames, seed) {
    let s = seed || Date.now();
    const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
    const st = {
      v: 1,
      players: playerNames.map((ent, i) => ({
        id: i,
        name: typeof ent === 'string' ? ent : ent.name,
        g: (typeof ent === 'string' ? 'm' : (ent.g || 'm')),
        cash: START_CASH, pos: 0, inJail: false, jailTurns: 0, jailCards: 0,
        bankrupt: false, props: {}, doubles: 0,
      })),
      turn: 0, phase: 'roll', dice: null, doubles: 0, walk: null, offer: null,
      log: [], pending: null, chanceDeck: shuffle(CHANCE.map((_, i) => i), rnd), moneyDeck: shuffle(MONEY.map((_, i) => i), rnd),
      chanceAt: 0, moneyAt: 0, winner: null, rolled: 0, lastCard: null, cards: [], seq: 0,
      reacts: [],
      debtLimit: DEBT_LIMIT,
      stats: { buys: [0, 0], bigRent: { amount: 0, from: null, to: null, sq: '' }, laps: 0, out: [] },
    };
    pushLog(st, 'اللعبة بدأت · كل لاعب معاه ' + START_CASH + ' جنيه');
    return st;
  }

  function ST(st) {
    if (!st.stats) st.stats = { buys: [0, 0], bigRent: { amount: 0, from: null, to: null, sq: '' }, laps: 0, out: [] };
    if (!st.stats.buys) st.stats.buys = [0, 0];
    if (!st.stats.bigRent) st.stats.bigRent = { amount: 0, from: null, to: null, sq: '' };
    if (!st.stats.out) st.stats.out = [];
    return st.stats;
  }
  function pushLog(st, text) { st.log.push({ n: ++st.seq, text }); if (st.log.length > 120) st.log.shift(); }
  const cur = (st) => st.players[st.turn];
  const alive = (st) => st.players.filter(p => !p.bankrupt);

  function rollDice(st) {
    st.dice = 1 + Math.floor(Math.random() * 6);
    return st.dice;
  }

  // ---- walking: the token steps one square at a time ----
  function startWalk(st, p, steps) {
    st.walk = { player: p.id, left: steps };
    st.phase = 'walking';
  }
  function stepWalk(st) {
    const w = st.walk;
    if (!w || st.phase !== 'walking') return { error: 'مفيش مشي' };
    const p = st.players[w.player];
    p.pos = (p.pos + 1) % SQUARES.length;
    w.left--;
    // pass-through salary: only when the walk goes past البداية, not when it stops on it
    if (p.pos === 0 && w.left > 0) gain(st, p, GO_SALARY, 'مرور من البداية');
    if (w.left <= 0) { st.walk = null; land(st, p); }
    return {};
  }

  // ---- money ----
  const DEBT_LIMIT = 1000;   // الافتراضي: مديونية أكتر من كده = إفلاس وطرد من اللعبة
  const debtLimitOf = (st) => (st && st.debtLimit != null ? st.debtLimit : DEBT_LIMIT);

  function pay(st, from, to, amount, reason) {
    if (amount <= 0) return;
    from.cash -= amount;
    if (to) to.cash += amount;
    pushLog(st, `${from.name} ${gx(from, 'دفع', 'دفعت')} ${amount}${to ? ' لـ ' + to.name : ' للبنك'}${reason ? ' · ' + reason : ''}`);
    if (from.cash < 0) {
      if (-from.cash > debtLimitOf(st)) { forceBankrupt(st, from); return; }
      st.pending = { kind: 'debt', player: from.id, amount: -from.cash };
    }
  }

  function forceBankrupt(st, p) {
    if (p.bankrupt) return;
    p.bankrupt = true;
    ST(st).out.push({ id: p.id, why: 'bankrupt' });
    Object.keys(p.props).forEach(i => { delete p.props[i]; });
    p.cash = 0;
    st.pending = null;
    st.walk = null;
    pushLog(st, `${p.name} ${gx(p, 'أفلس وخرج', 'أفلست وخرجت')} من اللعبة · ${gx(p, 'مديونيته', 'مديونيتها')} عدّت \u2066−${debtLimitOf(st)}\u2069 جنيه`);
    checkWinner(st);
    if (st.phase !== 'over') advanceTurn(st);
  }

  // بعد أي دفع: مايقلبش شاشة الفوز لمرحلة تانية
  function afterPay(st, fallback) {
    if (st.phase === 'over') return;
    st.phase = st.pending ? 'settle' : (fallback || 'end');
  }
  function gain(st, p, amount, reason) {
    p.cash += amount;
    pushLog(st, `${p.name} ${gx(p, 'استلم', 'استلمت')} ${amount}${reason ? ' · ' + reason : ''}`);
  }

  // ---- movement ----
  function moveTo(st, p, target, collectGo) {
    if (target === p.pos) { land(st, p); return; }
    const passed = target < p.pos && target !== 0;
    p.pos = target;
    if (collectGo && passed) { ST(st).laps = (ST(st).laps || 0) + 1; gain(st, p, GO_SALARY, 'مرور من البداية'); }
    land(st, p);
  }

  function land(st, p) {
    const i = p.pos, sq = SQUARES[i];
    if (sq.t === 'go') { gain(st, p, GO_SALARY, 'وقفت على البداية'); st.phase = 'end'; return; }
    if (sq.t === 'jail') { pushLog(st, `${p.name} ${gx(p, 'بيزور', 'بتزور')} السجن`); st.phase = 'end'; return; }
    if (sq.t === 'free') { pushLog(st, `${p.name} ${gx(p, 'ارتاح', 'ارتاحت')} في الجراج`); st.phase = 'end'; return; }
    if (sq.t === 'gojail') { goToJail(st, p); return; }
    if (sq.t === 'tax') { pay(st, p, null, sq.amount, sq.name); afterPay(st); return; }
    if (sq.t === 'chance' || sq.t === 'money') { drawCard(st, p, sq.t); return; }
    if (sq.t === 'both') { drawCard(st, p, 'chance'); drawCard(st, p, 'money'); return; }

    const owner = st.players.find(q => q.props[i]);
    if (!owner) { st.phase = 'buy'; return; }
    if (owner.id === p.id) { pushLog(st, `${p.name} ${gx(p, 'واقف', 'واقفة')} على ${gx(p, 'عقاره', 'عقارها')}`); st.phase = 'end'; return; }
    const pr = owner.props[i];
    if (pr.mortgaged) { pushLog(st, `${sq.name} مرهون · مفيش إيجار`); st.phase = 'end'; return; }
    let rent = 0;
    if (sq.t === 'prop') {
      rent = levelRent(sq, pr);
      if (ownsGroup(owner, sq.g)) { rent = Math.round(rent * 1.5); pushLog(st, 'المجموعة كاملة · الإيجار ×1.5'); }
    } else if (sq.t === 'station') {
      rent = STATION_RENT[countType(owner, 'station')];
    } else if (sq.t === 'utility') {
      const total = (st.dice || 7);
      rent = UTILITY_MULT[countType(owner, 'utility')] * total;
    }
    if (rent > (ST(st).bigRent.amount || 0)) ST(st).bigRent = { amount: rent, from: p.id, to: owner.id, sq: sq.name };
    pay(st, p, owner, rent, 'إيجار ' + sq.name);
    afterPay(st);
  }

  function goToJail(st, p) {
    p.pos = 10; p.inJail = true; p.jailTurns = 0; p.doubles = 0;
    pushLog(st, `${p.name} ${gx(p, 'راح', 'راحت')} السجن`);
    st.phase = 'end';
  }

  function drawCard(st, p, type) {
    const deck = type === 'chance' ? CHANCE : MONEY;
    const key = type === 'chance' ? 'chanceDeck' : 'moneyDeck';
    if (st[key].length === 0) st[key] = shuffle(deck.map((_, i) => i), Math.random);
    const idx = st[key].pop();
    const card = deck[idx];
    const face = { id: ++st.seq, pid: p.id, deck: type, text: cardText(card, p), effect: '' };
    st.cards.push(face);
    if (st.cards.length > 12) st.cards.shift();
    st.lastCard = { type, text: card.text, n: st.seq };
    pushLog(st, `${p.name} ${gx(p, 'سحب', 'سحبت')} ورقة ${type === 'chance' ? 'حظك' : 'محاكمة'}`);
    const act = card.act;
    if (act.kind === 'pay') { pay(st, p, null, act.amount, 'بطاقة'); face.effect = 'دفعت ' + act.amount; afterPay(st); }
    else if (act.kind === 'gain') { gain(st, p, act.amount, 'بطاقة'); face.effect = 'استلمت ' + act.amount; st.phase = 'end'; }
    else if (act.kind === 'collectEach') {
      alive(st).forEach(q => { if (q.id !== p.id) pay(st, q, p, act.amount, 'بطاقة'); });
      face.effect = 'كل لاعب دفعلك ' + act.amount;
      afterPay(st);
    } else if (act.kind === 'payEach') {
      alive(st).forEach(q => { if (q.id !== p.id) pay(st, p, q, act.amount, 'بطاقة'); });
      face.effect = 'دفعت لكل لاعب ' + act.amount;
      afterPay(st);
    } else if (act.kind === 'jail') { goToJail(st, p); face.effect = 'ذهبت للسجن'; }
    else if (act.kind === 'jailFree') { p.jailCards++; face.effect = 'معاك ورقة خروج من السجن'; st.phase = 'end'; }
    else if (act.kind === 'repairs') {
      let houses = 0, hotels = 0;
      Object.keys(p.props).forEach((k) => {
        const pr = p.props[k];
        if (!pr.houses) return;
        if (pr.houses === 5) hotels++; else houses += pr.houses;
      });
      const total = houses * act.house + hotels * act.hotel;
      if (total > 0) pay(st, p, null, total, 'صيانة');
      const hw = houses === 1 ? 'بيت واحد' : houses === 2 ? 'بيتين' : houses + ' بيوت';
      const htw = hotels === 1 ? 'فندق واحد' : hotels === 2 ? 'فندقين' : hotels + ' فنادق';
      const parts = [];
      if (houses) parts.push(hw + ' بـ' + act.house);
      if (hotels) parts.push(htw + ' بـ' + act.hotel);
      face.effect = total > 0 ? 'دفعت ' + total + ' صيانة · ' + parts.join(' و') : 'مفيش عقارات تتصان';
      afterPay(st);
    }
    else if (act.kind === 'move') { moveTo(st, p, act.to, act.collect); face.effect = 'رجعت للانطلاق'; }
    else { face.effect = 'مفيش حاجة'; st.phase = 'end'; }
  }

  // ---- actions ----
  function rollAction(st) {
    const p = cur(st);
    if (st.phase !== 'roll' && st.phase !== 'jail') return { error: 'مش وقت الرمي' };
    if (p.inJail) return jailRoll(st, p);
    const d = rollDice(st);
    pushLog(st, `${p.name} ${gx(p, 'رمى', 'رمت')} ${d}`);
    p.doubles = 0;
    startWalk(st, p, d);
    return {};
  }

  function jailRoll(st, p) {
    const d = rollDice(st);
    pushLog(st, `${p.name} ${gx(p, 'بيحاول يخرج', 'بتحاول تخرج')} من السجن: ${d}`);
    if (d === 6) {
      p.inJail = false; p.jailTurns = 0;
      pushLog(st, gx(p, 'خرج من السجن', 'خرجت من السجن'));
      p.doubles = 0;
      startWalk(st, p, d);
      return {};
    }
    p.jailTurns++;
    if (p.jailTurns >= 3) {
      pushLog(st, gx(p, 'تلات محاولات · لازم تدفع الغرامة', 'تلات محاولات · لازم تدفعي الغرامة'));
      pay(st, p, null, JAIL_FINE, 'غرامة السجن');
      p.inJail = false; p.jailTurns = 0;
      if (st.pending) { st.phase = 'settle'; return {}; }
      startWalk(st, p, d);
      return {};
    }
    st.phase = 'end';
    return {};
  }

  function payJail(st) {
    const p = cur(st);
    if (!p.inJail) return { error: 'مش في السجن' };
    if (p.cash < JAIL_FINE) return { error: 'فلوسك مش كفاية' };
    pay(st, p, null, JAIL_FINE, 'كافي خروج من السجن');
    p.inJail = false; p.jailTurns = 0;
    afterPay(st, 'roll');
    return {};
  }
  function useJailCard(st) {
    const p = cur(st);
    if (!p.inJail || p.jailCards < 1) return { error: 'مفيش كارت' };
    p.jailCards--; p.inJail = false; p.jailTurns = 0;
    pushLog(st, `${p.name} ${gx(p, 'استخدم', 'استخدمت')} كارت الخروج`);
    st.phase = 'roll';
    return {};
  }

  function buy(st) {
    const p = cur(st), i = p.pos, sq = SQUARES[i];
    if (st.phase !== 'buy') return { error: 'مش وقت الشراء' };
    if (p.cash < sq.price) return { error: 'فلوسك مش كفاية' };
    p.cash -= sq.price;
    p.props[i] = { houses: 0, mortgaged: false };
    ST(st).buys[p.id] = (ST(st).buys[p.id] || 0) + 1;
    pushLog(st, `${p.name} ${gx(p, 'اشترى', 'اشترت')} ${sq.name} بـ ${sq.price}`);
    st.phase = 'end';
    return {};
  }
  function decline(st) {
    if (st.phase !== 'buy') return { error: 'مفيش عرض' };
    pushLog(st, `${cur(st).name} ${gx(cur(st), 'ساب', 'سابت')} ${SQUARES[cur(st).pos].name}`);
    st.phase = 'end';
    return {};
  }

  function build(st, i) {
    const p = cur(st), sq = SQUARES[i], pr = p.props[i];
    if (!pr) return { error: 'العقار مش بتاعك' };
    if (sq.t !== 'prop') return { error: 'مينفعش تبني هنا' };
    if (CARD_MODE() && sq.card) {
      if (pr.mortgaged) return { error: 'العقار مرهون' };
      if (!ownsGroup(p, sq.g)) return { error: 'لازم تملك كل بلاد ' + ((GROUPS[sq.g] && GROUPS[sq.g].name) || 'المجموعة') + ' الأول' };
      if (groupSquares(sq.g).some(j => p.props[j] && p.props[j].mortgaged)) return { error: 'في بلد مرهون في المجموعة' };
      const lv = pr.houses || 0;
      if (lv >= 3) return { error: 'خلاص بنيت سوق' };
      const cost = sq.card.build[lv];
      if (p.cash < cost) return { error: 'فلوسك مش كفاية' };
      p.cash -= cost;
      pr.houses = lv + 1;
      pushLog(st, `${p.name} ${gx(p, 'بنى', 'بنت')} ${LEVEL_NAMES[lv]} في ${sq.name} بـ ${cost} · الإيجار بقى ${levelRent(sq, pr)}`);
      return {};
    }
    if (!ownsGroup(p, sq.g)) return { error: 'لازم المجموعة كاملة' };
    if (groupSquares(sq.g).some(j => p.props[j].mortgaged)) return { error: 'في عقار مرهون في المجموعة' };
    if ((pr.houses || 0) >= 5) return { error: 'خلاص فندق' };
    if (p.cash < sq.house) return { error: 'فلوسك مش كفاية' };
    const min = Math.min(...groupSquares(sq.g).map(j => p.props[j].houses || 0));
    if ((pr.houses || 0) > min) return { error: 'لازم تبني بالتساوي' };
    p.cash -= sq.house;
    pr.houses = (pr.houses || 0) + 1;
    pushLog(st, `${p.name} ${gx(p, 'بنى', 'بنت')} ${pr.houses === 5 ? 'فندق' : pr.houses + ' بيت'} في ${sq.name}`);
    return {};
  }
  function sellHouse(st, i) {
    const p = cur(st), sq = SQUARES[i], pr = p.props[i];
    if (!pr || !pr.houses) return { error: 'مفيش بناء' };
    if (CARD_MODE() && sq.card) {
      const lv = pr.houses;
      const back = Math.floor(sq.card.build[lv - 1] / 2);
      pr.houses = lv - 1;
      p.cash += back;
      pushLog(st, `${p.name} ${gx(p, 'باع', 'باعت')} ${LEVEL_NAMES[lv - 1]} في ${sq.name} بـ ${back}`);
      return {};
    }
    const max = Math.max(...groupSquares(sq.g).map(j => p.props[j].houses || 0));
    if (pr.houses < max) return { error: 'لازم تبيع بالتساوي' };
    pr.houses--;
    p.cash += Math.floor(sq.house / 2);
    pushLog(st, `${p.name} ${gx(p, 'باع', 'باعت')} بناء في ${sq.name} بـ ${Math.floor(sq.house / 2)}`);
    return {};
  }
  function sellToBank(st, i) {
    const p = cur(st), sq = SQUARES[i], pr = p.props[i];
    if (!pr) return { error: 'مش عقارك' };
    if (pr.houses) return { error: 'بيع البناء الأول' };
    const back = Math.round(sq.price * (pr.mortgaged ? 0.25 : 0.5));
    delete p.props[i];
    p.cash += back;
    pushLog(st, `${p.name} ${gx(p, 'باع', 'باعت')} ${sq.name} للبنك بـ ${back} جنيه`);
    return {};
  }
  function mortgage(st, i) {
    const p = cur(st), sq = SQUARES[i], pr = p.props[i];
    if (!pr) return { error: 'مش بتاعك' };
    if (pr.mortgaged) return { error: 'مرهون أصلاً' };
    if (sq.t === 'prop' && pr.houses) return { error: 'بيع البناء الأول' };
    pr.mortgaged = true;
    p.cash += Math.floor(sq.price / 2);
    pushLog(st, `${p.name} ${gx(p, 'رهن', 'رهنت')} ${sq.name} ${gx(p, 'وخد', 'وخدت')} ${Math.floor(sq.price / 2)}`);
    return {};
  }
  function unmortgage(st, i) {
    const p = cur(st), sq = SQUARES[i], pr = p.props[i];
    if (!pr || !pr.mortgaged) return { error: 'مش مرهون' };
    const cost = Math.ceil(sq.price * 0.55 / 5) * 5;
    if (p.cash < cost) return { error: 'فلوسك مش كفاية' };
    p.cash -= cost; pr.mortgaged = false;
    pushLog(st, `${p.name} ${gx(p, 'فك رهن', 'فكّت رهن')} ${sq.name} بـ ${cost}`);
    return {};
  }

  function endTurn(st) {
    const p = cur(st);
    if (st.phase === 'buy') return { error: 'قرر في العقار الأول' };
    if (st.phase === 'settle') return { error: 'لازم تسدد اللي عليك' };
    if (p.doubles > 0 && !p.inJail) {
      st.phase = 'roll';
      st.lastCard = null;
      pushLog(st, gx(p, 'دبل · ترمي تاني', 'دبل · ترمي تاني'));
      return {};
    }
    p.doubles = 0;
    advanceTurn(st);
    return {};
  }

  function advanceTurn(st) {
    const n = st.players.length;
    for (let k = 1; k <= n; k++) {
      const idx = (st.turn + k) % n;
      if (!st.players[idx].bankrupt) {
        st.turn = idx;
        st.phase = st.players[idx].inJail ? 'jail' : 'roll';
        st.dice = null; st.lastCard = null; st.pending = null; st.walk = null;
        pushLog(st, `دور ${st.players[idx].name}`);
        checkWinner(st);
        return;
      }
    }
    checkWinner(st);
  }

  function checkWinner(st) {
    const a = alive(st);
    if (a.length <= 1 && st.players.length > 1) {
      st.winner = a[0] ? a[0].id : null;
      st.phase = 'over';
      pushLog(st, `${a[0] ? a[0].name : 'حد'} ${a[0] ? gx(a[0], 'كسب', 'كسبت') : 'كسب'} اللعبة!`);
    }
  }

  function bankrupt(st) {
    const p = cur(st);
    if (p.cash >= 0) return { error: 'معاك فلوس' };
    p.bankrupt = true;
    ST(st).out.push({ id: p.id, why: 'surrender' });
    Object.keys(p.props).forEach(i => { p.props[i] = undefined; delete p.props[i]; });
    p.cash = 0;
    pushLog(st, `${p.name} ${gx(p, 'أفلس وخرج', 'أفلست وخرجت')} من اللعبة`);
    st.pending = null;
    checkWinner(st);
    if (st.phase !== 'over') advanceTurn(st);
    return {};
  }

  // clear a debt by paying it once the player has enough cash
  function settle(st) {
    if (!st.pending) return { error: 'مفيش مديونية' };
    const p = st.players[st.pending.player];
    if (p.cash < 0) return { error: 'لسه مش كفاية · بيع أو ارهن' };
    pushLog(st, `${p.name} ${gx(p, 'سدد', 'سددت')} المديونية`);
    st.pending = null;
    st.phase = p.id === st.turn ? 'end' : st.phase;
    return {};
  }

  // ---- trading between the two players (never with the bank) ----
  const cleanSet = (a) => (a || []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < SQUARES.length);
  const money = (v) => { const n = Math.floor(Number(v) || 0); return n > 0 ? n : 0; };

  function makeOffer(st, pid, o) {
    if (!o || st.phase === 'over') return { error: 'مش وقت تبادل' };
    const from = st.players[pid];
    const to = st.players.find((p) => p.id !== pid);
    if (!from || !to || from.bankrupt || to.bankrupt) return { error: 'مش متاح' };
    const give = { cash: money(o.give && o.give.cash), props: cleanSet(o.give && o.give.props) };
    const want = { cash: money(o.want && o.want.cash), props: cleanSet(o.want && o.want.props) };
    if (!give.props.length && !give.cash && !want.props.length && !want.cash) return { error: 'العرض فاضي' };
    if (give.cash > from.cash) return { error: 'فلوسك مش كفاية' };
    if (want.cash > to.cash) return { error: 'معهوش الفلوس دي' };
    if (!give.props.every((i) => from.props[i])) return { error: 'فيه عقار مش بتاعك' };
    if (!want.props.every((i) => to.props[i])) return { error: 'فيه عقار مش بتاعه' };
    st.offer = { id: ((st.offer && st.offer.id) || 0) + 1, from: pid, to: to.id, give, want };
    pushLog(st, `${from.name} ${gx(from, 'اقترح', 'اقترحت')} تبادل على ${to.name}`);
    return {};
  }

  function offerReply(st, pid, what) {
    const o = st.offer;
    if (!o || o.to !== pid) return { error: 'مفيش عرض' };
    const to = st.players[pid], from = st.players[o.from];
    if (what === 'decline') { pushLog(st, `${to.name} ${gx(to, 'رفض', 'رفضت')} عرض التبادل`); st.offer = null; return {}; }
    if (what !== 'accept') return { error: 'رد مش معروف' };
    if (o.give.cash > from.cash || o.want.cash > to.cash) { st.offer = null; return { error: 'الفلوس اتغيرت · العرض اتلغى' }; }
    if (!o.give.props.every((i) => from.props[i]) || !o.want.props.every((i) => to.props[i])) { st.offer = null; return { error: 'العقارات اتغيرت · العرض اتلغى' }; }
    const list = (c, ps) => { const n = ps.map((i) => SQUARES[i].name); if (c) n.push(c + ' جنيه'); return n.join(' و ') || 'ولا حاجة'; };
    if (o.give.cash) { from.cash -= o.give.cash; to.cash += o.give.cash; }
    if (o.want.cash) { to.cash -= o.want.cash; from.cash += o.want.cash; }
    o.give.props.forEach((i) => { to.props[i] = from.props[i]; delete from.props[i]; });
    o.want.props.forEach((i) => { from.props[i] = to.props[i]; delete to.props[i]; });
    pushLog(st, `تبادل: ${from.name} ${gx(from, 'سلّم', 'سلّمت')} ${list(o.give.cash, o.give.props)} · ${to.name} ${gx(to, 'سلّم', 'سلّمت')} ${list(o.want.cash, o.want.props)}`);
    st.offer = null;
    checkWinner(st);
    return {};
  }

  function cancelOffer(st, pid) {
    const o = st.offer;
    if (!o || o.from !== pid) return { error: 'مفيش عرض' };
    st.offer = null;
    return {};
  }

  function apply(st, action) {
    const a = action || {};
    let r = {};
    switch (a.type) {
      case 'roll': r = rollAction(st); break;
      case 'step': r = stepWalk(st); break;
      case 'buy': r = buy(st); break;
      case 'decline': r = decline(st); break;
      case 'end': r = endTurn(st); break;
      case 'build': r = build(st, a.i); break;
      case 'sellHouse': r = sellHouse(st, a.i); break;
      case 'mortgage': r = mortgage(st, a.i); break;
      case 'sellToBank': r = sellToBank(st, a.i); break;
      case 'unmortgage': r = unmortgage(st, a.i); break;
      case 'payJail': r = payJail(st); break;
      case 'jailCard': r = useJailCard(st); break;
      case 'settle': r = settle(st); break;
      case 'bankrupt': r = bankrupt(st); break;
      case 'offer': r = makeOffer(st, a.pid != null ? a.pid : cur(st).id, a.offer); break;
      case 'offerReply': r = offerReply(st, a.pid != null ? a.pid : cur(st).id, a.do); break;
      case 'offerCancel': r = cancelOffer(st, a.pid != null ? a.pid : cur(st).id); break;
      default: r = { error: 'أمر مش معروف' };
    }
    return r;
  }

  const api = { newState, apply, netWorth, ownsGroup, groupSquares, countType, START_CASH, GO_SALARY, JAIL_FINE, DEBT_LIMIT, debtLimitOf,
    levelRent, buildCost, builtValue, levelName, maxLevel, CARD_MODE, LEVEL_NAMES };
  if (typeof module !== 'undefined') module.exports = api; else root.Engine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

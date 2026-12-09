/*
 * engine.js — 아인슈타인 퍼즐 엔진
 *
 * - 테마(속성/항목) 정의와 한국어 단서 문장 생성
 * - 정답 개수를 세는 솔버(유일해 검증)
 * - 제약 전파(constraint propagation) — 힌트와 "AI 풀이"에 사용
 * - 시드 기반 퍼즐 생성기 (같은 문제 번호 = 같은 퍼즐)
 *
 * 브라우저에서는 window.EinsteinEngine, Node에서는 module.exports 로 사용합니다.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EinsteinEngine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const N = 5;
  const FULL = (1 << N) - 1;

  /* ------------------------------------------------------------------ *
   * 테마
   * ------------------------------------------------------------------ */
  const CATEGORIES = [
    {
      key: 'color', name: '색', kind: 'house',
      items: [
        { id: 'red', label: '빨강', adj: '빨간', hex: '#d9463b', aliases: ['빨강', '빨간', '빨', 'red', '적색'] },
        { id: 'green', label: '초록', adj: '초록', hex: '#2b9a4a', aliases: ['초록', '녹색', 'green'] },
        { id: 'white', label: '하양', adj: '하얀', hex: '#f4f4f1', aliases: ['하양', '하얀', '흰', 'white', '백색'] },
        { id: 'yellow', label: '노랑', adj: '노란', hex: '#f1c232', aliases: ['노랑', '노란', 'yellow', '황색'] },
        { id: 'blue', label: '파랑', adj: '파란', hex: '#3b78d8', aliases: ['파랑', '파란', 'blue', '청색'] },
      ],
    },
    {
      key: 'nation', name: '국적', kind: 'person',
      items: [
        { id: 'eng', label: '영국인', short: '영국', aliases: ['영국', 'english', 'british', 'uk'] },
        { id: 'swe', label: '스웨덴인', short: '스웨덴', aliases: ['스웨덴', 'swed'] },
        { id: 'dan', label: '덴마크인', short: '덴마크', aliases: ['덴마크', 'dan'] },
        { id: 'nor', label: '노르웨이인', short: '노르웨이', aliases: ['노르웨이', 'norw'] },
        { id: 'ger', label: '독일인', short: '독일', aliases: ['독일', 'german'] },
      ],
    },
    {
      key: 'drink', name: '음료', kind: 'verb',
      verb: { adn: '마시는', pres: '마신다', neg: '마시지 않는다' },
      items: [
        { id: 'tea', label: '차', icon: '🍵', aliases: ['차', 'tea', '녹차', '홍차'] },
        { id: 'coffee', label: '커피', icon: '☕', aliases: ['커피', 'coffee'] },
        { id: 'milk', label: '우유', icon: '🥛', aliases: ['우유', 'milk'] },
        { id: 'beer', label: '맥주', icon: '🍺', aliases: ['맥주', 'beer'] },
        { id: 'water', label: '물', icon: '💧', aliases: ['물', 'water'] },
      ],
    },
    {
      key: 'pet', name: '애완동물', kind: 'verb',
      verb: { adn: '키우는', pres: '키운다', neg: '키우지 않는다' },
      items: [
        { id: 'dog', label: '개', icon: '🐕', aliases: ['개', '강아지', 'dog'] },
        { id: 'bird', label: '새', icon: '🐦', aliases: ['새', 'bird'] },
        { id: 'cat', label: '고양이', icon: '🐈', aliases: ['고양이', 'cat'] },
        { id: 'horse', label: '말', icon: '🐎', aliases: ['말', 'horse'] },
        { id: 'zebra', label: '얼룩말', icon: '🦓', aliases: ['얼룩말', 'zebra'] },
      ],
    },
    {
      key: 'food', name: '음식', kind: 'verb',
      verb: { adn: '먹는', pres: '먹는다', neg: '먹지 않는다' },
      items: [
        { id: 'chicken', label: '치킨', icon: '🍗', aliases: ['치킨', '닭', 'chicken'] },
        { id: 'salad', label: '샐러드', icon: '🥗', aliases: ['샐러드', 'salad'] },
        { id: 'sandwich', label: '샌드위치', icon: '🥪', aliases: ['샌드위치', 'sandwich'] },
        { id: 'pasta', label: '파스타', icon: '🍝', aliases: ['파스타', '스파게티', 'pasta'] },
        { id: 'ramen', label: '라멘', icon: '🍜', aliases: ['라멘', '라면', 'ramen'] },
      ],
    },
  ];

  /* ------------------------------------------------------------------ *
   * 한국어 문장 생성
   * ------------------------------------------------------------------ */
  function hasBatchim(word) {
    const code = word.charCodeAt(word.length - 1);
    if (code < 0xac00 || code > 0xd7a3) return false;
    return (code - 0xac00) % 28 !== 0;
  }
  /** 받침 유무에 따라 조사를 붙입니다. josa('사람','은','는') → '사람은' */
  function josa(word, withBatchim, without) {
    return word + (hasBatchim(word) ? withBatchim : without);
  }

  const cat = (ref) => CATEGORIES[ref[0]];
  const item = (ref) => CATEGORIES[ref[0]].items[ref[1]];
  const isHouse = (ref) => cat(ref).kind === 'house';

  /** "커피를 마시는 사람", "영국인", "빨간 집에 사는 사람" */
  function subject(ref) {
    const c = cat(ref), it = item(ref);
    if (c.kind === 'house') return `${it.adj} 집에 사는 사람`;
    if (c.kind === 'person') return it.label;
    return `${josa(it.label, '을', '를')} ${c.verb.adn} 사람`;
  }
  /** "커피를 마신다", "빨간 집에 산다", "영국인이다" */
  function predicate(ref) {
    const c = cat(ref), it = item(ref);
    if (c.kind === 'house') return `${it.adj} 집에 산다`;
    if (c.kind === 'person') return josa(it.label, '이다', '다');
    return `${josa(it.label, '을', '를')} ${c.verb.pres}`;
  }
  function negative(ref) {
    const c = cat(ref), it = item(ref);
    if (c.kind === 'house') return `${it.adj} 집에 살지 않는다`;
    if (c.kind === 'person') return `${josa(it.label, '이', '가')} 아니다`;
    return `${josa(it.label, '을', '를')} ${c.verb.neg}`;
  }
  /** 장소로서의 집: "빨간 집", "커피를 마시는 사람의 집" */
  function place(ref) {
    return isHouse(ref) ? `${item(ref).adj} 집` : `${subject(ref)}의 집`;
  }
  /** 이웃 관계에서 쓰는 소유형: "빨간 집", "커피를 마시는 사람의" */
  function owner(ref) {
    return isHouse(ref) ? `${item(ref).adj} 집` : `${subject(ref)}의`;
  }
  const ORDINALS = ['첫 번째', '두 번째', '가운데', '네 번째', '다섯 번째'];

  /** 사람(person) → 동사형(verb) → 집(house) 순서로 주어를 고릅니다. */
  const SUBJECT_RANK = { person: 0, verb: 1, house: 2 };
  function orderForSubject(a, b) {
    return SUBJECT_RANK[cat(a).kind] <= SUBJECT_RANK[cat(b).kind] ? [a, b] : [b, a];
  }

  function ruleText(r) {
    switch (r.t) {
      case 'same': {
        const [a, b] = orderForSubject(r.a, r.b);
        return `${josa(subject(a), '은', '는')} ${predicate(b)}.`;
      }
      case 'not': {
        const [a, b] = orderForSubject(r.a, r.b);
        return `${josa(subject(a), '은', '는')} ${negative(b)}.`;
      }
      case 'pos':
        return isHouse(r.a)
          ? `${item(r.a).adj} 집은 ${ORDINALS[r.p]} 집이다.`
          : `${josa(subject(r.a), '은', '는')} ${ORDINALS[r.p]} 집에 산다.`;
      case 'left':
        return isHouse(r.a)
          ? `${place(r.a)}은 ${place(r.b)} 바로 왼쪽에 있다.`
          : `${josa(subject(r.a), '은', '는')} ${owner(r.b)} 바로 왼쪽 집에 산다.`;
      case 'next': {
        let [a, b] = [r.a, r.b];
        if (isHouse(a) && !isHouse(b)) [a, b] = [b, a];
        if (isHouse(a)) return `${place(a)}과 ${place(b)}은 서로 이웃해 있다.`;
        return `${josa(subject(a), '은', '는')} ${owner(b)} 옆집에 산다.`;
      }
      case 'before':
        return isHouse(r.a)
          ? `${place(r.a)}은 ${place(r.b)}보다 왼쪽 어딘가에 있다.`
          : `${josa(subject(r.a), '은', '는')} ${place(r.b)}보다 왼쪽 어딘가에 산다.`;
      default:
        return '';
    }
  }

  function questionText(ref) {
    return `${josa(subject(ref), '은', '는')} 몇 번 집에 살까요?`;
  }

  /* ------------------------------------------------------------------ *
   * 규칙 평가
   * ------------------------------------------------------------------ */
  function relation(t, x, y) {
    switch (t) {
      case 'same': return x === y;
      case 'not': return x !== y;
      case 'left': return x + 1 === y;
      case 'next': return x - y === 1 || y - x === 1;
      case 'before': return x < y;
      default: return false;
    }
  }

  /** pos[c][item] = house 인 완성 배치에서 규칙이 성립하는지 */
  function holds(r, pos) {
    const x = pos[r.a[0]][r.a[1]];
    if (r.t === 'pos') return x === r.p;
    return relation(r.t, x, pos[r.b[0]][r.b[1]]);
  }

  /** 부분적으로 채운 표(grid[c][h] = item | -1)에서 항목이 있을 수 있는 집들 */
  function possibleHouses(grid, ref) {
    const [c, i] = ref;
    const row = grid[c];
    const at = row.indexOf(i);
    if (at >= 0) return [at];
    const out = [];
    for (let h = 0; h < N; h++) if (row[h] === -1) out.push(h);
    return out;
  }

  /**
   * 부분 표에서 규칙 상태를 판정합니다.
   *  'ok'      — 어떻게 채워도 성립 (확정)
   *  'bad'     — 어떻게 채워도 성립 불가 (모순)
   *  'unknown' — 아직 판단할 수 없음
   */
  function evalRule(r, grid) {
    const A = possibleHouses(grid, r.a);
    if (!A.length) return 'unknown';
    if (r.t === 'pos') {
      if (!A.includes(r.p)) return 'bad';
      return A.length === 1 ? 'ok' : 'unknown';
    }
    const B = possibleHouses(grid, r.b);
    if (!B.length) return 'unknown';
    const sameCat = r.a[0] === r.b[0];
    let any = false, all = true;
    for (const x of A) {
      for (const y of B) {
        if (sameCat && x === y) continue;
        if (relation(r.t, x, y)) any = true;
        else all = false;
      }
    }
    if (!any) return 'bad';
    return all ? 'ok' : 'unknown';
  }

  /* ------------------------------------------------------------------ *
   * 완전 탐색 솔버 (속성별 순열 단위 백트래킹)
   * ------------------------------------------------------------------ */
  const PERMS = [];
  (function build(a, k) {
    if (k === N) { PERMS.push(a.slice()); return; }
    for (let i = k; i < N; i++) {
      [a[k], a[i]] = [a[i], a[k]];
      build(a, k + 1);
      [a[k], a[i]] = [a[i], a[k]];
    }
  })([0, 1, 2, 3, 4], 0);
  const INVERSE = PERMS.map((p) => { const inv = []; p.forEach((it, h) => { inv[it] = h; }); return inv; });

  /** 규칙을 만족하는 해를 최대 limit 개까지 찾습니다. 해: sol[c][h] = item */
  function solveAll(rules, limit) {
    limit = limit || 2;
    const byCat = [[], [], [], [], []];
    const unary = [[], [], [], [], []];
    for (const r of rules) {
      const lo = r.t === 'pos' ? r.a[0] : Math.min(r.a[0], r.b[0]);
      const hi = r.t === 'pos' ? r.a[0] : Math.max(r.a[0], r.b[0]);
      (lo === hi ? unary : byCat)[hi].push(r);
    }
    // 한 속성 안에서만 판단되는 단서(위치, 같은 속성끼리의 관계)로 순열 후보를 미리 거릅니다.
    const pos = new Array(N);
    const choices = unary.map((list, c) => {
      const keep = [];
      for (let k = 0; k < PERMS.length; k++) {
        pos[c] = INVERSE[k];
        if (list.every((r) => holds(r, pos))) keep.push(k);
      }
      return keep;
    });
    const rows = new Array(N);
    const sols = [];
    (function rec(c) {
      if (c === N) { sols.push(rows.map((r) => r.slice())); return; }
      outer: for (const k of choices[c]) {
        pos[c] = INVERSE[k];
        rows[c] = PERMS[k];
        for (const r of byCat[c]) if (!holds(r, pos)) continue outer;
        rec(c + 1);
        if (sols.length >= limit) return;
      }
    })(0);
    return sols;
  }

  /* ------------------------------------------------------------------ *
   * 제약 전파 (후보 비트마스크 D[c][h])
   * ------------------------------------------------------------------ */
  const bitCount = (m) => { let n = 0; while (m) { m &= m - 1; n++; } return n; };
  const onlyBit = (m) => 31 - Math.clz32(m);
  const fullDomains = () => Array.from({ length: N }, () => new Array(N).fill(FULL));
  const cloneDomains = (D) => D.map((r) => r.slice());

  /** 규칙 하나로 지울 수 있는 후보들 [c, h, item] */
  function ruleRemovals(r, D) {
    const out = [];
    if (r.t === 'pos') {
      const [c, i] = r.a;
      for (let h = 0; h < N; h++) {
        if (h === r.p) {
          for (let k = 0; k < N; k++) if (k !== i && (D[c][h] & (1 << k))) out.push([c, h, k]);
        } else if (D[c][h] & (1 << i)) out.push([c, h, i]);
      }
      return out;
    }
    const [ca, ia] = r.a, [cb, ib] = r.b;
    const sameCat = ca === cb;
    for (let x = 0; x < N; x++) {
      if (!(D[ca][x] & (1 << ia))) continue;
      let ok = false;
      for (let y = 0; y < N && !ok; y++) {
        if (sameCat && x === y) continue;
        if ((D[cb][y] & (1 << ib)) && relation(r.t, x, y)) ok = true;
      }
      if (!ok) out.push([ca, x, ia]);
    }
    for (let y = 0; y < N; y++) {
      if (!(D[cb][y] & (1 << ib))) continue;
      let ok = false;
      for (let x = 0; x < N && !ok; x++) {
        if (sameCat && x === y) continue;
        if ((D[ca][x] & (1 << ia)) && relation(r.t, x, y)) ok = true;
      }
      if (!ok) out.push([cb, y, ib]);
    }
    return out;
  }

  /** 한 칸이 확정되면 같은 줄 다른 집에서 그 항목을 지웁니다. */
  function nakedStep(D) {
    for (let c = 0; c < N; c++) {
      for (let h = 0; h < N; h++) {
        const m = D[c][h];
        if (bitCount(m) !== 1) continue;
        const i = onlyBit(m);
        const rem = [];
        for (let h2 = 0; h2 < N; h2++) if (h2 !== h && (D[c][h2] & m)) rem.push([c, h2, i]);
        if (rem.length) return { kind: 'naked', cell: [c, h], item: i, removals: rem };
      }
    }
    return null;
  }

  /** 어떤 항목이 들어갈 수 있는 집이 하나뿐이면 그 집을 확정합니다. */
  function hiddenStep(D) {
    for (let c = 0; c < N; c++) {
      for (let i = 0; i < N; i++) {
        let where = -1, count = 0;
        for (let h = 0; h < N; h++) if (D[c][h] & (1 << i)) { where = h; count++; }
        if (count !== 1 || D[c][where] === (1 << i)) continue;
        const rem = [];
        for (let k = 0; k < N; k++) if (k !== i && (D[c][where] & (1 << k))) rem.push([c, where, k]);
        return { kind: 'hidden', cell: [c, where], item: i, removals: rem };
      }
    }
    return null;
  }

  function applyRemovals(D, removals) {
    for (const [c, h, i] of removals) D[c][h] &= ~(1 << i);
  }
  const hasEmpty = (D) => D.some((row) => row.some((m) => m === 0));
  const isComplete = (D) => D.every((row) => row.every((m) => bitCount(m) === 1));

  /**
   * 현재 후보 상태에서 "다음 논리적 한 걸음"을 찾습니다(힌트용).
   * 위치 단서 → 확정 칸 정리 → 유일 후보 → 나머지 단서 순서.
   */
  function nextStep(D, rules) {
    for (let k = 0; k < rules.length; k++) {
      if (rules[k].t !== 'pos') continue;
      const rem = ruleRemovals(rules[k], D);
      if (rem.length) return { kind: 'rule', rule: k, removals: rem };
    }
    const naked = nakedStep(D);
    if (naked) return naked;
    const hidden = hiddenStep(D);
    if (hidden) return hidden;
    for (let k = 0; k < rules.length; k++) {
      if (rules[k].t === 'pos') continue;
      const rem = ruleRemovals(rules[k], D);
      if (rem.length) return { kind: 'rule', rule: k, removals: rem };
    }
    return null;
  }

  /** 고정점에 도달할 때까지 전파. 모순이면 false. */
  function propagate(D, rules) {
    for (;;) {
      if (hasEmpty(D)) return false;
      const step = nextStep(D, rules);
      if (!step) return true;
      applyRemovals(D, step.removals);
    }
  }

  /**
   * 제약 전파 + MRV 백트래킹으로 해를 최대 limit 개까지 셉니다(빠른 유일해 검증).
   * budget(분기 횟수)을 넘기면 complete:false 를 돌려줍니다 — 화면이 멈추지 않도록.
   * 반환: { sols: [sol[c][h]], complete }
   */
  function countSolutions(rules, limit, budget) {
    limit = limit || 2;
    budget = budget || 20000;
    const sols = [];
    let nodes = 0, complete = true;
    (function rec(D) {
      if (sols.length >= limit || !complete) return;
      if (!propagate(D, rules)) return;
      if (isComplete(D)) {
        const sol = D.map((row) => row.map(onlyBit));
        const pos = sol.map((row) => { const p = []; row.forEach((it, h) => { p[it] = h; }); return p; });
        if (rules.every((r) => holds(r, pos))) sols.push(sol);
        return;
      }
      if (++nodes > budget) { complete = false; return; }
      let best = null, bestCount = 99;
      for (let c = 0; c < N; c++) for (let h = 0; h < N; h++) {
        const n = bitCount(D[c][h]);
        if (n > 1 && n < bestCount) { best = [c, h]; bestCount = n; }
      }
      const [c, h] = best;
      for (let i = 0; i < N && sols.length < limit && complete; i++) {
        if (!(D[c][h] & (1 << i))) continue;
        const D2 = cloneDomains(D);
        D2[c][h] = 1 << i;
        rec(D2);
      }
    })(fullDomains());
    return { sols, complete };
  }

  function solvableByLogic(rules) {
    const D = fullDomains();
    return propagate(D, rules) && isComplete(D);
  }

  /* ------------------------------------------------------------------ *
   * AI 풀이 시각화용 탐색 (이벤트를 내보내는 제너레이터)
   * ------------------------------------------------------------------ */

  /** ① 단순 백트래킹: 칸을 차례대로 채우고, 단서와 모순이면 되돌아갑니다. */
  function* backtrackSearch(rules) {
    const grid = Array.from({ length: N }, () => new Array(N).fill(-1));
    function* rec(k) {
      if (k === N * N) { yield { type: 'solved' }; return true; }
      const c = Math.floor(k / N), h = k % N;
      for (let i = 0; i < N; i++) {
        if (grid[c].includes(i)) continue;
        grid[c][h] = i;
        let bad = -1;
        for (let r = 0; r < rules.length; r++) if (evalRule(rules[r], grid) === 'bad') { bad = r; break; }
        yield { type: 'set', c, h, i, bad };
        if (bad < 0 && (yield* rec(k + 1))) return true;
        grid[c][h] = -1;
        yield { type: 'unset', c, h };
      }
      return false;
    }
    yield* rec(0);
  }

  /** ② 제약 전파 + 백트래킹: 전파로 후보를 줄이고, 후보가 가장 적은 칸부터 추측합니다. */
  function* propagationSearch(rules) {
    const snap = (D) => D.map((r) => r.slice());
    function* rec(D) {
      const ok = propagate(D, rules);
      yield { type: ok ? 'propagate' : 'dead', D: snap(D) };
      if (!ok) return false;
      if (isComplete(D)) { yield { type: 'solved', D: snap(D) }; return true; }
      let best = null, bestCount = 99;
      for (let c = 0; c < N; c++) for (let h = 0; h < N; h++) {
        const n = bitCount(D[c][h]);
        if (n > 1 && n < bestCount) { best = [c, h]; bestCount = n; }
      }
      const [c, h] = best;
      for (let i = 0; i < N; i++) {
        if (!(D[c][h] & (1 << i))) continue;
        const D2 = cloneDomains(D);
        D2[c][h] = 1 << i;
        yield { type: 'guess', c, h, i, D: snap(D2) };
        if (yield* rec(D2)) return true;
        yield { type: 'backtrack', c, h, i };
      }
      return false;
    }
    yield* rec(fullDomains());
  }

  /* ------------------------------------------------------------------ *
   * 퍼즐 생성기
   * ------------------------------------------------------------------ */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rnd) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  const DIFFICULTIES = {
    easy: { label: '쉬움', weights: { same: 4, pos: 2, next: 2, left: 2 }, logical: true, extra: 3 },
    normal: { label: '보통', weights: { same: 4, next: 3, left: 3, pos: 1 }, logical: true, extra: 0 },
    hard: { label: '어려움', weights: { same: 3, next: 3, left: 2, pos: 1, not: 2, before: 2 }, logical: false, extra: 0 },
  };

  function buildPool(sol, cfg, rnd) {
    const buckets = {};
    const add = (t, r) => { (buckets[t] = buckets[t] || []).push(r); };
    const ref = (c, h) => [c, sol[c][h]];
    for (let h = 0; h < N; h++) {
      for (let c1 = 0; c1 < N; c1++) {
        add('pos', { t: 'pos', a: ref(c1, h), p: h });
        for (let c2 = c1 + 1; c2 < N; c2++) {
          const pair = rnd() < 0.5 ? [ref(c1, h), ref(c2, h)] : [ref(c2, h), ref(c1, h)];
          add('same', { t: 'same', a: pair[0], b: pair[1] });
        }
      }
    }
    for (let h = 0; h < N - 1; h++) {
      for (let c1 = 0; c1 < N; c1++) for (let c2 = 0; c2 < N; c2++) {
        add('left', { t: 'left', a: ref(c1, h), b: ref(c2, h + 1) });
        const pair = rnd() < 0.5 ? [ref(c1, h), ref(c2, h + 1)] : [ref(c2, h + 1), ref(c1, h)];
        add('next', { t: 'next', a: pair[0], b: pair[1] });
      }
    }
    for (let h1 = 0; h1 < N; h1++) for (let h2 = 0; h2 < N; h2++) {
      if (h1 === h2) continue;
      for (let c1 = 0; c1 < N; c1++) for (let c2 = 0; c2 < N; c2++) {
        if (c1 !== c2) add('not', { t: 'not', a: ref(c1, h1), b: ref(c2, h2) });
        if (h1 < h2 - 1) add('before', { t: 'before', a: ref(c1, h1), b: ref(c2, h2) });
      }
    }
    const types = Object.keys(cfg.weights);
    types.forEach((t) => shuffle(buckets[t], rnd));
    const pool = [];
    for (;;) {
      const live = types.filter((t) => buckets[t].length);
      if (!live.length) break;
      const total = live.reduce((s, t) => s + cfg.weights[t], 0);
      let roll = rnd() * total, pick = live[0];
      for (const t of live) { roll -= cfg.weights[t]; if (roll < 0) { pick = t; break; } }
      pool.push(buckets[pick].pop());
    }
    return pool;
  }

  function isValidSet(rules, cfg) {
    // 제약 전파는 건전(sound)하므로, 전파만으로 모든 칸이 확정되면 해는 그것 하나뿐입니다.
    if (cfg.logical) return solvableByLogic(rules);
    const r = countSolutions(rules, 2, 5000);
    return r.complete && r.sols.length === 1;
  }

  /**
   * 시드와 난이도로 퍼즐을 만듭니다. 같은 입력이면 항상 같은 퍼즐입니다.
   * 반환: { kind, seed, difficulty, rules[{t,a,b,p,text}], question{c,i,text}, solution[c][h] }
   */
  function generate(seed, difficulty) {
    const cfg = DIFFICULTIES[difficulty] || DIFFICULTIES.normal;
    // 난이도마다 다른 수열 → 같은 번호라도 쉬움/어려움의 정답표가 겹치지 않습니다.
    const salt = { easy: 1, normal: 2, hard: 3 }[difficulty] || 2;
    const rnd = mulberry32(Math.imul(seed, 2654435761) ^ Math.imul(salt, 0x9e3779b1));
    for (let attempt = 0; attempt < 40; attempt++) {
      const sol = CATEGORIES.map(() => shuffle([0, 1, 2, 3, 4], rnd));
      const pool = buildPool(sol, cfg, rnd);

      // 1) 유일해가 될 때까지 단서 추가
      const chosen = [];
      let k = 0;
      while (k < pool.length) {
        chosen.push(pool[k++]);
        if (chosen.length >= 6 && isValidSet(chosen, cfg)) break;
      }
      if (!isValidSet(chosen, cfg)) continue;

      // 2) 불필요한 단서 제거
      for (const rule of shuffle(chosen.slice(), rnd)) {
        const idx = chosen.indexOf(rule);
        chosen.splice(idx, 1);
        if (!isValidSet(chosen, cfg)) chosen.splice(idx, 0, rule);
      }

      // 3) 쉬움: 보조 단서 추가
      if (cfg.extra) {
        const extras = pool.filter((r) => !chosen.includes(r) && (r.t === 'same' || r.t === 'next'));
        chosen.push(...extras.slice(0, cfg.extra));
      }
      shuffle(chosen, rnd);

      // 4) 질문: 위치 단서로 바로 드러나지 않는 항목
      const named = new Set(chosen.filter((r) => r.t === 'pos').map((r) => r.a.join(':')));
      const candidates = [];
      for (const c of [3, 2, 4, 1]) for (let i = 0; i < N; i++) if (!named.has(`${c}:${i}`)) candidates.push([c, i]);
      const q = candidates[Math.floor(rnd() * candidates.length)];

      return {
        kind: 'gen',
        seed,
        difficulty,
        rules: chosen.map((r) => Object.assign({}, r, { text: ruleText(r) })),
        question: { c: q[0], i: q[1], text: questionText(q) },
        solution: sol,
      };
    }
    throw new Error('퍼즐 생성에 실패했습니다.');
  }

  /* ------------------------------------------------------------------ *
   * 클래식 퍼즐 (기존 프리셋)
   * ------------------------------------------------------------------ */
  const LEGACY_LEFT_TEXT = '초록 집은 하얀 집 왼쪽에 있다.';
  const CLASSIC_RULES = [
    { t: 'same', a: [1, 0], b: [0, 0], text: '영국인은 빨간 집에 산다.' },
    { t: 'same', a: [1, 1], b: [3, 0], text: '스웨덴인은 개를 키운다.' },
    { t: 'same', a: [1, 2], b: [2, 0], text: '덴마크인은 차를 마신다.' },
    { t: 'left', a: [0, 1], b: [0, 2], text: '초록 집은 하얀 집 바로 왼쪽에 있다.' },
    { t: 'same', a: [0, 1], b: [2, 1], text: '초록 집에 사는 사람은 커피를 마신다.' },
    { t: 'same', a: [4, 0], b: [3, 1], text: '치킨을 먹는 사람은 새를 키운다.' },
    { t: 'same', a: [0, 3], b: [4, 1], text: '노란 집 사람은 샐러드를 먹는다.' },
    { t: 'pos', a: [2, 2], p: 2, text: '중앙에 사는 사람은 우유를 마신다.' },
    { t: 'pos', a: [1, 3], p: 0, text: '노르웨이인은 첫 번째 집에 산다.' },
    { t: 'next', a: [4, 2], b: [3, 2], text: '샌드위치를 먹는 사람은 고양이를 키우는 사람 옆집에 산다.' },
    { t: 'next', a: [3, 3], b: [4, 1], text: '말을 키우는 사람은 샐러드를 먹는 사람 옆집에 산다.' },
    { t: 'same', a: [4, 3], b: [2, 3], text: '파스타를 먹는 사람은 맥주를 마신다.' },
    { t: 'same', a: [1, 4], b: [4, 4], text: '독일인은 라멘을 먹는다.' },
    { t: 'next', a: [1, 3], b: [0, 4], text: '노르웨이인은 파란 집 옆집에 산다.' },
    { t: 'next', a: [4, 2], b: [2, 4], text: '샌드위치를 먹는 사람은 물을 마시는 사람과 이웃이다.' },
  ];

  let classicCache = null;
  function classic() {
    if (!classicCache) {
      classicCache = {
        kind: 'classic',
        rules: CLASSIC_RULES.map((r) => Object.assign({}, r)),
        question: { c: 3, i: 4, text: '얼룩말을 키우는 집은 어느 집일까요?' },
        solution: solveAll(CLASSIC_RULES, 2)[0],
      };
    }
    return classicCache;
  }

  /* ------------------------------------------------------------------ *
   * 이전 버전 호환: 자유 입력 텍스트 → 항목
   * ------------------------------------------------------------------ */
  function matchItem(c, text) {
    const norm = String(text || '').trim().toLowerCase().replace(/\s+/g, '');
    if (!norm) return -1;
    let best = -1, bestLen = 0;
    CATEGORIES[c].items.forEach((it, i) => {
      for (const alias of [it.label, ...(it.aliases || [])]) {
        const a = alias.toLowerCase();
        if (norm.includes(a) && a.length > bestLen) { best = i; bestLen = a.length; }
      }
    });
    return best;
  }

  return {
    N, FULL, CATEGORIES, DIFFICULTIES, LEGACY_LEFT_TEXT,
    josa, ruleText, questionText, subject,
    relation, evalRule, holds, solveAll, countSolutions,
    fullDomains, cloneDomains, bitCount, onlyBit, ruleRemovals, nextStep, propagate,
    applyRemovals, isComplete, solvableByLogic,
    backtrackSearch, propagationSearch,
    mulberry32, generate, classic, matchItem,
  };
});

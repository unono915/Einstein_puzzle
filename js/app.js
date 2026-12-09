/*
 * app.js — 아인슈타인 퍼즐 화면 로직
 */
(function () {
  'use strict';

  const E = window.EinsteinEngine;
  const { N, CATEGORIES } = E;
  const STORE_KEY = 'einstein.v2';
  const MAX_SAVED_PUZZLES = 30;
  const $ = (id) => document.getElementById(id);

  /* ================================================================ *
   * 아이콘
   * ================================================================ */
  const FLAGS = {
    eng: '<svg viewBox="0 0 30 20"><rect width="30" height="20" fill="#1f3a8a"/><path d="M0 0l30 20M30 0 0 20" stroke="#fff" stroke-width="4"/><path d="M0 0l30 20M30 0 0 20" stroke="#c8102e" stroke-width="1.6"/><path d="M15 0v20M0 10h30" stroke="#fff" stroke-width="6"/><path d="M15 0v20M0 10h30" stroke="#c8102e" stroke-width="3.4"/></svg>',
    swe: '<svg viewBox="0 0 30 20"><rect width="30" height="20" fill="#106bb6"/><path d="M11 0v20M0 10h30" stroke="#fecc02" stroke-width="4"/></svg>',
    dan: '<svg viewBox="0 0 30 20"><rect width="30" height="20" fill="#c8102e"/><path d="M11 0v20M0 10h30" stroke="#fff" stroke-width="3.6"/></svg>',
    nor: '<svg viewBox="0 0 30 20"><rect width="30" height="20" fill="#ba0c2f"/><path d="M11 0v20M0 10h30" stroke="#fff" stroke-width="5.4"/><path d="M11 0v20M0 10h30" stroke="#00205b" stroke-width="2.8"/></svg>',
    ger: '<svg viewBox="0 0 30 20"><rect width="30" height="20" fill="#ffce00"/><rect width="30" height="13.34" fill="#dd0000"/><rect width="30" height="6.67" fill="#111"/></svg>',
  };
  const HOUSE_SVG = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11 12 4l8 7v9H4z"/><path d="M10 20v-5h4v5"/></svg>';

  function iconHTML(c, i) {
    const cat = CATEGORIES[c], it = cat.items[i];
    if (cat.kind === 'house') return `<span class="ico swatch" style="--sw:${it.hex}" aria-hidden="true"></span>`;
    if (cat.kind === 'person') return `<span class="ico flag" aria-hidden="true">${FLAGS[it.id]}</span>`;
    return `<span class="ico emoji" aria-hidden="true">${it.icon}</span>`;
  }
  const labelOf = (c, i) => CATEGORIES[c].items[i].label;
  const shortOf = (c, i) => CATEGORIES[c].items[i].short || labelOf(c, i);
  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const emptyGrid = (fill) => Array.from({ length: N }, () => new Array(N).fill(fill));
  const uid = () => 'c' + Math.random().toString(36).slice(2, 9);
  const plural = (list) => list.join('·');
  /** '커피' → '커피로', '라멘' → '라멘으로', '물' → '물로' */
  function ro(word) {
    const code = word.charCodeAt(word.length - 1);
    if (code < 0xac00 || code > 0xd7a3) return word + '(으)로';
    const jong = (code - 0xac00) % 28;
    return word + (jong === 0 || jong === 8 ? '로' : '으로');
  }

  /* ================================================================ *
   * 저장소
   * ================================================================ */
  function defaultSettings() {
    return { autoElim: true, checkClues: true, theme: 'auto' };
  }
  function puzzleKey(desc) {
    return desc.kind === 'classic' ? 'classic' : `${desc.difficulty}-${desc.seed}`;
  }
  function puzzleName(desc) {
    return desc.kind === 'classic' ? '클래식' : `${E.DIFFICULTIES[desc.difficulty].label} #${desc.seed}`;
  }

  function freshState(p) {
    return {
      cells: emptyGrid(-1),
      elim: emptyGrid(0),
      clues: p.rules.map((r, k) => ({ id: uid(), text: r.text, orig: r.text, rule: k, checked: false })),
      notes: '',
      hints: 0,
      elapsed: 0,
      answered: false,
      solved: false,
    };
  }

  function sanitizeState(s, p) {
    const st = freshState(p);
    if (!s || typeof s !== 'object') return st;
    const isGrid = (g, ok) => Array.isArray(g) && g.length === N && g.every((r) => Array.isArray(r) && r.length === N && r.every(ok));
    if (isGrid(s.cells, (v) => Number.isInteger(v) && v >= -1 && v < N)) st.cells = s.cells.map((r) => r.slice());
    if (isGrid(s.elim, (v) => Number.isInteger(v) && v >= 0 && v <= E.FULL)) st.elim = s.elim.map((r) => r.slice());
    if (Array.isArray(s.clues)) {
      const seen = new Set();
      const safeId = (id) => {
        const ok = typeof id === 'string' && /^[\w-]{1,40}$/.test(id) && !seen.has(id);
        const out = ok ? id : uid();
        seen.add(out);
        return out;
      };
      st.clues = s.clues
        .filter((c) => c && typeof c.text === 'string')
        .map((c) => ({
          id: safeId(c.id),
          text: c.text,
          orig: typeof c.orig === 'string' ? c.orig : null,
          rule: Number.isInteger(c.rule) && c.rule >= 0 && c.rule < p.rules.length ? c.rule : null,
          checked: !!c.checked,
        }));
    }
    st.notes = typeof s.notes === 'string' ? s.notes : '';
    st.hints = Number.isFinite(s.hints) && s.hints > 0 ? Math.floor(s.hints) : 0;
    st.elapsed = Number.isFinite(s.elapsed) && s.elapsed > 0 ? Math.floor(s.elapsed) : 0;
    st.answered = !!s.answered;
    st.solved = !!s.solved;
    return st;
  }

  /** 파일·저장소에서 읽은 생성 퍼즐이 올바른지(유일해, 정답 일치) 확인 */
  const RULE_TYPES = ['same', 'not', 'pos', 'left', 'next', 'before'];
  const isIdx = (v) => Number.isInteger(v) && v >= 0 && v < N;
  const isRef = (r) => Array.isArray(r) && r.length === 2 && isIdx(r[0]) && isIdx(r[1]);
  function validRule(r) {
    if (!r || !RULE_TYPES.includes(r.t) || !isRef(r.a)) return false;
    if (r.t === 'pos') return isIdx(r.p);
    if (!isRef(r.b) || (r.a[0] === r.b[0] && r.a[1] === r.b[1])) return false;
    return r.t !== 'same' && r.t !== 'not' ? true : r.a[0] !== r.b[0];
  }
  function validPuzzle(p) {
    try {
      if (!p || !Array.isArray(p.rules) || !p.rules.length || p.rules.length > 60 || !p.question) return null;
      if (!p.rules.every(validRule)) return null;
      const { c, i } = p.question;
      if (!isIdx(c) || !isIdx(i)) return null;
      const res = E.countSolutions(p.rules.map((r) => ({ t: r.t, a: r.a, b: r.b, p: r.p })), 2, 50000);
      if (!res.complete || res.sols.length !== 1 || JSON.stringify(res.sols[0]) !== JSON.stringify(p.solution)) return null;
      const sols = res.sols;
      return {
        kind: 'gen', seed: p.seed, difficulty: p.difficulty,
        rules: p.rules.map((r) => ({ t: r.t, a: r.a, b: r.b, p: r.p, text: typeof r.text === 'string' ? r.text : E.ruleText(r) })),
        question: { c, i, text: typeof p.question.text === 'string' ? p.question.text : E.questionText([c, i]) },
        solution: sols[0],
      };
    } catch (e) {
      return null;
    }
  }

  /** v1(단일 index.html 시절)의 저장 형식 {clues:[{text,checked}], cells:[25개 문자열]} → v2 상태 */
  function stateFromV1(oldClues, oldCells) {
    const p = E.classic();
    const st = freshState(p);
    if (Array.isArray(oldClues)) {
      const byText = new Map(p.rules.map((r, k) => [r.text, k]));
      byText.set(E.LEGACY_LEFT_TEXT, 3); // 해가 여러 개 나오던 문구 → "바로 왼쪽"으로 교정
      const used = new Set();
      st.clues = oldClues
        .filter((c) => c && typeof c.text === 'string')
        .map((c) => {
          let k = byText.has(c.text.trim()) ? byText.get(c.text.trim()) : null;
          if (k !== null && used.has(k)) k = null;
          if (k !== null) used.add(k);
          return {
            id: uid(),
            text: k !== null ? p.rules[k].text : c.text,
            orig: k !== null ? p.rules[k].text : null,
            rule: k,
            checked: !!c.checked,
          };
        });
    }
    const leftovers = [];
    if (Array.isArray(oldCells)) {
      oldCells.forEach((t, idx) => {
        const c = Math.floor(idx / N), h = idx % N;
        const text = String(t == null ? '' : t).trim();
        if (c >= N || !text) return;
        const i = E.matchItem(c, text);
        if (i >= 0 && !st.cells[c].includes(i)) st.cells[c][h] = i;
        else leftovers.push(`집 ${h + 1} · ${CATEGORIES[c].name}: ${text}`);
      });
    }
    if (leftovers.length) st.notes = '[이전 버전 표에 적었던 내용]\n' + leftovers.join('\n');
    return st;
  }

  function loadStore() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(STORE_KEY)); } catch (e) { s = null; }
    let migrated = false;
    if (!s || typeof s !== 'object') {
      s = { current: { kind: 'classic' }, states: {} };
      try {
        const oldClues = localStorage.getItem('einstein.clues');
        const oldCells = localStorage.getItem('einstein.cells');
        if (oldClues || oldCells) {
          s.states.classic = {
            s: stateFromV1(oldClues ? JSON.parse(oldClues) : null, oldCells ? JSON.parse(oldCells) : null),
          };
          migrated = true;
        }
      } catch (e) { /* 손상된 이전 데이터는 무시 */ }
    }
    s.settings = Object.assign(defaultSettings(), s.settings || {});
    s.states = s.states && typeof s.states === 'object' ? s.states : {};
    s.current = s.current && s.current.kind ? s.current : { kind: 'classic' };
    return { store: s, migrated };
  }

  /* ================================================================ *
   * 앱 상태
   * ================================================================ */
  const loaded = loadStore();
  const store = loaded.store;
  let desc = store.current;
  let key = puzzleKey(desc);
  let puzzle = null;
  let state = null;
  let history = [];
  let hIndex = -1;
  let active = { c: 0, h: 0 };
  let marks = { wrong: new Set(), wrongElim: new Set(), hint: new Set(), hintClue: null };
  let pendingHint = null;
  let completeNotified = false;

  /** 다른 탭이 저장한 퍼즐 진행 상황을 다시 읽어 옵니다. */
  function syncStatesFromStorage() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY));
      if (saved && saved.states && typeof saved.states === 'object') {
        Object.keys(saved.states).forEach((k) => {
          const mine = store.states[k];
          if (!mine || (saved.states[k].t || 0) > (mine.t || 0)) store.states[k] = saved.states[k];
        });
      }
    } catch (e) { /* 무시 */ }
  }

  function persist() {
    // 여러 탭에서 열어도 서로의 진행 상황을 덮어쓰지 않도록, 저장 직전에 다른 퍼즐의 기록을 합칩니다.
    syncStatesFromStorage();
    const entry = { s: state, t: Date.now() };
    if (puzzle.kind === 'gen') entry.p = puzzle;
    store.states[key] = entry;
    store.current = desc;
    const keys = Object.keys(store.states);
    if (keys.length > MAX_SAVED_PUZZLES) {
      keys.sort((a, b) => (store.states[a].t || 0) - (store.states[b].t || 0))
        .slice(0, keys.length - MAX_SAVED_PUZZLES)
        .forEach((k) => { if (k !== key) delete store.states[k]; });
    }
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) { /* 저장 공간 부족 등 */ }
  }

  function snapshot() {
    return JSON.stringify({ cells: state.cells, elim: state.elim, clues: state.clues, notes: state.notes });
  }
  function recordHistory() {
    const snap = snapshot();
    if (hIndex >= 0 && history[hIndex] === snap) return;
    history = history.slice(0, hIndex + 1);
    history.push(snap);
    if (history.length > 300) history.shift();
    hIndex = history.length - 1;
    updateUndoRedo();
  }
  function restore(idx) {
    hIndex = idx;
    Object.assign(state, JSON.parse(history[hIndex]));
    clearMarks();
    closePicker(false);
    persist();
    renderAll();
    updateUndoRedo();
  }
  const undo = () => {
    // 입력 중인 단서/메모가 아직 기록되지 않았다면 먼저 기록 (모바일에서 blur 없이 버튼을 누른 경우)
    if (document.activeElement && document.activeElement.matches('.clue-text, #notes')) recordHistory();
    if (hIndex > 0) restore(hIndex - 1);
  };
  const redo = () => { if (hIndex < history.length - 1) restore(hIndex + 1); };
  function updateUndoRedo() {
    $('undo-btn').disabled = hIndex <= 0;
    $('redo-btn').disabled = hIndex >= history.length - 1;
  }

  function clearMarks() {
    marks = { wrong: new Set(), wrongElim: new Set(), hint: new Set(), hintClue: null };
    hideHint();
  }

  /** 표나 단서를 바꾼 뒤 호출: 기록 → 저장 → 다시 그리기 */
  function commit(opts) {
    opts = opts || {};
    clearMarks();
    recordHistory();
    persist();
    renderGrid();
    if (opts.clues) renderClues(); else updateClueStatus();
    updateProgress();
    checkGridComplete();
  }

  /* ================================================================ *
   * 퍼즐 열기
   * ================================================================ */
  function openPuzzle(nextDesc) {
    const nextKey = puzzleKey(nextDesc);
    syncStatesFromStorage();
    const entry = store.states[nextKey];
    let p;
    if (nextDesc.kind === 'classic') p = E.classic();
    else p = (entry && validPuzzle(entry.p)) || E.generate(nextDesc.seed, nextDesc.difficulty);
    desc = nextDesc;
    key = nextKey;
    puzzle = p;
    state = entry && entry.s ? sanitizeState(entry.s, p) : freshState(p);
    history = [];
    hIndex = -1;
    active = { c: 0, h: 0 };
    completeNotified = isGridCorrect();
    clearMarks();
    closePicker();
    recordHistory();
    persist();
    renderAll();
    updateURL();
    aiCache = null;
  }

  function updateURL() {
    const url = new URL(location.href);
    url.searchParams.set('p', key);
    history_replace(url);
  }
  function history_replace(url) {
    try { window.history.replaceState(null, '', url); } catch (e) { /* file:// 등 */ }
  }
  function descFromParam(v) {
    if (!v) return null;
    if (v === 'classic') return { kind: 'classic' };
    const m = /^(easy|normal|hard)-(\d{1,6})$/.exec(v);
    if (!m) return null;
    const seed = parseInt(m[2], 10);
    return seed >= 1 ? { kind: 'gen', difficulty: m[1], seed } : null;
  }

  /* ================================================================ *
   * 표
   * ================================================================ */
  function candidates(c, h) {
    let mask = E.FULL & ~state.elim[c][h];
    if (store.settings.autoElim) {
      for (let h2 = 0; h2 < N; h2++) {
        const v = state.cells[c][h2];
        if (h2 !== h && v >= 0) mask &= ~(1 << v);
      }
    }
    return mask;
  }
  function duplicates() {
    const dup = new Set();
    for (let c = 0; c < N; c++) {
      for (let h = 0; h < N; h++) {
        const v = state.cells[c][h];
        if (v < 0) continue;
        for (let h2 = h + 1; h2 < N; h2++) if (state.cells[c][h2] === v) { dup.add(`${c}:${h}`); dup.add(`${c}:${h2}`); }
      }
    }
    return dup;
  }

  function renderGrid() {
    const table = $('grid');
    const hadFocus = table.contains(document.activeElement);
    const dup = duplicates();
    let html = '<thead><tr><th class="corner" scope="col"><span class="sr-only">속성</span></th>';
    for (let h = 0; h < N; h++) html += `<th scope="col" class="house-head" data-h="${h}">${HOUSE_SVG}<span>집 ${h + 1}</span></th>`;
    html += '</tr></thead><tbody>';
    for (let c = 0; c < N; c++) {
      const cat = CATEGORIES[c];
      html += `<tr data-c="${c}"><th scope="row" class="row-head" data-cat="${cat.key}">${esc(cat.name)}</th>`;
      for (let h = 0; h < N; h++) {
        const v = state.cells[c][h];
        const id = `${c}:${h}`;
        const cls = ['cell'];
        let inner, aria;
        if (v >= 0) {
          cls.push('is-set');
          inner = `<span class="cell-value">${iconHTML(c, v)}<span class="cell-label">${esc(shortOf(c, v))}</span></span>`;
          aria = `집 ${h + 1} ${cat.name}: ${labelOf(c, v)} 확정`;
        } else {
          const mask = candidates(c, h);
          const left = [];
          inner = '<span class="cands">';
          for (let i = 0; i < N; i++) {
            const on = !!(mask & (1 << i));
            if (on) left.push(labelOf(c, i));
            inner += `<span class="cand${on ? '' : ' off'}">${iconHTML(c, i)}</span>`;
          }
          inner += '</span>';
          if (left.length === 1) cls.push('is-single');
          if (left.length === 0) cls.push('is-empty');
          aria = `집 ${h + 1} ${cat.name}: 후보 ${left.length ? left.join(', ') : '없음'}`;
        }
        if (dup.has(id)) cls.push('is-dup');
        if (marks.wrong.has(id)) cls.push('is-wrong');
        if (marks.wrongElim.has(id)) cls.push('is-wrong-elim');
        if (marks.hint.has(id)) cls.push('is-hint');
        const tab = c === active.c && h === active.h ? 0 : -1;
        html += `<td><button type="button" class="${cls.join(' ')}" data-c="${c}" data-h="${h}" tabindex="${tab}" aria-label="${esc(aria)}">${inner}</button></td>`;
      }
      html += '</tr>';
    }
    html += '</tbody>';
    table.innerHTML = html;
    if (hadFocus && $('picker').hidden) focusCell(active.c, active.h);
  }

  function cellButton(c, h) {
    return $('grid').querySelector(`.cell[data-c="${c}"][data-h="${h}"]`);
  }
  function focusCell(c, h) {
    active = { c, h };
    $('grid').querySelectorAll('.cell').forEach((b) => { b.tabIndex = -1; });
    const btn = cellButton(c, h);
    if (btn) { btn.tabIndex = 0; btn.focus({ preventScroll: false }); }
  }

  function setCell(c, h, i) {
    state.cells[c][h] = state.cells[c][h] === i ? -1 : i;
    if (state.cells[c][h] >= 0) state.elim[c][h] &= ~(1 << i);
    commit();
  }
  function clearCell(c, h) {
    if (state.cells[c][h] >= 0) state.cells[c][h] = -1;
    else if (state.elim[c][h]) state.elim[c][h] = 0;
    else return;
    commit();
  }
  function toggleElim(c, h, i) {
    state.elim[c][h] ^= 1 << i;
    if (state.cells[c][h] === i && state.elim[c][h] & (1 << i)) state.cells[c][h] = -1;
    commit();
  }

  function isGridFilled() {
    return state.cells.every((r) => r.every((v) => v >= 0));
  }
  function isGridCorrect() {
    return state.cells.every((r, c) => r.every((v, h) => v === puzzle.solution[c][h]));
  }
  function checkGridComplete() {
    const ok = isGridCorrect();
    if (ok && !completeNotified && !state.solved) toast('표를 완성했어요! 이제 수수께끼에 답해 보세요.');
    completeNotified = ok;
  }

  function updateProgress() {
    const filled = state.cells.reduce((s, r) => s + r.filter((v) => v >= 0).length, 0);
    $('grid-progress').textContent = `확정 ${filled} / ${N * N}칸`;
  }

  /* ---------- 후보 선택 팝오버 ---------- */
  const picker = $('picker');
  let pickerCell = null;

  function openPicker(c, h) {
    pickerCell = { c, h };
    active = { c, h };
    $('picker-title').textContent = `집 ${h + 1} · ${CATEGORIES[c].name}`;
    renderPicker();
    picker.hidden = false;
    positionPicker();
    const first = picker.querySelector('.pick.is-on') || picker.querySelector('.pick');
    if (first) first.focus();
  }
  function closePicker(refocus) {
    if (picker.hidden) return;
    picker.hidden = true;
    const target = pickerCell;
    pickerCell = null;
    if (refocus && target) focusCell(target.c, target.h);
  }
  function renderPicker() {
    if (!pickerCell) return;
    const { c, h } = pickerCell;
    const v = state.cells[c][h];
    let html = '';
    for (let i = 0; i < N; i++) {
      const struck = !!(state.elim[c][h] & (1 << i));
      const elsewhere = state.cells[c].findIndex((x, h2) => x === i && h2 !== h);
      const note = elsewhere >= 0 ? `<small>집 ${elsewhere + 1}에 확정됨</small>` : '';
      html += `<li>
        <button type="button" class="pick${v === i ? ' is-on' : ''}${struck ? ' is-struck' : ''}" data-i="${i}" aria-pressed="${v === i}">
          ${iconHTML(c, i)}<span class="pick-label">${esc(labelOf(c, i))}${note}</span><kbd>${i + 1}</kbd>
        </button>
        <button type="button" class="pick-x${struck ? ' is-struck' : ''}" data-i="${i}" aria-pressed="${struck}"
          aria-label="${esc(labelOf(c, i))} ${struck ? '후보 되살리기' : '후보에서 지우기'}" title="${struck ? '되살리기' : '후보 지우기'}">
          ${struck
            ? '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>'
            : '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>'}
        </button></li>`;
    }
    $('picker-list').innerHTML = html;
  }
  function positionPicker() {
    if (!pickerCell) return;
    if (window.matchMedia('(max-width: 640px)').matches) {
      picker.style.left = picker.style.top = '';
      return;
    }
    const btn = cellButton(pickerCell.c, pickerCell.h);
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const pw = picker.offsetWidth, ph = picker.offsetHeight;
    let left = r.left + r.width / 2 - pw / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - pw - 8));
    let top = r.bottom + 8;
    if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 8);
    picker.style.left = `${left + window.scrollX}px`;
    picker.style.top = `${top + window.scrollY}px`;
  }

  picker.addEventListener('click', (e) => {
    if (!pickerCell) return;
    const { c, h } = pickerCell;
    const pick = e.target.closest('.pick');
    const x = e.target.closest('.pick-x');
    if (pick) {
      setCell(c, h, +pick.dataset.i);
      closePicker(true);
    } else if (x) {
      const i = +x.dataset.i;
      toggleElim(c, h, i);
      renderPicker();
      const again = picker.querySelector(`.pick-x[data-i="${i}"]`);
      if (again) again.focus();
    }
  });
  $('picker-close').addEventListener('click', () => closePicker(true));
  $('picker-clear').addEventListener('click', () => {
    if (!pickerCell) return;
    const { c, h } = pickerCell;
    state.cells[c][h] = -1;
    state.elim[c][h] = 0;
    commit();
    closePicker(true);
  });
  // 키보드로 팝오버 밖(다른 칸 등)으로 나가면 닫아서, 오래된 팝오버가 남지 않게 합니다.
  picker.addEventListener('focusout', (e) => {
    if (e.relatedTarget && !picker.contains(e.relatedTarget)) closePicker(false);
  });
  picker.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closePicker(true); return; }
    const m = /^(?:Digit|Numpad)([1-5])$/.exec(e.code);
    if (m && pickerCell && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const i = +m[1] - 1;
      const { c, h } = pickerCell;
      if (e.shiftKey) { toggleElim(c, h, i); renderPicker(); }
      else { setCell(c, h, i); closePicker(true); }
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!picker.hidden && !picker.contains(e.target) && !e.target.closest('.cell')) closePicker(false);
  });
  window.addEventListener('resize', positionPicker);

  /* ---------- 표 이벤트 ---------- */
  $('grid').addEventListener('click', (e) => {
    const btn = e.target.closest('.cell');
    if (!btn) return;
    const c = +btn.dataset.c, h = +btn.dataset.h;
    if (!picker.hidden && pickerCell && pickerCell.c === c && pickerCell.h === h) { closePicker(true); return; }
    focusCell(c, h);
    openPicker(c, h);
  });
  $('grid').addEventListener('keydown', (e) => {
    const btn = e.target.closest('.cell');
    if (!btn || e.ctrlKey || e.metaKey || e.altKey) return;
    let c = +btn.dataset.c, h = +btn.dataset.h;
    const moves = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
    if (moves[e.key]) {
      e.preventDefault();
      c = Math.max(0, Math.min(N - 1, c + moves[e.key][0]));
      h = Math.max(0, Math.min(N - 1, h + moves[e.key][1]));
      focusCell(c, h);
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); clearCell(c, h); return; }
    const m = /^(?:Digit|Numpad)([1-5])$/.exec(e.code);
    if (m) {
      e.preventDefault();
      active = { c, h };
      if (e.shiftKey) toggleElim(c, h, +m[1] - 1);
      else setCell(c, h, +m[1] - 1);
      focusCell(c, h);
    }
  });

  /* ================================================================ *
   * 단서
   * ================================================================ */
  function clueStatus(cl) {
    if (!store.settings.checkClues || cl.rule === null || cl.text.trim() !== (cl.orig || '').trim()) return '';
    const s = E.evalRule(puzzle.rules[cl.rule], state.cells);
    return s === 'unknown' ? '' : s;
  }

  function renderClues() {
    const list = $('clue-list');
    list.textContent = '';
    state.clues.forEach((cl, idx) => {
      const li = document.createElement('li');
      li.className = 'clue' + (cl.checked ? ' is-checked' : '');
      li.dataset.id = cl.id;

      const num = document.createElement('span');
      num.className = 'clue-num';
      num.textContent = idx + 1;

      const box = document.createElement('input');
      box.type = 'checkbox';
      box.className = 'clue-check';
      box.checked = cl.checked;
      box.setAttribute('aria-label', `단서 ${idx + 1} 사용 완료 표시`);

      const ta = document.createElement('textarea');
      ta.className = 'clue-text';
      ta.rows = 1;
      ta.value = cl.text;
      ta.placeholder = '새 단서를 입력하세요';
      ta.setAttribute('aria-label', `단서 ${idx + 1} 내용`);

      const status = document.createElement('span');
      status.className = 'clue-status sr-only';
      num.appendChild(status);

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'clue-del';
      del.setAttribute('aria-label', `단서 ${idx + 1} 삭제`);
      del.title = '삭제';
      del.innerHTML = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

      li.append(num, box, ta, del);
      list.appendChild(li);
    });
    autosizeAll(); // 모든 항목을 넣은 뒤(스크롤바가 생긴 뒤) 높이를 맞춥니다.
    updateClueStatus();
  }

  function autosize(ta) {
    ta.style.height = 'auto';
    ta.style.height = ta.scrollHeight + 'px';
  }
  function autosizeAll() {
    $('clue-list').querySelectorAll('.clue-text').forEach(autosize);
  }
  // 글꼴이 늦게 로드되거나 폭이 바뀌면 줄바꿈이 달라지므로 높이를 다시 맞춥니다.
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(autosizeAll);
  if (window.ResizeObserver) {
    let lastWidth = 0;
    new ResizeObserver((entries) => {
      const w = entries[0].contentRect.width;
      if (Math.abs(w - lastWidth) > 1) { lastWidth = w; autosizeAll(); }
    }).observe($('clue-list'));
  }

  function updateClueStatus() {
    const items = $('clue-list').children;
    state.clues.forEach((cl, idx) => {
      const li = items[idx];
      if (!li) return;
      const s = clueStatus(cl);
      const el = li.querySelector('.clue-status');
      li.classList.toggle('is-ok', s === 'ok');
      li.classList.toggle('is-bad', s === 'bad');
      li.classList.toggle('is-custom', cl.rule === null || cl.text.trim() !== (cl.orig || '').trim());
      li.classList.toggle('is-hint', marks.hintClue === cl.id);
      el.textContent = s === 'ok' ? '(표와 맞음)' : s === 'bad' ? '(표와 모순)' : '';
      li.querySelector('.clue-num').title = s === 'ok' ? '표와 맞아요' : s === 'bad' ? '표와 모순돼요' : '';
    });
    const done = state.clues.filter((c) => c.checked).length;
    const bad = state.clues.filter((c) => clueStatus(c) === 'bad').length;
    $('clue-progress').textContent = `${done} / ${state.clues.length}개 사용` + (bad ? ` · 모순 ${bad}개` : '');
  }

  const clueList = $('clue-list');
  const clueIndex = (el) => state.clues.findIndex((c) => c.id === el.closest('.clue').dataset.id);

  clueList.addEventListener('change', (e) => {
    const idx = clueIndex(e.target);
    if (idx < 0) return;
    if (e.target.classList.contains('clue-check')) {
      state.clues[idx].checked = e.target.checked;
      e.target.closest('.clue').classList.toggle('is-checked', e.target.checked);
      commit();
    } else if (e.target.classList.contains('clue-text')) {
      recordHistory();
      persist();
    }
  });
  clueList.addEventListener('input', (e) => {
    if (!e.target.classList.contains('clue-text')) return;
    const idx = clueIndex(e.target);
    if (idx < 0) return;
    state.clues[idx].text = e.target.value;
    autosize(e.target);
    updateClueStatus();
    persist();
  });
  clueList.addEventListener('click', (e) => {
    const del = e.target.closest('.clue-del');
    if (!del) return;
    const idx = clueIndex(del);
    if (idx < 0) return;
    state.clues.splice(idx, 1);
    commit({ clues: true });
    const next = clueList.children[Math.min(idx, clueList.children.length - 1)];
    (next ? next.querySelector('.clue-del') : $('add-clue')).focus();
  });

  // 단서에 마우스를 올리면 관련 속성 줄과 확정된 칸을 강조
  function highlightClue(li) {
    clearClueHighlight();
    if (!li) return;
    const cl = state.clues.find((c) => c.id === li.dataset.id);
    if (!cl || cl.rule === null) return;
    const r = puzzle.rules[cl.rule];
    const refs = r.t === 'pos' ? [r.a] : [r.a, r.b];
    refs.forEach(([c, i]) => {
      const row = $('grid').querySelector(`tr[data-c="${c}"]`);
      if (row) row.classList.add('is-related');
      const h = state.cells[c].indexOf(i);
      const btn = h >= 0 && cellButton(c, h);
      if (btn) btn.classList.add('is-related');
    });
  }
  function clearClueHighlight() {
    $('grid').querySelectorAll('.is-related').forEach((el) => el.classList.remove('is-related'));
  }
  clueList.addEventListener('mouseover', (e) => highlightClue(e.target.closest('.clue')));
  clueList.addEventListener('mouseleave', clearClueHighlight);
  clueList.addEventListener('focusin', (e) => highlightClue(e.target.closest('.clue')));
  clueList.addEventListener('focusout', clearClueHighlight);

  $('add-clue').addEventListener('click', () => {
    state.clues.push({ id: uid(), text: '', orig: null, rule: null, checked: false });
    commit({ clues: true });
    clueList.lastElementChild.querySelector('textarea').focus();
  });

  const notes = $('notes');
  notes.addEventListener('input', () => { state.notes = notes.value; persist(); });
  notes.addEventListener('change', () => { recordHistory(); persist(); });

  /* ================================================================ *
   * 수수께끼
   * ================================================================ */
  function renderQuestion() {
    $('question-title').textContent = puzzle.question.text;
    const wrap = $('answer-buttons');
    wrap.textContent = '';
    const correct = puzzle.solution[puzzle.question.c].indexOf(puzzle.question.i);
    for (let h = 0; h < N; h++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'answer-btn' + (state.answered && h === correct ? ' is-correct' : '');
      b.dataset.h = h;
      b.innerHTML = `${HOUSE_SVG}<span>${h + 1}번 집</span>`;
      wrap.appendChild(b);
    }
    const res = $('answer-result');
    res.textContent = state.answered ? `정답: ${correct + 1}번 집` : '';
    res.className = 'answer-result' + (state.answered ? ' is-ok' : '');
  }

  function answerSummary(h) {
    const nation = labelOf(1, puzzle.solution[1][h]);
    return `${h + 1}번 집 — ${E.josa(nation, '이', '가')} 살고 있어요.`;
  }

  $('answer-buttons').addEventListener('click', (e) => {
    const btn = e.target.closest('.answer-btn');
    if (!btn) return;
    const h = +btn.dataset.h;
    const res = $('answer-result');
    const setResult = (text, kind) => { res.textContent = text; res.className = `answer-result is-${kind}`; };
    if (!isGridFilled()) {
      setResult('표를 모두 채운 후에 정답을 확인해주세요.', 'warn');
      return;
    }
    const correct = puzzle.solution[puzzle.question.c].indexOf(puzzle.question.i);
    if (h !== correct) {
      setResult('틀렸습니다. 다시 생각해보세요.', 'bad');
      btn.classList.remove('shake');
      void btn.offsetWidth;
      btn.classList.add('shake');
      return;
    }
    state.answered = true;
    $('answer-buttons').querySelectorAll('.answer-btn').forEach((b) => b.classList.toggle('is-correct', +b.dataset.h === correct));
    const wrong = countWrong().wrong.size;
    if (wrong) {
      setResult(`정답입니다! 다만 표에 정답과 다른 칸이 ${wrong}개 있어요. ‘채점하기’로 확인해 보세요.`, 'ok');
      persist();
      return;
    }
    setResult(`정답입니다! ${answerSummary(h)}`, 'ok');
    const first = !state.solved;
    state.solved = true;
    persist();
    if (first) showWin();
  });

  /* ================================================================ *
   * 채점 · 힌트
   * ================================================================ */
  function countWrong() {
    const wrong = new Set(), wrongElim = new Set();
    let filled = 0;
    for (let c = 0; c < N; c++) for (let h = 0; h < N; h++) {
      const v = state.cells[c][h], sol = puzzle.solution[c][h];
      if (v >= 0) { filled++; if (v !== sol) wrong.add(`${c}:${h}`); }
      else if (state.elim[c][h] & (1 << sol)) wrongElim.add(`${c}:${h}`);
    }
    return { wrong, wrongElim, filled };
  }

  $('grade-btn').addEventListener('click', () => {
    const { wrong, wrongElim, filled } = countWrong();
    hideHint();
    marks.wrong = wrong;
    marks.wrongElim = wrongElim;
    renderGrid();
    if (!filled && !wrongElim.size) { toast('아직 확정한 칸이 없어요.'); return; }
    const parts = [];
    if (filled) parts.push(wrong.size ? `확정한 ${filled}칸 중 ${wrong.size}칸이 틀렸어요` : `확정한 ${filled}칸은 모두 맞아요`);
    if (wrongElim.size) parts.push(`정답을 후보에서 지운 칸이 ${wrongElim.size}개 있어요`);
    toast(parts.join(' · ') + (wrong.size || wrongElim.size ? '. 빨간 칸을 살펴보세요.' : ' 👍'));
  });

  function boardDomains() {
    return state.cells.map((row, c) => row.map((v, h) => (v >= 0 ? 1 << v : candidates(c, h))));
  }
  function clueNumberOf(ruleIdx) {
    const idx = state.clues.findIndex((c) => c.rule === ruleIdx);
    return idx >= 0 ? { n: idx + 1, id: state.clues[idx].id } : null;
  }
  function describeRemovals(removals) {
    const byCell = new Map();
    removals.forEach(([c, h, i]) => {
      const k = `${c}:${h}`;
      if (!byCell.has(k)) byCell.set(k, { c, h, items: [] });
      byCell.get(k).items.push(labelOf(c, i));
    });
    const cells = [...byCell.values()];
    const text = cells.slice(0, 3).map(({ c, h, items }) => {
      const joined = plural(items);
      return `집 ${h + 1}의 ${E.josa(CATEGORIES[c].name, '은', '는')} ${E.josa(joined, '이', '가')} 아니에요`;
    }).join(', ');
    return text + (cells.length > 3 ? ` (외 ${cells.length - 3}칸)` : '') + '.';
  }
  function decided(removals) {
    const D = boardDomains();
    E.applyRemovals(D, removals);
    const out = [];
    const seen = new Set();
    removals.forEach(([c, h]) => {
      const k = `${c}:${h}`;
      if (seen.has(k) || state.cells[c][h] >= 0) return;
      seen.add(k);
      if (E.bitCount(D[c][h]) === 1) out.push(`집 ${h + 1}의 ${E.josa(CATEGORIES[c].name, '은', '는')} ${labelOf(c, E.onlyBit(D[c][h]))}`);
    });
    return out;
  }

  function showHint(h) {
    pendingHint = h;
    marks.hint = new Set((h.cells || []).map(([c, hh]) => `${c}:${hh}`));
    marks.hintClue = h.clueId || null;
    $('hint-title').textContent = h.title;
    $('hint-message').textContent = h.message;
    $('hint-apply').hidden = !h.apply;
    $('hint-apply').textContent = h.applyLabel || '적용하기';
    $('hint-box').hidden = false;
    renderGrid();
    updateClueStatus();
    if (h.clueId) {
      const li = [...clueList.children].find((el) => el.dataset.id === h.clueId);
      if (li) li.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }
  function hideHint() {
    pendingHint = null;
    const box = $('hint-box');
    if (box) box.hidden = true;
  }

  function findHint() {
    const sol = puzzle.solution;
    // 1) 틀린 확정
    for (let c = 0; c < N; c++) for (let h = 0; h < N; h++) {
      const v = state.cells[c][h];
      if (v >= 0 && v !== sol[c][h]) {
        return {
          title: '잘못 확정한 칸이 있어요',
          message: `집 ${h + 1}의 ${CATEGORIES[c].name} 칸(${labelOf(c, v)})이 정답과 달라요. 어떤 단서와 부딪히는지 다시 살펴보세요.`,
          cells: [[c, h]],
          applyLabel: '칸 비우기',
          apply: () => { state.cells[c][h] = -1; commit(); },
        };
      }
    }
    // 2) 정답을 후보에서 지운 칸
    for (let c = 0; c < N; c++) for (let h = 0; h < N; h++) {
      if (state.cells[c][h] < 0 && state.elim[c][h] & (1 << sol[c][h])) {
        return {
          title: '지운 후보를 다시 보세요',
          message: `집 ${h + 1}의 ${CATEGORIES[c].name} 칸에서 지운 후보 가운데 정답이 있어요.`,
          cells: [[c, h]],
          applyLabel: '후보 되살리기',
          apply: () => { state.elim[c][h] = 0; commit(); },
        };
      }
    }
    if (isGridCorrect()) return { title: '표가 완성됐어요', message: '이제 수수께끼에 답해 보세요!' };
    // 3) 후보가 하나만 남은 칸
    for (let c = 0; c < N; c++) for (let h = 0; h < N; h++) {
      if (state.cells[c][h] >= 0) continue;
      const m = candidates(c, h);
      if (E.bitCount(m) === 1) {
        const i = E.onlyBit(m);
        return {
          title: '후보가 하나 남은 칸',
          message: `집 ${h + 1}의 ${CATEGORIES[c].name} 칸에는 ${labelOf(c, i)}만 남았어요. 확정해 볼까요?`,
          cells: [[c, h]],
          applyLabel: `${ro(labelOf(c, i))} 확정`,
          apply: () => setCell(c, h, i),
        };
      }
    }
    // 4) 다음 논리 한 걸음
    const D = boardDomains();
    const step = E.nextStep(D, puzzle.rules);
    if (step) {
      const cells = step.removals.map(([c, h]) => [c, h]);
      const elim = () => {
        step.removals.forEach(([c, h, i]) => { if (state.cells[c][h] < 0) state.elim[c][h] |= 1 << i; });
        commit();
      };
      const result = decided(step.removals);
      const tail = result.length ? ` 그러면 ${ro(result.join(', '))} 정해져요!` : '';
      if (step.kind === 'rule') {
        const ref = clueNumberOf(step.rule);
        const head = ref ? `단서 ${ref.n}` : '원래 단서';
        const rule = puzzle.rules[step.rule];
        if (rule.t === 'pos' && state.cells[rule.a[0]][rule.p] < 0) {
          const [c, i] = rule.a;
          const it = labelOf(c, i);
          return {
            title: `${head}을 살펴보세요`,
            message: `“${rule.text}” — 그러니 집 ${rule.p + 1}의 ${E.josa(CATEGORIES[c].name, '은', '는')} ${E.josa(it, '이에요', '예요')}.`,
            cells: [[c, rule.p]], clueId: ref && ref.id, applyLabel: `${ro(it)} 확정`, apply: () => setCell(c, rule.p, i),
          };
        }
        return {
          title: `${head}을 살펴보세요`,
          message: `“${puzzle.rules[step.rule].text}” — ${describeRemovals(step.removals)}${tail}`,
          cells, clueId: ref && ref.id, applyLabel: '후보에서 지우기', apply: elim,
        };
      }
      if (step.kind === 'naked') {
        const [c, h] = step.cell;
        const it = labelOf(c, step.item);
        return {
          title: '확정한 칸을 활용하세요',
          message: `집 ${h + 1}의 ${E.josa(CATEGORIES[c].name, '은', '는')} ${E.josa(it, '이에요', '예요')}. 같은 항목은 한 번만 나오니 다른 집에서는 ${E.josa(it, '을', '를')} 지울 수 있어요.`,
          cells: [step.cell, ...cells], applyLabel: '후보에서 지우기', apply: elim,
        };
      }
      const [c, h] = step.cell;
      const it = labelOf(c, step.item);
      return {
        title: '들어갈 곳이 한 곳뿐인 항목',
        message: `${CATEGORIES[c].name} 줄에서 ${E.josa(it, '이', '가')} 들어갈 수 있는 집은 집 ${h + 1}뿐이에요.`,
        cells: [step.cell], applyLabel: `${ro(it)} 확정`, apply: () => setCell(c, h, step.item),
      };
    }
    // 5) 논리만으로 막힘 → 한 칸 공개
    let best = null, bestCount = 99;
    for (let c = 0; c < N; c++) for (let h = 0; h < N; h++) {
      if (state.cells[c][h] >= 0) continue;
      const n = E.bitCount(candidates(c, h));
      if (n < bestCount) { best = [c, h]; bestCount = n; }
    }
    if (!best) return { title: '힌트 없음', message: '더 알려 줄 것이 없어요.' };
    const [c, h] = best;
    const it = labelOf(c, sol[c][h]);
    return {
      title: '가정이 필요한 단계예요',
      message: `단서 하나만으로는 더 지울 후보가 없어요. 이럴 땐 하나를 가정해 보고, 모순이 생기면 되돌아가는 방법(백트래킹)을 써요. 이번엔 정답을 알려 줄게요: 집 ${h + 1}의 ${E.josa(CATEGORIES[c].name, '은', '는')} ${E.josa(it, '이에요', '예요')}.`,
      cells: [best], applyLabel: `${ro(it)} 확정`, apply: () => setCell(c, h, sol[c][h]),
    };
  }

  $('hint-btn').addEventListener('click', () => {
    closePicker(false);
    const h = findHint();
    state.hints += 1;
    persist();
    showHint(h);
  });
  $('hint-apply').addEventListener('click', () => {
    const h = pendingHint;
    if (h && h.apply) h.apply();
    hideHint();
  });
  $('hint-close').addEventListener('click', () => { clearMarks(); renderGrid(); updateClueStatus(); });

  /* ================================================================ *
   * 툴바 · 메뉴
   * ================================================================ */
  $('undo-btn').addEventListener('click', undo);
  $('redo-btn').addEventListener('click', redo);

  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    const typing = e.target.closest('textarea, input[type="text"], input[type="number"]');
    if (typing || document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
  });

  const menu = $('menu');
  const menuBtn = $('menu-btn');
  function toggleMenu(open) {
    const show = open !== undefined ? open : menu.hidden;
    menu.hidden = !show;
    menuBtn.setAttribute('aria-expanded', String(show));
    if (show) menu.querySelector('[role="menuitem"]').focus();
  }
  menuBtn.addEventListener('click', () => toggleMenu());
  document.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !menu.contains(e.target) && !menuBtn.contains(e.target)) toggleMenu(false);
  });
  menu.addEventListener('keydown', (e) => {
    const items = [...menu.querySelectorAll('[role="menuitem"]')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { toggleMenu(false); menuBtn.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  });
  menu.addEventListener('click', (e) => {
    const item = e.target.closest('[data-action]');
    if (!item) return;
    toggleMenu(false);
    actions[item.dataset.action]();
  });

  const THEMES = ['auto', 'light', 'dark'];
  const THEME_LABEL = { auto: '자동', light: '밝게', dark: '어둡게' };
  function applyTheme() {
    const t = store.settings.theme;
    if (t === 'auto') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = t;
    $('theme-label').textContent = THEME_LABEL[t];
  }

  const actions = {
    share() {
      const url = new URL(location.href);
      url.search = '';
      url.hash = '';
      url.searchParams.set('p', key);
      const text = url.toString();
      const done = () => toast(`‘${puzzleName(desc)}’ 링크를 복사했어요.`);
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, () => window.prompt('링크를 복사하세요', text));
      else window.prompt('링크를 복사하세요', text);
    },
    print() {
      buildPrintSheet();
      window.print();
    },
    save() {
      const data = {
        app: 'einstein-puzzle', version: 2, savedAt: new Date().toISOString(),
        puzzleDesc: desc, puzzle: puzzle.kind === 'gen' ? puzzle : null, state,
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `einstein-puzzle-${key}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    load() { $('file-input').click(); },
    theme() {
      store.settings.theme = THEMES[(THEMES.indexOf(store.settings.theme) + 1) % THEMES.length];
      applyTheme();
      persist();
    },
    help() { $('help-dialog').showModal(); },
    async reset() {
      if (!(await confirmDialog('이 퍼즐의 표와 단서를 처음 상태로 되돌릴까요? 풀이 시간도 0으로 돌아갑니다.'))) return;
      state = freshState(puzzle);
      completeNotified = false;
      commit({ clues: true });
      renderAll();
      toast('처음 상태로 되돌렸어요. 표와 단서는 되돌리기(Ctrl+Z)로 복구할 수 있어요.');
    },
  };

  $('file-input').addEventListener('change', (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let data;
      try { data = JSON.parse(reader.result); } catch (err) { toast('파일을 읽는 중 오류가 발생했습니다.'); return; }
      if (data && data.version === 2 && data.state && data.puzzleDesc) {
        const d = data.puzzleDesc.kind === 'classic' ? { kind: 'classic' } : descFromParam(`${data.puzzleDesc.difficulty}-${data.puzzleDesc.seed}`);
        if (!d) { toast('잘못된 파일 형식입니다.'); return; }
        const p = d.kind === 'gen' ? validPuzzle(data.puzzle) : null;
        store.states[puzzleKey(d)] = { s: data.state, p: p || undefined, t: Date.now() };
        openPuzzle(d);
        toast(`‘${puzzleName(d)}’ 진행 상황을 불러왔어요.`);
      } else if (data && Array.isArray(data.clues) && Array.isArray(data.cells)) {
        store.states.classic = { s: stateFromV1(data.clues, data.cells), t: Date.now() };
        openPuzzle({ kind: 'classic' });
        toast('이전 버전 파일을 불러왔어요.');
      } else {
        toast('잘못된 파일 형식입니다.');
      }
    };
    reader.readAsText(file);
  });

  /* ---------- 새 퍼즐 ---------- */
  const puzzleDialog = $('puzzle-dialog');
  const puzzleForm = $('puzzle-form');
  function syncSeedField() {
    const kind = puzzleForm.elements.kind.value;
    $('seed-field').classList.toggle('is-disabled', kind === 'classic');
    $('seed-input').disabled = kind === 'classic';
  }
  function openPuzzleDialog() {
    puzzleForm.elements.kind.value = desc.kind === 'classic' ? 'classic' : desc.difficulty;
    $('seed-input').value = '';
    syncSeedField();
    puzzleDialog.returnValue = '';
    puzzleDialog.showModal();
  }
  $('new-puzzle-btn').addEventListener('click', openPuzzleDialog);
  puzzleForm.addEventListener('change', syncSeedField);
  puzzleDialog.addEventListener('close', () => {
    if (puzzleDialog.returnValue !== 'ok') return;
    const kind = puzzleForm.elements.kind.value;
    if (kind === 'classic') { openPuzzle({ kind: 'classic' }); return; }
    let seed = parseInt($('seed-input').value, 10);
    if (!(seed >= 1 && seed <= 999999)) seed = 1 + Math.floor(Math.random() * 99999);
    const d = { kind: 'gen', difficulty: kind, seed };
    toast('퍼즐을 만드는 중…');
    setTimeout(() => {
      openPuzzle(d);
      toast(`‘${puzzleName(d)}’ 퍼즐을 시작합니다.`);
    }, 30);
  });

  /* ---------- 설정 토글 ---------- */
  $('auto-elim-toggle').addEventListener('change', (e) => {
    store.settings.autoElim = e.target.checked;
    persist();
    renderGrid();
  });
  $('check-clues-toggle').addEventListener('change', (e) => {
    store.settings.checkClues = e.target.checked;
    persist();
    updateClueStatus();
  });

  /* ---------- 대화상자 공통 ---------- */
  document.querySelectorAll('dialog').forEach((d) => {
    d.addEventListener('click', (e) => {
      if (e.target === d) d.close('cancel'); // 바깥(배경) 클릭
      if (e.target.closest('[data-close]')) d.close('cancel');
    });
  });
  function confirmDialog(message) {
    const d = $('confirm-dialog');
    $('confirm-message').textContent = message;
    d.returnValue = '';
    d.showModal();
    return new Promise((resolve) => {
      d.addEventListener('close', () => resolve(d.returnValue === 'ok'), { once: true });
    });
  }

  /* ---------- 토스트 ---------- */
  let toastTimer = null;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('is-on'), 3200);
  }

  /* ================================================================ *
   * 타이머
   * ================================================================ */
  function fmtTime(ms) {
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
  }
  function renderTimer() { $('timer').textContent = fmtTime(state.elapsed); }
  let ticks = 0;
  setInterval(() => {
    if (document.hidden || state.solved) return;
    state.elapsed += 1000;
    renderTimer();
    if (++ticks % 10 === 0) persist();
  }, 1000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });
  window.addEventListener('pagehide', persist);

  /* ================================================================ *
   * 완료 화면
   * ================================================================ */
  function showWin() {
    $('win-time').textContent = fmtTime(state.elapsed);
    $('win-hints').textContent = `${state.hints}번`;
    const correct = puzzle.solution[puzzle.question.c].indexOf(puzzle.question.i);
    $('win-detail').textContent = `‘${puzzleName(desc)}’ 퍼즐을 풀었어요. ${answerSummary(correct)}`;
    $('win-dialog').showModal();
    confetti();
  }
  $('win-next').addEventListener('click', () => { $('win-dialog').close(); openPuzzleDialog(); });

  function confetti() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cv = $('confetti');
    const ctx = cv.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    cv.width = innerWidth * dpr;
    cv.height = innerHeight * dpr;
    ctx.scale(dpr, dpr);
    const colors = ['#0b7f4f', '#f1c232', '#d9463b', '#3b78d8', '#f4f4f1', '#2b9a4a'];
    const parts = Array.from({ length: 140 }, () => ({
      x: innerWidth / 2 + (Math.random() - 0.5) * 120,
      y: innerHeight * 0.35,
      vx: (Math.random() - 0.5) * 14,
      vy: -Math.random() * 13 - 4,
      r: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      w: 6 + Math.random() * 6,
      h: 3 + Math.random() * 4,
      c: colors[Math.floor(Math.random() * colors.length)],
    }));
    const start = performance.now();
    cv.classList.add('is-on');
    (function frame(now) {
      const t = now - start;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      parts.forEach((p) => {
        p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.globalAlpha = Math.max(0, 1 - t / 2600);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      });
      if (t < 2600) requestAnimationFrame(frame);
      else { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); cv.classList.remove('is-on'); }
    })(start);
  }

  /* ================================================================ *
   * 인쇄용 학습지
   * ================================================================ */
  function buildPrintSheet() {
    const clues = state.clues.filter((c) => c.text.trim());
    let html = `<header class="ps-head">
      <div><p class="ps-eyebrow">경문고등학교 · 2학년 인공지능 기초</p><h1>추론 퍼즐 학습지</h1></div>
      <div class="ps-meta"><span>퍼즐: ${esc(puzzleName(desc))}</span><span>이름: ____________</span><span>날짜: ____________</span></div>
    </header>
    <p class="ps-rule">다섯 채의 집이 한 줄로 서 있고 집 1이 가장 왼쪽입니다. 집마다 아래 항목이 하나씩 있으며, 같은 항목은 두 번 나오지 않습니다.</p>
    <ul class="ps-items">`;
    CATEGORIES.forEach((cat) => {
      html += `<li><b>${esc(cat.name)}</b> ${cat.items.map((it) => esc(it.label)).join(', ')}</li>`;
    });
    html += `</ul><h2>단서</h2><ol class="ps-clues">${clues.map((c) => `<li>${esc(c.text)}</li>`).join('')}</ol>
      <table class="ps-grid"><thead><tr><th></th>${[1, 2, 3, 4, 5].map((h) => `<th>집 ${h}</th>`).join('')}</tr></thead><tbody>`;
    CATEGORIES.forEach((cat) => {
      html += `<tr><th>${esc(cat.name)}</th>${'<td></td>'.repeat(N)}</tr>`;
    });
    html += `</tbody></table><p class="ps-question"><b>수수께끼</b> ${esc(puzzle.question.text)} &nbsp; 답: ________ 번 집</p>`;
    $('print-sheet').innerHTML = html;
  }

  /* ================================================================ *
   * AI 풀이 시각화
   * ================================================================ */
  const ai = { mode: 'bt', iter: null, D: null, s1: 0, s2: 0, last: null, done: false, playing: false, timer: null };
  let aiCache = null;
  const AI_EXPLAIN = {
    bt: '칸을 왼쪽 위부터 차례로 채웁니다. 어떤 단서와 모순이 생기면 바로 직전 칸으로 돌아가 다른 값을 시도해요(백트래킹). 모든 경우를 따지는 것보다 훨씬 빠르지만, 여전히 많은 시도가 필요합니다.',
    cp: '먼저 단서로 지울 수 있는 후보를 모두 지웁니다(제약 전파). 그래도 정해지지 않으면 후보가 가장 적은 칸을 골라 가정하고, 모순이 나오면 되돌아가요. 사람이 퍼즐을 푸는 방식과 비슷합니다.',
  };
  const AI_STATS = { bt: ['시도한 배치', '되돌아간 횟수'], cp: ['가정(추측) 횟수', '되돌아간 횟수'] };
  const SPEED = [0, 700, 320, 120, 40, 12, 0];
  const STEPS_PER_TICK = [0, 1, 1, 1, 1, 3, 60];

  function aiReset(mode) {
    aiStop();
    ai.mode = mode;
    ai.iter = mode === 'bt' ? E.backtrackSearch(puzzle.rules) : E.propagationSearch(puzzle.rules);
    ai.D = mode === 'bt' ? emptyGrid(0) : E.fullDomains();
    ai.s1 = ai.s2 = 0;
    ai.last = null;
    ai.lastLog = null;
    ai.done = false;
    document.querySelectorAll('#ai-dialog [role="tab"]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.mode === mode)));
    $('ai-explain').textContent = AI_EXPLAIN[mode];
    $('ai-stat1-label').textContent = AI_STATS[mode][0];
    $('ai-stat2-label').textContent = AI_STATS[mode][1];
    $('ai-log').textContent = '재생 버튼을 눌러 시작하세요.';
    $('ai-log').className = 'ai-log';
    aiRender();
  }

  function aiApply(ev) {
    const where = (c, h) => `집 ${h + 1} ${CATEGORIES[c].name}`;
    let log = '', tone = '';
    switch (ev.type) {
      case 'set':
        ai.D[ev.c][ev.h] = 1 << ev.i;
        ai.s1++;
        ai.last = { c: ev.c, h: ev.h, bad: ev.bad >= 0 };
        if (ev.bad >= 0) { log = `${where(ev.c, ev.h)} = ${labelOf(ev.c, ev.i)} → 단서 ${ev.bad + 1}과 모순!`; tone = 'bad'; }
        else log = `${where(ev.c, ev.h)} = ${labelOf(ev.c, ev.i)} 시도`;
        break;
      case 'unset':
        ai.D[ev.c][ev.h] = 0;
        ai.s2++;
        ai.last = { c: ev.c, h: ev.h, bad: true };
        log = `되돌리기: ${where(ev.c, ev.h)} 칸을 비웁니다`;
        tone = 'bad';
        break;
      case 'propagate': {
        ai.D = ev.D;
        const singles = ev.D.reduce((s, r) => s + r.filter((m) => E.bitCount(m) === 1).length, 0);
        log = `제약 전파: 후보를 지워서 ${singles}칸이 확정됐어요`;
        ai.last = null;
        break;
      }
      case 'dead':
        ai.D = ev.D;
        log = '모순 발견! 후보가 하나도 없는 칸이 생겼어요';
        tone = 'bad';
        break;
      case 'guess':
        ai.D = ev.D;
        ai.s1++;
        ai.last = { c: ev.c, h: ev.h, bad: false };
        log = `가정: ${where(ev.c, ev.h)} = ${labelOf(ev.c, ev.i)}라고 해 보자`;
        break;
      case 'backtrack':
        ai.s2++;
        log = `가정(${where(ev.c, ev.h)} = ${labelOf(ev.c, ev.i)})이 틀렸어요 → 되돌아가기`;
        tone = 'bad';
        break;
      case 'solved':
        log = '완성! 모든 단서를 만족하는 배치를 찾았어요.';
        tone = 'ok';
        ai.last = null;
        break;
      default:
    }
    return { log, tone };
  }

  function aiStep(render) {
    if (ai.done) return false;
    const { value, done } = ai.iter.next();
    if (done) { ai.done = true; aiStop(); if (render) aiRender(); return false; }
    const out = aiApply(value);
    if (value.type === 'solved') { ai.done = true; aiStop(); }
    ai.lastLog = out;
    if (render) aiRender();
    return true;
  }

  function aiRender() {
    let html = '<thead><tr><th></th>' + [1, 2, 3, 4, 5].map((h) => `<th>집 ${h}</th>`).join('') + '</tr></thead><tbody>';
    for (let c = 0; c < N; c++) {
      html += `<tr><th>${esc(CATEGORIES[c].name)}</th>`;
      for (let h = 0; h < N; h++) {
        const m = ai.D[c][h];
        const n = E.bitCount(m);
        const isLast = ai.last && ai.last.c === c && ai.last.h === h;
        const cls = isLast ? (ai.last.bad ? 'is-last is-bad' : 'is-last') : '';
        let inner = '';
        if (n === 1) inner = iconHTML(c, E.onlyBit(m));
        else if (n > 1) inner = `<span class="dots" aria-label="후보 ${n}개">${'<i></i>'.repeat(n)}</span>`;
        html += `<td class="${cls}">${inner}</td>`;
      }
      html += '</tr>';
    }
    $('ai-grid').innerHTML = html + '</tbody>';
    $('ai-stat1').textContent = ai.s1.toLocaleString('ko-KR');
    $('ai-stat2').textContent = ai.s2.toLocaleString('ko-KR');
    if (ai.lastLog) {
      $('ai-log').textContent = ai.lastLog.log;
      $('ai-log').className = 'ai-log' + (ai.lastLog.tone ? ` is-${ai.lastLog.tone}` : '');
    }
    $('ai-play').textContent = ai.playing ? '⏸ 일시정지' : ai.done ? '✓ 완료' : '▶ 재생';
    $('ai-play').disabled = ai.done;
    $('ai-step').disabled = ai.done;
    $('ai-finish').disabled = ai.done;
  }

  function aiTick() {
    const lvl = +$('ai-speed').value;
    for (let k = 0; k < STEPS_PER_TICK[lvl] && ai.playing; k++) aiStep(false);
    aiRender();
    if (ai.playing) ai.timer = setTimeout(aiTick, SPEED[lvl]);
  }
  function aiPlay() {
    if (ai.done) return;
    ai.playing = !ai.playing;
    if (ai.playing) aiTick(); else aiStop();
    aiRender();
  }
  function aiStop() {
    ai.playing = false;
    clearTimeout(ai.timer);
  }
  function aiFinish() {
    aiStop();
    let guard = 0;
    while (!ai.done && guard++ < 3000000) aiStep(false);
    aiRender();
  }

  function aiComputeCompare() {
    if (aiCache && aiCache.key === key) return aiCache;
    let bt = 0, btBack = 0;
    for (const ev of E.backtrackSearch(puzzle.rules)) {
      if (ev.type === 'set') bt++;
      else if (ev.type === 'unset') btBack++;
      if (bt > 3000000) break;
    }
    let cp = 0;
    for (const ev of E.propagationSearch(puzzle.rules)) if (ev.type === 'guess') cp++;
    aiCache = { key, bt, btBack, cp };
    return aiCache;
  }
  function renderCompare() {
    const box = $('ai-compare');
    box.innerHTML = '<p class="ai-compare-loading">탐색 횟수 비교를 계산하는 중…</p>';
    setTimeout(() => {
      const r = aiComputeCompare();
      const max = 24883200000;
      const bar = (v) => Math.max(1.5, (Math.log10(v + 1) / Math.log10(max)) * 100);
      box.innerHTML = `
        <h3>얼마나 효율적일까? <small>(로그 눈금)</small></h3>
        <div class="cmp-row"><span>모든 경우 따지기</span><div class="cmp-bar"><i style="width:100%"></i></div><b>${max.toLocaleString('ko-KR')}가지</b></div>
        <div class="cmp-row"><span>① 백트래킹</span><div class="cmp-bar"><i style="width:${bar(r.bt)}%"></i></div><b>${r.bt.toLocaleString('ko-KR')}번 시도</b></div>
        <div class="cmp-row"><span>② 제약 전파</span><div class="cmp-bar"><i style="width:${bar(r.cp)}%"></i></div><b>${r.cp ? `${r.cp.toLocaleString('ko-KR')}번 가정` : '가정 없이 해결'}</b></div>
        <p class="cmp-note">${r.cp ? '제약 전파만으로는 끝까지 정해지지 않아, 몇 번의 가정이 필요한 퍼즐이에요.' : '이 퍼즐은 단서로 후보를 지우는 것만으로 끝까지 풀려요. 사람도 논리만으로 풀 수 있다는 뜻이에요.'}</p>`;
    }, 30);
  }

  $('ai-btn').addEventListener('click', () => {
    aiReset('bt');
    $('ai-dialog').showModal();
    renderCompare();
  });
  $('ai-close').addEventListener('click', () => $('ai-dialog').close());
  $('ai-dialog').addEventListener('close', aiStop);
  document.querySelectorAll('#ai-dialog [role="tab"]').forEach((t) => t.addEventListener('click', () => aiReset(t.dataset.mode)));
  $('ai-play').addEventListener('click', aiPlay);
  $('ai-step').addEventListener('click', () => { aiStop(); aiStep(true); });
  $('ai-finish').addEventListener('click', aiFinish);
  $('ai-restart').addEventListener('click', () => aiReset(ai.mode));

  /* ================================================================ *
   * 전체 그리기 · 시작
   * ================================================================ */
  function renderAll() {
    $('puzzle-label').textContent = puzzleName(desc);
    $('auto-elim-toggle').checked = store.settings.autoElim;
    $('check-clues-toggle').checked = store.settings.checkClues;
    notes.value = state.notes;
    if (state.notes) $('notes-wrap').open = true;
    renderQuestion();
    renderGrid();
    renderClues();
    updateProgress();
    renderTimer();
    updateUndoRedo();
  }

  applyTheme();
  const fromURL = descFromParam(new URLSearchParams(location.search).get('p'));
  openPuzzle(fromURL || desc);
  if (loaded.migrated) toast('이전 버전에서 진행하던 내용을 새 화면으로 옮겨 왔어요.');

  // 개발·검증용 (콘솔에서 확인)
  window.__einstein = { get state() { return state; }, get puzzle() { return puzzle; }, store };
})();

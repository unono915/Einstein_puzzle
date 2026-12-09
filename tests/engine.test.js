/*
 * 퍼즐 엔진 검증 스크립트 — `node tests/engine.test.js`
 * 클래식 퍼즐의 유일해, 생성 퍼즐의 유일해/결정성, 단서 문장, 이전 버전 호환을 확인합니다.
 */
'use strict';
const assert = require('assert');
const path = require('path');
const E = require(path.join(__dirname, '..', 'js', 'engine.js'));

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (err) { console.error(`  ✗ ${name}\n    ${err.message}`); process.exitCode = 1; }
}

const label = (c, i) => E.CATEGORIES[c].items[i].label;

console.log('클래식 퍼즐');
test('해가 정확히 하나', () => {
  assert.strictEqual(E.solveAll(E.classic().rules, 5).length, 1);
});
test('정답: 얼룩말은 4번 집, 독일인', () => {
  const sol = E.classic().solution;
  const house = sol[3].indexOf(4);
  assert.strictEqual(house, 3);
  assert.strictEqual(label(1, sol[1][house]), '독일인');
});
test('"바로 왼쪽"이 아닌 "왼쪽"으로 해석하면 해가 여러 개 (수정 근거)', () => {
  const loose = E.classic().rules.map((r) => (r.t === 'left' ? Object.assign({}, r, { t: 'before' }) : r));
  assert.ok(E.solveAll(loose, 10).length > 1);
});
test('모든 단서가 정답에서 성립', () => {
  const sol = E.classic().solution;
  const pos = sol.map((row) => { const p = []; row.forEach((it, h) => { p[it] = h; }); return p; });
  E.classic().rules.forEach((r) => assert.ok(E.holds(r, pos), r.text));
});
test('두 탐색 방식 모두 같은 정답에 도달', () => {
  const sol = E.classic().solution;
  const grid = Array.from({ length: 5 }, () => new Array(5).fill(-1));
  let steps = 0;
  for (const ev of E.backtrackSearch(E.classic().rules)) {
    steps++;
    if (ev.type === 'set') grid[ev.c][ev.h] = ev.i;
    if (ev.type === 'unset') grid[ev.c][ev.h] = -1;
  }
  assert.deepStrictEqual(grid, sol);
  let last = null;
  for (const ev of E.propagationSearch(E.classic().rules)) last = ev;
  assert.strictEqual(last.type, 'solved');
  assert.deepStrictEqual(last.D.map((row) => row.map(E.onlyBit)), sol);
  console.log(`    (백트래킹 이벤트 ${steps}개)`);
});

console.log('부분 표 평가');
test('evalRule: ok / bad / unknown', () => {
  const g = Array.from({ length: 5 }, () => new Array(5).fill(-1));
  const left = { t: 'left', a: [0, 1], b: [0, 2] };
  assert.strictEqual(E.evalRule(left, g), 'unknown');
  g[0][4] = 1; // 초록이 맨 오른쪽 → 하양이 그 오른쪽에 올 수 없음
  assert.strictEqual(E.evalRule(left, g), 'bad');
  g[0][4] = -1; g[0][2] = 1; g[0][3] = 2;
  assert.strictEqual(E.evalRule(left, g), 'ok');
});

console.log('생성 퍼즐');
const SEEDS = 150;
for (const diff of Object.keys(E.DIFFICULTIES)) {
  test(`${diff}: ${SEEDS}개 번호 모두 유일해 + 정답 일치 + 생성 300ms 이내`, () => {
    let total = 0, worst = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const t = Date.now();
      const p = E.generate(seed, diff);
      const dt = Date.now() - t;
      total += dt; worst = Math.max(worst, dt);
      assert.ok(dt < 300, `seed ${seed}: ${dt}ms`);
      const res = E.countSolutions(p.rules, 2, 1e7);
      assert.ok(res.complete, `seed ${seed}: 검증 미완료`);
      assert.strictEqual(res.sols.length, 1, `seed ${seed}`);
      assert.deepStrictEqual(res.sols[0], p.solution, `seed ${seed}`);
      if (E.DIFFICULTIES[diff].logical) assert.ok(E.solvableByLogic(p.rules), `seed ${seed} 논리 풀이 불가`);
      p.rules.forEach((r) => assert.ok(r.text && !r.text.includes('undefined'), r.text));
    }
    console.log(`    (평균 ${(total / SEEDS).toFixed(1)}ms, 최대 ${worst}ms)`);
  });
}
test('독립 솔버(순열 전수 탐색)로 교차 검증: 쉬움·보통 1~15번', () => {
  for (const diff of ['easy', 'normal']) for (let seed = 1; seed <= 15; seed++) {
    const p = E.generate(seed, diff);
    const sols = E.solveAll(p.rules, 2);
    assert.strictEqual(sols.length, 1, `${diff} ${seed}`);
    assert.deepStrictEqual(sols[0], p.solution);
  }
});
test('같은 번호 → 같은 퍼즐 (문제 번호 공유)', () => {
  assert.deepStrictEqual(E.generate(4242, 'normal'), E.generate(4242, 'normal'));
  assert.notDeepStrictEqual(E.generate(4242, 'normal').solution, E.generate(4243, 'normal').solution);
});
test('같은 번호라도 난이도가 다르면 정답표가 다름', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const sols = ['easy', 'normal', 'hard'].map((d) => JSON.stringify(E.generate(seed, d).solution));
    assert.strictEqual(new Set(sols).size, 3, `seed ${seed}`);
  }
});

console.log('문장');
test('조사 처리', () => {
  assert.strictEqual(E.josa('사람', '은', '는'), '사람은');
  assert.strictEqual(E.josa('커피', '을', '를'), '커피를');
  assert.strictEqual(E.ruleText({ t: 'same', a: [0, 0], b: [1, 0] }), '영국인은 빨간 집에 산다.');
  assert.strictEqual(E.ruleText({ t: 'pos', a: [2, 2], p: 2 }), '우유를 마시는 사람은 가운데 집에 산다.');
  assert.strictEqual(E.ruleText({ t: 'not', a: [3, 0], b: [1, 4] }), '독일인은 개를 키우지 않는다.');
});
test('샘플 단서 출력', () => {
  const p = E.generate(7, 'hard');
  p.rules.forEach((r, k) => console.log(`    ${k + 1}. [${r.t}] ${r.text}`));
  console.log(`    Q. ${p.question.text}`);
});

console.log('이전 버전 호환');
test('자유 입력 텍스트를 항목으로 매칭', () => {
  assert.strictEqual(E.matchItem(3, '얼룩말'), 4);
  assert.strictEqual(E.matchItem(3, '말'), 3);
  assert.strictEqual(E.matchItem(0, '빨간색'), 0);
  assert.strictEqual(E.matchItem(1, '노르웨이'), 3);
  assert.strictEqual(E.matchItem(2, '???'), -1);
});

console.log(`\n${passed}개 통과${process.exitCode ? ', 실패 있음' : ''}`);

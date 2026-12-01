/**
 * D-log の UI 契約テスト（DOM ID とモバイル・シェルの整合性）。
 *
 * index.html は 1 ファイル完結のため、ID の取り違えは実行時まで気づきにくい。
 * ここでは静的に次を検証する:
 *   1. ID の重複が無い
 *   2. インライン JS が参照する ID（`$('#id')` / `getElementById('id')` / `querySelector('#id')`）が実在する
 *   3. 3項目ボトムナビ（フライト / 履歴・帳票 / 管理）が揃っている
 *   4. フェーズ連動CTAが 1 フェーズ 1 つで、対象要素が実在する
 *   5. 保存ボタンはフォーム外（固定ドック）から `form="entry-form"` で送信できる
 *   6. ヘルプのボトムシートに全 `data-help` トリガーのセクションがある
 *
 * 実行: node --test tests/
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

function collectIds() {
  return Array.from(HTML.matchAll(/\sid="([^"]+)"/g), (m) => m[1]);
}

function inlineScript() {
  return Array.from(HTML.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g), (m) => m[1]).join('\n');
}

const IDS = collectIds();
const ID_SET = new Set(IDS);
const JS = inlineScript();

test('ID が重複していない', () => {
  const seen = new Set();
  const duplicated = [];
  IDS.forEach((id) => {
    if (seen.has(id)) duplicated.push(id);
    seen.add(id);
  });
  assert.deepEqual(duplicated, [], '重複ID: ' + duplicated.join(', '));
});

test('インラインJSが参照するIDはすべて実在する', () => {
  const refs = new Set();
  for (const m of JS.matchAll(/\$\(\s*'#([A-Za-z0-9_-]+)'\s*\)/g)) refs.add(m[1]);
  for (const m of JS.matchAll(/getElementById\(\s*'([A-Za-z0-9_-]+)'\s*\)/g)) refs.add(m[1]);
  for (const m of JS.matchAll(/querySelector\(\s*'#([A-Za-z0-9_-]+)'\s*\)/g)) refs.add(m[1]);
  const missing = Array.from(refs).filter((id) => !ID_SET.has(id)).sort();
  assert.deepEqual(missing, [], 'HTML に存在しないID参照: ' + missing.join(', '));
  assert.ok(refs.size > 150, 'ID参照が少なすぎます（抽出ミスの疑い）: ' + refs.size);
});

test('ボトムナビは3項目（フライト / 履歴・帳票 / 管理）', () => {
  const nav = HTML.match(/<nav id="bottom-nav"[\s\S]*?<\/nav>/);
  assert.ok(nav, 'ボトムナビがありません');
  const tabs = Array.from(nav[0].matchAll(/data-tab="([a-z]+)"/g), (m) => m[1]);
  assert.deepEqual(tabs, ['entry', 'log', 'fleet']);
  assert.match(nav[0], /フライト/);
  assert.match(nav[0], /履歴・帳票/);
  assert.match(nav[0], /管理/);
});

test('固定ドックはフェーズごとにCTAを1つだけ持つ', () => {
  const dock = HTML.match(/<div id="bottom-dock"[\s\S]*?<nav id="bottom-nav"/);
  assert.ok(dock, '固定ドックがありません');
  const ctaBlock = dock[0];
  ['btn-run-all', 'btn-save-preflight', 'save-btn'].forEach((id) => {
    assert.ok(ctaBlock.includes('id="' + id + '"'), id + ' が固定ドックにありません');
  });
  // 初期表示では STEP1 のCTAだけを表示する（他は hidden 属性）
  assert.ok(!/id="btn-run-all"[^>]*\shidden/.test(ctaBlock), 'STEP1のCTAが初期状態で非表示です');
  assert.ok(/id="btn-save-preflight"[^>]*\shidden/.test(ctaBlock), 'STEP2のCTAが初期状態で表示されています');
  assert.ok(/id="save-btn"[^>]*\shidden/.test(ctaBlock), 'STEP3のCTAが初期状態で表示されています');
});

test('保存ボタンはフォーム外から form 属性で送信する', () => {
  const save = HTML.match(/<button id="save-btn"[^>]*>/);
  assert.ok(save, 'save-btn がありません');
  assert.match(save[0], /type="submit"/);
  assert.match(save[0], /form="entry-form"/);
  // 送信先のフォームが実在し、submit をハンドルしている
  assert.match(HTML, /<form id="entry-form"/);
  assert.match(JS, /entry-form'\)\.addEventListener\('submit'/);
});

test('ヘルプのボトムシートが全トリガーをカバーする', () => {
  assert.match(HTML, /<div id="modal-help"/);
  const sections = new Set(
    Array.from(HTML.matchAll(/data-help-section="([a-z]+)"/g), (m) => m[1])
  );
  const triggers = new Set(
    Array.from(HTML.matchAll(/data-help="([a-z]+)"/g), (m) => m[1])
  );
  assert.ok(sections.size >= 6, 'ヘルプのセクションが不足しています: ' + sections.size);
  const missing = Array.from(triggers).filter((t) => !sections.has(t));
  assert.deepEqual(missing, [], 'セクションが無いヘルプトリガー: ' + missing.join(', '));
  assert.ok(triggers.size >= 5, 'ヘルプトリガーが不足しています: ' + triggers.size);
});

test('フェーズステッパーは1フェーズだけを表示する実装になっている', () => {
  const wizard = HTML.match(/<nav id="phase-wizard"[\s\S]*?<\/nav>/);
  assert.ok(wizard, 'フェーズステッパーがありません');
  const labels = Array.from(wizard[0].matchAll(/phase-step__title">([^<]+)</g), (m) => m[1].trim());
  assert.deepEqual(labels, ['判断', '点検', '実績']);
  assert.match(JS, /function setPhaseVisibility_/);
  assert.match(JS, /function renderPhaseCta_/);
  // 進む方向は必須項目でブロックする
  assert.match(JS, /validatePhase1\(\)[\s\S]{0,400}setPhaseVisibility_\(1\)/);
});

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
 *   7. ピンチズーム可 / ステッパーはサマリーより上 / サマリーの圧縮表示
 *   8. 下余白の一元管理 / キーボード時のドック退避 / タブ別スクロール保持
 *   9. フッターのバージョン表記（静的表記を正とし、開発版番号で上書きしない）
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

test('ピンチズームを許可し、屋外視認性の 130% は維持する', () => {
  const meta = HTML.match(/<meta name="viewport" content="([^"]+)"/);
  assert.ok(meta, 'viewport メタがありません');
  assert.match(meta[1], /width=device-width/);
  assert.ok(!/user-scalable\s*=\s*no/.test(meta[1]), 'ピンチズームが禁止されています: ' + meta[1]);
  assert.ok(!/maximum-scale/.test(meta[1]), '拡大上限が設定されています: ' + meta[1]);
  assert.match(HTML, /html \{[^}]*font-size: 130%/, '屋外視認性の 130% 固定が外れています');
});

test('判断サマリーはステッパーの下にあり、フェーズ1表示中は圧縮される', () => {
  const wizardAt = HTML.indexOf('id="phase-wizard"');
  const summaryAt = HTML.indexOf('id="decision-summary"');
  assert.ok(wizardAt > 0 && summaryAt > 0, 'ステッパーまたは判断サマリーがありません');
  assert.ok(wizardAt < summaryAt, 'ステッパーは判断サマリーより上に配置してください');
  assert.match(HTML, /#decision-summary\.is-compact/);
  assert.match(JS, /function syncSummaryCompact_/);
  // ステッパー操作・フェーズ開閉・初期化のすべてで圧縮状態を同期する
  const calls = (JS.match(/syncSummaryCompact_\(\)/g) || []).length;
  assert.ok(calls >= 3, 'syncSummaryCompact_ の呼び出しが不足しています: ' + calls);
});

test('固定ドックの下余白は一箇所で管理する（二重取りしない）', () => {
  // 本文側の pb-28 と body の padding-bottom が併存すると末尾が約145px無駄に伸びる
  assert.ok(!/class="mx-auto max-w-4xl px-3 pb-28/.test(HTML), '本文側の pb-28 が残っています');
  // ドック実測 144px に対して 8.75rem(140px) では 4px 潜るため 9.25rem に広げている
  assert.match(HTML, /body \{ padding-bottom: calc\(9\.25rem \+ env\(safe-area-inset-bottom\)\); \}/);
});

test('AIコメントはチップ＋全文パネルで表示し、行クランプで切らない', () => {
  // サマリーのチップは短い要点のみ（line-clamp / overflow:hidden を持たない）
  assert.ok(!/-webkit-line-clamp/.test(HTML), 'line-clamp が残っています（AIコメントが切れます）');
  const chip = HTML.match(/<button[^>]*id="summary-ai"[^>]*>/);
  assert.ok(chip, '#summary-ai が button ではありません');
  assert.match(chip[0], /aria-controls="summary-ai-panel"/);
  assert.match(chip[0], /aria-expanded="false"/);
  assert.match(chip[0], /type="button"/);
  // 開閉対象の全文パネルと、改行を保持する本文がある
  assert.match(HTML, /<div id="summary-ai-panel"[^>]*hidden/);
  assert.match(HTML, /<p id="summary-ai-full" class="whitespace-pre-line"><\/p>/);
  // 補助である旨の注記を常時表示する
  assert.match(HTML, /AI診断は補助です。最終判断と現地確認は操縦者が行ってください。/);
  // JS 側の開閉・文言生成・再診断時のリセット
  assert.match(JS, /function setSummaryAiExpanded_\(open\)/);
  assert.match(JS, /function toggleSummaryAi_\(\)/);
  assert.match(JS, /summaryAiBtn\.addEventListener\('click', toggleSummaryAi_\)/);
  assert.match(JS, /chip\.setAttribute\('aria-expanded'/);
  assert.match(JS, /function buildAiComment\(text\)/);
  assert.match(JS, /function buildAiChipLabel\(headline\)/);
  // 新しい診断・リセットでは折りたたみに戻す（開きっぱなしの空パネルを残さない）
  const resets = (JS.match(/setSummaryAiExpanded_\(false\);/g) || []).length;
  assert.ok(resets >= 3, '折りたたみリセットが不足しています: ' + resets);
  // クリップしない（本文は高さ制限・overflow を持たない）
  const panelCss = HTML.match(/#summary-ai-panel \{[\s\S]*?\}/);
  assert.ok(panelCss, '#summary-ai-panel のスタイルがありません');
  assert.ok(!/overflow\s*:\s*hidden/.test(panelCss[0]), '全文パネルが overflow:hidden で切られます');
  assert.ok(!/max-height\s*:/.test(panelCss[0]), '全文パネルに高さ制限があります');
  // 展開時にドックへ潜らないよう下側のスクロール余白を持つ
  assert.match(panelCss[0], /scroll-margin-bottom/);
});

test('ソフトキーボード表示中は固定ドックを退避する', () => {
  assert.match(HTML, /body\.is-keyboard #bottom-dock \{ display: none; \}/);
  assert.match(JS, /function syncDockForKeyboard_/);
  assert.match(JS, /visualViewport/);
  assert.match(JS, /function bindKeyboardDock_/);
  assert.match(JS, /bindKeyboardDock_\(\);/);
});

test('タブ切替はタブごとのスクロール位置を保持する', () => {
  assert.match(JS, /var tabScrollY_ = \{\};/);
  assert.match(JS, /tabScrollY_\[activeTab_\] = window\.scrollY/);
  // 同じタブの再タップは先頭へ、別タブへは前回の位置へ戻す
  assert.match(JS, /var top = switching \? \(tabScrollY_\[name\] \|\| 0\) : 0;/);
});

test('フッターのバージョンは HTML の静的表記を正とし、開発版番号で上書きしない', () => {
  const staticVersion = HTML.match(/id="app-version">(\d+\.\d+\.\d+)</);
  assert.ok(staticVersion, '#app-version の静的表記（x.y.z）がありません');
  // モック/診断用ブートストラップの '-local' 番号をそのまま流し込むと、本番でも古い版名が出る
  assert.match(JS, /bootVersion\.indexOf\('-local'\) < 0/);
  assert.ok(
    !/\$\('#app-version'\)\.textContent = d\.version/.test(JS),
    'ブートストラップの version を無条件に反映しています'
  );
  // 開発用の -local 番号も静的表記と歩調を合わせる
  const localVersion = JS.match(/version: '(\d+\.\d+\.\d+)-local'/);
  assert.ok(localVersion, '開発用の version 定数が見つかりません');
  assert.equal(localVersion[1], staticVersion[1], 'HTML と -local のバージョンがずれています');
});

test('中止（cancelled）: 状態フィルタ・中止ダイアログ・CSV/Excel除外が揃っている', () => {
  // 絞り込みに状態セレクタ（すべて / 完了 / 飛行待機 / 中止）
  const status = HTML.match(/<select id="log-filter-status"[\s\S]*?<\/select>/);
  assert.ok(status, '#log-filter-status がありません');
  const values = Array.from(status[0].matchAll(/<option value="([^"]*)"/g), (m) => m[1]);
  assert.deepEqual(values, ['', 'completed', 'pre_flight_ready', 'cancelled']);

  // 中止ダイアログは MODAL_IDS に登録し、理由は ABORT_REASONS から描画する
  assert.match(HTML, /<div id="modal-abort"/);
  assert.match(JS, /var MODAL_IDS = \[[^\]]*'modal-abort'/);
  assert.match(JS, /function renderAbortReasons_\(\)/);
  assert.match(JS, /ABORT_REASONS\.map/);
  assert.match(JS, /abortForm\.addEventListener\('submit', handleAbortSubmit\)/);
  // DIPS の取消を促す注意書きを必ず出す（中止＝通報取消ではない）
  assert.match(HTML, /DIPSで通報済みの場合は、そちらの取消も必要です。/);

  // カードの操作は委譲ハンドラで拾う（飛行待機=中止にする / 中止=取り消す）
  assert.match(JS, /data-abort-flight-id=/);
  assert.match(JS, /data-restore-flight-id=/);
  assert.match(JS, /closest\('\[data-abort-flight-id\]'\)/);
  assert.match(JS, /closest\('\[data-restore-flight-id\]'\)/);
  assert.match(JS, /function mockCancelFlight\(payload\)/);
  assert.match(JS, /function mockRestoreFlight\(payload\)/);

  // 中止は様式1〜3の出力対象外（CSV 2種 + Excel）
  const dips = JS.match(/function mockBuildDipsCsv\(db, options\) \{[\s\S]*?\n\}/);
  assert.ok(dips, 'mockBuildDipsCsv がありません');
  assert.match(dips[0], /f\.isCancelled/, '様式1 CSV が中止を除外していません');
  const inspectionCsv = JS.match(/function mockBuildInspectionCsv\(db, options\) \{[\s\S]*?\n\}/);
  assert.ok(inspectionCsv, 'mockBuildInspectionCsv がありません');
  assert.match(inspectionCsv[0], /cancelledFlightIds/, '様式2・3 CSV が中止を除外していません');
  assert.match(JS, /function buildExcelPayloadFromFlight\(f\) \{[\s\S]{0,200}isCancelled\(f\)/);

  // 一覧の並びは 飛行待機 → 中止 → 完了
  assert.match(JS, /flightStatusRank\(a\)/);

  // 集計・統計は completed だけを数える（!isPreFlightReady だと中止が完了に混ざる）
  assert.ok(!/return !f\.isPreFlightReady/.test(JS), '中止が完了として集計されています');
  assert.match(JS, /var completed = all\.filter\(function \(f\) \{ return f\.isCompleted; \}\);/);

  // 中止した記録の中止保存は拒否する（再開→保存の取り違え防止）
  assert.match(JS, /if \(existing && isCancelled\(existing\)\)/);
});

test('「クリア」は確認ダイアログ付きで、自動保存の下書きも破棄する', () => {
  assert.match(JS, /window\.confirm\('入力中の内容をすべてクリアしますか？'\)/);
  assert.match(JS, /function handleClearForm\(\)[\s\S]{0,400}clearDraft\(\)/);
  // 予約済みのデバウンス保存（600ms）を解除しないと、クリア後に下書きが復活する
  assert.match(JS, /function clearDraft\(\)[\s\S]{0,300}clearTimeout\(state\.entry\.draftTimer\)/);
});

test('特定飛行チップは該当箇所へ移動するだけで、チェック状態を変更しない', () => {
  // サマリーのチップ行（初期は非表示）と、現場環境/周辺インフラの要点チップ
  assert.match(HTML, /<div id="summary-specific" class="hidden"[^>]*aria-label="特定飛行の該当・要確認項目"><\/div>/);
  assert.match(HTML, /<div id="env-verdict" class="verdict-chips"[^>]*><\/div>/);
  assert.match(HTML, /<div id="infra-verdict" class="verdict-chips"><\/div>/);

  // 長い判定理由は details に畳む（要点はチップで示す）
  const notes = HTML.match(/<details id="env-notes"[\s\S]*?<\/details>/);
  assert.ok(notes, '#env-notes の details がありません');
  ['env-safety-label', 'env-did-note', 'env-sun-note'].forEach((id) => {
    assert.ok(notes[0].includes('id="' + id + '"'), '#' + id + ' が折りたたみの中にありません');
  });
  assert.match(notes[0], /<summary/);

  // チップは data-verdict-jump を持ち、委譲ハンドラで該当箇所へ移動する
  assert.match(JS, /data-verdict-jump="' \+ esc\(jump\)/);
  assert.match(JS, /closest\('\[data-verdict-jump\]'\)/);
  assert.match(JS, /handleVerdictJump_\(chip\.getAttribute\('data-verdict-jump'\)\)/);

  const jumpFn = JS.match(/function handleVerdictJump_\(spec\) \{[\s\S]*?\n\}/);
  assert.ok(jumpFn, 'handleVerdictJump_ がありません');
  // 安全性の不変条件: 移動でチェック状態（該当）を書き換えない
  assert.ok(!/\.checked\s*=/.test(jumpFn[0]), 'ジャンプ処理が checked を変更しています');
  assert.ok(!/\.click\(\)/.test(jumpFn[0]), 'ジャンプ処理が click を発火しています');
  assert.match(jumpFn[0], /scrollIntoView/);
  // サマリーのチップ行にチェックボックスを置かない
  const summarySpecific = HTML.match(/<div id="summary-specific"[\s\S]*?<\/div>/);
  assert.ok(summarySpecific, '#summary-specific がありません');
  assert.ok(!/<input/.test(summarySpecific[0]), '#summary-specific に入力要素があります');
});


test('段階B: DIPS 転記モーダル・警告・コピー役割・PII非送信を固定する', () => {
  assert.match(HTML, /<div id="modal-dips"/);
  assert.match(JS, /var MODAL_IDS = \[[^\]]*'modal-dips'/);

  // 日誌カードから開く。中止レコードは転記対象外（既存仕様を維持）
  assert.match(JS, /data-dips-flight-id=/);
  assert.match(JS, /if \(!f\.isCancelled\) \{[\s\S]{0,240}data-dips-flight-id/);

  // 赤／黄の警告バナーと項目バッジ
  assert.match(JS, /function renderDipsWarnings_/);
  assert.match(JS, /DIPS転記前の警告: 赤/);
  assert.match(JS, /function dipsBadgeHtml_/);

  // コピー役割の分離（項目＝値のみ / ブロック・全体＝項目名: 値）
  assert.match(JS, /data-dips-copy=/);
  assert.match(JS, /data-dips-block-copy=/);
  assert.match(JS, /function handleDipsCopyAll_/);
  assert.match(HTML, /項目コピーは「値のみ」、ブロック／全体コピーは「項目名: 値」/);

  // 未入力のプレースホルダーを誤って貼り付けない
  assert.match(JS, /function dipsItemCopyValue\(value\) \{[\s\S]{0,200}isDipsValueEmpty_/);
  assert.match(JS, /未入力のためコピーしません/);

  // 計画名称30文字・日時 YYYY/MM/DD HH:MM
  assert.match(JS, /function countPlanNameChars/);
  assert.match(JS, /function formatDipsDateTime/);
  assert.match(JS, /countPlanNameChars\(el\.value\)/);

  // 通報語彙は段階Aの5値のみ（PMO追加制約: unnotified を使わない）
  assert.ok(!/unnotified/.test(JS), 'unnotified がインラインJSに残っています');
  assert.ok(!/unnotified/.test(HTML), 'unnotified が HTML に残っています');
  assert.match(HTML, /<option value="pending">未通報<\/option>/);

  // PII（技能証明番号・保険証券番号・連絡先）は BFF 同期bodyへ送らない
  const sync = JS.match(/function buildFlightRecordSyncBody_\(item\) \{[\s\S]*?\n\}/);
  assert.ok(sync, 'buildFlightRecordSyncBody_ がありません');
  assert.ok(!/licenseNo|policyNo|contact/.test(sync[0]), '同期bodyにPIIが混ざっています');
  assert.match(HTML, /この端末内だけ<\/strong>に保存し、BFF へは送信しません/);

  // 形状（作図結果）は端末内の飛行記録だけに置き、BFF 同期bodyには入れない
  assert.ok(!/shape/.test(sync[0]), '同期bodyに shape が入っています（BFF 0.9.0 の FlightRecordPayload は shape を持たない）');
  assert.ok(!/\.shape/.test(sync[0]), '同期bodyに .shape が入っています');
});

test('v1.12.0: 形状の地図作図UI（点＋半径・経路・多角形）の骨格を固定する', () => {
  // 地図・重ね書き・頂点一覧・操作ボタンの要素が揃っている
  ['dips-shape-map', 'dips-shape-map-tiles', 'dips-shape-overlay', 'dips-shape-vertex-list',
    'dips-shape-vertex-count', 'dips-shape-center', 'dips-shape-center-field',
    'dips-shape-zoom-in', 'dips-shape-zoom-out', 'dips-shape-zoom-level',
    'dips-shape-recenter', 'dips-shape-gps', 'dips-shape-undo',
    'dips-shape-map-note', 'dips-shape-map-empty', 'dips-shape-hint',
    'dips-shape-to-approval'].forEach((id) => {
    assert.ok(ID_SET.has(id), '#' + id + ' がありません');
  });
  assert.match(HTML, /形状・飛行範囲（地図で作図）/);
  assert.ok(!/地図上の作図UIは段階C/.test(HTML), '段階Cのプレースホルダーが残っています');
  assert.match(HTML, /<span[^>]*>国土地理院<\/span>/, '地図タイルの出典表示がありません');
  assert.match(HTML, /id="dips-shape-map"[^>]*touch-none/, '地図のドラッグで画面がスクロールしてしまいます');

  // 地図の操作は pointer イベント + 8px の閾値（タップ＝追加、ドラッグ＝移動）
  assert.match(JS, /shapeMapEl\.addEventListener\('pointerdown', handleDipsShapePointerDown_\)/);
  assert.match(JS, /shapeMapEl\.addEventListener\('pointermove', handleDipsShapePointerMove_\)/);
  assert.match(JS, /\(Math\.abs\(dx\) \+ Math\.abs\(dy\)\) > 8/);
  assert.match(JS, /function handleDipsShapeTap_\(x, y\)/);

  // 作図の作業状態はメモリのみ（保存は飛行記録の shape へ、下書き・同期bodyには入れない）
  assert.match(JS, /shapeDraft: null, shapeHistory: \[\], shapeSelected: -1, shapeDrag: null/);
  assert.ok(!/serializeDraft[\s\S]{0,400}shapeDraft/.test(JS),
    '作図中の下書きを自動保存の対象にしています');
  assert.match(JS, /center: parseDipsVertices\(p\.centerText \|\| ''\)\[0\] \|\| null/);
  assert.match(JS, /state\.dips\.shapeDraft = null;\n    state\.dips\.shapeFlightId = '';/,
    '保存後に作図の下書きを作り直していません');

  // タイルは既存の地理院タイル URL を使い回す（追加ライブラリなし）
  assert.match(JS, /var DIPS_SHAPE_MAP_LAYER_DEFAULT = 'std';/);
  assert.match(JS, /img\.src = envMapTileUrl\(layer, zoom, envMapWrapX\(tileX, zoom\), tileY\)/);
  assert.match(JS, /setDipsShapeMapNote_\('地図タイルを取得できませんでした/);
  assert.ok(!/html2canvas|leaflet|mapbox/i.test(JS.slice(JS.indexOf('function drawDipsShapeTiles_'), JS.indexOf('function writeDipsShapeInputs_'))),
    '作図地図に外部ライブラリを持ち込んでいます');

  // 承認の「面積・範囲」への転記はボタンを押したときだけ（確認ダイアログあり）
  assert.match(JS, /function handleDipsShapeToApproval_/);
  assert.match(JS, /window\.confirm\(\n    '承認 ' \+/);
  assert.match(JS, /areaText: text,/);
  assert.match(HTML, /作図結果を承認の「面積・範囲」へ転記/);

  // 通報用サマリーは形状を項目に分ける（1項目にまとめない）
  assert.ok(!/dipsItem_\('shape', /.test(JS), '形状が1項目のままです');
  assert.match(JS, /\.concat\(buildDipsShapeItems_\(f\.shape\)\)/);
});

test('v1.13.0: 形状の全画面エディタ（地図/写真切替・中心/離陸/現在地の目印）を固定する', () => {
  // 全画面（100dvh）のエディタを重ねる。DIPS 転記モーダルには要約と入口だけを置く
  assert.match(HTML, /<div id="modal-shape-editor" class="fixed inset-0 z-\[70\] hidden/);
  assert.match(HTML, /h-\[100dvh\]/);
  assert.match(JS, /var MODAL_IDS = \[[^\]]*'modal-dips', 'modal-shape-editor', 'modal-field'/);
  assert.match(HTML, /id="dips-shape-summary"/);
  assert.match(HTML, /id="dips-shape-open"/);

  // 作図に使う要素はエディタ側へ移した（ID は変えない＝既存の保存経路がそのまま使える）
  assert.match(HTML, /形状・飛行範囲（地図で作図）<\/p>\n            <p id="dips-shape-summary"/);
  assert.match(JS, /function renderDipsShapeSummary_\(\)/);
  assert.match(JS, /out\.textContent = line \|\| DIPS_SHAPE_UNSET_TEXT;/);

  // 地図の種類: 標準地図（std）を既定に、地図／写真の2択
  assert.match(HTML, /data-dips-shape-layer="std"/);
  assert.match(HTML, /data-dips-shape-layer="photo"/);
  assert.match(HTML, /aria-label="地図の種類"/);
  assert.match(JS, /var DIPS_SHAPE_MAP_LAYER_ORDER = \['std', 'photo'\];/);
  assert.match(JS, /std: \{\n    label: '標準地図',\n    url: 'https:\/\/cyberjapandata\.gsi\.go\.jp\/xyz\/std\/\{z\}\/\{x\}\/\{y\}\.png'\n  \},/);
  assert.match(JS, /function setDipsShapeMapLayer_\(layerKey\)/);
  assert.match(JS, /map\.layer = layerKey;/);
  assert.match(JS, /renderDipsShapeLayerButtons_\(map\);/);

  // 目印: 中心の十字（固定）・離陸地点のピン・現在地の点と、中心の案内
  assert.match(HTML, /id="dips-shape-takeoff-pin"/);
  assert.match(HTML, /id="dips-shape-gps-dot"/);
  assert.match(HTML, /id="dips-shape-origin-note"/);
  assert.match(HTML, /stroke="#0f172a"/);
  assert.match(JS, /function renderDipsShapeMarkers_\(map\)/);
  assert.match(JS, /離陸地点を中心に表示しています/);
  assert.match(JS, /state\.dips\.shapeMap\.gps = \{ lat: lat, lng: lng \};/);

  // 形状は3分割のセグメント（隠し select と下書きを同期）＋半径はスライダーと数値
  assert.match(HTML, /id="dips-shape-type-seg"/);
  assert.match(HTML, /data-dips-shape-seg="circle"/);
  assert.match(HTML, /<select id="dips-shape-type" class="sr-only"/);
  assert.match(JS, /function setDipsShapeType_\(type\)/);
  assert.match(JS, /function renderDipsShapeSegments_\(d\)/);
  assert.match(HTML, /id="dips-shape-radius-slider" type="range" min="0" max="1000"/);
  assert.match(JS, /function dipsShapeSliderToRadius_\(sliderValue\)/);
  assert.match(JS, /function dipsShapeRadiusToSlider_\(radiusM\)/);
  assert.match(JS, /function handleDipsShapeRadiusSlider_\(\)/);

  // 円も多角形・経路と同じ青で描く（赤は使わない）
  assert.match(JS, /fill="rgba\(29,78,216,0\.16\)" stroke="#1d4ed8"/);
  assert.ok(!/stroke="#dc2626"/.test(JS.slice(JS.indexOf('function renderDipsShapeOverlay_'), JS.indexOf('function renderDipsShapeControls_'))),
    '円だけ赤のままです');

  // 保存は DIPS の「計画情報を保存」を押す（保存経路を1本に保つ）→ 保存後にエディタを閉じる
  assert.match(HTML, /id="dips-shape-save"/);
  assert.match(JS, /function submitDipsShapeEditor_\(\)/);
  assert.match(JS, /btn\.click\(\);/);
  assert.match(JS, /closeModal\('modal-shape-editor'\);\n    renderDipsModal_\(\);/);

  // 重ねたモーダルの本文スクロールは、下のモーダルが残っている間は止めたまま
  assert.match(JS, /function hasOpenModal_\(\)/);
  assert.match(JS, /document\.body\.style\.overflow = hasOpenModal_\(\) \? 'hidden' : '';/);
  // Esc は作図エディタだけを閉じる（下の DIPS 転記は残す）
  assert.match(JS, /if \(shapeEditor && !shapeEditor\.classList\.contains\('hidden'\)\) \{\n      closeModal\('modal-shape-editor'\);\n      return;\n    \}\n    closeAllModals\(\);/);

  // タイル取得失敗時の方眼、リサイズの間引き、トーストは最前面
  assert.match(HTML, /\.shape-map-fallback \{/);
  assert.match(JS, /wrap\.classList\.toggle\('shape-map-fallback', !map\.ready\)/);
  assert.match(JS, /function scheduleDipsShapeRedraw_\(\)/);
  assert.match(JS, /window\.addEventListener\('resize', scheduleDipsShapeRedraw_\)/);
  assert.match(HTML, /<div id="toast" class="pointer-events-none fixed inset-x-0 bottom-24 z-\[90\]/);
  // 前面に出したトーストがモーダルのボタンを覆って押せなくならないよう、クリックは通す
  assert.match(JS, /el\.className = 'pointer-events-none w-full max-w-md rounded-xl px-4 py-3/);
  assert.ok(!/pointer-events-auto w-full max-w-md/.test(JS), 'トーストがモーダルのクリックを遮ります');
});

test('段階C-2a: DIPS 対応表の出典記録と公式表記の整合を固定する', () => {
  assert.equal((JS.match(/var DIPS_OPTION_MAP = \{/g) || []).length, 1,
    'DIPS_OPTION_MAP が複数箇所に定義されています');
  assert.equal((JS.match(/var DIPS_SOURCES = \{/g) || []).length, 1,
    'DIPS_SOURCES が複数箇所に定義されています');
  assert.match(JS, /retrievedAt: '2026-12-17'/);
  assert.match(JS, /status: 'unverified'/);
  assert.match(JS, /status: 'internal'/);
  assert.match(JS, /'設備メンテナンス': \{ label: '設備メンテナス'/);
  assert.match(JS, /'DID（人口集中地区）': \{ label: '人・家屋の密集地域の上空'/);
  assert.match(JS, /'01': \{ label: '航空局標準マニュアル01'/);

  // 最大飛行時間のヘルプ文言は実装（未入力は（未入力）表示）に合わせる
  assert.ok(!/未入力は「要確認」になります/.test(HTML),
    '最大飛行時間のヘルプ文言が実装と不一致です');
  assert.match(HTML, /未入力は「（未入力）」と表示します/);

  // サマリー・入力欄の項目名は「飛行高度」「飛行速度」へ整合
  assert.match(JS, /dipsItem_\('altitude', '飛行高度'/);
  assert.match(JS, /dipsItem_\('speed', '飛行速度'/);
  assert.match(HTML, /for="dips-altitude"[^>]*>飛行高度</);
  assert.match(HTML, /for="dips-speed"[^>]*>飛行速度</);
});

test('段階C: 点検整備記録の専用出力・当日現場チェック・backup PII 除去を固定する', () => {
  // P1: 点検整備記録モーダル（実施日・種別・内容必須、次回目安・実施者任意）と改造の注意喚起
  const typeSelect = HTML.match(/<select id="periodic-type"[\s\S]*?<\/select>/);
  assert.ok(typeSelect, '#periodic-type がありません');
  const typeValues = Array.from(typeSelect[0].matchAll(/<option value="([^"]+)"/g), (m) => m[1]);
  assert.deepEqual(typeValues, ['20時間定期点検', '部品交換', '修理', '改造']);
  assert.match(HTML, /id="periodic-content"/);
  assert.match(HTML, /id="periodic-nextdue"/);
  assert.match(HTML, /id="periodic-remodel-note"/);
  assert.match(JS, /function syncPeriodicTypeNote_/);
  assert.match(JS, /validateMaintenanceRecord_\(\{/);
  assert.match(JS, /type === '改造'/);

  // 一覧は MAINTENANCE_TYPES で絞り込み、20時間基準のリセットは定期点検・修理だけ
  assert.match(JS, /function renderPeriodicList\(\)[\s\S]{0,200}isMaintenanceType\(i\.type\)/);
  assert.match(JS, /if \(!isPeriodicResetType\(i\.type\)\) return;/);

  // 専用 CSV 出力（様式2・3と混ぜない）。中止飛行に紐づく記録は除外する
  assert.match(HTML, /id="btn-csv-maintenance"/);
  assert.match(JS, /function mockBuildMaintenanceCsv\(db, options\) \{[\s\S]*?cancelledFlightIds[\s\S]*?isMaintenanceType\(i\.type\)/);
  assert.match(JS, /buildMaintenanceCsv: function \(options\) \{ return mockBuildMaintenanceCsv\(mockLoad\(\), options\); \}/);
  assert.match(JS, /callLocal\('buildMaintenanceCsv', filters\)/);
  assert.match(JS, /\$\('#btn-csv-maintenance'\)\.addEventListener\('click', function \(\) \{ exportCsv\('maintenance'\); \}\);/);

  // P2(b): Phase 2 内に当日現場チェック4項目（未選択はブロック、NG は警告して保存可）
  const phase2 = HTML.match(/<details id="phase2"[\s\S]*?<\/details>/);
  assert.ok(phase2, '#phase2 がありません');
  assert.match(phase2[0], /id="field-checks"/);
  assert.match(phase2[0], /id="btn-field-all-ok"/);
  assert.match(phase2[0], /id="field-checks-warning"/);
  assert.match(JS, /function renderFieldChecks_\(\)[\s\S]{0,400}FIELD_CHECK_ITEMS\.map/);
  assert.match(JS, /data-field-check-btn/);
  assert.match(JS, /function validateFieldChecks_\(\)/);
  assert.match(JS, /function validateEntry\(\)[\s\S]{0,300}validateFieldChecks_\(\)/);
  assert.match(JS, /function validatePreflightSave\(\)[\s\S]{0,200}validateFieldChecks_\(\)/);
  assert.match(JS, /function phase2Complete_\(\)[\s\S]{0,200}validateFieldChecks_\(\)/);
  // ヘルプのボトムシートにセクションを追加している
  assert.match(HTML, /data-help-section="field-checks"/);

  // backup PII 整合: 送信前に stripBackupPii_ を通し、同期 body に実施者名を載せない
  assert.match(JS, /payload = stripBackupPii_\(collectDroneLogStorage\(\)\);/);
  const sync = JS.match(/function buildFlightRecordSyncBody_\(item\) \{[\s\S]*?\n\}/);
  assert.ok(sync, 'buildFlightRecordSyncBody_ がありません');
  assert.ok(!/inspector|licenseNo|policyNo|contact/.test(sync[0]), '同期bodyにPIIが混ざっています');
});

test('段階C-2b: マニュアル条件照合メモは表示専用で、保存・同期の対象にしない', () => {
  // 表示先: Phase 1（保存されない承認セレクタ付き）と DIPS 転記モーダル
  assert.match(HTML, /<div id="phase1-manual-memo"/);
  assert.match(HTML, /<select id="phase1-memo-approval"/);
  assert.match(HTML, /照合メモ用の承認<span[^>]*>（保存されません）<\/span>/);
  assert.match(HTML, /<div id="dips-manual-memo"/);
  // Phase 1 は折りたたみ既定（モバイルのページ全高を抑える）で、見出しに件数を出す
  assert.match(HTML, /<details id="phase1-memo-box" class="mt-1\.5">/);
  assert.match(HTML, /<summary id="phase1-memo-summary"[^>]*>マニュアル条件照合メモ（要目視確認）を開く<\/summary>/);
  assert.match(JS, /summary\.textContent = \(memo\.label \|\| MANUAL_MATCH_LABEL\) \+ ' 赤 '/);

  // 純粋ロジックは DLOG_PURE 内にあり、DOM / ストレージ / 通信に触らない
  const pure = HTML.match(/\/\* === DLOG_PURE_START === \*\/([\s\S]*?)\/\* === DLOG_PURE_END === \*\//);
  assert.ok(pure, 'DLOG_PURE ブロックがありません');
  assert.match(pure[1], /var MANUAL_MATCH_RULES = \[/);
  assert.match(pure[1], /function evaluateManualMatchMemo\(input\)/);
  const memoBlock = pure[1].slice(pure[1].indexOf('/* === 段階C-2b'));
  assert.ok(memoBlock.length > 0, '照合メモの純粋ブロックがありません');
  assert.ok(!/document\.|\$\(|localStorage|sessionStorage|fetch\(/.test(memoBlock),
    '照合メモの純粋ロジックが DOM / ストレージ / 通信に触れています');

  // 描画関数と配線（Phase 1 は renderCategoryCard、モーダルは renderDipsModal_ から呼ぶ）
  assert.match(JS, /function renderManualMatchMemo_\(host, memo\)/);
  assert.match(JS, /function renderPhase1ManualMatch_\(\)/);
  assert.match(JS, /function refreshDipsManualMatch_\(approvalId\)/);
  assert.match(JS, /renderManualMatchMemo_\(\$\('#dips-manual-memo'\), ctx\.manualMatch\);/);
  assert.match(JS, /renderPhase1ManualMatch_\(\);\n  renderDecisionSummary\(\);/);
  assert.match(JS, /phase1MemoApproval\.addEventListener\('change'/);
  assert.match(JS, /state\.entry\.memoApprovalId = this\.value \|\| '';/);
  assert.match(JS, /dipsApprovalSelect\.addEventListener\('change'[\s\S]{0,80}refreshDipsManualMatch_\(this\.value\)/);
  assert.match(JS, /buildDipsContext_[\s\S]{0,1500}manualMatch: evaluateManualMatchMemo\(/);

  // 保存・同期・下書きの対象にしない（ビルド用ペイロードと同期bodyに混ざらない）
  const payload = JS.match(/function buildPayload\(status, flightId\) \{[\s\S]*?\n\}/);
  assert.ok(payload, 'buildPayload がありません');
  assert.ok(!/manualMatch|MANUAL_MATCH|memoApprovalId/.test(payload[0]), 'buildPayload に照合メモが混ざっています');
  const syncBody = JS.match(/function buildFlightRecordSyncBody_\(item\) \{[\s\S]*?\n\}/);
  assert.ok(syncBody, 'buildFlightRecordSyncBody_ がありません');
  assert.ok(!/manualMatch|MANUAL_MATCH|memoApprovalId/.test(syncBody[0]), '同期bodyに照合メモが混ざっています');
  const draft = JS.match(/function captureDraft\(\) \{[\s\S]*?\n\}/);
  assert.ok(draft, 'captureDraft がありません');
  assert.ok(!/manualMatch|MANUAL_MATCH|memoApprovalId/.test(draft[0]), '下書きに照合メモが混ざっています');

  // 照合メモ用の承認IDは state.entry のメモリ上だけ（既定値は空文字）
  assert.match(JS, /memoApprovalId: '',/);
  assert.ok(!/localStorage[^\n]*manualMatch|manualMatch[^\n]*localStorage|lsSet\([^\n]*manualMatch/.test(JS),
    '照合メモを localStorage に保存しています');
});

test('v1.10.0: ゴミデータ削除の導線・確認・tombstone を固定する', () => {
  // 設定タブの入口とモーダル 2 種（1件確認 / まとめて整理）
  assert.match(HTML, /<button type="button" id="btn-junk-open"/);
  assert.match(HTML, /<div id="modal-delete-flight"/);
  assert.match(HTML, /<button type="button" id="btn-delete-confirm"/);
  assert.match(HTML, /<div id="modal-junk"/);
  assert.match(HTML, /<button type="button" id="btn-junk-delete-all"/);
  assert.match(HTML, /<button type="button" id="btn-junk-backup-save"/);
  // MODAL_IDS に登録され、共通の閉じる処理の対象になっている
  assert.match(JS, /var MODAL_IDS = \[[^\]]*'modal-delete-flight'[^\]]*'modal-junk'[^\]]*\];/);

  // 一覧カードの削除ボタンは data-delete-flight-id で委譲処理へ渡す
  assert.match(JS, /data-delete-flight-id="/);
  assert.match(JS, /var deleteFlightBtn = target\.closest\('\[data-delete-flight-id\]'\);/);
  assert.match(JS, /if \(deleteFlightId\) openDeleteFlightModal\(deleteFlightId\);/);
  // 完了した記録はボタンを出さない・モーダルも開かない（classifyJunkFlight_ で判定）
  assert.match(JS, /if \(classifyJunkFlight_\(f\)\) \{\n    actionButtons \+=/);
  assert.match(JS, /if \(!kind\) \{\n    toast\('完了した飛行記録は削除できません。', 'warn'\);/);

  // 削除対象の判定と tombstone は DLOG_PURE 内の純粋ロジック
  const pure = HTML.match(/\/\* === DLOG_PURE_START === \*\/([\s\S]*?)\/\* === DLOG_PURE_END === \*/);
  assert.ok(pure, 'DLOG_PURE ブロックがありません');
  ['function classifyJunkFlight_', 'function summarizeJunkFlights_', 'function parseTombstones_',
    'function mergeTombstones_', 'function addTombstone_', 'function isTombstoned_',
    'function filterTombstonedFlights_', 'function filterTombstonedInspections_'
  ].forEach((name) => assert.ok(pure[1].includes(name), 'DLOG_PURE に ' + name + ' がありません'));
  const junkBlock = pure[1].slice(pure[1].indexOf('/* ===== v1.10.0: ゴミデータ削除'));
  assert.ok(junkBlock.length > 0, 'ゴミデータ削除の純粋ブロックがありません');
  ['document.', 'localStorage', 'sessionStorage', 'fetch('].forEach((bad) => {
    assert.ok(!junkBlock.includes(bad), '純粋ロジックが ' + bad + ' に触れています');
  });

  // tombstone は専用キー（PII を含まない flightId・kind・deletedAt のみ）で保存する
  assert.match(JS, /TOMBSTONES: 'drone-log:tombstones:v1'/);
  assert.match(JS, /function mockDeleteFlight\(payload\)/);
  assert.match(JS, /saveTombstones_\(addTombstone_\(loadTombstones_\(\)/);
  // 読み込み時・バックアップ復元時に tombstone を除外・統合する
  assert.match(JS, /db\.flights = filterTombstonedFlights_\(tombstones, db\.flights \|\| \[\]\)/);
  assert.match(JS, /var mergedTombstones = mergeTombstones_\(lsGet\(LS\.TOMBSTONES\), data\[LS\.TOMBSTONES\] \|\| ''\)/);
  assert.match(JS, /stored\.flights = filterTombstonedFlights_\(mergedTombstones, stored\.flights \|\| \[\]\)/);
  // BFF の飛行記録APIへも削除を投げる（DELETE /api/flight-records/{id}）
  assert.match(JS, /function deleteFlightRecordOnBff_\(flightId\)/);
  assert.match(JS, /bffApiUrl\('\/api\/flight-records\/' \+ encodeURIComponent\(id\)\)/);
  assert.match(JS, /method: 'DELETE'/);
  // バックアップ保存は Promise を返す（整理モーダルの結果表示に使う）
  assert.match(JS, /return Promise\.resolve\(\{ ok: false, message: err\.message \}\)/);
  assert.match(JS, /var junkBackupBtn = \$\('#btn-junk-backup-save'\);/);

  // フッターのバージョン表記（現在の版は v1.11.0 の契約テストで固定する）
});

test('v1.11.0: 現場運用セット（携行ビュー・緊急時カード・打刻・DJI 競合）を固定する', () => {
  // 入口: ヘッダーの携行ビュー、フェーズ3の打刻状況と緊急時カード
  assert.match(HTML, /<button type="button" id="btn-open-field"/);
  assert.match(HTML, /<p id="stamp-status"/);
  assert.match(HTML, /<button type="button" id="btn-open-emergency"/);
  assert.match(HTML, /<p id="stamp-status" class="min-w-0 flex-1 text-sm font-semibold text-slate-600">離着陸は未打刻です。<\/p>/);

  // 4つのモーダルと必須要素
  assert.match(HTML, /<div id="modal-field"/);
  assert.match(HTML, /<select id="field-view-target"/);
  assert.match(HTML, /<div id="field-view-body"/);
  assert.match(HTML, /<button type="button" id="btn-field-emergency"/);
  assert.match(HTML, /<div id="modal-emergency"/);
  assert.match(HTML, /<p id="emergency-contact"/);
  assert.match(HTML, /<p id="emergency-source"/);
  assert.match(HTML, /<a id="emergency-contact-link" href="#"/);
  assert.match(HTML, /<ol id="emergency-steps"/);
  assert.match(HTML, /<p id="emergency-disclaimer"/);
  assert.match(HTML, /<div id="modal-stamp-confirm"/);
  assert.match(HTML, /<p id="stamp-confirm-text"/);
  assert.match(HTML, /<button type="button" id="btn-stamp-confirm"/);
  assert.match(HTML, /<div id="modal-dji-conflict"/);
  assert.match(HTML, /<div id="dji-conflict-body"/);
  assert.match(HTML, /<button type="button" id="btn-dji-keep"/);
  assert.match(HTML, /<button type="button" id="btn-dji-apply"/);
  // 閉じる操作は data-close の共通処理に乗せる
  assert.match(HTML, /data-close="modal-field"/);
  assert.match(HTML, /data-close="modal-emergency"/);
  assert.match(HTML, /data-close="modal-stamp-confirm"/);
  // ヘルプに field-ops セクションがある
  assert.match(HTML, /data-help-section="field-ops"/);
  // MODAL_IDS に4つとも登録されている
  assert.match(JS, /var MODAL_IDS = \[[^\]]*'modal-field', 'modal-emergency', 'modal-stamp-confirm', 'modal-dji-conflict'[^\]]*\];/);

  // 打刻は requestStamp_ に一本化（旧 stampNowTime は使わない）
  assert.ok(!/stampNowTime/.test(JS), '旧 stampNowTime が残っています');
  assert.match(JS, /\$\('#btn-now-takeoff'\)\.addEventListener\('click', function \(\) \{\n    requestStamp_\('takeoff'\);/);
  assert.match(JS, /\$\('#btn-now-landing'\)\.addEventListener\('click', function \(\) \{\n    requestStamp_\('landing'\);/);
  assert.match(JS, /stampConfirmBtn\.addEventListener\('click', confirmStamp_\)/);
  assert.match(JS, /djiKeepBtn\.addEventListener\('click', function \(\) \{ applyDjiConflictChoice_\('keep'\); \}\);/);
  assert.match(JS, /djiApplyBtn\.addEventListener\('click', function \(\) \{ applyDjiConflictChoice_\('apply'\); \}\);/);
  // DJI 取り込みは競合があれば確認し、無ければそのまま反映する
  assert.match(JS, /var conflicts = detectDjiConflict_\(djiFormSnapshot_\(\), log\);/);
  assert.match(JS, /if \(conflicts\.length\) \{[\s\S]{0,400}openDjiConflict_\(conflicts, log\);\n      return;/);

  // 純粋ロジックは DLOG_PURE 内（DOM・ストレージ・通信に触らない）
  const pure = HTML.match(/\/\* === DLOG_PURE_START === \*\/([\s\S]*?)\/\* === DLOG_PURE_END === \*\//);
  assert.ok(pure, 'DLOG_PURE ブロックがありません');
  ['function normalizeStampMeta_', 'function buildStampMeta_', 'function stampMetaEntries_',
    'function formatStampStatus_', 'function stampDecision_', 'function detectDjiConflict_',
    'function expiryState_', 'function expiryTone_', 'function telHref_', 'function manualTypeLabel_',
    'function buildFieldViewRows_', 'var EMERGENCY_STEPS = [', 'var EMERGENCY_DISCLAIMER ='
  ].forEach((name) => assert.ok(pure[1].includes(name), 'DLOG_PURE に ' + name + ' がありません'));

  // PII を BFF 同期 body へ持ち込まない（携行ビューは端末内の入力値だけを表示する）
  const syncBody = JS.match(/function buildFlightRecordSyncBody_\(item\) \{[\s\S]*?\n\}/);
  assert.ok(syncBody, 'buildFlightRecordSyncBody_ がありません');
  ['stampMeta', 'StampTime', 'StampAt', 'licenseNo', 'policyNo', 'emergencyContact'].forEach((key) => {
    assert.ok(!syncBody[0].includes(key), '同期bodyに ' + key + ' が混ざっています');
  });
  // 下書きには打刻メタを入れない（携行ビュー/緊急時カードの表示は保存済み記録から作る）
  const draft = JS.match(/function captureDraft\(\) \{[\s\S]*?\n\}/);
  assert.ok(draft, 'captureDraft がありません');
  assert.ok(!/stampMeta|StampTime/.test(draft[0]), '下書きに打刻メタが混ざっています');

  // 打刻メタは保存・再開で持ち回り、保存後とクリア後は初期化する
  assert.match(JS, /stampMeta: \{ takeoffStampTime: '', takeoffStampAt: '', landingStampTime: '', landingStampAt: '' \},/);
  assert.equal((JS.match(/state\.entry\.stampMeta = normalizeStampMeta_\(null\);/g) || []).length, 2,
    '打刻メタの初期化は保存直後とクリア後の2か所です');
  assert.match(JS, /var stampMeta = buildStampMeta_\(existing, f\);/);
  assert.match(JS, /var stampMeta = normalizeStampMeta_\(state\.entry\.stampMeta\);/);
  assert.match(JS, /state\.entry\.stampMeta = normalizeStampMeta_\(f\);/);
  assert.match(JS, /state\.entry\.category = null;\n  stopRunAllFlow_\(\);\n  \/\/ v1\.11\.0: 打刻メタ・保留中の確認は保存後に持ち越さない\n  resetStampState_\(\);/);
  assert.match(JS, /\['takeoffStampTime', 'takeoffStampAt', 'landingStampTime', 'landingStampAt'\]\.forEach/);

  // フッターのバージョン表記を v1.13.0 に揃える
  assert.match(HTML, /<span id="app-version">1\.13\.0<\/span>/);
  assert.match(JS, /version: '1\.13\.0-local',/);
});

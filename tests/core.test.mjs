/**
 * D-log フロントの純粋ロジック単体テスト。
 *
 * index.html の `/* === DLOG_PURE_START === *\/` ～ `DLOG_PURE_END` だけを抽出し、
 * ブラウザ用DOMなしで検証する（依存パッケージ不要）。
 *
 * 実行: node --test tests/core.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
const block = html.match(/\/\* === DLOG_PURE_START === \*\/([\s\S]*?)\/\* === DLOG_PURE_END === \*\//);

assert.ok(block, 'index.html に DLOG_PURE ブロックが見つかりません');

const context = vm.createContext({});
vm.runInContext(block[1], context, { filename: 'index.html#DLOG_PURE' });

const {
  FLIGHT_STATUS,
  normalizeFlightStatus,
  isPreFlightReady,
  isCancelled,
  isCompletedFlight,
  flightStatusRank,
  normalizeAbortInfo,
  ABORT_REASONS,
  ABORT_MEMO_MAX,
  SCHEMA_VERSION,
  PLAN_STATUS,
  NOTIFICATION_STATUS,
  LOG_STATUS,
  APPLICATION_TYPES,
  MANUAL_TYPES,
  normalizeApplicationType,
  normalizeManualType,
  normalizeNotificationStatus,
  normalizeCoverage,
  derivePlanStatus_,
  deriveLogStatus_,
  isNotificationCancelled,
  migrateStoreData_,
  buildPreflightSummary,
  computeDurationMinutes,
  summarizeInspection,
  serializeDraft,
  parseDraft,
  summarizeSunTimes,
  shouldAutoCheckNight,
  summarizeBuildingProximity,
  summarizeAiDiagnosis,
  buildAiComment,
  buildAiChipLabel,
  trimAiChipTail_,
  buildDecisionSummary,
  buildSpecificChips,
  DIPS_OPTION_MAP,
  DIPS_SOURCES,
  DIPS_REVIEW_LABEL,
  DIPS_EMPTY_LABEL,
  mapDipsLabel,
  formatDipsDate,
  formatDipsDateTime,
  countPlanNameChars,
  countBusinessDaysBetween,
  parseDipsVertices,
  normalizeDipsShape,
  buildDipsShapeText,
  buildDipsShapeLine,
  buildDipsShapeItems_,
  buildDipsApprovalAreaText,
  dipsShapeLngLatToPoint,
  dipsShapePointToLngLat,
  dipsShapeMetersPerPixel,
  dipsShapeRadiusPx,
  dipsShapePixelToLngLat,
  dipsShapeRelativePixel,
  dipsShapeSliderToRadius_,
  dipsShapeRadiusToSlider_,
  DIPS_SHAPE_MAX_RADIUS_M,
  DIPS_SHAPE_RADIUS_SLIDER_MAX,
  DIPS_SHAPE_MAX_VERTICES,
  DIPS_SHAPE_UNSET_TEXT,
  evaluateApprovalCoverage,
  isSpecificFlight,
  buildApprovalSummary,
  buildNotificationSummary,
  buildDipsWarnings,
  MANUAL_MATCH_RULES,
  MANUAL_MATCH_LABEL,
  MANUAL_MATCH_DISCLAIMER,
  MANUAL_MATCH_FLAG_ALIASES,
  evaluateManualMatchMemo,
  manualMatchFlagKeys_,
  manualMatchFlagLabel_,
  dipsWarningCounts,
  dipsItemCopyValue,
  buildDipsCopyText,
  MAINTENANCE_TYPES,
  PERIODIC_RESET_TYPES,
  isMaintenanceType,
  isPeriodicResetType,
  validateMaintenanceRecord_,
  FIELD_CHECK_ITEMS,
  FIELD_CHECK_OK,
  FIELD_CHECK_NG,
  normalizeFieldChecks_,
  fieldCheckMissing_,
  summarizeFieldChecks,
  BACKUP_PII_KEYS,
  stripBackupPii_,
  maintenanceCsvHeader_,
  buildMaintenanceCsvRows_,
  TOMBSTONE_MAX,
  JUNK_KIND,
  classifyJunkFlight_,
  summarizeJunkFlights_,
  parseTombstones_,
  mergeTombstones_,
  addTombstone_,
  isTombstoned_,
  filterTombstonedFlights_,
  filterTombstonedInspections_,
  normalizeStampMeta_,
  buildStampMeta_,
  stampMetaEntries_,
  formatStampStatus_,
  stampDecision_,
  detectDjiConflict_,
  expiryState_,
  expiryTone_,
  telHref_,
  manualTypeLabel_,
  buildFieldViewRows_,
  EMERGENCY_STEPS,
  EMERGENCY_DISCLAIMER
} = context;

const ITEMS = ['機体全般', 'プロペラ', 'フレーム'];

/** vm コンテキスト由来のオブジェクトはプロトタイプが異なるため、素のJSONへ落として比較する */
const plain = (value) => JSON.parse(JSON.stringify(value));

test('normalizeFlightStatus: status 未設定の旧データは completed', () => {
  assert.equal(normalizeFlightStatus(undefined), FLIGHT_STATUS.COMPLETED);
  assert.equal(normalizeFlightStatus(null), FLIGHT_STATUS.COMPLETED);
  assert.equal(normalizeFlightStatus(''), FLIGHT_STATUS.COMPLETED);
  assert.equal(normalizeFlightStatus('completed'), FLIGHT_STATUS.COMPLETED);
  assert.equal(normalizeFlightStatus('pre_flight_ready'), FLIGHT_STATUS.PRE_FLIGHT_READY);
  assert.equal(normalizeFlightStatus('flying'), FLIGHT_STATUS.COMPLETED);
});

test('isPreFlightReady: 待機中だけ true', () => {
  assert.equal(isPreFlightReady({ status: 'pre_flight_ready' }), true);
  assert.equal(isPreFlightReady({ status: 'completed' }), false);
  assert.equal(isPreFlightReady({ status: 'cancelled' }), false);
  assert.equal(isPreFlightReady({}), false);
  assert.equal(isPreFlightReady(null), false);
});

test('normalizeFlightStatus: cancelled を保持し、完了へ丸めない', () => {
  assert.equal(normalizeFlightStatus('cancelled'), FLIGHT_STATUS.CANCELLED);
  assert.equal(normalizeFlightStatus('pre_flight_ready'), FLIGHT_STATUS.PRE_FLIGHT_READY);
  // 未知の値は従来どおり completed（後方互換）へ倒す
  assert.equal(normalizeFlightStatus('canceled'), FLIGHT_STATUS.COMPLETED);
});

test('isCancelled / isCompletedFlight: status 3値を取り違えない', () => {
  assert.equal(isCancelled({ status: 'cancelled' }), true);
  assert.equal(isCancelled({ status: 'pre_flight_ready' }), false);
  assert.equal(isCancelled({ status: 'completed' }), false);
  assert.equal(isCancelled({}), false);
  assert.equal(isCancelled(null), false);

  assert.equal(isCompletedFlight({ status: 'completed' }), true);
  assert.equal(isCompletedFlight({}), true, 'status 未設定の旧データは完了扱い');
  assert.equal(isCompletedFlight({ status: 'cancelled' }), false);
  assert.equal(isCompletedFlight({ status: 'pre_flight_ready' }), false);
});

test('flightStatusRank: 飛行待機 → 中止 → 完了の順', () => {
  assert.equal(flightStatusRank({ status: 'pre_flight_ready' }), 0);
  assert.equal(flightStatusRank({ status: 'cancelled' }), 1);
  assert.equal(flightStatusRank({ status: 'completed' }), 2);
  assert.equal(flightStatusRank({}), 2);
});

test('normalizeAbortInfo: 理由は選択肢のみ・メモは上限内に収める', () => {
  assert.deepEqual(plain(ABORT_REASONS), ['天候・風速', '機体トラブル', '現地状況', '体調', 'その他']);

  const ok = normalizeAbortInfo({ reason: ' 天候・風速 ', memo: ' 強風 ', at: '2026-12-06 09:00:00' });
  assert.deepEqual(plain(ok), { reason: '天候・風速', memo: '強風', at: '2026-12-06 09:00:00', error: '' });

  // 未選択・自由入力の理由は拒否する
  const empty = normalizeAbortInfo({});
  assert.equal(empty.error, '中止理由を選択してください。');
  assert.equal(normalizeAbortInfo({ reason: '強風のため' }).error, '中止理由を選択してください。');

  // メモ超過はエラーにしつつ、保持する値は上限で切る
  const tooLong = normalizeAbortInfo({ reason: 'その他', memo: 'あ'.repeat(ABORT_MEMO_MAX + 1) });
  assert.match(tooLong.error, /200文字以内/);
  assert.equal(Array.from(tooLong.memo).length, ABORT_MEMO_MAX);

  // メモは任意（未入力でも通る）
  assert.equal(normalizeAbortInfo({ reason: 'その他' }).error, '');
});

test('buildPreflightSummary: 例どおりの要約を返す', () => {
  assert.equal(
    buildPreflightSummary({ savedAt: '2026-11-15T10:15:00+09:00', windSpeed: 2.14 }),
    '✅ 飛行前点検済 10:15 / 風速2.1m/s'
  );
  // mockNow() の 'YYYY-MM-DD HH:MM:SS' 形式にも対応する
  assert.equal(
    buildPreflightSummary({ savedAt: '2026-11-15 10:15:00', windSpeed: 3 }),
    '✅ 飛行前点検済 10:15 / 風速3m/s'
  );
  assert.equal(
    buildPreflightSummary({ savedAt: '2026-11-15 10:15:00', windSpeed: null }),
    '✅ 飛行前点検済 10:15 / 風速 —'
  );
  assert.equal(
    buildPreflightSummary({ time: '10:15', windSpeed: 2.1, result: '異常あり' }),
    '⚠️ 飛行前点検（異常あり） 10:15 / 風速2.1m/s'
  );
});

test('computeDurationMinutes: 通常・日跨ぎ・不正値', () => {
  assert.deepEqual(plain(computeDurationMinutes('10:00', '10:45')),
    { minutes: 45, overnight: false, valid: true });
  assert.deepEqual(plain(computeDurationMinutes('23:50', '00:10')),
    { minutes: 20, overnight: true, valid: true });
  assert.deepEqual(plain(computeDurationMinutes('', '10:00')),
    { minutes: 0, overnight: false, valid: false });
  assert.deepEqual(plain(computeDurationMinutes('25:00', '10:00')),
    { minutes: 0, overnight: false, valid: false });
});

test('summarizeInspection: 未入力・入力中・合格・異常あり', () => {
  assert.deepEqual(plain(summarizeInspection({}, ITEMS)),
    { filled: 0, ng: 0, total: 3, result: '未入力' });
  assert.deepEqual(plain(summarizeInspection({ 機体全般: 'OK' }, ITEMS)),
    { filled: 1, ng: 0, total: 3, result: '入力中' });
  assert.deepEqual(plain(summarizeInspection({ 機体全般: 'OK', プロペラ: 'OK', フレーム: 'OK' }, ITEMS)),
    { filled: 3, ng: 0, total: 3, result: '合格' });
  assert.deepEqual(plain(summarizeInspection({ 機体全般: 'OK', プロペラ: 'NG', フレーム: 'OK' }, ITEMS)),
    { filled: 3, ng: 1, total: 3, result: '異常あり' });
});

test('serializeDraft / parseDraft: 往復と壊れた下書きの扱い', () => {
  const draft = {
    savedAt: '2026-11-15 12:40:00',
    resumeFlightId: 'FLT-0001',
    form: { 'flight-takeoff-place': '千葉県香取市' },
    entry: { preItems: { 機体全般: 'OK' }, postItems: {}, safety: 'none' },
    envResult: { weather: { windSpeed: 2.1 } },
    ignored: 'this should not be serialized'
  };
  const raw = serializeDraft(draft);
  assert.equal(JSON.parse(raw).ignored, undefined);

  const parsed = parseDraft(raw);
  assert.equal(parsed.resumeFlightId, 'FLT-0001');
  assert.equal(parsed.form['flight-takeoff-place'], '千葉県香取市');
  assert.equal(parsed.entry.preItems['機体全般'], 'OK');
  assert.equal(parsed.envResult.weather.windSpeed, 2.1);

  assert.equal(parseDraft(''), null);
  assert.equal(parseDraft('{'), null);
  assert.equal(parseDraft('[]'), null);
  assert.equal(parseDraft('{"form":{}}'), null);
});

test('summarizeSunTimes: 日の出・日の入りと夜間/薄明の要約', () => {
  assert.equal(summarizeSunTimes(null), null);
  assert.equal(summarizeSunTimes({}), null);
  assert.equal(summarizeSunTimes({ sunrise: null, sunset: null }), null);

  const day = summarizeSunTimes({
    sunrise: '06:20', sunset: '16:31',
    is_night: false, is_twilight_margin: false
  });
  assert.equal(day.text, '日の出 06:20 / 日の入り 16:31');
  assert.equal(day.isNight, false);
  assert.equal(day.twilight, false);

  const twilight = summarizeSunTimes({
    sunrise: '06:20', sunset: '16:31',
    is_night: false, is_twilight_margin: true
  });
  assert.equal(twilight.twilight, true);
  assert.equal(twilight.isNight, false);
});

test('shouldAutoCheckNight: 夜間だけ自動ONし、薄明はONしない', () => {
  assert.equal(shouldAutoCheckNight(null), false);
  assert.equal(shouldAutoCheckNight(undefined), false);
  assert.equal(shouldAutoCheckNight({}), false);
  assert.equal(shouldAutoCheckNight({ is_night: true }), true);
  assert.equal(shouldAutoCheckNight({ is_night: true, is_twilight_margin: true }), true);
  // 文字列の "true" などは自動ONしない（BFF の boolean だけを信頼する）
  assert.equal(shouldAutoCheckNight({ is_night: 'true' }), false);
  assert.equal(shouldAutoCheckNight({ is_twilight_margin: true }), false);
});

test('summarizeBuildingProximity: 30m以内の建物を警告し、チェック状態を反映する', () => {
  // 旧 BFF（項目なし）は非表示。
  assert.equal(summarizeBuildingProximity(null, false).visible, false);
  assert.equal(summarizeBuildingProximity({}, false).visible, false);
  assert.equal(summarizeBuildingProximity({ nearby_buildings_30m_count: 0 }, false).visible, false);

  const warn = summarizeBuildingProximity(
    { nearby_buildings_30m_count: 2, nearest_building_30m_m: 12.4,
      buildings_30m_unknown: false },
    false
  );
  assert.equal(warn.visible, true);
  assert.equal(warn.level, 'warn');
  assert.equal(warn.count, 2);
  assert.equal(warn.nearest, 12);
  assert.equal(warn.checked, false);
  assert.match(warn.title, /建物があります/);
  assert.match(warn.text, /建物2件/);
  assert.match(warn.text, /最寄り約12m/);
  assert.match(warn.text, /カテゴリーⅡB以上/);

  // チェック済みなら警告は残しつつ、ON を促さない（level=ok）。
  const ok = summarizeBuildingProximity(
    { nearby_buildings_30m_count: 1, nearest_building_30m_m: null },
    true
  );
  assert.equal(ok.level, 'ok');
  assert.equal(ok.checked, true);
  assert.equal(ok.nearest, null);
  assert.match(ok.text, /チェック済み/);

  // 判定不能は 0件と混同しない。
  const unknown = summarizeBuildingProximity(
    { nearby_buildings_30m_count: 0, buildings_30m_unknown: true },
    false
  );
  assert.equal(unknown.visible, true);
  assert.equal(unknown.level, 'unknown');
  assert.equal(unknown.count, 0);
  assert.match(unknown.title, /判定できませんでした/);
  assert.match(unknown.text, /判定（OSM）を完了できませんでした/);

  // 一部未確認でも、検知済みの件数・最寄り距離は捨てない（ワンタップ導線も残す）。
  const unknownPartial = summarizeBuildingProximity(
    { nearby_buildings_30m_count: 4, nearest_building_30m_m: 6.4,
      buildings_30m_unknown: true },
    false
  );
  assert.equal(unknownPartial.visible, true);
  assert.equal(unknownPartial.level, 'unknown');
  assert.equal(unknownPartial.count, 4);
  assert.equal(unknownPartial.nearest, 6);
  assert.match(unknownPartial.title, /一部未確認/);
  assert.match(unknownPartial.text, /建物4件/);
  assert.match(unknownPartial.text, /最寄り約6m/);
});

test('summarizeAiDiagnosis: Markdown を落として1行にし、長文は切り詰める', () => {
  assert.equal(summarizeAiDiagnosis(null), '');
  assert.equal(summarizeAiDiagnosis('   '), '');
  assert.equal(summarizeAiDiagnosis('## 総合判定\n- **電線**に注意してください。'),
    '電線に注意してください。');
  assert.equal(summarizeAiDiagnosis('1. 周囲に歩行者なし\r\n2. 電柱あり'),
    '周囲に歩行者なし');
  assert.equal(summarizeAiDiagnosis('あ'.repeat(20), 10),
    'あああああああああ…');
});

test('buildAiComment: チップ用の短い要点とクリップしない全文を返す', () => {
  const empty = buildAiComment(null);
  assert.equal(empty.full, '');
  assert.equal(empty.headline, '');
  assert.equal(empty.points.length, 0);
  assert.equal(empty.chip, '');
  assert.equal(buildAiComment('   ').full, '');

  const diagnosis = [
    '## 総合判定',
    '・総合判断: 飛行条件は概ね良好だが、南側の配電線と歩行者に注意。',
    '・空域: DIDのため特定飛行の許可が必要です。',
    '・30m・周辺: 建物まで約12m。離隔確保か立入管理措置が必要。',
    '・現地確認: 離着陸地点の退避経路と補助者配置を確認。',
    '・総合判断: 飛行条件は概ね良好だが、南側の配電線と歩行者に注意。'
  ].join('\n');
  const comment = buildAiComment(diagnosis);

  // 全文は改行を保ったまま（クリップ・切り詰めをしない）
  assert.equal(comment.full, diagnosis);
  assert.ok(comment.full.length > 150);
  assert.equal(comment.headline, '総合判断: 飛行条件は概ね良好だが、南側の配電線と歩行者に注意。');
  assert.equal(comment.points.length, 3);
  assert.ok(comment.points[0].startsWith('空域:'));
  // 重複行は落とし、全文側は残す
  assert.equal(comment.points.filter((p) => p.indexOf('総合判断:') === 0).length, 0);
  // チップは文の途中で切らず、読点までで短縮する
  assert.ok(!comment.chip.endsWith('…'), 'チップが省略記号で終わっています: ' + comment.chip);
  assert.ok(comment.chip.startsWith('AI診断: '), 'チップの接頭辞が不正です: ' + comment.chip);
  assert.ok(Array.from(comment.chip).length <= 20, 'チップが長すぎます: ' + comment.chip);
  const chipBody = comment.chip.replace('AI診断: ', '');
  assert.ok(comment.headline.indexOf(chipBody) >= 0,
    'チップが1行目から切り出されていません: ' + comment.chip);
});

test('buildAiChipLabel: 区切りが無い長文は汎用文言へフォールバックする', () => {
  assert.equal(buildAiChipLabel(''), 'AI診断あり（タップで詳細）');
  assert.equal(buildAiChipLabel('飛行条件は良好です。'), 'AI診断: 飛行条件は良好です');
  assert.equal(buildAiChipLabel('短い要点'), 'AI診断: 短い要点');
  // 20文字超・読点なし → 途中で切らず汎用文言
  const long = 'あ'.repeat(30);
  assert.equal(buildAiChipLabel(long), 'AI診断あり（タップで詳細）');
});

test('buildAiChipLabel: 接続助詞で終わらず、文として読める形に整える', () => {
  // 「…ですが」で終わると途中で切れたように見えるため、助詞を落として言い切る
  assert.equal(buildAiChipLabel('総合判断: 飛行条件は概ね整っていますが、南側の配電線と歩行者に注意。'),
    'AI診断: 飛行条件は概ね整っています');
  assert.equal(trimAiChipTail_('飛行条件は良好ですが、'), '飛行条件は良好です');
  // 削りすぎになる短い語はそのまま残す
  assert.equal(trimAiChipTail_('確認のため'), '確認のため');
  assert.equal(trimAiChipTail_('周辺確認'), '周辺確認');
});

test('buildAiComment: 改行の無い長文は「。」で文分割して要点を作る', () => {
  const oneLine = '総合判断: 飛行条件は概ね良好です。空域はDIDのため許可が必要です。' +
    '周辺に配電線があるため現地確認を徹底してください。';
  const comment = buildAiComment(oneLine);
  assert.equal(comment.full, oneLine);
  assert.equal(comment.headline, '総合判断: 飛行条件は概ね良好です。');
  assert.ok(comment.points[0].startsWith('空域はDIDのため'));
  assert.ok(comment.chip.startsWith('AI診断: '));
});
/* --- 特定飛行チップ（判断サマリー） -------------------------------------- */

/** 純粋関数のテスト用に最小限の特定飛行定義を渡す（FALLBACK_FLAG_DEFS は DLOG_PURE の外） */
const FLAG_DEFS = [
  { key: 'did', label: 'DID（人口集中地区）', uiLabel: '人口集中地区（DID）の上空' },
  { key: 'night', label: '夜間', uiLabel: '夜間飛行' },
  { key: 'within30m', label: '人・物件から30m未満', uiLabel: '人または物件から30m未満' }
];

test('buildSpecificChips: 選択中の特定飛行を短いチップにし、入力配列を変更しない', () => {
  const flags = ['DID（人口集中地区）', '人・物件から30m未満'];
  const snapshot = flags.slice();
  const out = buildSpecificChips({ defs: FLAG_DEFS, flags, limit: 5 });

  assert.deepEqual(plain(out.items.map((item) => [item.short, item.tone, item.jump])), [
    ['DID', 'on', 'flag:did'],
    ['30m未満', 'on', 'flag:within30m']
  ]);
  assert.equal(out.checkedCount, 2);
  assert.equal(out.reviewCount, 0);
  assert.equal(out.moreCount, 0);
  assert.deepEqual(flags, snapshot, '入力の flags 配列を変更しています');
});

test('buildSpecificChips: 空域・DID・建物・電力の要確認を足し、30mチェック済みなら建物は出さない', () => {
  const infraResult = {
    legal_flags: [],
    is_did: true,
    nearby_buildings_30m_count: 3,
    nearest_building_30m_m: 12,
    power_risk_level: 'unknown',
    power_unknown: true
  };
  const out = buildSpecificChips({
    defs: FLAG_DEFS, flags: [], infraResult, within30mChecked: false
  });
  const shorts = out.items.map((item) => item.short);
  assert.ok(!shorts.some((s) => s.indexOf('空域') === 0),
    '空域の該当なしはサマリーの空域チップが示すため、ここでは出しません: ' + shorts);
  assert.ok(shorts.includes('DID 要確認'), 'DID 要確認チップがありません: ' + shorts);
  assert.ok(shorts.includes('建物 30m内3件'), '建物チップがありません: ' + shorts);
  assert.ok(shorts.includes('電力 判定不能'), '電力チップがありません: ' + shorts);
  assert.equal(out.reviewCount, 3);

  const checkedOut = buildSpecificChips({
    defs: FLAG_DEFS,
    flags: ['人・物件から30m未満'],
    infraResult,
    within30mChecked: true
  });
  const checkedShorts = checkedOut.items.map((item) => item.short);
  assert.ok(!checkedShorts.some((s) => s.indexOf('建物 30m内') === 0),
    '30mチェック済みなのに建物チップが残っています: ' + checkedShorts);
});

test('buildSpecificChips: 「安全」と断定せず、上限超過は件数にまとめる', () => {
  const out = buildSpecificChips({
    defs: FLAG_DEFS,
    flags: ['DID（人口集中地区）', '夜間', '人・物件から30m未満'],
    envResult: { weather: { safetyStatus: 'DANGER' }, regulations: { isDID: true } },
    limit: 2
  });

  assert.equal(out.items.length, 2);
  assert.equal(out.moreCount, 2);
  const texts = out.items.map((item) => item.short).join(' ');
  assert.ok(!texts.includes('安全'), '「安全」の断定が混ざっています: ' + texts);
});

test('buildSpecificChips: 現場環境だけでも天候・夜間の要点を返す', () => {
  const out = buildSpecificChips({
    defs: FLAG_DEFS,
    flags: [],
    envResult: {
      weather: { safetyStatus: 'DANGER' },
      regulations: { isDID: null },
      sun_times: { sunrise: '06:20', sunset: '16:31', is_night: true, is_twilight_margin: false }
    }
  });
  const pairs = out.items.map((item) => [item.short, item.tone]);
  assert.deepEqual(plain(pairs), [
    ['天候 危険', 'danger'],
    ['夜間', 'danger']
  ]);
});

test('buildSpecificChips: 結果が無ければ空（未確認を安全とも要確認とも書かない）', () => {
  const out = buildSpecificChips({ defs: FLAG_DEFS, flags: [] });
  assert.deepEqual(plain(out.items), []);
  assert.equal(out.moreCount, 0);
  assert.equal(out.reviewCount, 0);
  assert.equal(out.checkedCount, 0);
});

test('buildDecisionSummary: 未確認・一部確認・要確認を区別し、最大3件に絞る', () => {
  const category = { category: 'I', label: 'カテゴリーⅠ', reasons: [] };

  const initial = buildDecisionSummary({ category });
  assert.equal(initial.status, 'unchecked');
  assert.equal(initial.categoryLabel, 'カテゴリーⅠ');
  assert.equal(initial.airspace.level, 'unchecked');
  assert.equal(initial.warnings.length, 1);
  assert.match(initial.warnings[0].text, /未確認/);
  assert.equal(initial.aiText, '');

  const envOnly = buildDecisionSummary({
    category,
    envResult: { regulations: { isDID: true }, sun_times: null }
  });
  assert.equal(envOnly.status, 'partial');
  assert.equal(envOnly.airspace.level, 'regulated');
  assert.match(envOnly.airspace.text, /DID内/);

  const attention = buildDecisionSummary({
    category: { category: 'IIB', label: 'カテゴリーⅡB', reasons: ['DID', '30m未満'] },
    envResult: {
      regulations: { isDID: true },
      sun_times: { sunrise: '06:20', sunset: '16:31', is_night: true }
    },
    infraResult: {
      legal_flags: [{ key: 'did', label: 'DID' }],
      is_did: true,
      power_risk_level: 'high',
      power_risk_detected: true,
      nearby_buildings_30m_count: 2,
      nearest_building_30m_m: 12,
      buildings_30m_unknown: false,
      sun_times: { sunrise: '06:20', sunset: '16:31', is_night: true }
    },
    aiResult: { diagnosis: '## 総合判定\n- 送電線と建物に注意' },
    within30mChecked: false
  });
  assert.equal(attention.status, 'attention');
  assert.equal(attention.categoryCode, 'IIB');
  assert.match(attention.categoryDetail, /DID/);
  assert.equal(attention.airspace.level, 'regulated');
  assert.match(attention.airspace.text, /特定飛行 1項目/);
  assert.equal(attention.warnings.length, 3);
  assert.equal(attention.warnings[0].level, 'danger');
  assert.match(attention.warnings.map((w) => w.text).join(' '), /送電線|夜間/);
  assert.equal(attention.aiText, '送電線と建物に注意');
  // AIコメントはチップ用の短い要点と全文を併せて返す（クリップしない）
  assert.equal(attention.ai.chip, 'AI診断: 送電線と建物に注意');
  assert.equal(attention.ai.full, '## 総合判定\n- 送電線と建物に注意');

  const clear = buildDecisionSummary({
    category,
    envResult: { regulations: { isDID: false }, sun_times: null },
    infraResult: { legal_flags: [], is_did: false, power_risk_level: 'none' }
  });
  assert.equal(clear.status, 'ready');
  assert.equal(clear.airspace.level, 'clear');
  assert.equal(clear.warnings.length, 1);
  assert.equal(clear.warnings[0].level, 'info');
  assert.match(clear.warnings[0].text, /自動検知なし/);
});

/* ===== 段階A: 三層モデル（DIPS 2.0）の移行・ステータス分離 ===== */

test('migrateStoreData_: 既存4パターンを移行対応表どおりに三層へ分離する', () => {
  const db = {
    flights: [
      { flightId: 'FLT-0001' }, // status 未設定（旧データ＝完了扱い）
      { flightId: 'FLT-0002', status: 'pre_flight_ready' },
      { flightId: 'FLT-0003', status: 'cancelled', abortReason: '天候・風速' },
      { flightId: 'FLT-0004', status: 'completed' }
    ]
  };

  assert.equal(migrateStoreData_(db), true);
  assert.equal(db.schemaVersion, SCHEMA_VERSION);
  assert.deepEqual(plain(db.approvals), []);
  assert.deepEqual(plain(db.insurances), []);

  const byId = {};
  db.flights.forEach((row) => { byId[row.flightId] = row; });

  // 未設定 → flown / completed / unknown（後方互換）
  assert.equal(byId['FLT-0001'].planStatus, PLAN_STATUS.FLOWN);
  assert.equal(byId['FLT-0001'].logStatus, LOG_STATUS.COMPLETED);
  assert.equal(byId['FLT-0001'].notificationStatus, NOTIFICATION_STATUS.UNKNOWN);

  // 飛行待機 → ready / ready / unknown
  assert.equal(byId['FLT-0002'].planStatus, PLAN_STATUS.READY);
  assert.equal(byId['FLT-0002'].logStatus, LOG_STATUS.READY);
  assert.equal(byId['FLT-0002'].notificationStatus, NOTIFICATION_STATUS.UNKNOWN);

  // 中止 → cancelled / cancelled / unknown（追加制約4: 実績を失わないよう FlightLog を保持）
  assert.equal(byId['FLT-0003'].planStatus, PLAN_STATUS.CANCELLED);
  assert.equal(byId['FLT-0003'].logStatus, LOG_STATUS.CANCELLED);
  assert.equal(byId['FLT-0003'].notificationStatus, NOTIFICATION_STATUS.UNKNOWN);
  assert.equal(byId['FLT-0003'].abortReason, '天候・風速');

  // 完了 → flown / completed / unknown
  assert.equal(byId['FLT-0004'].planStatus, PLAN_STATUS.FLOWN);
  assert.equal(byId['FLT-0004'].logStatus, LOG_STATUS.COMPLETED);
  assert.equal(byId['FLT-0004'].notificationStatus, NOTIFICATION_STATUS.UNKNOWN);
});

test('migrateStoreData_: 2回目は変更なし（冪等）', () => {
  const db = { flights: [{ flightId: 'FLT-0001', status: 'cancelled' }] };

  assert.equal(migrateStoreData_(db), true);
  const snapshot = JSON.stringify(db);

  assert.equal(migrateStoreData_(db), false, '2回目は false（書き戻さない）');
  assert.equal(JSON.stringify(db), snapshot, '2回目でデータが変化しない');
});

test('migrateStoreData_: 既に三層値があるレコードは上書きしない', () => {
  const db = {
    flights: [{
      flightId: 'FLT-0001',
      status: 'cancelled',
      planStatus: PLAN_STATUS.FLOWN, // 将来の手動修正を想定（移行で潰さない）
      logStatus: LOG_STATUS.COMPLETED,
      notificationStatus: NOTIFICATION_STATUS.NOTIFIED
    }]
  };

  migrateStoreData_(db);
  assert.equal(db.flights[0].planStatus, PLAN_STATUS.FLOWN);
  assert.equal(db.flights[0].logStatus, LOG_STATUS.COMPLETED);
  assert.equal(db.flights[0].notificationStatus, NOTIFICATION_STATUS.NOTIFIED);
});


test('normalizeNotificationStatus: 5値のみ許可し、unnotified / cancelled は unknown', () => {
  assert.equal(normalizeNotificationStatus('not_required'), NOTIFICATION_STATUS.NOT_REQUIRED);
  assert.equal(normalizeNotificationStatus('pending'), NOTIFICATION_STATUS.PENDING);
  assert.equal(normalizeNotificationStatus('notified'), NOTIFICATION_STATUS.NOTIFIED);
  assert.equal(normalizeNotificationStatus('notification_cancelled'), NOTIFICATION_STATUS.NOTIFICATION_CANCELLED);
  assert.equal(normalizeNotificationStatus('unknown'), NOTIFICATION_STATUS.UNKNOWN);
  // 付録の表記（unnotified / cancelled）は通報状態として採用しない（追加制約3）
  assert.equal(normalizeNotificationStatus('unnotified'), NOTIFICATION_STATUS.UNKNOWN);
  assert.equal(normalizeNotificationStatus('cancelled'), NOTIFICATION_STATUS.UNKNOWN);
  assert.equal(normalizeNotificationStatus(undefined), NOTIFICATION_STATUS.UNKNOWN);
});

test('isNotificationCancelled: 通報取消済みだけ true（飛行中止とは別）', () => {
  assert.equal(isNotificationCancelled({
    status: 'cancelled', notificationStatus: 'notification_cancelled'
  }), true);
  assert.equal(isNotificationCancelled({
    status: 'cancelled', notificationStatus: 'unknown'
  }), false);
  assert.equal(isNotificationCancelled({ status: 'cancelled' }), false);
  // 飛行中止（FlightPlan=cancelled）は維持される
  assert.equal(isCancelled({
    status: 'cancelled', notificationStatus: 'notification_cancelled'
  }), true);
});

test('normalizeApplicationType / normalizeManualType: 追加制約1の語彙だけ許可', () => {
  assert.equal(normalizeApplicationType('blanket_no_location'), APPLICATION_TYPES.BLANKET_NO_LOCATION);
  assert.equal(normalizeApplicationType('blanket_with_location'), APPLICATION_TYPES.BLANKET_WITH_LOCATION);
  assert.equal(normalizeApplicationType('individual'), APPLICATION_TYPES.INDIVIDUAL);
  assert.equal(normalizeApplicationType('spot'), '');
  assert.equal(normalizeApplicationType(null), '');

  assert.equal(normalizeManualType('01'), MANUAL_TYPES.STANDARD_01);
  assert.equal(normalizeManualType('02'), MANUAL_TYPES.STANDARD_02);
  assert.equal(normalizeManualType('03'), '');
  assert.equal(normalizeManualType('01,02'), '');
});

test('normalizeCoverage: 段階Aは unknown 固定で、判定済みフラグだけ true/false を保持', () => {
  const empty = plain(normalizeCoverage(null));
  assert.equal(empty.overall, 'unknown');
  assert.equal(empty.periodOk, null);
  assert.equal(empty.checkedAt, '');

  const partial = plain(normalizeCoverage({
    periodOk: true,
    aircraftOk: 'yes', // 真偽値以外は null
    overall: 'covered',
    checkedAt: '2026-12-12 09:00:00'
  }));
  assert.equal(partial.overall, 'covered');
  assert.equal(partial.periodOk, true);
  assert.equal(partial.aircraftOk, null);
  assert.equal(partial.checkedAt, '2026-12-12 09:00:00');
});

test('derivePlanStatus_ / deriveLogStatus_: 既存 status から三層状態を導出する', () => {
  assert.equal(derivePlanStatus_(null), PLAN_STATUS.FLOWN);
  assert.equal(derivePlanStatus_({ status: 'pre_flight_ready' }), PLAN_STATUS.READY);
  assert.equal(derivePlanStatus_({ status: 'cancelled' }), PLAN_STATUS.CANCELLED);
  assert.equal(derivePlanStatus_({ status: 'completed' }), PLAN_STATUS.FLOWN);

  assert.equal(deriveLogStatus_(null), LOG_STATUS.COMPLETED);
  assert.equal(deriveLogStatus_({ status: 'pre_flight_ready' }), LOG_STATUS.READY);
  assert.equal(deriveLogStatus_({ status: 'cancelled' }), LOG_STATUS.CANCELLED);
  assert.equal(deriveLogStatus_({ status: 'completed' }), LOG_STATUS.COMPLETED);
});


test('migrateStoreData_: schemaVersion=2 でも旧形式レコードは補完する（版ガードだけに頼らない）', () => {
  // バックアップ復元や旧アプリが書いたレコードが後から混ざるケース
  const db = {
    schemaVersion: 2,
    approvals: [],
    insurances: [],
    flights: [{ flightId: 'FLT-0200', status: 'pre_flight_ready' }]
  };

  assert.equal(migrateStoreData_(db), true, '未補完レコードがあれば true');
  assert.equal(db.flights[0].planStatus, PLAN_STATUS.READY);
  assert.equal(db.flights[0].logStatus, LOG_STATUS.READY);
  assert.equal(db.flights[0].notificationStatus, NOTIFICATION_STATUS.UNKNOWN);
  assert.equal(migrateStoreData_(db), false, '補完後は冪等');
});

/* ===== 段階B: DIPS 転記サマリー・警告（純粋ロジック） ===== */

test('mapDipsLabel: 未マッピングは「要確認」、空値は空文字（unnotified は使わない）', () => {
  assert.equal(mapDipsLabel('applicationType', 'individual'), '個別申請');
  assert.equal(mapDipsLabel('manualType', '01'), '航空局標準マニュアル01');
  assert.equal(mapDipsLabel('notificationStatus', 'pending'), '未通報');
  assert.equal(mapDipsLabel('purpose', '研究開発'), '研究開発');
  assert.equal(mapDipsLabel('purpose', '設備メンテナンス'), '設備メンテナス');
  assert.equal(mapDipsLabel('purpose', '訓練・練習'), DIPS_REVIEW_LABEL);
  assert.equal(mapDipsLabel('purpose', '未知の目的'), DIPS_REVIEW_LABEL);
  assert.equal(mapDipsLabel('purpose', ''), '');
  assert.ok(JSON.stringify(plain(DIPS_OPTION_MAP)).indexOf('unnotified') === -1,
    '段階A確定の5値以外（unnotified）が対応表に混ざっています');
});

test('DIPS_OPTION_MAP: 確定ラベルと出典、要確認・未確認・内部値の属性を固定する', () => {
  const map = plain(DIPS_OPTION_MAP);
  const sources = plain(DIPS_SOURCES);

  // 公式表記へ整合した既存確定ラベル
  assert.equal(map.purpose['農林水産業'].label, '農林水産業');
  assert.equal(map.purpose['輸送・宅配'].label, '輸送・宅配');
  assert.equal(map.flags['DID（人口集中地区）'].label, '人・家屋の密集地域の上空');
  assert.equal(map.flags['空港周辺'].label, '空港周辺');
  assert.equal(map.flags['150m以上'].label, '地表・水面から150m以上の高さの空域');
  assert.equal(map.flags['夜間'].label, '夜間の飛行');
  assert.equal(map.flags['目視外'].label, '目視外での飛行');
  assert.equal(map.flags['人・物件から30m未満'].label, '人・物件から30m未満の距離');
  assert.equal(map.flags['イベント上空'].label, '催し物上空の飛行');
  assert.equal(map.flags['物件投下'].label, '物件投下');
  assert.equal(map.manualType['01'].label, '航空局標準マニュアル01');
  assert.equal(map.manualType['02'].label, '航空局標準マニュアル02');

  // 今回の Stage C-2a で確定した目的（設備メンテナンスは公式表記「設備メンテナス」）
  ['インフラ点検・保守', '環境調査', '研究開発', '趣味', 'その他'].forEach((key) => {
    assert.equal(map.purpose[key].status, 'confirmed', key);
    assert.equal(map.purpose[key].label, key);
  });
  assert.equal(map.purpose['設備メンテナンス'].label, '設備メンテナス');
  assert.equal(map.purpose['設備メンテナンス'].status, 'confirmed');

  // 根拠が見つからないもの・画面スクショ未確認のものは属性で区別する
  assert.equal(map.purpose['訓練・練習'].status, 'review');
  assert.equal(map.purpose['訓練・練習'].label, DIPS_REVIEW_LABEL);
  assert.ok(map.purpose['訓練・練習'].reason.length > 0);
  assert.equal(map.applicationType.blanket_no_location.status, 'unverified');
  assert.equal(map.endorsement['夜間飛行'].status, 'unverified');
  assert.equal(map.licenseType['なし'].status, 'internal');
  assert.equal(map.notificationStatus.pending.status, 'internal');

  // 全エントリの必須属性と、confirmed の出典メタデータを検証
  Object.keys(map).forEach((group) => {
    Object.keys(map[group]).forEach((key) => {
      const entry = map[group][key];
      assert.ok(entry.label, group + '.' + key + ' に label がありません');
      assert.ok(['confirmed', 'review', 'unverified', 'internal'].indexOf(entry.status) !== -1,
        group + '.' + key + ' の status が不正です: ' + entry.status);
      if (entry.status === 'confirmed') {
        const src = sources[entry.source];
        assert.ok(src, group + '.' + key + ' の source が DIPS_SOURCES にありません');
        ['document', 'section', 'page', 'url', 'retrievedAt'].forEach((field) => {
          assert.ok(src[field], group + '.' + key + ' の出典に ' + field + ' がありません');
        });
        assert.match(src.retrievedAt, /^\d{4}-\d{2}-\d{2}$/);
      } else {
        assert.ok(entry.reason && entry.reason.length >= 5,
          group + '.' + key + ' に reason がありません');
      }
    });
  });
});

test('formatDipsDate / formatDipsDateTime: DIPS表記に揃える', () => {
  assert.equal(formatDipsDate('2026-12-12'), '2026/12/12');
  assert.equal(formatDipsDate('2026-1-2'), '');
  assert.equal(formatDipsDateTime('2026-12-12', '9:05'), '2026/12/12 09:05');
  assert.equal(formatDipsDateTime('2026-12-12', ''), '2026/12/12');
  assert.equal(formatDipsDateTime('', '10:00'), '10:00');
  assert.equal(formatDipsDateTime('2026-12-12', '25:00'), '2026/12/12');
});

test('countPlanNameChars: 30文字境界とコードポイント数', () => {
  const ok = countPlanNameChars('あ'.repeat(30));
  assert.equal(ok.length, 30);
  assert.equal(ok.over, false);
  assert.equal(ok.text, '30/30文字');
  const over = countPlanNameChars('あ'.repeat(31));
  assert.equal(over.over, true);
  const emoji = countPlanNameChars('空撮🚁');
  assert.equal(emoji.length, 3, '絵文字は1文字として数える（コードポイント）');
});

test('countBusinessDaysBetween: 土日のみ除外し、過去は負値', () => {
  // 2026-12-11(金) → 12-14(月) は 1営業日
  assert.equal(countBusinessDaysBetween('2026-12-11', '2026-12-14'), 1);
  // 2026-12-11(金) → 12-18(金) は 5営業日
  assert.equal(countBusinessDaysBetween('2026-12-11', '2026-12-18'), 5);
  assert.equal(countBusinessDaysBetween('2026-12-14', '2026-12-11'), -1);
  assert.equal(countBusinessDaysBetween('', '2026-12-14'), null);
});

test('normalizeDipsShape / buildDipsShapeText: 未設定と円・多角形を区別する', () => {
  assert.equal(buildDipsShapeText(null), '未設定（地図で作図できます）');
  assert.equal(DIPS_SHAPE_UNSET_TEXT, '未設定（地図で作図できます）');
  const circle = normalizeDipsShape({ type: 'circle', radiusM: '100' });
  assert.equal(circle.type, 'circle');
  assert.equal(circle.radiusM, 100);
  assert.match(buildDipsShapeText(circle), /形状: 円/);
  assert.match(buildDipsShapeText(circle), /半径: 100 m/);
  assert.equal(normalizeDipsShape({ type: 'unknown' }).type, '');
  const polygon = normalizeDipsShape({ type: 'polygon', vertices: [{ lat: 35.1, lng: 139.2 }] });
  assert.match(buildDipsShapeText(polygon), /頂点（1点）/);
});

test('v1.12.0 形状: 円の中心・6桁丸め・半径と頂点の上限・旧データ互換', () => {
  const circle = normalizeDipsShape({
    type: 'circle', radiusM: 123.6,
    center: { lat: 35.68123649, lng: 139.76712451 }
  });
  assert.deepEqual(plain(circle.center), { lat: 35.681236, lng: 139.767125 }, '中心は6桁に丸める');
  assert.equal(circle.radiusM, 124, '半径は整数へ丸める');
  assert.equal(normalizeDipsShape({ type: 'circle', radiusM: 99999 }).radiusM, DIPS_SHAPE_MAX_RADIUS_M,
    '半径は上限 5000m に丸める');
  assert.equal(normalizeDipsShape({ type: 'circle', radiusM: -5 }).radiusM, 0);
  assert.equal(normalizeDipsShape({ type: 'circle', center: { lat: 120, lng: 139 } }).center, null,
    '緯度の範囲外は中心にしない');
  assert.equal(normalizeDipsShape({ type: 'polygon', center: { lat: 35.1, lng: 139.2 } }).center, null,
    '多角形では中心を持たない');
  assert.equal(normalizeDipsShape({ type: 'route', center: { lat: 35.1, lng: 139.2 } }).center, null,
    '経路では中心を持たない');
  assert.equal(normalizeDipsShape({ type: 'circle', radiusM: 100 }).center, null,
    '旧データ（center なし）はそのまま読める');
  assert.match(buildDipsShapeText(circle), /中心: 35\.681236, 139\.767125/);
  assert.match(buildDipsShapeText(circle), /半径: 124 m/);

  const many = [];
  for (let i = 0; i < 50; i += 1) many.push({ lat: 35 + i * 0.001, lng: 139 + i * 0.001 });
  const capped = normalizeDipsShape({ type: 'polygon', vertices: many });
  assert.equal(capped.vertices.length, DIPS_SHAPE_MAX_VERTICES, '頂点は 40 点まで');
  assert.equal(DIPS_SHAPE_MAX_VERTICES, 40);
});

test('v1.12.0 形状: buildDipsShapeLine と buildDipsShapeItems_ の項目分割・要確認', () => {
  assert.equal(buildDipsShapeLine(null), '');
  assert.equal(buildDipsShapeLine({ type: 'circle', radiusM: 100, center: { lat: 35.1, lng: 139.2 } }),
    '円（中心 35.100000, 139.200000 / 半径 100 m）');
  assert.equal(buildDipsShapeLine({ type: 'route', vertices: [{ lat: 35.1, lng: 139.2 }, { lat: 35.2, lng: 139.3 }] }),
    '経路（線）（頂点 2点）');

  const items = plain(buildDipsShapeItems_({
    type: 'circle', radiusM: 100, center: { lat: 35.1, lng: 139.2 }, savedName: '圃場A'
  }));
  assert.deepEqual(items.map((i) => i.key), ['shapeType', 'shapeCenter', 'shapeRadius', 'shapeName']);
  assert.equal(items[0].value, '円');
  assert.equal(items[1].value, '35.100000, 139.200000');
  assert.equal(items[2].label, '半径');
  assert.equal(items[2].value, '100 m');
  assert.equal(items[0].status, 'ok');

  const short = plain(buildDipsShapeItems_({
    type: 'polygon', vertices: [{ lat: 35.1, lng: 139.2 }, { lat: 35.2, lng: 139.3 }]
  }));
  const shortVertices = short.filter((i) => i.key === 'shapeVertices')[0];
  assert.equal(shortVertices.status, 'review', '多角形3点未満は要確認');
  assert.match(shortVertices.label, /2点：3点以上必要/);
  assert.equal(shortVertices.value, '35.100000, 139.200000\n35.200000, 139.300000');

  const route = plain(buildDipsShapeItems_({
    type: 'route',
    vertices: [{ lat: 35.1, lng: 139.2 }, { lat: 35.2, lng: 139.3 }],
    routeText: '河川敷沿い'
  }));
  assert.equal(route.filter((i) => i.key === 'shapeVertices')[0].status, 'ok', '経路2点は要確認にしない');
  assert.equal(route.filter((i) => i.key === 'shapeRouteText')[0].value, '河川敷沿い');

  const unset = plain(buildDipsShapeItems_(null));
  assert.deepEqual(unset.map((i) => i.key), ['shapeType']);
  assert.equal(unset[0].status, 'empty');
});

test('v1.12.0 形状: 承認の「面積・範囲」へ転記する1行', () => {
  assert.equal(buildDipsApprovalAreaText(null), '');
  assert.equal(
    buildDipsApprovalAreaText({
      type: 'circle', radiusM: 100, center: { lat: 35.681236, lng: 139.767125 }, savedName: '圃場A'
    }),
    '圃場A / 円 中心 35.681236, 139.767125 半径 100m'
  );
  assert.equal(
    buildDipsApprovalAreaText({ type: 'circle', center: { lat: 35.681236, lng: 139.767125 } }),
    '円 中心 35.681236, 139.767125 半径 要確認',
    '半径が未入力なら要確認と書く'
  );
  assert.equal(
    buildDipsApprovalAreaText({
      type: 'polygon',
      vertices: [{ lat: 35.1, lng: 139.2 }, { lat: 35.2, lng: 139.3 }, { lat: 35.3, lng: 139.4 }]
    }),
    '多角形 3点: 35.100000,139.200000 / 35.200000,139.300000 / 35.300000,139.400000'
  );
  assert.equal(buildDipsApprovalAreaText({ type: 'route', vertices: [] }), '経路（線）（頂点 要確認）');
});

test('v1.12.0 形状: 地図の座標変換（往復・向き・距離・半径の画素）', () => {
  const point = dipsShapeLngLatToPoint(35.681236, 139.767125, 16);
  const back = plain(dipsShapePointToLngLat(point.x, point.y, 16));
  assert.deepEqual(back, { lat: 35.681236, lng: 139.767125 }, 'タイル座標を経由して元の座標へ戻る');

  const center = plain(dipsShapePixelToLngLat(35.681236, 139.767125, 16, 300, 220, 150, 110));
  assert.deepEqual(center, { lat: 35.681236, lng: 139.767125 }, '地図の中心の画素は中心の座標');

  const east = dipsShapePixelToLngLat(35.681236, 139.767125, 16, 300, 220, 150 + 256, 110);
  assert.ok(east.lng > 139.767125, '右の画素は東（経度が大きい）');
  assert.ok(Math.abs(east.lat - 35.681236) < 1e-5, '同じ高さなら緯度はほぼ変わらない');
  const north = dipsShapePixelToLngLat(35.681236, 139.767125, 16, 300, 220, 150, 110 - 256);
  assert.ok(north.lat > 35.681236, '上の画素は北（緯度が大きい）');

  // z16・緯度35度の 1px は約 2.0m（156543.03 * cos(35°) / 2^16）
  const mpp = dipsShapeMetersPerPixel(35, 16);
  assert.ok(mpp > 1.8 && mpp < 2.2, 'm/px が想定外: ' + mpp);
  assert.ok(Math.abs(dipsShapeRadiusPx(100, 35, 16) - 100 / mpp) < 1e-9);
  assert.ok(Math.abs(dipsShapeRadiusPx(100, 35, 17) / dipsShapeRadiusPx(100, 35, 16) - 2) < 1e-9,
    '1段拡大すると同じ半径は2倍の画素になる');
  assert.equal(dipsShapeRadiusPx(0, 35, 16), 0);

  const same = dipsShapeRelativePixel(35.681236, 139.767125, 16, 35.681236, 139.767125);
  assert.ok(Math.abs(same.x) < 1e-9 && Math.abs(same.y) < 1e-9);
  const shifted = dipsShapeRelativePixel(35.681236, 139.777125, 16, 35.681236, 139.767125);
  assert.ok(shifted.x > 0, '東にある点は右（x が正）');
});

test('v1.13.0 半径スライダー: 0〜1000 を 1〜5000m へ対数で割り当てる', () => {
  assert.equal(DIPS_SHAPE_RADIUS_SLIDER_MAX, 1000);
  // 両端は 1m / 5000m
  assert.equal(dipsShapeSliderToRadius_(0), 1);
  assert.equal(dipsShapeSliderToRadius_(1000), DIPS_SHAPE_MAX_RADIUS_M);
  // 範囲外は丸める
  assert.equal(dipsShapeSliderToRadius_(-50), 1);
  assert.equal(dipsShapeSliderToRadius_(9999), DIPS_SHAPE_MAX_RADIUS_M);
  assert.equal(dipsShapeSliderToRadius_('abc'), 1);
  // 中央は幾何平均あたり（1 と 5000 の対数の中点 = 約 70.7m）で、線形（2500m）ではない
  const mid = dipsShapeSliderToRadius_(500);
  assert.ok(mid > 65 && mid < 76, '中央の半径が想定外: ' + mid);
  // 同じスライダー幅でも、小さい半径のほうが細かく動く（対数の割り当て）
  const low = dipsShapeSliderToRadius_(200) - dipsShapeSliderToRadius_(100);
  const high = dipsShapeSliderToRadius_(900) - dipsShapeSliderToRadius_(800);
  assert.ok(high > low * 10, '対数の割り当てになっていない: ' + low + ' / ' + high);
  // 0→1000 で単調に増える
  let prev = 0;
  for (let v = 0; v <= 1000; v += 1) {
    const r = dipsShapeSliderToRadius_(v);
    assert.ok(r >= prev, 'スライダーで半径が減った: ' + v);
    prev = r;
  }

  // 半径 → スライダー → 半径 の往復で元の半径に戻る（小数の丸めの範囲で）
  [1, 30, 120, 150, 500, 1234, 5000].forEach((radius) => {
    const slider = dipsShapeRadiusToSlider_(radius);
    assert.ok(slider >= 0 && slider <= 1000, 'スライダーの範囲外: ' + slider);
    const back = dipsShapeSliderToRadius_(slider);
    assert.ok(Math.abs(back - radius) <= Math.max(1, radius * 0.02),
      '往復で半径がずれる: ' + radius + ' → ' + slider + ' → ' + back);
  });
  // 未設定（0）と 1m はスライダー 0
  assert.equal(dipsShapeRadiusToSlider_(0), 0);
  assert.equal(dipsShapeRadiusToSlider_(1), 0);
  assert.equal(dipsShapeRadiusToSlider_(null), 0);
});

test('parseDipsVertices: 緯度経度の範囲外・不正行を捨てる', () => {
  const list = parseDipsVertices('35.681236, 139.767125\n999, 139.0\nabc\n-33.86,151.20');
  assert.equal(list.length, 2);
  assert.equal(list[0].lat, 35.681236);
  assert.equal(list[1].lng, 151.2);
});

test('evaluateApprovalCoverage: 期間・機体・操縦者で covered / out_of_range / unknown', () => {
  const approval = {
    validFrom: '2026-12-01', validTo: '2026-12-31',
    droneIds: ['DRN-0001'], pilotIds: ['PLT-0001'],
    purpose: '空撮、測量', insuranceId: 'INSR-0001'
  };
  const flight = {
    date: '2026-12-12', droneId: 'DRN-0001', pilotId: 'PLT-0001',
    purpose: '空撮', insuranceId: 'INSR-0001'
  };
  const covered = plain(evaluateApprovalCoverage(approval, flight, {}, {}, { validTo: '2027-01-01' }));
  assert.equal(covered.overall, 'covered');
  assert.equal(covered.periodOk, true);
  assert.equal(covered.airspaceOk, null, '地理的な包含は判定しない');

  const expired = plain(evaluateApprovalCoverage(approval, Object.assign({}, flight, { date: '2027-01-05' }), {}, {}, {}));
  assert.equal(expired.overall, 'out_of_range');
  assert.equal(expired.periodOk, false);

  const none = plain(evaluateApprovalCoverage(null, flight, {}, {}, null));
  assert.equal(none.overall, 'unknown');
});

test('buildApprovalSummary: STEP構成・カテゴリー・ローカルPII表示', () => {
  const summary = buildApprovalSummary({
    approval: {
      applicationType: 'blanket_with_location', manualType: '02', approvalNumber: 'APR-1',
      validFrom: '2026-12-01', validTo: '2026-12-31', purpose: '空撮', airspace: 'DID',
      flightMethod: '夜間', locationName: '香取市', areaText: '半径100m',
      droneIds: ['DRN-0001'], pilotIds: ['PLT-0001'], insuranceId: 'INSR-0001',
      coordinationText: '河川管理者へ連絡済み', additionalStandardsText: '補助者2名'
    },
    flight: {
      date: '2026-12-12', category: 'カテゴリーⅡB', specificFlags: ['DID（人口集中地区）'],
      purpose: 'インフラ点検・保守', hasClearZone: true, takeoffTime: '09:00', landingTime: '10:00'
    },
    drone: { modelName: 'テスト機体', maker: 'テスト' },
    pilot: {
      name: 'テスト 太郎', licenseNo: 'JP1234567890', licenseType: '二等無人航空機操縦士',
      licenseEndorsements: ['夜間飛行'], contact: '090-0000-0000'
    },
    insurance: { company: 'テスト保険', policyNo: 'POL-1', validTo: '2027-03-31' },
    coverage: { overall: 'covered' }
  });
  assert.equal(summary.blocks.length, 6);
  assert.deepEqual(plain(summary.blocks.map((b) => b.key)),
    ['preregister', 'category', 'step1', 'step2', 'step3', 'step4']);
  const items = summary.blocks.flatMap((b) => plain(b.items));
  const byKey = (key) => items.filter((i) => i.key === key)[0];
  assert.equal(byKey('licenseNo').value, 'JP1234567890');
  assert.equal(byKey('policyNo').value, 'POL-1');
  assert.equal(byKey('purpose').value, 'インフラ点検・保守', '確定済みの目的は正規ラベル');
  assert.equal(byKey('restrictions').value, '人・家屋の密集地域の上空');
  assert.equal(byKey('altitude').label, '飛行高度');
  assert.equal(byKey('speed').label, '飛行速度');
  assert.match(byKey('specific').value, /特定飛行/);

  const reviewSummary = buildApprovalSummary({
    flight: { date: '2026-12-12', category: 'カテゴリーⅠ', purpose: '訓練・練習' }
  });
  const reviewItems = reviewSummary.blocks.flatMap((b) => plain(b.items));
  assert.equal(reviewItems.filter((i) => i.key === 'purpose')[0].value, DIPS_REVIEW_LABEL,
    '訓練・練習は要確認のまま');
});

test('buildNotificationSummary: 日時表記・30文字カウント・形状テキスト', () => {
  const summary = buildNotificationSummary({
    approval: { approvalNumber: 'APR-1', validFrom: '2026-12-01', validTo: '2026-12-31' },
    flight: {
      date: '2026-12-12', takeoffTime: '9:05', landingTime: '10:00',
      planName: '香取市 河川敷 空撮', shape: { type: 'circle', radiusM: 100 },
      lat: 35.681236, lng: 139.767125, takeoffPlace: '香取市小見川', landingPlace: '香取市小見川',
      purpose: '空撮', category: 'カテゴリーⅡB', specificFlags: ['DID（人口集中地区）']
    },
    drone: { modelName: 'テスト機体', registrationNo: 'JU1234567890', remoteIdConfigured: true },
    pilot: { name: 'テスト 太郎', licenseNo: 'JP123', licenseType: '二等無人航空機操縦士' },
    insurance: { company: 'テスト保険', validTo: '2027-03-31' }
  });
  const items = summary.blocks.flatMap((b) => plain(b.items));
  const byKey = (key) => items.filter((i) => i.key === key)[0];
  assert.equal(byKey('dateTimeFrom').value, '2026/12/12 09:05');
  assert.equal(byKey('planNameCount').value, '10/30文字');
  assert.equal(byKey('shapeType').value, '円');
  assert.equal(byKey('shapeRadius').value, '100 m');
  assert.equal(byKey('shapeCenter').value, '');
  assert.equal(byKey('shapeCenter').status, 'empty');
  assert.equal(byKey('remoteId').value, '設定済み');
  assert.equal(byKey('altitude').label, '飛行高度');
  assert.equal(byKey('speed').label, '飛行速度');
  assert.match(byKey('coordinates').value, /35\.681236, 139\.767125/);
});

test('buildDipsWarnings: 通報漏れ・中止＋通報済み・通報不要の矛盾・取消', () => {
  const specific = {
    flightId: 'FLT-1', date: '2026-12-30', category: 'カテゴリーⅡB',
    specificFlags: ['DID（人口集中地区）'], purpose: '空撮', notificationStatus: 'pending',
    planStatus: 'flown'
  };
  const base = { approval: null, coverage: null, today: '2026-12-12' };
  const pending = buildDipsWarnings(Object.assign({}, base, { flight: specific }));
  const pendingCodes = pending.map((w) => w.code);
  assert.ok(pendingCodes.indexOf('not_notified') !== -1);
  assert.ok(pendingCodes.indexOf('no_approval') !== -1);
  assert.equal(pending[0].level, 'red', '赤を先頭に並べる');

  const notifiedCancelled = buildDipsWarnings(Object.assign({}, base, {
    flight: Object.assign({}, specific, {
      planStatus: 'cancelled', notificationStatus: 'notified',
      notifiedAt: '2026-12-10 10:00:00', updatedAt: '2026-12-09 09:00:00'
    })
  }));
  assert.ok(notifiedCancelled.map((w) => w.code).indexOf('notified_cancelled') !== -1);

  const conflict = buildDipsWarnings(Object.assign({}, base, {
    flight: Object.assign({}, specific, { notificationStatus: 'not_required' })
  }));
  assert.ok(conflict.map((w) => w.code).indexOf('not_required_conflict') !== -1);

  const cancelled = buildDipsWarnings(Object.assign({}, base, {
    flight: Object.assign({}, specific, { notificationStatus: 'notification_cancelled' })
  }));
  assert.ok(cancelled.map((w) => w.code).indexOf('notification_cancelled') !== -1);

  const all = JSON.stringify(pending.concat(notifiedCancelled, conflict, cancelled));
  assert.ok(all.indexOf('unnotified') === -1, 'unnotified を警告コード・文言に使わない');
  assert.deepEqual(plain(dipsWarningCounts(pending)), { red: 1, yellow: 2, total: 3 });
});

test('isSpecificFlight: カテゴリーⅠと非特定飛行だけ false', () => {
  assert.equal(isSpecificFlight({ category: 'カテゴリーⅠ', specificFlags: [] }), false);
  assert.equal(isSpecificFlight({ category: 'カテゴリーⅠ', specificFlags: ['非特定飛行'] }), false);
  assert.equal(isSpecificFlight({ category: 'カテゴリーⅡB', specificFlags: [] }), true);
  assert.equal(isSpecificFlight({ category: '', specificFlags: ['夜間'] }), true);
});

test('buildDipsCopyText / dipsItemCopyValue: 役割分離と未入力の誤ペースト対策', () => {
  const blocks = [{
    key: 'b1', title: '見出し', items: [
      { key: 'a', label: '項目A', value: '値A', status: 'ok' },
      { key: 'b', label: '項目B', value: '', status: 'empty' },
      { key: 'c', label: '項目C', value: DIPS_REVIEW_LABEL, status: 'review' }
    ]
  }];
  assert.equal(dipsItemCopyValue('値A'), '値A');
  assert.equal(dipsItemCopyValue(''), '');
  assert.equal(dipsItemCopyValue('—'), '');
  assert.equal(dipsItemCopyValue(DIPS_EMPTY_LABEL), '');

  const block = buildDipsCopyText(blocks, 'block');
  assert.match(block, /\[見出し\]/);
  assert.match(block, /項目A: 値A/);
  assert.match(block, /項目B: （未入力）/);
  assert.match(block, /項目C: 要確認/);

  const all = buildDipsCopyText(blocks, 'all', { title: '申請用サマリー', generatedAt: '2026-12-12 10:00:00' });
  assert.match(all, /DIPS転記用サマリー（申請用サマリー）/);
  assert.match(all, /生成: 2026-12-12 10:00:00/);
  assert.match(all, /DIPSへは送信しません/);
});

/* ===== 段階C: 点検整備記録・当日現場チェック・backup PII 除去 ===== */

test('点検整備の種別: 定期点検・修理だけが20時間基準をリセットする', () => {
  assert.deepEqual(plain(MAINTENANCE_TYPES), ['20時間定期点検', '部品交換', '修理', '改造']);
  assert.deepEqual(plain(PERIODIC_RESET_TYPES), ['20時間定期点検', '修理']);
  assert.equal(isMaintenanceType('改造'), true);
  assert.equal(isMaintenanceType('部品交換'), true);
  assert.equal(isMaintenanceType('飛行前'), false, '日常点検（飛行前/飛行後）は点検整備記録ではない');
  assert.equal(isMaintenanceType(''), false);
  assert.equal(isPeriodicResetType('20時間定期点検'), true);
  assert.equal(isPeriodicResetType('修理'), true);
  assert.equal(isPeriodicResetType('改造'), false);
  assert.equal(isPeriodicResetType('部品交換'), false);
});

test('validateMaintenanceRecord_: 実施日・種別・内容が必須、次回目安・実施者は任意', () => {
  assert.deepEqual(plain(validateMaintenanceRecord_({ date: '2026-12-17', type: '改造', content: 'カメラ換装' })), {});
  const empty = validateMaintenanceRecord_({});
  assert.ok(empty.date && empty.type && empty.content);
  const blankContent = validateMaintenanceRecord_({ date: '2026-12-17', type: '修理', content: '   ' });
  assert.deepEqual(Object.keys(blankContent), ['content']);
  const unknownType = validateMaintenanceRecord_({ date: '2026-12-17', type: '点検', content: 'x' });
  assert.deepEqual(Object.keys(unknownType), ['type']);
  // 次回目安・実施者が無くてもエラーにしない（任意）
  assert.deepEqual(plain(validateMaintenanceRecord_({ date: '2026-12-17', type: '部品交換', content: 'プロペラ交換', nextDue: '', inspector: '' })), {});
});

test('当日現場チェック: 4項目・未選択はブロック、NG は警告つきで保存可', () => {
  assert.equal(FIELD_CHECK_ITEMS.length, 4);
  assert.deepEqual(plain(FIELD_CHECK_ITEMS.map((i) => i.id)),
    ['emergencyAirspace', 'peopleVehicles', 'helperRoles', 'health']);
  assert.deepEqual(plain(FIELD_CHECK_ITEMS.map((i) => i.label)),
    ['緊急用務空域の当日確認', '人・車の状況変化', '補助者役割共有', '体調']);

  // 未選択は missing に列挙される
  assert.equal(fieldCheckMissing_({}).length, 4);
  const partial = { emergencyAirspace: FIELD_CHECK_OK, peopleVehicles: FIELD_CHECK_OK, helperRoles: FIELD_CHECK_OK };
  assert.deepEqual(plain(fieldCheckMissing_(partial)), ['体調']);
  const partialSummary = summarizeFieldChecks(partial);
  assert.equal(partialSummary.complete, false);
  assert.equal(partialSummary.filled, 3);
  assert.equal(partialSummary.result, '');

  // 未知の値は未選択として扱う
  assert.equal(fieldCheckMissing_({ emergencyAirspace: 'MAYBE' }).length, 4);
  assert.deepEqual(plain(normalizeFieldChecks_({ emergencyAirspace: 'OK', unknown: 'OK', health: 'NG' })),
    { emergencyAirspace: 'OK', health: 'NG' });

  // すべて選択 + NG が1件 → 要確認（保存は可能）
  const ng = { emergencyAirspace: FIELD_CHECK_OK, peopleVehicles: FIELD_CHECK_OK, helperRoles: FIELD_CHECK_OK, health: FIELD_CHECK_NG };
  const ngSummary = summarizeFieldChecks(ng);
  assert.equal(ngSummary.complete, true);
  assert.equal(ngSummary.ng, 1);
  assert.equal(ngSummary.result, '要確認');
  assert.match(ngSummary.ngLabels[0], /体調（不安あり）/);

  // すべて OK → 問題なし
  const ok = { emergencyAirspace: 'OK', peopleVehicles: 'OK', helperRoles: 'OK', health: 'OK' };
  assert.equal(summarizeFieldChecks(ok).result, '問題なし');
  assert.equal(summarizeFieldChecks(ok).ng, 0);
});

test('stripBackupPii_: /api/backup へ PII（氏名・技能証明番号・連絡先・保険証券番号・実施者・緊急連絡先）を送らない', () => {
  const db = {
    pilots: [{ pilotId: 'PLT-0001', name: '山田 太郎', licenseNo: 'LIC-123', contact: '090-0000-0000', licenseType: '一等' }],
    insurances: [{ insuranceId: 'INSR-0001', company: 'A社', policyNo: 'POL-999' }],
    approvals: [{ approvalId: 'APR-0001', emergencyContact: '090-9999-8888', notes: '河川敷' }],
    flights: [{
      flightId: 'FLT-0001',
      emergencyContact: '090-9999-8888',
      pilotSnapshot: { pilotId: 'PLT-0001', name: '山田 太郎', licenseNo: 'LIC-123' },
      insuranceSnapshot: { insuranceId: 'INSR-0001', policyNo: 'POL-999' }
    }],
    inspections: [{ inspectionId: 'INS-0001', type: '飛行前', inspector: '山田 太郎', items: { '機体全般': 'OK' } }],
    drones: [{ droneId: 'DRN-0001', modelName: 'テスト機' }]
  };
  const payload = {
    'drone-log:mock:v1': JSON.stringify(db),
    'drone-log:inspector': '山田 太郎',
    'drone-log:last-pilot': 'PLT-0001',
    'drone-log:bff-base-url:v1': 'https://example.ts.net'
  };
  const stripped = stripBackupPii_(payload);
  const restored = JSON.parse(stripped['drone-log:mock:v1']);

  assert.deepEqual(plain(restored.pilots), [{ pilotId: 'PLT-0001', licenseType: '一等' }]);
  assert.deepEqual(plain(restored.insurances), [{ insuranceId: 'INSR-0001', company: 'A社' }]);
  // emergencyContact は承認・飛行の両方から除去する（他の項目は残す）
  assert.deepEqual(plain(restored.approvals), [{ approvalId: 'APR-0001', notes: '河川敷' }]);
  assert.equal(restored.flights[0].emergencyContact, undefined);
  assert.deepEqual(plain(restored.flights[0].pilotSnapshot), { pilotId: 'PLT-0001' });
  assert.deepEqual(plain(restored.flights[0].insuranceSnapshot), { insuranceId: 'INSR-0001' });
  assert.deepEqual(plain(restored.inspections[0]),
    { inspectionId: 'INS-0001', type: '飛行前', items: { '機体全般': 'OK' } });
  assert.deepEqual(plain(restored.drones), [{ droneId: 'DRN-0001', modelName: 'テスト機' }]);

  // drone-log:inspector キーは丸ごと落とす。非 JSON の値はそのまま残す
  assert.equal(Object.prototype.hasOwnProperty.call(stripped, 'drone-log:inspector'), false);
  assert.equal(stripped['drone-log:last-pilot'], 'PLT-0001');
  assert.equal(stripped['drone-log:bff-base-url:v1'], 'https://example.ts.net');
  assert.ok(BACKUP_PII_KEYS.indexOf('licenseNo') !== -1 && BACKUP_PII_KEYS.indexOf('policyNo') !== -1);
  assert.ok(BACKUP_PII_KEYS.indexOf('emergencyContact') !== -1);

  // 送信内容（JSON 全体）に PII の値が残らない
  const text = JSON.stringify(stripped);
  ['LIC-123', 'POL-999', '090-0000-0000', '090-9999-8888', '山田'].forEach((secret) => {
    assert.equal(text.indexOf(secret), -1, 'PII が残っています: ' + secret);
  });

  // 入力は変更しない
  assert.match(payload['drone-log:mock:v1'], /LIC-123/);
  assert.equal(payload['drone-log:inspector'], '山田 太郎');

  // 壊れた JSON / 空入力でも落ちない
  assert.deepEqual(plain(stripBackupPii_({ 'drone-log:x': '{broken' })), { 'drone-log:x': '{broken' });
  assert.deepEqual(plain(stripBackupPii_(null)), {});
});


test('点検整備記録の専用 CSV: 実施日・種別・内容・次回目安を1行にし、旧記録は memo を内容にする', () => {
  const headers = maintenanceCsvHeader_();
  assert.deepEqual(plain(headers),
    ['記録ID', '実施日', '機体登録記号', '機種名（種類及び型式）', '種別', '内容', '次回目安', '実施者', '結果', '備考', '飛行ID']);

  const rows = buildMaintenanceCsvRows_([
    {
      inspectionId: 'INS-0002', inspectionDate: '2026-12-17', registrationNo: 'JU1234', droneName: 'テスト機',
      type: '改造', content: 'カメラ換装', nextDue: '2027-03-01', inspector: '山田', result: '合格',
      memo: '注記', flightId: ''
    },
    {
      inspectionId: 'INS-0001', inspectionDate: '2026-11-01', registrationNo: 'JU1234', droneName: 'テスト機',
      type: '20時間定期点検', content: '', nextDue: '', inspector: '', result: '合格',
      memo: '旧記録の備考', flightId: ''
    }
  ]);
  assert.equal(rows.length, 2);
  assert.deepEqual(plain(rows[0]),
    ['INS-0002', '2026-12-17', 'JU1234', 'テスト機', '改造', 'カメラ換装', '2027-03-01', '山田', '合格', '注記', '']);
  assert.equal(rows[1][5], '旧記録の備考', '旧記録は memo を内容として出力する');
  assert.equal(rows[1][6], '');
  assert.equal(rows[1][7], '');
});

/* --- マニュアル条件照合メモ（段階C-2b・表示専用） ------------------------- */

/** 照合メモの評価に使う最小の入力（既定は共通ルールが何も出ない状態） */
const memoInput = (over) => Object.assign({
  manualType: '01', flags: [], hasClearZone: true, purpose: '空撮', emergencyContact: '090-0000-0000'
}, over || {});

test('MANUAL_MATCH_RULES: 宣言的テーブル（id一意・severity・出典キーが DIPS_SOURCES に存在・関数なし）', () => {
  assert.ok(MANUAL_MATCH_RULES.length >= 14, 'ルール数が想定より少ない: ' + MANUAL_MATCH_RULES.length);
  const seen = {};
  MANUAL_MATCH_RULES.forEach((rule) => {
    assert.ok(rule.id, 'id がありません');
    assert.equal(!!seen[rule.id], false, 'id が重複しています: ' + rule.id);
    seen[rule.id] = true;
    assert.ok(rule.severity === 'red' || rule.severity === 'amber', rule.id + ' の severity が不正: ' + rule.severity);
    assert.ok(Array.isArray(rule.manualTypes) && rule.manualTypes.length > 0, rule.id + ' の manualTypes が空です');
    rule.manualTypes.forEach((t) => {
      assert.ok(t === '01' || t === '02', rule.id + ' の manualTypes が不正: ' + t);
    });
    assert.ok(DIPS_SOURCES[rule.sourceKey], rule.id + ' の sourceKey が DIPS_SOURCES にありません: ' + rule.sourceKey);
    assert.ok(rule.note && rule.sourceSection && rule.sourcePage, rule.id + ' に注記・出典が欠けています');
    assert.match(rule.reviewedAtOrVersion, /^\d{4}-\d{2}-\d{2}$/, rule.id + ' の確認日が日付ではありません');
    Object.keys(rule).forEach((key) => {
      assert.notEqual(typeof rule[key], 'function', rule.id + ' に関数が入っています: ' + key);
    });
    assert.ok(rule.requires && typeof rule.requires === 'object', rule.id + ' に requires がありません');
    Object.keys(rule.requires).forEach((key) => {
      assert.ok(['flagsAll', 'flagsAny', 'purposes', 'clearZone', 'missingField'].includes(key),
        rule.id + ' の requires に未知のキーがあります: ' + key);
      assert.notEqual(typeof rule.requires[key], 'function', rule.id + ' の requires に関数が入っています: ' + key);
    });
  });
  assert.ok(DIPS_SOURCES.mlitManual01 && DIPS_SOURCES.mlitManual02, '標準マニュアル01/02 の出典がありません');
  assert.equal(DIPS_SOURCES.mlitManual01.version, '令和7年12月26日版');
  assert.equal(DIPS_SOURCES.mlitManual02.version, '令和7年12月26日版');
});

test('evaluateManualMatchMemo: 02＋夜間＋目視外は赤（night_bvlos）、01 では 02 固有ルールを出さない', () => {
  const r02 = evaluateManualMatchMemo(memoInput({ manualType: '02', flags: ['夜間', '目視外'] }));
  assert.equal(r02.items[0].id, 'night_bvlos');
  assert.equal(r02.items[0].severity, 'red');
  assert.equal(r02.items[0].reason, '夜間＋目視外');
  assert.equal(r02.counts.red, 1);
  const ids02 = r02.items.map((item) => item.id);
  assert.ok(ids02.includes('bvlos_helper'), '目視外の補助者ルールがありません: ' + ids02);
  assert.ok(ids02.includes('night_setup'), '夜間の灯火・訓練ルールがありません: ' + ids02);

  const r01 = evaluateManualMatchMemo(memoInput({ manualType: '01', flags: ['夜間', '目視外'] }));
  const ids01 = r01.items.map((item) => item.id);
  assert.ok(ids01.includes('night_bvlos'), '共通ルールが 01 で出ていません: ' + ids01);
  ids01.forEach((id) => {
    assert.ok(MANUAL_MATCH_RULES.filter((rule) => rule.id === id)[0].manualTypes.includes('01'),
      '01 に 02 固有ルールが混ざっています: ' + id);
  });
});

test('evaluateManualMatchMemo: 02のDID・空港周辺・150m以上・催し・趣味・研究開発は赤（対象外）', () => {
  const redOf = (input) => evaluateManualMatchMemo(memoInput(input)).items
    .filter((item) => item.severity === 'red').map((item) => item.id);

  assert.deepEqual(plain(redOf({ manualType: '02', flags: ['DID（人口集中地区）', '夜間'] })), ['m02_did_night']);
  assert.deepEqual(plain(redOf({ manualType: '02', flags: ['DID（人口集中地区）', '目視外'] })), ['m02_did_bvlos']);
  assert.deepEqual(plain(redOf({ manualType: '02', flags: ['空港周辺'] })), ['m02_airspace_out_of_scope']);
  assert.deepEqual(plain(redOf({ manualType: '02', flags: ['150m以上'] })), ['m02_airspace_out_of_scope']);
  assert.deepEqual(plain(redOf({ manualType: '02', flags: ['イベント'] })), ['m02_event_out_of_scope']);
  assert.deepEqual(plain(redOf({ manualType: '02', purpose: '趣味' })), ['m02_purpose_out_of_scope']);
  assert.deepEqual(plain(redOf({ manualType: '02', purpose: '研究開発' })), ['m02_purpose_out_of_scope']);
  // 01 では同じフラグでも 02 固有の赤は出ない（event は 01 の event_setup＝黄）
  assert.deepEqual(plain(redOf({ manualType: '01', flags: ['イベント'] })), []);
  const event01 = evaluateManualMatchMemo(memoInput({ manualType: '01', flags: ['イベント'] })).items;
  assert.deepEqual(plain(event01.map((item) => item.id + ':' + item.severity)), ['event_setup:amber']);
  const airport01 = evaluateManualMatchMemo(memoInput({ manualType: '01', flags: ['空港周辺'] })).items;
  assert.deepEqual(plain(airport01.map((item) => item.id + ':' + item.severity)), ['airport_150m_contact:amber']);
});

test('evaluateManualMatchMemo: 立入管理なし・目視外・DID/30m・夜間・緊急連絡先未入力・危険物/物件投下を黄で拾う', () => {
  const amberIds = (input) => evaluateManualMatchMemo(memoInput(input)).items
    .filter((item) => item.severity === 'amber').map((item) => item.id);

  assert.deepEqual(plain(amberIds({ hasClearZone: false })), ['clear_zone_not_applied']);
  assert.deepEqual(plain(amberIds({ flags: ['目視外'] })), ['bvlos_helper']);
  assert.deepEqual(plain(amberIds({ flags: ['DID（人口集中地区）'] })), ['did_30m_propguard']);
  assert.deepEqual(plain(amberIds({ flags: ['人・物件から30m未満'] })), ['did_30m_propguard']);
  assert.deepEqual(plain(amberIds({ flags: ['夜間'] })), ['night_setup']);
  assert.deepEqual(plain(amberIds({ emergencyContact: '' })), ['emergency_contact_missing']);
  assert.deepEqual(plain(amberIds({ flags: ['危険物輸送'] })), ['hazmat_drop_setup']);
  assert.deepEqual(plain(amberIds({ flags: ['物件投下'] })), ['hazmat_drop_setup']);
  // 入力済みなら未入力ルールは出ない
  assert.deepEqual(plain(amberIds({ emergencyContact: '090-0000-0000' })), []);
});

test('evaluateManualMatchMemo: 承認未選択は 01/02 共通ルールだけ評価し、manualTypeMissing を立てる', () => {
  const none = evaluateManualMatchMemo(memoInput({ manualType: '', flags: ['夜間', '目視外'] }));
  assert.equal(none.manualTypeMissing, true);
  assert.equal(none.manualType, '');
  assert.ok(none.manualTypeMissingText);
  const ids = none.items.map((item) => item.id);
  assert.ok(ids.includes('night_bvlos'), '共通ルールが出ていません: ' + ids);

  // 01/02 で異なるルール（02の対象外・01の空港周辺）は承認未選択では出さない
  const airport = evaluateManualMatchMemo(memoInput({ manualType: '', flags: ['空港周辺'] }));
  assert.equal(airport.items.length, 0);
  assert.equal(airport.neutral, true);
  assert.ok(airport.neutralText);
});

test('evaluateManualMatchMemo: キー入力とラベル入力は同じ結果、赤→黄の順、入力を変更せず PII を返さない', () => {
  const byLabel = evaluateManualMatchMemo(memoInput({ manualType: '02', flags: ['夜間', '目視外', 'DID（人口集中地区）'] }));
  const byKey = evaluateManualMatchMemo(memoInput({ manualType: '02', flags: ['night', 'bovlos', 'did'] }));
  assert.deepEqual(plain(byLabel.items.map((item) => item.id)), plain(byKey.items.map((item) => item.id)));
  assert.deepEqual(plain(manualMatchFlagKeys_(['夜間', 'bovlos', 'DID（人口集中地区）'])), ['night', 'bovlos', 'did']);

  const ids = byLabel.items.map((item) => item.id + ':' + item.severity);
  const firstAmber = ids.findIndex((v) => v.endsWith(':amber'));
  const lastRed = ids.map((v) => v.endsWith(':red')).lastIndexOf(true);
  assert.ok(lastRed < firstAmber, '赤が黄より前に並んでいません: ' + ids);

  const input = memoInput({ manualType: '02', flags: ['夜間', '目視外'], emergencyContact: '090-1111-2222' });
  const snapshot = JSON.stringify(input);
  const result = evaluateManualMatchMemo(input);
  assert.equal(JSON.stringify(input), snapshot, '入力オブジェクトを変更しています');
  assert.equal(JSON.stringify(result).indexOf('090-1111-2222'), -1, '結果に緊急連絡先の値が含まれています');
  assert.equal(manualMatchFlagLabel_('night'), '夜間');
  assert.equal(manualMatchFlagLabel_('unknownKey'), 'unknownKey');
});

test('evaluateManualMatchMemo: ディスクレーマーを必ず返し、断定する文言を含まない', () => {
  const result = evaluateManualMatchMemo(memoInput({ manualType: '02', flags: ['夜間', '目視外'], hasClearZone: false }));
  assert.equal(result.disclaimer, MANUAL_MATCH_DISCLAIMER);
  assert.equal(result.label, MANUAL_MATCH_LABEL);
  assert.ok(result.disclaimer.indexOf('判定するものではありません') !== -1);
  const text = JSON.stringify(MANUAL_MATCH_RULES.map((rule) => rule.note)) + JSON.stringify(result);
  ['許可不要', '問題ありません', '飛行可能です', '安全です', 'OK'].forEach((word) => {
    assert.equal(text.indexOf(word), -1, '断定表現が含まれています: ' + word);
  });
  assert.ok(MANUAL_MATCH_FLAG_ALIASES && MANUAL_MATCH_FLAG_ALIASES.night.includes('夜間'));
});

/* ===== v1.10.0: ゴミデータ削除（tombstone） ===== */

test('classifyJunkFlight_: 下書き・飛行待機・中止だけを削除対象にし、完了と不明値は削除しない', () => {
  assert.equal(classifyJunkFlight_({ status: 'pre_flight_ready', planStatus: 'ready', logStatus: 'ready' }), JUNK_KIND.PRE_FLIGHT_READY);
  assert.equal(classifyJunkFlight_({ status: 'cancelled', planStatus: 'cancelled', logStatus: 'none' }), JUNK_KIND.CANCELLED);
  assert.equal(classifyJunkFlight_({ status: 'pre_flight_ready', planStatus: 'draft', logStatus: 'none' }), JUNK_KIND.DRAFT);

  // 完了を示す値はどれか1つでも当てはまれば削除対象外（安全側）
  assert.equal(classifyJunkFlight_({ status: 'completed', planStatus: 'flown', logStatus: 'completed' }), '');
  assert.equal(classifyJunkFlight_({ status: 'pre_flight_ready', logStatus: 'completed' }), '');
  assert.equal(classifyJunkFlight_({ status: 'cancelled', planStatus: 'flown' }), '');
  // 旧データ（status なし）・不明値は完了扱い
  assert.equal(classifyJunkFlight_({}), '');
  assert.equal(classifyJunkFlight_({ status: 'unknown-state' }), '');
  assert.equal(classifyJunkFlight_(null), '');
  assert.equal(classifyJunkFlight_(undefined), '');
});

test('summarizeJunkFlights_: 内訳と一覧を作り、完了は除外する', () => {
  const summary = summarizeJunkFlights_([
    { flightId: 'FLT-0001', date: '2026-11-01', takeoffPlace: '千葉県香取市', status: 'completed', planStatus: 'flown', logStatus: 'completed' },
    { flightId: 'FLT-0002', date: '2026-11-02', takeoffPlace: '茨城県鹿嶋市', status: 'pre_flight_ready', planStatus: 'ready', logStatus: 'ready' },
    { flightId: 'FLT-0003', date: '2026-11-03', takeoffPlace: '千葉県成田市', status: 'cancelled', planStatus: 'cancelled', logStatus: 'none' },
    { flightId: 'FLT-0004', date: '2026-11-04', takeoffPlace: '', status: 'pre_flight_ready', planStatus: 'draft', logStatus: 'none' }
  ]);
  assert.deepEqual(plain(summary.counts), { total: 3, draft: 1, pre_flight_ready: 1, cancelled: 1 });
  assert.deepEqual(plain(summary.items.map((it) => it.flightId + ':' + it.kind)), [
    'FLT-0002:pre_flight_ready',
    'FLT-0003:cancelled',
    'FLT-0004:draft'
  ]);
  assert.equal(summary.items[0].place, '茨城県鹿嶋市');
});

test('parseTombstones_: 壊れた入力は空、余計な項目は捨て、重複を除き上限で古い方を落とす', () => {
  assert.deepEqual(plain(parseTombstones_('')), { version: 1, items: [] });
  assert.deepEqual(plain(parseTombstones_('not-json')), { version: 1, items: [] });
  assert.deepEqual(plain(parseTombstones_({ items: 'x' })), { version: 1, items: [] });

  const parsed = parseTombstones_(JSON.stringify({
    version: 1,
    items: [
      { flightId: 'FLT-0002', kind: 'pre_flight_ready', deletedAt: '2026-12-18T10:00:00+09:00', name: '山田 太郎', inspector: '鈴木 花子' },
      { flightId: 'FLT-0002', kind: 'cancelled', deletedAt: '2026-12-18T11:00:00+09:00' },
      { flightId: '', kind: 'draft' },
      { flightId: 'FLT-0003', kind: 'unknown-kind', deletedAt: '' }
    ]
  }));
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items[0].flightId, 'FLT-0002');
  assert.equal(parsed.items[0].kind, 'pre_flight_ready');
  assert.equal(parsed.items[1].kind, 'deleted');
  const text = JSON.stringify(parsed);
  assert.equal(text.indexOf('山田'), -1, 'PII が tombstone に残っています');
  assert.equal(text.indexOf('鈴木'), -1, 'PII が tombstone に残っています');

  const many = [];
  for (let i = 1; i <= TOMBSTONE_MAX + 5; i += 1) many.push({ flightId: 'FLT-' + i, kind: 'cancelled' });
  const capped = parseTombstones_({ version: 1, items: many });
  assert.equal(capped.items.length, TOMBSTONE_MAX);
  assert.equal(capped.items[0].flightId, 'FLT-6');
});

test('addTombstone_ / mergeTombstones_ / isTombstoned_: 純粋に追加・統合し、重複を増やさない', () => {
  const base = { version: 1, items: [] };
  const added = addTombstone_(base, 'FLT-0002', 'pre_flight_ready', '2026-12-18T10:00:00+09:00');
  assert.equal(base.items.length, 0, '元のオブジェクトを変更しています');
  assert.equal(added.items.length, 1);
  assert.equal(isTombstoned_(added, 'FLT-0002'), true);
  assert.equal(isTombstoned_(added, 'FLT-9999'), false);

  const again = addTombstone_(added, 'FLT-0002', 'cancelled', '2026-12-18T11:00:00+09:00');
  assert.equal(again.items.length, 1, '同じ flightId を二重に登録しています');
  assert.equal(again.items[0].kind, 'pre_flight_ready');

  const merged = mergeTombstones_(added, JSON.stringify({
    version: 1,
    items: [
      { flightId: 'FLT-0002', kind: 'cancelled' },
      { flightId: 'FLT-0003', kind: 'cancelled' }
    ]
  }));
  assert.deepEqual(plain(merged.items.map((it) => it.flightId)), ['FLT-0002', 'FLT-0003']);
  assert.equal(merged.items[0].kind, 'pre_flight_ready', '先勝ちになっていません');
});

test('filterTombstonedFlights_ / filterTombstonedInspections_: 削除済みだけを除き、元の配列を変更しない', () => {
  const tombstones = { version: 1, items: [{ flightId: 'FLT-0002', kind: 'pre_flight_ready', deletedAt: '' }] };
  const flights = [
    { flightId: 'FLT-0001', status: 'completed' },
    { flightId: 'FLT-0002', status: 'pre_flight_ready' },
    { flightId: 'FLT-0003', status: 'cancelled' }
  ];
  const kept = filterTombstonedFlights_(tombstones, flights);
  assert.deepEqual(plain(kept.map((f) => f.flightId)), ['FLT-0001', 'FLT-0003']);
  assert.equal(flights.length, 3, '元の配列を変更しています');

  const inspections = [
    { id: 'INS-0001', flightId: 'FLT-0001' },
    { id: 'INS-0002', flightId: 'FLT-0002' },
    { id: 'INS-0003', flightId: 'FLT-0003' }
  ];
  assert.deepEqual(plain(filterTombstonedInspections_(tombstones, inspections).map((i) => i.id)), ['INS-0001', 'INS-0003']);

  // tombstone が空なら素通し（コピーを返す）
  assert.deepEqual(plain(filterTombstonedFlights_('', flights).map((f) => f.flightId)), ['FLT-0001', 'FLT-0002', 'FLT-0003']);
});

/* ===== v1.11.0: 現場運用セット（打刻メタ・競合検出・携行ビュー・緊急時カード） ===== */

test('normalizeStampMeta_: 4項目の文字列に揃え、壊れた値は空にする', () => {
  const meta = plain(normalizeStampMeta_({
    takeoffStampTime: '2026-12-27T08:05:00+09:00',
    takeoffStampAt: '2026-12-27 08:05:03',
    landingStampTime: '09:15',
    landingStampAt: '2026-12-27 9:15'
  }));
  assert.deepEqual(meta, {
    takeoffStampTime: '08:05',
    landingStampTime: '09:15',
    takeoffStampAt: '2026-12-27 08:05:03',
    landingStampAt: ''
  });
  assert.deepEqual(plain(normalizeStampMeta_(null)), {
    takeoffStampTime: '', landingStampTime: '', takeoffStampAt: '', landingStampAt: ''
  });
});

test('buildStampMeta_: 空の入力では既存の打刻を残し、時刻が来たら組ごと差し替える', () => {
  const existing = {
    takeoffStampTime: '08:05', takeoffStampAt: '2026-12-27 08:05:03',
    landingStampTime: '09:15', landingStampAt: '2026-12-27 09:15:40'
  };
  // 既存の打刻は、後から時刻が空の payload を保存しても消えない
  const kept = plain(buildStampMeta_(existing, { takeoffStampTime: '', landingStampTime: '' }));
  assert.equal(kept.takeoffStampTime, '08:05');
  assert.equal(kept.landingStampAt, '2026-12-27 09:15:40');
  // 新しい時刻が来たら打刻日時も一緒に入れ替える
  const next = plain(buildStampMeta_(existing, { landingStampTime: '10:00', landingStampAt: '2026-12-27 10:00:01' }));
  assert.equal(next.takeoffStampTime, '08:05');
  assert.equal(next.landingStampTime, '10:00');
  assert.equal(next.landingStampAt, '2026-12-27 10:00:01');
});

test('stampMetaEntries_ / formatStampStatus_: 未打刻・片側・両方の3状態', () => {
  assert.equal(formatStampStatus_(null), '離着陸は未打刻です。');
  assert.equal(plain(stampMetaEntries_(null)).length, 0);

  const takeoffOnly = { takeoffStampTime: '08:05', takeoffStampAt: '2026-12-27 08:05:03' };
  const entries = plain(stampMetaEntries_(takeoffOnly));
  assert.equal(entries.length, 1);
  assert.equal(entries[0].label, '離陸');
  assert.equal(formatStampStatus_(takeoffOnly), '離陸 08:05（2026-12-27 08:05:03 打刻）');

  const both = { takeoffStampTime: '08:05', landingStampTime: '09:15' };
  assert.equal(formatStampStatus_(both), '離陸 08:05 / 着陸 09:15');
});

test('stampDecision_: 空=そのまま打刻 / 同じ時刻=noop / 違う時刻=confirm / 不正=invalid', () => {
  assert.equal(stampDecision_('', '08:05'), 'empty');
  assert.equal(stampDecision_('08:05', '08:05'), 'noop');
  assert.equal(stampDecision_('08:05', '08:06'), 'confirm');
  assert.equal(stampDecision_('08:05', ''), 'invalid');
  assert.equal(stampDecision_('08:05', 'あと'), 'invalid');
});

test('detectDjiConflict_: 両方に入っていて違う項目だけを返す（同じ値・片側だけは競合にしない）', () => {
  const form = {
    date: '2026-12-27', takeoffTime: '08:05', landingTime: '09:15', takeoffPlace: 'A公園'
  };
  const same = detectDjiConflict_(form, Object.assign({}, form));
  assert.equal(plain(same).length, 0);

  const log = {
    date: '2026-12-27', takeoffTime: '08:07', landingTime: '09:15', takeoffPlace: 'B河川敷'
  };
  const conflicts = plain(detectDjiConflict_(form, log));
  assert.deepEqual(conflicts.map((c) => c.key), ['takeoffTime', 'takeoffPlace']);
  assert.equal(conflicts[0].label, '離陸時刻');
  assert.equal(conflicts[0].current, '08:05');
  assert.equal(conflicts[0].incoming, '08:07');

  // 入力側が空なら競合にしない（そのままログで埋められる）
  assert.equal(plain(detectDjiConflict_({ date: '', takeoffTime: '' }, log)).length, 0);
  // ログ側が空の項目も競合にしない
  assert.equal(plain(detectDjiConflict_(form, { takeoffTime: '' })).length, 0);
});

test('expiryState_ / expiryTone_: 期限切れ・30日前から soon・日付不正は unknown', () => {
  assert.equal(expiryState_('2026-12-31', '2026-12-27', 30), 'soon');
  assert.equal(expiryState_('2027-03-31', '2026-12-27', 30), 'ok');
  assert.equal(expiryState_('2026-12-26', '2026-12-27', 30), 'expired');
  // 当日は期限内（期限切れにしない）
  assert.equal(expiryState_('2026-12-27', '2026-12-27', 30), 'soon');
  assert.equal(expiryState_('', '2026-12-27', 30), 'unknown');
  assert.equal(expiryState_('2026-12-31', '', 30), 'unknown');

  assert.equal(expiryTone_('2027-03-31', '2026-12-27'), 'ok');
  assert.equal(expiryTone_('2026-12-31', '2026-12-27'), 'warn');
  assert.equal(expiryTone_('2026-12-26', '2026-12-27'), 'danger');
  assert.equal(expiryTone_('', '2026-12-27'), 'none');
});

test('telHref_: 7桁以上だけ tel: リンクにし、記号は落とす', () => {
  assert.equal(telHref_('03-1234-5678'), 'tel:0312345678');
  assert.equal(telHref_('090 1234 5678'), 'tel:09012345678');
  assert.equal(telHref_('+81 90-1234-5678'), 'tel:+819012345678');
  assert.equal(telHref_('12345'), '');
  assert.equal(telHref_(''), '');
  assert.equal(telHref_('未入力'), '');
});

test('manualTypeLabel_: 未選択と DIPS の表示名', () => {
  assert.equal(manualTypeLabel_(''), '未選択');
  assert.equal(manualTypeLabel_(null), '未選択');
  assert.equal(manualTypeLabel_('01'), mapDipsLabel('manualType', '01'));
  assert.equal(manualTypeLabel_('02'), mapDipsLabel('manualType', '02'));
});

test('buildFieldViewRows_: 記録とマスタから携行ビューの9行を作り、期限で色を変える', () => {
  const rows = plain(buildFieldViewRows_({
    flight: {
      date: '2026-12-27',
      takeoffPlace: 'A公園',
      approvalNumber: 'APV-001',
      manualType: '01',
      category: 'カテゴリーⅠ',
      takeoffStampTime: '08:05',
      landingStampTime: '09:15',
      emergencyContact: '090-1234-5678'
    },
    approval: { approvalNumber: 'APV-001', validFrom: '2026-12-01', validTo: '2026-12-31' },
    pilot: { name: '山田太郎', licenseNo: 'LIC-001', licenseType: '一等', licenseExpiry: '2027-05-01' },
    drone: { modelName: 'Mavic 3', registrationNo: 'JU1234567890', registrationExpiry: '2027-01-10', remoteIdConfigured: true },
    insurance: { company: 'テスト保険', policyNo: 'POL-9', validFrom: '2026-01-01', validTo: '2026-12-30' },
    today: '2026-12-27'
  }));
  assert.deepEqual(rows.map((r) => r.key),
    ['approval', 'manual', 'pilot', 'license', 'drone', 'insurance', 'emergency', 'flight', 'stamps']);
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(byKey.approval.value, 'APV-001');
  assert.equal(byKey.approval.tone, 'warn', '承認の有効期限が30日以内です');
  assert.equal(byKey.pilot.value, '山田太郎');
  assert.equal(byKey.license.value, 'LIC-001');
  assert.equal(byKey.license.tone, 'ok');
  assert.equal(byKey.drone.value, 'JU1234567890');
  assert.equal(byKey.drone.tone, 'warn', '登録の有効期限が30日以内です');
  assert.match(byKey.drone.note, /リモートID 設定済み/);
  assert.equal(byKey.insurance.value, 'テスト保険 POL-9');
  assert.equal(byKey.emergency.value, '090-1234-5678');
  assert.equal(byKey.flight.value, '2026/12/27 A公園');
  assert.equal(byKey.stamps.value, '08:05 〜 09:15');

  // 何も無い記録は「未設定」で警告色（携行ビューが空欄に見えない）
  const empty = plain(buildFieldViewRows_({ flight: {}, today: '2026-12-27' }));
  const emptyByKey = Object.fromEntries(empty.map((r) => [r.key, r]));
  assert.equal(empty.length, 9);
  assert.equal(emptyByKey.approval.value, '未設定');
  assert.equal(emptyByKey.approval.tone, 'warn');
  assert.equal(emptyByKey.emergency.value, '未入力');
  assert.equal(emptyByKey.emergency.tone, 'warn');
  assert.equal(emptyByKey.manual.tone, 'warn');
});

test('EMERGENCY_STEPS / EMERGENCY_DISCLAIMER: 初動手順4件と、判断を断定しない注意書き', () => {
  assert.equal(EMERGENCY_STEPS.length, 4);
  EMERGENCY_STEPS.forEach((step) => {
    assert.ok(step.title && step.text, '手順の見出しと本文が空です');
  });
  assert.ok(EMERGENCY_STEPS.some((s) => /119/.test(s.text) && /110/.test(s.text)), '通報先が入っていません');
  assert.match(EMERGENCY_DISCLAIMER, /操縦者が行い/);
  assert.ok(!/報告義務があります|必ず報告してください/.test(EMERGENCY_DISCLAIMER), '報告義務を断定しています');
});


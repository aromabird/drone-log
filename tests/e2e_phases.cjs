/**
 * D-log フェーズ運用の E2E テスト（puppeteer）。
 *
 * 検証する流れ:
 *   1. GPS → 現場環境からリスク判定（実行中 disabled / 取得時刻とソース表示）
 *   2. すべて異常なし / 異常ありで備考欄が開く
 *   3. 飛行前点検を保存（status: pre_flight_ready）→ フェーズ1・2が折りたたみ
 *   4. 再読み込み → 再開バナー → フェーズ3 → 打刻 → 飛行後点検 → 完了保存
 *   5. 下書きの自動保存 / 復元
 *   6. status 未設定の旧データが completed として扱われる
 *   7. 中止（cancelled）: 理由必須 / カード・集計・CSV除外 / 取り消しで飛行待機へ戻る
 *
 * 実行（puppeteer は npx キャッシュを自動検出）:
 *   node tests/e2e_phases.cjs
 *   npx --yes -p puppeteer node tests/e2e_phases.cjs
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SYSTEM_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

/** キャッシュ済み Chrome が起動できない環境（macOS の署名問題など）ではシステム Chrome を使う */
function launchOptions() {
  const options = { headless: 'new', args: ['--no-sandbox'] };
  if (fs.existsSync(SYSTEM_CHROME)) options.executablePath = SYSTEM_CHROME;
  return options;
}

function loadPuppeteer() {
  try {
    return require('puppeteer');
  } catch (err) {
    // npx のキャッシュ（~/.npm/_npx/*/node_modules/puppeteer）を探す
    const base = path.join(os.homedir(), '.npm', '_npx');
    if (fs.existsSync(base)) {
      for (const dir of fs.readdirSync(base)) {
        const candidate = path.join(base, dir, 'node_modules', 'puppeteer');
        if (fs.existsSync(candidate)) return require(candidate);
      }
    }
    throw new Error(
      'puppeteer が見つかりません。`npx --yes -p puppeteer node tests/e2e_phases.cjs` で実行してください。'
    );
  }
}

const ITEM_NAMES = [
  '機体全般', 'プロペラ', 'フレーム',
  '通信系統', '推進系統', '電源系統', '自動制御系統', '操縦装置',
  'バッテリー・燃料', '機体識別表示', 'リモートID', '灯火', 'カメラ'
];

function buildStore() {
  const allOk = {};
  ITEM_NAMES.forEach((name) => { allOk[name] = 'OK'; });
  return {
    next: { drone: 2, pilot: 2, flight: 1, inspection: 1 },
    drones: [{
      droneId: 'DRN-0001',
      modelName: 'テスト機体',
      maker: 'テスト',
      weightG: 900,
      registrationNo: 'JU1234567890',
      serialNo: 'SN-0001',
      note: '',
      createdAt: '2026-11-01 09:00:00'
    }],
    pilots: [{
      pilotId: 'PLT-0001',
      name: 'テスト 太郎',
      licenseNo: 'LIC-0001',
      contact: '',
      licenseType: '二等無人航空機操縦士',
      licenseExpiry: '',
      licenseEndorsements: [],
      createdAt: '2026-11-01 09:00:00'
    }],
    flights: [],
    inspections: []
  };
}

/** すべてのページで動くスタブ（fetch / geolocation / localStorage 初期値） */
function pageStubs(seed) {
  // 初回表示だけシードする（リロードで保存済みの記録を消さない）
  if (!localStorage.getItem('drone-log:mock:v1')) {
    localStorage.setItem('drone-log:mock:v1', JSON.stringify(seed));
  }
  if (!localStorage.getItem('drone-log:inspector')) {
    localStorage.setItem('drone-log:inspector', 'テスト 太郎');
  }
  window.__bffCalls = [];

  const json = (data) => Promise.resolve(new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  }));

  // 日の出・日の入り（既定は薄明。テストで window.__testSun により差し替える）
  const sunTimes = () => window.__testSun || {
    sunrise: '06:20',
    sunset: '16:31',
    is_night: false,
    is_twilight_margin: true
  };

  const originalFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (url.indexOf('/api/weather') !== -1) {
      return json({
        weather: {
          text: '晴れ',
          temperature: 18.4,
          humidity: 55,
          precipitation: 0,
          wind_speed: 2.1,
          wind_gust: 3.0,
          wind_direction: '北',
          code: 1,
          observed_at: '2026-11-15T12:40:00+09:00'
        },
        source: 'jma_amedas',
        source_label: 'テスト気象',
        station: { name: 'テスト観測所', distance_km: 1.9 },
        notes: [],
        cached: false,
        stale: false,
        observed_at: '2026-11-15T12:40:00+09:00',
        sun_times: sunTimes()
      });
    }
    if (url.indexOf('/api/reverse-geocode') !== -1) {
      return json({
        address: '千葉県香取市小見川',
        formatted_address: '千葉県香取市小見川',
        lat: 35.681236,
        lng: 139.767125,
        place_id: 'test-place'
      });
    }
    if (url.indexOf('api.open-meteo.com') !== -1) {
      return json({
        current: {
          temperature_2m: 18.4,
          relative_humidity_2m: 55,
          precipitation: 0,
          weather_code: 1,
          wind_speed_10m: 7.56,   // 2.1 m/s
          wind_gusts_10m: 10.8,
          time: '2026-11-15T12:40'
        }
      });
    }
    if (url.indexOf('getelevation.php') !== -1) {
      return json({ elevation: 12.3, hsrc: 'テスト標高' });
    }
    if (url.indexOf('did2020') !== -1) {
      return Promise.resolve(new Response(null, { status: 404 }));
    }
    if (url.indexOf('nominatim.openstreetmap.org') !== -1) {
      return json({ display_name: '千葉県香取市小見川' });
    }
    if (url.indexOf('mreversegeocoder.gsi.go.jp') !== -1) {
      return json({ results: { lv01Nm: '香取市小見川' } });
    }
    if (url.indexOf('/api/flight-records') !== -1) {
      const body = JSON.parse((init && init.body) || '{}');
      window.__bffCalls.push(body);
      return json({ ok: true, record: body });
    }
    if (url.indexOf('/api/backup') !== -1) {
      const body = JSON.parse((init && init.body) || '{}');
      (window.__backupCalls = window.__backupCalls || []).push(body);
      return json({ ok: true, bytes: 1, savedAt: '2026-12-17T10:00:00+09:00' });
    }
    if (url.indexOf('/api/check-infrastructure') !== -1) {
      return json(window.__testInfra || {
        power_risk_detected: false,
        towers_count: 0,
        lines_count: 0,
        nearby_buildings_30m_count: 2,
        nearest_building_30m_m: 12,
        buildings_30m_unknown: false,
        message: '周辺インフラの異常なし',
        sun_times: sunTimes()
      });
    }
    if (url.indexOf('/api/diagnose') !== -1) {
      return json(window.__testDiagnosis || {
        diagnosis: '## 総合判定\n- 周辺に電線と建物があります。\n- 30m距離を現地で確認してください。',
        model: 'gemini-test',
        source: 'conditions',
        generated_at: '2026-11-15T12:40:00+09:00'
      });
    }
    return originalFetch(input, init);
  };

  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition(success) {
        window.__gpsCalls = (window.__gpsCalls || 0) + 1;
        success({ coords: { latitude: 35.681236, longitude: 139.767125 } });
      }
    }
  });
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function waitForServer(port, timeoutMs = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const ok = await new Promise((resolve) => {
      const req = http.get({ host: '127.0.0.1', port, path: '/' }, (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      });
      req.on('error', () => resolve(false));
      req.setTimeout(1000, () => { req.destroy(); resolve(false); });
    });
    if (ok) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('静的サーバーの起動を待てませんでした');
}

async function waitFor(fn, options = {}) {
  const timeout = options.timeout || 10000;
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const value = await fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error(options.message || '待機がタイムアウトしました');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const puppeteer = loadPuppeteer();
  const port = await getFreePort();
  const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], {
    cwd: ROOT,
    stdio: 'ignore'
  });
  let browser;
  try {
    await waitForServer(port);
    browser = await puppeteer.launch(launchOptions());
    const page = await browser.newPage();
    page.setDefaultTimeout(20000);
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(String(err && err.message ? err.message : err)));
    // 中止の取り消しなどは window.confirm を使うため、E2E では常に承認する
    page.on('dialog', (dialog) => dialog.accept());
    await page.evaluateOnNewDocument(pageStubs, buildStore());
    await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded' });

    await page.waitForFunction(() => {
      const el = document.querySelector('#flight-pilot');
      return el && el.value === 'PLT-0001';
    });
    console.log('1) 初期化（マスタ反映）OK');

    const initialPhases = await page.evaluate(() => {
      const wizard = Array.from(document.querySelectorAll('#phase-wizard [data-phase-target]'));
      const active = document.querySelector('#phase-wizard .is-active');
      return {
        p1: document.querySelector('#phase1').open,
        p2: document.querySelector('#phase2').open,
        p3: document.querySelector('#phase3').open,
        labels: wizard.map((b) => b.querySelector('.phase-step__title').textContent.trim()),
        activePhase: active ? active.getAttribute('data-phase-target') : '',
        activeAria: active ? active.getAttribute('aria-current') : '',
        runAllText: document.querySelector('#btn-run-all').textContent.trim(),
        hasPhase1RunAll: !!document.querySelector('#btn-run-all-phase1')
      };
    });
    assert(initialPhases.p1 === true && initialPhases.p2 === false && initialPhases.p3 === false,
      '初期状態でフェーズ1だけが開いていません: ' + JSON.stringify(initialPhases));
    assert(initialPhases.labels.join('|') === '判断|点検|実績',
      'ウィザードのラベルが不正です: ' + initialPhases.labels.join('|'));
    assert(initialPhases.activePhase === '1' && initialPhases.activeAria === 'step',
      'ウィザードの現在地がフェーズ1ではありません: ' + JSON.stringify(initialPhases));
    assert(initialPhases.runAllText.indexOf('ワンタップフライト判断') !== -1,
      '判断サマリーのCTA文言が不正です: ' + initialPhases.runAllText);
    assert(initialPhases.hasPhase1RunAll, 'フェーズ1内の再実行ボタンがありません');
    console.log('1b) 初期フェーズ / ウィザード / ワンタップCTA OK');

    // 1c) 段階C-2b: Phase 1 のマニュアル条件照合メモ（承認セレクタは保存されない）
    const phase1Memo = await page.evaluate(() => {
      const host = document.querySelector('#phase1-manual-memo');
      const sel = document.querySelector('#phase1-memo-approval');
      const label = document.querySelector('label[for="phase1-memo-approval"]');
      const stored = JSON.stringify(Object.keys(window.localStorage).map((k) => window.localStorage.getItem(k)));
      return {
        text: host ? host.textContent : '',
        optionCount: sel ? sel.options.length : 0,
        selectInPhase1: !!(sel && sel.closest('#phase1')),
        label: label ? label.textContent : '',
        stored: stored
      };
    });
    assert(phase1Memo.text.indexOf('マニュアル条件照合メモ') !== -1, '照合メモが Phase 1 にありません');
    assert(phase1Memo.text.indexOf('承認（マニュアル種別）が未選択') !== -1,
      '承認未選択の案内が出ていません: ' + phase1Memo.text);
    assert(phase1Memo.text.indexOf('判定するものではありません') !== -1, 'ディスクレーマーがありません');
    assert(phase1Memo.selectInPhase1, '照合メモ用の承認セレクタがフェーズ1にありません');
    assert(phase1Memo.optionCount === 1, '承認未登録ではプレースホルダーだけのはず: ' + phase1Memo.optionCount);
    assert(phase1Memo.label.indexOf('保存されません') !== -1, '保存されない旨の注記がありません: ' + phase1Memo.label);
    assert(phase1Memo.stored.indexOf('memoApprovalId') === -1,
      '照合メモ用の承認選択が localStorage に保存されています');
    const memoBox = await page.$eval('#phase1-memo-box', (el) => ({
      open: el.open,
      summary: el.querySelector('summary').textContent
    }));
    assert(memoBox.open === false, '照合メモは折りたたみ既定のはず');
    assert(memoBox.summary.indexOf('赤 0 件 / 黄 1 件') !== -1,
      '見出しに件数が出ていません: ' + memoBox.summary);
    console.log('1c) 照合メモ（Phase 1）の表示 / 承認未選択 / 保存されない OK');

    await page.$eval('#inspection-inspector', (el) => { el.value = 'テスト 太郎'; });
    await page.$eval('#inspection-post-inspector', (el) => { el.value = 'テスト 太郎'; });

    await page.click('#btn-gps');
    await waitFor(async () => (await page.$eval('#flight-lat', (el) => el.value)) !== '', {
      message: 'GPS座標が入りません'
    });
    await waitFor(async () => (await page.$eval('#flight-takeoff-place', (el) => el.value)).indexOf('香取市') !== -1, {
      message: '逆ジオコーディング結果が入りません'
    });
    const gpsMeta = await page.$eval('#gps-meta', (el) => el.textContent);
    assert(/^\d{2}:\d{2}取得 \/ GPS/.test(gpsMeta), 'GPSメタ表示が不正: ' + gpsMeta);
    console.log('2) GPS + 取得時刻/ソース表示 OK:', gpsMeta);

    const busy = await page.evaluate(() => {
      const btn = document.querySelector('#btn-env');
      btn.click();
      return { disabled: btn.disabled, html: btn.innerHTML };
    });
    assert(busy.disabled === true, 'リスク判定中にボタンが disabled になっていません');
    assert(busy.html.indexOf('空域・気象を判定中') !== -1, '処理中文言が出ていません: ' + busy.html);
    await page.waitForFunction(() => document.querySelector('#env-meta').textContent.length > 0);
    const envMeta = await page.$eval('#env-meta', (el) => el.textContent);
    assert(/^\d{2}:\d{2}取得 \/ テスト気象/.test(envMeta), 'リスク判定メタが不正: ' + envMeta);
    const windText = await page.$eval('#env-wind', (el) => el.textContent);
    assert(windText.indexOf('2.1 m/s') !== -1, '風速が想定値ではありません: ' + windText);
    console.log('3) リスク判定（disabled/スピナー/メタ）OK:', envMeta);

    const envSun = await page.$eval('#env-sun', (el) => el.textContent);
    assert(envSun === '日の出 06:20 / 日の入り 16:31', '日の出/日の入り表示が不正: ' + envSun);
    const envSunBadge = await page.$eval('#env-sun-badge', (el) => el.textContent);
    assert(envSunBadge === '薄明注意', '薄明のバッジが不正: ' + envSunBadge);
    let nightChecked = await page.$eval('#specific-flags input[data-key="night"]', (el) => el.checked);
    assert(nightChecked === false, '薄明だけで夜間飛行が自動ONになっています');

    // 周辺インフラの結果カードにも日の出・日の入りを表示する
    // （固定フッターの重なりを避けるため DOM の click() を使う）
    await page.evaluate(() => document.querySelector('#btn-infra-check').click());
    await page.waitForFunction(() => {
      const el = document.querySelector('#infra-sun');
      return !!(el && el.textContent.length > 0);
    });
    const infraSun = await page.$eval('#infra-sun', (el) => el.textContent);
    assert(infraSun === '日の出 06:20 / 日の入り 16:31（薄明注意）',
      '周辺インフラの日の出表示が不正: ' + infraSun);

    // 30m以内の建物は警告を出し、ワンタップで「人または物件から30m未満」を ON にする
    await page.waitForFunction(() => {
      const box = document.querySelector('#infra-building-warning');
      return !!(box && !box.classList.contains('hidden'));
    });
    const buildingTitle = await page.$eval('#infra-building-title', (el) => el.textContent);
    assert(buildingTitle.indexOf('建物があります') !== -1,
      '建物警告のタイトルが不正: ' + buildingTitle);
    const enableVisible = await page.$eval('#btn-enable-within30m',
      (el) => !el.classList.contains('hidden'));
    assert(enableVisible, '建物警告のワンタップボタンが表示されません');
    let within30mChecked = await page.$eval(
      '#specific-flags input[data-key="within30m"]', (el) => el.checked);
    assert(within30mChecked === false, '建物検出だけで30m未満が自動ONになっています');

    await page.evaluate(() => document.querySelector('#btn-enable-within30m').click());
    await page.waitForFunction(() =>
      document.querySelector('#specific-flags input[data-key="within30m"]').checked === true);
    const buildingTitleAfter = await page.$eval('#infra-building-title', (el) => el.textContent);
    assert(buildingTitleAfter.indexOf('チェック済み') !== -1,
      'ワンタップ後の建物警告が不正: ' + buildingTitleAfter);
    const enableHidden = await page.$eval('#btn-enable-within30m',
      (el) => el.classList.contains('hidden'));
    assert(enableHidden, 'チェック済みでもワンタップボタンが残っています');

    // 後続ステップへ影響させないよう手動で戻し、通知も消す
    await page.evaluate(() => {
      const input = document.querySelector('#specific-flags input[data-key="within30m"]');
      if (input && input.checked) input.click();
      const toastRoot = document.querySelector('#toast');
      if (toastRoot) toastRoot.innerHTML = '';
    });
    // 判断サマリーの特定飛行チップ: タップで該当箇所へ移動するが、チェック状態は変えない
    const chipInfo = await page.evaluate(() => {
      const host = document.querySelector('#summary-specific');
      const chips = Array.from(host.querySelectorAll('[data-verdict-jump]'));
      return {
        visible: !host.classList.contains('hidden'),
        texts: chips.map((c) => c.textContent.trim()),
        jumps: chips.map((c) => c.getAttribute('data-verdict-jump')),
        nonButton: chips.filter((c) => c.tagName !== 'BUTTON').map((c) => c.tagName)
      };
    });
    assert(chipInfo.visible, 'サマリーの特定飛行チップが表示されていません');
    assert(chipInfo.texts.length >= 1, 'サマリーの特定飛行チップがありません');
    assert(chipInfo.nonButton.length === 0, 'チップがボタンではありません: ' + chipInfo.nonButton);
    assert(chipInfo.texts.join(' ').indexOf('安全') === -1,
      'チップが「安全」と断定しています: ' + chipInfo.texts);
    assert(chipInfo.jumps.every((j) => /^(flag|infra|env):/.test(j)),
      'チップの移動先が不正です: ' + chipInfo.jumps);

    const beforeJump = await page.evaluate(() => Array.from(
      document.querySelectorAll('#specific-flags input')
    ).map((el) => [el.getAttribute('data-key'), el.checked]));
    await page.evaluate(() => {
      const chip = document.querySelector('#summary-specific [data-verdict-jump="infra:building"]') ||
        document.querySelector('#summary-specific [data-verdict-jump]');
      chip.click();
    });
    await new Promise((resolve) => setTimeout(resolve, 400));
    const afterJump = await page.evaluate(() => ({
      states: Array.from(document.querySelectorAll('#specific-flags input'))
        .map((el) => [el.getAttribute('data-key'), el.checked]),
      phase1Open: document.querySelector('#phase1').open,
      highlighted: document.querySelectorAll('.is-verdict-target').length
    }));
    assert(JSON.stringify(afterJump.states) === JSON.stringify(beforeJump),
      'チップのタップで特定飛行のチェックが変わりました');
    assert(afterJump.phase1Open, 'チップのタップでフェーズ1が開きません');
    assert(afterJump.highlighted >= 1, '移動先の強調表示が出ていません');
    console.log('3c-2) サマリーの特定飛行チップ / タップ移動で状態不変 OK:',
      chipInfo.texts.join(' / '));

    console.log('3c) 30m以内の建物警告 + ワンタップON OK');

    // OSM API フォールバック等で一部未確認でも、検知済み件数とワンタップ導線を残す
    await page.evaluate(() => {
      window.__testInfra = {
        power_risk_detected: false,
        towers_count: 0,
        lines_count: 0,
        nearby_buildings_30m_count: 4,
        nearest_building_30m_m: 6,
        buildings_30m_unknown: true,
        message: '周辺インフラの一部が未確認です',
        sun_times: { sunrise: '06:20', sunset: '16:31',
          is_night: false, is_twilight_margin: true }
      };
      document.querySelector('#btn-infra-check').click();
    });
    await page.waitForFunction(() => {
      const el = document.querySelector('#infra-building-title');
      return !!(el && el.textContent.indexOf('一部未確認') !== -1);
    });
    const partialTitle = await page.$eval('#infra-building-title', (el) => el.textContent);
    assert(partialTitle.indexOf('建物を検知') !== -1,
      '一部未確認の建物警告タイトルが不正: ' + partialTitle);
    const partialDetail = await page.$eval('#infra-building-detail', (el) => el.textContent);
    assert(partialDetail.indexOf('建物4件') !== -1 && partialDetail.indexOf('最寄り約6m') !== -1,
      '一部未確認でも検知済み件数・距離を表示していません: ' + partialDetail);
    const partialButtonVisible = await page.$eval('#btn-enable-within30m',
      (el) => !el.classList.contains('hidden'));
    assert(partialButtonVisible, '一部未確認のときにワンタップボタンが表示されません');
    const partialChecked = await page.$eval(
      '#specific-flags input[data-key="within30m"]', (el) => el.checked);
    assert(partialChecked === false, '一部未確認だけで30m未満が自動ONになっています');

    await page.evaluate(() => document.querySelector('#btn-enable-within30m').click());
    await page.waitForFunction(() =>
      document.querySelector('#specific-flags input[data-key="within30m"]').checked === true);
    const partialDetailChecked = await page.$eval('#infra-building-detail', (el) => el.textContent);
    assert(partialDetailChecked.indexOf('チェック済み') !== -1,
      '一部未確認のワンタップ後にチェック済み表示がありません');
    const partialButtonHidden = await page.$eval('#btn-enable-within30m',
      (el) => el.classList.contains('hidden'));
    assert(partialButtonHidden, '一部未確認のチェック後もワンタップボタンが残っています');

    // 後続ステップへ影響させないよう戻す
    await page.evaluate(() => {
      const input = document.querySelector('#specific-flags input[data-key="within30m"]');
      if (input && input.checked) input.click();
      window.__testInfra = null;
      const toastRoot = document.querySelector('#toast');
      if (toastRoot) toastRoot.innerHTML = '';
    });
    console.log('3d) 一部未確認でも建物件数 + ワンタップON OK');

    // 夜間のレスポンスでは「夜間飛行」を片方向（ONのみ）で自動反映する
    await page.evaluate(() => {
      window.__testSun = {
        sunrise: '06:20', sunset: '16:31',
        is_night: true, is_twilight_margin: false
      };
    });
    await page.waitForFunction(() => {
      const btn = document.querySelector('#btn-env');
      return !!(btn && !btn.disabled);
    });
    await page.evaluate(() => document.querySelector('#btn-env').click());
    await page.waitForFunction(() =>
      document.querySelector('#env-sun-badge').textContent === '夜間');
    nightChecked = await page.$eval('#specific-flags input[data-key="night"]', (el) => el.checked);
    assert(nightChecked === true, '夜間の「夜間飛行」自動ONが効いていません');

    // 段階C-2b: 夜間ONに追従して照合メモへ「夜間」の黄が増える
    const memoWithNight = await page.$eval('#phase1-manual-memo', (el) => el.textContent);
    assert(memoWithNight.indexOf('該当条件: 夜間') !== -1,
      '夜間ONが照合メモに反映されていません: ' + memoWithNight);

    // 後続ステップへ影響させないよう手動で戻し、スタブも既定へ戻す
    await page.evaluate(() => {
      const input = document.querySelector('#specific-flags input[data-key="night"]');
      if (input && input.checked) input.click();
      window.__testSun = null;
      // 通知が積み上がると後続のボタン操作を遮るため消す
      const toastRoot = document.querySelector('#toast');
      if (toastRoot) toastRoot.innerHTML = '';
    });
    const memoAfterNight = await page.$eval('#phase1-manual-memo', (el) => el.textContent);
    assert(memoAfterNight.indexOf('該当条件: 夜間') === -1,
      '夜間OFF後も照合メモに夜間が残っています: ' + memoAfterNight);
    console.log('3b) 日の出/日の入り・薄明警告・夜間の片方向自動ON OK');

    // フェーズ2は初期状態で閉じているため、点検操作の前に開く。
    await page.evaluate(() => {
      const p2 = document.querySelector('#phase2');
      p2.open = true;
      p2.scrollIntoView({ block: 'start' });
    });
    await page.waitForFunction(() => document.querySelector('#phase2').open === true);

    await page.click('#inspection-items [data-item="機体全般"] [data-item-btn="NG"]');
    const memoVisible = await page.$eval('#inspection-memo-wrap', (el) => !el.classList.contains('hidden'));
    assert(memoVisible, 'NG時に備考欄が開きません');
    const resultNg = await page.$eval('#inspection-result', (el) => el.textContent);
    assert(resultNg === '異常あり', 'NG時の結果表示が不正: ' + resultNg);

    await page.click('#btn-all-ok');
    const memoHidden = await page.$eval('#inspection-memo-wrap', (el) => el.classList.contains('hidden'));
    assert(memoHidden, 'すべて異常なしで備考欄が閉じません');
    const resultOk = await page.$eval('#inspection-result', (el) => el.textContent);
    assert(resultOk === '合格', '一括OK後の結果表示が不正: ' + resultOk);
    console.log('4) 一括チェック / 異常時のみ備考欄 OK');

    // 段階C: 当日現場チェック（未選択は保存をブロック → NG は警告 → 一括確認で保存可）
    await page.evaluate(() => document.querySelector('#btn-save-preflight').click());
    await waitFor(async () => page.evaluate(() => {
      const box = document.querySelector('.err[data-error="field-checks"]');
      return !!box && box.classList.contains('show');
    }), { message: '現場チェック未選択のエラーが表示されません' });
    const blocked = await page.evaluate(() => ({
      flights: JSON.parse(localStorage.getItem('drone-log:mock:v1')).flights.length,
      progress: document.querySelector('#field-checks-progress').textContent,
      result: document.querySelector('#field-checks-result').textContent
    }));
    assert(blocked.flights === 0, '現場チェック未選択なのに保存されました');
    assert(blocked.progress === '0 / 4' && blocked.result === '未選択',
      '現場チェックの初期表示が不正: ' + JSON.stringify(blocked));

    await page.evaluate(() => {
      document.querySelector('#btn-field-all-ok').click();
      const ng = document.querySelector('#field-checks [data-field-check-item="health"] [data-field-check-btn="NG"]');
      ng.click();
    });
    const fcNg = await page.evaluate(() => ({
      warningHidden: document.querySelector('#field-checks-warning').classList.contains('hidden'),
      warningText: document.querySelector('#field-checks-warning-text').textContent,
      result: document.querySelector('#field-checks-result').textContent,
      progress: document.querySelector('#field-checks-progress').textContent
    }));
    assert(fcNg.warningHidden === false, 'NG 時に警告が表示されません');
    assert(fcNg.result === '要確認', 'NG 時の結果表示が不正: ' + fcNg.result);
    assert(fcNg.progress === '4 / 4', '現場チェックの進捗表示が不正: ' + fcNg.progress);
    assert(fcNg.warningText.indexOf('体調') !== -1, '警告文に NG 項目が入っていません: ' + fcNg.warningText);

    await page.evaluate(() => document.querySelector('#btn-field-all-ok').click());
    const fcOk = await page.evaluate(() => ({
      warningHidden: document.querySelector('#field-checks-warning').classList.contains('hidden'),
      result: document.querySelector('#field-checks-result').textContent
    }));
    assert(fcOk.warningHidden === true && fcOk.result === '問題なし',
      '一括確認後に結果が問題なしになりません: ' + JSON.stringify(fcOk));
    console.log('4b) 当日現場チェック（未選択ブロック / NG警告 / 一括確認）OK');

    await page.click('#btn-save-preflight');
    await waitFor(async () => {
      const db = await page.evaluate(() => JSON.parse(localStorage.getItem('drone-log:mock:v1')));
      return db.flights.length === 1 && db.flights[0].status === 'pre_flight_ready';
    }, { message: 'pre_flight_ready が保存されません' });
    await waitFor(async () => (await page.evaluate(() => window.__bffCalls.length)) >= 1, {
      message: 'BFF への同期が行われません'
    });

    const states = await page.evaluate(() => ({
      p1: document.querySelector('#phase1').open,
      p2: document.querySelector('#phase2').open,
      p3: document.querySelector('#phase3').open,
      summary: document.querySelector('#phase2-summary').textContent,
      activeWizard: document.querySelector('#phase-wizard .is-active .phase-step__title').textContent,
      bff: window.__bffCalls.map((c) => ({ status: c.status, n: c.inspections.length }))
    }));
    assert(states.p1 === false && states.p2 === false, 'フェーズ1・2が折りたたまれていません');
    assert(states.p3 === true, 'フェーズ3が開いていません');
    assert(states.activeWizard === '実績', 'ウィザードがフェーズ3へ進んでいません: ' + states.activeWizard);
    assert(states.summary.indexOf('飛行前点検済') !== -1 && states.summary.indexOf('m/s') !== -1,
      'summary が不正: ' + states.summary);
    const lastPre = states.bff[states.bff.length - 1];
    assert(lastPre.status === 'pre_flight_ready' && lastPre.n === 1,
      'BFFへ pre_flight_ready が同期されていません: ' + JSON.stringify(lastPre));
    console.log('5) 待機保存 + 自動折りたたみ + BFF同期 OK:', states.summary);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const banner = document.querySelector('#resume-banner');
      return banner && !banner.classList.contains('hidden');
    });
    const resumeId = await page.$eval('#btn-resume-banner', (el) => el.getAttribute('data-resume-flight-id'));
    assert(resumeId === 'FLT-0001', '再開バナーのIDが不正: ' + resumeId);
    await page.click('#btn-resume-banner');
    await page.waitForFunction(() =>
      document.querySelector('#phase3').open === true && document.querySelector('#phase1').open === false);
    const resumed = await page.evaluate(() => ({
      pre: document.querySelector('#inspection-result').textContent,
      takeoff: document.querySelector('#flight-takeoff-time').value,
      place: document.querySelector('#flight-takeoff-place').value,
      activeWizard: document.querySelector('#phase-wizard .is-active .phase-step__title').textContent
    }));
    assert(resumed.pre === '合格', '再開時に飛行前点検が復元されていません: ' + resumed.pre);
    assert(resumed.takeoff === '', '再開時に離陸時刻が空ではありません: ' + resumed.takeoff);
    assert(resumed.place.indexOf('香取市') !== -1, '再開時に離陸場所が復元されていません: ' + resumed.place);
    assert(resumed.activeWizard === '実績', '再開時のウィザードがフェーズ3ではありません: ' + resumed.activeWizard);
    console.log('6) 再開バナー → フェーズ3復元 OK');

    await page.click('#btn-now-takeoff');
    const stamped = await page.$eval('#flight-takeoff-time', (el) => el.value);
    assert(/^\d{2}:\d{2}$/.test(stamped), '打刻ボタンで時刻が入りません: ' + stamped);
    await page.$eval('#flight-takeoff-time', (el) => {
      el.value = '10:00';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.$eval('#flight-landing-time', (el) => {
      el.value = '10:45';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const duration = await page.$eval('#flight-duration', (el) => el.value);
    assert(duration === '45', '飛行時間の自動計算が不正: ' + duration);

    // 固定ドック（下部CTA）と重なりうる位置のため、要素へ直接クリックを送る
    await page.evaluate(() => document.querySelector('#btn-all-ok-post').click());
    const postResult = await page.$eval('#inspection-post-result', (el) => el.textContent);
    assert(postResult === '合格', '飛行後点検の一括OKが反映されていません: ' + postResult);
    console.log('7) 打刻 + 飛行時間の自動計算 + 飛行後点検 OK');

    await page.click('#save-btn');
    await waitFor(async () => {
      const status = await page.evaluate(() => {
        const db = JSON.parse(localStorage.getItem('drone-log:mock:v1'));
        return db.flights[0] && db.flights[0].status;
      });
      return status === 'completed';
    }, { message: 'completed が保存されません' });
    await waitFor(async () => {
      const calls = await page.evaluate(() => window.__bffCalls.map((c) => c.status));
      return calls[calls.length - 1] === 'completed';
    }, { message: 'BFFへ completed が同期されません' });

    const saved = await page.evaluate(() => {
      const db = JSON.parse(localStorage.getItem('drone-log:mock:v1'));
      return {
        flight: db.flights[0],
        inspectionCount: db.inspections.filter((i) => i.flightId === db.flights[0].flightId).length,
        draft: localStorage.getItem('drone-log:draft:v1'),
        bff: window.__bffCalls.map((c) => ({ status: c.status, n: c.inspections.length, id: c.flight_id }))
      };
    });
    assert(saved.flight.durationMin === 45, '完了時の飛行時間が不正: ' + saved.flight.durationMin);
    assert(saved.inspectionCount === 2, '点検が2件（前後）になっていません: ' + saved.inspectionCount);
    assert(saved.flight.flightId === 'FLT-0001', '既存IDを更新していません: ' + saved.flight.flightId);
    assert(saved.draft === null, '保存後に下書きが残っています');
    const lastBff = saved.bff[saved.bff.length - 1];
    assert(lastBff.status === 'completed' && lastBff.n === 2, 'BFF同期が不正: ' + JSON.stringify(lastBff));
    console.log('8) 完了保存（upsert / 点検2件 / 下書きクリア / BFF同期）OK');

    await page.$eval('#flight-takeoff-place', (el) => {
      el.value = '下書きテスト場所';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await waitFor(async () => (await page.evaluate(() => localStorage.getItem('drone-log:draft:v1'))) !== null, {
      message: '下書きが保存されません'
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const b = document.querySelector('#draft-banner');
      return b && !b.classList.contains('hidden');
    });
    await page.click('#btn-draft-restore');
    const restored = await page.$eval('#flight-takeoff-place', (el) => el.value);
    assert(restored === '下書きテスト場所', '下書きが復元されません: ' + restored);
    const draftGone = await page.evaluate(() => localStorage.getItem('drone-log:draft:v1'));
    assert(draftGone === null, '復元後に下書きが残っています');
    console.log('9) 下書きの自動退避 / 復元 OK');

    await page.evaluate(() => {
      const key = 'drone-log:mock:v1';
      const db = JSON.parse(localStorage.getItem(key));
      db.flights.push({
        flightId: 'FLT-0099', date: '2026-11-10', pilotId: 'PLT-0001', droneId: 'DRN-0001',
        takeoffPlace: '旧データ場所', landingPlace: '旧データ場所', lat: null, lng: null,
        takeoffTime: '09:00', landingTime: '09:30', durationMin: 30,
        specificFlags: ['非特定飛行'], hasClearZone: true, category: 'カテゴリーⅠ',
        safetyEvent: 'なし', purpose: '空撮', createdAt: '2026-11-10 09:40:00'
      });
      localStorage.setItem(key, JSON.stringify(db));
      localStorage.removeItem('drone-log:draft:v1');
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.state && window.state.ready === true);
    const legacy = await page.evaluate(() => ({
      pending: window.state.data.pendingCount,
      total: window.state.data.stats.totalFlights,
      pendingChip: document.querySelector('#log-list').textContent.indexOf('飛行待機') !== -1
    }));
    assert(legacy.pending === 0, 'statusなしの旧データが待機扱いになっています');
    assert(legacy.total >= 2, '旧データが完了として数えられていません: ' + legacy.total);
    assert(legacy.pendingChip === false, '旧データに待機チップが付いています');
    console.log('10) 旧データ（statusなし）の後方互換 OK');

    // 11) 中止（cancelled）: 待機ログを中止 → カード表示・集計・CSV除外 → 取り消し
    await page.evaluate(() => {
      const key = 'drone-log:mock:v1';
      const db = JSON.parse(localStorage.getItem(key));
      db.flights.push({
        flightId: 'FLT-0100', status: 'pre_flight_ready', date: '2026-12-06',
        pilotId: 'PLT-0001', droneId: 'DRN-0001',
        takeoffPlace: '中止テスト場所', landingPlace: '', lat: null, lng: null,
        takeoffTime: '', landingTime: '', durationMin: 0,
        specificFlags: ['非特定飛行'], hasClearZone: true, category: 'カテゴリーⅠ',
        safetyEvent: 'なし', purpose: '空撮',
        preflightSavedAt: '2026-12-06 08:00:00',
        preflightSummary: { time: '08:00', result: '合格' },
        completedAt: '', createdAt: '2026-12-06 08:00:00', updatedAt: '2026-12-06 08:00:00'
      });
      localStorage.setItem(key, JSON.stringify(db));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.state && window.state.ready === true);

    const beforeCancel = await page.evaluate(() => ({
      pending: window.state.data.pendingCount,
      total: window.state.data.stats.totalFlights
    }));
    assert(beforeCancel.pending === 1,
      '中止テスト用の待機ログがありません: ' + beforeCancel.pending);

    await page.evaluate(() => document.querySelector('[data-tab="log"]').click());
    await page.waitForFunction(() => !document.querySelector('#panel-log').classList.contains('hidden'));
    await page.waitForFunction(() => !!document.querySelector('[data-abort-flight-id="FLT-0100"]'));

    await page.evaluate(() => document.querySelector('[data-abort-flight-id="FLT-0100"]').click());
    await page.waitForFunction(() => !document.querySelector('#modal-abort').classList.contains('hidden'));
    const abortModal = await page.evaluate(() => ({
      place: document.querySelector('#abort-target-place').textContent,
      reasons: Array.from(document.querySelectorAll('#abort-reasons input[name="abort-reason"]'))
        .map((el) => el.value),
      dipsNotice: document.querySelector('#modal-abort').textContent.indexOf('DIPS') !== -1,
      memoMax: document.querySelector('#abort-memo').getAttribute('maxlength')
    }));
    assert(abortModal.place === '中止テスト場所', '中止ダイアログの対象場所が不正: ' + abortModal.place);
    assert(abortModal.reasons.join('|') === '天候・風速|機体トラブル|現地状況|体調|その他',
      '中止理由の選択肢が不正: ' + abortModal.reasons.join('|'));
    assert(abortModal.dipsNotice, 'DIPS取消の注意書きがありません');
    assert(abortModal.memoMax === '200', '中止メモの上限が200文字ではありません: ' + abortModal.memoMax);

    // 理由未選択では保存しない
    await page.evaluate(() => document.querySelector('#btn-abort-confirm').click());
    await new Promise((resolve) => setTimeout(resolve, 300));
    const stillPending = await page.evaluate(() => {
      const db = JSON.parse(localStorage.getItem('drone-log:mock:v1'));
      return db.flights.filter((f) => f.flightId === 'FLT-0100')[0].status;
    });
    assert(stillPending === 'pre_flight_ready', '理由未選択で中止が保存されました');

    await page.evaluate(() => {
      document.querySelector('#abort-reason-0').click();
      document.querySelector('#abort-memo').value = '強風のため中止';
      document.querySelector('#btn-abort-confirm').click();
    });
    await waitFor(async () => {
      const status = await page.evaluate(() => {
        const db = JSON.parse(localStorage.getItem('drone-log:mock:v1'));
        const rec = db.flights.filter((f) => f.flightId === 'FLT-0100')[0];
        return rec && rec.status;
      });
      return status === 'cancelled';
    }, { message: '中止が保存されません' });
    await page.waitForFunction(() => document.querySelector('#modal-abort').classList.contains('hidden'));
    // 一覧・バナーは loadBootstrap 後に再描画されるため、待機件数の反映を待つ
    await waitFor(() => page.evaluate(() => window.state.data.pendingCount === 0), {
      message: '中止後に待機件数が更新されません'
    });

    const cancelled = await page.evaluate(() => {
      const db = JSON.parse(localStorage.getItem('drone-log:mock:v1'));
      const rec = db.flights.filter((f) => f.flightId === 'FLT-0100')[0];
      const card = Array.from(document.querySelectorAll('#log-list article'))
        .filter((el) => el.textContent.indexOf('FLT-0100') !== -1)[0];
      return {
        status: rec.status, reason: rec.abortReason, memo: rec.abortMemo, at: rec.abortedAt,
        pending: window.state.data.pendingCount,
        total: window.state.data.stats.totalFlights,
        cardText: card ? card.textContent : '',
        hasRestore: !!(card && card.querySelector('[data-restore-flight-id="FLT-0100"]')),
        hasAbortBtn: !!(card && card.querySelector('[data-abort-flight-id="FLT-0100"]'))
      };
    });
    assert(cancelled.status === 'cancelled', 'status が cancelled ではありません: ' + cancelled.status);
    assert(cancelled.reason === '天候・風速', '中止理由が保存されていません: ' + cancelled.reason);
    assert(cancelled.memo === '強風のため中止', '中止メモが保存されていません: ' + cancelled.memo);
    assert(!!cancelled.at, '中止日時が記録されていません');
    assert(cancelled.pending === 0, '中止後も待機件数に残っています: ' + cancelled.pending);
    assert(cancelled.total === beforeCancel.total,
      '中止が完了件数に加算されています: ' + cancelled.total + ' (before ' + beforeCancel.total + ')');
    assert(cancelled.cardText.indexOf('中止') !== -1, 'カードに中止の表示がありません');
    assert(cancelled.hasRestore, '中止カードに「中止を取り消す」がありません');
    assert(!cancelled.hasAbortBtn, '中止カードに「中止にする」が残っています');

    // 段階A: 通報取消済み（FlightPlan=cancelled とは別の通報状態）を記録できる
    const layerAfterCancel = await page.evaluate(() => {
      const db = JSON.parse(localStorage.getItem('drone-log:mock:v1'));
      const rec = db.flights.filter((f) => f.flightId === 'FLT-0100')[0];
      return {
        schemaVersion: db.schemaVersion,
        planStatus: rec.planStatus,
        logStatus: rec.logStatus,
        notificationStatus: rec.notificationStatus,
        hasNotifyBtn: !!document.querySelector('[data-notify-cancel-flight-id="FLT-0100"]')
      };
    });
    assert(layerAfterCancel.schemaVersion === 2,
      'ローカルデータが schemaVersion=2 へ移行されていません: ' + layerAfterCancel.schemaVersion);
    assert(layerAfterCancel.planStatus === 'cancelled', 'FlightPlan が cancelled ではありません: ' + layerAfterCancel.planStatus);
    assert(layerAfterCancel.logStatus === 'cancelled',
      '点検後の中止で FlightLog が cancelled になっていません: ' + layerAfterCancel.logStatus);
    assert(layerAfterCancel.notificationStatus === 'unknown',
      '移行/中止直後の通報状態は unknown であるべきです: ' + layerAfterCancel.notificationStatus);
    assert(layerAfterCancel.hasNotifyBtn, '中止カードに「通報取消済みにする」がありません');

    await page.evaluate(() => document.querySelector('[data-notify-cancel-flight-id="FLT-0100"]').click());
    await waitFor(async () => {
      const value = await page.evaluate(() => {
        const db = JSON.parse(localStorage.getItem('drone-log:mock:v1'));
        const rec = db.flights.filter((f) => f.flightId === 'FLT-0100')[0];
        return rec && rec.notificationStatus;
      });
      return value === 'notification_cancelled';
    }, { message: '通報取消済みが保存されません' });
    await waitFor(() => page.evaluate(() =>
      !document.querySelector('[data-notify-cancel-flight-id="FLT-0100"]')),
    { message: '通報取消済み後の再描画が終わりません' });

    const notifiedCancelled = await page.evaluate(() => {
      const db = JSON.parse(localStorage.getItem('drone-log:mock:v1'));
      const rec = db.flights.filter((f) => f.flightId === 'FLT-0100')[0];
      const card = Array.from(document.querySelectorAll('#log-list article'))
        .filter((el) => el.textContent.indexOf('FLT-0100') !== -1)[0];
      return {
        status: rec.status,
        planStatus: rec.planStatus,
        cancelledAt: rec.notificationCancelledAt,
        cardText: card ? card.textContent : '',
        hasNotifyBtn: !!(card && card.querySelector('[data-notify-cancel-flight-id="FLT-0100"]'))
      };
    });
    assert(notifiedCancelled.status === 'cancelled', '通報取消済みで飛行中止（status）が消えています');
    assert(notifiedCancelled.planStatus === 'cancelled', '通報取消済みで FlightPlan が cancelled でなくなりました');
    assert(!!notifiedCancelled.cancelledAt, '通報取消日時が記録されていません');
    assert(notifiedCancelled.cardText.indexOf('通報取消済み') !== -1,
      'カードに通報取消済みのバッジがありません');
    assert(!notifiedCancelled.hasNotifyBtn, '通報取消済み後もボタンが残っています');

    const exportsCheck = await page.evaluate(() => {
      const db = window.mockLoad();
      const dips = window.mockBuildDipsCsv(db, {});
      const inspections = window.mockBuildInspectionCsv(db, {});
      const filtered = window.mockGetFlights(db, { status: 'cancelled', limit: 50, offset: 0 });
      return {
        dipsHasCancelled: dips.content.indexOf('FLT-0100') !== -1,
        inspectionsHasCancelled: inspections.content.indexOf('FLT-0100') !== -1,
        filtered: filtered.items.map((f) => f.flightId)
      };
    });
    assert(!exportsCheck.dipsHasCancelled, '様式1 CSV に中止が出力されています');
    assert(!exportsCheck.inspectionsHasCancelled, '様式2・3 CSV に中止の点検が出力されています');
    assert(exportsCheck.filtered.length === 1 && exportsCheck.filtered[0] === 'FLT-0100',
      'status=cancelled の絞り込みが不正: ' + exportsCheck.filtered);

    // 取り消し → 飛行待機へ戻る（中止理由は記録として残す）
    await page.evaluate(() => document.querySelector('[data-restore-flight-id="FLT-0100"]').click());
    await waitFor(async () => {
      const status = await page.evaluate(() => {
        const db = JSON.parse(localStorage.getItem('drone-log:mock:v1'));
        const rec = db.flights.filter((f) => f.flightId === 'FLT-0100')[0];
        return rec && rec.status;
      });
      return status === 'pre_flight_ready';
    }, { message: '中止の取り消しが保存されません' });
    await waitFor(() => page.evaluate(() => window.state.data.pendingCount === 1), {
      message: '取り消し後に待機件数が更新されません'
    });

    const restoredCancel = await page.evaluate(() => {
      const db = JSON.parse(localStorage.getItem('drone-log:mock:v1'));
      const rec = db.flights.filter((f) => f.flightId === 'FLT-0100')[0];
      return {
        status: rec.status, reason: rec.abortReason,
        planStatus: rec.planStatus, logStatus: rec.logStatus,
        notificationStatus: rec.notificationStatus,
        pending: window.state.data.pendingCount,
        hasRestore: !!document.querySelector('[data-restore-flight-id="FLT-0100"]')
      };
    });
    assert(restoredCancel.status === 'pre_flight_ready', '中止の取り消し後も cancelled のままです');
    assert(restoredCancel.reason === '天候・風速', '中止理由が消えています: ' + restoredCancel.reason);
    assert(restoredCancel.planStatus === 'ready', '中止の取り消しで FlightPlan が ready に戻っていません');
    assert(restoredCancel.logStatus === 'cancelled', '中止の取り消しで既存 FlightLog が失われています');
    assert(restoredCancel.notificationStatus === 'notification_cancelled',
      '中止の取り消しで通報取消済みの記録が失われています');
    assert(restoredCancel.pending === 1, '取り消し後も待機件数が増えていません: ' + restoredCancel.pending);
    assert(!restoredCancel.hasRestore, '取り消し後も「中止を取り消す」が残っています');
    console.log('11) 中止（cancelled）: 理由必須 / カード・集計・CSV除外 / 取り消し OK');

    // 12) 段階C: 点検整備記録（内容必須・次回目安任意・改造の注意喚起・専用 CSV）
    await page.evaluate(() => document.querySelector('[data-tab="fleet"]').click());
    await page.waitForFunction(() => !document.querySelector('#panel-fleet').classList.contains('hidden'));
    await page.evaluate(() => document.querySelector('#btn-add-periodic').click());
    await page.waitForFunction(() => !document.querySelector('#modal-periodic').classList.contains('hidden'));
    const periodicOptions = await page.evaluate(() => Array.from(
      document.querySelectorAll('#periodic-type option')).map((el) => el.value));
    assert(periodicOptions.join('|') === '20時間定期点検|部品交換|修理|改造',
      '点検整備の種別が不正です: ' + periodicOptions.join('|'));

    // 内容が未入力なら保存できない（実施者・次回目安は任意）
    await page.evaluate(() => {
      const drone = document.querySelector('#periodic-drone');
      drone.value = 'DRN-0001';
      const content = document.querySelector('#periodic-content');
      content.value = '   ';
    });
    await page.evaluate(() => document.querySelector('#periodic-save').click());
    await waitFor(async () => page.evaluate(() => {
      const box = document.querySelector('.err[data-error="periodic-content"]');
      return !!box && box.classList.contains('show');
    }), { message: '内容未入力のエラーが表示されません' });

    // 「改造」は注意喚起を表示し、「部品交換」では出さない
    await page.evaluate(() => {
      const type = document.querySelector('#periodic-type');
      type.value = '改造';
      type.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const remodelShown = await page.$eval('#periodic-remodel-note', (el) => !el.classList.contains('hidden'));
    assert(remodelShown, '改造の注意喚起が表示されません');
    await page.evaluate(() => {
      const type = document.querySelector('#periodic-type');
      type.value = '部品交換';
      type.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('#periodic-content').value = 'プロペラ4本交換';
      document.querySelector('#periodic-nextdue').value = '2027-01-15';
      document.querySelector('#periodic-inspector').value = '';
      document.querySelector('#periodic-memo').value = '';
    });
    const remodelHidden = await page.$eval('#periodic-remodel-note', (el) => el.classList.contains('hidden'));
    assert(remodelHidden, '部品交換で改造の注意喚起が残っています');

    await page.evaluate(() => document.querySelector('#periodic-save').click());
    await waitFor(async () => page.evaluate(() => {
      const db = JSON.parse(localStorage.getItem('drone-log:mock:v1'));
      return db.inspections.some((i) => i.type === '部品交換' && i.content === 'プロペラ4本交換');
    }), { message: '点検整備記録が保存されません' });
    await waitFor(async () => page.evaluate(() => {
      const el = document.querySelector('#periodic-list');
      return !!el && el.textContent.indexOf('プロペラ4本交換') !== -1;
    }), { message: '点検整備記録が一覧に表示されません' });

    const maintenance = await page.evaluate(() => {
      const db = JSON.parse(localStorage.getItem('drone-log:mock:v1'));
      const saved = db.inspections.filter((i) => i.type === '部品交換')[0];
      const list = document.querySelector('#periodic-list').textContent;
      const csv = window.MOCK.buildMaintenanceCsv({});
      return {
        content: saved.content, nextDue: saved.nextDue, inspector: saved.inspector,
        listHasDue: list.indexOf('次回目安: 2027-01-15') !== -1,
        csvCount: csv.count, csvName: csv.fileName, csvText: csv.content,
        csvColumns: csv.columns.join('|'),
        csvHasRow: csv.content.indexOf('プロペラ4本交換') !== -1 && csv.content.indexOf('2027-01-15') !== -1,
        csvHasChecklistColumns: csv.content.indexOf('点検項目:') !== -1
      };
    });
    assert(maintenance.content === 'プロペラ4本交換' && maintenance.nextDue === '2027-01-15',
      '保存内容が不正: ' + JSON.stringify(maintenance));
    assert(maintenance.inspector === '', '実施者を空のまま保存できていません');
    assert(maintenance.listHasDue, '一覧に次回目安が表示されていません');
    assert(maintenance.csvCount === 1 && /dlog_maintenance_log_.*\.csv$/.test(maintenance.csvName),
      '専用 CSV の件数・ファイル名が不正: ' + JSON.stringify(maintenance));
    assert(maintenance.csvColumns === '記録ID|実施日|機体登録記号|機種名（種類及び型式）|種別|内容|次回目安|実施者|結果|備考|飛行ID',
      '専用 CSV のヘッダが不正: ' + maintenance.csvColumns);
    assert(maintenance.csvHasRow, '専用 CSV に記録の行がありません');
    assert(!maintenance.csvHasChecklistColumns, '専用 CSV に日常点検13項目の列が混ざっています');
    console.log('12) 点検整備記録（内容必須 / 改造注意 / 一覧 / 専用CSV）OK');

    // 13) 段階C: /api/backup と /api/flight-records に PII（技能証明番号・保険証券番号・氏名・連絡先・実施者名）を送らない
    // 端末内には PII があることを確認してから送信する
    await page.evaluate(() => {
      const key = 'drone-log:mock:v1';
      const db = JSON.parse(localStorage.getItem(key));
      db.insurances = db.insurances || [];
      db.insurances.push({
        insuranceId: 'INSR-0001', company: 'テスト保険', policyNo: 'POL-SECRET-1',
        validFrom: '2026-01-01', validTo: '2027-01-01'
      });
      db.approvals = db.approvals || [];
      db.approvals.push({ approvalId: 'APR-0001', emergencyContact: 'EMERG-SECRET-1', notes: '河川敷' });
      localStorage.setItem(key, JSON.stringify(db));
      localStorage.setItem('drone-log:inspector', 'テスト 太郎');
    });
    await page.evaluate(() => saveBackupToBff());
    await waitFor(async () => (await page.evaluate(() => (window.__backupCalls || []).length)) >= 1, {
      message: '/api/backup への送信が行われません'
    });
    const pii = await page.evaluate(() => {
      const local = JSON.parse(localStorage.getItem('drone-log:mock:v1'));
      const backup = window.__backupCalls[window.__backupCalls.length - 1];
      const backupText = JSON.stringify(backup);
      const syncText = JSON.stringify(window.__bffCalls);
      return {
        localHasLicense: JSON.stringify(local).indexOf('LIC-0001') !== -1,
        backupKeys: Object.keys(backup),
        backupPilot: JSON.parse(backup['drone-log:mock:v1']).pilots[0],
        backupHasPii: ['LIC-0001', 'POL-SECRET-1', 'EMERG-SECRET-1', 'テスト 太郎'].filter((s) => backupText.indexOf(s) !== -1),
        syncHasInspector: syncText.indexOf('inspector') !== -1
      };
    });
    assert(pii.localHasLicense, '前提: 端末内に技能証明番号がありません');
    assert(pii.backupKeys.indexOf('drone-log:inspector') === -1, 'バックアップに drone-log:inspector が含まれています');
    assert(pii.backupPilot.licenseNo === undefined && pii.backupPilot.name === undefined && pii.backupPilot.contact === undefined,
      '/api/backup に操縦者の PII が含まれています: ' + JSON.stringify(pii.backupPilot));
    assert(pii.backupHasPii.length === 0, '/api/backup の送信内容に PII が残っています: ' + pii.backupHasPii.join(','));
    assert(!pii.syncHasInspector, '/api/flight-records の同期 body に inspector が含まれています');
    console.log('13) backup PII 除去（端末内は保持 / 送信は除去）OK');

    assert(pageErrors.length === 0, 'ページ内でJSエラーが発生しました: ' + pageErrors.join(' / '));
    console.log('E2E PASSED');
  } finally {
    if (browser) await browser.close();
    server.kill('SIGTERM');
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('E2E FAILED:', err && err.stack ? err.stack : err);
    process.exit(1);
  });
}

module.exports = {
  ROOT,
  loadPuppeteer,
  buildStore,
  pageStubs,
  getFreePort,
  waitForServer,
  waitFor,
  assert
};

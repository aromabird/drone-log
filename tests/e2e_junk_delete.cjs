/**
 * D-log v1.10.0 ゴミデータ削除の E2E テスト（puppeteer）。
 *
 * 検証する流れ:
 *   1) 一覧カードの個別削除（飛行待機）→ 確認モーダル → 端末・点検・BFF DELETE
 *   2) 設定タブ「ゴミデータ整理」→ 件数内訳 → まとめて削除（下書き・中止）
 *   3) 完了（completed）と旧データ（status なし）は削除対象にならない
 *   4) 再読み込みしても tombstone で復活しない
 *   5) 古いバックアップ（削除済みを含む）を復元しても tombstone で復活しない
 *
 * 実行: node tests/e2e_junk_delete.cjs
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SYSTEM_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function launchOptions() {
  const options = { headless: 'new', args: ['--no-sandbox'] };
  if (fs.existsSync(SYSTEM_CHROME)) options.executablePath = SYSTEM_CHROME;
  return options;
}

function loadPuppeteer() {
  try {
    return require('puppeteer');
  } catch (err) {
    const base = path.join(os.homedir(), '.npm', '_npx');
    if (fs.existsSync(base)) {
      for (const dir of fs.readdirSync(base)) {
        const candidate = path.join(base, dir, 'node_modules', 'puppeteer');
        if (fs.existsSync(candidate)) return require(candidate);
      }
    }
    throw new Error(
      'puppeteer が見つかりません。`npx --yes -p puppeteer node tests/e2e_junk_delete.cjs` で実行してください。'
    );
  }
}

function buildStore() {
  return {
    next: { drone: 2, pilot: 2, flight: 6, inspection: 2 },
    drones: [{
      droneId: 'DRN-0001', modelName: 'テスト機体', maker: 'テスト', weightG: 900,
      registrationNo: 'JU1234567890', serialNo: 'SN-0001', note: '',
      createdAt: '2026-11-01 09:00:00'
    }],
    pilots: [{
      pilotId: 'PLT-0001', name: 'テスト 太郎', licenseNo: 'LIC-0001', contact: '',
      licenseType: '二等無人航空機操縦士', licenseExpiry: '', licenseEndorsements: [],
      createdAt: '2026-11-01 09:00:00'
    }],
    flights: [
      {
        flightId: 'FLT-0001', status: 'completed', date: '2026-12-01',
        pilotId: 'PLT-0001', droneId: 'DRN-0001',
        takeoffPlace: '完了した場所', landingPlace: '完了した場所', lat: null, lng: null,
        takeoffTime: '09:00', landingTime: '09:30', durationMin: 30,
        specificFlags: ['非特定飛行'], hasClearZone: true, category: 'カテゴリーⅠ',
        safetyEvent: 'なし', purpose: '空撮',
        preflightSavedAt: '2026-12-01 08:50:00', preflightSummary: { time: '08:50', result: '合格' },
        completedAt: '2026-12-01 09:40:00', createdAt: '2026-12-01 08:50:00', updatedAt: '2026-12-01 09:40:00'
      },
      {
        flightId: 'FLT-0002', status: 'pre_flight_ready', date: '2026-12-02',
        pilotId: 'PLT-0001', droneId: 'DRN-0001',
        takeoffPlace: '待機の場所', landingPlace: '', lat: null, lng: null,
        takeoffTime: '', landingTime: '', durationMin: 0,
        specificFlags: ['非特定飛行'], hasClearZone: true, category: 'カテゴリーⅠ',
        safetyEvent: 'なし', purpose: '空撮',
        preflightSavedAt: '2026-12-02 08:00:00', preflightSummary: { time: '08:00', result: '合格' },
        completedAt: '', createdAt: '2026-12-02 08:00:00', updatedAt: '2026-12-02 08:00:00'
      },
      {
        flightId: 'FLT-0003', status: 'cancelled', date: '2026-12-03',
        pilotId: 'PLT-0001', droneId: 'DRN-0001',
        takeoffPlace: '中止の場所', landingPlace: '', lat: null, lng: null,
        takeoffTime: '', landingTime: '', durationMin: 0,
        specificFlags: ['非特定飛行'], hasClearZone: true, category: 'カテゴリーⅠ',
        safetyEvent: 'なし', purpose: '空撮', abortReason: '天候・風速', abortMemo: '風が強い',
        abortedAt: '2026-12-03 08:10:00', logStatus: 'cancelled', planStatus: 'cancelled',
        preflightSavedAt: '2026-12-03 08:00:00', preflightSummary: { time: '08:00', result: '合格' },
        completedAt: '', createdAt: '2026-12-03 08:00:00', updatedAt: '2026-12-03 08:10:00'
      },
      {
        flightId: 'FLT-0004', status: 'pre_flight_ready', planStatus: 'draft', logStatus: 'none', date: '2026-12-04',
        pilotId: 'PLT-0001', droneId: 'DRN-0001',
        takeoffPlace: '下書きの場所', landingPlace: '', lat: null, lng: null,
        takeoffTime: '', landingTime: '', durationMin: 0,
        specificFlags: ['非特定飛行'], hasClearZone: true, category: 'カテゴリーⅠ',
        safetyEvent: 'なし', purpose: '空撮',
        completedAt: '', createdAt: '2026-12-04 08:00:00', updatedAt: '2026-12-04 08:00:00'
      },
      {
        flightId: 'FLT-0009', date: '2026-11-10',
        pilotId: 'PLT-0001', droneId: 'DRN-0001',
        takeoffPlace: '旧データ場所', landingPlace: '旧データ場所', lat: null, lng: null,
        takeoffTime: '09:00', landingTime: '09:30', durationMin: 30,
        specificFlags: ['非特定飛行'], hasClearZone: true, category: 'カテゴリーⅠ',
        safetyEvent: 'なし', purpose: '空撮', createdAt: '2026-11-10 09:40:00'
      }
    ],
    inspections: [
      {
        inspectionId: 'INS-0001', flightId: 'FLT-0002', droneId: 'DRN-0001',
        type: '飛行前', inspectionDate: '2026-12-02', result: '合格', memo: '',
        items: {}, createdAt: '2026-12-02 08:00:00'
      },
      {
        inspectionId: 'INS-0002', flightId: 'FLT-0003', droneId: 'DRN-0001',
        type: '飛行前', inspectionDate: '2026-12-03', result: '合格', memo: '',
        items: {}, createdAt: '2026-12-03 08:00:00'
      }
    ]
  };
}
/** すべてのページで動くスタブ（fetch / localStorage 初期値） */
function pageStubs(seed) {
  if (!localStorage.getItem('drone-log:mock:v1')) {
    localStorage.setItem('drone-log:mock:v1', JSON.stringify(seed));
  }
  if (!localStorage.getItem('drone-log:inspector')) {
    localStorage.setItem('drone-log:inspector', 'テスト 太郎');
  }
  window.__deleteCalls = [];
  window.__backupCalls = [];
  window.__backupPayload = null;

  const json = (data) => Promise.resolve(new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  }));

  const originalFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const method = ((init && init.method) || 'GET').toUpperCase();
    if (url.indexOf('/api/flight-records') !== -1) {
      if (method === 'DELETE') {
        const id = decodeURIComponent(url.split('/api/flight-records/')[1] || '');
        window.__deleteCalls.push(id);
        return json({ ok: true, deleted: id, kind: 'pre_flight_ready', deleted_at: '2026-12-18T10:00:00+09:00' });
      }
      const body = JSON.parse((init && init.body) || '{}');
      return json({ ok: true, record: body });
    }
    if (url.indexOf('/api/backup') !== -1) {
      if (method === 'POST') {
        const body = JSON.parse((init && init.body) || '{}');
        window.__backupCalls.push(body);
        return json({ ok: true, bytes: 1, savedAt: '2026-12-18T10:00:00+09:00' });
      }
      return json(window.__backupPayload || {});
    }
    return originalFetch(input, init);
  };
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
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(String(err && err.message ? err.message : err)));
    page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
    page.on('dialog', (dialog) => dialog.accept());
    await page.evaluateOnNewDocument(pageStubs, buildStore());
    await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.state && window.state.ready === true);

    // 1) 一覧カードの個別削除（飛行待機 FLT-0002）
    await page.evaluate(() => window.switchTab('log'));
    await page.waitForFunction(() => !!document.querySelector('[data-delete-flight-id="FLT-0002"]'));
    const completedHasDelete = await page.evaluate(() => !!document.querySelector('[data-delete-flight-id="FLT-0001"]'));
    assert(completedHasDelete === false, '完了した記録に削除ボタンが表示されています');
    await page.click('[data-delete-flight-id="FLT-0002"]');
    await page.waitForFunction(() => !document.querySelector('#modal-delete-flight').classList.contains('hidden'));
    const modalInfo = await page.evaluate(() => ({
      id: document.querySelector('#delete-flight-id').value,
      place: document.querySelector('#delete-target-place').textContent
    }));
    assert(modalInfo.id === 'FLT-0002', '確認モーダルの flightId が違います: ' + JSON.stringify(modalInfo));
    assert(modalInfo.place.indexOf('飛行待機') !== -1, '種別表示が飛行待機ではありません: ' + modalInfo.place);
    await page.click('#btn-delete-confirm');
    await waitFor(async () => {
      const ids = await page.evaluate(() => JSON.parse(localStorage.getItem('drone-log:mock:v1')).flights.map((f) => f.flightId));
      return ids.indexOf('FLT-0002') === -1;
    }, { message: 'FLT-0002 が削除されませんでした' });
    const afterOne = await page.evaluate(() => ({
      ids: JSON.parse(localStorage.getItem('drone-log:mock:v1')).flights.map((f) => f.flightId),
      inspections: JSON.parse(localStorage.getItem('drone-log:mock:v1')).inspections.map((i) => i.inspectionId),
      tombstones: JSON.parse(localStorage.getItem('drone-log:tombstones:v1') || 'null'),
      deleteCalls: window.__deleteCalls.slice()
    }));
    assert(afterOne.ids.indexOf('FLT-0001') !== -1 && afterOne.ids.indexOf('FLT-0009') !== -1,
      '完了・旧データまで消えています: ' + afterOne.ids.join(','));
    assert(afterOne.inspections.indexOf('INS-0001') === -1, '削除した飛行の点検が残っています');
    assert(afterOne.tombstones && afterOne.tombstones.items.some((it) => it.flightId === 'FLT-0002'),
      'tombstone に FLT-0002 がありません: ' + JSON.stringify(afterOne.tombstones));
    assert(afterOne.deleteCalls.indexOf('FLT-0002') !== -1, 'BFF へ DELETE が送られていません');
    const tombKeys = Object.keys(afterOne.tombstones.items.find((it) => it.flightId === 'FLT-0002')).sort();
    assert(tombKeys.join(',') === 'deletedAt,flightId,kind', 'tombstone に余分な項目があります: ' + tombKeys.join(','));
    console.log('1) 個別削除 → 確認モーダル → 端末・点検・BFF DELETE OK');
    // 2) 設定タブ「ゴミデータ整理」→ 残り（中止・下書き）をまとめて削除
    await page.evaluate(() => window.switchTab('settings'));
    await page.click('#btn-junk-open');
    await page.waitForFunction(() => {
      const el = document.querySelector('#junk-summary');
      return el && el.textContent.indexOf('2件') !== -1;
    });
    const junkSummary = await page.evaluate(() => ({
      summary: document.querySelector('#junk-summary').textContent,
      list: document.querySelector('#junk-list').textContent
    }));
    assert(junkSummary.summary.indexOf('下書き 1件') !== -1 && junkSummary.summary.indexOf('中止 1件') !== -1,
      '内訳が合いません: ' + junkSummary.summary);
    assert(junkSummary.list.indexOf('FLT-0003') !== -1 && junkSummary.list.indexOf('FLT-0004') !== -1,
      '一覧に中止・下書きが出ていません: ' + junkSummary.list);
    assert(junkSummary.list.indexOf('FLT-0001') === -1, '完了記録が整理一覧に出ています');
    await page.click('#btn-junk-delete-all');
    await waitFor(async () => {
      const txt = await page.evaluate(() => {
        const el = document.querySelector('#junk-status');
        return el ? el.textContent : '';
      });
      return txt.indexOf('2件を削除しました') !== -1;
    }, { message: 'まとめて削除の完了メッセージが出ませんでした' });
    const afterAll = await page.evaluate(() => ({
      ids: JSON.parse(localStorage.getItem('drone-log:mock:v1')).flights.map((f) => f.flightId),
      inspections: JSON.parse(localStorage.getItem('drone-log:mock:v1')).inspections.map((i) => i.inspectionId),
      tombstones: JSON.parse(localStorage.getItem('drone-log:tombstones:v1') || 'null'),
      listRows: document.querySelector('#junk-list').children.length,
      deleteDisabled: document.querySelector('#btn-junk-delete-all').disabled
    }));
    assert(afterAll.ids.join(',') === 'FLT-0001,FLT-0009', '残る記録が完了・旧データだけではありません: ' + afterAll.ids.join(','));
    assert(afterAll.inspections.length === 0, '削除した飛行の点検が残っています');
    const tombIds = afterAll.tombstones.items.map((it) => it.flightId).sort();
    assert(tombIds.join(',') === 'FLT-0002,FLT-0003,FLT-0004', 'tombstone が揃っていません: ' + tombIds.join(','));
    const kinds = {};
    afterAll.tombstones.items.forEach((it) => { kinds[it.flightId] = it.kind; });
    assert(kinds['FLT-0003'] === 'cancelled' && kinds['FLT-0004'] === 'draft',
      'tombstone の kind が合いません: ' + JSON.stringify(kinds));
    assert(afterAll.listRows === 0 && afterAll.deleteDisabled === true,
      '整理モーダルの一覧・ボタンが空の状態になっていません');
    console.log('2) ゴミデータ整理モーダル → まとめて削除（下書き・中止）OK');

    // 3) 再読み込みしても復活しない
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.state && window.state.ready === true);
    const afterReload = await page.evaluate(() => ({
      ids: JSON.parse(localStorage.getItem('drone-log:mock:v1')).flights.map((f) => f.flightId),
      tombstones: JSON.parse(localStorage.getItem('drone-log:tombstones:v1') || 'null')
    }));
    assert(afterReload.ids.join(',') === 'FLT-0001,FLT-0009', '再読み込みで復活しました: ' + afterReload.ids.join(','));
    assert(afterReload.tombstones.items.length === 3, 'tombstone が消えました');
    console.log('3) 再読み込み後も削除済みが復活しない OK');

    // 4) 古いバックアップ（削除済みを含む）を復元しても tombstone で復活しない
    await page.evaluate(() => {
      const stale = JSON.parse(localStorage.getItem('drone-log:mock:v1'));
      stale.flights.push({
        flightId: 'FLT-0003', status: 'cancelled', date: '2026-12-03',
        pilotId: 'PLT-0001', droneId: 'DRN-0001', takeoffPlace: '中止の場所',
        landingPlace: '', takeoffTime: '', landingTime: '', durationMin: 0,
        specificFlags: ['非特定飛行'], hasClearZone: true, category: 'カテゴリーⅠ',
        safetyEvent: 'なし', purpose: '空撮', completedAt: ''
      });
      window.__backupPayload = {
        'drone-log:mock:v1': JSON.stringify(stale),
        'drone-log:tombstones:v1': JSON.stringify({ version: 1, items: [] })
      };
      window.switchTab('settings');
    });
    const navPromise = page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => null);
    await page.click('#btn-backup-restore');
    await navPromise;
    await page.waitForFunction(() => window.state && window.state.ready === true);
    const afterRestore = await page.evaluate(() => ({
      ids: JSON.parse(localStorage.getItem('drone-log:mock:v1')).flights.map((f) => f.flightId),
      tombstones: JSON.parse(localStorage.getItem('drone-log:tombstones:v1') || 'null')
    }));
    assert(afterRestore.ids.indexOf('FLT-0003') === -1,
      '古いバックアップから削除済みが復活しました: ' + afterRestore.ids.join(','));
    assert(afterRestore.ids.indexOf('FLT-0001') !== -1, '復元で完了記録が消えました');
    assert(afterRestore.tombstones.items.length === 3, '復元後に tombstone が減りました');
    console.log('4) 古いバックアップ復元でも tombstone で復活させない OK');

    assert(pageErrors.length === 0, 'ページ JS エラー: ' + pageErrors.join(' / '));
    assert(consoleErrors.length === 0, 'console error: ' + consoleErrors.join(' / '));
    console.log('5) JSエラー / console error 0件 OK');
    console.log('JUNK DELETE E2E PASSED');
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

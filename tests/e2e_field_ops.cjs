/**
 * D-log v1.11.0 現場運用セットの E2E テスト（puppeteer）。
 *
 * 検証する流れ:
 *   1) 現場携行ビュー: 9行の表示と有効期限の色分け（warn / danger / ok）
 *   2) 緊急時カード: 連絡先・tel リンク・4手順・注意書き
 *   3) 待機ログの再開 → ワンタップ打刻（初回は即時・上書きは確認モーダル）
 *   4) DJI ログ取り込み: 競合の確認モーダル →「いまの入力を残す」→「DJIログで置き換える」
 *
 * 実行: node tests/e2e_field_ops.cjs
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
      'puppeteer が見つかりません。`npx --yes -p puppeteer node tests/e2e_field_ops.cjs` で実行してください。'
    );
  }
}

/** JST の今日から days 日ずらした YYYY-MM-DD（端末のタイムゾーンに依存しない） */
function isoOffset(days) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo' });
  return fmt.format(new Date(Date.now() + days * 86400000));
}

function buildStore() {
  const today = isoOffset(0);
  return {
    next: { drone: 2, pilot: 2, flight: 3, inspection: 3, approval: 2, insurance: 2 },
    drones: [{
      droneId: 'DRN-0001', modelName: 'テスト機体', maker: 'テスト', weightG: 900,
      registrationNo: 'JU1234567890', serialNo: 'SN-0001',
      registrationExpiry: isoOffset(-1), remoteIdConfigured: true, note: '',
      createdAt: '2026-11-01 09:00:00'
    }],
    pilots: [{
      pilotId: 'PLT-0001', name: 'テスト 太郎', licenseNo: 'LIC-0001', contact: '',
      licenseType: '一等無人航空機操縦士', licenseExpiry: isoOffset(200), licenseEndorsements: [],
      createdAt: '2026-11-01 09:00:00'
    }],
    approvals: [{
      approvalId: 'APV-0001', applicationType: 'individual', manualType: '01',
      approvalNumber: 'APV-2026-001', validFrom: isoOffset(-10), validTo: isoOffset(5),
      emergencyContact: '03-1111-2222', locationName: 'C河川敷', notes: '',
      droneIds: ['DRN-0001'], pilotIds: ['PLT-0001'], insuranceId: 'INSR-0001',
      createdAt: '2026-11-01 09:00:00', updatedAt: '2026-11-01 09:00:00'
    }],
    insurances: [{
      insuranceId: 'INSR-0001', company: 'テスト保険', policyNo: 'POL-9',
      validFrom: isoOffset(-100), validTo: isoOffset(10),
      createdAt: '2026-11-01 09:00:00', updatedAt: '2026-11-01 09:00:00'
    }],
    flights: [
      {
        flightId: 'FLT-0001', status: 'completed', date: today,
        pilotId: 'PLT-0001', droneId: 'DRN-0001', approvalId: 'APV-0001', insuranceId: 'INSR-0001',
        manualType: '01', category: 'カテゴリーⅡ', approvalNumber: '',
        takeoffPlace: 'A公園', landingPlace: 'A公園', lat: null, lng: null,
        takeoffTime: '08:05', landingTime: '09:15', durationMin: 70,
        specificFlags: ['非特定飛行'], hasClearZone: true,
        safetyEvent: 'なし', purpose: '空撮', emergencyContact: '090-1234-5678',
        preflightSavedAt: today + ' 07:50:00', preflightSummary: { time: '07:50', result: '合格' },
        completedAt: today + ' 09:30:00', createdAt: today + ' 07:50:00', updatedAt: today + ' 09:30:00'
      },
      {
        flightId: 'FLT-0002', status: 'pre_flight_ready', date: today,
        pilotId: 'PLT-0001', droneId: 'DRN-0001', approvalId: 'APV-0001', insuranceId: 'INSR-0001',
        manualType: '01', category: 'カテゴリーⅡ', approvalNumber: '',
        takeoffPlace: 'B河川敷', landingPlace: '', lat: null, lng: null,
        takeoffTime: '', landingTime: '', durationMin: 0,
        specificFlags: ['非特定飛行'], hasClearZone: true,
        safetyEvent: 'なし', purpose: '空撮', emergencyContact: '',
        preflightSavedAt: today + ' 10:00:00', preflightSummary: { time: '10:00', result: '合格' },
        completedAt: '', createdAt: today + ' 10:00:00', updatedAt: today + ' 10:00:00'
      }
    ],
    inspections: [
      {
        inspectionId: 'INS-0001', flightId: 'FLT-0001', droneId: 'DRN-0001',
        type: '飛行前', inspectionDate: today, result: '合格', memo: '', items: {},
        createdAt: today + ' 07:50:00'
      },
      {
        inspectionId: 'INS-0002', flightId: 'FLT-0002', droneId: 'DRN-0001',
        type: '飛行前', inspectionDate: today, result: '合格', memo: '', items: {},
        createdAt: today + ' 10:00:00'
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
  window.__parseLogCalls = [];

  const json = (data) => Promise.resolve(new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  }));
  const todayJst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo' }).format(new Date());

  const originalFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (url.indexOf('/api/parse-log') !== -1) {
      window.__parseLogCalls.push(true);
      return json({
        fileName: 'DJI_0001.txt',
        date: todayJst,
        takeoffTime: '11:11',
        landingTime: '12:22',
        durationMinutes: 71,
        takeoffPlace: 'C公園',
        lat: 35.6,
        lng: 140.1
      });
    }
    if (url.indexOf('/api/flight-records') !== -1) {
      const body = JSON.parse((init && init.body) || '{}');
      return json({ ok: true, record: body });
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

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/** DJI ログのファイル選択を再現する（同じファイルを選び直せる想定） */
async function pickDjiFile(page) {
  await page.evaluate(() => {
    const input = document.querySelector('#dji-file');
    const dt = new DataTransfer();
    dt.items.add(new File(['dummy'], 'DJI_0001.txt', { type: 'text/plain' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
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

    // 1) 現場携行ビュー: 9行 + 有効期限の色分け
    await page.click('#btn-open-field');
    await page.waitForFunction(() => !document.querySelector('#modal-field').classList.contains('hidden'));
    const optionCount = await page.evaluate(() => document.querySelectorAll('#field-view-target option').length);
    assert(optionCount === 2, '現場携行ビューの対象が2件ではありません: ' + optionCount);
    await page.select('#field-view-target', 'FLT-0001');
    await page.waitForFunction(() => !!document.querySelector('#field-view-body [data-field-row="stamps"]'));
    const view = await page.evaluate(() => {
      const rows = {};
      document.querySelectorAll('#field-view-body [data-field-row]').forEach((el) => {
        rows[el.getAttribute('data-field-row')] = { text: el.textContent, cls: el.className };
      });
      return { keys: Object.keys(rows), rows: rows };
    });
    assert(
      view.keys.join(',') === 'approval,manual,pilot,license,drone,insurance,emergency,flight,stamps',
      '現場携行ビューの行構成が違います: ' + view.keys.join(',')
    );
    assert(view.rows.approval.text.indexOf('APV-2026-001') !== -1,
      '承認番号が表示されていません: ' + view.rows.approval.text);
    assert(view.rows.approval.cls.indexOf('bg-amber-50') !== -1,
      '有効期限が30日以内の承認が warn 表示ではありません: ' + view.rows.approval.cls);
    assert(view.rows.drone.text.indexOf('JU1234567890') !== -1 &&
      view.rows.drone.text.indexOf('リモートID 設定済み') !== -1,
      '機体・登録記号の行が不正です: ' + view.rows.drone.text);
    assert(view.rows.drone.cls.indexOf('bg-rose-50') !== -1,
      '登録の有効期限切れが danger 表示ではありません: ' + view.rows.drone.cls);
    assert(view.rows.license.cls.indexOf('bg-emerald-50') !== -1,
      '期限に余裕のある技能証明が ok 表示ではありません: ' + view.rows.license.cls);
    assert(view.rows.insurance.text.indexOf('テスト保険 POL-9') !== -1,
      '保険の行が不正です: ' + view.rows.insurance.text);
    assert(view.rows.emergency.text.indexOf('090-1234-5678') !== -1,
      '緊急連絡先の行が不正です: ' + view.rows.emergency.text);
    assert(view.rows.flight.text.indexOf('A公園') !== -1,
      '飛行予定の行が不正です: ' + view.rows.flight.text);
    assert(view.rows.stamps.text.indexOf('08:05') !== -1 && view.rows.stamps.text.indexOf('09:15') !== -1,
      '離着陸（実績）の行が不正です: ' + view.rows.stamps.text);
    console.log('1) 現場携行ビュー: 9行 + 期限の色分け（warn/danger/ok）OK');

    // 2) 緊急時カード: 連絡先・tel リンク・4手順・注意書き
    await page.click('#btn-field-emergency');
    await page.waitForFunction(() => !document.querySelector('#modal-emergency').classList.contains('hidden'));
    const emergency = await page.evaluate(() => ({
      contact: document.querySelector('#emergency-contact').textContent,
      source: document.querySelector('#emergency-source').textContent,
      href: document.querySelector('#emergency-contact-link').getAttribute('href'),
      linkHidden: document.querySelector('#emergency-contact-link').classList.contains('hidden'),
      steps: document.querySelectorAll('#emergency-steps li').length,
      disclaimer: document.querySelector('#emergency-disclaimer').textContent
    }));
    assert(emergency.contact === '090-1234-5678', '緊急連絡先が一致しません: ' + emergency.contact);
    assert(emergency.href === 'tel:09012345678', 'tel リンクが不正です: ' + emergency.href);
    assert(emergency.linkHidden === false, 'tel リンクが隠れています');
    assert(emergency.source.indexOf('FLT-0001') !== -1, '緊急連絡先の出典が不正です: ' + emergency.source);
    assert(emergency.steps === 4, '緊急時カードの手順が4件ではありません: ' + emergency.steps);
    assert(emergency.disclaimer.indexOf('一般的な行動の目安') !== -1 &&
      emergency.disclaimer.indexOf('操縦者') !== -1,
      '緊急時カードの注意書きが不正です: ' + emergency.disclaimer);
    await page.evaluate(() => { closeModal('modal-emergency'); closeModal('modal-field'); });
    console.log('2) 緊急時カード: 連絡先 + tel リンク + 4手順 + 注意書き OK');


    // 3) 待機ログの再開 → ワンタップ打刻（即時 → 上書き確認）
    await page.waitForFunction(() => {
      const banner = document.querySelector('#resume-banner');
      return banner && !banner.classList.contains('hidden');
    });
    await page.click('#btn-resume-banner');
    await page.waitForFunction(() => document.querySelector('#phase3').open === true);
    await page.click('#btn-now-takeoff');
    const takeoff1 = await page.$eval('#flight-takeoff-time', (el) => el.value);
    assert(/^\d{2}:\d{2}$/.test(takeoff1), '打刻ボタンで離陸時刻が入りません: ' + takeoff1);
    const status1 = await page.$eval('#stamp-status', (el) => el.textContent);
    assert(status1.indexOf('離陸 ' + takeoff1) !== -1, '打刻状況に離陸時刻が出ません: ' + status1);
    await page.$eval('#flight-takeoff-time', (el) => {
      el.value = '03:33';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    // 固定ドックと重なりうる位置のため、要素へ直接クリックを送る
    await page.evaluate(() => document.querySelector('#btn-now-takeoff').click());
    await page.waitForFunction(() => !document.querySelector('#modal-stamp-confirm').classList.contains('hidden'));
    const confirmText = await page.$eval('#stamp-confirm-text', (el) => el.textContent);
    assert(confirmText.indexOf('03:33') !== -1,
      '上書き確認に現在の入力時刻が出ていません: ' + confirmText);
    await page.click('#btn-stamp-confirm');
    await page.waitForFunction(() => document.querySelector('#modal-stamp-confirm').classList.contains('hidden'));
    const takeoff2 = await page.$eval('#flight-takeoff-time', (el) => el.value);
    assert(/^\d{2}:\d{2}$/.test(takeoff2) && takeoff2 !== '03:33',
      '上書き確認のあと離陸時刻が現在時刻に変わりません: ' + takeoff2);
    await page.click('#btn-now-landing');
    const landing = await page.$eval('#flight-landing-time', (el) => el.value);
    assert(/^\d{2}:\d{2}$/.test(landing), '打刻ボタンで着陸時刻が入りません: ' + landing);
    const status2 = await page.$eval('#stamp-status', (el) => el.textContent);
    assert(status2.indexOf('離陸 ' + takeoff2) !== -1 && status2.indexOf('着陸 ' + landing) !== -1,
      '打刻状況に離陸・着陸が揃っていません: ' + status2);
    console.log('3) ワンタップ打刻: 初回は即時 / 上書きは確認モーダル OK');

    // 4) DJI ログの競合確認: 残す → 置き換える
    await pickDjiFile(page);
    await page.waitForFunction(() => !document.querySelector('#modal-dji-conflict').classList.contains('hidden'));
    const conflictKeys = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#dji-conflict-body [data-dji-conflict]'))
        .map((el) => el.getAttribute('data-dji-conflict'))
    );
    assert(conflictKeys.join(',') === 'takeoffTime,landingTime,takeoffPlace',
      '競合の項目が想定と違います: ' + conflictKeys.join(','));
    const conflictText = await page.$eval('#dji-conflict-body', (el) => el.textContent);
    assert(conflictText.indexOf('DJIログ') !== -1 && conflictText.indexOf('C公園') !== -1,
      '競合モーダルに DJI ログの値が出ていません: ' + conflictText);
    await page.click('#btn-dji-keep');
    await page.waitForFunction(() => document.querySelector('#modal-dji-conflict').classList.contains('hidden'));
    const kept = await page.evaluate(() => ({
      takeoff: document.querySelector('#flight-takeoff-time').value,
      landing: document.querySelector('#flight-landing-time').value,
      place: document.querySelector('#flight-takeoff-place').value,
      status: document.querySelector('#dji-status').textContent
    }));
    assert(kept.takeoff === takeoff2 && kept.landing === landing && kept.place === 'B河川敷',
      '「いまの入力を残す」で入力中の値が変わっています: ' + JSON.stringify(kept));
    assert(kept.status.indexOf('反映せず') !== -1, 'DJI 取り込みの状態表示が不正です: ' + kept.status);

    await pickDjiFile(page);
    await page.waitForFunction(() => !document.querySelector('#modal-dji-conflict').classList.contains('hidden'));
    await page.click('#btn-dji-apply');
    await page.waitForFunction(() => document.querySelector('#modal-dji-conflict').classList.contains('hidden'));
    const applied = await page.evaluate(() => ({
      takeoff: document.querySelector('#flight-takeoff-time').value,
      landing: document.querySelector('#flight-landing-time').value,
      place: document.querySelector('#flight-takeoff-place').value,
      stampStatus: document.querySelector('#stamp-status').textContent,
      status: document.querySelector('#dji-status').textContent,
      parseCalls: window.__parseLogCalls.length
    }));
    assert(applied.takeoff === '11:11' && applied.landing === '12:22' && applied.place === 'C公園',
      '「DJIログで置き換える」がフォームへ反映されていません: ' + JSON.stringify(applied));
    assert(applied.stampStatus === '離着陸は未打刻です。',
      'DJI ログ適用後に打刻メタが作り直されていません: ' + applied.stampStatus);
    assert(applied.status.indexOf('DJI_0001.txt') !== -1,
      'DJI 取り込みの完了表示が不正です: ' + applied.status);
    assert(applied.parseCalls === 2, 'DJI ログの解析呼び出しが2回ではありません: ' + applied.parseCalls);
    console.log('4) DJI ログ競合: 残す / 置き換える の両方 OK');

    assert(pageErrors.length === 0, 'ページ JS エラー: ' + pageErrors.join(' / '));
    assert(consoleErrors.length === 0, 'console error: ' + consoleErrors.join(' / '));
    console.log('5) JSエラー / console error 0件 OK');
    console.log('FIELD OPS E2E PASSED');
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

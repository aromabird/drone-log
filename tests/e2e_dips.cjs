/**
 * 390x844（スマートフォン）での DIPS 転記サマリー E2E。
 *
 * 検証:
 *   1. 日誌カードの「DIPS転記」からモーダルが開く（中止レコードは対象外）
 *   2. 赤／黄の警告バナー（通報漏れ・申請期限）とカードのバッジ
 *   3. 申請用／通報用の切替、STEP構成、30文字カウント、YYYY/MM/DD HH:MM
 *   4. 項目コピー（値のみ）とブロックコピー（項目名: 値）の役割分離
 *   5. 未入力項目はコピー不可（プレースホルダーを貼り付けない）
 *   6. 計画情報の保存（端末内）と通報状態の更新
 *   7. 横スクロールなし / ページJSエラー・console error が0件
 *
 * 実行: node tests/e2e_dips.cjs
 */
const fs = require('fs');
const { spawn } = require('child_process');
const {
  ROOT,
  loadPuppeteer,
  buildStore,
  pageStubs,
  getFreePort,
  waitForServer,
  waitFor,
  assert
} = require('./e2e_phases.cjs');

const SYSTEM_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SHOT_PATH = '/tmp/dips_modal_390x844.png';

function launchOptions() {
  const options = { headless: 'new', args: ['--no-sandbox'] };
  if (fs.existsSync(SYSTEM_CHROME)) options.executablePath = SYSTEM_CHROME;
  return options;
}

/**
 * JST の今日から days 日ずらした YYYY-MM-DD。
 * 日付を固定値にすると実行日が進むほど「飛行日が過去」になり警告件数が変わるため、
 * フィクスチャは実行日からの相対日付で作る。
 */
function isoOffset(days) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo' });
  return fmt.format(new Date(Date.now() + days * 86400000));
}

/** 段階B の検証に必要な最小データ（承認・保険・計画情報つき） */
function buildDipsStore() {
  const base = buildStore();
  base.schemaVersion = 2;
  base.next = { drone: 2, pilot: 2, flight: 3, inspection: 1, approval: 2, insurance: 2 };
  base.drones[0].remoteIdConfigured = true;
  base.drones[0].registrationExpiry = isoOffset(120);
  base.drones[0].maxFlightMinutes = 46;
  base.pilots[0].contact = '090-0000-0000';
  base.insurances = [{
    insuranceId: 'INSR-0001',
    company: 'テスト保険',
    policyNo: 'POL-0001',
    validFrom: isoOffset(-100),
    validTo: isoOffset(100)
  }];
  base.approvals = [{
    approvalId: 'APR-0001',
    applicationType: 'blanket_with_location',
    manualType: '01',
    reviewStatus: '承認済み',
    approvalNumber: 'APR-TEST-1',
    validFrom: isoOffset(-10),
    validTo: isoOffset(60),
    purpose: '空撮',
    airspace: 'DID',
    flightMethod: '夜間',
    locationName: '千葉県香取市',
    areaText: '半径100m',
    droneIds: ['DRN-0001'],
    pilotIds: ['PLT-0001'],
    insuranceId: 'INSR-0001',
    coordinationText: '河川管理者へ連絡済み',
    additionalStandardsText: '補助者2名',
    emergencyContact: '090-1111-2222',
    notes: ''
  }];
  base.flights = [{
    flightId: 'FLT-0001',
    date: isoOffset(3),
    pilotId: 'PLT-0001',
    droneId: 'DRN-0001',
    takeoffPlace: '千葉県香取市小見川',
    landingPlace: '千葉県香取市小見川',
    lat: 35.681236,
    lng: 139.767125,
    takeoffTime: '09:00',
    landingTime: '09:30',
    durationMin: 30,
    specificFlags: ['DID（人口集中地区）'],
    hasClearZone: true,
    category: 'カテゴリーⅡB',
    purpose: '空撮',
    safetyEvent: 'なし',
    status: 'completed',
    planStatus: 'flown',
    logStatus: 'completed',
    notificationStatus: 'pending',
    approvalId: 'APR-0001',
    approvalNumber: 'APR-TEST-1',
    applicationType: 'blanket_with_location',
    manualType: '01',
    insuranceId: 'INSR-0001',
    planName: '香取市 河川敷 空撮',
    planForm: '自動飛行',
    shape: { type: 'circle', radiusM: 100, vertices: [], routeText: '', savedName: '河川敷' },
    maxFlightMinutes: 46,
    emergencyContact: '090-1111-2222',
    altitudeText: '地表から50m',
    speedText: '5m/s',
    createdAt: '2026-12-12 10:00:00',
    updatedAt: '2026-12-12 10:00:00'
  }, {
    flightId: 'FLT-0002',
    date: isoOffset(-1),
    pilotId: 'PLT-0001',
    droneId: 'DRN-0001',
    takeoffPlace: '中止テスト場所',
    landingPlace: '',
    lat: null,
    lng: null,
    takeoffTime: '',
    landingTime: '',
    durationMin: 0,
    specificFlags: ['DID（人口集中地区）'],
    hasClearZone: true,
    category: 'カテゴリーⅡB',
    purpose: '空撮',
    safetyEvent: 'なし',
    status: 'cancelled',
    planStatus: 'cancelled',
    logStatus: 'none',
    notificationStatus: 'notified',
    notifiedAt: '2026-12-12 09:00:00',
    abortReason: '天候・風速',
    abortMemo: '強風',
    abortedAt: '2026-12-12 09:10:00',
    createdAt: '2026-12-12 08:00:00',
    updatedAt: '2026-12-12 09:10:00'
  }, {
    flightId: 'FLT-0003',
    date: isoOffset(2),
    pilotId: 'PLT-0001',
    droneId: 'DRN-0001',
    takeoffPlace: '訓練場所',
    landingPlace: '訓練場所',
    lat: 35.7,
    lng: 139.7,
    takeoffTime: '10:00',
    landingTime: '10:30',
    durationMin: 30,
    specificFlags: [],
    hasClearZone: true,
    category: 'カテゴリーⅠ',
    purpose: '訓練・練習',
    safetyEvent: 'なし',
    status: 'completed',
    planStatus: 'flown',
    logStatus: 'completed',
    notificationStatus: 'not_required',
    approvalId: '',
    approvalNumber: '',
    planName: '訓練飛行',
    planForm: '手動',
    maxFlightMinutes: 46,
    createdAt: '2026-12-12 10:00:00',
    updatedAt: '2026-12-12 10:00:00'
  }];
  base.next.flight = 4;
  return base;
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
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    page.setDefaultTimeout(20000);

    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(String(err && err.message ? err.message : err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    const dipsStore = buildDipsStore();
    const flight1DateText = dipsStore.flights[0].date.replace(/-/g, '/');
    await page.evaluateOnNewDocument(pageStubs, dipsStore);
    await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.state && window.state.ready === true);

    // 日誌タブへ
    await page.evaluate(() => document.querySelector('[data-tab="log"]').click());
    await waitFor(() => page.evaluate(() => {
      const list = document.querySelector('#log-list');
      return list && list.querySelectorAll('article').length >= 2;
    }), { message: '日誌カードが描画されません' });

    // 1) 中止レコードは DIPS 転記の対象外
    const cardState = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('#log-list article'));
      const find = (id) => cards.filter((c) => c.textContent.indexOf(id) !== -1)[0];
      const active = find('FLT-0001');
      const cancelled = find('FLT-0002');
      return {
        activeHasButton: !!(active && active.querySelector('[data-dips-flight-id="FLT-0001"]')),
        cancelledHasButton: !!(cancelled && cancelled.querySelector('[data-dips-flight-id="FLT-0002"]')),
        activeText: active ? active.textContent : '',
        cancelledText: cancelled ? cancelled.textContent : ''
      };
    });
    assert(cardState.activeHasButton, '完了カードに「DIPS転記」がありません');
    assert(!cardState.cancelledHasButton, '中止カードに「DIPS転記」が出ています');
    assert(cardState.activeText.indexOf('DIPS') !== -1, 'カードに DIPS バッジがありません');
    assert(cardState.activeText.indexOf('要対応') !== -1, '未通報の赤バッジが出ていません');
    assert(cardState.cancelledText.indexOf('対象外（中止）') !== -1,
      '中止カードの詳細に「対象外（中止）」がありません');
    console.log('1) カード導線 / 中止は対象外 / 警告バッジ OK');

    // 2) モーダルを開く
    await page.evaluate(() => document.querySelector('[data-dips-flight-id="FLT-0001"]').click());
    await page.waitForFunction(() => {
      const modal = document.querySelector('#modal-dips');
      return modal && !modal.classList.contains('hidden');
    });
    await new Promise((r) => setTimeout(r, 250));

    const modal = await page.evaluate(() => {
      const w = document.querySelector('#dips-warnings');
      const modalEl = document.querySelector('#modal-dips');
      const body = modalEl.querySelector('.overflow-y-auto');
      return {
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        target: document.querySelector('#dips-target').textContent,
        warnings: w ? w.textContent : '',
        modalScrollWidth: modalEl.scrollWidth,
        bodyScrollWidth: body ? body.scrollWidth : 0,
        approvalHidden: document.querySelector('#dips-approval').classList.contains('hidden'),
        notificationHidden: document.querySelector('#dips-notification').classList.contains('hidden'),
        approvalText: document.querySelector('#dips-approval').textContent,
        copyButtons: document.querySelectorAll('#dips-approval [data-dips-copy]').length,
        disabledCopy: document.querySelectorAll('#dips-approval button[disabled]').length,
        blockCopy: document.querySelectorAll('#dips-approval [data-dips-block-copy]').length
      };
    });
    assert(modal.warnings.indexOf('DIPS転記前の警告') !== -1, '警告バナーがありません');
    assert(modal.warnings.indexOf('赤 1 件') !== -1,
      '未通報の赤警告が1件ではありません: ' + modal.warnings);
    assert(modal.warnings.indexOf('通報漏れ') !== -1, '通報漏れの警告文言がありません');
    assert(modal.warnings.indexOf('申請期限に注意') !== -1, '10開庁日前の注意がありません');
    assert(modal.approvalHidden === false && modal.notificationHidden === true,
      '初期表示が申請用ではありません');
    assert(modal.approvalText.indexOf('STEP3 機体・操縦者') !== -1, '申請用のSTEP3がありません');
    assert(modal.approvalText.indexOf('LIC-0001') !== -1, '技能証明番号がローカル表示されていません');
    assert(modal.approvalText.indexOf('飛行高度') !== -1 &&
      modal.approvalText.indexOf('飛行速度') !== -1, '飛行高度・飛行速度の項目名になっていません');
    assert(modal.approvalText.indexOf('人・家屋の密集地域の上空') !== -1,
      'DIDの公式表記ラベルが反映されていません');
    assert(modal.approvalText.indexOf('航空局標準マニュアル01') !== -1,
      'マニュアルの公式表記ラベルが反映されていません');
    assert(modal.copyButtons > 0 && modal.blockCopy >= 5, 'コピー導線が不足しています');
    assert(modal.disabledCopy > 0, '未入力項目のコピーが無効化されていません');
    assert(modal.scrollWidth <= modal.innerWidth, 'モーダルで横スクロールが発生しています');
    console.log('2) 警告バナー / 申請用STEP / コピー導線 / 横スクロールなし OK');

    // 2-2) 段階C-2b: マニュアル条件照合メモ（表示専用・承認切替で再評価・保存しない）
    const memo = await page.evaluate(() => {
      const host = document.querySelector('#dips-manual-memo');
      return { text: host ? host.textContent : '', html: host ? host.innerHTML : '' };
    });
    assert(memo.text.indexOf('マニュアル条件照合メモ') !== -1, '照合メモが表示されていません');
    assert(memo.text.indexOf('黄 1 件') !== -1, 'DID の黄1件がありません: ' + memo.text);
    assert(memo.text.indexOf('該当条件: DID') !== -1, '該当条件がありません: ' + memo.text);
    assert(memo.text.indexOf('令和7年12月26日版') !== -1, '出典の版がありません: ' + memo.text);
    assert(memo.text.indexOf('判定するものではありません') !== -1, 'ディスクレーマーがありません');
    assert(memo.html.indexOf('原文を開く') !== -1, '原文リンクがありません');

    const memoAfter = await page.evaluate(() => {
      const sel = document.querySelector('#dips-approval-select');
      const before = sel.value;
      sel.value = '';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      const cleared = document.querySelector('#dips-manual-memo').textContent;
      sel.value = before;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      const restored = document.querySelector('#dips-manual-memo').textContent;
      const stored = JSON.stringify(Object.keys(window.localStorage).map((k) => window.localStorage.getItem(k)));
      return { cleared, restored, value: sel.value, stored: stored };
    });
    // 承認セレクタを空にしても、飛行に紐づく承認へフォールバックして照合を続ける
    assert(memoAfter.cleared.indexOf('黄 1 件') !== -1,
      '承認未選択時にフォールバックしていません: ' + memoAfter.cleared);
    assert(memoAfter.cleared.indexOf('承認（マニュアル種別）が未選択') === -1,
      '承認が紐づくのに未選択の案内が出ています: ' + memoAfter.cleared);
    assert(memoAfter.value === 'APR-0001', '承認セレクタが元に戻っていません');
    assert(memoAfter.restored.indexOf('黄 1 件') !== -1, '承認を戻しても再評価されません');
    assert(memoAfter.stored.indexOf('manualMatch') === -1,
      '照合メモが localStorage に保存されています');
    console.log('2-2) 照合メモの表示 / 承認切替の再評価 / 保存しない OK');

    await page.screenshot({ path: SHOT_PATH });

    // 3) 通報用ビュー（計画名称30文字・日時・形状・ローカルPII）
    await page.evaluate(() => document.querySelector('[data-dips-view="notification"]').click());
    await page.waitForFunction(() => !document.querySelector('#dips-notification').classList.contains('hidden'));
    const notif = await page.evaluate(() => {
      const box = document.querySelector('#dips-notification');
      const copies = Array.from(box.querySelectorAll('[data-dips-copy]'))
        .map((b) => b.getAttribute('data-dips-copy'));
      return {
        text: box.textContent,
        copyValues: copies,
        disabled: document.querySelectorAll('#dips-approval button[disabled], #dips-notification button[disabled]').length,
        blockCopies: box.querySelectorAll('[data-dips-block-copy]').length
      };
    });
    assert(notif.text.indexOf('計画名称') !== -1, '通報用に計画名称がありません');
    assert(notif.text.indexOf('10/30文字') !== -1, '計画名称の文字数カウントがありません');
    assert(notif.text.indexOf(flight1DateText + ' 09:00') !== -1,
      '日時が YYYY/MM/DD HH:MM ではありません: ' + flight1DateText + ' 09:00');
    // v1.12.0: 形状は「形状 / 中心 / 半径」など項目に分けて転記する（1項目にまとめない）
    assert(notif.text.indexOf('半径') !== -1, '形状（半径）の項目名がありません');
    assert(notif.copyValues.indexOf('100 m') !== -1, '半径の値がコピー対象になっていません');
    assert(notif.copyValues.indexOf('円') !== -1, '形状の値がコピー対象になっていません');
    assert(notif.text.indexOf('POL-0001') !== -1, '保険証券番号がローカル表示されていません');
    assert(notif.text.indexOf('090-1111-2222') !== -1, '緊急連絡先がローカル表示されていません');
    assert(notif.copyValues.length > 0 && notif.blockCopies >= 5, 'コピー導線が不足しています');
    assert(notif.copyValues.every((v) => v.indexOf('（未入力）') === -1),
      '未入力のプレースホルダーがコピー対象になっています');
    assert(notif.copyValues.every((v) => v.indexOf('計画名称:') === -1),
      '項目コピーに「項目名: 」が混ざっています（役割分離の破綻）');
    assert(notif.disabled > 0, '未入力項目のコピーが無効化されていません');
    console.log('3) 通報用ビュー / 30文字 / 日時 / 形状 / コピー役割分離 OK');

    // 4) 計画名称の30文字超過表示
    await page.evaluate(() => {
      const el = document.querySelector('#dips-plan-name');
      el.value = 'あ'.repeat(31);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const over = await page.evaluate(() => {
      const out = document.querySelector('#dips-plan-name-count');
      return { text: out.textContent, cls: out.className };
    });
    assert(over.text.indexOf('31/30文字（超過') !== -1, '30文字超過の注意がありません: ' + over.text);
    assert(over.cls.indexOf('text-rose-600') !== -1, '超過時に赤字になっていません');
    console.log('4) 計画名称の30文字カウント（超過表示）OK');

    // 5) 計画情報の保存（端末内）＋通報状態の更新＋BFFへPIIを送らない
    await page.evaluate(() => {
      const set = (selector, value, eventName) => {
        const el = document.querySelector(selector);
        el.value = value;
        el.dispatchEvent(new Event(eventName, { bubbles: true }));
      };
      set('#dips-plan-name', '香取市 河川敷 空撮B', 'input');
      set('#dips-notification-status', 'notified', 'change');
      set('#dips-notified-at', '2026-12-12 11:00:00', 'change');
      set('#dips-shape-type', 'circle', 'change');
      set('#dips-shape-radius', '150', 'change');
      document.querySelector('#dips-plan-save').click();
    });
    await waitFor(() => page.evaluate(() => {
      const f = (window.state.data.flights || []).filter((x) => x.flightId === 'FLT-0001')[0];
      return f && f.notificationStatus === 'notified' && f.planName === '香取市 河川敷 空撮B';
    }), { message: '計画情報が保存されません', timeout: 15000 });

    const saved = await page.evaluate(() => {
      const f = (window.state.data.flights || []).filter((x) => x.flightId === 'FLT-0001')[0];
      return {
        status: f.notificationStatus,
        planName: f.planName,
        radius: f.shape ? f.shape.radiusM : null,
        warnings: document.querySelector('#dips-warnings').textContent,
        lastBff: (window.__bffCalls || []).slice(-1)[0] || null
      };
    });
    assert(saved.status === 'notified', '通報状態が更新されていません');
    assert(saved.radius === 150, '形状（半径）が保存されていません');
    assert(saved.warnings.indexOf('通報漏れ') === -1, '通報済みにしても通報漏れ警告が残っています');
    assert(saved.lastBff, 'BFFへの飛行記録同期が呼ばれていません');
    const bffText = JSON.stringify(saved.lastBff);
    assert(!/license_no|policy_no|contact/.test(bffText),
      'BFF同期bodyにPIIが含まれています');
    console.log('5) 計画情報の保存 / 通報状態の更新 / BFFへPII非送信 OK');

    // 6) モーダルを閉じる
    await page.evaluate(() => document.querySelector('#modal-dips [data-close="modal-dips"]').click());
    await page.waitForFunction(() => document.querySelector('#modal-dips').classList.contains('hidden'));

    // 6-2) 要確認の目的（訓練・練習）は正規ラベルでも要確認のまま強調表示する
    await page.evaluate(() => document.querySelector('[data-dips-flight-id="FLT-0003"]').click());
    await page.waitForFunction(() => {
      const modal = document.querySelector('#modal-dips');
      return modal && !modal.classList.contains('hidden') &&
        document.querySelector('#dips-target').textContent.indexOf('FLT-0003') !== -1;
    });
    await page.evaluate(() => document.querySelector('[data-dips-view="approval"]').click());
    await page.waitForFunction(() => !document.querySelector('#dips-approval').classList.contains('hidden'));
    const review = await page.evaluate(() => {
      const labels = Array.from(document.querySelectorAll('#dips-approval p.text-xs.font-semibold'));
      const label = labels.filter((el) => el.textContent.trim() === '飛行目的')[0];
      if (!label) return null;
      const valueEl = label.parentElement.querySelector('p.whitespace-pre-wrap');
      return {
        value: valueEl ? valueEl.textContent.trim() : '',
        cls: valueEl ? valueEl.className : ''
      };
    });
    assert(review, '申請用サマリーに飛行目的がありません');
    assert(review.value === '要確認', '訓練・練習が要確認になっていません: ' + review.value);
    assert(review.cls.indexOf('bg-amber-50') !== -1, '要確認の強調表示がありません');
    await page.evaluate(() => document.querySelector('#modal-dips [data-close="modal-dips"]').click());
    await page.waitForFunction(() => document.querySelector('#modal-dips').classList.contains('hidden'));
    console.log('6-2) 訓練・練習は要確認 / 公式表記の整合 OK');

    // 7) 設定タブの承認・保険マスタ（追加 → bootstrap 反映）
    await page.evaluate((approvalFrom, approvalTo) => {
      window.switchTab('settings');
      document.querySelector('#approval-application-type').value = 'individual';
      document.querySelector('#approval-number').value = 'APR-ADD-2';
      document.querySelector('#approval-valid-from').value = approvalFrom;
      document.querySelector('#approval-valid-to').value = approvalTo;
      const drone = document.querySelector('input[name="approval-drone"][value="DRN-0001"]');
      if (drone) drone.checked = true;
      document.querySelector('#approval-form').dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true })
      );
    }, isoOffset(-10), isoOffset(60));
    await waitFor(() => page.evaluate(() => {
      return (window.state.data.approvals || []).some((a) => a.approvalNumber === 'APR-ADD-2');
    }), { message: '承認マスタが追加されません', timeout: 15000 });

    await page.evaluate((insuranceValidTo) => {
      document.querySelector('#insurance-company').value = '追加保険';
      document.querySelector('#insurance-policy-no').value = 'POL-ADD-2';
      document.querySelector('#insurance-valid-to').value = insuranceValidTo;
      document.querySelector('#insurance-form').dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true })
      );
    }, isoOffset(180));
    await waitFor(() => page.evaluate(() => {
      return (window.state.data.insurances || []).some((ins) => ins.policyNo === 'POL-ADD-2');
    }), { message: '保険マスタが追加されません', timeout: 15000 });

    const master = await page.evaluate(() => ({
      approvalList: document.querySelector('#approval-list').textContent,
      insuranceList: document.querySelector('#insurance-list').textContent,
      approvalCount: (window.state.data.approvals || []).length,
      insuranceCount: (window.state.data.insurances || []).length
    }));
    assert(master.approvalList.indexOf('APR-ADD-2') !== -1, '承認一覧に追加分がありません');
    assert(master.insuranceList.indexOf('POL-ADD-2') !== -1, '保険一覧に追加分がありません');
    assert(master.approvalCount === 2 && master.insuranceCount === 2,
      'マスタ件数が想定外です: ' + JSON.stringify(master));
    console.log('7) 承認・保険マスタの追加 / bootstrap反映 OK');

    // 8) JSエラー・console error 0件
    assert(pageErrors.length === 0, 'ページ内でJSエラーが発生しました: ' + pageErrors.join(' / '));
    assert(consoleErrors.length === 0, 'console error が発生しました: ' + consoleErrors.join(' / '));
    console.log('8) モーダル開閉 / マスタ保存 / JSエラー・console error 0件 OK');
    console.log('E2E PASSED（screenshot: ' + SHOT_PATH + '）');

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


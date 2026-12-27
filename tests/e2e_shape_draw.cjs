/**
 * v1.12.0 形状・飛行範囲の地図作図 E2E（390x844）。
 *
 * 検証:
 *   1. 「計画情報を編集」を開くと地理院タイルの地図・出典表示・案内が出る
 *   2. 円: タップで中心 → 中心欄が6桁・円が実寸で描かれる・地図は動かない・取り消し
 *   3. 拡大縮小（±で円の画素半径が2倍）・ドラッグで移動（タップ扱いにしない）・離陸地点へ戻す
 *   4. 多角形: 3点タップ・頂点一覧・移動・↑↓・削除・取り消し
 *   5. 保存: 端末内の shape へ入る（6桁丸め・多角形では中心を持たない）
 *   6. 3点未満の多角形はサマリーで要確認（黄）になる / 経路2点は要確認にしない
 *   7. タイルを取得できなくてもタップで作図できる
 *   8. BFF 同期 body に shape を入れない / 横スクロールなし / JSエラー 0 件
 *
 * タイルはリクエスト横取りで固定の 1x1 PNG を返す（外部通信に依存しない）。
 *
 * 実行: node tests/e2e_shape_draw.cjs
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
const SHOT_PATH = '/tmp/shape_draw_390x844.png';
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN1cAAAAASUVORK5CYII=',
  'base64'
);
const FLIGHT_LAT = 35.681236;
const FLIGHT_LNG = 139.767125;

function launchOptions() {
  const options = { headless: 'new', args: ['--no-sandbox'] };
  if (fs.existsSync(SYSTEM_CHROME)) options.executablePath = SYSTEM_CHROME;
  return options;
}

function isoOffset(days) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo' });
  return fmt.format(new Date(Date.now() + days * 86400000));
}

/**
 * v1.13.0: 全画面の作図エディタを開き、地図の大きさが確定するまで待つ。
 * waitTiles=false はタイル取得失敗の検証用（地図の大きさだけを待つ）。
 */
async function openShapeEditor(page, waitTiles = true) {
  await page.evaluate(() => document.querySelector('#dips-shape-open').click());
  await page.waitForFunction(() => {
    const ed = document.querySelector('#modal-shape-editor');
    return ed && !ed.classList.contains('hidden');
  });
  await waitFor(() => page.evaluate((tiles) => {
    const el = document.querySelector('#dips-shape-map');
    if (!el || el.classList.contains('hidden') || el.clientWidth === 0) return false;
    if (!tiles) return true;
    const imgs = Array.from(el.querySelectorAll('#dips-shape-map-tiles img'));
    return imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0);
  }, waitTiles), { message: '作図地図とタイルが描画されません' });
}

/** 作図の検証に必要な最小データ（形状は未設定から始める） */
function buildShapeStore() {
  const base = buildStore();
  base.schemaVersion = 2;
  base.next = { drone: 2, pilot: 2, flight: 2, inspection: 1, approval: 2, insurance: 1 };
  base.drones[0].remoteIdConfigured = true;
  base.drones[0].registrationExpiry = isoOffset(120);
  base.drones[0].maxFlightMinutes = 46;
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
    coordinationText: '',
    additionalStandardsText: '',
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
    lat: FLIGHT_LAT,
    lng: FLIGHT_LNG,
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
    shape: { type: '', radiusM: 0, vertices: [], routeText: '', savedName: '' },
    maxFlightMinutes: 46,
    emergencyContact: '090-1111-2222',
    altitudeText: '地表から50m',
    speedText: '5m/s',
    createdAt: '2026-12-12 10:00:00',
    updatedAt: '2026-12-12 10:00:00'
  }];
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

    // 地理院タイルは固定の 1x1 PNG（offline に切り替えたら 404）を返す
    let tileMode = 'ok';
    let tileRequests = 0;
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      if (req.url().indexOf('cyberjapandata.gsi.go.jp') !== -1) {
        tileRequests += 1;
        if (tileMode === 'ok') {
          // 本物の地理院タイルと同じく CORS を許可する（アプリは crossOrigin=anonymous で読む）
          req.respond({
            status: 200,
            contentType: 'image/png',
            headers: { 'Access-Control-Allow-Origin': '*' },
            body: TINY_PNG
          });
        } else {
          req.respond({ status: 404, contentType: 'text/plain', body: 'no tiles' });
        }
        return;
      }
      req.continue();
    });

    await page.evaluateOnNewDocument(pageStubs, buildShapeStore());
    await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.state && window.state.ready === true);

    // 日誌タブ → DIPS 転記 → 計画情報を編集（畳んだ状態）を開く
    await page.evaluate(() => document.querySelector('[data-tab="log"]').click());
    await waitFor(() => page.evaluate(() => {
      const list = document.querySelector('#log-list');
      return list && list.querySelectorAll('article').length >= 1;
    }), { message: '日誌カードが描画されません' });
    await page.evaluate(() => document.querySelector('[data-dips-flight-id="FLT-0001"]').click());
    await page.waitForFunction(() => {
      const modal = document.querySelector('#modal-dips');
      return modal && !modal.classList.contains('hidden');
    });

    await page.evaluate(() => {
      // 地図上の (x, y) px をタップ（PointerEvent を直接投げる）
      window.__shapeTap = function (x, y) {
        const el = document.querySelector('#dips-shape-map');
        const r = el.getBoundingClientRect();
        const opts = {
          bubbles: true, cancelable: true, pointerId: 5, pointerType: 'touch', isPrimary: true,
          button: 0, clientX: r.left + x, clientY: r.top + y
        };
        el.dispatchEvent(new PointerEvent('pointerdown', opts));
        el.dispatchEvent(new PointerEvent('pointerup', opts));
      };
      window.__shapeSet = function (selector, value, eventName) {
        const el = document.querySelector(selector);
        el.value = value;
        el.dispatchEvent(new Event(eventName, { bubbles: true }));
      };
      window.__flight = function () {
        return (window.state.data.flights || []).filter((x) => x.flightId === 'FLT-0001')[0];
      };
    });

    await openShapeEditor(page);

    // 1) 地図の表示（出典・案内・初期状態）
    const initial = await page.evaluate(() => {
      const map = document.querySelector('#dips-shape-map');
      const note = document.querySelector('#dips-shape-map-note');
      return {
        width: map.clientWidth,
        height: map.clientHeight,
        hasAttribution: map.textContent.indexOf('国土地理院') !== -1,
        tileCount: map.querySelectorAll('#dips-shape-map-tiles img').length,
        noteHidden: note.classList.contains('hidden'),
        centerFieldHidden: document.querySelector('#dips-shape-center-field').classList.contains('hidden'),
        zoomLabel: document.querySelector('#dips-shape-zoom-level').textContent,
        hint: document.querySelector('#dips-shape-hint').textContent,
        undoDisabled: document.querySelector('#dips-shape-undo').disabled,
        center: { lat: window.state.dips.shapeMap.lat, lng: window.state.dips.shapeMap.lng }
      };
    });
    assert(initial.tileCount > 0, '地理院タイルが描かれていません');
    assert(initial.noteHidden, 'タイルが取れているのに注意書きが出ています');
    assert(initial.width > 200 && initial.height >= 200,
      '地図の大きさが不足しています: ' + initial.width + 'x' + initial.height);
    assert(initial.hasAttribution, '地図の出典（国土地理院）がありません');
    assert(initial.centerFieldHidden, '形状未設定で円の中心欄が出ています');
    assert(initial.zoomLabel === 'z16', '初期ズームが z16 ではありません: ' + initial.zoomLabel);
    assert(initial.hint.indexOf('形状') !== -1, '形状未選択の案内文が出ていません: ' + initial.hint);
    assert(initial.undoDisabled, '取り消しが最初から押せる状態です');
    assert(Math.abs(initial.center.lat - FLIGHT_LAT) < 1e-6 && Math.abs(initial.center.lng - FLIGHT_LNG) < 1e-6,
      '地図が離陸地点から始まっていません: ' + JSON.stringify(initial.center));
    assert(tileRequests > 0, '地理院タイルが1枚も要求されていません');
    console.log('1) 作図地図の表示（タイル・出典・案内・初期ズーム）OK');

    // 2) 円: タップで中心を決める（中心欄は6桁・円は実寸・地図は動かない）
    const circle = await page.evaluate(() => {
      window.__shapeSet('#dips-shape-type', 'circle', 'change');
      window.__shapeSet('#dips-shape-radius', '120', 'change');
      const before = { lat: window.state.dips.shapeMap.lat, lng: window.state.dips.shapeMap.lng };
      window.__shapeTap(150, 100);
      const circles = Array.from(document.querySelectorAll('#dips-shape-overlay circle'));
      const center = window.state.dips.shapeDraft.center;
      return {
        centerText: document.querySelector('#dips-shape-center').value,
        center: center,
        before: before,
        after: { lat: window.state.dips.shapeMap.lat, lng: window.state.dips.shapeMap.lng },
        circleCount: circles.length,
        radiusPx: circles.length ? Number(circles[0].getAttribute('r')) : -1,
        expectedPx: center ? window.dipsShapeRadiusPx(120, center.lat, window.state.dips.shapeMap.zoom) : -1,
        centerFieldShown: !document.querySelector('#dips-shape-center-field').classList.contains('hidden'),
        hint: document.querySelector('#dips-shape-hint').textContent,
        undoDisabled: document.querySelector('#dips-shape-undo').disabled
      };
    });
    assert(circle.centerFieldShown, '円で中心欄が出ていません');
    assert(/^\d+\.\d{6}, \d+\.\d{6}$/.test(circle.centerText),
      '中心が「緯度, 経度」の6桁になっていません: ' + circle.centerText);
    assert(circle.circleCount === 2, '円と中心の印が描かれていません: ' + circle.circleCount);
    assert(Math.abs(circle.radiusPx - circle.expectedPx) < 0.2,
      '円の画素半径が実寸と違います: ' + circle.radiusPx + ' / ' + circle.expectedPx);
    assert(circle.after.lat === circle.before.lat && circle.after.lng === circle.before.lng,
      '中心のタップで地図が動いています');
    assert(circle.undoDisabled === false, '取り消しが押せません');
    assert(circle.hint.indexOf('円の中心') !== -1, '円の案内文が違います: ' + circle.hint);
    console.log('2) 円: タップで中心／6桁／実寸の円／地図は動かない OK');

    // 2-2) 取り消しで中心が消え、もう一度タップで戻る
    const undoCircle = await page.evaluate(() => {
      document.querySelector('#dips-shape-undo').click();
      const afterUndo = {
        center: window.state.dips.shapeDraft.center,
        text: document.querySelector('#dips-shape-center').value,
        circles: document.querySelectorAll('#dips-shape-overlay circle').length
      };
      window.__shapeTap(150, 100);
      return {
        afterUndo: afterUndo,
        center: window.state.dips.shapeDraft.center
      };
    });
    assert(undoCircle.afterUndo.center === null && undoCircle.afterUndo.text === '',
      '取り消しで円の中心が戻りません');
    assert(undoCircle.afterUndo.circles === 0, '取り消しで円が残っています');
    assert(undoCircle.center && undoCircle.center.lat, '再タップで中心が入りません');
    console.log('2-2) 取り消し → 再タップ OK');

    // 3) 拡大縮小（±で円の画素半径が2倍）
    const zoom = await page.evaluate(() => {
      const before = Number(document.querySelector('#dips-shape-overlay circle').getAttribute('r'));
      document.querySelector('#dips-shape-zoom-in').click();
      const zoomed = {
        zoom: window.state.dips.shapeMap.zoom,
        label: document.querySelector('#dips-shape-zoom-level').textContent,
        radius: Number(document.querySelector('#dips-shape-overlay circle').getAttribute('r')),
        before: before
      };
      document.querySelector('#dips-shape-zoom-out').click();
      return {
        zoomed: zoomed,
        back: window.state.dips.shapeMap.zoom,
        backLabel: document.querySelector('#dips-shape-zoom-level').textContent,
        backRadius: Number(document.querySelector('#dips-shape-overlay circle').getAttribute('r'))
      };
    });
    assert(zoom.zoomed.zoom === 17 && zoom.zoomed.label === 'z17', '拡大で z17 になりません');
    assert(Math.abs(zoom.zoomed.radius - zoom.zoomed.before * 2) < 0.5,
      '拡大で円が2倍になりません: ' + zoom.zoomed.radius + ' / ' + zoom.zoomed.before);
    assert(zoom.back === 16 && zoom.backLabel === 'z16', '縮小で z16 に戻りません');
    assert(Math.abs(zoom.backRadius - zoom.zoomed.before) < 0.2, '縮小で円の大きさが戻りません');
    console.log('3) 拡大縮小（±で実寸が2倍）OK');

    // 3-2) ドラッグで地図を移動（8px を超えたらタップ扱いにしない）
    const drag = await page.evaluate(() => {
      const el = document.querySelector('#dips-shape-map');
      const r = el.getBoundingClientRect();
      const before = { lat: window.state.dips.shapeMap.lat, lng: window.state.dips.shapeMap.lng };
      const centerBefore = window.state.dips.shapeDraft.center;
      const opts = (x, y) => ({
        bubbles: true, cancelable: true, pointerId: 9, pointerType: 'mouse', isPrimary: true,
        button: 0, clientX: r.left + x, clientY: r.top + y
      });
      el.dispatchEvent(new PointerEvent('pointerdown', opts(80, 80)));
      el.dispatchEvent(new PointerEvent('pointermove', opts(110, 80)));
      el.dispatchEvent(new PointerEvent('pointermove', opts(150, 80)));
      el.dispatchEvent(new PointerEvent('pointerup', opts(150, 80)));
      return {
        before: before,
        after: { lat: window.state.dips.shapeMap.lat, lng: window.state.dips.shapeMap.lng },
        centerBefore: centerBefore,
        centerAfter: window.state.dips.shapeDraft.center
      };
    });
    assert(drag.after.lng < drag.before.lng, '右へドラッグで地図が西へ移動していません');
    assert(drag.centerAfter.lat === drag.centerBefore.lat && drag.centerAfter.lng === drag.centerBefore.lng,
      'ドラッグがタップ扱いになり中心が動いています');
    console.log('3-2) ドラッグで地図移動（タップにしない）OK');

    // 3-3) 「離陸地点」で地図を戻す
    const recentered = await page.evaluate(() => {
      document.querySelector('#dips-shape-recenter').click();
      return {
        lat: window.state.dips.shapeMap.lat,
        lng: window.state.dips.shapeMap.lng
      };
    });
    assert(Math.abs(recentered.lat - FLIGHT_LAT) < 1e-6 && Math.abs(recentered.lng - FLIGHT_LNG) < 1e-6,
      '「離陸地点」で地図が戻りません: ' + JSON.stringify(recentered));
    console.log('3-3) 離陸地点へ戻す OK');

    // 4) 多角形: 3点タップ → 頂点一覧 → 地図の重ね書き
    const polygon = await page.evaluate(() => {
      window.__shapeSet('#dips-shape-type', 'polygon', 'change');
      window.__shapeTap(70, 60);
      window.__shapeTap(240, 70);
      window.__shapeTap(150, 190);
      return {
        count: window.state.dips.shapeDraft.vertices.length,
        countText: document.querySelector('#dips-shape-vertex-count').textContent,
        textarea: document.querySelector('#dips-shape-vertices').value,
        polygons: document.querySelectorAll('#dips-shape-overlay polygon').length,
        vertexDots: document.querySelectorAll('#dips-shape-overlay circle').length,
        listRows: document.querySelectorAll('#dips-shape-vertex-list li').length,
        centerFieldHidden: document.querySelector('#dips-shape-center-field').classList.contains('hidden'),
        hint: document.querySelector('#dips-shape-hint').textContent
      };
    });
    assert(polygon.count === 3, '多角形の頂点が3点になりません: ' + polygon.count);
    assert(polygon.countText === '3/40', '頂点カウンタが 3/40 ではありません: ' + polygon.countText);
    assert(polygon.textarea.split('\n').length === 3, '頂点テキストが3行ではありません');
    assert(polygon.polygons === 1, '多角形が地図に描かれていません');
    assert(polygon.vertexDots === 3, '頂点の丸が3つではありません: ' + polygon.vertexDots);
    assert(polygon.listRows === 3, '頂点一覧が3行ではありません: ' + polygon.listRows);
    assert(polygon.centerFieldHidden, '多角形で円の中心欄が残っています');
    assert(polygon.hint.indexOf('3点以上') !== -1, '多角形の案内文が違います: ' + polygon.hint);
    console.log('4) 多角形: 3点タップ／頂点一覧／地図の重ね書き OK');

    // 4-1) 390x844 で横スクロールが出ない（全画面エディタ・頂点一覧・操作バー）
    await page.evaluate(() => { document.querySelector('#dips-shape-vertices-details').open = true; });
    const layout = await page.evaluate(() => {
      const editor = document.querySelector('#modal-shape-editor');
      const sheet = document.querySelector('#shape-editor-sheet');
      const actions = document.querySelector('#dips-shape-actions');
      const map = document.querySelector('#dips-shape-map');
      const vertexList = document.querySelector('#dips-shape-vertex-list');
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        docScrollWidth: document.documentElement.scrollWidth,
        editorScrollWidth: editor.scrollWidth,
        editorHeight: editor.clientHeight,
        sheetScrollWidth: sheet ? sheet.scrollWidth : 0,
        mapOverflowHidden: map.className.indexOf('overflow-hidden') !== -1,
        actionsScrollWidth: actions ? actions.scrollWidth : 0,
        actionsClientWidth: actions ? actions.clientWidth : 0,
        actionsHeight: actions ? actions.clientHeight : 0,
        vertexListScrollWidth: vertexList.scrollWidth,
        vertexListClientWidth: vertexList.clientWidth
      };
    });
    assert(layout.docScrollWidth <= layout.innerWidth,
      'ページで横スクロールが発生しています: ' + layout.docScrollWidth + ' > ' + layout.innerWidth);
    assert(layout.editorScrollWidth <= layout.innerWidth, 'エディタで横スクロールが発生しています');
    assert(layout.sheetScrollWidth <= layout.innerWidth, 'エディタのシートで横スクロールが発生しています');
    assert(layout.editorHeight >= layout.innerHeight - 2,
      'エディタが画面いっぱいになっていません: ' + layout.editorHeight + ' / ' + layout.innerHeight);
    assert(layout.mapOverflowHidden, '地図の外へタイルがはみ出します（overflow-hidden がありません）');
    assert(layout.actionsScrollWidth <= layout.actionsClientWidth + 1,
      '操作バーがはみ出しています: ' + layout.actionsScrollWidth + ' > ' + layout.actionsClientWidth);
    assert(layout.actionsHeight <= 90, '操作バーのボタンが折り返しています: 高さ ' + layout.actionsHeight);
    assert(layout.vertexListScrollWidth <= layout.vertexListClientWidth + 1,
      '頂点一覧で横スクロールが発生しています: ' + layout.vertexListScrollWidth + ' > ' + layout.vertexListClientWidth);
    console.log('4-1) 390x844 横スクロールなし（全画面エディタ・地図・頂点一覧）OK');

    // 4-2) 頂点の移動・並べ替え・削除・取り消し
    const vertexOps = await page.evaluate(() => {
      const before = window.state.dips.shapeDraft.vertices.map((p) => ({ lat: p.lat, lng: p.lng }));
      // 移動モード → 地図をタップで2番の点を動かす
      document.querySelector('[data-shape-vertex="move"][data-index="1"]').click();
      const selected = window.state.dips.shapeSelected;
      const moveLabel = document.querySelector('[data-shape-vertex="move"][data-index="1"]').textContent;
      window.__shapeTap(300, 210);
      const moved = window.state.dips.shapeDraft.vertices.map((p) => ({ lat: p.lat, lng: p.lng }));
      const selectedAfter = window.state.dips.shapeSelected;
      // 取り消しで元へ
      document.querySelector('#dips-shape-undo').click();
      const afterUndo = window.state.dips.shapeDraft.vertices.map((p) => ({ lat: p.lat, lng: p.lng }));
      // ↓ で 1番と2番を入れ替え → 取り消しで戻る
      document.querySelector('[data-shape-vertex="down"][data-index="0"]').click();
      const swapped = window.state.dips.shapeDraft.vertices.map((p) => ({ lat: p.lat, lng: p.lng }));
      document.querySelector('#dips-shape-undo').click();
      const restored = window.state.dips.shapeDraft.vertices.map((p) => ({ lat: p.lat, lng: p.lng }));
      // 3番を削除（2点になる）
      document.querySelector('[data-shape-vertex="remove"][data-index="2"]').click();
      return {
        before: before,
        selected: selected,
        moveLabel: moveLabel,
        moved: moved,
        selectedAfter: selectedAfter,
        afterUndo: afterUndo,
        swapped: swapped,
        restored: restored,
        afterRemove: window.state.dips.shapeDraft.vertices.length,
        countText: document.querySelector('#dips-shape-vertex-count').textContent,
        undoDisabled: document.querySelector('#dips-shape-undo').disabled
      };
    });
    assert(vertexOps.selected === 1, '移動ボタンで対象の頂点が選ばれません');
    assert(vertexOps.moveLabel.indexOf('地図をタップ') !== -1, '移動モードの案内がボタンに出ていません');
    assert(vertexOps.moved[1].lat !== vertexOps.before[1].lat ||
      vertexOps.moved[1].lng !== vertexOps.before[1].lng, '地図タップで頂点が動きません');
    assert(vertexOps.moved[0].lat === vertexOps.before[0].lat &&
      vertexOps.moved[2].lat === vertexOps.before[2].lat, '他の頂点まで動いています');
    assert(vertexOps.selectedAfter === -1, '移動後に選択が解除されていません');
    assert(JSON.stringify(vertexOps.afterUndo) === JSON.stringify(vertexOps.before),
      '取り消しで頂点の移動が戻りません');
    assert(vertexOps.swapped[0].lat === vertexOps.before[1].lat &&
      vertexOps.swapped[1].lat === vertexOps.before[0].lat, '↓で頂点の順序が入れ替わりません');
    assert(JSON.stringify(vertexOps.restored) === JSON.stringify(vertexOps.before),
      '取り消しで順序が戻りません');
    assert(vertexOps.afterRemove === 2 && vertexOps.countText === '2/40',
      '削除で頂点が2点になりません: ' + vertexOps.afterRemove + ' / ' + vertexOps.countText);
    console.log('4-2) 頂点の移動／↓／削除／取り消し OK');

    // 5) 多角形（2点）を保存 → 端末内の shape に入り、サマリーでは要確認になる
    await page.evaluate(() => document.querySelector('#dips-plan-save').click());
    await waitFor(() => page.evaluate(() => {
      const f = window.__flight();
      return f && f.shape && f.shape.type === 'polygon' && f.shape.vertices.length === 2;
    }), { message: '多角形が保存されません', timeout: 15000 });

    const savedPolygon = await page.evaluate(() => {
      const f = window.__flight();
      const notif = document.querySelector('#dips-notification');
      const labels = Array.from(notif.querySelectorAll('p.text-xs.font-semibold'));
      const labelEl = labels.filter((el) => el.textContent.indexOf('頂点') !== -1)[0];
      const valueEl = labelEl ? labelEl.parentElement.querySelector('p.whitespace-pre-wrap') : null;
      return {
        center: f.shape.center,
        vertices: f.shape.vertices,
        label: labelEl ? labelEl.textContent : '',
        valueClass: valueEl ? valueEl.className : '',
        valueText: valueEl ? valueEl.textContent : '',
        text: notif.textContent
      };
    });
    assert(savedPolygon.center === null, '多角形に円の中心が残っています');
    assert(savedPolygon.vertices.length === 2, '頂点2点が保存されていません');
    assert(savedPolygon.label.indexOf('3点以上必要') !== -1,
      '3点未満の要確認表示がありません: ' + savedPolygon.label);
    assert(savedPolygon.valueClass.indexOf('bg-amber-50') !== -1, '要確認が黄で強調されていません');
    assert(savedPolygon.valueText.split('\n').length === 2, '頂点の転記用の値が2行ではありません');
    assert(savedPolygon.text.indexOf('多角形') !== -1, '形状（多角形）がサマリーに出ていません');
    console.log('5) 多角形の保存（中心なし・頂点2点）／3点未満は要確認 OK');

    // v1.13.0: 保存するとエディタは閉じる。続けて作図するので開き直す
    await page.evaluate(() => {
      const editor = document.querySelector('#modal-shape-editor');
      if (!editor.classList.contains('hidden')) {
        throw new Error('保存後も作図エディタが開いたままです');
      }
    });
    await openShapeEditor(page);

    // 6) 円を保存 → 中心が6桁で残り、半径と中心がサマリーの項目になる
    //    （多角形の頂点は削除してから円へ切り替える）
    await page.evaluate(() => {
      for (let i = 0; i < 2; i += 1) {
        const btn = document.querySelector('[data-shape-vertex="remove"][data-index="0"]');
        if (btn) btn.click();
      }
      window.__shapeSet('#dips-shape-type', 'circle', 'change');
      window.__shapeSet('#dips-shape-radius', '120', 'change');
      window.__shapeTap(180, 120);
      // エディタの「保存」（DIPS の「計画情報を保存」を押すのと同じ）
      document.querySelector('#dips-shape-save').click();
    });
    await waitFor(() => page.evaluate(() => {
      const f = window.__flight();
      return f && f.shape.type === 'circle' && f.shape.radiusM === 120 && !!f.shape.center;
    }), { message: '円（中心・半径）が保存されません', timeout: 15000 });

    const savedCircle = await page.evaluate(() => {
      const f = window.__flight();
      const s = f.shape;
      const notif = document.querySelector('#dips-notification');
      return {
        center: s.center,
        radiusM: s.radiusM,
        vertices: s.vertices.length,
        dec6: Number(s.center.lat.toFixed(6)) === s.center.lat &&
          Number(s.center.lng.toFixed(6)) === s.center.lng,
        summaryText: notif.textContent,
        stored: String(window.localStorage.getItem('drone-log:mock:v1') || ''),
        bff: JSON.stringify(window.__bffCalls || [])
      };
    });
    assert(savedCircle.radiusM === 120, '半径 120 が保存されていません');
    assert(savedCircle.vertices === 0, '円に頂点が残っています');
    assert(savedCircle.dec6, '中心が6桁に丸まっていません: ' + JSON.stringify(savedCircle.center));
    assert(savedCircle.center.lat > 35.6 && savedCircle.center.lat < 35.8,
      '中心が地図の辺りになっていません: ' + JSON.stringify(savedCircle.center));
    assert(savedCircle.summaryText.indexOf('中心（緯度, 経度）') !== -1,
      'サマリーに中心の項目がありません');
    assert(savedCircle.summaryText.indexOf('半径') !== -1, 'サマリーに半径の項目がありません');
    assert(savedCircle.stored.indexOf('"center"') !== -1, '端末内に中心が保存されていません');
    assert(savedCircle.bff.indexOf('"shape"') === -1, 'BFF 同期 body に shape が入っています');
    console.log('6) 円の保存（6桁・中心の項目）／BFFへ shape を送らない OK');

    await openShapeEditor(page);

    // 7) 経路: 2点 + 経路メモ → 保存（2点は要確認にしない）
    await page.evaluate(() => {
      window.__shapeSet('#dips-shape-type', 'route', 'change');
      window.__shapeTap(100, 100);
      window.__shapeTap(240, 150);
      window.__shapeSet('#dips-route-text', '河川敷沿い', 'input');
    });
    const routeDraft = await page.evaluate(() => ({
      count: window.state.dips.shapeDraft.vertices.length,
      countText: document.querySelector('#dips-shape-vertex-count').textContent,
      polyline: document.querySelectorAll('#dips-shape-overlay polyline').length,
      polygon: document.querySelectorAll('#dips-shape-overlay polygon').length,
      textarea: document.querySelector('#dips-shape-vertices').value,
      hint: document.querySelector('#dips-shape-hint').textContent
    }));
    assert(routeDraft.count === 2, '経路の点が2点になりません: ' + routeDraft.count);
    assert(routeDraft.polyline === 1 && routeDraft.polygon === 0,
      '経路が線で描かれていません（polyline=' + routeDraft.polyline + ' polygon=' + routeDraft.polygon + '）');
    assert(routeDraft.textarea.split('\n').length === 2, '経路の頂点テキストが2行ではありません');
    assert(routeDraft.hint.indexOf('2点以上') !== -1, '経路の案内文が違います: ' + routeDraft.hint);

    await page.evaluate(() => document.querySelector('#dips-shape-save').click());
    await waitFor(() => page.evaluate(() => {
      const f = window.__flight();
      return f && f.shape.type === 'route' && f.shape.vertices.length === 2 &&
        f.shape.routeText === '河川敷沿い';
    }), { message: '経路が保存されません', timeout: 15000 });

    const savedRoute = await page.evaluate(() => {
      const f = window.__flight();
      const notif = document.querySelector('#dips-notification');
      const labels = Array.from(notif.querySelectorAll('p.text-xs.font-semibold'));
      return {
        center: f.shape.center,
        routeText: f.shape.routeText,
        vertices: f.shape.vertices.length,
        vertexLabel: labels.filter((el) => el.textContent.indexOf('頂点') !== -1)[0]
          ? labels.filter((el) => el.textContent.indexOf('頂点') !== -1)[0].textContent : '',
        hasMemo: notif.textContent.indexOf('経路メモ') !== -1 && notif.textContent.indexOf('河川敷沿い') !== -1
      };
    });
    assert(savedRoute.vertices === 2 && savedRoute.routeText === '河川敷沿い', '経路が保存されていません');
    assert(savedRoute.center === null, '経路に円の中心が残っています');
    assert(savedRoute.vertexLabel.indexOf('要確認') === -1 && savedRoute.vertexLabel.indexOf('3点以上') === -1,
      '経路2点が要確認扱いになっています: ' + savedRoute.vertexLabel);
    assert(savedRoute.hasMemo, '経路メモがサマリーに出ていません');
    console.log('7) 経路: 2点で線／経路メモ／2点は要確認にしない OK');

    // 8) タイルが取得できなくても、案内が出てタップで作図できる
    assert(consoleErrors.length === 0,
      '作図中に console error が発生しました: ' + consoleErrors.join(' / '));
    assert(pageErrors.length === 0, '作図中にJSエラーが発生しました: ' + pageErrors.join(' / '));
    await openShapeEditor(page);
    await page.screenshot({ path: SHOT_PATH });
    tileMode = 'fail';
    const offline = await page.evaluate(() => {
      document.querySelector('#dips-shape-zoom-in').click();
      return new Promise((resolve) => {
        const started = Date.now();
        (function poll() {
          const note = document.querySelector('#dips-shape-map-note');
          const shown = note && !note.classList.contains('hidden') && note.textContent.length > 0;
          if (shown && note.textContent.indexOf('取得できませんでした') !== -1) {
            window.__shapeTap(120, 160);
            resolve({
              note: note.textContent,
              count: window.state.dips.shapeDraft.vertices.length,
              wait: Date.now() - started
            });
            return;
          }
          if (Date.now() - started > 9000) {
            resolve({ note: shown ? note.textContent : '(案内なし)', count: -1, wait: 9000 });
            return;
          }
          setTimeout(poll, 100);
        })();
      });
    });
    assert(offline.note.indexOf('取得できませんでした') !== -1,
      'タイル取得失敗の案内が出ません: ' + offline.note);
    assert(offline.count === 3, 'タイルが取れなくてもタップで頂点を追加できません: ' + offline.count);
    console.log('8) タイル取得不可でも案内＋タップ作図 OK');

    // 9) エディタとモーダルを閉じ、日誌カードの詳細に作図結果の1行が出る
    await page.evaluate(() => document.querySelector('#modal-shape-editor [data-close="modal-shape-editor"]').click());
    await page.waitForFunction(() => document.querySelector('#modal-shape-editor').classList.contains('hidden'));
    await page.evaluate(() => document.querySelector('#modal-dips [data-close="modal-dips"]').click());
    await page.waitForFunction(() => document.querySelector('#modal-dips').classList.contains('hidden'));
    await page.evaluate(() => document.querySelector('[data-tab="log"]').click());
    await waitFor(() => page.evaluate(() => {
      const card = Array.from(document.querySelectorAll('#log-list article'))
        .filter((c) => c.textContent.indexOf('FLT-0001') !== -1)[0];
      return card && card.textContent.indexOf('飛行範囲:') !== -1;
    }), { message: '日誌カードに飛行範囲の1行が出ません' });

    const cardLine = await page.evaluate(() => {
      const card = Array.from(document.querySelectorAll('#log-list article'))
        .filter((c) => c.textContent.indexOf('FLT-0001') !== -1)[0];
      const lines = Array.from(card.querySelectorAll('p')).map((p) => p.textContent);
      return lines.filter((t) => t.indexOf('飛行範囲:') === 0)[0] || '';
    });
    assert(cardLine.indexOf('経路（線）（頂点 2点）') !== -1,
      'カードの飛行範囲の表記が違います: ' + cardLine);
    console.log('9) 日誌カードの詳細に飛行範囲の1行 OK');

    assert(pageErrors.length === 0, 'ページ内でJSエラーが発生しました: ' + pageErrors.join(' / '));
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

module.exports = { buildShapeStore };






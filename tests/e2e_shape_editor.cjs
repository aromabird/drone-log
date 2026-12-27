/**
 * v1.13.0 形状・飛行範囲の全画面エディタ E2E（390x844）。
 *
 * 検証:
 *   1. DIPS 転記の「形状・飛行範囲」カード（要約＋「地図で作図」）から開く
 *   2. 全画面（100dvh）・地図の種類は標準地図（std）が既定・出典と中心の十字
 *   3. 離陸地点のピン（地図の中心）・中心の案内・現在地の点（GPS を寄せると青い点）
 *   4. 地図／写真の切り替えでタイルの URL が変わる
 *   5. 形状は3分割のセグメント（隠し select と同期）・半径はスライダーと数値が連動
 *   6. Esc は作図エディタだけを閉じる（DIPS 転記は残る）／本文スクロールは止めたまま
 *   7. 保存（エディタの「保存」）でエディタが閉じ、カードの要約が更新される
 *   8. 横向き（844x390）にしても地図が引き直され横スクロールが出ない
 *   9. JSエラー 0 件、標準地図／写真のスクリーンショット
 *
 * タイルはリクエスト横取りで固定の SVG を返す（外部通信に依存しない）。
 *
 * 実行: node tests/e2e_shape_editor.cjs
 */
const fs = require('fs');
const { spawn } = require('child_process');
const {
  ROOT,
  loadPuppeteer,
  pageStubs,
  getFreePort,
  waitForServer,
  waitFor,
  assert
} = require('./e2e_phases.cjs');
const { buildShapeStore } = require('./e2e_shape_draw.cjs');

const SYSTEM_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SHOT_STD = '/tmp/shape_editor_std_390x844.png';
const SHOT_PHOTO = '/tmp/shape_editor_photo_390x844.png';
const FLIGHT_LAT = 35.681236;
const FLIGHT_LNG = 139.767125;
// 現在地の検証用（離陸地点から北へ約67m・東へ約65m。地図の中に収まる範囲）
const GPS_LAT = 35.681836;
const GPS_LNG = 139.767925;

/** タイルの代わりに返す SVG（標準地図=青系 / 写真=緑系） */
function tileSvg(url) {
  const photo = url.indexOf('seamlessphoto') !== -1;
  const fill = photo ? '#dcebdd' : '#eaf1f8';
  const text = photo ? 'photo' : 'std';
  return '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">' +
    '<rect width="256" height="256" fill="' + fill + '"/>' +
    '<path d="M0 0h256v256H0z" fill="none" stroke="#cbd5e1" stroke-width="3"/>' +
    '<text x="14" y="34" font-size="24" fill="#94a3b8">' + text + '</text></svg>';
}

function launchOptions() {
  const options = { headless: 'new', args: ['--no-sandbox'] };
  if (fs.existsSync(SYSTEM_CHROME)) options.executablePath = SYSTEM_CHROME;
  return options;
}

/** エディタが開き、地図とタイルが描き終わるまで待つ */
async function openShapeEditor(page) {
  await page.evaluate(() => document.querySelector('#dips-shape-open').click());
  await page.waitForFunction(() => {
    const editor = document.querySelector('#modal-shape-editor');
    return editor && !editor.classList.contains('hidden');
  });
  await waitFor(() => page.evaluate(() => {
    const el = document.querySelector('#dips-shape-map');
    if (!el || el.classList.contains('hidden') || el.clientWidth === 0) return false;
    const imgs = Array.from(el.querySelectorAll('#dips-shape-map-tiles img'));
    return imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0);
  }), { message: '作図地図とタイルが描画されません' });
}

/** タイルの読み込みが落ち着くまで待つ */
async function waitShapeTiles(page) {
  await waitFor(() => page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll('#dips-shape-map-tiles img'));
    return imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0);
  }), { message: '作図地図のタイルが描画されません' });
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

    const tileUrls = [];
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const url = req.url();
      if (url.indexOf('cyberjapandata.gsi.go.jp') !== -1) {
        tileUrls.push(url);
        req.respond({
          status: 200,
          contentType: 'image/svg+xml',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: tileSvg(url)
        });
        return;
      }
      req.continue();
    });

    await page.evaluateOnNewDocument(pageStubs, buildShapeStore());
    await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.state && window.state.ready === true);

    // 日誌タブ → DIPS 転記（形状カードに入口がある）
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
    await page.evaluate(() => { document.querySelector('#dips-plan-editor').open = true; });

    // 1) 形状カード（要約と入口）
    const card = await page.evaluate(() => {
      const summary = document.querySelector('#dips-shape-summary');
      const btn = document.querySelector('#dips-shape-open');
      return {
        summary: summary ? summary.textContent : '',
        btn: btn ? btn.textContent : '',
        inForm: !!(btn && btn.closest('#dips-plan-form')),
        summaryVisible: !!(summary && summary.clientWidth > 0)
      };
    });
    assert(card.summary === '未設定（地図で作図できます）', '形状カードの要約が違います: ' + card.summary);
    assert(card.btn === '地図で作図', '形状カードのボタン文言が違います: ' + card.btn);
    assert(card.summaryVisible, '形状カードの要約が表示されていません');
    console.log('1) 形状カード（未設定の要約＋「地図で作図」）OK');

    // 2) 全画面（100dvh）・地図の種類は標準地図が既定・離陸地点のピンと中心の案内
    await openShapeEditor(page);
    const opened = await page.evaluate(() => {
      const editor = document.querySelector('#modal-shape-editor');
      const map = document.querySelector('#dips-shape-map');
      const std = document.querySelector('[data-dips-shape-layer="std"]');
      const photoBtn = document.querySelector('[data-dips-shape-layer="photo"]');
      const pin = document.querySelector('#dips-shape-takeoff-pin');
      const dot = document.querySelector('#dips-shape-gps-dot');
      const note = document.querySelector('#dips-shape-origin-note');
      return {
        editorHeight: editor.clientHeight,
        editorWidth: editor.clientWidth,
        innerHeight: window.innerHeight,
        innerWidth: window.innerWidth,
        mapWidth: map.clientWidth,
        mapHeight: map.clientHeight,
        stdPressed: std.getAttribute('aria-pressed'),
        photoPressed: photoBtn.getAttribute('aria-pressed'),
        layer: window.state.dips.shapeMap.layer,
        pinHidden: pin.classList.contains('hidden'),
        pinLeft: parseFloat(pin.style.left || '0'),
        pinTop: parseFloat(pin.style.top || '0'),
        dotHidden: dot.classList.contains('hidden'),
        noteHidden: note.classList.contains('hidden'),
        noteText: note.textContent,
        bodyOverflow: document.body.style.overflow,
        hasCrosshair: !!document.querySelector('#dips-shape-map svg path[d^="M15 0v8"]'),
        attribution: map.textContent.indexOf('国土地理院') !== -1,
        zoomLabel: document.querySelector('#dips-shape-zoom-level').textContent
      };
    });
    assert(opened.editorHeight >= opened.innerHeight - 2 && opened.editorWidth <= opened.innerWidth + 1,
      '作図エディタが全画面になっていません: ' + opened.editorWidth + 'x' + opened.editorHeight);
    assert(opened.mapWidth === opened.innerWidth && opened.mapHeight >= 200,
      '地図が画面幅いっぱいに出ていません: ' + opened.mapWidth + 'x' + opened.mapHeight);
    assert(opened.layer === 'std' && opened.stdPressed === 'true' && opened.photoPressed === 'false',
      '地図の種類の既定が標準地図ではありません: ' + opened.layer + ' / ' + opened.stdPressed);
    assert(tileUrls.some((u) => u.indexOf('/xyz/std/') !== -1), '標準地図（std）のタイルを要求していません');
    assert(opened.hasCrosshair, '地図の中心の十字がありません');
    assert(opened.attribution, '地図の出典（国土地理院）がありません');
    assert(opened.zoomLabel === 'z16', 'ズーム表示が z16 ではありません: ' + opened.zoomLabel);
    assert(!opened.pinHidden, '離陸地点のピンが出ていません');
    assert(Math.abs(opened.pinLeft - opened.mapWidth / 2) < 1.5 && Math.abs(opened.pinTop - opened.mapHeight / 2) < 1.5,
      '離陸地点のピンが地図の中心にありません: ' + opened.pinLeft + ',' + opened.pinTop);
    assert(opened.dotHidden, '現在地を取っていないのに現在地の点が出ています');
    assert(!opened.noteHidden && opened.noteText === '離陸地点を中心に表示しています',
      '中心の案内が違います: ' + opened.noteText);
    assert(opened.bodyOverflow === 'hidden', 'エディタを開いても本文のスクロールが止まっていません');
    console.log('2) 全画面・標準地図が既定・ピンが中心・中心の案内 OK');

    // 3) 「現在地」で青い点が出る（取得した座標へ地図が寄る）
    await page.evaluate((lat, lng) => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: { getCurrentPosition(success) { success({ coords: { latitude: lat, longitude: lng } }); } }
      });
      document.querySelector('#dips-shape-gps').click();
    }, GPS_LAT, GPS_LNG);
    await waitFor(() => page.evaluate(() => {
      const dot = document.querySelector('#dips-shape-gps-dot');
      return dot && !dot.classList.contains('hidden');
    }), { message: '現在地の点が表示されません' });
    const gps = await page.evaluate(() => {
      const map = document.querySelector('#dips-shape-map');
      const dot = document.querySelector('#dips-shape-gps-dot');
      const pin = document.querySelector('#dips-shape-takeoff-pin');
      const note = document.querySelector('#dips-shape-origin-note');
      return {
        stored: window.state.dips.shapeMap.gps,
        center: { lat: window.state.dips.shapeMap.lat, lng: window.state.dips.shapeMap.lng },
        dotLeft: parseFloat(dot.style.left || '0'),
        dotTop: parseFloat(dot.style.top || '0'),
        pinHidden: pin.classList.contains('hidden'),
        pinLeft: parseFloat(pin.style.left || '0'),
        pinTop: parseFloat(pin.style.top || '0'),
        mapWidth: map.clientWidth,
        mapHeight: map.clientHeight,
        noteHidden: note.classList.contains('hidden')
      };
    });
    assert(gps.stored && Math.abs(gps.stored.lat - GPS_LAT) < 1e-6 && Math.abs(gps.stored.lng - GPS_LNG) < 1e-6,
      '現在地の座標が覚えられていません: ' + JSON.stringify(gps.stored));
    assert(Math.abs(gps.center.lat - GPS_LAT) < 1e-6 && Math.abs(gps.center.lng - GPS_LNG) < 1e-6,
      '地図が現在地へ寄っていません: ' + JSON.stringify(gps.center));
    // 地図の中心が現在地になるので、青い点は中心。離陸地点のピンは南西（左下）へずれる
    assert(Math.abs(gps.dotLeft - gps.mapWidth / 2) < 1.5 && Math.abs(gps.dotTop - gps.mapHeight / 2) < 1.5,
      '現在地の点が地図の中心に出ていません: ' + gps.dotLeft + ',' + gps.dotTop);
    assert(!gps.pinHidden && gps.pinLeft < gps.mapWidth / 2 && gps.pinTop > gps.mapHeight / 2,
      '離陸地点のピンが南西（左下）へ動いていません: ' + gps.pinLeft + ',' + gps.pinTop);
    assert(gps.noteHidden, '現在地へ寄せたのに「離陸地点を中心」の案内が残っています');
    console.log('3) 現在地の点（青）と案内の切り替え OK');

    // 4) 地図／写真の切り替え
    await page.evaluate(() => document.querySelector('[data-dips-shape-layer="photo"]').click());
    await waitShapeTiles(page);
    const photo = await page.evaluate(() => ({
      layer: window.state.dips.shapeMap.layer,
      stdPressed: document.querySelector('[data-dips-shape-layer="std"]').getAttribute('aria-pressed'),
      photoPressed: document.querySelector('[data-dips-shape-layer="photo"]').getAttribute('aria-pressed')
    }));
    assert(photo.layer === 'photo' && photo.photoPressed === 'true' && photo.stdPressed === 'false',
      '写真へ切り替わりません: ' + JSON.stringify(photo));
    assert(tileUrls.some((u) => u.indexOf('seamlessphoto') !== -1), '写真（seamlessphoto）のタイルを要求していません');
    await page.screenshot({ path: SHOT_PHOTO });
    await page.evaluate(() => document.querySelector('[data-dips-shape-layer="std"]').click());
    await waitShapeTiles(page);
    const backToStd = await page.evaluate(() => ({
      layer: window.state.dips.shapeMap.layer,
      stdPressed: document.querySelector('[data-dips-shape-layer="std"]').getAttribute('aria-pressed')
    }));
    assert(backToStd.layer === 'std' && backToStd.stdPressed === 'true',
      '標準地図へ戻りません: ' + JSON.stringify(backToStd));
    console.log('4) 地図／写真の切り替え（タイルの URL が変わる）OK');

    // 5) 形状は3分割のセグメント／半径はスライダーと数値が連動
    await page.evaluate(() => document.querySelector('[data-dips-shape-seg="circle"]').click());
    const segment = await page.evaluate(() => ({
      type: document.querySelector('#dips-shape-type').value,
      draftType: window.state.dips.shapeDraft.type,
      circlePressed: document.querySelector('[data-dips-shape-seg="circle"]').getAttribute('aria-pressed'),
      polygonPressed: document.querySelector('[data-dips-shape-seg="polygon"]').getAttribute('aria-pressed'),
      centerShown: !document.querySelector('#dips-shape-center-field').classList.contains('hidden'),
      hint: document.querySelector('#dips-shape-hint').textContent
    }));
    assert(segment.type === 'circle' && segment.draftType === 'circle',
      '形状セグメントで円になりません: ' + JSON.stringify(segment));
    assert(segment.circlePressed === 'true' && segment.polygonPressed === 'false',
      '形状セグメントの押下状態が違います');
    assert(segment.centerShown && segment.hint.indexOf('円の中心') !== -1,
      '円の案内・中心欄が出ていません: ' + segment.hint);

    const slider = await page.evaluate(() => {
      const sliderEl = document.querySelector('#dips-shape-radius-slider');
      sliderEl.value = '500';
      sliderEl.dispatchEvent(new Event('input', { bubbles: true }));
      const fromSlider = {
        radius: window.state.dips.shapeDraft.radiusM,
        numberValue: document.querySelector('#dips-shape-radius').value,
        expected: window.dipsShapeSliderToRadius_(500)
      };
      const numberEl = document.querySelector('#dips-shape-radius');
      numberEl.value = '120';
      numberEl.dispatchEvent(new Event('change', { bubbles: true }));
      return {
        fromSlider: fromSlider,
        fromNumber: {
          radius: window.state.dips.shapeDraft.radiusM,
          sliderValue: sliderEl.value,
          expectedSlider: window.dipsShapeRadiusToSlider_(120)
        }
      };
    });
    assert(slider.fromSlider.radius === slider.fromSlider.expected &&
      String(slider.fromSlider.radius) === slider.fromSlider.numberValue,
      'スライダーで半径が変わりません: ' + JSON.stringify(slider.fromSlider));
    assert(slider.fromNumber.radius === 120 &&
      slider.fromNumber.sliderValue === String(slider.fromNumber.expectedSlider),
      '数値で半径を変えたときにスライダーが追随しません: ' + JSON.stringify(slider.fromNumber));
    console.log('5) 形状セグメント・半径スライダーの連動 OK');

    // 6) Esc は作図エディタだけを閉じる（DIPS 転記は残り、本文スクロールは止めたまま）
    await page.evaluate(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    const afterEsc = await page.evaluate(() => ({
      editorHidden: document.querySelector('#modal-shape-editor').classList.contains('hidden'),
      dipsHidden: document.querySelector('#modal-dips').classList.contains('hidden'),
      bodyOverflow: document.body.style.overflow,
      draftType: window.state.dips.shapeDraft ? window.state.dips.shapeDraft.type : ''
    }));
    assert(afterEsc.editorHidden, 'Esc で作図エディタが閉じません');
    assert(!afterEsc.dipsHidden, 'Esc で DIPS 転記モーダルまで閉じています');
    assert(afterEsc.bodyOverflow === 'hidden', '下のモーダルが開いているのにスクロール制限が解除されました');
    assert(afterEsc.draftType === 'circle', 'Esc で作図中の下書きが消えました');
    console.log('6) Esc は作図エディタだけを閉じる／下のモーダルと下書きは残る OK');

    // 7) 保存（エディタの「保存」）でエディタが閉じ、カードの要約が更新される
    await openShapeEditor(page);
    await page.screenshot({ path: SHOT_STD });
    // タップした時点の地図の中心（＝保存される円の中心）を控えておく
    const tappedCenter = await page.evaluate(() => {
      const el = document.querySelector('#dips-shape-map');
      const r = el.getBoundingClientRect();
      const opts = {
        bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true,
        button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2
      };
      el.dispatchEvent(new PointerEvent('pointerdown', opts));
      el.dispatchEvent(new PointerEvent('pointerup', opts));
      const center = { lat: window.state.dips.shapeMap.lat, lng: window.state.dips.shapeMap.lng };
      document.querySelector('#dips-shape-save').click();
      return center;
    });
    await waitFor(() => page.evaluate(() => {
      const f = (window.state.data.flights || []).filter((x) => x.flightId === 'FLT-0001')[0];
      return f && f.shape && f.shape.type === 'circle' && f.shape.radiusM === 120 && !!f.shape.center &&
        document.querySelector('#modal-shape-editor').classList.contains('hidden');
    }), { message: 'エディタの保存で形状が保存され、エディタが閉じません', timeout: 15000 });
    const saved = await page.evaluate(() => ({
      summary: document.querySelector('#dips-shape-summary').textContent,
      btn: document.querySelector('#dips-shape-open').textContent,
      dipsHidden: document.querySelector('#modal-dips').classList.contains('hidden'),
      center: (window.state.data.flights || []).filter((x) => x.flightId === 'FLT-0001')[0].shape.center
    }));
    // 半ピクセル（z16 で約1m ≒ 1e-5度）の丸めは許容する
    assert(Math.abs(saved.center.lat - tappedCenter.lat) < 2e-5 && Math.abs(saved.center.lng - tappedCenter.lng) < 2e-5,
      '地図の中心をタップした座標が保存されていません: ' + JSON.stringify(saved.center) + ' vs ' + JSON.stringify(tappedCenter));
    assert(saved.summary.indexOf('円（中心 ') === 0 && saved.summary.indexOf('半径 120 m') !== -1,
      '形状カードの要約が更新されていません: ' + saved.summary);
    assert(saved.btn === '地図で作図（変更）', '保存後のボタン文言が違います: ' + saved.btn);
    assert(!saved.dipsHidden, '保存後に DIPS 転記モーダルが閉じています');
    console.log('7) エディタの「保存」→ 閉じてカードの要約が更新 OK');

    // 8) 横向き（844x390）にしても地図が引き直され、横スクロールが出ない
    await openShapeEditor(page);
    await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await waitFor(() => page.evaluate(() => {
      const map = document.querySelector('#dips-shape-map');
      return map && Math.abs(map.clientWidth - window.innerWidth) <= 1;
    }), { message: '横向きで地図の幅が引き直されません' });
    const rotated = await page.evaluate(() => {
      const editor = document.querySelector('#modal-shape-editor');
      const map = document.querySelector('#dips-shape-map');
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        mapWidth: map.clientWidth,
        editorHeight: editor.clientHeight,
        docScrollWidth: document.documentElement.scrollWidth,
        tiles: document.querySelectorAll('#dips-shape-map-tiles img').length
      };
    });
    assert(rotated.mapWidth === rotated.innerWidth, '横向きで地図が画面幅いっぱいになりません: ' + rotated.mapWidth);
    assert(rotated.editorHeight >= rotated.innerHeight - 2,
      '横向きでエディタが画面の高さを保っていません: ' + rotated.editorHeight + ' / ' + rotated.innerHeight);
    assert(rotated.docScrollWidth <= rotated.innerWidth,
      '横向きで横スクロールが発生しています: ' + rotated.docScrollWidth + ' > ' + rotated.innerWidth);
    assert(rotated.tiles > 0, '横向きでタイルが描かれていません');
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await waitFor(() => page.evaluate(() => {
      const map = document.querySelector('#dips-shape-map');
      return map && Math.abs(map.clientWidth - window.innerWidth) <= 1;
    }), { message: '縦向きに戻したときに地図の幅が引き直されません' });
    console.log('8) 画面の回転で地図が引き直される（横スクロールなし）OK');

    // 9) 戻るで閉じる（DIPS 転記は残る）／JS エラーなし
    await page.evaluate(() => {
      document.querySelector('#modal-shape-editor [data-close="modal-shape-editor"]').click();
    });
    await page.waitForFunction(() => document.querySelector('#modal-shape-editor').classList.contains('hidden'));
    const closed = await page.evaluate(() => ({
      dipsHidden: document.querySelector('#modal-dips').classList.contains('hidden'),
      bodyOverflow: document.body.style.overflow
    }));
    assert(!closed.dipsHidden, '戻るで DIPS 転記モーダルまで閉じています');
    assert(closed.bodyOverflow === 'hidden', '下のモーダルが開いているのにスクロール制限が解除されました');

    assert(consoleErrors.length === 0, 'console error が発生しました: ' + consoleErrors.join(' / '));
    assert(pageErrors.length === 0, 'JSエラーが発生しました: ' + pageErrors.join(' / '));
    console.log('9) 「戻る」でエディタだけ閉じる／JSエラー 0 件 OK');
    console.log('E2E PASSED（screenshots: ' + SHOT_STD + ' / ' + SHOT_PHOTO + '）');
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

module.exports = { tileSvg };


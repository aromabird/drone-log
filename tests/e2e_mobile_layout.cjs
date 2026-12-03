/**
 * 390x844（片手操作）でのモバイル・シェル E2E。
 *
 * 検証:
 *   1. ファーストビューに判断サマリーが収まり、固定ドックのCTAが常に見える
 *   2. 下部ナビは3項目で、CTAはナビの直上にある（重なり・二重表示なし）
 *   3. フェーズは常に1つだけ開く（ステッパーで切替）
 *   4. ステッパーはスクロールしても画面上部に貼り付く
 *   5. フェーズに応じてCTAが1つだけ切り替わる
 *   6. ヘルプはボトムシートで開閉でき、該当セクションだけが開く
 *   7. 設定はヘッダーの歯車から開ける
 *   8. 横スクロールなし / タップ領域44px以上 / ピンチズーム可 / ページ全高の回帰ガード
 *   9. スクロール0でもステッパーが見え、フェーズ1表示中はサマリーが圧縮される
 *  10. ソフトキーボード表示中はドックを退避し、タブを行き来しても位置を失わない
 *  11. ピンチズーム（2倍）でも固定ドック・ボトムナビが崩れない
 *
 * 実行: node tests/e2e_mobile_layout.cjs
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

function launchOptions() {
  const options = { headless: 'new', args: ['--no-sandbox'] };
  if (fs.existsSync(SYSTEM_CHROME)) options.executablePath = SYSTEM_CHROME;
  return options;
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

    await page.evaluateOnNewDocument(pageStubs, buildStore());
    await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const el = document.querySelector('#flight-pilot');
      return el && el.value === 'PLT-0001';
    });
    await page.evaluate(() => window.scrollTo(0, 0));
    await new Promise((r) => setTimeout(r, 300));

    // 1) ファーストビュー: サマリーが収まり、CTAがドック内に見える
    const initial = await page.evaluate(() => {
      const rectOf = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {
          top: Math.round(r.top), bottom: Math.round(r.bottom),
          height: Math.round(r.height), width: Math.round(r.width)
        };
      };
      return {
        innerHeight: window.innerHeight,
        scrollHeight: document.documentElement.scrollHeight,
        summary: rectOf('#decision-summary'),
        cta: rectOf('#btn-run-all'),
        dock: rectOf('#bottom-dock'),
        nav: rectOf('#bottom-nav'),
        openPhases: Array.from(document.querySelectorAll('.phase[open]')).map((el) => el.id),
        ctaCount: Array.from(document.querySelectorAll('#phase-action-bar button'))
          .filter((b) => !b.hidden && b.getBoundingClientRect().height > 0).length,
        navTabs: Array.from(document.querySelectorAll('#bottom-nav .tab-btn'))
          .map((b) => b.getAttribute('data-tab'))
      };
    });

    assert(initial.summary.top >= 0 && initial.summary.bottom <= initial.innerHeight,
      '初期表示で判断サマリーがファーストビューに収まっていません: ' + JSON.stringify(initial.summary));
    assert(initial.cta && initial.cta.bottom <= initial.nav.top + 1,
      'CTAがボトムナビの上にありません: ' + JSON.stringify({ cta: initial.cta, nav: initial.nav }));
    assert(initial.dock.height >= 110 && initial.dock.height <= 180,
      '固定ドックの高さが想定外です（CTA二重表示の疑い）: ' + initial.dock.height);
    assert(initial.ctaCount === 1, '表示中のCTAが1つではありません: ' + initial.ctaCount);
    assert(initial.nav.bottom === initial.innerHeight,
      'ナビが画面最下部に固定されていません: ' + initial.nav.bottom);
    assert(initial.navTabs.join('|') === 'entry|log|fleet',
      'ボトムナビが3項目ではありません: ' + initial.navTabs.join('|'));
    assert(initial.openPhases.join('|') === 'phase1',
      '開いているフェーズが1つだけではありません: ' + initial.openPhases.join('|'));
    assert(initial.scrollHeight < 5700,
      'ページ全高が回帰しています（モバイル・シェル導入後 5963px / 余白圧縮後 5405px 前後）: ' + initial.scrollHeight);
    console.log('1) ファーストビュー / 固定ドック / 3項目ナビ / 常に1フェーズ OK');

    // 1b) スクロール0でもステッパーが見え、サマリーはフェーズ1表示中だけ圧縮される
    const firstView = await page.evaluate(() => {
      const wiz = document.querySelector('#phase-wizard').getBoundingClientRect();
      const summary = document.querySelector('#decision-summary');
      const input = document.querySelector('#flight-takeoff-place').getBoundingClientRect();
      return {
        wizardTop: Math.round(wiz.top),
        wizardBottom: Math.round(wiz.bottom),
        innerHeight: window.innerHeight,
        compact: summary.classList.contains('is-compact'),
        summaryHeight: Math.round(summary.getBoundingClientRect().height),
        inputHeight: Math.round(input.height),
        viewportMeta: document.querySelector('meta[name="viewport"]').getAttribute('content')
      };
    });
    assert(firstView.wizardTop >= 0 && firstView.wizardBottom <= firstView.innerHeight,
      'スクロール0でステッパーが見えていません: ' + JSON.stringify(firstView));
    assert(firstView.compact, 'フェーズ1表示中に判断サマリーが圧縮されていません: ' + JSON.stringify(firstView));
    assert(firstView.inputHeight >= 44,
      '入力欄のタップ領域が44px未満です: ' + firstView.inputHeight);
    assert(firstView.viewportMeta.indexOf('user-scalable=no') === -1 &&
      firstView.viewportMeta.indexOf('maximum-scale') === -1,
      'ピンチズームが禁止されています: ' + firstView.viewportMeta);
    console.log('1b) ステッパー常時可視 / サマリー圧縮 / 入力欄44px以上 / ピンチズーム可 OK');

    await page.screenshot({ path: '/tmp/dlog_mobile_firstview.png' });


    // 2) ステッパーはスクロール後も画面上部に貼り付く
    await page.evaluate(() => window.scrollTo(0, 900));
    await page.waitForFunction(() =>
      Math.round(document.querySelector('#phase-wizard').getBoundingClientRect().top) === 0);
    const sticky = await page.evaluate(() => {
      const r = document.querySelector('#phase-wizard').getBoundingClientRect();
      return { top: Math.round(r.top), scrollY: Math.round(window.scrollY) };
    });
    assert(sticky.top === 0, 'ステッパーが上部に固定されていません: ' + JSON.stringify(sticky));
    console.log('2) ステッパー追従（sticky top=0）OK');

    // 3) タップ領域（ナビ・CTA・ヘッダーの ? / 歯車・ステッパー・ヘルプ）
    await page.evaluate(() => window.scrollTo(0, 0));
    const metrics = await page.evaluate(() => {
      const rectOf = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { height: Math.round(r.height), width: Math.round(r.width) };
      };
      return ['#btn-run-all', '#btn-open-help', '#btn-open-settings',
        '#bottom-nav .tab-btn[data-tab="entry"]',
        '#bottom-nav .tab-btn[data-tab="log"]',
        '#bottom-nav .tab-btn[data-tab="fleet"]',
        '#phase-wizard [data-phase-target="1"]',
        '#decision-summary [data-help="judge"]'].map((sel) => ({ sel, rect: rectOf(sel) }));
    });
    const undersized = metrics.filter((m) => !m.rect || m.rect.height < 44);
    assert(undersized.length === 0, '44px未満のタップ領域: ' + JSON.stringify(undersized));

    const layout = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth
    }));
    assert(layout.scrollWidth <= layout.innerWidth + 1,
      '横スクロールが発生しています: ' + JSON.stringify(layout));
    console.log('3) タップ領域44px以上 / 横スクロールなし OK');

    // 4a) 必須項目が未入力なら前進をブロックする（入力ゲート）
    await page.evaluate(() => document.querySelector('#phase-wizard [data-phase-target="2"]').click());
    await page.waitForFunction(() => document.querySelector('#phase2').open === false);
    const gate = await page.evaluate(() => {
      const err = document.querySelector('.err[data-error="flight-takeoff-place"]');
      return {
        active: document.querySelector('#phase-wizard .is-active').getAttribute('data-phase-target'),
        errorShown: !!(err && err.classList.contains('show')),
        ctaVisible: !document.querySelector('#btn-run-all').hidden
      };
    });
    assert(gate.active === '1', '未入力なのにフェーズ2へ進めています: ' + gate.active);
    assert(gate.errorShown, '未入力時に離陸場所のエラーが表示されていません');
    assert(gate.ctaVisible, 'ブロック時にSTEP1のCTAが消えています');
    console.log('4a) 必須項目ゲート（未入力では前進しない）OK');

    // 4b) 最低限を入力するとフェーズ2へ進み、CTAが切り替わる
    await page.$eval('#flight-takeoff-place', (el) => {
      el.value = '千葉県香取市小見川';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.evaluate(() => document.querySelector('#phase-wizard [data-phase-target="2"]').click());
    await page.waitForFunction(() =>
      document.querySelector('#phase2').open === true && document.querySelector('#phase1').open === false);
    const phase2 = await page.evaluate(() => {
      const rectOf = (sel) => {
        const el = document.querySelector(sel);
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height) };
      };
      return {
        openPhases: Array.from(document.querySelectorAll('.phase[open]')).map((el) => el.id),
        runAllHidden: document.querySelector('#btn-run-all').hidden,
        savePreflightHidden: document.querySelector('#btn-save-preflight').hidden,
        saveHidden: document.querySelector('#save-btn').hidden,
        cta: rectOf('#btn-save-preflight'),
        dock: rectOf('#bottom-dock'),
        nav: rectOf('#bottom-nav'),
        hint: document.querySelector('#phase-cta-hint').textContent
      };
    });
    assert(phase2.openPhases.join('|') === 'phase2',
      'フェーズ2だけが開いていません: ' + phase2.openPhases.join('|'));
    assert(phase2.runAllHidden && !phase2.savePreflightHidden && phase2.saveHidden,
      'フェーズ2のCTAが1つに絞られていません: ' + JSON.stringify(phase2));
    assert(phase2.cta.bottom <= phase2.nav.top + 1, 'フェーズ2のCTAがナビの上にありません');
    assert(phase2.dock.height <= 180, '固定ドックが高すぎます: ' + phase2.dock.height);
    assert(phase2.hint.indexOf('STEP 2') !== -1, 'CTAヒントがフェーズ2ではありません: ' + phase2.hint);
    await page.screenshot({ path: '/tmp/dlog_mobile_phase2.png' });
    console.log('4b) フェーズ連動CTA（STEP2へ切替）OK');

    // 4c) 「判断材料を開く」で移動したとき、見出しが固定ステッパーに隠れない
    await page.evaluate(() => document.querySelector('#btn-summary-details').click());
    await page.waitForFunction(() => document.querySelector('#phase1').open === true);
    await new Promise((r) => setTimeout(r, 900));
    const anchored = await page.evaluate(() => {
      const wiz = document.querySelector('#phase-wizard').getBoundingClientRect();
      const title = document.querySelector('#step2-title').getBoundingClientRect();
      return { wizardBottom: Math.round(wiz.bottom), titleTop: Math.round(title.top) };
    });
    assert(anchored.titleTop >= anchored.wizardBottom - 1,
      '詳細へ移動したとき見出しがステッパーに隠れています: ' + JSON.stringify(anchored));
    console.log('4c) 判断材料へ移動（固定ステッパーに隠れない）OK');

    // 5) ヘルプのボトムシート（概要→該当セクション）
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click('#btn-open-help');
    await page.waitForFunction(() => !document.querySelector('#modal-help').classList.contains('hidden'));
    const sheet = await page.evaluate(() => {
      const r = document.querySelector('#modal-help').getBoundingClientRect();
      return {
        bottom: Math.round(r.bottom),
        innerHeight: window.innerHeight,
        openSections: Array.from(document.querySelectorAll('#modal-help [data-help-section][open]'))
          .map((d) => d.getAttribute('data-help-section'))
      };
    });
    assert(Math.abs(sheet.bottom - sheet.innerHeight) <= 1, 'ヘルプがボトムシートになっていません');
    assert(sheet.openSections.length === 0, 'ヘルプ概要でセクションが開いています: ' + sheet.openSections);

    await page.evaluate(() => document.querySelector('[data-close="modal-help"]').click());
    await page.waitForFunction(() => document.querySelector('#modal-help').classList.contains('hidden'));

    await page.evaluate(() => document.querySelector('#decision-summary [data-help="judge"]').click());
    await page.waitForFunction(() => !document.querySelector('#modal-help').classList.contains('hidden'));
    const focused = await page.evaluate(() => Array.from(
      document.querySelectorAll('#modal-help [data-help-section][open]')
    ).map((d) => d.getAttribute('data-help-section')));
    assert(focused.join('|') === 'judge', '該当セクションだけが開いていません: ' + focused.join('|'));
    await page.evaluate(() => document.querySelector('[data-close="modal-help"]').click());
    await page.waitForFunction(() => document.querySelector('#modal-help').classList.contains('hidden'));
    console.log('5) ヘルプのボトムシート（開閉 / 該当セクションのみ）OK');

    // 6) ヘッダーの歯車から設定へ（フライト以外ではCTAを隠す）
    await page.click('#btn-open-settings');
    await page.waitForFunction(() => !document.querySelector('#panel-settings').classList.contains('hidden'));
    const settings = await page.evaluate(() => ({
      settingsVisible: !document.querySelector('#panel-settings').classList.contains('hidden'),
      entryHidden: document.querySelector('#panel-entry').classList.contains('hidden'),
      ctaBarHidden: document.querySelector('#phase-action-bar').classList.contains('hidden'),
      navVisible: document.querySelector('#bottom-nav').getBoundingClientRect().height > 0
    }));
    assert(settings.settingsVisible && settings.entryHidden, '設定パネルへ切り替わりません');
    assert(settings.ctaBarHidden, '設定タブでフェーズCTAが残っています');
    assert(settings.navVisible, '設定タブでボトムナビが消えています');

    await page.evaluate(() => document.querySelector('#bottom-nav [data-tab="entry"]').click());
    await page.waitForFunction(() => !document.querySelector('#panel-entry').classList.contains('hidden'));
    await waitFor(async () => page.evaluate(() =>
      !document.querySelector('#phase-action-bar').classList.contains('hidden')), {
      message: 'フライトへ戻ってもCTAが再表示されません'
    });
    console.log('6) 設定（歯車）/ フライト復帰でCTA再表示 OK');

    // 7) ソフトキーボード表示中は固定ドックを退避する（入力欄が隠れない）
    const kb = await page.evaluate(() => {
      const dockEl = document.querySelector('#bottom-dock');
      const shown = syncDockForKeyboard_(400);
      const state = {
        shown,
        hiddenByClass: document.body.classList.contains('is-keyboard'),
        dockHidden: getComputedStyle(dockEl).display === 'none'
      };
      state.restored = syncDockForKeyboard_(0);
      state.visibleAgain = getComputedStyle(dockEl).display !== 'none';
      return state;
    });
    assert(kb.shown && kb.hiddenByClass && kb.dockHidden,
      'キーボード表示中にドックが退避していません: ' + JSON.stringify(kb));
    assert(!kb.restored && kb.visibleAgain,
      'キーボードを閉じてもドックが戻りません: ' + JSON.stringify(kb));
    console.log('7) キーボード表示時のドック退避 OK');

    // 8) タブを行き来してもスクロール位置を失わない
    await page.evaluate(() => window.scrollTo(0, 600));
    const beforeTab = await page.evaluate(() => Math.round(window.scrollY));
    await page.evaluate(() => document.querySelector('#bottom-nav [data-tab="log"]').click());
    await page.waitForFunction(() => !document.querySelector('#panel-log').classList.contains('hidden'));
    const logTop = await page.evaluate(() => Math.round(window.scrollY));
    await page.evaluate(() => document.querySelector('#bottom-nav [data-tab="entry"]').click());
    await page.waitForFunction(() => !document.querySelector('#panel-entry').classList.contains('hidden'));
    await new Promise((r) => setTimeout(r, 300));
    const backTop = await page.evaluate(() => Math.round(window.scrollY));
    assert(Math.abs(backTop - beforeTab) <= 2,
      'タブ復帰時にスクロール位置が復元されていません: ' +
      JSON.stringify({ beforeTab, logTop, backTop }));
    console.log('8) タブ別スクロール位置の保持 OK');

    // 9) ピンチズーム（拡大）しても固定シェルが崩れない
    const client = await page.createCDPSession();
    await client.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
    await new Promise((r) => setTimeout(r, 300));
    const zoomed = await page.evaluate(() => {
      const rectOf = (sel) => {
        const r = document.querySelector(sel).getBoundingClientRect();
        return {
          top: Math.round(r.top), bottom: Math.round(r.bottom),
          left: Math.round(r.left), right: Math.round(r.right), height: Math.round(r.height)
        };
      };
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        dock: rectOf('#bottom-dock'),
        nav: rectOf('#bottom-nav'),
        navTabs: document.querySelectorAll('#bottom-nav .tab-btn').length,
        scrollWidth: document.documentElement.scrollWidth
      };
    });
    await client.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
    assert(zoomed.dock.bottom === zoomed.innerHeight &&
      zoomed.dock.left === 0 && zoomed.dock.right === zoomed.innerWidth,
      'ズーム後に固定ドックが画面下端いっぱいに残っていません: ' + JSON.stringify(zoomed.dock));
    assert(zoomed.nav.bottom === zoomed.innerHeight && zoomed.navTabs === 3,
      'ズーム後にボトムナビが崩れています: ' + JSON.stringify({ nav: zoomed.nav, tabs: zoomed.navTabs }));
    assert(zoomed.scrollWidth <= zoomed.innerWidth + 1,
      'ズーム後に横スクロールが発生しています: ' + JSON.stringify({ w: zoomed.scrollWidth, iw: zoomed.innerWidth }));
    console.log('9) ピンチズーム（2倍）でも固定ドック・ナビが崩れない OK');

    assert(pageErrors.length === 0, 'ページ内JSエラー: ' + pageErrors.join(' / '));
    assert(consoleErrors.length === 0, 'console error: ' + consoleErrors.join(' / '));
    console.log('10) JSエラー / console error 0件 OK');
    console.log('MOBILE LAYOUT E2E PASSED（/tmp/dlog_mobile_firstview.png, /tmp/dlog_mobile_phase2.png）');
  } finally {
    if (browser) await browser.close();
    server.kill('SIGTERM');
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('MOBILE LAYOUT E2E FAILED:', err && err.stack ? err.stack : err);
    process.exit(1);
  });
}

module.exports = { main };

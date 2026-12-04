/**
 * 390x844（スマートフォン）での判断サマリー / ワンタップ確認の E2E。
 *
 * 検証:
 *   1. 初期表示で判断サマリーが見え、詳細（infra/ground/AI/手動入力）は閉じている
 *   2. ワンタップで GPS → 環境 → 周辺 → AI が順に実行され、サマリーが更新される
 *   3. 30m未満チェックは自動ONされない（個別操作は残る）
 *   4. フェーズ1を閉じてもサマリーは見える / 詳細ボタンで開ける
 *   5. ウィザードでフェーズ2へ移動し、フェーズ1が要約されて閉じる
 *   6. 390px幅で横スクロールせず、主要タップ領域が44px以上
 *   7. ページ内JSエラー / console error が0件
 *
 * 実行: node tests/e2e_mobile_flow.cjs
 */
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');
const {
  ROOT,
  loadPuppeteer,
  buildStore,
  pageStubs,
  getFreePort,
  waitForServer,
  assert
} = require('./e2e_phases.cjs');

const SYSTEM_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function launchOptions() {
  const options = { headless: 'new', args: ['--no-sandbox'] };
  if (fs.existsSync(SYSTEM_CHROME)) options.executablePath = SYSTEM_CHROME;
  return options;
}

async function elementMetrics(page, selectors) {
  return page.evaluate((list) => list.map((selector) => {
    const el = document.querySelector(selector);
    if (!el || el.offsetParent === null) return { selector, visible: false };
    const rect = el.getBoundingClientRect();
    return { selector, visible: true, width: rect.width, height: rect.height };
  }), selectors);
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

    // 1) 初期表示: サマリーが先頭にあり、ネストした詳細は閉じている
    const initial = await page.evaluate(() => {
      const summary = document.querySelector('#decision-summary');
      const rect = summary.getBoundingClientRect();
      const detailIds = ['takeoff-manual', 'coords-manual', 'ground-risk-card',
        'infra-airspace-details', 'ai-full', 'env-notes'];
      return {
        summaryVisible: rect.width > 0 && rect.height > 0 && rect.top < window.innerHeight,
        ctaVisible: (() => {
          const cta = document.querySelector('#btn-run-all').getBoundingClientRect();
          return cta.width > 0 && cta.bottom <= window.innerHeight;
        })(),
        stateText: document.querySelector('#summary-state').textContent,
        categoryText: document.querySelector('#summary-category').textContent,
        allClosed: detailIds.every((id) => {
          const el = document.getElementById(id);
          return el && el.open === false;
        }),
        phase1Open: document.querySelector('#phase1').open,
        phase2Open: document.querySelector('#phase2').open,
        phase3Open: document.querySelector('#phase3').open,
        wizardActive: document.querySelector('#phase-wizard .is-active').getAttribute('data-phase-target'),
        runAllText: document.querySelector('#btn-run-all').textContent.trim(),
        phase1RunAll: !!document.querySelector('#btn-run-all-phase1'),
        individualButtons: ['btn-gps', 'btn-env', 'btn-infra-check', 'btn-ai-map',
          'btn-ai-photo', 'btn-ai-conditions'].every((id) => !!document.getElementById(id))
      };
    });
    assert(initial.summaryVisible, '初期表示で判断サマリーが見えません');
    assert(initial.ctaVisible, '初期表示でワンタップボタンがファーストビュー内にありません');
    assert(initial.stateText === '未判定', '初期状態が「未判定」ではありません: ' + initial.stateText);
    assert(initial.categoryText.indexOf('カテゴリー') !== -1,
      '初期カテゴリー表示が不正です: ' + initial.categoryText);
    assert(initial.allClosed, '初期表示で詳細が開いています');
    assert(initial.phase1Open && !initial.phase2Open && !initial.phase3Open,
      '初期表示でフェーズ1だけが開いていません: ' + JSON.stringify(initial));
    assert(initial.wizardActive === '1', '初期表示のウィザードがフェーズ1ではありません: ' + initial.wizardActive);
    assert(initial.runAllText.indexOf('ワンタップフライト判断') !== -1,
      'ワンタップCTAの文言が不正です: ' + initial.runAllText);
    assert(initial.phase1RunAll, 'フェーズ1内の再実行ボタンがありません');
    assert(initial.individualButtons, '個別アクションボタンが残っていません');
    console.log('1) 390x844 初期表示 / サマリー可視 / 詳細は閉 / 個別操作あり OK');

    // 2) ワンタップで GPS → 環境 → 周辺 → AI
    await page.evaluate(() => document.querySelector('#btn-run-all').click());
    await page.waitForFunction(() => {
      const state = window.state;
      if (!state || state.entry.flowLoading) return false;
      const ai = document.querySelector('#summary-ai');
      const error = document.querySelector('#flow-error');
      return (ai && ai.textContent.length > 0) || (error && error.textContent.length > 0);
    }, { timeout: 30000 });

    const flow = await page.evaluate(() => ({
      error: document.querySelector('#flow-error').textContent,
      flowLabel: window.state.entry.flowLabel,
      flowStep: window.state.entry.flowStep,
      flowTotal: window.state.entry.flowTotal,
      progressHidden: document.querySelector('#flow-status').classList.contains('hidden'),
      stateText: document.querySelector('#summary-state').textContent,
      categoryText: document.querySelector('#summary-category').textContent,
      airspaceText: document.querySelector('#summary-airspace').textContent,
      warningCount: document.querySelectorAll('#summary-warnings > li').length,
      aiText: document.querySelector('#summary-ai').textContent.trim(),
      aiExpanded: document.querySelector('#summary-ai').getAttribute('aria-expanded'),
      aiPanelHidden: document.querySelector('#summary-ai-panel').classList.contains('hidden'),
      aiFullLength: document.querySelector('#summary-ai-full').textContent.length,
      aiChipHeight: Math.round(document.querySelector('#summary-ai').getBoundingClientRect().height),
      lat: document.querySelector('#flight-lat').value,
      lng: document.querySelector('#flight-lng').value,
      place: document.querySelector('#flight-takeoff-place').value,
      envVisible: !document.querySelector('#env-result').classList.contains('hidden'),
      infraVisible: !document.querySelector('#infra-result').classList.contains('hidden'),
      aiVisible: !document.querySelector('#ai-result').classList.contains('hidden'),
      within30mChecked: document.querySelector('#specific-flags input[data-key="within30m"]').checked,
      within30mButtonVisible: !document.querySelector('#btn-enable-within30m').classList.contains('hidden'),
      gpsCalls: window.__gpsCalls || 0,
      nestedOpen: ['infra-airspace-details', 'ground-risk-card', 'ai-full', 'env-notes']
        .filter((id) => document.getElementById(id).open),
      specificVisible: !document.querySelector('#summary-specific').classList.contains('hidden'),
      specificChips: Array.from(document.querySelectorAll('#summary-specific [data-verdict-jump]'))
        .map((el) => el.textContent.trim()),
      buttonDisabled: document.querySelector('#btn-run-all').disabled
    }));

    assert(!flow.error, 'ワンタップ確認でエラー: ' + flow.error +
      '（step=' + flow.flowStep + '/' + flow.flowTotal + ' label=' + flow.flowLabel + '）');
    assert(flow.progressHidden, '完了後も進捗表示が残っています');
    assert(flow.buttonDisabled === false, '完了後もワンタップボタンが disabled です');
    assert(flow.lat !== '' && Number(flow.lat) === 35.681236, 'GPS緯度が入っていません: ' + flow.lat);
    assert(flow.lng !== '' && Number(flow.lng) === 139.767125, 'GPS経度が入っていません: ' + flow.lng);
    assert(flow.place.indexOf('香取市') !== -1, '逆ジオコーディング結果が入っていません: ' + flow.place);
    assert(flow.envVisible && flow.infraVisible && flow.aiVisible,
      '環境・周辺・AIのいずれかが表示されていません');
    assert(flow.aiText.indexOf('AI診断') === 0 && flow.aiText.length > 5,
      'AIコメントのチップがサマリーに入っていません: ' + flow.aiText);
    assert(flow.aiText.indexOf('…') === -1,
      'AIコメントのチップが省略記号で切られています（全文はパネル側に出す）: ' + flow.aiText);
    assert(flow.aiExpanded === 'false' && flow.aiPanelHidden,
      'AIコメント全文がタップ前に開いています: ' + flow.aiExpanded);
    assert(flow.aiFullLength > flow.aiText.length,
      'AIコメント全文がチップより長くありません: chip=' + flow.aiText.length +
      ' full=' + flow.aiFullLength);
    assert(flow.aiChipHeight <= 56,
      'AIチップが縦に伸びて圧迫感があります: ' + flow.aiChipHeight);
    assert(flow.warningCount >= 1 && flow.warningCount <= 3,
      '地上警告が1〜3件ではありません: ' + flow.warningCount);
    assert(['要確認', '判断材料あり', '一部未確認'].indexOf(flow.stateText) !== -1,
      'サマリー状態が不正です: ' + flow.stateText);
    assert(flow.categoryText !== '', 'カテゴリー表示が空です');
    assert(flow.nestedOpen.length === 0, 'ワンタップ後に詳細が自動で開いています: ' + flow.nestedOpen.join(','));
    assert(flow.specificVisible, 'ワンタップ後に特定飛行チップが出ていません');
    assert(flow.specificChips.length >= 1,
      'ワンタップ後に特定飛行チップがありません: ' + flow.specificChips);
    assert(flow.specificChips.join(' ').indexOf('安全') === -1,
      '特定飛行チップが「安全」と断定しています: ' + flow.specificChips);
    assert(flow.within30mChecked === false, '30m未満チェックが自動ONになっています');
    assert(flow.within30mButtonVisible, '30m未満の手動ワンタップ導線が消えています');
    assert(flow.gpsCalls === 1, '初回ワンタップでGPSが1回だけ呼ばれていません: ' + flow.gpsCalls);
    console.log('2) ワンタップ順次実行 / GPS取得 / サマリー更新 / 30mは手動のまま OK');

    // 2b) 既存座標がある2回目は GPS を再取得しない（ステップは3）
    await page.evaluate(() => document.querySelector('#btn-run-all').click());
    await page.waitForFunction(() => {
      const state = window.state;
      return state && !state.entry.flowLoading &&
        state.entry.flowTotal === 3 && state.entry.flowStep === 3;
    }, { timeout: 30000 });
    const secondRun = await page.evaluate(() => ({
      gpsCalls: window.__gpsCalls || 0,
      error: document.querySelector('#flow-error').textContent,
      aiText: document.querySelector('#summary-ai').textContent
    }));
    assert(!secondRun.error, '2回目のワンタップでエラー: ' + secondRun.error);
    assert(secondRun.gpsCalls === 1, '既存座標があるのにGPSを再取得しています: ' + secondRun.gpsCalls);
    assert(secondRun.aiText.length > 5, '2回目のAI要約がありません');
    console.log('2b) 既存座標の再利用（GPS再取得なし / 3ステップ）OK');


    // 3) サマリーはフェーズ1を閉じても残り、「詳細を見る」で開ける
    await page.evaluate(() => document.querySelector('#phase1 > summary').click());
    await page.waitForFunction(() => document.querySelector('#phase1').open === false);
    const collapsed = await page.evaluate(() => {
      const rect = document.querySelector('#decision-summary').getBoundingClientRect();
      return rect.height > 0 && rect.top < window.innerHeight;
    });
    assert(collapsed, 'フェーズ1を閉じるとサマリーも見えなくなります');

    await page.evaluate(() => document.querySelector('#btn-summary-details').click());
    await page.waitForFunction(() => document.querySelector('#phase1').open === true);

    // 4) summary タップで各詳細が開く
    for (const id of ['ground-risk-card', 'infra-airspace-details', 'ai-full']) {
      await page.evaluate((targetId) => {
        const el = document.getElementById(targetId);
        el.querySelector(':scope > summary').click();
      }, id);
      await page.waitForFunction((targetId) => document.getElementById(targetId).open === true, {}, id);
    }
    const opened = await page.evaluate(() => ({
      ground: document.getElementById('ground-risk-card').open,
      infra: document.getElementById('infra-airspace-details').open,
      ai: document.getElementById('ai-full').open
    }));
    assert(opened.ground && opened.infra && opened.ai, '<summary> タップで詳細が開きません');
    console.log('3) フェーズ1を閉じてもサマリー可視 / 詳細ボタン / summary トグル OK');

    // 4) ウィザードとフェーズ1の次へ進む: 完了済みフェーズを要約して閉じる
    await page.evaluate(() => document.querySelector('#phase-wizard [data-phase-target="2"]').click());
    await page.waitForFunction(() =>
      document.querySelector('#phase1').open === false && document.querySelector('#phase2').open === true);
    const transition1 = await page.evaluate(() => ({
      summary: document.querySelector('#phase1-summary').textContent,
      active: document.querySelector('#phase-wizard .is-active').getAttribute('data-phase-target'),
      aria: document.querySelector('#phase-wizard .is-active').getAttribute('aria-current')
    }));
    assert(/^[✅⚠️📝]/.test(transition1.summary),
      'フェーズ1の要約が更新されていません: ' + transition1.summary);
    assert(transition1.active === '2' && transition1.aria === 'step',
      'ウィザードがフェーズ2へ進んでいません: ' + JSON.stringify(transition1));

    await page.evaluate(() => document.querySelector('#phase-wizard [data-phase-target="1"]').click());
    await page.waitForFunction(() => document.querySelector('#phase1').open === true);
    await page.evaluate(() => document.querySelector('#btn-phase1-next').click());
    await page.waitForFunction(() =>
      document.querySelector('#phase1').open === false && document.querySelector('#phase2').open === true);
    const transition2 = await page.evaluate(() => ({
      active: document.querySelector('#phase-wizard .is-active').getAttribute('data-phase-target'),
      summary: document.querySelector('#phase1-summary').textContent
    }));
    assert(transition2.active === '2', '「フェーズ2へ進む」でウィザードが更新されていません');
    assert(/^[✅⚠️📝]/.test(transition2.summary), '「フェーズ2へ進む」で要約が更新されていません');
    console.log('4) ウィザード移動 / フェーズ1の自動要約・折りたたみ OK:', transition2.summary);

    // 4b) 単一フェーズ表示: フェーズ1を開き直しても、フェーズ2へ移ると要約して閉じる
    await page.evaluate(() => document.querySelector('#phase-wizard [data-phase-target="1"]').click());
    await page.waitForFunction(() => document.querySelector('#phase1').open === true);
    await page.evaluate(() => {
      const inspector = document.querySelector('#inspection-inspector');
      inspector.value = 'テスト 太郎';
      inspector.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.evaluate(() => document.querySelector('#phase-wizard [data-phase-target="2"]').click());
    await page.waitForFunction(() =>
      document.querySelector('#phase1').open === false && document.querySelector('#phase2').open === true);
    console.log('4b) 単一フェーズ表示（フェーズ2へ移るとフェーズ1を要約して閉じる）OK');

    // 5) 以降のレイアウト計測のためフェーズ1を再度開く
    await page.evaluate(() => document.querySelector('#phase-wizard [data-phase-target="1"]').click());
    await page.waitForFunction(() => document.querySelector('#phase1').open === true);

    // 5) 横スクロールなし / 主要タップ領域 44px 以上
    const layout = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      innerWidth: window.innerWidth
    }));
    assert(layout.scrollWidth <= layout.innerWidth + 1,
      '横スクロールが発生しています: ' + JSON.stringify(layout));
    assert(layout.bodyScrollWidth <= layout.innerWidth + 1,
      'body が横にはみ出しています: ' + JSON.stringify(layout));

    const metrics = await elementMetrics(page, [
      '#btn-run-all', '#btn-summary-details', '#btn-gps', '#btn-env',
      '#btn-infra-check', '#btn-ai-conditions', '#btn-enable-within30m',
      '#phase-wizard [data-phase-target="1"]', '#phase-wizard [data-phase-target="2"]',
      '#phase-wizard [data-phase-target="3"]', '#btn-phase1-next', '#btn-run-all-phase1'
    ]);
    const undersized = metrics.filter((m) => m.visible && m.height < 44);
    assert(undersized.length === 0, '44px未満のタップ領域: ' + JSON.stringify(undersized));

    const summaryVisible = await page.evaluate(() => {
      const el = document.querySelector('#decision-summary');
      return el.getBoundingClientRect().height > 0;
    });
    assert(summaryVisible, '操作後にサマリーが消えています');

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: '/tmp/drone-log-mobile-viewport.png' });
    await page.screenshot({ path: '/tmp/drone-log-mobile-flow.png', fullPage: true });
    console.log('5) 390px 横スクロールなし / タップ領域44px以上 OK');

    assert(pageErrors.length === 0, 'ページ内JSエラー: ' + pageErrors.join(' / '));
    assert(consoleErrors.length === 0, 'console error: ' + consoleErrors.join(' / '));
    console.log('6) JSエラー / console error 0件 OK');
    console.log('MOBILE E2E PASSED（screenshot: /tmp/drone-log-mobile-flow.png）');
  } finally {
    if (browser) await browser.close();
    server.kill('SIGTERM');
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('MOBILE E2E FAILED:', err && err.stack ? err.stack : err);
    process.exit(1);
  });
}


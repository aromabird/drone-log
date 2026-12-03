/**
 * 390x844（スマートフォン）での AIコメント表示の E2E。
 *
 * 検証:
 *   1. サマリーのチップ（#summary-ai）が line-clamp / overflow:hidden で切られない
 *   2. チップは短い要点のみ（長文をそのまま流し込まず「…」で切らない）
 *   3. タップで全文パネル（#summary-ai-panel）が開き、最後の一文まで読める
 *   4. 展開しても本文が固定ドックに隠れない（elementFromPoint / scroll-margin）
 *   5. もう一度タップで折りたたまれ、再診断時も折りたたみに戻る
 *   6. 横スクロールが発生しない / ページJSエラー・console error が0件
 *
 * 実行: node tests/e2e_ai_comment.cjs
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
  assert
} = require('./e2e_phases.cjs');

const SYSTEM_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SHOT_PATH = '/tmp/ai_comment_390x844.png';
const SHOT_COLLAPSED_PATH = '/tmp/ai_comment_collapsed_390x844.png';

function launchOptions() {
  const options = { headless: 'new', args: ['--no-sandbox'] };
  if (fs.existsSync(SYSTEM_CHROME)) options.executablePath = SYSTEM_CHROME;
  return options;
}

// 末尾まで読めたことを判定するための、長めの診断文（BFF の新プロンプト相当）。
const LONG_DIAGNOSIS = [
  '・総合判断: 飛行条件は概ね整っていますが、南側の配電線と歩行者に注意が必要です。',
  '・空域: DIDのため特定飛行の許可と飛行計画の通報が必要です。空港周辺ではありません。',
  '・30m・周辺: 建物まで約12mです。離隔距離の確保か立入管理措置、許可承認が必要です。',
  '・現地確認: 離着陸地点の退避経路、補助者の配置、電柱と架空線の目視確認を行ってください。',
  '・気象: 風速2.1m/s・突風3.0m/sですが、観測所が遠いため参考値として扱ってください。',
  'この診断は補助です。最終判断は現地目視を含めて操縦者が行ってください。ここまでが全文です。'
].join('\n');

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

    // 長い診断文を返すようにスタブを差し替えてから、ワンタップ判断を実行する。
    await page.evaluate((diagnosis) => {
      window.__testDiagnosis = {
        diagnosis,
        model: 'gemini-test',
        source: 'conditions',
        generated_at: '2026-11-15T12:40:00+09:00'
      };
    }, LONG_DIAGNOSIS);

    await page.evaluate(() => document.querySelector('#btn-run-all').click());
    await page.waitForFunction(() => {
      const state = window.state;
      if (!state || state.entry.flowLoading) return false;
      const chip = document.querySelector('#summary-ai');
      return chip && !chip.classList.contains('hidden') && chip.textContent.length > 0;
    }, { timeout: 30000 });

    // 1) 折りたたみ状態: チップは短く、クリップされていない
    const collapsed = await page.evaluate(() => {
      const chip = document.querySelector('#summary-ai');
      const label = document.querySelector('#summary-ai-label');
      const panel = document.querySelector('#summary-ai-panel');
      const full = document.querySelector('#summary-ai-full');
      const chipStyle = getComputedStyle(chip);
      const fullStyle = getComputedStyle(full);
      const summary = document.querySelector('#decision-summary').getBoundingClientRect();
      const cta = document.querySelector('#btn-run-all').getBoundingClientRect();
      const dock = document.querySelector('#bottom-dock').getBoundingClientRect();
      return {
        innerHeight: window.innerHeight,
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        chipText: chip.textContent.trim(),
        labelText: label ? label.textContent.trim() : '',
        chipHeight: Math.round(chip.getBoundingClientRect().height),
        chipClientHeight: chip.clientHeight,
        chipScrollHeight: chip.scrollHeight,
        chipLineClamp: chipStyle.webkitLineClamp,
        chipOverflow: chipStyle.overflowY,
        fullLineClamp: fullStyle.webkitLineClamp,
        fullTextLength: full.textContent.length,
        panelHidden: panel.classList.contains('hidden'),
        expanded: chip.getAttribute('aria-expanded'),
        summaryTop: Math.round(summary.top),
        ctaBottom: Math.round(cta.bottom),
        dockTop: Math.round(dock.top)
      };
    });

    assert(collapsed.chipLineClamp === 'none',
      'チップに行数制限（line-clamp）が残っています: ' + collapsed.chipLineClamp);
    assert(collapsed.chipOverflow !== 'hidden',
      'チップが overflow:hidden で切られています: ' + collapsed.chipOverflow);
    assert(collapsed.chipScrollHeight <= collapsed.chipClientHeight + 1,
      'チップの内容が見切れています: scroll=' + collapsed.chipScrollHeight +
      ' client=' + collapsed.chipClientHeight);
    assert(collapsed.chipHeight <= 56,
      'チップが縦に伸びて圧迫感があります: ' + collapsed.chipHeight);
    assert(collapsed.labelText.indexOf('AI診断') === 0,
      'チップの文言がAI診断で始まっていません: ' + collapsed.labelText);
    assert(collapsed.labelText.indexOf('…') === -1,
      'チップが省略記号で途中省略されています: ' + collapsed.labelText);
    assert(collapsed.labelText.length <= 30,
      'チップの文言が長すぎます（要約になっていません）: ' + collapsed.labelText);
    assert(collapsed.panelHidden && collapsed.expanded === 'false',
      'タップ前から全文パネルが開いています');
    assert(collapsed.fullTextLength >= LONG_DIAGNOSIS.length - 20,
      '全文テキストが保持されていません: ' + collapsed.fullTextLength);
    assert(collapsed.summaryTop >= 0 && collapsed.ctaBottom <= collapsed.innerHeight,
      'サマリーまたはCTAが画面内に収まっていません: ' + JSON.stringify(collapsed));
    assert(collapsed.scrollWidth <= collapsed.innerWidth,
      '390px幅で横スクロールが発生しています: ' + collapsed.scrollWidth);
    console.log('1) 折りたたみ: チップは短く、line-clamp/overflow なし、全文は保持 OK');
    await page.evaluate(() => document.querySelector('#decision-summary').scrollIntoView({ block: 'start' }));
    await new Promise((r) => setTimeout(r, 200));
    await page.screenshot({ path: SHOT_COLLAPSED_PATH });


    // 2) チップをタップ → 全文が開き、最後の一文まで読める
    await page.evaluate(() => document.querySelector('#summary-ai').click());
    await page.waitForFunction(
      () => document.querySelector('#summary-ai-panel').classList.contains('hidden') === false
    );
    await new Promise((r) => setTimeout(r, 400));

    const expanded = await page.evaluate(() => {
      const chip = document.querySelector('#summary-ai');
      const panel = document.querySelector('#summary-ai-panel');
      const full = document.querySelector('#summary-ai-full');
      const note = document.querySelector('#summary-ai-note');
      const panelStyle = getComputedStyle(panel);
      const fullStyle = getComputedStyle(full);
      const rect = panel.getBoundingClientRect();
      const dock = document.querySelector('#bottom-dock').getBoundingClientRect();
      const point = document.elementFromPoint(
        Math.round(rect.left + rect.width / 2),
        Math.round(Math.min(rect.bottom - 4, window.innerHeight - 4))
      );
      return {
        expanded: chip.getAttribute('aria-expanded'),
        panelHidden: panel.classList.contains('hidden'),
        panelBottom: Math.round(rect.bottom),
        dockTop: Math.round(dock.top),
        panelOverflowY: panelStyle.overflowY,
        fullLineClamp: fullStyle.webkitLineClamp,
        fullScrollHeight: full.scrollHeight,
        fullClientHeight: full.clientHeight,
        textTail: full.textContent.slice(-30),
        note: note ? note.textContent.trim() : '',
        hitInsidePanel: !!(point && panel.contains(point)),
        hitId: point ? (point.id || point.className || point.tagName) : '',
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth
      };
    });

    assert(expanded.expanded === 'true' && expanded.panelHidden === false,
      'チップのタップで全文が開いていません: ' + JSON.stringify(expanded));
    assert(expanded.fullLineClamp === 'none',
      '全文に行数制限が残っています: ' + expanded.fullLineClamp);
    assert(expanded.panelOverflowY !== 'hidden',
      '全文パネルが overflow:hidden です: ' + expanded.panelOverflowY);
    assert(expanded.fullScrollHeight <= expanded.fullClientHeight + 1,
      '全文が見切れています: scroll=' + expanded.fullScrollHeight +
      ' client=' + expanded.fullClientHeight);
    assert(expanded.textTail.indexOf('ここまでが全文です') !== -1,
      '全文の末尾が欠けています: ' + expanded.textTail);
    assert(expanded.note.indexOf('AI診断は補助') !== -1,
      'AI診断が補助である旨の注記がありません: ' + expanded.note);
    assert(expanded.panelBottom <= expanded.dockTop + 1,
      '全文の末尾が固定ドックに隠れています: ' + JSON.stringify(expanded));
    assert(expanded.hitInsidePanel,
      '全文パネルがドックに覆われています（elementFromPoint=' + expanded.hitId + '）');
    assert(expanded.scrollWidth <= expanded.innerWidth,
      '展開時に横スクロールが発生しています: ' + expanded.scrollWidth);
    console.log('2) 展開: 全文が最後まで表示され、ドックにも隠れない OK');

    await page.screenshot({ path: SHOT_PATH });

    // 3) もう一度タップで折りたたみ、再診断でも折りたたみに戻る
    await page.evaluate(() => document.querySelector('#summary-ai').click());
    await page.waitForFunction(
      () => document.querySelector('#summary-ai-panel').classList.contains('hidden')
    );
    const collapsedAgain = await page.evaluate(() => ({
      expanded: document.querySelector('#summary-ai').getAttribute('aria-expanded'),
      hidden: document.querySelector('#summary-ai-panel').classList.contains('hidden')
    }));
    assert(collapsedAgain.expanded === 'false' && collapsedAgain.hidden,
      '再タップで折りたためていません: ' + JSON.stringify(collapsedAgain));

    await page.evaluate(() => document.querySelector('#summary-ai').click());
    await page.waitForFunction(
      () => document.querySelector('#summary-ai-panel').classList.contains('hidden') === false
    );
    await page.evaluate(() => document.querySelector('#btn-run-all').click());
    await page.waitForFunction(() => {
      const state = window.state;
      return state && !state.entry.flowLoading;
    }, { timeout: 30000 });
    await page.waitForFunction(
      () => document.querySelector('#summary-ai-panel').classList.contains('hidden'),
      { timeout: 5000 }
    );
    const afterRerun = await page.evaluate(() => ({
      expanded: document.querySelector('#summary-ai').getAttribute('aria-expanded'),
      hidden: document.querySelector('#summary-ai-panel').classList.contains('hidden'),
      label: document.querySelector('#summary-ai-label').textContent.trim()
    }));
    assert(afterRerun.expanded === 'false' && afterRerun.hidden,
      '再診断後も全文が開いたままです: ' + JSON.stringify(afterRerun));
    assert(afterRerun.label.indexOf('AI診断') === 0,
      '再診断後のチップ文言が不正です: ' + afterRerun.label);
    console.log('3) 折りたたみ復帰 / 再診断で初期状態に戻る OK');

    // 4) JSエラーが無いこと
    assert(pageErrors.length === 0, 'ページ内JSエラー: ' + pageErrors.join(' | '));
    assert(consoleErrors.length === 0, 'console error: ' + consoleErrors.join(' | '));
    console.log('4) ページJSエラー / console error 0件 OK');

    console.log('スクリーンショット: ' + SHOT_COLLAPSED_PATH + ' / ' + SHOT_PATH);
    console.log('e2e_ai_comment: すべて成功');
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
}

main().catch((err) => {
  console.error('e2e_ai_comment 失敗:', err && err.stack ? err.stack : err);
  process.exitCode = 1;
});

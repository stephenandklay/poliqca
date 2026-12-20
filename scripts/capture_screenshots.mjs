/**
 * PoliQCA 参赛发帖 5 张高清截图素材生成脚本
 * Playwright 有头模式 + GPU，视口 1440×900 @2x（2880×1800 Retina PNG）
 * 输出目录：submission_assets/（已加入 .gitignore）
 *
 * 运行：node scripts/capture_screenshots.mjs
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'submission_assets');
const PREVIEW_URL = 'http://localhost:4173';
const VIEWPORT = { width: 1440, height: 900 };
const DSF = 2;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (msg) => console.log(msg);

function pngInfo(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(24);
    fs.readSync(fd, buf, 0, 24, 0);
    if (buf.toString('ascii', 1, 4) !== 'PNG') return { width: 0, height: 0, bytes: fs.statSync(file).size };
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: fs.statSync(file).size };
  } finally {
    fs.closeSync(fd);
  }
}

async function serverAlive() {
  try {
    const res = await fetch(PREVIEW_URL, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensurePreviewServer() {
  if (await serverAlive()) {
    log(`[server] 复用已运行的预览服务 ${PREVIEW_URL}`);
    return null;
  }
  log('[server] 启动生产预览服务：npm run preview -- --port 4173');
  const child = spawn('npm', ['run', 'preview', '--', '--port', '4173', '--strictPort'], {
    cwd: ROOT,
    shell: true,
    stdio: 'ignore',
  });
  const start = Date.now();
  while (Date.now() - start < 40000) {
    await sleep(500);
    if (await serverAlive()) return child;
  }
  throw new Error('预览服务未能在 40 秒内就绪');
}

function stopServer(child) {
  if (!child || child.killed) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    // ignore
  }
}

async function clickSafe(locator, label = '') {
  try {
    await locator.waitFor({ state: 'visible', timeout: 4000 });
  } catch {
    try {
      await locator.evaluate((el) => el.click(), undefined, { timeout: 1000 });
      return;
    } catch {
      throw new Error(`点击目标未出现：${label}`);
    }
  }
  try {
    await locator.click({ timeout: 3000 });
  } catch {
    try {
      await locator.click({ force: true, timeout: 1500 });
    } catch {
      await locator.evaluate((el) => el.click(), undefined, { timeout: 1500 });
    }
  }
}

function stepButton(page, symbol) {
  return page
    .locator('nav[aria-label="分析流程"] button')
    .filter({ hasText: symbol })
    .first();
}

async function waitFontsReady(page) {
  await page.evaluate(() => document.fonts?.ready).catch(() => {});
}

async function dragOnGlobe(page, from, to, durationMs = 900, steps = 24) {
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  const stepMs = durationMs / steps;
  for (let i = 1; i <= steps; i += 1) {
    const k = i / steps;
    const ease = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    await page.mouse.move(from[0] + (to[0] - from[0]) * ease, from[1] + (to[1] - from[1]) * ease);
    await sleep(stepMs);
  }
  await page.mouse.up();
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const serverChild = await ensurePreviewServer();
  let browser;
  const errors = [];
  try {
    log('[browser] 启动有头 Chromium（GPU / ANGLE D3D11）…');
    browser = await chromium.launch({
      headless: false,
      args: [
        '--use-gl=angle',
        '--use-angle=d3d11',
        '--ignore-gpu-blocklist',
        '--enable-webgl',
        '--autoplay-policy=no-user-gesture-required',
        '--hide-scrollbars',
        `--force-device-scale-factor=${DSF}`,
      ],
    });
    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: DSF,
      locale: 'zh-CN',
      acceptDownloads: true,
    });
    const page = await context.newPage();
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    const cdp = await context.newCDPSession(page);
    try {
      const { windowId } = await cdp.send('Browser.getWindowForTarget');
      await cdp.send('Browser.setWindowBounds', {
        windowId,
        bounds: { left: 0, top: 0, width: 1000, height: 620, windowState: 'normal' },
      });
    } catch {
      // 忽略窗口约束失败
    }

    const snap = async (filename, { fullPage = false, settle = 1100 } = {}) => {
      await sleep(settle);
      await waitFontsReady(page);
      const file = path.join(OUT_DIR, filename);
      await page.screenshot({ path: file, fullPage, type: 'png', animations: 'disabled' });
      const info = pngInfo(file);
      log(`[snap] ${filename}  ${info.width}×${info.height}  ${(info.bytes / 1048576).toFixed(2)} MB`);
      return info;
    };

    /* ---------------- 步骤 ① 政策地球 + 瑞典详情卡 ---------------- */
    log('[1/5] 步骤 ① 政策地球 + 瑞典政策详情卡');
    await page.goto(PREVIEW_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-globe-render-mode]', { timeout: 20000 });
    await page.waitForFunction(() => document.querySelector('[data-globe-render-mode]'), null, { timeout: 10000 });
    const renderMode = await page
      .locator('[data-globe-render-mode]')
      .first()
      .getAttribute('data-globe-render-mode')
      .catch(() => null);
    log(`[1/5] 地球渲染模式：${renderMode}`);
    await sleep(1600);
    await dragOnGlobe(page, [650, 545], [770, 530], 1100, 26);
    await sleep(900);
    const swedenLabel = page.locator('button.globe-label').filter({ hasText: '瑞典' }).first();
    await swedenLabel.waitFor({ state: 'attached', timeout: 5000 });
    await swedenLabel.evaluate((el) => el.click());
    await page.waitForSelector('aside[aria-label*="瑞典"]', { timeout: 6000 });
    await sleep(900);
    // 为截图做轻微紧凑排版：让国家详情卡在不滚动的情况下同时完整展示政策标签与底部合规说明
    const drawerMetrics = await page.evaluate(() => {
      const aside = document.querySelector('aside[aria-label*="瑞典"]');
      if (!aside) return null;
      const style = document.createElement('style');
      style.id = 'shot-drawer-compact';
      style.textContent = `
        aside[aria-label*="瑞典"] { top: 76px !important; bottom: 8px !important; }
        aside[aria-label*="瑞典"] > div:first-child { padding-top: 10px !important; padding-bottom: 9px !important; }
        aside[aria-label*="瑞典"] > div:first-child h2 { margin-top: 5px !important; }
        aside[aria-label*="瑞典"] > div:first-child > div:last-child { margin-top: 8px !important; }
        aside[aria-label*="瑞典"] .scroll-thin { padding-top: 9px !important; padding-bottom: 8px !important; }
        aside[aria-label*="瑞典"] .scroll-thin > section + section { margin-top: 9px !important; }
        aside[aria-label*="瑞典"] .scroll-thin .grid { gap: 6px !important; margin-top: 6px !important; }
        aside[aria-label*="瑞典"] .scroll-thin .grid > div { padding: 7px !important; }
        aside[aria-label*="瑞典"] .scroll-thin section:first-child > div:last-child { margin-top: 6px !important; padding-top: 6px !important; padding-bottom: 6px !important; }
        aside[aria-label*="瑞典"] .scroll-thin section:last-child ul { margin-top: 6px !important; }
        aside[aria-label*="瑞典"] .scroll-thin section:last-child li a { padding-top: 7px !important; padding-bottom: 7px !important; }
        aside[aria-label*="瑞典"] .scroll-thin section:last-child ul + div { margin-top: 6px !important; padding-bottom: 2px !important; }
      `;
      document.head.appendChild(style);
      const scroller = aside.querySelector('.scroll-thin');
      if (scroller) scroller.scrollTop = 0;
      const note = [...aside.querySelectorAll('span')].find((el) => el.textContent.includes('仅索引官方原文链接'));
      const ar = aside.getBoundingClientRect();
      const nr = note?.getBoundingClientRect();
      return {
        scrollHeight: scroller?.scrollHeight,
        clientHeight: scroller?.clientHeight,
        asideBottom: Math.round(ar.bottom),
        noteBottom: nr ? Math.round(nr.bottom) : null,
      };
    });
    log(`[1/5] 瑞典详情卡排版：${JSON.stringify(drawerMetrics)}`);
    await snap('01_step1_policy_globe.png');

    /* ---------------- 步骤 ② 清洗编码 + AI 抽屉 ---------------- */
    log('[2/5] 步骤 ② 数据清洗表 + AI 离线编码抽屉');
    await clickSafe(stepButton(page, '②'), '步骤②');
    await sleep(600);
    await clickSafe(page.locator('button', { hasText: '剔除含缺失国家' }).first(), '剔除含缺失国家');
    await sleep(900);
    const sampleBadge = await page.locator('body').innerText();
    log(`[2/5] 剔除缺失样本生效：${/35\s*\/\s*36|35\s*个有效|35\s*样本/.test(sampleBadge) ? '是' : '未确认'}`);
    await clickSafe(page.locator('[data-offline-example="CHN"]'), '中国 CHN 离线示例');
    await sleep(1200);
    await page.waitForSelector('[data-ai-coding-panel]', { timeout: 5000 }).catch(() => {});
    const aiText = await page.locator('body').innerText();
    log(`[2/5] AI 抽屉内容：Tier 4=${aiText.includes('Tier 4') || aiText.includes('Tier4')}，原文依据=${aiText.includes('原文依据')}`);
    await snap('02_step2_data_cleaner_ai.png');

    /* ---------------- 步骤 ③ Ragin 三线表 + 内嵌复合图 ---------------- */
    log('[3/5] 步骤 ③ Ragin 三线表 + 内嵌顶刊复合图');
    await clickSafe(stepButton(page, '③'), '步骤③');
    await sleep(650);
    await clickSafe(page.locator('[data-qca-tab="4"]'), '组态与稳健性');
    await page.waitForSelector('[data-composite-figure-card]', { timeout: 8000 });
    await page.waitForFunction(() => {
      const svg = document.querySelector('[data-composite-inline-svg] svg');
      const ragin = document.querySelector('[data-qca-workflow] table');
      return Boolean(svg && ragin);
    }, null, { timeout: 10000 });
    await sleep(1300);
    const expandInfo = await page.evaluate(() => {
      const root = document.querySelector('[data-qca-workflow]');
      if (!root) return { ok: false };
      const findScroller = () =>
        [root, ...root.querySelectorAll('div')].find((el) => {
          if (el === root) return false;
          const s = getComputedStyle(el);
          return (
            (s.overflowY === 'auto' || s.overflowY === 'scroll') &&
            el.scrollHeight > el.clientHeight + 20 &&
            (el.querySelector('[data-composite-figure-card]') || el.querySelector('table'))
          );
        });
      const scroller = findScroller();
      if (!scroller) return { ok: false, reason: 'no scroller' };
      scroller.scrollTop = 0;
      const metric = (el) => ({ h: Math.round(el.getBoundingClientRect().height), sh: el.scrollHeight });
      const before = metric(scroller);
      let el = scroller;
      while (el && el !== document.body) {
        el.style.height = 'auto';
        el.style.maxHeight = 'none';
        el.style.overflowY = 'visible';
        el.style.overflowX = 'visible';
        el.style.minHeight = '0';
        if (getComputedStyle(el).display.includes('flex')) el.style.flex = '0 0 auto';
        el = el.parentElement;
      }
      document.body.style.height = 'auto';
      document.body.style.overflow = 'visible';
      document.documentElement.style.height = 'auto';
      document.documentElement.style.overflow = 'visible';
      const rootEl = document.getElementById('root');
      if (rootEl) {
        rootEl.style.height = 'auto';
        rootEl.style.overflow = 'visible';
      }
      return {
        ok: true,
        before,
        scrollerClass: scroller.className.slice(0, 80),
        docScrollHeight: document.documentElement.scrollHeight,
        bodyScrollHeight: document.body.scrollHeight,
      };
    });
    log(`[3/5] 展开 QCA 内容区：${JSON.stringify(expandInfo)}`);
    await sleep(900);
    await snap('03_step3_ragin_composite.png', { fullPage: true, settle: 1100 });
    // 恢复干净页面状态进入第 4 幕
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-globe-render-mode]', { timeout: 15000 });
    await sleep(600);

    /* ---------------- 步骤 ④ 路径反投 H1 + 导出菜单 ---------------- */
    log('[4/5] 步骤 ④ 路径反投地球弧线 + 导出菜单');
    await clickSafe(stepButton(page, '④'), '步骤④');
    await sleep(800);
    await clickSafe(page.locator('[data-path-card="H1"]'), 'H1 路径');
    await page.waitForSelector('[data-mechanism-card]', { timeout: 6000 });
    await sleep(1900); // 等待 3D 弧线展开与机制解读渲染
    await clickSafe(page.locator('[data-export-menu-toggle]'), '导出论文素材');
    await page.waitForSelector('[data-export-menu]', { timeout: 4000 });
    await sleep(350);
    const geo4 = await page.evaluate(() => {
      const panel = document.querySelector('[data-path-projection-panel]');
      if (!panel) return null;
      // 轻微收紧菜单项与机制解读卡的纵向间距，使 5 项导出菜单与完整机制解读卡在同一屏内互不遮挡
      const style = document.createElement('style');
      style.id = 'shot-step4-compact';
      style.textContent = `
        [data-export-menu] { padding: 4px !important; }
        [data-export-menu] > div { margin-top: 3px !important; margin-bottom: 3px !important; }
        [data-export-menu] button { padding-top: 5px !important; padding-bottom: 5px !important; }
        [data-mechanism-card] > div:first-child { padding-top: 9px !important; padding-bottom: 9px !important; }
        [data-mechanism-card] > div:last-child { padding-top: 9px !important; padding-bottom: 9px !important; }
        [data-mechanism-card] > div:last-child > * + * { margin-top: 7px !important; }
        [data-mechanism-combination] { padding-top: 7px !important; padding-bottom: 7px !important; }
        [data-mechanism-combination] > div:first-child { margin-bottom: 5px !important; }
        [data-mechanism-text] { line-height: 1.55 !important; }
        [data-mechanism-card] > div:last-child > p:last-child { line-height: 1.5 !important; }
      `;
      document.head.appendChild(style);
      const scroller = [panel, ...panel.querySelectorAll('div')].find((el) => {
        if (el === panel) return false;
        const s = getComputedStyle(el);
        return (s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 20;
      });
      const card = panel.querySelector('[data-mechanism-card]');
      const menu = panel.querySelector('[data-export-menu]');
      if (!scroller || !card || !menu) return { missing: true };
      const cr = scroller.getBoundingClientRect();
      const cardTopContent = scroller.scrollTop + card.getBoundingClientRect().top - cr.top;
      const cardH = card.getBoundingClientRect().height;
      const menuBottomRel = menu.getBoundingClientRect().bottom - cr.top;
      // 将机制解读卡放在导出菜单下方，保证菜单 5 项入口与卡片核心中文解读互不遮挡
      const finalCardTop = Math.round(menuBottomRel + 10);
      scroller.scrollTo({ top: Math.max(0, cardTopContent - finalCardTop), behavior: 'auto' });
      return {
        scrollerH: Math.round(cr.height),
        cardH: Math.round(cardH),
        menuBottomRel: Math.round(menuBottomRel),
        finalCardTop,
        visibleCardBottom: Math.round(Math.min(cr.height, finalCardTop + cardH)),
        fits: finalCardTop + cardH <= cr.height - 4,
        scrollTop: Math.round(scroller.scrollTop),
      };
    });
    log(`[4/5] 面板布局：${JSON.stringify(geo4)}`);
    await snap('04_step4_path_projection.png', { settle: 1100 });

    /* ---------------- ⑤ 顶刊复合图 3× 纯净原图 ---------------- */
    log('[5/5] 导出 3× 顶刊复合图（5040×2340 PNG）');
    await clickSafe(page.locator('[data-export-composite]'), '顶刊复合图菜单项');
    await page.waitForSelector('[data-composite-preview]', { timeout: 5000 });
    await page.waitForSelector('[data-composite-preview-img]', { timeout: 6000 });
    await sleep(700);
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.locator('[data-composite-download-png]').click(),
    ]);
    const out5 = path.join(OUT_DIR, '05_composite_figure_3x.png');
    await download.saveAs(out5);
    const info5 = pngInfo(out5);
    log(`[snap] 05_composite_figure_3x.png  ${info5.width}×${info5.height}  ${(info5.bytes / 1048576).toFixed(2)} MB`);

    if (errors.length) {
      log(`[warn] 页面报错 ${errors.length} 条：${errors.slice(0, 5).join(' | ')}`);
    } else {
      log('[ok] 全程无页面报错');
    }
    await context.close();
  } finally {
    if (browser) await browser.close().catch(() => {});
    stopServer(serverChild);
  }

  const files = [
    '01_step1_policy_globe.png',
    '02_step2_data_cleaner_ai.png',
    '03_step3_ragin_composite.png',
    '04_step4_path_projection.png',
    '05_composite_figure_3x.png',
  ];
  log('\n===== submission_assets 验收 =====');
  let ok = true;
  for (const f of files) {
    const fp = path.join(OUT_DIR, f);
    if (!fs.existsSync(fp)) {
      log(`[FAIL] 缺少 ${f}`);
      ok = false;
      continue;
    }
    const info = pngInfo(fp);
    const nonEmpty = info.bytes > 30000 && info.width > 0 && info.height > 0;
    if (!nonEmpty) ok = false;
    log(`${nonEmpty ? '[OK]' : '[FAIL]'} ${f}  ${info.width}×${info.height}  ${(info.bytes / 1024).toFixed(1)} KB (${info.bytes} bytes)`);
  }
  if (!ok) process.exitCode = 1;
}

main().catch((err) => {
  console.error('[error]', err);
  process.exitCode = 1;
});

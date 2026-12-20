/**
 * PoliQCA 参赛演示视频自动化流水线
 * Playwright（有头 + GPU）1280×720 @2x 原生 2K + CDP 无损 PNG 抓帧
 * → edge-tts 旁白 → ffmpeg 合成 2560×1440/30fps H.264 + AAC + 描边字幕
 *
 * 说明：Playwright 自带 recordVideo 为低码率 VP8/VP9，文字会明显发糊；
 *       这里改用 CDP Page.startScreencast 逐帧无损 PNG（2560×1440）抓取，
 *       再按 30fps 对齐成帧序列，保证界面小字与图表清晰可读。
 *       字幕使用阿里巴巴普惠体 3.0 65 Medium，白字深色描边（无底框）。
 *
 * 运行：node scripts/record_demo.mjs
 * 输出：<projectRoot>/demo_poliqca_2k.mp4
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TMP_DIR = path.join(ROOT, 'scripts', '.demo_tmp');
const OUT_FILE = path.join(ROOT, 'demo_poliqca_2k.mp4');
const FONT_FILE = path.join(__dirname, 'fonts', 'AlibabaPuHuiTi-3-65-Medium.ttf');
const FONT_NAME = '阿里巴巴普惠体 3.0 65 Medium';
const PREVIEW_URL = 'http://localhost:4173';
const VIEWPORT = { width: 1280, height: 720 }; // CSS 布局视口（16:9）
const DEVICE_SCALE = 2; // 1280×720 @2x = 2560×1440 原生像素
const OUTPUT = { width: 2560, height: 1440 };
const FPS = 30;

const VOICE = 'zh-CN-YunxiNeural';
const RATE = '+5%';
const LEAD_IN = 1.6; // 开场留白（页面载入 / 地球就绪）
const ACT_GAP = 0.6; // 幕间自然停顿
const TAIL = 1.2; // 结尾淡出留白

const NARRATION = [
  '写实证论文做跨国政策 QCA，最痛苦的往往不是算模型，而是找数据、做清洗、画顶刊图表要在五六个软件间来回切换。PoliQCA 是一个纯前端、零后端、完全开源的全球政策组态研究工作台。在第一步政策地球中，我们用轻量 WebGL 地球直观呈现全球三十六个经济体的碳生产率与官方气候政策，点击瑞典等国家节点即可核验原始政策链接，并支持 3D 与 2D 一键展平。',
  '进入第二步清洗编码，平台严格遵循学术数据溯源原则，不虚构任何缺失值。一键切换剔除缺失样本，系统自动识别并剔除缺项国家，保留三十五个有效案例。针对定性政策文本，还内置了右侧滑出式 AI 辅助编码抽屉，支持五档量表打分、原文依据溯源，点击应用即可实时触发全流程重算。',
  '第三步是完全透明的纯前端 QCA 与 NCA 引擎。从直方图锚点校准、CE-FDH 必要条件散点图，到真值表典型归属分组，每一步过程都看得见。在组态与稳健性面板，系统自动输出 Elsevier 与 Wiley 风格的 Ragin 三线表，并内嵌顶刊级双子图复合边际分布图。无论是切换可再生能源结果变量，还是切换到经典的 Lipset 十八国基准集，都能毫秒级重算，且与 R 语言标准解完全一致。',
  '找到组态解之后，第四步将抽象的布尔路径反投回真实世界。在制度与政策协同型 H1 与政策引领追赶型 H2 之间切换，地球会以原生弧线高亮典型国家集群，并生成中文机制解读。所有成果——包括 LaTeX 三线表、三倍高清顶刊复合图、2D 地图和完整复现包，都能一键导出直接用于论文投稿。',
  '从公开政策溯源到顶刊图表交付，PoliQCA 让透明、可复现的组态研究在浏览器里一站完成。欢迎打开链接亲自体验。',
];

const TTS_HELPER = `import asyncio, json, sys
import edge_tts

async def main():
    text_path, mp3_path, words_path = sys.argv[1:4]
    text = open(text_path, 'r', encoding='utf-8').read()
    comm = edge_tts.Communicate(text, '${VOICE}', rate='${RATE}', boundary='WordBoundary')
    words = []
    with open(mp3_path, 'wb') as f:
        async for chunk in comm.stream():
            if chunk['type'] == 'audio':
                f.write(chunk['data'])
            elif chunk['type'] == 'WordBoundary':
                words.append({
                    'text': chunk['text'],
                    'offset': chunk['offset'] / 1e7,
                    'duration': chunk['duration'] / 1e7,
                })
    with open(words_path, 'w', encoding='utf-8') as f:
        json.dump(words, f, ensure_ascii=False)

asyncio.run(main())
`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
const log = (...args) => console.log(...args);

/* ------------------------------------------------------------------ */
/* 依赖与预览服务检查                                                  */
/* ------------------------------------------------------------------ */

function runCapture(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { encoding: 'utf8', ...opts });
}

function ensureTooling() {
  const ffmpeg = runCapture('ffmpeg', ['-version']);
  if (ffmpeg.status !== 0) throw new Error('未检测到 ffmpeg，请先安装并加入 PATH。');
  const ffprobe = runCapture('ffprobe', ['-version']);
  if (ffprobe.status !== 0) throw new Error('未检测到 ffprobe，请先安装并加入 PATH。');
  let tts = runCapture('python', ['-m', 'edge_tts', '--version']);
  if (tts.status !== 0) {
    log('[env] 未检测到 Python edge-tts，尝试安装…');
    const install = runCapture(
      'python',
      ['-m', 'pip', 'install', 'edge-tts', '--index-url', 'https://pypi.org/simple'],
      { stdio: 'inherit' },
    );
    if (install.status !== 0) throw new Error('edge-tts 安装失败，请手动执行 pip install edge-tts。');
    tts = runCapture('python', ['-m', 'edge_tts', '--version']);
    if (tts.status !== 0) throw new Error('edge-tts 安装后仍不可用。');
  }
  ensureChromium();
}

function ensureChromium() {
  const defaultPath = chromium.executablePath();
  if (defaultPath && fs.existsSync(defaultPath)) return;
  const base = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  if (fs.existsSync(base)) {
    const dirs = fs
      .readdirSync(base)
      .filter((name) => /^chromium-\d+$/.test(name))
      .sort()
      .reverse();
    for (const dir of dirs) {
      const candidate = path.join(base, dir, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(candidate)) return;
    }
  }
  log('[env] 未检测到 Playwright Chromium，尝试安装…');
  const install = runCapture('npx', ['playwright', 'install', 'chromium'], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: true,
  });
  if (install.status !== 0) throw new Error('Playwright Chromium 安装失败，请手动执行 npx playwright install chromium。');
}

function resolveChromiumExecutable() {
  const defaultPath = chromium.executablePath();
  if (defaultPath && fs.existsSync(defaultPath)) return undefined;
  const base = path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  if (!fs.existsSync(base)) return undefined;
  const dirs = fs
    .readdirSync(base)
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort()
    .reverse();
  for (const dir of dirs) {
    const candidate = path.join(base, dir, 'chrome-win64', 'chrome.exe');
    if (fs.existsSync(candidate)) {
      log(`[env] 使用已安装的 Chromium：${candidate}`);
      return candidate;
    }
  }
  return undefined;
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
    log('[server] 复用已运行的预览服务', PREVIEW_URL);
    return null;
  }
  log('[server] 启动生产预览服务 npm run preview -- --port 4173 …');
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
  throw new Error('预览服务未能在 40 秒内就绪（http://localhost:4173）。');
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

/* ------------------------------------------------------------------ */
/* 旁白 TTS 与精确词级时间轴                                           */
/* ------------------------------------------------------------------ */

function ffprobeDuration(file) {
  const res = runCapture('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=nw=1:nk=1',
    file,
  ]);
  if (res.status !== 0) throw new Error(`ffprobe 读取失败：${file}\n${res.stderr}`);
  const d = Number(res.stdout.trim());
  if (!Number.isFinite(d) || d <= 0) throw new Error(`无法解析音频时长：${file}`);
  return d;
}

function generateTTS() {
  const helperPath = path.join(TMP_DIR, 'tts_helper.py');
  fs.writeFileSync(helperPath, TTS_HELPER, 'utf8');
  const acts = [];
  NARRATION.forEach((text, i) => {
    const idx = i + 1;
    const textPath = path.join(TMP_DIR, `act${idx}.txt`);
    const mp3Path = path.join(TMP_DIR, `act${idx}.mp3`);
    const wordsPath = path.join(TMP_DIR, `act${idx}.words.json`);
    fs.writeFileSync(textPath, text, 'utf8');
    let ok = false;
    for (let attempt = 1; attempt <= 3 && !ok; attempt += 1) {
      const res = runCapture('python', [helperPath, textPath, mp3Path, wordsPath], { cwd: TMP_DIR });
      if (res.status === 0 && fs.existsSync(mp3Path) && fs.existsSync(wordsPath)) {
        ok = true;
      } else {
        log(`[tts] 第 ${idx} 幕合成失败（第 ${attempt} 次）：${(res.stderr || '').trim().slice(0, 200)}`);
      }
    }
    if (!ok) throw new Error(`第 ${idx} 幕旁白合成失败`);
    const duration = ffprobeDuration(mp3Path);
    const words = JSON.parse(fs.readFileSync(wordsPath, 'utf8'));
    acts.push({ index: idx, text, mp3Path, duration, words });
    log(`[tts] 第 ${idx} 幕：${duration.toFixed(2)}s，词边界 ${words.length} 个`);
  });

  // 时间线：S_i = 本幕旁白在视频中的绝对起始秒
  let cursor = LEAD_IN;
  acts.forEach((act, i) => {
    act.startAbs = cursor;
    act.gapAfter = i === acts.length - 1 ? TAIL : ACT_GAP;
    cursor += act.duration + act.gapAfter;
  });
  const total = cursor;
  log(
    `[tts] 计划总时长 ${total.toFixed(2)}s（旁白 ${acts
      .reduce((sum, a) => sum + a.duration, 0)
      .toFixed(2)}s）`,
  );
  return { acts, total };
}

/* ------------------------------------------------------------------ */
/* 字幕：按词边界精确对齐，按中文标点切分                               */
/* ------------------------------------------------------------------ */

const SPOKEN_RE = /[\p{L}\p{N}]/u;

function buildCharTimes(text, words) {
  const speech = [];
  for (const word of words) {
    const chars = Array.from(word.text || '');
    chars.forEach((ch, i) => {
      speech.push({
        ch: ch.toLowerCase(),
        t: word.offset + (word.duration * i) / Math.max(1, chars.length),
      });
    });
  }
  const times = new Array(text.length).fill(null);
  let wi = 0;
  let misses = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (!SPOKEN_RE.test(ch)) continue;
    const target = ch.toLowerCase();
    let k = wi;
    while (k < speech.length && speech[k].ch !== target && k - wi <= 8) k += 1;
    if (k < speech.length && speech[k].ch === target) {
      wi = k + 1;
      times[i] = speech[k].t;
    } else {
      misses += 1;
      times[i] = speech[Math.min(wi, speech.length - 1)]?.t ?? 0;
    }
  }
  if (!speech.length || misses > Math.max(6, text.length * 0.12)) {
    // 兜底：按字符比例均匀分布
    for (let i = 0; i < text.length; i += 1) {
      times[i] = (i / Math.max(1, text.length - 1)) * (words[words.length - 1]?.offset ?? 0);
    }
    return { times, fallback: true };
  }
  // 标点/空白继承紧随其后的发音字符时间
  let next = null;
  for (let i = text.length - 1; i >= 0; i -= 1) {
    if (times[i] != null) next = times[i];
    else times[i] = next;
  }
  let prev = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (times[i] == null) times[i] = prev;
    else prev = times[i];
  }
  return { times, fallback: false };
}

function buildCueChunks(text, maxLen = 30) {
  const breaks = new Set(['，', '。', '；', '：', '？', '！', '、']);
  const closers = new Set(['」', '』', '”', '’', '）', ')']);
  const clauses = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (breaks.has(text[i])) {
      let end = i + 1;
      while (end < text.length && closers.has(text[end])) end += 1;
      clauses.push({ start, end });
      start = end;
      i = end - 1;
    }
  }
  if (start < text.length) clauses.push({ start, end: text.length });

  const pieces = [];
  for (const clause of clauses) {
    if (!text.slice(clause.start, clause.end).trim()) continue;
    if (clause.end - clause.start <= maxLen) {
      pieces.push(clause);
    } else {
      let s = clause.start;
      while (s < clause.end) {
        if (clause.end - s <= maxLen) {
          pieces.push({ start: s, end: clause.end });
          break;
        }
        let cut = s + maxLen;
        // 长句优先在空格处换行，避免拆断英文术语；若剩余片段过短则整句同行
        let spaceCut = -1;
        for (let k = Math.min(clause.end - 1, s + maxLen + 8); k >= s + 8; k -= 1) {
          if (/\s/.test(text[k])) {
            spaceCut = k;
            break;
          }
        }
        if (spaceCut > 0) {
          cut = clause.end - spaceCut < 8 ? clause.end : spaceCut;
        }
        pieces.push({ start: s, end: cut });
        if (cut >= clause.end) break;
        s = cut;
        while (s < clause.end && /\s/.test(text[s])) s += 1;
      }
    }
  }

  const cues = [];
  let cur = null;
  for (const piece of pieces) {
    const len = text.slice(piece.start, piece.end).trim().length;
    if (cur) {
      const curRaw = text.slice(cur.start, cur.end);
      const curLen = curRaw.trim().length;
      const sentenceEnd = /[。！？；]$/u.test(curRaw.trim());
      if (sentenceEnd || curLen + len > maxLen) {
        cues.push(cur);
        cur = { ...piece };
      } else {
        cur.end = piece.end;
      }
    } else {
      cur = { ...piece };
    }
  }
  if (cur) cues.push(cur);

  return cues
    .map((cue) => {
      let s = cue.start;
      let e = cue.end;
      while (s < e && /\s/.test(text[s])) s += 1;
      while (e > s && /\s/.test(text[e - 1])) e -= 1;
      const display = text
        .slice(s, e)
        .replace(/[，。；、：]+$/u, '')
        .trim();
      return { s, e, display };
    })
    .filter((cue) => cue.display.length > 0);
}

function fmtSrtTime(sec) {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  const pad = (v, n = 2) => String(v).padStart(n, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`;
}

// 将各幕 mp3 解码为 48kHz 双声道 PCM，按时间轴直接写入一条连续旁白轨（避免 adelay + amix 的不稳定问题）
function buildNarrationPcm(acts, total) {
  const SAMPLE_RATE = 48000;
  const BYTES_PER_FRAME = 4; // s16le × 2 声道
  const totalFrames = Math.ceil(total * SAMPLE_RATE);
  const out = Buffer.alloc(totalFrames * BYTES_PER_FRAME);
  for (const act of acts) {
    const res = spawnSync(
      'ffmpeg',
      ['-v', 'error', '-i', act.mp3Path, '-ar', String(SAMPLE_RATE), '-ac', '2', '-f', 's16le', 'pipe:1'],
      { maxBuffer: 256 * 1024 * 1024 },
    );
    if (res.status !== 0) throw new Error(`第 ${act.index} 幕音频解码失败：${(res.stderr || '').toString().slice(0, 200)}`);
    const pcm = res.stdout;
    const startFrame = Math.round(act.startAbs * SAMPLE_RATE);
    const frames = Math.min(Math.floor(pcm.length / BYTES_PER_FRAME), totalFrames - startFrame);
    if (frames > 0) pcm.copy(out, startFrame * BYTES_PER_FRAME, 0, frames * BYTES_PER_FRAME);
  }
  const rawPath = path.join(TMP_DIR, 'narration.raw');
  fs.writeFileSync(rawPath, out);
  log(`[audio] 构建连续旁白轨 ${(out.length / (SAMPLE_RATE * BYTES_PER_FRAME)).toFixed(2)}s（${SAMPLE_RATE}Hz 双声道 PCM）`);
  return rawPath;
}

function buildSubtitles(acts) {
  const lines = [];
  let cueIndex = 1;
  let prevEnd = 0;
  for (const act of acts) {
    const { times } = buildCharTimes(act.text, act.words);
    act.charTimes = times;
    const cues = buildCueChunks(act.text);
    for (let i = 0; i < cues.length; i += 1) {
      const cue = cues[i];
      let firstSpoken = cue.s;
      while (firstSpoken < cue.e && !SPOKEN_RE.test(act.text[firstSpoken])) firstSpoken += 1;
      let relStart = Math.max(0, (times[firstSpoken] ?? 0) - 0.08);
      let relEnd;
      if (i < cues.length - 1) {
        const next = cues[i + 1];
        let nextSpoken = next.s;
        while (nextSpoken < next.e && !SPOKEN_RE.test(act.text[nextSpoken])) nextSpoken += 1;
        relEnd = (times[nextSpoken] ?? act.duration) - 0.05;
      } else {
        const last = act.words[act.words.length - 1];
        relEnd = Math.min(act.duration - 0.05, (last?.offset ?? 0) + (last?.duration ?? 0) + 0.25);
      }
      if (relEnd <= relStart + 0.25) relEnd = Math.min(act.duration, relStart + 0.8);
      let absStart = act.startAbs + relStart;
      let absEnd = act.startAbs + relEnd;
      if (absStart < prevEnd + 0.02) absStart = prevEnd + 0.02;
      if (absEnd <= absStart + 0.2) absEnd = absStart + Math.min(0.6, act.duration - relStart);
      prevEnd = absEnd;
      lines.push(
        `${cueIndex}\n${fmtSrtTime(absStart)} --> ${fmtSrtTime(absEnd)}\n${cue.display}\n`,
      );
      cueIndex += 1;
    }
  }
  const srt = lines.join('\n');
  const srtPath = path.join(TMP_DIR, 'subs.srt');
  fs.writeFileSync(srtPath, srt, 'utf8');
  log(`[subs] 生成 ${cueIndex - 1} 条字幕 → ${path.basename(srtPath)}`);
  return srtPath;
}

/* ------------------------------------------------------------------ */
/* 交互辅助                                                            */
/* ------------------------------------------------------------------ */

async function clickSafe(locator, { label = '', timeout = 3000 } = {}) {
  try {
    await locator.waitFor({ state: 'visible', timeout });
  } catch {
    // 注意：locator.evaluate 默认会等待 30s，这里必须显式设置短超时，避免拖慢整条时间轴
    try {
      await locator.evaluate((el) => el.click(), undefined, { timeout: 1000 });
      return true;
    } catch {
      log(`[warn] 点击目标未出现：${label || 'unknown'}`);
      return false;
    }
  }
  try {
    await locator.click({ timeout });
  } catch {
    try {
      await locator.click({ force: true, timeout: 1500 });
    } catch {
      try {
        await locator.evaluate((el) => el.click(), undefined, { timeout: 1500 });
      } catch {
        log(`[warn] 点击失败：${label || 'unknown'}`);
        return false;
      }
    }
  }
  return true;
}

async function domClick(locator, { label = '', timeout = 3000 } = {}) {
  try {
    await locator.waitFor({ state: 'attached', timeout });
    await locator.evaluate((el) => el.click());
    return true;
  } catch {
    log(`[warn] DOM 点击失败：${label || 'unknown'}`);
    return false;
  }
}

async function dragOnGlobe(page, from, to, durationMs, steps = 24) {
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  const stepMs = durationMs / steps;
  for (let i = 1; i <= steps; i += 1) {
    const k = i / steps;
    const ease = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    await page.mouse.move(
      from[0] + (to[0] - from[0]) * ease,
      from[1] + (to[1] - from[1]) * ease,
    );
    await sleep(stepMs);
  }
  await page.mouse.up();
}

async function scrollPanel(page, rootSelector, options) {
  await page.evaluate(
    ({ rootSelector: rootSel, options: opt }) => {
      const root = document.querySelector(rootSel);
      if (!root) return;
      const containers = [root, ...root.querySelectorAll('div')].filter((el) => {
        if (el === root) return false;
        const style = getComputedStyle(el);
        return (
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          el.scrollHeight > el.clientHeight + 20
        );
      });
      const container = containers[0];
      if (!container) return;
      let top = opt.top ?? 0;
      if (opt.targetSelector) {
        const target = root.querySelector(opt.targetSelector);
        if (target) {
          const cRect = container.getBoundingClientRect();
          const tRect = target.getBoundingClientRect();
          top =
            container.scrollTop +
            (tRect.top - cRect.top) -
            (opt.block === 'center' ? (container.clientHeight - tRect.height) / 2 : 12);
        }
      }
      container.scrollTo({ top: Math.max(0, top), behavior: opt.smooth === false ? 'auto' : 'smooth' });
    },
    { rootSelector, options },
  );
}

async function scrollTableToCountry(page, countryName) {
  await page.evaluate((name) => {
    const step = document.querySelector('[data-ai-coding-panel]');
    const section = step?.closest('section');
    if (!section) return;
    const container = [...section.querySelectorAll('div')].find((el) => {
      const style = getComputedStyle(el);
      return (
        (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
        el.scrollHeight > el.clientHeight + 20 &&
        el.querySelector('table')
      );
    });
    if (!container) return;
    const row = [...container.querySelectorAll('tbody tr')].find((tr) =>
      tr.textContent?.includes(name),
    );
    if (!row) return;
    const cRect = container.getBoundingClientRect();
    const rRect = row.getBoundingClientRect();
    const target = container.scrollTop + (rRect.top - cRect.top) - container.clientHeight / 2 + rRect.height / 2;
    container.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
  }, countryName);
}

/* ------------------------------------------------------------------ */
/* 主流程                                                              */
/* ------------------------------------------------------------------ */

async function main() {
  ensureTooling();
  if (!fs.existsSync(FONT_FILE)) throw new Error(`缺少字幕字体文件：${FONT_FILE}`);
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.mkdirSync(path.join(TMP_DIR, 'fonts'), { recursive: true });
  fs.copyFileSync(FONT_FILE, path.join(TMP_DIR, 'fonts', path.basename(FONT_FILE)));

  const serverChild = await ensurePreviewServer();
  let browser;
  let context;
  try {
    const { acts, total } = generateTTS();
    const srtPath = buildSubtitles(acts);
    const narrationRaw = buildNarrationPcm(acts, total);

    // 绝对时间轴辅助（相对视频 t0）
    const abs = (actIdx, phrase, offset = 0) => {
      const act = acts[actIdx];
      const idx = act.text.indexOf(phrase);
      if (idx < 0) throw new Error(`第 ${actIdx + 1} 幕未找到锚点短语：${phrase}`);
      let spoken = idx;
      while (spoken < act.text.length && !SPOKEN_RE.test(act.text[spoken])) spoken += 1;
      return act.startAbs + (act.charTimes[spoken] ?? 0) + offset;
    };
    const actEnd = (actIdx) => acts[actIdx].startAbs + acts[actIdx].duration + acts[actIdx].gapAfter;
    void srtPath;

    log('[record] 启动有头 Chromium（GPU 渲染）…');
    const executablePath = resolveChromiumExecutable();
    browser = await chromium.launch({
      headless: false,
      executablePath,
      args: [
        '--use-gl=angle',
        '--use-angle=d3d11',
        '--ignore-gpu-blocklist',
        '--enable-webgl',
        '--enable-gpu-rasterization',
        '--autoplay-policy=no-user-gesture-required',
        '--hide-scrollbars',
        `--force-device-scale-factor=${DEVICE_SCALE}`,
      ],
    });
    const launchWall = Date.now();
    context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: DEVICE_SCALE,
      locale: 'zh-CN',
    });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    // 真实浏览器窗口缩到屏幕范围内（2K 画面由设备模拟渲染），避免窗口超出屏幕后系统改写其合成表面尺寸
    try {
      const { windowId } = await cdp.send('Browser.getWindowForTarget');
      await cdp.send('Browser.setWindowBounds', {
        windowId,
        bounds: { left: 0, top: 0, width: 1000, height: 560, windowState: 'normal' },
      });
    } catch (err) {
      log(`[warn] 约束浏览器窗口尺寸失败（忽略）：${err.message}`);
    }
    // 以页面创建完成作为录制时间轴零点，避免把上下文初始化耗时算进开场
    const t0 = Date.now();
    log(`[record] 页面初始化耗时 ${t0 - launchWall} ms`);

    // 使用 CDP screencast 逐帧抓取无损 PNG（2560×1440 原生像素），替代低码率 recordVideo
    const framesDir = path.join(TMP_DIR, 'frames');
    fs.mkdirSync(framesDir, { recursive: true });
    const captured = [];
    let lastHash = '';
    let frameSeq = 0;
    let firstFrameTs = null;
    let epochAdjust = 0;
    let frameCaptureActive = true;
    let skippedBadFrames = 0;
    let recoveringSurface = false;
    let badFrameLogged = false;
    const dimStats = new Map();
    const EXPECTED_DIMS = `${OUTPUT.width}x${OUTPUT.height}`;
    const parsePngDims = (buf) => {
      if (buf.length < 24 || buf.toString('ascii', 1, 4) !== 'PNG') return 'invalid';
      return `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`;
    };
    const startScreencast = () =>
      cdp.send('Page.startScreencast', {
        format: 'png',
        maxWidth: OUTPUT.width,
        maxHeight: OUTPUT.height,
        everyNthFrame: 1,
      });
    const recoverSurface = async () => {
      try {
        await cdp.send('Page.stopScreencast').catch(() => {});
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width: VIEWPORT.width,
          height: VIEWPORT.height,
          deviceScaleFactor: DEVICE_SCALE,
          mobile: false,
          screenWidth: VIEWPORT.width,
          screenHeight: VIEWPORT.height,
        });
        await sleep(140);
        await startScreencast();
        log('[warn] 已重置抓帧渲染表面，继续无损抓帧');
      } catch (err) {
        log(`[warn] 重置抓帧渲染表面失败：${err.message}`);
      } finally {
        recoveringSurface = false;
      }
    };
    await cdp.send('Page.enable');
    cdp.on('Page.screencastFrame', (ev) => {
      const buf = Buffer.from(ev.data, 'base64');
      if (!frameCaptureActive) {
        cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {});
        return;
      }
      const dims = parsePngDims(buf);
      dimStats.set(dims, (dimStats.get(dims) || 0) + 1);
      if (dims !== EXPECTED_DIMS) {
        // Chrome 偶尔会在窗口表面变化时输出高度不同的帧；绝不能让 ffmpeg 把它拉伸成 18:9，直接丢弃并重置表面
        skippedBadFrames += 1;
        if (!badFrameLogged) {
          badFrameLogged = true;
          log(`[warn] 捕获到异常尺寸帧 ${dims}（期望 ${EXPECTED_DIMS}），已丢弃并触发抓帧表面重置`);
        }
        cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {});
        if (!recoveringSurface) {
          recoveringSurface = true;
          void recoverSurface();
        }
        return;
      }
      const hash = crypto.createHash('md5').update(buf).digest('hex');
      const ts = ev.metadata.timestamp;
      if (firstFrameTs === null) {
        firstFrameTs = ts;
        const now = Date.now() / 1000;
        // 正常为 Unix 纪元秒；若不是则用首帧到达时间校准
        epochAdjust = Math.abs(now - ts) > 10 ? now - ts : 0;
      }
      if (hash !== lastHash) {
        lastHash = hash;
        const file = `f_${String(frameSeq).padStart(6, '0')}.png`;
        fs.writeFileSync(path.join(framesDir, file), buf);
        captured.push({ ts, wall: ts + epochAdjust, rel: ts + epochAdjust - t0 / 1000, file });
        frameSeq += 1;
      }
      cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {});
    });
    await startScreencast();

    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));

    const waitUntil = async (sec) => {
      const target = t0 + sec * 1000;
      const ms = target - Date.now();
      if (ms > 0) await sleep(ms);
    };
    let markCount = 0;
    const mark = (label) => {
      const rel = (Date.now() - t0) / 1000;
      markCount += 1;
      log(`  [${rel.toFixed(2).padStart(6)}s] ${label}`);
    };
    const stepButton = (symbol) =>
      page.locator('nav[aria-label="分析流程"] button').filter({ hasText: symbol });
    const metricSelect = page.locator('select[aria-label="切换地球着色指标"]');
    const datasetSelect = page.locator('select[aria-label="切换数据集"]');
    const qcaRoot = page.locator('[data-qca-workflow]');
    const pathPanelRoot = page.locator('[data-path-projection-panel]');

    log('[record] 载入首页…');
    await page.goto(PREVIEW_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-globe-render-mode]', { timeout: 15000 });
    await page.waitForTimeout(400);
    const renderInfo = await page.evaluate(() => {
      const host = document.querySelector('[data-globe-render-mode]');
      const canvas = host?.querySelector('canvas');
      const gl = canvas?.getContext('webgl2') || canvas?.getContext('webgl');
      let renderer = '';
      if (gl) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      }
      return { mode: host?.getAttribute('data-globe-render-mode'), renderer };
    });
    log(`[record] 地球渲染模式：${renderInfo.mode}（${renderInfo.renderer || 'n/a'}）`);
    if (renderInfo.mode !== 'webgl') log('[warn] 未启用 WebGL，已降级为 2D 地图。');
    if (Date.now() - t0 > LEAD_IN * 1000) {
      log(`[warn] 页面载入耗时 ${((Date.now() - t0) / 1000).toFixed(2)}s，超过开场留白。`);
    }

    /* ============================ 第 1 幕 ============================ */
    log('[act 1] 开场与步骤 ① 政策地球');
    await waitUntil(acts[0].startAbs + 1.6);
    mark('缓慢拖动旋转 3D 地球（右旋）');
    await dragOnGlobe(page, [542, 449], [756, 420], 1900, 28);
    await waitUntil(acts[0].startAbs + 4.0);
    mark('缓慢拖动旋转 3D 地球（回旋）');
    await dragOnGlobe(page, [756, 449], [649, 432], 1200, 20);

    await waitUntil(abs(0, '第一步', 0.35));
    mark('缓慢拖动旋转 3D 地球（轻旋至欧洲）');
    await dragOnGlobe(page, [660, 443], [613, 434], 1800, 24);

    await waitUntil(abs(0, '全球三十六个经济体', 0.05));
    mark('底栏指标 Y → X1');
    await metricSelect.selectOption('rd_gdp');
    await sleep(2200);
    mark('底栏指标 X1 → Y');
    await metricSelect.selectOption('carbon_productivity');
    await sleep(1100);

    await waitUntil(abs(0, '点击', 0.05));
    mark('点击瑞典节点，打开右侧详情卡');
    const swedenLabel = page.locator('button.globe-label').filter({ hasText: '瑞典' });
    // 密集视图下标签可能互相重叠，直接触发瑞典节点的 click，避免误点到邻近国家
    await domClick(swedenLabel, { label: '瑞典节点' });
    await page.waitForSelector('aside[aria-label*="瑞典"]', { timeout: 4000 }).catch(() => {});
    await sleep(3300);
    mark('关闭详情卡');
    const drawerCloseBtn = page.locator('aside button[aria-label="关闭国家详情"]').first();
    if (await drawerCloseBtn.count()) {
      await clickSafe(drawerCloseBtn, { label: '关闭国家详情' });
    }
    await sleep(250);

    await waitUntil(abs(0, '并支持', 0.05));
    mark('切换 2D 展平');
    await clickSafe(page.locator('button[title="2D 展平（COBE flatten）"]'));
    await sleep(2000);
    mark('切回 3D 地球');
    await clickSafe(page.locator('button[title="3D 地球"]'));
    await waitUntil(actEnd(0) - 0.05);

    /* ============================ 第 2 幕 ============================ */
    log('[act 2] 步骤 ② 清洗编码与 AI 离线示例');
    await waitUntil(acts[1].startAbs + 0.4);
    mark('切到步骤 ② 清洗编码');
    await clickSafe(stepButton('②'));
    await sleep(400);

    await waitUntil(abs(1, '一键切换', 0.1));
    mark('切换「剔除含缺失国家」');
    await clickSafe(page.locator('button', { hasText: '剔除含缺失国家' }).first());
    await sleep(3800);

    await waitUntil(abs(1, '内置', 0.05));
    mark('展开右侧 AI 编码抽屉（瑞典离线示例）');
    await clickSafe(page.locator('[data-offline-example="SWE"]'));
    await sleep(2200);

    await waitUntil(abs(1, '支持', 0.05));
    mark('点击「中国 · CHN」离线示例');
    await clickSafe(page.locator('[data-offline-example="CHN"]'));
    await sleep(1800);
    mark('滚动样本表定位中国行');
    await scrollTableToCountry(page, '中国').catch(() => {});
    await sleep(700);

    await waitUntil(abs(1, '点击应用', 0.15));
    mark('点击「应用到样本表」');
    await clickSafe(page.locator('[data-ai-apply]'));
    await sleep(1600);
    mark('点击「重置试用」');
    await clickSafe(page.locator('[data-ai-reset]'));
    await sleep(900);
    mark('收起 AI 抽屉');
    await clickSafe(page.locator('[data-ai-drawer-close]'));
    await waitUntil(actEnd(1) - 0.05);

    /* ============================ 第 3 幕 ============================ */
    log('[act 3] 步骤 ③ QCA 组态、顶刊复合图与 Lipset 校验');
    await waitUntil(acts[2].startAbs + 0.4);
    mark('切到步骤 ③ QCA 组态');
    await clickSafe(stepButton('③'));
    await sleep(500);

    await waitUntil(abs(2, '直方图', 0.05));
    mark('子页：变量校准');
    await clickSafe(page.locator('[data-qca-tab="1"]'));
    await sleep(200);

    await waitUntil(abs(2, '必要条件', 0.05));
    mark('子页：必要条件与 NCA');
    await clickSafe(page.locator('[data-qca-tab="2"]'));
    await sleep(200);

    await waitUntil(abs(2, '典型归属', 0.0));
    mark('子页：真值表');
    await clickSafe(page.locator('[data-qca-tab="3"]'));
    await sleep(650);
    mark('展开真值表第一行典型归属案例');
    await clickSafe(qcaRoot.locator('[data-truth-row]').first());
    await sleep(300);

    await waitUntil(abs(2, '组态', 0.0));
    mark('子页：组态与稳健性');
    await clickSafe(page.locator('[data-qca-tab="4"]'));
    await sleep(800);
    mark('平滑滚动至 Ragin 三线表');
    await scrollPanel(page, '[data-qca-workflow]', { top: 232 });
    await waitUntil(abs(2, '内嵌', 0.0));
    mark('滚动至内嵌顶刊复合边际分布图');
    await scrollPanel(page, '[data-qca-workflow]', {
      targetSelector: '[data-composite-figure-card]',
      block: 'center',
    });
    await sleep(600);

    await waitUntil(abs(2, '无论是', 0.12));
    mark('滚回顶部并切换结果变量 Y2');
    await scrollPanel(page, '[data-qca-workflow]', { top: 0 });
    await sleep(450);
    await clickSafe(page.locator('[data-qca-tab="1"]'));
    await sleep(500);
    await clickSafe(page.locator('[data-outcome-option="renewable_share"]'));
    await sleep(1700);

    mark('切换数据集：Lipset 校验集（18 国）');
    await datasetSelect.selectOption('lipset');
    await sleep(750);
    await clickSafe(page.locator('[data-qca-tab="4"]'));
    await sleep(600);
    mark('滚动展示 Lipset 基准解的 Consistency 1.000');
    await scrollPanel(page, '[data-qca-workflow]', { top: 330 });
    await sleep(3500);
    mark('切回全球 36 国数据集');
    await datasetSelect.selectOption('global');
    await sleep(750);
    await clickSafe(page.locator('[data-qca-tab="4"]'));
    await waitUntil(actEnd(2) - 0.05);

    /* ============================ 第 4 幕 ============================ */
    log('[act 4] 步骤 ④ 路径反投与论文级导出');
    await waitUntil(abs(3, '第四步', 0.0));
    mark('切到步骤 ④ 路径反投');
    await clickSafe(stepButton('④'));
    await sleep(800);

    await waitUntil(abs(3, '制度', 0.2));
    mark('选择 H1 制度与政策协同型');
    await clickSafe(page.locator('[data-path-card="H1"]'));
    await sleep(1100);
    mark('滚动查看中文机制解读卡');
    await scrollPanel(page, '[data-path-projection-panel]', {
      targetSelector: '[data-mechanism-card]',
      block: 'start',
    });
    await sleep(3300);

    mark('滚回顶部并切换到 H2 政策引领追赶型');
    await scrollPanel(page, '[data-path-projection-panel]', { top: 0 });
    await sleep(450);
    await clickSafe(page.locator('[data-path-card="H2"]'));
    await sleep(1700);
    mark('点击 H2 典型案例，联动地球聚焦');
    const h2Case = pathPanelRoot.locator('[data-country-case]').first();
    try {
      await h2Case.scrollIntoViewIfNeeded({ timeout: 1500 });
      await h2Case.click({ position: { x: 36, y: 18 }, timeout: 2500 });
    } catch {
      await h2Case.evaluate((el) => el.click());
    }
    await sleep(2100);
    mark('查看 H2 机制解读');
    await scrollPanel(page, '[data-path-projection-panel]', {
      targetSelector: '[data-mechanism-card]',
      block: 'start',
    });
    await sleep(1800);

    mark('滚回顶部，打开「导出论文素材」下拉菜单');
    await scrollPanel(page, '[data-path-projection-panel]', { top: 0 });
    await sleep(450);
    await clickSafe(page.locator('[data-export-menu-toggle]'));
    await sleep(1900);
    mark('打开「顶刊复合图」预览弹窗');
    await clickSafe(page.locator('[data-export-composite]'));
    await sleep(2600);
    mark('关闭预览弹窗');
    await clickSafe(page.locator('[data-composite-preview] button[aria-label="关闭复合图预览"]'));
    await waitUntil(actEnd(3) - 0.05);

    /* ============================ 第 5 幕 ============================ */
    log('[act 5] 收尾');
    await waitUntil(acts[4].startAbs + 0.35);
    mark('切回步骤 ① 政策地球全景');
    await clickSafe(stepButton('①'));
    await sleep(500);
    const openDrawerClose = page.locator('aside button[aria-label="关闭国家详情"]');
    if (await openDrawerClose.count()) {
      mark('收起典型案例详情卡，恢复地球全景');
      await clickSafe(openDrawerClose);
    }
    await waitUntil(acts[4].startAbs + 1.5);
    mark('全景缓慢微旋');
    await dragOnGlobe(page, [622, 449], [684, 437], 3200, 32);
    await waitUntil(total - 0.05);

    log('[record] 录制结束，停止无损抓帧…');
    frameCaptureActive = false;
    await cdp.send('Page.stopScreencast').catch(() => {});
    await sleep(150);
    log(
      `[record] 抓帧尺寸统计：${[...dimStats.entries()].map(([d, n]) => `${d}×${n}`).join(', ')}${
        skippedBadFrames ? `；已丢弃异常帧 ${skippedBadFrames} 帧` : ''
      }`,
    );
    await page.close();
    await context.close();
    context = null;
    await browser.close();
    browser = null;

    if (errors.length) log('[warn] 页面报错：', errors.slice(0, 5).join(' | '));
    const sortedFrames = [...captured].filter((f) => f.rel <= total + 0.2).sort((a, b) => a.rel - b.rel);
    if (!sortedFrames.length) throw new Error('CDP 未捕获到任何画面帧');
    log(
      `[record] 捕获有效画面 ${sortedFrames.length} 帧（PNG ${OUTPUT.width}×${OUTPUT.height}，时间范围 ${sortedFrames[0].rel.toFixed(2)}s ~ ${sortedFrames[sortedFrames.length - 1].rel.toFixed(2)}s）`,
    );

    // 将变帧率无损 PNG 按 30fps 对齐成帧序列（硬链接复用，避免重复占盘）
    const seqDir = path.join(TMP_DIR, 'seq');
    fs.mkdirSync(seqDir, { recursive: true });
    const seqCount = Math.ceil(total * FPS) + 2;
    let frameCursor = 0;
    let linked = 0;
    for (let k = 0; k < seqCount; k += 1) {
      const target = k / FPS;
      while (
        frameCursor + 1 < sortedFrames.length &&
        sortedFrames[frameCursor + 1].rel <= target + 0.002
      ) {
        frameCursor += 1;
      }
      const src = path.join(framesDir, sortedFrames[frameCursor].file);
      const dst = path.join(seqDir, `seq_${String(k).padStart(6, '0')}.png`);
      try {
        fs.linkSync(src, dst);
      } catch {
        fs.copyFileSync(src, dst);
      }
      linked += 1;
    }
    log(`[record] 已对齐 ${linked} 帧 @${FPS}fps`);

    /* ============================ ffmpeg 合成 ============================ */
    log('[ffmpeg] 无损帧序列 → 2560×1440 / 30fps / H.264 CRF15 / AAC 192k / 烧录描边字幕…');
    const fadeStart = Math.max(0, total - 1.0);
    const style = [
      `FontName=${FONT_NAME}`,
      'FontSize=14',
      'PrimaryColour=&H00FFFFFF',
      'OutlineColour=&H00161616',
      'BackColour=&H00000000',
      'BorderStyle=1',
      'Outline=0.85',
      'Shadow=0.4',
      'Alignment=2',
      'MarginV=28',
    ].join(',');
    const inputs = [
      '-framerate',
      String(FPS),
      '-start_number',
      '0',
      '-i',
      'seq/seq_%06d.png',
      '-f',
      's16le',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-i',
      'narration.raw',
    ];
    const filters = [
      `[0:v]subtitles=subs.srt:charenc=UTF-8:fontsdir=fonts:force_style='${style}',fade=t=out:st=${fadeStart.toFixed(3)}:d=1.0,format=yuv420p[v]`,
      `[1:a]volume=7.5dB,alimiter=limit=0.89:attack=5:release=100,apad,atrim=0:${total.toFixed(3)},asetpts=N/SR/TB[a]`,
    ];

    const args = [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-stats',
      ...inputs,
      '-filter_complex',
      filters.join(';'),
      '-map',
      '[v]',
      '-map',
      '[a]',
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '15',
      '-pix_fmt',
      'yuv420p',
      '-profile:v',
      'high',
      '-level',
      '5.0',
      '-x264-params',
      'keyint=60:min-keyint=30',
      '-r',
      String(FPS),
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-movflags',
      '+faststart',
      '-t',
      total.toFixed(3),
      OUT_FILE,
    ];
    void narrationRaw;
    const render = spawnSync('ffmpeg', args, { cwd: TMP_DIR, stdio: 'inherit' });
    if (render.status !== 0) throw new Error('ffmpeg 合成失败');

    const finalDuration = ffprobeDuration(OUT_FILE);
    const sizeMb = fs.statSync(OUT_FILE).size / (1024 * 1024);
    log(
      `[done] 输出：${OUT_FILE}\n       时长 ${finalDuration.toFixed(2)}s（计划 ${total.toFixed(2)}s）· ${sizeMb.toFixed(2)} MB`,
    );
  } finally {
    if (context) {
      try {
        await context.close();
      } catch {
        // ignore
      }
    }
    if (browser) {
      try {
        await browser.close();
      } catch {
        // ignore
      }
    }
    stopServer(serverChild);
    if (!process.env.KEEP_DEMO_TMP) {
      fs.rmSync(TMP_DIR, { recursive: true, force: true });
    } else {
      log(`[tmp] 已保留临时目录：${TMP_DIR}`);
    }
  }
}

main().catch((err) => {
  console.error('[error]', err?.stack || err);
  process.exit(1);
});

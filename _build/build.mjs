import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { getRadarData } from './data.mjs';
import { renderShell } from './layout.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const OUTPUT_JSON = path.join(DATA_DIR, 'radar.json');
const FEATURED_JSON = path.join(DATA_DIR, 'featured.json');
const OUTPUT_HTML = path.join(ROOT_DIR, 'index.html');

const VALID_FEATURED_LAYOUTS = new Set([
  'diptych-centered',
  'triptych-equal',
  'triptych-staggered',
  'diptych-bleed',
  'solo-editorial'
]);

function inspectFeaturedConfig() {
  if (!fs.existsSync(FEATURED_JSON)) {
    return { exists: false, hash: '', rows: 0, items: 0 };
  }
  const raw = fs.readFileSync(FEATURED_JSON, 'utf-8');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`data/featured.json JSON 语法错误：${err.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.rows)) {
    throw new Error('data/featured.json 必须包含顶层 "rows" 数组');
  }
  let itemCount = 0;
  for (const [idx, row] of parsed.rows.entries()) {
    if (!row || typeof row !== 'object' || !Array.isArray(row.items)) {
      throw new Error(`data/featured.json rows[${idx}] 必须包含 "items" 数组`);
    }
    if (row.layout && !VALID_FEATURED_LAYOUTS.has(row.layout)) {
      console.warn(`⚠️  data/featured.json rows[${idx}] 使用了非预设版式 "${row.layout}"，前端将按默认版式回退`);
    }
    itemCount += row.items.length;
  }
  return {
    exists: true,
    hash: crypto.createHash('sha256').update(raw).digest('hex').slice(0, 8),
    rows: parsed.rows.length,
    items: itemCount
  };
}

const kb = (n) => (n / 1024).toFixed(1) + ' KB';

function fileHash(filePath) {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').slice(0, 8);
  } catch {
    return 'v2';
  }
}

function writeAtomic(targetPath, content) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmp = targetPath + '.tmp';
  fs.writeFileSync(tmp, content, 'utf-8');
  fs.renameSync(tmp, targetPath);
}

export function buildSite() {
  console.log('📦 正在构建 Sonic Radar v2（数据/视图分离）...');
  const t0 = Date.now();

  const { entries, sources, genres, bookmarks, cache } = getRadarData();

  if (!entries.length) {
    console.error('❌ 没有可用条目（cache.json 为空或全部信源失败）。为保证线上不出现空白页，本次不覆盖产物。');
    process.exitCode = 1;
    return null;
  }

  const releases = entries.filter((e) => e.itemType === 'release');
  const live = entries.filter((e) => e.itemType === 'live');
  const editorial = entries.filter((e) => e.itemType !== 'release' && e.itemType !== 'live');
  const playable = entries.filter((e) => e.hasMusicAudio);
  const new48h = entries.filter((e) => e.isNew);
  const consensus = entries.filter((e) => e.sourceCount > 1);
  const rated = entries.filter((e) => Boolean(e.scores));

  const meta = {
    version: 3,
    updatedAt: cache.meta?.updatedAt || new Date().toISOString(),
    generatedAt: new Date().toISOString(),
    okSources: sources.filter((s) => s.ok === true).length,
    totalSources: sources.length,
    totalEntries: entries.length,
    counts: {
      releases: releases.length,
      live: live.length,
      editorial: editorial.length,
      playable: playable.length,
      new48h: new48h.length,
      consensus: consensus.length,
      rated: rated.length,
      sinophone: entries.filter((e) => e.region === 'sinophone').length
    }
  };

  // 输出精简前端数据 JSON（去掉冗余字段，省带宽）
  const publicEntries = entries.map((e) => ({
    id: e.id,
    title: e.title,
    artist: e.artist,
    artistConfidence: e.artistConfidence,
    label: e.label || undefined,
    releaseDate: e.releaseDate,
    firstSeenAt: e.firstSeenAt,
    isNew: e.isNew || undefined,
    isFresh: e.isFresh || undefined,
    region: e.region,
    category: e.category,
    itemType: e.itemType,
    itemTypeLabel: e.itemTypeLabel,
    genres: e.genres,
    summary: e.summary || undefined,
    coverArt: e.coverArt || undefined,
    coverGradient: e.coverArt ? undefined : e.coverGradient,
    audioSrc: e.audioSrc || undefined,
    previewTrack: e.previewTrack || undefined,
    embedId: e.embedId || undefined,
    embedKind: e.embedKind || undefined,
    appleUrl: e.appleUrl || undefined,
    scores: e.scores || undefined,
    sourceCount: e.sourceCount,
    primarySourceId: e.primarySourceId,
    sources: e.sources,
    originalUrl: e.originalUrl,
    hasMusicAudio: e.hasMusicAudio || undefined,
    hasAnyPlayable: e.hasAnyPlayable || undefined
  }));

  const jsonString = JSON.stringify({
    meta,
    sources,
    genres,
    bookmarks,
    entries: publicEntries
  });

  writeAtomic(OUTPUT_JSON, jsonString);

  const featuredInfo = inspectFeaturedConfig();
  const cssHash = fileHash(path.join(ROOT_DIR, 'assets', 'css', 'style.css'));
  const jsHash = fileHash(path.join(ROOT_DIR, 'assets', 'js', 'app.js'));
  const htmlContent = renderShell({ cssHash, jsHash, featuredHash: featuredInfo.hash, meta });
  writeAtomic(OUTPUT_HTML, htmlContent);

  const jsonGz = zlib.gzipSync(jsonString).length;
  const htmlBytes = Buffer.byteLength(htmlContent, 'utf-8');

  console.log(
    `✅ 构建成功！共 ${entries.length} 条（发行 ${releases.length} / 现场与电台 ${live.length} / 专栏 ${editorial.length}）` +
    ` · 华语 ${meta.counts.sinophone} · 可直听音乐 ${playable.length} · 新上榜 ${new48h.length} · 已评分 ${rated.length}`
  );
  if (featuredInfo.exists) {
    console.log(`   data/featured.json: 校验通过（${featuredInfo.rows} 组展幅 · ${featuredInfo.items} 件策展，hash ${featuredInfo.hash}，构建不改写）`);
  }
  console.log(
    `   data/radar.json: ${kb(Buffer.byteLength(jsonString, 'utf-8'))} (gzip ${kb(jsonGz)})` +
    ` · index.html: ${kb(htmlBytes)} · 耗时 ${Date.now() - t0}ms`
  );
  return entries.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildSite();
}

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SOURCES, FETCH_POLICY } from './sources.mjs';
import {
  CACHE_FILE,
  CACHE_VERSION,
  readCache,
  extractArtistAndTitle,
  normKey,
  previewLookupKey
} from './data.mjs';

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.7',
  'Accept-Language': 'en-US,en;q=0.9,zh-TW;q=0.8,zh-CN;q=0.7',
  'Cache-Control': 'no-cache',
  Pragma: 'no-cache'
};

/* ------------------------------------------------------------------ *
 * HTML 实体解码与标签清理
 * ------------------------------------------------------------------ */

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  hellip: '\u2026', mdash: '\u2014', ndash: '\u2013', lsquo: '\u2018',
  rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d', bull: '\u2022',
  middot: '\u00b7', times: '\u00d7', eacute: '\u00e9', egrave: '\u00e8',
  ouml: '\u00f6', uuml: '\u00fc', auml: '\u00e4', aacute: '\u00e1',
  iacute: '\u00ed', oacute: '\u00f3', uacute: '\u00fa', ntilde: '\u00f1',
  ccedil: '\u00e7', aring: '\u00e5', oslash: '\u00f8', szlig: '\u00df',
  deg: '\u00b0', copy: '\u00a9', reg: '\u00ae', trade: '\u2122',
  euro: '\u20ac', pound: '\u00a3', yen: '\u00a5'
};

function safeCodePoint(code) {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return '';
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
}

export function decodeEntities(input = '') {
  if (!input) return '';
  return String(input)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => safeCodePoint(parseInt(dec, 10)))
    .replace(/&([a-z]+);/gi, (m, name) => NAMED_ENTITIES[name.toLowerCase()] ?? m);
}

export function stripHtml(input = '') {
  return decodeEntities(String(input).replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function parsePubDate(raw, fallback = null) {
  if (!raw) return fallback;
  const d = new Date(String(raw).trim());
  if (Number.isNaN(d.getTime())) return fallback;
  const y = d.getUTCFullYear();
  if (y < 2000 || y > 2100) return fallback;
  return d.toISOString().slice(0, 10);
}

const today = () => new Date().toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ *
 * 零依赖 RSS / Atom / Podcast 解析器
 * ------------------------------------------------------------------ */

export function parseRssXml(xmlString, sourceId = '', itemLimit = FETCH_POLICY.itemLimit) {
  const blocks = xmlString.match(/<item[\s\S]*?<\/item>/gi) || xmlString.match(/<entry[\s\S]*?<\/entry>/gi) || [];
  const items = [];

  for (const block of blocks) {
    const getTag = (...tags) => {
      for (const tag of tags) {
        const re = new RegExp(`<${tag.replace(':', '\\:')}[^>]*>([\\s\\S]*?)<\\/${tag.replace(':', '\\:')}>`, 'i');
        const m = block.match(re);
        if (m) return m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1').trim();
      }
      return '';
    };

    const getAttr = (tagStr, name) => (tagStr.match(new RegExp(`\\s${name}=["']([^"']+)["']`, 'i')) || [])[1] || '';

    const attr = (tag, name) => {
      const m = block.match(new RegExp(`<${tag.replace(':', '\\:')}[^>]*\\s${name}=["']([^"']+)["']`, 'i'));
      return m ? m[1] : '';
    };

    const getLink = () => {
      const href =
        block.match(/<link[^>]+rel=["']alternate["'][^>]*href=["']([^"']+)["']/i) ||
        block.match(/<link[^>]+href=["']([^"']+)["']/i);
      if (href) return decodeEntities(href[1]).trim();
      return stripHtml(getTag('link'));
    };

    const categories = [...block.matchAll(/<category[^>]*>([\s\S]*?)<\/category>/gi)]
      .map((m) => stripHtml(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')))
      .filter(Boolean);

    const rawBody = getTag('content:encoded', 'content', 'description', 'summary', 'media:description');
    const description = stripHtml(rawBody);
    const link = getLink();
    const guid = stripHtml(getTag('guid', 'id')) || link;

    // YouTube 视频 ID：支持 YouTube Atom，也支持文章正文内嵌的 MV / 现场 iframe
    let ytId =
      stripHtml(getTag('yt:videoId')) ||
      (link.match(/[?&]v=([A-Za-z0-9_-]{11})/) || [])[1] ||
      '';
    if (!ytId && rawBody) {
      const mEmbed = rawBody.match(/(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=)|youtu\.be\/)([A-Za-z0-9_-]{11})/i);
      if (mEmbed) ytId = mEmbed[1];
    }

    // 遍历所有 <enclosure>，分别提取音频与图片
    const enclosures = block.match(/<enclosure[^>]+>/gi) || [];
    let audioSrc = '';
    let encImage = '';
    for (const enc of enclosures) {
      const u = decodeEntities(getAttr(enc, 'url')).trim();
      const t = getAttr(enc, 'type').toLowerCase();
      if (!u) continue;
      if (!audioSrc && (t.startsWith('audio/') || /\.(mp3|m4a|ogg|aac)(\?|$)/i.test(u))) audioSrc = u;
      if (!encImage && t.startsWith('image/')) encImage = u;
    }

    // 封面解析（按可靠度排序）
    let imageUrl =
      attr('media:thumbnail', 'url') ||
      attr('itunes:image', 'href') ||
      encImage ||
      '';
    if (!imageUrl) {
      const mcTags = block.match(/<media:content[^>]+>/gi) || [];
      for (const mc of mcTags) {
        const u = getAttr(mc, 'url');
        const medium = getAttr(mc, 'medium').toLowerCase();
        const type = getAttr(mc, 'type').toLowerCase();
        if (u && (medium === 'image' || type.startsWith('image/') || /\.(jpg|jpeg|png|webp)(\?|$)/i.test(u))) {
          imageUrl = u;
          break;
        }
      }
    }
    if (!imageUrl && ytId) imageUrl = `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
    if (!imageUrl) {
      const imgTags = (rawBody || block).match(/<img[^>]+src=["']([^"']+)["']/gi) || [];
      for (const t of imgTags) {
        const src = (t.match(/src=["']([^"']+)["']/) || [])[1] || '';
        if (/^https?:/.test(src) && !/feedburner|feeds\.|pixel|1x1|spacer|doubleclick|stat\.|gravatar/i.test(src)) {
          imageUrl = src;
          break;
        }
      }
    }
    imageUrl = decodeEntities(imageUrl).trim();
    if (imageUrl.startsWith('//')) imageUrl = 'https:' + imageUrl;

    const rawTitle = getTag('title');
    if (!rawTitle) continue;

    items.push({
      guid,
      title: stripHtml(rawTitle),
      link,
      imageUrl,
      embedId: ytId,
      audioSrc,
      pubDate: parsePubDate(getTag('pubDate', 'published', 'updated', 'dc:date')),
      description,
      categories,
      author: stripHtml(getTag('dc:creator', 'author'))
    });
  }

  for (const it of items) if (!it.pubDate) it.pubDate = today();

  return items.slice(0, itemLimit);
}

/* ------------------------------------------------------------------ *
 * 带重试的 HTTP 抓取
 * ------------------------------------------------------------------ */

async function fetchWithRetry(url, { retries = FETCH_POLICY.retries, timeoutMs = FETCH_POLICY.timeoutMs, accept } = {}) {
  let lastErr;
  let attempts = 0;
  const headers = accept ? { ...BROWSER_HEADERS, Accept: accept } : BROWSER_HEADERS;
  for (let i = 0; i <= retries; i++) {
    attempts = i + 1;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { headers, signal: controller.signal, redirect: 'follow' });
      clearTimeout(timer);
      if (res.status === 403 || res.status === 404 || res.status === 410) {
        return { attempts, status: res.status, text: '', permanent: true };
      }
      if (res.status === 429 || res.status >= 500) {
        const body = await res.text().catch(() => '');
        lastErr = new Error(`HTTP ${res.status}`);
        if (i === retries) return { attempts, status: res.status, text: body, permanent: false };
        await sleep(FETCH_POLICY.backoffMs * 2 ** i);
        continue;
      }
      const text = await res.text();
      return { attempts, status: res.status, text, permanent: false };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (i === retries) break;
      await sleep(FETCH_POLICY.backoffMs * 2 ** i);
    }
  }
  throw new Error(`${lastErr?.message || 'fetch failed'} (已重试 ${attempts} 次)`);
}

function writeCacheAtomic(data) {
  const tmp = CACHE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, CACHE_FILE);
}

/* ------------------------------------------------------------------ *
 * Pitchfork 单次详情页精修：og:title + 真实分数/BNM/流派/厂牌
 * ------------------------------------------------------------------ */

export function parsePitchforkPage(html = '') {
  const og = (html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i) || [])[1];
  let artist = '';
  let album = '';
  if (og) {
    const sep = og.indexOf(': ');
    if (sep > 0) {
      artist = decodeEntities(og.slice(0, sep)).trim();
      album = decodeEntities(og.slice(sep + 2)).trim();
    }
  }

  let score = null;
  let bnm = false;
  let bnr = false;
  const ratingBlock = html.match(/"musicRating"\s*:\s*\{([^}]+)\}/);
  if (ratingBlock) {
    const s = ratingBlock[1].match(/"score"\s*:\s*([0-9]+(?:\.[0-9]+)?)/);
    if (s) score = Number(s[1]);
    bnm = /"isBestNewMusic"\s*:\s*true/.test(ratingBlock[1]);
    bnr = /"isBestNewReissue"\s*:\s*true/.test(ratingBlock[1]);
  }

  let genre = '';
  let label = '';
  const infoBlock = html.match(/"infoSliceFields"\s*:\s*\{([^}]+)\}/);
  if (infoBlock) {
    const g = infoBlock[1].match(/"genre"\s*:\s*"([^"]+)"/);
    const l = infoBlock[1].match(/"label"\s*:\s*"([^"]+)"/);
    if (g) genre = decodeEntities(g[1].replace(/\\u002F/gi, '/')).trim();
    if (l) label = decodeEntities(l[1].replace(/\\u002F/gi, '/')).trim();
  }

  if (!artist && score === null) return null;
  return { v: 2, artist, album, score, bnm, bnr, genre, label };
}

async function enrichPitchforkMeta(sources, prevEnrichment) {
  const enrichment = { ...prevEnrichment };
  const pending = sources.find((s) => s.sourceId === 'pitchfork_bnm')?.items || [];
  // 缺失或旧版 v1（不含 score/genre）均安排精修
  const todo = pending
    .map((i) => i.link)
    .filter((l) => l && (!enrichment[l] || enrichment[l].v !== 2))
    .slice(0, FETCH_POLICY.enrichLimit);

  if (!todo.length) return enrichment;

  console.log(`🔎 [P4K] 精修 ${todo.length} 条 Pitchfork 元数据（艺人/分数/BNM/流派，并发 ${FETCH_POLICY.enrichConcurrency}）`);
  let cursor = 0;
  let ok = 0;
  const worker = async () => {
    while (cursor < todo.length) {
      const link = todo[cursor++];
      try {
        const { status, text } = await fetchWithRetry(link, {
          retries: 1,
          timeoutMs: 12000,
          accept: 'text/html,application/xhtml+xml'
        });
        if (status !== 200) continue;
        const parsed = parsePitchforkPage(text);
        if (!parsed) continue;
        enrichment[link] = { ...(enrichment[link] || {}), ...parsed };
        ok++;
      } catch { /* 单条失败下轮自动重试 */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(FETCH_POLICY.enrichConcurrency, todo.length) }, worker));
  console.log(`🔎 [P4K] 完成 ${ok}/${todo.length} 条，累计缓存 ${Object.keys(enrichment).length} 条`);
  return enrichment;
}

/* ------------------------------------------------------------------ *
 * iTunes Search API 30 秒真实试听补全（零 Key，支持全球与华语）
 * ------------------------------------------------------------------ */

function foldAscii(s = '') {
  return String(s)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function tokensOverlap(wanted = '', candidate = '') {
  const a = foldAscii(wanted);
  const b = foldAscii(candidate);
  if (!a || !b) return false;
  if (a === b || b.includes(a) || a.includes(b)) return true;
  const aToks = a.split(' ').filter((w) => w.length >= 2);
  const bSet = new Set(b.split(' ').filter((w) => w.length >= 2));
  if (!aToks.length || !bSet.size) return false;
  const hits = aToks.filter((w) => bSet.has(w)).length;
  return hits / aToks.length >= 0.6;
}

function pickBestItunesTrack(results = [], artist = '', title = '') {
  // 优先匹配：艺人匹配 + 专辑名匹配（最适合专辑评测）
  for (const r of results) {
    if (!r.previewUrl) continue;
    if (tokensOverlap(artist, r.artistName) && tokensOverlap(title, r.collectionName || '')) return r;
  }
  // 其次匹配：艺人匹配 + 单曲名匹配（适合单曲/EP 推荐）
  for (const r of results) {
    if (!r.previewUrl) continue;
    if (tokensOverlap(artist, r.artistName) && tokensOverlap(title, r.trackName || '')) return r;
  }
  return null;
}

async function enrichAudioPreviews(sources, enrichment, prevPreviewCache) {
  const previewCache = { ...prevPreviewCache };
  const nowMs = Date.now();
  const retryMs = FETCH_POLICY.previewRetryMissDays * 86400000;
  const queue = [];
  const seenKeys = new Set();

  for (const source of sources) {
    const def = SOURCES.find((s) => s.id === source.sourceId);
    const region = def?.region || 'global';
    for (const item of source.items || []) {
      if (item.audioSrc) continue;
      let { artist, lookupTitle, itemType } = extractArtistAndTitle(
        item.title,
        item.link,
        source.sourceId,
        item.categories || []
      );
      if (source.sourceId === 'pitchfork_bnm' && enrichment[item.link]) {
        artist = enrichment[item.link].artist || artist;
        lookupTitle = enrichment[item.link].album || lookupTitle;
      }
      if (itemType !== 'release' || !artist || !lookupTitle) continue;
      const key = previewLookupKey(artist, lookupTitle);
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);

      const cached = previewCache[key];
      if (cached) {
        if (!cached.miss && cached.previewUrl) continue;
        if (cached.miss && cached.matchedAt && nowMs - Date.parse(cached.matchedAt) < retryMs) continue;
      }
      queue.push({ key, artist, title: lookupTitle, country: region === 'sinophone' ? 'tw' : 'us' });
    }
  }

  const batch = queue.slice(0, FETCH_POLICY.previewEnrichLimit);
  if (!batch.length) return previewCache;

  console.log(`🎧 [PREVIEW] 为 ${batch.length} 张发行检索 30s 真实试听（iTunes Search API，总待补 ${queue.length}）`);
  let matched = 0;
  let rateLimited = false;

  for (let i = 0; i < batch.length; i++) {
    const { key, artist, title, country } = batch[i];
    if (i > 0) await sleep(FETCH_POLICY.previewDelayMs);
    try {
      const term = `${artist} ${title}`.slice(0, 120);
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=6&country=${country}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': BROWSER_HEADERS['User-Agent'] } });
      clearTimeout(timer);

      if (res.status === 429 || res.status === 403) {
        rateLimited = true;
        console.warn(`⚠️  [PREVIEW] iTunes 触发限流 (HTTP ${res.status})，保留已命中 ${matched} 条，余下下轮补全`);
        break;
      }
      if (res.status !== 200) continue;

      const json = await res.json();
      const hit = pickBestItunesTrack(json.results || [], artist, title);
      if (hit) {
        previewCache[key] = {
          previewUrl: hit.previewUrl,
          trackName: hit.trackName || '',
          collectionName: hit.collectionName || '',
          artistName: hit.artistName || artist,
          appleUrl: hit.collectionViewUrl || hit.trackViewUrl || '',
          artworkUrl: (hit.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
          matchedAt: new Date().toISOString()
        };
        matched++;
      } else {
        previewCache[key] = { miss: true, matchedAt: new Date().toISOString() };
      }
    } catch { /* 单条超时不阻断批次 */ }
  }

  console.log(`🎧 [PREVIEW] 命中 ${matched}/${batch.length} 张${rateLimited ? '（已提前节流）' : ''}，缓存累计 ${Object.keys(previewCache).length} 条`);
  return previewCache;
}

/* ------------------------------------------------------------------ *
 * 主同步流程
 * ------------------------------------------------------------------ */

export async function fetchAllFeeds() {
  const prev = readCache();
  const prevBySource = new Map((prev.sources || []).map((s) => [s.sourceId, s]));
  const seenIndex = { ...(prev.seenIndex || {}) };
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  // 迁移兼容：把旧缓存中已存在但未写入 seenIndex 的条目回填，避免旧条目被误标 NEW
  for (const s of prev.sources || []) {
    for (const it of s.items || []) {
      const sk = `${s.sourceId}::${it.guid || it.link || it.title}`;
      if (!seenIndex[sk]) {
        seenIndex[sk] = it.firstSeenAt || (it.pubDate ? `${it.pubDate}T00:00:00.000Z` : prev.meta?.updatedAt || nowIso);
      }
    }
  }

  console.log(`⚡ 开始同步 ${SOURCES.length} 路信源（并发拉取，超时 ${FETCH_POLICY.timeoutMs}ms，重试 ${FETCH_POLICY.retries} 次）`);

  const results = await Promise.allSettled(
    SOURCES.map(async (source) => {
      if (!source.feedUrl) return { source, skipped: true };
      const t0 = Date.now();
      const { attempts, status, text, permanent } = await fetchWithRetry(source.feedUrl, {
        timeoutMs: source.timeoutMs || FETCH_POLICY.timeoutMs
      });
      const isHtmlBlock = status === 200 && /^\s*(?:<!doctype\s+html|<html)/i.test(text) && !/<(item|entry)\b/i.test(text);
      const items = status === 200 && !isHtmlBlock ? parseRssXml(text, source.id, source.itemLimit || FETCH_POLICY.itemLimit) : [];
      return { source, attempts, status, permanent, isHtmlBlock, items, ms: Date.now() - t0 };
    })
  );

  const merged = [];
  let newItemsCount = 0;

  for (let i = 0; i < SOURCES.length; i++) {
    const source = SOURCES[i];
    const r = results[i];
    const old = prevBySource.get(source.id);
    const oldItems = old?.items || [];
    const isBrandNewSource = !old || oldItems.length === 0;

    const base = {
      sourceId: source.id,
      sourceName: source.name,
      badge: source.badge,
      region: source.region,
      category: source.category,
      tier: source.tier,
      description: source.description,
      homeUrl: source.url
    };

    if (r.status === 'rejected') {
      merged.push({
        ...base,
        ok: false,
        status: 'error',
        httpStatus: null,
        error: r.reason?.message || 'fetch failed',
        fetchedAt: old?.fetchedAt || null,
        lastOkAt: old?.lastOkAt || null,
        itemCount: oldItems.length,
        items: oldItems
      });
      console.warn(`⚠️  [ERROR] ${source.name}: ${r.reason?.message} → 保留上次快照 ${oldItems.length} 条`);
      continue;
    }

    const { status, items, attempts, permanent, isHtmlBlock, ms } = r.value;

    if (status !== 200 || isHtmlBlock || items.length === 0) {
      merged.push({
        ...base,
        ok: false,
        status: isHtmlBlock ? 'blocked' : status !== 200 ? 'http-' + status : 'empty',
        httpStatus: status,
        attempts,
        error: isHtmlBlock
          ? `源站返回反爬验证页（${source.waf || 'bot-challenge'}）`
          : status === 403
            ? `HTTP 403（源站防护拦截${source.waf ? ' · ' + source.waf : ''}）`
            : status !== 200
              ? `HTTP ${status}`
              : '响应 200 但未解析出条目',
        fetchedAt: old?.fetchedAt || null,
        lastOkAt: old?.lastOkAt || null,
        itemCount: oldItems.length,
        items: oldItems
      });
      console.warn(
        `⚠️  [KEEP] ${source.name}: ${isHtmlBlock ? '反爬挑战页' : 'HTTP ' + status} → 保留上次快照 ${oldItems.length} 条${permanent ? '（确定性失败）' : ''}`
      );
      continue;
    }

    // 写入 firstSeenAt 增量时间戳（兼容 guid 与 link 双键查询，避免版本迁移误标旧条目）
    let srcNew = 0;
    const stamped = items.map((it) => {
      const skGuid = `${source.id}::${it.guid || it.link || it.title}`;
      const skLink = it.link ? `${source.id}::${it.link}` : '';
      let firstSeenAt = seenIndex[skGuid] || (skLink ? seenIndex[skLink] : null);
      if (!firstSeenAt) {
        const pubMs = it.pubDate ? Date.parse(it.pubDate) : NaN;
        // 若首次入库时文章发布日已超过 5 天（存量归档/新接入源），按发布日回填而非误标为今日 NEW
        if (Number.isFinite(pubMs) && nowMs - pubMs > 5 * 86400000) {
          firstSeenAt = `${it.pubDate}T12:00:00.000Z`;
        } else {
          firstSeenAt = nowIso;
          srcNew++;
        }
      }
      seenIndex[skGuid] = firstSeenAt;
      return { ...it, firstSeenAt };
    });
    newItemsCount += srcNew;

    merged.push({
      ...base,
      ok: true,
      status: 'ok',
      httpStatus: status,
      attempts,
      ms,
      error: null,
      fetchedAt: nowIso,
      lastOkAt: nowIso,
      itemCount: stamped.length,
      items: stamped
    });
    console.log(
      `✅ [OK] ${source.name}: ${stamped.length} 条（新增 ${srcNew}） · ${attempts} 次尝试 · ${ms}ms`
    );
  }

  // 1. Pitchfork 详情页精修（艺人 + 真实分数/BNM/流派/厂牌）
  const enrichment = await enrichPitchforkMeta(merged, prev.enrichment || {});

  // 2. iTunes 30s 真实音乐试听补全
  const previewCache = await enrichAudioPreviews(merged, enrichment, prev.previewCache || {});

  // 清理过期索引，防止 cache.json 无限膨胀
  const liveLinks = new Set(merged.flatMap((s) => (s.items || []).map((i) => i.link)));
  const prunedEnrichment = Object.fromEntries(
    Object.entries(enrichment).filter(([k]) => liveLinks.has(k)).slice(0, 600)
  );
  const seenCutoff = nowMs - FETCH_POLICY.seenRetentionDays * 86400000;
  const prunedSeen = Object.fromEntries(
    Object.entries(seenIndex).filter(([, ts]) => !Number.isFinite(Date.parse(ts)) || Date.parse(ts) >= seenCutoff)
  );
  const prunedPreview = Object.fromEntries(
    Object.entries(previewCache).slice(-1200)
  );

  const payload = {
    meta: {
      version: CACHE_VERSION,
      updatedAt: nowIso,
      policy: FETCH_POLICY,
      okSources: merged.filter((s) => s.ok === true).length,
      totalSources: merged.length,
      newItemsThisRun: newItemsCount
    },
    sources: merged,
    enrichment: prunedEnrichment,
    previewCache: prunedPreview,
    seenIndex: prunedSeen
  };

  writeCacheAtomic(payload);
  const totalItems = merged.reduce((a, s) => a + s.items.length, 0);
  console.log(
    `🎉 同步完成：${payload.meta.okSources}/${payload.meta.totalSources} 路信源在线，累计 ${totalItems} 条（本轮新上榜 ${newItemsCount} 条） → ${CACHE_FILE}`
  );
  return payload;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  fetchAllFeeds().catch((err) => {
    console.error('Fetch failed:', err);
    process.exit(1);
  });
}

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getScoresForRelease, mergeScores } from './scores.mjs';
import { SOURCES, FETCH_POLICY, CURATED_BOOKMARKS } from './sources.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const CACHE_FILE = path.join(__dirname, 'cache.json');
export const CACHE_VERSION = 3;

/* ------------------------------------------------------------------ *
 * 缓存读取（兼容 v1 / v2 / v3）
 * ------------------------------------------------------------------ */

export function readCache() {
  if (!fs.existsSync(CACHE_FILE)) {
    return { meta: { version: CACHE_VERSION }, sources: [], enrichment: {}, previewCache: {}, seenIndex: {} };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf-8'));
    if (Array.isArray(raw)) {
      return { meta: { version: 1 }, sources: raw, enrichment: {}, previewCache: {}, seenIndex: {} };
    }
    if (raw && Array.isArray(raw.sources)) {
      return {
        meta: raw.meta || { version: CACHE_VERSION },
        sources: raw.sources,
        enrichment: raw.enrichment || {},
        previewCache: raw.previewCache || {},
        seenIndex: raw.seenIndex || {}
      };
    }
    return { meta: { version: CACHE_VERSION }, sources: [], enrichment: {}, previewCache: {}, seenIndex: {} };
  } catch (e) {
    console.warn('⚠️  cache.json 解析失败，将以空缓存继续（旧文件保持不动）:', e.message);
    return { meta: { version: CACHE_VERSION }, sources: [], enrichment: {}, previewCache: {}, seenIndex: {} };
  }
}

/* ------------------------------------------------------------------ *
 * 封面占位渐变（无封面时提供低调的纸感灰度底）
 * ------------------------------------------------------------------ */

const GRADIENT_PALETTES = [
  'linear-gradient(135deg, #1b1b1d 0%, #343438 100%)',
  'linear-gradient(135deg, #1f2428 0%, #3b464f 100%)',
  'linear-gradient(135deg, #272220 0%, #483d37 100%)',
  'linear-gradient(135deg, #182124 0%, #2d424a 100%)',
  'linear-gradient(135deg, #232129 0%, #433e50 100%)',
  'linear-gradient(135deg, #1c241f 0%, #35473c 100%)',
  'linear-gradient(135deg, #2b2620 0%, #52463a 100%)',
  'linear-gradient(135deg, #171717 0%, #363636 100%)'
];

export function hashCode(s = '') {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return h;
}

function getGradientForString(str = '') {
  return GRADIENT_PALETTES[Math.abs(hashCode(str)) % GRADIENT_PALETTES.length];
}

/* ------------------------------------------------------------------ *
 * 流派推断：Pitchfork/Bandcamp 出版方标签优先 + 词边界正则（支持中英文）
 * ------------------------------------------------------------------ */

const GENRE_RULES = [
  {
    tag: 'Electronic / Club',
    words: [
      'electronic', 'electronica', 'techno', 'house', 'club', 'dance', 'synth', 'synths',
      'synthpop', 'bass', 'garage', 'grime', 'jungle', 'breakbeat', 'dubstep', 'rave',
      'trance', 'electro', 'idm', 'footwork', 'deconstructed', 'hyperpop', 'downtempo',
      'trip-hop', 'modular', 'sequencer'
    ],
    zh: ['电子', '電子', '合成器', '電音', '舞曲', '迷幻電音']
  },
  {
    tag: 'Post-Punk / Rock',
    words: [
      'rock', 'punk', 'post-punk', 'guitar', 'guitars', 'indie rock', 'garage rock',
      'noise rock', 'shoegaze', 'hardcore', 'metal', 'doom', 'sludge', 'post-rock',
      'math rock', 'emo', 'screamo', 'goth', 'art rock', 'krautrock', 'psych',
      'psychedelic', 'slowcore', 'grunge', 'britpop'
    ],
    zh: ['摇滚', '搖滾', '后朋', '後龐', '龐克', '朋克', '自赏', '自賞', '瞪鞋', '数摇', '數搖', '金屬', '金属', '樂團', '乐队']
  },
  {
    tag: 'Indie Pop / Folk',
    words: [
      'pop', 'indie pop', 'dream pop', 'bedroom', 'singer-songwriter', 'folk', 'lo-fi',
      'twee', 'jangle', 'power pop', 'soft rock', 'ballad', 'acoustic', 'americana',
      'country', 'bluegrass', 'roots', 'alt-pop', 'chamber pop'
    ],
    zh: ['民谣', '民謠', '独立流行', '獨立流行', '夢幻流行', '创作歌手', '創作歌手', '流行', '詞曲']
  },
  {
    tag: 'Ambient / Experimental',
    words: [
      'ambient', 'drone', 'field recording', 'field recordings', 'minimal', 'minimalism',
      'soundscape', 'new age', 'tape', 'experimental', 'avant-garde', 'noise', 'industrial',
      'electroacoustic', 'sound art', 'classical', 'chamber', 'orchestral', 'microtonal',
      'improvisation', 'improvised', 'free jazz', 'abstract', 'collage'
    ],
    zh: ['实验', '實驗', '环境', '環境', '氛围', '氛圍', '噪音', '先锋', '先鋒', '声音艺术', '聲音藝術', '古典']
  },
  {
    tag: 'Hip-Hop / R&B / Jazz',
    words: [
      'jazz', 'soul', 'r&b', 'rnb', 'hip-hop', 'hip hop', 'rap', 'rapper', 'beats',
      'funk', 'gospel', 'afrobeat', 'broken beat', 'neo-soul', 'trap', 'dub', 'reggae',
      'dancehall', 'amapiano', 'blues', 'spiritual jazz'
    ],
    zh: ['爵士', '嘻哈', '饶舌', '饒舌', '说唱', '說唱', '灵魂乐', '靈魂樂', '节奏蓝调', 'R&B', '放克']
  }
];

const RE_CACHE = new Map();
function wordRegex(word) {
  if (!RE_CACHE.has(word)) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    RE_CACHE.set(word, new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i'));
  }
  return RE_CACHE.get(word);
}

/** Pitchfork infoSliceFields.genre 映射到标准流派桶 */
function mapPublisherGenre(raw = '') {
  const g = String(raw || '').toLowerCase();
  if (!g) return [];
  const hits = [];
  if (/electronic|dance|club/.test(g)) hits.push('Electronic / Club');
  if (/rock|metal|punk/.test(g)) hits.push('Post-Punk / Rock');
  if (/pop|folk|country/.test(g)) hits.push('Indie Pop / Folk');
  if (/experimental|ambient|classical|global/.test(g)) hits.push('Ambient / Experimental');
  if (/rap|hip|r&b|jazz|soul/.test(g)) hits.push('Hip-Hop / R&B / Jazz');
  return [...new Set(hits)];
}

export function inferGenres(title = '', desc = '', extra = '', categories = [], p4kGenre = '') {
  const p4kMapped = mapPublisherGenre(p4kGenre);
  if (p4kMapped.length) return p4kMapped;

  const tagText = categories.join(' ');
  const fullText = `${title} ${desc} ${extra} ${tagText}`;
  const tags = [];
  for (const rule of GENRE_RULES) {
    const enHit = rule.words.some((w) => wordRegex(w).test(tagText));
    const zhHit = rule.zh.some((w) => tagText.includes(w));
    if (enHit || zhHit) tags.push(rule.tag);
  }
  if (tags.length === 0) {
    for (const rule of GENRE_RULES) {
      const enHit = rule.words.some((w) => wordRegex(w).test(fullText));
      const zhHit = rule.zh.some((w) => fullText.includes(w));
      if (enHit || zhHit) tags.push(rule.tag);
    }
  }
  return tags;
}

/* ------------------------------------------------------------------ *
 * 艺人名 / 标题 / 条目类型拆分（支持全部全球 + 现场 + 华语信源）
 * ------------------------------------------------------------------ */

const ENTITY_MAP = { amp: 'and', apos: '', rsquo: '', lsquo: '', quot: '', nbsp: ' ' };

function normForSlug(s = '') {
  return s
    .replace(/&#(\d+);|&#x([0-9a-f]+);|&([a-z]+);/gi, (m, d, h, n) => {
      if (d) return String.fromCodePoint(+d);
      if (h) return String.fromCodePoint(parseInt(h, 16));
      return n && n.toLowerCase() in ENTITY_MAP ? ENTITY_MAP[n.toLowerCase()] : ' ';
    })
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function titleCase(slug = '') {
  const small = new Set(['of', 'the', 'and', 'a', 'an', 'in', 'on', 'at', 'to', 'for', 'with', 'vs']);
  return slug
    .split('-')
    .filter(Boolean)
    .map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

export function derivePitchforkArtist(title, link) {
  const slug = (String(link || '').match(/\/reviews\/albums\/([^/]+)\/?/) || [])[1] || '';
  if (!slug) return { artist: '', confidence: 'unknown' };

  const cleanTitle = normForSlug(title);
  if (cleanTitle && slug.endsWith('-' + cleanTitle)) {
    return { artist: titleCase(slug.slice(0, -(cleanTitle.length + 1))), confidence: 'high' };
  }
  const words = cleanTitle.split('-').filter(Boolean);
  for (let drop = 1; drop <= 2 && words.length - drop > 0; drop++) {
    const shorter = words.slice(0, words.length - drop).join('-');
    if (shorter && slug.endsWith('-' + shorter)) {
      return { artist: titleCase(slug.slice(0, -(shorter.length + 1))), confidence: 'high' };
    }
  }
  const idx = slug.split('-').findIndex((p, i) => i > 0 && p === words[0]);
  if (idx > 0 && slug.length - slug.split('-').slice(idx).join('-').length > 2) {
    return { artist: titleCase(slug.split('-').slice(0, idx).join('-')), confidence: 'guessed' };
  }
  return { artist: '', confidence: 'unknown' };
}

const STEREOGUM_STOPWORDS = new Set([
  'live', 'at', 'the', 'a', 'an', 'and', 'in', 'on', 'of', 'to', 'for', 'with', 'ep',
  'album', 'vol', 'part', 'ii', 'iii', 'deluxe', 'remaster'
]);
const STEREOGUM_TAXONOMY = new Set([
  'album of the week', 'reviews', 'music', 'news', 'features', 'columns',
  'premiere', 'video', 'songs', 'albums', 'upcoming releases', 'the anniversary'
]);

export function deriveStereogumArtist(cleaned, categories = []) {
  const artistCats = categories.filter((c) => !STEREOGUM_TAXONOMY.has(c.toLowerCase().trim()));
  const hit = artistCats.find((c) => {
    const norm = c.toLowerCase().trim();
    return norm && cleaned.toLowerCase().includes(norm);
  });
  if (hit) {
    const title = cleaned.slice(cleaned.toLowerCase().indexOf(hit.toLowerCase()) + hit.length).trim();
    return { artist: hit.trim(), title: title || cleaned, confidence: 'high' };
  }

  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const run = [];
  for (const tok of tokens) {
    const word = tok.replace(/[^\w'’&-]/g, '');
    if (!word) break;
    const isCapitalized = /^[A-Z]/.test(word) || /^[A-Z]{2,}$/.test(word);
    const isStop = STEREOGUM_STOPWORDS.has(word.toLowerCase());
    if (!isCapitalized && run.length === 0) break;
    if (isCapitalized && !isStop) { run.push(word); continue; }
    break;
  }
  if (run.length >= 1 && run.length <= 4 && run.length < tokens.length) {
    return {
      artist: run.join(' '),
      title: tokens.slice(run.length).join(' '),
      confidence: run.length >= 2 ? 'high' : 'guessed'
    };
  }
  return { artist: '', title: cleaned, confidence: 'unknown' };
}

/** 华语源分类标签中的非艺人通用词 */
const SINOPHONE_TAXONOMY = new Set([
  '新聞', '新闻', '新歌', '人物', '專訪', '专访', '現場', '现场', 'pick', 'featured',
  'latest', '消息 news', '筆記 journals', '對談 interviews', '評論 reviews', '樂評', '乐评',
  '演出情報推選', '演出情報', '音樂新聞', '人物專訪', '器材介紹', 'k-indie', 'j-pop',
  '吹對談', '吹現場', '吹專訪', '華語', '獨立音樂', '台灣', '新加坡', '專輯', '單曲'
]);

function extractSinophoneItem(rawTitle, sourceId, categories = []) {
  const title = String(rawTitle || '').trim();
  const lowerCats = categories.map((c) => c.toLowerCase().trim());

  // 识别专辑/单曲书名号：《专辑》或〈单曲〉
  const bookMatch = title.match(/《([^《》]{1,40})》/) || title.match(/〈([^〈〉]{1,40})〉/);
  const isInterviewOrEvent =
    /【吹現場】|【吹對談】|【吹專訪】|【樂手評鑑】|專訪|专访|對談|对谈|音樂節|音乐节|演唱會|演唱会|開唱|开唱|陣容|阵容|入圍名單|入围名单|劇場|剧场|專場|专场|演出|巡演|門票|门票|OPEN講|舞台|名人堂|回顧|回顾|如何/i.test(title) ||
    lowerCats.some((c) => /對談|专访|專訪|演出情報|筆記|現場/.test(c));
  const isReleaseSignal =
    !isInterviewOrEvent &&
    (/新專輯|新专辑|發行|发行|數位上線|上线|釋出|释出|首張|首张|主題曲|主题曲|\bEP\b|\bMV\b|單曲|单曲|新歌|樂評|乐评|新專|新专|試聽/i.test(title) ||
      lowerCats.some((c) => c === '新歌' || c.includes('review') || c.includes('樂評')));

  // 从 <category> 里挑选出现在标题中的艺人名
  const candidateCats = categories.filter(
    (c) => c && !SINOPHONE_TAXONOMY.has(c.toLowerCase().trim()) && c.length <= 24 && !/^\d{4}/.test(c)
  );
  let artist = candidateCats.find((c) => title.includes(c)) || '';
  if (!artist && candidateCats.length && isReleaseSignal) {
    // 排除书名号内容本身作为艺人名
    artist = candidateCats.find((c) => !bookMatch || c !== bookMatch[1]) || '';
  }

  const lookupTitle = bookMatch ? bookMatch[1].trim() : '';

  if (isReleaseSignal && (artist || lookupTitle)) {
    return {
      artist,
      title,
      lookupTitle: lookupTitle || title,
      artistConfidence: artist ? 'high' : 'unknown',
      itemType: 'release',
      itemTypeLabel: sourceId === 'freshmusic' ? '华语乐评' : '华语新声'
    };
  }

  let itemType = 'feature';
  let itemTypeLabel = '专栏';
  if (/專訪|专访|對談|对谈|interview/i.test(title)) {
    itemType = 'interview';
    itemTypeLabel = '专访';
  } else if (/音樂節|音乐节|開唱|陣容|入圍|新聞|消息/i.test(title)) {
    itemType = 'news';
    itemTypeLabel = '资讯';
  }

  return {
    artist,
    title,
    lookupTitle: '',
    artistConfidence: artist ? 'high' : 'unknown',
    itemType,
    itemTypeLabel
  };
}

/**
 * 从各信源标题与标签中清洗出 artist / title / lookupTitle / itemType
 */
export function extractArtistAndTitle(rawTitle, link, sourceId, categories = []) {
  let artist = '';
  let artistConfidence = 'high';
  let title = String(rawTitle || '').trim();
  let lookupTitle = '';
  let itemType = 'release';
  let itemTypeLabel = 'ALBUM';

  if (sourceId === 'fantano') {
    if (/ALBUM REVIEW|EP REVIEW|MIXTAPE REVIEW/i.test(rawTitle)) {
      itemTypeLabel = /EP REVIEW/i.test(rawTitle) ? 'EP REVIEW' : 'ALBUM REVIEW';
      const cleaned = rawTitle.replace(/(ALBUM|EP|MIXTAPE) REVIEW/gi, '').trim();
      if (cleaned.includes(' - ')) {
        const [a, ...rest] = cleaned.split(' - ');
        artist = a.trim();
        title = rest.join(' - ').trim();
      } else {
        title = cleaned;
        artistConfidence = 'unknown';
      }
    } else {
      itemType = 'roundup';
      itemTypeLabel = '视频盘点';
      artist = 'Anthony Fantano';
      title = rawTitle;
    }
  } else if (sourceId === 'stereogum') {
    itemTypeLabel = 'AOTW';
    const cleaned = rawTitle.replace(/^Album Of The Week:\s*/i, '').trim();
    const d = deriveStereogumArtist(cleaned, categories);
    artist = d.artist;
    title = d.title;
    artistConfidence = d.confidence;
  } else if (sourceId === 'pitchfork_bnm') {
    itemTypeLabel = 'ALBUM';
    const d = derivePitchforkArtist(rawTitle, link);
    artist = d.artist;
    artistConfidence = d.confidence;
    title = rawTitle;
  } else if (sourceId === 'bandcamp_daily') {
    const match = rawTitle.match(/^(.*?),\s*[“"'(](.*?)[”"')]/);
    if (match) {
      itemTypeLabel = 'ESSENTIAL';
      artist = match[1].trim();
      title = match[2].trim();
    } else {
      itemType = 'feature';
      itemTypeLabel = '专栏特稿';
      artist = 'Bandcamp Daily';
      title = rawTitle;
    }
  } else if (sourceId === 'thequietus') {
    const catsLower = categories.map((c) => c.toLowerCase());
    if (/Interview|Strange World Of/i.test(rawTitle) || catsLower.some((c) => c.includes('interview'))) {
      itemType = 'interview';
      itemTypeLabel = '专访';
      const m = rawTitle.match(/Interview with (.*)$/i) || rawTitle.match(/Strange World Of[….]*\s*(.+)$/i);
      artist = m ? m[1].trim() : '';
      artistConfidence = artist ? 'high' : 'unknown';
    } else if (/Podcast|Playlist/i.test(rawTitle) || catsLower.some((c) => c.includes('playlist') || c.includes('podcast'))) {
      itemType = 'feature';
      itemTypeLabel = '歌单/播客';
      artist = 'The Quietus';
    } else if (/ [–—-] /.test(rawTitle) && !/Shares|Reveals|Unveils|Plots|Announces|Detail|Died/i.test(rawTitle)) {
      itemTypeLabel = 'REVIEW';
      const parts = rawTitle.split(/ [–—-] /);
      artist = parts[0].trim();
      title = parts.slice(1).join(' - ').trim();
    } else {
      itemType = 'feature';
      itemTypeLabel = '专栏';
      artist = 'The Quietus';
    }
  } else if (sourceId === 'gorillavsbear') {
    const stripped = rawTitle.replace(/^(video|premiere|listen|mp3|watch|new):\s*/i, '').trim();
    if (/albums of \d{4}|songs of \d{4}|best of|mix\b|playlist/i.test(stripped)) {
      itemType = 'feature';
      itemTypeLabel = '榜单/特稿';
      artist = 'Gorilla vs. Bear';
    } else if (/ [–—-] /.test(stripped)) {
      itemTypeLabel = 'TRACK / LP';
      const parts = stripped.split(/ [–—-] /);
      artist = parts[0].trim();
      title = parts.slice(1).join(' - ').trim();
    } else {
      itemType = 'feature';
      itemTypeLabel = '推荐';
      artist = 'Gorilla vs. Bear';
    }
  } else if (sourceId === 'aquariumdrunkard') {
    const isEditorial = /Interview|Lagniappe|Transmissions|Bandcamping|Radio|Podcast|Mixtape|Session|Sidecar|Guide|Year In Review/i.test(rawTitle);
    const parts = rawTitle.split(/\s*::\s*|\s+[–—-]\s+/);
    if (!isEditorial && parts.length >= 2) {
      itemType = 'release';
      itemTypeLabel = 'DIGGING';
      artist = parts[0].trim();
      title = parts.slice(1).join(' - ').trim();
    } else {
      itemType = /Interview/i.test(rawTitle) ? 'interview' : 'feature';
      itemTypeLabel = itemType === 'interview' ? '专访' : '挖掘专栏';
      artist = parts.length >= 2 ? parts[0].trim() : 'Aquarium Drunkard';
      artistConfidence = parts.length >= 2 ? 'high' : 'unknown';
    }
  } else if (sourceId === 'kexp') {
    itemType = 'live';
    itemTypeLabel = 'KEXP LIVE';
    const mDash = rawTitle.match(/^(.*?)\s+-\s+(.+)$/);
    const mPerf = rawTitle.match(/^(.*?)\s+performs\s+(.+)$/i);
    if (mDash) {
      artist = mDash[1].trim();
      title = mDash[2].replace(/\s*\(Live on KEXP\)/i, '').trim();
    } else if (mPerf) {
      artist = mPerf[1].trim();
      title = mPerf[2].replace(/\s*Live on KEXP/i, '').trim();
    } else {
      artist = 'Live on KEXP';
      artistConfidence = 'unknown';
    }
  } else if (sourceId === 'tinydesk') {
    if (/Tiny Desk/i.test(rawTitle)) {
      itemType = 'live';
      itemTypeLabel = 'TINY DESK';
      const m = rawTitle.match(/^(.*?):\s*Tiny Desk/i);
      artist = m ? m[1].trim() : 'NPR Music';
      title = m ? 'Tiny Desk Concert' : rawTitle;
    } else {
      itemType = 'feature';
      itemTypeLabel = '视频短片';
      artist = 'NPR Music';
    }
  } else if (sourceId === 'colors') {
    if (/COLORS SHOW|COLORS MOMENT|COLORS ENCORE/i.test(rawTitle)) {
      itemType = 'live';
      itemTypeLabel = 'COLORS';
      const core = rawTitle.replace(/\s*\|\s*A COLORS.*$/i, '').trim();
      const parts = core.split(/\s+-\s+/);
      if (parts.length >= 2) {
        artist = parts[0].trim();
        title = parts.slice(1).join(' - ').trim();
      } else {
        artist = core;
      }
    } else {
      itemType = 'feature';
      itemTypeLabel = '视频短片';
      artist = 'COLORS';
    }
  } else if (sourceId === 'npr_allsongs') {
    itemType = 'live';
    itemTypeLabel = '音频节目';
    artist = 'NPR All Songs Considered';
  } else if (sourceId === 'streetvoice_blow' || sourceId === 'freshmusic' || sourceId === 'ysolife') {
    return extractSinophoneItem(rawTitle, sourceId, categories);
  }

  return {
    artist: artist || '',
    title: title || rawTitle,
    lookupTitle: lookupTitle || title || rawTitle,
    artistConfidence,
    itemType,
    itemTypeLabel
  };
}

/* ------------------------------------------------------------------ *
 * 摘要清洗与整句截断
 * ------------------------------------------------------------------ */

export function cleanPublisherBoilerplate(text = '') {
  return String(text)
    .replace(/The post\s+.*?\s+appeared first on\s+[^.]+\.?/gi, ' ')
    .replace(/Read (the )?full (story|post|article)[^.]*\.?/gi, ' ')
    .replace(/Continue reading[^.]*\.?/gi, ' ')
    .replace(/\(?Appears? on[^.)]*\)?\.?/gi, ' ')
    .replace(/^\s*Read more\s*[»›>]*\s*/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function craftSummary(text, limit = 180) {
  const clean = cleanPublisherBoilerplate(String(text || '').replace(/\s+/g, ' ').trim());
  if (!clean) return '';
  if (clean.length <= limit) return clean;
  const window = clean.slice(0, limit + 50);
  const m = window.match(/^[\s\S]*?[.!?。！？](?=\s|$)/);
  if (m && m[0].length <= limit + 10 && m[0].length >= 45) return m[0].trim();
  const cut = clean.slice(0, limit);
  const sp = cut.lastIndexOf(' ');
  return (sp > limit * 0.6 ? cut.slice(0, sp) : cut).trim() + '…';
}

/* ------------------------------------------------------------------ *
 * 归一化键：支持英文与中文（CJK 字符保留，避免华语条目 normKey 为空）
 * ------------------------------------------------------------------ */

export function normKey(s = '') {
  return String(s)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function previewLookupKey(artist = '', title = '') {
  const a = normKey(artist);
  const t = normKey(title);
  if (!a || !t) return '';
  return `${a}|${t}`;
}

/* ------------------------------------------------------------------ *
 * 主流程：组装雷达前端使用的结构化数据
 * ------------------------------------------------------------------ */

const SOURCE_PRIORITY = [
  'pitchfork_bnm', 'stereogum', 'fantano', 'thequietus', 'gorillavsbear',
  'aquariumdrunkard', 'bandcamp_daily', 'streetvoice_blow', 'freshmusic',
  'ysolife', 'kexp', 'tinydesk', 'colors', 'npr_allsongs'
];

const msToDays = (ms) => Math.max(0, Math.round(ms / 86400000));

export function getRadarData(inputCache = null) {
  const cache = inputCache || readCache();
  const configuredIds = new Set(SOURCES.map((s) => s.id));
  const activeCacheSources = (cache.sources || []).filter((s) => configuredIds.has(s.sourceId));
  const sourceMeta = new Map(activeCacheSources.map((s) => [s.sourceId, s]));
  const enrichment = cache.enrichment || {};
  const previewCache = cache.previewCache || {};
  const nowMs = Date.now();
  const newWindowMs = FETCH_POLICY.newHours * 3600000;
  const buckets = new Map();

  for (const source of activeCacheSources) {
    const sourceDef = SOURCES.find((s) => s.id === source.sourceId);
    const category = sourceDef?.category || source.category || 'critical';
    const region = sourceDef?.region || 'global';

    for (const item of source.items || []) {
      const categories = item.categories || [];
      let { artist, title, lookupTitle, artistConfidence, itemType, itemTypeLabel } =
        extractArtistAndTitle(item.title, item.link, source.sourceId, categories);

      // Pitchfork 单次详情页精修：权威艺人/专辑名 + 真实评分/BNM/流派/厂牌
      const p4kMeta = source.sourceId === 'pitchfork_bnm' ? enrichment[item.link] || null : null;
      let label = '';
      if (p4kMeta) {
        if (p4kMeta.artist) artist = p4kMeta.artist;
        if (p4kMeta.album) {
          title = p4kMeta.album;
          lookupTitle = p4kMeta.album;
        }
        artistConfidence = 'verified';
        if (p4kMeta.label) label = p4kMeta.label;
      }

      // iTunes 30s 真实音乐试听匹配（跨轮缓存）
      const pKey = itemType === 'release' ? previewLookupKey(artist, lookupTitle || title) : '';
      const previewHit = pKey && previewCache[pKey] && !previewCache[pKey].miss ? previewCache[pKey] : null;

      const summary = craftSummary(item.description);
      const genres =
        itemType === 'release' || itemType === 'live'
          ? inferGenres(item.title, item.description, artist, categories, p4kMeta?.genre || '')
          : [];
      const scores = getScoresForRelease({
        title,
        sourceId: source.sourceId,
        description: item.description || '',
        itemType,
        p4kMeta
      });

      const releaseDate = item.pubDate || null;
      const firstSeenAt = item.firstSeenAt || (releaseDate ? `${releaseDate}T00:00:00.000Z` : cache.meta?.updatedAt || null);
      const firstSeenMs = firstSeenAt ? Date.parse(firstSeenAt) : NaN;
      const ageDays = releaseDate ? msToDays(nowMs - Date.parse(releaseDate)) : null;
      const isNew = Number.isFinite(firstSeenMs) ? nowMs - firstSeenMs <= newWindowMs : false;
      const isFresh = ageDays === null ? true : ageDays <= FETCH_POLICY.maxFreshDays;

      // 区分真实音乐视频 (KEXP/Tiny Desk/COLORS/MV) 与乐评视频 (Fantano)
      const rawEmbed = item.embedId || '';
      const embedKind = rawEmbed ? (source.sourceId === 'fantano' ? 'review' : 'music') : '';

      // 封面优先级：健康源原图 > iTunes 高清专辑封面 > 占位渐变
      let coverArt = source.ok === true ? item.imageUrl || '' : '';
      if (!coverArt && previewHit?.artworkUrl) coverArt = previewHit.artworkUrl;

      // 音源优先级：RSS 原生 audio enclosure > iTunes 30s 真音乐预览
      const audioSrc = item.audioSrc || previewHit?.previewUrl || '';
      const previewTrack = previewHit?.trackName || '';
      const appleUrl = previewHit?.appleUrl || '';

      const stableSeed =
        itemType === 'release' && normKey(artist) && normKey(title)
          ? `rel:${normKey(artist)}|${normKey(title)}`
          : `item:${source.sourceId}:${item.guid || item.link || item.title}`;

      const entry = {
        id: `sr-${Math.abs(hashCode(stableSeed)).toString(36)}`,
        title,
        rawTitle: item.title,
        artist,
        artistConfidence,
        label,
        releaseDate,
        firstSeenAt,
        ageDays,
        isNew,
        isFresh,
        region,
        category,
        itemType,
        itemTypeLabel,
        genres,
        summary,
        coverArt,
        coverGradient: getGradientForString(item.title + artist),
        audioSrc,
        previewTrack,
        embedId: rawEmbed,
        embedKind,
        appleUrl,
        scores,
        sourceOk: source.ok === true,
        originalUrl: item.link || '',
        primarySourceId: source.sourceId,
        sources: [
          {
            sourceId: source.sourceId,
            badge: sourceDef?.badge || source.badge,
            name: sourceDef?.name || source.sourceName,
            date: releaseDate,
            url: item.link || ''
          }
        ]
      };

      // 跨源去重（仅针对 release 且具备明确艺人+专辑名）
      const dedupKey = itemType === 'release' ? previewLookupKey(artist, title) : '';
      if (!dedupKey) {
        buckets.set(`solo:${source.sourceId}:${item.guid || item.link || item.title}`, entry);
        continue;
      }

      const exist = buckets.get(dedupKey);
      if (!exist) {
        buckets.set(dedupKey, entry);
        continue;
      }

      // 合并跨源共识
      const merged = exist;
      if (!merged.sources.some((s) => s.sourceId === source.sourceId)) {
        merged.sources.push(...entry.sources);
      }
      merged.genres = [...new Set([...merged.genres, ...entry.genres])];
      if (!merged.coverArt && entry.coverArt) merged.coverArt = entry.coverArt;
      if (!merged.audioSrc && entry.audioSrc) {
        merged.audioSrc = entry.audioSrc;
        merged.previewTrack = entry.previewTrack;
      }
      if (!merged.appleUrl && entry.appleUrl) merged.appleUrl = entry.appleUrl;
      if (!merged.embedId && entry.embedId) {
        merged.embedId = entry.embedId;
        merged.embedKind = entry.embedKind;
      } else if (merged.embedKind === 'review' && entry.embedKind === 'music') {
        merged.embedId = entry.embedId;
        merged.embedKind = 'music';
      }
      if (!merged.label && entry.label) merged.label = entry.label;
      if ((entry.summary || '').length > (merged.summary || '').length) merged.summary = entry.summary;
      if (merged.artistConfidence !== 'verified' && entry.artistConfidence === 'verified') {
        merged.artist = entry.artist;
        merged.title = entry.title;
        merged.artistConfidence = 'verified';
      }
      // 保留最早的 firstSeenAt 与最新的发布日期
      if (entry.firstSeenAt && (!merged.firstSeenAt || entry.firstSeenAt < merged.firstSeenAt)) {
        merged.firstSeenAt = entry.firstSeenAt;
        merged.isNew = merged.isNew || entry.isNew;
      }
      if (entry.releaseDate && (!merged.releaseDate || entry.releaseDate > merged.releaseDate)) {
        merged.releaseDate = entry.releaseDate;
        merged.ageDays = entry.ageDays;
        merged.isFresh = entry.isFresh;
      }
      merged.scores = mergeScores(merged.scores, entry.scores);
      const p = (id) => {
        const idx = SOURCE_PRIORITY.indexOf(id);
        return idx === -1 ? 99 : idx;
      };
      if (p(entry.primarySourceId) < p(merged.primarySourceId)) {
        merged.primarySourceId = entry.primarySourceId;
        merged.originalUrl = entry.originalUrl;
        merged.itemTypeLabel = entry.itemTypeLabel;
      }
    }
  }

  const entries = [...buckets.values()]
    .map((e) => {
      const hasMusicAudio = Boolean(e.audioSrc || (e.embedId && e.embedKind === 'music'));
      const hasAnyPlayable = Boolean(e.audioSrc || e.embedId);
      return {
        ...e,
        sourceCount: new Set(e.sources.map((s) => s.sourceId)).size,
        hasMusicAudio,
        hasAnyPlayable
      };
    })
    .sort((a, b) => {
      // 默认按「新上榜优先 → 发布日期倒序 → 多源/高分/可听信号」
      const fa = a.firstSeenAt || a.releaseDate || '0000-00-00';
      const fb = b.firstSeenAt || b.releaseDate || '0000-00-00';
      const da = a.releaseDate || '0000-00-00';
      const db = b.releaseDate || '0000-00-00';
      return (b.isNew ? 1 : 0) - (a.isNew ? 1 : 0) || db.localeCompare(da) || fb.localeCompare(fa) || signal(b) - signal(a);
    });

  // 统计各源实得条目数与可直听数
  const sourceStats = SOURCES.map((def) => {
    const cached = sourceMeta.get(def.id);
    const owned = entries.filter((e) => e.sources.some((s) => s.sourceId === def.id));
    return {
      id: def.id,
      name: def.name,
      badge: def.badge,
      tier: def.tier,
      region: def.region,
      category: def.category,
      homeUrl: def.url,
      ok: cached ? cached.ok : false,
      status: cached?.status || 'pending',
      httpStatus: cached?.httpStatus ?? null,
      ms: cached?.ms ?? null,
      error: cached?.error || null,
      lastOkAt: cached?.lastOkAt || null,
      itemCount: owned.length,
      playableCount: owned.filter((e) => e.hasMusicAudio).length
    };
  });

  // 统计流派分布（仅 release + live）
  const genreMap = new Map();
  for (const e of entries) {
    if (e.itemType !== 'release' && e.itemType !== 'live') continue;
    for (const g of e.genres) genreMap.set(g, (genreMap.get(g) || 0) + 1);
  }
  const genres = [...genreMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => ({ name, count }));

  return {
    entries,
    sources: sourceStats,
    genres,
    bookmarks: CURATED_BOOKMARKS,
    cache
  };
}

function signal(e) {
  const bnm = e.scores?.pitchfork?.bnm ? 5 : 0;
  const score = e.scores?.pitchfork?.score || 0;
  return (e.sourceCount > 1 ? 4 : 0) + bnm + (e.hasMusicAudio ? 3 : 0) + (score >= 8 ? 2 : 0);
}

export function getEntries() {
  return getRadarData().entries;
}

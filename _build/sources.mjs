/**
 * SONIC RADAR v2 · 信源拓扑配置
 *
 * 分类维度
 *  - region    : 'global' | 'sinophone'
 *  - category  : 'critical' | 'underground' | 'live' | 'sinophone'
 *  - feedType  : 'rss' | 'youtube_rss' | 'podcast_rss'
 *  - defaultType: 'release' | 'live' | 'editorial'（帮助分类器区分发行、现场与专栏）
 *
 * 说明
 *  - 已移除停更超过 3 年的僵尸源（The Wire /news/rss 最新停留在 2023-11）与恒为 0 条的 Boomkat 占位槽；
 *    唱片店入口改由前端侧栏静态书签提供，不再伪装成实时源。
 *  - Bandcamp Daily 目前返回 200 HTML 反爬页；保留为受限监控源（不伪造数据，解除后自动恢复）。
 */

export const SOURCES = [
  // ================= 全球 · 权威乐评 (Global Critical) =================
  {
    id: 'pitchfork_bnm',
    name: 'Pitchfork Reviews',
    tier: '权威乐评 · 含真实评分/BNM',
    region: 'global',
    category: 'critical',
    url: 'https://pitchfork.com/reviews/albums/',
    feedType: 'rss',
    feedUrl: 'https://pitchfork.com/feed/feed-album-reviews/rss',
    badge: 'PITCHFORK',
    description: '权威独立音乐专辑评测，增量抓取评论页真实分数、BNM 与厂牌标签'
  },
  {
    id: 'stereogum',
    name: 'Stereogum AOTW',
    tier: '核心乐评 · 每周专辑',
    region: 'global',
    category: 'critical',
    url: 'https://www.stereogum.com/category/reviews/album-of-the-week/',
    feedType: 'rss',
    feedUrl: 'https://www.stereogum.com/category/reviews/album-of-the-week/feed/',
    slow: true,
    timeoutMs: 30000,
    itemLimit: 24,
    badge: 'STEREOGUM',
    description: '每周重点唱片长评（Album of the Week）'
  },
  {
    id: 'fantano',
    name: 'The Needle Drop',
    tier: '视频乐评 · 含评分解析',
    region: 'global',
    category: 'critical',
    url: 'https://www.youtube.com/c/theneedledrop',
    feedType: 'youtube_rss',
    feedUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCt7fwAhXDy3oNFTAzF2o8Pw',
    badge: 'TND / FANTANO',
    description: 'Anthony Fantano 专辑评测与 Weekly Track Roundup'
  },

  // ================= 全球 · 先锋与地下挖掘 (Global Underground) =================
  {
    id: 'thequietus',
    name: 'The Quietus',
    tier: '先锋独立 · 英国老牌媒体',
    region: 'global',
    category: 'underground',
    url: 'https://thequietus.com',
    feedType: 'rss',
    feedUrl: 'https://thequietus.com/feed/',
    waf: 'intermittent-cloudflare',
    badge: 'THE QUIETUS',
    description: '激进前卫摇滚、实验电子、后朋与非主流乐潮'
  },
  {
    id: 'gorillavsbear',
    name: 'Gorilla vs. Bear',
    tier: '地下雷达 · 独立/梦泡/电子',
    region: 'global',
    category: 'underground',
    url: 'https://www.gorillavsbear.net',
    feedType: 'rss',
    feedUrl: 'https://www.gorillavsbear.net/feed/',
    itemLimit: 25,
    badge: 'GORILLA VS BEAR',
    description: '老牌独立挖掘博客，聚焦 Dream Pop、Indie、地下电子与首播单曲'
  },
  {
    id: 'aquariumdrunkard',
    name: 'Aquarium Drunkard',
    tier: '先锋挖掘 · 迷幻/爵士/实验',
    region: 'global',
    category: 'underground',
    url: 'https://aquariumdrunkard.com',
    feedType: 'rss',
    feedUrl: 'https://aquariumdrunkard.com/feed/',
    itemLimit: 18,
    badge: 'AQUARIUM DRUNKARD',
    description: '聚焦迷幻摇滚、灵性爵士、实验民谣与冷门重发挖掘'
  },
  {
    id: 'bandcamp_daily',
    name: 'Bandcamp Daily',
    tier: '去中心化策展（反爬受限中）',
    region: 'global',
    category: 'underground',
    url: 'https://daily.bandcamp.com',
    feedType: 'rss',
    feedUrl: 'https://daily.bandcamp.com/feed',
    waf: 'bot-challenge',
    unstable: true,
    badge: 'BANDCAMP DAILY',
    description: '独立厂牌与专辑深度挖掘（当前源站返回反爬挑战页，解除后自动恢复）'
  },

  // ================= 全球 · 现场直听与播客 (Live & Direct Audio) =================
  {
    id: 'kexp',
    name: 'Live on KEXP',
    tier: '现场直听 · 西雅图独立电台',
    region: 'global',
    category: 'live',
    url: 'https://www.youtube.com/@kexp',
    feedType: 'youtube_rss',
    feedUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC3I2GFN_F8WudD_2jUZbojA',
    itemLimit: 15,
    badge: 'KEXP LIVE',
    description: '全球独立/后朋/实验乐队录音室全编制现场直听'
  },
  {
    id: 'tinydesk',
    name: 'NPR Tiny Desk',
    tier: '现场直听 · 办公桌音乐会',
    region: 'global',
    category: 'live',
    url: 'https://www.youtube.com/@nprmusic',
    feedType: 'youtube_rss',
    feedUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC4eYXhJI4-7wSWc8UNRwD4A',
    itemLimit: 15,
    badge: 'TINY DESK',
    description: 'NPR Music 招牌不插电现场与新声首演'
  },
  {
    id: 'colors',
    name: 'COLORS',
    tier: '现场直听 · 柏林单色棚',
    region: 'global',
    category: 'live',
    url: 'https://www.youtube.com/@COLORSxSTUDIOS',
    feedType: 'youtube_rss',
    feedUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UC2Qw1dzXDBAZPwS7zm37g8g',
    itemLimit: 15,
    badge: 'COLORS SHOW',
    description: '极简单色视觉棚，聚焦另类 R&B、Neo-Soul、地下说唱与先锋流行'
  },
  {
    id: 'npr_allsongs',
    name: 'All Songs Considered',
    tier: '音频直听 · 新歌周报播客',
    region: 'global',
    category: 'live',
    url: 'https://www.npr.org/sections/allsongs/',
    feedType: 'podcast_rss',
    feedUrl: 'https://feeds.npr.org/510019/podcast.xml',
    itemLimit: 10,
    badge: 'NPR AUDIO',
    description: 'NPR 新歌精选与 New Music Friday 原声音频直听'
  },

  // ================= 华语独立 (Sinophone Indie) =================
  {
    id: 'streetvoice_blow',
    name: '吹音乐 Blow',
    tier: '华语独立 · 街声媒体',
    region: 'sinophone',
    category: 'sinophone',
    url: 'https://blow.streetvoice.com',
    feedType: 'rss',
    feedUrl: 'https://blow.streetvoice.com/feed/',
    itemLimit: 15,
    badge: '吹音乐 BLOW',
    description: '街声旗下华语独立音乐前线，发片速报、新歌 MV 与深度对谈'
  },
  {
    id: 'freshmusic',
    name: 'Freshmusic',
    tier: '华语乐评 · 新马独立标杆',
    region: 'sinophone',
    category: 'sinophone',
    url: 'https://freshmusic.sg',
    feedType: 'rss',
    feedUrl: 'https://freshmusic.sg/feed/',
    itemLimit: 12,
    badge: 'FRESHMUSIC',
    description: '立足新马与华语独立圈的中立乐评、金音/金曲观察与新专推荐'
  },
  {
    id: 'ysolife',
    name: '乐手巢 YSOLIFE',
    tier: '华语独立 · 摇滚与现场',
    region: 'sinophone',
    category: 'sinophone',
    url: 'https://ysolife.com',
    feedType: 'rss',
    feedUrl: 'https://ysolife.com/feed/',
    itemLimit: 16,
    badge: '乐手巢',
    description: '独立乐团发片、音乐节阵容、独立厂牌与声音器材资讯'
  }
];

/** 侧栏静态书签：无公开订阅源但值得常逛的独立唱片店与社区 */
export const CURATED_BOOKMARKS = [
  { name: 'Boomkat', desc: '曼彻斯特先锋唱片店 Staff Picks', url: 'https://boomkat.com/topten' },
  { name: 'Bandcamp Daily', desc: '去中心化独立厂牌精选', url: 'https://daily.bandcamp.com/' },
  { name: 'StreetVoice 街声即时榜', desc: '华语独立新歌排行', url: 'https://streetvoice.com/music/charts/24hr/' },
  { name: 'NTS Radio', desc: '伦敦地下先锋电台 Mixtapes', url: 'https://www.nts.live/infinite-mixtapes' },
  { name: 'RYM 2026 Charts', desc: '硬核乐迷年度高分榜', url: 'https://rateyourmusic.com/charts/top/album/2026/' }
];

/** 抓取与补全调优参数（单一配置入口） */
export const FETCH_POLICY = {
  timeoutMs: 20000,         // 默认单次请求超时
  retries: 2,               // 网络层失败重试次数（403/404/410 确定性失败不重试）
  backoffMs: 800,           // 退避基数：800 / 1600ms
  itemLimit: 30,            // 默认每源保留条目上限（单源可覆写）
  newHours: 48,             // 首次入库 48 小时内标记为 NEW
  maxFreshDays: 21,         // 近 21 天视为“近期新声”（原 45 天过宽）
  enrichLimit: 40,          // 单轮最多精修多少条 Pitchfork 详情页（og:title + 真实分数/BNM/流派）
  enrichConcurrency: 5,     // Pitchfork 精修并发度
  previewEnrichLimit: 35,   // 单轮最多向 iTunes Search API 补全多少条 30s 真实试听（规避 429 限流）
  previewDelayMs: 450,      // iTunes 请求节流间隔（避免触发限流）
  previewRetryMissDays: 7,  // iTunes 未命中记录 7 天后再重试（等新专上架流媒体）
  seenRetentionDays: 180    // firstSeenAt 索引保留天数
};

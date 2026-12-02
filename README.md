# SONIC RADAR v2 · 全球与华语独立音乐挖掘雷达

> **摆脱算法滞后，直连一手发行、现场演出与华语独立新声。**
> 零运行时依赖、数据与视图解耦的个人日常挖歌台：30 秒真实试听、连续自动播、48h 新上榜与上次访问增量、本地待听箱与键盘挖歌流。

**在线访问：<https://frkocnluo.github.io/music-tracker/>**

---

## v2 核心升级（架构升级版）

- **🎧 真实可直听（而非乐评人讲话或合成器假音）**
  - 构建期通过 **iTunes Search API**（零 Key，支持全球与华语）为发行条目补全 30 秒真实 `.m4a` 试听与高清封面，并跨轮缓存在 `_build/cache.json`；
  - 接入 **Live on KEXP / NPR Tiny Desk / COLORS / NPR All Songs Considered** 等现场与原生音频播客源；
  - 底部试听台提供**真实可拖拽进度条、计时器、上一首/下一首、以及 30s 结束自动连播下一张**。
- **🌏 全球 + 华语独立双视野（14 路信源，移除了停更 3 年的僵尸源）**
  - 权威乐评：Pitchfork Reviews（单次详情页抓取**真实数字分数 / BNM / BNR / 流派 / 厂牌**）、Stereogum AOTW、The Needle Drop；
  - 先锋地下：The Quietus、Gorilla vs. Bear、Aquarium Drunkard、Bandcamp Daily（受反爬拦截时保留快照并诚实标注）；
  - 现场与电台：Live on KEXP、NPR Tiny Desk、COLORS、NPR All Songs Considered；
  - 华语独立：吹音乐 Blow（街声）、Freshmusic、乐手巢 YSOLIFE。
- **⚡ 增量感知与本地挖歌工作流**
  - 基于 `<guid>` 稳定主键与 `firstSeenAt` 索引，区分 **NEW（48h 内首见）** 与 **上次访问后新增（`+N`）**；
  - 默认进入「发行」视图，将「现场与电台」「专栏资讯」分层，避免新闻特稿冲淡选碟；
  - 内置本地 **待听箱（Crate）**（含过期归档快照、1 行个人听感笔记、复制 Markdown 清单、JSON 导入导出）、**标已听 + 隐藏已听**、**单源直筛**、**首选听歌平台偏好**与**键盘挖歌流（`J/K` `Space` `N/P` `S` `X` `/`）**。
- **🧱 数据与视图彻底拆分 & 干净的 Git 历史**
  - `index.html` 瘦身至 ~11 KB 应用骨架（gzip ~4 KB），数据独立输出为 `data/radar.json`（前端分页加载，首屏 36 条）；
  - `.github/workflows/update-and-deploy.yml` 切换为官方 **`actions/deploy-pages`** + `actions/cache`，不再向 `master` 回写构建产物。

---

## 目录结构

```
_build/
  sources.mjs   # 14 路信源拓扑、唱片店书签与 FETCH_POLICY
  fetch.mjs     # 并发重试抓取、guid/firstSeenAt 增量、Pitchfork 真实分数精修、iTunes 30s 试听补全
  data.mjs      # 归一化、跨源共识合并、中英文流派/艺人提取
  scores.mjs    # 零编造真实评分解析（Pitchfork 数字分/BNM + Fantano 真实打分）
  layout.mjs    # 轻量 HTML 应用壳（按 CSS/JS 内容哈希打版本，避免无效 diff）
  build.mjs     # 原子写入 data/radar.json + index.html（空数据保护）
  serve.mjs     # 本地预览服务（目录穿越防护 + gzip）
  report.mjs    # CI Job Summary 信源健康度与试听覆盖率报告
  e2e.mjs       # 零依赖真实浏览器 CDP 交互回归（34 项断言）
  cache.json    # v3 增量缓存（per-source 状态、enrichment、previewCache、seenIndex）
data/
  featured.json # 手动策展首页精选（完全独立于自动抓取，构建仅校验不覆盖）
  radar.json    # 构建产物：前端运行时数据源
assets/
  css/style.css # Archival Record-Shop 编辑部亮色设计系统
  js/app.js     # 状态驱动前端、播放器连播队列、待听箱持久化与键盘导航
.github/workflows/update-and-deploy.yml  # 每 12h 抓取并通过 GitHub Actions 发布 Pages
```

---

## 如何手动更新首页精选（`data/featured.json`）

站点默认进入大画幅「**精选**」策展首页，由 [`data/featured.json`](data/featured.json) 驱动。**`_build/fetch.mjs` 与 GitHub Actions 自动同步永远不会修改或覆盖该文件**；`_build/build.mjs` 仅在构建时校验 JSON 语法并写入内容哈希用于缓存刷新。

### 1. 五种预设展幅版式（`rows[].layout`）

桌面端采用 18 列展览画册网格（行内 6px 极细缝隙 × 行间超大纯白留白），平板自动折成 2 列、手机折成单列：

| `layout` 值 | 构图说明 | 建议条目数 |
| --- | --- | --- |
| `diptych-centered` | 居中双联画，左右两侧留白（跨第 3–9、10–16 列） | 2 |
| `triptych-equal` | 满幅等宽三联（每项跨 6 列） | 3 |
| `triptych-staggered` | 不等宽/不等高错落三联，顶端对齐（6 / 4 / 8 列） | 3 |
| `diptych-bleed` | 满幅超大双联（每项跨 9 列） | 2 |
| `solo-editorial` | 单件策展特写：左侧大画幅（10 列）+ 右侧长篇策展笔记（7 列） | 1 |

### 2. 两种条目写法（可自由混排）

- **引用模式**：填写 `entryId`（取自 `data/radar.json` 条目的 `id`），自动继承封面、30 秒试听 / 现场嵌入、外链与待听箱同步，同时可用 `note`、`aspect`、`cover`、`images`、`title`、`artist` 等字段按需覆写。
- **完全自订模式**：不写 `entryId`，直接手写任意站外唱片、老碟或私有推荐；封面既支持外链 URL，也支持仓库内相对路径（如 `assets/featured/my-cover.jpg`）。若提供 `images: [...]` 数组（2 张及以上），画幅将自动开启左右翻页与 `1 / N` 计数。

```json
{
  "edition": "ISSUE 01 · WINTER SELECTION",
  "intro": "一句话本期策展导语",
  "rows": [
    {
      "layout": "diptych-centered",
      "items": [
        {
          "entryId": "sr-2u36bp",
          "aspect": "4 / 5",
          "note": "简短墙签评语（可选）",
          "images": ["https://.../cover-1.jpg", "assets/featured/detail-2.jpg"]
        },
        {
          "title": "自定义唱片名",
          "artist": "音乐人",
          "year": "2026",
          "genres": ["Ambient", "Art Pop"],
          "aspect": "4 / 5",
          "cover": "assets/featured/cover.jpg",
          "audioSrc": "https://.../preview.m4a",
          "embedId": "可选 YouTube 视频 ID",
          "url": "https://...",
          "note": "策展笔记"
        }
      ]
    }
  ]
}
```

编辑保存 `data/featured.json` 后，运行 `node _build/build.mjs` 更新 `index.html` 的缓存哈希并提交推送即可生效。

---

## 本地开发与验证

零运行时依赖，需要 Node.js 18+（建议 22）：

```bash
# 1. 拉取全部信源并补全 Pitchfork 评分与 iTunes 30s 试听
node _build/fetch.mjs

# 2. 生成 data/radar.json 与轻量 index.html
node _build/build.mjs

# 3. 查看信源健康度与试听覆盖率报告
node _build/report.mjs

# 4. 启动本地预览服务（http://127.0.0.1:4174）
node _build/serve.mjs

# 5. 运行真实 Chrome/Edge CDP 浏览器交互回归（34 项断言）
node _build/e2e.mjs
```

也可直接用 npm 脚本：`npm run ci` / `npm run dev` / `npm run e2e`。

> **GitHub Pages 发布提示**：由于工作流已从“回写 `master`”切换为 `actions/deploy-pages`，推送后请在 GitHub 仓库的 **Settings → Pages → Build and deployment → Source** 中将发布源设为 **GitHub Actions**。

---

## License

MIT License. 唱片封面、试听音频片段与乐评摘要版权均归原音乐人、厂牌及出版媒体所有。

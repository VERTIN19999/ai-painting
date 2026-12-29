# 画境 · AI 绘画工坊

一个在本机运行的简易 AI 绘画网站：**零第三方依赖**（纯 Node.js 标准库 + 原生前端），双击 `启动.bat` 即可在浏览器里使用。

支持接入以下绘画模型 API（在右上角「设置」里填 API Key 即可切换）：

| 平台 | 模型 | 接口 |
| --- | --- | --- |
| 火山方舟（Seedream · 即梦同源） | Seedream 5.5 / 5.0 Pro / 5.0 Flash / 5.0 Lite / 4.5 / 4.0 / 3.0，支持自定义 Endpoint ID | `POST /api/v3/images/generations` |
| 阿里百炼（Qwen-Image · 万相） | Qwen-Image 3.0 Pro / 3.0 / 2.1 Pro / 2.1 Turbo / 2.0 Pro / 2.0，万相 2.7 Pro / 2.7 / 2.6 文生图，支持自定义模型名 | `POST /api/v1/services/aigc/multimodal-generation/generation` |
| MiniMax（H3 Image · 海螺） | MiniMax-H3-Image-Highspeed / MiniMax-H3-Image（文生图 + 1–16 张参考图编辑），经典 image-01 / image-01-live（仅文生图），支持自定义模型名 | `POST /v1/images/generations`、`POST /v1/images/edits`、`POST /v1/image_generation` |
| Google Gemini | Gemini 3 Pro Image / 3.1 Flash Image / 3.1 Flash Lite Image / 2.5 Flash Image | `POST /v1beta/models/{model}:generateContent` |
| OpenAI 兼容 | GPT Image 1.5 / GPT Image 1 / DALL·E 3，或任意自定义模型（OpenRouter、硅基流动、New API / one-api 中转等） | `POST /images/generations`、`POST /images/edits` |
| 演示模式 | 内置占位图，不需要 Key、不产生费用 | 本地生成 SVG |

## 下载

- **普通用户**：到 [Releases](https://github.com/VERTIN19999/ai-painting/releases/latest) 下载 `HuaJing-AI-Painting-v1.1.0.zip`，解压后双击 `启动.bat` 即可（需要 Node.js 20+，项目零依赖，无需 `npm install`）。
- **开发者**：在仓库页面点击 **Code → Download ZIP**，或直接 `git clone`。

## 启动

1. 双击 `启动.bat`（会自动探测系统 Node.js，找不到时会尝试 DeepSeek Harness 自带的 Node 运行时）。
2. 浏览器自动打开 `http://127.0.0.1:8787`（端口被占用时会自动顺延）。
3. 关闭黑窗口即退出服务。

> 需要 Node.js 20+。项目没有任何 npm 依赖，不需要 `npm install`。

## 功能一览

- **创作台**：文生图 / 图生图（参考图可点击上传、拖拽、Ctrl+V 粘贴）/ 批量出图（1–6 张，2 路并发队列，可单张重试或取消）。
- **模型与参数**：按平台选择模型；8 种画面比例；1K / 1.5K / 2K / 4K 档位（按模型能力自动限制）；负面提示词；随机种子；提示词智能改写开关。
- **风格预设**：16 种画风（轻小说插画、日系赛璐璐、黑白漫画、厚涂、水彩、赛博朋克、国风……），最多叠加 3 个。
- **提示词反推**：上传参考图或对任意作品点「反推」，用当前平台的视觉模型（Qwen-VL / Doubao Vision / MiniMax-M4 / Gemini / GPT 等）反写绘画提示词。
- **局部重绘**：在作品上涂抹蒙版 + 填写修改要求 → 自动生成「原图 + 红色标注图 + alpha 蒙版」，对支持编辑的模型（Qwen-Image、万相 2.7、Seedream 4.0+、Gemini、GPT Image 等）进行局部重绘；OpenAI 兼容的 `images/edits` 会直接传 `mask` 参数。
- **画廊**：瀑布流展示全部作品，支持搜索、平台筛选、收藏、排序、大图详情、上一张/下一张、下载、以图生图、局部重绘、反推、复用参数、删除。生成的图片都会立即转存到本机 `data/images/`，不受 API 临时链接过期影响。
- **模板库**：内置风格预设 + 「我的模板」（保存整套配方：提示词、负面词、平台模型、比例、档位、数量、风格）。
- **额度中心**：
  - **账户余额**：火山方舟（火山引擎 AK/SK → `QueryBalanceAcct`）、阿里百炼（阿里云 AK/SK → `QueryAccountBalance`）、MiniMax（官方 `GET /v1/admin/balance`，需 Admin API Key；订阅 Key `sk-cp-…` 会查询 M Plan 5 小时 / 周期额度剩余百分比；普通 Key 会尝试 `/account/query_balance` 等余额接口）、OpenAI 兼容平台自动探测（OpenRouter `/api/v1/credits`、硅基流动 `/v1/user/info`、通用 `/balance`、DeepSeek `/user/balance`、one-api / new-api `/dashboard/billing/*`）；Gemini 没有公开余额接口，只校验 Key 是否有效；演示模式无额度限制。
  - **模型用量**：按平台分组列出每个模型在本应用内的调用次数、生成张数、失败次数、最近使用时间（保存在 `data/usage.json`）。
  - 说明：官方平台均未开放「按模型查询剩余额度 / 免费额度」的 API，模型级精确剩余额度请以各平台控制台为准；本页展示平台账户余额 + 本应用用量。

## 各平台 API Key 获取

- 火山方舟：<https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey>（记得在「开通管理」里开通对应模型）
- 阿里百炼：<https://bailian.console.aliyun.com/?apiKey=1#/api-key>
- MiniMax：<https://platform.minimax.cn/>（国内站默认 `https://api.minimax.cn`；国际站可把 Base URL 改成 `https://api.minimax.io`）
- Google Gemini：<https://aistudio.google.com/app/apikey>
- OpenAI / 第三方兼容：在对应平台创建，并把 Base URL 改成对应地址（如 OpenRouter 填 `https://openrouter.ai/api/v1`）

也可以用环境变量提供 Key（UI 未填写时生效）：`ARK_API_KEY`、`DASHSCOPE_API_KEY`、`MINIMAX_API_KEY`、`GEMINI_API_KEY`（或 `GOOGLE_API_KEY`）、`OPENAI_API_KEY`；余额查询用的 `MINIMAX_ADMIN_API_KEY`。

### 余额查询用的 AK/SK（可选）

方舟 / 百炼的模型 API Key 本身不能查询账户余额，需要额外填一对**只读**的云账号密钥：

- 火山引擎：控制台 → 访问控制 → 访问密钥，建议创建 IAM 子用户并只授予 `billing:QueryBalanceAcct` 权限（服务名 billing）。
- 阿里云：控制台 → 访问控制 RAM → 用户，建议创建 RAM 子用户并只授予 `AliyunBSSReadOnlyAccess`（或 `bss:DescribeAcccount`）权限。国际站可在 Base URL 中填 `dashscope-intl` 地址，会自动使用 `business.ap-southeast-1.aliyuncs.com`。

- MiniMax：在「设置 → MiniMax」填 **Admin API Key（管理密钥）**，额度中心会通过官方 `GET /v1/admin/balance` 显示按量付费钱包的可用总额、现金、代金券、透支额度与欠费；不填时订阅 Key（`sk-cp-…`）显示 M Plan 5 小时 / 周窗口剩余百分比，普通 Key 会尝试 `/account/query_balance`（非正式接口，可能随官方调整失效）。

这些查询都是只读操作、不产生费用，凭据与 API Key 一样只保存在本机 `data/config.json`。

## 目录结构

```
ai-painting/
├─ 启动.bat              一键启动（自动寻找 Node 运行时并打开浏览器）
├─ server.js             本地 HTTP 服务器（静态文件 + /api/* 代理 + /media/*）
├─ lib/
│  ├─ providers.js       各平台生图 / 视觉反推适配器、提示词拼接
│  ├─ size.js            比例 + 档位 → 各平台实际像素尺寸
│  ├─ balance.js         余额查询（火山 / 阿里云签名、OpenAI 兼容接口探测、Gemini Key 校验）
│  ├─ store.js           data/ 下的配置、图库、模板、用量、余额缓存读写
│  └─ image.js           base64 / 下载 / MIME 嗅探 / 宽高探测
├─ public/
│  ├─ index.html
│  ├─ favicon.svg
│  ├─ css/app.css
│  └─ js/
│     ├─ catalog.js      前后端共享目录（平台、模型、比例、风格预设、示例提示词）
│     ├─ app.js          创作台主逻辑、生成队列、设置弹窗
│     ├─ gallery.js      画廊页 + 大图详情
│     ├─ templates.js    模板库
│     ├─ quota.js        额度中心
│     ├─ mask.js         局部重绘蒙版编辑器
│     ├─ api.js          后端 API 封装
│     └─ ui.js           图标、toast、弹层、图片压缩等工具
└─ data/                 运行时数据（自动生成）
   ├─ config.json        API Key / Base URL / 视觉模型 / AK·SK（敏感，勿分享）
   ├─ gallery.json       作品元数据
   ├─ images/            生成的原图
   ├─ templates.json     我的模板
   ├─ usage.json         本应用调用与出图统计
   └─ balance-cache.json 最近一次余额查询快照
```

## 常见问题

- **图生图 / 局部重绘报 400**：多为模型不支持参考图（如 Seedream 3.0、万相 2.6 文生图、DALL·E 3），或 OpenAI 兼容服务的图生图方式不对——在「设置 → OpenAI 兼容 → 图生图接口方式」里切换 `images/edits` / `json`。局部重绘建议用 Qwen-Image 3.0 / 2.1、万相 2.7、Seedream 4.x+、Gemini 3 系、GPT Image。
- **报模型不存在 / 未开通**：方舟、百炼需要先在控制台开通对应模型；也可以在下拉框里选「自定义模型…」直接填 Model ID 或 Endpoint ID（`ep-...`）。
- **Seedream 水印**：请求已固定 `watermark: false`，如平台仍出水印请检查账号权限。
- **MiniMax 耗时与计费**：H3 Image 服务端最长可等待 600 秒（客户端超时已设为 620 秒）；接口不幂等，客户端超时或断开后服务端仍会完成生成并计费，所以生成中不要重复点击。H3 系列不支持蒙版式局部重绘，本应用会把「原图 + 红色标注图」一起交给 `/v1/images/edits` 进行编辑；经典 `image-01` 仅支持文生图。
- **端口被占用**：服务器会自动尝试 8787–8807，以黑窗口打印的地址为准。
- **数据备份**：直接复制整个 `data/` 目录即可。
- **安全**：服务只监听 `127.0.0.1` 并校验 Host，仅本机可访问；`data/config.json` 中保存了 API Key，请勿把它分享给别人或上传到公开仓库。

## 更新日志

### v1.1.0

- 新增 **MiniMax（H3 Image · 海螺）** 平台：MiniMax-H3-Image / Highspeed（文生图 + 1–16 张参考图编辑）、经典 image-01 / image-01-live、自定义模型
- MiniMax 视觉反推（默认 `MiniMax-M4`）与额度中心：Admin API Key 官方余额查询（`/v1/admin/balance`）、订阅 Key M Plan 周期剩余百分比
- 界面换代：黑白极简视觉、全新 Logo 与排版、灵感示例列表，设置 / 模板 / 画廊 / 额度中心页面同步升级
- 余额与凭据引导优化：待配置凭据一键跳转并高亮对应设置项，额度状态展示更清晰

### v1.0.0

- 首个版本：火山方舟 Seedream / 阿里百炼 Qwen-Image·万相 / Gemini / OpenAI 兼容 + 演示模式，创作台、画廊、模板库、额度中心

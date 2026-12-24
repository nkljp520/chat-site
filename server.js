// 飞聊 - 零依赖 Node 服务器（Render 免费版部署）
// 功能：群聊房间、图片/视频、语音消息、1对1语音通话(WebRTC+轮询信令)、头像/昵称、公告、管理员后台
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const zlib = require('zlib');
const PORT = process.env.PORT || 3000;
const DATA = path.join(__dirname, 'data.json');
let db = { messages: [], rooms: [{ id: 'hall', name: '大厅', ts: Date.now() }], media: {}, moments: [], videos: [], users: {}, accounts: {}, sessions: {}, announcement: '', banned: [], adminPassword: 'wang123', demoPassword: '', viewerPassword: 'look888', settings: { googleLogin: true, githubLogin: true, passwordLogin: true, phoneLogin: true, register: true, emailCode: true, captcha: true, maintenance: false, siteName: '飞聊' } };
try { db = Object.assign(db, JSON.parse(fs.readFileSync(DATA, 'utf8'))); } catch (e) {}
if (!db.adminPassword || db.adminPassword === 'lp888') db.adminPassword = 'wang123';
if (typeof db.viewerPassword !== 'string') db.viewerPassword = 'look888'; // 只读管理密码，空串=关闭
if (typeof db.viewerEnabled !== 'boolean') db.viewerEnabled = true; // 只读账号开关，关掉立即失效
if (!Array.isArray(db.viewerLoginLog)) db.viewerLoginLog = [];
function ensureHall() { if (!Array.isArray(db.rooms)) db.rooms = [];
  if (!db.rooms.some(r => r && r.id === 'hall')) db.rooms.unshift({ id: 'hall', name: '大厅', ts: Date.now() }); }
ensureHall();
if (!db.media) db.media = {};
if (!db.moments) db.moments = [];
if (!db.videos) db.videos = [];
if (!db.videoMeta || typeof db.videoMeta !== 'object') db.videoMeta = {};
if (!db.users) db.users = {};
if (!db.accounts) db.accounts = {};
if (!db.sessions) db.sessions = {};
if (!db.settings || typeof db.settings !== 'object') db.settings = {};
['googleLogin','githubLogin','passwordLogin','phoneLogin','register','emailCode','captcha'].forEach(k=>{ if (typeof db.settings[k] !== 'boolean') db.settings[k] = true; });
if (typeof db.settings.maintenance !== 'boolean') db.settings.maintenance = false;
if (!db.settings.siteName) db.settings.siteName = '飞聊';
db.messages.forEach(m => { if (!m.room) m.room = 'hall'; if (!m.type) m.type = 'text'; });
if (!db.messages.length) db.messages.push({ id: 1, nick: '豆包', text: '欢迎来到飞聊，在这里随便聊。', type: 'text', room: 'hall', ts: Date.now() });

// 视频号预置内容：B站热门 + Pexels免费素材 + 开源样本，用户发布的排最前
const SAMPLE_VIDEOS = [
  // [id, 作者, 文案, type, url或bvid]
  ['bili-qianbenying', '哔哩哔哩', '古筝《千本樱》🎵 B站镇站之宝，第一个千万播放', 'bilibili', 'BV1Sx411T7QQ'],
  ['pexels-water1', '飞聊精选', '水波荡漾 💧 看着就解压（Pexels免费素材）', 'video', 'https://videos.pexels.com/video-files/30474810/13058647_360_640_60fps.mp4'],
  ['bili-xinbaodao', '哔哩哔哩', '猛男版新宝岛 🕺 B站梗文化名场面', 'bilibili', 'BV1j4411W7F7'],
  ['pexels-snow', '飞聊精选', '白雪皚皚 ❄️ 冬日氛围感拉满（Pexels免费素材）', 'video', 'https://videos.pexels.com/video-files/6180488/6180488-sd_640_360_25fps.mp4'],
  ['bili-zhaobenshan', '哔哩哔哩', '赵本山念诗之王 😂 鬼畜文化代表作', 'bilibili', 'BV1bW411n7fY'],
  ['pexels-dance', '飞聊精选', '中国舞 💃 衣袂飘飘（Pexels免费素材）', 'video', 'https://videos.pexels.com/video-files/38178031/16208101_360_640_30fps.mp4'],
  ['bili-yuanshen', '哔哩哔哩', '《原神》序曲PV「致终幕的欢宴」🎭', 'bilibili', 'BV1ss4y1k7CD'],
  ['pexels-water2', '飞聊精选', '涟漪 🌊 慢下来感受水面（Pexels免费素材）', 'video', 'https://videos.pexels.com/video-files/31160554/13313541_360_640_60fps.mp4'],
  ['bili-guichu', '哔哩哔哩', 'B站最强鬼畜阵容 🔥 08年至23年经典鬼畜大作', 'bilibili', 'BV1PV4y1177z'],
  ['sample-sintel', '飞聊精选', '辛特尔 🐉 少女寻找小龙，开源动画电影预告', 'video', 'https://media.w3.org/2010/05/sintel/trailer.mp4'],
  ['sample-bunny', '飞聊精选', '大雄兔 🐰 森林大兔子反击记，经典开源动画', 'video', 'https://media.w3.org/2010/05/bunny/movie.mp4'],
  ['sample-oceans', '飞聊精选', '海洋 🌊 海底世界纪录片片段', 'video', 'https://vjs.zencdn.net/v/oceans.mp4'],
  ['sample-flower', '飞聊精选', '花开 🌸 CC0免费素材短片', 'video', 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4'],
  ['sample-jellyfish', '飞聊精选', '水母 🪼 深海精灵漂游', 'video', 'https://test-videos.co.uk/vids/jellyfish/mp4/h264/360/Jellyfish_360_10s_1MB.mp4'],
];
function seedSampleVideos() {
  const keep = new Set(SAMPLE_VIDEOS.map(x => 'sample-' + x[0]));
  db.videos = db.videos.filter(v => !v.sample || keep.has(v.id));
  SAMPLE_VIDEOS.forEach(([key, nick, text, type, src], i) => {
    const id = 'sample-' + key;
    const fields = { nick, text, type, sample: true,
      url: type === 'bilibili' ? '' : src, bvid: type === 'bilibili' ? src : '', cover: '',
      ts: 1700000000000 + (SAMPLE_VIDEOS.length - i) * 1000 };
    const exist = db.videos.find(v => v.id === id);
    if (exist) Object.assign(exist, fields);
    else db.videos.push({ id, avatar: '', mediaId: '', likes: [], comments: [], ...fields });
  });
}
function save() { try { fs.writeFileSync(DATA, JSON.stringify(db)); } catch (e) {} }
seedSampleVideos();
save();
function shuffleArr(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
// B站公开热门接口：缓存1小时，失败降级为空（只剩预置种子），不崩
const biliCache = {}; // pn -> {ts, list}
function fetchBiliPopular(pn) {
  return new Promise(resolve => {
    const hit = biliCache[pn];
    if (hit && Date.now() - hit.ts < 60 * 60 * 1000) return resolve(hit.list);
    const req = https.get('https://api.bilibili.com/x/web-interface/popular?ps=50&pn=' + pn, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
        'Referer': 'https://www.bilibili.com/' }, timeout: 5000 }, r => {
      let buf = ''; r.on('data', c => { buf += c; if (buf.length > 2e6) req.destroy(); });
      r.on('end', () => {
        try {
          const d = JSON.parse(buf);
          if (d.code !== 0 || !d.data || !Array.isArray(d.data.list)) throw 0;
          const list = d.data.list.filter(x => x.bvid).map(x => ({
            id: 'bili-' + x.bvid, nick: (x.owner && x.owner.name) || '哔哩哔哩',
            avatar: (x.owner && x.owner.face) || '', text: x.title || 'B站热门视频',
            type: 'bilibili', bvid: x.bvid, cover: String(x.pic || '').replace(/^http:/, 'https:'),
            sample: true, popular: true, ts: (x.pubdate || 0) * 1000 }));
          biliCache[pn] = { ts: Date.now(), list };
          resolve(list);
        } catch (e) { resolve(hit ? hit.list : []); }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve(hit ? hit.list : []); });
    req.on('error', () => resolve(hit ? hit.list : []));
  });
}

// B站搜索：普通 search/type 接口会被风控（返回HTML），改用 WBI 签名版 wbi/search/type，缓存10分钟，失败降级只返本地
const biliSearchCache = {}; // q|pn -> {ts, list}
let biliWbiKeys = null; // {ts, mixin}
const WBI_TAB = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52];
const BILI_HEADERS = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
  'Referer': 'https://www.bilibili.com/' };
function biliGetJson(url) {
  return new Promise(resolve => {
    const req = https.get(url, { headers: BILI_HEADERS, timeout: 5000 }, r => {
      let buf = ''; r.on('data', c => { buf += c; if (buf.length > 2e6) req.destroy(); });
      r.on('end', () => { try { resolve(JSON.parse(buf)); } catch (e) { resolve(null); } });
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
  });
}
async function biliMixinKey() {
  if (biliWbiKeys && Date.now() - biliWbiKeys.ts < 60 * 60 * 1000) return biliWbiKeys.mixin;
  const d = await biliGetJson('https://api.bilibili.com/x/web-interface/nav');
  const w = d && d.data && d.data.wbi_img;
  if (!w) return biliWbiKeys ? biliWbiKeys.mixin : '';
  const img = String(w.img_url || '').split('/').pop().split('.')[0];
  const sub = String(w.sub_url || '').split('/').pop().split('.')[0];
  const mixin = WBI_TAB.map(i => (img + sub)[i] || '').join('').slice(0, 32);
  biliWbiKeys = { ts: Date.now(), mixin };
  return mixin;
}
async function fetchBiliSearch(q, pn) {
  const key = q + '|' + pn;
  const hit = biliSearchCache[key];
  if (hit && Date.now() - hit.ts < 10 * 60 * 1000) return { ok: true, list: hit.list };
  try {
    const mixin = await biliMixinKey();
    if (!mixin) throw 0;
    const params = { search_type: 'video', keyword: q, page: String(pn),
      wts: String(Math.floor(Date.now() / 1000)) };
    const qs = Object.keys(params).sort()
      .map(k => k + '=' + encodeURIComponent(params[k])).join('&');
    params.w_rid = crypto.createHash('md5').update(qs + mixin).digest('hex');
    const url = 'https://api.bilibili.com/x/web-interface/wbi/search/type?' +
      Object.keys(params).map(k => k + '=' + encodeURIComponent(params[k])).join('&');
    const d = await biliGetJson(url);
    if (!d || d.code !== 0 || !d.data || !Array.isArray(d.data.result)) throw 0;
    const list = d.data.result.filter(x => x && x.bvid).map(x => ({
      id: 'bili-' + x.bvid, nick: x.author || '哔哩哔哩',
      avatar: String(x.upic || '').replace(/^http:/, 'https:'),
      text: String(x.title || 'B站视频').replace(/<[^>]+>/g, ''),
      type: 'bilibili', bvid: x.bvid,
      cover: String(x.pic || '').replace(/^\/\//, 'https://').replace(/^http:/, 'https:'),
      play: Number(x.play) || 0, sample: true, searched: true,
      ts: (x.pubdate || 0) * 1000 }));
    biliSearchCache[key] = { ts: Date.now(), list };
    const keys = Object.keys(biliSearchCache);
    if (keys.length > 100) keys.slice(0, keys.length - 100).forEach(k => delete biliSearchCache[k]);
    return { ok: true, list };
  } catch (e) {
    return hit ? { ok: true, list: hit.list } : { ok: false, list: [] };
  }
}

// B站真实数据：UP主/点赞数/热门评论，wbi/view 拿 owner+stat+aid，reply 拿热门评论，缓存10分钟，风控降级
const biliMetaCache = {};
async function fetchBiliMeta(bvid) {
  const hit = biliMetaCache[bvid];
  if (hit && Date.now() - hit.ts < 10 * 60 * 1000) return hit.meta;
  try {
    const view = await biliGetJson('https://api.bilibili.com/x/web-interface/wbi/view?bvid=' + encodeURIComponent(bvid));
    const d = view && view.data;
    if (!d || !d.aid) throw 0;
    const meta = { bvid, aid: d.aid,
      mid: (d.owner && d.owner.mid) || 0, owner: (d.owner && d.owner.name) || '', avatar: String((d.owner && d.owner.face) || '').replace(/^http:/, 'https:'),
      cover: String(d.pic || '').replace(/^http:/, 'https:'),
      like: (d.stat && d.stat.like) || 0, view: (d.stat && d.stat.view) || 0,
      replyCount: (d.stat && d.stat.reply) || 0, replies: [] };
    const rep2 = await biliGetJson('https://api.bilibili.com/x/v2/reply?type=1&oid=' + d.aid + '&sort=2&pn=1&ps=20');
    const replies = rep2 && rep2.data && (rep2.data.replies || []);
    if (Array.isArray(replies)) meta.replies = replies.slice(0, 20).map(r => ({
      nick: (r.member && r.member.uname) || 'B站用户',
      avatar: String((r.member && r.member.avatar) || '').replace(/^http:/, 'https:'),
      text: (r.content && r.content.message) || '', like: r.like || 0, ts: (r.ctime || 0) * 1000 }));
    biliMetaCache[bvid] = { ts: Date.now(), meta };
    const keys = Object.keys(biliMetaCache);
    if (keys.length > 200) keys.slice(0, keys.length - 200).forEach(k => delete biliMetaCache[k]);
    return meta;
  } catch (e) { return hit ? hit.meta : null; }
}
async function enrichSeedOwners() {
  for (const v of db.videos.filter(x => x.sample && x.type === 'bilibili' && x.bvid && !x.avatar)) {
    const m = await fetchBiliMeta(v.bvid);
    if (m && m.owner) { v.nick = m.owner; v.avatar = m.avatar; if (!v.cover) v.cover = m.cover; }
  }
  save();
}
enrichSeedOwners().catch(()=>{});
// B站UP主主页：card 拿签名/粉丝/关注/获赞，wbi arc/search(带dm参数防412)拿作品，缓存10分钟，风控降级
const biliAuthorCache = {};
async function biliWbiUrl(base, params) {
  const mixin = await biliMixinKey();
  if (!mixin) return '';
  const all = Object.assign({}, params, { wts: String(Math.floor(Date.now() / 1000)) });
  const qs = Object.keys(all).sort().map(k => k + '=' + encodeURIComponent(all[k])).join('&');
  all.w_rid = crypto.createHash('md5').update(qs + mixin).digest('hex');
  return base + '?' + Object.keys(all).map(k => k + '=' + encodeURIComponent(all[k])).join('&');
}
async function fetchBiliAuthor(mid) {
  const hit = biliAuthorCache[mid];
  if (hit && Date.now() - hit.ts < 10 * 60 * 1000) return hit.author;
  try {
    const card = await biliGetJson('https://api.bilibili.com/x/web-interface/card?mid=' + mid + '&photo=true');
    const cd = card && card.data; const c = cd && cd.card;
    if (!c || !c.name) throw 0;
    const author = { mid: Number(mid), nick: c.name,
      avatar: String(c.face || '').replace(/^http:/, 'https:'),
      sign: c.sign || '', level: (c.level_info && c.level_info.current_level) || 0,
      fans: c.fans || 0, following: c.attention || c.friend || 0,
      likeNum: cd.like_num || 0, archiveCount: cd.archive_count || 0, works: [] };
    const arcUrl = await biliWbiUrl('https://api.bilibili.com/x/space/wbi/arc/search',
      { mid: String(mid), pn: '1', ps: '30', order: 'pubdate', dm_img_list: '[]',
        dm_img_str: 'V2ViR0wgMS4wIChPcGVuR0wgRVMgMi4wIENocm9taXVtKQ',
        dm_cover_img_str: 'QU5HTEUgKEludGVsLCBJbnRlbChSKSBVRkQgR3JhcGhpY3MgNjMwKQ',
        dm_img_inter: '{"ds":[],"wh":[0,0,0],"of":[0,0,0]}' });
    if (arcUrl) {
      const arc = await biliGetJson(arcUrl);
      const vlist = arc && arc.data && arc.data.list && arc.data.list.vlist;
      if (Array.isArray(vlist)) author.works = vlist.filter(x => x && x.bvid).map(x => ({
        id: 'bili-' + x.bvid, nick: author.nick, avatar: author.avatar,
        text: String(x.title || 'B站视频').replace(/<[^>]+>/g, ''),
        type: 'bilibili', bvid: x.bvid, mid: Number(mid),
        cover: String(x.pic || '').replace(/^\/\//, 'https://').replace(/^http:/, 'https:'),
        play: Number(x.play) || 0, sample: true, ts: (x.created || 0) * 1000 }));
    }
    biliAuthorCache[mid] = { ts: Date.now(), author };
    const keys = Object.keys(biliAuthorCache);
    if (keys.length > 100) keys.slice(0, keys.length - 100).forEach(k => delete biliAuthorCache[k]);
    return author;
  } catch (e) { return hit ? hit.author : null; }
}
// B站直链播放：iframe 在 APP WebView 黑屏，改服务端取 playurl 直链并代理流（带 Referer 防盗链，Range 透传）
const biliPlayCache = {}; // bvid -> {ts, url}
async function fetchBiliPlayUrl(bvid) {
  const hit = biliPlayCache[bvid];
  if (hit && Date.now() - hit.ts < 10 * 60 * 1000) return hit.url;
  try {
    // view 接口常被风控返 HTML，pagelist 更稳；不行再试 wbi/view
    let cid = 0;
    const pages = await biliGetJson('https://api.bilibili.com/x/player/pagelist?bvid=' + encodeURIComponent(bvid));
    if (pages && pages.code === 0 && Array.isArray(pages.data) && pages.data[0]) cid = pages.data[0].cid;
    if (!cid) {
      const view = await biliGetJson('https://api.bilibili.com/x/web-interface/wbi/view?bvid=' + encodeURIComponent(bvid));
      cid = view && view.data && (view.data.cid || (view.data.pages && view.data.pages[0] && view.data.pages[0].cid));
    }
    if (!cid) throw 0;
    let d = await biliGetJson('https://api.bilibili.com/x/player/playurl?bvid=' + encodeURIComponent(bvid) +
      '&cid=' + cid + '&qn=64&fnval=1&fourk=0');
    if (!d || d.code !== 0 || !d.data || !Array.isArray(d.data.durl) || !d.data.durl[0]) {
      // 普通 playurl 被风控时试 WBI 签名版
      const mixin = await biliMixinKey();
      if (mixin) {
        const params = { bvid, cid: String(cid), qn: '64', fnval: '1', fourk: '0',
          wts: String(Math.floor(Date.now() / 1000)) };
        const qs = Object.keys(params).sort().map(k => k + '=' + encodeURIComponent(params[k])).join('&');
        params.w_rid = crypto.createHash('md5').update(qs + mixin).digest('hex');
        d = await biliGetJson('https://api.bilibili.com/x/player/wbi/playurl?' +
          Object.keys(params).map(k => k + '=' + encodeURIComponent(params[k])).join('&'));
      }
    }
    const url = d && d.data && Array.isArray(d.data.durl) && d.data.durl[0] && d.data.durl[0].url;
    if (!url) throw 0;
    biliPlayCache[bvid] = { ts: Date.now(), url };
    const keys = Object.keys(biliPlayCache);
    if (keys.length > 200) keys.slice(0, keys.length - 200).forEach(k => delete biliPlayCache[k]);
    return url;
  } catch (e) { return hit ? hit.url : ''; }
}
function proxyBiliStream(req, res, playUrl, redirects) {
  const headers = Object.assign({}, BILI_HEADERS);
  if (req.headers.range) headers.Range = req.headers.range;
  const up = https.get(playUrl, { headers, timeout: 15000 }, r => {
    if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location && redirects < 3) {
      r.resume(); return proxyBiliStream(req, res, r.headers.location, redirects + 1);
    }
    const out = { 'Content-Type': r.headers['content-type'] || 'video/mp4',
      'Accept-Ranges': r.headers['accept-ranges'] || 'bytes', 'Cache-Control': 'no-store' };
    if (r.headers['content-length']) out['Content-Length'] = r.headers['content-length'];
    if (r.headers['content-range']) out['Content-Range'] = r.headers['content-range'];
    res.writeHead(r.statusCode || 200, out);
    r.pipe(res);
    req.on('close', () => { try { r.destroy(); up.destroy(); } catch (e) {} });
  });
  up.on('timeout', () => { up.destroy(); if (!res.headersSent) { res.writeHead(504); res.end('timeout'); } });
  up.on('error', () => { if (!res.headersSent) { res.writeHead(502); res.end('bad gateway'); } else { try { res.end(); } catch (e) {} } });
}
// 网页搜索：代理 DuckDuckGo html，解析标题/链接/摘要，缓存10分钟，失败降级返回直达搜索链接
const webSearchCache = {}; // q -> {ts, results}
function decodeEntities(t) {
  return String(t || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (m, n) => { try { return String.fromCodePoint(Number(n)); } catch (e) { return m; } })
    .replace(/<[^>]+>/g, '').trim();
}
function parseDdg(html) {
  const out = [];
  const chunks = String(html || '').split(/class="result__a"/).slice(1);
  for (const chunk of chunks) {
    if (out.length >= 20) break;
    const head = chunk.slice(0, 4000);
    const hrefM = head.match(/href="([^"]+)"/);
    const titleM = head.match(/^[^>]*>([\s\S]*?)<\/a>/);
    if (!hrefM || !titleM) continue;
    let link = decodeEntities(hrefM[1]);
    const uddg = link.match(/[?&]uddg=([^&]+)/);
    if (uddg) { try { link = decodeURIComponent(uddg[1]); } catch (e) {} }
    if (link.startsWith('//')) link = 'https:' + link;
    if (!/^https?:\/\//i.test(link)) continue;
    const title = decodeEntities(titleM[1]);
    if (!title) continue;
    const snipM = head.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/);
    out.push({ title: title.slice(0, 120), url: link,
      snippet: snipM ? decodeEntities(snipM[1]).slice(0, 200) : '' });
  }
  return out;
}

// ===== 音乐：Audius 官方公开API（免key，完整播放）=====
const musicCache = {};
async function musicGet(url) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'zh-CN,zh;q=0.9' },
      signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; }
}
function normSong(t) {
  // 只留真能完整播放的：is_streamable 且 access.stream 且无付费/门槛条件
  if (!t || !t.id || t.is_streamable === false) return null;
  if (t.access && t.access.stream === false) return null;
  if (t.stream_conditions) return null;
  const art = t.artwork || {};
  return { id: String(t.id), title: t.title || '', artist: (t.user && t.user.name) || '',
    album: t.genre || '', cover: art['480x480'] || art['150x150'] || '',
    preview: 'https://api.audius.co/v1/tracks/' + encodeURIComponent(t.id) + '/stream?app_name=feiliao',
    duration: t.duration || 0, plays: t.play_count || 0 };
}
async function fetchMusicSearch(q) {
  const key = 's|' + q; const hit = musicCache[key];
  if (hit && Date.now() - hit.ts < 10 * 60 * 1000) return hit.songs;
  const d = await musicGet('https://api.audius.co/v1/tracks/search?query=' +
    encodeURIComponent(q) + '&limit=40&app_name=feiliao');
  const songs = ((d && d.data) || []).map(normSong).filter(Boolean).slice(0, 30);
  if (songs.length) musicCache[key] = { ts: Date.now(), songs };
  return songs.length ? songs : (hit ? hit.songs : []);
}
async function fetchMusicHot() {
  const hit = musicCache.hot;
  if (hit && Date.now() - hit.ts < 60 * 60 * 1000) return hit.songs;
  const d = await musicGet('https://api.audius.co/v1/tracks/trending?limit=40&app_name=feiliao');
  const songs = ((d && d.data) || []).map(normSong).filter(Boolean).slice(0, 30);
  if (songs.length) musicCache.hot = { ts: Date.now(), songs };
  return songs.length ? songs : (hit ? hit.songs : []);
}
function fetchWebSearch(q) {
  return new Promise(resolve => {
    const hit = webSearchCache[q];
    if (hit && Date.now() - hit.ts < 10 * 60 * 1000) return resolve({ ok: true, results: hit.results });
    const req = https.get('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q), {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
        'Accept-Language': 'zh-CN,zh;q=0.9' }, timeout: 5000 }, r => {
      let buf = ''; r.on('data', c => { buf += c; if (buf.length > 2e6) req.destroy(); });
      r.on('end', () => {
        try {
          const results = parseDdg(buf);
          if (!results.length) throw 0;
          webSearchCache[q] = { ts: Date.now(), results };
          const keys = Object.keys(webSearchCache);
          if (keys.length > 100) keys.slice(0, keys.length - 100).forEach(k => delete webSearchCache[k]);
          resolve({ ok: true, results });
        } catch (e) { resolve(hit ? { ok: true, results: hit.results } : { ok: false, results: [] }); }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve(hit ? { ok: true, results: hit.results } : { ok: false, results: [] }); });
    req.on('error', () => resolve(hit ? { ok: true, results: hit.results } : { ok: false, results: [] }));
  });
}
// 通话信令与在线状态（内存，不持久化）
const signals = {}; // nick -> [event]
const presence = {}; // nick -> ts
const googleStates = {};
const oauthStates = { github: {} };
const emailCodes = {}; // email -> {hash, exp, attempts, lastSent}
const qrLogins = {}; // id -> {exp, token} 电脑端二维码登录，内存，5分钟过期
// 返回 ok / format / none（未获取或已失效）/ expired（已过期）/ wrong（输错）/ toomany（错太多次）
function verifyEmailCode(email, code) {
  if (!/^\d{6}$/.test(String(code || '').trim())) return 'format';
  const rec = emailCodes[email];
  if (!rec) return 'none';
  if (Date.now() > rec.exp) { delete emailCodes[email]; return 'expired'; }
  rec.attempts++;
  if (rec.attempts > 5) { delete emailCodes[email]; return 'toomany'; }
  const ok = crypto.createHash('sha256').update(email + ':' + String(code).trim()).digest('hex') === rec.hash;
  if (ok) { delete emailCodes[email]; return 'ok'; }
  return 'wrong'; }
function emailCodeError(status) {
  if (status === 'format') return '验证码是6位数字，请检查邮箱里的最新一封';
  if (status === 'expired') return '验证码已过期（15分钟），请点「获取验证码」重新获取';
  if (status === 'toomany') return '验证码输错次数太多已失效，请点「获取验证码」重新获取';
  if (status === 'wrong') return '验证码输错了，请对照邮箱里最新一封邮件的6位数字再填';
  return '还没有获取验证码，或验证码已失效，请点「获取验证码」重新获取'; }
// 防人机图片拼图滑块（自建 SVG，不依赖谷歌 reCAPTCHA）+ IP 限频
// 只在获取邮箱验证码时校验一次：拖拼图块对齐缺口 -> 一次性 token -> 发码接口校验
const sliderChallenges = {}; // id -> {target, exp, created}
const sliderTokens = {}; // sha256(token) -> exp
const rateBuckets = {}; // key -> [ts]
function captchaOn() { return db.settings.captcha !== false; }
function ipOf(req) { const f = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return f || (req.socket && req.socket.remoteAddress) || 'unknown'; }
function uaShort(req) { const ua = String(req.headers['user-agent'] || '');
  if (/FeiliaoApp/.test(ua)) return '飞聊APP';
  if (/MicroMessenger/.test(ua)) return '微信浏览器';
  if (/Android/.test(ua)) return '安卓浏览器';
  if (/iPhone|iPad/.test(ua)) return '苹果浏览器';
  if (/Windows/.test(ua)) return 'Windows浏览器';
  if (/Macintosh/.test(ua)) return 'Mac浏览器';
  return ua.slice(0, 40) || '未知'; }
function recordLogin(acc, req) { if (!acc || !req) return;
  acc.lastIp = ipOf(req); acc.lastSeenAt = Date.now();
  if (!Array.isArray(acc.loginLog)) acc.loginLog = [];
  acc.loginLog.unshift({ ts: Date.now(), ip: acc.lastIp, ua: uaShort(req) });
  acc.loginLog = acc.loginLog.slice(0, 20); save(); }
const ipLocCache = new Map();
function isPrivateIp(ip) { return !ip || ip === 'unknown' || ip === '::1' ||
  /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::ffff:127\.|fe80:)/i.test(ip); }
async function ipLocation(ip) { ip = String(ip || '').replace(/^::ffff:/, '');
  if (isPrivateIp(ip)) return '本地';
  if (ipLocCache.has(ip)) return ipLocCache.get(ip);
  let loc = '';
  try { const r = await Promise.race([
      httpsJson('GET', 'http://ip-api.com/json/' + encodeURIComponent(ip) + '?lang=zh-CN', {}),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2000))]);
    if (r.data && r.data.status === 'success')
      loc = [r.data.country, r.data.regionName, r.data.city, r.data.isp]
        .filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' ');
  } catch (e) {}
  ipLocCache.set(ip, loc); return loc; }
function rateLimit(key, max, windowMs) { const now = Date.now();
  const arr = (rateBuckets[key] || []).filter(t => now - t < windowMs);
  if (arr.length >= max) { rateBuckets[key] = arr; return false; }
  arr.push(now); rateBuckets[key] = arr; return true; }
function ratePeek(key, max, windowMs) { const now = Date.now();
  const arr = (rateBuckets[key] || []).filter(t => now - t < windowMs);
  rateBuckets[key] = arr; return arr.length < max; }
function cleanupSlider() { const now = Date.now();
  Object.keys(sliderChallenges).forEach(k => { if (sliderChallenges[k].exp < now) delete sliderChallenges[k]; });
  Object.keys(sliderTokens).forEach(k => { if (sliderTokens[k] < now) delete sliderTokens[k]; }); }
function makeSliderChallenge() {
  cleanupSlider();
  const W = 320, H = 160, P = 46; // 图片尺寸与拼图块边长（逻辑像素）
  const targetLeft = 105 + crypto.randomInt(144); // 105..248，缺口不在最左/最右
  const pieceY = 24 + crypto.randomInt(58); // 缺口顶部（含凸起）24..81
  // 自然风景：柔和天空渐变 + 云雾 + 层叠山峦 + 草地/湖光，拼图块为原图对应位置的真实裁切
  const scenes = [
    { sky: ['#a8d4ea', '#dceef5', '#fdf0d0'], sun: '#fff2bd', far: '#93b7c9', mid: '#5f8f74', near: '#33684e', ground: ['#8fbf6f', '#41794c'] },
    { sky: ['#b7ddf0', '#eaf6ef', '#fff6da'], sun: '#fff7cf', far: '#a3c3b8', mid: '#6d9c7c', near: '#3a7050', ground: ['#a4c96e', '#4d8448'] },
    { sky: ['#f6c99b', '#f9e2c4', '#fdf3dc'], sun: '#ffe3a3', far: '#b08d8a', mid: '#77686e', near: '#3f5a4c', ground: ['#7da05e', '#3c6b47'] },
    { sky: ['#9fc8e8', '#d9ecf7', '#eef7ee'], sun: '#ffffff', far: '#8fb0c4', mid: '#57806e', near: '#2c5f4a', ground: ['#86b96a', '#39704a'] }];
  const sc = scenes[crypto.randomInt(scenes.length)];
  const sunX = 46 + crypto.randomInt(228), sunY = 30 + crypto.randomInt(30);
  const rnd = n => crypto.randomInt(n);
  // 平滑山脊线（二次贝塞尔过中点，避免卡通折线）
  const ridge = (base, amp) => { const pts = [];
    for (let x = -20; x <= W + 20; x += 42) pts.push([x, base - amp + rnd(amp * 2 + 1)]);
    let d = 'M-20 ' + H + ' L-20 ' + pts[0][1];
    for (let i = 1; i < pts.length - 1; i++) { const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
      d += ' Q' + pts[i][0] + ' ' + pts[i][1] + ' ' + mx + ' ' + my; }
    return d + ' L' + (W + 20) + ' ' + pts[pts.length - 1][1] + ' L' + (W + 20) + ' ' + H + ' Z'; };
  const cloud = (x, y, k, op) => '<g fill="#ffffff" opacity="' + op + '" filter="url(#soft)">' +
    '<ellipse cx="' + x + '" cy="' + y + '" rx="' + 34 * k + '" ry="' + 9 * k + '"/>' +
    '<ellipse cx="' + (x - 18 * k) + '" cy="' + (y + 3 * k) + '" rx="' + 20 * k + '" ry="' + 7 * k + '"/>' +
    '<ellipse cx="' + (x + 20 * k) + '" cy="' + (y + 3 * k) + '" rx="' + 22 * k + '" ry="' + 7 * k + '"/></g>';
  let clouds = '';
  for (let i = 0; i < 4; i++) clouds += cloud(30 + rnd(270), 18 + rnd(44), 0.7 + rnd(60) / 100, (0.35 + rnd(35) / 100).toFixed(2));
  let trees = '';
  for (let i = 0; i < 16; i++) { const x = 4 + rnd(W - 8), y = 126 + rnd(20), h = 11 + rnd(11), w = h * 0.34;
    trees += '<path d="M' + x + ' ' + (y - h) + ' L' + (x + w) + ' ' + y + ' L' + (x + w * 0.35) + ' ' + y +
      ' L' + (x + w * 0.35) + ' ' + (y + 3) + ' L' + (x - w * 0.35) + ' ' + (y + 3) + ' L' + (x - w * 0.35) + ' ' + y +
      ' L' + (x - w) + ' ' + y + ' Z" fill="' + sc.near + '" opacity="' + (0.55 + rnd(40) / 100).toFixed(2) + '"/>'; }
  let grass = '';
  for (let i = 0; i < 70; i++) { const x = rnd(W), y = 140 + rnd(18);
    grass += '<path d="M' + x + ' ' + y + ' q1 -' + (3 + rnd(4)) + ' ' + (2 + rnd(3)) + ' -' + (5 + rnd(4)) +
      '" stroke="#eaf7d8" stroke-width="1" fill="none" opacity="' + (0.15 + rnd(30) / 100).toFixed(2) + '"/>'; }
  let sparkle = '';
  for (let i = 0; i < 22; i++) { const x = rnd(W), y = 122 + rnd(34), len = 6 + rnd(16);
    sparkle += '<line x1="' + x + '" y1="' + y + '" x2="' + (x + len) + '" y2="' + y +
      '" stroke="#ffffff" stroke-width="1.2" stroke-linecap="round" opacity="' + (0.08 + rnd(16) / 100).toFixed(2) + '"/>'; }
  const defs = '<defs>' +
    '<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + sc.sky[0] +
    '"/><stop offset="0.55" stop-color="' + sc.sky[1] + '"/><stop offset="1" stop-color="' + sc.sky[2] + '"/></linearGradient>' +
    '<linearGradient id="gnd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + sc.ground[0] +
    '"/><stop offset="1" stop-color="' + sc.ground[1] + '"/></linearGradient>' +
    '<linearGradient id="haze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0"/>' +
    '<stop offset="1" stop-color="#ffffff" stop-opacity="0.45"/></linearGradient>' +
    '<radialGradient id="glow"><stop offset="0" stop-color="' + sc.sun + '" stop-opacity="0.95"/>' +
    '<stop offset="0.35" stop-color="' + sc.sun + '" stop-opacity="0.45"/><stop offset="1" stop-color="' + sc.sun + '" stop-opacity="0"/></radialGradient>' +
    '<radialGradient id="vig" cx="0.5" cy="0.42" r="0.85"><stop offset="0.62" stop-color="#0a2e22" stop-opacity="0"/>' +
    '<stop offset="1" stop-color="#0a2e22" stop-opacity="0.20"/></radialGradient>' +
    '<filter id="soft" x="-40%" y="-80%" width="180%" height="260%"><feGaussianBlur stdDeviation="3.2"/></filter></defs>';
  const sceneBody = '<rect width="' + W + '" height="' + H + '" fill="url(#sky)"/>' +
    '<circle cx="' + sunX + '" cy="' + sunY + '" r="52" fill="url(#glow)"/>' +
    '<circle cx="' + sunX + '" cy="' + sunY + '" r="13" fill="' + sc.sun + '" opacity="0.95"/>' + clouds +
    '<path d="' + ridge(96, 17) + '" fill="' + sc.far + '" opacity="0.72"/>' +
    '<rect y="58" width="' + W + '" height="58" fill="url(#haze)"/>' +
    '<path d="' + ridge(114, 14) + '" fill="' + sc.mid + '" opacity="0.88"/>' +
    '<path d="' + ridge(130, 10) + '" fill="' + sc.near + '" opacity="0.92"/>' +
    '<path d="' + ridge(142, 6) + '" fill="url(#gnd)"/>' + sparkle + trees + grass +
    '<rect width="' + W + '" height="' + H + '" fill="url(#vig)"/>';
  const shape = (x, y) => 'M' + (x + 8) + ' ' + (y + 8) + ' H' + (x + P / 2 - 8) +
    ' A8 8 0 1 1 ' + (x + P / 2 + 8) + ' ' + (y + 8) + ' H' + (x + P - 8) +
    ' Q' + (x + P) + ' ' + (y + 8) + ' ' + (x + P) + ' ' + (y + 16) +
    ' V' + (y + P) + ' Q' + (x + P) + ' ' + (y + P + 8) + ' ' + (x + P - 8) + ' ' + (y + P + 8) +
    ' H' + (x + 8) + ' Q' + x + ' ' + (y + P + 8) + ' ' + x + ' ' + (y + P) +
    ' V' + (y + 16) + ' Q' + x + ' ' + (y + 8) + ' ' + (x + 8) + ' ' + (y + 8) + ' Z';
  const gap = '<path d="' + shape(targetLeft, pieceY) + '" fill="rgba(12,34,26,0.42)"' +
    ' stroke="rgba(255,255,255,0.95)" stroke-width="1.6" stroke-dasharray="5 4" stroke-linejoin="round"/>';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">' +
    defs + sceneBody + gap + '</svg>';
  const piece = '<svg xmlns="http://www.w3.org/2000/svg" width="' + P + '" height="' + (P + 8) +
    '" viewBox="' + targetLeft + ' ' + pieceY + ' ' + P + ' ' + (P + 8) + '">' + defs +
    '<clipPath id="clip"><path d="' + shape(targetLeft, pieceY) + '"/></clipPath>' +
    '<g clip-path="url(#clip)">' + sceneBody + '</g>' +
    '<path d="' + shape(targetLeft, pieceY) + '" fill="none" stroke="rgba(255,255,255,0.95)" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  const id = crypto.randomBytes(16).toString('hex');
  sliderChallenges[id] = { target: targetLeft / (W - P), exp: Date.now() + 2 * 60 * 1000, created: Date.now() };
  return { id, image: 'data:image/svg+xml;utf8,' + encodeURIComponent(svg),
    piece: 'data:image/svg+xml;utf8,' + encodeURIComponent(piece),
    pieceTop: pieceY / H, pieceWidth: P / W };
}
// 校验拖动轨迹：时长、采样点、速度变化（防太快/直线匀速脚本）
function sliderTrackOk(track) {
  if (!Array.isArray(track) || track.length < 6 || track.length > 400) return false;
  const pts = track.map(p => ({ x: Number(p && p.x), t: Number(p && p.t), y: Number(p && p.y) }));
  if (pts.some(p => !isFinite(p.x) || !isFinite(p.t) || p.x < -0.02 || p.x > 1.02)) return false;
  const dur = pts[pts.length - 1].t - pts[0].t;
  if (dur < 350 || dur > 30000) return false;
  if (pts[0].x > 0.15) return false;
  let backward = 0; const vels = []; let yMin = Infinity, yMax = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    if (isFinite(pts[i].y)) { yMin = Math.min(yMin, pts[i].y); yMax = Math.max(yMax, pts[i].y); }
    if (i === 0) continue;
    const dx = pts[i].x - pts[i - 1].x, dt = pts[i].t - pts[i - 1].t;
    if (dt < 0) return false;
    if (dx < 0) backward += -dx;
    if (dt > 0 && dx > 0.001) vels.push(dx / dt);
  }
  if (backward > 0.25 || vels.length < 4) return false;
  const mean = vels.reduce((a, b) => a + b, 0) / vels.length;
  if (!mean) return false;
  const sd = Math.sqrt(vels.reduce((a, b) => a + (b - mean) * (b - mean), 0) / vels.length);
  const yRange = yMax >= yMin ? yMax - yMin : 0;
  return sd / mean > 0.12 || yRange > 2; // 匀速直线且无抖动视为脚本
}
function verifySlider(d) {
  cleanupSlider();
  const id = String((d && d.challengeId) || '');
  const ch = sliderChallenges[id]; delete sliderChallenges[id]; // 挑战一次性，失败换新图
  if (!ch || Date.now() > ch.exp) return { ok: false, error: '验证已过期，请重新拖动' };
  if (Date.now() - ch.created < 300) return { ok: false, error: '拖动太快了，请重新拖动' };
  const x = Number(d && d.x);
  if (!isFinite(x) || Math.abs(x - ch.target) > 0.035)
    return { ok: false, error: '拼图没对齐缺口，请重新拖动' };
  if (!sliderTrackOk(d && d.track)) return { ok: false, error: '拖动轨迹异常，请重新拖动' };
  const token = crypto.randomBytes(24).toString('hex');
  sliderTokens[crypto.createHash('sha256').update(token).digest('hex')] = Date.now() + 5 * 60 * 1000;
  return { ok: true, token };
}
// 发邮箱验证码时校验滑块 token（一次性，5 分钟有效）
function verifyCaptcha(d) { if (!captchaOn()) return true;
  cleanupSlider();
  const token = String((d && d.captchaToken) || '');
  if (!token) return false;
  const key = crypto.createHash('sha256').update(token).digest('hex');
  const exp = sliderTokens[key]; delete sliderTokens[key];
  return !!exp && Date.now() <= exp; }
function pushSignal(to, ev) { if (!signals[to]) signals[to] = []; signals[to].push(ev); if (signals[to].length > 100) signals[to].splice(0, signals[to].length - 100);
  broadcast('signal', { from: ev.from }, c => c.nick === to); }
// ===== SSE 实时推送 =====
const sseClients = new Set();
function broadcast(event, data, filter) {
  const payload = 'event: ' + event + '\ndata: ' + JSON.stringify(data || {}) + '\n\n';
  for (const c of [...sseClients]) {
    if (filter && !filter(c)) continue;
    try { c.res.write(payload); } catch (e) { sseClients.delete(c); }
  }
}
function roomVisibleTo(roomId, c) {
  if (String(roomId).startsWith('ft_')) return roomId === 'ft_' + c.username;
  const r = db.rooms.find(x => x.id === roomId);
  if (r && r.type === 'dm') return (r.members || []).includes(c.nick);
  return true;
}
function broadcastMsg(msg) {
  broadcast('msg', { room: msg.room, type: msg.type, nick: msg.nick, id: msg.id, fileName: msg.fileName || '' },
    c => roomVisibleTo(msg.room, c));
}

const HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>飞聊</title>
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f7f7f7">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#1e1e1e">
<link rel="manifest" href="/manifest.json">
<link rel="icon" type="image/png" href="/icon-192.png">
<link rel="apple-touch-icon" href="/icon-192.png">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="飞聊">
<script>(function(){try{var m=localStorage.getItem('themeMode')||'follow';
var dark=m==='dark'||(m!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);
document.documentElement.dataset.theme=dark?'dark':'light';
if(localStorage.getItem('liquidGlass')!=='0')document.documentElement.classList.add('liquid')}catch(e){}})();</script>
<style>
:root{
--brand1:#06b6d4;--brand2:#10b981;--brand:linear-gradient(120deg,var(--brand1),var(--brand2));
--bg:#eef6f4;--surface:#ffffff;--surface2:#f4f8f7;--text:#17252b;--muted:#7d8f96;--border:#e2ecea;
--bubble:#ffffff;--bubble-me:linear-gradient(135deg,#12c98b,#07b07a);--input:#ffffff;
--shadow:0 2px 10px rgba(16,60,52,.08);--shadow-lg:0 18px 50px rgba(10,50,45,.22);
--announce-bg:#fff6dd;--announce-text:#8a6d00;
}
@media (prefers-color-scheme:dark){
:root{--bg:#0b1220;--surface:#151f30;--surface2:#101a2a;--text:#e8f1f2;--muted:#8fa3ad;--border:#24344a;
--bubble:#1c2a3f;--input:#16233a;--shadow:0 2px 10px rgba(0,0,0,.35);--shadow-lg:0 18px 50px rgba(0,0,0,.55);
--announce-bg:#2c270f;--announce-text:#f0d47a}
}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{height:100%}
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;color:var(--text);
background:
radial-gradient(600px 300px at 110% -10%,rgba(6,182,212,.16),transparent 60%),
radial-gradient(520px 300px at -20% 105%,rgba(16,185,129,.16),transparent 60%),
var(--bg);
height:100dvh;display:flex;flex-direction:column;overflow:hidden}
/* 顶栏 */
header{background:var(--brand);color:#fff;padding:10px 14px 12px;box-shadow:0 4px 18px rgba(8,120,110,.28);z-index:5}
.hrow{display:flex;align-items:center;gap:10px}
.logo{width:38px;height:38px;border-radius:12px;background:rgba(255,255,255,.22);border:1px solid rgba(255,255,255,.45);
display:flex;align-items:center;justify-content:center;font-size:20px;flex:none;box-shadow:inset 0 1px 0 rgba(255,255,255,.5)}
.brand{flex:1;min-width:0;line-height:1.15}
.brand b{font-size:19px;letter-spacing:2px}
.stats{display:block;color:rgba(255,255,255,.85);font-size:11.5px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hactions{display:flex;gap:7px;margin-top:10px;overflow-x:auto;scrollbar-width:none;padding-bottom:1px}
.hactions::-webkit-scrollbar{display:none}
.hactions button{flex:none}
/* 按钮 */
button{border:0;border-radius:999px;padding:9px 16px;background:var(--brand);color:#fff;font-size:14px;font-weight:600;cursor:pointer;
box-shadow:0 3px 10px rgba(10,160,130,.3);transition:transform .12s,filter .12s}
button:active{transform:scale(.96);filter:brightness(.96)}
button.ghost{background:rgba(255,255,255,.18);color:#fff;border:1px solid rgba(255,255,255,.45);padding:7px 13px;box-shadow:none;backdrop-filter:blur(4px)}
button.danger{background:linear-gradient(135deg,#f2604d,#e64340);box-shadow:0 3px 10px rgba(230,67,64,.35)}
/* 公告 */
#announce{display:none;background:var(--announce-bg);color:var(--announce-text);padding:8px 16px;font-size:13px;border-bottom:1px solid var(--border)}
/* 消息区 */
#msgs{flex:1;overflow-y:auto;padding:16px 14px 10px;scroll-behavior:smooth}
#msgs::-webkit-scrollbar{width:5px}#msgs::-webkit-scrollbar-thumb{background:var(--border);border-radius:99px}
.row{display:flex;gap:9px;margin:14px 0;align-items:flex-start;animation:rise .25s ease}
@keyframes rise{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.row.me{flex-direction:row-reverse}
.av{width:40px;height:40px;border-radius:14px;color:#fff;display:flex;align-items:center;justify-content:center;
font-weight:700;flex:none;overflow:hidden;font-size:19px;background:var(--brand);box-shadow:var(--shadow)}
.av img{width:100%;height:100%;object-fit:cover}
.meta{font-size:11px;color:var(--muted);margin:0 4px 4px}
.me .meta{text-align:right}
.del{color:var(--muted);opacity:.65;font-size:11px;cursor:pointer;margin-left:7px}
.bub{max-width:72vw;background:var(--bubble);padding:10px 14px;border-radius:6px 18px 18px 18px;word-break:break-word;
line-height:1.5;font-size:15.5px;box-shadow:var(--shadow)}
.me .bub{background:var(--bubble-me);color:#fff;border-radius:18px 6px 18px 18px}
.bub img,.bub video{max-width:62vw;max-height:320px;border-radius:12px;display:block}
.bub audio{width:210px;max-width:62vw;height:38px}
.bub .hint{color:inherit;opacity:.75}
/* 底部输入栏 */
footer{background:var(--surface);background:color-mix(in srgb,var(--surface) 88%,transparent);backdrop-filter:blur(12px);
border-top:1px solid var(--border);padding:7px 10px calc(9px + env(safe-area-inset-bottom))}
.emo{display:flex;gap:2px;margin-bottom:6px;overflow-x:auto;scrollbar-width:none}
.emo::-webkit-scrollbar{display:none}
.emo span{cursor:pointer;font-size:21px;padding:3px 5px;border-radius:10px;flex:none}
.emo span:active{background:var(--surface2)}
.bar{display:flex;gap:7px;align-items:center}
.bar input[type=text]{flex:1;min-width:50px;border:1.5px solid var(--border);background:var(--input);color:var(--text);
border-radius:999px;padding:11px 16px;font-size:16px;outline:none;transition:border-color .15s,box-shadow .15s}
.bar input[type=text]:focus{border-color:var(--brand2);box-shadow:0 0 0 3px rgba(16,185,129,.18)}
.iconbtn{width:42px;height:42px;flex:none;border-radius:50%;background:var(--surface2);border:1px solid var(--border);
color:var(--text);font-size:19px;padding:0;display:flex;align-items:center;justify-content:center;box-shadow:none}
.iconbtn.rec{background:linear-gradient(135deg,#f2604d,#e64340);color:#fff;animation:pulse 1s infinite}
@keyframes pulse{50%{box-shadow:0 0 0 7px rgba(230,67,64,.22)}}
#sendBtn{flex:none;padding:11px 19px}
.hint{color:var(--muted);font-size:12px}
#recHint{padding:2px 6px 0;color:#e64340}
/* 弹窗 */
.modal{position:fixed;inset:0;background:rgba(8,25,30,.48);backdrop-filter:blur(5px);display:none;align-items:center;justify-content:center;z-index:20;padding:16px}
.card{background:var(--surface);color:var(--text);border-radius:24px;padding:24px 22px;width:100%;max-width:370px;
max-height:88dvh;overflow-y:auto;box-shadow:var(--shadow-lg);animation:pop .22s ease}
@keyframes pop{from{opacity:0;transform:scale(.94) translateY(8px)}to{opacity:1;transform:none}}
.card input[type=text]{width:100%;padding:12px 15px;border:1.5px solid var(--border);background:var(--input);color:var(--text);
border-radius:14px;font-size:16px;margin:8px 0 12px;outline:none}
.card input[type=text]:focus{border-color:var(--brand2);box-shadow:0 0 0 3px rgba(16,185,129,.18)}
.card h2,.card h3{margin:4px 0 10px;font-size:19px}
.card button.ghost{background:var(--surface2);color:var(--text);border:1px solid var(--border)}
.card input[type=file]{margin:8px 0;color:var(--muted);font-size:13px;max-width:100%}
.biglogo{width:68px;height:68px;margin:2px auto 10px;border-radius:21px;background:var(--brand);color:#fff;font-size:34px;
display:flex;align-items:center;justify-content:center;box-shadow:0 10px 26px rgba(10,160,140,.4)}
.nickcard{text-align:center}
.nickcard h2{font-size:25px;letter-spacing:4px;margin:2px 0 4px}
.roomitem{display:flex;justify-content:space-between;align-items:center;padding:13px 12px;border-radius:14px;cursor:pointer;margin-bottom:5px;background:var(--surface2)}
.roomitem:active{filter:brightness(.97)}
.roomitem.cur{background:linear-gradient(120deg,rgba(6,182,212,.16),rgba(16,185,129,.2));color:#059669;font-weight:700}
.avpick{display:flex;gap:7px;flex-wrap:wrap;font-size:27px;margin:8px 0}
.avpick span{cursor:pointer;padding:5px;border-radius:13px;background:var(--surface2);line-height:1.25}
.avpick span.sel{background:linear-gradient(120deg,rgba(6,182,212,.25),rgba(16,185,129,.3));outline:2px solid var(--brand2)}
#avPreview .av{width:52px;height:52px;border-radius:17px;font-size:26px}
/* 通话 */
#callCard{text-align:center}
#callCard .biglogo{border-radius:50%}
#callState{font-size:17px;font-weight:600;margin:14px 0 18px}
#callBtns{display:flex;gap:12px;justify-content:center}
#callBtns button{padding:12px 26px;font-size:15px}
/* 管理后台 */
#admin{display:none;position:fixed;inset:0;background:var(--bg);color:var(--text);z-index:30;overflow-y:auto;padding:16px 16px 40px}
#admin h2{margin:14px 0 4px}
#admin>button.ghost,#adminBody button.ghost{background:var(--surface);color:var(--text);border:1px solid var(--border)}
#admin table{width:100%;border-collapse:collapse;font-size:13px;background:var(--surface);border-radius:14px;overflow:hidden;box-shadow:var(--shadow)}
#admin td,#admin th{border-bottom:1px solid var(--border);padding:8px;text-align:left;word-break:break-word}
#admin th{background:var(--surface2);color:var(--muted);font-weight:600}
#admin input,#admin textarea{width:100%;padding:11px 14px;border:1.5px solid var(--border);background:var(--input);color:var(--text);
border-radius:13px;margin:6px 0 10px;font-size:15px;outline:none;font-family:inherit}
#admin input:focus,#admin textarea:focus{border-color:var(--brand2)}
#admin h3{margin:24px 0 8px;font-size:16px}
#admin a{color:#059669;text-decoration:none;font-weight:600}
@media (min-width:760px){#msgs{padding-left:calc(50% - 360px);padding-right:calc(50% - 360px)}
footer .emo,footer .bar{max-width:720px;margin-left:auto;margin-right:auto}}
/* ===== 液态玻璃 (liquid glass) ===== */
:root{--glass:rgba(255,255,255,.62);--glass-strong:rgba(255,255,255,.8);--glass-edge:rgba(255,255,255,.65);
--glass-shadow:0 8px 32px rgba(10,70,60,.14),inset 0 1px 0 rgba(255,255,255,.65),inset 0 -1px 0 rgba(255,255,255,.18)}
@media (prefers-color-scheme:dark){:root{--glass:rgba(24,38,58,.55);--glass-strong:rgba(28,44,66,.72);--glass-edge:rgba(255,255,255,.16);
--glass-shadow:0 8px 32px rgba(0,0,0,.4),inset 0 1px 0 rgba(255,255,255,.14),inset 0 -1px 0 rgba(255,255,255,.04)}}
/* 流动渐变光晕背景 */
body::before,body::after{content:"";position:fixed;border-radius:50%;filter:blur(55px);z-index:0;pointer-events:none;will-change:transform}
body::before{width:62vmax;height:62vmax;top:-28vmax;right:-22vmax;opacity:.55;
background:radial-gradient(circle at 35% 35%,rgba(34,211,238,.85),rgba(16,185,129,.45) 55%,transparent 72%);
animation:drift1 20s ease-in-out infinite alternate}
body::after{width:55vmax;height:55vmax;bottom:-26vmax;left:-20vmax;opacity:.5;
background:radial-gradient(circle at 60% 40%,rgba(52,211,153,.8),rgba(14,165,233,.4) 55%,transparent 72%);
animation:drift2 24s ease-in-out infinite alternate}
@keyframes drift1{from{transform:translate(0,0) scale(1)}to{transform:translate(-9vmax,7vmax) scale(1.14)}}
@keyframes drift2{from{transform:translate(0,0) scale(1.1)}to{transform:translate(8vmax,-6vmax) scale(.94)}}
@media (prefers-reduced-motion:reduce){body::before,body::after{animation:none}.row,.card{animation:none}}
#msgs,#announce,footer{position:relative;z-index:1}
/* 顶栏：半透明渐变玻璃 */
header{position:relative;z-index:5;
background:linear-gradient(120deg,rgba(6,182,212,.78),rgba(16,185,129,.78));
backdrop-filter:blur(18px) saturate(180%);-webkit-backdrop-filter:blur(18px) saturate(180%);
border-bottom:1px solid rgba(255,255,255,.4);
box-shadow:0 6px 24px rgba(8,120,110,.25),inset 0 1px 0 rgba(255,255,255,.5)}
.logo{background:rgba(255,255,255,.28);backdrop-filter:blur(8px) saturate(160%);-webkit-backdrop-filter:blur(8px) saturate(160%);
box-shadow:inset 0 1px 0 rgba(255,255,255,.7),0 4px 14px rgba(0,90,80,.25)}
button.ghost{background:rgba(255,255,255,.22);backdrop-filter:blur(10px) saturate(170%);-webkit-backdrop-filter:blur(10px) saturate(170%);
box-shadow:inset 0 1px 0 rgba(255,255,255,.55)}
/* 公告条玻璃 */
#announce{background:var(--glass);backdrop-filter:blur(14px) saturate(160%);-webkit-backdrop-filter:blur(14px) saturate(160%)}
/* 气泡：半透明+高光边（不逐个模糊，保流畅） */
.bub{background:var(--glass-strong);border:1px solid var(--glass-edge);box-shadow:var(--glass-shadow)}
.me .bub{background:linear-gradient(135deg,rgba(18,201,139,.92),rgba(7,176,122,.92));border-color:rgba(255,255,255,.35);
box-shadow:0 6px 20px rgba(7,176,122,.32),inset 0 1px 0 rgba(255,255,255,.5)}
.av{border:1px solid var(--glass-edge);box-shadow:var(--glass-shadow)}
/* 输入栏玻璃 */
footer{background:var(--glass);backdrop-filter:blur(20px) saturate(190%);-webkit-backdrop-filter:blur(20px) saturate(190%);
border-top:1px solid var(--glass-edge);box-shadow:0 -6px 24px rgba(10,70,60,.1),inset 0 1px 0 rgba(255,255,255,.5)}
.bar input[type=text]{background:var(--glass-strong);border-color:var(--glass-edge);box-shadow:inset 0 1px 0 rgba(255,255,255,.5)}
.iconbtn{background:var(--glass);border-color:var(--glass-edge);backdrop-filter:blur(10px) saturate(170%);-webkit-backdrop-filter:blur(10px) saturate(170%);
box-shadow:inset 0 1px 0 rgba(255,255,255,.55)}
#sendBtn{box-shadow:0 6px 18px rgba(10,170,135,.4),inset 0 1px 0 rgba(255,255,255,.55)}
/* 弹窗玻璃卡片 */
.modal{background:rgba(8,25,30,.32);backdrop-filter:blur(8px) saturate(140%);-webkit-backdrop-filter:blur(8px) saturate(140%)}
.card{background:var(--glass-strong);backdrop-filter:blur(26px) saturate(190%);-webkit-backdrop-filter:blur(26px) saturate(190%);
border:1px solid var(--glass-edge);box-shadow:var(--shadow-lg),inset 0 1px 0 rgba(255,255,255,.6)}
.card input[type=text]{background:var(--glass);border-color:var(--glass-edge)}
.card button.ghost{background:var(--glass);border-color:var(--glass-edge);backdrop-filter:blur(10px) saturate(160%);-webkit-backdrop-filter:blur(10px) saturate(160%)}
.roomitem{background:var(--glass);border:1px solid var(--glass-edge)}
.avpick span{background:var(--glass);border:1px solid var(--glass-edge)}
.biglogo{box-shadow:0 12px 30px rgba(10,160,140,.45),inset 0 1px 0 rgba(255,255,255,.65)}
/* 管理后台玻璃 */
#admin{background:var(--glass);backdrop-filter:blur(24px) saturate(180%);-webkit-backdrop-filter:blur(24px) saturate(180%)}
#admin table{background:var(--glass-strong);backdrop-filter:blur(18px) saturate(170%);-webkit-backdrop-filter:blur(18px) saturate(170%);
border:1px solid var(--glass-edge);box-shadow:var(--glass-shadow)}
#admin input,#admin textarea{background:var(--glass-strong);border-color:var(--glass-edge)}
#admin>button.ghost{background:var(--glass-strong);backdrop-filter:blur(12px) saturate(170%);-webkit-backdrop-filter:blur(12px) saturate(170%)}

/* ===== 微信式底部标签页 ===== */
main{flex:1;position:relative;z-index:1;min-height:0;display:flex;flex-direction:column}
.page{display:none;flex:1;min-height:0;overflow-y:auto;padding:14px 14px 20px;animation:pageIn .28s ease}
.page.active{display:block}
#view-chat{padding:0;overflow:hidden}
#view-chat.active{display:flex;flex-direction:column}
@keyframes pageIn{from{opacity:0;transform:translateX(14px)}to{opacity:1;transform:none}}
@keyframes chatIn{from{opacity:0;transform:translateX(36px)}to{opacity:1;transform:none}}
#view-chat.active{animation:chatIn .3s ease}
@media (prefers-reduced-motion:reduce){.page,#view-chat.active{animation:none}}
.page h2.pagetitle{margin:4px 2px 14px;font-size:22px;letter-spacing:1px}
.conv{display:flex;gap:12px;align-items:center;padding:13px 14px;margin-bottom:9px;border-radius:20px;cursor:pointer;
background:var(--glass);border:1px solid var(--glass-edge);box-shadow:var(--glass-shadow);
backdrop-filter:blur(16px) saturate(170%);-webkit-backdrop-filter:blur(16px) saturate(170%);transition:transform .12s}
.conv:active{transform:scale(.985)}
.conv .av{width:50px;height:50px;border-radius:16px;font-size:24px}
.convmain{flex:1;min-width:0}
.convtop{display:flex;justify-content:space-between;gap:8px;align-items:baseline}
.convname{font-weight:700;font-size:16.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.convtime{color:var(--muted);font-size:11.5px;flex:none}
.convlast{color:var(--muted);font-size:13.5px;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.badge{min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:#fa5151;color:#fff;font-size:11.5px;
font-weight:700;display:inline-flex;align-items:center;justify-content:center;flex:none;box-shadow:0 3px 8px rgba(250,81,81,.4)}
.empty{color:var(--muted);text-align:center;padding:44px 20px;font-size:14px;line-height:1.7}
.groupcard,.mecard,.menu{border-radius:22px;padding:16px;margin-bottom:12px;background:var(--glass);
border:1px solid var(--glass-edge);box-shadow:var(--glass-shadow);
backdrop-filter:blur(18px) saturate(175%);-webkit-backdrop-filter:blur(18px) saturate(175%)}
.groupcard input[type=text]{width:100%;padding:12px 15px;border:1.5px solid var(--glass-edge);background:var(--glass-strong);
color:var(--text);border-radius:14px;font-size:16px;margin:4px 0 11px;outline:none}
.mehead{display:flex;gap:14px;align-items:center}
.mehead .av{width:64px;height:64px;border-radius:20px;font-size:32px}
.menick{font-size:21px;font-weight:800}
.mesub{color:var(--muted);font-size:13px;margin-top:3px}
.menu{padding:6px 16px}
.menurow{display:flex;align-items:center;gap:12px;padding:15px 2px;cursor:pointer;font-size:15.5px;border-bottom:1px solid var(--border)}
.menurow:last-child{border-bottom:0}
.menurow:active{opacity:.65}
.menurow .mi{font-size:20px;width:28px;text-align:center}
.menurow .arrow{margin-left:auto;color:var(--muted)}
#meAnnounce{display:none}
#tabbar{position:relative;z-index:6;display:flex;padding:7px 10px calc(7px + env(safe-area-inset-bottom));
background:var(--glass);backdrop-filter:blur(22px) saturate(190%);-webkit-backdrop-filter:blur(22px) saturate(190%);
border-top:1px solid var(--glass-edge);box-shadow:0 -6px 24px rgba(10,70,60,.12),inset 0 1px 0 rgba(255,255,255,.5)}
.tab{flex:1;background:none;border:0;box-shadow:none;color:var(--muted);display:flex;flex-direction:column;align-items:center;
gap:2px;padding:6px 0 3px;border-radius:16px;font-size:11.5px;font-weight:600;position:relative;transition:color .15s,background .15s}
.tab .ti{font-size:23px;line-height:1.15;transition:transform .18s}
.tab.active{color:#059669;background:linear-gradient(120deg,rgba(6,182,212,.16),rgba(16,185,129,.2))}
.tab.active .ti{transform:translateY(-1px) scale(1.12)}
.tab .badge{position:absolute;top:1px;right:calc(50% - 24px)}
#backBtn{display:none;flex:none}
@media (min-width:760px){.page{padding-left:calc(50% - 360px);padding-right:calc(50% - 360px)}
#tabbar{padding-left:calc(50% - 360px);padding-right:calc(50% - 360px)}}

/* 微信功能扩展 */
.contactbtns{display:flex;gap:6px;flex:none}
.contactbtns button{padding:7px 11px;font-size:13px}
.onlinedot{width:9px;height:9px;border-radius:50%;background:#07c160;display:inline-block;margin-right:4px}
.offdot{background:#bbb}
.quotebox{border-left:3px solid var(--brand2);background:rgba(16,185,129,.1);padding:5px 9px;border-radius:8px;
font-size:12.5px;color:var(--muted);margin-bottom:6px;word-break:break-word}
.me .quotebox{color:rgba(255,255,255,.85);background:rgba(255,255,255,.18);border-color:#fff}
.sticker{font-size:64px;line-height:1.15}
.redpacket{background:linear-gradient(135deg,#f2604d,#d92b2b)!important;color:#fff!important;cursor:pointer;min-width:210px}
.redpacket .rpamt{font-size:22px;font-weight:800}
.redpacket .rpsub{font-size:12px;opacity:.85;margin-top:3px}
.filebub{display:flex;gap:10px;align-items:center;color:inherit;text-decoration:none}
.filebub .fi{font-size:30px}
.locbub{color:inherit;text-decoration:none}
.mention{color:#07a05a;font-weight:700}.me .mention{color:#fff;text-decoration:underline}
.sysrow{text-align:center;color:var(--muted);font-size:12px;margin:10px 0}
#searchBar{display:none;padding:8px 12px;gap:8px;background:var(--glass);backdrop-filter:blur(16px) saturate(170%);
-webkit-backdrop-filter:blur(16px) saturate(170%);border-bottom:1px solid var(--glass-edge)}
#searchBar input{flex:1;border:1.5px solid var(--glass-edge);background:var(--glass-strong);color:var(--text);
border-radius:999px;padding:9px 15px;font-size:15px;outline:none}
#quoteBar{display:none;padding:7px 14px;font-size:13px;color:var(--muted);background:var(--glass);
border-top:1px solid var(--glass-edge);align-items:center;gap:8px}
#quoteBar span{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.moment{border-radius:22px;padding:16px;margin-bottom:12px;background:var(--glass);border:1px solid var(--glass-edge);
box-shadow:var(--glass-shadow);backdrop-filter:blur(18px) saturate(175%);-webkit-backdrop-filter:blur(18px) saturate(175%)}
.moment img.moimg{max-width:100%;max-height:340px;border-radius:14px;margin-top:10px;display:block}
.mohead{display:flex;gap:10px;align-items:center}
.moactions{display:flex;gap:8px;margin-top:12px}
.moactions button{padding:7px 14px;font-size:13px}
.mocomments{margin-top:10px;font-size:13.5px;background:rgba(16,185,129,.08);border-radius:12px;padding:8px 12px}
.mocomments div{margin:4px 0}
.menulist button{display:block;width:100%;margin-bottom:8px;padding:13px}
.bgpick{display:flex;gap:9px;flex-wrap:wrap;margin:10px 0}
.bgpick span{width:52px;height:52px;border-radius:14px;cursor:pointer;border:2px solid var(--glass-edge)}
#callVideos{display:none;position:relative;margin-bottom:12px}
#remoteVideo{width:100%;max-height:46dvh;border-radius:18px;background:#000;object-fit:cover}
#localVideo{position:absolute;right:10px;bottom:10px;width:92px;border-radius:12px;border:2px solid #fff;background:#000}
.pinmark{font-size:11px;color:#e0a100}

/* ===== 全局微信风（覆盖液态玻璃；登录/注册页在下方单独定义，不受影响） ===== */
:root{--brand:#07c160;--brand1:#07c160;--brand2:#07c160;
--bg:#ededed;--surface:#ffffff;--surface2:#f7f7f7;--text:#191919;--muted:#888888;--border:#e5e5e5;
--bubble:#ffffff;--bubble-me:#95ec69;--input:#ffffff;
--shadow:none;--shadow-lg:0 8px 30px rgba(0,0,0,.18);
--announce-bg:#fef6e0;--announce-text:#9a7b1e;
--glass:#ffffff;--glass-strong:#ffffff;--glass-edge:#e5e5e5;--glass-shadow:none}
@media (prefers-color-scheme:dark){:root{
--bg:#111111;--surface:#1c1c1c;--surface2:#232323;--text:#e8e8e8;--muted:#8a8a8a;--border:#2e2e2e;
--bubble:#2c2c2c;--bubble-me:#95ec69;--input:#2c2c2c;
--shadow:none;--shadow-lg:0 8px 30px rgba(0,0,0,.6);
--announce-bg:#2c270f;--announce-text:#f0d47a;
--glass:#1c1c1c;--glass-strong:#1c1c1c;--glass-edge:#2e2e2e;--glass-shadow:none}}
*{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}
body{background:var(--bg)}
body::before,body::after{display:none}
/* 顶栏 */
header{background:var(--surface2);color:var(--text);border-bottom:1px solid var(--border);box-shadow:none}
.logo{background:#07c160;color:#fff;border:0;border-radius:8px;box-shadow:none}
.brand b{font-size:17px;letter-spacing:0;font-weight:600}
.stats{color:var(--muted)}
header button.ghost{background:transparent;color:var(--text);border:0;box-shadow:none;font-size:15px}
/* 按钮 */
button{background:#07c160;border-radius:6px;box-shadow:none;font-weight:500}
button:active{transform:none;filter:none;background:#06ad56}
button.ghost{background:var(--surface);color:var(--text);border:1px solid var(--border);box-shadow:none}
button.ghost:active{background:var(--surface2)}
button.danger{background:#fa5151;box-shadow:none}
button.danger:active{background:#e64340}
/* 公告 */
#announce{background:var(--announce-bg);color:var(--announce-text);border-bottom:1px solid var(--border);
border-radius:0!important;margin:0 0 8px!important}
/* 聊天区 */
#msgs{background:var(--bg)}
.row{margin:12px 0}
.av{width:40px;height:40px;border-radius:6px;border:0;box-shadow:none;background:#07c160}
.bub{background:var(--bubble);color:var(--text);border:0;border-radius:6px;box-shadow:none;padding:10px 12px}
.me .bub{background:#95ec69;color:#191919;border:0;border-radius:6px;box-shadow:none}
.bub img,.bub video{border-radius:6px}
.meta{color:var(--muted)}
.sysrow{width:fit-content;margin:12px auto;padding:2px 9px;border-radius:4px;background:#d5d5d5;color:#fff;font-size:11px}
@media (prefers-color-scheme:dark){.sysrow{background:#3a3a3a;color:#ccc}}
.quotebox{border-left:3px solid #07c160;background:rgba(0,0,0,.05);border-radius:4px;color:var(--muted)}
.me .quotebox{background:rgba(0,0,0,.07);color:#4d5a4d;border-color:#07c160}
.mention{color:#576b95}.me .mention{color:#576b95;text-decoration:none}
.redpacket{background:#fa9d3b!important;border-radius:6px}
/* 输入栏 */
footer{background:var(--surface2);border-top:1px solid var(--border);box-shadow:none}
.bar input[type=text]{background:var(--input);border:1px solid var(--border);border-radius:6px;padding:10px 12px}
.bar input[type=text]:focus{border-color:#07c160;box-shadow:none}
.iconbtn{background:transparent;border:0;border-radius:6px;color:var(--text);box-shadow:none;font-size:22px}
.iconbtn:active{background:var(--border)}
.iconbtn.rec{background:#fa5151;color:#fff}
#sendBtn{background:#07c160;border-radius:6px;padding:10px 16px;box-shadow:none}
#searchBar{background:var(--bg);border-bottom:0}
#searchBar input{background:var(--input);border:0;border-radius:6px}
#quoteBar{background:var(--surface2);border-top:1px solid var(--border)}
/* 列表页（消息/通讯录/群聊/朋友圈/我的） */
.page{background:var(--bg);padding:8px 0 20px}
.page h2.pagetitle{display:none}
.conv{background:var(--surface);border:0;border-bottom:1px solid #f0f0f0;border-radius:0;margin:0;
padding:12px 16px;box-shadow:none;transition:none}
@media (prefers-color-scheme:dark){.conv{border-bottom-color:#262626}}
.conv:active{transform:none;background:var(--surface2)}
.conv:has(.pinmark){background:var(--surface2)}
.conv .av{width:48px;height:48px;border-radius:6px;font-size:23px}
.convname{font-weight:500;font-size:16px}
.convlast{color:var(--muted);font-size:13px}
.convtime{color:#b2b2b2;font-size:11px}
.badge{background:#fa5151;box-shadow:none}
.empty{color:var(--muted)}
.groupcard,.mecard,.menu{background:var(--surface);border:0;border-radius:0;box-shadow:none;
margin:0 0 8px;padding:16px}
.groupcard input[type=text]{background:var(--surface2);border:0;border-radius:6px;padding:11px 12px}
.menu{padding:0 16px}
.menurow{padding:16px 0;border-bottom:1px solid #f0f0f0}
@media (prefers-color-scheme:dark){.menurow{border-bottom-color:#262626}}
.menurow:active{opacity:1;background:var(--surface2)}
.mehead .av{width:60px;height:60px;border-radius:6px;font-size:30px}
.menick{font-size:20px;font-weight:600}
.moment{background:var(--surface);border:0;border-radius:0;box-shadow:none;margin:0 0 8px;padding:16px}
.moment img.moimg{border-radius:4px}
.mocomments{background:var(--surface2);border-radius:4px}
.roomitem{background:var(--surface2);border:0;border-radius:6px}
.roomitem.cur{background:#e8f8ee;color:#07c160}
@media (prefers-color-scheme:dark){.roomitem.cur{background:#123324}}
.avpick span{background:var(--surface2);border:0;border-radius:6px}
.avpick span.sel{background:#e8f8ee;outline:2px solid #07c160}
@media (prefers-color-scheme:dark){.avpick span.sel{background:#123324}}
/* 底部标签栏 */
#tabbar{background:var(--surface2);border-top:1px solid var(--border);box-shadow:none;
padding:6px 10px calc(6px + env(safe-area-inset-bottom))}
.tab{color:var(--text);border-radius:0;font-weight:400}
.tab .ti{filter:grayscale(1);opacity:.72}
.tab.active{color:#07c160;background:transparent}
.tab.active .ti{transform:none;filter:none;opacity:1}
/* 弹窗/资料/通话 */
.modal{background:rgba(0,0,0,.5)}
.card{background:var(--surface);border:0;border-radius:12px;box-shadow:var(--shadow-lg)}
.card input[type=text]{background:var(--surface2);border:1px solid var(--border);border-radius:6px;padding:11px 12px}
.card input[type=text]:focus{border-color:#07c160;box-shadow:none}
.card button.ghost{background:var(--surface);border:1px solid var(--border)}
.biglogo{background:#07c160;border-radius:14px;box-shadow:none}
#avPreview .av{border-radius:6px}
.bgpick span{border-radius:6px;border:1px solid var(--border)}
#remoteVideo{border-radius:8px}
#localVideo{border-radius:6px}
/* 管理后台 */
#admin{background:var(--bg)}
#admin table{background:var(--surface);border:0;border-radius:6px;box-shadow:none}
#admin th{background:var(--surface2)}
#admin input,#admin textarea{background:var(--input);border:1px solid var(--border);border-radius:6px}
#admin input:focus,#admin textarea:focus{border-color:#07c160}
#admin a{color:#576b95}
#admin>button.ghost,#adminBody button.ghost{background:var(--surface);border:1px solid var(--border)}
@media (min-width:760px){.page{padding-left:calc(50% - 360px);padding-right:calc(50% - 360px)}
#tabbar{padding-left:calc(50% - 360px);padding-right:calc(50% - 360px)}}


/* ===== 管理应用 ===== */
#admin{padding:0;background:#f7f7f7}
.adm-top{position:sticky;top:0;z-index:5;background:#fff;border-bottom:1px solid #e5e5e5;display:flex;align-items:center;gap:10px;padding:12px 16px}
.adm-top b{font-size:17px;flex:1}
.adm-wrap{display:flex;max-width:1100px;margin:0 auto;align-items:flex-start}
.adm-nav{position:sticky;top:53px;width:150px;flex:none;background:#fff;min-height:calc(100vh - 53px);border-right:1px solid #e5e5e5;padding:10px 0}
.adm-nav button{display:block;width:100%;text-align:left;background:none;border:0;border-radius:0;color:#333;font-size:15px;padding:13px 18px;box-shadow:none}
.adm-nav button.on{color:#07c160;font-weight:600;background:#f0faf4;box-shadow:inset 3px 0 0 #07c160}
.adm-main{flex:1;min-width:0;padding:16px}
.adm-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:12px;margin-bottom:16px}
.adm-card{background:#fff;border-radius:10px;padding:16px}
.adm-card .n{font-size:28px;font-weight:700;color:#07c160}
.adm-card .t{color:#888;font-size:13px;margin-top:2px}
.adm-box{background:#fff;border-radius:10px;padding:16px;margin-bottom:16px;overflow-x:auto}
.adm-box h3{margin:0 0 12px}
.adm-chart{display:flex;align-items:flex-end;gap:8px;height:120px;padding-top:8px}
.adm-bar{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;height:100%;justify-content:flex-end}
.adm-bar i{display:block;width:70%;max-width:34px;background:#07c160;border-radius:4px 4px 0 0;min-height:3px}
.adm-bar.blue i{background:#10aeff}
.adm-bar span{font-size:11px;color:#888}
.adm-bar b{font-size:12px}
.adm-row{display:flex;align-items:center;gap:10px;padding:11px 0;border-bottom:1px solid #f0f0f0;font-size:14px}
.adm-row:last-child{border-bottom:0}
.adm-row .grow{flex:1;min-width:0;word-break:break-word}
.adm-sub{color:#999;font-size:12px}
.adm-btn{background:#07c160;color:#fff;border:0;border-radius:6px;padding:7px 14px;font-size:13.5px;flex:none}
.adm-btn.ghost{background:#fff;color:#333;border:1px solid #ddd}
.adm-btn.danger{background:#fa5151}
.adm-btn:disabled{opacity:.5}
.adm-search{width:100%;padding:11px 12px;border:1px solid #e5e5e5;border-radius:8px;background:#f7f7f7;font-size:15px;margin-bottom:8px;color:#333}
.adm-switch{width:52px;height:30px;border-radius:15px;background:#ddd;border:0;position:relative;flex:none;padding:0;box-shadow:none}
.adm-switch::after{content:"";position:absolute;top:3px;left:3px;width:24px;height:24px;border-radius:50%;background:#fff;transition:.2s}
.adm-switch.on{background:#07c160}
.adm-switch.on::after{left:25px}
.adm-tag{display:inline-block;padding:1px 8px;border-radius:10px;background:#f0faf4;color:#07c160;font-size:12px}
.adm-tag.red{background:#fff0f0;color:#fa5151}
.adm-tag.grey{background:#f2f2f2;color:#888}
#maintBox{position:fixed;inset:0;background:#fff;z-index:45;display:none;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:30px;color:#333}
#maintBox .biglogo{width:72px;height:72px;border-radius:18px;background:#07c160;font-size:36px;display:flex;align-items:center;justify-content:center;margin-bottom:16px}
#admin{z-index:60}
#adminPwBox{z-index:70}
#adminPwErr{color:#fa5151;font-size:13px;min-height:18px;margin:6px 0}
@media (max-width:700px){.adm-wrap{flex-direction:column}.adm-nav{position:fixed;bottom:0;left:0;right:0;top:auto;width:100%;min-height:0;display:grid;grid-template-columns:repeat(4,1fr);overflow:hidden;border-right:0;border-top:1px solid #e5e5e5;z-index:6;padding:0 0 env(safe-area-inset-bottom)}
.adm-nav button{min-width:0;white-space:nowrap;text-align:center;padding:11px 2px;font-size:13px;line-height:1.3}.adm-nav button.on{box-shadow:inset 0 3px 0 #07c160}
.adm-main{width:100%;padding:12px 12px 128px}}
@media (prefers-color-scheme:dark){#admin{background:#111}.adm-top,.adm-nav,.adm-card,.adm-box{background:#1e1e1e;border-color:#333}
.adm-nav button{color:#ddd}.adm-nav button.on{background:#14301f}.adm-search{background:#2a2a2a;border-color:#333;color:#eee}
.adm-row{border-color:#2a2a2a}.adm-btn.ghost{background:#2a2a2a;color:#eee;border-color:#444}#maintBox{background:#111;color:#eee}}

/* ===== 登录/注册页：微信风（白底 + 绿色主按钮） ===== */
#authBox{background:#fff;backdrop-filter:none;-webkit-backdrop-filter:none;align-items:flex-start;padding:0;overflow-y:auto}
#authBox .card{background:#fff;color:#191919;backdrop-filter:none;-webkit-backdrop-filter:none;border:0;border-radius:0;
box-shadow:none;width:100%;max-width:420px;max-height:none;margin:0 auto;padding:64px 34px 40px;animation:none}
#authBox .biglogo{width:72px;height:72px;margin:0 auto 14px;border-radius:18px;background:#07c160;font-size:36px;
box-shadow:0 6px 18px rgba(7,193,96,.28)}
#authBox h2{font-size:27px;font-weight:600;letter-spacing:6px;text-indent:6px;margin:0 0 6px;color:#191919}
#authBox #authHint{color:#888;font-size:13.5px;margin:0}
#authBox .auth-tabs{display:flex;margin:34px 0 8px;border-bottom:1px solid #e5e5e5}
#authBox .auth-tabs button{flex:1;background:none;border:0;border-radius:0;box-shadow:none;backdrop-filter:none;
-webkit-backdrop-filter:none;color:#191919;font-size:16.5px;font-weight:500;padding:12px 0;position:relative}
#authBox .auth-tabs button:not(.ghost){color:#07c160;font-weight:600;box-shadow:inset 0 -2.5px 0 #07c160}
#authBox .auth-tabs button.ghost{color:#888}
#authBox .login-method{display:flex;gap:10px;margin:16px 0 2px}
#authBox .login-method button{flex:1;background:#f7f7f7;border:1px solid #e5e5e5;border-radius:6px;box-shadow:none;
backdrop-filter:none;-webkit-backdrop-filter:none;color:#888;font-size:14.5px;font-weight:500;padding:9px 0}
#authBox .login-method button:not(.ghost){background:#e8f8ef;border-color:#07c160;color:#07c160;font-weight:600}
#authBox input[type=text],#authBox input[type=password]{width:100%;border:0;border-bottom:1px solid #e5e5e5;border-radius:0;
background:transparent;color:#191919;font-size:16px;padding:15px 2px;margin:0;outline:none;box-shadow:none}
#authBox input::placeholder{color:#b2b2b2}
#authBox input[type=text]:focus,#authBox input[type=password]:focus{border-bottom-color:#07c160;box-shadow:none}
#authBox .auth-code-row{display:flex;align-items:stretch;gap:10px}
#authBox .auth-code-row input{flex:1;min-width:0}
#authBox .auth-code-btn{flex:none;background:none;border:0;border-radius:0;box-shadow:none;backdrop-filter:none;
-webkit-backdrop-filter:none;color:#07c160;font-size:14.5px;font-weight:500;padding:0 2px;border-bottom:1px solid #e5e5e5}
#authBox .auth-code-btn:active{opacity:.6;transform:none}
#authBox .auth-code-btn:disabled{color:#b2b2b2}
#authSubmit{width:100%;margin-top:30px;padding:13.5px;background:#07c160;color:#fff;border:0;border-radius:6px;
font-size:16.5px;font-weight:600;box-shadow:none;letter-spacing:2px}
#authSubmit:active{background:#06ad56;transform:none;filter:none}
#authBox .auth-divider{display:flex;align-items:center;gap:12px;margin:34px 0 18px;color:#b2b2b2;font-size:12px}
#authBox .auth-divider::before,#authBox .auth-divider::after{content:"";flex:1;height:1px;background:#ededed}
#sliderBox{z-index:65;background:rgba(10,26,20,.38);backdrop-filter:blur(8px) saturate(150%);-webkit-backdrop-filter:blur(8px) saturate(150%)}
#sliderBox .card,html.liquid #sliderBox .card{width:min(352px,calc(100vw - 44px));max-width:352px;padding:20px 20px 10px;border-radius:24px;
background:rgba(255,255,255,.92);backdrop-filter:blur(24px) saturate(180%);-webkit-backdrop-filter:blur(24px) saturate(180%);
border:1px solid rgba(255,255,255,.75);box-shadow:0 18px 48px rgba(8,40,30,.22),inset 0 1px 0 rgba(255,255,255,.9);color:#191919}
#sliderBox h3{margin:0;font-size:16.5px;font-weight:600;text-align:center;letter-spacing:.5px}
#sliderBox .hint{margin:6px 0 14px;font-size:12.5px;color:#9a9a9a;text-align:center}
.slider-stage{position:relative;width:100%;aspect-ratio:2/1;border-radius:16px;overflow:hidden;background:#dcefe4;touch-action:none;
box-shadow:inset 0 0 0 1px rgba(0,0,0,.06),0 4px 14px rgba(20,70,50,.12)}
.slider-stage img.bg{position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none}
#sliderPiece{position:absolute;left:0;pointer-events:none;filter:drop-shadow(0 3px 6px rgba(10,40,28,.45))}
.slider-track{position:relative;height:40px;margin-top:14px;background:#f1f3f2;border-radius:999px;touch-action:none;user-select:none;-webkit-user-select:none;
box-shadow:inset 0 1px 3px rgba(0,0,0,.07),inset 0 0 0 1px rgba(0,0,0,.03)}
.slider-fill{position:absolute;left:0;top:0;bottom:0;width:0;border-radius:999px;
background:linear-gradient(90deg,rgba(7,193,96,.28),rgba(7,193,96,.5))}
.slider-text{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#a3a8a5;font-size:13px;letter-spacing:1px;pointer-events:none}
.slider-track.ok .slider-text{color:#07a050;font-weight:600}
#sliderHandle{position:absolute;left:0;top:0;width:40px;height:40px;border-radius:50%;
background:linear-gradient(145deg,#22d67c,#07c160 60%,#06ad56);color:#fff;
display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:600;line-height:1;cursor:grab;
box-shadow:0 4px 12px rgba(7,193,96,.45),inset 0 1px 0 rgba(255,255,255,.55);touch-action:none}
#sliderHandle:active{cursor:grabbing;transform:scale(1.06)}
.slider-track.ok #sliderHandle{color:#fff;background:linear-gradient(145deg,#22d67c,#06ad56);font-size:17px}
#sliderMsg{min-height:18px;color:#e64340;font-size:12.5px;margin:8px 0 0;text-align:center}
#sliderBox .slider-cancel,#sliderBox .slider-cancel.ghost{width:100%;margin:2px 0 4px;padding:9px 0;background:none;border:0;
box-shadow:none;backdrop-filter:none;-webkit-backdrop-filter:none;color:#9a9a9a;font-size:14px}
#sliderBox .slider-cancel:active{opacity:.55;transform:none;filter:none}
html[data-theme="dark"] #sliderBox .card,html.liquid[data-theme="dark"] #sliderBox .card{background:rgba(30,30,32,.92);color:#f2f2f2;
border-color:rgba(255,255,255,.14);box-shadow:0 18px 48px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.14)}
html[data-theme="dark"] #sliderBox .hint{color:#8e8e93}
html[data-theme="dark"] .slider-track{background:#2c2c2e;box-shadow:inset 0 1px 3px rgba(0,0,0,.4)}
html[data-theme="dark"] .slider-text{color:#8e8e93}
html[data-theme="dark"] #sliderBox .slider-cancel{color:#8e8e93}
@keyframes sliderShake{0%,100%{transform:translateX(0)}25%{transform:translateX(-6px)}75%{transform:translateX(6px)}}
.slider-shake{animation:sliderShake .3s}
#authBox .auth-google{width:100%;min-height:44px;padding:11px 12px;background:#fff;color:#3c4043;border:1px solid #dadce0;border-radius:4px;
font-family:Roboto,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;font-size:15px;font-weight:500;letter-spacing:.25px;
box-shadow:none;backdrop-filter:none;-webkit-backdrop-filter:none}
#authBox .auth-google:hover{background:#f8f9fa;box-shadow:0 1px 2px rgba(60,64,67,.18)}
#authBox .auth-google:active{background:#f1f3f4;transform:none}
#authBox .auth-oauth{width:100%;min-height:44px;padding:11px 12px;margin-top:10px;border-radius:4px;
font-size:15px;font-weight:500;letter-spacing:.25px;box-shadow:none;backdrop-filter:none;-webkit-backdrop-filter:none}
#authBox .auth-github{background:#24292f;color:#fff;border:1px solid #24292f}
#authBox .auth-github:hover{background:#32383f}
#authBox .auth-github:active{background:#1b1f24;transform:none}
#authBox .auth-note{color:#b2b2b2;font-size:12px;line-height:1.7;margin:22px 0 0;text-align:left}
#authBox .auth-agree{display:none;align-items:flex-start;gap:8px;color:#888;font-size:12px;line-height:1.6;margin:16px 0 0;text-align:left}
#authBox .auth-agree input{width:auto;margin-top:2px;accent-color:#07c160}
#authBox .auth-policy{color:#b2b2b2;font-size:12px;margin:18px 0 0;text-align:center}
#authBox .auth-agree a,#authBox .auth-policy a{color:#576b95;text-decoration:none}
@media (max-width:480px){#authBox .card{padding:48px 26px 34px}}
/* 微信式登录/注册 */
#authBox .card{display:flex;flex-direction:column;padding-top:56px}
#authBox .biglogo{background:none;box-shadow:none;width:76px;height:76px;border-radius:16px;overflow:hidden}
#authBox .biglogo img{width:100%;height:100%;display:block}
#authBox h2{text-align:center;font-size:22px;letter-spacing:2px;text-indent:2px;font-weight:600}
#authBox #authHint{text-align:center;margin-bottom:30px}
#authBox .auth-row{display:flex;align-items:center;border-bottom:1px solid #e5e5e5}
#authBox .auth-row>span{flex:none;width:62px;font-size:16px;color:#191919}
#authBox .auth-row input{border-bottom:0!important}
#authBox .auth-code-row{border-bottom:1px solid #e5e5e5;align-items:center}
#authBox .auth-code-row>span{flex:none;width:62px;font-size:16px;color:#191919}
#authBox .auth-code-row input{border-bottom:0!important}
#authBox .auth-code-btn{border-bottom:0}
#authBox .auth-tabs{order:30;border-bottom:0;margin:26px 0 0;justify-content:center;gap:0}
#authBox .auth-tabs button{flex:none;font-size:14px;padding:6px 18px;color:#576b95!important;font-weight:400;box-shadow:none!important}
#authBox .auth-tabs button:first-child{border-right:1px solid #e5e5e5}
#authBox .login-method{order:5;margin:18px 0 0;justify-content:center;gap:0}
#authBox .login-method button{flex:none;background:none;border:0;font-size:14px;color:#576b95;padding:6px 14px}
#authBox .login-method button:not(.ghost){background:none;color:#07c160;font-weight:600}
#authSubmit{order:6;border-radius:8px;padding:14px;font-size:17px}
#authBox .auth-divider{order:10}
#authBox .auth-google,#authBox .auth-oauth{order:11;border-radius:8px}
#authBox .auth-note{order:20;text-align:center}
#authBox .auth-agree{order:7}
#authBox .auth-policy{order:31}
@media (prefers-color-scheme:dark){#authBox{background:#111}#authBox .card{background:#111;color:#eee}
#authBox h2,#authBox .auth-row>span,#authBox .auth-code-row>span{color:#eee}
#authBox input[type=text],#authBox input[type=password]{color:#eee}
#authBox .auth-row,#authBox .auth-code-row{border-color:#333}}

/* ===== 微信完整界面 ===== */
.tab .ti svg{width:26px;height:26px;display:block}
.tab{color:#191919}
@media (prefers-color-scheme:dark){.tab{color:#e8e8e8}}
body.forcedark{--bg:#111111;--surface:#1c1c1c;--surface2:#232323;--text:#e8e8e8;--muted:#8a8a8a;--border:#2e2e2e;--bubble:#2c2c2c;--input:#2c2c2c;--glass:#1c1c1c;--glass-strong:#1c1c1c;--glass-edge:#2e2e2e}
body.forcelight{--bg:#ededed;--surface:#ffffff;--surface2:#f7f7f7;--text:#191919;--muted:#888888;--border:#e5e5e5;--bubble:#ffffff;--input:#ffffff;--glass:#ffffff;--glass-strong:#ffffff;--glass-edge:#e5e5e5}
body.bigfont .bub{font-size:18px}body.bigfont .convname{font-size:18px}body.bigfont .wx-row{font-size:17px}
.wx-group{background:var(--surface);margin:0 0 8px}
.wx-row{display:flex;align-items:center;gap:13px;padding:14px 16px;font-size:16px;cursor:pointer;background:var(--surface);position:relative}
.wx-row+.wx-row::before{content:"";position:absolute;top:0;left:62px;right:0;height:1px;background:#f0f0f0}
@media (prefers-color-scheme:dark){.wx-row+.wx-row::before{background:#262626}}
.wx-row:active{background:var(--surface2)}
.wx-ico{width:34px;height:34px;border-radius:7px;flex:none;display:flex;align-items:center;justify-content:center;color:#fff}
.wx-ico svg{width:21px;height:21px}
.wx-row .wx-label{flex:1;min-width:0}
.wx-row .wx-val{color:var(--muted);font-size:14px;flex:none;max-width:45%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wx-arrow{color:#c7c7cc;font-size:19px;flex:none;line-height:1}
.wx-toggle{width:52px;height:31px;border-radius:16px;background:#e5e5e5;border:0;position:relative;flex:none;padding:0;box-shadow:none;transition:background .2s}
.wx-toggle::after{content:"";position:absolute;top:2.5px;left:3px;width:26px;height:26px;border-radius:50%;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.25);transition:left .2s}
.wx-toggle.on{background:#07c160}
.wx-toggle.on::after{left:23px}
.wx-toggle:active{background:#d8d8d8}.wx-toggle.on:active{background:#06ad56}
.alpha-head{padding:5px 16px;font-size:13px;color:var(--muted);background:var(--bg)}
.wx-search{margin:8px 12px;background:var(--surface);border-radius:6px;display:flex;align-items:center;padding:0 12px;gap:8px;color:#b2b2b2}
.wx-search input{flex:1;border:0;background:transparent;padding:10px 0;font-size:15px;color:var(--text);outline:none;text-align:center}
.wx-search input:focus{text-align:left}
#view-me{background:var(--bg)}
.me-top{background:var(--surface);padding:34px 22px 22px;margin-bottom:8px;cursor:pointer}
.me-top .mehead{align-items:flex-start}
.me-top .av{width:64px;height:64px;border-radius:8px}
.me-id{color:var(--muted);font-size:14px;margin-top:5px;display:flex;align-items:center;gap:14px}
.me-qr{color:var(--muted);display:inline-flex}
.me-qr svg{width:19px;height:19px}
.me-status{display:inline-block;margin-top:12px;border:1px solid var(--border);border-radius:999px;padding:4px 13px;font-size:13px;color:var(--muted);background:var(--surface)}
.sub-empty{text-align:center;color:var(--muted);padding:70px 30px;line-height:1.8;font-size:15px}
.sub-empty .big{font-size:52px;margin-bottom:12px}
.mini-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;background:var(--surface);padding:18px 8px}
.mini-item{text-align:center;cursor:pointer;padding:8px 2px;border-radius:10px;font-size:13px}
.mini-item:active{background:var(--surface2)}
.mini-item .wx-ico{width:52px;height:52px;border-radius:14px;margin:0 auto 7px}
.mini-item .wx-ico svg{width:30px;height:30px}
.mini-sec{padding:14px 16px 4px;color:var(--muted);font-size:13px;background:var(--surface)}
.calc{background:var(--surface);padding:20px 16px;min-height:70dvh}
.calc-display{text-align:right;font-size:52px;font-weight:300;padding:26px 6px 20px;word-break:break-all;min-height:110px}
.calc-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.calc-grid button{height:66px;border-radius:50%;font-size:24px;background:var(--surface2);color:var(--text);box-shadow:none;padding:0}
.calc-grid button.op{background:#e8f8ee;color:#07c160}
.calc-grid button.eq{background:#07c160;color:#fff}
.calc-grid button:active{filter:brightness(.94);background:#e0e0e0}
.calc-grid button.eq:active{background:#06ad56}
.cal{background:var(--surface);padding:16px;min-height:70dvh}
.cal-head{display:flex;align-items:center;justify-content:space-between;font-size:19px;font-weight:600;margin-bottom:14px}
.cal-head button{background:var(--surface2);color:var(--text);padding:7px 15px;box-shadow:none}
.cal-grid{display:grid;grid-template-columns:repeat(7,1fr);text-align:center;gap:4px}
.cal-grid div{padding:11px 0;font-size:16px;border-radius:50%}
.cal-grid .dow{color:var(--muted);font-size:13px}
.cal-grid .today{background:#07c160;color:#fff;font-weight:700}
.cal-grid .dim{color:#c7c7cc}
.note-area{width:100%;min-height:62dvh;border:0;background:var(--surface);color:var(--text);font-size:16px;line-height:1.7;padding:18px 16px;outline:none;font-family:inherit;resize:none}
.qrgen{background:var(--surface);padding:20px 16px;text-align:center;min-height:70dvh}
.qrgen input{width:100%;padding:12px;border:1px solid var(--border);border-radius:6px;background:var(--surface2);color:var(--text);font-size:16px;margin-bottom:12px;outline:none}
.qrgen img{width:240px;height:240px;max-width:80vw;margin-top:18px}
#scanBox{position:fixed;inset:0;background:#000;z-index:80;display:none;flex-direction:column}
#scanVideo{flex:1;width:100%;height:100%;object-fit:cover;object-position:center;min-height:0;background:#000}
#scanRes{position:absolute;right:10px;bottom:calc(96px + env(safe-area-inset-bottom));z-index:3;color:rgba(255,255,255,.75);font-size:11px;background:rgba(0,0,0,.35);padding:2px 8px;border-radius:10px;pointer-events:none}
#scanFocusRing{position:absolute;width:64px;height:64px;border:1.5px solid #07c160;border-radius:6px;transform:translate(-50%,-50%) scale(1.25);opacity:0;pointer-events:none;z-index:3;transition:transform .18s,opacity .18s}
#scanFocusRing.on{opacity:1;transform:translate(-50%,-50%) scale(1)}
.scan-frame{position:absolute;top:50%;left:50%;width:64vw;max-width:300px;aspect-ratio:1;transform:translate(-50%,-58%);border:1px solid rgba(255,255,255,.5)}
.scan-frame::before{content:"";position:absolute;left:0;right:0;top:50%;height:2px;background:#07c160;box-shadow:0 0 12px #07c160;animation:scanline 1.8s ease-in-out infinite alternate}
@keyframes scanline{from{top:6%}to{top:94%}}
.scan-top{position:absolute;top:0;left:0;right:0;padding:16px;color:#fff;display:flex;align-items:center;gap:12px;font-size:17px;z-index:2}
.scan-top button{background:rgba(255,255,255,.18);color:#fff;box-shadow:none;padding:7px 14px}
.scan-bottom{position:absolute;bottom:0;left:0;right:0;padding:20px 16px calc(20px + env(safe-area-inset-bottom));color:#fff;text-align:center;z-index:2;background:linear-gradient(transparent,rgba(0,0,0,.65))}
.scan-bottom .row2{display:flex;gap:12px;justify-content:center;margin-top:12px}
.scan-bottom button{background:rgba(255,255,255,.18);color:#fff;box-shadow:none;padding:10px 18px}
#scanMsg{font-size:14px;line-height:1.6}
.set-logout{margin:18px 0;background:var(--surface);color:#fa5151;text-align:center;padding:16px;font-size:16px;cursor:pointer}
.set-logout:active{background:var(--surface2)}


/* 音乐 */
.mu-hero{margin:12px;border-radius:18px;padding:20px;color:#fff;background:linear-gradient(135deg,#fa5151,#e60026 55%,#8e0e2e);box-shadow:0 10px 26px rgba(230,0,38,.28)}
.mu-hero h2{margin:0 0 4px;font-size:22px}.mu-hero p{margin:0;font-size:13px;opacity:.85}
.mu-search{display:flex;gap:8px;margin:0 12px 6px}
.mu-search input{flex:1;padding:11px 16px;border:0;border-radius:999px;background:var(--surface);color:var(--text);font-size:15px;outline:none;box-shadow:0 1px 4px rgba(0,0,0,.06)}
.mu-search button{border:0;border-radius:999px;padding:0 20px;background:#e60026;color:#fff;font-size:15px;cursor:pointer}
.mu-sec{margin:14px 16px 6px;font-size:16px;font-weight:700;color:var(--text)}
.mu-list{margin:0 12px 110px;background:var(--surface);border-radius:16px;overflow:hidden}
.mu-row{display:flex;align-items:center;gap:12px;padding:10px 14px;cursor:pointer;border-bottom:1px solid var(--border)}
.mu-row:last-child{border-bottom:0}.mu-row:active{background:var(--surface2)}
.mu-row.playing .mu-title{color:#e60026}
.mu-cover{width:48px;height:48px;border-radius:9px;object-fit:cover;background:var(--surface2);flex:none}
.mu-meta{flex:1;min-width:0}.mu-title{font-size:15.5px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mu-sub{font-size:12.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
.mu-badge{font-size:10.5px;color:#e60026;border:1px solid #ffb3c0;border-radius:4px;padding:0 4px;margin-left:6px;vertical-align:1px}
.mu-play{width:34px;height:34px;border-radius:50%;border:1.5px solid var(--border);display:flex;align-items:center;justify-content:center;color:var(--muted);flex:none;font-size:13px}
.mu-row.playing .mu-play{border-color:#e60026;color:#e60026}
.mu-empty{padding:44px 20px;text-align:center;color:var(--muted);font-size:14px;line-height:1.8}
#musicBar{position:fixed;left:12px;right:12px;bottom:calc(84px + env(safe-area-inset-bottom));z-index:70;display:none;align-items:center;gap:11px;padding:9px 13px;border-radius:999px;background:rgba(28,28,32,.92);backdrop-filter:blur(16px) saturate(160%);-webkit-backdrop-filter:blur(16px) saturate(160%);color:#fff;box-shadow:0 12px 32px rgba(0,0,0,.35)}
#musicBar.on{display:flex}
html.desktop #musicBar{left:auto;right:24px;width:420px;bottom:24px}
#muBarCover{width:42px;height:42px;border-radius:50%;object-fit:cover;flex:none;background:#333}
#muBarCover.spin{animation:murot 9s linear infinite}
@keyframes murot{to{transform:rotate(360deg)}}
.mu-bar-meta{flex:1;min-width:0}
.mu-bar-title{font-size:14.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mu-bar-sub{font-size:11.5px;opacity:.65;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mu-prog{height:3px;background:rgba(255,255,255,.22);border-radius:2px;margin-top:6px;cursor:pointer}
.mu-prog i{display:block;height:100%;width:0;background:#fa5151;border-radius:2px}
.mu-btn{background:none;border:0;color:#fff;font-size:19px;cursor:pointer;padding:4px;flex:none;line-height:1}
.mu-btn.main{width:40px;height:40px;border-radius:50%;background:#e60026;font-size:16px;display:flex;align-items:center;justify-content:center}

/* 视频号 */
#videoFeed{position:fixed;inset:0;background:#000;z-index:85;display:none;flex-direction:column}
.vf-head{position:absolute;top:0;left:0;right:0;z-index:6;padding:calc(10px + env(safe-area-inset-top)) 12px 10px;color:#fff;background:linear-gradient(rgba(0,0,0,.6),rgba(0,0,0,.25) 70%,transparent)}
.vf-top{display:flex;align-items:center;gap:8px;flex-wrap:nowrap}
.vf-top b{font-size:17px;flex:1;min-width:0;text-align:center;white-space:nowrap;overflow:hidden}
.vf-top button{background:rgba(255,255,255,.18);color:#fff;box-shadow:none;padding:7px 12px;border-radius:16px;flex:none;white-space:nowrap;font-size:14px;line-height:1.2}
.vf-top .vf-pub{background:#07c160}
.vf-top .vf-ico-btn{padding:7px 10px}
.vf-search{display:flex;gap:8px;align-items:center;margin-top:10px}
.vf-search .vf-sbox{flex:1;min-width:0;display:flex;align-items:center;gap:6px;background:rgba(255,255,255,.92);border-radius:18px;padding:8px 14px}
.vf-search input{flex:1;border:0;outline:none;background:none;font-size:15px;color:#191919;min-width:0}
.vf-search .vf-sclear{background:none;box-shadow:none;color:#888;padding:0 2px;font-size:15px}
.vf-search .vf-sbtn{background:#07c160;color:#fff;box-shadow:none;border-radius:18px;padding:9px 16px;font-size:15px;flex:none;white-space:nowrap}
.vf-search .vf-scancel{background:rgba(255,255,255,.18);color:#fff;box-shadow:none;border-radius:18px;padding:9px 12px;font-size:15px;display:none;flex:none;white-space:nowrap}
.vf-play{font-size:12.5px;color:rgba(255,255,255,.85);margin-top:5px}
#vfList{flex:1;overflow-y:auto;scroll-snap-type:y mandatory;scrollbar-width:none}
#vfList::-webkit-scrollbar{display:none}
.vf-item{position:relative;height:100%;scroll-snap-align:start;scroll-snap-stop:always;display:flex;align-items:center;justify-content:center;background:#000}
.vf-item video{width:100%;height:100%;object-fit:contain;background:#000}
.vf-item iframe{width:100%;height:100%;border:0;background:#000}
.vf-bili-wrap{position:absolute;inset:0;width:100%;height:100%;background:linear-gradient(160deg,#fb7299,#7b4dff 60%,#1a1a2e);z-index:1}
.vf-cover{position:absolute;inset:0;width:100%;height:100%;min-height:100%;z-index:2;cursor:pointer;box-sizing:border-box;background:linear-gradient(160deg,#fb7299,#7b4dff 60%,#1a1a2e);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;color:#fff;text-align:center;padding:24px}
.vf-cover img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.85}
.vf-cover .vf-playbtn{position:relative;z-index:2;width:76px;height:76px;border-radius:50%;background:rgba(251,114,153,.92);display:flex;align-items:center;justify-content:center;font-size:32px;padding-left:6px;box-shadow:0 6px 24px rgba(0,0,0,.45)}
.vf-cover .vf-covertitle{position:relative;z-index:2;font-size:16px;font-weight:600;line-height:1.5;max-width:88%;text-shadow:0 2px 8px rgba(0,0,0,.6)}
.vf-cover .vf-coverhint{position:relative;z-index:2;font-size:13px;color:rgba(255,255,255,.9);text-shadow:0 1px 6px rgba(0,0,0,.6)}
.vf-bili-fallback{position:absolute;left:0;right:0;bottom:120px;z-index:6;text-align:center;display:none}
.vf-bili-fallback a{display:inline-block;background:rgba(0,0,0,.72);color:#fff;padding:11px 22px;border-radius:20px;font-size:14.5px;text-decoration:none;border:1px solid rgba(255,255,255,.4)}
#vfToast{position:absolute;left:50%;bottom:170px;transform:translateX(-50%);z-index:9;background:rgba(0,0,0,.78);color:#fff;padding:11px 20px;border-radius:20px;font-size:14px;display:none;white-space:nowrap}
#vfPublish .vf-bili{background:var(--surface);border-radius:10px;padding:16px;display:flex;flex-direction:column;gap:12px}
#vfPublish .vf-bili input{width:100%;border:1px solid var(--border);border-radius:8px;padding:12px;background:var(--surface2);color:var(--text);font-size:15px;outline:none}
#vfPublish .vf-bili button{background:#fb7299;color:#fff;border-radius:8px;padding:12px;font-size:15px}
.vf-info{position:absolute;left:0;right:76px;bottom:0;pointer-events:none;padding:16px 16px calc(22px + env(safe-area-inset-bottom));color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.65));z-index:3}
.vf-author{display:flex;align-items:center;gap:9px;font-weight:700;font-size:16px;margin-bottom:8px;pointer-events:auto;cursor:pointer;width:fit-content;max-width:100%}
.vf-follow{cursor:pointer}
#vfAuthorPage{position:absolute;inset:0;z-index:10;background:#111;color:#fff;display:none;flex-direction:column;overflow-y:auto}
#vfAuthorPage .va-head{padding:calc(14px + env(safe-area-inset-top)) 16px 18px;background:linear-gradient(160deg,#2b2b3a,#111 75%)}
#vfAuthorPage .va-back{background:rgba(255,255,255,.16);color:#fff;box-shadow:none;padding:7px 14px;border-radius:16px;font-size:14px}
#vfAuthorPage .va-row{display:flex;align-items:center;gap:14px;margin-top:18px}
#vfAuthorPage .va-row .av{width:76px;height:76px;border-radius:50%;font-size:32px;border:2px solid #fff;flex:none}
#vfAuthorPage .va-nick{font-size:21px;font-weight:800;word-break:break-all}
#vfAuthorPage .va-sign{color:rgba(255,255,255,.75);font-size:13.5px;margin-top:6px;line-height:1.5;word-break:break-word}
#vfAuthorPage .va-stats{display:flex;gap:34px;margin-top:18px;text-align:center}
#vfAuthorPage .va-stats b{display:block;font-size:17px}
#vfAuthorPage .va-stats span{font-size:12px;color:rgba(255,255,255,.65)}
#vfAuthorPage .va-follow{margin-top:16px;width:100%;background:#fe2c55;color:#fff;border-radius:10px;padding:12px;font-size:15.5px;font-weight:700}
#vfAuthorPage .va-follow.followed{background:rgba(255,255,255,.16);color:#fff}
#vfAuthorPage .va-works-title{padding:14px 16px 10px;font-weight:700;font-size:15px}
#vfAuthorPage .va-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:2px;padding-bottom:calc(16px + env(safe-area-inset-bottom))}
#vfAuthorPage .va-work{position:relative;aspect-ratio:3/4;background:linear-gradient(160deg,#fb7299,#7b4dff);cursor:pointer;overflow:hidden}
#vfAuthorPage .va-work img{width:100%;height:100%;object-fit:cover;display:block}
#vfAuthorPage .va-work video{width:100%;height:100%;object-fit:cover;display:block}
#vfAuthorPage .va-work .va-play{position:absolute;left:6px;bottom:6px;color:#fff;font-size:12px;font-weight:600;text-shadow:0 1px 4px rgba(0,0,0,.8)}
#vfAuthorPage .va-empty{padding:40px 20px;text-align:center;color:#999;font-size:14.5px}
.vf-author .av{width:38px;height:38px;border-radius:50%;font-size:17px;border:1.5px solid #fff}
.vf-text{font-size:15px;line-height:1.55;word-break:break-word}
.vf-actions{position:absolute;right:8px;bottom:calc(78px + env(safe-area-inset-bottom));display:flex;flex-direction:column;align-items:center;gap:22px;z-index:4;width:56px}
.vf-act{background:none!important;box-shadow:none!important;border:0!important;color:#fff;display:flex;flex-direction:column;align-items:center;gap:2px;font-size:12px;font-weight:600;padding:0;text-shadow:0 1px 4px rgba(0,0,0,.7)}
.vf-act .vf-ico{display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 2px 5px rgba(0,0,0,.65))}
.vf-act .vf-ico svg{width:38px;height:38px;fill:#fff}
.vf-act.liked .vf-ico svg{fill:#fe2c55}
.vf-act.pop .vf-ico{animation:vfPop .45s cubic-bezier(.2,2.2,.4,1)}
@keyframes vfPop{0%{transform:scale(1)}40%{transform:scale(1.45) rotate(-8deg)}100%{transform:scale(1)}}
.vf-follow{position:relative;margin-bottom:4px}
.vf-follow .av{width:48px;height:48px;border-radius:50%;border:2px solid #fff;font-size:20px}
.vf-follow .vf-plus{position:absolute;left:50%;bottom:-9px;transform:translateX(-50%);width:20px;height:20px;border-radius:50%;background:#fe2c55;color:#fff;font-size:16px;line-height:18px;text-align:center;border:0;padding:0;box-shadow:0 2px 6px rgba(0,0,0,.5);cursor:pointer}
.vf-follow.followed .vf-plus{background:#fff;color:#fe2c55;font-size:12px}
.vf-empty{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#ccc;gap:18px;font-size:16px;padding:30px;text-align:center}
.vf-empty button{background:#07c160;color:#fff;padding:12px 30px;border-radius:8px;font-size:16px}
.wx-tabs{display:flex;gap:4px;padding:10px 12px 0;background:var(--surface);overflow-x:auto;scrollbar-width:none}
.wx-tabs::-webkit-scrollbar{display:none}
.wx-tab{background:none;box-shadow:none;color:var(--text);font-size:15px;padding:8px 13px;border-radius:0;border-bottom:2.5px solid transparent;white-space:nowrap}
.wx-tab.active{color:#07c160;font-weight:700;border-bottom-color:#07c160}
.wx-sec-head{display:flex;align-items:center;padding:16px 16px 6px;font-size:13px;color:var(--muted);background:var(--bg)}
.wx-sec-head b{flex:1;color:var(--text);font-size:14.5px}
.wx-sec-head span{color:#576b95;cursor:pointer}
.wx-vrow{display:flex;gap:12px;padding:11px 16px;background:var(--surface);cursor:pointer;align-items:center}
.wx-vrow:active{background:var(--surface2)}
.wx-vthumb{width:104px;height:64px;border-radius:8px;flex:none;object-fit:cover;background:linear-gradient(140deg,#fb7299,#7b4dff);display:flex;align-items:center;justify-content:center;color:#fff;font-size:22px;overflow:hidden}
.wx-vthumb img{width:100%;height:100%;object-fit:cover}
.wx-vmain{flex:1;min-width:0}
.wx-vtitle{font-size:15px;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.wx-vsub{font-size:12.5px;color:var(--muted);margin-top:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wx-hot{display:flex;flex-wrap:wrap;gap:10px;padding:14px 16px}
.wx-hot span{background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:8px 16px;font-size:14px;cursor:pointer}
.wx-webtitle{color:#576b95;font-size:16px;line-height:1.45}
.wx-websnip{font-size:13px;color:var(--muted);line-height:1.55;margin-top:4px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.wx-weburl{font-size:12px;color:#07c160;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#vfComments{position:absolute;left:0;right:0;bottom:0;z-index:8;background:var(--surface);color:var(--text);border-radius:16px 16px 0 0;max-height:62%;display:none;flex-direction:column}
#vfComments .vf-c-head{display:flex;align-items:center;padding:14px 16px 8px;font-weight:700}
#vfComments .vf-c-head span{flex:1;text-align:center}
#vfComments .vf-c-head button{background:none;box-shadow:none;color:var(--muted);font-size:18px;padding:2px 8px}
#vfCList{overflow-y:auto;padding:4px 16px;flex:1;min-height:80px}
.vf-comment{display:flex;gap:10px;padding:9px 0}
.vf-comment .av{width:34px;height:34px;border-radius:50%;font-size:15px;flex:none}
.vf-comment b{font-size:13.5px;color:var(--muted);display:block;margin-bottom:2px}
.vf-comment p{margin:0;font-size:15px;line-height:1.5;word-break:break-word}
.vf-c-input{display:flex;gap:10px;padding:10px 14px calc(12px + env(safe-area-inset-bottom));border-top:1px solid var(--border)}
.vf-c-input input{flex:1;border:1px solid var(--border);border-radius:18px;padding:10px 14px;background:var(--surface2);color:var(--text);font-size:15px;outline:none;min-width:0}
.vf-c-input button{background:#07c160;color:#fff;border-radius:18px;padding:10px 18px}
#vfPublish{position:absolute;inset:0;z-index:9;background:var(--bg);color:var(--text);display:none;flex-direction:column}
#vfPublish .vf-p-head{display:flex;align-items:center;gap:12px;padding:calc(12px + env(safe-area-inset-top)) 16px 12px;background:var(--surface);border-bottom:1px solid var(--border)}
#vfPublish .vf-p-head b{flex:1;text-align:center;font-size:17px}
#vfPublish .vf-p-head button{background:none;box-shadow:none;color:var(--text);font-size:16px;padding:6px}
#vfPublish .vf-p-head .vf-send{background:#07c160;color:#fff;border-radius:6px;padding:8px 18px}
#vfPublish .vf-p-body{padding:18px 16px;display:flex;flex-direction:column;gap:16px}
#vfPublish textarea{width:100%;min-height:90px;border:0;background:var(--surface);border-radius:10px;padding:14px;font-size:16px;color:var(--text);outline:none;resize:none;font-family:inherit}
#vfPublish .vf-pick{background:var(--surface);border-radius:10px;padding:26px;text-align:center;color:var(--muted);cursor:pointer;font-size:15px;line-height:1.8}
#vfPublish video{width:100%;max-height:42dvh;border-radius:10px;background:#000}
@media (min-width:900px){html.desktop .vf-item video{max-width:520px}html.desktop #vfComments{left:auto;width:460px}}
/* 注册页微信式细化 */
#authBox .card{padding-top:44px}
#authNickRow{order:3}#authRegionRow{order:4}
#authBox .login-method{order:5}
#authUserRow{order:6}#authPassRow{order:7}#authCodeRow{order:8}
#authBox .auth-agree{order:9;font-size:12.5px;align-items:center;margin-top:18px}
#authBox .auth-agree input{width:17px;height:17px;accent-color:#07c160;flex:none}
#authSubmit{order:10}
#authBox .auth-note{order:11}
#authBox .auth-divider{order:12}
#authBox .auth-google{order:13}#authBox .auth-github{order:14}
#authBox .auth-tabs{order:15}
#authBox .auth-policy{order:16}
#authRegionRow .wx-val{margin-left:auto;color:var(--text);font-size:16px}

/* 顶栏微信式：居中标题 + 右侧搜索/加号 */
header{padding:0}
.hrow{display:grid;grid-template-columns:104px 1fr 104px;align-items:center;height:52px;padding:0 6px}
#backBtn{grid-column:1;justify-self:start;font-size:16px;padding:8px 6px}
.brand{grid-column:2;text-align:center;min-width:0}
.brand b{font-size:17px;font-weight:600;letter-spacing:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block}
.hright{grid-column:3;display:flex;align-items:center;justify-content:flex-end;gap:2px}
.hicon{display:flex;align-items:center;justify-content:center;width:40px;height:40px;padding:0;background:transparent;border:0;box-shadow:none;color:var(--text);cursor:pointer}
.hicon:active{background:transparent;filter:none;opacity:.6}
.hicon svg{width:23px;height:23px}
#plusMenu{display:none;position:absolute;top:54px;right:8px;z-index:60;background:#4c4c4c;border-radius:8px;min-width:168px;padding:4px 0;box-shadow:0 8px 28px rgba(0,0,0,.35)}
#plusMenu::before{content:'';position:absolute;top:-6px;right:22px;border:6px solid transparent;border-top:0;border-bottom-color:#4c4c4c}
#plusMenu .pm-row{display:flex;align-items:center;gap:12px;padding:13px 18px;color:#fff;font-size:15px;cursor:pointer;border-bottom:1px solid rgba(255,255,255,.14)}
#plusMenu .pm-row:last-child{border-bottom:0}
#plusMenu .pm-row:active{background:rgba(255,255,255,.12)}
#plusMenu .pm-ico{font-size:17px;width:22px;text-align:center}
/* ===== 电脑端（min-width:900px 且非APP）：左栏导航+中间列表+右侧内容 ===== */
#railAvatar{display:none}
#desktopEmpty{display:none}
#qrLoginPanel{display:none}
@media (min-width:900px){
html.desktop body{padding-left:68px}
html.desktop header{margin:0}
html.desktop #tabbar{position:fixed;left:0;top:0;bottom:0;width:68px;z-index:30;flex-direction:column;
align-items:center;justify-content:flex-start;gap:6px;padding:18px 0;background:#2e2e2e;border-top:0;border-right:1px solid #1f1f1f}
html.desktop #railAvatar{display:block;margin-bottom:22px;cursor:pointer}
html.desktop #railAvatar .av{width:42px;height:42px;border-radius:6px;font-size:20px}
html.desktop .tab{flex:none;width:52px;padding:9px 0 7px;color:#b8b8b8;font-size:10.5px;border-radius:8px}
html.desktop .tab .ti svg{width:26px;height:26px}
html.desktop .tab:hover{background:rgba(255,255,255,.08)}
html.desktop .tab.active{color:#07c160;background:rgba(7,193,96,.14)}
html.desktop .tab .badge{top:2px;right:6px}
html.desktop main{position:relative}
html.desktop .page{position:absolute;inset:0;padding:8px 0 20px}
html.desktop .page.active{display:block}
html.desktop #view-messages.active,html.desktop #view-contacts.active{right:auto;width:340px;
border-right:1px solid var(--border);background:var(--surface)}
html.desktop #view-chat{left:340px;padding:0}
html.desktop #view-chat.active{display:flex;flex-direction:column}
html.desktop #desktopEmpty{position:absolute;left:340px;right:0;top:0;bottom:0;display:none;
align-items:center;justify-content:center;color:var(--muted);font-size:15px;background:var(--bg)}
html.desktop body[data-view="messages"] #desktopEmpty,html.desktop body[data-view="contacts"] #desktopEmpty{display:flex}
html.desktop body.chat-open #desktopEmpty{display:none!important}
html.desktop #msgs{padding-left:36px;padding-right:36px}
html.desktop footer .emo,html.desktop footer .bar{max-width:none;margin:0}
html.desktop .bub{max-width:56%}
html.desktop .bub img,html.desktop .bub video{max-width:340px}
html.desktop #view-discover.active,html.desktop #view-me.active,html.desktop #view-moments.active,
html.desktop #view-groups.active,html.desktop #view-sub.active{padding-left:0;padding-right:0}
html.desktop .wx-group,html.desktop .me-top,html.desktop .groupcard,html.desktop .moment,
html.desktop .mecard,html.desktop .menu{max-width:760px}
html.desktop #authBox{align-items:center;justify-content:center;gap:0;padding:24px;background:url("data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%27%20width%3D%271600%27%20height%3D%27900%27%20viewBox%3D%270%200%201600%20900%27%3E%3Cdefs%3E%3ClinearGradient%20id%3D%27g%27%20x1%3D%270%27%20y1%3D%270%27%20x2%3D%270%27%20y2%3D%271%27%3E%3Cstop%20offset%3D%270%27%20stop-color%3D%27%237ec8a9%27%2F%3E%3Cstop%20offset%3D%27.55%27%20stop-color%3D%27%23cfe8d8%27%2F%3E%3Cstop%20offset%3D%271%27%20stop-color%3D%27%23f4f1e4%27%2F%3E%3C%2FlinearGradient%3E%3C%2Fdefs%3E%3Crect%20width%3D%271600%27%20height%3D%27900%27%20fill%3D%27url%28%23g%29%27%2F%3E%3Ccircle%20cx%3D%271280%27%20cy%3D%27180%27%20r%3D%2790%27%20fill%3D%27%23fff3c4%27%20opacity%3D%27.9%27%2F%3E%3Cpath%20d%3D%27M0%20620%20L260%20380%20L470%20560%20L720%20320%20L980%20580%20L1220%20400%20L1600%20640%20L1600%20900%20L0%20900Z%27%20fill%3D%27%233f7d5c%27%20opacity%3D%27.55%27%2F%3E%3Cpath%20d%3D%27M0%20720%20L320%20520%20L620%20700%20L920%20480%20L1240%20700%20L1600%20560%20L1600%20900%20L0%20900Z%27%20fill%3D%27%23245c40%27%20opacity%3D%27.75%27%2F%3E%3Cpath%20d%3D%27M0%20820%20Q400%20740%20800%20810%20T1600%20800%20L1600%20900%20L0%20900Z%27%20fill%3D%27%23173f2c%27%2F%3E%3Cg%20fill%3D%27%23ffffff%27%20opacity%3D%27.85%27%3E%3Cellipse%20cx%3D%27300%27%20cy%3D%27180%27%20rx%3D%27130%27%20ry%3D%2734%27%2F%3E%3Cellipse%20cx%3D%27390%27%20cy%3D%27160%27%20rx%3D%2790%27%20ry%3D%2728%27%2F%3E%3Cellipse%20cx%3D%271050%27%20cy%3D%27120%27%20rx%3D%27110%27%20ry%3D%2728%27%2F%3E%3C%2Fg%3E%3Cg%20stroke%3D%27%23245c40%27%20stroke-width%3D%275%27%20fill%3D%27none%27%20stroke-linecap%3D%27round%27%3E%3Cpath%20d%3D%27M520%20220%20q18-16%2036%200%20q18-16%2036%200%27%2F%3E%3Cpath%20d%3D%27M640%20270%20q14-12%2028%200%20q14-12%2028%200%27%2F%3E%3C%2Fg%3E%3C%2Fsvg%3E") center/cover no-repeat}
html.desktop #authBox .card{background:rgba(255,255,255,.94);backdrop-filter:blur(8px);max-width:400px;margin:0;padding:44px 40px 36px;border-radius:12px 0 0 12px;
box-shadow:0 18px 50px rgba(0,0,0,.14);border:1px solid #e5e5e5;border-right:0;min-height:560px}
html.desktop #qrLoginPanel{display:flex;flex-direction:column;align-items:center;justify-content:center;
width:320px;min-height:560px;background:rgba(247,247,247,.94);backdrop-filter:blur(8px);border:1px solid #e5e5e5;border-radius:0 12px 12px 0;
padding:40px 30px;text-align:center;color:#191919}
#qrLoginPanel h3{font-size:19px;margin:0 0 8px;font-weight:600}
#qrLoginPanel .qr-sub{color:#888;font-size:13.5px;line-height:1.7;margin:0 0 22px}
#qrLoginImg{width:220px;height:220px;background:#fff;padding:10px;border:1px solid #e5e5e5;border-radius:8px}
#qrLoginMsg{color:#888;font-size:13px;margin-top:18px;line-height:1.7;min-height:22px}
#qrLoginPanel button{margin-top:8px;background:#fff;color:#07c160;border:1px solid #07c160;
border-radius:6px;padding:8px 22px;font-size:14px;box-shadow:none}
}
@media (min-width:900px) and (prefers-color-scheme:dark){
html.desktop #qrLoginPanel{background:#1e1e1e;border-color:#333;color:#eee}
html.desktop #authBox .card{border-color:#333}
#qrLoginImg{border-color:#333}}

/* ===== 深色模式 html[data-theme] 全站生效（手动/跟随系统，视频号保持黑底） ===== */
html[data-theme="dark"]{--bg:#111111;--surface:#1c1c1c;--surface2:#232323;--text:#e8e8e8;--muted:#8a8a8a;--border:#2e2e2e;--bubble:#2c2c2c;--bubble-me:#95ec69;--input:#2c2c2c;--announce-bg:#2c270f;--announce-text:#f0d47a;--glass:#1c1c1c;--glass-strong:#1c1c1c;--glass-edge:#2e2e2e;--shadow:none;--shadow-lg:0 8px 30px rgba(0,0,0,.6)}
html[data-theme="light"]{--bg:#ededed;--surface:#ffffff;--surface2:#f7f7f7;--text:#191919;--muted:#888888;--border:#e5e5e5;--bubble:#ffffff;--bubble-me:#95ec69;--input:#ffffff;--announce-bg:#fef6e0;--announce-text:#9a7b1e;--glass:#ffffff;--glass-strong:#ffffff;--glass-edge:#e5e5e5;--shadow:none;--shadow-lg:0 8px 30px rgba(0,0,0,.18)}
html[data-theme="dark"] body{background:var(--bg);color:var(--text)}
html[data-theme="light"] body{background:var(--bg);color:var(--text)}
html[data-theme="dark"] .tab{color:#e8e8e8}
html[data-theme="light"] .tab{color:#191919}
html[data-theme="dark"] .sysrow{background:#3a3a3a;color:#ccc}
html[data-theme="light"] .sysrow{background:#d5d5d5;color:#fff}
html[data-theme="dark"] .conv,html[data-theme="dark"] .menurow{border-bottom-color:#262626}
html[data-theme="light"] .conv,html[data-theme="light"] .menurow{border-bottom-color:#f0f0f0}
html[data-theme="dark"] .wx-row+.wx-row::before{background:#262626}
html[data-theme="light"] .wx-row+.wx-row::before{background:#f0f0f0}
html[data-theme="dark"] .roomitem.cur,html[data-theme="dark"] .avpick span.sel{background:#123324}
html[data-theme="light"] .roomitem.cur,html[data-theme="light"] .avpick span.sel{background:#e6f7ee}
html[data-theme="dark"] #authBox{background:#111}
html[data-theme="dark"] #authBox .card{background:#111;color:#eee}
html[data-theme="dark"] #authBox h2,html[data-theme="dark"] #authBox .auth-row>span,html[data-theme="dark"] #authBox .auth-code-row>span{color:#eee}
html[data-theme="dark"] #authBox input[type=text],html[data-theme="dark"] #authBox input[type=password]{color:#eee;background:transparent}
html[data-theme="dark"] #authBox .auth-row,html[data-theme="dark"] #authBox .auth-code-row{border-color:#333}
html[data-theme="light"] #authBox{background:#fff}
html[data-theme="light"] #authBox .card{background:#fff;color:#191919}
html[data-theme="light"] #authBox h2,html[data-theme="light"] #authBox .auth-row>span,html[data-theme="light"] #authBox .auth-code-row>span{color:#191919}
html[data-theme="light"] #authBox input[type=text],html[data-theme="light"] #authBox input[type=password]{color:#191919;background:transparent}
html[data-theme="light"] #authBox .auth-row,html[data-theme="light"] #authBox .auth-code-row{border-color:#e5e5e5}
html[data-theme="dark"] #admin{background:#111}
html[data-theme="dark"] .adm-top,html[data-theme="dark"] .adm-nav,html[data-theme="dark"] .adm-card,html[data-theme="dark"] .adm-box{background:#1e1e1e;border-color:#333;color:#eee}
html[data-theme="light"] #admin{background:#f5f5f5}
html[data-theme="light"] .adm-top,html[data-theme="light"] .adm-nav,html[data-theme="light"] .adm-card,html[data-theme="light"] .adm-box{background:#fff;border-color:#e5e5e5;color:#191919}
@media (min-width:900px){
html[data-theme="dark"].desktop #qrLoginPanel{background:rgba(30,30,30,.94);border-color:#333;color:#eee}
html[data-theme="dark"].desktop #authBox .card{background:rgba(17,17,17,.94);border-color:#333}
html[data-theme="light"].desktop #qrLoginPanel{background:rgba(247,247,247,.94);border-color:#e5e5e5;color:#191919}
html[data-theme="light"].desktop #authBox .card{background:rgba(255,255,255,.94);border-color:#e5e5e5}}
#videoFeed{background:#000!important;color:#fff}

/* ===== 微信式自定义弹窗 ===== */
#wxDialog{position:fixed;inset:0;z-index:200;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.45);padding:28px}
#wxDialog .wx-dlg-card{background:var(--surface);color:var(--text);border-radius:14px;width:100%;max-width:320px;overflow:hidden;box-shadow:0 12px 40px rgba(0,0,0,.3);animation:wxDlgIn .18s ease}
@keyframes wxDlgIn{from{transform:scale(.92);opacity:0}to{transform:scale(1);opacity:1}}
#wxDialog .wx-dlg-body{padding:24px 22px 18px;text-align:center}
#wxDialog .wx-dlg-title{font-size:17px;font-weight:600;line-height:1.5;word-break:break-word;white-space:pre-line}
#wxDialog .wx-dlg-input{width:100%;margin-top:14px;border:1px solid var(--border);border-radius:8px;padding:11px 12px;font-size:15px;background:var(--input);color:var(--text);outline:none;box-sizing:border-box}
#wxDialog .wx-dlg-input:focus{border-color:#07c160}
#wxDialog .wx-dlg-btns{display:flex;border-top:1px solid var(--border)}
#wxDialog .wx-dlg-btns button{flex:1;background:none;border:0;border-radius:0;padding:15px 0;font-size:16px;color:var(--text);cursor:pointer}
#wxDialog .wx-dlg-btns button+button{border-left:1px solid var(--border)}
#wxDialog .wx-dlg-btns .wx-dlg-ok{color:#07c160;font-weight:600}
#wxDialog .wx-dlg-btns .wx-dlg-danger{color:#fa5151;font-weight:600}
#wxDialog .wx-dlg-btns button:active{background:var(--surface2)}

/* ===== 底部标签栏（微信式：56px+安全区，图标26px，文字12px） ===== */
html:not(.desktop) #tabbar{height:calc(56px + env(safe-area-inset-bottom));min-height:56px;
padding:0 0 env(safe-area-inset-bottom);margin:0;background:#f7f7f7;
border-top:1px solid #dcdcdc;box-shadow:none;align-items:stretch}
html[data-theme="dark"]:not(.desktop) #tabbar{background:#191919;border-top-color:#2e2e2e}
html:not(.desktop) .tab{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;
gap:3px;padding:6px 0 5px;font-size:12px;line-height:1.2;font-weight:400;color:#7a7a7a;
background:none;border:0;border-radius:0;box-shadow:none}
html[data-theme="dark"]:not(.desktop) .tab{color:#8a8a8a}
html:not(.desktop) .tab .ti{font-size:26px;line-height:1;filter:none;opacity:1;transform:none}
html:not(.desktop) .tab .ti svg{width:26px;height:26px;display:block}
html:not(.desktop) .tab.active{color:#07c160;background:none}
html:not(.desktop) .tab.active .ti{filter:none;opacity:1;transform:none}
html:not(.desktop) .tab .badge{top:4px;right:calc(50% - 26px)}

/* ===== 液态玻璃（定制V式，重点底部悬浮胶囊；设置可关） ===== */
html.liquid{--liq-bg:rgba(255,255,255,.55);--liq-strong:rgba(255,255,255,.72);--liq-edge:rgba(255,255,255,.75);
--liq-line:rgba(0,0,0,.06);--liq-shadow:0 12px 34px rgba(20,60,45,.18),inset 0 1px 0 rgba(255,255,255,.9),inset 0 -1px 0 rgba(255,255,255,.35);
--liq-pill:linear-gradient(160deg,rgba(255,255,255,.95),rgba(220,245,232,.75));--liq-blur:blur(18px) saturate(180%)}
html.liquid[data-theme="dark"]{--liq-bg:rgba(38,38,40,.55);--liq-strong:rgba(44,44,46,.72);--liq-edge:rgba(255,255,255,.22);
--liq-line:rgba(255,255,255,.08);--liq-shadow:0 12px 34px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.28),inset 0 -1px 0 rgba(255,255,255,.06);
--liq-pill:linear-gradient(160deg,rgba(255,255,255,.26),rgba(7,193,96,.28))}
html.liquid body{background:radial-gradient(560px 320px at 115% -5%,rgba(7,193,96,.20),transparent 60%),radial-gradient(520px 340px at -20% 108%,rgba(16,174,255,.16),transparent 60%),var(--bg)}
html.liquid header{background:var(--liq-bg)!important;backdrop-filter:var(--liq-blur)!important;-webkit-backdrop-filter:var(--liq-blur)!important;border-bottom:1px solid var(--liq-line);box-shadow:inset 0 1px 0 var(--liq-edge)}
/* 底部悬浮液态胶囊 */
html.liquid:not(.desktop) #tabbar{position:relative;margin:0 14px calc(10px + env(safe-area-inset-bottom));height:64px;min-height:64px;
padding:5px;border-radius:32px;background:var(--liq-bg);border:1px solid var(--liq-edge);
backdrop-filter:var(--liq-blur)!important;-webkit-backdrop-filter:var(--liq-blur)!important;box-shadow:var(--liq-shadow)}
html.liquid:not(.desktop) #tabPill{position:absolute;top:5px;bottom:5px;left:0;width:60px;border-radius:27px;background:var(--liq-pill);
border:1px solid var(--liq-edge);box-shadow:0 6px 18px rgba(7,160,90,.22),inset 0 1px 0 rgba(255,255,255,.95),inset 0 -8px 14px rgba(7,193,96,.14);
transition:transform .45s cubic-bezier(.3,1.35,.35,1),width .45s cubic-bezier(.3,1.35,.35,1);pointer-events:none;z-index:0}
html.liquid:not(.desktop) .tab{position:relative;z-index:1;border-radius:27px;transition:color .25s}
html.liquid:not(.desktop) .tab .ti{transition:transform .35s cubic-bezier(.3,1.5,.4,1)}
html.liquid:not(.desktop) .tab.active{color:#07a050;background:none}
html.liquid[data-theme="dark"]:not(.desktop) .tab.active{color:#2ee58a}
html.liquid:not(.desktop) .tab.active .ti{transform:scale(1.1) translateY(-1px)}
html.liquid:not(.desktop) .tab:active .ti{transform:scale(.9)}
/* 弹窗/菜单/卡片 */
html.liquid .modal,html.liquid #wxDialog{background:rgba(10,25,20,.35);backdrop-filter:blur(6px)!important;-webkit-backdrop-filter:blur(6px)!important}
html.liquid .card,html.liquid #wxDialog .wx-dlg-card{background:var(--liq-strong);backdrop-filter:var(--liq-blur)!important;-webkit-backdrop-filter:var(--liq-blur)!important;
border:1px solid var(--liq-edge);border-radius:26px;box-shadow:var(--liq-shadow)}
html.liquid #plusMenu{background:var(--liq-strong);backdrop-filter:var(--liq-blur)!important;-webkit-backdrop-filter:var(--liq-blur)!important;
border:1px solid var(--liq-edge);border-radius:20px;box-shadow:var(--liq-shadow);overflow:visible}
html.liquid #plusMenu::before{border-bottom-color:var(--liq-strong)}
html.liquid #plusMenu .pm-row{color:var(--text);border-bottom-color:var(--liq-line)}
html.liquid .wx-group,html.liquid .menu,html.liquid .mecard,html.liquid .groupcard{margin-left:12px;margin-right:12px;border-radius:20px;
background:var(--liq-bg);border:1px solid var(--liq-line);box-shadow:inset 0 1px 0 var(--liq-edge);overflow:hidden}
html.liquid .wx-row+.wx-row::before{left:16px;right:16px}
/* 聊天输入栏 */
html.liquid footer{margin:0 10px calc(8px + env(safe-area-inset-bottom));border-radius:26px;background:var(--liq-bg);
backdrop-filter:var(--liq-blur)!important;-webkit-backdrop-filter:var(--liq-blur)!important;border:1px solid var(--liq-edge);box-shadow:var(--liq-shadow)}
html.liquid .bar input[type=text]{background:var(--liq-strong);border-color:var(--liq-line)}
html.liquid .iconbtn{background:var(--liq-strong);border-color:var(--liq-line);box-shadow:inset 0 1px 0 var(--liq-edge)}
html.liquid button{box-shadow:0 6px 18px rgba(7,160,90,.28),inset 0 1px 0 rgba(255,255,255,.45)}
html.liquid .wx-toggle{box-shadow:inset 0 1px 3px rgba(0,0,0,.15)}
/* 视频号液态按钮 */
html.liquid .vf-top button,html.liquid .vf-search .vf-scancel{background:rgba(255,255,255,.20);border:1px solid rgba(255,255,255,.45);
backdrop-filter:blur(14px) saturate(180%)!important;-webkit-backdrop-filter:blur(14px) saturate(180%)!important;border-radius:999px;box-shadow:inset 0 1px 0 rgba(255,255,255,.6)}
html.liquid .vf-search .vf-sbox{background:rgba(255,255,255,.55);border:1px solid rgba(255,255,255,.65);
backdrop-filter:blur(16px) saturate(180%)!important;-webkit-backdrop-filter:blur(16px) saturate(180%)!important;border-radius:999px;box-shadow:inset 0 1px 0 rgba(255,255,255,.8)}
html.liquid .vf-act{background:none!important;border:0!important;box-shadow:none!important}
@media (prefers-reduced-motion:reduce){html.liquid #tabPill{transition:none}}
/* ===== 其他登录方式：微信式圆形图标排 ===== */
#authBox .auth-other{order:12;width:100%;text-align:center}
#authBox .auth-other-entry{display:inline-flex;align-items:center;gap:5px;width:auto;min-height:0;margin:26px auto 0;padding:6px 10px;background:none;border:0;border-radius:0;box-shadow:none;backdrop-filter:none;-webkit-backdrop-filter:none;color:#576b95;font-size:13.5px;font-family:inherit;cursor:pointer}
#authBox .auth-other-entry:active{opacity:.55;transform:none;background:none}
#authBox .auth-other-chev{width:7px;height:7px;border-right:1.6px solid currentColor;border-bottom:1.6px solid currentColor;transform:rotate(45deg) translateY(-1px);transition:transform .22s}
#authBox .auth-other.open .auth-other-chev{transform:rotate(225deg) translateY(-1px)}
#authBox .auth-other-panel{display:none}
#authBox .auth-other.open .auth-other-panel{display:block;animation:authOtherIn .24s ease}
@keyframes authOtherIn{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){#authBox .auth-other.open .auth-other-panel{animation:none}#authBox .auth-other-chev{transition:none}}
#authBox .auth-other .auth-divider{order:0;margin:22px 0 20px}
html[data-theme="dark"] #authBox .auth-other-entry{color:#8a8a8a}
html.liquid #authBox .auth-other-entry{box-shadow:none!important;background:none!important}
#authBox .auth-other-row{display:flex;justify-content:center;align-items:flex-start;gap:44px}
#authBox .auth-other-btn{width:auto;min-height:0;margin:0;display:flex;flex-direction:column;align-items:center;gap:8px;background:none;border:0;padding:0;cursor:pointer;box-shadow:none;backdrop-filter:none;-webkit-backdrop-filter:none;font-family:inherit}
#authBox .auth-other-btn:active{transform:scale(.94);background:none}
#authBox .auth-other-ico{width:52px;height:52px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#fff;border:1px solid #e5e5e5;box-shadow:0 2px 10px rgba(0,0,0,.06);transition:transform .18s,box-shadow .18s}
#authBox .auth-other-btn:hover .auth-other-ico{transform:translateY(-1px);box-shadow:0 5px 16px rgba(0,0,0,.10)}
#authBox .auth-other-ico svg{display:block}
#authBox .auth-github .auth-other-ico{background:#24292f;border-color:#24292f}
#authBox .auth-other-name{font-size:12px;color:#888;line-height:1}
html[data-theme="dark"] #authBox .auth-other-ico{background:#2c2c2e;border-color:#3a3a3c;box-shadow:none}
html[data-theme="dark"] #authBox .auth-github .auth-other-ico{background:#f0f0f0;border-color:#f0f0f0}
html[data-theme="dark"] #authBox .auth-github .auth-other-ico svg path{fill:#24292f}
html[data-theme="dark"] #authBox .auth-other-name{color:#8a8a8a}
html[data-theme="dark"] #authBox .auth-divider::before,html[data-theme="dark"] #authBox .auth-divider::after{background:#333}
@media (prefers-color-scheme:dark){#authBox .auth-divider::before,#authBox .auth-divider::after{background:#333}}
html.liquid #authBox .auth-other-btn{box-shadow:none!important;background:none!important}
html.liquid #authBox .auth-other-ico{background:var(--liq-strong);border:1px solid var(--liq-edge);backdrop-filter:var(--liq-blur);-webkit-backdrop-filter:var(--liq-blur);box-shadow:var(--liq-shadow)}
html.liquid #authBox .auth-github .auth-other-ico{background:linear-gradient(160deg,#3a4149,#24292f);border-color:rgba(255,255,255,.35)}
html.liquid[data-theme="dark"] #authBox .auth-github .auth-other-ico{background:linear-gradient(160deg,#ffffff,#e8e8e8);border-color:rgba(255,255,255,.6)}


/* ===== 聊天页微信式：输入栏/表情/加号面板/气泡/信息页 ===== */
#dotsBtn{display:none;flex:none;width:40px;height:40px;padding:0;font-size:20px;letter-spacing:2px;background:none;border:0;color:var(--text);box-shadow:none}
#view-chat footer{padding:6px 8px calc(6px + env(safe-area-inset-bottom))}
#view-chat .bar{display:flex;align-items:center;gap:4px}
#view-chat .bar .iconbtn{width:38px;height:38px;flex:none;background:none;border:0;box-shadow:none;color:var(--text);display:flex;align-items:center;justify-content:center;padding:0;border-radius:50%}
#view-chat .bar .iconbtn svg{width:27px;height:27px;display:block}
#view-chat .bar .iconbtn:active{background:var(--border)}
#view-chat .bar .iconbtn.rec{background:#fa5151;color:#fff}
#view-chat .bar input[type=text]{flex:1;min-width:0;height:40px;border:0;border-radius:6px;padding:9px 12px;font-size:16px;background:var(--input);color:var(--text);outline:none}
html[data-theme="dark"] #view-chat .bar input[type=text]{background:#2c2c2c}
#sendBtn{display:none;flex:none;height:38px;padding:0 16px;background:#07c160;color:#fff;border:0;border-radius:6px;font-size:15px;box-shadow:none}
#emojiPanel,#plusPanel{display:none;border-top:1px solid var(--border);background:var(--surface2);padding:12px 10px calc(10px + env(safe-area-inset-bottom));max-height:300px;overflow-y:auto}
#emojiPanel.open,#plusPanel.open{display:block}
.emo-grid{display:grid;grid-template-columns:repeat(8,1fr);gap:2px}
.emo-grid span{font-size:25px;text-align:center;padding:7px 0;cursor:pointer;border-radius:8px;line-height:1.2}
.emo-grid span:active{background:var(--border)}
.emo-big{display:flex;gap:8px;margin-top:10px;padding-top:10px;border-top:1px solid var(--border);overflow-x:auto}
.emo-big span{font-size:44px;cursor:pointer;flex:none;line-height:1.2}
.plus-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:16px 8px;padding:4px 6px}
.plus-item{display:flex;flex-direction:column;align-items:center;gap:7px;cursor:pointer;font-size:12px;color:var(--muted);background:none;border:0;box-shadow:none;padding:0;font-family:inherit}
.plus-ico{width:56px;height:56px;border-radius:16px;background:var(--surface);border:1px solid var(--border);display:flex;align-items:center;justify-content:center;font-size:26px;color:var(--text)}
.plus-item:active .plus-ico{background:var(--border)}
/* 气泡微信式 */
#msgs{padding:12px 12px 14px}
#msgs .row{margin:16px 0;gap:10px}
#msgs .av{width:40px;height:40px;border-radius:6px;flex:none}
#msgs .bub{max-width:min(68vw,520px);border-radius:6px;padding:10px 12px;font-size:16px;line-height:1.45;position:relative}
#msgs .me .bub{background:#95ec69;color:#191919}
html[data-theme="dark"] #msgs .me .bub{background:#3eb575;color:#0d1f14}
#msgs .meta{font-size:12px;color:#b2b2b2;margin:0 2px 4px}
#msgs .msgmain{min-width:0;display:flex;flex-direction:column;align-items:flex-start}
#msgs .me .msgmain{align-items:flex-end}
#msgs .timetag{text-align:center;color:#b2b2b2;font-size:12px;margin:18px 0 4px}
/* 底部菜单（通话/选人） */
.sheet{position:fixed;inset:0;background:rgba(0,0,0,.45);display:none;align-items:flex-end;z-index:60}
.sheet.open{display:flex}
.sheet-card{width:100%;max-width:560px;margin:0 auto;background:var(--surface2);border-radius:16px 16px 0 0;padding:8px 12px calc(12px + env(safe-area-inset-bottom));animation:sheetUp .22s ease;max-height:78dvh;overflow-y:auto}
@keyframes sheetUp{from{transform:translateY(40px);opacity:.6}to{transform:none;opacity:1}}
.sheet-row{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;padding:16px;background:var(--surface);color:var(--text);border:0;border-radius:12px;font-size:16px;margin-top:8px;box-shadow:none;font-family:inherit;cursor:pointer}
.sheet-row:active{background:var(--border)}
.sheet-title{text-align:center;color:var(--muted);font-size:13px;padding:10px 0 2px}
.sheet-member{justify-content:flex-start;text-align:left}
.sheet-member .av{width:42px;height:42px;border-radius:6px}
.sheet-member .sm-name{flex:1;font-size:16px}
.sheet-member .sm-on{font-size:12px;color:#07c160}
/* 聊天/群聊信息页 */
#chatInfo{position:fixed;inset:0;background:var(--bg);z-index:55;display:none;flex-direction:column}
#chatInfo.open{display:flex}
.ci-head{display:flex;align-items:center;height:52px;padding:0 8px;background:var(--surface2);border-bottom:1px solid var(--border);flex:none}
.ci-head button{background:none;border:0;color:var(--text);font-size:16px;box-shadow:none;padding:8px}
.ci-head b{flex:1;text-align:center;font-size:17px;font-weight:600;margin-right:52px}
.ci-body{flex:1;overflow-y:auto;padding-bottom:30px}
.ci-profile{background:var(--surface);padding:22px 16px;text-align:center;margin-bottom:8px}
.ci-profile .av{width:68px;height:68px;border-radius:8px;font-size:30px;margin:0 auto 10px}
.ci-nick{font-size:19px;font-weight:600}
.ci-sub{color:var(--muted);font-size:13px;margin-top:4px}
.ci-actions{display:flex;gap:12px;justify-content:center;margin-top:16px}
.ci-actions button{flex:1;max-width:150px;padding:11px 0;border-radius:8px;font-size:15px}
.ci-actions .ghost{background:var(--surface2);color:var(--text);border:1px solid var(--border)}
.ci-members{background:var(--surface);padding:16px;margin-bottom:8px}
.ci-mgrid{display:grid;grid-template-columns:repeat(5,1fr);gap:16px 8px}
.ci-member{display:flex;flex-direction:column;align-items:center;gap:6px;font-size:12px;color:var(--muted);min-width:0}
.ci-member .av{width:50px;height:50px;border-radius:6px}
.ci-member span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ci-group{background:var(--surface);margin-bottom:8px}
.ci-row{display:flex;align-items:center;width:100%;padding:16px;background:none;border:0;border-bottom:1px solid var(--border);color:var(--text);font-size:16px;text-align:left;box-shadow:none;font-family:inherit;cursor:pointer}
.ci-row:last-child{border-bottom:0}
.ci-row:active{background:var(--surface2)}
.ci-row .ci-val{flex:1;text-align:right;color:var(--muted);font-size:14px;margin:0 8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ci-row .ci-arrow{color:#c7c7cc}
.ci-danger{justify-content:center;color:#fa5151;font-weight:500}
html.liquid #view-chat footer{margin:0 10px calc(8px + env(safe-area-inset-bottom))}
html.liquid #emojiPanel,html.liquid #plusPanel{background:transparent;border-top:1px solid var(--liq-line)}
html.liquid .plus-ico{background:var(--liq-strong);border-color:var(--liq-line)}
html.liquid .sheet-card{background:var(--liq-strong)}

</style><script>if(!/FeiliaoApp/.test(navigator.userAgent))document.documentElement.classList.add('desktop');</script></head><body>

<header><div class="hrow">
<button class="ghost" id="backBtn" onclick="navBack()">‹ 返回</button>
<div class="brand"><b id="headerTitle">飞聊</b></div>
<div class="hright">
<button class="hicon" id="searchBtn" onclick="openSearch()" title="搜索" aria-label="搜索"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20.5 20.5L16.7 16.7"/></svg></button>
<button class="hicon" id="plusBtn" onclick="togglePlusMenu(event)" title="更多" aria-label="更多"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg></button>
<button id="dotsBtn" onclick="openChatInfo()" title="聊天信息" aria-label="聊天信息">···</button>
</div>
</div>
<div id="plusMenu">
<div class="pm-row" onclick="plusAction('group')"><span class="pm-ico">💬</span>发起群聊</div>
<div class="pm-row" onclick="plusAction('friend')"><span class="pm-ico">👤</span>添加朋友</div>
<div class="pm-row" onclick="plusAction('scan')"><span class="pm-ico">📷</span>扫一扫</div>
<div class="pm-row" onclick="plusAction('pay')"><span class="pm-ico">💳</span>收付款</div>
<div class="pm-row" onclick="plusAction('ft')"><span class="pm-ico">📁</span>文件传输助手</div>
</div></header>
<main>
<section class="page active" id="view-messages">
<h2 class="pagetitle">消息</h2>
<div class="wx-search" onclick="openSearch()"><span>⌕</span><input placeholder="搜索" readonly></div>
<div id="announce" style="border-radius:16px;margin-bottom:12px"></div>
<div id="convList"><div class="conv" onclick="if(username)openChat('ft_'+username)"><div class="av" style="background:#07c160">📁</div><div class="convmain"><div class="convtop"><span class="convname">文件传输助手</span></div><div class="convlast">可发送文件到电脑和手机</div></div></div><div class="conv" onclick="openChat('hall')"><div class="av" style="background:#07c160">👥</div><div class="convmain"><div class="convtop"><span class="convname">大厅</span></div><div class="convlast">还没有消息，点进来打个招呼吧</div></div></div></div>
</section>
<section class="page" id="view-groups">
<h2 class="pagetitle">群聊</h2>
<div class="groupcard"><b>创建新群</b>
<input type="text" id="newRoom" placeholder="新群名，如：家人群" maxlength="20">
<button style="width:100%" onclick="createRoom()">创建群聊</button>
<p class="hint" style="margin:9px 2px 0">建好后把网址发给朋友，进来在「群聊」里点这个群就能一起聊。</p></div>
<div id="groupList"></div>
</section>
<section class="page" id="view-contacts">
<div class="wx-search" onclick="openSearch()"><span>⌕</span><input placeholder="搜索" readonly></div>
<div class="wx-group">
<div class="wx-row" onclick="placeholderPage('新的朋友','👤','暂时没有新的好友申请<br>把网址发给朋友，注册后就会出现在通讯录里')"><span class="wx-ico" style="background:#fa9d3b"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg></span><span class="wx-label">新的朋友</span><span class="wx-arrow">›</span></div>
<div class="wx-row" onclick="openPage('groups','群聊','contacts')"><span class="wx-ico" style="background:#07c160"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="9" cy="9" r="3.2"/><path d="M2.5 20c1-3.4 3.4-5 6.5-5s5.5 1.6 6.5 5M16 6.5a3.2 3.2 0 010 5.8M18.5 15.4c1.6.7 2.7 2.2 3.2 4.6"/></svg></span><span class="wx-label">群聊</span><span class="wx-arrow">›</span></div>
<div class="wx-row" onclick="placeholderPage('标签','🏷️','还没有标签<br>标签功能即将上线')"><span class="wx-ico" style="background:#10aeff"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M3 3h8l10 10-8 8L3 11z"/><circle cx="8" cy="8" r="1.6"/></svg></span><span class="wx-label">标签</span><span class="wx-arrow">›</span></div>
<div class="wx-row" onclick="placeholderPage('公众号','📰','还没有关注的公众号')"><span class="wx-ico" style="background:#576b95"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M10 10v10"/></svg></span><span class="wx-label">公众号</span><span class="wx-arrow">›</span></div>
</div>
<div id="contactList"><div class="empty">加载中…</div></div>
</section>
<section class="page" id="view-moments">
<h2 class="pagetitle">朋友圈</h2>
<div class="groupcard"><b>发动态</b>
<input type="text" id="momentText" placeholder="这一刻的想法…" maxlength="500">
<div style="display:flex;gap:8px;align-items:center;margin:2px 0 10px"><button class="ghost" style="border:1px solid var(--border);color:var(--text)" onclick="takePhoto('moment')">📷 拍照</button><span id="momentPhotoHint" class="hint"></span></div>
<input type="file" id="momentImg" accept="image/*" style="margin:2px 0 10px;color:var(--muted);font-size:13px;max-width:100%">
<button style="width:100%" onclick="postMoment()">发表</button></div>
<div id="momentList"><div class="empty">加载中…</div></div>
</section>
<section class="page" id="view-discover">
<div class="wx-group" style="margin-top:8px">
<div class="wx-row" onclick="openPage('moments','朋友圈','discover')"><span class="wx-ico" style="background:#fa9d3b"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/></svg></span><span class="wx-label">朋友圈</span><span class="wx-arrow">›</span></div>
</div>
<div class="wx-group">
<div class="wx-row" onclick="openVideoFeed()"><span class="wx-ico" style="background:#fa5151"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/></svg></span><span class="wx-label">视频号</span><span class="wx-arrow">›</span></div>
<div class="wx-row" onclick="openMusic()"><span class="wx-ico" style="background:#e60026"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M9 18V6l10-2v11"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="15" r="2.5"/></svg></span><span class="wx-label">音乐</span><span class="wx-arrow">›</span></div>
<div class="wx-row" onclick="openScan()"><span class="wx-ico" style="background:#10aeff"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M4 12h16"/></svg></span><span class="wx-label">扫一扫</span><span class="wx-arrow">›</span></div>
<div class="wx-row" onclick="placeholderPage('摇一摇','📱','摇一摇即将上线<br>敬请期待')"><span class="wx-ico" style="background:#07c160"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><rect x="8" y="3" width="8" height="18" rx="2"/><path d="M3 8l2 2M3 16l2-2M21 8l-2 2M21 16l-2-2"/></svg></span><span class="wx-label">摇一摇</span><span class="wx-arrow">›</span></div>
</div>
<div class="wx-group">
<div class="wx-row" onclick="placeholderPage('看一看','👀','看一看即将上线<br>敬请期待')"><span class="wx-ico" style="background:#fa9d3b"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg></span><span class="wx-label">看一看</span><span class="wx-arrow">›</span></div>
<div class="wx-row" onclick="openSearch()"><span class="wx-ico" style="background:#fa5151"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg></span><span class="wx-label">搜一搜</span><span class="wx-arrow">›</span></div>
</div>
<div class="wx-group">
<div class="wx-row" onclick="openMini()"><span class="wx-ico" style="background:#9b7ede"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a13 13 0 010 17M3.5 12h17"/></svg></span><span class="wx-label">小程序</span><span class="wx-arrow">›</span></div>
</div>
</section>
<section class="page" id="view-sub"><div id="subBody"></div></section>
<section class="page" id="view-me">
<div class="me-top" onclick="openProfile()"><div class="mehead"><div id="meAvatar"></div>
<div style="flex:1;min-width:0"><div class="menick" id="meNick">—</div>
<div class="me-id"><span id="meSub">飞聊号：—</span><span class="me-qr" onclick="event.stopPropagation();openMyQr()"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><rect x="4" y="4" width="6" height="6"/><rect x="14" y="4" width="6" height="6"/><rect x="4" y="14" width="6" height="6"/><path d="M14 14h3v3h-3zM20 14v.01M14 20v.01M20 20v.01"/></svg></span><span>›</span></div>
<span class="me-status" id="meStatus" onclick="event.stopPropagation();setStatus()">＋ 状态</span>
</div></div></div>
<div class="mecard" id="meAnnounce"></div>
<div class="wx-group">
<div class="wx-row" onclick="placeholderPage('服务','🛡️','服务即将上线<br>敬请期待')"><span class="wx-ico" style="background:#07c160"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg></span><span class="wx-label">服务</span><span class="wx-arrow">›</span></div>
</div>
<div class="wx-group">
<div class="wx-row" onclick="openFavorites()"><span class="wx-ico" style="background:#fa9d3b"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z"/></svg></span><span class="wx-label">收藏</span><span class="wx-arrow">›</span></div>
<div class="wx-row" onclick="openPage('moments','朋友圈','me')"><span class="wx-ico" style="background:#10aeff"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/></svg></span><span class="wx-label">朋友圈</span><span class="wx-arrow">›</span></div>
<div class="wx-row" onclick="placeholderPage('卡包','💳','卡包是空的')"><span class="wx-ico" style="background:#576b95"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/></svg></span><span class="wx-label">卡包</span><span class="wx-arrow">›</span></div>
<div class="wx-row" onclick="placeholderPage('表情','😀','聊天时点输入框旁边的表情就能发表情')"><span class="wx-ico" style="background:#fa9d3b"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c1 1.4 2.2 2 3.5 2s2.5-.6 3.5-2"/><circle cx="9" cy="9.5" r=".6" fill="#fff"/><circle cx="15" cy="9.5" r=".6" fill="#fff"/></svg></span><span class="wx-label">表情</span><span class="wx-arrow">›</span></div>
</div>
<div class="wx-group">
<div class="wx-row" onclick="checkUpdate()"><span class="wx-ico" style="background:#576b95"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M20 12a8 8 0 10-2.3 5.6M20 12V6m0 6h-6"/></svg></span><span class="wx-label">检查更新</span><span class="wx-arrow">›</span></div>
<div class="wx-row" onclick="logout()"><span class="wx-ico" style="background:#fa5151"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/></svg></span><span class="wx-label">退出登录</span><span class="wx-arrow">›</span></div>
<div class="wx-row" onclick="openSettings()"><span class="wx-ico" style="background:#07c160"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/></svg></span><span class="wx-label">设置</span><span class="wx-arrow">›</span></div>
</div>
</section>
<section class="page" id="view-chat">
<div id="searchBar"><input type="text" id="searchInp" placeholder="搜索当前会话消息" oninput="renderMsgs()"><button class="ghost" style="color:var(--text);border:1px solid var(--border)" onclick="toggleSearch(false)">取消</button></div>
<div id="msgs"></div>
<div id="quoteBar"><span id="quoteText"></span><button class="iconbtn" onclick="clearQuote()">✕</button></div>
<footer><div class="bar">
<button class="iconbtn" id="voiceBtn" title="语音消息" aria-label="语音消息" onclick="toggleRecord()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M9.5 10.5a2.5 2.5 0 005 0M12 15.5V18"/></svg></button>
<input type="text" id="inp" placeholder="说点什么" maxlength="500" oninput="syncSendBtn()" onfocus="closeChatPanels()">
<button class="iconbtn" id="emojiBtn" title="表情" aria-label="表情" onclick="toggleEmojiPanel()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c1 1.4 2.2 2 3.5 2s2.5-.6 3.5-2"/><circle cx="9" cy="9.5" r=".7" fill="currentColor"/><circle cx="15" cy="9.5" r=".7" fill="currentColor"/></svg></button>
<button class="iconbtn" id="plusChatBtn" title="更多功能" aria-label="更多功能" onclick="togglePlusPanel()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg></button>
<button id="sendBtn" onclick="send()">发送</button>
<input type="file" id="imgFile" accept="image/*" hidden>
<input type="file" id="vidFile" accept="video/*" hidden>
<input type="file" id="anyFile" hidden>
</div>
<div class="hint" id="recHint"></div>
<div id="emojiPanel"><div class="emo-grid" id="emoGrid"></div><div class="emo-big" id="emoBig"></div></div>
<div id="plusPanel"><div class="plus-grid">
<button class="plus-item" onclick="plusPanelAction('album')"><span class="plus-ico">🖼️</span>相册</button>
<button class="plus-item" onclick="plusPanelAction('camera')"><span class="plus-ico">📷</span>拍摄</button>
<button class="plus-item" onclick="plusPanelAction('video')"><span class="plus-ico">🎬</span>视频</button>
<button class="plus-item" onclick="plusPanelAction('voicecall')"><span class="plus-ico">📞</span>语音通话</button>
<button class="plus-item" onclick="plusPanelAction('videocall')"><span class="plus-ico">🎥</span>视频通话</button>
<button class="plus-item" onclick="plusPanelAction('file')"><span class="plus-ico">📁</span>文件</button>
<button class="plus-item" onclick="plusPanelAction('location')"><span class="plus-ico">📍</span>位置</button>
<button class="plus-item" onclick="plusPanelAction('redpacket')"><span class="plus-ico">🧧</span>红包</button>
<button class="plus-item" onclick="plusPanelAction('card')"><span class="plus-ico">📇</span>名片</button>
<button class="plus-item" onclick="plusPanelAction('mention')"><span class="plus-ico">@</span>提及</button>
<button class="plus-item" onclick="plusPanelAction('search')"><span class="plus-ico">🔍</span>查找记录</button>
</div></div></footer>
</section>
<div id="desktopEmpty">选择一个会话开始聊天</div>
</main>
<nav id="tabbar"><div id="railAvatar" onclick="switchTab('me')"></div><button class="tab active" id="tab-messages" onclick="switchTab('messages')"><span class="ti"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 01-8 8H4l2-3a8 8 0 1115-5z"/><circle cx="8.5" cy="12" r=".7" fill="currentColor"/><circle cx="12.5" cy="12" r=".7" fill="currentColor"/><circle cx="16.5" cy="12" r=".7" fill="currentColor"/></svg></span>飞聊<span class="badge" id="tabBadge" style="display:none"></span></button><button class="tab" id="tab-contacts" onclick="switchTab('contacts')"><span class="ti"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg></span>通讯录</button><button class="tab" id="tab-discover" onclick="switchTab('discover')"><span class="ti"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/></svg></span>发现</button><button class="tab" id="tab-me" onclick="switchTab('me')"><span class="ti"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.6"/><path d="M5 20.5c1.3-3.6 3.9-5.4 7-5.4s5.7 1.8 7 5.4"/></svg></span>我</button></nav>

<div id="musicBar"><img id="muBarCover" alt=""><div class="mu-bar-meta"><div class="mu-bar-title" id="muBarTitle">—</div><div class="mu-bar-sub" id="muBarSub">—</div><div class="mu-prog" onclick="muSeek(event)"><i id="muProgFill"></i></div></div><button class="mu-btn" onclick="muStep(-1)" title="上一首">⏮</button><button class="mu-btn main" id="muToggleBtn" onclick="muToggle()">▶</button><button class="mu-btn" onclick="muStep(1)" title="下一首">⏭</button><button class="mu-btn" onclick="muClose()" title="关闭" style="font-size:15px;opacity:.7">✕</button></div>
<div id="scanBox"><video id="scanVideo" playsinline muted autoplay onclick="scanTapFocus(event)"></video>
<div class="scan-frame"></div><div id="scanFocusRing"></div><div id="scanRes"></div>
<div class="scan-top"><button onclick="closeScan()">‹ 返回</button><span>扫一扫</span></div>
<div class="scan-bottom"><div id="scanMsg">将二维码放入框内，即可自动扫描</div>
<div class="row2"><button onclick="document.getElementById('scanFile').click()">相册</button>
<button onclick="scanManual()">手动输入</button></div>
<input type="file" id="scanFile" accept="image/*" hidden onchange="scanFromFile(this)">
<input type="file" id="scanCamFile" accept="image/*" capture="environment" hidden onchange="scanFromFile(this)">
<input type="file" id="camFile" accept="image/*" capture="environment" hidden onchange="camFileChosen(this)"></div></div>
<div id="videoFeed">
<div class="vf-head"><div class="vf-top"><button onclick="closeVideoFeed()">‹ 返回</button><b>视频号</b><button id="vfSearchToggle" onclick="toggleVfSearch()" title="搜索">🔍</button><button id="vfRefreshBtn" onclick="refreshVf()">🔄 刷新</button><button class="vf-pub" onclick="openVfPublish()">＋ 发布</button></div>
<div class="vf-search" id="vfSearchRow" style="display:none"><div class="vf-sbox"><span>🔍</span><input id="vfSearchInp" placeholder="搜索视频" maxlength="50" enterkeyhint="search" onkeydown="if(event.key==='Enter')searchVf()"><button class="vf-sclear" id="vfSearchClear" style="display:none" onclick="clearVfSearch()">✕</button></div><button class="vf-sbtn" onclick="searchVf()">搜索</button><button class="vf-scancel" id="vfSearchCancel" style="display:block" onclick="toggleVfSearch(false)">取消</button></div></div>
<div id="vfList"></div><div id="vfToast"></div>
<div id="vfAuthorPage"><div class="va-head"><button class="va-back" onclick="closeVfAuthor()">‹ 返回</button><div id="vfAuthorBody"></div></div><div class="va-works-title" id="vfAuthorWorksTitle">作品</div><div id="vfAuthorWorks"></div></div>
<div id="vfComments"><div class="vf-c-head"><span id="vfCTitle">评论</span><button onclick="closeVfComments()">✕</button></div>
<div id="vfCList"></div>
<div class="vf-c-input"><input id="vfCInput" placeholder="说点什么…" maxlength="200" onkeydown="if(event.key==='Enter')sendVfComment()"><button onclick="sendVfComment()">发送</button></div></div>
<div id="vfPublish"><div class="vf-p-head"><button onclick="closeVfPublish()">取消</button><b>发表视频</b><button class="vf-send" id="vfSendBtn" onclick="submitVfPublish()">发表</button></div>
<div class="vf-p-body"><textarea id="vfText" placeholder="添加描述… #话题" maxlength="200"></textarea>
<div class="vf-pick" id="vfPick" onclick="document.getElementById('vfFile').click()">🎬<br>选择视频<br><span style="font-size:13px">不超过 8MB</span></div>
<video id="vfPreview" controls playsinline style="display:none"></video>
<input type="file" id="vfFile" accept="video/*" hidden onchange="vfFileChosen(this)"><div class="vf-bili"><b>或发B站视频</b><input id="vfBvid" placeholder="粘贴B站视频链接或BV号，如 BV1Sx411T7QQ"><button onclick="submitVfBili()">发表B站视频</button></div></div></div>
</div>


<div class="sheet" id="callSheet" onclick="if(event.target===this)closeSheet('callSheet')"><div class="sheet-card" id="callSheetBody"></div></div>
<div id="chatInfo"><div class="ci-head"><button onclick="closeChatInfo()">‹ 返回</button><b id="ciTitle">聊天信息</b></div><div class="ci-body" id="ciBody"></div></div>
<div id="wxDialog"><div class="wx-dlg-card"><div class="wx-dlg-body"><div class="wx-dlg-title" id="wxDlgTitle"></div><input class="wx-dlg-input" id="wxDlgInput" style="display:none"></div><div class="wx-dlg-btns"><button id="wxDlgCancel">取消</button><button id="wxDlgOk" class="wx-dlg-ok">确定</button></div></div></div>
<div class="modal" id="authBox" style="display:flex;z-index:40"><div class="card nickcard">
<div class="biglogo"><img src="/icon-192.png" alt="飞聊"></div><h2 id="authTitle">登录飞聊</h2><p class="hint" id="authHint">登录后开始聊天</p>
<div class="auth-tabs">
<button id="authTabLogin" onclick="authMode('login')">登录</button>
<button id="authTabRegister" class="ghost" onclick="authMode('register')">注册</button></div>
<div class="login-method" id="loginMethod">
<button id="loginByPassword" onclick="loginMode('password')">密码登录</button>
<button id="loginByCode" class="ghost" onclick="loginMode('code')">验证码登录</button></div>
<div class="auth-row" id="authUserRow"><span>账号</span><input type="text" id="authUser" placeholder="邮箱 / 手机号 / 用户名" maxlength="60" autocomplete="username"></div>
<div class="auth-row" id="authNickRow" style="display:none"><span>昵称</span><input type="text" id="authNick" placeholder="取个昵称" maxlength="20"></div>
<div class="auth-row" id="authRegionRow" style="display:none"><span>国家/地区</span><span class="wx-val">中国大陆 +86</span></div>
<div class="auth-row" id="authPassRow"><span>密码</span><input type="password" id="authPass" placeholder="请填写密码" autocomplete="current-password"></div>
<div class="auth-code-row" id="authCodeRow" style="display:none">
<span>验证码</span><input type="text" id="authCode" placeholder="邮箱验证码（6位数字）" maxlength="6" inputmode="numeric" autocomplete="one-time-code">
<button class="auth-code-btn" id="authCodeBtn" onclick="sendEmailCode()">获取验证码</button></div>
<button id="authSubmit" onclick="submitAuth()">登录</button>
<div class="auth-other" id="authOther"><button type="button" class="auth-other-entry" id="authOtherEntry" onclick="toggleAuthOther()" aria-expanded="false" aria-controls="authOtherPanel">其他登录方式<span class="auth-other-chev" aria-hidden="true"></span></button><div class="auth-other-panel" id="authOtherPanel"><div class="auth-divider">其他登录方式</div><div class="auth-other-row">
<button class="auth-other-btn auth-google" id="googleBtn" onclick="googleLogin()" title="使用 Google 账号登录" aria-label="使用 Google 账号登录"><span class="auth-other-ico"><svg width="26" height="26" viewBox="0 0 48 48" aria-hidden="true" ><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.3-2.3 4.3-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg></span><span class="auth-other-name">Google</span></button>
<button class="auth-other-btn auth-github" id="githubBtn" onclick="oauthLogin('github')" title="使用 GitHub 账号登录" aria-label="使用 GitHub 账号登录"><span class="auth-other-ico"><svg width="28" height="28" viewBox="0 0 16 16" aria-hidden="true" ><path fill="#fff" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg></span><span class="auth-other-name">GitHub</span></button></div></div></div>
<p class="auth-note" id="authNote">密码登录：邮箱/手机号/用户名+密码。也可以切换验证码登录（仅邮箱）。没账号？点上面「注册」。</p>
<label class="auth-agree" id="authAgree"><input type="checkbox" id="agreeCheck"><span>注册即表示同意<a href="/terms" target="_blank">《服务条款》</a>和<a href="/privacy" target="_blank">《隐私政策》</a></span></label>
<p class="auth-policy"><a href="/privacy" target="_blank">隐私政策</a> · <a href="/terms" target="_blank">服务条款</a> · <a href="#" onclick="openAdmin();return false">管理员入口</a></p>
</div><div id="qrLoginPanel"><h3>扫码登录</h3>
<p class="qr-sub">使用飞聊APP扫一扫登录<br>打开APP → 发现 → 扫一扫</p>
<img id="qrLoginImg" alt="登录二维码">
<div id="qrLoginMsg">二维码生成中…</div>
<button onclick="startQrLogin(true)">刷新二维码</button></div></div>

<div class="modal" id="sliderBox"><div class="card"><h3>安全验证</h3>
<p class="hint">拖动下方滑块，把拼图块对齐图片中的缺口</p>
<div class="slider-stage" id="sliderStage"><img class="bg" id="sliderBg" alt="验证图片"><img id="sliderPiece" alt="拼图块"></div>
<div class="slider-track" id="sliderTrack"><div class="slider-fill" id="sliderFill"></div>
<div class="slider-text" id="sliderText">向右滑动完成验证</div>
<div id="sliderHandle">›</div></div>
<p id="sliderMsg"></p>
<button class="ghost slider-cancel" onclick="closeSlider()">取消</button></div></div>

<div class="modal" id="profileBox"><div class="card"><h3>个人资料</h3>
<label class="hint">昵称</label><input type="text" id="profNick" maxlength="20">
<label class="hint">头像：选一个 emoji，或上传图片</label>
<div class="avpick" id="avPick"></div>
<div style="margin:6px 0"><button class="ghost" style="border:1px solid var(--border);color:var(--text)" onclick="takePhoto('avatar')">📷 拍照</button></div>
<input type="file" id="avFile" accept="image/*">
<div id="avPreview" style="margin:8px 0"></div>
<button style="width:100%" onclick="saveProfile()">保存</button>
<button class="ghost" style="width:100%;margin-top:8px" onclick="closeModal('profileBox')">关闭</button></div></div>

<div class="modal" id="callBox"><div class="card" id="callCard"><div class="biglogo" id="callIcon">📞</div><h3 id="callTitle">语音通话</h3>
<div id="callVideos"><video id="remoteVideo" autoplay playsinline></video><video id="localVideo" autoplay playsinline muted></video></div>
<div id="callState">—</div>
<div id="callBtns"></div>
<p class="hint">通话需要双方同时打开飞聊页面，对方昵称要填对。</p></div></div>

<div class="modal" id="adminPwBox"><div class="card"><h3>🛠️ 管理员登录</h3>
<input type="password" id="adminPwInp" placeholder="管理员密码" autocomplete="current-password" onkeydown="if(event.key==='Enter')submitAdminPw()">
<div id="adminPwErr"></div>
<button style="width:100%" onclick="submitAdminPw()">进入后台</button>
<button class="ghost" style="width:100%;margin-top:8px" onclick="closeModal('adminPwBox')">取消</button></div></div>

<div id="maintBox"><div class="biglogo">✈️</div><h2>维护中</h2>
<p class="hint">站点正在维护，暂时不能聊天，请稍后再来。</p>
<button class="adm-btn" onclick="openAdmin()">管理员入口</button></div>
<div id="admin"><div class="adm-top"><button class="adm-btn ghost" onclick="closeAdmin()">← 返回</button>
<b>🛠️ 管理后台</b><button class="adm-btn ghost" onclick="renderAdmin()">刷新</button>
<button class="adm-btn ghost" onclick="adminLogout()">退出后台</button></div>
<div class="adm-wrap"><nav class="adm-nav" id="admNav"></nav>
<div class="adm-main" id="adminBody"></div></div></div>
<audio id="remoteAudio" autoplay></audio>
<div class="modal" id="msgMenuBox"><div class="card"><h3>消息操作</h3><div class="menulist" id="msgMenuList"></div>
<button class="ghost" style="width:100%" onclick="closeModal('msgMenuBox')">取消</button></div></div>
<div class="modal" id="favBox"><div class="card"><h3>我的收藏</h3><div id="favList"></div>
<button class="ghost" style="width:100%;margin-top:8px" onclick="closeModal('favBox')">关闭</button></div></div>
<div class="modal" id="bgBox"><div class="card"><h3>聊天背景</h3>
<div class="bgpick" id="bgPick"></div>
<label class="hint">或上传图片</label><br><input type="file" id="bgFile" accept="image/*">
<button class="ghost" style="width:100%;margin-top:10px" onclick="setBg('')">恢复默认</button>
<button class="ghost" style="width:100%;margin-top:8px" onclick="closeModal('bgBox')">关闭</button></div></div>
<script>
let nick='',avatar='',username='',myEmail='',myPhone='',hasPassword=true,token=localStorage.getItem('feiliaoToken')||'';
let room=localStorage.getItem('room')||'hall';
let rooms=[{id:'hall',name:'大厅'}];
let view='messages',conversations=[],contacts=[],onlineList=[],lastMsgSig='',announcement='';
let currentMsgs=[],quoteMsg=null,menuMsg=null;
let pinned={};try{pinned=JSON.parse(localStorage.getItem('pinned')||'{}')}catch(e){}
let muted={};try{muted=JSON.parse(localStorage.getItem('muted')||'{}')}catch(e){}
let favorites=[];try{favorites=JSON.parse(localStorage.getItem('favorites')||'[]')}catch(e){}
let readTs={};try{readTs=JSON.parse(localStorage.getItem('readTs')||'{}')}catch(e){}

// ===== 电脑端区分 + 二维码登录 =====
const IS_APP=/FeiliaoApp/.test(navigator.userAgent);
function isDesktop(){return !IS_APP&&window.matchMedia('(min-width:900px)').matches}
let pendingQrLogin=(new URLSearchParams(location.search).get('qrlogin')||'').trim();
let qrLoginId='',qrLoginTimer=null,qrConfirming=false;
async function startQrLogin(force){
const panel=document.getElementById('qrLoginPanel');
if(!panel||!isDesktop()||token||authTab!=='login'){stopQrLogin();return}
if(qrLoginTimer&&!force)return;
stopQrLogin();
const msg=document.getElementById('qrLoginMsg');msg.textContent='二维码生成中…';
try{const r=await fetch('/api/qr-login/create',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
const d=await r.json();if(!d.id)throw 0;
qrLoginId=d.id;
const link='https://lh8.cc.cd/?qrlogin='+qrLoginId;
document.getElementById('qrLoginImg').src='https://api.qrserver.com/v1/create-qr-code/?size=220x220&data='+encodeURIComponent(link);
msg.textContent='二维码5分钟内有效，过期自动刷新';
qrLoginTimer=setInterval(pollQrLogin,2000)}catch(e){msg.textContent='二维码生成中…';setTimeout(()=>startQrLogin(true),3000)}}
async function pollQrLogin(){if(!qrLoginId)return;
try{const r=await fetch('/api/qr-login/status?id='+encodeURIComponent(qrLoginId));
const d=await r.json();
if(d.status==='confirmed'&&d.token){stopQrLogin();
token=d.token;localStorage.setItem('feiliaoToken',token);initAuth()}
else if(d.status==='expired'){stopQrLogin();startQrLogin(true)}}catch(e){}}
function stopQrLogin(){if(qrLoginTimer){clearInterval(qrLoginTimer);qrLoginTimer=null}qrLoginId=''}
async function maybeConfirmQrLogin(){
if(!pendingQrLogin||!token||qrConfirming)return;
const id=pendingQrLogin;pendingQrLogin='';qrConfirming=true;
history.replaceState(null,'','/');
if(await wxConfirm('确认在电脑端登录飞聊？\\n\\n确认后电脑端将以你的账号登录。')){
try{const r=await fetch('/api/qr-login/confirm',{method:'POST',
headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
body:JSON.stringify({id})});
const d=await r.json().catch(()=>({}));
alert(r.ok?'已确认，电脑端正在登录':'确认失败：'+(d.error||'请重新扫码'))}
catch(e){alert('网络连接失败，请重新扫码')}}
qrConfirming=false}
window.addEventListener('resize',()=>{if(isDesktop())startQrLogin();else stopQrLogin()});
applyBg();loadAuthConfig();setTimeout(()=>{initAuth();startQrLogin()},0);
window.addEventListener('hashchange',()=>{if(/token=[A-Za-z0-9._-]+/.test(location.hash))initAuth()});
const COLORS=['#07c160','#fa9d3b','#10aeff','#f26d6d','#9b7ede','#e0a100'];
const color=n=>COLORS[[...n].reduce((a,c)=>a+c.charCodeAt(0),0)%COLORS.length];
const esc=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// 微信式自定义弹窗：alert 全站替换，confirm/prompt 用 Promise 版
let wxDlgResolve=null,wxDlgQueue=[];
function wxShowDlg(){const box=document.getElementById('wxDialog');
if(!box||wxDlgResolve||!wxDlgQueue.length)return;
const job=wxDlgQueue.shift();wxDlgResolve=job.resolve;
document.getElementById('wxDlgTitle').textContent=job.text;
const inp=document.getElementById('wxDlgInput');
inp.style.display=job.kind==='prompt'?'block':'none';
if(job.kind==='prompt')inp.value=job.def||'';
const cancel=document.getElementById('wxDlgCancel');
cancel.style.display=job.kind==='alert'?'none':'block';
const ok=document.getElementById('wxDlgOk');
ok.textContent=job.okText||'确定';
ok.className=/删除|清空|退出|锁定|踢|覆盖|删群|删动态|删评论/.test(job.text)?'wx-dlg-danger':'wx-dlg-ok';
box.style.display='flex';
if(job.kind==='prompt')setTimeout(()=>{inp.focus();inp.select()},60)}
function wxCloseDlg(val){const box=document.getElementById('wxDialog');
if(box)box.style.display='none';
const r=wxDlgResolve;wxDlgResolve=null;if(r)r(val);wxShowDlg()}
function wxAlert(text){return new Promise(res=>{wxDlgQueue.push({kind:'alert',text:String(text),resolve:res});wxShowDlg()})}
function wxConfirm(text,okText){return new Promise(res=>{wxDlgQueue.push({kind:'confirm',text:String(text),okText,resolve:res});wxShowDlg()})}
function wxPrompt(text,def){return new Promise(res=>{wxDlgQueue.push({kind:'prompt',text:String(text),def:def||'',resolve:res});wxShowDlg()})}
document.getElementById('wxDlgOk').onclick=()=>{
const inp=document.getElementById('wxDlgInput');
wxCloseDlg(inp.style.display!=='none'?inp.value:true)};
document.getElementById('wxDlgCancel').onclick=()=>{
const inp=document.getElementById('wxDlgInput');
wxCloseDlg(inp.style.display!=='none'?null:false)};
document.getElementById('wxDlgInput').addEventListener('keydown',e=>{
if(e.key==='Enter')document.getElementById('wxDlgOk').click()});
window.alert=function(t){wxAlert(t)};

function closeModal(id){document.getElementById(id).style.display='none'}
function openModal(id){document.getElementById(id).style.display='flex'}
let authTab='login';
let loginMethod='password';
let siteCfg={};
let captchaEnabled=true;
let sliderChallenge='',sliderPendingEmail='',sliderPendingCb=null,sliderDrag=null,sliderBusy=false;
function setSliderPos(r){const track=document.getElementById('sliderTrack'),handle=document.getElementById('sliderHandle');
const stage=document.getElementById('sliderStage'),piece=document.getElementById('sliderPiece');
const maxT=Math.max(0,track.clientWidth-handle.clientWidth);
handle.style.left=(r*maxT)+'px';
document.getElementById('sliderFill').style.width=(r*maxT+handle.clientWidth/2)+'px';
piece.style.left=(r*Math.max(0,stage.clientWidth-piece.clientWidth))+'px'}
async function loadSlider(){sliderChallenge='';sliderBusy=false;
const track=document.getElementById('sliderTrack');
track.classList.remove('ok');document.getElementById('sliderText').textContent='向右滑动完成验证';
document.getElementById('sliderHandle').textContent='›';
document.getElementById('sliderMsg').textContent='';
try{const r=await fetch('/api/captcha/slider');const d=await r.json();
if(d.enabled===false){captchaEnabled=false;closeModal('sliderBox');
const email=sliderPendingEmail,cb=sliderPendingCb;sliderPendingEmail='';sliderPendingCb=null;if(email)doSendEmailCode(email,'',cb);return}
if(!d.challengeId)throw 0;
sliderChallenge=d.challengeId;
document.getElementById('sliderBg').src=d.image;
const piece=document.getElementById('sliderPiece');
piece.src=d.piece;piece.style.width=(d.pieceWidth*100)+'%';
piece.style.top=(d.pieceTop*100)+'%';
requestAnimationFrame(()=>setSliderPos(0))}
catch(e){document.getElementById('sliderMsg').textContent='验证图片加载失败，请关闭后重试'}}
function openSlider(email,cb){sliderPendingEmail=email;sliderPendingCb=cb||null;openModal('sliderBox');
requestAnimationFrame(loadSlider)}
function closeSlider(){sliderPendingEmail='';sliderPendingCb=null;sliderChallenge='';closeModal('sliderBox')}
async function verifySliderDrag(ratio,trackPts){if(sliderBusy)return;sliderBusy=true;
try{const r=await fetch('/api/captcha/slider/verify',{method:'POST',
headers:{'Content-Type':'application/json'},
body:JSON.stringify({challengeId:sliderChallenge,x:ratio,track:trackPts})});
const d=await r.json().catch(()=>({}));
if(r.ok&&d.token){document.getElementById('sliderTrack').classList.add('ok');
document.getElementById('sliderText').textContent='验证通过';
document.getElementById('sliderHandle').textContent='✓';
const email=sliderPendingEmail,token=d.token,cb=sliderPendingCb;sliderPendingEmail='';sliderPendingCb=null;
setTimeout(()=>{closeModal('sliderBox');doSendEmailCode(email,token,cb)},380);return}
document.getElementById('sliderMsg').textContent=d.error||'验证失败，请重新拖动';
const stage=document.getElementById('sliderStage');
stage.classList.remove('slider-shake');void stage.offsetWidth;stage.classList.add('slider-shake');
setTimeout(loadSlider,750)}
catch(e){document.getElementById('sliderMsg').textContent='网络连接失败，请重新拖动';
setTimeout(loadSlider,750)}}
(function(){const handle=document.getElementById('sliderHandle'),track=document.getElementById('sliderTrack');
handle.addEventListener('pointerdown',e=>{if(!sliderChallenge||sliderBusy)return;
e.preventDefault();try{handle.setPointerCapture(e.pointerId)}catch(err){}
sliderDrag={startX:e.clientX,startT:performance.now(),ratio:0,lastPush:0,
pts:[{x:0,t:0,y:e.clientY}]}});
handle.addEventListener('pointermove',e=>{if(!sliderDrag)return;
const maxT=Math.max(1,track.clientWidth-handle.clientWidth);
const r=Math.min(1,Math.max(0,(e.clientX-sliderDrag.startX)/maxT));
sliderDrag.ratio=r;setSliderPos(r);
const now=performance.now();
if(now-sliderDrag.lastPush>=16){sliderDrag.lastPush=now;
sliderDrag.pts.push({x:r,t:Math.round(now-sliderDrag.startT),y:e.clientY})}});
function endDrag(e){if(!sliderDrag)return;
const drag=sliderDrag;sliderDrag=null;
drag.pts.push({x:drag.ratio,t:Math.round(performance.now()-drag.startT),y:e.clientY});
if(drag.ratio<0.04){setSliderPos(0);return}
verifySliderDrag(drag.ratio,drag.pts)}
handle.addEventListener('pointerup',endDrag);
handle.addEventListener('pointercancel',endDrag)})();
function loginMode(m){loginMethod=m;syncAuthCodeRow();
const qp=document.getElementById('qrLoginPanel');
if(qp)qp.style.display=(m==='register')?'none':'';
if(m==='login')startQrLogin();else stopQrLogin()}
function syncAuthCodeRow(){const codeOff=siteCfg.emailCode===false;
const passOff=siteCfg.passwordLogin===false;
const phoneOff=siteCfg.phoneLogin===false;
if(passOff&&!codeOff)loginMethod='code';
if(codeOff)loginMethod='password';
const codeLogin=authTab==='login'&&loginMethod==='code'&&!codeOff;
const noLocalLogin=authTab==='login'&&passOff&&codeOff;
const show=(authTab==='register'&&!codeOff&&document.getElementById('authUser').value.includes('@'))||codeLogin;
document.getElementById('authCodeRow').style.display=show?'flex':'none';
if(!show)document.getElementById('authCode').value='';
document.getElementById('loginMethod').style.display=(authTab==='login'&&!noLocalLogin)?'':'none';
document.getElementById('loginByPassword').className=loginMethod==='password'?'':'ghost';
document.getElementById('loginByCode').className=loginMethod==='code'?'':'ghost';
document.getElementById('loginByPassword').style.display=passOff?'none':'';
document.getElementById('loginByCode').style.display=codeOff?'none':'';
document.getElementById('authUserRow').style.display=noLocalLogin?'none':'flex';
document.getElementById('authPassRow').style.display=(codeLogin||noLocalLogin)?'none':'flex';
document.getElementById('authSubmit').style.display=noLocalLogin?'none':'';
document.getElementById('authUser').placeholder=codeLogin?'邮箱（验证码登录仅支持邮箱）':
authTab==='register'?'手机号 / 用户名（邮箱选填）':
(phoneOff?'邮箱 / 用户名':'邮箱 / 手机号 / 用户名');
document.getElementById('authCode').placeholder=authTab==='register'?'邮箱验证码（6位数字，邮箱注册必填）':'邮箱验证码（6位数字）';
const phoneTxt=phoneOff?'':'手机号';
document.getElementById('authNote').textContent=authTab==='register'?
'不填邮箱也可以注册，手机号或用户名+密码即可。填邮箱注册需邮箱验证码。已有账号？点底部「登录」。':
(noLocalLogin?'密码和验证码登录已关闭，请用下方第三方账号登录。没账号？点上面「注册」。':
codeLogin?'验证码登录仅支持邮箱：填邮箱点获取验证码'+(phoneOff?'。': '（手机号没有短信验证码，请用密码登录）。')+'没账号？点上面「注册」。':
'密码登录：邮箱'+(phoneOff?'':'/手机号')+'/用户名+密码。'+(codeOff?'':'也可以切换验证码登录（仅邮箱）。')+'没账号？点上面「注册」。')}
function authMode(m){authTab=m;
document.getElementById('authNickRow').style.display=m==='register'?'flex':'none';
document.getElementById('authRegionRow').style.display=m==='register'?'flex':'none';
document.getElementById('authTitle').textContent=m==='register'?'注册飞聊':'登录飞聊';
document.getElementById('authSubmit').textContent=m==='register'?'注册':'登录';
document.getElementById('authHint').textContent=m==='register'?'建个账号，资料跟着账号走':'登录后开始聊天';
document.getElementById('authTabLogin').className=m==='login'?'':'ghost';
document.getElementById('authTabRegister').className=m==='register'?'':'ghost';
document.getElementById('authAgree').style.display=m==='register'?'flex':'none';
syncAuthCodeRow()}
function setUser(u){username=u.username;nick=u.nick;avatar=u.avatar||'';myEmail=u.email||'';myPhone=u.phone||'';
localStorage.setItem('nick',nick);localStorage.setItem('avatar',avatar);
closeModal('authBox');stopQrLogin();renderMe();renderHeaderSub();load();startEvents();reportLocation();maybeConfirmQrLogin()}
async function submitAuth(){if(authTab==='register'&&!document.getElementById('agreeCheck').checked)return alert('请先阅读并同意《服务条款》和《隐私政策》');
const u=document.getElementById('authUser').value.trim().toLowerCase();
const pw=document.getElementById('authPass').value;
const codeLogin=authTab==='login'&&loginMethod==='code';
if(codeLogin&&u.indexOf('@')<0)return alert('验证码登录仅支持邮箱，请填邮箱或切换密码登录');
if(authTab==='login'&&!codeLogin&&siteCfg.passwordLogin===false)return alert('密码登录已关闭，请用验证码或第三方账号登录');
if(siteCfg.phoneLogin===false&&/^\\+?\\d{7,15}$/.test(u.replace(/[\\s-]/g,'')))return alert('手机号注册/登录已关闭，请用邮箱或用户名');
const body={username:u,password:pw};
if(authTab==='register')body.nick=document.getElementById('authNick').value.trim();
if(authTab==='register'||codeLogin){const code=document.getElementById('authCode').value.trim();
const needCode=codeLogin||(authTab==='register'&&u.indexOf('@')>=0&&siteCfg.emailCode!==false);
if(needCode&&code.length!==6)return alert('验证码是6位数字，请检查邮箱里的最新一封');
if(code)body.code=code}
try{const r=await fetch(authTab==='register'?'/api/register':(codeLogin?'/api/login/code':'/api/login'),{method:'POST',
headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const d=await r.json().catch(()=>({}));
if(!r.ok){alert(d.error||'失败，请重试');return}
token=d.token;localStorage.setItem('feiliaoToken',token);setUser(d.user)}
catch(e){alert('网络连接失败，请检查网络后重试')}}
let codeCountdownTimer=null;
function startCodeCountdown(){const btn=document.getElementById('authCodeBtn');let left=60;
btn.disabled=true;btn.textContent=left+'秒后重发';
clearInterval(codeCountdownTimer);
codeCountdownTimer=setInterval(()=>{left--;
if(left<=0){clearInterval(codeCountdownTimer);btn.disabled=false;btn.textContent='获取验证码'}
else btn.textContent=left+'秒后重发'},1000)}
async function sendEmailCode(){if(authTab!=='register'&&!(authTab==='login'&&loginMethod==='code'))return;
const email=document.getElementById('authUser').value.trim();
if(email.indexOf('@')<0)return alert('先在上面填邮箱，再点获取验证码');
// 只在获取邮箱验证码时进行一次滑块验证，通过后自动发码
if(captchaEnabled)return openSlider(email);
doSendEmailCode(email,'')}
async function doSendEmailCode(email,captchaToken,cb){
try{const r=await fetch('/api/email/code',{method:'POST',headers:{'Content-Type':'application/json'},
body:JSON.stringify({email,captchaToken})});
const d=await r.json().catch(()=>({}));
if(r.ok){if(cb)cb();
else{startCodeCountdown();document.getElementById('authCode').focus()}
alert('验证码已发送到 '+email+'，请查收最新一封邮件，15分钟内有效')}
else alert(d.error||'发送失败')}
catch(e){alert('网络连接失败，请检查网络后重试')}}
function toggleAuthOther(){const b=document.getElementById('authOther');const open=b.classList.toggle('open');document.getElementById('authOtherEntry').setAttribute('aria-expanded',open?'true':'false')}
async function loadAuthConfig(){try{const r=await fetch('/api/config');const d=await r.json();siteCfg=d;
const off=d.googleEnabled===false||d.googleConfigured===false;
document.getElementById('googleBtn').style.display=off?'none':'';
document.getElementById('githubBtn').style.display=(d.githubEnabled===false||d.githubConfigured===false)?'none':'';
const otherOff=off&&(d.githubEnabled===false||d.githubConfigured===false);
document.getElementById('authOther').style.display=otherOff?'none':'';
if(d.siteName){document.title=d.siteName;document.getElementById('authTitle').textContent=d.siteName;
if(view==='messages')document.getElementById('headerTitle').textContent=d.siteName}
const regOff=d.register===false;
document.getElementById('authTabRegister').style.display=regOff?'none':'';
if(regOff&&authTab==='register')authMode('login');
captchaEnabled=d.captcha!==false;
syncAuthCodeRow();
document.getElementById('maintBox').style.display=d.maintenance?'flex':'none';
if(d.maintenance)document.getElementById('admin').style.zIndex=46;
}catch(e){}}
async function googleLogin(){try{const r=await fetch('/api/config');const d=await r.json();
if(d.googleEnabled===false)return alert('谷歌登录已关闭，请用邮箱或手机号登录');
if(!d.google)return alert('谷歌登录待配置，请先用邮箱或手机号登录');
location.href='/auth/google'+(/FeiliaoApp/.test(navigator.userAgent)?'?app=1':'')}catch(e){alert('谷歌登录待配置，请先用邮箱或手机号登录')}}
async function oauthLogin(provider){const names={github:'GitHub'};
try{const r=await fetch('/api/config');const d=await r.json();
if(d[provider+'Enabled']===false)return alert(names[provider]+'登录已关闭，请用其他方式登录');
if(!d[provider])return alert(names[provider]+'登录待配置，请先用其他方式登录');
location.href='/auth/'+provider+(/FeiliaoApp/.test(navigator.userAgent)?'?app=1':'')}catch(e){alert(names[provider]+'登录待配置，请先用其他方式登录')}}
async function initAuth(){const m=location.hash.match(/token=([A-Za-z0-9._-]+)/);
if(m){token=m[1];localStorage.setItem('feiliaoToken',token);history.replaceState(null,'','/')}
if(!token){openModal('authBox');renderHeaderSub();startQrLogin(true);return}
try{const r=await fetch('/api/me',{headers:{Authorization:'Bearer '+token}});
if(!r.ok)throw 0;const d=await r.json();setUser(d.user)}
catch(e){token='';localStorage.removeItem('feiliaoToken');
const hint=document.getElementById('authHint');
if(hint)hint.textContent='登录已过期，请重新登录';
openModal('authBox');renderHeaderSub();startQrLogin(true)}}
async function logout(){if(!await wxConfirm('退出登录？'))return;
stopEvents();try{await fetch('/api/logout',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}'})}catch(e){}
token='';nick='';username='';localStorage.removeItem('feiliaoToken');openModal('authBox');startQrLogin(true)}
document.getElementById('authPass').addEventListener('keydown',e=>{if(e.key==='Enter')submitAuth()});
const EMOJIS='😀 😁 😂 🤣 😊 😍 😘 😎 🤔 😴 😭 😡 👍 👎 👏 🙏 💪 🔥 ❤️ 💔 🎉 🎂 🌸 ⭐ 🍀 🐼 🐱 🐶 🦊 🚀 💎 ⚽ 🍺 ☕ 🌙 ☀️ 🌈 😅 😉 😋 🤩 🥰 😇 🙃 😜 🤪 😏 😌 😔 😷 🤒 🥳 😱 🤯 🥺 😤'.split(' ');
EMOJIS.forEach(e=>{const sp=document.createElement('span');sp.textContent=e;
sp.onclick=()=>{const i=document.getElementById('inp');i.value+=e;syncSendBtn()};document.getElementById('emoGrid').appendChild(sp)});
['😀','😂','🥰','😎','🤔','👍','❤️','🎉','🐼','🔥'].forEach(e=>{const sp=document.createElement('span');sp.textContent=e;sp.title='发大表情';
sp.onclick=async()=>{closeChatPanels();await post('/api/send',{nick,avatar,room,type:'sticker',text:e});load()};
document.getElementById('emoBig').appendChild(sp)});
function syncSendBtn(){const has=document.getElementById('inp').value.trim().length>0;
document.getElementById('sendBtn').style.display=has?'block':'none';
document.getElementById('plusChatBtn').style.display=has?'none':'flex'}
function closeChatPanels(){['emojiPanel','plusPanel'].forEach(id=>{const el=document.getElementById(id);if(el)el.classList.remove('open')})}
function toggleEmojiPanel(){const p=document.getElementById('emojiPanel'),q=document.getElementById('plusPanel');
const open=!p.classList.contains('open');q.classList.remove('open');p.classList.toggle('open',open);
if(open)document.getElementById('inp').blur()}
function togglePlusPanel(){const p=document.getElementById('plusPanel'),q=document.getElementById('emojiPanel');
const open=!p.classList.contains('open');q.classList.remove('open');p.classList.toggle('open',open);
if(open)document.getElementById('inp').blur()}
async function plusPanelAction(a){closeChatPanels();
if(a==='album')document.getElementById('imgFile').click();
else if(a==='camera')takePhoto('chat');
else if(a==='video')document.getElementById('vidFile').click();
else if(a==='file')document.getElementById('anyFile').click();
else if(a==='location')sendLocation();
else if(a==='redpacket')sendRedpacket();
else if(a==='mention')mentionPrompt();
else if(a==='search')toggleSearch(true);
else if(a==='voicecall')callFromChat(false);
else if(a==='videocall')callFromChat(true);
else if(a==='card'){await post('/api/send',{nick,avatar,room,type:'text',text:'📇 我的名片：'+nick+'（飞聊号 '+username+'）'});load()}}
function avHtml(m){const a=m.avatar||'';
if(a.indexOf('data:image')===0||a.indexOf('http')===0)return '<div class="av" style="position:relative;background:'+color(m.nick)+'">'+esc((m.nick||'?')[0])+'<img src="'+esc(a)+'" referrerpolicy="no-referrer" onerror="this.remove()" style="position:absolute;inset:0"></div>';
if(a)return '<div class="av" style="background:#fff;border:1px solid #ddd">'+esc(a)+'</div>';
return '<div class="av" style="background:'+color(m.nick)+'">'+esc((m.nick||'?')[0])+'</div>'}
function richText(t){return esc(t).replace(/@([^\s@]{1,20})/g,'<span class="mention">@$1</span>')}
function msgBody(m){
if(m.type==='recalled')return '<span class="hint">消息已撤回</span>';
if(m.type==='image')return '<img src="/api/media/'+m.mediaId+'" onclick="window.open(this.src)">';
if(m.type==='video')return '<video src="/api/media/'+m.mediaId+'" controls playsinline></video>';
if(m.type==='audio')return '<audio src="/api/media/'+m.mediaId+'" controls></audio><div class="hint">语音 '+(m.dur||'')+'秒</div>';
if(m.type==='file')return '<a class="filebub" href="/api/media/'+m.mediaId+'?download='+encodeURIComponent(m.fileName||'文件')+'"><span class="fi">📁</span><span>'+esc(m.fileName||'文件')+'<br><span class="hint">点按下载</span></span></a>';
if(m.type==='sticker')return '<span class="sticker">'+esc(m.text)+'</span>';
if(m.type==='location')return '<a class="locbub" target="_blank" href="https://uri.amap.com/marker?position='+m.lng+','+m.lat+'&name='+encodeURIComponent(m.text||'位置')+'">📍 '+esc(m.text||'我的位置')+'<br><span class="hint">'+Number(m.lat).toFixed(5)+', '+Number(m.lng).toFixed(5)+' · 点开地图</span></a>';
if(m.type==='redpacket')return '<div class="rpamt">🧧 ¥'+Number(m.amount).toFixed(2)+'</div><div>'+esc(m.note||'恭喜发财')+'</div><div class="rpsub">趣味红包，不涉及真钱'+((m.claimedBy||[]).length?' · 已领取：'+esc(m.claimedBy.join('、')):' · 点按领取')+'</div>';
return richText(m.text)}
function summaryOf(l){if(!l)return '还没有消息，点进来打个招呼吧';
const labels={image:'[图片]',video:'[视频]',audio:'[语音]',file:'[文件]',sticker:'[表情]',location:'[位置]',redpacket:'[趣味红包]',recalled:'[已撤回]'};
return l.nick+'：'+(l.type==='text'?l.text:(labels[l.type]||'[消息]'))}
function roomTitle(r){if(r.type==='dm'){const other=(r.members||[]).find(x=>x!==nick);return other||r.name}return r.name}
function fmtTime(ts){const d=new Date(ts),now=new Date();
if(d.toDateString()===now.toDateString())return d.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
const y=new Date(now);y.setDate(now.getDate()-1);
if(d.toDateString()===y.toDateString())return '昨天';
return (d.getMonth()+1)+'月'+d.getDate()+'日'}
function unreadOf(c){const since=readTs[c.room.id]||0;
return (c.times||[]).filter(t=>t[0]>since&&t[1]!==nick).length}
function markRead(id){readTs[id]=Date.now();localStorage.setItem('readTs',JSON.stringify(readTs))}
function openChat(id){room=id;localStorage.setItem('room',room);lastMsgSig='';markRead(id);
window._chatOpened=true;
if(isDesktop()){const listTab=(view==='contacts')?'contacts':'messages';view=listTab;
showPage(listTab);
document.getElementById('view-chat').classList.add('active');
document.body.classList.add('chat-open');
document.getElementById('tabbar').style.display='flex';
document.getElementById('backBtn').style.display='none'}
else{view='chat';showPage('chat');
document.getElementById('tabbar').style.display='none';
document.getElementById('backBtn').style.display='block'}
document.getElementById('dotsBtn').style.display='block';closeChatPanels();
const cur=rooms.find(x=>x.id===room);
document.getElementById('headerTitle').textContent=cur?roomTitle(cur):'大厅';renderHeaderSub();load()}
function backToList(){markRead(room);navStack=[];switchTab('messages');load()}
function renderHeaderSub(){const show=['messages','contacts','discover','me'].includes(view);
['searchBtn','plusBtn'].forEach(id=>{const el=document.getElementById(id);if(el)el.style.display=show?'flex':'none'});
if(!show)closePlusMenu()}
function closePlusMenu(){const m=document.getElementById('plusMenu');if(m)m.style.display='none'}
function togglePlusMenu(e){if(e)e.stopPropagation();const m=document.getElementById('plusMenu');
m.style.display=m.style.display==='block'?'none':'block'}
function plusAction(a){closePlusMenu();
if(a==='group')openPage('groups','群聊','messages');
else if(a==='friend')switchTab('contacts');
else if(a==='scan')openScan();
else if(a==='pay')alert('收付款即将上线（趣味红包在聊天里点「+」就能发，不涉及真钱）');
else if(a==='ft'&&username)openChat('ft_'+username)}
document.addEventListener('click',e=>{const m=document.getElementById('plusMenu');
if(m&&m.style.display==='block'&&!m.contains(e.target))closePlusMenu()})
function renderAll(){renderConvs();renderGroups();renderContacts();renderMe()}
function renderConvs(){const box=document.getElementById('convList');if(!box)return;
let total=0;
const sorted=conversations.slice().sort((a,b)=>((b.room.type==='ft'?1:0)-(a.room.type==='ft'?1:0))||((pinned[b.room.id]?1:0)-(pinned[a.room.id]?1:0))||((b.last?b.last.ts:0)-(a.last?a.last.ts:0)));
if(username&&!sorted.some(c=>c.room.type==='ft'))sorted.unshift({room:{id:'ft_'+username,name:'文件传输助手',type:'ft'},count:0,last:null,times:[]});
if(!sorted.some(c=>c.room.id==='hall'))sorted.splice(sorted.length&&sorted[0].room.type==='ft'?1:0,0,{room:{id:'hall',name:'大厅'},count:0,last:null,times:[]});
box.innerHTML=sorted.map(c=>{const u=muted[c.room.id]?0:unreadOf(c);total+=u;const l=c.last;
const isDm=c.room.type==='dm';const title=roomTitle(c.room);
const contact=isDm?contacts.find(x=>x.nick===title):null;
const av=c.room.type==='ft'?'<div class="av" style="background:#07c160">📁</div>':contact?avHtml(contact):'<div class="av" style="background:'+color(title)+'">👥</div>';
return '<div class="conv" onclick="openChat(\\''+c.room.id+'\\')" oncontextmenu="convMenu(event,\\''+c.room.id+'\\')">'+av+
'<div class="convmain"><div class="convtop"><span class="convname">'+(pinned[c.room.id]?'<span class="pinmark">📌</span> ':'')+esc(title)+(muted[c.room.id]?' 🔕':'')+'</span>'+
(l?'<span class="convtime">'+fmtTime(l.ts)+'</span>':'')+'</div>'+
'<div class="convlast">'+esc(l?summaryOf(l):(c.room.type==='ft'?'可发送文件到电脑和手机':'还没有消息，点进来打个招呼吧'))+'</div></div>'+
(u?'<span class="badge">'+(u>99?'99+':u)+'</span>':'')+'</div>'}).join('');
const tb=document.getElementById('tabBadge');
tb.style.display=total?'inline-flex':'none';tb.textContent=total>99?'99+':total}
async function convMenu(e,id){e.preventDefault();
const pin=pinned[id],mu=muted[id];
if(await wxConfirm((pin?'取消置顶':'置顶')+'这个会话？')){if(pin)delete pinned[id];else pinned[id]=1;
localStorage.setItem('pinned',JSON.stringify(pinned));renderConvs();return}
if(await wxConfirm(mu?'取消免打扰？':'开启免打扰（不显示未读角标）？')){if(mu)delete muted[id];else muted[id]=1;
localStorage.setItem('muted',JSON.stringify(muted));renderConvs()}}
function renderContacts(){const box=document.getElementById('contactList');if(!box)return;
const list=contacts.filter(c=>c.nick!==nick).slice().sort((a,b)=>a.nick.localeCompare(b.nick,'zh'));
let lastLetter='';let h='';
list.forEach(c=>{const ch=(c.nick||'#').charAt(0).toUpperCase();
const letter=/[A-Z]/.test(ch)?ch:'#';
if(letter!==lastLetter){lastLetter=letter;h+='<div class="alpha-head">'+letter+'</div>'}
h+='<div class="conv"><div style="position:relative">'+avHtml(c)+'</div>'
+'<div class="convmain"><div class="convname">'+esc(c.nick)+'</div>'
+'<div class="convlast"><span class="onlinedot '+(c.online?'':'offdot')+'"></span>'+(c.online?'在线':'离线')+'</div></div>'
+'<div class="contactbtns"><button onclick="openDm(\\''+esc(c.nick)+'\\')">私聊</button>'
+'<button class="ghost" style="color:var(--text);border:1px solid var(--border)" onclick="startCall(\\''+esc(c.nick)+'\\',false)">📞</button>'
+'<button class="ghost" style="color:var(--text);border:1px solid var(--border)" onclick="startCall(\\''+esc(c.nick)+'\\',true)">🎥</button></div></div>'});
box.innerHTML=list.length?h:'<div class="empty">还没有其他用户<br>把网址发给朋友，注册后就会出现在这里</div>'}
async function openDm(other){const d=await post('/api/rooms',{dm:other,nick});
if(d.room){await load();openChat(d.room.id)}}
function renderGroups(){const box=document.getElementById('groupList');if(!box)return;
box.innerHTML=rooms.filter(r=>r.type!=='dm'&&r.type!=='ft').map(r=>{const c=conversations.find(x=>x.room.id===r.id);const u=c?unreadOf(c):0;
return '<div class="conv" onclick="openChat(\\''+r.id+'\\')"><div class="av" style="background:'+color(r.name)+'">👥</div>'+
'<div class="convmain"><div class="convname">'+esc(r.name)+'</div>'+
'<div class="convlast">'+(c&&c.count?('共 '+c.count+' 条消息'):'还没有消息')+'</div></div>'+
(u?'<span class="badge">'+u+'</span>':'')+'<span style="color:var(--muted)">›</span></div>'}).join('')}
function renderMe(){const n=document.getElementById('meNick');if(!n)return;
n.textContent=nick||'—';
document.getElementById('meAvatar').innerHTML=avHtml({nick:nick||'?',avatar:avatar});
const ra=document.getElementById('railAvatar');if(ra)ra.innerHTML=avHtml({nick:nick||'?',avatar:avatar});
document.getElementById('meSub').textContent='飞聊号：'+(username||'—');
const st=localStorage.getItem('feiliaoStatus')||'';
document.getElementById('meStatus').textContent=st?('＋ '+st):'＋ 状态';
const ma=document.getElementById('meAnnounce');
ma.style.display=announcement?'block':'none';ma.textContent='📢 公告：'+announcement}
function renderMsgs(){const box=document.getElementById('msgs');
const q=(document.getElementById('searchInp').value||'').trim();
const list=q?currentMsgs.filter(m=>(m.text||'').includes(q)||m.nick.includes(q)):currentMsgs;
const atBottom=box.scrollHeight-box.scrollTop-box.clientHeight<160;
const curRoom=rooms.find(x=>x.id===room);const isGroup=!curRoom||curRoom.type!=='dm';
let lastTag=0;
box.innerHTML=list.length?list.map(m=>{
if(m.type==='recalled')return '<div class="sysrow">'+esc(m.nick===nick?'你':m.nick)+' 撤回了一条消息</div>';
const mine=m.nick===nick;let tag='';
if(m.ts-lastTag>5*60*1000){lastTag=m.ts;tag='<div class="timetag">'+fmtTime(m.ts)+' '+new Date(m.ts).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})+'</div>'}
const meta=(!mine&&isGroup)?'<div class="meta">'+esc(m.nick)+'</div>':'';
return tag+'<div class="row '+(mine?'me':'')+'">'+avHtml(m)+'<div class="msgmain">'+meta+
'<div class="bub'+(m.type==='redpacket'?' redpacket':'')+'" data-mid="'+m.id+'" '+(m.type==='redpacket'?'onclick="claimRedpacket('+m.id+')"':'')+'>'+
(m.quote?'<div class="quotebox">'+esc(m.quote.nick)+'：'+esc(m.quote.text)+'</div>':'')+msgBody(m)+'</div></div></div>'}).join('')
:'<div class="empty">'+(q?'没搜到相关消息':'还没有消息，发一条吧')+'</div>';
if(atBottom||box.scrollTop===0)box.scrollTop=box.scrollHeight;
box.querySelectorAll('.bub').forEach(el=>{const id=Number(el.dataset.mid);
el.addEventListener('contextmenu',e=>{e.preventDefault();openMsgMenu(id)});
let timer=null;
el.addEventListener('touchstart',()=>{timer=setTimeout(()=>openMsgMenu(id),550)},{passive:true});
el.addEventListener('touchend',()=>clearTimeout(timer));
el.addEventListener('touchmove',()=>clearTimeout(timer))})}
let handling401=false;
async function handle401(){if(handling401||!token)return;handling401=true;
try{const r=await fetch('/api/me',{headers:{Authorization:'Bearer '+token}});
if(r.ok){handling401=false;return}}catch(e){handling401=false;return}
token='';nick='';username='';localStorage.removeItem('feiliaoToken');
try{closeVideoFeed()}catch(e){}
const hint=document.getElementById('authHint');
if(hint)hint.textContent='登录已过期，请重新登录';
openModal('authBox');renderHeaderSub();startQrLogin(true);handling401=false}
let evtSrc=null,evtRetry=0,evtTimer=null,loadTimer=null;
function scheduleLoad(){clearTimeout(loadTimer);loadTimer=setTimeout(()=>{if(!document.hidden)load()},120)}
function startEvents(){if(!token||evtSrc)return;
try{evtSrc=new EventSource('/api/events?token='+encodeURIComponent(token))}catch(e){return}
evtSrc.addEventListener('hello',()=>{evtRetry=0;scheduleLoad()});
evtSrc.addEventListener('msg',scheduleLoad);
evtSrc.addEventListener('state',scheduleLoad);
evtSrc.addEventListener('signal',scheduleLoad);
evtSrc.onerror=()=>{if(evtSrc&&evtSrc.readyState===2){evtSrc=null;
if(token){evtRetry=Math.min(evtRetry+1,6);clearTimeout(evtTimer);
evtTimer=setTimeout(startEvents,Math.min(30000,1000*Math.pow(2,evtRetry)))}}}};
function stopEvents(){clearTimeout(evtTimer);if(evtSrc){try{evtSrc.close()}catch(e){}evtSrc=null}}
function showProgress(pct,label){let bar=document.getElementById('upBar');
if(!bar){bar=document.createElement('div');bar.id='upBar';
bar.style.cssText='position:fixed;left:16px;right:16px;bottom:86px;z-index:999;background:rgba(0,0,0,.78);color:#fff;border-radius:12px;padding:10px 14px;font-size:13px;display:none';
bar.innerHTML='<div id="upLabel" style="margin-bottom:6px"></div><div style="height:6px;background:rgba(255,255,255,.25);border-radius:3px;overflow:hidden"><div id="upFill" style="height:100%;width:0;background:#07c160;border-radius:3px;transition:width .15s"></div></div>';
document.body.appendChild(bar)}
if(pct===null){bar.style.display='none';return}
bar.style.display='block';
document.getElementById('upLabel').textContent=(label||'上传中')+' '+Math.round(pct)+'%';
document.getElementById('upFill').style.width=pct+'%'}
function postWithProgress(url,obj,label){return new Promise(resolve=>{
const xhr=new XMLHttpRequest();xhr.open('POST',url);
xhr.setRequestHeader('Content-Type','application/json');
xhr.setRequestHeader('Authorization','Bearer '+token);
xhr.upload.onprogress=e=>{if(e.lengthComputable)showProgress(e.loaded/e.total*100,label)};
xhr.onload=()=>{showProgress(null);let d={};try{d=JSON.parse(xhr.responseText)}catch(e){}
if(xhr.status===401)handle401();else if(xhr.status>=400)alert(d.error||'发送失败');resolve(d)};
xhr.onerror=()=>{showProgress(null);alert('网络不好，发送失败');resolve({})};
showProgress(0,label);xhr.send(JSON.stringify(obj))})}
async function load(){if(!nick||!token)return;
try{const r=await fetch('/api/state?room='+encodeURIComponent(room),{headers:{Authorization:'Bearer '+token}});
if(r.status===401){handle401();return}
if(r.status===503){loadAuthConfig();return}
const d=await r.json();
rooms=d.rooms||rooms;conversations=d.conversations||[];contacts=d.contacts||[];onlineList=d.online||[];announcement=d.announcement||'';
const a=document.getElementById('announce');a.style.display=announcement?'block':'none';a.textContent='📢 '+announcement;
if(view==='chat'||window._chatOpened){markRead(room);
const cur=rooms.find(x=>x.id===room);
document.getElementById('headerTitle').textContent=cur?roomTitle(cur):'大厅';
const sig=room+':'+d.messages.map(m=>m.id+':'+m.type+':'+(m.claimedBy||[]).length).join(',');
if(sig!==lastMsgSig){lastMsgSig=sig;currentMsgs=d.messages;renderMsgs()}}
renderHeaderSub();renderAll();
(d.signals||[]).forEach(handleSignal);
}catch(e){}}
async function post(url,obj){const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(obj)});
const d=await r.json().catch(()=>({}));if(r.status===401){handle401()}else if(!r.ok)alert(d.error||'发送失败');return d}
async function send(){const i=document.getElementById('inp');const t=i.value.trim();if(!t||!nick)return;i.value='';syncSendBtn();
const q=quoteMsg;clearQuote();
await post('/api/send',{nick,avatar,room,type:'text',text:t,quote:q});load();}
function clearQuote(){quoteMsg=null;document.getElementById('quoteBar').style.display='none'}
document.getElementById('inp').addEventListener('keydown',e=>{if(e.key==='Enter'&&localStorage.getItem('enterSend')!=='0')send()});
async function delMsg(id){if(!await wxConfirm('删除这条消息？'))return;await post('/api/delete',{id,nick});load();}
function copyUrl(){navigator.clipboard.writeText(location.href).then(()=>alert('网址已复制：'+location.href))}
let deferredInstall=null;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredInstall=e});
if('serviceWorker' in navigator){navigator.serviceWorker.register('/sw.js').catch(()=>{})}
async function installApp(){
if(window.matchMedia('(display-mode: standalone)').matches)return alert('已经是APP模式了');
if(deferredInstall){deferredInstall.prompt();const r=await deferredInstall.userChoice;
if(r.outcome==='accepted')alert('安装好了，去桌面找飞聊图标');deferredInstall=null;return}
alert('点浏览器右上角菜单（⋮），选「添加到主屏幕」或「安装应用」，桌面就会有飞聊图标，像APP一样打开')}
// 群聊
function switchRoom(id){openChat(id)}
async function createRoom(){const name=document.getElementById('newRoom').value.trim();if(!name)return alert('填个群名');
const d=await post('/api/rooms',{name,nick});if(d.room){document.getElementById('newRoom').value='';
await load();openChat(d.room.id);alert('群聊「'+name+'」建好了，把网址发给朋友，进来在「群聊」里点这个群就能聊')}}
// 图片/视频
function fileToDataUrl(f){return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(f)})}
async function compressImage(f,maxSide,quality){const url=typeof f==='string'?f:await fileToDataUrl(f);
return new Promise(res=>{const img=new Image();img.onload=()=>{let w=img.width,h=img.height;
const s=Math.min(1,maxSide/Math.max(w,h));w=Math.round(w*s);h=Math.round(h*s);
const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(img,0,0,w,h);
res(c.toDataURL('image/jpeg',quality))};img.onerror=()=>res(url);img.src=url})}
document.getElementById('imgFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
let data=await compressImage(f,1280,0.82);
if(data.length>2.8*1024*1024)data=await compressImage(f,800,0.7);
if(data.length>2.8*1024*1024)return alert('图片太大了，换一张小点的');
await postWithProgress('/api/send',{nick,avatar,room,type:'image',media:data},'图片上传中');load();});
document.getElementById('vidFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
if(f.size>8*1024*1024)return alert('视频不能超过 8MB，选个短一点的');
const data=await fileToDataUrl(f);
await postWithProgress('/api/send',{nick,avatar,room,type:'video',media:data},'视频上传中');load();});
// 语音消息
let recorder=null,recChunks=[],recStart=0;
async function toggleRecord(){const btn=document.getElementById('voiceBtn'),hint=document.getElementById('recHint');
if(recorder&&recorder.state==='recording'){recorder.stop();return}
try{const stream=await navigator.mediaDevices.getUserMedia({audio:true});
recorder=new MediaRecorder(stream);recChunks=[];recStart=Date.now();
recorder.ondataavailable=e=>{if(e.data.size)recChunks.push(e.data)};
recorder.onstop=async()=>{stream.getTracks().forEach(t=>t.stop());btn.classList.remove('rec');hint.textContent='';
const dur=Math.max(1,Math.round((Date.now()-recStart)/1000));
const blob=new Blob(recChunks,{type:recorder.mimeType||'audio/webm'});
if(blob.size>1.5*1024*1024)return alert('语音太长了，短一点');
const data=await fileToDataUrl(blob);
await post('/api/send',{nick,avatar,room,type:'audio',media:data,dur});load();};
recorder.start();btn.classList.add('rec');hint.textContent='录音中…再点语音按钮发送';
setTimeout(()=>{if(recorder&&recorder.state==='recording')recorder.stop()},60000);
}catch(err){alert('没有麦克风权限，请在浏览器里允许使用麦克风后再试')}}
// 个人资料
let profAvatar=avatar;
function openProfile(){profAvatar=avatar;document.getElementById('profNick').value=nick;
const emojis=['😀','😎','🐼','🐱','🐶','🦊','🌸','⭐','🍀','🔥','💎','🚀'];
document.getElementById('avPick').innerHTML=emojis.map(e=>'<span class="'+(profAvatar===e?'sel':'')+'" onclick="pickAvatar(\\''+e+'\\')">'+e+'</span>').join('');
renderAvPreview();openModal('profileBox')}
function pickAvatar(e){profAvatar=e;openProfileKeep()}
function openProfileKeep(){const emojis=['😀','😎','🐼','🐱','🐶','🦊','🌸','⭐','🍀','🔥','💎','🚀'];
document.getElementById('avPick').innerHTML=emojis.map(e=>'<span class="'+(profAvatar===e?'sel':'')+'" onclick="pickAvatar(\\''+e+'\\')">'+e+'</span>').join('');renderAvPreview()}
function renderAvPreview(){const p=document.getElementById('avPreview');
if(profAvatar&&profAvatar.indexOf('data:image')===0)p.innerHTML='<div class="av"><img src="'+profAvatar+'"></div>';
else if(profAvatar)p.innerHTML='<div class="av" style="background:#fff;border:1px solid #ddd">'+esc(profAvatar)+'</div>';
else p.innerHTML='<span class="hint">还没选头像</span>'}
document.getElementById('avFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
profAvatar=await compressImage(f,160,0.85);openProfileKeep();});
async function saveProfile(){const n=document.getElementById('profNick').value.trim();if(!n)return alert('昵称不能为空');
const d=await post('/api/profile',{nick:n,avatar:profAvatar});
if(!d.user)return;nick=d.user.nick;avatar=d.user.avatar||'';
localStorage.setItem('nick',nick);localStorage.setItem('avatar',avatar);
closeModal('profileBox');renderMe();renderHeaderSub();lastMsgSig='';load();alert('资料已保存，换设备登录也会同步')}
// 电话（WebRTC 1对1语音）
let pc=null,localStream=null,callPeer='',callTimer=null,callSecs=0,pendingOffer=null,iceQueue=[],callVideo=false;
function signal(to,data){return post('/api/call',{from:nick,to,data})}
function callUI(state,btns){openModal('callBox');document.getElementById('callState').textContent=state;
document.getElementById('callBtns').innerHTML=btns||''}
function newPC(){pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun1.l.google.com:19302'}]});
pc.onicecandidate=e=>{if(e.candidate&&callPeer)signal(callPeer,{kind:'ice',candidate:e.candidate})};
pc.ontrack=e=>{document.getElementById('remoteAudio').srcObject=e.streams[0];
document.getElementById('remoteVideo').srcObject=e.streams[0];startCallTimer()};
pc.onconnectionstatechange=()=>{if(pc&&(pc.connectionState==='disconnected'||pc.connectionState==='failed'||pc.connectionState==='closed'))endCall(false)};
return pc}
async function getMic(){localStream=await navigator.mediaDevices.getUserMedia({audio:true,video:callVideo?{facingMode:'user'}:false});
document.getElementById('callVideos').style.display=callVideo?'block':'none';
document.getElementById('localVideo').srcObject=localStream;
document.getElementById('callIcon').textContent=callVideo?'🎥':'📞';
document.getElementById('callTitle').textContent=callVideo?'视频通话':'语音通话';return localStream}
function startCallTimer(){if(callTimer)return;callSecs=0;
callUI('通话中 · '+callPeer+' · 0:00','<button class="danger" onclick="endCall(true)">挂断</button>');
callTimer=setInterval(()=>{callSecs++;const m=Math.floor(callSecs/60),s=('0'+callSecs%60).slice(-2);
document.getElementById('callState').textContent='通话中 · '+callPeer+' · '+m+':'+s},1000)}
let pendingCallVideo=false,pendingCallPeer='';
function closeSheet(id){document.getElementById(id).classList.remove('open')}
function openSheet(html){document.getElementById('callSheetBody').innerHTML=html;
document.getElementById('callSheet').classList.add('open')}
function dmPeer(){const cur=rooms.find(x=>x.id===room);
if(cur&&cur.type==='dm')return (cur.members||[]).find(x=>x!==nick)||'';return ''}
function callFromChat(video){pendingCallVideo=!!video;
if(room.startsWith('ft_'))return alert('文件传输助手不能打电话');
const peer=dmPeer();if(peer)return startCall(peer,pendingCallVideo);
openCallMemberPicker()}
function startCallPrompt(){if(room.startsWith('ft_'))return alert('文件传输助手不能打电话');
pendingCallPeer=dmPeer();
openSheet('<div class="sheet-title">'+(pendingCallPeer?('与 '+esc(pendingCallPeer)+' 通话'):'选择通话方式')+'</div>'
+'<button class="sheet-row" onclick="callMenuPick(false)">📞 语音通话</button>'
+'<button class="sheet-row" onclick="callMenuPick(true)">🎥 视频通话</button>'
+'<button class="sheet-row" onclick="closeSheet(\\'callSheet\\')">取消</button>')}
function callMenuPick(video){pendingCallVideo=!!video;closeSheet('callSheet');
if(pendingCallPeer){const p=pendingCallPeer;pendingCallPeer='';startCall(p,pendingCallVideo)}
else openCallMemberPicker()}
function openCallMemberPicker(){const list=contacts.filter(c=>c.nick!==nick)
.slice().sort((a,b)=>(b.online-a.online)||a.nick.localeCompare(b.nick,'zh'));
if(!list.length)return alert('还没有其他成员');
openSheet('<div class="sheet-title">选择成员'+(pendingCallVideo?'（视频通话）':'（语音通话）')+'</div>'
+list.map(c=>'<button class="sheet-row sheet-member" data-peer="'+esc(c.nick)+'">'+avHtml(c)
+'<span class="sm-name">'+esc(c.nick)+'</span>'+(c.online?'<span class="sm-on">在线</span>':'')+'</button>').join('')
+'<button class="sheet-row" onclick="closeSheet(\\'callSheet\\')">取消</button>');
document.querySelectorAll('#callSheetBody .sheet-member').forEach(b=>b.onclick=()=>{
closeSheet('callSheet');startCall(b.dataset.peer,pendingCallVideo)})}
// ===== 聊天/群聊信息页（右上角 …） =====
function openChatInfo(){const cur=rooms.find(x=>x.id===room)||{id:room,name:roomTitle({name:'大厅'})};
const body=document.getElementById('ciBody');
if(cur.type==='ft'||room.startsWith('ft_')){
document.getElementById('ciTitle').textContent='聊天信息';
body.innerHTML='<div class="ci-profile"><div class="av" style="background:#07c160">📁</div>'
+'<div class="ci-nick">文件传输助手</div><div class="ci-sub">可发送文件到电脑和手机</div></div>'
+'<div class="ci-group"><button class="ci-row" onclick="ciSearch()">查找聊天记录<span class="ci-arrow">›</span></button>'
+'<button class="ci-row" onclick="ciClear()">清空聊天记录<span class="ci-arrow">›</span></button></div>';
}else if(cur.type==='dm'){const peer=dmPeer();const c=contacts.find(x=>x.nick===peer)||{nick:peer,avatar:''};
document.getElementById('ciTitle').textContent='聊天信息';
body.innerHTML='<div class="ci-profile">'+avHtml(c)+'<div class="ci-nick">'+esc(peer)+'</div>'
+'<div class="ci-sub">'+(c.username?('飞聊号：'+esc(c.username)+' · '):'')+(c.online?'在线':'离线')+'</div>'
+'<div class="ci-actions"><button onclick="closeChatInfo()">发消息</button>'
+'<button class="ghost" data-call="0">📞 语音通话</button>'
+'<button class="ghost" data-call="1">🎥 视频通话</button></div></div>'
+'<div class="ci-group"><button class="ci-row" onclick="ciSearch()">查找聊天记录<span class="ci-arrow">›</span></button>'
+'<button class="ci-row" onclick="ciClear()">清空聊天记录<span class="ci-arrow">›</span></button></div>';
body.querySelectorAll('[data-call]').forEach(b=>b.onclick=()=>{closeChatInfo();startCall(peer,b.dataset.call==='1')});
}else{const members=[{nick,avatar,username,online:true}]
.concat(contacts.filter(c=>c.nick!==nick));
document.getElementById('ciTitle').textContent='群聊信息';
body.innerHTML='<div class="ci-members"><div class="ci-mgrid">'
+members.map(c=>'<div class="ci-member">'+avHtml(c)+'<span>'+esc(c.nick)+'</span></div>').join('')
+'</div><div class="ci-sub" style="margin-top:12px">共 '+members.length+' 人</div></div>'
+'<div class="ci-group">'
+'<button class="ci-row" onclick="ciRename()">群聊名称<span class="ci-val">'+esc(cur.name||'群聊')+'</span><span class="ci-arrow">›</span></button>'
+'<button class="ci-row" onclick="ciNotice()">群公告<span class="ci-val">'+esc(cur.notice||'未设置')+'</span><span class="ci-arrow">›</span></button>'
+'<button class="ci-row" onclick="ciSearch()">查找聊天记录<span class="ci-arrow">›</span></button>'
+'<button class="ci-row" onclick="ciClear()">清空聊天记录<span class="ci-arrow">›</span></button></div>'
+(room==='hall'?'':'<div class="ci-group"><button class="ci-row ci-danger" onclick="ciLeave()">退出群聊</button></div>');
}
document.getElementById('chatInfo').classList.add('open')}
function closeChatInfo(){document.getElementById('chatInfo').classList.remove('open')}
function ciSearch(){closeChatInfo();toggleSearch(true)}
async function ciClear(){if(!await wxConfirm('清空聊天记录？只清你自己这边看到的。'))return;
const d=await post('/api/chat/clear',{room});if(d.ok){closeChatInfo();lastMsgSig='';currentMsgs=[];renderMsgs();load();alert('已清空')}}
async function ciRename(){const cur=rooms.find(x=>x.id===room);if(!cur)return;
const name=(await wxPrompt('群聊名称',cur.name||'')||'').trim();if(!name)return;
const d=await post('/api/chat/rename',{room,name});if(d.ok){await load();openChatInfo()}}
async function ciNotice(){const cur=rooms.find(x=>x.id===room);if(!cur)return;
const text=await wxPrompt('群公告',(cur&&cur.notice)||'');if(text===null)return;
const d=await post('/api/chat/notice',{room,text});if(d.ok){await load();openChatInfo()}}
async function ciLeave(){if(!await wxConfirm('退出群聊？退出后不再收到这个群的消息。'))return;
const d=await post('/api/chat/leave',{room});if(d.ok){closeChatInfo();window._chatOpened=false;backToList()}}
async function startCall(to,video){if(to===nick)return alert('不能给自己打电话');
callPeer=to;callVideo=!!video;
callUI('正在呼叫 '+to+' …','<button class="danger" onclick="endCall(true)">取消</button>');
try{const stream=await getMic();newPC();stream.getTracks().forEach(t=>pc.addTrack(t,stream));
const offer=await pc.createOffer();await pc.setLocalDescription(offer);
await signal(to,{kind:'offer',sdp:pc.localDescription,video:callVideo});
}catch(err){alert('没有麦克风/摄像头权限，无法通话');endCall(false)}}
async function acceptCall(){if(!pendingOffer)return;const from=pendingOffer.from;callPeer=from;
callUI('接通中 …','<button class="danger" onclick="endCall(true)">挂断</button>');
try{const stream=await getMic();newPC();stream.getTracks().forEach(t=>pc.addTrack(t,stream));
await pc.setRemoteDescription(pendingOffer.sdp);
for(const c of iceQueue){try{await pc.addIceCandidate(c)}catch(e){}}iceQueue=[];
const ans=await pc.createAnswer();await pc.setLocalDescription(ans);
await signal(from,{kind:'answer',sdp:pc.localDescription});pendingOffer=null;
}catch(err){alert('没有麦克风权限，无法通话');signal(from,{kind:'reject'});endCall(false)}}
function rejectCall(){if(pendingOffer)signal(pendingOffer.from,{kind:'reject'});pendingOffer=null;closeModal('callBox')}
function endCall(notify){if(notify&&callPeer)signal(callPeer,{kind:'hangup'});
if(callTimer){clearInterval(callTimer);callTimer=null}
if(pc){try{pc.close()}catch(e){}pc=null}
if(localStream){localStream.getTracks().forEach(t=>t.stop());localStream=null}
document.getElementById('remoteAudio').srcObject=null;
document.getElementById('remoteVideo').srcObject=null;document.getElementById('localVideo').srcObject=null;
document.getElementById('callVideos').style.display='none';
callPeer='';pendingOffer=null;iceQueue=[];callVideo=false;closeModal('callBox')}
async function handleSignal(ev){const d=ev.data||{};
if(d.kind==='offer'){if(pc||pendingOffer){signal(ev.from,{kind:'reject'});return}
pendingOffer={from:ev.from,sdp:d.sdp,video:!!d.video};callVideo=!!d.video;
callUI((callVideo?'🎥 视频来电 · ':'📞 语音来电 · ')+ev.from,'<button onclick="acceptCall()">接听</button> <button class="danger" onclick="rejectCall()">拒绝</button>');
if(navigator.vibrate)navigator.vibrate([300,200,300]);}
else if(d.kind==='answer'){if(pc){await pc.setRemoteDescription(d.sdp);
for(const c of iceQueue){try{await pc.addIceCandidate(c)}catch(e){}}iceQueue=[]}}
else if(d.kind==='ice'){if(pc&&pc.remoteDescription){try{await pc.addIceCandidate(d.candidate)}catch(e){}}
else iceQueue.push(d.candidate)}
else if(d.kind==='reject'){alert(callPeer+' 拒绝了通话或不在线');endCall(false)}
else if(d.kind==='hangup'){endCall(false)}}

// 更多：文件/表情包/位置/红包/@/搜索
function openMore(){togglePlusPanel()}
function toggleSearch(on){document.getElementById('searchBar').style.display=on?'flex':'none';
if(on)document.getElementById('searchInp').focus();else{document.getElementById('searchInp').value='';renderMsgs()}}
document.getElementById('anyFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
if(f.size>5*1024*1024)return alert('文件不能超过 5MB');
const data=await fileToDataUrl(f);
await postWithProgress('/api/send',{nick,avatar,room,type:'file',media:data,fileName:f.name},'文件上传中 '+f.name);load();});
async function sendSticker(){closeChatPanels();
const list=['😀','😂','🥰','😎','🤔','👍','❤️','🎉','🐼','🔥'];
const pick=await wxPrompt('选个大表情发送：\\n'+list.map((e,i)=>(i+1)+'. '+e).join('  '),'1');
const idx=parseInt(pick)-1;if(isNaN(idx)||!list[idx])return;
await post('/api/send',{nick,avatar,room,type:'sticker',text:list[idx]});load()}
function sendLocation(){closeChatPanels();
if(!navigator.geolocation)return alert('浏览器不支持定位');
navigator.geolocation.getCurrentPosition(async pos=>{
await post('/api/send',{nick,avatar,room,type:'location',lat:pos.coords.latitude,lng:pos.coords.longitude,text:'我的位置'});load();
},()=>alert('定位失败，请允许浏览器获取位置'))}
async function sendRedpacket(){closeChatPanels();
const amt=parseFloat(await wxPrompt('趣味红包金额（虚拟，不涉及真钱）','8.88'));
if(!amt||amt<=0)return;
const note=await wxPrompt('祝福语','恭喜发财')||'恭喜发财';
await post('/api/send',{nick,avatar,room,type:'redpacket',amount:amt,note});load()}
async function claimRedpacket(id){const d=await post('/api/redpacket',{id,nick});
if(d.ok){alert('🧧 领取成功 ¥'+Number(d.amount).toFixed(2)+'（趣味红包，不涉及真钱）');lastMsgSig='';load()}}
async function mentionPrompt(){closeChatPanels();
const others=contacts.filter(c=>c.nick!==nick).map(c=>c.nick);
if(!others.length)return alert('还没有其他成员');
const who=await wxPrompt('提及谁？输入昵称：\\n'+others.join('、'),others[0]);
if(!who)return;const i=document.getElementById('inp');i.value+='@'+who+' ';i.focus()}
// 长按菜单
function openMsgMenu(id){const m=currentMsgs.find(x=>x.id===id);if(!m)return;menuMsg=m;
const mine=m.nick===nick;const canRecall=mine&&Date.now()-m.ts<2*60*1000;
let h='';
if(m.type==='text'||m.type==='sticker')h+='<button class="ghost" onclick="menuCopy()">📋 复制</button>';
h+='<button class="ghost" onclick="menuQuote()">💬 引用回复</button>';
h+='<button class="ghost" onclick="menuForward()">↪️ 转发</button>';
h+='<button class="ghost" onclick="menuFavorite()">⭐ 收藏</button>';
if(canRecall)h+='<button class="ghost" onclick="menuRecall()">↩️ 撤回（2分钟内）</button>';
if(mine)h+='<button class="ghost" onclick="menuDelete()">🗑️ 删除</button>';
document.getElementById('msgMenuList').innerHTML=h;openModal('msgMenuBox')}
function menuCopy(){navigator.clipboard.writeText(menuMsg.text||'');closeModal('msgMenuBox');alert('已复制')}
function menuQuote(){quoteMsg={nick:menuMsg.nick,text:(menuMsg.type==='text'?menuMsg.text:summaryOf(menuMsg).split('：').slice(1).join('：'))};
document.getElementById('quoteText').textContent='引用 '+quoteMsg.nick+'：'+quoteMsg.text;
document.getElementById('quoteBar').style.display='flex';closeModal('msgMenuBox');
document.getElementById('inp').focus()}
async function menuForward(){closeModal('msgMenuBox');
const targets=conversations.map(c=>roomTitle(c.room));
const pick=await wxPrompt('转发到哪个会话？输入序号：\\n'+targets.map((t,i)=>(i+1)+'. '+t).join('\\n'),'1');
const idx=parseInt(pick)-1;if(isNaN(idx)||!conversations[idx])return;
const target=conversations[idx].room.id;const m=menuMsg;
if(m.type==='text'||m.type==='sticker')await post('/api/send',{nick,avatar,room:target,type:m.type,text:m.text});
else if(m.type==='location')await post('/api/send',{nick,avatar,room:target,type:'location',lat:m.lat,lng:m.lng,text:m.text});
else return alert('这类消息暂不支持转发');
alert('已转发')}
function menuFavorite(){favorites.unshift({nick:menuMsg.nick,text:menuMsg.type==='text'?menuMsg.text:summaryOf(menuMsg),ts:menuMsg.ts,room:roomTitle(rooms.find(r=>r.id===room)||{name:'大厅'})});
favorites=favorites.slice(0,100);localStorage.setItem('favorites',JSON.stringify(favorites));
closeModal('msgMenuBox');alert('已收藏')}
async function menuRecall(){closeModal('msgMenuBox');await post('/api/recall',{id:menuMsg.id,nick});lastMsgSig='';load()}
async function menuDelete(){closeModal('msgMenuBox');await delMsg(menuMsg.id);lastMsgSig='';load()}
function openFavorites(){document.getElementById('favList').innerHTML=favorites.length?
favorites.map((f,i)=>'<div class="roomitem"><span><b>'+esc(f.nick)+'</b>：'+esc(f.text)+'<br><span class="hint">'+esc(f.room||'')+' · '+fmtTime(f.ts)+'</span></span>'+
'<a href="#" onclick="delFav('+i+');return false">删</a></div>').join('')
:'<div class="empty">还没有收藏<br>长按消息可以收藏</div>';openModal('favBox')}
function delFav(i){favorites.splice(i,1);localStorage.setItem('favorites',JSON.stringify(favorites));openFavorites()}
// 聊天背景
const BG_PRESETS=['','linear-gradient(160deg,#d9f7ee,#e0f2fe)','linear-gradient(160deg,#ffe4e6,#fef3c7)',
'linear-gradient(160deg,#e0e7ff,#fae8ff)','linear-gradient(160deg,#111827,#1e3a5f)','linear-gradient(160deg,#fef9c3,#dcfce7)'];
function applyBg(){const bg=localStorage.getItem('chatBg')||'';const box=document.getElementById('msgs');if(!box)return;
if(bg.indexOf('data:image')===0){box.style.backgroundImage='url('+bg+')';box.style.backgroundSize='cover';box.style.backgroundPosition='center'}
else{box.style.backgroundImage='';box.style.background=bg}}
function setBg(v){localStorage.setItem('chatBg',v);applyBg();closeModal('bgBox')}
function openBg(){document.getElementById('bgPick').innerHTML=BG_PRESETS.map((b,i)=>
'<span style="background:'+(b||'var(--surface2)')+'" onclick="setBg(BG_PRESETS['+i+'])"></span>').join('');openModal('bgBox')}
document.getElementById('bgFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
const data=await compressImage(f,900,0.8);setBg(data)});
// 朋友圈
async function loadMoments(){try{const r=await fetch('/api/moments',{headers:{Authorization:'Bearer '+token}});
const d=await r.json();const box=document.getElementById('momentList');
box.innerHTML=(d.moments||[]).length?d.moments.map(mo=>'<div class="moment"><div class="mohead">'+avHtml(mo)+
'<div><b>'+esc(mo.nick)+'</b><div class="hint">'+fmtTime(mo.ts)+'</div></div></div>'+
(mo.text?'<div style="margin-top:10px;line-height:1.6">'+richText(mo.text)+'</div>':'')+
(mo.mediaId?'<img class="moimg" src="/api/media/'+mo.mediaId+'" onclick="window.open(this.src)">':'')+
'<div class="moactions"><button class="ghost" style="color:var(--text);border:1px solid var(--border)" onclick="likeMoment('+mo.id+')">'+
((mo.likes||[]).includes(nick)?'❤️':'🤍')+' '+(mo.likes||[]).length+'</button>'+
'<button class="ghost" style="color:var(--text);border:1px solid var(--border)" onclick="commentMoment('+mo.id+')">💬 评论</button>'+
(mo.nick===nick?'<button class="ghost" style="color:#e64340;border:1px solid var(--border)" onclick="deleteMoment('+mo.id+')">删除</button>':'')+'</div>'+
(((mo.likes||[]).length||(mo.comments||[]).length)?'<div class="mocomments">'+
((mo.likes||[]).length?'<div>❤️ '+esc(mo.likes.join('、'))+'</div>':'')+
(mo.comments||[]).map(c=>'<div><b>'+esc(c.nick)+'：</b>'+esc(c.text)+'</div>').join('')+'</div>':'')+
'</div>').join(''):'<div class="empty">还没有动态，发第一条吧</div>'}catch(e){}}
async function postMoment(){const text=document.getElementById('momentText').value.trim();
const f=document.getElementById('momentImg').files[0];
let media=momentPhotoData||'';if(f){media=await compressImage(f,1280,0.82);
if(media.length>2.8*1024*1024)media=await compressImage(f,800,0.7)}
if(!text&&!media)return alert('写点什么或选张图');
const d=await post('/api/moments',{nick,avatar,text,media});
if(d.ok){document.getElementById('momentText').value='';document.getElementById('momentImg').value='';momentPhotoData='';document.getElementById('momentPhotoHint').textContent='';loadMoments()}}
async function likeMoment(id){await post('/api/moments',{action:'like',id,nick});loadMoments()}
async function commentMoment(id){const t=await wxPrompt('写评论');if(!t)return;
await post('/api/moments',{action:'comment',id,nick,text:t});loadMoments()}
async function deleteMoment(id){if(!await wxConfirm('删除这条动态？'))return;
await post('/api/moments',{action:'delete',id,nick});loadMoments()}

// 视频号
let vfVideos=[],vfObserver=null,vfCurrentId='',vfFileData='',vfPn=1+Math.floor(Math.random()*5),vfQuery='',vfSearchPn=1,vfLoading=false;const vfMetaCache={};
function shuffleVf(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));const t=a[i];a[i]=a[j];a[j]=t}return a}
let vfSound=false;try{vfSound=localStorage.getItem('vfSound')==='1'}catch(e){}
let vfToastTimer=null;
function vfToast(msg){const t=document.getElementById('vfToast');if(!t)return;
t.textContent=msg;t.style.display='block';clearTimeout(vfToastTimer);
vfToastTimer=setTimeout(()=>{t.style.display='none'},2600)}
function unlockVfSound(){if(vfSound)return;vfSound=true;
try{localStorage.setItem('vfSound','1')}catch(e){}
document.querySelectorAll('#vfList video').forEach(v=>{v.muted=false;v.volume=1});
const cur=document.querySelector('#vfList .vf-item[data-id="'+vfCurrentId+'"]');
const vid=cur?cur.querySelector('video'):null;
if(vid&&!vid.paused){vid.muted=false;vid.volume=1;vid.play().catch(()=>{})}}
function bindVfUnlock(){const box=document.getElementById('vfList');if(!box||box.dataset.unlock)return;
box.dataset.unlock='1';
['pointerdown','touchstart','wheel'].forEach(ev=>box.addEventListener(ev,unlockVfSound,{passive:true}))}
function biliCoverHtml(v){return '<div class="vf-cover" data-bvid="'+esc(v.bvid)+'" '
+'style="position:absolute;inset:0;width:100%;height:100%;z-index:5;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;color:#fff;text-align:center;padding:24px;box-sizing:border-box;cursor:pointer;background:linear-gradient(160deg,#fb7299,#7b4dff 60%,#1a1a2e)" '
+'onclick="playBili(this,\\''+esc(v.bvid)+'\\')">'
+(v.cover?'<img src="'+esc(v.cover)+'" alt="" referrerpolicy="no-referrer" onerror="this.remove()" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.85">':'')
+'<div class="vf-playbtn" style="position:relative;z-index:6;width:76px;height:76px;border-radius:50%;background:rgba(251,114,153,.95);display:flex;align-items:center;justify-content:center;font-size:32px;padding-left:6px;color:#fff;box-shadow:0 6px 24px rgba(0,0,0,.45)">▶</div>'
+'<div class="vf-covertitle" style="position:relative;z-index:6;font-size:16px;font-weight:600;line-height:1.5;max-width:88%;color:#fff;text-shadow:0 2px 8px rgba(0,0,0,.6)">'+esc(v.text||'B站视频')+'</div>'
+'<div class="vf-coverhint" style="position:relative;z-index:6;font-size:13px;color:#fff;text-shadow:0 1px 6px rgba(0,0,0,.6)">点一下播放 · B站视频</div></div>'}
async function playBili(el,bvid){unlockVfSound();const wrap=el.parentNode;
if(!wrap||wrap.dataset.loading||wrap.querySelector('video'))return;
wrap.dataset.loading='1';
const hint=el.querySelector('.vf-coverhint');if(hint)hint.textContent='加载中…';
try{const r=await fetch('/api/bili-play?bvid='+encodeURIComponent(bvid),
{headers:{Authorization:'Bearer '+token}});
const d=await r.json().catch(()=>({}));
if(!r.ok||!d.url)throw 0;
if(!wrap.isConnected)return;
wrap.innerHTML='<video src="'+esc(d.url)+'&token='+encodeURIComponent(token)
+'" autoplay controls playsinline preload="auto" style="width:100%;height:100%;object-fit:contain;background:#000"></video>'
+'<div class="vf-bili-fallback"><a href="https://www.bilibili.com/video/'+encodeURIComponent(bvid)
+'" target="_blank" rel="noopener">播放不了，点这里去B站看 ↗</a></div>';
const vid=wrap.querySelector('video');
vid.muted=false;vid.volume=1;
vid.play().catch(()=>{vid.muted=true;vid.play().catch(()=>{})});
vid.onerror=()=>{const f=wrap.querySelector('.vf-bili-fallback');if(f)f.style.display='block'}}
catch(e){delete wrap.dataset.loading;
if(hint)hint.innerHTML='加载失败，<a href="https://www.bilibili.com/video/'+encodeURIComponent(bvid)
+'" target="_blank" rel="noopener" style="color:#fff;text-decoration:underline">点这里去B站看 ↗</a>'}}
async function openVideoFeed(){document.getElementById('videoFeed').style.display='flex';bindVfUnlock();vfQuery='';vfSearchPn=1;vfPn=1+Math.floor(Math.random()*5);syncVfSearchUi();toggleVfSearch(false);const inp=document.getElementById('vfSearchInp');if(inp)inp.value='';await loadVideos()}
function openVideoFeedWith(list){vfVideos=list;vfQuery='';vfSearchPn=1;syncVfSearchUi();
const inp=document.getElementById('vfSearchInp');if(inp)inp.value='';
document.getElementById('videoFeed').style.display='flex';bindVfUnlock();renderVfVideos(true)}
function closeVideoFeed(){document.querySelectorAll('#vfList video').forEach(v=>v.pause());document.querySelectorAll('#vfList iframe').forEach(f=>f.removeAttribute('src'));
if(vfObserver)vfObserver.disconnect();closeVfComments();closeVfPublish();document.getElementById('vfAuthorPage').style.display='none';
document.getElementById('videoFeed').style.display='none'}
function refreshVf(){if(vfLoading)return;if(vfQuery){vfSearchPn=vfSearchPn>=20?1:vfSearchPn+1}
else{vfPn=vfPn>=20?1:vfPn+1}loadVideos(true)}
function toggleVfSearch(force){const row=document.getElementById('vfSearchRow');if(!row)return;
const show=force!==undefined?force:row.style.display==='none';
row.style.display=show?'flex':'none';
if(show)setTimeout(()=>document.getElementById('vfSearchInp').focus(),60);
else if(vfQuery)clearVfSearch()}
function syncVfSearchUi(){const on=!!vfQuery;

document.getElementById('vfSearchClear').style.display=on?'block':'none'}
function searchVf(){const q=document.getElementById('vfSearchInp').value.trim();
if(!q)return clearVfSearch();
vfQuery=q;vfSearchPn=1;syncVfSearchUi();loadVideos()}
function clearVfSearch(){vfQuery='';vfSearchPn=1;
document.getElementById('vfSearchInp').value='';syncVfSearchUi();loadVideos()}
async function loadVideos(isRefresh){if(vfLoading)return;vfLoading=true;
const box=document.getElementById('vfList');
const btn=document.getElementById('vfRefreshBtn');
if(btn){btn.disabled=true;btn.textContent='⏳ 加载中'}
if(!vfVideos.length||isRefresh)box.innerHTML='<div class="vf-empty">加载中…</div>';
let biliOk=true;let failed=false;
try{const api=(vfQuery?('/api/videos/search?q='+encodeURIComponent(vfQuery)+'&pn='+vfSearchPn)
:('/api/videos?pn='+vfPn))+'&_='+Date.now();
const r=await fetch(api,{headers:{Authorization:'Bearer '+token},cache:'no-store'});
if(r.status===401){box.innerHTML='<div class="vf-empty">登录已过期，重新登录后继续刷</div>';handle401();return}
if(!r.ok)throw 0;
const d=await r.json();let list=d.videos||[];biliOk=d.biliOk!==false;
if(!vfQuery){const mine=list.filter(v=>!v.sample);const rest=shuffleVf(list.filter(v=>v.sample));list=mine.concat(rest)}
vfVideos=list}catch(e){failed=true}
vfLoading=false;
if(btn){btn.disabled=false;btn.textContent='🔄 刷新'}
if(failed){vfToast('刷新失败，检查网络再试');if(!vfVideos.length){renderVfVideos(false)}else{renderVfVideos(true)}return}
renderVfVideos(biliOk);
if(isRefresh)vfToast(vfQuery?'已刷新':'已刷新新视频')}
function renderVfVideos(biliOk){const box=document.getElementById('vfList');
if(!vfVideos.length){box.innerHTML=vfQuery
?'<div class="vf-empty">🔍<br>没搜到「'+esc(vfQuery)+'」相关视频'
+(biliOk?'':'<br><span style="font-size:13px">B站搜索暂时不可用，只搜了本地</span>')
+'<button onclick="clearVfSearch()">回热门流</button></div>'
:'<div class="vf-empty">🎬<br>还没有视频<br>发布第一个视频，让朋友刷到你<button onclick="openVfPublish()">发布视频</button></div>';return}
box.innerHTML=vfVideos.map(v=>'<div class="vf-item" data-id="'+v.id+'">'
+(v.type==='bilibili'?'<div class="vf-bili-wrap" data-bvid="'+esc(v.bvid)+'" style="position:absolute;inset:0;width:100%;height:100%;z-index:1;background:linear-gradient(160deg,#fb7299,#7b4dff 60%,#1a1a2e)">'+biliCoverHtml(v)+'</div>':'<video src="'+esc(v.url)+'" loop autoplay playsinline preload="auto" onclick="toggleVfPlay(this)"></video>')
+'<div class="vf-info"><div class="vf-author" onclick="openVfAuthor(\\''+v.id+'\\')">'+avHtml(v)+'<span>'+esc(v.nick)+'</span></div>'
+(v.text?'<div class="vf-text">'+esc(v.text)+'</div>':'')
+(v.play?'<div class="vf-play">▶ '+(v.play>=10000?(v.play/10000).toFixed(1)+'万':v.play)+' 播放</div>':'')+'</div>'
+'<div class="vf-actions">'
+'<div class="vf-follow'+(isVfFollowed(v.nick)?' followed':'')+'" id="vfFollow-'+v.id+'" onclick="openVfAuthor(\\''+v.id+'\\')">'+avHtml(v)+'<button class="vf-plus" onclick="event.stopPropagation();toggleVfFollow(this,\\''+v.id+'\\')">'+(isVfFollowed(v.nick)?'✓':'+')+'</button></div>'
+'<button class="vf-act'+(v.liked?' liked':'')+'" id="vfLike-'+v.id+'" onclick="likeVideo(\\''+v.id+'\\')"><span class="vf-ico"><svg viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg></span><span id="vfLikeCount-'+v.id+'">'+fmtVfNum((v.biliLike||0)+v.likes)+'</span></button>'
+'<button class="vf-act" onclick="openVfComments(\\''+v.id+'\\')"><span class="vf-ico"><svg viewBox="0 0 24 24"><path d="M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2z"/></svg></span><span id="vfCCount-'+v.id+'">'+fmtVfNum((v.biliReplyCount||0)+(v.comments||[]).length)+'</span></button>'
+'<button class="vf-act" onclick="shareVideo()"><span class="vf-ico"><svg viewBox="0 0 24 24"><path d="M14 9V5l7 7-7 7v-4.1c-5 0-8.5 1.6-11 5.1 1-5 4-10 11-11z"/></svg></span><span>转发</span></button>'
+(v.mine?'<button class="vf-act" onclick="deleteVideo(\\''+v.id+'\\')"><span class="vf-ico" style="font-size:28px">🗑️</span><span>删除</span></button>':'')
+'</div></div>').join('');
box.scrollTop=0;observeVfVideos();loadVfMetas()}
function fmtVfNum(n){n=Number(n)||0;return n>=10000?(n/10000).toFixed(1).replace(/\.0$/,'')+'万':String(n)}
async function loadVfMetas(){const list=vfVideos.filter(v=>v.type==='bilibili'&&v.bvid).slice(0,30);
for(const v of list){let m=vfMetaCache[v.bvid];
if(m===undefined){try{const r=await fetch('/api/bili-meta?bvid='+encodeURIComponent(v.bvid),{headers:{Authorization:'Bearer '+token}});const d=await r.json();m=d.meta||null}catch(e){m=null}vfMetaCache[v.bvid]=m}
if(!m)continue;if(m.mid)v.mid=m.mid;v.biliLike=m.like||0;v.biliReplies=m.replies||[];v.biliReplyCount=m.replyCount||0;
if(m.owner&&(!v.avatar||v.nick==='哔哩哔哩')){v.nick=m.owner;v.avatar=m.avatar}
const item=document.querySelector('#vfList .vf-item[data-id="'+v.id+'"]');
if(item){const au=item.querySelector('.vf-author');if(au)au.innerHTML=avHtml(v)+'<span>'+esc(v.nick)+'</span>';const fw=item.querySelector('.vf-follow');if(fw){const plus=fw.querySelector('.vf-plus');fw.innerHTML=avHtml(v);if(plus)fw.appendChild(plus)}
const lc=document.getElementById('vfLikeCount-'+v.id);if(lc)lc.textContent=fmtVfNum((v.biliLike||0)+v.likes);
const cc=document.getElementById('vfCCount-'+v.id);if(cc)cc.textContent=fmtVfNum((v.biliReplyCount||0)+(v.comments||[]).length)}}}
function observeVfVideos(){if(vfObserver)vfObserver.disconnect();
vfObserver=new IntersectionObserver(es=>{es.forEach(en=>{const vid=en.target.querySelector('video');
const frame=en.target.querySelector('iframe');
if(en.intersectionRatio>=0.6){vfCurrentId=en.target.dataset.id;
const cover=en.target.querySelector('.vf-cover');
if(cover&&cover.dataset.bvid)playBili(cover,cover.dataset.bvid);
else if(vid){vid.muted=false;vid.volume=1;
vid.play().catch(()=>{vid.muted=true;vid.play().catch(()=>{})})}}
else{if(vid)vid.pause();
const wrap=en.target.querySelector('.vf-bili-wrap');
if(wrap&&(frame||wrap.querySelector('video'))){
const v=vfVideos.find(x=>x.id===en.target.dataset.id);
if(v){delete wrap.dataset.loading;wrap.innerHTML=biliCoverHtml(v)}}}})},{root:document.getElementById('vfList'),threshold:[0.6]});
document.querySelectorAll('#vfList .vf-item').forEach(el=>vfObserver.observe(el))}
function toggleVfPlay(vid){unlockVfSound();if(vid.paused){vid.muted=false;vid.volume=1;vid.play().catch(()=>{vid.muted=true;vid.play().catch(()=>{})})}else vid.pause()}
function vfFollowedSet(){try{return new Set(JSON.parse(localStorage.getItem('vfFollowed')||'[]'))}catch(e){return new Set()}}
function isVfFollowed(n){return vfFollowedSet().has(n)}
function toggleVfFollow(btn,id){const v=vfVideos.find(x=>x.id===id);if(!v)return;const set=vfFollowedSet();
if(set.has(v.nick)){set.delete(v.nick);vfToast('已取消关注 '+v.nick)}else{set.add(v.nick);vfToast('已关注 '+v.nick)}
try{localStorage.setItem('vfFollowed',JSON.stringify([...set]))}catch(e){}
document.querySelectorAll('.vf-follow').forEach(el=>{const vid=el.id.replace('vfFollow-','');const vv=vfVideos.find(x=>x.id===vid);
if(vv&&vv.nick===v.nick){el.classList.toggle('followed',set.has(v.nick));const b=el.querySelector('.vf-plus');if(b)b.textContent=set.has(v.nick)?'✓':'+'}})}
function syncVfFollow(nick){const on=isVfFollowed(nick);
document.querySelectorAll('.vf-follow').forEach(el=>{const vid=el.id.replace('vfFollow-','');const vv=vfVideos.find(x=>x.id===vid);
if(vv&&vv.nick===nick){el.classList.toggle('followed',on);const b=el.querySelector('.vf-plus');if(b)b.textContent=on?'✓':'+'}});
const ab=document.getElementById('vfAuthorFollowBtn');
if(ab&&vfAuthorNick===nick){ab.classList.toggle('followed',on);ab.textContent=on?'✓ 已关注':'＋ 关注'}}
let vfAuthorNick='';let vfAuthorWorks=[];
async function openVfAuthor(id){const v=vfVideos.find(x=>x.id===id);if(!v)return;
document.querySelectorAll('#vfList video').forEach(x=>x.pause());
vfAuthorNick=v.nick;vfAuthorWorks=[];
const page=document.getElementById('vfAuthorPage');page.style.display='flex';page.scrollTop=0;
renderVfAuthor({nick:v.nick,avatar:v.avatar,sign:'加载中…',fans:0,following:0,likeNum:0,works:[]},true);
const isBili=v.type==='bilibili'&&v.sample;
const api=isBili?('/api/bili-author?'+(v.mid?('mid='+v.mid):('bvid='+encodeURIComponent(v.bvid||''))))
:('/api/bili-author?nick='+encodeURIComponent(v.nick));
try{const r=await fetch(api,{headers:{Authorization:'Bearer '+token}});const d=await r.json();
if(vfAuthorNick!==v.nick)return;
if(d.ok&&d.author){vfAuthorNick=d.author.nick||v.nick;renderVfAuthor(d.author)}
else renderVfAuthor({nick:v.nick,avatar:v.avatar,sign:isBili?'B站UP主（资料暂时拉不到）':'飞聊用户',fans:0,following:0,likeNum:0,works:[v]})}
catch(e){if(vfAuthorNick===v.nick)renderVfAuthor({nick:v.nick,avatar:v.avatar,sign:'资料加载失败',fans:0,following:0,likeNum:0,works:[v]})}}
function renderVfAuthor(a,loading){vfAuthorWorks=(a.works||[]).map(w=>Object.assign({likes:0,comments:[]},w));
const on=isVfFollowed(a.nick);
document.getElementById('vfAuthorBody').innerHTML='<div class="va-row">'+avHtml(a)
+'<div style="flex:1;min-width:0"><div class="va-nick">'+esc(a.nick)+'</div>'
+(a.sign?'<div class="va-sign">'+esc(a.sign)+'</div>':'')+'</div></div>'
+'<div class="va-stats"><div><b>'+fmtVfNum(a.likeNum)+'</b><span>获赞</span></div>'
+'<div><b>'+fmtVfNum(a.following)+'</b><span>关注</span></div>'
+'<div><b>'+fmtVfNum(a.fans)+'</b><span>粉丝</span></div></div>'
+'<button class="va-follow'+(on?' followed':'')+'" id="vfAuthorFollowBtn" onclick="toggleVfAuthorFollow()">'+(on?'✓ 已关注':'＋ 关注')+'</button>';
document.getElementById('vfAuthorWorksTitle').textContent='作品'+(a.archiveCount?' · '+fmtVfNum(a.archiveCount):'');
const box=document.getElementById('vfAuthorWorks');
if(loading){box.innerHTML='<div class="va-empty">加载中…</div>';return}
if(!vfAuthorWorks.length){box.innerHTML='<div class="va-empty">还没有作品</div>';return}
box.innerHTML='<div class="va-grid">'+vfAuthorWorks.map((w,i)=>'<div class="va-work" onclick="playVfAuthorWork('+i+')">'
+(w.cover?'<img src="'+esc(w.cover)+'" alt="" referrerpolicy="no-referrer" onerror="this.remove()">'
:(w.url?'<video src="'+esc(w.url)+'" muted playsinline preload="metadata"></video>':''))
+'<span class="va-play">▶ '+fmtVfNum(w.play||0)+'</span></div>').join('')+'</div>'}
function toggleVfAuthorFollow(){if(!vfAuthorNick)return;const set=vfFollowedSet();
if(set.has(vfAuthorNick)){set.delete(vfAuthorNick);vfToast('已取消关注 '+vfAuthorNick)}
else{set.add(vfAuthorNick);vfToast('已关注 '+vfAuthorNick)}
try{localStorage.setItem('vfFollowed',JSON.stringify([...set]))}catch(e){}
syncVfFollow(vfAuthorNick)}
function closeVfAuthor(){document.getElementById('vfAuthorPage').style.display='none';
const cur=document.querySelector('#vfList .vf-item[data-id="'+vfCurrentId+'"]');
if(cur){const cover=cur.querySelector('.vf-cover');const vid=cur.querySelector('video');
if(cover&&cover.dataset.bvid)playBili(cover,cover.dataset.bvid);
else if(vid){vid.muted=false;vid.volume=1;vid.play().catch(()=>{vid.muted=true;vid.play().catch(()=>{})})}}}
function playVfAuthorWork(i){const w=vfAuthorWorks[i];if(!w)return;
const list=vfAuthorWorks.slice(i).concat(vfAuthorWorks.slice(0,i));
document.getElementById('vfAuthorPage').style.display='none';
openVideoFeedWith(list)}
async function likeVideo(id){const d=await post('/api/videos',{action:'like',id});
if(!d.ok)return;const v=vfVideos.find(x=>x.id===id);if(v){v.likes=d.likes;v.liked=d.liked}
const btn=document.getElementById('vfLike-'+id);
if(btn){btn.classList.toggle('liked',!!d.liked);if(d.liked){btn.classList.remove('pop');void btn.offsetWidth;btn.classList.add('pop')}
btn.innerHTML='<span class="vf-ico"><svg viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg></span><span id="vfLikeCount-'+id+'">'+fmtVfNum(((v&&v.biliLike)||0)+d.likes)+'</span>'}}
function openVfComments(id){vfCurrentId=id;renderVfComments();loadVfMetas().then(()=>{if(vfCurrentId===id)renderVfComments()});
document.getElementById('vfComments').style.display='flex';
setTimeout(()=>document.getElementById('vfCInput').focus(),80)}
function closeVfComments(){document.getElementById('vfComments').style.display='none'}
function renderVfComments(){const v=vfVideos.find(x=>x.id===vfCurrentId);
const cs=v?(v.comments||[]):[];const bili=v?(v.biliReplies||[]):[];
const total=(v&&v.biliReplyCount?v.biliReplyCount:bili.length)+cs.length;
document.getElementById('vfCTitle').textContent=fmtVfNum(total)+' 条评论';
let h='';
if(bili.length)h+='<div style="padding:10px 16px 4px;font-weight:700;color:#fb7299">🔥 B站热门评论（只读）</div>'
+bili.map(c=>'<div class="vf-comment">'+avHtml(c)+'<div><b>'+esc(c.nick)+'</b> <span style="color:#999;font-size:12px">❤️ '+fmtVfNum(c.like)+'</span><p>'+esc(c.text)+'</p></div></div>').join('');
h+='<div style="padding:12px 16px 4px;font-weight:700">💬 飞聊评论（可发）</div>'
+(cs.length?cs.map(c=>'<div class="vf-comment">'+avHtml(c)+'<div><b>'+esc(c.nick)+'</b><p>'+esc(c.text)+'</p></div></div>').join('')
:'<div class="empty">还没有飞聊评论，来抢沙发</div>');
document.getElementById('vfCList').innerHTML=h;
const cnt=document.getElementById('vfCCount-'+vfCurrentId);if(cnt)cnt.textContent=fmtVfNum(total)}
async function sendVfComment(){const inp=document.getElementById('vfCInput');
const t=inp.value.trim();if(!t)return;inp.value='';
const d=await post('/api/videos',{action:'comment',id:vfCurrentId,text:t});
if(!d.ok){inp.value=t;return}
const v=vfVideos.find(x=>x.id===vfCurrentId);if(v)v.comments=d.comments||[];
renderVfComments()}
async function deleteVideo(id){if(!await wxConfirm('删除这个视频？'))return;
const d=await post('/api/videos',{action:'delete',id});if(d.ok)loadVideos()}
function shareVideo(){const link='https://lh8.cc.cd';
if(navigator.share){navigator.share({title:'飞聊视频号',text:'来飞聊刷视频',url:link}).catch(()=>{})}
else if(navigator.clipboard){navigator.clipboard.writeText(link).then(()=>alert('链接已复制：'+link+'\\n发给朋友就能一起刷视频号'))}
else alert('复制这个链接发给朋友：'+link)}
function openVfPublish(){document.getElementById('vfPublish').style.display='flex'}
function closeVfPublish(){document.getElementById('vfPublish').style.display='none';
const pv=document.getElementById('vfPreview');pv.pause();pv.removeAttribute('src');pv.style.display='none';
document.getElementById('vfPick').style.display='block';
document.getElementById('vfText').value='';vfFileData=''}
async function vfFileChosen(inp){const f=inp.files[0];inp.value='';if(!f)return;
if(f.size>8*1024*1024)return alert('视频不能超过 8MB，选个短一点的');
vfFileData=await fileToDataUrl(f);
const pv=document.getElementById('vfPreview');pv.src=vfFileData;pv.style.display='block';
document.getElementById('vfPick').style.display='none'}
async function submitVfBili(){const inp=document.getElementById('vfBvid');
const val=inp.value.trim();if(!val)return alert('粘贴B站视频链接或BV号');
const d=await post('/api/videos',{type:'bilibili',bvid:val,text:document.getElementById('vfText').value.trim()});
if(d.ok){inp.value='';closeVfPublish();loadVideos();alert('发布成功，排在视频号最前面')}}
async function submitVfPublish(){if(!vfFileData)return alert('先选择视频');
const btn=document.getElementById('vfSendBtn');btn.disabled=true;btn.textContent='发表中…';
const d=await post('/api/videos',{text:document.getElementById('vfText').value.trim(),media:vfFileData});
btn.disabled=false;btn.textContent='发表';
if(d.ok){closeVfPublish();loadVideos();alert('发布成功，排在视频号最前面')}}
// 管理员
let adminPw=sessionStorage.getItem('adminPw')||'';
let admRole=sessionStorage.getItem('admRole')||'admin';
let admMod='overview',admCache={};
const ADM_MODS=[['overview','📊 概览'],['users','👥 用户'],['messages','💬 消息'],['rooms','👨‍👩‍👧 群聊'],['moments','🌈 朋友圈'],['announce','📢 公告'],['settings','⚙️ 设置'],['data','💾 数据']];
function openAdmin(){if(adminPw){document.getElementById('admin').style.display='block';renderAdmin();return}
document.getElementById('adminPwErr').textContent='';
document.getElementById('adminPwInp').value='';
document.getElementById('adminPwBox').style.display='flex';
setTimeout(()=>document.getElementById('adminPwInp').focus(),50)}
async function submitAdminPw(){const pw=document.getElementById('adminPwInp').value.trim();
const err=document.getElementById('adminPwErr');
if(!pw){err.textContent='请输入管理员密码';return}
err.textContent='验证中…';
try{const r=await fetch('/api/admin/overview',{method:'POST',headers:{'Content-Type':'application/json'},
body:JSON.stringify({password:pw,login:true})});
if(!r.ok){err.textContent='管理员密码不对';return}
const ld=await r.json().catch(()=>({}));admRole=ld.role||'admin';sessionStorage.setItem('admRole',admRole);
adminPw=pw;sessionStorage.setItem('adminPw',pw);admMod='overview';
closeModal('adminPwBox');
document.getElementById('admin').style.display='block';renderAdmin()
}catch(e){err.textContent='网络错误，请重试'}}
function closeAdmin(){document.getElementById('admin').style.display='none';loadAuthConfig();load()}
function adminLogout(){adminPw='';admRole='admin';sessionStorage.removeItem('adminPw');sessionStorage.removeItem('admRole');closeAdmin()}
async function adminApi(action,extra){const r=await fetch('/api/admin/'+action,{method:'POST',headers:{'Content-Type':'application/json'},
body:JSON.stringify(Object.assign({password:adminPw},extra||{}))});
const d=await r.json().catch(()=>({}));if(d.role){admRole=d.role;sessionStorage.setItem('admRole',admRole)}
if(!r.ok){alert(d.error||'失败');if(r.status===401){adminPw='';sessionStorage.removeItem('adminPw');
document.getElementById('adminBody').innerHTML='<div class="adm-box">管理员密码不对。<br><br><button class="adm-btn" onclick="openAdmin()">重新输入</button></div>'}}
return d}
function admTime(ts){return ts?new Date(ts).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'—'}
function admDur(sec){sec=Math.round(sec||0);if(sec<60)return sec+'秒';const m=Math.floor(sec/60);if(m<60)return m+'分钟';
const h=Math.floor(m/60);if(h<24)return h+'小时'+(m%60?m%60+'分':'');return Math.floor(h/24)+'天'+(h%24?h%24+'小时':'')}
function admNav(){const mods=admRole==='viewer'?ADM_MODS.filter(m=>m[0]==='overview'||m[0]==='users'):ADM_MODS;
document.getElementById('admNav').innerHTML=mods.map(m=>
'<button class="'+(admMod===m[0]?'on':'')+'" onclick="admGo(\\''+m[0]+'\\')">'+m[1]+'</button>').join('')}
function admGo(m){admMod=m;renderAdmin()}
async function renderAdmin(){if(admRole==='viewer'&&admMod!=='overview'&&admMod!=='users')admMod='overview';admNav();
const box=document.getElementById('adminBody');box.innerHTML='<div class="adm-box">加载中…</div>';
if(admMod==='overview')return admOverview(box);
if(admMod==='users')return admUsers(box);
if(admMod==='messages')return admMessages(box);
if(admMod==='rooms')return admRooms(box);
if(admMod==='moments')return admMoments(box);
if(admMod==='announce')return admAnnounce(box);
if(admMod==='settings')return admSettings(box);
if(admMod==='data')return admData(box)}
function admChart(title,days,key,cls){const max=Math.max(1,...days.map(d=>d[key]));
return '<div class="adm-box"><h3>'+title+'</h3><div class="adm-chart">'+days.map(d=>
'<div class="adm-bar '+cls+'"><b>'+d[key]+'</b><i style="height:'+Math.round(d[key]/max*70)+'%"></i><span>'+d.label+'</span></div>').join('')+'</div></div>'}
async function admOverview(box){const d=await adminApi('overview');if(!d.ok)return;
const c=d.counts;
box.innerHTML='<div class="adm-cards">'+
(admRole==='viewer'
?[['注册用户',c.users],['今日注册',c.todayRegister],['消息总数',c.messages],['今日消息',c.todayMessages],
['在线人数',c.online],['总在线时长',admDur(c.totalOnlineSec)],['平均每人',admDur(c.avgOnlineSec)]]
:[['注册用户',c.users],['今日注册',c.todayRegister],['消息总数',c.messages],['今日消息',c.todayMessages],
['群聊',c.rooms],['朋友圈',c.moments],['在线人数',c.online],['封禁账号',c.banned],
['总在线时长',admDur(c.totalOnlineSec)],['平均每人',admDur(c.avgOnlineSec)]]).map(x=>
'<div class="adm-card"><div class="n">'+x[1]+'</div><div class="t">'+x[0]+'</div></div>').join('')+'</div>'+
admChart('近7天注册',d.days,'registers','')+admChart('近7天消息',d.days,'messages','blue')+
'<div class="adm-box"><h3>最近注册用户</h3>'+(d.recentUsers.map(u=>
'<div class="adm-row"><div class="grow"><b>'+esc(u.nick)+'</b> <span class="adm-sub">'+(admRole==='viewer'?'累计在线 '+admDur(u.totalOnlineSec):esc(u.contact))+'</span></div><span class="adm-sub">'+admTime(u.created)+'</span></div>').join('')||'暂无')+'</div>'+
(admRole==='viewer'?'<div class="adm-box"><p class="adm-sub">👀 只读模式：只能看注册人数和在线时长，不能操作任何数据。</p></div>'
:'<div class="adm-box"><h3>最近消息</h3>'+(d.recentMessages.map(m=>
'<div class="adm-row"><div class="grow"><b>'+esc(m.nick)+'</b> <span class="adm-tag grey">'+esc(m.roomName)+'</span><br>'+esc(m.text)+'</div><span class="adm-sub">'+admTime(m.ts)+'</span></div>').join('')||'暂无')+'</div>')}
async function admUsers(box){const d=await adminApi('users');if(!d.ok)return;admCache.users=d.users;
if(admRole==='viewer'){box.innerHTML='<div class="adm-box"><h3>用户列表（'+d.users.length+'）· 只读</h3>'+
'<input class="adm-search" id="admUserQ" placeholder="🔍 搜昵称" oninput="admViewerList()">'+
'<div id="admUserList"></div></div>';admViewerList();return}
box.innerHTML='<div class="adm-box"><h3>用户管理（'+d.users.length+'）</h3>'+
'<input class="adm-search" id="admUserQ" placeholder="🔍 搜昵称 / 邮箱 / 手机号" oninput="admUserList()">'+
'<div id="admUserList"></div></div>'+
'<div class="adm-box"><h3>最近登录</h3>'+((d.logins||[]).map(l=>'<div class="adm-row"><div class="grow"><b>'+esc(l.nick)+'</b> <span class="adm-sub">'+esc(l.username)+'</span><br><span class="adm-sub">'+admTime(l.ts)+' · IP '+esc(l.ip||'—')+(l.ipLocation?' · '+esc(l.ipLocation):'')+' · '+esc(l.ua||'')+'</span></div></div>').join('')||'<p class="adm-sub">暂无登录记录</p>')+'</div>'+
'<div class="adm-box"><h3>封禁昵称（旧版）</h3><input class="adm-search" id="banInp" placeholder="要封禁的昵称">'+
'<button class="adm-btn danger" onclick="admBanNick()">封禁昵称</button>'+
'<p class="adm-sub">已封禁：'+(d.bannedNicks.map(b=>esc(b)+' <a href="#" onclick="admUnbanNick(\\''+esc(b)+'\\');return false">解封</a>').join('、')||'无')+'</p></div>';
admUserList()}
function admViewerList(){const q=(document.getElementById('admUserQ').value||'').toLowerCase();
const list=admCache.users.filter(u=>!q||u.nick.toLowerCase().includes(q));
document.getElementById('admUserList').innerHTML=list.map(u=>
'<div class="adm-row"><div class="grow"><b>'+esc(u.nick)+'</b> '+(u.online?'<span class="adm-tag">在线</span>':'<span class="adm-tag grey">离线</span>')+
'<br><span class="adm-sub">注册 '+admTime(u.created)+' · 最后在线 '+admTime(u.lastSeen)+' · 累计在线 '+admDur(u.totalOnlineSec)+'</span></div></div>').join('')
||'<p class="adm-sub">没有匹配的用户</p>'}
function admUserList(){const q=(document.getElementById('admUserQ').value||'').toLowerCase();
const list=admCache.users.filter(u=>!q||(u.nick+' '+u.contact+' '+u.username).toLowerCase().includes(q));
document.getElementById('admUserList').innerHTML=list.map(u=>
'<div class="adm-row"><div class="grow"><b>'+esc(u.nick)+'</b> '+(u.banned?'<span class="adm-tag red">已封禁</span>':'<span class="adm-tag">正常</span>')+
' <span class="adm-tag grey">'+esc(u.method)+'</span><br><span class="adm-sub">'+esc(u.contact)+' · 注册 '+admTime(u.created)+' · 消息 '+u.msgCount+' 条 · 动态 '+u.momentCount+' 条 · 累计在线 '+admDur(u.totalOnlineSec)+'</span>'
+'<br><span class="adm-sub">IP '+(u.lastIp?esc(u.lastIp):'—')+(u.lastSeenAt?' · 最近登录 '+admTime(u.lastSeenAt):'')+'</span>'
+(u.lastLocation?'<br><span class="adm-sub">📍 GPS精准定位 '+Number(u.lastLocation.lat).toFixed(6)+', '+Number(u.lastLocation.lng).toFixed(6)+'（精度约'+(u.lastLocation.accuracy||'?')+'米，'+admTime(u.lastLocation.ts)+'） <a target="_blank" href="https://uri.amap.com/marker?position='+u.lastLocation.lng+','+u.lastLocation.lat+'&name='+encodeURIComponent(u.nick)+'">在地图查看</a></span>'
:(u.ipLocation?'<br><span class="adm-sub">📍 IP定位（城市级）'+esc(u.ipLocation)+'</span>':''))+'</div>'+
'<button class="adm-btn ghost" onclick="admResetNick(\\''+esc(u.username)+'\\')">改昵称</button>'+
'<button class="adm-btn '+(u.banned?'':'danger')+'" onclick="admBanUser(\\''+esc(u.username)+'\\','+(u.banned?'false':'true')+')">'+(u.banned?'解封':'封禁')+'</button>'+
'<button class="adm-btn danger" onclick="admDelUser(\\''+esc(u.username)+'\\',\\''+esc(u.nick)+'\\')">删除</button></div>').join('')||'<p class="adm-sub">没有匹配的用户</p>'}
async function admBanUser(u,ban){await adminApi(ban?'banAccount':'unbanAccount',{username:u});renderAdmin()}
async function admDelUser(u,nick){if(!await wxConfirm('确定删除账号「'+nick+'」？该用户将无法登录（历史消息保留）。'))return;
await adminApi('deleteAccount',{username:u});renderAdmin()}
async function admResetNick(u){const n=await wxPrompt('输入新昵称');if(!n)return;
const d=await adminApi('resetNick',{username:u,nick:n.trim()});if(d.ok)renderAdmin()}
async function admBanNick(){const n=document.getElementById('banInp').value.trim();if(!n)return;
await adminApi('ban',{nick:n});renderAdmin()}
async function admUnbanNick(n){await adminApi('unban',{nick:n});renderAdmin()}
async function admMessages(box){const d=await adminApi('messages');if(!d.ok)return;admCache.msgs=d.messages;admCache.rooms=d.rooms;
box.innerHTML='<div class="adm-box"><h3>消息管理（'+d.messages.length+'）</h3>'+
'<input class="adm-search" id="admMsgQ" placeholder="🔍 搜关键词 / 发送者" oninput="admMsgList()">'+
'<div style="display:flex;gap:8px;margin-bottom:8px;flex-wrap:wrap"><select id="admClearRoom" class="adm-search" style="flex:1;width:auto;margin:0">'+
d.rooms.map(r=>'<option value="'+esc(r.id)+'">'+esc(r.name)+'</option>').join('')+'</select>'+
'<button class="adm-btn danger" onclick="admClearRoom()">清空该群消息</button>'+
'<button class="adm-btn danger" onclick="admClearAll()">清空全部</button></div>'+
'<div id="admMsgList"></div></div>';
admMsgList()}
function admMsgList(){const q=(document.getElementById('admMsgQ').value||'').toLowerCase();
const list=admCache.msgs.filter(m=>!q||(m.text+' '+m.nick+' '+m.roomName).toLowerCase().includes(q)).slice(0,300);
document.getElementById('admMsgList').innerHTML=list.map(m=>
'<div class="adm-row"><div class="grow"><b>'+esc(m.nick)+'</b> <span class="adm-tag grey">'+esc(m.roomName)+'</span><br>'+esc(m.text)+
'<br><span class="adm-sub">'+admTime(m.ts)+'</span></div>'+
'<button class="adm-btn danger" onclick="admDelMsg('+m.id+')">删除</button></div>').join('')||'<p class="adm-sub">没有匹配的消息</p>'}
async function admDelMsg(id){if(!await wxConfirm('删除这条消息？'))return;await adminApi('delete',{id});renderAdmin()}
async function admClearRoom(){const sel=document.getElementById('admClearRoom');
if(!await wxConfirm('确定清空「'+sel.options[sel.selectedIndex].text+'」的全部消息？'))return;
await adminApi('clearRoom',{room:sel.value});renderAdmin()}
async function admClearAll(){if(!await wxConfirm('确定清空全部消息？'))return;await adminApi('clear');renderAdmin()}
async function admRooms(box){const d=await adminApi('rooms');if(!d.ok)return;
box.innerHTML='<div class="adm-box"><h3>群聊管理（'+d.rooms.length+'）</h3>'+d.rooms.map(r=>
'<div class="adm-row"><div class="grow"><b>'+esc(r.name)+'</b> '+(r.type==='dm'?'<span class="adm-tag grey">私聊</span>':'')+
'<br><span class="adm-sub">成员 '+r.memberCount+' · 消息 '+r.msgCount+' 条 · 创建 '+admTime(r.ts)+'</span></div>'+
(r.type!=='dm'?'<button class="adm-btn ghost" onclick="admRenameRoom(\\''+esc(r.id)+'\\',\\''+esc(r.name)+'\\')">改名</button>':'')+
'<button class="adm-btn ghost" onclick="admClearRoomById(\\''+esc(r.id)+'\\',\\''+esc(r.name)+'\\')">清空消息</button>'+
(r.id!=='hall'?'<button class="adm-btn danger" onclick="admDelRoom(\\''+esc(r.id)+'\\',\\''+esc(r.name)+'\\')">删群</button>':'')+
'</div>').join('')+'</div>'}
async function admRenameRoom(id,old){const n=await wxPrompt('新群名',old);if(!n)return;
const d=await adminApi('renameRoom',{room:id,name:n.trim()});if(d.ok)renderAdmin()}
async function admClearRoomById(id,name){if(!await wxConfirm('确定清空「'+name+'」的全部消息？'))return;
await adminApi('clearRoom',{room:id});renderAdmin()}
async function admDelRoom(id,name){if(!await wxConfirm('确定删除群「'+name+'」？群内消息一并删除。'))return;
await adminApi('deleteRoom',{room:id});renderAdmin()}
async function admMoments(box){const d=await adminApi('moments');if(!d.ok)return;
box.innerHTML='<div class="adm-box"><h3>朋友圈管理（'+d.moments.length+'）</h3>'+(d.moments.map(mo=>
'<div class="adm-row"><div class="grow"><b>'+esc(mo.nick)+'</b> <span class="adm-sub">'+admTime(mo.ts)+' · ❤️ '+(mo.likes||[]).length+'</span><br>'+
esc(mo.text||'[图片]')+(mo.comments||[]).map((c,i)=>
'<br><span class="adm-sub">💬 '+esc(c.nick)+'：'+esc(c.text)+' <a href="#" onclick="admDelComment('+mo.id+','+i+');return false">删评论</a></span>').join('')+
'</div><button class="adm-btn danger" onclick="admDelMoment('+mo.id+')">删动态</button></div>').join('')||'<p class="adm-sub">暂无动态</p>')+'</div>'}
async function admDelMoment(id){if(!await wxConfirm('删除这条动态？'))return;await adminApi('deleteMoment',{id});renderAdmin()}
async function admDelComment(id,idx){if(!await wxConfirm('删除这条评论？'))return;await adminApi('deleteComment',{id,index:idx});renderAdmin()}
async function admAnnounce(box){const d=await adminApi('settings');if(!d.ok)return;
box.innerHTML='<div class="adm-box"><h3>公告管理</h3>'+
'<p class="adm-sub">当前公告：'+(esc(d.announcement)||'（无）')+'</p>'+
'<textarea class="adm-search" id="annInp" rows="3" placeholder="输入公告内容">'+esc(d.announcement)+'</textarea>'+
'<button class="adm-btn" onclick="admSetAnn()">发布 / 修改公告</button> '+
'<button class="adm-btn ghost" onclick="admClearAnn()">清除公告</button></div>'}
async function admSetAnn(){await adminApi('announce',{text:document.getElementById('annInp').value});alert('公告已发布');renderAdmin()}
async function admClearAnn(){await adminApi('announce',{text:''});alert('公告已清除');renderAdmin()}
function admSwitch(key,on,label,desc){return '<div class="adm-row"><div class="grow"><b>'+label+'</b><br><span class="adm-sub">'+desc+'</span></div>'+
'<button class="adm-switch '+(on?'on':'')+'" onclick="admToggle(\\''+key+'\\','+(!on)+')"></button></div>'}
async function admSettings(box){const d=await adminApi('settings');if(!d.ok)return;const st=d.settings;
box.innerHTML='<div class="adm-box"><h3>系统设置</h3>'+
admSwitch('googleLogin',st.googleLogin,'谷歌登录','关闭后登录页隐藏谷歌按钮，接口拦截')+
admSwitch('githubLogin',st.githubLogin,'GitHub 登录','关闭后登录页隐藏 GitHub 按钮，接口拦截')+
admSwitch('passwordLogin',st.passwordLogin,'密码登录','关闭后隐藏密码登录切换，只能用验证码/第三方登录')+
admSwitch('phoneLogin',st.phoneLogin,'手机号注册/登录','关闭后不能用手机号注册或登录（邮箱/用户名不受影响）')+
admSwitch('register',st.register,'开放注册','关闭后不能注册新账号（谷歌/GitHub新用户也不行，已有账号可登录）')+
admSwitch('emailCode',st.emailCode,'邮箱验证码登录','关闭后隐藏验证码登录，邮箱注册不用验证码')+
admSwitch('captcha',st.captcha,'防人机滑块','关闭后获取邮箱验证码不再需要图片滑块验证')+
admSwitch('maintenance',st.maintenance,'维护模式','打开后普通用户看到维护提示，管理员可从入口进入后台')+
'</div><div class="adm-box"><h3>站点名称</h3>'+
'<input class="adm-search" id="siteNameInp" value="'+esc(st.siteName)+'" maxlength="20">'+
'<button class="adm-btn" onclick="admSetSiteName()">保存名称</button></div>'+
'<div class="adm-box"><h3>修改管理员密码</h3>'+
'<input class="adm-search" id="pwInp" type="password" placeholder="新密码">'+
'<button class="adm-btn" onclick="admSetPw()">修改密码</button></div>'+
'<div class="adm-box"><h3>👀 只读账号（只能看注册数和在线时长）</h3>'+
'<p class="adm-sub">状态：'+(d.viewerEnabled?'<b style="color:#07c160">已启用</b>':'<b style="color:#fa5151">已关闭</b>')+
(d.viewerHasPassword?'':'（还没设密码）')+'。把只读密码发给别人，对方登录后台只能看概览和用户列表，改不了任何东西。</p>'+
'<input class="adm-search" id="viewerPwInp" type="text" placeholder="新的只读密码，如 look888">'+
'<button class="adm-btn" onclick="admSetViewerPw()">保存只读密码</button> '+
(d.viewerEnabled?'<button class="adm-btn danger" onclick="admSetViewerEnabled(false)">一键关闭（立即失效）</button>'
:'<button class="adm-btn" onclick="admSetViewerEnabled(true)">启用只读账号</button>')+
'<h3 style="margin-top:16px">只读账号最近登录</h3>'+
((d.viewerLoginLog||[]).map(l=>'<div class="adm-row"><div class="grow"><span class="adm-sub">'+admTime(l.ts)+' · IP '+esc(l.ip||'—')+' · '+esc(l.ua||'')+'</span></div></div>').join('')
||'<p class="adm-sub">暂无登录记录</p>')+'</div>'}
async function admToggle(key,on){if(key==='maintenance'&&on&&!await wxConfirm('打开维护模式后普通用户将不能聊天，确定？'))return;
const d=await adminApi('setSettings',{key,value:on});if(d.ok){renderAdmin();loadAuthConfig()}}
async function admSetSiteName(){const n=document.getElementById('siteNameInp').value.trim();if(!n)return;
const d=await adminApi('setSettings',{key:'siteName',value:n});if(d.ok){alert('已保存');loadAuthConfig();renderAdmin()}}
async function admSetPw(){const p=document.getElementById('pwInp').value.trim();if(!p)return;
const d=await adminApi('setPassword',{newPassword:p});if(d.ok){adminPw=p;sessionStorage.setItem('adminPw',p);alert('密码已修改')}}
async function admSetViewerPw(){const p=document.getElementById('viewerPwInp').value.trim();
if(!p)return alert('先输入只读密码');const d=await adminApi('setViewerPassword',{newPassword:p});
if(d.ok){alert('只读密码已保存：'+p);renderAdmin()}}
async function admSetViewerEnabled(on){if(!on&&!await wxConfirm('关闭后只读密码立即失效，对方再也进不去。确定？'))return;
const d=await adminApi('setViewerEnabled',{enabled:on});
if(d.ok){alert(on?'只读账号已启用':'只读账号已关闭，立即失效');renderAdmin()}}
function admData(box){box.innerHTML='<div class="adm-box"><h3>数据导出</h3>'+
'<p class="adm-sub">导出全部数据（用户、消息、群、朋友圈、设置）为 JSON 文件。文件含账号密码哈希和管理员密码，请妥善保管，不要发给别人。</p>'+
'<button class="adm-btn" onclick="admExport()">⬇️ 导出全部数据 JSON</button></div>'+
'<div class="adm-box"><h3>数据导入恢复</h3>'+
'<p class="adm-sub">上传之前导出的 JSON，将覆盖现有全部数据（导入后所有用户需重新登录）。操作前建议先导出一份当前数据。</p>'+
'<input type="file" id="admImportFile" accept=".json,application/json" style="margin-bottom:10px"><br>'+
'<button class="adm-btn danger" onclick="admImport()">⬆️ 导入并覆盖恢复</button></div>'}
async function admExport(){const d=await adminApi('export');if(!d.ok)return;
const blob=new Blob([JSON.stringify(d.data,null,2)],{type:'application/json'});
const a=document.createElement('a');a.href=URL.createObjectURL(blob);
a.download='feiliao-backup-'+new Date().toISOString().slice(0,10)+'.json';a.click();
setTimeout(()=>URL.revokeObjectURL(a.href),3000);alert('已导出')}
async function admImport(){const f=document.getElementById('admImportFile').files[0];
if(!f)return alert('先选择要导入的 JSON 文件');
if(!await wxConfirm('确定导入并覆盖现有全部数据？此操作不可撤销！'))return;
if(!await wxConfirm('再次确认：现有用户、消息将被文件内容替换。'))return;
let data;try{data=JSON.parse(await f.text())}catch(e){return alert('文件不是有效的 JSON')}
const d=await adminApi('import',{data});
if(d.ok){alert('导入恢复成功');loadAuthConfig();renderAdmin()}}
load();setInterval(()=>{if(!document.hidden)load()},4000);


// ===== 音乐 =====
let muList=[],muIdx=-1,muAudio=null,muMode='hot';
function muFmt(sec){sec=Math.round(sec||0);const m=Math.floor(sec/60),x=sec%60;return m+':'+(x<10?'0':'')+x}
function muEnsureAudio(){if(muAudio)return muAudio;muAudio=new Audio();muAudio.preload='auto';
muAudio.addEventListener('timeupdate',()=>{const f=document.getElementById('muProgFill');if(f&&muAudio.duration)f.style.width=(muAudio.currentTime/muAudio.duration*100)+'%'});
muAudio.addEventListener('ended',()=>muStep(1));
muAudio.addEventListener('play',muSyncBar);muAudio.addEventListener('pause',muSyncBar);
muAudio.addEventListener('error',()=>{if(muIdx>=0)alert('这首播放失败，换一首试试')});
return muAudio}
function openMusic(){openSubPage('音乐',box=>{
box.innerHTML='<div class="mu-hero"><h2>🎵 飞聊音乐</h2><p>热门推荐 · 搜索歌曲 · 完整播放 · 来源 Audius</p></div>'
+'<div class="mu-search"><input id="muInp" placeholder="搜歌名 / 歌手" enterkeyhint="search" onkeydown="if(event.key===\\'Enter\\')muSearch()"><button onclick="muSearch()">搜索</button></div>'
+'<div class="mu-sec" id="muSec">🔥 热门推荐</div><div class="mu-list" id="muListBox"><div class="mu-empty">加载中…</div></div>';
muLoadHot()})}
function muRender(){const box=document.getElementById('muListBox');if(!box)return;
if(!muList.length){box.innerHTML='<div class="mu-empty">没找到歌曲<br>换个关键词试试</div>';return}
box.innerHTML=muList.map((s,i)=>'<div class="mu-row'+(i===muIdx?' playing':'')+'" onclick="muPlay('+i+')">'
+(s.cover?'<img class="mu-cover" src="'+esc(s.cover)+'" loading="lazy" alt="">':'<div class="mu-cover"></div>')
+'<div class="mu-meta"><div class="mu-title">'+esc(s.title)+(s.duration?'<span class="mu-badge">'+muFmt(s.duration)+'</span>':'')+'</div>'
+'<div class="mu-sub">'+esc(s.artist)+(s.album?' · '+esc(s.album):'')+'</div></div>'
+'<div class="mu-play">'+(i===muIdx&&muAudio&&!muAudio.paused?'❚❚':'▶')+'</div></div>').join('')}
async function muFetch(path){const r=await fetch(path,{headers:{Authorization:'Bearer '+token}});return r.json()}
async function muLoadHot(){muMode='hot';try{const d=await muFetch('/api/music/hot');
if(d.songs&&d.songs.length){muList=d.songs;muIdx=-1;muRender()}
else{const b=document.getElementById('muListBox');if(b)b.innerHTML='<div class="mu-empty">热门加载失败<br>检查网络后重新进入</div>'}}
catch(e){const b=document.getElementById('muListBox');if(b)b.innerHTML='<div class="mu-empty">热门加载失败<br>检查网络后重新进入</div>'}}
async function muSearch(){const inp=document.getElementById('muInp');const q=inp?inp.value.trim():'';
if(!q){muLoadHot();const sec=document.getElementById('muSec');if(sec)sec.textContent='🔥 热门推荐';return}
const sec=document.getElementById('muSec');if(sec)sec.textContent='搜索「'+q+'」';
const b=document.getElementById('muListBox');if(b)b.innerHTML='<div class="mu-empty">搜索中…</div>';
try{const d=await muFetch('/api/music/search?q='+encodeURIComponent(q));muMode='search';
muList=d.songs||[];muIdx=-1;muRender()}
catch(e){if(b)b.innerHTML='<div class="mu-empty">搜索失败，稍后再试</div>'}}
function muPlay(i){const s=muList[i];if(!s)return;const a=muEnsureAudio();
if(i===muIdx&&a.src){muToggle();return}
muIdx=i;a.src=s.preview;a.play().catch(()=>alert('播放失败，点一下播放键再试'));
muSyncBar();muRender()}
function muToggle(){const a=muEnsureAudio();if(muIdx<0){if(muList.length)muPlay(0);return}
if(a.paused)a.play().catch(()=>{});else a.pause();setTimeout(muSyncBar,60);setTimeout(muRender,60)}
function muStep(d){if(!muList.length)return;const n=(muIdx+d+muList.length)%muList.length;muIdx=-1;muPlay(n)}
function muSeek(ev){const a=muEnsureAudio();if(!a.duration)return;
const r=ev.currentTarget.getBoundingClientRect();a.currentTime=a.duration*Math.min(1,Math.max(0,(ev.clientX-r.left)/r.width))}
function muClose(){if(muAudio){muAudio.pause();muAudio.removeAttribute('src');muAudio.load()}
muIdx=-1;document.getElementById('musicBar').classList.remove('on');muRender()}
function muSyncBar(){const bar=document.getElementById('musicBar');const s=muList[muIdx];
if(!s){bar.classList.remove('on');return}
bar.classList.add('on');
document.getElementById('muBarTitle').textContent=s.title;
document.getElementById('muBarSub').textContent=s.artist+(s.duration?' · '+muFmt(s.duration):'')+' · Audius';
const cov=document.getElementById('muBarCover');if(s.cover&&cov.src!==s.cover)cov.src=s.cover;
const playing=muAudio&&!muAudio.paused;
cov.classList.toggle('spin',!!playing);
document.getElementById('muToggleBtn').textContent=playing?'❚❚':'▶';
if(document.getElementById('muListBox'))muRender()}

// ===== 微信完整界面 =====
let navStack=[];
const ALL_PAGES=['messages','contacts','discover','me','groups','moments','sub','chat'];
function showPage(name){ALL_PAGES.forEach(x=>{const el=document.getElementById('view-'+x);if(el)el.classList.toggle('active',x===name)});
document.body.dataset.view=name;
if(isDesktop()&&(name==='messages'||name==='contacts')&&window._chatOpened){
document.getElementById('view-chat').classList.add('active');
document.body.classList.add('chat-open')}
else if(name!=='chat')document.body.classList.remove('chat-open')}
function setHeader(title,sub){document.getElementById('headerTitle').textContent=title;
document.getElementById('backBtn').style.display=sub?'block':'none';
document.getElementById('dotsBtn').style.display='none'}
function switchTab(t){view=t;navStack=[];showPage(t);
['messages','contacts','discover','me'].forEach(x=>{const tb=document.getElementById('tab-'+x);if(tb)tb.classList.toggle('active',x===t)});
document.getElementById('tabbar').style.display='flex';
setHeader({messages:'飞聊',contacts:'通讯录',discover:'发现',me:''}[t]||'飞聊',false);
renderHeaderSub();renderAll();requestAnimationFrame(moveTabPill)}
function openPage(name,title,parent){navStack.push({name:name,title:title,parent:parent||view,render:null});
view=name;showPage(name);document.getElementById('tabbar').style.display=isDesktop()?'flex':'none';setHeader(title,true);renderHeaderSub();
if(name==='moments')loadMoments();if(name==='groups')renderGroups()}
function openSubPage(title,renderFn,parent){navStack.push({name:'sub',title:title,parent:parent||view,render:renderFn});
view='sub';showPage('sub');document.getElementById('tabbar').style.display=isDesktop()?'flex':'none';setHeader(title,true);renderHeaderSub();
document.getElementById('subBody').innerHTML='';renderFn(document.getElementById('subBody'))}
function navBack(){if(view==='chat'){backToList();return}
const cur=navStack.pop();if(!cur){switchTab('messages');return}
const prev=navStack[navStack.length-1];
if(prev){view=prev.name;showPage(prev.name);setHeader(prev.title,true);
if(prev.render)prev.render(document.getElementById('subBody'));
if(prev.name==='moments')loadMoments()}
else switchTab(cur.parent&&['messages','contacts','discover','me'].includes(cur.parent)?cur.parent:'messages')}
function wxRow(ico,color,label,onclick,val){return '<div class="wx-row" onclick="'+onclick+'"><span class="wx-ico" style="background:'+color+'">'+ico+'</span><span class="wx-label">'+label+'</span>'+(val?'<span class="wx-val">'+val+'</span>':'')+'<span class="wx-arrow">›</span></div>'}
const ICO={
moments:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/></svg>',
video:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/></svg>',
scan:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M4 12h16"/></svg>',
shake:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><rect x="8" y="3" width="8" height="18" rx="2"/><path d="M3 8l2 2M3 16l2-2M21 8l-2 2M21 16l-2-2"/></svg>',
eye:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
search:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg>',
mini:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a13 13 0 010 17M3.5 12h17"/></svg>',
service:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg>',
star:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z"/></svg>',
card:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/></svg>',
emoji:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c1 1.4 2.2 2 3.5 2s2.5-.6 3.5-2"/><circle cx="9" cy="9.5" r=".6" fill="#fff"/><circle cx="15" cy="9.5" r=".6" fill="#fff"/></svg>',
gear:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/></svg>',
phone:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M5 4h4l2 5-2.5 1.5a12 12 0 005 5L15 13l5 2v4a2 2 0 01-2 2A17 17 0 013 6a2 2 0 012-2z"/></svg>',
link:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M10 14a5 5 0 007.1 0l2.4-2.4a5 5 0 00-7.1-7.1L11 5.9M14 10a5 5 0 00-7.1 0L4.5 12.4a5 5 0 007.1 7.1L13 18.1"/></svg>',
install:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M12 3v12M7 10l5 5 5-5M4 21h16"/></svg>',
bg:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M3 17l5-4 4 3 4-4 5 5"/></svg>',
admin:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M10 10v10"/></svg>',
update:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M20 12a8 8 0 10-2.3 5.6M20 12V6m0 6h-6"/></svg>',
person:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
group:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="9" cy="9" r="3.2"/><path d="M2.5 20c1-3.4 3.4-5 6.5-5s5.5 1.6 6.5 5M16 6.5a3.2 3.2 0 010 5.8M18.5 15.4c1.6.7 2.7 2.2 3.2 4.6"/></svg>',
tag:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M3 3h8l10 10-8 8L3 11z"/><circle cx="8" cy="8" r="1.6"/></svg>',
calc:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 15.5h.01M12 15.5h.01M15.5 15.5h.01M8.5 19h.01M12 19h.01M15.5 19h.01"/></svg>',
cal:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
note:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M6 3h9l5 5v13H6z"/><path d="M9 12h7M9 16h7"/></svg>',
qr:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><rect x="4" y="4" width="6" height="6"/><rect x="14" y="4" width="6" height="6"/><rect x="4" y="14" width="6" height="6"/><path d="M14 14h3v3h-3zM20 14v.01M14 20v.01M20 20v.01"/></svg>',
weather:'<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="8" cy="8" r="3.4"/><path d="M7 20h10a4 4 0 000-8 6 6 0 00-11 1.5A3.5 3.5 0 007 20z"/></svg>'};
function placeholderPage(title,icon,desc){openSubPage(title,box=>{box.innerHTML='<div class="sub-empty"><div class="big">'+icon+'</div>'+desc+'</div>'})}
let wxTab='all',wxQuery='',wxSeq=0,wxDebounce=null,wxVideos=[],wxWeb=[],wxUsers=[],wxGroups=[],wxMoments=[],wxFavs=[],wxBiliOk=true,wxWebOk=true,wxMomentsCache=null,wxMomentsTs=0;
const WX_TABS=[['all','全部'],['video','视频'],['web','网页'],['app','应用'],['user','用户'],['group','群聊'],['moment','朋友圈']];
const WX_APPS=[
{name:'计算器',desc:'小程序 · 快速计算',ico:'🧮',kw:'计算器 calculator 算数',fn:()=>openCalc()},
{name:'日历',desc:'小程序 · 查看日期',ico:'📅',kw:'日历 calendar 日期',fn:()=>openCalendar()},
{name:'记事本',desc:'小程序 · 随手记',ico:'📝',kw:'记事本 笔记 notes 备忘',fn:()=>openNotes()},
{name:'二维码生成',desc:'小程序 · 生成二维码',ico:'🔳',kw:'二维码 qr 生成',fn:()=>openQrGen()},
{name:'天气',desc:'小程序 · 看天气',ico:'🌤️',kw:'天气 weather 气温',fn:()=>openWeather()},
{name:'小程序',desc:'飞聊小程序中心',ico:'🧩',kw:'小程序 应用 app',fn:()=>openMini()},
{name:'音乐',desc:'听歌 · 热门推荐',ico:'🎵',kw:'音乐 听歌 歌曲 music',fn:()=>openMusic()},
{name:'视频号',desc:'刷视频 · B站热门',ico:'🎬',kw:'视频号 视频 刷视频 bilibili b站',fn:()=>openVideoFeed()},
{name:'扫一扫',desc:'扫二维码',ico:'📷',kw:'扫一扫 扫码 二维码 相机',fn:()=>openScan()},
{name:'朋友圈',desc:'看朋友动态',ico:'🌈',kw:'朋友圈 动态 moments',fn:()=>openPage('moments','朋友圈','discover')},
{name:'文件传输助手',desc:'手机电脑传文件',ico:'📁',kw:'文件传输助手 传文件 传输',fn:()=>openChat('ft_'+username)},
{name:'设置',desc:'账号与通用设置',ico:'⚙️',kw:'设置 settings 账号',fn:()=>openSettings()},
{name:'我的收藏',desc:'收藏的消息',ico:'⭐',kw:'收藏 favorites',fn:()=>openFavorites()}];
let wxApps=[];
function openSearch(){wxTab='all';wxQuery='';openSubPage('搜一搜',box=>{
box.innerHTML='<div class="wx-search"><span>⌕</span><input id="wxSearchInp" placeholder="搜索视频、网页、应用、用户" enterkeyhint="search" oninput="wxSearchInput(this.value)" onkeydown="if(event.key===\\'Enter\\')wxSearchNow()"></div>'
+'<div class="wx-tabs" id="wxTabs">'+WX_TABS.map(t=>'<button class="wx-tab'+(t[0]===wxTab?' active':'')+'" onclick="wxSetTab(\\''+t[0]+'\\')">'+t[1]+'</button>').join('')+'</div>'
+'<div id="wxSearchRes"></div>';
renderWxSearch();
setTimeout(()=>{const i=document.getElementById('wxSearchInp');if(i)i.focus()},60)})}
function wxSetTab(t){wxTab=t;
document.querySelectorAll('#wxTabs .wx-tab').forEach((el,i)=>el.classList.toggle('active',WX_TABS[i][0]===t));
renderWxSearch()}
function wxSearchInput(v){wxQuery=v.trim();clearTimeout(wxDebounce);
wxDebounce=setTimeout(()=>wxSearchNow(),350)}
function wxHotWord(w){const i=document.getElementById('wxSearchInp');if(i)i.value=w;wxQuery=w;wxSearchNow()}
async function wxSearchNow(){const q=wxQuery;const seq=++wxSeq;
if(!q){wxVideos=[];wxWeb=[];renderWxSearch();return}
const box=document.getElementById('wxSearchRes');
if(box)box.innerHTML='<div class="sub-empty">搜索中…</div>';
const ql=q.toLowerCase();
wxUsers=contacts.filter(c=>(c.nick||'').toLowerCase().includes(ql));
wxGroups=rooms.filter(r=>r.type!=='dm'&&r.type!=='ft'&&(r.name||'').toLowerCase().includes(ql));
wxFavs=favorites.filter(f=>(f.text||'').toLowerCase().includes(ql));
wxApps=WX_APPS.filter(a=>(a.name+' '+a.kw).toLowerCase().includes(ql));
const jobs=[];
jobs.push(fetch('/api/videos/search?q='+encodeURIComponent(q)+'&pn=1',{headers:{Authorization:'Bearer '+token}})
.then(async r=>{if(r.status===401){handle401();return null}return r.json()})
.then(d=>{if(seq!==wxSeq)return;wxVideos=(d&&d.videos)||[];wxBiliOk=!d||d.biliOk!==false})
.catch(()=>{if(seq===wxSeq){wxVideos=[];wxBiliOk=false}}));
jobs.push(fetch('/api/websearch?q='+encodeURIComponent(q),{headers:{Authorization:'Bearer '+token}})
.then(async r=>{if(r.status===401){handle401();return null}return r.json()})
.then(d=>{if(seq!==wxSeq)return;wxWeb=(d&&d.results)||[];wxWebOk=!!(d&&d.ok)})
.catch(()=>{if(seq===wxSeq){wxWeb=[];wxWebOk=false}}));
if(wxMomentsCache&&Date.now()-wxMomentsTs<30000){wxMoments=wxMomentsCache.filter(mo=>((mo.text||'')+' '+(mo.nick||'')).toLowerCase().includes(ql))}
else jobs.push(fetch('/api/moments',{headers:{Authorization:'Bearer '+token}})
.then(r=>r.json()).then(d=>{wxMomentsCache=d.moments||[];wxMomentsTs=Date.now();
if(seq===wxSeq)wxMoments=wxMomentsCache.filter(mo=>((mo.text||'')+' '+(mo.nick||'')).toLowerCase().includes(ql))})
.catch(()=>{if(seq===wxSeq)wxMoments=[]}));
await Promise.all(jobs);
if(seq===wxSeq)renderWxSearch()}
function wxVideoRow(v,i){return '<div class="wx-vrow" onclick="wxOpenVideo('+i+')">'
+'<div class="wx-vthumb">'+(v.cover?'<img src="'+esc(v.cover)+'" alt="" referrerpolicy="no-referrer" onerror="this.remove()">':'▶')+'</div>'
+'<div class="wx-vmain"><div class="wx-vtitle">'+esc(v.text||'视频')+'</div>'
+'<div class="wx-vsub">'+esc(v.nick||'')+(v.type==='bilibili'?' · B站':' · 视频号')
+(v.play?' · ▶ '+(v.play>=10000?(v.play/10000).toFixed(1)+'万':v.play):'')+'</div></div></div>'}
function wxWebRow(w,i){return '<div class="wx-vrow" onclick="wxOpenWeb('+i+')"><div class="wx-vmain">'
+'<div class="wx-webtitle">'+esc(w.title)+'</div>'
+(w.snippet?'<div class="wx-websnip">'+esc(w.snippet)+'</div>':'')
+'<div class="wx-weburl">'+esc(w.url)+'</div></div></div>'}
function wxAppRow(a,i){return '<div class="conv" onclick="wxOpenApp('+i+')">'
+'<div class="av" style="background:#07c160">'+a.ico+'</div>'
+'<div class="convmain"><div class="convname">'+esc(a.name)+'</div>'
+'<div class="convlast">'+esc(a.desc)+'</div></div><span style="color:var(--muted)">›</span></div>'}
function wxUserRow(c,i){return '<div class="conv" onclick="wxOpenUser('+i+')">'+avHtml(c)
+'<div class="convmain"><div class="convname">'+esc(c.nick)+'</div><div class="convlast">用户 · 点进私聊</div></div></div>'}
function wxGroupRow(r,i){return '<div class="conv" onclick="wxOpenGroup('+i+')">'
+'<div class="av" style="background:'+color(r.name)+'">👥</div>'
+'<div class="convmain"><div class="convname">'+esc(r.name)+'</div><div class="convlast">群聊</div></div></div>'}
function wxMomentRow(mo){return '<div class="conv" onclick="openPage(\\'moments\\',\\'朋友圈\\',\\'discover\\')">'+avHtml(mo)
+'<div class="convmain"><div class="convname">'+esc(mo.nick)+'</div>'
+'<div class="convlast">'+esc(mo.text||'[图片]')+'</div></div></div>'}
function wxDirectUrl(q){const t=(q||'').trim();
if(/^https?:\\/\\/[^\\s]+\\.[^\\s]+$/i.test(t))return t;
if(/^[a-z0-9-]+(\\.[a-z0-9-]+)+(\\/[^\\s]*)?$/i.test(t)&&/\\.(com|cn|net|org|io|cc|me|tv|xyz|top|site|online|app|dev|ai|co|uk|jp|kr|ru|de|fr|info|biz)(\\/|$)/i.test(t))return 'https://'+t;
return ''}
function wxSec(title,tab,rows,total){if(!rows)return '';
return '<div class="wx-sec-head"><b>'+title+'</b>'
+(total>3?'<span onclick="wxSetTab(\\''+tab+'\\')">查看全部 ›</span>':'')+'</div>'+rows}
function renderWxSearch(){const box=document.getElementById('wxSearchRes');if(!box)return;
const q=wxQuery;
if(!q){box.innerHTML='<div class="wx-sec-head"><b>热门搜索</b></div><div class="wx-hot">'
+['猫','美食','游戏','音乐','鬼畜','计算器','天气'].map(w=>'<span onclick="wxHotWord(\\''+w+'\\')">'+w+'</span>').join('')
+'</div><div class="sub-empty">搜视频、网页、应用、用户、群聊、朋友圈<br>输入网址可直接访问</div>';return}
const direct=wxDirectUrl(q);
const directRow=direct?'<div class="conv" onclick="wxOpenDirect()"><div class="av" style="background:#576b95">🌐</div>'
+'<div class="convmain"><div class="convname">直接访问</div><div class="convlast">'+esc(direct)+'</div></div><span style="color:var(--muted)">›</span></div>':'';
const vRows=n=>wxVideos.slice(0,n).map((v,i)=>wxVideoRow(v,i)).join('');
const wRows=n=>wxWeb.slice(0,n).map((w,i)=>wxWebRow(w,i)).join('');
const aRows=n=>wxApps.slice(0,n).map((a,i)=>wxAppRow(a,i)).join('');
const uRows=n=>wxUsers.slice(0,n).map((c,i)=>wxUserRow(c,i)).join('');
const gRows=n=>wxGroups.slice(0,n).map((r,i)=>wxGroupRow(r,i)).join('');
const mRows=n=>wxMoments.slice(0,n).map(mo=>wxMomentRow(mo)).join('');
const empty=msg=>'<div class="sub-empty">🔍<br>'+msg+'</div>';
let h='';
if(wxTab==='all'){
h=directRow
+wxSec('应用','app',aRows(3),wxApps.length)
+wxSec('视频','video',vRows(3),wxVideos.length)
+wxSec('网页','web',wRows(3),wxWeb.length)
+wxSec('用户','user',uRows(3),wxUsers.length)
+wxSec('群聊','group',gRows(3),wxGroups.length)
+wxSec('朋友圈','moment',mRows(3),wxMoments.length);
if(!h)h=empty('没有找到「'+esc(q)+'」相关结果');
else if(!wxWebOk)h+='<div class="wx-sec-head"><b>网页搜索暂时不可用</b><span onclick="wxOpenEngine(\\'baidu\\')">去百度搜 ›</span></div>';
}
else if(wxTab==='video'){h=vRows(50)||empty('没搜到「'+esc(q)+'」相关视频'+(wxBiliOk?'':'<br><span style="font-size:13px">B站搜索暂时不可用</span>'))}
else if(wxTab==='web'){h=directRow+wRows(30);
if(!wxWeb.length)h+=empty('网页没搜到结果')
+'<div class="wx-hot"><span onclick="wxOpenEngine(\\'baidu\\')">去百度搜「'+esc(q)+'」</span>'
+'<span onclick="wxOpenEngine(\\'bing\\')">去Bing搜「'+esc(q)+'」</span></div>'}
else if(wxTab==='app'){h=aRows(30)||empty('没搜到「'+esc(q)+'」相关应用')}
else if(wxTab==='user'){h=uRows(50)||empty('没搜到「'+esc(q)+'」相关用户')}
else if(wxTab==='group'){h=gRows(50)||empty('没搜到「'+esc(q)+'」相关群聊')}
else if(wxTab==='moment'){h=mRows(50)
+(wxFavs.length?wxSec('收藏','moment',wxFavs.map(f=>'<div class="conv"><div class="convmain"><div class="convname">'+esc(f.nick)+'</div><div class="convlast">'+esc(f.text)+'</div></div></div>').join(''),wxFavs.length):'');
if(!h)h=empty('朋友圈没搜到「'+esc(q)+'」')}
box.innerHTML=h}
function wxOpenVideo(i){const v=wxVideos[i];if(!v)return;
openVideoFeedWith([v].concat(wxVideos.filter((x,j)=>j!==i)))}
function wxOpenWeb(i){const w=wxWeb[i];if(w)window.open(w.url,'_blank')}
function wxOpenDirect(){const u=wxDirectUrl(wxQuery);if(u)window.open(u,'_blank')}
function wxOpenEngine(name){const q=encodeURIComponent(wxQuery);
window.open(name==='baidu'?('https://www.baidu.com/s?wd='+q):('https://www.bing.com/search?q='+q),'_blank')}
function wxOpenApp(i){const a=wxApps[i];if(a)a.fn()}
function wxOpenUser(i){const c=wxUsers[i];if(c)openDm(c.nick)}
function wxOpenGroup(i){const r=wxGroups[i];if(r)openChat(r.id)}
// 扫一扫
let scanStream=null,scanRAF=0,scanDetector=null;
function scanConstraints(devId){const v={width:{ideal:3840},height:{ideal:2160},aspectRatio:{ideal:16/9},frameRate:{ideal:30}};
if(devId)v.deviceId={exact:devId};else v.facingMode={ideal:'environment'};
return{video:v,audio:false}}
async function applyScanTrack(){try{const tr=scanStream.getVideoTracks()[0];const cap=tr.getCapabilities?tr.getCapabilities():{};
const adv=[];if(cap.focusMode&&cap.focusMode.includes('continuous'))adv.push({focusMode:'continuous'});
if(cap.zoom)adv.push({zoom:cap.zoom.min||1});
if(cap.resizeMode&&cap.resizeMode.includes('crop'))adv.push({resizeMode:'crop'});
if(adv.length)await tr.applyConstraints({advanced:adv})}catch(e){}}
function showScanRes(){try{const v=document.getElementById('scanVideo');const tr=scanStream&&scanStream.getVideoTracks()[0];
const st=tr&&tr.getSettings?tr.getSettings():{};
const w=v.videoWidth||st.width||0,h=v.videoHeight||st.height||0;
document.getElementById('scanRes').textContent=w?(w+'×'+h+(st.frameRate?' · '+Math.round(st.frameRate)+'fps':'')):'';
}catch(e){}}
async function scanTapFocus(ev){if(!scanStream)return;
const box=document.getElementById('scanBox');const r=box.getBoundingClientRect();
const x=(ev.clientX-r.left)/r.width,y=(ev.clientY-r.top)/r.height;
const ring=document.getElementById('scanFocusRing');
ring.style.left=(x*100)+'%';ring.style.top=(y*100)+'%';ring.classList.add('on');
setTimeout(()=>ring.classList.remove('on'),700);
try{const tr=scanStream.getVideoTracks()[0];const cap=tr.getCapabilities?tr.getCapabilities():{};
const adv=[];
if(cap.pointsOfInterest)adv.push({pointsOfInterest:[{x:x,y:y}]});
if(cap.focusMode&&cap.focusMode.includes('single-shot'))adv.push({focusMode:'single-shot'});
else if(cap.focusMode&&cap.focusMode.includes('continuous'))adv.push({focusMode:'continuous'});
if(adv.length)await tr.applyConstraints({advanced:adv});
setTimeout(async()=>{try{if(cap.focusMode&&cap.focusMode.includes('continuous'))
await tr.applyConstraints({advanced:[{focusMode:'continuous'}]})}catch(e){}},900);
}catch(e){}}
async function openScan(){if(window.FeiliaoNative&&window.FeiliaoNative.openScanner){try{window.FeiliaoNative.openScanner();return}catch(e){}}
const box=document.getElementById('scanBox');box.style.display='flex';
const msg=document.getElementById('scanMsg');msg.textContent='将二维码放入框内，即可自动扫描';
document.getElementById('scanRes').textContent='';
if(!('BarcodeDetector' in window)){msg.textContent='当前浏览器不支持自动扫码，可上传二维码图片或手动粘贴链接';return}
try{scanDetector=new BarcodeDetector({formats:['qr_code']})}catch(e){msg.textContent='当前浏览器不支持自动扫码，可上传二维码图片或手动粘贴链接';return}
try{try{scanStream=await navigator.mediaDevices.getUserMedia(scanConstraints())}
catch(e){scanStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false})}
// 拿到权限后选后置主摄（避开超广角/微距/景深），不同则用 exact deviceId 重开
try{const devs=await navigator.mediaDevices.enumerateDevices();
const cams=devs.filter(d=>d.kind==='videoinput');
const back=cams.filter(d=>/back|rear|environment|后置/i.test(d.label||''));
const main=back.find(d=>!/ultra|wide|macro|depth|超广|微距|景深/i.test(d.label||''))||back[0];
const cur=scanStream.getVideoTracks()[0].getSettings();
if(main&&main.deviceId&&cur.deviceId&&main.deviceId!==cur.deviceId){
const ns=await navigator.mediaDevices.getUserMedia(scanConstraints(main.deviceId));
scanStream.getTracks().forEach(t=>t.stop());scanStream=ns}}catch(e){}
await applyScanTrack();
const v=document.getElementById('scanVideo');v.srcObject=scanStream;await v.play();
showScanRes();v.onloadedmetadata=showScanRes;setTimeout(showScanRes,600);scanLoop()}
catch(e){msg.textContent='打不开摄像头（请允许相机权限），可上传二维码图片或手动粘贴链接'}}
async function scanLoop(){const v=document.getElementById('scanVideo');
if(!scanStream)return;
try{const codes=await scanDetector.detect(v);
if(codes&&codes.length){handleScanResult(codes[0].rawValue);return}}catch(e){}
scanRAF=requestAnimationFrame(scanLoop)}
function closeScan(){cancelAnimationFrame(scanRAF);
if(scanStream){scanStream.getTracks().forEach(t=>t.stop());scanStream=null}
const v=document.getElementById('scanVideo');if(v)v.srcObject=null;
document.getElementById('scanBox').style.display='none'}
async function handleScanResult(text){closeScan();text=String(text||'').trim();if(!text)return;
const qm=text.match(/[?&]qrlogin=([a-f0-9]{32})/i);
if(qm){pendingQrLogin=qm[1];
if(token)maybeConfirmQrLogin();
else{openModal('authBox');alert('请先登录，登录后会自动确认电脑端登录')}return}
if(/^https?:\\/\\//i.test(text)){if(await wxConfirm('扫到链接：\\n'+text+'\\n\\n打开这个链接？'))location.href=text}
else alert('扫到内容：\\n'+text)}
async function scanFromFile(inp){const f=inp.files[0];inp.value='';if(!f)return;
if(!('BarcodeDetector' in window)){alert('当前浏览器不支持识别二维码图片，请手动粘贴链接');return}
try{const bmp=await createImageBitmap(f);const det=new BarcodeDetector({formats:['qr_code']});
const codes=await det.detect(bmp);
if(codes&&codes.length)handleScanResult(codes[0].rawValue);else alert('图片里没识别到二维码')}
catch(e){alert('识别失败，换张清晰的二维码图片试试')}}
let nativePhotoTarget='',momentPhotoData='';
function takePhoto(target){nativePhotoTarget=target;
if(window.FeiliaoNative&&window.FeiliaoNative.openCamera){try{window.FeiliaoNative.openCamera();return}catch(e){}}
document.getElementById('camFile').click()}
async function camFileChosen(inp){const f=inp.files[0];inp.value='';if(!f)return;
processPhoto(await fileToDataUrl(f))}
async function processPhoto(dataUrl){const target=nativePhotoTarget;nativePhotoTarget='';
if(target==='chat'){let data=await compressImage(dataUrl,1280,0.82);
if(data.length>2.8*1024*1024)data=await compressImage(dataUrl,800,0.7);
if(data.length>2.8*1024*1024)return alert('图片太大了，换一张小点的');
await post('/api/send',{nick,avatar,room,type:'image',media:data});load()}
else if(target==='moment'){momentPhotoData=await compressImage(dataUrl,1280,0.82);
document.getElementById('momentPhotoHint').textContent='已拍照 ✓ 点发表'}
else if(target==='avatar'){profAvatar=await compressImage(dataUrl,160,0.85);openProfileKeep()}
else if(target==='scan'){scanPhotoData(dataUrl)}}
async function scanPhotoData(dataUrl){
if(!('BarcodeDetector' in window)){alert('当前设备不支持识别二维码，请用相册或手动粘贴链接');return}
try{const img=new Image();await new Promise((res,rej)=>{img.onload=res;img.onerror=rej;img.src=dataUrl});
const det=new BarcodeDetector({formats:['qr_code']});const codes=await det.detect(img);
if(codes&&codes.length)handleScanResult(codes[0].rawValue);else alert('照片里没识别到二维码，对准二维码再拍一张')}
catch(e){alert('识别失败，对准二维码再拍一张')}}
window.onNativePhoto=function(dataUrl){if(dataUrl)processPhoto(dataUrl);else nativePhotoTarget=''};
window.onNativeScanResult=function(text){if(text)handleScanResult(text)};
async function scanManual(){const t=await wxPrompt('粘贴链接或二维码内容');if(t)handleScanResult(t)}
// 小程序
function openMini(){openSubPage('小程序',box=>{
box.innerHTML='<div class="mini-sec">我的小程序</div><div class="mini-grid">'
+miniItem(ICO.calc,'#07c160','计算器',"openCalc()")
+miniItem(ICO.cal,'#fa5151','日历',"openCalendar()")
+miniItem(ICO.note,'#fa9d3b','记事本',"openNotes()")
+miniItem(ICO.qr,'#576b95','二维码生成',"openQrGen()")
+miniItem(ICO.weather,'#10aeff','天气',"openWeather()")
+'</div><p class="hint" style="text-align:center;padding:16px">飞聊小程序 · 即开即用</p>'})}
function miniItem(ico,color,name,onclick){return '<div class="mini-item" onclick="'+onclick+'"><span class="wx-ico" style="background:'+color+'">'+ico+'</span>'+name+'</div>'}
let calcExpr='';
function openCalc(){calcExpr='';openSubPage('计算器',box=>{
const keys=['C','⌫','%','÷','7','8','9','×','4','5','6','-','1','2','3','+','±','0','.','='];
box.innerHTML='<div class="calc"><div class="calc-display" id="calcDisp">0</div><div class="calc-grid">'
+keys.map(k=>'<button class="'+(k==='='?'eq':('÷×-+'.includes(k)?'op':''))+'" onclick="calcKey(\\''+k+'\\')">'+k+'</button>').join('')
+'</div></div>'})}
function calcKey(k){const d=document.getElementById('calcDisp');if(!d)return;
if(k==='C')calcExpr='';
else if(k==='⌫')calcExpr=calcExpr.slice(0,-1);
else if(k==='±'){if(calcExpr.startsWith('-'))calcExpr=calcExpr.slice(1);else if(calcExpr)calcExpr='-'+calcExpr}
else if(k==='%'){const v=parseFloat(calcExpr);if(!isNaN(v))calcExpr=String(v/100)}
else if(k==='='){try{const expr=calcExpr.replace(/×/g,'*').replace(/÷/g,'/');
if(!/^[0-9+\\-*/.() ]+$/.test(expr))throw 0;
const v=Function('"use strict";return('+expr+')')();
calcExpr=String(Math.round(v*1e10)/1e10)}catch(e){calcExpr='';d.textContent='出错';return}}
else calcExpr+=k;
d.textContent=calcExpr||'0'}
let calCursor=new Date();
function openCalendar(){calCursor=new Date();openSubPage('日历',renderCalendar)}
function renderCalendar(box){const y=calCursor.getFullYear(),m=calCursor.getMonth();
const first=new Date(y,m,1),startDay=first.getDay(),days=new Date(y,m+1,0).getDate(),prevDays=new Date(y,m,0).getDate();
const today=new Date();let cells='';
['日','一','二','三','四','五','六'].forEach(d=>cells+='<div class="dow">'+d+'</div>');
for(let i=startDay-1;i>=0;i--)cells+='<div class="dim">'+(prevDays-i)+'</div>';
for(let d=1;d<=days;d++){const isT=today.getFullYear()===y&&today.getMonth()===m&&today.getDate()===d;
cells+='<div class="'+(isT?'today':'')+'">'+d+'</div>'}
const rest=(7-(startDay+days)%7)%7;for(let d=1;d<=rest;d++)cells+='<div class="dim">'+d+'</div>';
box.innerHTML='<div class="cal"><div class="cal-head"><button onclick="calMove(-1)">‹ 上月</button><span>'+y+'年'+(m+1)+'月</span><button onclick="calMove(1)">下月 ›</button></div>'
+'<div class="cal-grid">'+cells+'</div><p class="hint" style="text-align:center;margin-top:18px">今天：'+today.getFullYear()+'年'+(today.getMonth()+1)+'月'+today.getDate()+'日</p></div>'}
function calMove(n){calCursor.setMonth(calCursor.getMonth()+n);renderCalendar(document.getElementById('subBody'))}
function openNotes(){openSubPage('记事本',box=>{
box.innerHTML='<textarea class="note-area" id="noteArea" placeholder="写点什么，自动保存…">'+esc(localStorage.getItem('feiliaoNotes')||'')+'</textarea>';
document.getElementById('noteArea').addEventListener('input',e=>localStorage.setItem('feiliaoNotes',e.target.value))})}
function openQrGen(){openSubPage('二维码生成',box=>{
box.innerHTML='<div class="qrgen"><input id="qrText" placeholder="输入文字或链接" value="https://lh8.cc.cd">'
+'<button style="width:100%;padding:13px" onclick="makeQr()">生成二维码</button><div id="qrOut"></div>'
+'<p class="hint" style="margin-top:14px">生成需要联网，离线时图片可能加载不出来</p></div>';makeQr()})}
function makeQr(){const t=document.getElementById('qrText').value.trim();const out=document.getElementById('qrOut');
if(!t){out.innerHTML='';return}
out.innerHTML='<img alt="二维码" src="https://api.qrserver.com/v1/create-qr-code/?size=480x480&margin=12&data='+encodeURIComponent(t)+'" onerror="this.outerHTML=\\'<p class=hint>二维码加载失败，请检查网络</p>\\'"><p class="hint">'+esc(t)+'</p>'}
function openWeather(){openSubPage('天气',box=>{
box.innerHTML='<div class="sub-empty"><div class="big">🌤️</div>天气小程序还没接上数据源<br>点下面按钮用浏览器看天气<br><br><button style="padding:12px 26px" onclick="window.open(\\'https://www.weather.com.cn/\\')">查看天气</button></div>'})}
// 我的二维码 / 状态
function openMyQr(){openSubPage('我的二维码',box=>{
box.innerHTML='<div class="qrgen"><div style="display:flex;gap:12px;align-items:center;text-align:left;margin-bottom:8px">'+avHtml({nick:nick||'?',avatar:avatar})+'<div><b style="font-size:18px">'+esc(nick)+'</b><div class="hint">飞聊号：'+esc(username||'—')+'</div></div></div>'
+'<img alt="我的二维码" src="https://api.qrserver.com/v1/create-qr-code/?size=480x480&margin=12&data='+encodeURIComponent('https://lh8.cc.cd')+'" onerror="this.outerHTML=\\'<p class=hint>二维码加载失败，请检查网络</p>\\'">'
+'<p class="hint">扫一扫上面的二维码，打开飞聊加我聊天</p></div>'})}
async function setStatus(){const cur=localStorage.getItem('feiliaoStatus')||'';
const s=await wxPrompt('设置状态（如：在忙、摸鱼中）',cur);if(s===null)return;
localStorage.setItem('feiliaoStatus',s.trim().slice(0,20));renderMe()}
// 设置
function wxToggle(key,def){const on=localStorage.getItem(key)===null?def:localStorage.getItem(key)==='1';
return '<button class="wx-toggle '+(on?'on':'')+'" onclick="toggleSetting(\\''+key+'\\',this)"></button>'}
function toggleSetting(key,el){const on=!el.classList.contains('on');
el.classList.toggle('on',on);localStorage.setItem(key,on?'1':'0');applySettings();
if(key==='locShare'){myPrivacy.locShare=on;
if(token)accountApi('privacy',{locShare:on}).catch(()=>{});
if(on){locDenied=false;reportLocation(true)}
else if(token){fetch('/api/location',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({clear:true})}).catch(()=>{})}}}
function effectiveTheme(){const m=localStorage.getItem('themeMode')||'follow';
return m==='dark'?'dark':m==='light'?'light':
(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}
function applySettings(){document.documentElement.dataset.theme=effectiveTheme();
document.documentElement.classList.toggle('liquid',localStorage.getItem('liquidGlass')!=='0');
document.body.classList.toggle('bigfont',localStorage.getItem('bigFont')==='1');
requestAnimationFrame(moveTabPill)}
function moveTabPill(){const bar=document.getElementById('tabbar');if(!bar)return;
let pill=document.getElementById('tabPill');
if(!document.documentElement.classList.contains('liquid')||isDesktop()){if(pill)pill.style.display='none';return}
if(!pill){pill=document.createElement('div');pill.id='tabPill';bar.insertBefore(pill,bar.firstChild)}
const act=bar.querySelector('.tab.active');if(!act){pill.style.display='none';return}
pill.style.display='block';pill.style.width=act.offsetWidth+'px';
pill.style.transform='translateX('+act.offsetLeft+'px)'}
window.addEventListener('resize',moveTabPill);
try{window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{
if((localStorage.getItem('themeMode')||'follow')==='follow')applySettings()})}catch(e){}
function setThemeMode(mode){localStorage.setItem('themeMode',mode);applySettings();navBack();openSettingsRefresh()}
function openThemeMode(){const cur=localStorage.getItem('themeMode')||'follow';
const opt=(v,t)=>'<div class="wx-row" onclick="setThemeMode(\\''+v+'\\')"><span class="wx-label">'+t+'</span>'
+(cur===v?'<span style="color:#07c160;font-weight:700">✓</span>':'')+'</div>';
openSubPage('深色模式',box=>{box.innerHTML='<div class="wx-group" style="margin-top:8px">'
+opt('follow','跟随系统')+opt('light','浅色')+opt('dark','深色')+'</div>'
+'<p class="hint" style="padding:4px 16px">跟随系统时，手机开深色模式飞聊自动变深色。</p>'})}

// 登录设备管理 / 锁定网页端
async function openDevices(){openSubPage('登录设备管理',async box=>{
box.innerHTML='<div class="sub-empty">加载中…</div>';
try{const r=await fetch('/api/sessions',{headers:{Authorization:'Bearer '+token}});
const d=await r.json();if(!r.ok)throw 0;
const names={app:'📱 手机APP',web:'💻 网页端',unknown:'❓ 未知设备'};
let h='<div class="wx-group" style="margin-top:8px">';
(d.sessions||[]).forEach(s=>{
h+='<div class="wx-row" style="align-items:flex-start"><span class="wx-label" style="line-height:1.6">'
+(names[s.device]||names.unknown)+(s.current?' <span style="color:#07c160;font-size:12px">当前设备</span>':'')
+'<br><span style="color:var(--muted);font-size:12.5px">'
+esc(s.ua||'')+(s.ip?' · IP '+esc(s.ip):'')+'<br>登录时间：'
+(s.ts?new Date(s.ts).toLocaleString('zh-CN'):'未知')+'</span></span>'
+(s.current?'':'<button class="adm-btn danger" style="flex:none" onclick="kickDevice(\\''+s.id+'\\')">退出该设备</button>')
+'</div>'});
h+='</div><div style="padding:18px 16px"><button style="width:100%;padding:14px;background:#fa5151" onclick="lockWeb()">锁定网页端（踢掉所有网页登录）</button>'
+'<p class="hint" style="text-align:center;margin-top:12px;line-height:1.7">锁定后，电脑/浏览器上的飞聊会立即退出，<br>需要重新扫码或输密码登录。</p></div>';
box.innerHTML=h}catch(e){box.innerHTML='<div class="sub-empty">加载失败，请重试</div>'}})}
async function lockWeb(){if(!await wxConfirm('锁定网页端？\\n\\n所有网页端登录会被踢掉，需要重新登录。'))return;
try{const r=await fetch('/api/sessions/lock-web',{method:'POST',
headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:'{}'});
const d=await r.json().catch(()=>({}));
alert(r.ok?('已锁定网页端，踢掉了 '+(d.kicked||0)+' 个网页登录'):'锁定失败，请重试');
if(r.ok)openDevices()}catch(e){alert('网络连接失败')}}
async function kickDevice(id){if(!await wxConfirm('退出该设备？'))return;
try{const r=await fetch('/api/sessions/kick',{method:'POST',
headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
body:JSON.stringify({id})});
if(r.ok){alert('已退出该设备');openDevices()}else alert('操作失败，设备可能已退出')}
catch(e){alert('网络连接失败')}}
function openSettings(){openSubPage('设置',renderSettings)}
function openSettingsRefresh(){renderSettings(document.getElementById('subBody'))}
function renderSettings(box){const theme=localStorage.getItem('themeMode')||'follow';
const themeTxt={follow:'跟随系统',dark:'深色',light:'浅色'}[theme];
box.innerHTML=
'<div class="wx-group" style="margin-top:8px">'
+wxRow(ICO.person,'#07c160','账号与安全',"openAccountSecurity()",esc(username||''))
+wxRow(ICO.qr,'#576b95','我的二维码',"openMyQr()")
+'</div>'
+'<div class="wx-group">'
+'<div class="wx-row"><span class="wx-label">新消息通知</span>'+wxToggle('notifyMsg',true)+'</div>'
+'<div class="wx-row"><span class="wx-label">位置共享</span>'+wxToggle('locShare',true)+'</div>'
+'</div>'
+'<div class="wx-group">'
+wxRow(ICO.bg,'#fa9d3b','聊天背景',"openBg()")
+'<div class="wx-row"><span class="wx-label">回车发送消息</span>'+wxToggle('enterSend',true)+'</div>'
+'</div>'
+'<div class="wx-group">'
+'<div class="wx-row" onclick="openThemeMode()"><span class="wx-label">深色模式</span><span class="wx-val">'+themeTxt+'</span><span class="wx-arrow">›</span></div>'
+'<div class="wx-row"><span class="wx-label">大字体</span>'+wxToggle('bigFont',false)+'</div>'
+'<div class="wx-row"><span class="wx-label">液态效果</span>'+wxToggle('liquidGlass',true)+'</div>'
+'</div>'
+'<div class="wx-group">'
+wxRow(ICO.star,'#fa9d3b','我的收藏',"openFavorites()")
+wxRow(ICO.install,'#07c160','安装到手机桌面',"installApp()")
+wxRow(ICO.link,'#10aeff','复制网址',"copyUrl()")
+wxRow(ICO.phone,'#07c160','打电话',"startCallPrompt()")
+wxRow(ICO.update,'#576b95','检查更新',"checkUpdate()")
+wxRow(ICO.admin,'#888888','管理员后台',"openAdmin()")
+'</div>'
+'<div class="wx-group">'
+wxRow(ICO.service,'#07c160','隐私',"openPrivacy()")
+wxRow(ICO.emoji,'#fa9d3b','关于飞聊',"openAbout()",'版本 1.0.3')
+'</div>'
+'<div class="set-logout" onclick="logout()">退出登录</div>'}

// 账号与安全
async function accountApi(action,data){const r=await fetch('/api/account/'+action,{method:'POST',
headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
body:JSON.stringify(data||{})});const d=await r.json().catch(()=>({}));
if(!r.ok)throw new Error(d.error||'操作失败');return d}
function maskPhone(v){return v&&v.length>=7?v.slice(0,3)+'****'+v.slice(-4):v}
function openAccountSecurity(){openSubPage('账号与安全',async box=>{
box.innerHTML='<div class="sub-empty">加载中…</div>';
try{const r=await fetch('/api/account/info',{headers:{Authorization:'Bearer '+token}});
const d=await r.json();if(r.ok){myEmail=d.user.email||'';myPhone=d.user.phone||'';hasPassword=!!d.hasPassword}}catch(e){}
box.innerHTML='<div class="wx-group" style="margin-top:8px">'
+'<div class="wx-row"><span class="wx-label">飞聊号</span><span class="wx-val">'+esc(username||'—')+'</span></div>'
+wxRow(ICO.person,'#07c160','头像和昵称',"openProfile()",esc(nick||''))
+wxRow(ICO.phone,'#10aeff',myPhone?'手机号':'绑定手机号',"openBindPhone()",myPhone?esc(maskPhone(myPhone)):'未绑定')
+wxRow(ICO.link,'#576b95',myEmail?'邮箱':'绑定邮箱',"openBindEmail()",myEmail?esc(myEmail):'未绑定')
+'</div><div class="wx-group">'
+wxRow(ICO.admin,'#fa9d3b',hasPassword?'修改密码':'设置密码',"openChangePassword()")
+wxRow(ICO.admin,'#576b95','登录设备管理',"openDevices()")
+'</div><div class="wx-group">'
+'<div class="wx-row" onclick="deleteAccount()"><span class="wx-label" style="color:#fa5151">注销账号</span><span class="wx-arrow">›</span></div>'
+'</div><p class="hint" style="padding:4px 16px">绑定手机号/邮箱后可用它们登录。改密码后其他设备会被踢下线。</p>'})}
function acctForm(title,fields,btn,fn){openSubPage(title,box=>{
box.innerHTML='<div class="wx-group" style="margin-top:8px;padding:6px 16px 16px">'
+fields.map(f=>'<div style="display:flex;align-items:center;gap:10px;padding:12px 0;border-bottom:1px solid var(--border)">'
+'<span style="width:84px;flex:none">'+f[1]+'</span>'
+'<input id="acct_'+f[0]+'" type="'+(f[2]||'text')+'" placeholder="'+(f[3]||'')+'" '
+'style="flex:1;min-width:0;border:0;outline:none;background:none;color:var(--text);font-size:15px">'
+(f[0]==='code'?'<button id="acctCodeBtn" style="flex:none;background:none;color:#07c160;font-size:14px;padding:4px" onclick="sendBindCode()">获取验证码</button>':'')
+'</div>').join('')
+'<button style="width:100%;margin-top:18px;padding:13px;border-radius:8px" onclick="'+fn+'()">'+btn+'</button></div>'})}
function acctVal(id){const el=document.getElementById('acct_'+id);return el?el.value.trim():''}
function openBindPhone(){acctForm(myPhone?'更换手机号':'绑定手机号',
[['phone','手机号','tel','输入手机号'],['password','登录密码','password',hasPassword?'输入登录密码确认':'第三方登录可不填']],
'保存','submitBindPhone')}
async function submitBindPhone(){try{const d=await accountApi('bind-phone',
{phone:acctVal('phone'),password:acctVal('password')});
myPhone=d.user.phone;alert('手机号已绑定');navBack();openAccountSecurity()}
catch(e){alert(e.message)}}
function openBindEmail(){acctForm(myEmail?'更换邮箱':'绑定邮箱',
[['email','邮箱','email','输入邮箱'],['code','验证码','text','6位验证码'],
['password','登录密码','password',hasPassword?'输入登录密码确认':'第三方登录可不填']],
'保存','submitBindEmail')}
function sendBindCode(){const email=acctVal('email');
if(email.indexOf('@')<0)return alert('先填邮箱，再点获取验证码');
const cb=()=>{const b=document.getElementById('acctCodeBtn');if(!b)return;
let left=60;b.disabled=true;b.textContent=left+'秒后重发';
const t=setInterval(()=>{left--;if(left<=0){clearInterval(t);b.disabled=false;b.textContent='获取验证码'}
else b.textContent=left+'秒后重发'},1000)};
if(captchaEnabled)return openSlider(email,cb);
doSendEmailCode(email,'',cb)}
async function submitBindEmail(){try{const d=await accountApi('bind-email',
{email:acctVal('email'),code:acctVal('code'),password:acctVal('password')});
myEmail=d.user.email;alert('邮箱已绑定');navBack();openAccountSecurity()}
catch(e){alert(e.message)}}
function openChangePassword(){acctForm(hasPassword?'修改密码':'设置密码',
(hasPassword?[['old','原密码','password','输入原密码']]:[])
.concat([['new1','新密码','password','至少6位'],['new2','确认新密码','password','再输一次新密码']]),
'保存','submitChangePassword')}
async function submitChangePassword(){const n1=acctVal('new1'),n2=acctVal('new2');
if(n1.length<6)return alert('新密码至少6位');
if(n1!==n2)return alert('两次新密码不一致');
try{const d=await accountApi('change-password',{oldPassword:acctVal('old'),newPassword:n1});
if(d.token){token=d.token;localStorage.setItem('feiliaoToken',token)}
hasPassword=true;alert('密码已修改，其他设备已下线');navBack();openAccountSecurity()}
catch(e){alert(e.message)}}
async function deleteAccount(){
if(!await wxConfirm('注销账号后无法恢复，确定注销？'))return;
const pw=hasPassword?await wxPrompt('输入登录密码确认注销'):'' ;
if(hasPassword&&pw===null)return;
try{await accountApi('delete',{password:pw||''});
alert('账号已注销');
token='';nick='';username='';localStorage.removeItem('feiliaoToken');
openModal('authBox');startQrLogin(true)}
catch(e){alert(e.message)}}

// 隐私
let myPrivacy={friendVerify:false,momentsScope:'all',showOnline:true,locShare:true};
async function savePrivacy(patch){Object.assign(myPrivacy,patch);
try{await accountApi('privacy',patch)}catch(e){alert(e.message)}}
function privacyToggle(key,on){return '<button class="wx-toggle '+(on?'on':'')+'" onclick="togglePrivacy(\\''+key+'\\',this)"></button>'}
async function togglePrivacy(key,el){const on=!el.classList.contains('on');
el.classList.toggle('on',on);
if(key==='locShare'){localStorage.setItem('locShare',on?'1':'0');
if(on){locDenied=false;reportLocation(true)}
else if(token)fetch('/api/location',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({clear:true})}).catch(()=>{})}
await savePrivacy({[key]:on})}
function openPrivacy(){openSubPage('隐私',async box=>{
box.innerHTML='<div class="sub-empty">加载中…</div>';
try{const r=await fetch('/api/account/privacy',{headers:{Authorization:'Bearer '+token}});
const d=await r.json();if(r.ok&&d.privacy)myPrivacy=d.privacy}catch(e){}
const scopeTxt={all:'全部','3d':'最近三天',self:'仅自己'}[myPrivacy.momentsScope]||'全部';
const reco=localStorage.getItem('recoOn')!=='0';
box.innerHTML='<div class="wx-group" style="margin-top:8px">'
+'<div class="wx-row"><span class="wx-label">加我为朋友时需要验证</span>'+privacyToggle('friendVerify',myPrivacy.friendVerify)+'</div>'
+'<div class="wx-row" onclick="openMomentsScope()"><span class="wx-label">朋友圈可见范围</span><span class="wx-val">'+scopeTxt+'</span><span class="wx-arrow">›</span></div>'
+'</div><div class="wx-group">'
+'<div class="wx-row"><span class="wx-label">位置共享</span>'+privacyToggle('locShare',myPrivacy.locShare&&localStorage.getItem('locShare')!=='0')+'</div>'
+'<div class="wx-row"><span class="wx-label">显示在线状态</span>'+privacyToggle('showOnline',myPrivacy.showOnline)+'</div>'
+'<div class="wx-row"><span class="wx-label">个性化推荐</span><button class="wx-toggle '+(reco?'on':'')+'" onclick="toggleReco(this)"></button></div>'
+'</div><p class="hint" style="padding:4px 16px">关掉在线状态后，通讯录里你显示为离线。位置共享关掉后管理员看不到你的位置。</p>'})}
function toggleReco(el){const on=!el.classList.contains('on');
el.classList.toggle('on',on);localStorage.setItem('recoOn',on?'1':'0')}
function openMomentsScope(){const cur=myPrivacy.momentsScope;
const opt=(v,t)=>'<div class="wx-row" onclick="setMomentsScope(\\''+v+'\\')"><span class="wx-label">'+t+'</span>'
+(cur===v?'<span style="color:#07c160;font-weight:700">✓</span>':'')+'</div>';
openSubPage('朋友圈可见范围',box=>{box.innerHTML='<div class="wx-group" style="margin-top:8px">'
+opt('all','全部')+opt('3d','最近三天')+opt('self','仅自己')+'</div>'})}
async function setMomentsScope(v){await savePrivacy({momentsScope:v});navBack();openPrivacy()}
function openAbout(){openSubPage('关于飞聊',box=>{
box.innerHTML='<div class="sub-empty"><div class="big">✈️</div><b style="font-size:20px;color:var(--text)">飞聊</b><br>版本 1.0.3<br><br>'
+'<a href="/privacy" target="_blank" style="color:#576b95;text-decoration:none">隐私政策</a> · '
+'<a href="/terms" target="_blank" style="color:#576b95;text-decoration:none">服务条款</a><br><br>'
+'<button style="padding:12px 26px" onclick="checkUpdate()">检查更新</button></div>'})}
// 检查更新
function cmpVer(a,b){const pa=String(a).split('.').map(Number),pb=String(b).split('.').map(Number);
for(let i=0;i<3;i++){if((pa[i]||0)!==(pb[i]||0))return (pa[i]||0)-(pb[i]||0)}return 0}
async function checkUpdate(){try{const r=await fetch('/api/app-version');const d=await r.json();
const m=navigator.userAgent.match(/FeiliaoApp\\/([0-9.]+)/);
if(!m){if(await wxConfirm('你现在用的是网页版。\\n最新APP版本 '+d.versionName+'\\n'+(d.notes||'')+'\\n\\n下载飞聊APP？'))location.href=d.apkUrl;return}
if(cmpVer(d.versionName,m[1])>0){if(await wxConfirm('发现新版本 '+d.versionName+'（当前 '+m[1]+'）\\n'+(d.notes||'')+'\\n\\n立即更新？下载后点开安装即可。'))location.href=d.apkUrl}
else alert('已是最新版本 '+m[1])}
catch(e){alert('检查更新失败，请检查网络')}}
// 位置上报
let locDenied=false,locTimer=0;
function reportLocation(force){if(!token||!nick)return;
if(localStorage.getItem('locShare')==='0')return;
if(locDenied&&!force)return;
if(!navigator.geolocation)return;
navigator.geolocation.getCurrentPosition(pos=>{
fetch('/api/location',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
body:JSON.stringify({lat:pos.coords.latitude,lng:pos.coords.longitude,accuracy:pos.coords.accuracy})}).catch(()=>{})},
err=>{if(err&&err.code===1)locDenied=true},
{enableHighAccuracy:true,timeout:8000,maximumAge:60000})}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)reportLocation()});
locTimer=setInterval(()=>{if(!document.hidden)reportLocation()},5*60*1000);
applySettings();
document.getElementById('authUser').addEventListener('input',()=>{if(authTab==='register')syncAuthCodeRow()});
</script></body></html>`;


const ADMIN_HTML = HTML.replace('<title>飞聊</title>', '<title>飞聊管理后台</title>')
  .replace('</body>', '<script>document.title="飞聊管理后台";'
    + 'var _ab=document.getElementById("authBox");if(_ab)_ab.style.display="none";'
    + 'closeAdmin=function(){location.href="https://lh8.cc.cd/"};'
    + 'openAdmin();</' + 'script></body>');

const POLICY_CSS = 'body{margin:0;background:#f7f7f7;color:#333;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;line-height:1.8}' +
'.wrap{max-width:720px;margin:0 auto;background:#fff;min-height:100vh;padding:28px 22px 48px;box-sizing:border-box}' +
'h1{font-size:22px;margin:0 0 6px}h2{font-size:16px;margin:26px 0 6px}p,li{font-size:14px;color:#555}ul{padding-left:20px;margin:6px 0}' +
'.date{color:#b2b2b2;font-size:12px}.foot{margin-top:36px;text-align:center;font-size:13px}a{color:#576b95;text-decoration:none}';
function policyPage(title, bodyHtml) {
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title + ' - 飞聊</title>' +
    '<style>' + POLICY_CSS + '</style></head><body><div class="wrap">' + bodyHtml +
    '<p class="foot"><a href="/privacy">隐私政策</a> · <a href="/terms">服务条款</a> · <a href="/">返回飞聊</a></p>' +
    '</div></body></html>';
}
const PRIVACY_HTML = policyPage('隐私政策',
  '<h1>飞聊隐私政策</h1><p class="date">更新日期：2026年12月23日</p>' +
  '<p>飞聊是一个个人运营的聊天网站（以下简称「本站」）。本站尊重并保护你的隐私，本政策说明本站收集哪些信息、如何使用，以及你有哪些权利。使用本站即表示你同意本政策。</p>' +
  '<h2>一、收集的信息</h2><ul>' +
  '<li>账号信息：注册时填写的邮箱、手机号、昵称、头像，以及加密保存的密码（本站只保存加盐哈希，不保存明文密码）。</li>' +
  '<li>第三方登录信息：使用 GitHub 账号登录时，本站只从对方获取你的邮箱、昵称和头像（GitHub 含公开资料），用于创建或登录账号，不获取你的第三方密码。</li>' +
  '<li>谷歌登录信息：使用 Google 账号登录时，本站只从谷歌获取你的邮箱、昵称和头像，用于创建或登录账号，不获取你的谷歌密码，也不访问你的邮件、云盘等其他谷歌数据。</li>' +
  '<li>聊天内容：你发送的文字、图片、视频、语音、文件、位置和朋友圈动态，用于向聊天对象展示和保存聊天记录。</li>' +
  '<li>设备与日志信息：为保障服务运行和安全，本站服务器可能记录访问时间、浏览器类型等基本日志。</li>' +
  '<li>登录 IP 与位置：为账号安全，本站会记录登录 IP 及大致位置（城市级），管理员可见。</li>' +
  '<li>设备位置：经你授权后，本站会收集设备 GPS 位置供管理员查看；你可以在「设置」里关闭「位置共享」，关闭后不再上报并清除已保存的位置。</li></ul>' +
  '<h2>二、信息的使用</h2><ul>' +
  '<li>用于账号注册、登录验证（包括发送邮箱验证码）和身份识别；</li>' +
  '<li>用于提供群聊、私聊、朋友圈、语音/视频通话等本站功能；</li>' +
  '<li>用于维护安全、处理违规内容和封禁违规账号；</li>' +
  '<li>用于改进本站功能和排查故障。</li></ul>' +
  '<h2>三、信息的共享与出售</h2>' +
  '<p>本站不出售你的个人信息，不会将你的邮箱、手机号、聊天内容提供给广告商。仅在以下情形可能共享必要信息：使用谷歌登录、邮件发送等第三方服务完成登录和验证码发送；法律法规要求或有关部门依法提出要求时。</p>' +
  '<h2>四、信息的保存</h2>' +
  '<p>账号信息和聊天内容保存在本站服务器上。本站为个人运营，服务器资源有限，数据可能因维护、故障等原因丢失，请勿将本站作为重要资料的唯一保存处。建议不要在聊天中发送身份证号、银行卡号、密码等敏感信息。</p>' +
  '<h2>五、你的权利</h2><ul>' +
  '<li>你可以在「我的」页面修改昵称和头像；</li>' +
  '<li>你可以撤回自己刚发送的消息，删除自己的朋友圈动态；</li>' +
  '<li>如需删除账号及相关数据，或查询、更正你的信息，请在站内联系管理员，管理员核实后处理。</li></ul>' +
  '<h2>六、未成年人保护</h2><p>未成年人应在监护人指导下使用本站，不要向陌生人透露个人敏感信息。</p>' +
  '<h2>七、政策变更</h2><p>本站可能更新本政策，更新后会在本页面公布，继续使用本站即视为同意更新后的政策。</p>' +
  '<h2>八、联系我们</h2><p>对本政策有疑问，请在站内联系管理员。</p>');
const TERMS_HTML = policyPage('服务条款',
  '<h1>飞聊服务条款</h1><p class="date">更新日期：2026年12月23日</p>' +
  '<p>欢迎使用飞聊。飞聊是个人运营的聊天网站（以下简称「本站」），提供群聊、私聊、朋友圈、语音/视频通话等功能。注册或使用本站即表示你同意本条款和《隐私政策》。</p>' +
  '<h2>一、账号</h2><ul>' +
  '<li>你可以用邮箱、手机号或谷歌账号注册登录，注册信息应真实、准确；</li>' +
  '<li>请妥善保管你的账号和密码，因保管不善造成的损失由你自行承担；</li>' +
  '<li>一个账号仅限本人使用，不得冒充他人或盗用他人账号。</li></ul>' +
  '<h2>二、使用规范</h2><p>使用本站时不得从事以下行为：</p><ul>' +
  '<li>发布违法、淫秽、暴力、诈骗、赌博、侵权等内容；</li>' +
  '<li>骚扰、辱骂、威胁他人，或发送垃圾广告、刷屏；</li>' +
  '<li>传播病毒、恶意程序，攻击或破坏本站服务；</li>' +
  '<li>未经许可收集、泄露他人个人信息；</li>' +
  '<li>其他违反法律法规或公序良俗的行为。</li></ul>' +
  '<p>管理员有权删除违规内容，并对违规账号采取禁言、封禁等措施；涉嫌违法的，管理员有权配合有关部门处理。</p>' +
  '<h2>三、趣味红包说明</h2>' +
  '<p>本站的「趣味红包」仅为娱乐功能，显示的金额为虚拟数字，不涉及任何真实资金的充值、发送、领取或提现，不构成任何支付或金融服务。</p>' +
  '<h2>四、内容责任</h2>' +
  '<p>你发布的内容由你自行负责，与本站及管理员无关。管理员不对用户之间的聊天内容作事先审查，但有权在发现或接到举报后处理违规内容。</p>' +
  '<h2>五、服务变更与中断</h2>' +
  '<p>本站为个人运营的免费服务，不保证服务不间断、不保证数据不丢失。管理员可根据需要调整、暂停或终止部分或全部功能，并尽量提前公告。</p>' +
  '<h2>六、免责声明</h2><ul>' +
  '<li>因网络故障、服务器维护、第三方服务（如谷歌登录、邮件服务）异常等原因造成的服务中断或数据丢失，本站不承担责任；</li>' +
  '<li>用户之间因聊天、线下见面、交易等产生的纠纷，由当事人自行解决，与本站无关，请提高警惕，谨防诈骗；</li>' +
  '<li>本站提供的地图链接等第三方服务，其内容和可用性由第三方负责。</li></ul>' +
  '<h2>七、条款变更</h2><p>本站可能更新本条款，更新后会在本页面公布，继续使用本站即视为同意更新后的条款。</p>' +
  '<h2>八、联系我们</h2><p>对本条款有疑问，或需要举报违规内容、删除账号，请在站内联系管理员。</p>');

function json(res, code, obj) { const body = JSON.stringify(obj);
  const ae = res._req ? String(res._req.headers['accept-encoding'] || '') : '';
  if (body.length > 1024 && ae.includes('gzip')) {
    const gz = zlib.gzipSync(body);
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': 'gzip', 'Content-Length': gz.length, 'Vary': 'Accept-Encoding' });
    return res.end(gz); }
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(body); }
const htmlCache = {};
function sendHtml(req, res, html) {
  let c = htmlCache[html.length];
  if (!c || c.html !== html) { c = { html, gz: zlib.gzipSync(html),
    etag: '"' + crypto.createHash('sha1').update(html).digest('hex').slice(0, 16) + '"' };
    htmlCache[html.length] = c; }
  if (req.headers['if-none-match'] === c.etag) { res.writeHead(304, { 'ETag': c.etag }); return res.end(); }
  const ae = String(req.headers['accept-encoding'] || '');
  if (ae.includes('gzip')) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8',
    'Content-Encoding': 'gzip', 'Content-Length': c.gz.length, 'ETag': c.etag,
    'Cache-Control': 'no-cache', 'Vary': 'Accept-Encoding' }); return res.end(c.gz); }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'ETag': c.etag, 'Cache-Control': 'no-cache' });
  return res.end(html); }
const MAX_BODY = 16 * 1024 * 1024;
function body(req, cb) {
  let s = '', size = 0, over = false;
  req.on('data', c => { size += c.length; if (size > MAX_BODY) { over = true; req.destroy(); return; } s += c; });
  req.on('end', () => { if (over) return; try { cb(JSON.parse(s || '{}')); } catch (e) { cb({}); } });
  req.on('error', () => {});
}
function stats() {
  const today = new Date().toDateString();
  const tm = db.messages.filter(m => new Date(m.ts).toDateString() === today);
  return { todayCount: tm.length, todayUsers: new Set(tm.map(m => m.nick)).size, users: [...new Set(db.messages.map(m => m.nick))] };
}
const TYPE_LABEL = { image: '[图片]', video: '[视频]', audio: '[语音]', file: '[文件]', sticker: '[表情]', location: '[位置]', redpacket: '[趣味红包]', recalled: '[已撤回]' };
function publicMsg(m) {
  return { id: m.id, nick: m.nick, avatar: m.avatar || '', type: m.type || 'text', text: m.text || '', mediaId: m.mediaId || '', dur: m.dur || 0, room: m.room || 'hall', ts: m.ts, quote: m.quote || null, fileName: m.fileName || '', amount: m.amount || 0, note: m.note || '', claimedBy: m.claimedBy || [], lat: m.lat, lng: m.lng };
}
function adminMsg(m) { const p = publicMsg(m); if (p.type !== 'text') p.text = TYPE_LABEL[p.type] || '[媒体]'; return p; }
const MEDIA_LIMIT = { image: 2.8 * 1024 * 1024, video: 11 * 1024 * 1024, audio: 2.2 * 1024 * 1024, file: 7 * 1024 * 1024 };


function hashPw(pw, salt) { return crypto.scryptSync(String(pw), salt, 64).toString('hex'); }
// 无状态签名 token：v1.<payload>.<HMAC>，跨部署/重启有效（账号数据被重置时账号不存在仍失效）
// 密钥优先环境变量 SESSION_SECRET；没设时用代码内固定串（仓库公开时可被伪造，正式用请在 Render 设 SESSION_SECRET）
const SESSION_SECRET = process.env.SESSION_SECRET || 'feiliao-session-secret-change-me';
const SESSION_TTL = 30 * 24 * 3600 * 1000;
if (!db.revoked || typeof db.revoked !== 'object') db.revoked = {};
function b64u(buf) { return Buffer.from(buf).toString('base64url'); }
function signToken(payloadB64) {
  return crypto.createHmac('sha256', SESSION_SECRET).update('v1.' + payloadB64).digest('base64url'); }
function parseSignedToken(t) {
  const parts = String(t || '').split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const expect = Buffer.from(signToken(parts[1]));
  const got = Buffer.from(parts[2]);
  if (expect.length !== got.length || !crypto.timingSafeEqual(expect, got)) return null;
  try {
    const p = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (!p.u || !p.exp || Date.now() > p.exp) return null;
    return p;
  } catch (e) { return null; } }
function revokeToken(t) {
  if (!t) return;
  db.revoked[crypto.createHash('sha256').update(t).digest('hex')] = Date.now() + SESSION_TTL;
  const now = Date.now();
  Object.keys(db.revoked).forEach(k => { if (db.revoked[k] < now) delete db.revoked[k]; }); }
function isRevoked(t) {
  return !!db.revoked[crypto.createHash('sha256').update(String(t)).digest('hex')]; }
function makeToken(username, req, device) {
  const ua = req ? String(req.headers['user-agent'] || '') : '';
  const dev = device || (req ? (/FeiliaoApp/.test(ua) ? 'app' : 'web') : 'unknown');
  const now = Date.now();
  const payload = b64u(JSON.stringify({ u: username, dev, ts: now, exp: now + SESSION_TTL,
    epoch: (db.accounts[username] && db.accounts[username].sessionEpoch) || 0,
    jti: crypto.randomBytes(8).toString('hex') }));
  const t = 'v1.' + payload + '.' + signToken(payload);
  db.sessions[t] = { username, ts: now, device: dev,
    ip: req ? ipOf(req) : '', ua: req ? uaShort(req) : '' };
  save(); return t; }
function sessionId(t) { return crypto.createHash('sha256').update(t).digest('hex').slice(0, 16); }
function authUser(req) { const h = req.headers.authorization || '';
  let t = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!t && req.url && req.url.includes('token=')) {
    try { t = new URL(req.url, 'http://x').searchParams.get('token') || ''; } catch (e) {} }
  if (!t || isRevoked(t)) return null;
  let sess = db.sessions[t];
  if (sess && Date.now() - (sess.ts || 0) > SESSION_TTL) { delete db.sessions[t]; save(); sess = null; }
  if (!sess) {
    // 旧版随机 token 只认 db.sessions；新版签名 token 验签通过即可（重启后自动恢复 session 记录）
    const p = parseSignedToken(t);
    if (!p) return null;
    const ua = String(req.headers['user-agent'] || '');
    sess = { username: p.u, ts: p.ts || Date.now(), device: p.dev || 'unknown',
      ip: ipOf(req), ua: uaShort(req) };
    if (db.accounts[p.u]) { db.sessions[t] = sess; save(); }
  }
  const acc = db.accounts[sess.username];
  if (!acc || acc.banned) return null;
  const sp = parseSignedToken(t);
  if (sp && (sp.epoch || 0) !== (acc.sessionEpoch || 0)) return null;
  return acc; }
function requireAuth(req, res) { const acc = authUser(req);
  if (!acc) { json(res, 401, { error: '请先登录' }); return null; }
  if (db.settings.maintenance === true) { json(res, 503, { error: '站点维护中，请稍后再来', maintenance: true }); return null; }
  return acc; }
function classifyId(raw) { const v = String(raw || '').trim();
  if (v.includes('@')) return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? { kind: 'email', value: v.toLowerCase() } : null;
  const digits = v.replace(/[\s-]/g, '');
  if (/^\+?\d{7,15}$/.test(digits)) { let v = digits.replace(/^\+/, ''); if (v.length === 13 && v.startsWith('86')) v = v.slice(2); return { kind: 'phone', value: v }; }
  if (/^[a-zA-Z0-9_]{3,20}$/.test(v)) return { kind: 'username', value: v.toLowerCase() };
  return null; }
function findAccount(id) { return Object.values(db.accounts).find(a =>
  a.username === id.value || a.email === id.value || a.phone === id.value) || null; }
function publicAccount(acc) { return { username: acc.username, email: acc.email || '', phone: acc.phone || '', nick: acc.nick, avatar: acc.avatar || '', created: acc.created }; }

function adminSettings() { const st = db.settings;
  return { googleLogin: st.googleLogin !== false, githubLogin: st.githubLogin !== false,
passwordLogin: st.passwordLogin !== false,
    phoneLogin: st.phoneLogin !== false, register: st.register !== false,
    emailCode: st.emailCode !== false, captcha: st.captcha !== false, maintenance: st.maintenance === true,
    siteName: st.siteName || '飞聊' }; }
function roomNameOf(id) { const r = db.rooms.find(x => x.id === id);
  return r ? (r.type === 'dm' ? '私聊·' + r.name : r.name) : id; }
function adminUserRow(a) {
  return { username: a.username, nick: a.nick, email: a.email || '', phone: a.phone || '',
    contact: a.email || a.phone || a.username,
    method: a.googleSub ? '谷歌' : a.githubId ? 'GitHub' : a.email ? '邮箱' : a.phone ? '手机号' : '用户名',
    created: a.created, banned: !!a.banned,
    msgCount: db.messages.filter(m => m.nick === a.nick).length,
    momentCount: db.moments.filter(m => m.nick === a.nick).length,
    lastSeen: (db.users[a.nick] || {}).lastSeen || 0,
    totalOnlineSec: Math.round(a.totalOnlineSec || 0),
    lastIp: a.lastIp || '', lastSeenAt: a.lastSeenAt || 0,
    lastLocation: a.lastLocation || null }; }
function viewerUserRow(a) { return { nick: a.nick, created: a.created,
    lastSeen: Math.max((db.users[a.nick] || {}).lastSeen || 0, a.lastSeenAt || 0),
    totalOnlineSec: Math.round(a.totalOnlineSec || 0),
    online: !!(presence[a.nick] && Date.now() - presence[a.nick] < 15000) }; }
function adminOverview(role) {
  const now = Date.now(), dayMs = 86400000;
  const startOf = ts => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const days = [];
  for (let i = 6; i >= 0; i--) { const t0 = startOf(now - i * dayMs), t1 = t0 + dayMs;
    const d = new Date(t0);
    days.push({ label: (d.getMonth() + 1) + '/' + d.getDate(),
      registers: Object.values(db.accounts).filter(a => a.created >= t0 && a.created < t1).length,
      messages: db.messages.filter(m => m.ts >= t0 && m.ts < t1).length }); }
  const t0 = startOf(now);
  return { ok: true,
    counts: { users: Object.keys(db.accounts).length,
      todayRegister: Object.values(db.accounts).filter(a => a.created >= t0).length,
      messages: db.messages.length,
      todayMessages: db.messages.filter(m => m.ts >= t0).length,
      rooms: db.rooms.filter(r => r.type !== 'dm').length,
      moments: db.moments.length,
      online: Object.keys(presence).filter(n => now - presence[n] < 10000).length,
      banned: Object.values(db.accounts).filter(a => a.banned).length,
      totalOnlineSec: Math.round(Object.values(db.accounts).reduce((t, a) => t + (a.totalOnlineSec || 0), 0)),
      avgOnlineSec: Object.keys(db.accounts).length ? Math.round(Object.values(db.accounts).reduce((t, a) => t + (a.totalOnlineSec || 0), 0) / Object.keys(db.accounts).length) : 0 },
    days,
    role: role || 'admin',
    recentUsers: Object.values(db.accounts).sort((a, b) => b.created - a.created).slice(0, 5)
      .map(role === 'viewer' ? viewerUserRow : adminUserRow),
    recentMessages: role === 'viewer' ? []
      : db.messages.slice(-10).reverse().map(m => ({ ...adminMsg(m), roomName: roomNameOf(m.room) })) }; }
function deleteMsgs(list) { list.forEach(m => { if (m.mediaId) delete db.media[m.mediaId]; });
  const ids = new Set(list.map(m => m.id));
  db.messages = db.messages.filter(m => !ids.has(m.id)); }


// GitHub OAuth（仿谷歌；*_BASE_URL 环境变量可覆盖官方地址，便于本地 mock 测试）
const OAUTH_PROVIDERS = {
  github: { label: 'GitHub', setting: 'githubLogin', idField: 'githubId',
    clientId: () => process.env.GITHUB_CLIENT_ID, clientSecret: () => process.env.GITHUB_CLIENT_SECRET,
    redirect: () => process.env.GITHUB_REDIRECT_URI || 'https://lh8.cc.cd/auth/github/callback',
    authorizeUrl: state => (process.env.GITHUB_OAUTH_BASE_URL || 'https://github.com') +
      '/login/oauth/authorize?' + new URLSearchParams({ client_id: process.env.GITHUB_CLIENT_ID,
        redirect_uri: OAUTH_PROVIDERS.github.redirect(), scope: 'read:user user:email', state }) }
};
function oauthPage(res, title, msg) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<meta charset="utf-8"><body style="font-family:sans-serif;text-align:center;padding:60px 20px"><h2>' +
    title + '</h2><p>' + msg + '</p><a href="/">返回飞聊</a></body>'); }
function httpsJson(method, urlStr, headers, payload) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const lib = u.protocol === 'http:' ? http : https;
    const req = lib.request({ hostname: u.hostname, port: u.port || undefined,
      path: u.pathname + u.search, method, headers }, r => {
      let data = ''; r.on('data', c => data += c); r.on('end', () => {
        let parsed = null; try { parsed = JSON.parse(data); } catch (e) {}
        resolve({ status: r.statusCode, data: parsed }); });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}
function finishOAuthLogin(res, provider, profile, app, req) {
  const cfg = OAUTH_PROVIDERS[provider];
  const fail = msg => oauthPage(res, cfg.label + '登录失败', msg);
  const email = String(profile.email || '').trim().toLowerCase();
  let acc = Object.values(db.accounts).find(a =>
    profile.id && String(a[cfg.idField] || '') === String(profile.id))
    || (email ? Object.values(db.accounts).find(a => a.email === email) : null);
  if (acc && acc.banned) return fail('账号已被封禁');
  if (!acc && db.settings.register === false) return fail('注册已关闭，请联系管理员');
  if (!acc) {
    let username = String(profile.usernameHint || (email ? email.split('@')[0] : provider))
      .toLowerCase().replace(/[^a-z0-9_]/g, '') || provider;
    if (username.length < 3) username = 'user' + username;
    let base = username, n = 1; while (db.accounts[username]) username = base + (++n);
    let nick = String(profile.nick || username).trim().slice(0, 20) || username;
    if (Object.values(db.accounts).some(a => a.nick === nick))
      nick = (nick + Math.floor(Math.random() * 900 + 100)).slice(0, 20);
    acc = { username, email, phone: '', salt: '', hash: '', nick,
      avatar: profile.avatar || '', created: Date.now(), banned: false };
    acc[cfg.idField] = String(profile.id);
    db.accounts[username] = acc;
  } else {
    acc[cfg.idField] = String(profile.id);
    if (!acc.email && email) acc.email = email;
    if (!acc.avatar && profile.avatar) acc.avatar = profile.avatar;
  }
  db.users[acc.nick] = { nick: acc.nick, avatar: acc.avatar || '', lastSeen: Date.now() };
  recordLogin(acc, req);
  const token = makeToken(acc.username, req, app ? 'app' : 'web');
  res.writeHead(302, { Location: app ? 'feiliao://auth?token=' + token : '/#token=' + token }); res.end();
}
async function oauthCallback(provider, u, res, req) {
  const cfg = OAUTH_PROVIDERS[provider];
  const fail = msg => oauthPage(res, cfg.label + '登录失败', msg);
  if (db.settings.maintenance === true) return fail('站点维护中，请稍后再来');
  if (db.settings[cfg.setting] === false) return fail(cfg.label + '登录已关闭');
  if (!cfg.clientId() || !cfg.clientSecret()) return fail(cfg.label + '登录待配置');
  const code = u.searchParams.get('code'), state = u.searchParams.get('state');
  const stRec = state && oauthStates[provider][state];
  const stateTs = stRec && (stRec.ts || stRec);
  if (!code || !stateTs || Date.now() - stateTs > 10 * 60 * 1000) return fail('验证状态不对，请重试');
  const appFlag = !!(stRec && stRec.app);
  delete oauthStates[provider][state];
  try {
    if (provider === 'github') {
      const payload = JSON.stringify({ client_id: cfg.clientId(), client_secret: cfg.clientSecret(),
        code, redirect_uri: cfg.redirect() });
      const tok = await httpsJson('POST',
        (process.env.GITHUB_OAUTH_BASE_URL || 'https://github.com') + '/login/oauth/access_token',
        { 'Content-Type': 'application/json', Accept: 'application/json',
          'User-Agent': 'feiliao', 'Content-Length': Buffer.byteLength(payload) }, payload);
      if (!tok.data || !tok.data.access_token) return fail('换取 GitHub 令牌失败');
      const authH = { Authorization: 'Bearer ' + tok.data.access_token,
        Accept: 'application/vnd.github+json', 'User-Agent': 'feiliao' };
      const apiBase = process.env.GITHUB_API_BASE_URL || 'https://api.github.com';
      const me = await httpsJson('GET', apiBase + '/user', authH);
      if (!me.data || !me.data.id) return fail('读取 GitHub 资料失败');
      let email = me.data.email || '';
      if (!email) {
        const emails = await httpsJson('GET', apiBase + '/user/emails', authH);
        if (Array.isArray(emails.data) && emails.data.length) {
          const pick = emails.data.find(e => e.primary && e.verified) ||
            emails.data.find(e => e.primary) || emails.data.find(e => e.verified) || emails.data[0];
          email = pick.email || '';
        }
      }
      return finishOAuthLogin(res, provider, { id: me.data.id, email,
        nick: me.data.name || me.data.login, avatar: me.data.avatar_url || '',
        usernameHint: me.data.login }, appFlag, req);
    }
    return fail('不支持的登录方式');
  } catch (e) { return fail('连接' + cfg.label + '失败，请稍后再试'); }
}
function oauthStart(provider, res, app) {
  const cfg = OAUTH_PROVIDERS[provider];
  if (db.settings.maintenance === true) return oauthPage(res, '维护中', '站点正在维护，请稍后再来。');
  if (db.settings[cfg.setting] === false)
    return oauthPage(res, cfg.label + '登录已关闭', '管理员已关闭' + cfg.label + '登录，请用其他方式登录。');
  if (!cfg.clientId() || !cfg.clientSecret())
    return oauthPage(res, cfg.label + '登录待配置',
      '管理员配置 ' + cfg.label + ' OAuth 后即可使用，请先用其他方式登录。');
  const state = crypto.randomBytes(16).toString('hex');
  oauthStates[provider][state] = { ts: Date.now(), app: !!app };
  res.writeHead(302, { Location: cfg.authorizeUrl(state) });
  return res.end();
}

const APP_VERSION = { versionCode: 8, versionName: '1.0.7', apkUrl: 'https://lh8.cc.cd/feiliao.apk',
  notes: '新增音乐、自然风景验证码、漂亮验证码邮件' };
const APK_B64 = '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AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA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X6gNMv0cYpCI5HuMi2JN/6x41ibnxOuxMh74b76Ui/n8gHk5OHd3AgMBAAGsAwAAAAAAAHdlckIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD4DwAAAAAAAEFQSyBTaWcgQmxvY2sgNDJQSwECAAAAAAAACAAAACEA6B0Jn+0FAACIEwAAEwAAAAAAAAAAAAAAAAAAAAAAQW5kcm9pZE1hbmlmZXN0LnhtbFBLAQIAAAAAAAAAAAAAIQD8lGFBHAcAABwHAAAlAAAAAAAAAAAAAAAAAB4GAAByZXMvbWlwbWFwLXh4eGhkcGktdjQvaWNfbGF1bmNoZXIucG5nUEsBAgAAAAAAAAAAAAAhAACvjoxQAgAAUAIAAA4AAAAAAAAAAAAAAAAAgA0AAHJlc291cmNlcy5hcnNjUEsBAh4DFAAAAAgAaW2YXcRAb0DcPwQA8JYIAAsAGAAAAAAAAAAAALCBABAAAGNsYXNzZXMuZGV4VVQFAAN1IS1rdXgLAAEEAAAAAAQAAAAAUEsBAhQAFAAACAgAaW2YXazk/0tuAQAACQIAABMAAAAAAAAAAAAAAAAAIVAEAE1FVEEtSU5GL0ZFSUxJQU8uU0ZQSwECFAAUAAAICABpbZhd7PqvzUMEAABXBQAAFAAAAAAAAAAAAAAAAADAUQQATUVUQS1JTkYvRkVJTElBTy5SU0FQSwECFAAUAAAICABpbZhdLDR2HBkBAACKAQAAFAAAAAAAAAAAAAAAAAA1VgQATUVUQS1JTkYvTUFOSUZFU1QuTUZQSwUGAAAAAAcABwDmAQAAAHAEAAAA';
const ICON192 = 'iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAYAAABS3GwHAAAE/0lEQVR4nO3dS27bSBSGUdoIkF5VeyvJyuKtpFfVHiWDwIH8kMR31a3/nLlEQXU/FkVY1sPU2Nef3361fg208/L0/NDy+Kcf3MBzy9lBnHIwQ88aZ8Rw6AEMPns4MoRDntjgc4QjQtj1CQ0+Z9gzhF2eyODTwh4hPG59AsNPK3vM3qYADD+tbZ3BVVuIwadHay6JFu8Ahp9erZnNRQEYfnq3dEZnB2D4qWLJrM4KwPBTzdyZ3XwbFCq7G4CzP1XNmd2bARh+qrs3w1cDMPyM4tYs+wxAtE8DcPZnNNdm2g5AtA8BOPszqs9m2w5AtDcBOPszuvczbgcg2t8AnP1JcTnrdgCiCYBoj9Pk8oc8rzNvByCaAIgmAKI9uP4nmR2AaAIgmgCIJgCiCYBoAiCaAIgmAKIJgGgCIJoAiCYAogmAaF9av4Aj/P/vj9YvYUj//Pe99UvY3TB/Dm3ozzVKDOUDMPhtVQ+h9GcAw99e9TUouQNUf9NHVXE3KLcDGP5+VVybUgFUfIPTVFujMgFUe2OTVVqrMgHAEUoEUOmMwh9V1qz7AKq8kXxUYe26DwCO1HUAFc4g3Nb7GnYdABxNAETrNoDet07m63ktuw0AziAAogmAaAIgmgCIJgCiCYBoAiCaAIgmAKIJgGgCIJoAiCYAogmAaAIgmgCIJgCiCYBoQ/5E0hbX/sX3nt9rHeUYI+j29wHOXqi5/9t+y+sa5Rhr9PrbAS6BpmWLs3YhRznGaOIDWDMISx8zyjFGFB3AlgGY+9hRjjGq6AAgNoA9znz3nmOUY4wsNgCYJgEQTgBEEwDRBEC02AD2+FOAe88xyjFGFhsATFN4AFvOfHMfO8oxRhUdwDStG4CljxnlGCOKD2Calg3C2qEZ5Rij8X2Ad0b5skpvX4jp9c8tBMApeg3AJRDRBEA0ARBNAEQTANEEQDQBEE0ARBMA0QRANAEQTQBEEwDRBEA0ARBNAEQTANEEQDQBEE0AROs2gF6/RM1yPa9ltwHAGQRAtK4D6HnrZJ7e17DrAOBo3QfQ+xmE6yqsXfcBTFONN5K3qqxZiQDgKGUCqHJGodZalQlgmmq9samqrVGpAKap3hucpOLadPv7AHP4DYE+VBz8V+V2gEuV3/hRVF+D0jvAJbvBuaoP/qthArgkhmOMMvSXhgxgrZbhjDhcFZT+DDAKw9+OABoz/G0JoCHD354AGjH8fRBAA4a/H19av4AkBr8/doCTGP4+CeAEhr9fAjiY4e+bAA5k+PsngIMY/hrcBdqZwa/FDrAjw1+PAHZi+GsSwA4Mf10C2Mjw1yaADQx/fe4CrWDwx2EHWMjwj0UACxj+8QhgJsM/JgHMYPjHJYA7DP/Y3AW6wuBneHx5en5o/SJ6Y/gzvDw9P7gEesfwZxHABcOfRwBEe5ymP9dCrV8InOl15u0ARBMA0f4G4DKIFJezbgcg2psA7AKM7v2M2wGI9iEAuwCj+my27QBE+zQAuwCjuTbTdgCiXQ3ALsAobs3yzR1ABFR3b4bvXgKJgKrmzK7PAESbFYBdgGrmzuzsHUAEVLFkVhddAomA3i2d0cWfAURAr9bM5qZh/vrz268tj4c9bDkpb7oLZDegta0zuPk2qAhoZY/Z23V4XRJxhj1PuoecvYXAEY642jj08kUI7OHIy+xTrt+FwBpnfL48/QOsGLjl7Jsqze/gCCJb67uIvwF2VJxqlOlBUwAAAABJRU5ErkJggg==';
const ICON512 = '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';
const SW_JS = "const C='feiliao-v1';"
  + "self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(['/','/manifest.json','/icon-192.png','/icon-512.png'])).then(()=>self.skipWaiting()))});"
  + "self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});"
  + "self.addEventListener('fetch',e=>{const u=new URL(e.request.url);"
  + "if(e.request.method!=='GET'||u.pathname.startsWith('/api/')||u.pathname.startsWith('/auth/'))return;"
  + "e.respondWith(fetch(e.request).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r}).catch(()=>caches.match(e.request)))});";
http.createServer((req, res) => {
  res._req = req;
  const _wh = res.writeHead.bind(res);
  res.writeHead = (code, headers) => _wh(code, Object.assign({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self)',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; media-src 'self' data: blob: https:; connect-src 'self' https: wss:; font-src 'self' data:; frame-src https://player.bilibili.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://accounts.google.com https://github.com"
  }, headers || {}));
  const u = new URL(req.url, 'http://x');
  const url = u.pathname;
  const host = String(req.headers.host || '').toLowerCase();
  if (url === '/admin' || url === '/admin.html' || host.startsWith('admin.')) {
    if (url.startsWith('/api/') || url.startsWith('/auth/')) { /* fall through */ }
    else { return sendHtml(req, res, ADMIN_HTML); }
  }
  if (url === '/' || url === '/index.html') { return sendHtml(req, res, HTML); }
  if (url === '/privacy' || url === '/privacy.html') { return sendHtml(req, res, PRIVACY_HTML); }
  if (url === '/terms' || url === '/terms.html') { return sendHtml(req, res, TERMS_HTML); }
  if (url === '/.well-known/assetlinks.json') { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
    return res.end(JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: 'cd.cc.lh8.feiliao',
        sha256_cert_fingerprints: ['D6:2E:58:C4:5D:97:40:82:F5:C2:B0:89:CC:00:C8:82:CB:52:31:25:13:95:21:0B:18:00:C5:F1:91:5A:3E:A7'] } }])); }
  if (url === '/api/app-version') return json(res, 200, APP_VERSION);
  if (url === '/feiliao.apk') { const buf = Buffer.from(APK_B64, 'base64');
    res.writeHead(200, { 'Content-Type': 'application/vnd.android.package-archive',
      'Content-Length': buf.length,
      'Content-Disposition': 'attachment; filename=feiliao.apk',
      'Cache-Control': 'public, max-age=3600' });
    return res.end(buf); }
  if (url === '/api/location' && req.method === 'POST') return body(req, d => {
    const acc = requireAuth(req, res); if (!acc) return;
    if (d.clear) { delete acc.lastLocation; save(); return json(res, 200, { ok: true }); }
    const lat = Number(d.lat), lng = Number(d.lng);
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
      return json(res, 400, { error: '位置不对' });
    acc.lastLocation = { lat, lng, accuracy: Math.round(Number(d.accuracy) || 0), ts: Date.now() };
    save(); json(res, 200, { ok: true }); });
  if (url === '/manifest.json') { res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
    return res.end(JSON.stringify({ name: '飞聊', short_name: '飞聊', description: '飞聊聊天',
      start_url: '/', scope: '/', display: 'standalone', orientation: 'portrait',
      background_color: '#ededed', theme_color: '#07c160',
      icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }] })); }
  if (url === '/icon-192.png' || url === '/icon-512.png') {
    const buf = Buffer.from(url.includes('512') ? ICON512 : ICON192, 'base64');
    res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=31536000, immutable' });
    return res.end(buf); }
  if (url === '/sw.js') { res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(SW_JS); }
  if (url === '/api/config' || url === '/api/auth/config') {
    const configured = !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
    const ghConfigured = !!(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
    const st = adminSettings();
    return json(res, 200, { google: configured && st.googleLogin && !st.maintenance,
      googleEnabled: st.googleLogin, googleConfigured: configured,
      github: ghConfigured && st.githubLogin && !st.maintenance,
      githubEnabled: st.githubLogin, githubConfigured: ghConfigured,
      passwordLogin: st.passwordLogin, phoneLogin: st.phoneLogin,
      register: st.register, emailCode: st.emailCode, captcha: st.captcha,
      maintenance: st.maintenance, siteName: st.siteName }); }
  if (url === '/api/captcha/slider' && req.method === 'GET') {
    if (!captchaOn()) return json(res, 200, { ok: true, enabled: false });
    if (!rateLimit('slider|' + ipOf(req), 120, 60 * 1000))
      return json(res, 429, { error: '刷新太频繁了，稍后再试' });
    const c = makeSliderChallenge();
    return json(res, 200, { ok: true, enabled: true, challengeId: c.id, image: c.image,
      piece: c.piece, pieceTop: c.pieceTop, pieceWidth: c.pieceWidth }); }
  if (url === '/api/captcha/slider/verify' && req.method === 'POST') return body(req, d => {
    if (!captchaOn()) return json(res, 200, { ok: true, token: '' });
    if (!rateLimit('sliderverify|' + ipOf(req), 60, 60 * 1000))
      return json(res, 429, { error: '验证太频繁了，稍后再试' });
    const v = verifySlider(d);
    if (!v.ok) return json(res, 400, { error: v.error });
    json(res, 200, { ok: true, token: v.token }); });
  if (url === '/api/email/code' && req.method === 'POST') return body(req, d => {
    if (db.settings.maintenance === true) return json(res, 503, { error: '站点维护中，请稍后再来' });
    if (db.settings.emailCode === false) return json(res, 403, { error: '邮箱验证码已关闭，请用密码登录注册' });
    const email = String(d.email || d.identifier || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(res, 400, { error: '邮箱格式不对' });
    if (!rateLimit('emailcode|' + ipOf(req), 15, 10 * 60 * 1000))
      return json(res, 429, { error: '请求太频繁了，稍后再试' });
    if (!verifyCaptcha(d)) return json(res, 400, { error: '请先完成图片滑块验证' });
    const now = Date.now(), prev = emailCodes[email];
    if (prev && now - prev.lastSent < 60 * 1000) return json(res, 429, { error: '发得太频繁了，1分钟后再试' });
    if (!process.env.RESEND_API_KEY && process.env.FEILIAO_EMAIL_CODE_TEST !== '1')
      return json(res, 503, { error: '邮件服务待配置，暂时无法发送验证码，请用手机号+密码登录' });
    const code = String(Math.floor(100000 + Math.random() * 900000));
    emailCodes[email] = { hash: crypto.createHash('sha256').update(email + ':' + code).digest('hex'),
      exp: now + 15 * 60 * 1000, attempts: 0, lastSent: now };
    if (process.env.FEILIAO_EMAIL_CODE_TEST === '1' && !process.env.RESEND_API_KEY)
      return json(res, 200, { ok: true, testCode: code, hint: '本地测试模式' });
    const mailHtml = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
      '<body style="margin:0;padding:0;background:#f2f5f3;font-family:-apple-system,BlinkMacSystemFont,&quot;PingFang SC&quot;,&quot;Microsoft YaHei&quot;,sans-serif">' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f5f3;padding:32px 16px"><tr><td align="center">' +
      '<table role="presentation" width="420" cellpadding="0" cellspacing="0" style="max-width:420px;width:100%;background:#ffffff;border-radius:20px;overflow:hidden;box-shadow:0 8px 30px rgba(10,60,40,.10)">' +
      '<tr><td align="center" style="background:linear-gradient(135deg,#0bd06e,#07c160 55%,#06ad56);padding:28px 24px 22px">' +
      '<img src="https://lh8.cc.cd/icon-192.png" width="64" height="64" alt="飞聊" style="display:block;width:64px;height:64px;border-radius:16px;box-shadow:0 6px 16px rgba(0,0,0,.18)">' +
      '<div style="margin-top:12px;color:#ffffff;font-size:20px;font-weight:700;letter-spacing:2px">飞聊</div>' +
      '<div style="margin-top:4px;color:rgba(255,255,255,.85);font-size:12.5px;letter-spacing:1px">安全验证</div></td></tr>' +
      '<tr><td style="padding:26px 28px 8px;text-align:center;color:#555555;font-size:14px;line-height:1.7">你好，你的飞聊验证码是</td></tr>' +
      '<tr><td style="padding:8px 28px 4px"><div style="background:#eefaf3;border:1px solid #cdeed9;border-radius:16px;padding:20px 10px;text-align:center">' +
      '<span style="color:#07a050;font-size:38px;font-weight:800;letter-spacing:10px;font-family:ui-monospace,Menlo,Consolas,monospace">' + code + '</span></div></td></tr>' +
      '<tr><td style="padding:14px 28px 4px;text-align:center;color:#888888;font-size:13px;line-height:1.8">验证码 <b style="color:#07a050">15 分钟</b>内有效，请勿告诉任何人</td></tr>' +
      '<tr><td style="padding:18px 28px 26px"><div style="border-top:1px solid #f0f0f0;padding-top:16px;text-align:center;color:#b2b2b2;font-size:12px;line-height:1.8">' +
      '如非本人操作，请忽略本邮件，你的账号不会受到影响<br>飞聊 · <a href="https://lh8.cc.cd" style="color:#07a050;text-decoration:none">lh8.cc.cd</a></div></td></tr>' +
      '</table><div style="margin-top:16px;color:#c4cbc6;font-size:11.5px">本邮件由系统自动发送，请勿直接回复</div>' +
      '</td></tr></table></body></html>';
    const payload = JSON.stringify({ from: process.env.MAIL_FROM || '飞聊 <onboarding@resend.dev>',
      to: [email], subject: '飞聊验证码', html: mailHtml,
      text: '你的飞聊验证码是 ' + code + '，15分钟内有效。如非本人操作请忽略。' });
    const mreq = https.request({ hostname: 'api.resend.com', path: '/emails', method: 'POST',
      headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload) } }, mres => {
      let data = ''; mres.on('data', c => data += c); mres.on('end', () => {
        if (mres.statusCode >= 200 && mres.statusCode < 300) return json(res, 200, { ok: true });
        delete emailCodes[email];
        json(res, 502, { error: '邮件发送失败，请稍后再试' }); });
    });
    mreq.on('error', () => { delete emailCodes[email]; json(res, 502, { error: '邮件发送失败，请稍后再试' }); });
    mreq.end(payload);
  });
  if (url === '/api/qr-login/create' && req.method === 'POST') {
    if (db.settings.maintenance === true) return json(res, 503, { error: '站点维护中，请稍后再来' });
    if (!rateLimit('qrcreate|' + ipOf(req), 30, 10 * 60 * 1000))
      return json(res, 429, { error: '请求太频繁了，稍后再试' });
    const now = Date.now();
    Object.keys(qrLogins).forEach(k => { if (qrLogins[k].exp < now) delete qrLogins[k]; });
    const id = crypto.randomBytes(16).toString('hex');
    qrLogins[id] = { exp: now + 5 * 60 * 1000, token: '' };
    return json(res, 200, { ok: true, id, expiresAt: qrLogins[id].exp }); }
  if (url === '/api/qr-login/status' && req.method === 'GET') {
    const id = String(u.searchParams.get('id') || '');
    const rec = qrLogins[id];
    if (!rec || Date.now() > rec.exp) { if (rec) delete qrLogins[id];
      return json(res, 200, { ok: true, status: 'expired' }); }
    if (rec.token) { const t = rec.token; delete qrLogins[id];
      return json(res, 200, { ok: true, status: 'confirmed', token: t }); }
    return json(res, 200, { ok: true, status: 'waiting' }); }
  if (url === '/api/qr-login/confirm' && req.method === 'POST') return body(req, d => {
    const acc = requireAuth(req, res); if (!acc) return;
    const id = String(d.id || '');
    const rec = qrLogins[id];
    if (!rec || Date.now() > rec.exp) { if (rec) delete qrLogins[id];
      return json(res, 400, { error: '二维码已过期，请在电脑上刷新后重新扫码' }); }
    if (rec.token) return json(res, 400, { error: '这个二维码已经确认过了' });
    rec.token = makeToken(acc.username, req, 'web');
    recordLogin(acc, req);
    json(res, 200, { ok: true }); });
  if (url === '/api/register' && req.method === 'POST') return body(req, d => {
    if (db.settings.maintenance === true) return json(res, 503, { error: '站点维护中，请稍后再来' });
    if (db.settings.register === false) return json(res, 403, { error: '注册已关闭，请联系管理员' });
    if (!rateLimit('register|' + ipOf(req), 10, 60 * 60 * 1000))
      return json(res, 429, { error: '注册太频繁了，稍后再试' });
    const id = classifyId(d.username || d.identifier || d.email || d.phone);
    const password = String(d.password || '');
    const nick = String(d.nick || '').trim().slice(0, 20);
    if (!id) return json(res, 400, { error: '请输入正确的邮箱、手机号或用户名（3-20位字母/数字）' });
    if (id.kind === 'phone' && db.settings.phoneLogin === false)
      return json(res, 403, { error: '手机号注册已关闭，请用邮箱或用户名注册' });
    if (password.length < 6) return json(res, 400, { error: '密码至少6位' });
    if (!nick) return json(res, 400, { error: '昵称不能为空' });
    if (findAccount(id)) return json(res, 409, { error: id.kind === 'email' ? '邮箱已被注册' : id.kind === 'phone' ? '手机号已被注册' : '用户名已被注册' });
    if (Object.values(db.accounts).some(a => a.nick === nick)) return json(res, 409, { error: '昵称已被占用，换一个' });
    if (id.kind === 'email' && db.settings.emailCode !== false) {
      const v = verifyEmailCode(id.value, d.code);
      if (v !== 'ok') return json(res, 400, { error: emailCodeError(v) }); }
    const salt = crypto.randomBytes(16).toString('hex');
    let username = id.kind === 'username' ? id.value : (id.kind === 'email' ? id.value.split('@')[0].replace(/[^a-z0-9_]/g, '') : 'u' + id.value.slice(-10));
    if (username.length < 3) username = 'user' + username;
    let base = username, n = 1;
    while (db.accounts[username]) username = base + (++n);
    const acc = { username, email: id.kind === 'email' ? id.value : '', phone: id.kind === 'phone' ? id.value : '',
      salt, hash: hashPw(password, salt), nick, avatar: '', created: Date.now(), banned: false };
    db.accounts[username] = acc;
    db.users[nick] = { nick, avatar: '', lastSeen: Date.now() };
    recordLogin(acc, req);
    const token = makeToken(username, req);
    json(res, 200, { ok: true, token, user: publicAccount(acc) });
  });
  if (url === '/api/login' && req.method === 'POST') return body(req, d => {
    if (db.settings.maintenance === true) return json(res, 503, { error: '站点维护中，请稍后再来' });
    if (db.settings.passwordLogin === false)
      return json(res, 403, { error: '密码登录已关闭，请用验证码或第三方账号登录' });
    const id = classifyId(d.username || d.identifier || d.email || d.phone);
    if (id && id.kind === 'phone' && db.settings.phoneLogin === false)
      return json(res, 403, { error: '手机号登录已关闭，请用邮箱或用户名登录' });
    const loginKey = 'loginfail|' + ipOf(req);
    if (!ratePeek(loginKey, 10, 10 * 60 * 1000))
      return json(res, 429, { error: '登录失败太多次，请10分钟后再试' });
    const acc = id && findAccount(id);
    if (!acc || !acc.hash || hashPw(String(d.password || ''), acc.salt) !== acc.hash) {
      rateLimit(loginKey, 1000, 10 * 60 * 1000);
      return json(res, 401, { error: '账号或密码不对' }); }
    if (acc.banned) return json(res, 403, { error: '账号已被封禁' });
    recordLogin(acc, req);
    const token = makeToken(acc.username, req);
    json(res, 200, { ok: true, token, user: publicAccount(acc) });
  });
  if (url === '/api/login/code' && req.method === 'POST') return body(req, d => {
    if (db.settings.maintenance === true) return json(res, 503, { error: '站点维护中，请稍后再来' });
    if (db.settings.emailCode === false) return json(res, 403, { error: '邮箱验证码已关闭，请用密码登录' });
    const email = String(d.username || d.identifier || d.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email))
      return json(res, 400, { error: '验证码登录仅支持邮箱，请填邮箱或用密码登录' });
    const acc = Object.values(db.accounts).find(a => a.email === email) || null;
    const v = verifyEmailCode(email, d.code);
    if (v !== 'ok') return json(res, 401, { error: emailCodeError(v) });
    if (!acc) return json(res, 401, { error: '该邮箱还没注册，请先注册' });
    if (acc.banned) return json(res, 403, { error: '账号已被封禁' });
    recordLogin(acc, req);
    const token = makeToken(acc.username, req);
    json(res, 200, { ok: true, token, user: publicAccount(acc) });
  });
  if (url === '/auth/github') return oauthStart('github', res, u.searchParams.get('app') === '1');
  if (url === '/auth/github/callback') return oauthCallback('github', u, res, req);
  if (url === '/auth/google') {
    if (db.settings.maintenance === true) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<meta charset="utf-8"><body style="font-family:sans-serif;text-align:center;padding:60px 20px"><h2>维护中</h2><p>站点正在维护，请稍后再来。</p><a href="/">返回飞聊</a></body>'); }
    if (db.settings.googleLogin === false) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<meta charset="utf-8"><body style="font-family:sans-serif;text-align:center;padding:60px 20px"><h2>谷歌登录已关闭</h2><p>管理员已关闭谷歌登录，请用邮箱或手机号登录。</p><a href="/">返回飞聊</a></body>'); }
    const cid = process.env.GOOGLE_CLIENT_ID, secret = process.env.GOOGLE_CLIENT_SECRET;
    if (!cid || !secret) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<meta charset="utf-8"><body style="font-family:sans-serif;text-align:center;padding:60px 20px"><h2>谷歌登录待配置</h2><p>管理员配置 Google OAuth 后即可使用，请先用邮箱或手机号登录。</p><a href="/">返回飞聊</a></body>'); }
    const redirect = process.env.GOOGLE_REDIRECT_URI || 'https://lh8.cc.cd/auth/google/callback';
    const state = crypto.randomBytes(16).toString('hex');
    googleStates[state] = { ts: Date.now(), app: u.searchParams.get('app') === '1' };
    const q = new URLSearchParams({ client_id: cid, redirect_uri: redirect, response_type: 'code',
      scope: 'openid email profile', state, access_type: 'online', prompt: 'select_account' });
    res.writeHead(302, { Location: 'https://accounts.google.com/o/oauth2/v2/auth?' + q });
    return res.end(); }
  if (url === '/auth/google/callback') {
    const cid = process.env.GOOGLE_CLIENT_ID, secret = process.env.GOOGLE_CLIENT_SECRET;
    const fail = msg => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<meta charset="utf-8"><body style="font-family:sans-serif;text-align:center;padding:60px 20px"><h2>谷歌登录失败</h2><p>' + msg + '</p><a href="/">返回飞聊</a></body>'); };
    if (db.settings.googleLogin === false) return fail('谷歌登录已关闭');
    if (!cid || !secret) return fail('谷歌登录待配置');
    const code = u.searchParams.get('code'), state = u.searchParams.get('state');
    if (!code || !googleStates[state]) return fail('验证状态不对，请重试');
    const appFlag = !!(googleStates[state] && googleStates[state].app);
    delete googleStates[state];
    const redirect = process.env.GOOGLE_REDIRECT_URI || 'https://lh8.cc.cd/auth/google/callback';
    const postData = new URLSearchParams({ code, client_id: cid, client_secret: secret,
      redirect_uri: redirect, grant_type: 'authorization_code' }).toString();
    const treq = https.request({ hostname: 'oauth2.googleapis.com', path: '/token', method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(postData) } }, tres => {
      let data = ''; tres.on('data', c => data += c); tres.on('end', () => {
        let tok; try { tok = JSON.parse(data); } catch (e) {}
        if (!tok || !tok.access_token) return fail('换取谷歌令牌失败');
        https.get({ hostname: 'openidconnect.googleapis.com', path: '/v1/userinfo',
          headers: { Authorization: 'Bearer ' + tok.access_token } }, ures => {
          let ud = ''; ures.on('data', c => ud += c); ures.on('end', () => {
            let info; try { info = JSON.parse(ud); } catch (e) {}
            if (!info || !info.email) return fail('没拿到谷歌邮箱');
            const email = String(info.email).toLowerCase();
            let acc = Object.values(db.accounts).find(a => a.googleSub === info.sub || a.email === email);
            if (acc && acc.banned) return fail('账号已被封禁');
            if (!acc && db.settings.register === false) return fail('注册已关闭，请联系管理员');
            if (!acc) {
              let username = email.split('@')[0].replace(/[^a-z0-9_]/g, '') || 'google';
              if (username.length < 3) username = 'user' + username;
              let base = username, n = 1; while (db.accounts[username]) username = base + (++n);
              let nick = String(info.name || username).trim().slice(0, 20) || username;
              if (Object.values(db.accounts).some(a => a.nick === nick)) nick = (nick + Math.floor(Math.random() * 900 + 100)).slice(0, 20);
              acc = { username, email, phone: '', googleSub: info.sub, salt: '', hash: '',
                nick, avatar: info.picture || '', created: Date.now(), banned: false };
              db.accounts[username] = acc;
            } else { acc.googleSub = info.sub; if (!acc.email) acc.email = email;
              if (!acc.avatar && info.picture) acc.avatar = info.picture; }
            db.users[acc.nick] = { nick: acc.nick, avatar: acc.avatar || '', lastSeen: Date.now() };
            recordLogin(acc, req);
            const token = makeToken(acc.username, req, appFlag ? 'app' : 'web');
            res.writeHead(302, { Location: appFlag ? 'feiliao://auth?token=' + token : '/#token=' + token }); res.end();
          });
        }).on('error', () => fail('读取谷歌资料失败'));
      });
    });
    treq.on('error', () => fail('连接谷歌失败')); treq.end(postData);
    return; }
  if (url === '/api/logout' && req.method === 'POST') return body(req, d => {
    const h = req.headers.authorization || '';
    if (h.startsWith('Bearer ')) { revokeToken(h.slice(7)); delete db.sessions[h.slice(7)]; }
    save(); json(res, 200, { ok: true });
  });
  if (url === '/api/sessions' && req.method === 'GET') { const acc = requireAuth(req, res); if (!acc) return;
    const cur = (req.headers.authorization || '').slice(7);
    const list = Object.entries(db.sessions)
      .filter(([t, v]) => v.username === acc.username)
      .map(([t, v]) => ({ id: sessionId(t), device: v.device || 'unknown',
        ip: v.ip || '', ua: v.ua || '', ts: v.ts || 0, current: t === cur }))
      .sort((a, b) => b.ts - a.ts);
    return json(res, 200, { ok: true, sessions: list }); }
  if (url === '/api/sessions/lock-web' && req.method === 'POST') return body(req, d => {
    const acc = requireAuth(req, res); if (!acc) return;
    const cur = (req.headers.authorization || '').slice(7);
    let n = 0;
    Object.entries(db.sessions).forEach(([t, v]) => {
      if (v.username === acc.username && v.device === 'web' && t !== cur) { revokeToken(t); delete db.sessions[t]; n++; } });
    save(); json(res, 200, { ok: true, kicked: n }); });
  if (url === '/api/sessions/kick' && req.method === 'POST') return body(req, d => {
    const acc = requireAuth(req, res); if (!acc) return;
    const id = String(d.id || '');
    const hit = Object.entries(db.sessions)
      .find(([t, v]) => v.username === acc.username && sessionId(t) === id);
    if (!hit) return json(res, 404, { error: '设备不存在或已退出' });
    revokeToken(hit[0]); delete db.sessions[hit[0]]; save(); json(res, 200, { ok: true }); });
  if (url.startsWith('/api/account/')) { const acc = requireAuth(req, res); if (!acc) return;
    const action = url.slice('/api/account/'.length);
    if (action === 'info' && req.method === 'GET')
      return json(res, 200, { ok: true, user: publicAccount(acc), hasPassword: !!acc.hash });
    if (action === 'privacy' && req.method === 'GET')
      return json(res, 200, { ok: true, privacy: Object.assign(
        { friendVerify: false, momentsScope: 'all', showOnline: true, locShare: true },
        acc.privacy || {}) });
    if (req.method !== 'POST') return json(res, 405, { error: '方法不对' });
    if (!rateLimit('account|' + acc.username, 30, 10 * 60 * 1000))
      return json(res, 429, { error: '操作太频繁了，稍后再试' });
    return body(req, d => {
      const checkPw = pw => !acc.hash || hashPw(String(pw || ''), acc.salt) === acc.hash;
      if (action === 'privacy') {
        const cur = Object.assign({ friendVerify: false, momentsScope: 'all', showOnline: true, locShare: true }, acc.privacy || {});
        if (typeof d.friendVerify === 'boolean') cur.friendVerify = d.friendVerify;
        if (['all', '3d', 'self'].includes(d.momentsScope)) cur.momentsScope = d.momentsScope;
        if (typeof d.showOnline === 'boolean') cur.showOnline = d.showOnline;
        if (typeof d.locShare === 'boolean') { cur.locShare = d.locShare;
          if (!d.locShare) delete acc.lastLocation; }
        acc.privacy = cur; save();
        return json(res, 200, { ok: true, privacy: cur });
      }
      if (action === 'bind-phone') {
        const id = classifyId(d.phone);
        if (!id || id.kind !== 'phone') return json(res, 400, { error: '手机号格式不对' });
        if (!checkPw(d.password)) return json(res, 401, { error: '密码不对' });
        if (Object.values(db.accounts).some(a => a !== acc && (a.phone === id.value || a.username === id.value)))
          return json(res, 409, { error: '手机号已被其他账号绑定' });
        acc.phone = id.value; save();
        return json(res, 200, { ok: true, user: publicAccount(acc) });
      }
      if (action === 'bind-email') {
        const email = String(d.email || '').trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(res, 400, { error: '邮箱格式不对' });
        if (!checkPw(d.password)) return json(res, 401, { error: '密码不对' });
        if (Object.values(db.accounts).some(a => a !== acc && a.email === email))
          return json(res, 409, { error: '邮箱已被其他账号绑定' });
        if (db.settings.emailCode !== false) {
          const v = verifyEmailCode(email, d.code);
          if (v !== 'ok') return json(res, 400, { error: emailCodeError(v) });
        }
        acc.email = email; save();
        return json(res, 200, { ok: true, user: publicAccount(acc) });
      }
      if (action === 'change-password') {
        const np = String(d.newPassword || '');
        if (np.length < 6) return json(res, 400, { error: '新密码至少6位' });
        if (acc.hash && !checkPw(d.oldPassword)) return json(res, 401, { error: '原密码不对' });
        acc.salt = crypto.randomBytes(16).toString('hex');
        acc.hash = hashPw(np, acc.salt);
        acc.sessionEpoch = (acc.sessionEpoch || 0) + 1;
        Object.keys(db.sessions).forEach(t => {
          if (db.sessions[t].username === acc.username) { revokeToken(t); delete db.sessions[t]; } });
        save();
        const token = makeToken(acc.username, req);
        return json(res, 200, { ok: true, token, user: publicAccount(acc) });
      }
      if (action === 'delete') {
        if (!checkPw(d.password)) return json(res, 401, { error: '密码不对' });
        Object.keys(db.sessions).forEach(t => {
          if (db.sessions[t].username === acc.username) { revokeToken(t); delete db.sessions[t]; } });
        delete db.users[acc.nick];
        delete db.accounts[acc.username];
        save();
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: '接口不存在' });
    }); }
  if (url === '/api/me') { const acc = requireAuth(req, res); if (!acc) return;
    return json(res, 200, { user: publicAccount(acc) }); }
  if (url === '/api/profile' && req.method === 'POST') { const acc = requireAuth(req, res); if (!acc) return;
    return body(req, d => {
      const nick = String(d.nick || '').trim().slice(0, 20);
      if (!nick) return json(res, 400, { error: '昵称不能为空' });
      if (Object.values(db.accounts).some(a => a !== acc && a.nick === nick))
        return json(res, 409, { error: '昵称已被占用，换一个' });
      let avatar = String(d.avatar || ''); if (avatar.length > 200 * 1024) avatar = '';
      const old = acc.nick; acc.nick = nick; acc.avatar = avatar;
      if (old !== nick) { db.users[nick] = db.users[old] || { nick }; delete db.users[old];
        db.rooms.forEach(r => { if (r.type === 'dm' && r.members) r.members = r.members.map(m => m === old ? nick : m); }); }
      db.users[nick] = { nick, avatar, lastSeen: Date.now() };
      save(); json(res, 200, { ok: true, user: publicAccount(acc) });
    }); }
  if (url.startsWith('/api/media/')) {
    const item = db.media[url.slice('/api/media/'.length)];
    if (!item) { res.writeHead(404); return res.end('not found'); }
    const buf = Buffer.from(item.data, 'base64');
    const dl = u.searchParams.get('download');
    const baseHeaders = { 'Content-Type': item.mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=31536000, immutable', ...(dl ? { 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(dl) } : {}) };
    const range = req.headers.range && String(req.headers.range).match(/^bytes=(\d*)-(\d*)$/);
    if (range && (range[1] || range[2])) {
      let start = range[1] ? parseInt(range[1]) : Math.max(0, buf.length - parseInt(range[2]));
      let end = range[1] && range[2] ? Math.min(parseInt(range[2]), buf.length - 1) : buf.length - 1;
      if (start > end || start >= buf.length) { res.writeHead(416, { 'Content-Range': 'bytes */' + buf.length }); return res.end(); }
      res.writeHead(206, { ...baseHeaders, 'Content-Range': 'bytes ' + start + '-' + end + '/' + buf.length, 'Content-Length': end - start + 1 });
      return res.end(buf.slice(start, end + 1));
    }
    res.writeHead(200, { ...baseHeaders, 'Content-Length': buf.length });
    return res.end(buf);
  }
  if (url === '/api/events') { const acc = requireAuth(req, res); if (!acc) return;
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform', 'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no' });
    res.write('retry: 3000\n\n');
    res.write('event: hello\ndata: {"ok":true}\n\n');
    const client = { res, username: acc.username, nick: acc.nick };
    sseClients.add(client);
    presence[acc.nick] = Date.now();
    const hb = setInterval(() => { try { res.write(': ping\n\n'); presence[acc.nick] = Date.now(); }
      catch (e) { clearInterval(hb); sseClients.delete(client); } }, 25000);
    const cleanup = () => { clearInterval(hb); sseClients.delete(client); };
    req.on('close', cleanup); res.on('close', cleanup); res.on('error', cleanup);
    return; }
  if (url === '/api/state') { const acc = requireAuth(req, res); if (!acc) return;
    const room = u.searchParams.get('room') || 'hall';
    ensureHall();
    const ftRoom = { id: 'ft_' + acc.username, name: '文件传输助手', type: 'ft', ts: 0 };
    if (room.startsWith('ft_') && room !== ftRoom.id)
      return json(res, 403, { error: '无权访问这个会话' });
    const nick = acc.nick;
    const hbNow = Date.now(), hbPrev = presence[nick] || 0;
    if (hbPrev && hbNow > hbPrev) { // 在线时长：按心跳间隔累加，单次封顶15秒防挂机虚增
      acc.totalOnlineSec = (acc.totalOnlineSec || 0) + Math.min(hbNow - hbPrev, 15000) / 1000;
      if (hbNow - (global.__onlineSaveAt || 0) > 30000) { global.__onlineSaveAt = hbNow; save(); } }
presence[nick] = hbNow; db.users[nick] = { nick, avatar: acc.avatar || '', lastSeen: hbNow };
    const now = Date.now();
    const hiddenOnline = new Set(Object.values(db.accounts)
      .filter(a => a.privacy && a.privacy.showOnline === false && a.nick !== nick).map(a => a.nick));
    const online = Object.keys(presence).filter(n => now - presence[n] < 15000 && !hiddenOnline.has(n));
    let sig = [];
    if (nick && signals[nick]) { sig = signals[nick]; signals[nick] = []; }
    const clearedAt = (acc.clearedRooms || {})[room] || 0;
    const msgs = db.messages.filter(m => (m.room || 'hall') === room && m.ts > clearedAt).slice(-100).map(publicMsg);
    const visibleRooms = [ftRoom].concat(db.rooms.filter(r => !(acc.leftRooms || []).includes(r.id) && (r.type !== 'dm' || (r.members || []).includes(nick))));
    const conversations = visibleRooms.map(r => {
      const rm = db.messages.filter(m => (m.room || 'hall') === r.id && m.ts > ((acc.clearedRooms || {})[r.id] || 0));
      const last = rm.length ? publicMsg(rm[rm.length - 1]) : null;
      return { room: r, count: rm.length, last, times: rm.slice(-100).map(m => [m.ts, m.nick]) };
    });
    const contacts = Object.values(db.accounts).filter(a => !a.banned).map(a => ({ nick: a.nick, username: a.username, avatar: a.avatar || '', lastSeen: (db.users[a.nick] || {}).lastSeen || a.created, online: online.includes(a.nick) && !(a.privacy && a.privacy.showOnline === false && a.nick !== nick) }))
      .sort((a, b) => (b.online - a.online) || (b.lastSeen - a.lastSeen));
    return json(res, 200, { messages: msgs, rooms: visibleRooms, conversations, contacts, announcement: db.announcement, online, signals: sig, ...stats() });
  }
  if (url === '/api/rooms' && req.method === 'POST') { const acc = requireAuth(req, res); if (!acc) return; return body(req, d => {
    if (d.dm) { const a = acc.nick, b = String(d.dm).trim().slice(0, 20);
      if (!a || !b || a === b) return json(res, 400, { error: '私聊对象不对' });
      if (db.banned.includes(a)) return json(res, 403, { error: '你已被管理员封禁' });
      const members = [a, b].sort();
      let dmRoom = db.rooms.find(r => r.type === 'dm' && (r.members || []).join('|') === members.join('|'));
      if (!dmRoom) { dmRoom = { id: 'dm' + Date.now().toString(36) + Math.floor(Math.random() * 999), name: members.join('、'), type: 'dm', members, ts: Date.now() };
        db.rooms.push(dmRoom); save(); }
      return json(res, 200, { ok: true, room: dmRoom }); }
    const name = String(d.name || '').trim().slice(0, 20);
    if (!name) return json(res, 400, { error: '群名不能为空' });
    if (db.banned.includes(acc.nick)) return json(res, 403, { error: '你已被管理员封禁' });
    const exist = db.rooms.find(r => r.type !== 'dm' && r.name === name);
    if (exist) { if (acc.leftRooms) acc.leftRooms = acc.leftRooms.filter(x => x !== exist.id); save(); return json(res, 200, { ok: true, room: exist }); }
    if (db.rooms.length >= 50) return json(res, 400, { error: '群聊数量已达上限' });
    const room = { id: 'r' + Date.now().toString(36) + Math.floor(Math.random() * 999), name, ts: Date.now() };
    db.rooms.push(room); save(); broadcast('state', { kind: 'room' });
    json(res, 200, { ok: true, room });
  }); }
  if (url === '/api/chat/clear' && req.method === 'POST') { const acc = requireAuth(req, res); if (!acc) return; return body(req, d => {
    const room = String(d.room || ''); if (!room) return json(res, 400, { error: '会话不对' });
    if (!acc.clearedRooms) acc.clearedRooms = {};
    acc.clearedRooms[room] = Date.now(); save(); json(res, 200, { ok: true });
  }); }
  if (url === '/api/chat/leave' && req.method === 'POST') { const acc = requireAuth(req, res); if (!acc) return; return body(req, d => {
    const room = String(d.room || '');
    if (!room || room === 'hall' || room.startsWith('ft_')) return json(res, 400, { error: '这个会话不能退出' });
    if (!acc.leftRooms) acc.leftRooms = [];
    if (!acc.leftRooms.includes(room)) acc.leftRooms.push(room);
    save(); json(res, 200, { ok: true });
  }); }
  if (url === '/api/chat/rename' && req.method === 'POST') { const acc = requireAuth(req, res); if (!acc) return; return body(req, d => {
    const r = db.rooms.find(x => x.id === d.room && x.type !== 'dm');
    const name = String(d.name || '').trim().slice(0, 20);
    if (!r || !name) return json(res, 400, { error: '群名不能为空' });
    r.name = name; save(); broadcast('state', { kind: 'room' }); json(res, 200, { ok: true, room: r });
  }); }
  if (url === '/api/chat/notice' && req.method === 'POST') { const acc = requireAuth(req, res); if (!acc) return; return body(req, d => {
    const r = db.rooms.find(x => x.id === d.room && x.type !== 'dm');
    if (!r) return json(res, 404, { error: '群聊不存在' });
    r.notice = String(d.text || '').trim().slice(0, 200); save();
    broadcast('state', { kind: 'room' }); json(res, 200, { ok: true, room: r });
  }); }
  if (url === '/api/send' && req.method === 'POST') { const acc = requireAuth(req, res); if (!acc) return;
    if (!rateLimit('send|' + acc.username, 60, 60 * 1000))
      return json(res, 429, { error: '发得太快了，稍等一下' });
    return body(req, d => {
    const nick = acc.nick;
    const type = ['text', 'image', 'video', 'audio', 'file', 'sticker', 'location', 'redpacket'].includes(d.type) ? d.type : 'text';
    if (String(d.room || '').startsWith('ft_') && d.room !== 'ft_' + acc.username)
      return json(res, 403, { error: '无权访问这个会话' });
    const room = (d.room === 'ft_' + acc.username || db.rooms.some(r => r.id === d.room)) ? d.room : 'hall';
    let avatar = acc.avatar || '';
    if (!nick) return json(res, 400, { error: '昵称不能为空' });
    if (db.banned.includes(nick)) return json(res, 403, { error: '你已被管理员封禁' });
    const msg = { id: Date.now() + Math.floor(Math.random() * 1000), nick, avatar, type, room, ts: Date.now() };
    if (d.quote && d.quote.text) msg.quote = { nick: String(d.quote.nick || '').slice(0, 20), text: String(d.quote.text).slice(0, 120) };
    if (type === 'text' || type === 'sticker') {
      msg.text = String(d.text || '').trim().slice(0, 500);
      if (!msg.text) return json(res, 400, { error: '内容不能为空' });
    } else if (type === 'location') {
      msg.lat = Number(d.lat); msg.lng = Number(d.lng);
      if (!isFinite(msg.lat) || !isFinite(msg.lng)) return json(res, 400, { error: '位置不对' });
      msg.text = String(d.text || '我的位置').slice(0, 80);
    } else if (type === 'redpacket') {
      msg.amount = Math.min(99999, Math.max(0.01, Number(d.amount) || 0));
      msg.note = String(d.note || '恭喜发财').slice(0, 40); msg.claimedBy = []; msg.text = msg.note;
    } else {
      const media = String(d.media || '');
      const m = media.match(/^data:([\w/+.-]+);base64,(.+)$/s);
      if (!m) return json(res, 400, { error: '媒体格式不对' });
      if (media.length > MEDIA_LIMIT[type]) return json(res, 413, { error: '文件太大了' });
      const mediaId = 'm' + Date.now().toString(36) + Math.floor(Math.random() * 1e6);
      db.media[mediaId] = { mime: m[1], data: m[2] };
      msg.mediaId = mediaId; msg.text = ''; if (type === 'file') msg.fileName = String(d.fileName || '文件').slice(0, 80);
      if (type === 'audio') msg.dur = Math.min(600, Math.max(1, parseInt(d.dur) || 1));
    }
    db.messages.push(msg);
    if (db.messages.length > 2000) { const drop = db.messages.splice(0, db.messages.length - 2000); drop.forEach(x => { if (x.mediaId) delete db.media[x.mediaId]; }); }
    save(); broadcastMsg(msg);
    json(res, 200, { ok: true, id: msg.id });
  }); }
  if (url === '/api/delete' && req.method === 'POST') { const acc = requireAuth(req, res); if (!acc) return; return body(req, d => {
    const target = db.messages.find(m => m.id === d.id && m.nick === acc.nick);
    if (target && target.mediaId) delete db.media[target.mediaId];
    db.messages = db.messages.filter(m => m !== target); save();
    if (target) broadcast('msg', { room: target.room, type: 'delete', id: target.id }, c => roomVisibleTo(target.room, c));
    json(res, 200, { ok: true });
  }); }
  if (url === '/api/call' && req.method === 'POST') { const acc = requireAuth(req, res); if (!acc) return; return body(req, d => {
    const from = acc.nick, to = String(d.to || '').trim().slice(0, 20);
    if (!from || !to || !d.data) return json(res, 400, { error: '参数不全' });
    pushSignal(to, { from, data: d.data, ts: Date.now() });
    json(res, 200, { ok: true, online: !!(presence[to] && Date.now() - presence[to] < 10000) });
  }); }
  if (url === '/api/recall' && req.method === 'POST') { const acc = requireAuth(req, res); if (!acc) return; return body(req, d => {
    const m = db.messages.find(x => x.id === d.id && x.nick === acc.nick);
    if (!m) return json(res, 404, { error: '消息不存在' });
    if (Date.now() - m.ts > 2 * 60 * 1000) return json(res, 400, { error: '超过2分钟，不能撤回了' });
    if (m.mediaId) delete db.media[m.mediaId];
    m.type = 'recalled'; m.text = ''; m.mediaId = ''; m.quote = null; save(); broadcastMsg(m);
    json(res, 200, { ok: true });
  }); }
  if (url === '/api/redpacket' && req.method === 'POST') { const acc = requireAuth(req, res); if (!acc) return; return body(req, d => {
    const m = db.messages.find(x => x.id === d.id && x.type === 'redpacket');
    const nick = acc.nick;
    if (!m || !nick) return json(res, 404, { error: '红包不存在' });
    if (!m.claimedBy) m.claimedBy = [];
    if (!m.claimedBy.includes(nick)) { m.claimedBy.push(nick); save(); }
    json(res, 200, { ok: true, amount: m.amount, claimedBy: m.claimedBy });
  }); }
  if (url === '/api/moments' && req.method === 'GET') { const acc = requireAuth(req, res); if (!acc) return;
    const now = Date.now();
    const visible = db.moments.filter(mo => {
      if (mo.nick === acc.nick) return true;
      const author = Object.values(db.accounts).find(a => a.nick === mo.nick);
      const scope = (author && author.privacy && author.privacy.momentsScope) || 'all';
      if (scope === 'self') return false;
      if (scope === '3d' && now - (mo.ts || 0) > 3 * 24 * 3600 * 1000) return false;
      return true;
    });
    return json(res, 200, { moments: visible.slice(-100).reverse() });
  }
  if (url === '/api/moments' && req.method === 'POST') { const acc = requireAuth(req, res); if (!acc) return; return body(req, d => {
    const nick = acc.nick;
    if (db.banned.includes(nick)) return json(res, 403, { error: '你已被管理员封禁' });
    if (d.action === 'like' || d.action === 'comment' || d.action === 'delete') {
      const mo = db.moments.find(x => x.id === d.id);
      if (!mo) return json(res, 404, { error: '动态不存在' });
      if (d.action === 'like') { mo.likes = mo.likes || [];
        mo.likes = mo.likes.includes(nick) ? mo.likes.filter(x => x !== nick) : [...mo.likes, nick]; }
      if (d.action === 'comment') { const t = String(d.text || '').trim().slice(0, 200);
        if (!t) return json(res, 400, { error: '评论不能为空' });
        (mo.comments = mo.comments || []).push({ nick, text: t, ts: Date.now() }); }
      if (d.action === 'delete') { if (mo.nick !== nick) return json(res, 403, { error: '只能删自己的动态' });
        if (mo.mediaId) delete db.media[mo.mediaId];
        db.moments = db.moments.filter(x => x !== mo); }
      save(); return json(res, 200, { ok: true });
    }
    const text = String(d.text || '').trim().slice(0, 500);
    let mediaId = '';
    if (d.media) { const m = String(d.media).match(/^data:([\w/+.-]+);base64,(.+)$/s);
      if (!m || String(d.media).length > MEDIA_LIMIT.image) return json(res, 413, { error: '图片太大了' });
      mediaId = 'mo' + Date.now().toString(36) + Math.floor(Math.random() * 1e6);
      db.media[mediaId] = { mime: m[1], data: m[2] }; }
    if (!text && !mediaId) return json(res, 400, { error: '写点什么或发张图' });
    let avatar = acc.avatar || '';
    const mo = { id: Date.now() + Math.floor(Math.random() * 1000), nick, avatar, text, mediaId, likes: [], comments: [], ts: Date.now() };
    db.moments.push(mo); if (db.moments.length > 500) db.moments.splice(0, db.moments.length - 500);
    save(); json(res, 200, { ok: true, id: mo.id });
  }); }
  if (url === '/api/music/hot' && req.method === 'GET') { const acc = requireAuth(req, res); if (!acc) return;
    if (!rateLimit('music|' + acc.username, 60, 60 * 1000))
      return json(res, 429, { error: '请求太频繁了，稍后再试' });
    return fetchMusicHot().then(songs => json(res, 200, { ok: songs.length > 0, songs })); }
  if (url === '/api/music/search' && req.method === 'GET') { const acc = requireAuth(req, res); if (!acc) return;
    const q = String(u.searchParams.get('q') || '').trim().slice(0, 60);
    if (!q) return json(res, 400, { error: '输入歌名或歌手再搜' });
    if (!rateLimit('music|' + acc.username, 60, 60 * 1000))
      return json(res, 429, { error: '搜得太频繁了，稍后再试' });
    return fetchMusicSearch(q).then(songs => json(res, 200, { ok: songs.length > 0, songs })); }
  if (url === '/api/websearch' && req.method === 'GET') { const acc = requireAuth(req, res); if (!acc) return;
    const q = String(u.searchParams.get('q') || '').trim().slice(0, 80);
    if (!q) return json(res, 400, { error: '输入关键词再搜' });
    if (!rateLimit('websearch|' + acc.username, 30, 60 * 1000))
      return json(res, 429, { error: '搜得太频繁了，稍后再试' });
    return fetchWebSearch(q).then(d => json(res, 200, { ok: d.ok, results: d.results,
      engines: { baidu: 'https://www.baidu.com/s?wd=' + encodeURIComponent(q),
        bing: 'https://www.bing.com/search?q=' + encodeURIComponent(q) } })); }
  if (url === '/api/bili-author' && req.method === 'GET') { const acc = requireAuth(req, res); if (!acc) return;
    if (!rateLimit('biliauthor|' + acc.username, 60, 60 * 1000))
      return json(res, 429, { error: '请求太频繁了，稍后再试' });
    const nickQ = String(u.searchParams.get('nick') || '').slice(0, 40);
    if (nickQ) { // 本地用户主页
      const target = Object.values(db.accounts).find(a => a.nick === nickQ);
      const works = db.videos.filter(v => !v.sample && v.nick === nickQ)
        .sort((a, b) => b.ts - a.ts).slice(0, 60).map(v => {
          const meta = db.videoMeta[v.id] || {}; const likes = v.likes || meta.likes || [];
          return { id: v.id, nick: v.nick, avatar: v.avatar || '', text: v.text || '',
            url: v.url || (v.mediaId ? '/api/media/' + v.mediaId : ''), type: v.type || 'video',
            bvid: v.bvid || '', cover: v.cover || '', play: v.play || 0, sample: false,
            mine: v.nick === acc.nick, likes: likes.length, liked: likes.includes(acc.nick),
            comments: v.comments || meta.comments || [], ts: v.ts }; });
      const likeNum = works.reduce((n, v) => n + (v.likes || 0), 0);
      return json(res, 200, { ok: true, author: { local: true, nick: nickQ,
        avatar: (target && target.avatar) || (works[0] && works[0].avatar) || '',
        sign: target ? '飞聊号：' + target.username : '飞聊用户',
        fans: 0, following: 0, likeNum, archiveCount: works.length, works } });
    }
    let mid = Number(u.searchParams.get('mid')) || 0;
    const bvid = String(u.searchParams.get('bvid') || '');
    const resolve = (!mid && /^BV[0-9A-Za-z]{10}$/.test(bvid))
      ? fetchBiliMeta(bvid).then(m => { mid = (m && m.mid) || 0; }) : Promise.resolve();
    return resolve.then(() => {
      if (!mid) return json(res, 200, { ok: false, author: null });
      return fetchBiliAuthor(mid).then(author => json(res, 200, { ok: !!author, author }));
    });
  }
  if (url === '/api/bili-meta' && req.method === 'GET') { const acc = requireAuth(req, res); if (!acc) return;
    const bvid = String(u.searchParams.get('bvid') || '');
    if (!/^BV[0-9A-Za-z]{10}$/.test(bvid)) return json(res, 400, { error: 'BV号不对' });
    if (!rateLimit('bilimeta|' + acc.username, 120, 60 * 1000))
      return json(res, 429, { error: '请求太频繁了，稍后再试' });
    return fetchBiliMeta(bvid).then(meta => json(res, 200, { ok: !!meta, meta }));
  }
  if ((url === '/api/bili-play' || url === '/api/bili-stream') && req.method === 'GET') {
    if (!req.headers.authorization && u.searchParams.get('token'))
      req.headers.authorization = 'Bearer ' + u.searchParams.get('token');
    const acc = requireAuth(req, res); if (!acc) return;
    const bvid = String(u.searchParams.get('bvid') || '');
    if (!/^BV[0-9A-Za-z]{10}$/.test(bvid)) return json(res, 400, { error: 'BV号不对' });
    if (url === '/api/bili-play') {
      if (!rateLimit('biliplay|' + acc.username, 60, 60 * 1000))
        return json(res, 429, { error: '请求太频繁了，稍后再试' });
      return fetchBiliPlayUrl(bvid).then(playUrl => {
        if (!playUrl) return json(res, 502, { error: 'B站直链获取失败，去B站看吧',
          fallback: 'https://www.bilibili.com/video/' + bvid });
        json(res, 200, { ok: true, url: '/api/bili-stream?bvid=' + encodeURIComponent(bvid) });
      });
    }
    if (!rateLimit('bilistream|' + acc.username, 600, 60 * 1000))
      return json(res, 429, { error: '请求太频繁了，稍后再试' });
    return fetchBiliPlayUrl(bvid).then(playUrl => {
      if (!playUrl) { res.writeHead(502); return res.end('no play url'); }
      proxyBiliStream(req, res, playUrl, 0);
    });
  }
  if (url === '/api/videos/search' && req.method === 'GET') { const acc = requireAuth(req, res); if (!acc) return;
    const q = String(u.searchParams.get('q') || '').trim().slice(0, 50);
    if (!q) return json(res, 400, { error: '输入关键词再搜' });
    if (!rateLimit('videosearch|' + acc.username, 30, 60 * 1000))
      return json(res, 429, { error: '搜得太频繁了，稍后再试' });
    const pn = Math.min(20, Math.max(1, parseInt(u.searchParams.get('pn')) || 1));
    return fetchBiliSearch(q, pn).then(bili => {
      const ql = q.toLowerCase();
      const local = db.videos.filter(v =>
        String(v.text || '').toLowerCase().includes(ql) ||
        String(v.nick || '').toLowerCase().includes(ql))
        .sort((a, b) => ((a.sample ? 1 : 0) - (b.sample ? 1 : 0)) || (b.ts - a.ts));
      const seenBvid = new Set(local.map(v => v.bvid).filter(Boolean));
      const merged = local.concat(bili.list.filter(v => !seenBvid.has(v.bvid)));
      const list = merged.slice(0, 80).map(v => {
        const meta = db.videoMeta[v.id] || {};
        const likes = v.likes || meta.likes || [];
        return { id: v.id, nick: v.nick, avatar: v.avatar || '', text: v.text || '',
          url: v.url || (v.mediaId ? '/api/media/' + v.mediaId : ''), type: v.type || 'video',
          bvid: v.bvid || '', cover: v.cover || '', play: v.play || 0,
          sample: !!v.sample, searched: !!v.searched,
          mine: v.nick === acc.nick && !v.sample,
          likes: likes.length, liked: likes.includes(acc.nick),
          comments: v.comments || meta.comments || [], ts: v.ts }; });
      json(res, 200, { videos: list, q, pn, biliOk: bili.ok,
        biliCount: bili.list.length, localCount: local.length });
    });
  }
  if (url === '/api/videos' && req.method === 'GET') { const acc = requireAuth(req, res); if (!acc) return;
    const pn = Math.min(20, Math.max(1, parseInt(u.searchParams.get('pn')) || 1));
    return enrichSeedOwners().then(() => fetchBiliPopular(pn)).then(popular => {
      const userPosts = db.videos.filter(v => !v.sample).sort((a, b) => b.ts - a.ts);
      const seeds = db.videos.filter(v => v.sample);
      const seenBvid = new Set(seeds.map(v => v.bvid).filter(Boolean));
      const merged = userPosts.concat(shuffleArr(seeds.concat(popular.filter(v => !seenBvid.has(v.bvid)))));
      const list = merged.slice(0, 120).map(v => {
        const meta = db.videoMeta[v.id] || {};
        const likes = v.likes || meta.likes || [];
        return { id: v.id, nick: v.nick, avatar: v.avatar || '', text: v.text || '',
          url: v.url || (v.mediaId ? '/api/media/' + v.mediaId : ''), type: v.type || 'video',
          bvid: v.bvid || '', cover: v.cover || '', sample: !!v.sample, popular: !!v.popular,
          mine: v.nick === acc.nick && !v.sample,
          likes: likes.length, liked: likes.includes(acc.nick),
          comments: v.comments || meta.comments || [], ts: v.ts }; });
      json(res, 200, { videos: list, pn, popularCount: popular.length });
    });
  }
  if (url === '/api/videos' && req.method === 'POST') { const acc = requireAuth(req, res); if (!acc) return; return body(req, d => {
    const nick = acc.nick;
    if (db.banned.includes(nick)) return json(res, 403, { error: '你已被管理员封禁' });
    if (d.action === 'like' || d.action === 'comment' || d.action === 'delete') {
      let v = db.videos.find(x => String(x.id) === String(d.id));
      if (!v && /^bili-BV[0-9A-Za-z]{10}$/.test(String(d.id))) {
        if (d.action === 'delete') return json(res, 403, { error: 'B站热门视频不能删除' });
        v = db.videoMeta[d.id] = db.videoMeta[d.id] || { likes: [], comments: [] };
        v.sample = true;
      }
      if (!v) return json(res, 404, { error: '视频不存在' });
      if (d.action === 'like') { v.likes = v.likes || [];
        v.likes = v.likes.includes(nick) ? v.likes.filter(x => x !== nick) : [...v.likes, nick]; }
      if (d.action === 'comment') {
        if (!rateLimit('videocomment|' + acc.username, 60, 60 * 1000))
          return json(res, 429, { error: '评论太频繁了，稍后再试' });
        const t = String(d.text || '').trim().slice(0, 200);
        if (!t) return json(res, 400, { error: '评论不能为空' });
        (v.comments = v.comments || []).push({ nick, text: t, ts: Date.now() });
        if (v.comments.length > 500) v.comments.splice(0, v.comments.length - 500); }
      if (d.action === 'delete') {
        if (v.sample) return json(res, 403, { error: '示例视频不能删除' });
        if (v.nick !== nick) return json(res, 403, { error: '只能删自己的视频' });
        if (v.mediaId) delete db.media[v.mediaId];
        db.videos = db.videos.filter(x => x !== v); }
      const mk = Object.keys(db.videoMeta);
      if (mk.length > 500) mk.slice(0, mk.length - 500).forEach(k => delete db.videoMeta[k]);
      save(); return json(res, 200, { ok: true, likes: (v.likes || []).length,
        liked: (v.likes || []).includes(nick), comments: v.comments || [] });
    }
    if (!rateLimit('videopost|' + acc.username, 20, 60 * 60 * 1000))
      return json(res, 429, { error: '发布太频繁了，稍后再试' });
    const text = String(d.text || '').trim().slice(0, 200);
    if (d.bvid || d.type === 'bilibili') {
      const bm = String(d.bvid || '').match(/BV[0-9A-Za-z]{10}/);
      if (!bm) return json(res, 400, { error: 'BV号不对，粘贴B站视频链接或BV号' });
      const bv = { id: 'v' + Date.now().toString(36) + Math.floor(Math.random() * 1e6), nick,
        avatar: acc.avatar || '', text: text || '分享了一个B站视频', type: 'bilibili', bvid: bm[0],
        mediaId: '', url: '', sample: false, likes: [], comments: [], ts: Date.now() };
      db.videos.push(bv); save(); return json(res, 200, { ok: true, id: bv.id });
    }
    const media = String(d.media || '');
    const m = media.match(/^data:(video\/[\w.+-]+);base64,(.+)$/s);
    if (!m) return json(res, 400, { error: '请选择视频文件' });
    if (media.length > MEDIA_LIMIT.video) return json(res, 413, { error: '视频不能超过 8MB，选个短一点的' });
    const mediaId = 'vd' + Date.now().toString(36) + Math.floor(Math.random() * 1e6);
    db.media[mediaId] = { mime: m[1], data: m[2] };
    const v = { id: 'v' + Date.now().toString(36) + Math.floor(Math.random() * 1e6), nick,
      avatar: acc.avatar || '', text, type: 'video', bvid: '', mediaId, url: '', sample: false, likes: [], comments: [], ts: Date.now() };
    db.videos.push(v);
    const mine = db.videos.filter(x => !x.sample);
    if (mine.length > 200) { const drop = mine.slice(0, mine.length - 200);
      drop.forEach(x => { if (x.mediaId) delete db.media[x.mediaId]; });
      db.videos = db.videos.filter(x => !drop.includes(x)); }
    save(); json(res, 200, { ok: true, id: v.id });
  }); }
  if ((url === '/api/admin' || url.startsWith('/api/admin/')) && req.method === 'POST') return body(req, async d => {
    const admKey = 'adminfail|' + ipOf(req);
    if (!ratePeek(admKey, 5, 15 * 60 * 1000))
      return json(res, 429, { error: '管理员密码错误太多次，已锁定15分钟' });
    const given = Buffer.from(String(d.password || ''));
    const real = Buffer.from(String(db.adminPassword || ''));
    const demoPw = Buffer.from(String(db.demoPassword || ''));
    const viewerPw = Buffer.from(String(db.viewerPassword || ''));
    const isAdmin = given.length === real.length && crypto.timingSafeEqual(given, real);
    const isDemo = !isAdmin && demoPw.length > 0 && given.length === demoPw.length && crypto.timingSafeEqual(given, demoPw);
    const isViewer = !isAdmin && !isDemo && db.viewerEnabled !== false && viewerPw.length > 0 && given.length === viewerPw.length && crypto.timingSafeEqual(given, viewerPw);
    if (!isAdmin && !isDemo && !isViewer) {
      rateLimit(admKey, 1000, 15 * 60 * 1000);
      return json(res, 401, { error: '管理员密码不对' }); }
    const action = url.startsWith('/api/admin/') ? url.slice('/api/admin/'.length) : d.action;
    const DEMO_BLOCKED = ['export','import','clear','clearRoom','delete','deleteAccount',
      'deleteRoom','deleteMoment','deleteComment','setPassword','setDemoPassword','setViewerPassword','setViewerEnabled'];
    if (isViewer && action !== 'overview' && action !== 'users')
      return json(res, 403, { error: '只读模式：只能查看注册和在线时长，不能操作' });
    if (isDemo && DEMO_BLOCKED.includes(action))
      return json(res, 403, { error: '演示模式：这个功能已关闭' });
    if (isDemo && action === 'setSettings' && d.key === 'maintenance')
      return json(res, 403, { error: '演示模式：这个功能已关闭' });
    if (action === 'overview') {
      if (isViewer && d.login) { db.viewerLoginLog.unshift({ ts: Date.now(), ip: ipOf(req), ua: uaShort(req) });
        db.viewerLoginLog = db.viewerLoginLog.slice(0, 20); save(); }
      return json(res, 200, adminOverview(isViewer ? 'viewer' : isDemo ? 'demo' : 'admin')); }
    if (action === 'users' && isViewer) {
      const rows = Object.values(db.accounts).sort((a, b) => b.created - a.created).map(viewerUserRow);
      return json(res, 200, { ok: true, role: 'viewer', users: rows, logins: [], bannedNicks: [] }); }
    if (action === 'users' || action === 'logins') {
      const rows = Object.values(db.accounts).sort((a, b) => b.created - a.created).map(adminUserRow);
      const ips = [...new Set(rows.map(r => r.lastIp).filter(Boolean))].slice(0, 30);
      const locs = {};
      for (const ip of ips) locs[ip] = await ipLocation(ip);
      rows.forEach(r => { r.ipLocation = r.lastIp ? (locs[r.lastIp] || '') : ''; });
      const logins = [];
      Object.values(db.accounts).forEach(a => (a.loginLog || []).forEach(l =>
        logins.push({ username: a.username, nick: a.nick, ts: l.ts, ip: l.ip, ua: l.ua })));
      logins.sort((x, y) => y.ts - x.ts);
      const recent = logins.slice(0, 30);
      const lips = [...new Set(recent.map(l => l.ip).filter(Boolean))].slice(0, 30);
      for (const ip of lips) if (!(ip in locs)) locs[ip] = await ipLocation(ip);
      recent.forEach(l => { l.ipLocation = locs[l.ip] || ''; });
      return json(res, 200, { ok: true, users: rows, logins: recent, bannedNicks: db.banned }); }
    if (action === 'messages') return json(res, 200, { ok: true,
      messages: db.messages.slice().reverse().map(m => ({ ...adminMsg(m), roomName: roomNameOf(m.room) })),
      rooms: db.rooms.map(r => ({ id: r.id, name: roomNameOf(r.id) })) });
    if (action === 'rooms') return json(res, 200, { ok: true, rooms: db.rooms.map(r => ({
      id: r.id, name: r.name, type: r.type || 'group', ts: r.ts || 0,
      memberCount: r.type === 'dm' ? (r.members || []).length
        : new Set(db.messages.filter(m => m.room === r.id).map(m => m.nick)).size,
      msgCount: db.messages.filter(m => m.room === r.id).length })) });
    if (action === 'moments') return json(res, 200, { ok: true,
      moments: db.moments.slice().reverse().map(mo => ({ id: mo.id, nick: mo.nick,
        text: mo.text || '', mediaId: mo.mediaId || '', likes: mo.likes || [],
        comments: mo.comments || [], ts: mo.ts })) });
    if (action === 'settings') return json(res, 200, { ok: true,
      settings: adminSettings(), announcement: db.announcement,
      viewerEnabled: db.viewerEnabled !== false && !!(db.viewerPassword),
      viewerHasPassword: !!(db.viewerPassword),
      viewerLoginLog: (db.viewerLoginLog || []).slice(0, 20) });
    if (action === 'state') return json(res, 200, { ok: true, ...adminOverview(),
      messages: db.messages.map(adminMsg), rooms: db.rooms.filter(r => r.type !== 'dm'),
      accounts: Object.values(db.accounts).map(adminUserRow),
      announcement: db.announcement, banned: db.banned, settings: adminSettings(), ...stats() });
    if (action === 'export') { const data = JSON.parse(JSON.stringify(db)); delete data.sessions;
      return json(res, 200, { ok: true, data }); }
    if (action === 'import') { const data = d.data;
      if (!data || typeof data !== 'object' || !Array.isArray(data.messages) ||
          !data.accounts || typeof data.accounts !== 'object' || !Array.isArray(data.rooms))
        return json(res, 400, { error: '导入文件格式不对，需要飞聊导出的 JSON' });
      const keepPw = db.adminPassword;
      db = Object.assign({ messages: [], rooms: [], media: {}, moments: [], videos: [], users: {},
        accounts: {}, sessions: {}, announcement: '', banned: [], settings: {} }, data);
      if (!db.adminPassword) db.adminPassword = keepPw;
      if (!db.demoPassword) db.demoPassword = '';
      if (typeof db.viewerPassword !== 'string') db.viewerPassword = 'look888';
      if (typeof db.viewerEnabled !== 'boolean') db.viewerEnabled = true;
      if (!Array.isArray(db.viewerLoginLog)) db.viewerLoginLog = [];
      if (db.adminPassword === 'lp888') db.adminPassword = 'wang123';
      db.sessions = {};
      ensureHall();
      if (!db.media) db.media = {}; if (!db.moments) db.moments = [];
      if (!db.videos) db.videos = []; seedSampleVideos();
      if (!db.users) db.users = {}; if (!db.settings) db.settings = {};
      ['googleLogin','githubLogin','passwordLogin','phoneLogin','register','emailCode','captcha'].forEach(k => { if (typeof db.settings[k] !== 'boolean') db.settings[k] = true; });
      if (typeof db.settings.maintenance !== 'boolean') db.settings.maintenance = false;
      if (!db.settings.siteName) db.settings.siteName = '飞聊';
      save(); return json(res, 200, { ok: true }); }
    if (action === 'delete') deleteMsgs(db.messages.filter(m => m.id === d.id));
    else if (action === 'clear') { db.messages = []; }
    else if (action === 'clearRoom') deleteMsgs(db.messages.filter(m => (m.room || 'hall') === d.room));
    else if (action === 'announce') db.announcement = String(d.text || '').slice(0, 200);
    else if (action === 'ban' && d.nick && !db.banned.includes(d.nick)) db.banned.push(d.nick);
    else if (action === 'unban') db.banned = db.banned.filter(b => b !== d.nick);
    else if (action === 'setPassword' && d.newPassword) db.adminPassword = String(d.newPassword);
    else if (action === 'setDemoPassword' && d.newPassword) db.demoPassword = String(d.newPassword);
    else if (action === 'setViewerPassword') db.viewerPassword = String(d.newPassword || '').trim().slice(0, 64);
    else if (action === 'setViewerEnabled') db.viewerEnabled = d.enabled === true;
    else if (action === 'setGoogleLogin') db.settings.googleLogin = d.enabled !== false;
    else if (action === 'setGithubLogin') db.settings.githubLogin = d.enabled !== false;
    else if (action === 'setSettings') {
      if (['googleLogin','githubLogin','passwordLogin','phoneLogin','register','emailCode','captcha','maintenance'].includes(d.key))
        db.settings[d.key] = d.value === true;
      else if (d.key === 'siteName') db.settings.siteName = String(d.value || '飞聊').trim().slice(0, 20) || '飞聊';
      else return json(res, 400, { error: '未知设置项' }); }
    else if ((action === 'banAccount' || action === 'unbanAccount') && db.accounts[d.username]) {
      const a = db.accounts[d.username]; a.banned = action === 'banAccount';
      if (a.banned) Object.keys(db.sessions).forEach(t => { if (db.sessions[t].username === a.username) delete db.sessions[t]; }); }
    else if (action === 'deleteAccount' && db.accounts[d.username]) {
      const a = db.accounts[d.username];
      Object.keys(db.sessions).forEach(t => { if (db.sessions[t].username === a.username) delete db.sessions[t]; });
      delete db.users[a.nick]; delete db.accounts[d.username]; }
    else if (action === 'resetNick' && db.accounts[d.username]) {
      const a = db.accounts[d.username], nick = String(d.nick || '').trim().slice(0, 20);
      if (!nick) return json(res, 400, { error: '昵称不能为空' });
      if (Object.values(db.accounts).some(x => x !== a && x.nick === nick))
        return json(res, 409, { error: '昵称已被占用' });
      const old = a.nick; a.nick = nick;
      db.users[nick] = { nick, avatar: a.avatar || '', lastSeen: Date.now() }; delete db.users[old];
      db.rooms.forEach(r => { if (r.type === 'dm' && r.members)
        r.members = r.members.map(m => m === old ? nick : m); }); }
    else if (action === 'renameRoom') { const r = db.rooms.find(x => x.id === d.room && x.type !== 'dm');
      const name = String(d.name || '').trim().slice(0, 20);
      if (!r || !name) return json(res, 400, { error: '群不存在或群名为空' }); r.name = name; }
    else if (action === 'deleteRoom') { if (d.room === 'hall') return json(res, 400, { error: '大厅不能删除' });
      deleteMsgs(db.messages.filter(m => m.room === d.room));
      db.rooms = db.rooms.filter(r => r.id !== d.room); }
    else if (action === 'deleteMoment') { const mo = db.moments.find(x => x.id === d.id);
      if (mo && mo.mediaId) delete db.media[mo.mediaId];
      db.moments = db.moments.filter(x => x.id !== d.id); }
    else if (action === 'deleteComment') { const mo = db.moments.find(x => x.id === d.id);
      if (mo && mo.comments && mo.comments[d.index]) mo.comments.splice(d.index, 1); }
    save(); json(res, 200, { ok: true, settings: adminSettings() });
  });
  res.writeHead(404); res.end('not found');
}).listen(PORT, () => console.log('飞聊 running on port ' + PORT));

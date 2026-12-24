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

const APP_VERSION = { versionCode: 7, versionName: '1.0.6', apkUrl: 'https://lh8.cc.cd/feiliao.apk',
  notes: '扫一扫原生实时扫、拍照直接调系统相机' };
const APK_B64 = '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AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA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X6gNMv0cYpCI5HuMi2JN/6x41ibnxOuxMh74b76Ui/n8gHk5OHd3AgMBAAGsAwAAAAAAAHdlckIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD4DwAAAAAAAEFQSyBTaWcgQmxvY2sgNDJQSwECAAAAAAAACAAAACEA92sDJu0FAACIEwAAEwAAAAAAAAAAAAAAAAAAAAAAQW5kcm9pZE1hbmlmZXN0LnhtbFBLAQIAAAAAAAAAAAAAIQD8lGFBHAcAABwHAAAlAAAAAAAAAAAAAAAAAB4GAAByZXMvbWlwbWFwLXh4eGhkcGktdjQvaWNfbGF1bmNoZXIucG5nUEsBAgAAAAAAAAAAAAAhAACvjoxQAgAAUAIAAA4AAAAAAAAAAAAAAAAAgA0AAHJlc291cmNlcy5hcnNjUEsBAh4DFAAAAAgAMmOYXWxpKTnbPwQA8JYIAAsAGAAAAAAAAAAAALCBABAAAGNsYXNzZXMuZGV4VVQFAANADy1rdXgLAAEEAAAAAAQAAAAAUEsBAhQAFAAACAgAMmOYXZWkvFpxAQAACQIAABMAAAAAAAAAAAAAAAAAIFAEAE1FVEEtSU5GL0ZFSUxJQU8uU0ZQSwECFAAUAAAICAAyY5hdkJEqcUIEAABXBQAAFAAAAAAAAAAAAAAAAADCUQQATUVUQS1JTkYvRkVJTElBTy5SU0FQSwECFAAUAAAICAAyY5hdgiJLvBkBAACKAQAAFAAAAAAAAAAAAAAAAAA2VgQATUVUQS1JTkYvTUFOSUZFU1QuTUZQSwUGAAAAAAcABwDmAQAAAHAEAAAA';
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

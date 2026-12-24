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
if (!Array.isArray(db.friendRequests)) db.friendRequests = [];
if (!db.gameScores || typeof db.gameScores !== 'object') db.gameScores = {};
Object.values(db.accounts).forEach(a => { // 老用户兼容：原来通讯录里所有人默认互为好友
  if (!Array.isArray(a.friends)) a.friends = Object.keys(db.accounts).filter(u => u !== a.username);
  if (!a.friendRemarks || typeof a.friendRemarks !== 'object') a.friendRemarks = {};
  if (!a.friendPerms || typeof a.friendPerms !== 'object') a.friendPerms = {}; });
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
<div class="wx-row" onclick="openNewFriends()"><span class="wx-ico" style="background:#fa9d3b"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg></span><span class="wx-label">新的朋友</span><span class="badge" id="newFriendBadge" style="display:none"></span><span class="wx-arrow">›</span></div>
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
<div class="wx-row" onclick="openPage('moments','朋友圈','discover')"><span class="wx-ico" style="background:#fa9d3b"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/></svg></span><span class="wx-label">朋友圈</span><span class="badge" id="momentsBadge" style="display:none"></span><span class="wx-arrow">›</span></div>
</div>
<div class="wx-group">
<div class="wx-row" onclick="openVideoFeed()"><span class="wx-ico" style="background:#fa5151"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/></svg></span><span class="wx-label">视频号</span><span class="wx-arrow">›</span></div>
<div class="wx-row" onclick="openMusic()"><span class="wx-ico" style="background:#e60026"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M9 18V6l10-2v11"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="15" r="2.5"/></svg></span><span class="wx-label">音乐</span><span class="wx-arrow">›</span></div>
<div class="wx-row" onclick="openGames()"><span class="wx-ico" style="background:#fa9d3b"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><rect x="2.5" y="7" width="19" height="11" rx="5.5"/><path d="M8 10.5v4M6 12.5h4"/><circle cx="15.5" cy="11" r=".8" fill="#fff"/><circle cx="18" cy="14" r=".8" fill="#fff"/></svg></span><span class="wx-label">游戏</span><span class="wx-arrow">›</span></div>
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
<div class="wx-row" onclick="openWallet()"><span class="wx-ico" style="background:#07c160"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg></span><span class="wx-label">服务</span><span class="wx-arrow">›</span></div>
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
<nav id="tabbar"><div id="railAvatar" onclick="switchTab('me')"></div><button class="tab active" id="tab-messages" onclick="switchTab('messages')"><span class="ti"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 01-8 8H4l2-3a8 8 0 1115-5z"/><circle cx="8.5" cy="12" r=".7" fill="currentColor"/><circle cx="12.5" cy="12" r=".7" fill="currentColor"/><circle cx="16.5" cy="12" r=".7" fill="currentColor"/></svg></span>飞聊<span class="badge" id="tabBadge" style="display:none"></span></button><button class="tab" id="tab-contacts" onclick="switchTab('contacts')"><span class="ti"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg></span>通讯录<span class="badge" id="contactsBadge" style="display:none"></span></button><button class="tab" id="tab-discover" onclick="switchTab('discover')"><span class="ti"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/></svg></span>发现</button><button class="tab" id="tab-me" onclick="switchTab('me')"><span class="ti"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.6"/><path d="M5 20.5c1.3-3.6 3.9-5.4 7-5.4s5.7 1.8 7 5.4"/></svg></span>我</button></nav>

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
let view='messages',conversations=[],contacts=[],onlineList=[],lastMsgSig='',announcement='',friendReqCount=0,momentsUnread=0;
let currentMsgs=[],quoteMsg=null,menuMsg=null;
let pinned={};try{pinned=JSON.parse(localStorage.getItem('pinned')||'{}')}catch(e){}
let muted={};try{muted=JSON.parse(localStorage.getItem('muted')||'{}')}catch(e){}
let favorites=[];try{favorites=JSON.parse(localStorage.getItem('favorites')||'[]')}catch(e){}
let readTs={};try{readTs=JSON.parse(localStorage.getItem('readTs')||'{}')}catch(e){}

// ===== 电脑端区分 + 二维码登录 =====
const IS_APP=/FeiliaoApp/.test(navigator.userAgent);
function isDesktop(){return !IS_APP&&window.matchMedia('(min-width:900px)').matches}
let pendingQrLogin=(new URLSearchParams(location.search).get('qrlogin')||'').trim();
let pendingPay=(new URLSearchParams(location.search).get('pay')||'').trim();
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
closeModal('authBox');stopQrLogin();renderMe();renderHeaderSub();load();startEvents();reportLocation();maybeConfirmQrLogin();if(pendingPay){const pp=pendingPay;pendingPay='';setTimeout(()=>openTransferTo(pp),300)}}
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
else if(a==='friend')openAddFriend();
else if(a==='scan')openScan();
else if(a==='pay')openPay();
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
const list=contacts.filter(c=>c.nick!==nick&&c.isFriend!==false).slice().sort((a,b)=>(a.remark||a.nick).localeCompare(b.remark||b.nick,'zh'));
let lastLetter='';let h='';
list.forEach(c=>{const ch=((c.remark||c.nick)||'#').charAt(0).toUpperCase();
const letter=/[A-Z]/.test(ch)?ch:'#';
if(letter!==lastLetter){lastLetter=letter;h+='<div class="alpha-head">'+letter+'</div>'}
h+='<div class="conv"><div style="position:relative">'+avHtml(c)+'</div>'
+'<div class="convmain"><div class="convname">'+esc(c.remark||c.nick)+'</div>'
+'<div class="convlast"><span class="onlinedot '+(c.online?'':'offdot')+'"></span>'+(c.online?'在线':'离线')+'</div></div>'
+'<div class="contactbtns"><button onclick="openDm(\\''+esc(c.nick)+'\\')">私聊</button>'
+'<button class="ghost" style="color:var(--text);border:1px solid var(--border)" onclick="startCall(\\''+esc(c.nick)+'\\',false)">📞</button>'
+'<button class="ghost" style="color:var(--text);border:1px solid var(--border)" onclick="startCall(\\''+esc(c.nick)+'\\',true)">🎥</button></div></div>'});
box.innerHTML=list.length?h:'<div class="empty">还没有好友<br>点右上角「+」→「添加朋友」加好友吧</div>'}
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
friendReqCount=d.friendRequestCount||0;momentsUnread=d.momentsUnread||0;renderFriendBadges();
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
const amt=parseFloat(await wxPrompt('红包金额（虚拟余额，非真钱）','8.88'));
if(!amt||amt<=0)return;
const note=await wxPrompt('祝福语','恭喜发财')||'恭喜发财';
await post('/api/send',{nick,avatar,room,type:'redpacket',amount:amt,note});load()}
async function claimRedpacket(id){const d=await post('/api/redpacket',{id,nick});
if(d.ok){alert('🧧 领取成功 ¥'+Number(d.amount).toFixed(2)+'，已存入零钱（虚拟余额，非真钱）');lastMsgSig='';load()}}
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

// ===== 添加朋友 / 新的朋友（微信式） =====
function renderFriendBadges(){[['newFriendBadge',friendReqCount],['contactsBadge',friendReqCount],['momentsBadge',momentsUnread]].forEach(([id,n])=>{const el=document.getElementById(id);if(el){el.style.display=n?'inline-flex':'none';el.textContent=n>99?'99+':n}})}
function friendCardHtml(u,btn){const rel=u.relation;
const b=btn!==undefined?btn:(rel==='friend'?'<span style="color:var(--muted);font-size:13px">已添加</span>'
:rel==='pending_out'?'<span style="color:var(--muted);font-size:13px">等待验证</span>'
:rel==='pending_in'?'<button onclick="openNewFriends()">去通过</button>'
:rel==='self'?'<span style="color:var(--muted);font-size:13px">我自己</span>'
:'<button onclick="openFriendVerify(&quot;'+esc(u.username)+'&quot;,&quot;'+esc(u.nick)+'&quot;)">添加</button>');
return '<div class="conv">'+avHtml(u)+'<div class="convmain"><div class="convname">'+esc(u.remark||u.nick)+'</div>'
+'<div class="convlast">飞聊号：'+esc(u.username)+(u.source?' · '+esc(u.source):'')+'</div></div>'+b+'</div>'}
async function friendApi(path,opts){const r=await fetch(path,Object.assign({headers:{'Content-Type':'application/json',Authorization:'Bearer '+token}},opts||{}));
const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'操作失败');return d}
function openAddFriend(){openSubPage('添加朋友',async box=>{
box.innerHTML='<div class="wx-search" style="margin:8px 12px"><span>⌕</span><input id="addFriendQ" placeholder="飞聊号/手机号/邮箱" enterkeyhint="search"></div>'
+'<div id="addFriendResult"></div>'
+'<div class="wx-group" style="margin-top:8px">'
+wxRow(ICO.scan,'#10aeff','扫一扫',"openScan()")
+wxRow(ICO.phone,'#07c160','手机联系人',"placeholderPage('手机联系人','📱','把网址发给朋友，注册后搜飞聊号就能添加')")
+wxRow(ICO.group,'#fa9d3b','面对面建群',"openPage('groups','群聊','contacts')")
+wxRow(ICO.admin,'#576b95','公众号',"placeholderPage('公众号','📰','还没有关注的公众号')")
+'</div><div class="alpha-head" style="padding:14px 16px 6px">推荐好友</div><div id="recommendList"><div class="empty">加载中…</div></div>';
const inp=document.getElementById('addFriendQ');
inp.addEventListener('keydown',async e=>{if(e.key!=='Enter')return;const q=inp.value.trim();if(!q)return;
const box2=document.getElementById('addFriendResult');box2.innerHTML='<div class="empty">搜索中…</div>';
try{const d=await friendApi('/api/friends/search?q='+encodeURIComponent(q));
box2.innerHTML=d.users.length?'<div class="wx-group" style="margin-top:8px">'+d.users.map(u=>friendCardHtml(u)).join('')+'</div>'
:'<div class="empty">该用户不存在</div>'}catch(err){box2.innerHTML='<div class="empty">'+esc(err.message)+'</div>'}});
try{const d=await friendApi('/api/friends/recommend');
const el=document.getElementById('recommendList');if(!el)return;
el.innerHTML=d.users.length?'<div class="wx-group">'+d.users.map(u=>friendCardHtml(u)).join('')+'</div>'
:'<div class="empty">暂时没有推荐好友</div>'}catch(e){const el=document.getElementById('recommendList');if(el)el.innerHTML='<div class="empty">加载失败</div>'}
})}
function openFriendVerify(uname,unick){openSubPage('申请添加朋友',box=>{
box.innerHTML='<div class="wx-group" style="margin-top:8px"><div class="conv">'+avHtml({nick:unick})
+'<div class="convmain"><div class="convname">'+esc(unick)+'</div><div class="convlast">飞聊号：'+esc(uname)+'</div></div></div></div>'
+'<p class="hint" style="padding:12px 16px 4px">发送添加朋友申请</p>'
+'<div class="wx-group"><div style="padding:12px 16px"><input id="fvMsg" maxlength="100" value="我是'+esc(nick)+'" style="width:100%;border:0;background:transparent;color:var(--text);font-size:16px;outline:none"></div></div>'
+'<p class="hint" style="padding:12px 16px 4px">设置备注</p>'
+'<div class="wx-group"><div style="padding:12px 16px"><input id="fvRemark" maxlength="20" placeholder="备注" style="width:100%;border:0;background:transparent;color:var(--text);font-size:16px;outline:none"></div></div>'
+'<p class="hint" style="padding:12px 16px 4px">朋友权限</p>'
+'<div class="wx-group">'
+'<label class="wx-row"><span class="wx-label">聊天、朋友圈、飞聊运动</span><input type="radio" name="fvPerm" value="all" checked style="width:20px;height:20px;accent-color:#07c160"></label>'
+'<label class="wx-row"><span class="wx-label">仅聊天</span><input type="radio" name="fvPerm" value="chat" style="width:20px;height:20px;accent-color:#07c160"></label>'
+'</div><div style="padding:22px 16px"><button style="width:100%;padding:13px;font-size:16px" onclick="sendFriendRequest(&quot;'+esc(uname)+'&quot;)">发送</button></div>'})}
async function sendFriendRequest(uname){const perm=(document.querySelector('input[name=fvPerm]:checked')||{}).value||'all';
try{const d=await friendApi('/api/friends/request',{method:'POST',body:JSON.stringify({username:uname,
message:document.getElementById('fvMsg').value,remark:document.getElementById('fvRemark').value,permission:perm})});
alert(d.accepted?'已添加为好友':'验证申请已发送');await load();navBack();openAddFriend()}
catch(e){alert(e.message)}}
function openNewFriends(){openSubPage('新的朋友',async box=>{
box.innerHTML='<div class="wx-search" style="margin:8px 12px" onclick="openAddFriend()"><span>⌕</span><input placeholder="飞聊号/手机号/邮箱" readonly></div><div id="newFriendList"><div class="empty">加载中…</div></div>';
try{const d=await friendApi('/api/friends/requests');
friendReqCount=d.pendingCount||0;renderFriendBadges();
const el=document.getElementById('newFriendList');if(!el)return;
if(!d.requests.length){el.innerHTML='<div class="empty">暂时没有新的好友申请</div>';return}
el.innerHTML='<div class="wx-group" style="margin-top:8px">'+d.requests.map(r=>{const u=r.user||{nick:'?',username:''};
let btn='';
if(r.direction==='in'&&r.status==='pending')btn='<button onclick="respondFriend(&quot;'+r.id+'&quot;,&quot;accept&quot;)">接受</button> <button class="ghost" style="color:var(--text);border:1px solid var(--border)" onclick="respondFriend(&quot;'+r.id+'&quot;,&quot;reject&quot;)">拒绝</button>';
else if(r.status==='accepted')btn='<span style="color:var(--muted);font-size:13px">已添加</span>';
else if(r.status==='rejected')btn='<span style="color:var(--muted);font-size:13px">已拒绝</span>';
else btn='<span style="color:var(--muted);font-size:13px">等待验证</span>';
return '<div class="conv">'+avHtml(u)+'<div class="convmain"><div class="convname">'+esc(u.nick)+'</div>'
+'<div class="convlast">'+esc(r.direction==='in'?(r.message||'请求添加你为朋友'):('你：'+(r.message||'')))+'</div></div>'
+'<div style="display:flex;gap:6px;flex:none">'+btn+'</div></div>'}).join('')+'</div>'}
catch(e){const el=document.getElementById('newFriendList');if(el)el.innerHTML='<div class="empty">'+esc(e.message)+'</div>'}
})}
async function respondFriend(id,action){try{await friendApi('/api/friends/respond',{method:'POST',body:JSON.stringify({id,action})});
if(action==='accept')alert('已添加为好友');await load();openNewFriends()}catch(e){alert(e.message)}}

// ===== 钱包 / 收付款（虚拟余额，非真钱） =====
function fmtMoney(c){return '¥'+(Number(c||0)/100).toFixed(2)}
function walletTxId(){return 'w'+Date.now().toString(36)+Math.random().toString(36).slice(2,10)}
async function walletApi(body){return friendApi('/api/wallet',body?{method:'POST',body:JSON.stringify(body)}:undefined)}
function walletHeadHtml(d){return '<div style="margin:12px;border-radius:18px;padding:22px 18px;color:#fff;background:linear-gradient(135deg,#07c160,#059669);box-shadow:0 10px 24px rgba(7,193,96,.28)">'
+'<div style="font-size:14px;opacity:.92">👛 飞聊钱包 · 虚拟余额（非真钱）</div>'
+'<div style="font-size:36px;font-weight:700;margin:8px 0 2px">'+fmtMoney(d.balanceCents)+'</div>'
+'<div style="font-size:13px;opacity:.9">零钱 '+fmtMoney(d.balanceCents)+' · 仅供娱乐，不能充值真钱/提现</div></div>'}
function openWallet(){openSubPage('服务',async box=>{
 box.innerHTML='<div class="empty">加载中…</div>';
 try{const d=await walletApi();
 box.innerHTML=walletHeadHtml(d)
 +'<div class="wx-group" style="margin-top:8px">'
 +wxRow(ICO.card,'#07c160','收付款',"openPay()")
 +wxRow(ICO.star,'#fa9d3b','零钱',"openWalletBills()",'虚拟 '+fmtMoney(d.balanceCents))
 +wxRow(ICO.note,'#10aeff','账单',"openWalletBills()")
 +wxRow(ICO.person,'#576b95','转账给好友',"openTransferList()")
 +'</div><div class="wx-group">'
 +wxRow(ICO.install,'#07c160','充值（虚拟）',"walletRecharge()")
 +wxRow(ICO.update,'#fa5151','提现（虚拟）',"walletWithdraw()")
 +'</div><p class="hint" style="padding:4px 16px;line-height:1.7">虚拟余额仅供娱乐：发红包扣零钱，领红包、转账收款入零钱。不涉及真实资金，不能绑卡、不能提现到银行卡。</p>';
 }catch(e){box.innerHTML='<div class="empty">'+esc(e.message)+'</div>'}})}
async function walletRecharge(){const v=parseFloat(await wxPrompt('充值金额（虚拟，非真钱）','100'));if(!v||v<=0)return;
 try{const d=await walletApi({action:'recharge',amount:v,txId:walletTxId()});alert('充值成功（虚拟）\\n零钱 '+fmtMoney(d.balanceCents));openWallet()}catch(e){alert(e.message)}}
async function walletWithdraw(){const v=parseFloat(await wxPrompt('提现金额（虚拟，非真钱）','10'));if(!v||v<=0)return;
 try{const d=await walletApi({action:'withdraw',amount:v,txId:walletTxId()});alert('提现成功（虚拟）\\n零钱 '+fmtMoney(d.balanceCents));openWallet()}catch(e){alert(e.message)}}
function openWalletBills(){openSubPage('账单',async box=>{
 box.innerHTML='<div class="empty">加载中…</div>';
 try{const d=await walletApi();
 box.innerHTML=walletHeadHtml(d)+'<div class="alpha-head" style="padding:14px 16px 6px">账单明细（虚拟）</div>'
 +(d.transactions.length?'<div class="wx-group">'+d.transactions.map(t=>{
   const plus=t.cents>=0;
   return '<div class="conv"><div class="av" style="background:'+(plus?'#07c160':'#fa9d3b')+'">'+(plus?'＋':'－')+'</div>'
   +'<div class="convmain"><div class="convname">'+esc(t.title)+'</div><div class="convlast">'+new Date(t.ts).toLocaleString('zh-CN')+(t.peer?' · '+esc(t.peer):'')+'</div></div>'
   +'<div style="text-align:right;flex:none"><div style="font-weight:600;color:'+(plus?'#07c160':'var(--text)')+'">'+(plus?'+':'-')+fmtMoney(Math.abs(t.cents))+'</div>'
   +'<div class="convlast">余额 '+fmtMoney(t.balanceCents)+'</div></div></div>'}).join('')+'</div>'
 :'<div class="empty">还没有账单</div>');
 }catch(e){box.innerHTML='<div class="empty">'+esc(e.message)+'</div>'}})}
function openPay(){openSubPage('收付款',async box=>{
 let bal='';try{const d=await walletApi();bal=fmtMoney(d.balanceCents)}catch(e){}
 const link='https://lh8.cc.cd/?pay='+encodeURIComponent(username||'');
 box.innerHTML='<div style="margin:12px;border-radius:18px;padding:20px 16px;text-align:center;color:#fff;background:linear-gradient(180deg,#07c160,#06ad56)">'
 +'<div style="font-size:15px;opacity:.95">付款码 / 收款码（虚拟余额，非真钱）</div>'
 +'<div style="background:#fff;border-radius:14px;padding:14px;margin:16px auto 10px;max-width:280px"><img alt="收付款二维码" style="width:100%;display:block" src="https://api.qrserver.com/v1/create-qr-code/?size=480x480&margin=8&data='+encodeURIComponent(link)+'"></div>'
 +'<div style="font-weight:600">'+esc(nick||'')+'</div><div style="font-size:13px;opacity:.9">飞聊号：'+esc(username||'—')+(bal?' · 零钱 '+bal:'')+'</div>'
 +'<div style="font-size:12px;opacity:.85;margin-top:6px">对方扫码后输入金额，虚拟余额转给你</div></div>'
 +'<div class="wx-group">'
 +wxRow(ICO.scan,'#10aeff','扫码付款',"openScan()")
 +wxRow(ICO.person,'#07c160','转账给好友',"openTransferList()")
 +wxRow(ICO.card,'#fa9d3b','钱包',"openWallet()")
 +'</div>'})}
function openTransferList(){openSubPage('转账给好友',box=>{
 const list=(contacts||[]).filter(c=>c.username&&c.username!==username);
 const friends=list.filter(c=>c.isFriend),others=list.filter(c=>!c.isFriend);
 const row=c=>'<div class="conv" onclick="openTransferTo(&quot;'+esc(c.username)+'&quot;,&quot;'+esc(c.remark||c.nick)+'&quot;)">'+avHtml(c)
 +'<div class="convmain"><div class="convname">'+esc(c.remark||c.nick)+'</div><div class="convlast">飞聊号：'+esc(c.username)+'</div></div><span class="wx-arrow">›</span></div>';
 box.innerHTML='<p class="hint" style="padding:12px 16px 4px">虚拟余额转账，非真钱</p>'
 +(friends.length?'<div class="alpha-head" style="padding:10px 16px 6px">好友</div><div class="wx-group">'+friends.map(row).join('')+'</div>':'')
 +(others.length?'<div class="alpha-head" style="padding:10px 16px 6px">其他用户</div><div class="wx-group">'+others.map(row).join('')+'</div>':'')
 +(!list.length?'<div class="empty">还没有可转账的好友</div>':'')})}
function openTransferTo(uname,unick){if(!uname)return alert('收款人不对');
 if(uname===username)return alert('不能给自己转账');
 openSubPage('转账',async box=>{
 let bal='';try{const d=await walletApi();bal=fmtMoney(d.balanceCents)}catch(e){}
 box.innerHTML='<div class="wx-group" style="margin-top:8px"><div class="conv">'+avHtml({nick:unick||uname})
 +'<div class="convmain"><div class="convname">'+esc(unick||uname)+'</div><div class="convlast">飞聊号：'+esc(uname)+'</div></div></div></div>'
 +'<p class="hint" style="padding:12px 16px 4px">转账金额（虚拟余额，非真钱）'+(bal?' · 零钱 '+bal:'')+'</p>'
 +'<div class="wx-group"><div style="padding:14px 16px;display:flex;align-items:center;gap:8px"><span style="font-size:26px;font-weight:600">¥</span>'
 +'<input id="transferAmt" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="0.00" style="flex:1;border:0;background:transparent;color:var(--text);font-size:30px;font-weight:600;outline:none;min-width:0"></div>'
 +'<div style="padding:12px 16px"><input id="transferNote" maxlength="40" placeholder="添加转账说明" style="width:100%;border:0;background:transparent;color:var(--text);font-size:15px;outline:none"></div></div>'
 +'<div style="padding:22px 16px"><button id="transferBtn" style="width:100%;padding:13px;font-size:16px" onclick="doTransfer(&quot;'+esc(uname)+'&quot;)">转账</button>'
 +'<p class="hint" style="text-align:center;margin-top:10px">虚拟余额，仅供娱乐，不涉及真钱</p></div>';
 const inp=document.getElementById('transferAmt');if(inp)inp.focus()})}
async function doTransfer(uname){const amt=parseFloat(document.getElementById('transferAmt').value);
 if(!amt||amt<=0)return alert('请输入转账金额');
 const btn=document.getElementById('transferBtn');if(btn.disabled)return;btn.disabled=true;btn.textContent='转账中…';
 try{const d=await walletApi({action:'transfer',to:uname,amount:amt,note:document.getElementById('transferNote').value,txId:walletTxId()});
 alert('转账成功（虚拟）\\n零钱 '+fmtMoney(d.balanceCents));openWalletBills()}
 catch(e){alert(e.message);btn.disabled=false;btn.textContent='转账'}}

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
{name:'游戏',desc:'20个小游戏 · 排行榜',ico:'🎮',kw:'游戏 小游戏 game 贪吃蛇 2048',fn:()=>openGames()},
{name:'钱包',desc:'服务 · 虚拟余额/收付款',ico:'👛',kw:'钱包 收付款 转账 红包 零钱 wallet pay',fn:()=>openWallet()},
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
const pm=text.match(/[?&]pay=([^&\s]+)/i);
if(pm){const pu=decodeURIComponent(pm[1]);if(token)openTransferTo(pu);else{pendingPay=pu;openModal('authBox');alert('请先登录，登录后会自动打开转账')}return}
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
+miniItem('🎮','#fa9d3b','游戏',"openGames()")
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
// ===== 游戏大厅（飞聊账号一键登录，分数存服务器）=====
const GAMES=[
{id:'snake',name:'贪吃蛇',ico:'🐍',color:'#07c160',desc:'越吃越快'},
{id:'g2048',name:'2048',ico:'🔢',color:'#fa9d3b',desc:'滑动合并'},
{id:'tetris',name:'俄罗斯方块',ico:'🧱',color:'#576b95',desc:'经典消除'},
{id:'mines',name:'扫雷',ico:'💣',color:'#fa5151',desc:'小心地雷'},
{id:'gomoku',name:'五子棋',ico:'⚫',color:'#333',desc:'人机对战'},
{id:'ttt',name:'井字棋',ico:'❌',color:'#10aeff',desc:'三连获胜'},
{id:'memory',name:'记忆翻牌',ico:'🃏',color:'#9b7ede',desc:'考验记忆'},
{id:'mole',name:'打地鼠',ico:'🔨',color:'#a9713f',desc:'手速挑战'},
{id:'plane',name:'飞机大战',ico:'✈️',color:'#1485ee',desc:'弹幕射击'},
{id:'jump',name:'跳一跳',ico:'🦘',color:'#07c160',desc:'蓄力跳跃'},
{id:'match3',name:'消消乐',ico:'🍬',color:'#fa5151',desc:'三消连锁'},
{id:'sudoku',name:'数独',ico:'🧩',color:'#576b95',desc:'逻辑推理'},
{id:'guess',name:'猜数字',ico:'🎯',color:'#fa9d3b',desc:'1到100'},
{id:'reaction',name:'反应测试',ico:'⚡',color:'#ffc300',desc:'测手速'},
{id:'puzzle',name:'拼图',ico:'🖼️',color:'#10aeff',desc:'滑动拼图'},
{id:'fruit',name:'接水果',ico:'🍎',color:'#fa5151',desc:'别接炸弹'},
{id:'brick',name:'打砖块',ico:'🏓',color:'#9b7ede',desc:'弹球消除'},
{id:'flappy',name:'Flappy',ico:'🐤',color:'#ffc300',desc:'飞越管道'},
{id:'racer',name:'赛车躲避',ico:'🏎️',color:'#333',desc:'极速闪避'},
{id:'link',name:'连连看',ico:'🔗',color:'#07c160',desc:'相同消除'}];
let gScores={},gTimers=[],gRaf=0,gCur='',gAudioCtx=null,gLastSubmit={};
function gStop(){gTimers.forEach(t=>{clearInterval(t);clearTimeout(t)});gTimers=[];if(gRaf)cancelAnimationFrame(gRaf);gRaf=0}
function gEvery(fn,ms){const t=setInterval(fn,ms);gTimers.push(t);return t}
function gAfter(fn,ms){const t=setTimeout(fn,ms);gTimers.push(t);return t}
function gSnd(f,d,type,vol){try{gAudioCtx=gAudioCtx||new(window.AudioContext||window.webkitAudioContext)();if(gAudioCtx.state==='suspended')gAudioCtx.resume();
const o=gAudioCtx.createOscillator(),g=gAudioCtx.createGain();o.type=type||'sine';o.frequency.value=f||660;
g.gain.setValueAtTime(vol||.12,gAudioCtx.currentTime);g.gain.exponentialRampToValueAtTime(.001,gAudioCtx.currentTime+(d||.12));
o.connect(g);g.connect(gAudioCtx.destination);o.start();o.stop(gAudioCtx.currentTime+(d||.12))}catch(e){}}
function gJingle(win){const notes=win?[523,659,784,1046]:[392,330,262];notes.forEach((f,i)=>gAfter(()=>gSnd(f,.18,'triangle',.14),i*110))}
function gVib(ms){try{if(navigator.vibrate)navigator.vibrate(ms)}catch(e){}}
function gBest(id){return Math.max(gScores[id]||0,parseInt(localStorage.getItem('gBest_'+id)||'0')||0)}
function gHud(score){const s=document.getElementById('gScore');if(s)s.textContent=score;
const b=document.getElementById('gBest');if(b)b.textContent=Math.max(gBest(gCur),score)}
async function gSubmit(id,score){score=Math.max(0,Math.floor(score));if(!score)return;
if(score>gBest(id))localStorage.setItem('gBest_'+id,score);
const now=Date.now();if(gLastSubmit[id]&&now-gLastSubmit[id]<1500&&score<=(gScores[id]||0))return;gLastSubmit[id]=now;
try{const r=await fetch('/api/games/score',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({game:id,score:score})});
const d=await r.json();if(d.best!=null)gScores[id]=d.best}catch(e){}}
function gOver(score,msg){gStop();gSubmit(gCur,score);gJingle(score>0);gVib(score>0?[40,60,40]:120);
const box=document.getElementById('gBox');if(!box)return;const best=Math.max(gBest(gCur),score);
const stars=score>=best&&score>0?'★★★':score>best*.6?'★★☆':'★☆☆';
const ov=document.createElement('div');ov.className='g-over';
ov.innerHTML='<div class="g-over-card"><div class="g-stars">'+stars+'</div><div class="g-over-msg">'+esc(msg||'游戏结束')+'</div>'
+'<div class="g-over-score">'+score+'</div><div class="hint">最高分 '+best+(score>=best&&score>0?' · 新纪录！':'')+'</div>'
+'<div class="g-over-btns"><button class="g-btn main" onclick="openGame(\\''+gCur+'\\')">再来一局</button>'
+'<button class="g-btn" onclick="openGameRank(\\''+gCur+'\\')">排行榜</button>'
+'<button class="g-btn" onclick="openGames()">游戏大厅</button></div></div>';
box.appendChild(ov)}
function gCanvas(w,h){const c=document.createElement('canvas');const dpr=Math.min(2,window.devicePixelRatio||1);
c.width=w*dpr;c.height=h*dpr;c.style.width='100%';c.style.maxWidth=w+'px';c.style.aspectRatio=w+'/'+h;
c.style.touchAction='none';c.style.borderRadius='16px';c.style.display='block';c.style.margin='0 auto';
const x=c.getContext('2d');x.scale(dpr,dpr);c._w=w;c._h=h;return[c,x]}
function gPos(e,c){const r=c.getBoundingClientRect();const t=e.touches?e.touches[0]:e;
return{x:(t.clientX-r.left)*c._w/r.width,y:(t.clientY-r.top)*c._h/r.height}}
function gSwipe(el,cb){let sx=0,sy=0;el.addEventListener('touchstart',e=>{sx=e.touches[0].clientX;sy=e.touches[0].clientY},{passive:true});
el.addEventListener('touchend',e=>{const dx=e.changedTouches[0].clientX-sx,dy=e.changedTouches[0].clientY-sy;
if(Math.max(Math.abs(dx),Math.abs(dy))<24)return cb('tap');
cb(Math.abs(dx)>Math.abs(dy)?(dx>0?'right':'left'):(dy>0?'down':'up'))},{passive:true})}
const GAME_CSS='<style>'
+'.g-head{display:flex;align-items:center;gap:12px;margin:12px;padding:16px;border-radius:18px;color:#fff;background:linear-gradient(135deg,#07c160,#0a8a4d);box-shadow:0 10px 24px rgba(7,193,96,.3)}'
+'.g-head .av{width:52px;height:52px;border-radius:14px;font-size:24px;border:2px solid rgba(255,255,255,.6)}'
+'.g-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;padding:4px 12px 20px}'
+'.g-item{background:var(--surface);border-radius:18px;padding:14px 4px 10px;text-align:center;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.06);transition:transform .15s}'
+'.g-item:active{transform:scale(.93)}'
+'.g-ico{width:54px;height:54px;margin:0 auto 7px;border-radius:16px;display:flex;align-items:center;justify-content:center;font-size:30px}'
+'.g-name{font-size:13px;font-weight:600}.g-desc{font-size:11px;color:var(--muted);margin-top:2px}.g-mybest{font-size:11px;color:#fa9d3b;font-weight:700;margin-top:3px;min-height:14px}'
+'.g-bar{display:flex;align-items:center;gap:10px;padding:12px 16px}'
+'.g-bar .sc{flex:1}.g-bar b{font-size:22px;color:#07c160}.g-btn{border:none;background:var(--surface2);color:var(--text);padding:9px 16px;border-radius:99px;font-size:14px;cursor:pointer}'
+'.g-btn.main{background:#07c160;color:#fff;font-weight:700}.g-btn:active{transform:scale(.95)}'
+'#gBox{position:relative;padding:0 12px 24px;text-align:center}'
+'.g-over{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45);backdrop-filter:blur(3px);z-index:5;border-radius:16px;animation:gFade .3s}'
+'@keyframes gFade{from{opacity:0}to{opacity:1}}@keyframes gPop{0%{transform:scale(.6);opacity:0}60%{transform:scale(1.06)}100%{transform:scale(1);opacity:1}}'
+'@keyframes gStar{0%{transform:scale(0) rotate(-40deg)}70%{transform:scale(1.4) rotate(8deg)}100%{transform:scale(1)}}'
+'.g-over-card{background:var(--surface);border-radius:24px;padding:26px 30px;min-width:240px;animation:gPop .45s cubic-bezier(.2,1.4,.4,1);box-shadow:0 20px 50px rgba(0,0,0,.3)}'
+'.g-stars{font-size:34px;color:#ffc300;letter-spacing:6px;animation:gStar .6s .15s both;text-shadow:0 3px 10px rgba(255,195,0,.5)}'
+'.g-over-msg{font-size:17px;font-weight:700;margin-top:6px}.g-over-score{font-size:52px;font-weight:800;color:#07c160;line-height:1.15}'
+'.g-over-btns{display:flex;flex-direction:column;gap:9px;margin-top:16px}.g-over-btns .g-btn{padding:12px}'
+'.g-cells{display:grid;gap:5px;max-width:360px;margin:0 auto}'
+'.g-cell{aspect-ratio:1;border-radius:10px;background:var(--surface2);display:flex;align-items:center;justify-content:center;font-size:22px;cursor:pointer;user-select:none;-webkit-user-select:none;transition:transform .12s,background .12s}'
+'.g-cell:active{transform:scale(.92)}'
+'.g-rank-row{display:flex;align-items:center;gap:12px;padding:11px 16px;background:var(--surface);margin:0 12px 8px;border-radius:14px}'
+'.g-rank-row.me{outline:2px solid #07c160}.g-rank-no{width:30px;text-align:center;font-weight:800;font-size:17px}'
+'.g-chips{display:flex;gap:8px;overflow-x:auto;padding:10px 12px;scrollbar-width:none}.g-chips::-webkit-scrollbar{display:none}'
+'.g-chip{flex:none;padding:7px 14px;border-radius:99px;background:var(--surface2);font-size:13px;cursor:pointer}.g-chip.on{background:#07c160;color:#fff;font-weight:700}'
+'.g-pad{display:grid;grid-template-columns:repeat(3,64px);gap:8px;justify-content:center;margin-top:14px}'
+'.g-pad button{height:56px;border:none;border-radius:16px;background:var(--surface2);font-size:22px;cursor:pointer}.g-pad button:active{background:#07c160;color:#fff}'
+'</style>';
async function openGames(){gStop();gCur='';openSubPage('游戏',box=>{
box.innerHTML=GAME_CSS+'<div class="g-head">'+avHtml({nick:nick||'?',avatar:avatar})
+'<div style="flex:1"><div style="font-size:18px;font-weight:700">'+esc(nick||'飞聊用户')+'</div>'
+'<div style="opacity:.85;font-size:13px">✅ 已用飞聊账号一键登录</div></div>'
+'<button class="g-btn" style="background:rgba(255,255,255,.25);color:#fff" onclick="openGameRank()">🏆 排行榜</button></div>'
+'<div class="g-grid">'+GAMES.map(g=>'<div class="g-item" onclick="openGame(\\''+g.id+'\\')">'
+'<div class="g-ico" style="background:'+g.color+'22">'+g.ico+'</div><div class="g-name">'+g.name+'</div>'
+'<div class="g-desc">'+g.desc+'</div><div class="g-mybest" id="gb_'+g.id+'">'+(gBest(g.id)?'最高 '+gBest(g.id):'')+'</div></div>').join('')+'</div>'});
try{const r=await fetch('/api/games/me',{headers:{Authorization:'Bearer '+token}});const d=await r.json();
if(d.scores){gScores=d.scores;GAMES.forEach(g=>{const el=document.getElementById('gb_'+g.id);
if(el&&gBest(g.id))el.textContent='最高 '+gBest(g.id)})}}catch(e){}}
function openGame(id){gStop();gCur=id;const g=GAMES.find(x=>x.id===id);if(!g)return;
openSubPage(g.name,box=>{box.innerHTML=GAME_CSS
+'<div class="g-bar"><div class="sc">分数 <b id="gScore">0</b><div class="hint">最高 <span id="gBest">'+gBest(id)+'</span> · '+g.desc+'</div></div>'
+'<button class="g-btn" onclick="openGameRank(\\''+id+'\\')">🏆 排行</button>'
+'<button class="g-btn main" onclick="openGame(\\''+id+'\\')">重开</button></div><div id="gBox"></div>';
const init=GAME_INIT[id];if(init)init(document.getElementById('gBox'))})}
let gRankGame='snake',gRankScope='all';
function openGameRank(game){gStop();if(game)gRankGame=game;
openSubPage('排行榜',box=>{box.innerHTML=GAME_CSS
+'<div class="g-chips">'+GAMES.map(g=>'<span class="g-chip'+(g.id===gRankGame?' on':'')+'" onclick="openGameRank(\\''+g.id+'\\')">'+g.ico+' '+g.name+'</span>').join('')+'</div>'
+'<div style="display:flex;gap:10px;padding:2px 12px 12px">'
+'<button class="g-btn '+(gRankScope==='all'?'main':'')+'" style="flex:1" onclick="gRankScope=\\'all\\';openGameRank()">🌍 全服排行</button>'
+'<button class="g-btn '+(gRankScope==='friend'?'main':'')+'" style="flex:1" onclick="gRankScope=\\'friend\\';openGameRank()">👥 好友排行</button></div>'
+'<div id="gRankList"><p class="hint" style="text-align:center;padding:30px">加载中…</p></div>';gLoadRank()})}
async function gLoadRank(){try{const r=await fetch('/api/games/leaderboard?game='+gRankGame+'&scope='+gRankScope,{headers:{Authorization:'Bearer '+token}});
const d=await r.json();const box=document.getElementById('gRankList');if(!box)return;
if(!d.list||!d.list.length){box.innerHTML='<p class="hint" style="text-align:center;padding:30px">还没有人上榜，快来拿第一名 🏆</p>';return}
const medals=['🥇','🥈','🥉'];
box.innerHTML=d.list.map((u,i)=>'<div class="g-rank-row'+(u.me?' me':'')+'"><span class="g-rank-no">'+(medals[i]||(i+1))+'</span>'
+avHtml({nick:u.nick,avatar:u.avatar})+'<div style="flex:1"><b>'+esc(u.nick)+'</b>'+(u.me?' <span class="hint">(我)</span>':'')
+'<div class="hint">飞聊号 '+esc(u.username)+'</div></div><b style="color:#07c160;font-size:19px">'+u.score+'</b></div>').join('')}
catch(e){const box=document.getElementById('gRankList');if(box)box.innerHTML='<p class="hint" style="text-align:center;padding:30px">加载失败，稍后再试</p>'}}
const GAME_INIT={};
GAME_INIT.snake=function(box){const[c,x]=gCanvas(360,360);box.appendChild(c);
const pad=document.createElement('div');pad.className='g-pad';
pad.innerHTML='<span></span><button data-d="up">⬆️</button><span></span><button data-d="left">⬅️</button><button data-d="down">⬇️</button><button data-d="right">➡️</button>';
box.appendChild(pad);
let snake=[{x:9,y:9},{x:8,y:9},{x:7,y:9}],dir={x:1,y:0},nd=dir,food=null,score=0,dead=false,last=0,acc=0;
function place(){do{food={x:Math.floor(Math.random()*18),y:Math.floor(Math.random()*18)}}
while(snake.some(s=>s.x===food.x&&s.y===food.y))}place();
function setDir(d){const m={up:{x:0,y:-1},down:{x:0,y:1},left:{x:-1,y:0},right:{x:1,y:0}}[d];
if(m&&!(m.x===-dir.x&&m.y===-dir.y))nd=m}
pad.querySelectorAll('button').forEach(b=>b.addEventListener('touchstart',e=>{e.preventDefault();setDir(b.dataset.d)},{passive:false}));
pad.querySelectorAll('button').forEach(b=>b.onclick=()=>setDir(b.dataset.d));
gSwipe(c,setDir);
function step(){dir=nd;const head={x:snake[0].x+dir.x,y:snake[0].y+dir.y};
if(head.x<0||head.y<0||head.x>=18||head.y>=18||snake.some(s=>s.x===head.x&&s.y===head.y)){dead=true;gOver(score,'撞到了！');return}
snake.unshift(head);
if(head.x===food.x&&head.y===food.y){score+=10;gHud(score);gSnd(880,.09,'triangle');gVib(25);place()}
else snake.pop()}
function draw(t){if(dead)return;const dt=Math.min(50,t-(last||t));last=t;acc+=dt;
const interval=Math.max(70,190-score*.7);
while(acc>interval&&!dead){acc-=interval;step()}
x.fillStyle='#0f2a1a';x.fillRect(0,0,360,360);
x.fillStyle='rgba(255,255,255,.04)';for(let i=0;i<18;i++)for(let j=0;j<18;j++)if((i+j)%2===0)x.fillRect(i*20,j*20,20,20);
x.font='17px serif';x.textAlign='center';x.fillText('🍎',food.x*20+10,food.y*20+16);
snake.forEach((s,i)=>{x.fillStyle=i===0?'#3ddc84':'hsl(145,70%,'+(45-i*.7)+'%)';
x.beginPath();x.roundRect(s.x*20+1.5,s.y*20+1.5,17,17,i===0?7:5);x.fill()});
const h=snake[0];x.fillStyle='#fff';x.beginPath();
x.arc(h.x*20+7+dir.x*3,h.y*20+8+dir.y*3,2.6,0,7);x.arc(h.x*20+13+dir.x*3,h.y*20+8+dir.y*3,2.6,0,7);x.fill();
gRaf=requestAnimationFrame(draw)}
gRaf=requestAnimationFrame(draw)};

GAME_INIT.g2048=function(box){let grid=Array(16).fill(0),score=0;
const wrap=document.createElement('div');wrap.className='g-cells';wrap.style.gridTemplateColumns='repeat(4,1fr)';
wrap.style.background='#bbada0';wrap.style.padding='8px';wrap.style.borderRadius='16px';wrap.style.touchAction='none';
box.appendChild(wrap);
const tip=document.createElement('p');tip.className='hint';tip.textContent='滑动屏幕合并相同数字';box.appendChild(tip);
const colors={2:'#eee4da',4:'#ede0c8',8:'#f2b179',16:'#f59563',32:'#f67c5f',64:'#f65e3b',128:'#edcf72',256:'#edcc61',512:'#edc850',1024:'#edc53f',2048:'#edc22e'};
function add(){const empty=grid.map((v,i)=>v?null:i).filter(v=>v!==null);if(!empty.length)return;
grid[empty[Math.floor(Math.random()*empty.length)]]=Math.random()<.9?2:4}
function render(pop){wrap.innerHTML=grid.map((v,i)=>'<div class="g-cell" style="background:'+(colors[v]||'#cdc1b4')
+';color:'+(v>4?'#fff':'#776e65')+';font-weight:800;font-size:'+(v>=1000?20:26)+'px;'
+(pop===i?'animation:gPop .25s':'')+'">'+(v||'')+'</div>').join('');gHud(score)}
function move(dir){let moved=false;const idx=(r,c)=>r*4+c;
for(let line=0;line<4;line++){let cells=[];
for(let k=0;k<4;k++){const r=dir==='up'?k:dir==='down'?3-k:line,c=dir==='left'?k:dir==='right'?3-k:line;cells.push(idx(r,c))}
let vals=cells.map(i=>grid[i]).filter(v=>v);
for(let k=0;k<vals.length-1;k++)if(vals[k]===vals[k+1]){vals[k]*=2;score+=vals[k];gSnd(520+Math.log2(vals[k])*40,.1,'triangle');gVib(20);vals.splice(k+1,1)}
while(vals.length<4)vals.push(0);
cells.forEach((ci,k)=>{if(grid[ci]!==vals[k])moved=true;grid[ci]=vals[k]})}
if(moved){add();render();
if(grid.includes(2048)){gOver(score,'🎉 合成 2048！');return}
let can=false;for(let i=0;i<16;i++){if(!grid[i])can=true;
if(i%4<3&&grid[i]===grid[i+1])can=true;if(i<12&&grid[i]===grid[i+4])can=true}
if(!can)gOver(score,'没路走了')}}
add();add();render();gSwipe(wrap,d=>{if(d!=='tap')move(d)})};

GAME_INIT.tetris=function(box){const[c,x]=gCanvas(300,480);box.appendChild(c);
const pad=document.createElement('div');pad.className='g-pad';
pad.innerHTML='<button data-d="left">⬅️</button><button data-d="rot">🔄</button><button data-d="right">➡️</button><span></span><button data-d="down">⬇️</button><button data-d="drop">⏬</button>';
box.appendChild(pad);
const W=10,H=16,S=30,SHAPES=[[[1,1,1,1]],[[1,1],[1,1]],[[0,1,0],[1,1,1]],[[0,1,1],[1,1,0]],[[1,1,0],[0,1,1]],[[1,0,0],[1,1,1]],[[0,0,1],[1,1,1]]];
const COL=['#00bcd4','#ffc300','#9b7ede','#07c160','#fa5151','#1485ee','#fa9d3b'];
let board=Array.from({length:H},()=>Array(W).fill(-1)),cur=null,score=0,lines=0,dead=false,last=0,acc=0;
function spawn(){const t=Math.floor(Math.random()*7);cur={shape:SHAPES[t].map(r=>r.slice()),t:t,x:3,y:0};
if(collide(cur.x,cur.y,cur.shape)){dead=true;gOver(score,'堆满啦！')}}
function collide(px,py,sh){return sh.some((row,dy)=>row.some((v,dx)=>v&&(px+dx<0||px+dx>=W||py+dy>=H||board[py+dy][px+dx]>=0)))}
function lock(){cur.shape.forEach((row,dy)=>row.forEach((v,dx)=>{if(v)board[cur.y+dy][cur.x+dx]=cur.t}));
let cleared=0;board=board.filter(r=>{if(r.every(v=>v>=0)){cleared++;return false}return true});
while(board.length<H)board.unshift(Array(W).fill(-1));
if(cleared){lines+=cleared;score+=[0,100,300,500,800][cleared];gHud(score);gSnd(660+cleared*120,.15,'triangle');gVib(40)}
spawn()}
function act(d){if(dead||!cur)return;
if(d==='left'&&!collide(cur.x-1,cur.y,cur.shape))cur.x--;
if(d==='right'&&!collide(cur.x+1,cur.y,cur.shape))cur.x++;
if(d==='down'){if(!collide(cur.x,cur.y+1,cur.shape)){cur.y++;score+=1;gHud(score)}else lock()}
if(d==='drop'){while(!collide(cur.x,cur.y+1,cur.shape)){cur.y++;score+=2}gHud(score);gSnd(300,.08,'square',.06);lock()}
if(d==='rot'){const sh=cur.shape[0].map((_,i)=>cur.shape.map(r=>r[i]).reverse());
if(!collide(cur.x,cur.y,sh))cur.shape=sh;else if(!collide(cur.x-1,cur.y,sh)){cur.x--;cur.shape=sh}
else if(!collide(cur.x+1,cur.y,sh)){cur.x++;cur.shape=sh}}
gSnd(700,.04,'sine',.04)}
pad.querySelectorAll('button').forEach(b=>{b.addEventListener('touchstart',e=>{e.preventDefault();act(b.dataset.d)},{passive:false});b.onclick=()=>act(b.dataset.d)});
gSwipe(c,d=>act(d==='tap'?'rot':d==='up'?'drop':d));
spawn();
function draw(t){if(dead)return;const dt=Math.min(50,t-(last||t));last=t;acc+=dt;
const interval=Math.max(120,650-lines*35);
if(acc>interval){acc=0;if(!collide(cur.x,cur.y+1,cur.shape))cur.y++;else lock()}
x.fillStyle='#141824';x.fillRect(0,0,300,480);
function cell(cx,cy,t,ghost){x.fillStyle=ghost?'rgba(255,255,255,.15)':COL[t];
x.beginPath();x.roundRect(cx*S+1.5,cy*S+1.5,S-3,S-3,6);x.fill();
if(!ghost){x.fillStyle='rgba(255,255,255,.35)';x.beginPath();x.roundRect(cx*S+4,cy*S+4,S-8,8,4);x.fill()}}
board.forEach((row,yy)=>row.forEach((v,xx)=>{if(v>=0)cell(xx,yy,v)}));
let gy=cur.y;while(!collide(cur.x,gy+1,cur.shape))gy++;
cur.shape.forEach((row,dy)=>row.forEach((v,dx)=>{if(v)cell(cur.x+dx,gy+dy,cur.t,true)}));
cur.shape.forEach((row,dy)=>row.forEach((v,dx)=>{if(v)cell(cur.x+dx,cur.y+dy,cur.t)}));
x.fillStyle='rgba(255,255,255,.75)';x.font='bold 15px sans-serif';x.textAlign='left';
x.fillText('消行 '+lines+'  等级 '+(1+Math.floor(lines/5)),10,22);
gRaf=requestAnimationFrame(draw)}
gRaf=requestAnimationFrame(draw)};

GAME_INIT.mines=function(box){const N=9,MINES=10;let mines=new Set(),open=new Set(),flags=new Set(),started=false,over=false,t0=Date.now();
const modeBtn=document.createElement('button');modeBtn.className='g-btn';modeBtn.textContent='🚩 标记模式：关';
let flagMode=false;modeBtn.onclick=()=>{flagMode=!flagMode;modeBtn.textContent='🚩 标记模式：'+(flagMode?'开':'关');modeBtn.classList.toggle('main',flagMode)};
box.appendChild(modeBtn);
const wrap=document.createElement('div');wrap.className='g-cells';wrap.style.gridTemplateColumns='repeat(9,1fr)';
wrap.style.marginTop='12px';box.appendChild(wrap);
const numCol=['','#1485ee','#07c160','#fa5151','#576b95','#a9713f','#10aeff','#333','#888'];
function neighbors(i){const r=Math.floor(i/N),c=i%N,out=[];
for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++){const rr=r+dr,cc=c+dc;
if(rr>=0&&rr<N&&cc>=0&&cc<N&&!(dr===0&&dc===0))out.push(rr*N+cc)}return out}
function count(i){return neighbors(i).filter(n=>mines.has(n)).length}
function render(){wrap.innerHTML=Array.from({length:N*N},(_,i)=>{
let inner='',bg='var(--surface2)';
if(open.has(i)){bg='var(--surface)';inner=mines.has(i)?'💥':(count(i)?'<b style="color:'+numCol[count(i)]+'">'+count(i)+'</b>':'')}
else if(flags.has(i))inner='🚩';
return '<div class="g-cell" data-i="'+i+'" style="background:'+bg+';font-size:17px;border:1px solid var(--border)">'+inner+'</div>'}).join('');
wrap.querySelectorAll('.g-cell').forEach(el=>el.onclick=()=>tap(parseInt(el.dataset.i)));
gHud(open.size*10)}
function tap(i){if(over||open.has(i))return;
if(flagMode){flags.has(i)?flags.delete(i):flags.add(i);gSnd(600,.06);render();return}
if(flags.has(i))return;
if(!started){started=true;const safe=new Set([i].concat(neighbors(i)));
while(mines.size<MINES){const m=Math.floor(Math.random()*N*N);if(!safe.has(m))mines.add(m)}}
if(mines.has(i)){over=true;open.add(i);mines.forEach(m=>open.add(m));render();gVib(200);gOver(open.size*10,'💥 踩到雷了');return}
const stack=[i];while(stack.length){const cur=stack.pop();if(open.has(cur)||mines.has(cur))continue;
open.add(cur);if(count(cur)===0)neighbors(cur).forEach(n=>stack.push(n))}
gSnd(740,.06,'triangle',.08);render();
if(open.size===N*N-MINES){over=true;const sec=Math.floor((Date.now()-t0)/1000);
gOver(Math.max(100,2000-sec*8),'🎉 全部扫完！用时 '+sec+' 秒')}}
render()};

GAME_INIT.gomoku=function(box){const N=11;let board=Array(N*N).fill(0),over=false;
const[c,x]=gCanvas(360,360);box.appendChild(c);
const tip=document.createElement('p');tip.className='hint';tip.textContent='你执黑先行，连成五子获胜';box.appendChild(tip);
function draw(){x.fillStyle='#e8c98a';x.fillRect(0,0,360,360);const s=360/(N+1);
x.strokeStyle='#8a6d3b';x.lineWidth=1;
for(let i=1;i<=N;i++){x.beginPath();x.moveTo(s,i*s);x.lineTo(N*s,i*s);x.stroke();
x.beginPath();x.moveTo(i*s,s);x.lineTo(i*s,N*s);x.stroke()}
board.forEach((v,i)=>{if(!v)return;const r=Math.floor(i/N)+1,col=i%N+1;
const grd=x.createRadialGradient(col*s-4,r*s-4,2,col*s,r*s,13);
grd.addColorStop(0,v===1?'#666':'#fff');grd.addColorStop(1,v===1?'#000':'#bbb');
x.fillStyle=grd;x.beginPath();x.arc(col*s,r*s,12.5,0,7);x.fill()})}
function winAt(i,v){const r=Math.floor(i/N),c=i%N;
return[[0,1],[1,0],[1,1],[1,-1]].some(([dr,dc])=>{let n=1;
[1,-1].forEach(sign=>{let rr=r+dr*sign,cc=c+dc*sign;
while(rr>=0&&rr<N&&cc>=0&&cc<N&&board[rr*N+cc]===v){n++;rr+=dr*sign;cc+=dc*sign}});return n>=5})}
function scoreCell(i,v){board[i]=v;const w=winAt(i,v);board[i]=0;if(w)return 100000;
let s=0;const r=Math.floor(i/N),c=i%N;
[[0,1],[1,0],[1,1],[1,-1]].forEach(([dr,dc])=>{let n=1,openEnds=0;
[1,-1].forEach(sign=>{let rr=r+dr*sign,cc=c+dc*sign;
while(rr>=0&&rr<N&&cc>=0&&cc<N&&board[rr*N+cc]===v){n++;rr+=dr*sign;cc+=dc*sign}
if(rr>=0&&rr<N&&cc>=0&&cc<N&&board[rr*N+cc]===0)openEnds++});
s+=[0,10,100,1000,10000][Math.min(4,n)]*(openEnds===2?2:1)});return s}
function ai(){let best=-1,bestScore=-1;
for(let i=0;i<N*N;i++){if(board[i])continue;
const s=scoreCell(i,2)*1.1+scoreCell(i,1)+Math.random()*5;
if(s>bestScore){bestScore=s;best=i}}
if(best<0)return;board[best]=2;draw();gSnd(500,.07,'triangle',.08);
if(winAt(best,2)){over=true;gOver(100,'电脑获胜，再试一次')}
else if(board.every(v=>v)){over=true;gOver(300,'平局！')}}
c.onclick=e=>{if(over)return;const p=gPos(e,c),s=360/(N+1);
const col=Math.round(p.x/s)-1,r=Math.round(p.y/s)-1;
if(r<0||r>=N||col<0||col>=N)return;const i=r*N+col;if(board[i])return;
board[i]=1;draw();gSnd(760,.07,'triangle');gVib(20);gHud(board.filter(v=>v===1).length*10);
if(winAt(i,1)){over=true;gOver(1000,'🎉 你赢了！');return}
if(board.every(v=>v)){over=true;gOver(300,'平局！');return}
gAfter(ai,350)};
draw()};

GAME_INIT.ttt=function(box){let board=Array(9).fill(''),over=false,score=0;
const wrap=document.createElement('div');wrap.className='g-cells';wrap.style.gridTemplateColumns='repeat(3,1fr)';
wrap.style.maxWidth='300px';box.appendChild(wrap);
const LINES=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
function winner(b){for(const l of LINES)if(b[l[0]]&&b[l[0]]===b[l[1]]&&b[l[1]]===b[l[2]])return b[l[0]];return b.every(v=>v)?'draw':null}
function render(){wrap.innerHTML=board.map((v,i)=>'<div class="g-cell" data-i="'+i+'" style="font-size:44px;font-weight:800;color:'
+(v==='X'?'#07c160':'#fa5151')+';background:var(--surface);border:2px solid var(--border)">'+v+'</div>').join('');
wrap.querySelectorAll('.g-cell').forEach(el=>el.onclick=()=>tap(parseInt(el.dataset.i)))}
function minimax(b,isMax){const w=winner(b);if(w==='O')return 10;if(w==='X')return -10;if(w==='draw')return 0;
let best=isMax?-99:99;
for(let i=0;i<9;i++)if(!b[i]){b[i]=isMax?'O':'X';const s=minimax(b,!isMax);b[i]='';
best=isMax?Math.max(best,s):Math.min(best,s)}return best}
function ai(){let best=-1,bestScore=-99;
for(let i=0;i<9;i++)if(!board[i]){board[i]='O';const s=minimax(board,false);board[i]='';
if(s>bestScore){bestScore=s;best=i}}
if(best>=0)board[best]='O';render();gSnd(500,.08,'triangle',.08);finish()}
function finish(){const w=winner(board);if(!w)return false;over=true;
if(w==='X'){score=500;gOver(score,'🎉 你赢了！')}else if(w==='O'){score=50;gOver(score,'电脑获胜')}else{score=200;gOver(score,'平局！')}
gHud(score);return true}
function tap(i){if(over||board[i])return;board[i]='X';render();gSnd(760,.08,'triangle');gVib(20);
if(!finish())gAfter(ai,320)}
render()};

GAME_INIT.memory=function(box){const icons=['🍎','🍌','🍇','🍓','🍑','🥝','🍍','🍒'];
let cards=icons.concat(icons).sort(()=>Math.random()-.5);
let flipped=[],matched=new Set(),moves=0,t0=Date.now(),lock=false;
const wrap=document.createElement('div');wrap.className='g-cells';wrap.style.gridTemplateColumns='repeat(4,1fr)';
box.appendChild(wrap);
function render(){wrap.innerHTML=cards.map((v,i)=>{
const show=flipped.includes(i)||matched.has(i);
return '<div class="g-cell" data-i="'+i+'" style="font-size:34px;background:'
+(matched.has(i)?'#d8f5e3':show?'#fff3d6':'linear-gradient(135deg,#07c160,#0a8a4d)')+';color:#fff">'
+(show?v:'❓')+'</div>'}).join('');
wrap.querySelectorAll('.g-cell').forEach(el=>el.onclick=()=>tap(parseInt(el.dataset.i)));
gHud(matched.size*50)}
function tap(i){if(lock||flipped.includes(i)||matched.has(i))return;
flipped.push(i);gSnd(700,.06,'triangle',.08);render();
if(flipped.length===2){moves++;const[a,b]=flipped;
if(cards[a]===cards[b]){matched.add(a);matched.add(b);flipped=[];gSnd(990,.12,'triangle');gVib(30);render();
if(matched.size===16){const sec=Math.floor((Date.now()-t0)/1000);
gOver(Math.max(200,1600-moves*30-sec*5),'🎉 全部配对！'+moves+' 步 · '+sec+' 秒')}}
else{lock=true;gSnd(300,.12,'sine',.08);gAfter(()=>{flipped=[];lock=false;render()},650)}}}
render()};

GAME_INIT.mole=function(box){let score=0,time=30,active=-1,over=false;
const info=document.createElement('p');info.style.cssText='font-size:18px;font-weight:700;margin:4px';
box.appendChild(info);
const wrap=document.createElement('div');wrap.className='g-cells';wrap.style.gridTemplateColumns='repeat(3,1fr)';
wrap.style.maxWidth='330px';box.appendChild(wrap);
function render(){info.textContent='⏱ '+time+' 秒';
wrap.innerHTML=Array.from({length:9},(_,i)=>'<div class="g-cell" data-i="'+i+'" style="font-size:52px;background:'
+(i===active?'#ffe3b3':'#b7e4c7')+';border-radius:50%">'+(i===active?'🐹':'🕳️')+'</div>').join('');
wrap.querySelectorAll('.g-cell').forEach(el=>el.onpointerdown=()=>tap(parseInt(el.dataset.i)));gHud(score)}
function tap(i){if(over)return;
if(i===active){score+=10;gSnd(990,.09,'triangle');gVib(30);active=-1;render();next()}
else{score=Math.max(0,score-5);gSnd(240,.1,'square',.06);gVib(60);render()}}
function next(){if(over)return;active=Math.floor(Math.random()*9);render();
const stay=Math.max(420,950-(30-time)*18);
gAfter(()=>{if(active>=0){active=-1;render();next()}},stay)}
render();next();
gEvery(()=>{time--;if(time<=0){over=true;active=-1;render();gOver(score,'时间到！打中 '+(score/10)+' 只')}
else render()},1000)};

GAME_INIT.plane=function(box){const[c,x]=gCanvas(360,480);box.appendChild(c);
let px=180,py=420,bullets=[],enemies=[],parts=[],score=0,frame=0,dead=false,last=0,tx=180,ty=420;
c.addEventListener('touchmove',e=>{e.preventDefault();const p=gPos(e,c);tx=p.x;ty=p.y-40},{passive:false});
c.addEventListener('touchstart',e=>{const p=gPos(e,c);tx=p.x;ty=p.y-40},{passive:true});
c.addEventListener('mousemove',e=>{const p=gPos(e,c);tx=p.x;ty=p.y});
function boom(ex,ey,col){for(let i=0;i<14;i++)parts.push({x:ex,y:ey,vx:(Math.random()-.5)*5,vy:(Math.random()-.5)*5,life:26,col:col})}
function draw(t){if(dead)return;const dt=Math.min(2,(t-(last||t))/16.7);last=t;frame+=dt;
px+=(tx-px)*.25;py+=(ty-py)*.25;px=Math.max(20,Math.min(340,px));py=Math.max(60,Math.min(455,py));
if(frame%7<dt)bullets.push({x:px,y:py-24});
const spawnRate=Math.max(16,44-score/60);
if(frame%Math.floor(spawnRate)<dt)enemies.push({x:25+Math.random()*310,y:-25,vy:2+Math.random()*1.6+score/900,hp:score>600&&Math.random()<.3?3:1});
bullets.forEach(b=>b.y-=9*dt);bullets=bullets.filter(b=>b.y>-10);
enemies.forEach(e=>e.y+=e.vy*dt);
enemies=enemies.filter(e=>{if(e.y>505)return false;
for(const b of bullets){if(Math.abs(b.x-e.x)<20&&Math.abs(b.y-e.y)<22){b.y=-99;e.hp--;
if(e.hp<=0){score+=20;gHud(score);gSnd(880,.07,'square',.05);boom(e.x,e.y,'#ffc300');return false}
gSnd(600,.05,'square',.04);break}}
if(Math.abs(e.x-px)<30&&Math.abs(e.y-py)<32){dead=true;boom(px,py,'#fa5151');gVib(200);gOver(score,'💥 飞机坠毁');return false}
return true});
const grd=x.createLinearGradient(0,0,0,480);grd.addColorStop(0,'#0b1e3a');grd.addColorStop(1,'#14507a');
x.fillStyle=grd;x.fillRect(0,0,360,480);
x.fillStyle='rgba(255,255,255,.8)';
for(let i=0;i<40;i++){const sx=(i*97)%360,sy=((i*61)+frame*3)%480;x.fillRect(sx,sy,2,2)}
x.fillStyle='#ffe66d';bullets.forEach(b=>{x.beginPath();x.roundRect(b.x-2.5,b.y-9,5,13,3);x.fill()});
x.font='36px serif';x.textAlign='center';
enemies.forEach(e=>x.fillText(e.hp>1?'🛸':'👾',e.x,e.y+13));
parts=parts.filter(p=>p.life>0);parts.forEach(p=>{p.x+=p.vx;p.y+=p.vy;p.life--;
x.globalAlpha=p.life/26;x.fillStyle=p.col;x.beginPath();x.arc(p.x,p.y,3.5,0,7);x.fill();x.globalAlpha=1});
x.font='42px serif';x.fillText('✈️',px,py+15);
x.fillStyle='rgba(255,255,255,.85)';x.font='14px sans-serif';x.fillText('拖动移动飞机',180,24);
if(!dead)gRaf=requestAnimationFrame(draw)}
gRaf=requestAnimationFrame(draw)};

GAME_INIT.jump=function(box){const[c,x]=gCanvas(360,420);box.appendChild(c);
let blocks=[{x:40,w:90},{x:230,w:80}],px=70,py=0,vy=0,vx=0,charging=false,power=0,score=0,state='idle',camX=0;
function topY(){return 320}
function draw(){x.fillStyle='#cdeffd';x.fillRect(0,0,360,420);
x.fillStyle='#fff';[[60,60],[250,45],[160,90]].forEach(([cx,cy])=>{x.beginPath();x.ellipse(cx,cy,42,15,0,0,7);x.fill()});
blocks.forEach((b,i)=>{const bx=b.x-camX;
const grd=x.createLinearGradient(0,topY(),0,420);grd.addColorStop(0,i?'#fa9d3b':'#07c160');grd.addColorStop(1,i?'#d97a1f':'#0a8a4d');
x.fillStyle=grd;x.beginPath();x.roundRect(bx,topY(),b.w,100,10);x.fill();
x.fillStyle='rgba(255,255,255,.5)';x.beginPath();x.roundRect(bx,topY(),b.w,12,6);x.fill()});
const squash=charging?Math.min(14,power*.12):0;
x.font=(40-squash*.5)+'px serif';x.textAlign='center';
x.fillText('🐸',px-camX,topY()-py+4+squash*.4);
if(charging){x.fillStyle='rgba(0,0,0,.15)';x.beginPath();x.roundRect(90,382,180,14,7);x.fill();
x.fillStyle=power>85?'#fa5151':'#07c160';x.beginPath();x.roundRect(92,384,176*Math.min(1,power/110),10,5);x.fill()}
x.fillStyle='#333';x.font='15px sans-serif';x.fillText('按住蓄力，松开跳跃',180,28)}
function loop(){if(state==='fly'){vy-=.55;py+=vy;px+=vx;
if(py<=0){py=0;const land=blocks.find(b=>px>=b.x&&px<=b.x+b.w);
if(land&&land!==blocks[0]){score++;gHud(score);gSnd(880,.12,'triangle');gVib(30);state='idle';
blocks=[land,{x:land.x+land.w+90+Math.random()*110,w:Math.max(46,88-score*3)}];
const targetCam=land.x-60;const anim=setInterval(()=>{camX+=(targetCam-camX)*.2;
if(Math.abs(targetCam-camX)<1){camX=targetCam;clearInterval(anim)}draw()},16);gTimers.push(anim)}
else if(land){state='idle';gSnd(400,.1)}
else{state='dead';gVib(180);gOver(score,'掉下去了！');draw();return}}}
if(charging)power=Math.min(115,power+1.7);
draw();if(state!=='dead')gRaf=requestAnimationFrame(loop)}
function press(e){e.preventDefault();if(state==='idle'){charging=true;power=0}}
function release(){if(!charging)return;charging=false;state='fly';vx=2.2+power*.052;vy=6+power*.085;gSnd(520+power*4,.12,'triangle',.09)}
c.addEventListener('touchstart',press,{passive:false});c.addEventListener('touchend',release);
c.addEventListener('mousedown',press);c.addEventListener('mouseup',release);
draw();gRaf=requestAnimationFrame(loop)};
GAME_INIT.match3=function(box){const N=7,ICONS=['🍎','🍌','🍇','🍓','🥝','🍍'];
let grid=[],sel=-1,score=0,moves=25,busy=false;
const info=document.createElement('p');info.style.cssText='font-size:17px;font-weight:700;margin:4px';box.appendChild(info);
const wrap=document.createElement('div');wrap.className='g-cells';wrap.style.gridTemplateColumns='repeat(7,1fr)';
box.appendChild(wrap);
function rand(){return Math.floor(Math.random()*ICONS.length)}
function findMatches(){const m=new Set();
for(let r=0;r<N;r++)for(let c=0;c<N-2;c++){const v=grid[r*N+c];
if(v>=0&&v===grid[r*N+c+1]&&v===grid[r*N+c+2]){m.add(r*N+c);m.add(r*N+c+1);m.add(r*N+c+2)}}
for(let c=0;c<N;c++)for(let r=0;r<N-2;r++){const v=grid[r*N+c];
if(v>=0&&v===grid[(r+1)*N+c]&&v===grid[(r+2)*N+c]){m.add(r*N+c);m.add((r+1)*N+c);m.add((r+2)*N+c)}}
return m}
function init(){do{grid=Array.from({length:N*N},rand)}while(findMatches().size)}
function render(){info.textContent='剩余步数 '+moves;
wrap.innerHTML=grid.map((v,i)=>'<div class="g-cell" data-i="'+i+'" style="font-size:27px;background:'
+(i===sel?'#ffe3b3':'var(--surface)')+';border:2px solid '+(i===sel?'#fa9d3b':'var(--border)')
+'">'+(v>=0?ICONS[v]:'💥')+'</div>').join('');
wrap.querySelectorAll('.g-cell').forEach(el=>el.onclick=()=>tap(parseInt(el.dataset.i)));gHud(score)}
function resolve(chain){const m=findMatches();
if(!m.size){busy=false;render();checkEnd();return}
score+=m.size*20*chain;gSnd(700+chain*150,.14,'triangle');gVib(35);
m.forEach(i=>grid[i]=-1);render();
gAfter(()=>{for(let c=0;c<N;c++){const col=[];
for(let r=N-1;r>=0;r--)if(grid[r*N+c]>=0)col.push(grid[r*N+c]);
for(let r=N-1;r>=0;r--)grid[r*N+c]=col.length?col.shift():rand()}
render();gAfter(()=>resolve(chain+1),180)},260)}
function checkEnd(){if(moves<=0)gOver(score,'步数用完！')}
function tap(i){if(busy||moves<=0)return;
if(sel<0){sel=i;gSnd(700,.05,'sine',.06);render();return}
const a=sel,r1=Math.floor(a/N),c1=a%N,r2=Math.floor(i/N),c2=i%N;
if(Math.abs(r1-r2)+Math.abs(c1-c2)!==1){sel=i;render();return}
const tmp=grid[a];grid[a]=grid[i];grid[i]=tmp;sel=-1;
if(!findMatches().size){busy=true;render();gSnd(260,.12,'square',.06);gVib(50);
gAfter(()=>{const t2=grid[a];grid[a]=grid[i];grid[i]=t2;busy=false;render()},230);return}
moves--;busy=true;render();gAfter(()=>resolve(1),160)}
init();render()};

GAME_INIT.sudoku=function(box){const base=[[5,3,0,0,7,0,0,0,0],[6,0,0,1,9,5,0,0,0],[0,9,8,0,0,0,0,6,0],
[8,0,0,0,6,0,0,0,3],[4,0,0,8,0,3,0,0,1],[7,0,0,0,2,0,0,0,6],
[0,6,0,0,0,0,2,8,0],[0,0,0,4,1,9,0,0,5],[0,0,0,0,8,0,0,7,9]];
const sol=[[5,3,4,6,7,8,9,1,2],[6,7,2,1,9,5,3,4,8],[1,9,8,3,4,2,5,6,7],
[8,5,9,7,6,1,4,2,3],[4,2,6,8,5,3,7,9,1],[7,1,3,9,2,4,8,5,6],
[9,6,1,5,3,7,2,8,4],[2,8,7,4,1,9,6,3,5],[3,4,5,2,8,6,1,7,9]];
// 随机换数字增加变化
const perm=[1,2,3,4,5,6,7,8,9].sort(()=>Math.random()-.5);
const map=v=>v?perm[v-1]:0;
let grid=base.flat().map(map),answer=sol.flat().map(map),fixed=base.flat().map(v=>v!==0);
let sel=-1,errors=0,t0=Date.now();
const wrap=document.createElement('div');wrap.className='g-cells';wrap.style.gridTemplateColumns='repeat(9,1fr)';
wrap.style.gap='2px';box.appendChild(wrap);
const pad=document.createElement('div');pad.style.cssText='display:grid;grid-template-columns:repeat(5,1fr);gap:8px;max-width:360px;margin:14px auto 0';
pad.innerHTML=[1,2,3,4,5,6,7,8,9,0].map(n=>'<button class="g-btn" data-n="'+n+'" style="padding:13px 0;font-size:18px;font-weight:700">'
+(n||'⌫')+'</button>').join('');
box.appendChild(pad);
function render(){wrap.innerHTML=grid.map((v,i)=>{const r=Math.floor(i/9),c=i%9;
const same=sel>=0&&grid[sel]&&v===grid[sel];
return '<div class="g-cell" data-i="'+i+'" style="border-radius:4px;font-size:19px;background:'
+(i===sel?'#bfe9d2':same?'#e2f4ea':'var(--surface)')
+';font-weight:'+(fixed[i]?'800':'500')+';color:'+(fixed[i]?'var(--text)':v&&v!==answer[i]?'#fa5151':'#07c160')
+';border-right:'+(c%3===2?'2px':'1px')+' solid var(--border);border-bottom:'+(r%3===2?'2px':'1px')+' solid var(--border)">'
+(v||'')+'</div>'}).join('');
wrap.querySelectorAll('.g-cell').forEach(el=>el.onclick=()=>{sel=parseInt(el.dataset.i);gSnd(700,.04,'sine',.05);render()});
gHud(Math.max(0,grid.filter((v,i)=>v&&v===answer[i]).length*10-errors*30))}
pad.querySelectorAll('button').forEach(b=>b.onclick=()=>{if(sel<0||fixed[sel])return;
const n=parseInt(b.dataset.n);grid[sel]=n;
if(n&&n!==answer[sel]){errors++;gSnd(240,.14,'square',.07);gVib(80)}
else if(n)gSnd(880,.08,'triangle',.08);
render();
if(grid.every((v,i)=>v===answer[i])){const sec=Math.floor((Date.now()-t0)/1000);
gOver(Math.max(300,3000-sec*4-errors*150),'🎉 数独完成！错误 '+errors+' 次')}});
render()};

GAME_INIT.guess=function(box){let target=1+Math.floor(Math.random()*100),tries=0,lo=1,hi=100,done=false;
box.innerHTML='<div style="font-size:64px;margin:18px">🎯</div>'
+'<p style="font-size:17px">我心里想了一个 <b>1~100</b> 的数字<br><span class="hint" id="gGuessHint">猜猜看，次数越少分越高</span></p>'
+'<div style="display:flex;gap:10px;max-width:320px;margin:18px auto">'
+'<input id="gGuessInp" type="number" inputmode="numeric" placeholder="输入数字" style="flex:1;padding:14px;border-radius:14px;border:2px solid var(--border);font-size:20px;text-align:center;background:var(--surface);color:var(--text)">'
+'<button class="g-btn main" id="gGuessBtn" style="padding:14px 24px;font-size:17px">猜！</button></div>'
+'<div id="gGuessLog" style="max-width:320px;margin:0 auto;text-align:left"></div>';
const inp=document.getElementById('gGuessInp'),hint=document.getElementById('gGuessHint'),log=document.getElementById('gGuessLog');
function guess(){if(done)return;const v=parseInt(inp.value);
if(!v||v<1||v>100){hint.textContent='请输入 1~100 的数字';return}
tries++;inp.value='';inp.focus();
let msg,color;
if(v===target){done=true;const score=Math.max(100,1100-tries*100);gHud(score);
log.innerHTML='<div class="g-rank-row" style="margin:0 0 8px">🎉 <b>'+v+'</b> 猜中了！共 '+tries+' 次</div>'+log.innerHTML;
gOver(score,'🎉 '+tries+' 次猜中！');return}
else if(v<target){lo=Math.max(lo,v+1);msg='太小了 ↑';color='#1485ee';gSnd(440,.1,'triangle',.08)}
else{hi=Math.min(hi,v-1);msg='太大了 ↓';color='#fa5151';gSnd(330,.1,'triangle',.08)}
hint.innerHTML='范围缩小到 <b>'+lo+' ~ '+hi+'</b>，已猜 '+tries+' 次';
log.innerHTML='<div class="g-rank-row" style="margin:0 0 8px"><b style="font-size:19px">'+v+'</b>'
+'<span style="color:'+color+';font-weight:700">'+msg+'</span></div>'+log.innerHTML;
gHud(Math.max(0,1000-tries*100))}
document.getElementById('gGuessBtn').onclick=guess;
inp.addEventListener('keydown',e=>{if(e.key==='Enter')guess()});
setTimeout(()=>inp.focus(),300)};

GAME_INIT.reaction=function(box){let state='wait',t0=0,best=0,rounds=0,total=0;
const pad=document.createElement('div');
pad.style.cssText='max-width:360px;height:380px;margin:6px auto;border-radius:24px;display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;user-select:none;-webkit-user-select:none;transition:background .15s;color:#fff;text-align:center;padding:20px';
box.appendChild(pad);
function show(bg,icon,text,sub){pad.style.background=bg;
pad.innerHTML='<div style="font-size:64px">'+icon+'</div><div style="font-size:26px;font-weight:800;margin:10px">'+text+'</div>'
+'<div style="opacity:.85">'+(sub||'')+'</div>'}
function arm(){state='wait';show('linear-gradient(135deg,#fa5151,#d92b2b)','✋','等绿色…','看到绿色立刻点！共测 5 次');
gAfter(()=>{if(state!=='wait')return;state='go';t0=performance.now();
show('linear-gradient(135deg,#07c160,#0a8a4d)','⚡','点！','');gSnd(990,.08,'triangle',.1)},1200+Math.random()*2800)}
pad.onpointerdown=()=>{if(state==='wait'){gStop();state='early';gSnd(220,.2,'square',.08);gVib(100);
show('linear-gradient(135deg,#fa9d3b,#d97a1f)','😅','太早啦！','点一下重新开始');state='restart';return}
if(state==='restart'){arm();return}
if(state==='go'){const ms=Math.round(performance.now()-t0);rounds++;total+=ms;
best=best?Math.min(best,ms):ms;gSnd(880,.12,'triangle');gVib(30);
const score=Math.max(0,600-ms);gHud(score);
if(rounds>=5){state='done';const avg=Math.round(total/5);
show('linear-gradient(135deg,#576b95,#33415e)','🏁','平均 '+avg+' ms','最快 '+best+' ms');
gOver(Math.max(50,3000-avg*4),'平均反应 '+avg+' 毫秒')}
else{state='between';show('linear-gradient(135deg,#1485ee,#0b5fa5)','⏱',ms+' ms',
ms<200?'闪电手速！':ms<280?'很快！':ms<380?'不错':'继续加油');
gAfter(arm,1100)}}};
show('linear-gradient(135deg,#576b95,#33415e)','⚡','反应测试','点一下开始，变绿立刻点');
state='restart'};

GAME_INIT.puzzle=function(box){const N=3;let tiles=[],moves=0,t0=Date.now(),done=false;
do{tiles=[1,2,3,4,5,6,7,8,0].sort(()=>Math.random()-.5)}
while(tiles.every((v,i)=>v===(i+1)%9));
const wrap=document.createElement('div');wrap.className='g-cells';wrap.style.gridTemplateColumns='repeat(3,1fr)';
wrap.style.maxWidth='320px';box.appendChild(wrap);
const tip=document.createElement('p');tip.className='hint';tip.textContent='点空格旁边的数字滑动，排成 1~8';box.appendChild(tip);
const cols=['#fa5151','#fa9d3b','#ffc300','#07c160','#10aeff','#1485ee','#9b7ede','#fa5151'];
function render(){wrap.innerHTML=tiles.map((v,i)=>'<div class="g-cell" data-i="'+i+'" style="font-size:38px;font-weight:800;color:#fff;background:'
+(v?cols[v-1]:'transparent')+';border:2px solid '+(v?'transparent':'var(--border)')+'">'+(v||'')+'</div>').join('');
wrap.querySelectorAll('.g-cell').forEach(el=>el.onclick=()=>tap(parseInt(el.dataset.i)));
gHud(Math.max(0,1000-moves*12))}
function tap(i){if(done)return;const empty=tiles.indexOf(0);
const r1=Math.floor(i/N),c1=i%N,r2=Math.floor(empty/N),c2=empty%N;
if(Math.abs(r1-r2)+Math.abs(c1-c2)!==1)return;
[tiles[i],tiles[empty]]=[tiles[empty],tiles[i]];moves++;gSnd(700,.06,'triangle',.08);gVib(15);render();
if(tiles.every((v,idx)=>v===(idx+1)%9)){done=true;const sec=Math.floor((Date.now()-t0)/1000);
gOver(Math.max(200,2000-moves*25-sec*5),'🎉 拼好了！'+moves+' 步')}}
render()};

GAME_INIT.fruit=function(box){const[c,x]=gCanvas(360,460);box.appendChild(c);
let bx=180,items=[],score=0,lives=3,frame=0,dead=false,last=0;
const FRUITS=['🍎','🍌','🍇','🍓','🍑','🥝','🍍'];
function move(e){const p=gPos(e,c);bx=Math.max(34,Math.min(326,p.x))}
c.addEventListener('touchmove',e=>{e.preventDefault();move(e)},{passive:false});
c.addEventListener('mousemove',move);
function draw(t){if(dead)return;const dt=Math.min(2,(t-(last||t))/16.7);last=t;frame+=dt;
const spawn=Math.max(20,52-score/25);
if(frame%Math.floor(spawn)<dt){const bomb=Math.random()<Math.min(.28,.12+score/4000);
items.push({x:26+Math.random()*308,y:-24,vy:2.4+Math.random()*1.8+score/700,
ico:bomb?'💣':FRUITS[Math.floor(Math.random()*FRUITS.length)],bomb:bomb,rot:Math.random()*6})}
items.forEach(it=>{it.y+=it.vy*dt;it.rot+=.03*dt});
items=items.filter(it=>{if(it.y>405&&it.y<445&&Math.abs(it.x-bx)<46){
if(it.bomb){lives--;gSnd(180,.25,'square',.1);gVib(160);
if(lives<=0){dead=true;gOver(score,'💣 炸弹接太多了');return false}}
else{score+=10;gHud(score);gSnd(880+Math.random()*220,.08,'triangle',.09);gVib(20)}
return false}
if(it.y>485){if(!it.bomb){lives--;gSnd(280,.15,'sine',.08);gVib(80);
if(lives<=0){dead=true;gOver(score,'水果掉光啦');return false}}return false}
return true});
const grd=x.createLinearGradient(0,0,0,460);grd.addColorStop(0,'#b8ecff');grd.addColorStop(1,'#eaffea');
x.fillStyle=grd;x.fillRect(0,0,360,460);
x.fillStyle='#8fd694';x.fillRect(0,438,360,22);
x.textAlign='center';items.forEach(it=>{x.save();x.translate(it.x,it.y);x.rotate(Math.sin(it.rot)*.35);
x.font='38px serif';x.fillText(it.ico,0,13);x.restore()});
x.font='56px serif';x.fillText('🧺',bx,448);
x.font='20px sans-serif';x.textAlign='left';x.fillText('❤️'.repeat(Math.max(0,lives)),12,30);
x.fillStyle='#333';x.font='14px sans-serif';x.textAlign='center';x.fillText('左右拖动篮子接水果',180,30);
if(!dead)gRaf=requestAnimationFrame(draw)}
gRaf=requestAnimationFrame(draw)};

GAME_INIT.brick=function(box){const[c,x]=gCanvas(360,480);box.appendChild(c);
let px=180,ball={x:180,y:400,vx:3,vy:-4.2},bricks=[],score=0,lives=3,dead=false,last=0,level=1;
const COL=['#fa5151','#fa9d3b','#ffc300','#07c160','#10aeff','#9b7ede'];
function makeBricks(){bricks=[];for(let r=0;r<6;r++)for(let col=0;col<8;col++)
bricks.push({x:8+col*43.5,y:52+r*24,w:39,h:19,col:COL[r],alive:true})}
makeBricks();
function move(e){const p=gPos(e,c);px=Math.max(42,Math.min(318,p.x))}
c.addEventListener('touchmove',e=>{e.preventDefault();move(e)},{passive:false});
c.addEventListener('mousemove',move);
function draw(t){if(dead)return;const dt=Math.min(2,(t-(last||t))/16.7);last=t;
ball.x+=ball.vx*dt;ball.y+=ball.vy*dt;
if(ball.x<10||ball.x>350){ball.vx*=-1;ball.x=Math.max(10,Math.min(350,ball.x));gSnd(500,.04,'sine',.05)}
if(ball.y<10){ball.vy=Math.abs(ball.vy);gSnd(500,.04,'sine',.05)}
if(ball.y>438&&ball.y<462&&Math.abs(ball.x-px)<48&&ball.vy>0){
const rel=(ball.x-px)/48;ball.vx=rel*5.2;ball.vy=-Math.sqrt(Math.max(9,26-ball.vx*ball.vx));
gSnd(660,.06,'triangle',.08);gVib(15)}
if(ball.y>492){lives--;gVib(140);
if(lives<=0){dead=true;gOver(score,'球掉下去了');return}
ball={x:px,y:400,vx:3,vy:-4.2};gSnd(240,.2,'square',.08)}
bricks.forEach(b=>{if(!b.alive)return;
if(ball.x>b.x-8&&ball.x<b.x+b.w+8&&ball.y>b.y-8&&ball.y<b.y+b.h+8){
b.alive=false;score+=10;gHud(score);gSnd(760+Math.random()*300,.07,'triangle',.09);gVib(18);
const overlapTop=Math.abs(ball.y-(b.y-8)),overlapBot=Math.abs(ball.y-(b.y+b.h+8));
if(Math.min(overlapTop,overlapBot)<10)ball.vy*=-1;else ball.vx*=-1}});
if(bricks.every(b=>!b.alive)){level++;makeBricks();
ball.vx*=1.12;ball.vy*=1.12;gSnd(1046,.2,'triangle');score+=100;gHud(score)}
x.fillStyle='#141824';x.fillRect(0,0,360,480);
bricks.forEach(b=>{if(!b.alive)return;x.fillStyle=b.col;
x.beginPath();x.roundRect(b.x,b.y,b.w,b.h,5);x.fill();
x.fillStyle='rgba(255,255,255,.35)';x.beginPath();x.roundRect(b.x+3,b.y+2,b.w-6,6,3);x.fill()});
x.fillStyle='#07c160';x.beginPath();x.roundRect(px-46,446,92,13,7);x.fill();
x.fillStyle='rgba(255,255,255,.5)';x.beginPath();x.roundRect(px-46,446,92,5,3);x.fill();
const grd=x.createRadialGradient(ball.x-3,ball.y-3,1,ball.x,ball.y,10);
grd.addColorStop(0,'#fff');grd.addColorStop(1,'#ffc300');
x.fillStyle=grd;x.beginPath();x.arc(ball.x,ball.y,9,0,7);x.fill();
x.font='18px sans-serif';x.textAlign='left';x.fillText('❤️'.repeat(Math.max(0,lives)),10,28);
x.fillStyle='rgba(255,255,255,.85)';x.font='14px sans-serif';x.textAlign='right';
x.fillText('第 '+level+' 关',350,28);
if(!dead)gRaf=requestAnimationFrame(draw)}
gRaf=requestAnimationFrame(draw)};

GAME_INIT.flappy=function(box){const[c,x]=gCanvas(360,480);box.appendChild(c);
let by=220,vy=0,pipes=[],score=0,frame=0,dead=false,started=false,last=0;
function flap(e){if(e)e.preventDefault();if(dead)return;started=true;vy=-7.6;gSnd(760,.07,'triangle',.08);gVib(12)}
c.addEventListener('touchstart',flap,{passive:false});c.addEventListener('mousedown',flap);
function draw(t){if(dead)return;const dt=Math.min(2,(t-(last||t))/16.7);last=t;frame+=dt;
const speed=2.6+score*.09,gap=Math.max(118,152-score*2.2);
if(started){vy+=.42*dt;by+=vy*dt;
if(frame%Math.floor(330/speed/1.9)<dt||!pipes.length&&frame>10)
pipes.push({x:380,gapY:110+Math.random()*240,passed:false});
pipes.forEach(p=>p.x-=speed*dt);
pipes=pipes.filter(p=>p.x>-70);
for(const p of pipes){if(!p.passed&&p.x+58<86){p.passed=true;score++;gHud(score*10);gSnd(990,.12,'triangle');gVib(25)}
if(86+17>p.x&&86-17<p.x+58&&(by-15<p.gapY-gap/2||by+15>p.gapY+gap/2)){
dead=true;gVib(200);gOver(score*10,'撞到管道啦');return}}
if(by>452||by<16){dead=true;gVib(200);gOver(score*10,by>452?'掉到地上啦':'飞太高啦');return}}
else by=220+Math.sin(frame*.06)*10;
const grd=x.createLinearGradient(0,0,0,480);grd.addColorStop(0,'#7ed6ff');grd.addColorStop(1,'#dff7ff');
x.fillStyle=grd;x.fillRect(0,0,360,480);
x.fillStyle='rgba(255,255,255,.9)';
[[70,70],[260,50],[180,110]].forEach(([cx,cy])=>{const ox=((cx-frame*.4)%430+430)%430-35;
x.beginPath();x.ellipse(ox,cy,40,14,0,0,7);x.fill()});
pipes.forEach(p=>{x.fillStyle='#07c160';
x.beginPath();x.roundRect(p.x,-6,58,p.gapY-gap/2+6,8);x.fill();
x.beginPath();x.roundRect(p.x,p.gapY+gap/2,58,486-(p.gapY+gap/2),8);x.fill();
x.fillStyle='#0a8a4d';
x.beginPath();x.roundRect(p.x-4,p.gapY-gap/2-26,66,26,7);x.fill();
x.beginPath();x.roundRect(p.x-4,p.gapY+gap/2,66,26,7);x.fill()});
x.fillStyle='#8fd694';x.fillRect(0,456,360,24);
x.save();x.translate(86,by);x.rotate(Math.max(-.4,Math.min(.9,vy*.07)));
x.font='40px serif';x.textAlign='center';x.fillText('🐤',0,14);x.restore();
if(!started){x.fillStyle='#333';x.font='bold 19px sans-serif';x.textAlign='center';
x.fillText('点屏幕让小鸟飞起来',180,150)}
if(!dead)gRaf=requestAnimationFrame(draw)}
gRaf=requestAnimationFrame(draw)};

GAME_INIT.racer=function(box){const[c,x]=gCanvas(360,480);box.appendChild(c);
const LANES=[80,180,280];let lane=1,carX=180,cars=[],score=0,frame=0,dead=false,last=0;
function setLane(d){lane=Math.max(0,Math.min(2,lane+d));gSnd(600,.05,'sine',.05)}
gSwipe(c,d=>{if(d==='left')setLane(-1);if(d==='right')setLane(1)});
c.addEventListener('touchstart',e=>{const p=gPos(e,c);setLane(p.x<180?-1:1)},{passive:true});
c.addEventListener('mousedown',e=>{const p=gPos(e,c);setLane(p.x<180?-1:1)});
const RIVALS=['🚙','🚕','🚌','🚚','🚓'];
function draw(t){if(dead)return;const dt=Math.min(2,(t-(last||t))/16.7);last=t;frame+=dt;
score+=dt*.6;gHud(Math.floor(score));
carX+=(LANES[lane]-carX)*.22;
const speed=4.2+score/260;
if(frame%Math.max(26,58-score/22)<dt){const l=Math.floor(Math.random()*3);
if(!cars.some(o=>o.lane===l&&o.y<60))cars.push({lane:l,y:-60,ico:RIVALS[Math.floor(Math.random()*RIVALS.length)]})}
cars.forEach(o=>o.y+=speed*dt);
cars=cars.filter(o=>o.y<545);
for(const o of cars){if(o.lane===lane&&o.y>348&&o.y<448){dead=true;gVib(220);
gOver(Math.floor(score),'💥 撞车啦');return}}
x.fillStyle='#2e7d32';x.fillRect(0,0,360,480);
x.fillStyle='#3a3f4a';x.fillRect(28,0,304,480);
x.fillStyle='#fff';x.fillRect(28,0,5,480);x.fillRect(327,0,5,480);
x.fillStyle='#ffc300';
[130,230].forEach(lx=>{for(let y=-40;y<480;y+=56){const yy=(y+frame*speed*1.4)%520-20;
x.beginPath();x.roundRect(lx-3,yy,6,34,3);x.fill()}});
x.textAlign='center';x.font='54px serif';
cars.forEach(o=>x.fillText(o.ico,LANES[o.lane],o.y));
x.save();x.translate(carX,418);x.rotate((LANES[lane]-carX)*-.0016);
x.font='60px serif';x.fillText('🏎️',0,20);x.restore();
x.fillStyle='rgba(255,255,255,.9)';x.font='14px sans-serif';
x.fillText('点左右 / 滑动换道',180,26);
if(!dead)gRaf=requestAnimationFrame(draw)}
gRaf=requestAnimationFrame(draw)};

GAME_INIT.link=function(box){const N=6,ICONS=['🍎','🍌','🍇','🍓','🥝','🍍','🍑','🍒','🍋'];
let tiles=[],sel=-1,score=0,time=90,over=false;
ICONS.forEach(ic=>{tiles.push(ic,ic,ic,ic)});
tiles.sort(()=>Math.random()-.5);
const info=document.createElement('p');info.style.cssText='font-size:17px;font-weight:700;margin:4px';box.appendChild(info);
const wrap=document.createElement('div');wrap.className='g-cells';wrap.style.gridTemplateColumns='repeat(6,1fr)';
box.appendChild(wrap);
function render(){info.textContent='⏱ '+time+' 秒 · 剩余 '+tiles.filter(Boolean).length+' 个';
wrap.innerHTML=tiles.map((v,i)=>'<div class="g-cell" data-i="'+i+'" style="font-size:29px;background:'
+(i===sel?'#ffe3b3':v?'var(--surface)':'transparent')+';border:2px solid '+(i===sel?'#fa9d3b':v?'var(--border)':'transparent')
+'">'+(v||'')+'</div>').join('');
wrap.querySelectorAll('.g-cell').forEach(el=>el.onclick=()=>tap(parseInt(el.dataset.i)));gHud(score)}
// 两折以内连通判定（BFS，拐弯<=2）
function canLink2(a,b){const W=N+2;
const pass=(r,c)=>{if(r<0||r>=N||c<0||c>=N)return true;const i=r*N+c;return i===a||i===b||!tiles[i]};
const dirs=[[1,0],[-1,0],[0,1],[0,-1]];
const sr=Math.floor(a/N),sc=a%N,tr=Math.floor(b/N),tc=b%N;
const seen=new Map();const queue=[{r:sr,c:sc,dir:-1,turns:0}];
while(queue.length){const cur=queue.shift();
for(let di=0;di<4;di++){const nt=cur.turns+(cur.dir===-1||cur.dir===di?0:1);
if(nt>2)continue;let r=cur.r,c=cur.c;
while(true){r+=dirs[di][0];c+=dirs[di][1];
if(r<-1||r>N||c<-1||c>N)break;
if(r===tr&&c===tc)return true;
if(!pass(r,c))break;
const key=(r+1)*W+(c+1)+'_'+di;
if(seen.has(key)&&seen.get(key)<=nt)continue;seen.set(key,nt);
queue.push({r:r,c:c,dir:di,turns:nt})}}}
return false}
function hasMove(){for(let i=0;i<tiles.length;i++)if(tiles[i])
for(let j=i+1;j<tiles.length;j++)if(tiles[j]===tiles[i]&&canLink2(i,j))return true;return false}
function shuffleLeft(){const left=tiles.filter(Boolean).sort(()=>Math.random()-.5);
let k=0;tiles=tiles.map(v=>v?left[k++]:v)}
function tap(i){if(over||!tiles[i])return;
if(sel<0){sel=i;gSnd(700,.05,'sine',.06);render();return}
if(sel===i){sel=-1;render();return}
if(tiles[sel]===tiles[i]&&canLink2(sel,i)){tiles[sel]='';tiles[i]='';sel=-1;
score+=30;time=Math.min(120,time+2);gSnd(990,.12,'triangle');gVib(30);render();
if(!tiles.some(Boolean)){over=true;gOver(score+time*5,'🎉 全部消除！');
return}
if(!hasMove()){shuffleLeft();info.textContent='没路了，自动洗牌 🔀';gAfter(render,700)}}
else{sel=i;gSnd(300,.1,'square',.06);gVib(50);render()}}
render();
gEvery(()=>{if(over)return;time--;if(time<=0){over=true;render();gOver(score,'时间到！')}
else render()},1000)};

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
+wxRow(ICO.emoji,'#fa9d3b','关于飞聊',"openAbout()",'版本 1.0.8')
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
let myPrivacy={friendVerify:true,momentsScope:'all',showOnline:true,locShare:true,hideMomentsFrom:[],hideMomentsOf:[],strangerMoments10:false,momentsNotify:true,allowFindById:true,allowFindByPhone:true,allowFindByEmail:true,recommendContacts:true};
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
const cnt=a=>(a&&a.length)?a.length+'人':'';
box.innerHTML='<p class="hint" style="padding:12px 16px 4px">朋友权限</p><div class="wx-group">'
+'<div class="wx-row"><span class="wx-label">加我为朋友时需要验证</span>'+privacyToggle('friendVerify',myPrivacy.friendVerify)+'</div>'
+'<div class="wx-row" onclick="openMomentsHide(&quot;hideMomentsFrom&quot;,&quot;不让他看我的朋友圈&quot;)"><span class="wx-label">不让他看我的朋友圈</span><span class="wx-val">'+cnt(myPrivacy.hideMomentsFrom)+'</span><span class="wx-arrow">›</span></div>'
+'<div class="wx-row" onclick="openMomentsHide(&quot;hideMomentsOf&quot;,&quot;不看他的朋友圈&quot;)"><span class="wx-label">不看他的朋友圈</span><span class="wx-val">'+cnt(myPrivacy.hideMomentsOf)+'</span><span class="wx-arrow">›</span></div>'
+'</div><p class="hint" style="padding:12px 16px 4px">朋友圈</p><div class="wx-group">'
+'<div class="wx-row" onclick="openMomentsScope()"><span class="wx-label">朋友圈可见范围</span><span class="wx-val">'+scopeTxt+'</span><span class="wx-arrow">›</span></div>'
+'<div class="wx-row"><span class="wx-label">允许陌生人查看十条朋友圈</span>'+privacyToggle('strangerMoments10',myPrivacy.strangerMoments10)+'</div>'
+'<div class="wx-row"><span class="wx-label">朋友圈更新提醒</span>'+privacyToggle('momentsNotify',myPrivacy.momentsNotify)+'</div>'
+'</div><p class="hint" style="padding:12px 16px 4px">添加我的方式</p><div class="wx-group">'
+'<div class="wx-row"><span class="wx-label">通过飞聊号找到我</span>'+privacyToggle('allowFindById',myPrivacy.allowFindById)+'</div>'
+'<div class="wx-row"><span class="wx-label">通过手机号找到我</span>'+privacyToggle('allowFindByPhone',myPrivacy.allowFindByPhone)+'</div>'
+'<div class="wx-row"><span class="wx-label">通过邮箱找到我</span>'+privacyToggle('allowFindByEmail',myPrivacy.allowFindByEmail)+'</div>'
+'<div class="wx-row"><span class="wx-label">向我推荐通讯录好友</span>'+privacyToggle('recommendContacts',myPrivacy.recommendContacts)+'</div>'
+'</div><p class="hint" style="padding:12px 16px 4px">个人信息与权限</p><div class="wx-group">'
+'<div class="wx-row"><span class="wx-label">位置共享</span>'+privacyToggle('locShare',myPrivacy.locShare&&localStorage.getItem('locShare')!=='0')+'</div>'
+'<div class="wx-row"><span class="wx-label">显示在线状态</span>'+privacyToggle('showOnline',myPrivacy.showOnline)+'</div>'
+'<div class="wx-row"><span class="wx-label">个性化推荐</span><button class="wx-toggle '+(reco?'on':'')+'" onclick="toggleReco(this)"></button></div>'
+'<div class="wx-row" onclick="placeholderPage(&quot;授权管理&quot;,&quot;🛡️&quot;,&quot;暂无第三方授权&quot;)"><span class="wx-label">授权管理</span><span class="wx-arrow">›</span></div>'
+'<div class="wx-row" onclick="window.open(&quot;/privacy&quot;,&quot;_blank&quot;)"><span class="wx-label">个人信息收集清单</span><span class="wx-arrow">›</span></div>'
+'<div class="wx-row" onclick="placeholderPage(&quot;第三方信息共享清单&quot;,&quot;📋&quot;,&quot;未向第三方共享个人信息&quot;)"><span class="wx-label">第三方信息共享清单</span><span class="wx-arrow">›</span></div>'
+'</div><p class="hint" style="padding:4px 16px">关掉在线状态后，通讯录里你显示为离线。位置共享关掉后管理员看不到你的位置。</p>'})}
function openMomentsHide(key,title){openSubPage(title,box=>{
const list=contacts.filter(c=>c.nick!==nick&&c.isFriend!==false);
const sel=new Set(myPrivacy[key]||[]);
box.innerHTML='<p class="hint" style="padding:12px 16px 4px">选择好友</p><div class="wx-group">'
+(list.length?list.map(c=>'<div class="wx-row" onclick="toggleMomentsHide(&quot;'+key+'&quot;,&quot;'+esc(c.username)+'&quot;,this)"><span class="wx-label">'+esc(c.remark||c.nick)+'</span><span class="mh-check" style="color:#07c160;font-weight:700">'+(sel.has(c.username)?'✓':'')+'</span></div>').join('')
:'<div class="empty">还没有好友</div>')+'</div>'})}
async function toggleMomentsHide(key,uname,el){const sel=new Set(myPrivacy[key]||[]);
if(sel.has(uname))sel.delete(uname);else sel.add(uname);
el.querySelector('.mh-check').textContent=sel.has(uname)?'✓':'';
await savePrivacy({[key]:[...sel]})}
function toggleReco(el){const on=!el.classList.contains('on');
el.classList.toggle('on',on);localStorage.setItem('recoOn',on?'1':'0')}
function openMomentsScope(){const cur=myPrivacy.momentsScope;
const opt=(v,t)=>'<div class="wx-row" onclick="setMomentsScope(\\''+v+'\\')"><span class="wx-label">'+t+'</span>'
+(cur===v?'<span style="color:#07c160;font-weight:700">✓</span>':'')+'</div>';
openSubPage('朋友圈可见范围',box=>{box.innerHTML='<div class="wx-group" style="margin-top:8px">'
+opt('all','全部')+opt('3d','最近三天')+opt('self','仅自己')+'</div>'})}
async function setMomentsScope(v){await savePrivacy({momentsScope:v});navBack();openPrivacy()}
function openAbout(){openSubPage('关于飞聊',box=>{
box.innerHTML='<div class="sub-empty"><div class="big">✈️</div><b style="font-size:20px;color:var(--text)">飞聊</b><br>版本 1.0.8<br><br>'
+'<a href="/privacy" target="_blank" style="color:#576b95;text-decoration:none">隐私政策</a> · '
+'<a href="/terms" target="_blank" style="color:#576b95;text-decoration:none">服务条款</a><br><br>'
+'<button style="padding:12px 26px" onclick="checkUpdate()">检查更新</button></div>'})}
// 检查更新
function cmpVer(a,b){const pa=String(a).split('.').map(Number),pb=String(b).split('.').map(Number);
for(let i=0;i<3;i++){if((pa[i]||0)!==(pb[i]||0))return (pa[i]||0)-(pb[i]||0)}return 0}
async function checkUpdate(){try{const r=await fetch('/api/app-version');const d=await r.json();
const m=navigator.userAgent.match(/FeiliaoApp\\/([0-9.]+)/);
if(!m){if(await wxConfirm('你现在用的是网页版。\\n最新APP版本 '+d.versionName+'\\n'+(d.notes||'')+'\\n\\n下载飞聊APP？'))location.href=d.apkUrl;return}
if(cmpVer(d.versionName,m[1])>0){if(await wxConfirm('发现新版本 '+d.versionName+'（当前 '+m[1]+'）\\n'+(d.notes||'')+'\\n\\n立即更新？下载好会自动打开安装。'))if(window.FeiliaoNative&&FeiliaoNative.downloadUpdate)FeiliaoNative.downloadUpdate(d.apkUrl);else location.href=d.apkUrl}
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
  '<h2>三、钱包与红包说明</h2>' +
  '<p>本站的「钱包、收付款、转账、红包」均为虚拟余额娱乐功能，金额为虚拟数字，不涉及任何真实资金的充值、发送、领取或提现，不能绑卡、不能提现到银行卡，不构成任何支付或金融服务。</p>' +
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
      avatar: profile.avatar || '', created: Date.now(), banned: false, friends: [], friendRemarks: {}, friendPerms: {} };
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

const APP_VERSION = { versionCode: 12, versionName: '1.1.1', apkUrl: 'https://lh8.cc.cd/feiliao.apk',
  notes: '纸飞机机器人可查飞聊：在线/注册/消息/排行榜全都有' };
const APK_B64 = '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AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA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';
const ICON192 = 'iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAYAAABS3GwHAAAE/0lEQVR4nO3dS27bSBSGUdoIkF5VeyvJyuKtpFfVHiWDwIH8kMR31a3/nLlEQXU/FkVY1sPU2Nef3361fg208/L0/NDy+Kcf3MBzy9lBnHIwQ88aZ8Rw6AEMPns4MoRDntjgc4QjQtj1CQ0+Z9gzhF2eyODTwh4hPG59AsNPK3vM3qYADD+tbZ3BVVuIwadHay6JFu8Ahp9erZnNRQEYfnq3dEZnB2D4qWLJrM4KwPBTzdyZ3XwbFCq7G4CzP1XNmd2bARh+qrs3w1cDMPyM4tYs+wxAtE8DcPZnNNdm2g5AtA8BOPszqs9m2w5AtDcBOPszuvczbgcg2t8AnP1JcTnrdgCiCYBoj9Pk8oc8rzNvByCaAIgmAKI9uP4nmR2AaAIgmgCIJgCiCYBoAiCaAIgmAKIJgGgCIJoAiCYAogmAaF9av4Aj/P/vj9YvYUj//Pe99UvY3TB/Dm3ozzVKDOUDMPhtVQ+h9GcAw99e9TUouQNUf9NHVXE3KLcDGP5+VVybUgFUfIPTVFujMgFUe2OTVVqrMgHAEUoEUOmMwh9V1qz7AKq8kXxUYe26DwCO1HUAFc4g3Nb7GnYdABxNAETrNoDet07m63ktuw0AziAAogmAaAIgmgCIJgCiCYBoAiCaAIgmAKIJgGgCIJoAiCYAogmAaAIgmgCIJgCiCYBoQ/5E0hbX/sX3nt9rHeUYI+j29wHOXqi5/9t+y+sa5Rhr9PrbAS6BpmWLs3YhRznGaOIDWDMISx8zyjFGFB3AlgGY+9hRjjGq6AAgNoA9znz3nmOUY4wsNgCYJgEQTgBEEwDRBEC02AD2+FOAe88xyjFGFhsATFN4AFvOfHMfO8oxRhUdwDStG4CljxnlGCOKD2Calg3C2qEZ5Rij8X2Ad0b5skpvX4jp9c8tBMApeg3AJRDRBEA0ARBNAEQTANEEQDQBEE0ARBMA0QRANAEQTQBEEwDRBEA0ARBNAEQTANEEQDQBEE0AROs2gF6/RM1yPa9ltwHAGQRAtK4D6HnrZJ7e17DrAOBo3QfQ+xmE6yqsXfcBTFONN5K3qqxZiQDgKGUCqHJGodZalQlgmmq9samqrVGpAKap3hucpOLadPv7AHP4DYE+VBz8V+V2gEuV3/hRVF+D0jvAJbvBuaoP/qthArgkhmOMMvSXhgxgrZbhjDhcFZT+DDAKw9+OABoz/G0JoCHD354AGjH8fRBAA4a/H19av4AkBr8/doCTGP4+CeAEhr9fAjiY4e+bAA5k+PsngIMY/hrcBdqZwa/FDrAjw1+PAHZi+GsSwA4Mf10C2Mjw1yaADQx/fe4CrWDwx2EHWMjwj0UACxj+8QhgJsM/JgHMYPjHJYA7DP/Y3AW6wuBneHx5en5o/SJ6Y/gzvDw9P7gEesfwZxHABcOfRwBEe5ymP9dCrV8InOl15u0ARBMA0f4G4DKIFJezbgcg2psA7AKM7v2M2wGI9iEAuwCj+my27QBE+zQAuwCjuTbTdgCiXQ3ALsAobs3yzR1ABFR3b4bvXgKJgKrmzK7PAESbFYBdgGrmzuzsHUAEVLFkVhddAomA3i2d0cWfAURAr9bM5qZh/vrz268tj4c9bDkpb7oLZDegta0zuPk2qAhoZY/Z23V4XRJxhj1PuoecvYXAEY642jj08kUI7OHIy+xTrt+FwBpnfL48/QOsGLjl7Jsqze/gCCJb67uIvwF2VJxqlOlBUwAAAABJRU5ErkJggg==';
const ICON512 = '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';
const SW_JS = "const C='feiliao-v1';"
  + "self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(['/','/manifest.json','/icon-192.png','/icon-512.png'])).then(()=>self.skipWaiting()))});"
  + "self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});"
  + "self.addEventListener('fetch',e=>{const u=new URL(e.request.url);"
  + "if(e.request.method!=='GET'||u.pathname.startsWith('/api/')||u.pathname.startsWith('/auth/'))return;"
  + "e.respondWith(fetch(e.request).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r}).catch(()=>caches.match(e.request)))});";

// ===== 好友 / 隐私 =====
const PRIVACY_DEFAULTS = { friendVerify: true, momentsScope: 'all', showOnline: true, locShare: true,
  hideMomentsFrom: [], hideMomentsOf: [], strangerMoments10: false, momentsNotify: true,
  allowFindById: true, allowFindByPhone: true, allowFindByEmail: true, recommendContacts: true };
function privacyOf(a) { return Object.assign({}, PRIVACY_DEFAULTS, (a && a.privacy) || {}); }
function ensureFriendFields(a) { if (!Array.isArray(a.friends)) a.friends = [];
  if (!a.friendRemarks || typeof a.friendRemarks !== 'object') a.friendRemarks = {};
  if (!a.friendPerms || typeof a.friendPerms !== 'object') a.friendPerms = {}; return a; }
function friendRelation(me, other) { ensureFriendFields(me);
  if (me.username === other.username) return 'self';
  if (me.friends.includes(other.username)) return 'friend';
  const pend = (db.friendRequests || []).find(r => r.status === 'pending' &&
    ((r.from === me.username && r.to === other.username) || (r.from === other.username && r.to === me.username)));
  if (pend) return pend.from === me.username ? 'pending_out' : 'pending_in';
  return 'none'; }
function friendSource(me, other) {
  const grp = db.rooms.find(r => r.type !== 'dm' && r.type !== 'ft' && r.id !== 'hall' &&
    db.messages.some(m => m.room === r.id && m.nick === other.nick));
  if (grp) return '来自群聊「' + grp.name + '」';
  if (db.messages.some(m => (m.room || 'hall') === 'hall' && m.nick === other.nick)) return '来自大厅';
  return '飞聊用户'; }
function publicFriendCard(me, a) { ensureFriendFields(me);
  return { username: a.username, nick: a.nick, avatar: a.avatar || '',
    remark: me.friendRemarks[a.username] || '', relation: friendRelation(me, a),
    source: friendSource(me, a),
    online: !!(presence[a.nick] && Date.now() - presence[a.nick] < 15000) &&
      privacyOf(a).showOnline !== false }; }
function addFriendship(a, b, remarkA, permA, remarkB, permB) {
  ensureFriendFields(a); ensureFriendFields(b);
  if (!a.friends.includes(b.username)) a.friends.push(b.username);
  if (!b.friends.includes(a.username)) b.friends.push(a.username);
  if (remarkA) a.friendRemarks[b.username] = remarkA;
  if (remarkB) b.friendRemarks[a.username] = remarkB;
  if (permA) a.friendPerms[b.username] = permA;
  if (permB) b.friendPerms[a.username] = permB; }

// ===== 钱包（虚拟余额，非真钱）=====
function ensureWallet(a){if(!Number.isInteger(a.walletCents))a.walletCents=0;
  if(!Array.isArray(a.walletTx))a.walletTx=[];return a}
function walletCentsOf(v){const c=Math.round(Number(v)*100);
  return (isFinite(c)&&c>0&&c<=1000000)?c:0} // 单笔上限 ¥10000 虚拟
function walletAddTx(a,txId,kind,title,cents,peer){
  ensureWallet(a);a.walletCents+=cents;
  const t={id:txId,kind,title,cents,peer:peer||'',balanceCents:a.walletCents,ts:Date.now()};
  a.walletTx.unshift(t);if(a.walletTx.length>200)a.walletTx.length=200;return t}
function walletHasTx(a,txId){ensureWallet(a);return a.walletTx.some(t=>t.id===txId)}
function walletPayload(a){ensureWallet(a);
  return {ok:true,balanceCents:a.walletCents,transactions:a.walletTx.slice(0,100)}}

// ===== 公开统计（供 Telegram 机器人等外部展示；只聚合，不泄露隐私）=====
const GAME_NAMES = { snake:'贪吃蛇', g2048:'2048', tetris:'俄罗斯方块', mines:'扫雷', gomoku:'五子棋', ttt:'井字棋', memory:'记忆翻牌', mole:'打地鼠', plane:'飞机大战', jump:'跳一跳', match3:'消消乐', sudoku:'数独', guess:'猜数字', reaction:'反应测试', puzzle:'拼图', fruit:'接水果', brick:'打砖块', flappy:'Flappy', racer:'赛车躲避', link:'连连看' };
let publicStatsCache = { ts: 0, data: null };
function publicStats() {
  const now = Date.now();
  if (publicStatsCache.data && now - publicStatsCache.ts < 15000) return publicStatsCache.data;
  // 今日按北京时间（UTC+8）计算
  const bj = new Date(now + 8 * 3600000);
  const t0 = Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate()) - 8 * 3600000;
  const accounts = Object.values(db.accounts || {});
  const byNick = {}; accounts.forEach(a => { byNick[a.nick] = a; });
  const online = Object.keys(presence).filter(n => now - presence[n] < 15000 && byNick[n] && !byNick[n].banned &&
    privacyOf(byNick[n]).showOnline !== false).length;
  const scores = db.gameScores || {};
  const gameTop = Object.keys(GAME_NAMES).map(game => ({
    game, name: GAME_NAMES[game],
    top: Object.keys(scores).map(un => { const sc = scores[un] && scores[un][game]; const a = db.accounts[un];
        return (sc && a && sc.best > 0) ? { nick: a.nick || un, score: sc.best } : null; })
      .filter(Boolean).sort((x, y) => y.score - x.score).slice(0, 3)
  })).filter(g => g.top.length);
  const overallTop = Object.keys(scores).map(un => { const a = db.accounts[un]; if (!a) return null;
      let total = 0, games = 0;
      Object.values(scores[un] || {}).forEach(sc => { if (sc && sc.best > 0) { total += sc.best; games++; } });
      return total > 0 ? { nick: a.nick || un, totalScore: total, games } : null; })
    .filter(Boolean).sort((x, y) => y.totalScore - x.totalScore).slice(0, 10);
  const data = { ok: true,
    site: { name: (db.settings && db.settings.siteName) || '飞聊', status: 'ok',
      maintenance: !!(db.settings && db.settings.maintenance),
      url: 'https://lh8.cc.cd', adminUrl: 'https://admin.lh8.cc.cd',
      serverTime: new Date(now).toISOString(), uptimeSec: Math.floor(process.uptime()) },
    appVersion: APP_VERSION,
    counts: { online, users: accounts.length,
      todayRegister: accounts.filter(a => a.created >= t0).length,
      messages: (db.messages || []).length,
      todayMessages: (db.messages || []).filter(m => m.ts >= t0).length,
      rooms: (db.rooms || []).filter(r => r.type !== 'dm' && r.type !== 'ft').length,
      moments: (db.moments || []).length,
      videos: (db.videos || []).filter(v => !v.sample).length,
      videoSeeds: (db.videos || []).filter(v => v.sample).length },
    latestUsers: accounts.slice().sort((a, b) => (b.created || 0) - (a.created || 0)).slice(0, 5)
      .map(a => ({ nick: a.nick })),
    leaderboard: { overallTop, gameTop } };
  publicStatsCache = { ts: now, data };
  return data;
}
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
  if (url === '/api/public-stats' && req.method === 'GET') {
    if (!rateLimit('public-stats|' + ipOf(req), 120, 60 * 1000)) return json(res, 429, { error: '太频繁了，稍等一下' });
    return json(res, 200, publicStats()); }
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
      salt, hash: hashPw(password, salt), nick, avatar: '', created: Date.now(), banned: false, friends: [], friendRemarks: {}, friendPerms: {} };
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
                nick, avatar: info.picture || '', created: Date.now(), banned: false, friends: [], friendRemarks: {}, friendPerms: {} };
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
      return json(res, 200, { ok: true, privacy: privacyOf(acc) });
    if (req.method !== 'POST') return json(res, 405, { error: '方法不对' });
    if (!rateLimit('account|' + acc.username, 30, 10 * 60 * 1000))
      return json(res, 429, { error: '操作太频繁了，稍后再试' });
    return body(req, d => {
      const checkPw = pw => !acc.hash || hashPw(String(pw || ''), acc.salt) === acc.hash;
      if (action === 'privacy') {
        const cur = privacyOf(acc);
        ['friendVerify','showOnline','strangerMoments10','momentsNotify','allowFindById','allowFindByPhone','allowFindByEmail','recommendContacts']
          .forEach(k => { if (typeof d[k] === 'boolean') cur[k] = d[k]; });
        if (['all', '3d', 'self'].includes(d.momentsScope)) cur.momentsScope = d.momentsScope;
        ['hideMomentsFrom','hideMomentsOf'].forEach(k => { if (Array.isArray(d[k]))
          cur[k] = [...new Set(d[k].map(String).filter(u => db.accounts[u] && u !== acc.username))].slice(0, 500); });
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

  if (url.startsWith('/api/friends/')) { const acc = requireAuth(req, res); if (!acc) return;
    ensureFriendFields(acc);
    const action = url.slice('/api/friends/'.length);
    if (action === 'search' && req.method === 'GET') {
      const q = String(u.searchParams.get('q') || '').trim().toLowerCase();
      if (!q) return json(res, 200, { ok: true, users: [] });
      const users = Object.values(db.accounts).filter(a => !a.banned).filter(a => {
        if (a.username === acc.username) return a.username.toLowerCase() === q || a.nick.toLowerCase() === q;
        const pv = privacyOf(a), isFr = acc.friends.includes(a.username);
        if (a.username.toLowerCase().includes(q)) return isFr || pv.allowFindById !== false;
        if (a.phone && a.phone.toLowerCase().includes(q)) return isFr || pv.allowFindByPhone !== false;
        if (a.email && a.email.toLowerCase().includes(q)) return isFr || pv.allowFindByEmail !== false;
        return a.nick.toLowerCase().includes(q); })
        .sort((a, b) => ((b.username.toLowerCase() === q) - (a.username.toLowerCase() === q)))
        .slice(0, 20).map(a => publicFriendCard(acc, a));
      return json(res, 200, { ok: true, users }); }
    if (action === 'recommend' && req.method === 'GET') {
      if (privacyOf(acc).recommendContacts === false) return json(res, 200, { ok: true, users: [] });
      const users = Object.values(db.accounts)
        .filter(a => !a.banned && a.username !== acc.username && !acc.friends.includes(a.username))
        .sort((a, b) => ((presence[b.nick] || 0) - (presence[a.nick] || 0)) ||
          (((db.users[b.nick] || {}).lastSeen || b.created) - ((db.users[a.nick] || {}).lastSeen || a.created)))
        .slice(0, 30).map(a => publicFriendCard(acc, a));
      return json(res, 200, { ok: true, users }); }
    if (action === 'requests' && req.method === 'GET') {
      const enrich = r => { const other = db.accounts[r.from === acc.username ? r.to : r.from];
        return Object.assign({}, r, { direction: r.from === acc.username ? 'out' : 'in',
          user: other ? publicFriendCard(acc, other) : null }); };
      const list = (db.friendRequests || [])
        .filter(r => r.from === acc.username || r.to === acc.username)
        .sort((a, b) => b.ts - a.ts).slice(0, 100).map(enrich);
      return json(res, 200, { ok: true, requests: list,
        pendingCount: list.filter(r => r.direction === 'in' && r.status === 'pending').length }); }
    if (req.method !== 'POST') return json(res, 405, { error: '方法不对' });
    if (!rateLimit('friends|' + acc.username, 60, 10 * 60 * 1000))
      return json(res, 429, { error: '操作太频繁了，稍后再试' });
    return body(req, d => {
      if (action === 'request') {
        const target = db.accounts[String(d.username || '')];
        if (!target || target.banned) return json(res, 404, { error: '用户不存在' });
        if (target.username === acc.username) return json(res, 400, { error: '不能添加自己' });
        ensureFriendFields(target);
        if (acc.friends.includes(target.username)) return json(res, 409, { error: '你们已经是好友了' });
        const rel = friendRelation(acc, target);
        if (rel === 'pending_out') return json(res, 409, { error: '验证申请已发送，等待对方通过' });
        if (rel === 'pending_in') return json(res, 409, { error: '对方已向你发送申请，去「新的朋友」通过吧' });
        const message = String(d.message || '').trim().slice(0, 100) || ('我是' + acc.nick);
        const remark = String(d.remark || '').trim().slice(0, 20);
        const permission = d.permission === 'chat' ? 'chat' : 'all';
        if (privacyOf(target).friendVerify === false) { // 对方关了验证：直接成为好友
          addFriendship(acc, target, remark, permission, '', 'all'); save();
          broadcast('state', { kind: 'friend' }, c => c.username === target.username);
          return json(res, 200, { ok: true, accepted: true }); }
        const r = { id: 'fr' + Date.now().toString(36) + Math.floor(Math.random() * 1e6),
          from: acc.username, to: target.username, message, remark, permission,
          status: 'pending', ts: Date.now() };
        db.friendRequests.push(r);
        if (db.friendRequests.length > 2000) db.friendRequests.splice(0, db.friendRequests.length - 2000);
        save();
        broadcast('state', { kind: 'friendRequest' }, c => c.username === target.username);
        return json(res, 200, { ok: true, request: r }); }
      if (action === 'respond') {
        const r = (db.friendRequests || []).find(x => x.id === String(d.id || ''));
        if (!r || r.to !== acc.username) return json(res, 404, { error: '申请不存在' });
        if (r.status !== 'pending') return json(res, 409, { error: '这个申请已经处理过了' });
        const from = db.accounts[r.from];
        if (!from) return json(res, 404, { error: '对方账号不存在' });
        if (d.action === 'accept') {
          r.status = 'accepted'; r.respondTs = Date.now();
          addFriendship(from, acc, r.remark, r.permission,
            String(d.remark || '').trim().slice(0, 20), d.permission === 'chat' ? 'chat' : 'all');
        } else if (d.action === 'reject') { r.status = 'rejected'; r.respondTs = Date.now(); }
        else return json(res, 400, { error: '操作不对' });
        save();
        broadcast('state', { kind: 'friend' }, c => c.username === r.from);
        return json(res, 200, { ok: true, status: r.status }); }
      return json(res, 404, { error: '接口不存在' });
    }); }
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
    ensureFriendFields(acc);
    const contacts = Object.values(db.accounts).filter(a => !a.banned).map(a => ({ nick: a.nick, username: a.username, avatar: a.avatar || '', lastSeen: (db.users[a.nick] || {}).lastSeen || a.created, isFriend: a.username === acc.username || acc.friends.includes(a.username), remark: acc.friendRemarks[a.username] || '', online: online.includes(a.nick) && !(a.privacy && a.privacy.showOnline === false && a.nick !== nick) }))
      .sort((a, b) => (b.online - a.online) || (b.lastSeen - a.lastSeen));
    const friendRequestCount = (db.friendRequests || []).filter(r => r.to === acc.username && r.status === 'pending').length;
    const pv0 = privacyOf(acc);
    const momentsUnread = pv0.momentsNotify === false ? 0 : db.moments.filter(mo =>
      mo.nick !== nick && (mo.ts || 0) > (acc.momentsSeenAt || 0)).length;
    return json(res, 200, { messages: msgs, rooms: visibleRooms, conversations, contacts, announcement: db.announcement, online, signals: sig, friendRequestCount, momentsUnread, ...stats() });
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
      const cents = walletCentsOf(d.amount);
      if (!cents) return json(res, 400, { error: '红包金额不对' });
      ensureWallet(acc);
      if (acc.walletCents < cents) return json(res, 400, { error: '零钱不足，先去「我-服务」充值（虚拟）再发红包' });
      const txId = 'rp' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      walletAddTx(acc, txId, 'redpacket_out', '发红包（虚拟）', -cents, '');
      msg.amount = cents / 100; msg.senderUsername = acc.username; msg.walletTxId = txId;
      msg.note = String(d.note || '恭喜发财').slice(0, 40); msg.claimedBy = []; msg.claimedUsernames = []; msg.text = msg.note;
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
    if (m.type === 'redpacket' && m.walletTxId && !(m.claimedBy || []).length) {
      const cents = Math.round(Number(m.amount || 0) * 100);
      if (cents > 0 && !walletHasTx(acc, 'rpr' + m.id))
        walletAddTx(acc, 'rpr' + m.id, 'redpacket_refund', '红包撤回退回（虚拟）', cents, ''); }
    m.type = 'recalled'; m.text = ''; m.mediaId = ''; m.quote = null; save(); broadcastMsg(m);
    json(res, 200, { ok: true });
  }); }
  if (url === '/api/redpacket' && req.method === 'POST') { const acc = requireAuth(req, res); if (!acc) return; return body(req, d => {
    const m = db.messages.find(x => x.id === d.id && x.type === 'redpacket');
    const nick = acc.nick;
    if (!m || !nick) return json(res, 404, { error: '红包不存在' });
    if (!m.claimedBy) m.claimedBy = [];
    if (!Array.isArray(m.claimedUsernames)) m.claimedUsernames = [];
    if (m.senderUsername && m.senderUsername === acc.username)
      return json(res, 400, { error: '不能领取自己发的红包' });
    const already = m.claimedUsernames.includes(acc.username) || (!m.senderUsername && m.claimedBy.includes(nick));
    if (!already) {
      m.claimedBy.push(nick); m.claimedUsernames.push(acc.username);
      const cents = Math.round(Number(m.amount || 0) * 100);
      if (cents > 0) walletAddTx(acc, 'rpc' + m.id + '|' + acc.username, 'redpacket_in', '领红包（虚拟）', cents, m.nick);
      save(); broadcastMsg(m);
    }
    json(res, 200, { ok: true, amount: m.amount, claimedBy: m.claimedBy, duplicate: already, balanceCents: ensureWallet(acc).walletCents });
  }); }

  // 游戏：飞聊账号一键登录，分数存账号下，排行榜（全服/好友）
  const GAME_IDS = ['snake','g2048','tetris','mines','gomoku','ttt','memory','mole','plane','jump','match3','sudoku','guess','reaction','puzzle','fruit','brick','flappy','racer','link'];
  if (url === '/api/games/me' && req.method === 'GET') { const acc = requireAuth(req, res); if (!acc) return;
    const mine = (db.gameScores && db.gameScores[acc.username]) || {};
    const scores = {}; Object.keys(mine).forEach(g => { scores[g] = mine[g].best || 0; });
    return json(res, 200, { username: acc.username, nick: acc.nick, avatar: acc.avatar || '', scores }); }
  if (url === '/api/games/score' && req.method === 'POST') { const acc = requireAuth(req, res); if (!acc) return;
    if (!rateLimit('game|' + acc.username, 120, 60 * 1000))
      return json(res, 429, { error: '太频繁了，稍等一下' });
    return body(req, d => {
      const game = String(d.game || '');
      const score = Math.floor(Number(d.score));
      if (!GAME_IDS.includes(game) || !isFinite(score) || score < 0 || score > 100000000)
        return json(res, 400, { error: '分数不对' });
      if (!db.gameScores || typeof db.gameScores !== 'object') db.gameScores = {};
      if (!db.gameScores[acc.username]) db.gameScores[acc.username] = {};
      const cur = db.gameScores[acc.username][game] || { best: 0, plays: 0 };
      cur.best = Math.max(cur.best || 0, score);
      cur.last = score; cur.plays = (cur.plays || 0) + 1; cur.ts = Date.now();
      db.gameScores[acc.username][game] = cur; save();
      const rank = Object.values(db.gameScores)
        .filter(s => s && s[game] && (s[game].best || 0) > cur.best).length + 1;
      return json(res, 200, { ok: true, best: cur.best, rank });
    }); }
  if (url === '/api/games/leaderboard' && req.method === 'GET') { const acc = requireAuth(req, res); if (!acc) return;
    const game = String(u.searchParams.get('game') || 'snake');
    const scope = u.searchParams.get('scope') === 'friend' ? 'friend' : 'all';
    if (!GAME_IDS.includes(game)) return json(res, 400, { error: '游戏不对' });
    const friends = new Set([acc.username].concat(Array.isArray(acc.friends) ? acc.friends : []));
    const list = Object.keys(db.gameScores || {})
      .filter(un => scope === 'all' || friends.has(un))
      .map(un => { const s = db.gameScores[un] && db.gameScores[un][game];
        const a = db.accounts[un]; if (!s || !a || !(s.best > 0)) return null;
        return { username: un, nick: a.nick || un, avatar: a.avatar || '', score: s.best, me: un === acc.username }; })
      .filter(Boolean).sort((x, y) => y.score - x.score).slice(0, 50);
    return json(res, 200, { game, scope, list }); }

  if (url === '/api/wallet' && req.method === 'GET') { const acc = requireAuth(req, res); if (!acc) return;
    return json(res, 200, walletPayload(acc)); }
  if (url === '/api/wallet' && req.method === 'POST') { const acc = requireAuth(req, res); if (!acc) return;
    if (!rateLimit('wallet|' + acc.username, 60, 60 * 1000))
      return json(res, 429, { error: '操作太快了，稍等一下' });
    return body(req, d => {
    ensureWallet(acc);
    const cents = walletCentsOf(d.amount);
    if (!cents) return json(res, 400, { error: '金额不对（单笔最多 ¥10000 虚拟）' });
    const txId = String(d.txId || '').slice(0, 64) || ('srv' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
    if (walletHasTx(acc, txId)) return json(res, 200, Object.assign(walletPayload(acc), { duplicate: true }));
    if (d.action === 'recharge') {
      walletAddTx(acc, txId, 'recharge', '充值（虚拟）', cents, '');
    } else if (d.action === 'withdraw') {
      if (acc.walletCents < cents) return json(res, 400, { error: '零钱不足' });
      walletAddTx(acc, txId, 'withdraw', '提现（虚拟）', -cents, '');
    } else if (d.action === 'transfer') {
      const toName = String(d.to || '').trim();
      const target = db.accounts[toName];
      if (!target) return json(res, 404, { error: '收款人不存在' });
      if (target.username === acc.username) return json(res, 400, { error: '不能给自己转账' });
      if (acc.walletCents < cents) return json(res, 400, { error: '零钱不足，先去钱包充值（虚拟）' });
      ensureWallet(target);
      const note = String(d.note || '').trim().slice(0, 40);
      walletAddTx(acc, txId, 'transfer_out', '转账给' + target.nick + (note ? '（' + note + '）' : ''), -cents, target.nick);
      walletAddTx(target, txId, 'transfer_in', '收到' + acc.nick + '的转账' + (note ? '（' + note + '）' : ''), cents, acc.nick);
      broadcast('state', { kind: 'wallet' });
    } else return json(res, 400, { error: '操作不对' });
    save(); return json(res, 200, walletPayload(acc));
  }); }
  if (url === '/api/moments' && req.method === 'GET') { const acc = requireAuth(req, res); if (!acc) return;
    const now = Date.now();
    ensureFriendFields(acc);
    const myPv = privacyOf(acc);
    const strangerCount = {};
    const visible = db.moments.slice().reverse().filter(mo => {
      if (mo.nick === acc.nick) return true;
      const author = Object.values(db.accounts).find(a => a.nick === mo.nick);
      if (!author) return true;
      const pv = privacyOf(author);
      if (pv.momentsScope === 'self') return false;
      if (pv.momentsScope === '3d' && now - (mo.ts || 0) > 3 * 24 * 3600 * 1000) return false;
      if ((pv.hideMomentsFrom || []).includes(acc.username)) return false; // 不让他看我的朋友圈
      if ((myPv.hideMomentsOf || []).includes(author.username)) return false; // 不看他的朋友圈
      ensureFriendFields(author);
      if (author.friendPerms[acc.username] === 'chat') return false; // 朋友权限：仅聊天
      if (!acc.friends.includes(author.username)) { // 陌生人
        if (!pv.strangerMoments10) return false;
        strangerCount[author.username] = (strangerCount[author.username] || 0) + 1;
        if (strangerCount[author.username] > 10) return false; }
      return true;
    });
    acc.momentsSeenAt = now; save();
    return json(res, 200, { moments: visible.slice(0, 100) });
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

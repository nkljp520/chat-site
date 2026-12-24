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

const APP_VERSION = { versionCode: 11, versionName: '1.1.0', apkUrl: 'https://lh8.cc.cd/feiliao.apk',
  notes: '新增20个小游戏：飞聊账号一键登录、分数存服务器、好友/全服排行榜' };
const APK_B64 = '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AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD4DwAAAAAAAA4GAAAAAAAAGocJcQYGAAACBgAAxAMAACwAAAAoAAAAAwEAACAAAACv6x2ohn//dxMw/CHFY9LPNVkGeavFoPpSSRws3HqGdHwDAAB4AwAAMIIDdDCCAlygAwIBAgIJAKeWVPKv49HSMA0GCSqGSIb3DQEBCwUAMGcxCzAJBgNVBAYTAlVTMQswCQYDVQQIEwJJTjEVMBMGA1UEBxMMSW5kaWFuYXBvbGlzMRAwDgYDVQQKEwdGZWlsaWFvMRAwDgYDVQQLEwdGZWlsaWFvMRAwDgYDVQQDEwdGZWlsaWFvMCAXDTI2MTIyNDExMjgwOFoYDzIwNTQwNTExMTEyODA4WjBnMQswCQYDVQQGEwJVUzELMAkGA1UECBMCSU4xFTATBgNVBAcTDEluZGlhbmFwb2xpczEQMA4GA1UEChMHRmVpbGlhbzEQMA4GA1UECxMHRmVpbGlhbzEQMA4GA1UEAxMHRmVpbGlhbzCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAKogBxlyi2VR+a8Tb+T/cali8iRgsinLfNaVmtb/3w9Gi8O1eU3L/oFjS5kDIjvR2xOhnS7BgBPYzH9FvQmFciwjIwR5XLbw0y9mwDhKuVYF6OvQRBjhvFUuR8/3+GYnsvUjzkgcg5Yp7+sYojCw0WL1H+Qyco/v5EMd2NacSL0MncH4BMyoT1E1ft84uTeAfp8NsGC4KJsA0XJcV+agolslEMn+ubRh0/zPEREnuJE1i2tRSKHT8Xx1Kx7LyJtnqgIgQS48xJXMll6IKGViP4t/fcSVtLuWDdhfqA0y/RxikIjke4yLYk3/rHjWJufE67EyHvhvvpSL+fyAeTk4d3cCAwEAAaMhMB8wHQYDVR0OBBYEFIqM29/zV8FRgssNFL/jx2ScSXZRMA0GCSqGSIb3DQEBCwUAA4IBAQB7KPWw/agt5geWDT4qw3+wbMPKQI1dsGA3Mya7zok+UNl63WyDkLhrHKNmP1L+n05BPJprVG/fCsKYaEOEcnA2cWHQXTRCvVaQl8kUxM0Eo5AoT7mFCEQtG4Uy74tUB6XAuA/jUhzeTXyBjlaeqt1scbXM1Icxiz6O9GsWtkXmkUBxHQ+ZPp4ThjyoC2rKNcs/HV2dPZ+5L6P0HuLWAyLhH60UmdMMlmkzBqnyzbgcG048wf+twlOy+aRPqzpD/sr5uy5gabgBU7g14dFr2d3J5oZ4OuLqfzG43bFhAsTmppsL71qH0iLO21FlzZ9Bkt031fjhBggIMzKazbLWK03RDAAAAAgAAAAN8O++AwAAAAAAAAAMAQAACAEAAAMBAAAAAQAAWfv8VYZmHNM5C5Drf2H6UBVmQsB7wcPhh/RpTNvmnSmnM3HjYeEJf7DOuRjcn0W9ShQ2dSz8UGMzw0w0Oa9htyYQtmFppz5oWNai3NGqwS+WMKn0RZtXd+M37KB3f2GpgZusdLDnigNmhy7x+JFAbEetlnGHp59Sb/5hIAJtPhjaRDlOoXnjHav2Wj2ukM73U7yY5icseUtpUk0787opfgrDoXySfGbn6LXVcFKuuZlUrZQGSyBUkrofW2vDHSkJizNp8CbqE3mlUO2v1lQPdwdlru0OYjziX0Jwe1MynNajMMYko+acRnTAmIjsSWacoIiuljwhc4Gs1AtwiUQ02iYBAAAwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCqIAcZcotlUfmvE2/k/3GpYvIkYLIpy3zWlZrW/98PRovDtXlNy/6BY0uZAyI70dsToZ0uwYAT2Mx/Rb0JhXIsIyMEeVy28NMvZsA4SrlWBejr0EQY4bxVLkfP9/hmJ7L1I85IHIOWKe/rGKIwsNFi9R/kMnKP7+RDHdjWnEi9DJ3B+ATMqE9RNX7fOLk3gH6fDbBguCibANFyXFfmoKJbJRDJ/rm0YdP8zxERJ7iRNYtrUUih0/F8dSsey8ibZ6oCIEEuPMSVzJZeiChlYj+Lf33ElbS7lg3YX6gNMv0cYpCI5HuMi2JN/6x41ibnxOuxMh74b76Ui/n8gHk5OHd3AgMBAAEOBgAAAAAAAMBoU/AGBgAAAgYAALwDAAAsAAAAKAAAAAMBAAAgAAAAr+sdqIZ//3cTMPwhxWPSzzVZBnmrxaD6UkkcLNx6hnR8AwAAeAMAADCCA3QwggJcoAMCAQICCQCnllTyr+PR0jANBgkqhkiG9w0BAQsFADBnMQswCQYDVQQGEwJVUzELMAkGA1UECBMCSU4xFTATBgNVBAcTDEluZGlhbmFwb2xpczEQMA4GA1UEChMHRmVpbGlhbzEQMA4GA1UECxMHRmVpbGlhbzEQMA4GA1UEAxMHRmVpbGlhbzAgFw0yNjEyMjQxMTI4MDhaGA8yMDU0MDUxMTExMjgwOFowZzELMAkGA1UEBhMCVVMxCzAJBgNVBAgTAklOMRUwEwYDVQQHEwxJbmRpYW5hcG9saXMxEDAOBgNVBAoTB0ZlaWxpYW8xEDAOBgNVBAsTB0ZlaWxpYW8xEDAOBgNVBAMTB0ZlaWxpYW8wggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCqIAcZcotlUfmvE2/k/3GpYvIkYLIpy3zWlZrW/98PRovDtXlNy/6BY0uZAyI70dsToZ0uwYAT2Mx/Rb0JhXIsIyMEeVy28NMvZsA4SrlWBejr0EQY4bxVLkfP9/hmJ7L1I85IHIOWKe/rGKIwsNFi9R/kMnKP7+RDHdjWnEi9DJ3B+ATMqE9RNX7fOLk3gH6fDbBguCibANFyXFfmoKJbJRDJ/rm0YdP8zxERJ7iRNYtrUUih0/F8dSsey8ibZ6oCIEEuPMSVzJZeiChlYj+Lf33ElbS7lg3YX6gNMv0cYpCI5HuMi2JN/6x41ibnxOuxMh74b76Ui/n8gHk5OHd3AgMBAAGjITAfMB0GA1UdDgQWBBSKjNvf81fBUYLLDRS/48dknEl2UTANBgkqhkiG9w0BAQsFAAOCAQEAeyj1sP2oLeYHlg0+KsN/sGzDykCNXbBgNzMmu86JPlDZet1sg5C4axyjZj9S/p9OQTyaa1Rv3wrCmGhDhHJwNnFh0F00Qr1WkJfJFMTNBKOQKE+5hQhELRuFMu+LVAelwLgP41Ic3k18gY5WnqrdbHG1zNSHMYs+jvRrFrZF5pFAcR0PmT6eE4Y8qAtqyjXLPx1dnT2fuS+j9B7i1gMi4R+tFJnTDJZpMwap8s24HBtOPMH/rcJTsvmkT6s6Q/7K+bsuYGm4AVO4NeHRa9ndyeaGeDri6n8xuN2xYQLE5qabC+9ah9IizttRZc2fQZLdN9X44QYICDMyms2y1itN0RgAAAD///9/AAAAABgAAAD///9/DAEAAAgBAAADAQAAAAEAAAUM5jYAxOdRCEwg1/mcj2yTlry5qnxkwsHDl52vcfUGM2WACO6NuWoG9vwhdekz9aCqxSTFyZ2cM+UJ+qjOO7ciMhPQKD56X7EyHqI4fXag2Dwb6LvZjCNs2UmDzs4/wB40fUZh2APzVQO+sL3fJaAf555Qlw8xJ7PtZAF9VD6T6D0h3X4MPHH55a2jQSqJaLwJuBpSvhYR97jdmJkAwQWQP3O+4HapZqrvKZTd/kqoPdWvJoWrqo1Vs9PJagCkKi5dEqxQsc7Yk4ztXDC6M2yDbgTG+yV36PBBX8LYrZvrzWKZxSZ2LIKvuOBOab6/B5egMnYmocJWzDDVqerY2romAQAAMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqiAHGXKLZVH5rxNv5P9xqWLyJGCyKct81pWa1v/fD0aLw7V5Tcv+gWNLmQMiO9HbE6GdLsGAE9jMf0W9CYVyLCMjBHlctvDTL2bAOEq5VgXo69BEGOG8VS5Hz/f4Ziey9SPOSByDlinv6xiiMLDRYvUf5DJyj+/kQx3Y1pxIvQydwfgEzKhPUTV+3zi5N4B+nw2wYLgomwDRclxX5qCiWyUQyf65tGHT/M8RESe4kTWLa1FIodPxfHUrHsvIm2eqAiBBLjzElcyWXogoZWI/i399xJW0u5YN2F+oDTL9HGKQiOR7jItiTf+seNYm58TrsTIe+G++lIv5/IB5OTh3dwIDAQABrAMAAAAAAAB3ZXJCAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA+A8AAAAAAABBUEsgU2lnIEJsb2NrIDQyUEsBAgAAAAAAAAgAAAAhAKIXeRYTBgAAOBQAABMAAAAAAAAAAAAAAAAAAAAAAEFuZHJvaWRNYW5pZmVzdC54bWxQSwECAAAAAAAAAAAAACEA/JRhQRwHAAAcBwAAJQAAAAAAAAAAAAAAAABEBgAAcmVzL21pcG1hcC14eHhoZHBpLXY0L2ljX2xhdW5jaGVyLnBuZ1BLAQIAAAAAAAAAAAAAIQAAr46MUAIAAFACAAAOAAAAAAAAAAAAAAAAAKQNAAByZXNvdXJjZXMuYXJzY1BLAQIeAxQAAAAIACxwmF2bMEnLaUsEAASqCAALABgAAAAAAAAAAACwgSQQAABjbGFzc2VzLmRleFVUBQADsyUta3V4CwABBAAAAAAEAAAAAFBLAQIUABQAAAgIACxwmF3EvwaicAEAAAkCAAATAAAAAAAAAAAAAAAAANJbBABNRVRBLUlORi9GRUlMSUFPLlNGUEsBAhQAFAAACAgALHCYXUE+cixDBAAAVwUAABQAAAAAAAAAAAAAAAAAc10EAE1FVEEtSU5GL0ZFSUxJQU8uUlNBUEsBAhQAFAAACAgALHCYXfLg/fEaAQAAigEAABQAAAAAAAAAAAAAAAAA6GEEAE1FVEEtSU5GL01BTklGRVNULk1GUEsFBgAAAAAHAAcA5gEAAACABAAAAA==';
const ICON192 = 'iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAYAAABS3GwHAAAE/0lEQVR4nO3dS27bSBSGUdoIkF5VeyvJyuKtpFfVHiWDwIH8kMR31a3/nLlEQXU/FkVY1sPU2Nef3361fg208/L0/NDy+Kcf3MBzy9lBnHIwQ88aZ8Rw6AEMPns4MoRDntjgc4QjQtj1CQ0+Z9gzhF2eyODTwh4hPG59AsNPK3vM3qYADD+tbZ3BVVuIwadHay6JFu8Ahp9erZnNRQEYfnq3dEZnB2D4qWLJrM4KwPBTzdyZ3XwbFCq7G4CzP1XNmd2bARh+qrs3w1cDMPyM4tYs+wxAtE8DcPZnNNdm2g5AtA8BOPszqs9m2w5AtDcBOPszuvczbgcg2t8AnP1JcTnrdgCiCYBoj9Pk8oc8rzNvByCaAIgmAKI9uP4nmR2AaAIgmgCIJgCiCYBoAiCaAIgmAKIJgGgCIJoAiCYAogmAaF9av4Aj/P/vj9YvYUj//Pe99UvY3TB/Dm3ozzVKDOUDMPhtVQ+h9GcAw99e9TUouQNUf9NHVXE3KLcDGP5+VVybUgFUfIPTVFujMgFUe2OTVVqrMgHAEUoEUOmMwh9V1qz7AKq8kXxUYe26DwCO1HUAFc4g3Nb7GnYdABxNAETrNoDet07m63ktuw0AziAAogmAaAIgmgCIJgCiCYBoAiCaAIgmAKIJgGgCIJoAiCYAogmAaAIgmgCIJgCiCYBoQ/5E0hbX/sX3nt9rHeUYI+j29wHOXqi5/9t+y+sa5Rhr9PrbAS6BpmWLs3YhRznGaOIDWDMISx8zyjFGFB3AlgGY+9hRjjGq6AAgNoA9znz3nmOUY4wsNgCYJgEQTgBEEwDRBEC02AD2+FOAe88xyjFGFhsATFN4AFvOfHMfO8oxRhUdwDStG4CljxnlGCOKD2Calg3C2qEZ5Rij8X2Ad0b5skpvX4jp9c8tBMApeg3AJRDRBEA0ARBNAEQTANEEQDQBEE0ARBMA0QRANAEQTQBEEwDRBEA0ARBNAEQTANEEQDQBEE0AROs2gF6/RM1yPa9ltwHAGQRAtK4D6HnrZJ7e17DrAOBo3QfQ+xmE6yqsXfcBTFONN5K3qqxZiQDgKGUCqHJGodZalQlgmmq9samqrVGpAKap3hucpOLadPv7AHP4DYE+VBz8V+V2gEuV3/hRVF+D0jvAJbvBuaoP/qthArgkhmOMMvSXhgxgrZbhjDhcFZT+DDAKw9+OABoz/G0JoCHD354AGjH8fRBAA4a/H19av4AkBr8/doCTGP4+CeAEhr9fAjiY4e+bAA5k+PsngIMY/hrcBdqZwa/FDrAjw1+PAHZi+GsSwA4Mf10C2Mjw1yaADQx/fe4CrWDwx2EHWMjwj0UACxj+8QhgJsM/JgHMYPjHJYA7DP/Y3AW6wuBneHx5en5o/SJ6Y/gzvDw9P7gEesfwZxHABcOfRwBEe5ymP9dCrV8InOl15u0ARBMA0f4G4DKIFJezbgcg2psA7AKM7v2M2wGI9iEAuwCj+my27QBE+zQAuwCjuTbTdgCiXQ3ALsAobs3yzR1ABFR3b4bvXgKJgKrmzK7PAESbFYBdgGrmzuzsHUAEVLFkVhddAomA3i2d0cWfAURAr9bM5qZh/vrz268tj4c9bDkpb7oLZDegta0zuPk2qAhoZY/Z23V4XRJxhj1PuoecvYXAEY642jj08kUI7OHIy+xTrt+FwBpnfL48/QOsGLjl7Jsqze/gCCJb67uIvwF2VJxqlOlBUwAAAABJRU5ErkJggg==';
const ICON512 = 'iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAYAAAD0eNT6AAAQU0lEQVR4nO3cXXIUxxaF0RLhCBgVngqMDE8FRoWfuA++DSWp1eqfqspzcq/17AiyE3eeT1mFnhYO9fH7l1+j1wBQ0b9///M0eg1JbPYODHmAbYmD7dnQBxn2AGOIgsfYvBsZ+AA1CYLb2KwrGPoAvYiB99mgMwx8gLkIgtdsyIrBDzA3IfBH/EYY+gCZ0mMg9sMb/AAsS24IxH1ogx+Ac9JCIOLDGvoA3CIhBqb+gAY/AI+YOQQ+jF7AXgx/AB418yyZrmxm/ssCYJzZbgOm+TAGPwBHmCUE2n8Igx+AEbqHQOt3AAx/AEbpPoNa1kv3TQdgLh1vA9rdABj+AFTTcTa1CoCOGwxAhm4zqsWVRbdNBSBbh0cC5W8ADH8Auukwu0oHQIcNBIBzqs+wklcU1TcNAG5R8ZFAuRsAwx+A2VScbaUCoOIGAcAWqs24MgFQbWMAYGuVZl2JAKi0IQCwpyozb3gAVNkIADhKhdk3NAAqbAAAjDB6Bg4LgNEfHABGGzkLhwSA4Q8A/xk1Ew8PAMMfAJ4bMRsPDQDDHwDOO3pGHhYAhj8AXHbkrDwkAAx/ALjOUTNz9wAw/AHgNkfMzl0DwPAHgPvsPUOH/yZAAOB4uwWAn/4B4DF7ztJdAsDwB4Bt7DVTNw8Awx8AtrXHbPUOAAAE2jQA/PQPAPvYesZuFgCGPwDsa8tZu0kAGP4AcIytZq53AAAg0MMB4Kd/ADjWFrP3oQAw/AFgjEdnsEcAABDo7gDw0z8AjPXILHYDAACB7goAP/0DQA33zmQ3AAAQ6OYA8NM/ANRyz2y+KQAMfwCo6dYZ7REAAAS6OgD89A8Atd0yq90AAEAgAQAAga4KANf/ANDDtTPbDQAABHo3APz0DwC9XDO73QAAQKCLAeCnfwDo6b0Z7gYAAAIJAAAI9GYAuP4HgN4uzXI3AAAQ6GwA+OkfAObw1kx3AwAAgQQAAAQSAAAQ6FUAeP4PAHM5N9vdAABAIAEAAIGeBYDrfwCY08sZ7wYAAAIJAAAIJAAAINDvAPD8HwDmtp71bgAAIJAAAIBAAgAAAgkAAAj0YVm8AAgAKU4z3w0AAAQSAAAQSAAAQCABAACBBAAABBIAABDoyT8BBIA8bgAAIJAAAIBAAgAAAgkAAAgkAAAgkAAAgEACAAACCQAACCQAACCQAACAQAIAAAIJAAAIJAAAIJAAAIBAAgAAAgkAAAgkAAAgkAAAgEACAAACCQAACCQAACCQAACAQAIAAAIJAAAIJAAAIJAAAIBAAgAAAgkAAAgkAAAg0F+jF8Acfn7+NnoJEOPTj6+jl8AEnj5+//Jr9CLoxbCHekQBtxIAXMXQhz7EANcQALzJ0If+xABvEQC8YvDDfIQALwkAfjP4YX5CgBMBgMEPgYQAAiCYwQ8IgVwCIJDBD7wkBPL4TYBhDH/gHGdDHgEQxBccuMQZkcUjgAC+1MCtPBKYnxuAyRn+wD2cHfMTABPzBQYe4QyZmwCYlC8usAVnybwEwIR8YYEtOVPmJAAm44sK7MHZMh8BMBFfUGBPzpi5CIBJ+GICR3DWzEMATMAXEjiSM2cOAgAAAgmA5pQ4MIKzpz8B0JgvIDCSM6g3AQAAgQRAU8obqMBZ1JcAaMgXDqjEmdSTAACAQAKgGaUNVORs6kcAAEAgAdCIwgYqc0b1IgAAIJAAaEJZAx04q/oQAAAQSAA0oKiBTpxZPQgAAAgkAAAgkAAozlUa0JGzqz4BAACBBAAABBIAABBIABTmGRrQmTOsNgEAAIEEAAAEEgAAEEgAAEAgAVCUl2eAGTjL6hIAABBIAABAIAEAAIEEAAAEEgAAEEgAAEAgAQAAgQQAAAQSAAAQSAAAQCABAACBBAAABBIAABBIAABAIAEAAIEEAAAEEgAAEEgAAEAgAQAAgQQAAAQSAAAQSAAAQCABAACBBAAABBIAABBIAABAIAEAAIEEAAAEEgAAEEgAAEAgAQAAgQQAAAQSAAAQSAAAQCABAACBBAAABBIAABBIAABAIAEAAIEEAAAEEgAAEEgAAEAgAQAAgQQAAAQSAAAQSAAAQCABAACBBAAABBIAABDor9ELgD19+vH13f/m5+dvB6xkvGv2Ylnsx1rKXpDp6eP3L79GL4LXHDz3uXbIXTLT3j+6H/biuZn240hb7D3bEwBFOWhus8cB0/XvYK/D1n780XUvRhEANQmAohww1zniYOn0d7H3ftiL5zrtx0gCoCYvAdLWUYdKh8Pr04+vh6zzqD/nUf7fgPcJAFo6+uCtfNCPWJv9GPfnwVY8AijK1eJ5FQ7bSn83o/fDXjxXaT8qqfB3w2tuAGijyiFiHbXWsCzWAfcQANBQpUFTaS3A9QQALVQbMiPXU20vlsV+rFVbD7xFAFBe1QPVy3fP2Y8/qq4L1gQApVU/SI9cX/W9WBb7sVZ9fSAAACCQAKCsLj9BHfULeLqwH390WSeZBAAABBIAlNTtJ6c919ttL5bFfqx1Wy85BAAABBIAABBIAABAIAFAOV2fme6x7q57sSz2Y63rupmbAACAQAIAAAIJAAAIJAAAIJAAAIBAAgAAAgkAAAgkAAAgkACgnJ+fv41ewl32WHfXvVgW+7HWdd3MTQAAQCABAACBBAAABBIAlNTtmeme6+22F8tiP9a6rZccAgAAAgkAyuryk9MR6+yyF8tiP9a6rJNMAgAAAgkASqv+E9SR66u+F8tiP9aqrw8EAOVVPUhHrKvqXiyL/Virui5YEwC0UO1AHbmeanuxLPZjrdp64C0CABqqNGQqrQW4ngCgjSqDxjpqrWFZrAPu8fTx+5dfoxfBaw6Syz79+Hr4n1n172TEXiyL/ViruhdVjPp/lMvcANDS0Qdu5QPey3fP+X8DriMAaOuog7fDAf/z87fDfgFPl/2Y6c+BPXgEUJSD5TZ7XDF2/TvY67rVfvzRdS9G8QigJgFQlAPmPlscNDPt/aP7YS+em2k/jiQAahIARTlotnHNwZOy19cewvbjj5S92JsAqEkAFOXgAWYhAGryEiAABBIAABBIAABAIAEAAIEEAAAEEgAAEEgAAEAgAQAAgQQAAAQSAAAQSAAAQCABAACBBAAABBIAABBIAABAIAEAAIEEAAAEEgAAEEgAAEAgAQAAgQQAAAQSAAAQSAAAQCABAACBBAAABBIAABBIAABAIAEAAIEEAAAEEgAAEEgAAEAgAQAAgQQAAAQSAAAQSAAAQCABAACBBAAABBIAABBIAABAIAEAAIEEAAAEEgAAEEgAAEAgAQAAgQQAAAQSAAAQSAAAQCABAACBBAAABBIARX368XX0EgAe5iyrSwAAQCABAACBBAAABBIAABBIABTm5RmgM2dYbQIAAAIJAAAIJAAAIJAAKM4zNKAjZ1d9AgAAAgkAAAgkABpwlQZ04szqQQAAQCAB0ISiBjpwVvUhAAAgkABoRFkDlTmjehEAABBIADSjsIGKnE39CAAACCQAGlLaQCXOpJ4EQFO+cEAFzqK+BAAABBIAjSlvYCRnUG8CoDlfQGAEZ09/AgAAAgmACShx4EjOnDkIgEn4QgJHcNbMQwBMxBcT2JMzZi4CYDK+oMAenC3zEQAT8kUFtuRMmZMAmJQvLLAFZ8m8BMDEfHGBRzhD5iYAJucLDNzD2TG/p4/fv/wavQiO8fPzt9FLAIoz+HO4AQjiiw1c4ozIIgDC+IID5zgb8ngEEMwjAcDgzyUAEAIQyOBHAPCbEID5GfycCABeEQIwH4OflwQAbxIC0J/Bz1sEAFcRA9CHoc81BAA3EwNQj6HPrQQAmxAFcBzDni0IAKYhQvZn8MA8/CZA4CqGP8xFAADvMvxhPgIAuMjwhzn9NXoBQE0GP8zNDQDwiuEP8xMAwDOGP2QQAMBvhj/k8A4AYPBDIDcAEM7wh0wCAIIZ/pBLAEAowx+yeQcAwhj8wLK4AYAohj9wIgAghOEPrAkACGD4Ay95BwAmZvADb3EDAJMy/IFLBABMyPAH3iMAYDKGP3AN7wDAJAx+4BZuAGAChj9wKwEAzRn+wD0EADRm+AP38g4ANGTwA49yAwDNGP7AFgQANGL4A1sRANCE4Q9syTsAUJzBD+zBDQAUZvgDexEAUJThD+xJAEBBhj+wN+8AQCEGP3AUNwBQhOEPHEkAQAGGP3A0AQCDGf7ACAIABjL8gVG8BAgDGPzAaG4A4GCGP1CBAIADGf5AFQIADmL4A5V4BwB2ZvADFbkBgB0Z/kBVAgB2YvgDlQkA2IHhD1TnHQDYkMEPdOEGADZi+AOdCADYgOEPdCMA4EGGP9CRdwDgTgY/0JkbALiD4Q90JwDgRoY/MAMBADcw/IFZeAcArmDwA7NxAwDvMPyBGQkAuMDwB2YlAOANhj8wM+8AwAsGP5DADQCsGP5ACgEA/2f4A0kEACyGP5Dnw79///M0ehEwyqcfXw1/IM6/f//z5AaAWAY/kEwAEMnwB9IJAOIY/gB+DwBBDH6AP9wAEMHwB3hOADA9wx/gtQ/L8t8/Bxi9ENiD4Q/w3GnmeweAKRn8AJd5BMB0DH+A9wkApmL4A1xHADANwx/ger8DwIuAADC39ax3AwAAgQQAAAQSAAAQ6FkAeA8AAOb0csa7AQCAQAIAAAK9CgCPAQBgLudmuxsAAAgkAAAgkAAAgEBnA8B7AAAwh7dmuhsAAAj0ZgC4BQCA3i7NcjcAABBIAABAoIsB4DEAAPT03gx3AwAAgd4NALcAANDLNbPbDQAABLoqANwCAEAP185sNwAAEEgAAECgqwPAYwAAqO2WWe0GAAAC3RQAbgEAoKZbZ/TNNwAiAABquWc2ewQAAIHuCgC3AABQw70z2Q0AAAS6OwDcAgDAWI/MYjcAABDooQBwCwAAYzw6gx++ARABAHCsLWavRwAAEGiTAHALAADH2GrmbnYDIAIAYF9bztpNHwGIAADYx9Yz1jsAABBo8wBwCwAA29pjtu5yAyACAGAbe83U3R4BiAAAeMyes9Q7AAAQaNcAcAsAAPfZe4bufgMgAgDgNkfMzkMeAYgAALjOUTPzsHcARAAAXHbkrDz0JUARAADnHT0jD/9XACIAAJ4bMRuH/DNAEQAA/xk1E4f9HgARAEC6kbNw6C8CEgEApBo9A4f/JsDRGwAAR6sw+4YHwLLU2AgAOEKVmVciAJalzoYAwF4qzboyAbAstTYGALZUbcaVCoBlqbdBAPCoirOt3ILWPn7/8mv0GgDgXhUH/0m5G4C1yhsHAJdUn2GlA2BZ6m8gALzUYXaVX+CaRwIAVNZh8J+UvwFY67SxAGTpNqNaBcCy9NtgAObXcTa1W/CaRwIAjNRx8J+0uwFY67zxAPTWfQa1Xvya2wAAjtB98J9M8SHWhAAAe5hl8J9M9WHWhAAAW5ht8J+0fgfgkln/wgA4zsyzZNoPtuY2AIBbzDz4T6b/gC+JAQDOSRj6a1Efdk0IALAseYP/JPJDrwkBgEypg/8k+sO/JAYA5pY+9NdsxBlCAGAuBv9rNuQKggCgFwP/fTboRmIAoCZD/zY260GCAGAMA/8xNm8HogBgW4b99mzowcQBwHmG/LH+B8AnS4GBISNjAAAAAElFTkSuQmCC';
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

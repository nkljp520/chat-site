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
      play: Number(x.play) || 0, duration: x.duration || '', typename: x.typename || '', sample: true, searched: true,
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

// ===== 音乐：B站音乐区中文歌（只中文，不要英文歌）=====
const musicCache = {};
function isChineseSong(title) {
  const t = String(title || '');
  const cjk = (t.match(/[\u4e00-\u9fff]/g) || []).length;
  const latin = (t.match(/[A-Za-z]/g) || []).length;
  return cjk >= 2 && cjk * 2 >= latin; // 中文为主，纯英文/英文为主过滤
}
function biliDurSec(d) {
  if (typeof d === 'number') return d;
  const parts = String(d || '').split(':').map(Number);
  if (parts.some(isNaN)) return 0;
  return parts.reduce((a, b) => a * 60 + b, 0);
}
function normBiliSong(v) {
  if (!v || !v.bvid || !isChineseSong(v.text)) return null;
  const dur = biliDurSec(v.duration);
  if (dur && (dur < 60 || dur > 900)) return null; // 太短片段/太长合集不要
  return { id: 'bili-' + v.bvid, bvid: v.bvid, title: v.text, artist: v.nick || '哔哩哔哩',
    album: v.typename || 'B站音乐', cover: v.cover || '',
    preview: '/api/bili-stream?bvid=' + encodeURIComponent(v.bvid),
    duration: dur, plays: v.play || 0, source: 'B站' };
}
async function fetchBiliMusicQuery(q) {
  const d = await biliGetJson('https://api.bilibili.com/x/web-interface/search/all/v2?keyword=' + encodeURIComponent(q));
  const secs = d && d.data && Array.isArray(d.data.result) ? d.data.result : [];
  const vid = secs.find(x => x.result_type === 'video');
  return ((vid && vid.data) || []).map(x => ({ bvid: x.bvid, text: String(x.title || '').replace(/<[^>]+>/g, ''),
    nick: x.author || '', cover: String(x.pic || '').replace(/^\/\//, 'https://').replace(/^http:/, 'https:'),
    duration: x.duration || '', typename: x.typename || '', play: Number(x.play) || 0 }));
}
async function fetchMusicSearch(q) {
  const key = 's|' + q; const hit = musicCache[key];
  if (hit && Date.now() - hit.ts < 10 * 60 * 1000) return hit.songs;
  const queries = /[\u4e00-\u9fff]/.test(q) ? [q + ' 歌曲', q] : [q + ' 中文歌曲', q + ' 歌曲'];
  const seen = new Set(); let songs = [];
  for (const qq of queries) {
    for (const v of await fetchBiliMusicQuery(qq)) { const song = normBiliSong(v); if (song && !seen.has(song.bvid)) { seen.add(song.bvid); songs.push(song); } }
    if (songs.length >= 30) break;
  }
  songs = songs.slice(0, 30);
  if (songs.length) musicCache[key] = { ts: Date.now(), songs };
  return songs.length ? songs : (hit ? hit.songs : []);
}
async function fetchMusicHot() {
  const hit = musicCache.hot;
  if (hit && Date.now() - hit.ts < 60 * 60 * 1000) return hit.songs;
  const seen = new Set(); let songs = [];
  for (const qq of ['热门中文歌曲', '华语流行歌曲', '抖音热门中文歌']) {
    for (const v of await fetchBiliMusicQuery(qq)) { const song = normBiliSong(v); if (song && !seen.has(song.bvid)) { seen.add(song.bvid); songs.push(song); } }
    if (songs.length >= 30) break;
  }
  if (songs.length < 30) {
    const rank = await biliGetJson('https://api.bilibili.com/x/web-interface/ranking/v2?rid=3&type=all');
    const rlist = rank && rank.data && Array.isArray(rank.data.list) ? rank.data.list : [];
    for (const x of rlist) { const song = normBiliSong({ bvid: x.bvid, text: x.title, nick: x.owner && x.owner.name,
      cover: String(x.pic || '').replace(/^http:/, 'https:'), duration: x.duration, typename: x.tname, play: x.stat && x.stat.view });
      if (song && !seen.has(song.bvid)) { seen.add(song.bvid); songs.push(song); } }
  }
  songs = songs.slice(0, 30);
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

.mu-kg-head{background:linear-gradient(135deg,#19a7f5,#2ca2f9 55%,#1b7fe0);margin:0;padding:14px 12px 10px;color:#fff}
.mu-kg-search{display:flex;align-items:center;gap:8px;background:rgba(255,255,255,.92);border-radius:999px;padding:9px 14px;color:#666}
.mu-kg-search input{flex:1;border:0;outline:none;background:none;font-size:14.5px;color:#333;min-width:0}
.mu-kg-tabs{display:flex;gap:22px;margin-top:14px;padding:0 6px}
.mu-kg-tab{font-size:16px;opacity:.85;cursor:pointer;padding-bottom:6px}
.mu-kg-tab.on{opacity:1;font-weight:700;border-bottom:3px solid #fff}
.mu-banner{display:flex;gap:10px;overflow-x:auto;padding:14px 12px 4px;scroll-snap-type:x mandatory}
.mu-banner::-webkit-scrollbar{display:none}
.mu-card{flex:none;width:78%;max-width:340px;height:128px;border-radius:14px;overflow:hidden;position:relative;scroll-snap-align:start;cursor:pointer;background:#ddd}
.mu-card img{width:100%;height:100%;object-fit:cover}
.mu-card span{position:absolute;left:0;right:0;bottom:0;padding:22px 12px 10px;color:#fff;font-size:14px;font-weight:600;background:linear-gradient(transparent,rgba(0,0,0,.65));white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mu-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:6px 12px 110px}
.mu-gcard{cursor:pointer}.mu-gcard img,.mu-gcover{width:100%;aspect-ratio:1;border-radius:12px;object-fit:cover;background:linear-gradient(135deg,#2ca2f9,#19d3da);display:flex;align-items:center;justify-content:center;font-size:34px;color:#fff}
.mu-gcard p{margin:6px 2px 0;font-size:13.5px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mu-rank{width:26px;text-align:center;font-size:17px;font-weight:800;color:var(--muted);flex:none}
.mu-rank.top{color:#ff5a00}
.mu-empty{padding:44px 20px;text-align:center;color:var(--muted);font-size:14px;line-height:1.8}
#musicBar{position:fixed;left:0;right:0;top:calc(env(safe-area-inset-top) + 54px);z-index:90;display:none;align-items:center;gap:10px;height:46px;padding:5px 12px;background:var(--surface);color:var(--text);border-bottom:1px solid var(--border);box-shadow:0 2px 10px rgba(0,0,0,.08)}
#musicBar.on{display:flex}
html.desktop #musicBar{left:408px}
#muBarCover{width:34px;height:34px;border-radius:50%;object-fit:cover;flex:none;background:#333}
#muBarCover.spin{animation:murot 9s linear infinite}
@keyframes murot{to{transform:rotate(360deg)}}
.mu-bar-meta{flex:1;min-width:0}
.mu-bar-title{font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mu-bar-sub{font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mu-prog{position:absolute;left:0;right:0;bottom:0;height:2px;background:var(--border);cursor:pointer}
.mu-prog i{display:block;height:100%;width:0;background:#2ca2f9}
.mu-btn{background:none;border:0;color:var(--muted);font-size:16px;cursor:pointer;padding:4px;flex:none;line-height:1}
.mu-btn.main{width:34px;height:34px;border-radius:50%;background:#2ca2f9;color:#fff;font-size:14px;display:flex;align-items:center;justify-content:center}
.mu-x{font-size:15px}
html.liquid #musicBar{background:var(--liq-bg);backdrop-filter:var(--liq-blur);-webkit-backdrop-filter:var(--liq-blur);border-bottom:1px solid var(--liq-line);box-shadow:0 8px 28px rgba(0,0,0,.14)}
html.liquid .mu-kg-head{background:linear-gradient(135deg,rgba(25,167,245,.82),rgba(44,162,249,.72) 55%,rgba(27,127,224,.82));backdrop-filter:var(--liq-blur);-webkit-backdrop-filter:var(--liq-blur)}
html.liquid .mu-kg-search{background:rgba(255,255,255,.55);backdrop-filter:var(--liq-blur);-webkit-backdrop-filter:var(--liq-blur);border:1px solid rgba(255,255,255,.65);box-shadow:inset 0 1px 0 rgba(255,255,255,.8)}
html.liquid .mu-list,html.liquid .mu-card{box-shadow:0 10px 30px rgba(0,0,0,.12);border:1px solid var(--liq-line)}
html.liquid .mu-gcover{backdrop-filter:var(--liq-blur);-webkit-backdrop-filter:var(--liq-blur);box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 8px 22px rgba(44,162,249,.25)}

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

<div id="musicBar"><button class="mu-btn main" id="muToggleBtn" onclick="muToggle()">▶</button><img id="muBarCover" referrerpolicy="no-referrer" alt=""><div class="mu-bar-meta"><div class="mu-bar-title" id="muBarTitle">—</div><div class="mu-bar-sub" id="muBarSub">—</div></div><button class="mu-btn" onclick="muStep(1)" title="下一首">⏭</button><button class="mu-btn mu-x" onclick="muClose()" title="关闭">✕</button><div class="mu-prog" onclick="muSeek(event)"><i id="muProgFill"></i></div></div>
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
let muTab='rec',muHotCache=[];
const MU_PLAYLISTS=[['华语流行','华语流行歌曲'],['抖音热歌','抖音热门中文歌'],['经典老歌','经典老歌'],['古风歌曲','古风歌曲'],['伤感情歌','伤感情歌'],['中文摇滚','中文摇滚歌曲'],['民谣','中文民谣歌曲'],['儿歌','中文儿歌'],['广场舞','广场舞歌曲']];
const MU_SINGERS=['周杰伦','林俊杰','邓紫棋','薛之谦','毛不易','李荣浩','张杰','凤凰传奇','刘德华','王菲','陈奕迅','蔡依林'];
function openMusic(){openSubPage('音乐',box=>{
box.innerHTML='<div class="mu-kg-head"><div class="mu-kg-search">🔍<input id="muInp" placeholder="搜中文歌 / 歌手" enterkeyhint="search" onkeydown="if(event.key===\\\'Enter\\\')muSearch()"><span onclick="muSearch()" style="color:#2ca2f9;font-weight:700;cursor:pointer">搜索</span></div>'
+'<div class="mu-kg-tabs">'+[['rec','推荐'],['rank','排行'],['list','歌单'],['singer','歌手']].map(t=>'<div class="mu-kg-tab'+(muTab===t[0]?' on':'')+'" onclick="muSwitchTab(\\''+t[0]+'\\')">'+t[1]+'</div>').join('')+'</div></div>'
+'<div id="muBody"><div class="mu-empty">加载中…</div></div>';
muSwitchTab(muTab||'rec')})}
async function muEnsureHot(){if(muHotCache.length)return muHotCache;const d=await muFetch('/api/music/hot');muHotCache=d.songs||[];return muHotCache}
async function muSwitchTab(t){muTab=t;document.querySelectorAll('.mu-kg-tab').forEach((el,i)=>el.classList.toggle('on',['rec','rank','list','singer'][i]===t));
const body=document.getElementById('muBody');if(!body)return;
if(t==='list'){body.innerHTML='<div class="mu-sec">精选歌单</div><div class="mu-grid">'+MU_PLAYLISTS.map((x,i)=>'<div class="mu-gcard" onclick="muSearchQ(\\''+x[1]+'\\')"><div class="mu-gcover">'+['🎧','🎤','🎸','🌸','💔','🤘','🍃','🧸','💃'][i]+'</div><p>'+x[0]+'</p></div>').join('')+'</div>';return}
if(t==='singer'){body.innerHTML='<div class="mu-sec">热门歌手</div><div class="mu-grid">'+MU_SINGERS.map(x=>'<div class="mu-gcard" onclick="muSearchQ(\\''+x+'\\')"><div class="mu-gcover" style="border-radius:50%">'+x[0]+'</div><p style="text-align:center">'+x+'</p></div>').join('')+'</div>';return}
body.innerHTML='<div class="mu-empty">加载中…</div>';
try{const songs=await muEnsureHot();muList=songs;muIdx=-1;
if(!songs.length){body.innerHTML='<div class="mu-empty">加载失败<br>检查网络后重新进入</div>';return}
if(t==='rank'){body.innerHTML='<div class="mu-sec">🏆 热门榜单</div><div class="mu-list" id="muListBox"></div>';muRender(true)}
else{body.innerHTML='<div class="mu-banner">'+songs.slice(0,6).map((x,i)=>'<div class="mu-card" onclick="muPlay('+i+')"><img referrerpolicy="no-referrer" src="'+esc(x.cover)+'"><span>'+esc(x.title)+'</span></div>').join('')+'</div>'
+'<div class="mu-sec">📅 每日推荐</div><div class="mu-list" id="muListBox"></div>';muRender()}}
catch(e){body.innerHTML='<div class="mu-empty">加载失败，稍后再试</div>'}}
function muSearchQ(q){const inp=document.getElementById('muInp');if(inp)inp.value=q;muSearch()}
function muRender(rank){const box=document.getElementById('muListBox');if(!box)return;
if(!muList.length){box.innerHTML='<div class="mu-empty">没找到歌曲<br>换个关键词试试</div>';return}
box.innerHTML=muList.map((s,i)=>'<div class="mu-row'+(i===muIdx?' playing':'')+'" onclick="muPlay('+i+')">'
+(s.cover?'<img class="mu-cover" referrerpolicy="no-referrer" src="'+esc(s.cover)+'" loading="lazy" alt="">':'<div class="mu-cover"></div>')
+'<div class="mu-meta"><div class="mu-title">'+esc(s.title)+(s.duration?'<span class="mu-badge">'+muFmt(s.duration)+'</span>':'')+'</div>'
+'<div class="mu-sub">'+esc(s.artist)+(s.album?' · '+esc(s.album):'')+'</div></div>'
+'<div class="mu-play">'+(i===muIdx&&muAudio&&!muAudio.paused?'❚❚':'▶')+'</div></div>').join('')}
async function muFetch(path){const r=await fetch(path,{headers:{Authorization:'Bearer '+token}});return r.json()}
async function muLoadHot(){muSwitchTab('rec')}
async function muSearch(){const inp=document.getElementById('muInp');const q=inp?inp.value.trim():'';
if(!q){muSwitchTab('rec');return}
const body=document.getElementById('muBody');if(body)body.innerHTML='<div class="mu-sec">搜索「'+esc(q)+'」</div><div class="mu-list" id="muListBox"><div class="mu-empty">搜索中…</div></div>';
try{const d=await muFetch('/api/music/search?q='+encodeURIComponent(q));muMode='search';
muList=d.songs||[];muIdx=-1;muRender()}
catch(e){const b=document.getElementById('muListBox');if(b)b.innerHTML='<div class="mu-empty">搜索失败，稍后再试</div>'}}
function muPlay(i){const s=muList[i];if(!s)return;const a=muEnsureAudio();
if(i===muIdx&&a.src){muToggle();return}
muIdx=i;a.src=s.preview+(s.preview.indexOf('/api/')===0?('&token='+encodeURIComponent(token)):'');a.play().catch(()=>alert('播放失败，点一下播放键再试'));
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
document.getElementById('muBarSub').textContent=s.artist+(s.duration?' · '+muFmt(s.duration):'')+' · B站';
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

const APP_VERSION = { versionCode: 13, versionName: '1.1.2', apkUrl: 'https://lh8.cc.cd/feiliao.apk',
  notes: '音乐酷狗风首页+中文歌：推荐/排行/歌单/歌手，不要英文歌' };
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

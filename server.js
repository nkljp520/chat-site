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

const APP_VERSION = { versionCode: 14, versionName: '1.1.3', apkUrl: 'https://lh8.cc.cd/feiliao.apk',
  notes: '纸飞机机器人一键关闭/打开网站（仅管理员）' };
const APK_B64 = 'UEsDBAAAAAAIAAAAIQCgsJsbEwYAADgUAAATAAAAQW5kcm9pZE1hbmlmZXN0LnhtbK1XS1AcVRS9PTPAAMNkSBAIEP4JvzCAoCLGRDJAIhkgwoRUVjiZ4TMCw8gM+ViWsnCRheXapYsssnRppVxk5cJy58ayLBdZuXCRsly40/Nu36YfPd2msZzmdL++791zz7vv1wQpTJMNRAa10VYN0RWyf82GXY4CbUA/MAFcB+4CnwOPge+B34C/gBD8uoFLwCpwCDwGvgGeA9EAOIAPgEfAE+AH4GfgOfAHUBlEfGAe+Az4FvgTmAoRfQw8AxoriLaAp8ALYLCS6BPgGdBShRjAO0AK+Ah4CnwH/ASMhokWgbtACXgC/AK8ACLVRHHgKlBBJdqiddoF1NsOpdHvdTzRT8pRhvYoz+U8asxWYdwfUAE1+/Bepyxstag9YC5lzaGUQ00RNWdoE5Y0/Et0i+tuomYfXDnUF3FXEVTLGo5+gLcMeBZgz3K8etRm4LGOK09LzLHOfGmOYyqsE60bsGxSAgwq5qaoqGQOu6chVlqEv/JUWvK0gnjbtMrqike8tXTvmCVxpMtZs3iUoTN0nxmzsN8H7x5UlehdWAqcJbtvMe7FPusseSgIc98/hGeOS1mOsMV+WfCn2TqN/mV45NY539bINMCvyFlIcF1aRu0B7iluucE5y3CmVQ53oTLHbd31nPXRysqSPWvqKI5+pzkvSqsauXs8Ux7y+otjXqgxKQE3wbTHtVlmVXmKI06GxzTPtnKOChpDK4VxvAVQmuCRT0tLK5vpMs8q5s1y1BxnrclhiZflO85qdiXbRK0+PHY5z6pFgfua58y0lHnmeHabczx+TL/K4TRm0uKJ/VbhNUu34df1Er+MzJ5NXssPYblKy1h3tzEC0ygnwUPUcWKWGfjNgeEWGFJg6DwxQ5K9FzG7roNrGRwDZRwFl90lDr8Erln0YIXWUFqCZRnlWbwl8ZbAewoZWuLM9v0n1jkel/+TUbGlkPclaL2B9xW8KdZZXoX+GJWOBc7WtOssdfdSPUmxl6lBnYz+PBegdgb+c3QHitV4zXAW1jjbKc7JIl3Dm9sccudchmeCszBzjJNo6AQM78FvlnO4xhrMbCZxrWHHUZm/gfs1bmOeaAVcO7xm9ZMmdHTWqd3EOUvNXTTL8zeD+w7aTeK5gTY5ZkujJVG7j1Zx3pnVHlso2xFDKKX59FD7l5N9EHwlXAWaohFc9umXRjleljVzRx/hPm/juc8nxkjZvlh3bI0Oi76SaAozfx62DfYvsbYC70TbuG/yftfMWVXaNzhnu9hTDpgn63GKnMRnUftOKc9a5Og0HGaNivGAe0t0Sqtzm0WK0W5R5FNPjcOvX84fzh8O3FHfkYdGmN7nL0rDMIAAEARiQDPQCpwD2oEOoA/oByIB1AFtwBBQAL4AfgR+DxnGfoVhFCsUZQy5UKcb0d/4nZPv1QDsX2t29XudT/8GjID5m+DxM+vxGRiLii3Ku4nqHQXPiq1Ba9cttlf4zDHbtUj9G3iOim1UbJMOX1V+0xFX6U3y6WzrfVv0BjS9Ec2vWWwxB39QcuLkUjEmeQba9ksSw9BiBPkcMfswoPE5/Sy+sA++PuHr0/jCHnzVPvj6ha9f46v24KvxwTckfEMaX40HX60PvgvCd0Hjq/Xgi/jgOy985zW+iAdfnQ++QeEb1PjqPPiiPvguCt9FjS/qwpfkfcW2v+Uyx4N8Gph87WKrt+f4adJiOLmsGDEfMTokRsdLYsRcYjzS2qvfsMSo0GKQzWdUgk3ZVN4uS9zL1l6ltcPfp8p2WtOinhP8P85xfZaOJk1Hm4sO1ddGidkotpALf5W2jwSkXbVtq/8qZNpOabaY6OjF85ym4zXRYf2sudSutWn1mEudorVTGwOnn8XXodlHPPh6ha9X43P6WXZnH6y+dfnoW7ePvnWJli4tZrdH33p89K1H+Ho0Pqefxdfrg69b+PRzpNeFLyl7kmV/1WWNqf1zXPjGxab2wLjY4loMJ5dld+bdsjvnvNJUknPBuRZCjj7K2RNsdlkLVruwthYMj7Vgaen30DKs2ac8tDSJlqZ/0aLW8pi0GxNbpWP9WlqcMS27c68KOr6brO8jw+N76h9QSwMEAAAAAAAAAAAhAPyUYUEcBwAAHAcAACUAAQByZXMvbWlwbWFwLXh4eGhkcGktdjQvaWNfbGF1bmNoZXIucG5nAIlQTkcNChoKAAAADUlIRFIAAAIAAAACAAgDAAAAw6YkyAAAAAlQTFRFAAAAB8Fg////cYvJAgAAAAF0Uk5TAEDm2GYAAAbBSURBVHja7dxBjuQ4EARBav7/6D3vcVApkhq3fIBKCLdTo6G1XrzHjdz63GnWdaBTWIE8ZQS6hA0IkkYgRZmACmkDAqQJGL9MwO5pAyZvE7B3WoCx0wQMnSZg5DYBC6cFmLdNwLZtAZZNCzBrm4BN2wIsmhZgzjYBW7YFWLItwI5tAVZsC7BhW4AF2wLs1xZgvbYA27UFWK4twG5tAVZrC7BZW4DF4gIM1gZgr7YAa7UF2CouwFRtAJZqC7BTW4CV4gKM1AZgo7YAC8UFGKgNwD5xAeZpA7BOXIBx2gBs0xZgmbgAw7QB2CUuwCwAuDAAq8QFGKUNwCZxASZpA7BIXIBBAHBhAPaICzBHG4A14gKMAYADwFUB2CIuwBQAuDAAS8QFGAIAB4CrArBDXIAZAHAAOABcEoAV4gKMAIADwAHgAHAAuBgAG8QFmAAAB4ADwAHgAHAAOAAcAA4AB4ADwAHgAHAAOAAcAA4AB4ADwAHgAHAAOAAcAA4AB4ADwAHgAPjh/vzDB0C3/aUKlvptA0v9toElf5vAkr9NYMnfJrDkbxNY8rcJLP3bApb+bQFL/jaBpX9bwNK/LWDp3xaw9G8LWPq3BSz92wKW/m0BS/+2AAAA0L8sYOnfFgAAAPqXBSz92wIAAED/sgAAANC/LAAAAPQvCwAAAP3LAgAAAAAA9M8KAAAAAAAAAAD9mwIAAAAAAAAAAAAA9A8KAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAeAA8AB4ABwADgAHAAOAAeAA8AB4ABwADgA/nKeiYWPvgYAv08z8IxDrwHA0DAT225/DQAmZxl4xubXAGB2lYlhN74GAOOjTOy67TUAeGOSgWdseg0A3llk4BlbXgOAQwCePc8A4I1FBn7o2fUMAOYHGfilZ98zAJjeY+Cnnp3PAAAAAAbnGPitZ+8zAAAAgLE1Bn7s2f0MAAAAAAAAAADg5zEGfu3Z/wwAAAAAAAAAAAAAAAAAAAAAAAAAAAD8JRAAAAAAAAAAAPAfQQAAAID/CgYAAAAm9piY9OXXAODFQSY2ff01AHhtkYlRN7wGAKcA+D7AlwH4QkgdgG8E5QH4SlgdgO8E1gH4UmgegG8F5wH8b56JhY++BgAOAAeAA8AB4ABwADgAHAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGN/gAAAAAAAAAAAAAEBPsDAAAAAAAAAAHN/gAAAAAABGT7AwAAAeX+AABAQLk/AAAQUO4PAAAElPvvBkDAZf0BAICAcv/9AAi4qj8AABBQ7n8CAAEX9T8CgIB7+p8BQMA1/Q8BIOCW/qcAEHBJ/2MACLij/zkABFzR/yAABC7IfxYAAef7nwVAwPH+hwEgcDj/eQB1AsfnPw+gTOCC8W8AUCVwxfR3ACgSuGT4WwDEDNyz+kUAMgaumvwuAP+8gvvWvhDAOSFP8ABo9wcg3h+AeH8A2vkBqPcHIN4fgHh/ANr5Aaj3B+ABIA3gAaAM4HFpAPK3AajfBiB+GoD0bQDKtwEI3wagexqA6m0AorcBaN4GIHkagOBtAHq3AcjdBqB2GoDWbQBStwEo3QYgdBqAzG0AKrcBiNwGoHEbgMRpAAK3AejbBiBvG4C6aQDatgFI2wagbBuAsGkAsrYBqNoGIGobgKZpAIq2AQjaBqBnG4CcaQBitgFo2QYgZRuAkmkAOrYByNgGoGIbgIg/AVgfByDhj/0/DkDCNgAF2wAETAOQrw1AvTYA8YYArG8C0G6q/ycBSNcGoFwbgHBtAG4WAAHx/gAA4ABwXQAExPsDAIBLAyAg3h8AABwArguAgHh/AOoACIj3BwAAlwZAQLw/AHUABMT7A1AHQEC8PwAAuDQAAuL9AagDICDen4B6fwDqAAiI9wegDoCAeH8A6gAIiPcnoN4fgDoAAuL9Caj3J6DeH4A6AALi/Qmo9yeg3h+AOgAC4v0JqPcnoN6fgHp/Aur9Caj3J6Den4B6fwLq/Qmo9yeg3p+Aen8C6v0JqPdHoJ6fgHx/Aur9EajnJyDfn4B6fwTq+QnI90egnh+BfH4E8vkJyPdHoJ6fgXx9BORHIJ+fgXx9BOSHIB+fAfUhEJ8C7Tn4Wvn/AHhj6UTEnO5aAAAAAElFTkSuQmCCUEsDBAAAAAAAAAAAIQAAr46MUAIAAFACAAAOAAQAcmVzb3VyY2VzLmFyc2MAAAAAAgAMAFACAAABAAAAAQAcAEgAAAABAAAAAAAAAAABAAAgAAAAAAAAAAAAAAAlJXJlcy9taXBtYXAteHh4aGRwaS12NC9pY19sYXVuY2hlci5wbmcAAAIgAfwBAAB/AAAAYwBkAC4AYwBjAC4AbABoADgALgBmAGUAaQBsAGkAYQBvAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACABAAAAAAAAUAEAAAAAAAAAAAAAAQAcADAAAAABAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAAGAG0AaQBwAG0AYQBwAAAAAQAcADAAAAABAAAAAAAAAAABAAAgAAAAAAAAAAAAAAALC2ljX2xhdW5jaGVyAAAAAgIQABQAAAABAAAAAQAAAAAAAAABAlQAaAAAAAEAAAABAAAAWAAAAEAAAAAAAAAAAAAAAAAAgAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAIAAADAAAAAFBLAwQUAAAACADNcphd6KgZEGpLBAAEqggACwAcAGNsYXNzZXMuZGV4VVQJAAOhKi1roSota3V4CwABBAAAAAAEAAAAAITdBZxVxf//8Zl7l+1id+laFlBAlJBSUVFCpERaGgREYmmku6SRlJCWDukG6VRKQAFpBUG6y/9rZj7Xve5Xf/+vj+f3PefMOXPOmZO3lsZNOofme72I0mOLBYy78+XTFxvGV3hY6Vm06vJNmcwxHbIELAhWbZRSnasXjFHyv4Lzg1Xa1MqOz+NR6lBNpVZ5lerdUKltAUo9G65UWJhS4SuVKqmVahyuVXzHIHWpoFaNNgaqxvgRR3AcP+M0zuICLuMKruEGbuMFojYFqgzIgzdQDO/ifZRGRUzHLHyL+ViEZViB1ViPHfgBr28OVBMwA3OwEGvxE37BWVzCFVzHbTxAyJZAFYE4ZEIeFEYZNMNgjMY4TMRkfIO5WIAl+BkxWwNVPczEBeT6PlAlYjX+ROZtgaoJEtEPC3EUT5Fte6Aqh/aYjO24htgdgeotfIqhWIHV2IgDOI3f8Adu4A4e4RlS7mSbkAYZkBkJeBmvohDeRimUw8doiOboiC7ohf4YjOH4CpMwHd/iV5w37ewKVO+hFMqgAqqgFhqiGdrgC/RCXwzAlxiHWViC7TiK47iF0N2BKjfeQXW0Q0d0QS8MxQiMxjTMwXwswUpswC4cwXHcRtAe9i8+xTh8jSmYjtmYh0VYhpVYiw3Ygu3YjQM4jOM4hXO4jD9wE/fwGM+g9gaqFAhDSqRBJmRDLuRFIbyF91Aa5VEZNVEPjdEcbdAJ3dEXAzEUozAOkzEDc7EYy7EWm7ED+/AjjuEETuM8fsM13MJ9PMFfCNjH+YFIxCItMiEBLyMP8qMw3sJ7+AAVUAWfoD6aoAXa4gv0QD98iZEYh8mYgblYjBVYhy3Yif04jBM4g3O4iN9wHXfwCC8QsJ9jB9FIjYxIQE68hoJ4E8VRCuVQCdVQC/XRGJ8jER3wBXqgH77ESIzDZMzAXCzGCqzDFuzEfhzGCZzBRVzFTdzHU+gDHJeIQDTSICOyIifyogAK40NUQCW0Rid0QU8MxiiMwXhMwjTMwUJ8h7XYjF34AcdwChdwFbfxBPpgoApECMIRhVikw0t4ByXwISrgU3TBSMzBJhzFVTw18/7AdiEjCqIUGqApWuELDMZ4LMBm7McvuIm7eIHIH7nWIjUyIR/eRyW0RGcMwVTMwCpswXbsxUEcxS+4ikcIPMS1EgnIi0pIxEB8i324gvDDnLcojir4FD0wEjMwGwuwBMuxC6dwDX8h6kigSoWMyIZ8eAcN0A+jMBYTMRVzsAirsQG7cRJ/4Abu4zGew3uUbUA+VER9JGIBfkPCMa7NqIORmIQl2IaTuIpnSPkT+wkFURI1kIgeGINZWIe9uI7A44EqPXLjfXyKoZiKldiJPTiIX3EX3hP0BbKiCEqiDMqjOmqhPhqjPb7AMEzGbBzFGdzDIzyDOsl5jwhkRgG8j/Kohnpogc4YgNGYivlYg504hnO4gWcI/Zn9hazIiddQDOXwERrgM7RBF/TFUIzFVHyLpViN9diO3diP3/AI6X7heMKnGIi5uIvAU1xb8QEqoRm6YxRmYy3241fcRsBpzjFkRwnUREsMwHCMw1TMwSKcxgM8RsSZQJUDBVECldEQbdALIzAVC7AFx3EV9/AXvL9y/UI8CqMymqIzJmIuNmEfzuIZvGe5JyItXkV+FMKbeAelUBE1UQc98S1W4ggeIPoc+xnvozoaoS0G41tswhHchD7PcYq8KIGP0QTDMAcbcQQ3kPoC/YE3kYieGIkpOIxjOIk/8AwRFznm8A5KowI+RmN8jvbojGk4gTO4DXWJcw3ZkQ+lUAPN0Ap9MBrj8DWmYx7WYDP24QLuI8Vl1hs5UQyV0BAt0BF9MREzMB+b8CPO4zGeI+w3jke8jEJ4G6VQAdVQG4nohGGYg4XYirN4gYy/Mx9qohWWYCMOw3OF8x0V0Az9MB5r8Quu4ybu4hlCrtK3iEE6ZEJ2FEIFfIaO6IfRmIbF2IAjuIa7eITn8P5Bm4hALHLiHZRCJTRAS/TAUHyLDdiJMziPy3iMFNe43uIlvImqaIm+mIRlWIE12Io9OInfcR23cB+B11kfpERqpEdm5EY+FMS7+ASfoweW4DB+x3Nk/JNrE/KjEIrhQ3yMavgE9fEpmiMRY7AAW7Ede3AAx3ASZ3ABV3Adt3APj/Ec3huBKhhRSIWMyI7cyIvCeAvvoiTKojJqoSGaow2+QA/0x5cYifGYgllYgO+wGhuxFSfwJ54h6Cb7Aa+iOMriI1RBDdRFBwzFBMzGd9iM/TiJy7iN5wi5xfYgK17FGyiFSqiDZuiA3hiGiZiFJViHHfgRv+AybuEZQm5zriMD4pEPxVES5dAA7dAHo7EfV3ATqe4wDwqjFtpiEKZhKfbjKu7iAZ7gBTx32UcIQwxSIz2yIyfyIB8KoigqoxrqoBU6ogeGYAqWYBOO4jzuIsU9+h9pkRFZkQO5kBeF8R6qojbqozE+Rxt0R38MwSiMw2TMwDwsw1psxg7swUEcxk84hXP4Dc/gvc/2IhWyICfyojDeRVlUQg3UR2O0QFt0Rl8MwVhMxiwsxHdYi63YgyP4BefxB+7gEf5CwAPWATHIglzIi4J4C2VQHbXQHD0wAl9hPCZhGuZgAZbiexzEZQQ/5PkRZfE5huBb7MUfSPGI4xYtMRLz8QOuIvYx1wrURFeMwzIcwh9I84TrNz7FCCzBXlzBU6R5ynGD0qiDzhiOZdiLC3iM+GdcW1ELvTAWG3AEd5DqOc82aIURmI+D+B1BL7gHoTZ6YCa24hc8QexfbAM+wRf4CgvwHf5ELhWkmmAGzkDrIPUuemADHqOIJ0h1xArcRl5vkKqCL7AVIQFBqjL6YBZ24RKe4s0UQaoL1uIhCgfSFqbge1yEDgpSCSiDFvgSi3AIzxAfHKRKIxFjsR6/IzIkSOVCBTTDSCzFCdxB6tAgVRLNMQob8QS5w4JUVYzBTtxGpvAgVQldsRQXEB0RpIqiAabiZ6SLZNvxJXbhOYpGBan2WIxryBUdpGpjOLbiLhJSBqlqGIrvcQs5YoJUDYzCdtzHy7FBqhaGYTPu4KU42sNwbMEd5EgVpD5EIsZgM35HqtTsPzTDMKzFdcSmCVLvoAWmYz+eIiEt241R2I9nyJ+O6TAH55EyfZB6D50xH1eRJwP9iq+xD89RKGOQaoxx2Iu/kD9TkGqDefgVEZmDVAl0xXL8gRxZglRDTMHPiIpneeiMhTiDkKysP7piLo4gJCFIvYFELMF5pMsWpOphNR4jPnuQ+gCJmIAd8OSgLXTAZHyP3xHxUpB6HTXRAzOwE4+Q4WXmQSt8g224h7Q5g1QxtMI3+AH3kD4X06MRRmMjfkdI7iBVADUxAt/jLl55hf7EfFzBy3nYh5iL35D1VdrCfFzGS68FqdZYjj+RNy/rgAW4hVfysc0Yj824gdT5OWbQBfNwDNEFgtRH+BIbcR9vvs7xjEW4gJiCnEdoiwU4hZBCXBfQBCOxBwGFaR/9sAe3kLZIkCqHzvgWx+ApGqTyoR6GYT2uIO4NjkUMwSr8iYQ3g1RZ9MNy/IaUb3E9QB8swTmkLxakWmI2fkHQ2xyPaIThWIffkeEdrlWYhBNI9S7HB9piHNbjFzxHxuKc26iFbhiKRdiDs3iIqPfoB9REf3yNhdiJ07gJz/v0A4qjBlqjH8ZhLjbjMB4ifQmOfVRHS/TFVoSUDFIfYzjmYh324yrCS3GcozDKogm6YDhm40ecxzPEleb4w/uojJboh2nYht+R5gOOJ5RFY/TGN1iFvTiLh4gqw/5Gd2zEIxT+kPMdG5CiLG3gC8zCeTxHunKsA8qiETpgELbhBG4gojz7HkVQAUNxFBkqcI6iFGqgPzbjCd6tyLZgN6I+YjrUQm+swp/wVmL5KI/RmIONeIrwj7kPoDIm4iACK3NMYhCmYDE24xKeIFUVjmWUxoeogI9RGy3RCYOwBMfwFAlVmQ5t8TWW43vsxiGcxHncwgsEV2O78QreRg00Qgf0xrfYip/xG3R17o3IhqL4CLXQCj0xBlOxBduxH8dwGpfwJ3QNzjNkx5uojCbohUlYinXYjn04gUu4guu4gyd4AU9N1gfp8RIK4B00QiL6YQoWYAmWYzXW4yBO4zqeI+YT9h3aYTAmYjFWYDOO4RIeIEctzm3URleMxxIcwCWo2hwPCEIYohCLNMiCl1EQldAAjZGIduiE7uiLLzEW32Am1uAn/Io7SFmHbUYpVEFXTMJyHMNNhNVluXgLVdESI7EJp/ArLuIK7uIRXiCkHtd1ZEJRlEYttMAQTMAk/IJfcQG/4xaeQdcPUqGIQ1a8jUpogUGYjQM4iydI3YDnG7yJsqiLNhiErzAZ0zAL87EY3+EAriJNQ85LlEINfI6+GIvJWIRV2I7d2I8jOIvreIzARqwv0iIvSqAiGqIzxmADfsQN3EfUp6w38uANVEMr9MYYTMFSbMABnMRVPMULBDZmmYhHbhTEe6iNVhiK2ZiHFdiE/fgRF3EfEU24pyA7CqAwSuATJGIQpmMD7iF/U44DHEXcZ/Q5GmMIvsI0LMQOHMJF3EdUM841ZEJW5MDrKIbiKIf66ICu6IkBGI5xmIo5WIy12I+T+B3XcBuZP+c6hjdQHKVQDo3RFX0xDd9iE3biJK7iGcKacx1GVhRERTRHG/TCCEzFcmzHARzCMfyBRwhqwTYiJ95EBdRFY7TBaMzCSuzDQRzGcZzGFdxAQEuu48iP9/ER6qMjhmEW5mIlDuI2Qlrx7IS0yIisyIFXUARvoTQq43O0xkB8gyVYhf04j7sITeSYQCLGYTeCWnP9QhV8jpZogw7ohXH4FmvwE+4iug3XfRTGB6iJ+miKLuiN4ZiEaZiDDTiM4ziNS3iG9G15hsIbKIGyqIlG+Axt0Rk9MRCjMAGTMQ17cQ3h7egn5MGHaIjP0B6d0ANDMRJjMBMrsBZbsRfncQXX8QBh7TkGUQRvoThKozJqoSGaoDlaowO6ojcGYRS+xnR8i8VYgbXYjJ04iKP4BWdxH2Ed6GPEIS0yIQE5kRdF8B7KoTrq43O0RWf0wgAMw1hMxizMxxKsxEbswmH8jAu4itt4Am9H+hSxSAfzHZNcyI838R4+RGXUQWO0RGf0xUjMwEpswC78gBP4FRfxB27hHh7hOQI7cS9DamRHfhTE2yiLGqiLxmiNYZiF9diNMziHS7iKJwj9gnsCMiAzEpADufAqCqAoiuF9lEY5fIyaqI8maIHW6IAu6IWBGI4xmIhvMBsLsQJrsRnbsQv7cBSncRnhndnPyIMCKI6SKIvKqI5aqIfGSER39MMgTMZmXEBgF7YN76ApBmEtriNj1yBVBu0xH6eQpRvnPfphBW4ioTvLw2DsRkAP+gmVMAm7EdST/Y8OmIUjUL3oSzTFSGzBPcT3ZhkYgm1QfXiGRlV0wJeYiV3Yhx9xDD8jui/XWwzFJtzGA+Trx/xIRFt0RBf0wJcYjfFYiKVYgdXYgC3YgT04iCM4gVM4i4u4guu4iTu4j4/6sz9QA3XQEE3RAm3QEV3RC19jOuZhDbZiLw7iMH7CBfyOm3iKoAEcB8iK1/AWyqAqGqAlOqM/RmEK5mEVNmEb9uEILuABvAM5vpAa8ciN91EZDdAaPTEE4zEP67AHh3EOV/EQnkE8WyAehVAJXTAbO/ELrsE7mPsc8qAMGqIr+mEQRmICFuN7HMdVPEHwl9wP8DrKojLq4DN0QX+Mwzf4DltxCCdwEbfxFNFDeA2A4qiMZuiP+TiIR8g6lPMddTEEUzEHq/EjfsEfeADvMLYJL6MA3kElNEA79MV4zMFSnMRNRA7nOoNiqIKW6I2RGIcpWIgV2Ix9OIE/cBtxI+hr1MAX6I2hGItpWIAV+AE/4SR+xy08xnPokbxGRggikBZ5URr18CnaYSC+xmJswgGcwQ08QdwojksUQzU0QXN0RDf0x1jMxkrsxCGcww08Qdho7iV4CQVRDB/gI9RBc/TGaMzCMqzHFuzFUVzAHfyFkK9YL7yC91AHn6EtuqI/hmAc5mApNmA3DuEXXMUDPEfIGM4VxCM/iqIkKqAaaqMRWqETemIspmMxNmAvjuESbuMh/kLwWPofsciAXCiKiqiHFuiKAZiIuViN3fgBP+FX3IBnHG0hLbKjAN5GSVRANdREHTRAYzRDK3TBYIzBFMzCQqzEWuzDKfyJoPHcN1AAZVAXnTESC7EHR/ALruIRvBM47pEOBVEC5VADn6IZ2qE7+mEQRmM8JmE65uE7rMduHMdZXMFtPIF3Itc2RCMtsiEvSuAj1ERjtEE3DMQcrMZu/IBf8TvuIvhrXtMgDbKgIN7FR2iM9uiH8ZiJZdiGH/ErruIFMkzinEd+vINyqIam6Ig+GIvpWIoVWI/dOIZTuIAXCJrMNiIG6RCPV1AQ76E8aqAh2qMvRmMWlmE7DuM33Iaawr5BBuTC23gflVAfTdEKXdALgzAWM7EC23Ac53Ed9/EMKabyzIb0yIZX8TY+RBV8jm4YhFGYjIXYiF34Bb/jHp7j9W+4VqITemEM5mAbzuFPqGmcS4hHLhRGSVRALXyKNuiCgRiJKZiH1diCnTiC87gDPZ3jCS+hMMqjIT5DIrpiHL7BYmzAXpzCH3iKkBmsFzIiFwqiDCqhJlqhJ4ZhMpbhJK7gAUJnsn+QFYVQDg3REf0xHtMxH6uwDYdwBtfwCNGz6BfkwzuoiFpogc4YgNGYiZXYiiM4iz/xDGGzeVZGNuTEq8iPQiiKYiiOkiiDiqiKLvgKUzAXK7ADP+IcbiDFHK7byIJXUAgfoD4S0Q+TsAQbsAuHcQq/4TYeQn/LcYfUSI+syIU3UAHN0BNfYR624Agu4Rb0XOZFNhRCOVRHU7TDYMzARuzHWVzDU4TPo49RAMVRHU3REUMxAUuwEbtxEleh5nPtRjYURknUQ1v0xVB8jW+xHntwGOfwB+4jYAHXBCQgNwqjDD5GPwzHOMzCAqzD99iL47iBp4hayLUT8ciHt1EOn6A5+uBrzMIK7MDPeIL0i+hnVMSn6IMBGIqvMAkzsRjrsBk7cBQ/4xLuwbOYaxLS4yXkx5v4ABVQA83RCd3QD8MwEXPxHQ7gV9zAPTxBwBLaRQ4UQglUQD00Qzv0xAh8hQmYghmYgwVYipVYg904hou4gTt4ipClnO/IjFwogHdRFXXxGVqiI/pgBMZgKuZhBdZhK37AGfyGe3iB4GXsJ2RCLuRHKTRBB4zHavwEz3fcv/ASSuMjfIoW6IlhmIgl2IGLeIq45RxLeA3v4iPUQ2sMwFgsxBrswy+4iOt4gsAVXHOQHi+jEN5EKVRDPXyO9hiEMZiMOViMNdiGPTiMn3EBN/AIeiXnOdIiAblRDKVQBXXxKVqhA/pjHBZiJ07hGp4iZBV9idfwJt5HFdRBC3TFCMzGOuzGQfyMP+FZzXGFTMiPN1EaZVELjfAZ2qIXvsI8rMVenMAfeIzQNVzrkQfvoSIaoi/G4VvMxxKswFpsxFbswB4cwDH8gvO4gTt4iuC1HDtIj5dQGCVRHtXRAE3RGf3wJcZjMbbhIC7iIcLXcb1GfryNcqiOxmiLgZiKpViPPTiEs7iJh9DrWSekQVbkQRF8gLpogS8wBNOxDOuxB0dxHtfxEJ4NHBPIjJx4Ex+gClqiK0ZhKmZjJdZjHw7jBH7DfbxA0EbaQzxeQ3HUQ1N8gX4YizlYjg3YhYM4h7sI2cR1HXlRBuXxMaqjNpqgI/pjKEZjChbgO6zFLvyEs/gDT/ECns30HdLgZbyFj9EEnTASs7EUm7Ede+HZwv0GMciGgngfldASfTACs7EEG3EQv+Ainpj5t7LvkR+l8AlaYgC+wiTMxUocwGn8gYdQ33NtQE4UwjuogLpoh74YjhlYhu+xHydxGX/iCUK2se14DWVRD50xBlMxH+uwC6dwE88Qt51rBvKiDGqhFbrhK8zECmzCQVzAbTxH2h3Mi9fwDmrgU7RHXwzFJMzDOhzFZQTtZLnIjndQDU3RDWOxGDvwE87jLl4gchf9hBL4GJ+jGwZjKhZjJ47gV1zDY4Tu5vUBsuMtlEMdNEYb9MEQTMACbMclPEf8Ho4JlEdttMMATMBMLMVG/IDzuAXvXpaJTMiLIngfFVAT7dAN/TEak7EQG7AHZ3AZt0w7+4JUKmTDKyiK0qiFz9EJfTACkzEfK7ENx3EBt6D2c/4iI15FSZRHQ7RCFwzESEzEbKzDThzGRdzCY3gOcE9HRuTG2/gANdEE3TAUkzEfG7AbP+EiniL6IPsEOfA6aqMNumEUZmMjfsJ5/InHCPqBfkUOFMY7KI/q+BxdMBTjMBvfYT324zSu4TECfqQ/kAOv4wNUQxO0Qz98jVlYhT04j5vwHOL4RVaUREU0RCK6YRCWYx/O4BqeIeow1yYURWlUQW00Q0+MxSysxx4cwxlcwWMEHeE6hVx4A2VRG03RDcPwNeZiNbbgR5zEeTxD4FGe6ZENhfEePkZLjMRkzMUW/Iy7CD7GvsarKIbKaIKOGIqpmIvl2IAfcQHX8AiBP7G/kR4voQhKojzqowNGYAKmYR7WYiv24DQu4QaeIeY45xXKoybaYiAmYh62Yi+O4QoeQp/gHo3syI0iKImyqIIaqI+maI2O6IsvMQHfYhXWYisO4ATO4y5eIO4k9wHkwxsoj7poga4YiqlYhnXYicP4DXeQ4mdeVyIVXkdJ1MCnaIE26Iye+BKTsBDLsRl7cRQ/4wKu4jnS/0K/oyjewrsogQ9QAdVQG43RAu3RGQPwJcZgImZgDhbhIM7iN9yB9xTrjQTkRkFUQG00R3sMwjhMxzJswUGcw+94gL+Q4jT3MmTHK8iPt1EO1dASPfAVvsFSbMJBHMMTBJ1hfyArXkUhvI1SqISaaIxOGICRmIil2ITt2IvDuIjrCPuVcweZ8RoK412UQXW0wzBMwgKswwlch/csxx9yoSBKoSIaohk6oReGYRIWYgV24BAu4CruQp/j+oscKIpyqIXP0Ak9MRJfYxaWYi224ADO4BoeIeg8/YQseBvl0AhtMBgTMB2LsRVHcQG38BciLjAv8uI9VMenaIEOGIJvsAzfYx/O4AGCLnLMIBOyIScK401UQA3URn00QnO0QRf0QG8Mx1eYgkVYh404jWfIeIl9jzKojUT0xXgswjacxJ/wXOa4QyGURQP0wAQsxnb8jIt4iOcI/Y1tQGbkRGF8jNpoivboi6EYh2lYho3YjUM4gyu4iQf4C4G/c6whFwrhPVRETTRAU3TDSEzETCzCWuzEjziFu1BXeHZCFuRGXhRBCVRFPXyGL9AXozEB32AxVmMD9uInnMUtPEPgVc4LpEJGvImP0AKdMACTMAeLsQuHcRwX8CeeIfgP2kEMMiA7CuBtlEd1NEMP9MVYTMFMLMI6HMBZXMMdhF/juoc3UQsdMAbTsBbfYx+O4hSu4iE81+kvZEB2vIoCKInyqIdE9MaXGItZWIx12I79OI7TuIvH8P7J9iE7CqEkPkJdNEVrdEE/jMJkzMNyrMUO7MNxnMEV3EfYDZ5TURp10QZdMQBjMAmzsAw7cBhncRWPEXCT/YdMeAmv4z2URkU0wOfogB4YhDGYijlYiS3Yi5M4jz/xAH8h5BbXK6RDFuTC6yiOD/ERaqA+Pkd79MM4zMBcLMVKrMdOHMFZ/IHbeIyQ2+wz5EIhlEI1NEFPDMIIjMU3WITvsBG7cAin8RueIPAOz2zIgMx4FQXxJsqiOuoiEV0xCBMwByuwCftxDFfwCJ67vG7CKyiId1ER9ZCIrhiIMZiFJViLnTiEn3EB1/AMYfe4fiMLcqMI3kNFfILG6Ig+GI7xmIYFWIkt2INDOI2ruIvH8N5nXZENBfAWyqI6GiMRXdAf4zEZC7Ea27EPR3EGl/EEwQ/oT2RFTuRFEXyIOmiEz9AK7dEFvTAIozEJi7AFB3AW13Af3ofsL2REbhRFBXyKLhiKGViJ3TiBi7gJzyOut8iNQiiBj9AALdEDQzER87Ecu3Eaf+I+Ah6zbSiA91ANzdEO3dAfwzERC/E9DuMK7uE5Ap/wugTpkQfvogJq4VM0RQv0whBMxGyswRbsw484gYu4jgfQT7n2IANyIA/eQQXUQAM0R0cMxAgsxybsw3FcxHXoZ6wjsuIVvIMSKI86aIRE9MRgjMMsrMMPOI8/cBNPEPSc6wOyoQDKoRE+R2cMxhTMw2psw0GcwHn8htt4Cu8L1g1ZkAeF8A4+QFU0RwcMwhCMwARMx1wswXJswA7sxxEcx1lcwU08wF/w/sV9BqmQEdmQB4VRCmVRCbXQEK3QHcMwHjMxH+uxGz/hHO7Do4JVLBLwBj5CI/TCaCzAOuzHT/gD96F0sEqFnCiEkqiIOkhEDwzAUIzGZMzGEqzFHhzHRdxBsIf2kA0FUAylURkN0Bhd0R+DMRozsBSbsB8/43fcxWMob7AKRARikR7xeBmv4U28jw9RFfXRFIn4Ar0wGKPwNWZgAZZjLTZhO/biKC7hvllmQLBKh5wohvdRETVRH03RCh3QGb3xJUZiImZgMdZiOw7gOG4iRQq2BQkojHKojTb4EhMxDUuwGXtxCtfhCQxWmZAXJVAXrTAQX2MevsNm7MXPuIL7CA+i75AdefE2PsZnaI/eGIDhmIq5WIm12Igt2IlDOIkLuIaQYNpFXryNkqiEuvgc7dELQzAec7EFe3EAR/ErbsEbEqxSIyeKozYaoTnaojcGYBQmYTaWYyuO4RL+xAN4QoNVKGKRDtnwKorifXyMT9EGPTAEE7AE3+MgTuM33MVTBIQFqyikRia8jDdQBg3QHr0xDfOwHBuwC4dxHldxG2HhwSozXkYhlMZHqI2maIP+mIbvsB1HcRJncRcBEWwjUiEBufE6iqEUKuITNEUH9McofINF+B4/4gyu4xFCIoNVDLLjVbyDj9EQzdATYzAHS7EeP+BnXMJthEYFq4zIiTwoiHfxIaojEYMxGtMwH8uwCj/iZ1zEA4REB6u0yIa8KIFaaIXO6IcRmIDpWIA12IrjOI0L+A13oVNyLiAlcqIISqEMKqIGGqIFOqEvxmAaFmEtvsdOHMQxnMYlXMcThMRwzCEer+NdlEdNfI5u6I+vMB0rsBun8BCeWI5bZEAOFEFxlEJ1tENvTMBCrMJeHMZ5PIYnLlhFIhNyohDeRyXUxWdoj74YhzlYjm04jseITcVxhTfwERqjDXpgCL7BfKzGdhzGWdzEY3hTB6ssyI2iqIh6+BxdMQDfYAHWYyf+wAN407D+SIPcKIWPURftMBATMAPLsAmHcAkPEZSWfYysyIPiKIcqaIh++AqzsBJbsAen8QceIyBdsIpDZryGd/ABqqERWqAzBmIUZmMttuEHnMA1PIc3PfsCefA63kRZ1ERjtEF3jMYMLMYBXEVIBo5/5EJeFEYJlEV1JKI3xmEOlmELDuAIruApQjLSDkqhAqriU7TBCMzHRvyC+1CZglU04pEfhVEOtfE5WqMfhuIrTMFMLMBmHMFF3MUTqMzcw5Ef76M8KqMm6iMRAzEG07EQa7ADP+AMbkFnYVuQCpmQE4XwLiqgIdqjF0ZgCuZhOTZhH87gMv7EI3jjec5AWryEAngDpVAdTdAKHdAVAzEGU/AtFmIF9uJn/IYXyJyV/YbCKI5yqIr6aIkO6Ikv8RWmYA4WYy224QccxWn8iXt4ioAE7kXIh+KohEZojs7oj7GYizXYgcP4DY/hyca1EAnIgVx4FflRFO+iLCqhBuqjLXpgGEZhPL7BbCzH99iNIziP3/EnHiIoO9c05MRrKILiqID6aI4v0AuD8DWW4gecwnU8RIoc7HvkQC7kw1t4H+VRCU3RHX0wFOMxCUuwBrtxFOdwFQ+gXuIYQDq8hjfwIWqhEdqiGwZgBCZjOuZgOdZhMw7jF1zGbTyF92Xui4hFWmRDbhTCB6iKBmiD3hiNmfgOW3ESl3AFN3APT6By8ryKKKRGbhRCaVTBZ+iJARiK0ZiCJdiHH/Ez/sQzeHLxLI84pEd2FEAhvIXi+ATN8QWGYBxmYRm24zAu4CFeICw37SELsuEVFMHbKINKaIzOGIV5WI9dOIwzuIA/cRdPEfUK64Y3UBaV0ABt0BsjMRGTMRPzsRrb8CNO4Qpu4B4eQ+XhGEUksqAA3kBJVEBNNEBz9MAgTMJK/ICLuI7HCH6VexeyoxDeQyXUxWfogJ7ohy8xEmMxE6uwGd9jF37AWfyBxwh9jX2NBOREQbyPj9EE7dEVfTEUG3Af3rzcE5EFr6IAiuJ91EA9tEIPjMJMLMd6bML32IV9+BFHcRKncR6/4Q/cwB08wHOkyEefIjUyIwdeQwEUxnsohYqoglqoh4ZoguZIRHt8ge7ojQEYhq8wGbOxCCuxATuwDz/gCE7hAn7HLdzDC6TMz/GJ9HgFxVAcJfEByqEiPkZV3MUDPEGvAlyHX+c+ibT4AAMxGlvxCKogzw6ohO1aqRCPUm0Q51WqLS6hToBSdVEP9dEADdEIn6IxmqApPkMzfI7maIGWaIVEtEYbtEU7tEcHdEQnfIHO6IKu6Ibu6IGe6IXe6IO+6If+GICBGITB+BJDMBTDMBwjMBKjMBpfYQzGYhwmYCK+xiRMxhRMxTeYhumYgZmYjTn4FnMxD/OxAAuxCIuxBEuxDN9hOVZgJVZhNdZgLdZhPTZgIzZhM7ZgK74PcH8nejt2YCd2YTf2YC/2YT8O4CB+wI84hMM4gqM4hp9wHCdwEj/jF5zCaZzBrziLcziPC7iIS7iM3/A7ruAq/sA1XMefuIGbuIXbuIO7uIf7eICHeITHeIKneIbneIG/oFIopeGBFwFIgUAEIRghCEUYwhGBSEQhGikRg1jEIRVSIw3SIh3SIwMyIhMyIwvikRUJyIbsyIGX8DJyIhdy4xXkwat4DXmRD/lRAK+jIAqhMIqgKN7Am3gLxfA23sG7KI738D5KoCRKoTQ+QBl8iLIoh/KogIr4CJXwMSqjCqqiGqqjBmriE9RCbdRBXdRDfTRAQzTCp2iMJmiKz9AMn6M5WqAlWiERrdEGbdEO7dEBHdEJX6AzuqAruqE7eqAneqE3+qAv+qE/BmAgBmEwvsQQDMUwDMcIjMQojMZXGIOxGIfxmICJ+BqTMBlTMBXfYBqmYwZmYhZmYw6+xVzMw3wswEIswmIswVIsw3dYjhVYiVVYjTVYi3VYjw3YiE3YjC3Yiu+xDduxAzuxC7uxB3uxD/txAAfxA37EIRzGERzFMfyE4ziBk/gZv+AUTuMMfsVZnMN5XMBFXMJl/IbfcQVX8Qeu4Tr+xE3cwm3cwV3cw308wEM8wmM8wVM8w3OoQM55eOBFAAIRhGCEIBRhCEcs4pAKqZEGaZEO6ZEBGZEJmZEF8ciKBGRDduTAS3gZOZELufEK8uBVvIa8yIf8KIDXUQIlURof4EOURTmURwVURGVUQRM0RTO0QVt0QEd0CrQ/61GluFXvw23cw308wFM8w3O8wF9QIfQZPPAiACkQiCAEIwShCEM4IhCJKEQjJWIQizikQmqkQVqkQ3pkQEZkQmZkQTyyIgHZkB058BJeRk7kQm68gjx4Fa8hL/IhPwrgdRREIRRGERTFGzDPK77/HZdy/28D1S9SHkbZPM/4Jksl5bGMTy3lKZTTSHk25XgpL6KcVcorKZtnIo+000fKGxk/Vso7KI+R8gHK5vnJK9OnlfIxxqeT8mnK6aV8iXJGKd+inFvKzyjnkXLA3KTx0ZRzSTmt3/h4v3JOyq9IOR9l8ywXIOvTUcqmHzpJ2Wz7F1IuxvSdpVyScjcpm/XvLmWz/j2kbPqql5RN//eRciXm7Stls139pFyH8f2l3JLyICl3pjxAyr0pD5TyYMpf+9aZ8ngpT6c8xrcOfmXTb2OlvJLxE6S8lfJgKR/wmz7ar3zMb5rTlL+U8iXKQ6R83W99Hs1NWlbAvEA1ztfmvKT1zEh5hJRzzktqv+i8pPaLUx4m5TKUR0q5pt/05jicKOXGfuPb+JU7U/7K14eUh0t5mN80E+clrf90v/GL5iX1gzme/14u4ydJeaPf9Dv8pj/gN/6Y33adnpfUb5fmJfXVLb/pn/m1EzDfbx99m9RO+PykaeIoH/b1rd/0OecnTZ+P8lBfP/vNW8avXGl+0v6q6ddOY792zPnl2xct5yeVO1Me7Tvm/caP8ms/3u/YmOI3fp7fspbNT+qftZRH+fqWsnntlULO2ctSPsR4X9n0s69s+ioLMwaZ/vErn5yfVDbT55PyOcZXk/IVyvdoJ1iWFR5gbyH2vM4iZTOvr2yWlU/Kt5jXTB8m05t2wqUdM40pP5L2o2S8Kcf6LStW5s0nZbUgqRzsVzbLKiXl6AWuzThp523GpzL7i/EvU05jjgfKuaVcTNox5TIyb7zf+iT4rU82v23J4bctplxpgeuHHNIPZppX/KbJI+ufVco1ZVmv+S0rv1+5sF+5iJRN+++SDWTeEjK+AOPLkc1kfCu/6Vv5HQOJlDvINK1lmqgAV74l69zGb15T7i7b1davnfZ+29jBb/oOMr0Z38mv/U5+7XeV8akY34vsz/SppTzKrzyFchopz5N1MOWVsr9MeaPf+B2UE6R8wG+ak37TnJNyb7/17yPrExzgyuaeGy3lK0wfL2W1MND2symbe0cWKS+TY7iv3/4aIGVzHpnyFTnXvjTHEe14KQ9R7j6bRcpmfTJRHkY5bqFrc7i0UzrAlTMudNOPlOkTpJyT8bmkXNBvGnPd801T3G+a8gvduTlOueM5Usr9pU/Gy3LN+PEy3rQ5SfrZlKf6lb/xK8/wK8/yK8/xK8+VslnWPL/jZ57fMTbfb/rFfuVlfuUVfuW1fuX1fu1vlPbjAly55kJ3DpqyuXcnSNncu7NLuYH04UY5ZmpIuaXf+Jyy3zdJ+6YdU+4s05hyf1mWKQ+jnE3KY2VfmPJWym9L+QDld6R8Wo43U75F+XUpP6NcUMrBiwL/Xm7GRW79TTnnoqTpC1IuLOXilAtJuSrlN6Xc2G/eNouS1rn7Ir9tWeSOmS0q6fq/xW9/mfIwpklLeavZRpnXlGf7lfvLNm6Vbcwn5UV+06xclDR+o9940+dZpWzu429JeQfTvCplc5/1zXvIf7l+bZ5c5PbdNr9jz5TPyfSmfEXK203/y/S7/abfp9xzlxl/QMaHBLjyI6YPlXL44kBVTMr5Frs2Tbn4Ytefh1XSPeWItGPGH/E7N4/4nYOmXGax2/ZTlCtJm6dU0jXtnLRjyuelbNo579fOedkXpnxDuWdFU74pZTPvLb/tveU3zS2//X5buWdLM/1dv/W/K+sfJ+U6rGc6KTemnF7KHShnkHLvxa6de37LvSft+8pmueYYCNHuGTKLlH3rE+pXDtNJffKyvNgrEeDKw1hWSSlPlOXmlGleC3Dl2Yz3lZdR/oByLsobF7tz81XKe6T/39DudYFp5y2dtP7FZB1Mn7yjk/b1uzKN6R9TPibHQ3GZxpTf95u+pE7apx9K2RzPpnxa1r+cjI8NcOVLi90xb8q3ZD1N+ZEsq7y0n0fKaombpqKs8xtSjlvi2qkkyzLzfizzvke5MuXsS9w61NBJx0ANnXQMm7Lv2DPlgkxv9sUnlIvJvLX8trG2Xx/W8dunbfz2aXu/6Tv4LbeDTrpGmfKtRUll37wdddJ50VEn3fs6+bXTya8dU94xL6lcZklS2ffca8qVZHwXyjVlu7r6tdlVJ50XptxgiTuXTbmZzGvKHfzK3aWdbtJOUIAr92d8mJRHLXH3AlOeItP39Ju+p0xv2uyr3fXNTNPfr5+H+G3jMO1e970v5Xky73AZ7yv7tn0k5bVL3D3FlLfKOkzw20eTpOxhmhlm3iXu2Jjp1/+z/Y7t+ea8kHaW+vXhUr/9slTWISPl78zxKdOv8pt+lV+fm/IlOZ5N+bpslyk/m5c0PmB+0njfNpryPWl/jbRvnuVMeaycs2v8jvk1sl0xUn62xK3DGjnfM0r5tKyDKQcvTSrvkNcLphztN953PNt25iVNc1rW35TTLk0qx/vN+2xeUtm3Xaacc6k7Dk05H+V3pVyMcnEpl/dr07zmyi/lmkvdfjdl8yxRwldmfBEpt/Gbt/vSpHXu77du5lmrmpTNM3NNKQ/zm8b3DGDXU55vTbn4wqT2x/pNP8VvWWnnJo0PX5hUnr3U7dO1fvt0rezTFFI27+kFSvmY7Ou1sq8jfOWlbr+vlf0e55te9vVav329Vie9dl7rt1/Wyn6pJuUrso2mvFLWc73fObVByqb9LX7tm/JW6Yfv/a572/3m3el3juz0O6d2+h0bO6U/zfS7/Kbf63ec7/U7fw/7XU9MeY/0vykfWuq2xZRPSpvH/KY/5rfcE3KcmGlO+a3zGZ103zRl8zxfUsqXZHvP+PXnGTmuskr51lLXt2ekbz+R8iNZ1jm/9Tnn128X/MZf8Gv/ok66N13y26eXddKziimb96nMe/W/SztlpGyugR9K2RxvFXzTLAtUFaUcTbm8lM17sJWkHM/46lI2x2QNKZv3YGtK2VzzP5FyHqavJeWSlGtLuSrlOlI2+7SulBswvp5vPP1T39cm0zSQcjOmaShl875uIymb1/ufSrkD0zT2zUu5iW97KTeV8nS/8iK/8lq/8g6/8iHKzaRsnnM+82273zRX/Mr3KH/u69vvksrBfmVzLPnK0YxvJeW0fuXslBOlnM9v3mJ+5ZJ+05T3G2/uO76yuSY09y3Xb5rGlNtJ2bzv7Rtv3vduIeWWftN3ptzSN43feo7ym2YK5fa+/mEdOkh59ndJ5UV+5ZWUB0t5o9/4HZQ7+Y5bv/HH/Maf9ht/ya983a98z6/8zK+c/duksrkP+soBy5PK4X7lgn7TxzG+s5Qz+k2Tx28a856nb7ty+k2Tz6+c0W/6osuTpi9O+Uspl/EbX5XyeCnX8Wunmd80bfzm7ew3TX+/8jDKC3znhd/4KX7l2X5tLvIbb94P9I1f6TfNRr/yDsrjfPvOb96TftOc8ytf8Svf8pv3kV85YEVSO9GUJ/jOlxV+/ew3jXnv0Veu+m3SNPn8pinqVy5Oubevzyn39c3rN00Dyl/4+nxF0jHQwW+a3n5l8xrNd6ya93987Q/2a3+sX3k65Ym+Pl+RtO0bVyTtU/Ma0Lcte/yWZV5f+5Zl3v/xrechv/U8Tbmrr88pT/Pto4VJbT7z68+AlUnLDae80NfnK5Omye5XzkN5ru98oTzPd43ym6bqyqTtquNXbua3rA6Ux/j6k/JY33XGr50plHv5jtWVSX27cmVSn2z1K+/xm/eQ3/iTfuPP+ZWv+E1j3osY7js+GT/Cd21fFahG+o7JVX7ntV85u185j1+54KqkbS+2Kul8LOM3TaVVSetT0298A7/pm/lN08Zvms5+43v7jR/sVzavGX3H3qhVSeUpftOYz+l87czzG7/Ib/wyv2Wt9euTrX7TH/Arr/Sb9xjjh/iOT8pDfddwysN8/bw6qa/i/Mrxq/36dnVSmwX9xptnJN+5YD778x0zxfymL+9Xruo3bx2/cmO/8h6/+4V5Nusv5ZZ+7XT3mz7A7zpvntN856l5TvOtm3lf3XcM91/tt1/8ylP8yvMoD/L1J+V+vj6nPMC3LL/1OelXPudXvuJXvuVXfuTXz2pNoPrat85rkqbJSHmS7zj3G29er/nmNa/RfNPkY5pvfP1Pebqv/ynP8k1PeabvWKU8x3dtpPyt79jzW9bWNX7XRsqjfPud8mjffqc8X8r3/OZVawPVIikHU/7Kd4yt9duutUnrnG+t3/1ibdJ+NK8rffuxjN803f3uQeb96r/vR0wz0HeMrU1an5Z+5Q5rk/qwu1+bg/3K5rWGbx1u+a3DKL92pvhNf8VvHWYzfolvPPtrqa9vGb/Md1xR/k7KOygv9x1Lfm2a18gdfeuzNmkdzGvkLlI2n3138y2Labr7zh3KPXzXz3WBqqfvvF6XdJ4WXJe0LSX9yuX9ylXXJe2vOpQn+66NlKf4roeUp/r60G/eKX5l81n8389Cfuf4bL9pFq3zuybMT+p/83rfd59d6Te9+Vzg72PVb95lfuf+nnVJ+/qY3zTn/Nq54jf+lt/4R37j1Xq/Z9r1SesWvT7pupF2vd+9e31Sv+WhPNu3v9YnPRvUoTzDd3yuT1pn8z2BPlLu7df+ML/2J/qNn07ZfHfsinavSQ9I2bwOPShl8/2fH6VsXmMekrJ5XXlYyuY14xHfeMpHpWxeDx6Tsnk9+JNvepZ7XMrmtdsJKa9l/Enfsnhd8KuUd/iNN68Lzkv5EOPPSvm0X/kS5QtSvk75opQf+U0TvCGpnegNSe2b50/fvBn9xuekfFnK+TYktWM+X/aVizH+FymXpPyzlMv7tWPeu/t7G+clTW/euzvlW3/K53zTz0tqv6pfO8/8xpv3Kn3jzX3NVzb3NV/75r7mm/6W3/Tmuucrm2uXb3pz7bok5TobktbNXEN829XYb33Meeebxrz/fEbKLf36ynz37LSUO29w76tclWMvIMCVZ8t7a1d10vtLV3XS+2mm3Fs+t7XjN7j3WK7KNhaVsrnXZJGyuc5X97W5Nmn6fPOTpgmXz9z/0EnvNV3zK1/XSe99Xfdbt+uybimlPGqDa9OUzWuNrFL2fdZsyuaz5tekbD5Xyivl6Rvc55i2vMJ9p8VOs8G9J2bKaynnlPJWyq9IOee8pOWWWZw0/SG/9Sko78+b8skN7jMsu25+05jjwVduPD9pnX2fKdz065NbfuXbOun9sbs66Xsapmy+p1FCyr7Peu75zXtfyub9Z1O+Jetjys82uHUwZfO66SUpB2xMmmbZ/KRpzHXbtPnAr/2HfuXHfuv5RCd9zvtU+q2AlNNudOv/zFyTN7o2n/u188Kv/JdfWXuSyl6/coBfOYVfOdCvHOJXDvUrh/mVw6Vs1jOCch5ZtygZb/ZvNOWiMj6l37wxfuVYv3KcXzm1XzmNJ6mv0nqSPjPK4Dc+I+WSsqzMfuNN2ffZhCn7PpswZd/nEabse7/XlH2fKZiy7zMFU268KGl63/FpvoN7YG5Sub+8/2/K5Tf6TSPvwZpy+PykaeLmJ42vKuufIOtvzmtT9n1eacp1mCYH5ewe9+xkxuf0uO8qmHlzybyp+e8Kw2m5ytWPMhmgGkg+SOnyIZmR/3YG0VcMPw833zMLUK9FufwulVIvkdOpz6nW6NG0XYbhEOrLq4bqPtNX+DuD1QOyogxXlOGPZPgj5nfDweohWUnGV5LxHzN8Lk6pyqqYHV9FsqpkNcnqkjXU2zZrqrckP7DL+0SGa0nWlnbrSNZVDez4epL1/063Hg1kuoYMN/eaDFBtg1y2k2wv2cHmuyo4wuQVXSvGZEk1i377lPpy9FMT1dK23/TvvGqX05QeNv3wmYz/TJbfTIY/l2wu2UJlUi9JNo8w2dKuZ0uVTU0NNZlLHQ8zmVtdt3lFP5R8OcJkATU2xg2nSWW+j3dTl1cmW6kl2qU5pkzmlMwlmVuym+QOyZ2SB70uRwS6fCPI5WeSfSX7SWYOdplFMj7YfCewk6oUZ74DmKjyhJrcpAZGm+/+tVGz7fcBM3kemd8fsP5Hosz3AG/Z9W/Lf+bzX5MjJCdKzpKcLWmuFyZvBLpME+SypGQVyY6ST2zO1gPpr3ZyXrST86I9dxqz/Pb8t0K7NO2bzCHZXbKn5C3JAl6Xr0tWlxwS6HKW5ErJ14NcFpQsJFlY8nPJ5pItgsx3IDvYfusg/dZB+q0j/azDzXch3fZ0ku35Qt3Rlz0mz+lCUW44MJbnI+667ynzfcmutr2u0l5Xaa8b898NcrkozOVqyQLRLqNSmbyqH5PdZbruMl13ma479U2j3bCZvqcsp6cspxfHSdUIkwGqTUqTV/XVGJPndOFYk/f1WzbX6GNxJlOoP+PMdyzv2f3Um//s6xH+u+FxeVPytuR+r8vUQS7TSBaRLCG5W3KP5A+SRyTN8dxHedXOVC4vpDLfv7yiM4WZDFAHw12mT+kyAzmYfn5fme9mZvWUDzMZoD4Nd2mmH8KThNmOIfxnPpM0OcLjsnyAy9WBLisGuczKegxVO/Ugj8nMnlGSFQJccguzWTnIZTY7/QC1Jcx8/zNATZM0yx9Omu0xabZnBOv7wmPSbdcIzteqUSYDVNqULtNJZvANx5nvfQaoZ6Em3XxmOH+0SXe+m+HXmW4UmS/UZQFyNNnf43Kg5ORAl1NsXtcbWP+v1Bh7XRzD1czcp00+9poMUFsCXW6V/N5mZs82Gd4uuTPQzbc0yOROfSDU5FV7XI1Vv+kioS77pTLfVx2npnlNuvU1mV+yiOStaJPjVWQq8z3W8epXj8txHL8TWf7vHvOd1syecSEuJ9hcowuGuuEvwl12luwb4er7R7nhuJQuP0npxjeSvCjj68e4bBDjxq+QvBHnxn+WynyP9rLu7XHZKcjkn/oLm5k9j0JMrtGh4SZTqJk2r+hZNj0qX7SrrxrthmvL8KWUbvq6cW76BnFu/II4813dzJ5MoSbX6BqhbniJDH8j9WlZr2msz5us13Rynjbf612j//S6LBPkMkuoy9/CXTaMdpkhxuV0yRmSMyW/k1wueUuydpzJc7psKjc8W3KO5IJU5jvFHrU1xKXZ/lmy3bOo/5F2ZrO+lbzm+8asV5T5rvE89X4q893ih/Y8nsd/PbRL89xr8ozkR16X8yTLBrlcI3lB8rJk9mCXrSXXBZvvLa/R9VO6NNu5kPWZrE2yPtoNj/SYdMefGf7T5iP9Eu0ukvGLZf8sZnhuSjds9o8ZnprKfA96jZ6a0uWBOJfmuFpOpox2ac6bFTLeZBPmW2mWr13mCXb5qmR+cjV5VLs0+9/kuzbdeq2W9TV5M9DlzCCXsyTjpJ2ykuWCzfez1+hPw0wGqHvRJrVKjHHjZ8e6HJrK5TDJ4ZLfSG4i19HeYu1yjvkuDON/CHH5SbjJKzpflBuuIJmQ0mWpGJe1JevEme9yX9dnPSa9qkyAGy4ZatJdDzfJ8Ca5b5tsFevS3L83k8VDXXa3eVX3CjXfh35sj7ct/DdNu7wv+bnHZXPJFpItJVtJPpH80OtyveQGyY2SmyQ3S26R3Cr5veQ2ye2SOyR3Su6S3C25x+Y5/WegG14e5LJwsMviwa7+A5uZPTdSmryuB6Uy37M+o3uEmmS/h5tcqjdJHrTpnie2qlX6mk33XGHGfxXncozkujjXjjmet9HzZn9sozc7x5jvZ1/RFZTJM/qKx2S855twkwHqW+p3qrW6V5jJnbpvmBt+jf23i+WZ+8EupqsU4PJjyco2r+umoW4683y0m//C2P97qDffRzJ5WvKM5OJAl8tsuvvqPo7zvqEmA9RoySnhJvfZ+9B+hot5TF63x40ZLhthviPuVTVDXH4iWUuytmQdybqS9STrSzYgD9I/c7TJnfqxx+QaXdbrhstJvhvkxi8OcsNLyB9Zj68DTbrni0MMv+VxOd3r8v1wl6/Z+qTpikS7rBDrsmYql+Z8Ocx/5jubJpdJfie5XHKlZA+Py5GBLpsFmbyuL4SbDFB9Itxw9WiTR9TxlG78rBiX5vw141+kMt+bv65Dw0xSw3xHJY+x90aFmnTDxzmuHgaaPKPuM/1JtqtdtEvzA7OT6rwaSXs/c1wEhpkMUL1Y7i+0X0KZ7+E/t+f9Kf6bol3OlNwvGelxeUTypGT2IJd/kKfVH9q812MyWvI3Gf+n5A3yDFvSmfU6y3pUD3O5IMz8BuCFrhtuMkA1DDff9/9LVw42GaCWh7lcYfOcqhvuhlfGuVwlmSWVy/HkBdm/F9iTkSzvd7bfnIe/s3WmH35nunkpXS4l/+A8M+P/4JXb3GiXp22u0QG2PkDlluwaY/KeShvnht+3eVctJ6/Rr6O0yeye1F43nEayXIDJALWH/XWdNN8pNrlP0rw/dp3zL6XHDZ+Q4Sdel08lX0j+JakDXHaz7a7R3QPdcA8Z7ik5SMYnBLn2rwbJcLAb3hnshneRf5r7iHJZSpnfXLjr1g2Gl4eYdNcHk3skW0WYvKk6R5m8ZZ9nb/CfuW6Y+aJjXdaIM7/bCFCfR5t0/XhLaY85DpnL3n9M7pA07y2aPC5pnmdMbg82v+dw9687HF/mPcW7yuMpF2SS/RvmcqXk9+EuB0W7HGrzio6KdcOdJL+Ide2sjzO/4fDa9brHfwW9LgtJFjbv1TL9sECXw2268/GhemLPx0ccBye1yU2qGOv5mPV922NSq32Sxbwuq0k+lHwkWTbA5eNAl2b/mXZKSZa2meD5IMjV95Dxs21m9syR8fMk50sukFwouUjyluQz8onZPu3yqcdltB3vzuOnqod9n+CZuqt/85jkPhjocqlNV6+0q1fa9Y/WT/Q5hgO0Vw2THG4zl+e8zTSeCzbTen6T+kmBLpeTKfQf+ittco0eY/O6Tu8x6VWjbH2A+XmIHc4W5KbfGuTG1wtz0ze0uVb/TgZS/7V2mcljUqsvPW74e+YLYr5XPC7zSL4q+ZpkXsl8kvklC9jM7nldhgtKFpIsLFlEsqhNrxod6HKi+RshrG9p5fIDZX5DFGCPyxAdovN7XcYEuXwuGRtsfl+Uwk4XqkO1+W2Gye2S5v17k/fM3x3RgXa6MB1mpzO5XdJMZ9JNF2b+OVIVrt31IJz+N9Ob3G7TbV8427sx2uTLnp/JCOm/COm/COm/COm/COm/COm/COm/COm/COmvCOmvCOmvCOmvCPbXXcl7kvclH5CRcpxEMv23Nt3xEinHQaQcB5Fs15Vwly25j0TLcRYt80fL/NEyf7TMHy3zxzD8kvnsgu2vFeCydoAbvyjQ5a9MF0s7b5j39aU+TurjpD6V1KfWZ3STMJeXuI6mob6fx2R2zzWb7jhJI8dJGua7HOjqXw5y028PcuNXBbtMldLlTLYvLfV/eEy6+dLKfGllvrQyXzod5LnkcWne70uvgz3mfUCTZjijvqyfmb9HoxN0Dfovs47VU7l+ZpHtyUL/XCHjGc7icfmrHXbjszL8l8dkvC4ZYTKLfo/1S5D1S5D+TJD+SpDtTpDtTpD+M7ktyKRrN0Gn1jXN5xWaJZDZpZ3sTLcw0A3/FeiGzfrkkH5/Sdo3OUFyouR3Nq/r+WEuj0r+HG7ymj4V7oZXpHTDq1Oa3+0FqN9CXZr3g3Jq9z5kTqZrEmfSjc+l3XNRLp1TZ6cfcrN+mbwmr+sZkjMlZ0mmDXKZTjK9zTO6T4zLfjHmt3+uvVf1y7pwtMtyLP816rPEmAxQLRjOy/a185i8rp/ZdMs34zN73XAWmwEqXjKrZIJkNsnskjm8rr0a0s74QDd+WqAbfyzItbs62KRbH5PtY1296Z+8nI9NyQLM19Tr8gH5OvmyZFNJM74g2cvjsqkMrwk2uUZvCHOZi/4oJPWFpL6wDBchP/Ga30mW1F0iTG5ULXiueVPq39Lv6rthJt3nJsW4SprrZzFdTI/WLvd5XZrz4m1yWrjJANUjxvy2UqvXvC7Nfn+X9SmZ0uQVnSrWZIBKHWt+XxlgpzOZL8LlOMa/Z657Kc1vLnn+jDZ5RQ+mnRL6nH7T6/J2kMs7ki+CzO8y1+rPQ02+rbuGmXTbVYp2zO9iStHfL3tcXvS48V8FupwpuUJyl+RuySeBbr6jLKe03O8/YLvGh5jk+hLqhkMiXIbaTKHCbF7ROaJNch6mdNNPinU5OdZNPzPWTW/ery/D+MEel2uDze9KA1RcmMud4S4bxrpsJPkpWZZ+MK/3y+k+qm6oy3o23euFcua5IdrlMsmzkuei3fQpZf64VOZ3qDz/apdNQl0uDXdpzieTXeNcmv1cge0ro8zvVMPs8VJRV7THi8kJkuZ9epPmfXqT5n16kx+TH9HOUO3yG8nDkkckL0le9tV7XB6VPGYzi+e5DJvPhk32CnTZW7KPZF/JfpL9JQdIDpT8xuYfeo0Mr5fcIflU8oVkDtmedyTLB7n5K8nwlSDzG94A+1tQk5GhJj/UcTbL6U9thnvizOfC1E8NNOnGf6xDPeb1XGWOq3Xs1yo6m6cN7VVlupc8LscGuhxns5reZj4/1tW1eV1dnSwaZNK9fjdpXrdTq/6yWUOb1+8mzev1Gtq9Xq8h89c054U2eV1P9br8xqa7r9SU+4mZbrrkDBk/O9BN3zXIje8muSrIjd8uuSPI/B7Zvb/0CddL8/7SJ0xXJ9b8NpnXI2EuzfsdtXSkx7y/Y4bN+xq1yUFhJq/qerHmN8tR9niso+vohdrlBUlz/TJpXnfVNf0W7fJbyR8kT5H1zPODx6RXDZH8zOvywyCTAWq75A6btXRMqEn3OU89lpPZ5k57vawny6sny6sny6sny6vP8n5iOQ3ojw9Z/4ZcJ8zrz0byfNqI6cxv3hpp9/lWIzkfGsn50EjOB5PPvC6fS/ISxqa2edWej7Y+0A1/FOSGl0nuk9wveUDyoOTvQW6+a5LXycbyeqixbq/N68UmTNeS8U21e73YlO34PdpkR108xmRX/R75mXbv53ym3fs5bXRKu//a6Da6vcdlB8mOkp0kv5DsLNlFsivZln4sSzvtOA/HaZOcl+ZzZ+1e73XQMXY5Jt8wnxvrDvpTyXuSnQNdNjSfLzO/OT47sp+KeE1y3/K637AvDjPZQZvrdScda9vtpDvpsdrlBUnzOtlkXq/LfJJNJP+QNMepyV1BLi/ZdMvvxHbtJr8wz/f0Z2ftnrNMmvefuug4j3lfqYu5X4Sb37Gn9pj3n7oyXxXJ70JMprLTddXu/SaT5v2mbhzfRxnfnek6ms+r5bzrLveV7tQ/MZ9bc572ijHZV70Z66Yz9weT3STN+dlD5ush0/WU9e0py+nDsPmOk0nzvqfJVTbd8vuwndmjTLp2+uje+lG0Sbf8PtJuX91Tm/ugSXNfM2nua/04vr4Nc7k93PzuPsFj3mfpL9vVX9ZzgBwvA8nx2uROPYD1GkT9b4Euf5e8InmVHMzxUDzI5XuS70uaP+A12Jx3kh7JquSXsjyT5m9IDdHufSiTeyR/kDTvRw3hODDvQw3RQ7R5H2qIHqHN575DZfqhMv1QmX6oTD9UD9Pn48zfEjijy0abdPMN4/wz76cO1xns8TpcD9f3vS7nBbpcHWTSfQ46wpwfNrerb2xe0UvN59/UjzKfc5uLS5BJN50Z7mQ+39b9tf2cW9ZnpCx3up6uH5vPM/Vs/Re5UHKp5Ba9RaeU/IH+2s3+2Ot1WUCGi0gWlXyD/FX/qq+b9zvUBd3YvA+iHuvtKd3wDpsveXbL8B6bmT0/yvAhyWMpzaak95j5g1QbtSLWZKI6Z7O1umSzpboiwzdstlIxcSbbqpfizN9uu6Dzh5u/yZbDthOiOqqRIS6/jzXZQZ232U5dttleRTBfqPpcrQo3f79tsLoWaf5eWyf1qs106jWbndVbrF+EbF8UV4RVEeYtcjccqzJ4XC6RXCfZTQ0yfz9UfaG22+kHq1M2J+qdkSZ7qO9jTPaU7CWZzrM61mR3tSXW/H23dN5Zoebvtr3kzR5msq9qbrOfamMzncoS6fKFzQs6Zaz5/p1bv3SqvzrCdOnVn/qDcJcfkhmkPoPK6B3AcjPJcCZ18+9cF2vyqvbGmczqCTCvy2W6eDVQDY40eUTvk9xvc4nnh1iXP9q8o2/Hmr8pl+B5Yv4eqvJ6VkeYTKeaR5ocoLrZHKR+Tmnygo6109/UO2xm81y3md1z02Yuz61YN12HOJdDyOzS/9lVFTU6wvx9uol6QLjJwToh0mUByR6Rrn68DC+zOUTliHHDweb1tHrZtpdLvevtb14PS/u51VD1RqTJdN7jdvwFbb5/kEcNt+ufV83TX4ebv3GX09PP/A1XOa4LqJEqPtLkK56rrH9BGV+Y7TTHSRE1WuWMNHnZMzfW5JueeeQb6pBnDOf9WyxnTqjJJZ6c7M9iMmzSDL+tpnmnRpoM9wYz/Ttqmo6KMn9Hb4HnKOtVXHVVrZnuPdl/75tvBEWav603WP9p87JnQazLhZLLJLdK7pQ8LnlK8qxkijiXkTaXeKLIkrKdJdUiz+AQk+m8M83rSNYjPNzkBs8Jm2PU2kg3PijK5BJPhWg3bK4TJeU6UVLl9eyKNfma52ebb3hi7XLe8sSRpWT7SstyS9O/i2NNun4vrWZ6guLc+GDyA5nuAzVCnYw06erLcNya8WXUfX3avA6U6T5Ur3q+CjHp2i0r48vKfGWl3bKcNyFx5u8VjlWJ5vUf62WuU+XVO3b68gx3iTXfa33XDleQ4YoyXFGGP1Lv2+GPZLiSes8OV5Lhj6W9j1Uub444k7ltVlaF7PjKKpNnV0rzfVc3XEWGq8pwVZXRszOl+f6rG64m9dVluLrU11BF7XANWW5N9bodrinTf6Ly2eFPZLiWDNeS+WvLetZWRTw62mRhjyfaDXslA2R8CpsFPYE2C3iCbOb3BNss6gmxud6z37b7iveA5EGbebw/pHTTHbaZ0/tTSvP9XLf8OmqHZ29K8z3dYna4rmxPPRmuJ8P11dt2uL4MN2C4ijJZzFNdspZN124DjtdS4S6fR5m8oEOjXYZJ/pLS5ZmU5nu873kqmtcd7N9KNt/1VJasZvMdT02bX9m/TdhQFfdMUG6+iTZf9X5t8zXvJJl+sk13/Ddkz58NNbnEUzLcpLtvNeQ68Eqkyd7qC5uDdWebA/VPNnN4U0WZfNmbNsq118/m+97JNtN6nkg+tbnW80ymC492y4uwmcNT3qZ7HmgozwMN5XmgoTwPNJTngYZynjeU89zkfPt95whvQqwbzmZzsadbrFvODJt5PJtiXTvHJOvZ71dn8dSPc/N1IRtJvzTiiu0JN9lFHYkwOVL/HmnyS9XbvP7j+mTWr5Eapk7b7KPM960acSeoY7937dppLNlElfC4vOc5ktJ87/oDO9xUjpvPVGk7/JkMN5Ppm7He5jz5XIY/l+HmMtxchluokna4hdznW8h9voWK9+xLab5vXcrzkTJZ2vOxzTKeqsqNryH5ic0PPLVtuvVuqebrrWFu+CX7/e1R6q9Ik3k8L6Jc/iWpok0u8UTavOuJsnnPE23T7c+Wsj9byn5sKfuppeyflsrjeWAzl6dhnJvuS5u5PYvj3PglkkulPsJ+j/yC/lSbXGr7oRXbfyGlyfFqgK1v5zXvyyWq8rY+UU1Qn4eZ/FXNiTB5Qs216fovUU1Xb0W6YdOPrdWHdr7W6mvVLsykm6+1zNda5mv99/Tcv6Jc/mhzoqoZ6/ITm+75oY2sdxvp7zbqhMflJPV9hMnJkmFeHWe+B+6mb6tW2Ona8grxVqTJKXY726r2djvbyX2pnXrbuy7cpFu/drJ+JnPZ75G79Wgv7baX/muvptr22qsOtr0OUt9B1rODrGcH9Y1KF2lymqRbz47Szx3VDNtfHWX5HVVFb3Gblb2zI934Fzanq9H2e+Gu3zpKv5nxpt9Mmn7rJNvVSdrtJO12knY7SbudpN1O0m4nabeTtNtJ2u30d7uuH76Q7fxCtvMLNVeZ4/8LNU9yrvpZ8maYmy5nrMmLnsP2e+pu/i4yfxd1TZnnyy7qT5tdpb6r1HdVM1WjSJOu37qpm7bfusn2dZPt6ybb1022z4z/WfIXyRcu7XZ2U3W8mWJN3tElzfsAStl2u6sbkq797tJ+d2m/u7TfXdrrLu31kH7oIf3QQ7a7p2xPT9mennJc9FSbdUSEycsebb8Hf9iO76WOSB6VDPCOCjE5To2336tPpxpHmqzonWjzFz3NZhfvDJuD9UmbzdQZmxc9W+337yt6tsW4erMfe8t69ZbjubdabI/n3qqzPZ77qD/s+vYxr7zM+xkqRhU073vI+dKHV3I6ymWATXe+9GF9z6c06ZbTV33kacB695P93E/2c3/pj/7yeqC/9MsA1VKyleSvanaEyXQqItJlDcmaNrt4+7ph7wyWP1DaHSj7Y6Dsj4GyPwZJ/SBZn0HquuSfkmdVxljzPX/XP1+qOG9jm/O8rUJM5lWJkh1CzPf33XRDpB+HyHV1iFpn+3OI6m37c6hMN1SWP1R94i0SZnKNKm/zgV3PoWq+92a4ydF6jXk/RC3WOtLkWnU80g2/HmXSox7EmGyqHtl8SWVMZX4H4M7/YayHeZ08TPptuIwfzrDZbyYDbC5Rgfb3Am5/jZD1HKEa2O0ZoVapCPO+iVot6Y6DEbyidtnLe9FmE3XHZjfvkgiT+dQPNterozbTqTs2N6o0kSY3qPds9vS+b7OummUzi/eU/X1CXsl83gs2L6kBsSZfVYNize8PXD+OpN2dES4LRZr8VRWPdMMbXNrjYiSvJ9bY+S571se64ZM2G3h+leEXseZ3DFXtdo9S9T3nQky6fhkt/TJaljtaNfJWsL93aOQpHW7yc08Zm5vscTRabZbcIrlV8nvJbZI/q+4RJk+rXjYjdfpIkyfV2DiTbr9+pSrZ9fqKV8RZwkx+bHOMrNcY9YetH6OeSB637Y9R+3Ve+zuLyp66qUx+7Kln84Cub/OgbpDK/E7CbfdY2e6xst3jpP1xqpqtH6e2q74hLn+2Ga/GhLrh2eEm06nJES6nSVaJNLlTnbWZ3/tNlMkd6pVol+njTJ5RT2y65Y6X5Y5XVexyx6tdqmeIyz423XqOp90vaXeC7JcJara3W7TJOd4eNqfrnja/0b2ize843HQT1Sj9bqTJ2d7udryvfpZ3g83d9n2Mieqgza9lvq9lvq/VG94TUSbd8r6W5Xwt838t83/99/wT9Rv29xwp7fVkkoqVnOYdHOFyiM3BeorkPRn/QvIvyUyRrj5XpBuuLtlAxn8q2UHG95LsLeO/kvxVxl+1uc+zMtpklNfkZNneyWqqbhNq8ltvW5tu+yfLdk+W7Z4s2z1ZtnuybPcUaWeKTD9Fpp/yd/1Rm1Nlf09Vu+3+nqq+1eZ3ZFNZv1E2B+ubkvds/qC9kSabqRQ2Q1TBSFdfRIaLynDHSDf9Vpl+u4zfazOdd16Uy6M2XT9MlX6YyiuEXDEuc9vkFUWM+d2Lu299o2K8Lqd5x0SYHKznRbjhlTJ8T/K55NuRLvdEuuku2nTL/UaWO036Y5r03zTp92lqr+2vadJ/09Qp/abNibqpeX9a5psu802X+aar4t4pUSbdfpgu+2G6tDdd2puhdtntmiH3+Rms56QIl/ckU0a6fFOyi+QwyeGSIyRHSY6W/Fpyk81f9B8y/FTymeRzm+65YqZsz0w1XEdHuMxq023fTLXPrv9M2Y5Z6oqdfhbHwfAIk279TWaOdOMLShaNdOPHRZrfA7n+my3Lmy3tz1b7bbuzpf05sv/nSLsmszHdtzLftzLft+qAnf5bmW+uqm7nmyvzzVU/KPO6ea7s/7my/+fKdXCerM88eb6Yp360zxXzVB/7XDFf1mO++l7StWuyYaRL0/8LZL0WyHotkOvXAlmvBeqQzYWyvIUy/UL1redUiMkKqmaYSTf/Qpl/oXrTe9Kmu94ulOvoQtmehbI9C+X6sFCWt1ClVwVtuuPXjC9mc6Iul8qlOZ4XyXosUmc8Q0JMuuUvknYWqcOSrp3Farvth8Uq2uvSnY+LpV8Wc761inTDiyX3RLrxT2y69V4s671Elr9ElrtElrtElrtU6pdK/VI5n5bKdMvUNrs+y2T5JptFujwh+atNt9zvpL3vpL3vpJ3v1BGby2U/L5f2TOaLdGme+1dI/QqpXyHtm7xi8z3v9CiT6bz7bU7UXaJNuuWvlP2/UtZjpazHSq4fU6Nc7rfp1mulXL9XyfSrZPpVUr9K6ldLu6tlutVqvL4YZnK+55MIk26+1aqod32UyWO6d7TLvjYjvatsTvOstrlb2j0o6Y6n1Wq29qYyOdcbIBlCrpHlrpHlrGH5pv01aqa3r809tp010t4a+mV0nPkd2U7bn2vpv+MRLu/ZTKeqRpr0qj6RbvxqyRuStyXvSN6VNP+A0Trpj3WyXutUkDoaarKo97jNMfb3b+vYLvP7t3WyXuvUMcn0apr9fVu8mp7K/D7NHWfr1R7JvZJchyNc3pN8Jpk90uUnkt0le0putpnOu8z+Ls4dHxtkfTdIP26Q832DrN8G9ZPNjbJ9G2X6jfJ52EalvC4ve46EmKzhOWrzjj4W4qb/0/6e7ri6ZbO3dnlTrw436e5LZviDCJOZvQNt1vF+YzNe1Yt0Wd+mex1gcqOkuZ9sVNm8B23W9baMdst9P9a1+22sW5/vJO/YjPE8s7//c9dls95nU5nf9bnt2iSvrzapR5LTdDv7O0C3PZt4XXLLptueTbIdpt5sh5nfZRa7PZvYnoWSKtKkex9ikzqhZsvwwkhXf16GX0jmsr87vGH3wyZ1W/KmrhrrlldNsnqsW+63Nu/re+53ip6HNt12buL5z+U0yTu6is0Gdvs3y+uOzSz3aYjLmREul9qMV/djzO/83PGwRS2z029R30mukbyn1keYvKs22LyjNtrcrjfbTKduRprk+SOlm87cB7eovl73+8EHtp2t6qHkI8nHkkf0sgiTg/UTm911UKTLCJvufZWt7J9ONt37K2b8LsndksciXTsn3bA3R5TJeZ69sS732bypf7O5wHON/F7Og+9Vc8+RUDtsX89+ry7a3KZa2PXcJu93bJP3NbZLv21X+239dpXBOyPU5EfeAfZ3i1Uld9h+2q6G6C0249Vjm+nUyEiX5nuqO7jObAo16ep3cLy9EmUys3eOTd90XfSkOPP7R7feO+U436ku6h9DTF6SvCm5xOPymOe4jD8Z4uYfHm4ynXdulE3b/k45vnbJ9u2S90N3yfvOu1QddTjcpHsfeZe8j7xL3nfeRfuJUeZ3lm7+3bKeu6V/d6sgbT4H3i39vFv6ebf6wnMo1vze0i1vj1ruHRdq8rZnks2sap5Ntx57ZPl7ZLl71C3P1Tjze8zLdnn71G+S7yjz/pDJRJvBqqNL3clmOu/CKPN7Tbcf96vU3v4hJjd7Bth0+2W/SvSOCTfp9s9++ism0qTbT/tlP5l07bn+3C/7a7/06wF13a7XARWim4eaDNP7Y0yG6gOSNeNMRujrNp978tv5Xtg8KP16UPr1oNqlI6JMLtCR5A8y/gcVbd8H+kGllMys6saarKPmxJnfg7r3kX5U9b2VQ0128Zr3kX7kiScuwvzO09UfUp9KdvWuDDWZ4H01zKSb/hBPVN/a32+69Tqs7tnlH2Z/DQsxmVK3DjUZr87b33umUxkjTUbpdpFueIMMp4hy042QrBbt2gmxvwd1/XdEdbHrc0TFaNP+EdXfWzTcZLw6LnkgwmQd70Gb6dQNl97LUSajtWnPzO8ypQ616do/qjrb9o9yPzTv+x1VddUNm829qezvTVt4U9sc4O0aa35v6qY/Rrut7O9PlT3vf5Ln/+PSL8dlvxyX9z+Py/ufx9U5dTfcZCP7Pbjj8n7oCZn+hLqqioaZdO+LnpD3Q0+o39XocPM7VrefTtLOLTucWt+LNFnR+zjGZFb1VPKZ5HPJFy69OtZkNuW1mVYHxJrfw6a07f5MO/siTA70nraZTn0WaX4n67br1N/pXgedkvdZT6k4be4Dp9Qgex84LdOdlu06rZ7Z7T+tEj07bMbqnTZbe3bZbOPZK/U/SP4o46/ZVJ63Y0xmVZVTmd/PunbPqBqqQpjJh7b9M0rbzwHPynPAWfVEkvtFhMtzEeb3tSns+p9TgZJBksGSg7337XTp1MMI83tatz3n1QPb3nn1pbd9qMl06lKEy8s2U+n7Mnw40uURyUs20+j7MvzQpjsOL8h+vcArgIphJr3anG8XVE9vtGRKm+792Au8EvGkNHnZXk8v8MojY5ybLovNPOp12r0o/XRRdfWY4+iiSqEG2kynPCz/ktRfkvpLf48PVGfp78tSf1m9q0JDTbrpLquManC4G/7K5hg90aab/7Lq7kkd5XIb6/GbtPObuS5EmEyn8kSa3x3Pstv9O/eR4mEu35csKVnaZhbv1AiTFb2zbaZTiZEuW9u8rx9Eu+lq298zX9AtY0y+0EtiTd7TrViPK7IeV2Q7rqjf9WCbbv2vyPpfUd3s+l+V6a7K+D/kPP+D4T0RJpfqfTa96qTkzzYH67KRbrpakpNtZtGHZPg3l96sUSYv6FyxLnPbLOf5y+ZNrezvqvt4AuPc8GtxbrqGqdywy0t6Syq3fltTmd9Xu+P1mmzvNTVWJ4aZ/FqPCDe/b3bjr6sKKr0dnqhH2ZwkOVmytkofYbK6qhxp8pKuEmUyvXeW5ALJrZLfS26T3C55WPKSzYqqTrTLujazqf02s0sGqV9jzO+u3Xbc+Dt72v6/oXpJFrf3+RsqvW5tM6NuYzOdbhvi6jtIdnTj1VcRJit5v7P5sWQ1tdxmDe8Km/Fqv82K3jOST21m0AGRrp38kW7865Fu+oqRrr6K5BDJoTYzqfU20ytPlJvPa/NPz/JY8/vvA3Z7bqqDku+pdiEmX9Jf2HTPJTfleeSmPI+YLGYzh15n0z2f3JTnk5vyfHJTnk9uST/ekuv3Lbl+31KZ7PX7lhpir9+3VQ9bf1ud91wJMVnR9tNt9YkaHmMy3u6fO9LeHTme7rB/O4e47GIzg7erZDebaezz1h3V2z5v3VHV7P3zjhx/d9QMycx6jM331eeRbn5znJl2l0e54RUyvFKGV0WZ36u79bmrfrfrf1ddkXTnq8lfbbrrkBkOjnTD4ZFuOKtkHsmDkj9I/ih5VPKxm1/Xt7+jzyqZIJlNMrtkkNcTY9Jd9+/J+t6T/XFP9sc99bLdH/fUULs/7kv/3pfr7n25Hj2Q8Q/kOvVA6h/8Xe+uww/kOvxQlvdQ5nsozycP5fnkoTyfPJTnkkcy/SO5Pz2S54zHMv6xtPNYPbfzP1YvK3Odfsz14iebtVTuSJPz7fXQjB8gOdDmXD1IhtdEmt/Tu/aeqJr2vv5E7utPmMLkU1XBrsdTWe+nst5PVQpvi2iTbr2fyfo9k+mfqY7es2EmO0mW9bxjf6+/QBWkX55L/XOp/0vW4y/V1+PyFfs531/yeZ/Srn2TjW26+ZXuJFlFX48weVwvijG/83fTa+36Uet+3qhwk7+qHJEmA/QCpvNKe17dz+PyA7s8r3bLDZB2AnRTWx+g//K8Fe7yXZtTvBkiTH7orWfTtR+gj+j+Nst600SZXOmdFmt+9+/aSyHLTaHLeK+HmLypa9m/CzBbXbaZTsVHmKzh2Wzni1c6lZuuTyrz9wFcO4HSTqBeaM/rQL1PH4g0v9939UFSH6QLq31hJl37QbqB17QfpNOqCjEma3vCY83v/N18IX+nO09CdC57foToYfb8CJX6UKkP1e48CtXuPAvVue30oXq4nT5Mpg+T6cNk+jD9ip0uTI+w04XLdOGy3uG6v8flAq+574TrXzwjbL5l3w8I1x/Z5/Vw2f5w7e6TETJ/hP5MnQ0xWVX9GGqyorpi000foRdLLvKOtJlTx0aYdP0YoZd4l8SY3+W79YqUdiP1ZY/Lq5Jj9GH7O37Xv5H6M29MhMkgVcnO7/o3Utex+zFK2omS9YuS9YmS5UbpWI+y003Ub9q/B+CWHy3zReuZnhOhJmd5Ttl0y4+W5Uezf83yo2X50bL8aJbvob2U0k5K3dQuP6WsR0pdReUIM8lybbr1SinrFSPrESPzx+gi6qD9+wNF1RmbP3kyhZv81Js2wqT7/k6sTB8ry4nVSzy/hJp0r7diZTmxspw4mT5O2o+T9uOk3ThpN5VMl0raTSXtppL2Ukl7qWW61NrjNZ+nm+HWUSYn6gbR5u8SuO1KI9OloZ/MctPQj4dsfuI5Y9P1rxl/1WYTuz5p5DxKI/2cRhdQJeJM1vT0tX/vwLWfVtpPK+ubVtY3raxvWlnfdDJ9On3RHl/pZLlmvLneppf69FKfXurTS30GWU4G7a7bGfQ8STedGS5mfsch651B1ttkhMxv2skoy8ko7WWU9c4o651Ru9fNGWU/ZpTtyCjnVUbO8z8jTLrtyqhv2u8ZZZL2Msn6ZZL1yyT7OZOsZyb9raTb35n0fLUu2vydBzd/Zll+Zll+FhmfRdrJoufY+bPoUzpvjPm7D2574mW6eJkuXqaL5zqbNtxkeXXV5kT9mp3PzZ9V5s8q82fVs+x8CTI+QcYn6OL284wEXdR7zqbbzgTZzgQ5rhN0Q3t8Jch6JMh2J8h2J8jxnqAbSzbwZrHp+iOB9dwSadLtxwTZj9lkPbJJ/2eX9csu47PL+mVn+94KM+nWJ7usT3ZZn+ycz5nDTbr1yC7LzSHt5JDjIYccDzlk/+eQ/f2STPcS55P5HeFL2ut9ZLOO92yEyyuSUXb62t7oSDfcRobbRrr5GkaZ/NC7yGZjVSDGpNvul7V7/+Fl7T5feJnt3hbh0rx/btJ8PvCy3J9y6jh73uSU6XNq9z3CnCx3m003X06ZL5d+atvPJe2aPGYzr04d6YZv2rygG0WZv3/h+ju3bH9ufcozPMTkb55vbL5u+z+3XqheCTP5qj5gs4C+YNMdB7mlv3Lrpt40ESZdv+WWfsst/ZZb+i239Ftu6bfc0m+5pd9yS7/l1vn16zbd8ZJbzvvcct6/Iuv9is6qMoSZbKAm0F4eGZ9Hn1ItQs3f8xhg+/FV6cdXpT9e1Xl0YcmZNl0/kt6wlCbdfnhNn7Pzvybzv8ZzU9dIk+nUAkkz32u6pHe+TTdfXunfvLI+eXkuMv2al/ZNv+bVJ/SvNk9KLrL9nFe/Zvs5r/RvXn1U/2bT9XNeXc+TMcKk6+e80s95pZ/zSj/n1a+rupFufBsZ39bmEb0o0rVn+j2v9HteXcC702Yx7z6bpb1nbZbyrog26fZLXp3P7pe8sl/yyn7Jq0970se67c1p83X9ns2/PCVi3fYP436Tj+dF0x/5OG/HhJiMVxfZ/vwyPr+Mzy/jC8j4AowfEm6ymM4QafK4esnmYF0oxvx9Ezfd6zLd6zLd6zLd6zJdQV3XTldQllNQlmOGvwx3OcTmcc8wm66dgtJOQWmnkCyvkExfSKYvJNMVkukKy3SFqR8abtK1V1jqi0h9Edo5EeLStFdEpi8i0xeV6YrKeheV9S4qyy0q070h072hC+oWYSZ94916vSHLfVOme1Pq35Txb8nx+pYe6HFZVP8RYTKdd3GU+bst7rguJs/JxXRh+3xcTI+0z8dvy/xvc170izR5UzeJssPecZJrJHdFuekXxbr8SfL3WDffn7Hm78Dctu29Q3u1I0167XWMYfs+xrs6wq7HuzpS0k33LttTJ9INT3Hp/SHK/J0Y9/lEccanjXRZW3K55E2X3iVRLg9Fmb8r4z5ne0+mf5/rpBl+X7+lS0W4dH9nxvVPCemHEty/8seYHKYXSi6OMX9fxvV/ST1Lfx9msojeZvMN/ZMM/2LzTX3OZlZ12/yOUBeUzOydEOVyouRuyWOSP0ket1lIv2SXW1S/HOOGi0i+FWP+Po1b71Ky3qW4H86IMBmvdtls7TXP+6VlutIyXWl5bigtzw2l9Rdel+71b2l5/VtaN1ElI03mUR9EuuFyMvxRpGvPXDc+kHY/YP99GWEyndoa4YZjI13G2WymUtms420f6aZbIblSplsl051x471ro0wu8cy3y7mpV8W64f2SB2ym8Ry0edlzwuZfnj9k+qeSz2T65zJ9uP27O269y+hb6u1Qk1fUOzbd818Zef4ro7/z1jC/t9T37fQfsr4/RrgMi3Q5R/JbybmR5u/zuPbL6h76cITJOt6bdvxNHW1+h6mb2OOpnP5Ssrj+MsTkEjU/wuUCm+lUmUiXH0pWkvw40k13TvKCzff0pmjzd3rc+pZnusURLgMjXS6Q3CF5U/KFS+/LUSYze3+1eVM/ijV5QT+26e6XFeS4qvh3uutLRXkdXlGXsteZinq0vc58JNN9JP3ykc6pOoeaVPbzno/0Ir3bZn112mZp/YfNempRSpfH48zfyRlsl1NJD/NMDTFZ0DvNZg413WY6NcOm9syQ4Zk2L+hZMjxbco7k2AiX4yS/tvmuXmSTI8TmV97bNr/0LDW/e9Whnm02XX98LPvxY5nvY11C75Lca3OU/VzuY87P2lEmQzxrze9lZf7Keoidv7Ie5Jkc4nKKzbf1xAiTrt3K0k5ljqd5kSZde5XZb+tsBnvTxZp07Vdmu5/YdMupIvuhiuyHKlw3ZkW43CF5VfKazTbe/rHm7wq5+arKfFX1+3piiMmhnq9tvqEm2Yz3ngw1+al9/6+qXuFtZvOJamnzvmpl85G9/lTVf6n9NkvqyHCT79jtrarreqfbjFe7bdb5O0tEmvzcWy3S1bew+aGeb7OE+t5mIe/pKJMf2POhql5it7+qVt4RqczfR3LbUU03tOtRTbe0nxdX063s58XV9Bj7eXF12e7q8nqgOtd183q/ui5vPyevrt3n5NV1Wfv5eHXtPh83w+bzcVM/QrJatJs/JKXLWXHm7ywNt/u9hq6gTbs1tPtc3KT5XLyGdp+L19Duc3HSfi5eQ5ezn4eb+VyWt5+L12C58TLete/2e03Zjpqy3TX1eXU1xGSg990wkxXt55U19c+Szezrs5q6hzezze7eBJtp7OujT/Rndr0/0c0k3fdtPuF51Xzf5hPW1/wOpZb0Wy1dSf8SYXKp/f1XLb3Mu8TmXfu9qVqsV6c483ec3H27Nvfr3iEmK3mXRpq8ZaerraM9JuvI9tSR604due7U0R/b604dPdZed+rKdbAu9aUiXZaWLC9ZIdL8HSbXXj3pn3ryflw9naC+tn/XqZ43Y7jJZ/bzxnp6tme0zaWebhEmV0l+pCfYzKZaRrp2zO9k6ukRng027+vtNk969pjfdcty68ty6+uxumeEyXgVGulyUqT5u1BuuobafX7ZUG+RdJ8rNdTuc6WG2n1+1FC7z48aave5UUPtvtfSUI6HRtJeI1luI/22Shdu8i37eaLJDDbveAbZnGI/12mkO3rG2uzkGWezmJpgM8oz3WZ67/gol19LzpLcLHlA8hebVbzjWa9PZT0+leU0lvVrLOMby3NLY3luaazd5xyN5X36xjq1/T5GY3kuaSLzNZH7eRO5nzfRf9j3i5rK+/hN2b9vh5m8IH+fyn0+0lTX1H/ZbGi/X2Hq09i87Llgfket3fctPtPu+xaf6XH2+xafafd9i2ZyXDZjf2xgOz+X4c9luLkMN5fhFjLcQoZbynBLGW4lw61kOFGGE2W4tQy3luE20n9tZHwbvVzSV9/Q87H5XbCubM+XNnq8PV/aynzt/LKxzRe239vp9p7tNtt59ths6zkheUryvM031asxJoPUwzjzd7dcO+21+75He+0+F2qvH0s+lXTf/2ivPTY7yHp00O77jh10NV0hwmQ6e73pIOd9BzmuO+gadns66Al2ezrK/B3lutJRf6KPhbl8O9yke5/A/B2vCxEmq2rzXNdR3ifoyHW6bUrzd7dcO530arsenXRtux6dZD066dJqrQxfsNPXs+vRSU+06/GFXE++0AHe30NMpvNuijJ/t8tdHzvL+z8mzfdbuujUdvou+mv7PZYujH8k2STS5eVI83e75He+OpWdvivX4ZahJifZ77d01Y30n2Em63iHRphMp+7abKAfRLj6sZFu/KVIN/xAhh/adP3aTV+z69lNZ/I2DzHZTKcOM+l+v2rS/A6yu25s16O7TqVWhZpMqTqFmfxMR0WYdJ9rddfNtfkcq4echz10rJoQajJGTbT5mnopzGS4bmvTfZ+mh04h+blOGWHSfT7WQ69U0226z+F66N/s92p6sPwicS6Lxpm/O+a2o6e+Iem2p6duabenp+yHnmxPZKRLs309Zft6y3HcW0/0uHSf7/WWz/f6yP7oI9vVRz7n6yP90YfXJzdsZvG2t9OnVB0kO4W5evN5YB/5PLCPbmX7rQ/rlcmm6z+T9W3W8Z6w6fqhj3xO2Ec+J+yjy0mm8+a2Odn7TaxrP0OcyTD1SZz5e2kh9vvkfXULbV5/mDSvK0ya1xX99FO7Hf20+z6FyZBI8/fT3PHbX1+038/ur7Uy37vuz31+pE33fev+8vqiv9zv+/O63uULSXecDZD+G+iXjW1u8hwKMTnHc9jmVs9PNjt4Ttrc6PnFZpjntM0xnjMy/a82S6mxoSbLqPE2C6mrNuvpP2zWl/xUX7PZwf69poG6o2RNb48Ik/FqmM2HummkyV/U4CiTxb17bTbWYbEmAzxH4kxm965IZf5enPxemuVfCDH5oboY4oYvSV6W/M1mvPdihMkPvOejTFbwXowyfz/O9ctgaW+wruNJDDWZVX1l82vPTZvjPV3C3XBXm7U83Ww+190le0j2lOl6Sfa2OdrTR+r72oxX6SJMZrbfPx6sR3laR5sc52kT7Za3RnJttPm7dvJ7bj3FHjdD9FTJsvb7vSYTbdbRHWS4o83WuosMm++dDNWT7XxDdV37/aChupxqa3OSp53NGh5z/R3K8bXOZmn7/D1UT9St7N+/c8fVMP2NbWeYbqLbh5h08w2T5/VhMt8w7vf3bLr5hst2DNcr7fzD5fo+/O/69vY6P1xPtdf5EfoHO90IXd1+j2mE/sp+/2eEDtSdbRax36MZodPa79GM0BPs92hG6ML28+cRuo093kbotpLcmW2WVIciTDa16zdCt9OPbKb3TopyOVvSvE83Uo6PkdzPzPf0R7Le70SaTNT2d926lv2e00jZ3pHs1zN2vpGe3eZ33Nwvz9j82v2uW3/luWhzrCel/Xt/8vtiWc54ee4az3LMv/8ynuvDU5sTZbqberPN6x6TE/QM208TuC6Zv39j8pzNwXpQhMlm9rl1ojzvfq2nS17Qt0NNunYmyfAkXV3dM78nlfWZzvmY0/weU8+xyzf/RknPUJOd7f6aKc/NM+X5eKY8H8+U7ZqlM6is4Sbd8+ssHaBCze8Fdbh6hXbny3PVfN3NtrdAlrtA1neBdn+HYaHOYu8LC3VmVSbCZEbvFtpbJNMvkukXyfSLZfxiGb9Yxi+R4aWch+bf2VvK+W7aXcr6D4xy42eldDnHZmVVOMYNm9/jLNVD9OM4l39Jmu1cqnvY9V+qe9pcpg/ra7T3nW6hiprfy+ledvxyHapahJiMlIyXDFXLQl1+GGEySo2INplVMsp+H9AMu3TfazfTV2c9Vsn2rpLnsFXS/2v0fbu9a/QTyWeSbr+t0UW9ecJMFveuDDfp5jfD623OtL97XqOr2++9rdF/6U023XPdGta/mc2skpUlq0i631mskeNjjR6nM8eanOWtFueW08fme5Lu+FlDv860OVSylve5zcG6sN2uL21/mulcjpCcILnQ5lrpl7Xy3LpW9v9avcz+TmSt/k5yueQKyTWSayXXSa6X3CC5UTKdmh9q0vXrWr1Km/PRtOe1uVKbv0O1Vq+WdP2xVt/WK2Pd+v1i0+23dXqh50aIyWZqTJjJiXoM15f1erFd//V6k/4qzGQ67+ook+7vFW7gOB9tfrcm27lZ99Ovmd8nyfAWvdW+P2LS/H5gi+zvLXL8m/E3o12G2Pnc+pi/H2r6c6v+Qr8caTKd+sbmTb3R/K6I5/KjsW74rs3vPffN74n09/qzMJOD9XdMv03WY5vepk/R/g491b4+2am366c2B+sC4Sbdeu3UO3XFCJPFvT9HuXrze6uderfORe7iumKu97s4jl1ut//u5l6OA3Pc7tV79G829+rfbf6oze/P9upLnjDzuxlZn30cP2b6/ZIH5Lp0QLb/oP7RDv8gx9MPcjz9oH+243/UdVVe83sS3db7TpjJ8nb9f9TXPOERJpXXpZYMlUwlWceeT4c4n8xz3yH9qyfU/Ptf9IPZX4e1+92eGTbn62E5rw7Ldeaw3C8O62+8j8gjepA214kj+qzHXLeO6DM6nx3/k85v84LnI/KYTmPX/xjH2Sn2z096gWdgiEnX7nE919afkO0+IfeJE/qQ7acT0j8npf7nv9P1zy8yfIr1TYgy2VuXNb+TYHxa1uu01J/R4R6znWdke8/oEt5eNt12n5HtPiPHxRndR5t+OiPXoTPSH2dkvc/ovvZ5+Iz0yxnpl7MsP2+kS/N+/Tnayxtm8rReG26yv233nLR3Tg/Qm2NMXvRsiXH1Zr3P63fsepzXlezyL8h6X5D1vCDrcVH/qk+znEvsV/Pvn16iXfM65BLPCS6H6PAoN35AtMmJOkusHbb//ullfU7Hh5k8L3lW9482Od1ePy/rGTavavc7zuuSNyVvSd6WvCf5QPKh5GPJ55La49IrGSCZQjJQMkQyTDJKMqVkjGSsZAbJ8oppos19ira/DVRtPe7fn59cIthmhf+oXyb1Ff+jfo/Uf/Qf9eekvtJ/1D+V+o/doColeTBQqTyjglVsSVdf2W/+cL/5X5X6Kv9R/77UV/Wrj/OrryH11f5j/pZSX/0/5u8j9TX+Y/vGS33N/2h/odR/8h/126W+1n8s/6TU15Z+e8+v/4rRf39KfR0Zb+bPyPy+/v24lKuv+x/r31Tq6/1HfTepr/8f9aOkvgG0LN+3flVZ/jypbyj1gX7r3536a9TnHxCsGkl9hNTXCVJqLPWbSrv5PzXL92u/tfm3cc32U/8e8zf+l/qN1D+V+Zv4rX92v/UP+sDVN/2P7cso9Z/9R30RqW/mV5/Hr/4jqf/8P+obS33z/6jvIvUtpF8KSv7E9h1g+0ZIfUu//i3I/Kbe/G+u1Lcy7Rc3rwvc+JvkaeYvVsbVJ5r5A5L67yF5j/rpUt86Wf8+Msfp6GC1T+rbJmt/nvm3gaiP+NDVt0s2/zrZviZS3z7Z/EFejgHmHyn1nZKt3xdyID2V+s7m/6KT6i9S35/53y/r6nuY+QOT6geY44v6ylLfU9pfIPUDpf8+lfpeydZ/LPUrzfpJfe9k6z/e/Juc1N+S+j7qn+fH19L+h+Vcfd9k6zdJ6vtJfb9k9VsYfY/2h0l9f1k/3/pvDZblSP3gZP2zxPzbaF8FqxVS/6Wr/kd9duq3S/0QU++3faa+IPVXpH5osv4x9eWpz1re1Q9L1v5q6rtT313qh/9L/TDqJ0r9iGTtm/op1G+W+pHJ6rdIvlfB1Y9OVh/idTmU+g+4fnzlBm19Mc6f1tRfov2bMv+YZPOb+nvUh1UMVpWYf1yy9T8l+69ORTe/+dvEyu/4jZT9s0Xq56p/Ht81Zf7rUj9P/fP4+oT6PGOCVdxHrn5hsvknmn+Livom1Ndh/Tb6rX9Jtu8J2Zj6n6hvSP2mZPXPyO7U96rk2t+cbPtfSBb62NVvSbZ+Nc3+Yf66Ur812fxLqT9NfYbKrn6b+uf5sUauD7Olfnuy+X+gPuPYYLVV6neof54fP/qu71Vc/c5k8x8yxy/zZ5f63cn6rxH7tzz1baV+r/k/v/PnmPk3WMbKTlTm9///3P+mvj/102T+A8mWX0v2789SfzBZ/RlzfWL+jFWDVVP2zw/J6n+U61+Zqm7+H5PPT/1K5m9GfVvmP5SsfiOzHaN+CPUdqD+crL62nB+7pP0jybavjtTnr+bqjyabfzDr/4z2u0r9sWT1X5rjd1ywmiX1P6l/Xr+GSP9skfqTyZb/3BynzL9f6n9OVj9D9n/K6q7+F6X+sf/mU9+S+QtI/Sn1z+ubqe9O/ftSfzpZ+6Z+LPX9pP6M+t/r32nqj0r9r8mWv4LRAeOTjp+zydo39XHU35H5z/1LfXbqU9Vw9eeTLd/UF6S+tNRfUP97/SxP/TdS/7v65/m3XPrvgtRfNf/nd375rp9v1HT1fyRbv1CpLy3115ItP0Lq91HfhePvuvrf66v53x3q+1D/Z7L+O27OP9Z/6Ceu/RvJlm/q+5vtk/pb6p/719SPpb5KLVd/+1/mX0T9MKm/k2z9TP0B6pdJ/d1k/ferHL/pa7v6e+qf18ez5vmA+RdI/SP1v8e3+d8JqX+s/vf4u8f8D6hfRP88Uf97/IVPCFaf1glW56h/rv55fbxEuSD1X9Zx7b9I1r+Nzb/lNiHp+PzLb/nluT+Y+sbUj5f5Pfqf8581+8dvfq/+5/ymvj/1q2T+4GTz1zPnF/XHpD5E/3P/mfrZ1P8u9aH/Ur+R+rR1XX3Yv9Qfo/5DqQ/X/+xfU3+d+p7U/07/pU5Wv536gInBapfMnyVZfRpzflJ/Verjk9WnZXR56kPrufqsyerTMbo79SWl/mX9z+Nrpu/5Wepz6n/u//fk/Bkl9a8kq+8jx+cmqc+TbPlPybEs/6jUv5qsPlravyT1ryWrj6V+EfNnqO/q39D/vL+uJk9TX07q30o2v1e2r43UF0u2/1qb45/5x0j928nmN/XhX/N8IPXvmfF+y18s7f8l9e8nm78465+R+eMauPoS/1Kfh/q8Ul8yWX0t82+1UV9L6ksl6//c5vUp9dupv8nx9UGy+nzm+kD9E5n/w2Tt35Yc1tDVl01Wf5d8xvybpL5csvpA8/w/KVidlvryyeo/lf4p1ChYeQYGqwrJzk9z/SnG/IMaufkrJts/pr489ROk/iP9v9evxtQfoj4F7VdKVr9Cll/i02BVlvqPZbyvfqXUr6a+AvVVks2fS47vG5+65VdN1r/5qZ/N8jM1ZtnMX03/7/3pGfXfNXbzV09W/4s8f/0k9TWSLf+U1Odq4upr6v+9/2afHKy+oL4my/8kWf0r5vmd+oMyf61k9bckH0p97WTLvyP5UlNXX0f/8/7TmOV3oP3yUl83WfvrpX97SH29ZPU5Wb9hzD+X+nasf/1ky89jXh9Tn/EzN3+DZMfPq+b9C+rfk/pGyeY39aep/5j6gbT/abLlv0Z93BTubTJ/02Tzm/tnHupvS/1nyep9z4e5m7n6NmZ8yaT+mU19HeYvJ/Vt/+X470D9VKlv9y/Hd3/qF1O/lPVvr//3/nyM+j9l/g7J9k8kx1/cVK6fn7v6jsnaLyXX3zrUr6D9TsnmP2ne/2P+qTL/F8mW/6mcH0+lvrP+3+fHksyfqrmr7/Iv9VWpzy/1Xf+lvjH1NaS+e7L130R2p36Z1PdIdn+zr++pvyr1vZL1//ts/+mpSc8Xvf3aN88Xpv469cVauGn6JGvf1D+jvjb1a+m/vsnWv4T07w2Zv1+y9ff4Xl+0dPX9k80f7Hv/WuoHJFt/8/xc8ptglSj1A5PNb+qrUt9T6gclW/4Pcn2JbBWstrD+g5PVH6J+B/OXo34P9V8mW755fs0zLVgdaOXaH5JsflNfjPqzUj/0X+rLU/9Soqsf9i/1LalvLvXDk90fTP0w6r+R+hH/Mv9s6o9J/chk/dNIjt93Wger42xfG+Xqe7rRqpb0/7jWcn4lqy8p+3eD1HeU+k5Sf0HqL0j9Fypp+VU5vs6b53/WL30bOT/86utQb95/DJ8erKpKfddkyw+T9W8h9d2SLb+u1A9s4+5/3ZPVd5b6vTL/AKnfJvVbpZ+eSf3AZOv/vbk+sn6vtpXjK9n6bzPnEfUfSv0o5fbPeGn/sbTfXOrHJqs/4Vt/qTf/Jpd5/loo9X8/x0r9RFm+r36t1K+V+klSP1fq10v9T1I/NVl9RfN8wfrXb+fqv0lW72H/jqX+mtRPS7Z8r+z/Au1d/Yxk86ekfqXZv9T/zP6ZmWz+GJn/rMw/K9n89aVed3D1s5PN30DqC0n9nGTzz5f6GlL/bbL5F0h9W6mfn3z5sn++lPoFyZcv9d9J/aJk9evM/Znt3yv1i5O1v17m/03qlySbf6PUZ+3o6pcmq98s9W9I/bJk7QfIpf9jqf8u2fwppL6L1C9PNn+Q1I+W+hXJ6l9i9D22b7nUr0zW/ssy/wWpX5Ws/hWpj+vkCquT1Zu3bcNnBKs8Ur8mWb28raW+kvq1ydZPTmu1TurXJZtfTgsV9oUrrE82/yapryD1G5LNv1nqv5X676V+t9R/Z57vWf/NUr9LuftrotQ35PhrSf1P1J/j/Nivku6/jbm+mPdHx1If3TlYXaH+uPrn9WmOeX1PfcPOrv0TfvXm+jTXPD9RP1bqL6qk+0dL6qf7Xi9I/aVk9fek/rDUX5b19tWHyf3jT6n/Tea/K9N9K/UJXVz9lWTta9/7Y1L/MNn2HWb7r7P+9am/xvY/TVYfZF6fzQxWo2X+Z371HaivR/sFqV9F/S3m13J/7CHb9av5N+Wp/13mD5D6PlJv35+h3ts1WD1g/gw66fW5WX4G8/4z9fm6uvkz+tWb/s9I/THqG0t9Zv3P/ZOa0c+onyv1ueT+/rIsv4ac399LfREzPsC9T2D+96XkBeqDBgWrN2V+X/1mMm4W293Nvf57R+rfk/oFsn9SUx/K/O8mq18o9a93c8svnqx+EfV5aL8u9RHMX9pv+7qzfXnN6zPqh8r8ZZJtfwHqu1N/jPpo5q8s7f/9Otb3/oPM39Dv+cecH+b1z2zmL9Ld1Tf2e341+6eJeX1FfVupb5Js+U2pv0T9fOpTsfxm8vzVxu/1TcBsng1l/s//o/4XqW/+H/XXpb7Ff9S/kPqW/1Ef3cPVt/qP+gSpT/yP+oJS3/o/6ktLfTff8e+q1UaZrqbU90xW73v/rJ3Um39D1NRPkPp1Mv80qZ+crF7J/t0o9VOS1QdI/a9SPz15vSz/gdTvkfpdUt/GvD5k+zL1DFZp2b83lTt+9ku9fb6nvnpPN/99qfdd5wLl+t5f6h8kq98h9ZOlXkn/NJbrj3n/txjtb5T6FFKfQfqltnn+ov4S9dlYv0Cpzyj1dcz7u9Tn7+XmD0o2f13qF1Ffk/q8zB+RbH77/i31U6ivQn1ksvnrm/0/J1jdob4D9VHJ5m9gPv+j/u3ebvnRyeZvaO5v1Nejvivzp5Tzzzd/I/P5NPWzZP40yeb/wbz/Sf0P1Pdk/rTJlv+jef1JfXyfYDWK+nTJ5j8XaL4HxPN3H9d++mT1F8z799S3kvoEuT776tOb1+fUj6Z+Iu1nk3rf8jPIbr0v87+UbP415EbmD+obrL5l/gJyfSoi9eb17mnqG1K/gfrXk9Wb17v3qO9M/VbqCyerN69Xw+eyfn3d9amoXP999UMkv+3r1i9Gtj9Bxm8x758x/1apj5X6bFK/lfqS1F+lfjftxyWb/3vz/g713n5u/lTJ5t9m3t+hPhP1+5g/U7L5UzHbMOqLyPzZk9VnZPQB6ptLfY5k7Wcy90fqZ1N/kPZzS/1LUt/LvL81j+crmT9vsvre1LekPm3/YHWI+QtK/xaVevN+QsD8YLWF+hvUF5L+9dWb9xMyUn+d+vvU55P5C0l9X0nvALf8/Mnq+/mOM6n38J+Mst9BahNdKNS8KxmuIm2Nf13V6HDVNtp8YhipvPznqwv2my+CK0ikrde+S6mtrxofoapmjVRt46+yPv89fxTzR//r/FHMH838V+z8Afznmz/Ub/6UzB+jantj7TRaef2mqZovpaqaP0ZVLRCr2ub7XUV7/ns94mgn1b+uRxzrkYr1+O3v7TD1x5ekUGGmXqdW7aI7MS7c0zb+hsqqQrW5hvmmO+03Xdvomv8znW9/XGA60+e1ma5N9Gjb5/+1r9LYbfX+va1uX6VhG3ereO9/z5f2X+dLy3x7/s/50tnt9vzdL26+dPTJXhX/f6xn+n9dXnqWt/P/XF6Gf11eBpa36/9cXsZ/PYYz0u8H/89jOBP7PjP1KagP+Me+z8S+z6zaFt+nokv893Kz/Ot2ZmE79/+f2xn/r9sZz3YesNuZwq6RUr9zbGRX5poVpKp6sqo28cEcP4nxoSq/CtcJnmqMWaveV+m9cakT80Wo/B4ztjpj1zM2MT6cqcN1YnQUaxGTMkr72r1Pu3n/j3YrM2b5/7RbhbEr7dhIxobJ2KqMXf2vSzPbFWiXF7A0hf1ebIL+QJY3gWnfCAhQ6en2xPivqU3wsC4Bbl3et+tSgDMmMT5SxZAJ3pqqTb7NqopOr906xXjN0j9h+q2qcrJ1qsXYbYz993UKsEdDGtapgOn3bFk5Tq4xLtwbo4p6w/4xpl18e9KOib+uSqjE6A70Ybg3fcDukJhUiflyqhIpqmbPyt3tqjcxX4w2V/moFBFe3xxe1jPKm5XlBJnjUy/w5lZJ536upb5zn+2O7viPY/U16swxmRjd+h/XhMJ/j0/8x/RvJ5veN75Usul97VRINt5cZ83xWJXx4Xb8RKYzfVck1GZ8q39cz+v+PX/Lf7Tb5H/Gu+tqS8YH2/FtTLvsm7Zk0rnXVvoiJjpGtyveQhWMjrRrZObtvFSupfFZOYZqsHc3cqQmxkdos0ZJ/dnz7/5MkHMtkn4Psudaf+rMd9Crpkjg/LypUgWEpiiaIpjjkeH4PznKIlVCihB7rWb9AtvEp1RNWEacKqXSB5YMZu+qJp62+dqp/AHmuEytcqiY2MT4VKqQauQNVYn5YlUhj2ktvbdEeGL8I3v8ZvGEqqKeFLSThuMxZ6oIO0UCd630AbtCZFm6Tb6sqgQ9nFIXUDk95kk60m5XPmqLK3NfT6E8HDvv4mP13/fybP96HczGNp1R/9d9Jfu/zped+X79P6+fObh+vvSv984cXD9fol9P22PG43etM/u6Tfx5O177LdOOj75ol/e/4y/8Y/2/+Xs/v/z3fjbHirnWzP77WHnZ/CV2rhq/qKzepGPFd91dKG1UjX7Z7v94vz74zr8u+pZddgr7jKHVauriTF1x036sqvr+yyqjtyXLycJyYj3X7XUg2sN+tPMpu//cuZ/SLt/11ZZ/rGc9+uSkvQYnraebbuc/pqvLdMf/MV1STym7/VXVq/Y51L/PU9g+f8J6hJp/+s7uT69/Xb5nPCO5uhQy336Wm9Gcj1ynvdQkcjwEqPCAogEcu9oTkRhdwwxzJrwTap5pinIvaRPv0SVUTFxUQBTHgcf29XHa6efaCXLt1OCMDNfpPea9ogAVlDVnir/HeWmX9mJVqDcmrqg30LbYSUUFpPe+EeWrSZ9iV8gb3jScZ2/5xrF0r8oZkaBilTmXKgWZcynQnEs8hUcFJEZXse0nLa+KLK9MtGkhP626FqfRs2+b4f9vi9WkRaZKIUOe9PobO3+MnZ9rQvQnZnxQm/i7ymyF6d8C9hzR9vciwXJev4XG9lh3z44P6DNzzyjKdSW9Oh+SGF8s1GvXMRX3k6KeOMa+w9hyoeapsrTH402v3JI9KtRT1BPAlSknDUV51b+ce1r7ruNe//H5/rLPyf87/Yv/OIef/8c5rLTvXPU/LmvrV/++Vv+znbv/0U6sVn7npF6WQgW59s29XNWJfs22Z45XM30g9QlkggqyzxD5OEpjU5vniGjuNjFcXUNsyTwL8MqWc2k9TwofqTbFF6oCAW3i23EUJ0Z3DNX2nuHO9VjaNL+LiIluoENUrCe9Kpj1baZ6wNXB3BlfYZpQjoHXVZ0Gr7G8VKnb5pulUtu62dSZ60N6z8GQxOiHZg5vQsBa3Sa6ZijPPSnSxyTGNwqtyhllsiC13IlDzTOHuSuYNMeduXKl5JVBJK3nD/PdLxI8tOvdFdImPp7jKb2XIyRfbo6MOPslvsT4BDuWe2p8Bo5fc+/ORY+Zll5SOcMieIaK9q2pMmvqrrnmNzjuOvWZSrrHvCr9nhhtdmyb6KdyVfPK9fZ16iOl3sPWxqSOiTZtZzXXBtr2UBts7/Eh6i2mXWT30QR66J55kuI64I1ok+9eSLQnQW/TbeKHhDakraHmmSMwS+BWHZMyMX5AaGqesCa+mRjfn1KcbvCHeWocSDm9Lhmc3vMO19xBoalZXr/QQPZIrGePej1rFdrpy3B4YIL+mpafhLBHPSo+W8JVeuRFyEucUW97g1RMQGLxZyFZC+Z8kBj9lGmKBnK/jn4eEsj/PwpRXH1Te6Jfzh+oPG8GhqmEwAqcK3NV9SBzDW6icpZKCFzAK56giDbxUSzt5cAI5drJmSKC5XQKjVYvqwhaDZVWGR9oxjdgfIJaoGWtWUt3dGh6saXXHBX22TW+Hj0SHmiOjkD7XBJl54wITAisyJrM/3tNIu194lX2UlF7XgSqd+2RHmx/e+hl2Dw7ZDZ70Q6H2s/UAxjf3Q6H2/dWs1KfgmNgplZdVGvVwXxxw+x58xRVj/1n3kdMb/ahdvswylz3vKNjzT7kaI1+wJaba9A123tahXlSc3rm93gC3uC6lEud5Uk/LcdRAY6MmNg62TTTPWS68IC28a/zakcXrJwjQFV+ycvRmy+0iQpN8UtggGdFk9ig4oEFO/JKv3HOW0ktfJLdk2z+cM8bHnPfiNRR5okuILuvniOgEnfu9DpTUGK+j1WcN1THNH79vRQcWbVUzqiYgq68UuUMiQ0IVm4oUuf0xHAtz6YSIjKwzMLsyb4ckUVUJhUTEhOaGJ2PtQgNS4zOazI8JnNQzi+CXqXPw3WBrMEsOz/jg2LcU51MrWXqALOF7zFcpG0Onkf3lOybcm9c0lR9U+55r23066E6aY4UfavtKWXGpTBzF39NxRQ0ywn8ezkJejzH0J9sr/l9RGxANZVYPI8qEOfqE6Nv2Z6ISWgb39C+MkrwuGOOM9c7I8wcc+5VVyPuYeYqlhjqei6S17o5Q3y9GqF9Jfc2emWOD/P7zRIcS+Z99E/NswvHUG/zf5P0389mYzl+QuyzTF6O0UBzVc43SOXTpp1AmWYS03yozDEWmSoxvrq5RqRoq9qYX9yqoini2YYyZuvZy+l5Nqts6/234h3lvxWVqTVbYabKyZMDx63ftG9H/T1tvvqhHh1u563kN0/V4nkZN0RVstsaZF8lKfUt62g+721dXKsSTWLVdW+MjrnzekAN9XqOqpzpvB4NeI3XBjlUafvEVNaudQD7740UJVXVQmx9iuLcA4qFpA98l2t32dCqgeEB6VM045XG237D4eaVh98wR29gqb+HTTsJgW5rAumvVanM2ptrhEmz5PSBn9stamzuMmyReX4zPV6KHo9V17yvB0Syxpwt0aHmOSbQvBo3e7aEMvVXqef1esFXVdGAEuZKn6Mo21aYbclm7mZsV9a/y4nR6emZ0IBspW7oGFWoeKyvhr2Qzr73lRid1mYFXg2d5Bae80bOlOaZ0rUUpnzl7NE3eEpjb3mCUpllm1fgVVXt/K/6PQvsWybP4NHmOIpkXvPtGl5pcd6ZcYnR5tdyOQNaR3vkNaY7to4wn/meR+t4L8dqQkBJtrafKqhqF6QnVRkVc7tNvkkqmmvuCLamakGz76PoDVuKHmyff2O4v/aglBjf3f5/N/7fPF30Yo0S47vYcZ3t//e0/9/H/n9vW9vV/H/0F6YdvzPPd7al9+RTf1/15cxLjO/LPG3tr1fNk8LnZr3yszb5mjO+ql3vj9mKpcrMO0rWOoGnyzbxO+y4kX+Pq8O4Y3bc8L/HNWDcWfus9C730P4qgHUK51hIjL5v7gg8Fz2mp0ID3ggIsXOkV8WizPkQIOe+2x9P5BnA7Q9z1Rton/hrM9w6OsDuA99zn/e7FPY92tbxKbivJMZH8zRqlhLtt3/Dv5PXPLY9czc2v15sHR1oW3Kvjcx0sUyXw9YEMa+7qpipzW8Zq8W/xlBatpAnN+7PBaNj7JObxz7zvPL38cKTJFOa5xrPP153Zf7ObVOC4jlRl2cd5yjz7lQ77ufmOVHJc6K5HrzMtG/YJ9f0al9Ier03JL1nf0h674GQ7MUzewr8P9beBD6q6nocP/e+/c325k0WGJbMTECGuoUkExIQDRAiilYYRjBGLUZRozUmgLi2KlqpbdWAG1XbulWw1TaAiGu1VQHFtS02grhbN0Rwt1byP+fe92YB9Pv9/f6/fD6T9+655y7vLueec+655zrEbT6HLXsb9qnLWbXbkpnsQCuy+12JT5BGkCYCOc3Ec7ga9CsKS++Y52wiuo+5RqA6MZzPS7xM4wGqYDiPsQ+wrwJMF3TTp631WIdRHm1tArqyOgVyhNHe1L2CNgj+F581pMECSRuUIs4zhXSuu+YeSAh5mXv8teSFD8H8D4bStV/9jrWf+uBzfI+z2t141g15nvWraFfNPlDL3DrJrxKv6uR51Rj7UMjRIxhxUUSTVDE+ABo8HrUJpH6R/o5aqYk4l0WZL9UcUwTTPFnnBIQdInjVnOCw47AkRvJfjWhprB8oIT/ciBhpK6UsY3F1ejmOUGsyjFIk51qBbUNzdJinvUHuFbNvVEP4XbeVk7RWj7xlo6JBuQL7pRX87/Qk5gC1e1SBvBbmTL+OKJOonga6J19vqa+lv3OLYL7+4mKEuaI/sM74PdyTxRNeD8T5GxauePzoSJT7stXilZonWw2FYj3LL/NwqUvx4VfvBv8u/dGYverBx0BPzRhGevDv2sOphXZeB+1K/V73cGqR0tVBrrYe86ln37eHk8F8Gvaqh8pALtlAnCRzvqf+Y/eqjx+L6Q5k37fv0LjXdI2YrvZ70zXtNV0TpqtjiaK9pmuw/cuBUhyElOcUSODMQ77T7U40IS1qZ+NFuBtLZBgaJ+ZrOaak/G7CtC+IdojBArY/Iy3JArYfPTnWj3Q2yqV1gzT7X7d3T7DfPeTZmb+oW6IyZYuq8iUaV7ZoGs/p46DcgJ93JcbBQsHvLooumpULjQPTLAM2hP14gZ4hGhrsNTRl0bmLDsxxjAtg3JVsuImrL8UHYNGknDUO2JnsAHa16VgetNdSlUU35iIYczcbbuykOObF5fDbOgKkNz0IVopQeeCx5q7EeC9UFpjzV2OA6rUStiiK3pdZNCOnjZdl78eGYUlnmY6GudVjbn31i1ooFmvwwwJ0ZdOi63IWQo9jf5K1IqiA3M2qCpCVYxf15BTMO4R5V3HHBh41wXQVER8CimNXc8x3N9gPObbAbrADeJQVwcJi5FvYf/dif5EPjWRfNX8feSjGMi8OBqZkHo/BUlUJLUE62K9pA325pRoL9mWmagHtKI2rYr3Y3s8YS7+HlDnwEhuK/EJ34jE7AB3IN3Sw+9R5Na/bAdaB8n0Hm45c84OCt5DQFJyDI+g6kk4SN7E+zOECcDVXdy1jJfsHe4L9i21YaN3BGKSCZ6EUtAHz3l99BP/PZq/Q3g17DIIo/2xgAXxGA6GAi//luP6RR6vnwN70Pk1s73qlg75DP3Uw27t+atx35DP+O/KZ4OUjadxzHq9R0Cs1428i/iaX7C3QPq3c1xjLimnhpjyNPJxBfl4z2OzzMO4EaOSm0L+0YAxKglyuqx4fg+1jQWEdf82j60Lz6AwHWr1RlqgZBY7iftpV04JUk+rAPZpLZb+PaYbhM1tjQrbOgO7mBpasCXJXOS7WjKVH4ejYRGhSQiRx41tKORXboZrFcMWYJKg35PdhPse80kD8UzOuiSPxiSlpt07B9XCY6xyHcFzdBb9QpbyPq+Chgi/ucg4Wz1ziYKRKp2Adkiw5uSvRLjg70k1w8c36Kk3YMBEPfhfm1MgsCNoxuBjb51Sk/Cn7MOy7m+FGonw4w39LMOQPuhMnQS+0907CNKQrDSK/1IGQHEJSDHn3T4h3T6Ik9xukdCk4A79wX9ZrUVxpTCvmtRRTxlmooitxneBCr0faWo5CbFfiGgynlNMQZyS7BmOuxVU7pWD+b1Muk9UyrQ7r2pYJQEwbBDG9Blyja/ZNMHOhyB85hMMx7e8ofyWK+d8iOO5bKX+ld2JX4jYvP5lbTBvj5YWtirnMP3vPXCK75dK9l1xmyFzMW6DrGMzlHD+X/LcqFeJba7xv9b6TdWL8KLZEfKcDfltNVNvKUSKbdRP0yJyYbOXTEXu0wJ4rWm0yuyu/B0FzYdwqX0dL1pjE+UNJ/CFePHHyPhbFB8TYZ9CySsrVcWgIxFkmQLxyD34DcgRqZnIMJbYqTDUBx1lPYgrKJdkWXewis9q0pIMf9DhTBSfUvnQCxJRjsY6H49jJLSWt7aEihmZwM70p85yXxCh21XnOU6RfRy58BMxzniaoVqWlIDsLV0/jYqNhYSW+G/jeqDYsjCKnFxZx2dkGrFqYPRTfpuLb4rELFTBy6ZcbUVrKTkZoi4GS2mSoxdlxiCwz8SLtV6DEq2PdJuFMT9sEU8SOgSZgKMn0Yn0T07Cf5NuRcAvOix9gu6zHtf84nBHtNx6C3/EjMV9GIxaFjhezojtxrIg/GHI3TsCZMxchVawXczkC4QTrcn6Ib8hX20RHLOwB6o27PVq0mvkyEIMu7I+E4KMmiHs1YyIXR4S7HPI4RrtcMkQ6m/bkBAwdgrwzfrdzgoAcIuRvuedB+Uta4/G1qzQxLor3BS5Z5dHTxJQSnm2xD/dGjV/HK1dJGZBqIeUe6mlqiaOTk8UOkxslHd5xGKIWjrOKcuSL2QPRLqRs+C1J2dYMCjt2VLuhXn1TIPl1qtsNq6T+aiiciSMwJOSpKnyPgrQ9pN9vPJwOaCHNow0C52NGOKSzoOetq4QOBGfUmWA4cf4n5irdNUewpNLJpkCKIzQZV0Zwt4ygtWonb8XZjtDauDqauyMJOlnrxPmfUhE6Oa79gLsNBM3pnephkNIQmovr+N2HEnSu0akdCikdoXPjxgXcPYagC81O/XBIGQhdGDef5G4nQRdbncYRkDIRujhuPcHd8wm6zO40p0HKQuiyuP2sEguYQPC7Ap3WkTgGEX5XPHCVHgtaAv5gsNP+IfISCH8wHmwyYiFbwDeGOgNHISeB8I3x0KlGLBwQ8FfCncHpyF0g/JV4eJERiwQF/KNIZ2gGpMII/ygeudQwsfliyDdR3C7oDGdxhGNcOB4ZbpouI42tiNuBlG2mjIvEkZkzYxxiPCLiHN4JORFnOrS6JjDSycccjSM1CiZyYCZKrCOj5IcriLJySxEvcb8/FmuCts9L0N9fVkn7mpwzy9uDlXTvbx7dI3iXQ5aTcq/Vj19XEn9lUbzM+elVWon8MKtIV/L3Vb6uZDamPVrUtsu5eo8yXtorXm8ez/Rm5WbEqyC8miK82Vew5rmkxTgL5TGEJ2aQBMyJB0xClKne/Ni2t7TOEib3274/7Rd7Tbv0f0gr+4Ot9tsPcWpmoswZLGl/C+MjIv4YpBG21wZZkXc7wghejB8pzs/J7dGWsZL4Wfl4xVvpKjE+JHjFNib1TS8qVFYUocJO2BMKJU083/LtXKpXa8KGk/qZA+kP2qtnC03O3SzOvmDdiXKxm+TTmv29ck6CdqHLSkE3pqWT2GmlA9ry30R5j9kbbuJkpLHFuPI31sMt5NeJGB2M1tNTi+wOhN3Rap8uP5TniymPST488TDzdXsEP2y1T0N7imhoTwkNPWq1T0OPo10kj4buYP730N/M1f5c6xRp5a4uwGyE/0bUvQfXrKF8DYsrlUZ3cyerSXbCyTiWEO4OVR5hcXWmgE+s7UR+NcURXj1U3criWouAZyd38rlIdxFeP1RDfP0/An5SrhP5w5SK8ClD9bUsbgzhBF8wt1PtQNrbA3H9KubOHmpuYwSfu7hTOwGpL+KfOtTCfOzbBfzOGzr1OUh/EX7eUBvhgTsEfO1dncaJSGt7IGabMDSAMcGzRclPPdhpnYrUFmMCFgwNLoJ4aLtOMZs3dtonIb3FsoNXMkFtEbrxys7A8UhtEd8MwNAQ5hReJsrY1t8Z/BHScuMu40Fj48jgDo/KHQdSp6iKtj19tUd3BJ1rVzoFryClrAswrhKfienzPN7AmF4F8yA76QzIKmdAXS3yQJNOx/fT8V0R1nfS7lX23y+9/ss6p+fnFv1dnYefkZ9T9HfNamk/lk2cAX+Hpy7KJk+HPieS1/ncsFraqxS0ntnkGUC7pzTC4uzJvAaUUvpw0nzKmal6Jd20WspfNAcZjOMWjFMMaHPPgLbY6d5c7HbKMNWovfAF84vG9Pzv4At+jKV+7Y3pnWJME92L4W8Flv2J4AvmC75gBye+YIHgC+bhCJ0v+IIhgi9YIPiCLhyf8wVf8FPBFywQfEEPjs75gi+4UPAFCwRf0I1jc77gC+7ViS9YIPiCc3Fkzhd8we068QULBF9wDo7L+YIv+IVOfMECwRcsRL5gvuAL6g3iCxYIvuB8HKvzBV+QMSRfsEDwBRfgSJ0v+IIGQ/IFCwRfcCGO0/mCL6jz+IIFgi84D0fqfMEXrGaSL1gg+IIzkS+YL/iCMzy+YIHgCy5CvmC+4AtON8yYzxcsEHzBT7Gf5gu+oNMwy3y+YIHgC34i45AvmKWY5T5fsECs/meLOMkX1CmSL5AxC2RMlGJqMSaaj5kvY1yKGclj3M3HnCW0byYrQ16iHEbGdnqz7Mffw0vsSdsXefR6AY7Jcz3afvF30PYi3MR5Hm2/uIS2r8vTdj+/TsToYJfQjtZutP2Z/wPaTvgv5tfFS/fKg2wqiS/wHroX//JqafeUm07xv/R4gEXItdMO+EX05KuS1e77yC9nYmGYipN2U8sAvIi/K1uOUrkipMBPoxyE5TG177eYZ1zwFZhnza9Ys0a7u4sY2T+4LIPjYirX2KYU5oK/K1NHYUho0z6NaobHEw26V9rEpnB85JKYz6wr2Jgc7Yv/BL8/mqddI+7116RLodjWj/i7kvTIE8l9dZnex0vvXg7yP8V4vo5ov3t9m5srxXcQT0kSZHfNzxln7dWXQoEnpbLF3gG2tA+rv7cAM0C+N94r6WsKHkZeI2B2J84RvIY/xlrulWsB1W33ek8tSRvKp/XjjyiJD5bkTX8z7vVp/mUla8HRefjPBNzw9gjaED6N4HN+BtXsfbGXmj3pMrGvvErpTrTZtWAkXE6wTG296Pd9WBBHTfbkn0FmcjWOHCZGDuldMjkNn9WQjsa0i73QviiXx7THvNABOI9iZHuQaLenyx26V2Jk84vhGujnnKU3eisJp7Hn71Os8b5b8u1t7GfQxi8r0v0/dq9cE1yhe2XYrsuQr5W8q28LuN7LgzDGFGH49pX/wniStHNzfo5zfzYkGWlNMrHhYn+xB+guLxrxC8hqQmvSUF6fuxjm1dzPFmiCI9XE97zXA7eJ+TYKc1qMOdUiTfgRzEu8YjtiN+wHgps1xIz8iyLLS7KMi+VgNbxyVCpHFfvFWM7Jspz5qihHFe1UVE7hrdyjAYeBtM/n7KdD2U+n59vJWCNpVs75OfLv+l7by99n+aXHs7hQDZ8gtb+8aD8rsqZ0P0vz+XmEUx655p8LewJqw4xriy+b5zyAc0vUna41E+0ueHVMQ2fm2k9dLGzWG40gdPDTRIuN8qwwGU9z5jYZKrhK2upQ5mLsq/ZYoTl9EdOmVLkrrCKvvw46tJkYv8qeKfrpaAznisJHYnhaUXgKho8oCk/AcGtROIPhqUXh/TF8WFF4JIYPLQoPw/CRReFyDM8oCocwnM2HGzUF5wRzyMq0EXugidvItQxGSnUS8rnzEn12mdhrIPyYZw2bYifj1z5gsnz84bvFv4Q983O1ED9lt/jLMf49Vog/arf4VmpNoxD/w93iv8T0N2t+PNW7cS/1nuespjGM8QfL7wIZ3y3iVQzL74B8WNa7EJb1LIRlvQphWQ8/3LiXMjowj3mJ+8hiB7nET1g7zrawlHVxJhCvS/4oeoTXNjrjUg3bcKxfgd98BM7PIxnZjLnuNCSkpNXqEDG5QkyqNGZaIaa2NGZmIWZSacz0Qky2NGZqIaajNOawQsy80phD8zExbkJp3JFFcdZucUcVxdm7xbUWxQV2izu8KC64W9yUorhQPo7mviV+TOjxAiB5lQBCDhDPEIwXzyhMFc9yYRMXgMHCd34Qhgm7S+qtn4rnSOFzO4iU9UbxPFD4kA5CPYTYaiWGvwT+9sffOPwdij+6E/lE/J2Fv5/g75cM//2a/i2nf8JlTwAk/TtvjdT3uJoxx+gxFrFr2B0L9N8x8OhlyLOe+Bni3SzkkivEd1v43S04zPYVnoxI2im2S9WMgl3qifaSEhtBqZtIwWIc3duITz0sBf/C96twZqQnp0DHXN7FUZ+ekIKp+P4Ezoj02BQMwvfjsSrpMSmyLHRset83BVF8P4DeR6Yggu/D6b0qBXPxnbynpwenYDi+X07wWAp5/G7nIHoPpWAkvt9H70YKyvH9UGEoYjBjkYHtwNYY687VXxG8ldDF0F2N+KB9JVpL6a4Iuu+C7GZp96EZf+NA+vanvk6LlgEhb/pryydrdrehkGvSF2t83vxXHm9+PuLc6vHxv/gOvYuP04kYHeyXuN7d/j/qXeQK2HJvwaaExirxr//BOowV/OIfmSn4xTvpybKLroa6BMrpl14FdWM0yC1aClG+FJmX6vr3WfZnS2DVyOzlvdA3l7Ao1tV7Zp5lZ0+OqrRCRmCpziG3eCn0TD/Lnn1ydvHV0He2WCs/iaogbIap/LH3aXAQtSFyWVQ2UdcMrjhUH0FpdZxLJ2bwvVrHcicugb4Z2UlXw6pkdhKWnsxNwpIVKsNtiOq7j8mlRrGt9Iy9jMkISD5rFtZjELUvyqa5W5dC9rarIXv7VZC9pRd6VQhkb1kCvciCu6bRy15i79K+N0DU8uWXjvt8W/g7iT6QT2peLN+cmo//Y0l8yIv/McY3e/FBL57ywne2hTG+FDOqTm1jucexbk8sgeyT2Aa57JPYBjlXy5SPwPbWwDUyRiVsNg3eN3WqqZibfj4AvZZulNkotsCqX5QHYOC+B6fZ3Oo3DJb+ILv+athsIPaCfk1j6a1RTjSL1pIHsT7VNIZQblhk9YJuNjRXQC8YVsN0F9qrl0LbiKuhbeRV0LZPL7SNWgKNyEV21/wJsX2tZBf3W5loj9xp34z5koVd7mLsNxxl+CWX4pfUZi/FL6nN3FoFWxSL91WzEb0a1lLTBjL1EZiKrN9UFEeOMkA9SgetX1WFxUP6E5LHKIe+2vSbvt0h/Y1Yu+dYT6/1x/oab6yv8sb6td5Yv8Yb69eXjPUbxFi/Lj/Wr/+OsX59fqxfu9exPndt8VhfVTTW1+x1rN8gxvq1YqxfJ8b69f+/xjpxtSQvXLZW6udS5oWQW3I9ZJdeC9lrroFs73U01u1s7w001gPGxWwd+9dCs49GukkSuSl6sRfTD99tbES9sRHCsXE9jo1rcWxcg2PjOhwbN8CeIyLo6RHvXivPG1Ney+y2KzDdL65BDr3tYkx58Q2wFCyb5Lj2S64XMvkQaOEB9obCnU11A/CGyo1NLbvYppEDkLv8eug1FLVv9hbDUK885yhDl9L6v4vHxY61kjYOY8OZK+RzSYs/WyvthmmH+e6yHqdHaOFIe4kcOvKyzDkdfg3VzjDeCcuK5Ib/rPVpbdgu1oMM+PCEY/tnmOhPv1/KrZSbXy/CD93v6wkvLtITXlyiJ4zd7+sJb8Ux8x9PT/iZ0BPS3gDlV4k4vxbrxMUQZ5WGy7trnhMapxXIzSKMVxhujGCkOVwOKY4w5V3mjiAY6Q1vg5SCMHUndzMEI63h71EeQZj2MXdbCUY6wzsghTJxXN/O3dkEI43h7ZDSEWZsVNzTCEb6wjshZSDMfM5wzyMYaQvvwbGHMGuyQXpsgpK28A9IfRFqJ0zSYROUdIV/hpSN0MBYIxa0BZQ0hXdBKoDQ4AYjFgoIKOkJ74ZUEKGh9UYsHBRQ0hL+EVIhhIb/bsQiIQElHeGfYGT4M0/rdqtn3yv1QgfcX6p38/Xa9QgfAqTXvkSMjEqh174EspP6IKv0wf6cK01IQbOTVmJ4pRcu6LdNjwYeer8ca9k5mO5ExJ3XB+t5duZKWB/bUJudT89sDmHqhsnrayOcyqf6HH+/5AGyzZhuIqbL4hNT9TTPUp1au0Q/QvKs1I/0lcA/ycNXFu1LIW26X+4vZRN90OOggIuzfTNAVTa5UoSJ5y3WqXfer3m8TsGS+HQo6NH78P148R5j+wltiISvLIKPzsMLunZfP3Lm/aX6kT5o4yuxl4KenudcjCc+zEUJKgCu26oEeE/iH4zOZ9K7O6JVC6gEQZlUwXdo1WWYzg3trytsnB4CfGrjdIvioNUI8FYzoKYr9tc1RcZqzIvlGAsi1qB8vBDvqfk7O9W0Ldc+wLLs8Rau8ecZi41lR2L8kZjqSExR4L/67/d1gDdD8X7VK3n4jSXw1/Pw35bA377f78ObSvr2vTz+70rwt30HfGce/pu8TpL+PvfgMxO3iDERBMm7/Mcbf96ZG83oNi4xlhq3G/cuNP7q2es4iEn9Zjwg90qaAipZsqjJvs10UYBqLDFuM1YbTxovqe8uNB9lZLVvid1OgEGYJgb+/kq7+ztoj90MbWU3QXv5b6G94kZxbuA3cGzlLd6ZG2k3VvOAXI9y038LTQhpn/VbSFc26hW4mk5gMUiyZEdfsjr6OUtyXD+zZ9k1Y5I8eXJP7iy7Idk+47dFercjH5Df2IiyH7WLyM/9DX7BvMQbdiJvDydsxr365hKEFyBpnw1FGksWlg60I5RiyJayRi3mzzsf2Pua0eXDExG72G7x7AdK15LddaBHO6tKxsGFD/jjY3UJ/OI8/N4S+GV5+BqQPKku+vvnD3hyoi57mt3O7mVPLjTe8Ppa+k8AuOEBqZvurhlQHH6csgra1HuhTVsDbfpqr23FWv+Ar3/rqvnA087FMIb0Zqswju7ZIesKF3spBVfBAtaGaxudNInyZjBUYXtquGZXIsYvE1Tj30S/LeO6Luct2jGw2A0p65fYrv9FWbUrMUD2g5ZxfRrnsqGk1ZDwzNik7wN0UifG1f+TPAIhYQVEJwgbFQVGKaNgFG9klbganyR0d/IMBu2yhCDZlllmQ6utmfMSm9kt0G+aLP1lCi4i+0hFxxy7nJ30tLucj/FpBzpCU/x5FTZM4ziaG3Ra5kPCMhtNAzqs27DdNrJes8vZJvJotBBq/15Ab8Ect3s5DrNtsO2+5R32HUi7R9oGWeESTqDD/hOum5JiB3D1zFpEsTcKK93PqB5B4h1luMsO5NNFxVyuxPFSL564IvHzD1iwLz//qAVH5sf1/qv3PCtAfyc+WLDl8nUQcx/cmw7i47wOwhYn6pDWIN4+QDzPFKhTA7jWjeOXnheEnpodbLpOMvrufPB0XqyHmLgXPtjxxvdVD0q/H3SmJImjrjHSAh1Kl9DTHiJOaThe+FUM01mYsd4p7F56Yty83XDn7QU3ISz4OpQzd8M987twOdLHJ9gm9m8U0Qax0ecY25kiTofEPDniEaw33Wm5gKU5rZ6NQNqz9QqIvbDH6YmcR1SckiWLQq654n0k2Po1hsquMXVh578YbGOpyYwlpmpuMU2+1OLGEku3tlgWT9mP4HxeqxyuuwF2c2bfSnBD7KrMsAiOtseUFwJ2pDGiQdfs55UPLuwPhVjfT1EWCwRY34XpD6I2lU6lptg92C+V2PryDhRPP/FQ6TiRuksNJj4kz3f2iBvOCrrL+6CDPUbWHnvoLinmkUJMqjTmL4WY2tKYRwsxk0pjHi7EZP9v9Hva3vRzRbS29SF/zV1bshb78KxzfwltLsAfEHD/vMyRD2kl52XWIn/0ALQp9xfZ0xz3kC9T/KJIpvhFiUxB/KCUKR6ks+meTPGFkCloHae52oH50CnPFKaNs6RJMsWXQqZ4DHsYYfwIlWSKL4VM8QjKFAhT7tNJpvhSyBR/QZkCYepVQqb4UsgUD6NMgTDthwbJFF8KmeJRlCkQpv+LkUzxpZApHoKR+hcen/5gCZ/e9VApn17mrTMLEP6aqL+L60kMcnw9ftu7jDxg5BR6f4f2RBU6CxVDmpJWYrg+b9ZQdsxVT9nGehIGr8a5Un0K8gujiBNwTaLoBkwzNVPQ8q/TP+g3VbbFUnm/ZQ3gjImsOq9vGYW32CZ3A5mb4rAlGIj0PbwkZAVwhgwsCdvB/nB4YFpYC/UirFeGGYVp5qTfdU3XyjReBktsxdxs26qoH0pCWL9AEPoe3BwweX9QHVj5sBvK3HMybA6HuBvJXDQbeh0r3Os4kd5oINJiaFF8hlpAi9Jc7cFx8kPQnc349X29fa/37eg1MNbQjCVOMEKbki1ccwQmt/kPcX1DTFViLuHBCMbyJUZQpCCspJHH0vNYIcLCfCO7Y/VHIswdRT3BeRTSf6DyiF5IWPo3FMaczD6L2lVCR8NPB6I65M/mHv2wPOuUrFnZHMNVsd4xkf7rfDKz2ZUoW4l3nLEvczDvT14pfHn5toOnPCx1HcmafmRYtuCgqIb3mYucYCYZgs2cmT0JjXqbH4XTxtvdF2scF3lcjOnfEHxJOZi8AuetHD+0QrnVDTVY3zkdyr+ZUc+U9Oji2JhiQkONRVYeSO3flRiDSjEqPAwbMd6WGEZMrCzviJDEfpuwtWTiGh2U+lnLIJm4t6b61G3MNXkZcs4mx5GfmRMUbbJIsa1pyBfQfndfY/pz10rBP2hXXm3GcaVrXTUXqd22bSNTAu7gZbalrLzRDbjBzHGDoCVkBBtDEai9JwS1v8G+C9sDdR+pQKOzPxhk6e094q6QoDXKWhrUlJUPVz+DMyTkhjMnHAQtESMcQ3Gh9ndJ6Lcw5e8USA/pt5SBcdYo6MflIxZlsCwWta6LRWKNMRzbMYZjm2OiH8aCIZpHPIRj4v1eK6S40ZWDx1bRTiJnDq76d9uvDO5nykDfMJoz7mDqj/STS5iubWbs5NUnpqwroLv5E/aUE7VCyPWQz+AgG8W8Ggsd5PGCRpNd5Sb2UpG92c2PaLAf0D1aFYISPoYUsgMeFf//Iv4/Iv4/LP4/JOgnLm8wCcS1M2IvgO7oni54iYK9oeXRT9uTU+7Bcg7HZ/sV1KtvEmeJPQPcFLzJLjaI/EA6n5JdKPIC3zLJE4iw2uNw4lfVlPYYft1nRMt04u3oTP8IZyinZ9w4Gel8s30qvrtG96x3lcwCL72ePKUr8bUyF9N+XpK2K/EVQqOa7ukm3npEym0usIm9XNVolryOY+lQrjDat34VvFnyScTzCodN8RfJ/5NVagyOIXoF3bCZcafPWZWI5H21BRBvnGjh+8Qqy/P7ScKTIdzD4mw7tsQgwaV1wN9oh0WhNn8y//ZE/u3x/Ns67w2Y5DOrQJ5FJprhiD4n+3rpa2Io1YF0MSQXutTXHQquYur9LFnuzlo51z109dlkJZLDlUj6y9Cgw/wruBadzDMU1mtcYZouZBJfIu/9ENLnANStGIdzi0PmdPJi8qGYh0y3bZyDWpMdhSVBjEM6wvTRsFXGBuxAvx2oQowArhV/HCRwYiETMq8g1UmkIwIrZAevfLYr8YlFN2wirinWifeNxvRfO+yHsVzEPT/N2emihLup9Ltl/rYd7LulJ8H4BgiG4uG0Qud/XwU73Bg+C5aEObiHZHbJGl0rU0TscH8EkBddalviLPhOS/POhMuzbdsxvF/4OjE2lug8sjkQVjP3hSGdKcyxGAwTOh0VcH3UwwMTwkNF7jsN/N5IRHUPqP8wDGTB1/ChDZsdsPujgV294ERZF9l/iHyMUUaP8wZZRQcaAyShvamgJGKxLqPGMNkOd1Z6bAEzBCkdeczEYOFfJ643I/d/hH0mjvBGvRKMS91ZXYnxFA70OArHfEz3DII8gpBY+Aio+zCKWOmwO6sj8IjalZiIMcGAG04+2tX8qbVml9E4GgIDTP/udhG+M4T9dsqQNTFglOFfMmQUjcFfefSH/EkHSIZiv0Gqj//u4vl9orZHpV0ZzXfmyULEaybw9yOMo7vs4tDK42w48l3ns7jyOIurFo9r3TyuP8LjRpkSNw9V4tZJStzuUeKBt5V48H0lHvpMiYfP1eORd/S4EzHi0eFG3D3RiMe6jHjZzUa8/HUjXuGY8copZnzQGjM++K9mPL7BjA952owPnczjw1p4fPgkHq+ayEcmhnPJj61DfhDrwrEuymwrrg5YcW2RHdd/HYgbRwfj5mfBuHV2KG47kXigORIPbo/EQ59G4uGvI/HIqU7cCUfj0b5o3FXceOxJN1622Y2X/yQWr3ikDOtRHh80vzw++LbyePzJ8viQN8vjQ78tjw+bivXAulRhXRKyLkzU5fGiunDkNcmTloa8pA5xw4C4aULcsiCOsnE8QLJvEOK42sTDMYhHyiDuDIJ4dDDE3TjEY0MgXjYM4uXnsXjFQVa8cqYVH5Sz4oOPtuJxrSI+xKiID7Uq4sOwXYYfinWZsltdnsC60Al7zFcpx7r8ButyNdalncWN8ViXg7AuE7Auh2BdjsO6nIp1OQ3rcjrW5WKsy2VYlyuxLldhXa7DutyMdbkF4hXHsnjlCSw+6EQWHzyXxeOnsPiQc1l86LtmfFirFR+uVMSr9Ip44tCiujxZ1C63Yl1WYl0ewLqsx3bZjnUZzuJWFYvbCRYPjGPxYI7FQ1huGMuM4Lc5U/lIx8/rb7QKqp3w15L95l+u3t0XgFxX5z3qyy4bSmSac/Lwp/I+BynmwkdLdb4bUKZ5quj8/88f9W0gL4HsmKdhUTRbuxEWpbprXkRppGBreWU+/6dLyl2ah2/M676Fjfaje+qyT2QFXfbTeZvwGEsU6bI3FsEP/h5d9s27fdfT+F0bi3zPrHhU8rddziaxD9jjHKOC2J98icKMwkzYcCZwFbZ5hEPeJv2hR+W+9TjBmz7n6wEgg/LQOCXowR6XMEXuZZFtZ9Dz9/sEpqd7ZdyaFLsSMYPIjdh8JelJEzU28cW5BTIHst1zy1fmupwQ4eh9OukQTkZod02AJ1VjkJ+DJXLw0xM+QtSVwqfV5AL+YMLPzZN1JtlsZZZS2yR9qJT3pN1Kl2VjvL4yX/Zuecb3nmfgf8gzsLfvGdJdM5ivNW3hyTGiUGixZfNa1w/dYBeHlgdsXochNpN8K0a8M9PfYvvSvTyLXl/0YjmH5g3JpxyXtSqkldokpFDaqSDryE1kw6ytn4khRj1PoVadYl5i5ANu/VwMiVQUajVkGgNsY93Cp/ZpZTIVjZNWVaai71s38alkSr0EVhigrDt1hQnaukE0XxaYKQOhJijLTd1cYYG23GIWxSy23EGtVtCk3LHfLHdca4C0ipsYtlJg/QNYd5Nyp7rLmJdkzGqsuel/R3GadWueGol1N/0vaTVlKhxF5rrLn9onxbAmHKx1WarPutOoFkkzxUX9rOUoc6+wsZ62blPMIntE8+esbFTQpD3pMo+37nhME/dn+DI/ndAzkQ811Ri45W5Fm/48ZI3nIWZa5K3iB5nFR4D7ZffsodyZGzS7Zw3libnBAD1rzg4GCd58dtDIhp6HsfeMRq66nC8GO5QNPw+Ltm/4iMJlyE1lI89D358XDWzY9dRHV7w62HnvkJpw2BkXHg4U+uyQAzF0ULgSumen+MUb7XBTGCWaiHGJscp43FjQpOFo6WTXUb36Tm3D/+k/07t7TO3iALgX1K0lz1ueLaw+Sq9bjGHOrj9Ofxa5nkvEXMP+NhadU27CIesW00jGsLXo1+uvoJZaaFEfExYX0HVXEAb5pFv00LpfEsYNgZQlMRQBXf9LwsD34KJn1v2KMB4IpgISQxXQ9b8iDHwPLdq6/krC2Bgy7qceWXhFMJANPg+bQ0GOEv63q+7uqangW4JBO2oXfBjsfMzbw0w8T/uLvNsZQjVihKuwwtk8/9yOt1+QiHncEFmqE0/11WPSzrvbGcZDQo4aRE/WGA6Cy1sVJnYAmXqkxviRClO7E5V8GM39fz4H2X/8HV7RFBXjtX5dYa/outqqM73fUPgrhqG2GszoVxTlFQVxTKYY/1ioV3PhdxNX1WFCCvsZHP3ys5Dd/AJkt7wIxixjrDGV7Ud7IzpKU0T/JfU/4K/Sv3ljAOWqbjeZVknadycuIXseZRvrV2FgnBqEy67bqmmRaVgrd8oTbf2qOoCyO5bzD+jQ3yMrf3UukOye4bbOTgbhhyNTEYDXDU1tMRW9VzPMfl1n6S9S+q+gu8bks9SoHtIKowfE3rUv/44Hea6T+uTXWMcpYv0RvQx9c7w+Zn09/prTSKe5a58T2l8UL3hdVkO8vp70jpVzVhZhBXfDUhErvXPlnO/F6EGMnhS/EojyckZ28o7QCHN4BOtG9164NW7S/cSNUZu8ALkvnsMeP4HaxOlQyRtfq65hv2lKq6mxVtqHvS59TEgjPFoJiOqsrsh9Kek+0czVlSnzSui3dKPfNr6mcpfZ3dmh/Op6olNhksnNlIUYNmIEDIMw7gp0zxzKf1dPuzdhTvtCKRsxAvrX/UGJ8WCQMP48guhbGFeqoJ0KIEYQMUKylI0hKuXREbTDEiZ5JGBcbtxgrDDWeJTd8iiove4uj757b6Z4K7cvbn7qLuIILIErKGrAWy+C6zbSm5F/M8XbU38kfKLEqSC23bfPoQQWge72H6mv/JbaLwjBYGsoqBov4X/F+BetJcagVhzD6UNRqmH0BZbRHwqIL/ir+IKqelpvwjQr9SIMw8OYWYJheBhf74YxIo9hCgwFMYKylDFBUUoBgxmO10JiDaQ9jnVJr4W8N1O8PXWrzy95rcPpifjKulqvdbw3U7w9dRvhE6+QUuQIjPGoQmtKDMcg+QQcJM4dnB9n5z+MUpcu9gCW/U2DY4VecDD0wGhc6oNlJsYsZEP4ILAj7FP2yaLPynVofupkMzwIsu/hyvGz5eWqxo1y4Cr+bPxp5bDo66c6F11+Z4Wlc7MCuIW/AP500kUtwJkaxz5cwF6iZ4jCQ4CU3Q4QTLxXIk2MOAJ3KIYJjs8ohZHiuRTGZ2xB2Q9UyZf69iT9fyvlO31+0xuB3BtVSrF9iZ/2jXxaSTN8ikFhzeP6ZNrZ+bQBL+0HmHYFSNsNG+dxkg8Wdvg3gxtt5cjnImS0OCdxDbipVsXmBGkSO2e/ALeuVbUVghwmvGWgLHDt87AKqb0NrTqmbh7B21qJd0JOyMC0GO48FLkObnMMKxQefSi+K8i/AJ2GHcGbmm0Y0byNzUXq1JOo4s1YetvSv0MFF5S2NTN3H8je8Hfom33vqS06GEff8Cw0GrhGn/P4vDcMnW01jIsuOeeheelIzLBBwPimc15X3jAxzjSr+hZTrLCx3Hz0dc9CT02c14rTZha1ki7zCwGm0/sq2254EbYa+iH09gKkAwgNSOimUwcMCe1ybErJIqxwVsbx9kUOfVwTFtrEpewSZ9n2R6LvcsHHcuqhiNdTYWzTlWMWRZ9i1F8IVegZJr548qK6pxRX9bC0RUd7MfqiU3L/eg48uOlBLaLnyB0bV5g9iQPsZRAwf/Fz18pcMRhym58TEo0mdDDHqGKXGbEfDNp27fkqkC3nuvJ1Df2WxdLvLTrsKavMfvaZZybsH7DsCQEbygKnnHLKIQcErMD4ANX/ANuy3SHk9ZytqptHHJH7TSTg267c/Li00To6gS0KFvIZLxKfoZKmLSJDDFTiPBCib0FGnd77SKcZkTZaUlq8/XFpK+pC8kSy8SyDFkXn/aqx69eqor6Odd6qKawv9zouob2gyRNMH23Fdn6dscAbmElf0gV3UibhQgd/BlqQy1nr9jhDhB92t7qhljzeS2+nhR4kuUHaRb78uNQV085tGX+FfP6+eRdnnOZmUPTTS/QUMkAI+8eDo5SwYeRT5RSLUN3DMtYv3LDPUxWukXk3Bbn7n4NF521oW9fkryKLzt9w+rrDKUR2A9Q3y2zbbEROeYkZNtzBK5ctMy3zvouFzfBrETGH6Uc+LSKCTo43Y8wwYvz1cEx5hdFMIs+WnfBMiZ+sYU+U+qp4rkhX4NurHe38s0RmH/mEv1/6Usl+6egnfFn+HyX4++fhm0rgY/Lwfwm4r7vIPLGnH0P6a/Lw29g/8t9Af80e/Dj2zxL4oXn8TSXwH3rwdvZSCfzoPP6/vHP1kuclW5z9v1sXMeblonPrx5fAs7X90JfEcTzw/VoJyN/nctwTnl4i0cEdaOMvQ5vS7/lkp7p1PiH19dnp/cL2tgFi/GCIKVXIkelQNyYJDYkqcHNdNb9TGtSxCRv6ObwRUxwgyD5K2mlC+k5SdQ2tCART0zrhyPds9mXoc6dyg9NemUwj9hY2Sp0P9ctVT/jnIF0W40noaZ7Aq53COUjCufYJX06g2KTw8FHlec38LcZdyqk9r8G1egjKhcNxjZ/KHZxJh3F5ipjuW7aVpYoydIuinEw7wn2TPajWl4kZCWgcNgvGD1PBrUBqo5/D9rNxRbUbdQXcQxvOr8dvnMRPx3nWEXgVWgIB+9qgEVgSNII9iYm8D4Ihyg3nY7jv4HjkJt7wXDk06lHwoZvVQHPDDxU6kaLeLaxUPoNR6mik4cVhej+HjcSSgwbt+NDtEXHzXwrt+JwrbpIotxcgnqu6thtouAAloIMaNmKdh2Kdg41BDZD7Yig/PkK1fRbLHftOCExcxHmFAnwQyieVsRjtIfyTNdomdETwWyKRUO1ntnxXIyH6nmbkaq+NhNUlkXCkMVguvoJ0MpsNtXnswr3n+EfmY/U1NHxxE2PT2Dr2Lo+HwLiH23T718H8JwHSWogWCa5+uKfmEH5nMBgmm/hYROzRR8Kw2bHV3kjEqf5qGyP9PnciEMOhwK2oKDd5ccayYJplWrSamMihpD/nuC6mx1FsP0TYFivCYw4Df9c+5nDYbFm81wFrC64uWyyHixxZFDLIN22JskhvlEWXVACLlWG6ioqBJZVWtL+ycmBapVnRi/BeGWYUFuP3bS48ppEnxPsUBq5F+6KZux6HJVHbohbZHI2q4ssqxO5+RRB6ebRClEstp2DZ1TcilsJjlSBakmv4tZUGuKMyZ18Kva4T7TVcrStxp7IAx12jEYPNhsX7ZrcYprHZxe9xXYUPDuBoNN2umueUnkBahDcbnPcajtFrGNG+2XukH0vp+wORAcpjSSDgrmzHHAIyB0yr7i1tBfQbmCJg8ZVrV87eI4fxJTnoe8vBLc5B1IHe+4rKJt6JG9gGgcE4ni4coG+h08kCpg1C2GkDop2wjcR3KtzsdRxFjAOc81ypQJxDBvyR6eP1NI/lJ77eqFuwBUmzO7OnpgEpSLpehObLENkjbtEi3K1ceXYmOwq2YPI1Z9PJjS0W8JVNVMMlGr33Fb1L+AyrAJ9B51l4+m3kFSJYdyf9UopfjSvPSE6evvfjHfj/QPG+P78N/+/L/4b/D+AuRPmes4r2An2KRiOdvpBagujVaGC7KIU8dXFL0TkcX7fSvF7a35E+n3a9SLvS44zn/hrh+3xsXS917j4eF6ciiM7WlElZQtLZ6eslL9CoqWBMp/NrBXyBnZPn6YLe2nIS4tcI+YF8XNqwui+FK2qP00wyMdb3UjUJ13DkGGsy/AEeVJaghNZV8zN1jHqtinKs9jC2240opbk6rRtz1eTYzEIbSBNC4Z8FhC7kS/LTIMu7db13rx3IlLhaTGxEKayfawNuNaVJKP1cH3BPku8xPlRQpQTyT+kygTWzgBVTAuDjpfN40m5R6rkexPKmlpRHX2oK+7VlCrew/3e5aqasUWpyrq+EXkPVM5W2eNLMOFfMDBNnhjWw8tRlBjfuO1t81QfX6ZpS12ADPakWcyyhL3Io3KTb8KqusSK4Su/Trb5r009F83wG2yDtF/ZV9oM9z3JOMovPEo3Ziw1lB7zDaO/9bfH/XfH/3+L/e8J2DJglxgXtq1B7jPSeKe9Z5T2HAuTtCNwN329HYHt+D4Yg3mh8VvduY65YWUgHsHpRJpkAF2WWzGWVsFRjZt8UasfZ4kw68rKaqboVK+cu03QNV0TtvpkkeaQ/mKZ4Fg1vFPsKIN52uuBtpRXiPoLD6IRXiVtTVLEnK+4W8n7md/zs/8tf8H/58/nYWRtK+Vjfx0k7wmcJ3igzPQVLUL7vRTm9ITkYluCTqFKM9+bffFg1682/yTNUKKnw9GtLQNUwD41iFEYhkmBKIRSiNBLSW5Kid6/xvRIyICHEf0oZ6HKs+yJ8bgGdN2qHIN1x52WS44jL/LbPpb6tFDoBA1cC+IZSj1D6FWZQzNhCjCi7nr+ssLK9xYxQMGbIbjHfyDTi29elJ7riDHkmOYHK/qbP3aIwra92txp8na+BvVtuRr4Gw/YWI2owareYr4tq8Dd5FyL18z83SLvPLqeNS/8ubULvslKczZF9vnWD5Jmr2HVQxa/DfmxBfrf0btm3N/j35L2WHzOmt8/6IcbdKGj+R5DreR+5/f2QMr+m0PxvZHQfx1sKefPvShzNE6QlHJriSD8UST8UiKuKOIs4GYJKbsH7QHbYk4vuEiAaUgujOHmbJistl+fmfwDJ+swkbF+Vs2QGKWLOEO9TUdpGnvXkqQryQloC9lPopgFXSVfW5ZD7nsVOSrvirQHfQuKtFd9M8sFSV4+hfdhJABNwjemp+SHJBkxI6lp3zZG8knuhv6b4UuTVJvN5yMmvJbrHqd2oVl2JH/Fazzc/YEvT3gVRTLL7JdmIdIERb876vkyFbPWUvE8gBa9gqzyD0fOcUWSJz8ijrLwLYYzwKMu80tzYPOdR4SmFMFRBteICQxU+Z7EfE8fxkcKyRXgNCVA4K8Ia4m0kq5u3iHbOS/zFTkD6mShIX0dEF+54Sp6RKa2PWlKfYEl9upun8WotvbPHOZy4AkZ33Mm8Nuw1L+V78uppPoJPKskr4LXXdszrNmHTcp8eZz804jxpxpUjVLIVHjFjOK9VSY/wDtKvMjYUU5Qht4P/lWH0X/0L9vKI3Dbm1Aa1Mn07rjkU0muDepmxFUNl5l/Gh6HMInmyzH6F4o/Zxu7qRgkqu43F1CAr47swjzLlW/qvVlGu5n8p1+nb2GW1QT4iO4LPrQyyTvYGuDNiOHlGJLbR2RXWwR9QexLnivtZqtgI3sleh1ZG94jhKhSbhqxpjE2EmHosuCMbJoahQ8V4Ffk2nT3aN2uarkrKuqNDplNkihMxxflQhK8g/u+K8Hd6+JrEr8HympCeIz5HOOdav8pe6MtNw7lTih/j+2HeQZimYjp+AL6H5Du2a7WLKxwnH/OumtzHHZs5OQQdOqbTdaMFuf5pqm6I1fKTGLZRdQtiqz8nbD051T0sc3kUOS9Vn2CipGhiKtO0WixVn6ajHEYcy3a3g1othaOhQ5WtNkKMDGw1/h4kRzA900on6rju/qcncZe9AuReVgfGtiLnNw1Uq1XhyjRQrGlMwe/hxjRkMfCp0ZP8tE3jzFubh3preMJbz7nHa6jemCO6Z3jrs+XN3YC3ntL8HuLxJeQ3fbjHqzTTnAbpA+JH+JuDP7objfx1XESFYblVXrkh2POP+AXiv+lMPVk7Ej+0jwcjHon4Gbr/d1+Pvuzv0ZgDPTpD+3V0dnwC/ogCEm2heyLJpvUC/P0E5L179L3HPy3pv3+O7gNxbu79vO288EfwdLFNSjv7ANr5+8IXu1x752P8mfjMdX9AfKy1CQbgKqCx1OUcK2xEcEzxFhzvE/J+lElOclsaJo/Lj90WHO8T1APFqamuxGy+DHtdriAiD612JnLwI+tmWrhGHU9zXSMfN8dCEyMfQ+/5eHqrpuktmqaM0wjzhCJM4aFqXZdzDOEpByk4D5R8HdVWRVFbFAWaFDrLlaPyFUon78Pw+YyXnpZ7tFTDHMk3E6k2jh7khDtK5Ib0mNe6svRCjFtbu48KdRVReJnpjpuidAnyJhajN1ptCK8SqH60Sk9gEVEPLAVXHuTSE3TntY/l36lD4zW4UYM6fB7TvA2OmfghCKmBraxeU7OMcXafU+DWY8pBQstHXPoxkz8ExFPuU3qclLy/J3GUXe3deEYlkQaPsItvkiK5TPO48MqN3rmSRAfW7OqaHznb4OrmHzkfQjh/7nHERjl2jklg3ZIfCkmI+DbN4+P3x3gay9maHThi3oBs7U6iQDw7aSfgiOFvMIYcfXbMdshO2o5clQXZiR8j1sewMtnnpI2xSR0mYHshb2lnJ+6ABscfYRGk4NLe42As4ygxPj+BbM9OyM7bAdn5O8FtqZ2MY2pE3eRKHAlvAI4A5tIYUMvUgQGANfVvaIrTVXMSb9aC8IaqOH2TXJadvx2ljigQdaubrEA6EFMPxjc6H2JBWqdb/+iUiAspXIdpzPXqXO2eNZNrY4yZ2cx2iOnDzbq5KK1pJqNxNNPjGYJefRdgfclG3G2mm+1OQG4syHPVn4Bb72bGB8gX/EnI3yAv9YMy/ZBJEWg4YwzyXCPoDJ7eYUhZeiHZcZ9KmPO1oJKcyyozsyMw1UTabJkv9FsWp7hrsGShqf8kOXeV1pczalLKdZD9PbbRnTugr5VqrZRHFakb2FikG/DP0z66UdqUZadvF37To1puxicoL+AcrjmZxiukkLPMZrG1lWxuB3TnZnJWG2WWdz6tf6OU7bNzdkDuROyfjp1QOwr7g+NYOGknrVJKC+dGmSJ6pPoNlYseGYPrMXl26KtxU3WjsM8nYZ9nKeYSursdv8JVe3GQdR89k8cOjSp+eQMbpf1ebg6WdSLWKuXOrEti+onIOY6hNSR7sihVpVIpP5LW6Xmxgt+C/AnFZ+di65T3ZVyF8uf1Ub77nkLO+QQkTyVl/Ipn5HemQPpqQyo/g/q+DOdULvoJkGcxurmLbgU7Rexhp79MMakPYMgf9dMpe44c6MA4HkbMfyDXRv7frse6zcXRQDHpT6MsfxbsGbnnGsMVYCwjGbkcec8YrjsyVIahCeKN9lvdkv2Pmc/4+x/bS+Cz8/AdJfC5+TPmO71zZ1I2aH9G3ieC8j9kx+wky3uWHbNDnDOlL8zWbhfv5It7RM1QlDtop+IUcS7Bt2dWQK7DdA4wINrvOqQTn4LLu7MzuZPqRLlD3vso7fnnPFPsd7fd/QTaYjuhrWw7tJVTybPEDnSb83HRvSfznvF9Ul6LnOxR3KmN5uPOz8f1YlyNiPO/e0L+fN5n+bpSmkXPSLpI+dFKJ/LEmn5adA/B5c+U7m99VlSfq56RZ+hjuJL3NJ/BkzX+HobcE1/2jKSpFO9Ge5o7xd1w0bx8f8szvnxPVCWM/AkX6e9A+On4PIedyYeIXaG7dLplzCFNE661J9Ddw+BDxJ3UuTj7UI/RjS9lPc1ncTY5yOLaNp3etclBLa6/afQkuuhESWVc/7nuvQ+K63/QXYOw9PnBwXH9QibeJwcVcf+LNsIZTjZSnO52SvEbwdinx+kW1h+u6QbolBDpt2PYkTHyyIuCUwwHc6wC6U6biaufGRwEZmQwLIxeiOVFOc0/uVv21TPSJr4r0UPnXcV6ZXrt9u0zcu12sdXc2obkGCjIobTmnSTWwBPsGD5j6jix9hXLosQFu+X0JfNz3pdEmsgXF/lfTNyOfKrRTHO4BgQ3/XwT+YPBGnSwz4Fu3nME9z+crm7ay/lW2VdVXl/t/6wm7tE9hy1AKYb6arlOpxVkX1HfRHmcfYAtvlBQCwmR1mw9zgXCAi2uPmpgfWvO4apGt3i+ZRC27KtXuPeOffWFTjg6D/K4fjHz4NhrzzIB14J6zDBxVp7NF4JtNBk68vJmXMdVjv7H9dGml2aIWT4Ew2WGl04zXQ1SQ28EUx+Kc+9cqlVpD5d5vXqY36vGgaYzGMxY3O/boYU7Pa551u/b8/J969OaZc/Kc1kxIA8iLXQ2GnnhkVDgffpx4u3J4STyHI6LK+L0ktgCzxNV8nfZ5e3XT+XF9usrnvVpwVclPnvveVau5bRHG2MnA50XottCvsX27MWeyyV35d8UbPurxZuaf4P825d5PMb8t//kYf8FH0/Lx36Vh32TxxvwYN4er2jDvI/f/Df8t2T/fGMePlACfyEPhxKf+pvycKUEvjkPV0vgr+XhX5T6LsnDvyyBv5+Hf10C356H/6cE/mke/k0J/Ks8/NsS+H/z8F0lcHjOh7OS+mt5OC+B23m4xuTZHOlDKoJwksNMcPJevU2lAkwV54AWx9kyBDqMeqQp/+XdyBlEoRFl1mRlMi2seq2UgdyY2S52cRfDKIO40UYVMcYmpxZjaEoeQ0MMHTFmJ08rxniI+RimEYV241ug82rt5i4wrRi0WwprR0rWzjlrV/4D7erXYNqDoN3+L5iBwdAeGIB27Uto17/AuTsU2oPAzNAwaA99BWZ4OLSHVWZGqqA9ojGTJXCV+0as1YPF3SgARzwndUP5m1LUGH4/toeO7WFgexBNCAwSPj7ovLMbJLrhRmiHlKhDMb08EfM6X9DLaz16+TLz6aW4vQdHOtFL1+2puZ4z5BHjynqT3hUeVHoSS/kYuulYe8MgmMaRdpXRiSCXUxhpY6XpVmL4Apxd1wm6adIpIP1J5sVH4vp5uvcejuvlivceiut/8fPgqcFECwcjLbyBTmgSLbR6aq7hH4eCthsgKPJCQaKMZjwEZgjbZUgY2xKfQyO44kXleuithR6FHOzTx9ee8+njsiL6KOPexjjSOZCPqSiuXSoYifSgguUI0bzEbqdWvDteS+xBdG9fZftz0tcG8bPuGFr9HJD6RFr/GlX51gz+jbTTfR5W9gau2NWuvI82IbQ7uCrm7xeNPL87jZXfEHve/77flqztNMcGPS9tYegGQUP0/517WS8/N9xYT83NnCnU/7Ru3SRWSlrLcfVUW1VF7XFmKlKjaiBvsposQJRJws7Yr99vVu19DfDp0tFOkBXzx5vycJcV30Xh072ZiRBziuCb8/CIgGtemx/8vOxDsvYcg7DxxF9gr7iJRm7gmFomeimtkzXfr22po+pJjCYeBufCDbazG73PPu/TJ5vJfVy5ls5G+HjYY82aGMOx34e9dPREl82cFMWRf6vQW/jQIEIDu0FzE8P5Nyf/ZuHbSvFme7DvX4/CbO/rkVMCPz3/PTG293XEKvnOruelrDCzOcDIenMMJpFtmjZT8E82c2KAddc8bNN5MZ/PmP+874Me48dE8/F7+sMKlPTpOc/78KiA+/snFyD8LCAZScc++sTuFvPtI+FTjfzGnYChw2yDPABwE+oSw7DkZ5GSfVPewf+qdtfciqXH2Uylx3nPu+n7JpIhEzdSTsjBPIJQrAkr5OJgLgcgn0TapfEEU0jvXDd5BBD/U4mpepzV2CMBJcX6kTo8iTl0Jf4k7pG+RHtoJn05fXWN2pX4sxeXlHEZR6O0BkpqDtbzGcT7nd3NSF/gt99dz/v3UtJX/LfoK6jONSV1Dng81Nrn5X58BQwMNCFn50AHN0Rr3SZuhP+I7CTFHHbE3HCVDtVkySmZmRXQrymIuc3OQhBndACm6KrwnYMSmnrJ1Ecuf2iO9FtPfeL7OXkHy6sVvRaHKqPH2WHLE6wGc6dXw0dsH7GKdeKaFYftZiFe3KStmPJWusuCI0QWx+0jghdvbxDBOR+IB7wnj9BjCSFB3bZhmXTm13ixAzJi5Q+B8Wa7i3POWYWrf0A5llwiQJMTwzXuXhxxAa3CoDGrGeOxxAplYCDNH5p5bCzA0uY5bBX2M6UJMBAjiHbE6URETMNRNB17oybNWfNx5HGebqhlhwn//HXTxamhycfFgsxUkBOIhRmtyu1lDqOVub3cYrQ6t1fYTMMV+tjKENOsQXDs4Ah+O65YSukqTjgUnwrcjf16C7VTkDiOjTAq8H+GLf0jMKETJ1mfs2eUs/F3QtE8P/AFf56Xs2IevO4FebefpGfD8zz4IKQ9jwmuuCL/VpZ/q8S3R8VbufdWTKP8eU26D3FnfWIQzlYbklJu1lxG2g46P1nQF6Q9H2xxON0ppk8FX3yVJXTL17fknLLSO6vy8IoSeEH3NMjzySPvcJ78gjxHRVK3ISQdsnwgb1oL9fu4759Neq48/AXp27EDGsQoJB3KINYeq2DtZWWsvbyStVeUY1/HRN4MTkD8u4i+scc57W7Rt9G6S9QC111AHgmu0H2IuA093ONs5PJWelp1U/Bb7JE1nG4CcbtJQiPdT0w5RMhxNTizxykWuCpRp2YlCIaa5gau0uuFTzac7UgBphK9VJtUEzrUwTjfP6XdSpSD15FsnPcF16i2Iv/jQtz6ooz8aV0LQavKWssaLUxny3Q30l301t3298RrcXuIiL8DgnaVvVZaQAZk/B/Jt0bgtyL/e+nEztoqYy2LB2bbecj9VeZalrJ+C8ZNxn7G8UaXcZHpmEB9EQDySGJoxvSouBFB0k3G7lZ+zwpyMH/R54OeyPNBPu2a4PlxisNVUKBMg1nxGeyjVpfqHHw7L+NFecdNIxuE/R8XFNYpWo/opoMYNIt+YUK+LpwRDnljLfSi9E3d4zzNg4IP++Ve+LAvjZ7EM0V6iyRSJjYlkwlDq840Gh+60DRQnDgJ8WmcP4Wc+bOcq9g/ymuM3hWVTlX9VlhFGbcbZcYoYxm1Iqay92yr576nrcZZhbaKf0dbSV5P9/I9BPO9Gp+J6bfiOk0jOcLIw+utkJs0guWUEUgz3rJrxf72hQgbhbBRRbB5CKtCWFUR7DSEjUTYyCLYCQgbhrBhRbAcwoYjbHgR7HCEjUbY6CJYM8L2Rdi+RbAGhP0AYT8ogu2HsCTCkkWwFMKqEVZdBBuEsBTCUkWwMMLSCEsXweQODPLxrOAz9nhsr3ZBJ7FlnLfFeMolR4l3On+11sklq0pCI0tCw0pCw0tCo0tC+5aEflASSpaEqktCqZJQuihUzMsXeM9hedpLMfNf9O+k2gdTzsrLS3vyoMNLaPa5L/rwqhJ4gfdNlMALOpdkCfwn+XxS36GDqP4OncWIEnhBtzKyBL4on/8+JfCCzmVUCbwgW4z+Dh3QD75DB7RvCXxxvty0gCdwdaL59yuEt4DUoXQgFaG1irQpUWhn+zATaVI7H8HoVHc7zjtTRd5FrUIeBnkXbSTyMBXQrieYaVRCuzGMmeYgaDeHM9MaDO3WaGbacWi392VmYAi0B37ApHYj6Wk3qpnUbqQ87UYaKcYI4GLdfBLrdb5Cp/EeZ9XknYtlcYWqdYiSncP+zatp/RWrr1yTXIss8H3NRsp5mS1k65BamjEHSM9hlilglqtgVqDcUamDOcgAc7AJZtwCc4gN5tAAmMOCYA5HfqoqDGZCnvAjng9Hr5I5pJH3JN7mVXkpl2IU8s8wsi/Xd1RP4h2KUwmqks39WV3OZIqn2k11m/bTD+ZkcXANi2sfAnkGkvf2fDUQ01II/znCPyiCb0N4kqyuEf5+Efz1AbLIGg3dCH+vCP5PhFch/GSE/7sIvgHhwxF+DMLfKYI/jPBhCD8C4W8XwfsQPhThzQh/qwh+B8KHILwe4a8WwZchPI7wNMK3FsF/hXCyGh+K8FeK4BcPxITluIPwLUXwBQivRLiK8M1F8NMQTlbkX0Fce7kIfhzCyxG+DeH9RfDpCC9D+OsI/1cRvAXhMTpngfCXiuCNCCfvdxsQvqkIvh/Cowh/GOH/KIInEO4gvA/hfy+ClyE8gvA7EP5iEdxEeBjhyxD+QhH8v7tiWgjhv0L480XwHbtoR3o0eZLXniuCv43wAMIXIPzZIng/wm2yxEf4M0XwZxBuQfq4uLaxCPrXXSS3pGfEtaeLoPftcs9OHxrX7i+C3b3LnZueENfuK4Ldtss9Ol0X19YU9/8u9rP06Li2ugh21S52Xboqrq8SsJOEtdxlu9IVce0PRVgX7HLL08G4dkcRrGcXOxv5oM/31TKkkwrHhCfng9XRcDZ4M0vL/EzMPuRvr6Wb1JCbXWCRT7Wj7GsgaJjDcX4ncH5XGSI9jnwwpnixuoit0r2YaRgT17maTzsEY4di7DCZNj2O4rcp3xn/A2OKGdfk+wh8H+y9D8f3Qd77IHyv9N5dfK/w3oP4Xua96/heLt/NGI2Wdd+m+K1gVBtlJXpcsxJMlOtMezCYgTiYwSFghoZiumHAk6TXHA6mUwVmNAGmG4OFzgvEwyGjVS0MsBj+8OMBmwdS+BuBv33w9+q2SngNf6/j7w38vYm/t/D3Nv7ewd+/8fcu/n63oxJuwd+t+LsNf7fj7w78/R5/d+JvOf5W4G9EYBCMxN8++BuFv8n4a8HfFPy14u9X2LeL8Hce/s7C31xGO7cAM/B3KP4Owt8Y/I3E32D8hYjXxN/ntK7ibyv+XqQ1An8P4O8e/N2KP/KTdgVIu6we/M3FXxtIP4G0X5kBafNFe+lSf0UMarXkH/A3D38/xt8pIG3N6Kw5+Spu+V/+6v+Xv1G7/Xa3Q/d57jf+4fPc7+Z5bsuL+zfGHSzixtvnkj6KpfPrYz8zxA7dIAgWWQi76jxHo7VMy+SqYF5CtSfie0wfDXVzDfD2ZnmUx/QaqJ8bgpjeBGPn0gk50mPPFGeG06/Ruudj5u/e+6cm7OaKteBHkUdE2gv018/aIaKuSaEnS0Pd5BDQeuoKfRJZ/1ApzZBWi25xfLNwi+Oe/q6lzOXrD/y7Pmcm9ivRF3bm9Yj7l8B9ncDMxAEC7t9lOeufvt9d0nGUeTqOmSfuz7pqjhM6wqu9GxdmdhwgYAllZsd+rAIrdSBKVRN4xI8/cT8vTYyd6e0F5E48kNE+VJyN9LAIIt8KdzMU60f8ev34n/Iem+IzqpeG/JL2z5fk3/vwXbWz/fh87WSdaMfikKJaypwLNdnzbPCBgo+0hHYE4JJ/Sv1NB4z19B3HuvuzY8sOYMdW7MfaBx2IvF05YpK+dinikv3mOewTYbfTATW+jOxrIcFVhFZDcZtJ60i7OeQ/fps82+QEyGe7qh45SBWVunhW84EQUg/C2ZqHPFaDkPGkJznMTeyR8igf7xRMGcGUDfmUp2DKiEy5r1vjpVSbVAMq8MM1HHZpd/f8KpCK1oCqjxd11ugCIuyp28FQ1U3ql5oVBWPjQvN9lOiiGB9VQkCjd5CgTaSXuFf5SdG8L9hefMoLew3yt/Of0n6HpO3LQm6yJ7FT6BY6sQ1L7iN7aE/dBP3RGRvZf2NK5IMv/1kK9+9m+OafUk/fAY15PdYYLMnw4pVNcu53OY/j8hIUtxf6dKjH+Zp2+JhPA8juo3ay0Fyos8Su4kShbQpAXJ1dFBbaLP57nHufi3N4frukNvnt8p8iHYT83lGb9q6LKdzxs6LIH/eK77jjpw7r+l/PH/eXoh2oTUk7ti/mf6no1RU4835C1kg1ikL+uOtZiiGMb+Xkj1tRyB93A0txhCmHG+SPW1HIH3cT0mKEqSNM8setKOSPewJLqQjT3hH+uBWF/HEfxFIawvSjFPLHrSjkj3ssS+kIM9406I4fRaE7fsazlIEwc62440dR6I6fcSxlIswq4/KOH0WhO34yLGUh1H7Au+NHUeiOn0NYykZoYIUi7/hRFLrjp5GlAggNnmXKO34Uhe74OZiNDH7JpF6njn3fvT17jrPaEvl+gt+Hzrd5X5u+LdfETaW2XLWscEfIYZukT+lGVgGkp5R6T6JQZwh6MQFHJNngEQXjgra6nm2vTH/0Ju+spBKGZA2drLehlZOlyACfJO2Mviy+s2pMns5NLJknsdU+vLkE/svVu+PL/dROf1zWGIrDwvl7hLs3Sdu2DmjKz6uJrD3WzAr7tBfkx3tE8ce7bwd5McZN8OadJubdTDHvIuJm0VonIO4erXUMMSP9+RhUtKL5iPNBGePt+ER5B89BHUq9XqzwD1BXS/uhf9bpTEmaG25KuUt8CXnrKcy9FZt2X5Nl/e/eVNCDTuAV4PEfUIeztwNa9qIXLehB/TOkazZJv/8uNKpVcJBO/q17maZTXmQfXo98bgdvYfNqdDvHyO7sE7u2sI7wRroLClvFv9ec8nxmk29PeSiTdwuHxd3CXYmhykyk9Y1EgaR3kU9TsErshWuCm+muaVFolxLy+st3N8n7aFwcQ9rAOBYRnFWZaL/jRPv1S+/NA+S9uTBelJc0wfvFcN2oZ+SPvAkasJR+YC+QfemJCA3g8xSEUh7sd2SZTTETvZhWP+ZRGePuKPav6bwk9wep7lzojysrfP1xI6Zzo8SjOVB8nrjqJXkWtKe5UqnNBUHa3aVVl7ViR0cZrd2EV/eS9NMSg+OEDtvAPMeT/tnwdkc5cZ39Kh8g7mky1mEGncJSXa2r+WR7crmrsvLMyDLBD85G6ZDW1lrqWcUtS2s0g09CblXoqz/yuM0iWzAGZ74keY04ZMyexK/ESix8ATPpC1jefOHdY89+o5A+0T9jcSGmPQ2kbwuqLZ2qyCR/CF01h9rnMvkd6VbvO5S+MSzmljWqEzB+ir1MxJvgpWOumv60JxFTBiEf/YqmcbLREJTkvSZcT1Lac8xtIIuOuWBMJzkVuSytx0nQHNQabR3zydqauA18Ku2j6k26b+NBuWDuT6RXN2JN5zmbaH4odAdO2u5QpjCy96gRdsvDcSa6yFH49PWFl+RaJqxDPAtRn84a3th46SV5ljcGcm9Ix7k33rOxTLGXmVvbnViPnHoHn8T6FWnt1yBsOj8VcytZ7aqZeqSfGld7Eq5SLmWDL6WdjFxTv8EynhdllEE1fIX53kw22FgXlx+J1UixX2N4PoVjGFZS7BYMP0XhahlehuEfU7hOhu/D8HHk2WGyDN+E4SUUP1OG12L4DIo/SYZ/h+G/Ufx8Gf4zhhsUJu4IkJCVCGkWEMuD3I2QlIDYHuRPCKkVkIAHuQMhOzlBgh7kIYRcK3BCHmQNQmYLSNiD3IuQGQIS8SB3IuQrkY/jQf6AkIDAiXqQ2xDylsBxPcgDCPmpwIkJSCfSsDhMKtp3acHwqUV7VpMwPJcVwq2sOjEc+ZYp7Pv8Cct1hoH5L+nbqQPTucmums/sZpQVkrzOpRlEdMF1W5EU9jhJhXzoG7WksSnH1SKkyLvJpI0G7b0NLuIrG/4l+Viy19/buu3T14n/kvf2NaoxSDbTuh3BdVtl1EOUJiPSjJTz7pPC2lmQnffJr52k8SbYLMzzd0TnnBFKRNDGw8sKNm5DMXy/UQiXYfgjpxAm/If03W3iepxRCuT3hBvZEJy1rwlpm+5uj2tyJ3MGznYjW8XXsrgmdzIFZGaVspa5ZTE6b91KlGa6bmvjNORwVPJGSrRjjhbUiTYeZc+hmwa+TJlIXQYTdVkGKVvaTd8Ixl39tsFigf0EvbqP7pz449jzQ0BQyuXOQNDuqalGrpCtTX8ooJjjneBDU/Y90BGcKujLBpS5qoLDeUdIhl+GYKgqNJx3zxytPL0/+Rf9LpncPwf/DLbzGJD29URnNEFnbHGnOnIrTN7vnk66om7l3pmsGPalpDkEifOby6mtk2ItN8GdRDFJwY+44kTYCCjm26x+nw87rMR2IdQvx/Hu9sOHIwc4RiHrhGn4ViPeDvPedpfDhR8EzGc+lMrhNHpIWnajLs+ddDhL1mVqR+PIFqunHlOkTF4DFNeqKFzaA+ZOOoI14rwmCHGlcWUOK8QU8AQfsinXcRjtd5TRriCblOasNjd3GiPNCZvchLBGZR+IqVKCbxY36cXVY2zKoRlyJx/G5FsjUg2ycYup+3iYcfV3ZT7WNA/L+26VxFi/XY/Lt+u0Er53Th5+eAn873n+/wgm+SV5Uu1kxJc3fozz+F5aoWgFb8ccvPMM+H4Eay+bxtrLD2PhfNqz+30dw7g8z3w48szFuHvacGaUYhtHgl3eL32v9jh1irRxPKKseG99CM3wIgoQw/D2IgqA8ip7uIgCCJvHEz1+CntJnnloEdLsOJR5+zVVjGec64orNNYz1CBKefdA98y0Up4i37V72mzKuRT27AH+3C99X/Y4Y5WQqPORZaU06RFjd5rkzsjXiZfUCmkLUkzyWILxJ+JccgWNOZG8YCPGJIHh4KouMSbR2o/xHVqQG2mjiR2bNr2nKp+pwG/B4zSkRcwq8rBKNgQcooE95fdG5X+S3/15+7U3Xkr1cbnkkThHDxGz9SjvbU9dle/fLuccWTI2P8nDf1gCJ9lUwo/y7Bvl+Uz9Zd8fz/j8uDsSx90PcdwdVTTmyl72v2+ysvuZmcEvS9/JPc5Eb8xt9PsP+yauvmU0cTove4RNfjCldbEfclvIZiDFJcXxV8mg6JvmvZyzQEmNxfghYg1AYYSPxxnv4appMf6aOflT7oPu5nHKlDHF46/gm69Ub1RomxmltlJ5uXd6CfyLNaX4vtzb/LIv9x6Ub8sZ2JbTWcE3/7SX5Zm7fsB1nh0oviMmZAwdvF1XRpxfT00FUknpm9/nf0982bcfmIlrck4BsEvuHZj7cvF4KtiwZXEUHSXG00zvbc/xVJDxsyXfenUePtP7VlnWvJelbTfx+eLcE4wrOlNDJ4GOUBQhj5VDsSegcZGCJ6COYk9AyOf77Xjpyz4tnOC1Y4/zQ0XS0ZnYnlnRnrIeV70s7TDjMFycSlM9m1iytemAWUIObxZy+AfidKQba6Sx6HwsQjQWI0oHP1rgTSrC2x2LjYkwX+92y8u+jJ3bi5xPPotmF8E/8OBCBiTvop6tiJxXd+bn1aw99CB/fFnqQXqcLMlVOK9Gm8W0vJp07WZB8sUSBlN/gNDezqTxgdAIeGNFYhgpJu3VGY+yKKeQO5lmUI04xSZ7k+LH8GI7qEexLikxIuKwrcieNYcc+HFFHPhsDI8v4thnYfiiIo79aFa463z3M4h76oaOzbeJ4bXJ+pflOfYe5xi6nRRb4LTy4jah9esHZun6FWPjgPxwTbEdxZPmecMYssAkelHDgrxfYcxvg5Qq26eeE4/wXXogfyxsf1nqSBqFr6qOvYyH0n6vBnkW5XNM9x7QPsGPlJTQcR0j0gr7bBwzTNDORt4vRiHzbKZGwws4h/ZHXsnVepo7FJ4LcrohPK6/o1NYz5FF4wl0X42+EyEnEgRlbxWMcelwh9HG6FTwLAiaVeZtwhZxMQQN43zSvlJ6I0c+ILdwejdzwcFx83ORi3l0MB43L2IC3hIcEjdjhoC3BIfGzWeYeM/RvbKuOHd8jLCKvA3HxRzyxmY1WTq4pjmMTr3T/7j5meGlGR4306ZXXlXcvEnx4Im4eZT/LvTm6VCH8iNR/5zwXyPrT+fiycNRMuOma3+mgKukNJQVjulxOoliWHRippNWpWCPczo9Q+ewTpTWguFz2On0jJzDTlMSEHToGYdglOKHQNCleHzGCD4UgmX0HAbBcnoOh2AF4VVBsNIcpIhTNiZENdJVyDG8frM/hufmx3DQG8PPYBztw5Kez8YxIugj0mqG66C8I4zjd2SUiULfNg45rf1U2rfrqTlZWcWIt50I6QORediVmbmfsF4nvGPFjmcIaucmIKbb+ByKfJDCKe50cUPbqUhFbIOeOtjmOAMptWnC65ah9l1Bt4ItJU8EnKzyhL37Y155efoMwkOU9EdCdGms97Oh4AdwzJbCfCDdTt6i15IjQ95qvNazepZ6LGEruUXahDZqB2O61UKeEuka6PTQPGcNQZg8QzTPuZd0S0XegYYUeQfailwqlVQrdEhrUQ4JCK26IvZf/NNH6Tc7WDsrPXFLNfLvg5+P9emi+gR+LOoT8Otzsl+fQEl9AiX1OWzv9VGrVKyP2iTqowr5uY4sUyvo3BPHvsksTItW6sBZSTbBMXOCWFUXY3+NN3EWn52ujFsDBtGtsXTrSeIQ+y6cX42WhX1mCho2FmdHWhX+bjZJjVv63r1/q68bfWmL3H+gWUi6UVrDPL2cXDMsV8w7mXor9Z0YzxXerUHbMP2dTN6BR7dt00mBmNgX/w2jm/Bo7afbsxYI7g5nr2pqrvDiRe9xfb6AnywszMTtZ6q7D+39CQjSxDJ8Cv8dnA90JT5EqZjsfokanslclAzetxcQtRxEO5eX0Zz3rOUarVOgI3yCoBO/xRmf/Djz5bHQqoeNJuwv01Hzp7IvA+NwpEwIoRY7HTrU45ibJo3QyWZQTU51y8ceUwtmlKhYq66araaqxbX3ObX/XGHdE8LvO9Og8M9EWAO3nLWnB8e1oUVYyL/9zDguHY5rrWYBahD0eCwf8ydPG9Q6pooy9z7uoPRyqpWsGxtB9lC0js3gtsay47SJ4LW1Rp4IM9nBSA04I93zDEENEkgFgrvBLKibq1Fb8vTLjQGkFdoEcCvqO1CW06l9x6PUZOu1s8S6tU866O4j4gy+i+J6sO3rZmtScn9gPEc+rHY0LIexk26HJqJlpBmu8DXDmEOFodV3hJHflXkTPSAqVTfH608cyRNRom8skzpjopJxHcOBOPKQxyuPYbix3IUOY45YH8lLcVdiu7iTkvCJBzD0dAP+6hvLnb3hGYRHckmHcWw+Lm4Sbd5O6x/Cj989DXToJwqYvAezWeAuFGXFYW45WXW9ICgC3Q36c1GLLucKUXusCd3rbkfkucdKaotuMa7miP8apE3XmFfzrH2+TuHfkzSArUmtRc/RMHdXFC5gBd0iLmv5PfKOrRpkBRf2PCveIT8G+azJRXxXB4YriviuYzE8sSj+eAw3F4VP3E2TehyGTygKn4Dhs4vym8NKTw+0YfjjIr7wR0V8HslLxbxTwKOxZ+G3nEQ0FukdeXyzgby8PeXRnWMEDQWP5pA+7B8kNwia7uaqW4Zzso9NHuoOWrk4s7ACYsZ4MTfma7bBzhtnhMRZtZlW0DjSUHWih/0a3QhANBK5BgFNGSgpWVJjdgO4TT01JynXGvT/MsNNyyf9H2G4U2WIKBSOE5PGFN3pMq/mX3bSTP8+XCQHPrVVygetwHgj3a4IzD9/gnPEFfu6Sn5fV56lVSQW0kHFO2sjPWv1b5W+j5ALtFSRZiS+77DoXEuTRrzDWtbBH1O7a5psxtMOhbtrGm2mpe0QS3GMVWQsV4wk3bqpCmpbAWGhe9a8fSTay0xg7UNk5fGqBqsFb/pj4nCwZ1/AudDq8aTjhfyO48/oSZxJvE00Djdw791tcmXs9T4kFodl/ntZHA5TvffyOJT7OeA46iENc0Uc7kIJtYtgkcZIlG5L+CzTHIJWNSJwaG04UvXuOfg0Dr/0c66MA3KL8j3UFArAYPWriwbrX12kDVJBIz8USV9TG0I+YLwq7G/ECAmpeVsXjaRyGh+hgv2LoQ1CTi5u4Gz+DRi4ckXB1JE+GzEwzTIwrXIwsTWNb8xgJZhDQ6CFBoE5LAJaJA4LQ7cIu5gQpJHmUSzFkI1M4V3a87nYD4vFHNeFvZ+Cs0Rh9yr3EAFYLk/37CkznpXnLTVPF/PfV6WvJddxBVc+2aH13PHXc7FnnDYLq/labzXP25S8JtM3skooPqdFtL30lJZROIkl9k9l+ZWvSR8bsvwOZaEof0Rp+UN9X0XV1TiL1cyImOB6mgVfv1XwGuXifS07UlNUsQO3HfsLy/lu2bH0/NxsZ27J+erDXvP9D51cAp9xr6/fOCl/7pfa4UjEn5HXpdTmzzef4d+RUOQXJDfxtDzUh3QW8LzdnDEIPQnpmgWluNmJJzPvhgUPMnviXOadr8/nd0pJCWP2ehZ6zmv+t5xSosN5Ma/DOb0EfnIe/9QS+Gl5+Gkl8B/n4Z0l8M782cQzBDwgvFZj33hjqQMOzuvDTmftsTNYe9lprL28k7VXnMTaK09lbYNOZicMnsva46cU6XZ6X5Pn9Wk3zreJyCTJxzbDlelycR+jZ5Gg9Dg/I32Tsqq2LyH3qelmdy+WvcIB5cCLRArhySuGo16JKAXd2r2vSbmF9usyTCfbg5qrIAJ1TPqOjgif1t1OmQ2e3/Pd5+Jl+blId8rZmOtfMM8fg7RjCQsZf2refoxsFyTszLzcH1ckTyK1YlkhK3WwHxfpBT4Sp42kVqPHuViBgo6euXVEzRwlqKE8KfzMCe2GSp55ouK92Qii9HcJ6ZLMmGXKeCtoEV/WLNpwEbWhLUfseDpXGRCeyaVmJGjEDHWhPY8saliIRTn5ljzY41FOh0JbfvSaPMcVgymePcdU357joRfgMYMsPQ73Yn7ox9z3AjwhYqZ7bf6UCGU9vJyP96cX4GkRM8uLafNj/vACPCtixngxTX7M8y/Ai0axfUlL3r7kBdhs7Nm38jvY65o4X1lId1ixXQor/o5s/jv8mJlezLF+zD3k8zryHVYxxTXwz8NFXpdnkl2nnnYHuxuQ234ZuEV5mBBjZG1Ees4YIE9PJ+pw5NW7lHMUPNzY7t/mn5cfhnmvE3OL5ghpIdwovcVxRJEH2JiSwzE0BaWDOuTXZ0PcWMRjZhZi1kTyngRkbd4J9UtOhYZL5kKcP6NEeUypgdoxOtTPOA4aksci9DIjyqNGjLdCfdJATA1h4wmTY+sksTVPPBQhn/Aor1+C9eZHYjrCcU3C+SHijIWGMRmIGvVLaqFhYg3G3Yzp4zxF1tz8CMTYB/MdgfDtCuVShfjDMPSuCKkwdiLVpwzzdRH6OiNoCMsNYGijTjnFOP0/wCTPWHSeICL2dUmnTHpGsmkn2/om/NH9SbTPcQRIu/uZ+CNf6LPxdwxIm/pOkDb2P/Le6Zfz8MmOnmz1yf8q8XREG0nuDoK01/d1rSdi30QFj/+fIo76TOTDdhSFf1xi4/Bd66FvO360012y7p3yuk+zu0r2kk9H+Ij8ujc9v4dwNvJl14g9hHn5t/ne29HJbqTHTNAoCdlzf+Ht/BpxVsna0Z+H95T6h8qvWfNK4KPztovzS+Dn5b9nQemZxzz87Py+F7X1Ja9Luu1C9/SfK8nJ1Ja08pB90a9el2fh/fN3Rq9xK92wyv650LpCkXaztjitAPDr1/0930P8NS52Nmt35+EaN58dV96Na1wPrnFdrH3QWax98IKiPbX7Xs/74smvHRUYQ3V4CONuAOLBr1PKhZ77QbOwp+btoUlrRuZbu8XZb3CujQdX7Wm+XmGTyLv6Ob5FqUY3aYyGsyCuJAyKVyYFFeHLCN+1SUGtSdMhrp0QNU5Ic+MEF5nmg0ScPokk4JMVejcmEV8+Apr0wUgRxpaTDuNLoY2JYngg6IcbDdppML7gjia0JnSen+z4bC0Pyb/FtfmKVwc3rl3AvPdYXPsL9955Sn0QjCnGv41Ko5FbDnLcyIEHYmDsR/6PqFdwxqjFdpt/WbW73YZs80lvSFuJxPSHS85kPwzZSeexrHIeq6sNQW7SuSynnIujebl3XllB+hjx+Gz6y74h52iu5ly2hakJnNsopapVrkv+dNc4QleIFCUiToSrok7HvCF9uNc/3ATjAmMhe8t5rCFYh/S97mFxe1swOLCFBRJbeDDBYg3VI7Enx8Yw7ZS0slULVGWqcV3UqwBDerDKHXX/qctM0FYuzq04l7WYprLm3MYQYp+X5uyw2mWYoyr0uK/svgb4flZuf0P6caA7RXJjzkX+4gsxh6vYNpatPQ/lyJuFRajfdivekD5Wss3nsXqNarwFtERuIpaOfPlWrlW5sWVc4Rek1iSbmJTSqCWT1XU1mmjfCG9BipD+ZDOHRI9TJSx1+2qzk89jdKsXtrTgyfzy1r8hbWz2Xt6F0d1LdPZeIudwYTK98/vLzO+rr/blhPNK6OW/35B7rwTHUowtAKa/90oYH7wh99GzifPYZoCqXBJHj3OPmJ99TiSfz8dv+PTo3BI69ZmXP3IDVZh3gu4IKbYtp71raVt+q+LbPPp7sd+84fuNvZ9lx5zHtnBmipvbmKTerujNTHIo9hEzmshGxpNd6P+dSkyMcBxbXNyRwg/w4gQf/VaBlsuayr0weT8a1bITFrJwvp7lb0rbN+lb1YU2bK8OxGjH75W29fKLh74p20vitbnYG86fvD3ec4VtvDzNNPLNUr/i57I2fl7RGY2aN6V/uOz085gb7XO6E7cjLaDb0HLTz2XZLLaGwhMtKihbOa9axhm/b9I0Dgrh9zlt08/z9uYpr/FvSlpO443asY90w9g6ZJkXFC1VJm6p+I1SLdvm83D+Dpmj35T7kuOsfYVOp8EaBdnu81gvA4tyqcQU1sA4NtjzvL3mUrKLys1H6qFCogWl3K06VN3fcV92GlfUvF31e23dVEPpW1neySZ9K2veuDn/TWn7n2vGUQ/S9p9mgKtMUzyP/V/6Noc0fpa8Kf2DSXwcqYmx2mBYNL2cNR/ylHMF9CT2xxIC8Aug/iBOg+Zb0nWVnuxZ9pia9mbZj4ZHB2/3y59OdFBPtGD3blX0KrdsmaIqa2uxrQW+5Y2PPyB+K+FfTOXT+Mlecp741i2MJUiyc5VMdRSWqEzJ/QxnuqahXJKk3R9tGpJ0QdF2ZC/FWabyRO3kBNBzZb2rtOCQeXCyW54Z6UKLDtrLhppYZujGffP7DW1gmgLGjYouLa8/7tc4QbT2i8/1xhL9ffm933Jf/lvkDAbY9aZnj5EgfCUxTZXxAW/smm9JW/L6G8fguDgQshcjvbf3hbobScfXb9sDW8BKbGF2gvEGdziM5eIeDmWrYlVlXE14D8eQale5I++f4lbc37Bybu5ybBND5/fNnob/hRb+rfBu9N32VqkfYvnVYp5mepPCyzDZB2dqY2IszxVW1ya8rHDD+8IxQktKeW7rRYnjythRisGFru31YrvVi96S5xbEPJmBK6ZTjmXIcZJJhKGFPCLNxHqipEgjgEl93Q5/HPcXjWM/z+vfknbbiemPlKzLjyAV/wmuyz/BdTmO7xfg+wX4XobvF+L7hfhO/kXOx/X6/KL1uti/iO711x/ekva22ZoL2arptGr3Obkx53url1r1IA7zNUmx4yVWbv/eygfekufAGo0IeLdDQXbGT1jGETYEzi0ISVu0ihK0O3ETcnOGkZ2OpcxB2pu9EGmvA5s5S+Rmns96cZSQ//iumpXKKHk/5cdRg/ZBaX7+y6tjir4cc8tm8YtnXshyufPF+qyKXcRtrDt3v0J+pn0fca9gugQ+k91kuWywZDTFH4HumrWKK/aSy6BVNRRXy5QH4VBd1eiOF7oRKKuIGfG5mFcfRXnI++aKtzX4M32zfZewSyIJsRqS8laGT8kOzoMib/ijmPtVZu7pQmdwLEJilg211x9eFA5B3fXYVs1dNUfaD2p0Zj4kcg2QN4m5bsUPde/OrJcI4+kijKDE0PMYT6b0uxnp7WlX0YC4mRUWRYvF3s1RWF7QzIelrl6MtoUwSh+bLIe6SzVYojCe1pbojNc1YLau0C8alK+PKdqkd2yybA98DfbETumypRtU18hUOnCoCQbddnutaSjXWIZC7Xy5JXzo74zqe+oa6O9Xb/t8xwUlfMeSPPzCEvj1efhPmO9PnWJuelvyt9man7DNDKqytT9hfcnNyFVkay9gfQkJu9CD5WrPF1wK6cX6EhEo2AI/8rbk9XJzzkc6jfN3YBzStdyJcrY0Cb0FDKS/8M9WZE+8kF2DlbsWq7EZKXnupPPF/CcadiOubk2aaLmB9H/6Jno33mhkm0d6MuLT38XyTqV69+KYX3IBcz+hUZa97gKWyR2Oklj2epxFcydB7obz2arWvlktuoFjZCxkypDWThxbT7bCmw0tkTGQFhkvm0bVMlM3m0xN7Kimv9psaom+czOmDvTWC6ZB2BhXNXZUGcQMrKWpGx4+1lLij017+Nw0xJh4RPT+mnqONDVGfsroHkGCLdEURhh0V7GTI/tiV9gY++3Z8o6nFxdtSHTSEnSyiWuSOn6edOsSXlt2YFsiW3EtksbNHLkXbHFXfVlTq5ZpTPNaEr+pbxK1ZK1oSZ//Ins9ySc+lOcT/XtJut4p4hMnIl1BykrUflUyzycifSU+0eXZyUjfaklv+JgygtFKoYIxEyXDk4ost7fTe/cefKLi0aRl7/i+s/5mxlkV5vV35ElK79r9zTtyDY1jXbubH1DkbbtSTqf4O9+R3yPiJhfOVFL+K9/xzx+uFecPfR+o978jaSHxjJy0Z0j96lXkRat/wtpGXID8uyJ47LYEUuhm4kHaE+fnuSwtf4OF5nFZT71T4FXphmXMhV/A2nDtaVfP9/TV9Lf5HZ8XO7+IFzt/D17Mx9/5jidD5vGDAr8FsS+sy6f5XN4tI9cw899STy1Wl27iUnANm4FpcCyV8l3Muwdarq+D/i37/p81p7H9xG1E8msh6H9tl/Ms8t9dzjP4P1z0fFY8KS+6r4z+SM91L/7CDMQZSOFPE+SdR/45xP2wvHqQsmVhVaTbKrJZGUoCrW00jrZwzonrG44j5Aklg22dzWEMUouV9QSZwkj3/WfSjuN/hlgvKBlG/6dIS6W3wsJuh/7m/Fvav2f7cHyvpPENVZh/Yim2ZnXdNoY0ZQ3RlP2JptyHY3zuSMjeh23ZugXpQd/C3FpsS8PQt5pa1YOL3UFrFjcaUaQJbGDl7FWjtljIM9zQYinGVlutun/FfcummYqkDJvFnPx7Wx+OjpU4Olbh6Fh9Pivuuz/8r/ruvnzfRTw+7sF/S/vqccHJMC4wkUZ0uAHqQ/XQywKhXh4MZ2+/gDXUjoDs7T9hDWMSwB7PVA+F7B1YTj1bkymPQe7O85n4wkNbkM5ttbSqZRZYVH9d1n+7aMl3vFmg2CaNixocF3KcdCn+OJHh7VqBh6PvE/5G3pXjv8tZLuzA6duI+1mq6NxVSX5oHlPcHva7Hj/2ve1xYd0ar0UC3ryPvyvvQhVrxa3IGToH4Tv2963IGToN+I6c4a3IGTo1cvwt8ccfUrilROGqIbsUy3RpdMWF3etyRRH2/dnrcJ3JOZC77nxxJ0+LoektpqKuXTwN30Qffyxm5Ss+vTgv4reE73/jmHclvcglLsZ5nU1exFY6KGmZ2eRPxb2Ku9udZ52flqztx73rwy8S8KA3h+cgnPy4YP8HThVeuBuGnISt/S+6CZs1DDmevu+2n7KYMgB0w9AEvg+8zLlJeo59UX5aonOUijTz14Zi3H9qbsXFLHvXRWyqaVprzv01M/WV7dkVP2V9x7Th/7qpJrgmvfVZbYg1IbA/1E+LweucmbnfY8o7MaWm6Wsy1zOu9eltGO4PBL5Kb58QGAQvQ8D8NVfgfr5MYYHcHYj/e8RXVW3NiAfU65miZm/HnFe34f8Io3bscXLChs5vS//c/Mp3S8/NX8wK5yceeFfqaTvgRqQPS+msLKNzZ9IPwqN533qE++i7vh+EG/fA8fNb967crxzHYzhPL1MyPIL4v2Xe/TO7peuB84VN56h8Gc+96/tjeLTIH8OjJf4YfH+SHXAJ1vlbzx/D13kdvOj/fvnNucQtzGUtYj/JX9/pDJgl5tjbirxjuTfvR5BkMuL9/on1uAIrlGKPguG4Ebea+IRDIMirPxvO49qZvDv3qjLjwE72c5biiJN0y9wM4eSEtdMfFc8LrBE3H1S6Z7+qLDq5k/+SpVTEnRTXV4l4aRn1V8Wd2j1rq7Lg0k51qcSYHNdXF2H8TXHbBMZ1neo1LKUhRi6u31uE8bjink4YZ6/o1K5lKR0x5saNNUW1eEJxL+ievVW5/IFO/Trk/hFjYdy8T2CQFU7celKJBU3oPmarcsPTncb1LGUizuK4tVbgWBC04vY6JRayoLttq7JiS6d5A0tZiLMsbt8vcGwI2vHAeiUWtqH72K3KA9s6rWUsZSPOXfHAAwIHR2ggHtyg0A3y3e1blae/7bR/zVIBxHkwHrxb4AQhGIyHHkIc5GiO26ps2dUZ+BVLBRFnYzx0j8AJQTAUDz+MOCEwh9AOI+Z3/FZl247O4JU4HxAX8/hTEe4jiBsBcyjDeR8UuK/v7ISrJG4ozv6seGeUWDz8F8UcxoUXb8q/ewbiHtgJV0vccJz1FXAjjyoxHgZzuCJO5hLujtpOXFcIN0b7mFXIw0bifKXinWXjceUxxUROlW4v685uVWomdsISgW86dGLwJSOfO19lxJD3iqmOyDlR3wk3ScwoYd5XXsDs5DG1PF+HxOROuExiuoS5tgjzdB5TKmTpXp4/k5gxwry/CPMMzBNnslKZx7xcYpYR5gNFmD9GzEFAdfVLXywxywmz3ozzQ8wRieHibr04bzZjymCg+vr5/kZiVxB2xizk24CYccSsyGPeLDErsc/ZEOyjP4B//2ecH2gW2vh3LKZivbOvKjVlnbBIphpEqbCefCjElc9Zd/MrSk2yEy6VsYOp9K94nB+pxJXDlRE1w3mM7rDghymyvsPyX/cLmSJOKb7khfr+h8v6Ds9jXsFMpCkmGwomHwamMhxMNQEjh3zteUy5BHN6GeXZdTbtdf62JHQj64F/Cx1ikvFIFWSqmqGVQ4RoF52n7nGWkB0cyhZjIFd9C0vWcw2xpjjQoitahyEpry6s7F63F0svvzs7FKL2IgeV4JN5rvp3+bRBaBVpkcpj3Knc025EIiz9V6nDkvt/M9+TeuoRzjbhY8Rl1dHhvHvGq0qtKnl0uQYf957H+wsfMIRN99K2s1uQ9/+d4P0lXud7np5a4LUrfry/pi/08sk6Kxidj8o6d7Fi38h77pMuL9kfuOA9nyf4fQmvcFEevqIEflkeflcJ/Io8/A8l8Kve88u9vaTca/LwO0rgHff58DtL4Mvy+LeVwG/Ow/9YAr8lD79VwEMg2/EOr73cz90vXMO42Fhi3GasNp5YaH7gnR3VBd79RXgFLPYvH4+8rRDecz5eUV5sE/u3j2cJTRrAv9+T+hP/brjlrElYVqTVZIJ4uDZs//bYH1l72a2svfw21la5grVV3MXaBv2BybPaUpdsvi+/q53dXgJ38vA7SuCDPHgb+30JvCqPf6eAh7ybu0chnOwKJthHwYTAkUJfSHLwLYHNzObV0Q/J98uqZkjGFo0o1+CQdTlXzzREYIuh80XnrJs9zWB6v6GzaSoz+nWdpz/pShylDkW+5b9IK1wtkxmOs5Bpi0/pNzSUiJix+BzSBXQapJszYIuucdJrzaEZxtPvh7Qece9yUB+lS3vm9F+JR7rN45FIfxoTtkK/U8gOIo6cP+09Xv2+5OHOcaapZP9rnGjMY5eya7um71IWLpM6oj3vVBmlFts4PPa+P4buKRlbBT9Nd3v8leSwnni/dE/pbtbO72Hh/L01z78v7Xdpd7ePfPRrxScY5T04Sc8Sb2LR2dSuxHXi1Jmvc6a8Xn/fPzfn5wXwv8zNuV74B6SbOpNCr+LrNz55X56PJA5R5Kl6uIxwY54ORraC8oGnY3AEJvcwxf3rIKzW38qfI837g/7ApxErS2hE5APZ/pRXEiL5vbyyD/L12a0U4sold5rf9/tAnpHdEzcqzsWWIdYIxDla4BRuwuyEP6OstUBBngJXt9VKXL1XiWtrlLh+nxI31ipx834lbj2gxO27lXjgHiUe/JMSD/1ZiYf7lHhkpRJ37iuPR9eWx937y+OxB8rjZS8ZI8uk/xiD9reAKSQzt6oM16XXydLYO8v5Z0Y8tip82VwjfNp4p2qQM/NlZoBJYm7S+N6gTAe55099NQW/ZYc31uyi7+lgD6uUHxNyxXNC++a6jUFHtFlQ3MxXJyw+JoPUvrHqNGcxV/X05lomdyTO03nOS9R6OtnN68LyYpCwm9fFCaJ14tzHNLDN2n6y6buWThJZjRbtcKTfdbHBm7QR0KH/mVE++v8iHy8Ps9E0xGmGbnDLMa93mjQF3JiQj/s86161bkQUmpQIFKyN17ERTkLwGu239rH0OP++J5SokWYlOEFd5n0Tp7pwzKdRdURduNj7WMdyv+9j/TpjR6oaYyemP8rd1sc61MdEe0oLcc4I1q8y1qE9qvr9dqTGVXdnY3AUuDx3Rx/d/pJN0r3SvFGN++2uUu6tSNNoXEoPRkvlM3GwnRO1wb5IpqUPra1tt65kPi2i8U33BVWI0U0n587wbP7DGL6XNYIJBVjp2k9p3/nAl+2GqUzMnsPs4rkp7Aw+kDqWbieOOJRrE0hPZLQTVbiDy8ffkcen9awDHlbbndWs4OGjHevp78vTeP3yu/ETbXYij+/rFfmHss65xCq2acwAXBWVlsvFONb34PjlOh9Kmkx6ALIC6EpUqqzI31rlh55MTO0q7iErxA3/0L+f3G+TrsQcgSHrQO2wz4fy3D3hcCzlDdL34AynU95vCu827cnV+GWeVM9GscIdUGM/lH61cs2rmZi3iavFTTiNuK7lmgv9PAFmY5h6JCzg7fhe1NIISbfmJq4StXNgt5im0pxqvZxlj8pSJwqNQmH1aMe8chOxPFzdCEqnPXKTVzN52qM7cSyuG+0Ynw6UxsgVp9B+0z/0769dB92JKuTvo+DvA87GuAViTI4Q63OXcyUT53OCIbEXGiSbbNffBw3S+XL+MJC2zQVjv+7ESJxZudseZF01v2J9PMhztz/AXNXNuBWZMgemGlzddM4AvKEZSouhaH2nTsP/UsvW4yRVOrOZmeESP1Iehqk61zadMgCZVg3HR59yHMh7P9IjXW2qhnFHDxCOTjhuZb/JBjKLB0G/abCpJjc3/XwANlu6urJt5RVbLItnDpO5XAhsLrtc7BK9Gw2GvT7fgN99gvfdoaLv7nJ+QU+eUiS/FeP0jcMg90/8rnJ3VmbuCFhqcG31qbl++dXdZtDcbDF1decW5Kcy10dhqm3qm/6AXx2wlZagGugPBtk0etKZzR3im16hr6cTol3OLwVX5RqZUYNgKX6La2UGO9Brm9ZUW7cpn8yxci/3GqPfslBCEt/yPp0ykev27G2asFNNPuZ6PpwyKD23aEF1bAbH+KQWJaiKULkKLSwoz1t8LO8fyOgRWII8Y4sZ1Fedu+rcsccg9TuZ/UzU9ZOxkzD9PmwSO3mJrvItBjhjF1ZBv64OuF/2m+rA2HQ5LLFMvtS2rCUB1Vz1YEsgaC4JsMCqB8eejzldzpb3m+ZAetvrpq5EzAIP6dsaEQ/n2xq9zzphTZHfzC+3Sb6jOzEd+ZEOjGt3HmRkfSP2dJwHiu6Qh4/kGddczYOIm2nWobr5fdaOIVdoUjOODbkx2Ic8b6/wubSvlX//9uy2OuAhVqzPo/02edfbX5G2fKMQp/JQ0dk38j1b7Hss5NGjcqzPVWJ8rVfovESX8zg9kQdIPo5cxYBo/S8y9ROgkY+HFiOoLj4HW5RhP5iLf15/6n7QYPwA6k9LQ8OgfXA9qztVh2nYh66btuoME/otGFj062kWQepOM6lPGMbrGB+oG2QLvz24hg4sOmWaHtRc2gPn6fVe+2ujEJJ8AmG7xqn/z2pgiRpY+RpguN/GGvxhmk1QKi39VKEGYa8FAW78yJOxRcsW1oxbP/Lp1gYcA/sLuuVgGtpPXP6RPL+T2/FX4Q0kii1cp0YKM9n0ZrJF3sXrB2WgfnAdeLPNfoOZylZuGo1cF7ubbAjyXkPeYBZCrQJ0KEKH9rQdoD74q2AoxSRFuMQyhhu3slXscXYZu854yXj3HONAXJfad/2VpY2znBTVgrXv/CvL4U/eE+b5G94u1zE3kRH3g5HePumt/5XeSA4izm1ifY8BZ2UoaVV81a+Uf0VaJLrHqkN7QO1JnGtPEbzSCE6U81fwuq4pY/dB6WcfpCPGxfC6aShjGzHc6FoxG6llwA0uDenlfVfGIiZk/jtB3CvCww5kdpVBbzQUnhpxo5sGBqDv68yfMd1/xj6K/7/pD4cZpUh/tCQcsGORQTB2V5zsWFlvKFQeC2Ne25B6RzIfh6HXCUWmhl1n03bM5X3SyFA8Uu/3ffz0394IWvqSEOYUHgQNH42ELUGbT9CSMMFAqhLSBlpDaqglFDJaw6rWHzEGWsLhyOZwmPd91B/G2LAa9qF9H20JhdTMZqzlK5hKmxYMGYIuXkL0dTQsHIiqvh32P7Z7cxTXPuJKBoubzgA2b5frfklbW+VfuQobl4kfD68rtjK2GilgNRuPI2F8v8K+7UnUqOPADiLOhExoKuKElLHXIM417GDEObhfAYEzAewIUuK3uYN8c3VDfRJ6kQq3KpVKvxbZ1aLhKqhHBlp0Re+bi/8jfXMxzGQY37h863UcuVq+tiXqDKa78tjbbA3Xo8CNcqAba87R63EV7Q+FWPqBfttm6Ttor1RaRJ3zsZRNXVjKTLuvh26PzCSGkL1QNfY6SkJTVV3d1DIADddaGDaUXs0UK800TdoLEZ3suzX9dsFX/V0fS/luduJvLMbeU+qcPXVcf/rYP6P3txL50ofnnCdL5HgfnnWe2Ct+1nlcwC3vu9YgfF+P5irYd1iLy3CtYdj+E08Y8zfW1vAEax/7JKtjom56V42mTtGDkATyKuCytJLteYLVnqjSOqA0Ghpk5z3O+hJtNY97to9yfLz8sRw3C/WM0EcYnnz+wcdSh9QLmu5GVzq5SetZMuUq9QnyNuRCZg7OBk7cR4s6wrMujyjyTKtvY075sB3S/nmcOggpUytxQ0Ard65mPe0KqTE2AGMdOgn0rtJQ1M4p+BP7Lh3DCSU6hu5EPG9PKsu0d8gzd+PUsqIyw0Vllvbp/5+yYjuknD9OPaiorAbRLpOFjIRUOzFFvDdiqmzNBpbW/Jpc5Z3JKy79svLdS4/zsbC7D7HCTvb/fd2rdsg728ep9UV1PyBfd5Is/Jq+ADDwv6tr4//Tuvrz5OIH/HmyoWT+vHe/r89ZL/Q5xPPTuN4Pv20Ig7zdn/BZ6QRU5E+4v1sxlD8NtM64Qq4fKc7iC61qGVt/jn4w0lYXJ1KDmUHOgI32U2dGD4ZWzsxWzq1GjquLGZZhHZdVmfpnfnrBy75Nt2yItEqmNkg+TgZaFYYc7JGqIq1fdyL/yNLPuJ+UKQMDAxeRfkTga5lcHFo1hj9NpbvN/fceh26etvVMA/n/Fu8KmySo6Fvj+KXSJ4hzm636KXijRjfsjhepXKMRKUVMf0/x9iZ08uSwQE8nepwmgdHjjKWnSVTlDOSak6cRhzvORGnH0s1Nvx4ASkk7kiKlJfjfnT3OOEwlfTWxhWnLD1NuelGutZfHIF9CwlJ/ic8Xfg5ip0T6I8A8TS+1lr6dNCx0Z1f1KduYayRPyyyOCn3MAuED6s/Yr8PI37Mp7EBoffw4qqfUe1hKk2ON7jefICTGuUIH0mH/nm631A+CPAzHHZXVnRhk54A0s6ZHB9/ZIc+BjtMnQcPCZjFPaHVoMMYVSb/sxEzPGDFvyoWvNZL9DxHvRacQPk7xu4vue4mrcvZMFp6bTyCdpxJX5UwXMOlZW9is1MIoHv0f5s+J3zHX5b5+YKf0uVGoM/nXblXleeTJMIEZmKO8OyUhvqRMUPUyhD7LfehEVZ4eOAFDMT7aO2ORTtDXSp/qF0OmFqURPip/NkPEKNLDqodv+vgyJ9E6DxZs7yzPbm7MTnl2ldZADdqO2cBS8Dh0NyvqnMU0Q0DIGnXJlJjlOMJYdRRlphnrmctyWVqvMsmYsOCtwLJyM9ezukVkkf6egqvoiGmqIm3TPkwbPTXNqm4GRdqwtzsBcPxOeXa1FbhC4xXbStx22whle8BoFpLWg54EG4uyWDHOkZ5dfSVSJ+Ltz8C85+DTNFzgZhlwqwJMOypq+wuwAy4sYAFcJ222gNn05ON4JdTeFAQ/3FWjqms59VHAhwkqx4JsWFqh/+wxFs68ur9IJbDDnv8nFddbSA/pj5gspT8t+GRjDltJtwmyt0wct1yrAONUU3dgodEgZgPO2JoJ6g6DuGWqc/qfBAuL/RChC39OA9IZm8iJpQLPQJY9y7L8RbZCYTyL1CirvcBW6Kq2/qSs/jxbYah61nyGrUC5ev0N+F9bYTN9/V1ZeyNbEbS1bOhptiIc4uu3ZcNPsQ1vrojY+vIIj2x4acM7yx1dW8FD6grNZsujXNvwiw1vrz98w/ANVy4PhUPGSlbL5rNr2ZPsC2442LZRYHexzQvtw1B+iQZiKF2RrLtqp7dnYx6hkhbtHPNINSBm0g9Jb0mnaMV+GuG+vVPKNIQjdZqHq76Ocihi0Pd/hTjdJLNBWcWdAIOW2xBfDuWV+D54eQCGuLA/Q26ADUPOJIBcwWBIBZ+B5ayibDkfVLFcrSxfrg2upJOa5dbFhxiPcQXHhF4OVG+AaHB5sGLQ8lB80PJw5eDlkSGDV0AwsoKFwstRWFyBfDi+B9Y7d6HwiDGBFcwOY8gFJxXDUqCibAWLVqxjyyFetoK78XV8OVSWr1CilXeqoCyHIfjuDrkTBz6VTj3rl88N5MNN169HjM520ve2fiLvCDJxLpjkHxO/JsufYtnYU2yFypWs9gzLVmAvGpq+bkHWeJ5lB2HfWoa57trsYOx5m1vZIc+yFSEtsG5zdthz2N9GaN0H2eHPY39nq15gGz5fl82Wv8g2zF43KssxJwdzxVG1Isr0Ox2HDmVD1sBR5Romht0VLrdWxFjgTteNrYgZIXpueHPDznXuhtl3Mm5k+Ua2oTprPMc2LFyHoxBzPu3OmGJuGL3hgnUPbDjzzoAVQvwv183bMOvOENeNv7HJ7A6Oqy7HecBxzLNB3MLx/iDbQq3BsVdoxtuCVhz5idSZ+/a1T7E29WnWZmxkbfwZ1qY9y9rM51ib8jxr019gbdaL3n1L9Hcmpj0U5CwzUUYT7ag8zbLqRibaUce5hPXOmtiK1gssa7/IkkP6A4EBN5h5eD9oCbFgfzjIWsIsvCKihlY4RvjOSMRZ92dss9CKqBam9sKfeZfjRKY5iO0EsR2V0ApXD98Zjbr4s+6KRiPTosxBSZanN8nzwdLG8aVPpN1t8mKy790fWrjJWhSLZRdgi47Ino0tmlmXy579IqP/OF9HZhc+wzY0rJubXfg8Wzf3qSnTNJNlz35axDzrxbzgxViSCv8znNe1Bz6V/oJ6EjPVWqE57meevpo1MlzN2SojyjrYY2optMGMFuu2PeiDSpR5e3i4tlR4ZYzCMkhP4o/fRjYYOngH8hWveL7Mo174VeHNvMsZSzp9TvtoXNCHJHerXdUtH1tbCVM5qO6/3S/rOnR612rn2QJWN88S4boODXP7iypSVXQY/awRpTQ2G9ehQ91BpXejEjWOIWmJufiLYasrbmbszEEwVUHJRf14oG6yC25sKs7bmPLQQF19AGVvGXoUQyjVlKFUo7LJrirGLkNZbcQ6aNKR6hgWNJqkleEuh9HwCNCT6rkpNYAxDTDBCsKmxMVA+zE43s30fsjBDqRHE6wR9oGtwJvzccOJu0VIgiBCLi/3II6ABAIsHfQgpoAEg4z8iDIzhrSjUR8GYzl5ergFMlzkqafxg3+HUAehj0E9p7sH/gW1XMfnl8I/RH8shm03CyaEysUd3fWc1qCLEIdw/4tpaX3rD4UG0thOzEg3x+BijB0vyqlFSSoGH0usMQQZixxODF7HGjhAa5sLpNUZ+yMd2OcIQt5G/B9GZYzF9ZG0EITjsLFVBrCd3IkAi6RD3tMiTZH3Tl9qEE9OY4xzusX0oAFq8UZTw5ZWwDVJLp8Qwjej0QxCk2KgvG0H+h6bgK3VAY+pUWg0wnAS/J01ka+imoymQj2juH6GcfpgjK8EN1GnmVAbpi+nctLGZojZ9FafkLhphXbBoqIWdGpKhqh0LyfTL68DXvLsDEBYKt/wmTzr2ANXej4bXmJxWGX4NptpNYScpOF0Yj5xOFzZE74J4V/zPeH/YDSv6X6JDv6SmN9Jz1d6o5jzL7HCHpUvq5+OLREW8h3Z6Lsg/dYPF08LFLZBCeFvMP5GQsHm4sAXSvXXQW9fe8dn0q5gOXJeV8BybgWuSN2DiPfonG88uSdRj7JAQP1VS0Ss9jKN+blMswTTXApLMM2l35nGl1ETn3u+GOAAhIwHsYv3aFrB/4escxYL3ah/nmKfzz0bH0hOpJuPTGhRVN5XI+TEryP5bzro89JvGoztRO0yEeFrRN85Qt/ncrGSq8gmNLHDeaASMg/8BniwAuqfuhZ4KAaZzVcCD+NY+eAGaIo64A4yPmXXcm0QrnvImxoxWKi3E4+kpMOuiXF3yDikpDj2/Lgm5SRo5McBefVtiu4PS3SrvMXgWsYYBvhUx5KHGuMSmFCOvHWuReXqopZFc7trXmSHalEjpV4CLRrXFh296FSC5YyomtIQJvEEbIoR1ZbodlTkWunlWilzXXTa+GghX8JerMpcF50q8yXYAk3mirA83tlq1Lf6UUepRm2vZZX32nZ0NJwxQK2SDtJ/aqe04b9R63lpFLpVZJjHA6/Gtr+dxkhkKOR2bGa0H4KraFi+r6f30JZYmG8pC/F/vA7MHdqTqKHTgYF/vADMe7eJ/rP3Yjg42D9dfsF9W6wybiKfSb3JFeLNsQbI2S60j6dxWbEAZwrKN7AY+ith4IJbXLbFjXHTwhSDbOB2GbC1LMAe40FMOzgEPB7G/kY+poo7lcCjpsjJEr4oNzGSohZH+8vZgBuhfHgA+zpY7uNohKNJnCGMuYEtbhnnoSHALvIw7C7nJWZLjABjF5yL9VdL6q8OAeM4+grjTHY5+ymNIna/9zUwovlz9sLd0o9IwNOFLvhC8pq9YFpbcGgzVn9JA+Sym1mjbYnTXa5OKzbt3FKog0lfAOL0+YfMpWf9JTHIzSykiOlkkfLZgExxkjgd9tHAEoVj3jqMnS+sS55lSZC7JDyztKEkfbVI75d4EqeQ51H0Q1ZNz8xSLDFXSDFCJ7sLv8STOYWwROSVM0uxxAVeibXC8mxgrGv4VrUK+fmKKoV7+F77ovQ8wWakiaZnw/nuF9L3jes0Esc6sWFGGHK1r7FCKwkvHcRxfZp2SuNluxXiSTcaBklnol9q0EDrQPMs9cFXSM49Rsi7y1nQXsSfSi7nocAi5alaOqdbDYvqN5Stu4NwUPZVF2U2jFy3hkJ0Aj53vSytVZyQtSGl44w8dNExNBsXmlFdaOVfpS8u88o+8kvZ/wvYJkbrAY14R0jGm3CtsjmF8alQGKVglcL41CgcA1unMD4N46vsFW+xRb8ut6H5qbsOsMAqty8+ZLy1L6SsS2B5QLfvDBo21eOBYCpwCdwZ5PadIUVANoZSQcQJqfbysCYgr4RTIcQJg73cZgLykU2j94FXglbUohzv3GuOy/fI8c6SHJd/R450Rk2er74K22N/wbuWo5z9OsrZb6C88CbKC1sZeWImKZJ4ykb9AnB1d4gbbAqoyP1VQDb0Fsv83YXu405Ua0bYgcaAIcYspqlMf9RkbBsQI/g9wqv/O/n/HQ1t4A5zhzeFMAcTc4i8yjKfYQ4nnKg6k+xQY8gQJzkxh0GYg4k5kBbyPcKr/0wly6pGt6oJl8MmqwzGMa/sMjvSGDHEDMWUg9M7mqyPB+R8Hc9EqmHu0KYgpkL6NU7xyqu1g41BA8TecoUbx1Q2psIQplJUacV1eZN2EywJ4DcF3WFNwSGQeWQwLBq+BOWiRQPkr6dXY6FFR/OoDotau2edpL7+o2CQuDqu4YqpRyH9b8Ki+MbgWcKzdZOGq+Z95bBoWG9Y0Rdt740wHfNyGSwa0z3jJPWFXUGNbAmI105/QPBG7UiyhatoYl7K/WXKJRFOKWMGLBrbPVukZCIlrrKYEuGNbDT1WWWTjinXUsolYdUQKQ1MWcZh0aTurEipk66TI/+KKRFOFq3dR89R5wwl6cRbn/goTnGFkPfGRjGq53eF5B4BjbUDv/bvKVyvkO/WLcLa8XF6Z1uQLsaQ7+6e8SN1Mie+SnIxjV/LPR+iTwa0n/uaWAlJT9LW/apYCel2vraet9gWbvElis3b5r/OelV8LniDLdECvO3sN1mvjs+FW9k4zcIRYEAG+VY6KR0ussgtnDf62yrfPutT77wR+V+Q/o4s71tyX0sdVa77M5a75DPkLxs8/pL0uueqhucfPWpSyPRDRq77U8T/lCV5Mja2VgMDl18jmXSrU0ifY0l1JcpaPTPPsidOYvXJ8kwuCks0VWnRQGvRmdqTOEWdKzx/cM8qJaX+HXJnf8a6a3rUHEeeRJzBOz5/OjEM8ozgb7G+x1F9H8P6vlhc3yNEfYNif+kQ8R7yfbuPzT2GNWW5v+P/atr/pDOo1S3bGO2iJ4VXEdfIjB0MvaZm9Fqa0WKpVu7pz1hLgOPKdJZ6esC2qc7kk32apZpCo/6esOh5PaVhzdfJms9Fzolq1uX82NOG7f4d/n0XX34tz4036RbkphencJ06HVtYy03/lDypsG1k8Y2Sd24mfnHuU9aiqpzqNBlX22kKk7slO1L87wKDalHLonkfF0P+I+9RGafvJ2Td0rJkGb0MdNISf0c5xveVU+z1wPa+7dD/SNuy3MWY05LiPjpZ9Isl+miWiPfrYlzS5ZxDMbwrcbY6mnTTl1LKM9Vq0pRjHPKTqoej1edqRU5M+P7fD3aPX5nL/YzyFlCdciTf5/Q1cxVb66q5QD1MC+q5xYhTc6p6qEY+Juap3cI+cZ5Kuwbp9SMS3+CKSif+ZR8+xEtPyu7Zpzfjd2eEnNKk0+1FZ4tdkQjOuLoK8nWay9L4y9QEiIcHGk8TyUaW9oe/iLDcDGxznLnJqOtm3JhoZarxSfj9fn9QGtqFlKf0pX8IqS974T+FuZ4UfndWjpEnDEv9wkpby0893w+FvfsLH/D36D9lJfduYr4/EbTuXNqvEvu1cbhVjOz7RQsTd7yZMVP6GvAh49gc0QIVQm80G8bzcj9OqRtjQly5DqTHgbQeV/b13i9IpYOeraQyAelbXBntxbgxupuutjYBuZNpXHTRDjv2vQkxbYzYQ5kO6WhdPYVP9MNWXOu0KP10oF2VZlxJXKDSY8q53v12iKNsLpdlSG+9YsW9tdgPr38OuvKb4r2XZHcjyq7tsz5jyW43OtYZiT3cwg3WxBOAPcgtlFIN3uRzwF/VIYTOGQkraezrdGCJApzOrrfPxP6o78mdZY+KpZX22Z+yUs8/mjeXD/5GWgSPQy6Q9iRziU+wr/pRxie7OJeRn6IU+zvQ3ExClBXnsefddx+X2GLM+saHf5K/S53+jvXgNwDjkSJ4xzfSf0MOv6hF+D8t8jP8jb8v/VHJ+DszD9/JpHwvY+Z9I/XEZA+eq9nGsmN2slztdmxNrq4kf2cDciSn4Lf4PQOW9KUq017wjdQj0A2BOWe7V5dSXyy+n6DLvvF8YOOoJLv2tEul5cZQSUxtYUzrc6lsKvFeV+bkivMQci68/ayk2cX3KM5QPP/NkE3uYD1OtXdiRMJiTN6jKON3+v6gET46Dy9Yd+sg76Jd8o3UfafgRcTsdGIcHDfW3TwXub1OeIdJuKUiXPWhb3vQyRDjzeBD/43jAaF07pnOaiI0Wd/J3hNQl8fUYSyG7AnBJ47sZB962PsLSDLTyd5nnexd1gkfeP4OpL+Rm7+RNhI0D1Rom7KDtbXuZG2HfsSq5+Bobt7mPbcz8haeORHXlEnb2DQUUjdjm9bP0WHt9H6uD6yRHp13uIxCmST5Z9zOcpO3kYcZNo1x6UXpExrTrjijR1pmGt0TefvET8RYd93d4R8zeYerrOvzWNdXBP06R/AD9ERhgmWQnzVeMD4ywvj/jdzfPhcrEeWTe5zeTxcaHH9d2Yy0t/6zX4OhGiORz6klagji9uPFYEzMrZOpdaEvOIdiDKJ93fjMbfhcrGLnCstEkZvl4dj1d+VXMavJyq9i+fiVd+We/txfxQKU40p64prwoGnbuY2fi9XrJjsYoFXrPiodV7ZeL7xSrGJdifPVfYB8Qc9T2wpflC8jcxfOgytT1j0sZctRbUM88LDY3X6QNBeJE+24OEG9FIphttBqdIknWQjcBaOslL4J4sZWtztxuUr+k1yV6jxZnK0oh9yTsiWmkPVz4jx1JtUXnzMgaNBauxCCZtRMaZiHvl8Z5TEXRmkxz5/Mz/+rwbliDDpgMqm1TSnIi6ifC15kMqsesY0stVFOyOwzFHImtVwncaxWX2dX4jR1mbCsWKBeis/kYSvPW9k5zVQt0v27QlJJv+3qdDdpRE+ZmK8l812m0hu182gjaHU3L1J700GrVbf0VtsyuhMXq3MgGOiuuUS9JRAMuqHkXzIfjYTk8JU/zUU+Zy1GIERr1UU4Elb+dFzYgRaDhVsiwRCt5ORRdRqGhf68Mv1WysBvj2xj9O1fwigjuTZi+P4Q1W81OMgbx7rw6lznBPwVlvnrSpRJftGN5XL0/WcIXUNmMspNtP7i1zeIVTMIIh57ox7D01TJ3Qktw9vkexrXDgXropKlxeXYg6OUoLcG1Xzr2Zz3+ZzpDMhdg1+qBjjlR6eaSN+Z0YZDbXYw5K4XraDRqF2o2PpWQ2dNhgav4jOtYGhXbtnngs+ZatjSi99bueuobgvI3lLP3SDreSjNKeLfDJIaGBc42L+a8ICL34NhlCy4z+MRjlh3+6LM1xH98ttSHdHnnj9K+q5rvpV6la6ai1SHh4V8JGgdwg8X8tEXzDvVBPXm+OIwc92VSe8sFFQBjp0eGUc+QhsuGSnH6YIvWb/GBqjOqvB9RmMyh7UnjVaW7GxoFGs0X+m2utyCL8T5sXowaqRfElEilnKxV0o0f/fkE99KvkDaRbbXf8kK59Haa77YK52UZ9PCwjaM1vHnvO9sDE7Cvl352ARogO7EZerTOKqqOfa00jP9LHt8rZDTfv+lJ6e55URxntDoPqf5ahnO6FZN17qchcLGKXnqEiNouGbmXAt6LTCnKQFLWHV91WuCkezsaTvLbvgl8joM+WmuCn9uSRjFJH+tG8U+Q2gOpHf59rwRUXfF+/4Dd/lnCbpqfoGcD62lAe+7Mhi3iL7LHgIdcIrYy7QFHxvDudTGLHFm8pdCBsld8jWOtfvInoF1wFcsPSwFb/pYOCufU4m/faGAS4uMOMl5nypt+5gIG4kUvwgxPydPHkhxdyrSgvtw6D76MVaLUsqHIobut+tQb8Nab2STEG+bwGtEmbtD+72AZjHVHZjTdorRBUTv0P4EKV3Sah3p7XTB4S4Ua89niEdrzwleuEtYssl0Ue54Z2Cu3iXtM7ucdYq0nP8rPVkjTEUOuRUlk1+pO8SdmuRftUVjiqu3GKDj/NKXmLrR17g6vcTS1L6m1aMnmKNhgjUKtiic99X3jU3Z0lr+F5YbyNwUh6XBAO87wg1lrozC0nCI9/2U9JwfB+1wY1iebtkcEFbMO8Te6LtRu7CLUNDQFO6JrBjQIO3pXgQdRN5NY1hTRVMyPCC0yvsotOJ4fPcXtTibW5jGljAubj2LsMLeRkG7458HmThQOJfyOXI+XxX5wJ0yUOwDNwVb8e1elc7afZ332U5/dI80vREs5o3DwwdoN5F4Ybn/vIDNsxyhp+2hp0I7HQmkxfQcg1ThGl3l1xiaQmcFFiK9WGpwfQmyH1sMgy81FewHzdximrx+TAAyCXH/pyVb3mJ0D5Vr+uHROLIeVCxwbfbLzDiUTYLsJ5n9ysDE1QippfWcbUdcpy6CvTHreeXlM2hHuu9Mqmf6I8KhXey+M0T4DQpHrQDINnrIaw9XM+YYPcYidg27Y4G+JG8H5IidSID1A2RzAMJjeUCem8T5dTjUBXfCuNAzMC78NLbNXOGDsjFSDR3Y82RjcIi4FeozaFQUpIIdyEMR9ChxAmIecvEIndihnSOgPxL3yiAUV3AjK24djwzFedQtZvyPxCpR5oUlNlkvkH0jeTDXPD/qbEqas0yjdgh06GeLlGcBaeTLvPCrGKZ5NVbMK0qpi3hMOZm8krp6h9El0l0kzto60GF2iXRXi7ulxgpbTtr3xadOuyMxcxh5Jf2qp/ks7QwzqKSrRb31+buVPv9/UXrPzIQWSAZ14yTvxmG9J/dzTU8GcVQN0SZjmpTxLvbCIvxS4kYvoSfyNB+ppy7rcr5CutPTvFQ99CPBh+1m1bzEKLarfFHck3Oud0+OhL2xV+vm0lxmFO59Rh7yr9+RIs5a87qViGf3eDmOJXmuapEWFHz8JfRkKX4Z5nEZveM4v5SeanfNmVatKs7Dlc2D7JMn8Gs1VRMaZG0Iaa9NL4WVWRaFVyyTN1mef/XOruazrew1xIeIlWob8USUImPuD9mnfsSvtUzk1Q0QePMJr6vmE/WXKnLUImXf2T5W9ukf8ZXn190VxhLU7y7hn1RCdh3WUVf17IYT+Mpz6y4vE3cUeLU0M5fbReUJXvVTSiU0p1f31Fyt/j1Meip/H5zuty7eB9e9fbD/4hv5DR7Pbeib1A+quhUJ68vIXPYp4xWEzewHrQDj9ZMUWDkp53zDiE7X8JzzH7FLVcPl2aWQt/fiMh3eIh7psf9iXzwt9sDoVB/O50muknviP8zTjqu5J/8jdN003+QdDK5VN2kQNCkokeM4R54JOYsb1CM0O3DlQ0cFgPwI7qLbS90oq2C3joZbEEfdVXfbUEwTh622pjTamNbw0y7be9pKSruI0qqU1v1B3e2DKbXRZJdDkxnzUv9676kHsVvTJ+1WruFOq3sQ01p+2hv3nnYwpp2SmVQhtDa5p78RLTiO23aTHZQpj75Z3W+yn5Ld6qcdx1Won/n2gMeZY5oKyMz8X+fBMc2uzCQVxisiD4VGTP2kwwfqZ04dyD0tewo5IbvuVqXg9cweZcu7KoSOGvt1OUh7sByjFE+R7MhynN43qFysX48r5aTTi/0ScgrB19GZCSWn0vuTQv64BjmIa3SuLsX1bKmpq/7KdIXh2plju2BpAGWGYObHx8LSUFB1w5mDW6E/ovBVfya7o76PeyEQFufWogzXTgcyE0dBv6PypY4T7HccRvZDvRyfjgIm1kbsRUfsWGPMBh6juJAYwaMhrVCY+GmuOEKGTG+m1H5KYclLlkkUi1Jm+iFRZjEGro4+Rnr5HrG4VuZjr4laFC8p2v284FfR14ftq+iezu2/JXewH4jwkKB1j9O9TYLXoTvXexIbkQOVdri+TnIi4h4v+JV+pg+4vHv2TWp5B9n5qfAqsiRu9H6nX9EHCJ45UXqcILiEuiME/ORSuLGLoCNP2g064EGFF24PyiUUS9wLdEoplBkDbq3I48RC/aRvYvktdH9xu/ct2rf4LbNuUsuyu3+Ltovg9dnS2mkDe4Pq/yXoiJm7Qb/dK3TXXqEDHrTk+yS0uG4RKPTJlf/LPulXZTvt0f7f7rX9/0965du99squ7+6r4voV98nqom/5f9Qn/zftvBvUrfZyLhlfOo0vymXG7v0iddUv47ec4n2Luqufa6I9YkVf/rq4n0HEDXxH3MD3pBv4vnQCPnd3uMxr8ol7wAf2BhewucVfp3u0WlF14ZdX6mSJctDeE92VV+/sg89eaHBQYmFk8jYcJd7fkITO2if+Fzmva9WceP8PI9/yRG2Y4KYepycjSl3L2id9U+JFw6dhlapPw74VNKzcq88Qle7ak/bbC9h60g0wOvP1GEnXSrLe1disTGsQWg0F+ZwHaZ/Z7FskeJvPq0f8l7l6ciw7JnPuPtBqKaZrE44FdiDzIHl0eUi8o9xK61Gw7+H+kM5S4Zeh+vn3sb6/Vf8SOTKs6kSN2UvptwSftaXVULXcOd+y5DleOnOJaZj9ljlAlsaZmyqA1iAHWkNqMLf1W9YfttlUXCCPskPCkwP7IL1TyKgfLmDP0EmdQCw4COo2quDSKfL2xgBy80ETuXn2Y5R3n41Ba1gN5bZjThFzoN/xcwtHhGUFrgXp7a3Il+aOxjodza7MHJ8BXPu69oXGALZdJGzeexbm9XFjwAbTYeD2kHVtPwsNpFUKsxdpIWjlaiSXwjJcP3/kFmgVY7S+oaxp4xr3EuETtpC0n/FDSVYXx7VfJf0L7ZYwKPRrp6Z7ezW7mNz3kVYFZ2p6kY+tNraLtfNvhR6N5F8dXrlf6gd7YLmQA5PeXTIDrIOp2P+/FxyE69KdG+RpqUPEmIWYVGkMK8TUlsbohZhJpTFKISZbGqMVYjr8mLDYN6V7TMhnMcm2SfG0hG+zAK7E48UzKnwTB3CE62y1EsNfAn/7428c/g7FXw4KfmmPe8j3GbulyGfslhKfsZ+s8X3Gkv3ILs9nrJxHtpg7AOdie9M9dClMG2cjDKTANXeoDu8Eg6cYwvhtzI0RLKl0Ms5THGFKmOPKjrBatZOrPKUgTP3AcDMEm6x1KiZPqQjTbmZuK8FyeqfKeEpDmN7P3dkEm2vgGOApHWHGRuaeRrCFZqeu8JSBMPPv3D2PYIutTkPjI81vPc+RwMPeeBG+6R/yfbmT/8Sw8ONAuoPL8bs+EN/1F+hOvKTsgBR7EmL8/+PtT+Cjqs6Hcfycc/c7+73ZCNtMEmBYDZlMSFgDCQGMKIQRRNTCACJaY4KIaxVTW7RVCnYRu6i1rYq1duJSl262tliLWuvWsLhV677v2m/N73nOOXfmzhi03/d9/3/4PJl7tufs5zznnGdBm82umiA17E68c4yOQXk/Fd+WG0iN8hB1ytEPbxfR/vYyONFDnY39MH7/YhvEMbMWY6nv4kn2JjW6KaglJ2WtQYq9Duuh3W5Z9kTrx3x8nuPdAcV/iTbZq5LlvfW/UKNKMtYbz4FPMtQb/zn+Wr31/WrUSGq99TfDL+F5Zi2DNXzX5FqaUdvETOtPg/hyDTSxNctCGfAqqIWz0jm82ZwAZ/cX7AX85r2GS4naqONS+uE9RrICXRt4jIgnR1ocQ3Hak5OcdckJTiaZ/H+CryypOo1JGCk1+j2ebqoA2vNVuC4xjTiW8cMkM2Y6IWOj8Qk9cov+kmKRmE6ozscv6tIbxtd8QoSORzFmLfn2Vqvr5Ca+3+I+1B3fjycF2Lsugn7eSpoSEc7F/nBsK1p+Hdxe0x0vV8eSLJxd0AbkhSSVQAkRg7v+BfFj5GHn/EG0YppuMAhapcQUKFdeAemSh1czONkpE+lKvHdjn0L6w3n/aFz+tJ0kW7JMA2xZpvO/Jv9L0U6k+qqJmqk64Oxwsj2NJetgvhT7DHeiyWHJqu7oCHx/YVJ3NNsU/5edhNxGElH6pJFlCserMrQGy3OnM+nWwSzMzhiV445znXlfhAbJC1DmNoBWpP8BpkjA92Y8s+P9Puq5KZNtLXSZirf4PmhnXKMfaf0ueYwMci03O6lCpgOVQJ2k8rADlAIjnsYccgXE/yO/m0ySWvoKHUtRW8RGajHUXVsbQ5/53MdmtQRcXGPSRhJgG2mQCT086HsB9w3x+U4Uxu9lJ/D/cVJPppIGkgKaJE2ayDTo6RYyl8yDOraT+aSDLIDVdBE5nHSSI8hiciQ5iiwhS0kXWUYy5GjYQVaQY8hKtEgAeFHnAqwIkGsdGUPGwhkqScZDLhOhdSZDKx1GpsMaPZPMIrPJHGjBVeQ4oFlP4LY6/5tyrYEVeC1ZR9YDdbiBnAR1OpmcQr5MTiXd5DTSA2vFJnI62UzOIFvImeQscjY5h+ONA97V/0e1OpecR75CzocW9O5srtb1ojsbU9JRPwV/tDXs1ON7G44nncsUmyTVgHx/OKua0EeF8T7P56P01t+iNqDVLWUmaVepMlFFG4WuFibpTAL1BE3afjSO2RUkWetqcSK/R7rabO+70tUmeN8xVwt53wFXSwKWAGJJeVj46+FfC9rTvbLOZNcNwgihwsZEXI7lMjmGA3KfeBPquZ6fefdxrkgcw96qUQVYBhSUBrgV7xygx8S6C/HYrU6ywmWfkHQcxjpLRh+GM9UtdflUmsJToe2o3Dy6bDqbSmrrXka+vzGjPBx6Y4Xr5aMPGCIFtuBlqaMUVcM7N3p68qUC7bspnrMPh/3qDprVfqOi7rW5Gq4Vw0ixnjnvzXS9ocMux+1dT6118C0NcwYKVnU16MeM12sr0UeHflzn89GwHzNc308fadeZNlH5WmH/gnyaoUUe3vAM2X4m9sM5qNPWGDD01Xm3kjw+a9gscVb66w5ZZBg6T3HWVrL9YozxDa4FV8RNjpikZ4uww6rn4JoHpKWBax7qbcc171ziGmLNOwdrpiQninJs9ZdD274hX4bh6QoNxgjQ9xVZw+KlKf+C0hChB+6iQmm8dpuprvaNKeQHPUKOK9x/gPDla8YoHx3lyVG+D30xnI+zf6DVcHlCivLWdrj7AjgpIZ1NBrvjw1S30KdFds3Cps5tBwtMKk8ZhZTYc9DPc9Nw6nLWINYybnl5NOxG+Ho4gHH5/EULDg0NGs+5DlI9yWgcdRI/RWnrdgdbYIzQV7bfy2Em2Yu1zo+rVijDX/4fjKtL5bj6VlHPZ40Q7yX3C3oJ+jbrTxX8r0fa2v8/jLQAL03FfzXSxpNzB4caa8t9Yw3XqKPlnnyosWZIfrMB6B+kj54hqplbghqDHmWtuqN0Ml15pLZV768/AJsTuOh+WLp2wkbg1HZSXfHrQnvP1PkZoTf6V0Xoz+Tv05wGcOUe8QnEOYbT0gPERGmC+Lf5S/V3xet09Hv4q/TGr1FrgQp0tESHY6Q3wNnbVI3u6I8Fj8x3OU/z+7XLX0Z9IgsdK31JLemwVas7ejVqiAxgTOibIFrm7am/Xf1t0A7nXoQT60NBcjmcVnNXL4wGwkdF9QieP5Pvcz0vT2Hs3uiNyBtlyV61u+MfKbtJzDLlqfJ8S+d0TmK1x1MSIAsVnT2eGiR5zuMPHJZZFmaJdf2bkUfDVW0F5YJgfzvd5vvbZe1HqTq/5U5+GGEhpZeslxR+lPcLqoF4HKiWgl2Q31rinlXYk6ohj5IsfZn2xL8CKVbFw0zo6xbn4T0PeryLkSJex715/2iRP+qLFfciMebns7zX8s7VDhP8u+Jc/Rfw99tNRX63T1EnPVkFGML8FQzTPWpJOqH+N5xPRZMcwE9+Nn38U9qWT69JuaFXvPStv1OjDQV7rB9Yxef6CFvJor58me3leyfP17OtGQJ/bNMniUZb4PT6JJyOWwjyWrgsgX3pREkHDOauxiqWyhikq7GS4ToUU4SWn8LaWmx3Bf8VdOZX8DZEmVuUuUdd9wkdx/uzxDCcGMpb4KnA5dzAJqnRnyE15tPEGe20OOGe1rvUj152ju9p/a36xEtbjHuhGjXRZ4lpRokbY8R1gsR1AcoAQznqcobU9Gm0TKa+/bqzCdPFn0UbEJg2SmoqIK1VQdxKhbhVYeIOA6iG9MOD+bS4vvP0z8E4JYih9VlzhMBQQWpGAAZ7BHFHqsQdBaUYDRAHLIlwAYMWFBj+hamXPGvWiNQjRNkDWHYNyg5nKxegDNzlUV9qR6Z29TDPf3VpDYJYAx1qUAY1AKgGLMOdAga9QmB4QeZfKH3ts4Q+bIZqiVsHp7AxgGcsAFrbS5ZBWkivYfpRPP37L7h6GS/Bmn+Z4ynHUcvrYHBuAjcGfeZUQS0AygBPOeSgAQ4dcKh1HMcHZS6r4jjGVJiwthdqQd83I1gPC+pRDfUAqAY8w6vEGGCAA1YWxNEVdckIjkN3zBG6V5d6aIloPXGnQt83xImbAmiEnkhDTzBZCjhVIIblUUw9r8JsYjx1PalxIHUMeyAAZa+DsgNUQJ0qo77Uy2VqF84fiIFVmFUCA7R2FWDA2g+D8VMN58jhACMA40ingEHZJDC4eOJFDA0V5iiBoUrUwMUahKAGk6AGAI3QF+kygUHBvtjBMSyrcGEPRAxZ11eLcsBQVg4lh3pXAqYqgGHQqtUVBQzqzQJDmau2cwzzXHO4wFBOapoBQ3kzcVsixJ3eSNwZADOhVrOqChi0E4lThzjaynkruOZskb6Z1MyB9BVziNsKbTe3lbjzANqgNO1hX/pLSSE1lH++SD1H5F6Juccg94WQO8BMwDQr6kt9HHFaMb1S7mp1vAZdpSWowhJA289dAiUAaIPvdseHQ/QDYqj3MBSXYhiWwoVSHAOlAJgJ/TDL1w/aDolB1qE4/2rMH1LMXQ35A7RBH7T7+kC72cufiD5gpfkPx/yhJ6efBPmfVOgDIuaCs9bVLuY4GngJVjvmbOIvwQgsAeQ69ywowVmFFpDpXe2XMrWriBLUO+Z84i/BSCxBJZTgIijBRYUW8DAoP+ErNJ+RMJ5ne1iKyzEKywFln7sDyrGj0BJ5LD/0YRFt8wM5OlwVcC79vdraUFKy0ViyYVAyWG9mQL1m6mKEeG2zzClDDPNc5/QhyxTHMsH6MhfSz4NVok0X49NL74qVHlqnzFUCQ7dOAsswHMoAs30G4JppF/WPi5bsZClcJTx029RgOWDvmAs45sF60wY42qNF5ajIl8MZuhy1WI6RUA6YJTMAx8xwUVu4SrxQDlWsvK2l5ajDcoyCcgCOefVyvvr6SJ1KnHLeQ7BmjPBwFJdjDJZjtOyTetknBRxOmbePzYN+jQxdjrFYjrjsl9bP9gvgqMrjcIYuxzgsRwLKALN+luNL67VBxdB5JzHvGjFbi+o+tlB3TdR9SWme4zFP2ENnnOWbX1O9PMuH7PsJmF8dnxOFvprjGzN1Q/f3RMxrjBx3rXLchX04JvpwDB963E3CvMfKcXeMHHf+md36xeWYjOUYJ8bdzOK5Mzs/ZuuGzn8K5g+749wyOe6dz4z7SXkcIz6b/zTAcdg04jaPhzIAjumT5DpQ5sPB01e4So2XfpZIP02UoR7LMEGMs3Z/+2V8dZ8wdN5TMe+JkDesZdNhrM+AMsz0r2kLfTjGDp1/A+YP5Z5bJedc6bq4xIdj/NDlSGE5JkM5AMd0qMeMiqK+cJUv+3BMGbocjViOKVAOWMPmQZ+0VRXvE0rHUHUpLkcay3EYlKNatkdVSXscO1SbFpejCctRP0R/bPGlbfhM/mPqB6nhs6fBz+p3eue4sqJzXN1tnn95kf/4P3n+lUX+j9/q+VcV+Z/4jOc/rMj/K3n/6rw/hqAOUkP6o+0Mj6fW41O+5gFhX7mX/EkV724uE7ZlDR5nAqQ/TJ7nTLLykmq28htVbOU3K9nKS8vZysvK2KrtFcxB3m8uD4Uv82ESZIlaR003OqRDYyq+uaPmU3xvh18jV3nLltxqIa+9cuswJuyuiZqshvzS/DaM60IhDp0MhZ1OJuV9MvOGM+QtYJyzvL+hr2YKVHcmnBVROwrGwBSzOF++cGfmDmceF0L/1L4YxKczUZ6bOUpEQf5icf+xAfK+kd+DdXBp2w4aoU5NB4swJ9UBMXvqB9SwgnyhA+ooxdYGdI3u13W1t/4JNaqjzgCV7jcM7naMoIHxumX88yF+jXkhr4XC5aYep1ADG39RKuu+uwcCKu379f1379mN5VZ42BMYJ4C/yJ9w396BIMR54P69e+5GDRa7bNSEITFyTITHfjwfW5OxJUaOCeIEJcbQfQcHQhDnyfsP7tmLGHcHeuKPqtsJcgQC7QHfV8F3sw3nbMuxY7bn04I+Jq+fadu8fqYdyN3NfSw7wH0sO5jbO+1ujBmzDHnX+Bi08SjZvyrnSXsCf+kURrRyZeucGUwl99Un2Z76KYzq3DUVXFNr2IUES8h8MulvAa4JEpfOcQn9Ofchjxjti90fRew6H5V8JLD7EgMMQmruTyA+GV/Zo8hwdU8Z5tGgoowD4/cUekDntptgTFAYEw6MA+Y0dmgR1RnbYUR0ORZ4W8zWbAt/TzBkm1A7QC9FLSOVy4KhaT8MEPrDxTREFishtlgL6YuNkDrtJvC9CXwI+DDw0SGGOu03NroJuBm4dQhXY6GIHKcnQJlmyjKFeZnwnb5DC6tOU4cR5mUaadjIk0L3WxYfj8usoDVgg9u2uTttB3kZf0RFb/3CsIPpvQGyGDAuBnyLAdtiwJW0wAVlAR8DfGhYj4Ujsm1uDAi+TpwvYZwvLEydWiiNAi2khvm4D6m2livHr1mqrecq9htivsRhfuw3Nf5dawZ5+31Fta3cMPy6jKd6UrdoqkLlmp6fhLnGv5FTWox0KueQvmeNnAPyS+Vf5frW1vvXyBGfn0uFuSC+VP51/8m99Y+pUTtI8Nexgwx/XTuo4G+ZHVT366KscZjn+w3Rph0Gfgt/hvUJCP9pAfwW/m2BoOn5J/m38G8MBAP7g8I/EAwGcJRsuTMYRL2XI2DtxXetiUGdv0ewSDVh4eFclyJj8A20VS8Zj+t1GXKJlqtkDtrw6/ugPEDm3PercgO+P7rvzr6X77ur3Ibv166H3FBjTwXMfanTKoTuYQSZKaJc6w//jkS5JqAq+EY/+I2hu5LYDrrh191cNkFKZni2NJZDOVE/a+atEbDOZnloT/zv3I5FT/wRdTT//Rv+wkq6mFGlA6CZZSDWP3iow8CHOWUdAao6YzqCVEMt3jgSDoN1Mzcfv/6mwPjpeNKAcbBAjAOUAeTfuk73q5oKY0tPb46R/aoO3xp8BwjKwayHmU076Hx6PO1OKvg3895wZowxfmXcZzTTffSVM43HVbQMVqP9kWvJumVmEGbRoDJfz2swY+NYmVx3/gj1vZzfBceI1ItEt8WkZiS2rUbqRlK2pTLqcE+ji+qU92ektiR924koj7MOfNEuTm90EpfA2IlvhvBtwB45bYtK6HLYofRm3SS0kiboJjqNttHN/lg7TZEaNXSfezZaLXI+QV5tuirJ6M/TU3GPoz9z7ExwOOPyHZPBPZJ/jYKvKcjhfDBsoz7jKQ2zkiQTkfGegdCHWZQS7vo7uJ7FuBFqk4Z7dM6fjPZNcpfMgpU9dSTkE8j9rv/s3PEml0uKkuQ+TB2xvfeHdaHCHTnazRzOasjD0P8nqGgzbATz+BAw7qkhwYPYG63TFCljh98q/w6hpoKH98OkHqDqw7now7SPbI8JK+F+GZHVMb/lxKlDWFAsyAUKaqjvAcEJgbL63nv6BaHi93RPnvOrIfFm1h01NROl8i8cy3rjI7Uol6l1ahrjY7wwpeuisQx1T7dxbkjup3Z9bSzLlaNvhnNkH1BdXNHiFXDKRFy5xEr4O55cAlgMSFGcsjt6EDkd9d76SVpGR30l3K01ZI4kE9VegjYkf0GR9wlbg5Fq7XGuX6CLSxmeYM/j7zndnPMEpa5RWtKlLxKRv7O0O46nXTiJ07c8v7nCL9nq0jc8v6nSr8mlb0o/9EmS5GSXvcB9ksTD1Rsdg73J9Z677FUZOsCUrTkHeXbQ1dUHNXdWwt9kEELoZ/05jwgVcnHI5zJd3uXj28EIUuBl+Sv0D9K5yMuCdjBui+Ib6A6mkCZHJdsTEfpwggxu5zqMPtP/Sw7d/0HZ/8+A/25SovOda2Lojoa0AKdNm1FTO/ReIK+rvus2qEfjytuwB03wh968Hb+fxhcxX29yN/SmzltvOGqve1zqM2H9DU5Zd1RFrFpuTG5+d7xcWwX5BBAf0NjnariW9C+fhTO3CWZuhSyRgdZLmvURxDU+Jk2bDLJ9XHf9l+2okXRc09Wb+iaSR5OfkNxZ27cJ/8cSn6AtvvqNdj11PNtzRroXdWx0x09EXTymLImVa+mNPyNl4yu0bwotd6+GxTgs6OU3HtVxHJ4u9fLXFunir4JZivwOhpQzmhP23thPQRsFZCclenf9BruMdE0dy1C7xsqp2HoGjivaXf+86mh4yohw6Xuhr4PbxgU8KLvrRNGSV6rM4CN3lV0O89xl9aSxDn9bSFNdADm6HwbMqrBBKGLMlTGO9WL8HmKECzGcmnSZjVLD4Nb43/kkwlx6GGkqC0rfAaI+vV1+Y1grhIULYXtgdEb84V8qDv8ZhFf4wskFpEkVuPF1X72mEFYNdcY21ogTh7JuxR58XnU1m+aikc+OdfAz5TvmJdBOSb7+bYqruL/QR2KtuuOgaxysQPsVJZmb6tSiexrsXbm5ucSjZYRub3+sHP4eXaPfQWtTr9AlqkKWaAqsLNPtJhLTDzWXQlJ32E8h361FcwlHbJDz+J3OZxB+d/1xLMypXMNK+MUaDcdZJcak6qRvzThjb1mHozGIJ8wFOCvO47MiyCUmz8U11Ow/S2K2Wqw6UmOJ/CzP6qZ927Gpk03ScBLQM13/VPfuyOeg37Y81TSZNHWppKF5fD40+banZeigpigoFYjzGnLUuvbgyHwRLY1YOK/XW2irj7v1hvUwAnWc2V/Gmf2N7vqX1L2yPfiLPwze7pK1hddekaXn9hGb1ZFe26hd98G6smHlfaJlOjlt7JW7BegHTO2VNPmU12oNbYd5NVeh/cbdslm2n5lbmDsJW/BSrwUtbEEL6tJ/ia+tzlFJ6myTpE4OkKal0DIbUVvVqXY9WVnID+h+g7iq2A2OIF5dg1ID0HKo67lyjqNMrzP11qhTc0tcupXbXCyTjaMNeSy0w3mJbC53e66G8n/98x3dNT4lqdphfA6c4uFijY4O9N/L6t0k+SG2nM1H1AxeknNg13Kc1JiRkG64l8JsrBoqhSZTdP14LOtPrIS/yaoWZfiQ+cxEC1ifSYl9fTIRq2E1m216e67gJ8I+/0ZE0Ee90Re4zYTueKXGOEcOrnhK3q4d/vtOROc8Ii7M3Camwe8PSVJxyQ98NrTGPS7WUFfah0NN+sj/8f0I6vvGEeWyCt1VvszwVtrVAPQ64nzomrOJsWOLdbbm8YYKHpQfQzp0Z+IjWVdiNLtlbm7qQi63k4rymxQaoV7c3YeIO2MIe/ae3cRMdGQRf0Mkf/81uuiey5N164rGub8u+Rb6Ic8y4vFgrKodxVbWjWYrx8TZ5UTVUIp0FZTGebs3fgPX+WDKtecPkA758rtWxxly1jisZ+kHqr4J3eCq7VkGrl7pauzJgOv0rtWjWX+9M7/n6A/UsT3cFXWOLnJle7o+UCs81yZ0NUkXcophHh09QheSKMfD/nJMxXI4Ls+bl8Sp62/leYty1XtlHM2c+f1LinJeimHS1eqs8bnqnV6/yytHU1E5nv4/LAfk5W+P+qL2qBft0eS5eHt0eOVgUA7eWv5yvAHlmH3IfulaCyldp67QH04KSrPMV/ND9059Ue+0itJ4feUvjSl5Xf4TEXxFM2DH7aqPs5wKu7F6EArL5Zu1GRr6j2Y5rchfzdSPYrhXrobZt48apuPsoozeHm0Wd4+sp/VjdVldmO+/mE9lVCc/5/uvM9dhXafHWWqqTVqgRMi12hN/A1ZSWo/+0A9tzvzU1AiEhkjX6aPZbcuaFS/em/l4/W2pqVGIE+ZxDiqKmVrmxXorHyu3DGOl5hViteRxvZ2PlYY40wFTT/2H6jiu01nGaf1ErWQUtct8ivLC06nO8TQ2vIBaZ1GGWUHdtOiXbvjc9Mih9anISyUzGE/P+Xsap54z2HUG4OzaMuhU9K/vX4tYViiIpYxj7l/bdQbUdz226bT13KeN+8wXPsIun+C9+3pUrJ+ZelifpsL6tDQ397LsUQytCGEcHH87IQ7q6APa6lOUrnMcHBXKGukedGry7kEe3lDkHnTmFdxiTirrBwjE4zOybTV8D4r52LYa1/GeJfC1PvxZ+qw1wuXj8funUKZj4XdTVENt5lC+I2EdxxE2As8btY31JnHK0H0E7JdA+Zc56cYlBqfmZgItgGcBZ0Fjj859joMd6hmDOc+YajC37RlT13PbcpXPmkYULSFvv/hZy+DWyLZf+fg58PfGmoCw8b2K77LfJI31gtb9AWlcIr5+znXQwSlEiSlipztoeDvdF52nUSfwEZ+hAU2+i073zsBwTv6PSvlpEEcFnge9U5HT1tgwBnbPT/H2ScXdcyFxVNw7W5X8OZyfnAfzJ+dlOp6qB8XJeZk4ay1Eiuxel46WevV64wTSFmwKp6Cco/m+GieNFO1izCFNVOexHYI2NlrBPwT+J4C/BeOH3iNoc0aSam+0VqOSX53xW9RWwHeVoLmhV21upUGUxMI71RrHTU1tgvqXaRanfFD+BikflWspVTWhpbQ7avOvafPREiT31XNNSC9t9FLlT4Yy3Nip6kbTfKAg6nz5tTfNXUwGVDqILSmorBDHdkcT2rZoquM3SkpT3TgvH5abh/mM9/JhmA/jtLnIp3+TM61xE5ySFM8HtYqgfbrcNkx5NmlWAgRPbRbpuhworHkr4W+S9+FKWTIcKTUMRpRyEr+vQJttISrChM4dlHlHemAC/KJ8HWpA3Ukkvya5kipy/P0+Jvgbu+JjWU80iCWlaZ+9So+n896YLvWg1gENI+5vopKW8uKgrtNDxfHm8f886NE34/P0DX/nGhDvbplowhvDRelQ94+gc8YwL08M+ehBTfJX8rITzLc/GsmH//AlYV8Vy4TtTHicJI9Tau8xE60rornui3kyuAnub8kxvxf8Dyeezmm0b4K25k1paz7BcFVIEIcllHRDnCwEggxtwm5vd7U5JJURdteSMIZSy2H0WDXaTbRaf0TH2zfUzCdu5TgX57PyZo6t2lTHsmw9/I5jeIuFNcE7MCG/t2pTgjnvrNw0hhXWS80R64rz1sqo39/2/Mkq6IGwvBEgJOoInUKraC1bBXkIHl1BX1c7oh1W0mSRf0L6r6LjivyT+fhj8ry+XP+CI3hhcdyjFQsc7ZTrURE0Dp4bUI9opnU8a+ayKOdq2F/TtAj4jWOZubUsM68GKLDeZRdrWiJIVrWKOoicZ0J63RtD/H6pENZWFJblYWEZdjiE3cDbyqFZNoklatNTA6QdeiD1CMyjaFIVNgqmkwtIlk5kHTDDah95hXJNOI8aZIkqtIAkP3YUuRdp6WUZMqCFBhdpTPP2mzvWD+ihwVn6eNKsjUKNhXqzUU0GDH1wkcGMrDmBZa3JrN22tPYA1dstK5D7/mM3DpJ207Tv2Lb9zCUG07kMCo+PrgFdH0wONGvDCGr/btbLSVYHLAZgMQ2t3aJqu2FYubMegx2sXdfN7Scu0ZmaVKDEKi/x7tpHoR5q+rEQ2amFUE8gL/ESTRH6w9/rja7gkqJCmtl3g6o8wW9QG+QN6iNFN6hC35x3fr8P2vcHRNhHFbbbz+U3GKnoN6W2Y+Hujn4Ff1kuIXUeA/4cxN7KQ9H6Yph4cXrj1dpEnjf2ZXJNd3Q93/fwvB0nKLVR676GNSsr57bbu+Pnacd5mtG5+3zpljV9DePOJmjHsx3aCEuwntAOWTYjvSXA5+0pXA/cKvsMkqtIviNteerthqJiiVA7nGPQhe2Wot4yLL3L9epq5S4ZsA2KGLZwjYtftncYuSp6ffJVnvu9UlstE5q/q6llFvSaoBwo8tqvcmFvVHGvjXLp77H8dX4jmcRc8jxxaT1xYW10ldMI8v3UZV6j0Yag5vTU6hBXv5OI02+tAS7jXu4KkFoTXOZj3BUktRa4rBe5K0xqbXDZ/8NdDqkNgCtQTtFVRmqD4Ao2cVcVqQ2BK7SKu0aQ2jC4whdzVx2pjYAr8lvumiDLzWDaoWb0sfRohjKlzQT1249lt6B/G3wpCRg4yBOL2uTHqt8HlwlNYMYoMR1GTFchZplKxsCKrXEujYnQBoRr6dxIJzO84cYxsJFNYI7jKGmgQ7LqBNbJVCWrTmadisr2A23eyFTyj5rJQkPnG0LeUuVtrXH6WMieoC62IBHnf7RPgOdqXKfwfr2O77Hizh3p49l8rxV4MH2ldO8gqGuLkLeIkKv6VMaxJR7EdxfAdQBP474GgLreB3HeAMyS8bEsvwT4BsCDslwoc4rrF46V93EdBFgDcJZMg3HGA1wJgLTVKokPy426vx6X8W8BWAfwjkyH9f2hDLuHoJ4rwmU/cY//EcCZshyTZbvcDbBM1gPTO9J9r8SL5fsNQCfAPFmGt2X+pwJcCHCCbJtnZZseK9MgPmz3iMT3nizHywALZP2ZjHuNrCvSO/8BOAoAZT3RJi3en98sy3qTxIttj+9rKEt4jGzXU2V5c0TMP1y//gzwb9k/P5D+msSDZT5P9gfaxMLZthoAbQT8QeaD/fwoAM6vibJdF8h4G2S50JbYFQA4s9OyrVCK+GOAs4mQUcY275btdhnAxbKvr5DtgW2BumUGZb44RnFcXCD7dj8A3v9/AnCtLO+JEgfqWrgV4KCsK9qw+BXAv2Qfc525RIxp1OeAcluXEDEucDycToRs9S9lG+DdyTDZnygBuRSgR5YLx99i2T6IQ5wjxNtVhezDDwmucAQlg4WcIcDXZD1MmQ/mjeMLx8P1Mv4TAKcBtMh2w75CCug/0q9Jlh3n2V8B5su++h5AP8A/Zd9a8hfLWy/zv0j2+dOy7+IAZ8gyvyHL94bsZxxLOCZfB0B9E78HOJmI9fzbAFuIWCOw34+V/Y5pvkrEWDxL1m2e7Hcct7iGdMl2zkm8v5b4rpFtgvXB8XGcrPOzsm2xHs0yjiXrgGXFcYtjC/v9YZnnSBkPy4Ry9PcA/APgVdlOVxOx/j0t++wvsm2wbZ8HQJ4AHGuvyPbZK3G+RMR6+IZsM8R1v4yD6+ffAH5KhN6DS0hh7OL7Jo4HnEc4/yZKnKcQMe5xvqCs5RRZT8SF4wTnwm7Zv5jvI0TMbWz7v8r+wfx/K9PjWvEn2Se4luF4/bpsAywLynvjWoDrxSeyPzHek7K9WgE2ETG3fyz7CfsG6c/hsk1SEg/2He4B+M7UJ8uC/YC23UbL/sX2V2U9se1wX8F1EveKZ4hYd1A3DPIl4v7wgKx/u+xP7ItfAKD+BpzT35V91yz9ErJ8uKZ+X/bpItnmOIZwfcF5cpvsS6w77iM4TzCPc2QbY1xcn68BQL2FrxExbr9JxFy+S7Y3zlFcY4bJ8mGdVst+eVHmh2PqTSLWJtwjcB3BNfommW6qTPeo7Dds8ybZd5jXRbJ9ES+urThfcO549y59bvG9i3c+2uaK87ALs72RopalFtJEP3tPvz0fb6uMNzhkvO+6QlYV70caaLnEq3O80/i9yFxwG/B7LKTn+kPwLjTqP/v+MJ9XXOZ1wpB5/eQL81oj8zpnyLwQy42uuM/pjU7kZzS0Hv1/U/Z+V8/zkHh+d7q6lLMNAd4QpwsbqMUlwlIleFSZ5veQBvefR+pRF8d/uAT3w/RCro+kKeHp42CD22sizOOb+TukwbUVz2TIN0PnpmmE3/W5XNNIHb+Xkdb7aPKdnYyqESbuRTH9S5C+hpfdWZOOjibtULZLYr3xyXC6CdBvxDqhD6aVG4SWOwzfUcaSVDna4NX56f2ymqOYLiTNn41oXj0iZbq0uelQJ5tOmBBfoTlhseGjCPF4OZMQD+9teusna+sN5Pt1GlLj4iQVHwXYdX7O1Lh+4wYbtTDQtenaKK9bGrUdR8fzG7EWFfUyc+r27WTCmZcaNxowjEQM6lAYYj4M4z6DAWd3udRfl4XyTWLCBjujLjmLajZyezUC4R4pc7ItZSaprX0VKPn/gYonLfGtoy5ftVNVyhy1dszLFKn+HXBylamNMnNwcPACZ7xzrNPpzHRCzqjUlkkE2/Zx+LsbTpm9rQmt9hhb743W4Gun0W6yUOokyDOUerGCLDQ1e5YJLhu+AvwrAF8W/7LgK8i/gpEw5irfInQ8geFo0AFfeWTrnGYDTv+GEiqPkjnXGUa0E76TSeTX0bn24TIeesk5OBLuJgH70usxBk9hk9Y93JWMHirOng/xqzc6lmMrs39+44TWssDPb7xxTlkMviF3C/GHIecYxAwnnULOJg/hOYSTOv++A797o0kZg6e1ZFrrM2ktntbiaS2e1sKx4ksblGmDyapCWt4eQSzrN0T9gklL+Bx99NHSB0eMF9tZ0G4rRnmgdc6euzvhK1npLJDY7GbbJiL04lYZagr3EunujU4oYFohwrZ6cQ3hs+cTdDkLGjffP8T4aDdYyDmm3WZme4CF2yPMardY0I3Cnhhk0d7jDtPuvtq20lfguIG4JoSGGq+4Fu28mrkXYUyFnfGQ2nJaIL3lLIJUVm/rFO2GvbaZ3qbCaepSjGvlXpS5YIqJECvgzGkPswjkGOr90mHaN17D+Dj2IHbAqcptc46FWDZPE+b4sWwwhnuPOUy76VMZO4C4i2M7R0LMMKQJQIlCvasg9pu2nb5e4jZz27AOEN9mttMJcQLOJEgbxFLv3ot1TfPaQY5QL57O5DUHV+r6cWSHQdXcNjkPoRTVfCXogW/cCUyuuQp2nJYIlBlHjCm53pOwGHANB885VRHTWRExxpOqTwX9oRPv39Y5xXDNnEI4uvn27YNoqyd/X1Uu+QBglUILXfjL5C+Vd8S6fJccUy51OkCdE20izhIZR5U6lRtlHE8vem9XXFNiQgZEk29dM8p1qau+d0kcMGFoRL78L4QwpGtq4ETUE30WsnXWwLLJathz4N6nMuIoyNHrOIsJZTXK++B7uaYQp26xQtUa5QNwfxfdaXBrNcpL4P43rLHOfOF+HtxPons5uPUa5RXSE1e0n5DuuKPdSrrro9q9oWoDdWgdYZ8DvVNtjSDNZjWEz7K/D+5ms4y45mucz+Kr8DemtZGuxrH87hs5ZHObV4IrGa82Xs3jaDaH+dK7kP71L0jvqM1h5Mn4l1pPuqMW8pup3dEw/OL7iMLnbjnpMHCNpdo0L44x3Xh7sDh+8iW8DVb4K0gZTx+AvwUOpfS2EGlWA6RhnUUaMkBraJ/ysi2DmBrG1PC1AKVp0l+HUP1C/ra0nhR8I/nv3NjeaL148+Fxkm9IHPmbyxjz6MMflxfTh7q08XAd+Hdy+qgWb/5IgcNWvi6wfYyp1cp1/LVtid3Ggj7d7FlhxUrc6pPSG9VHfDeqqzhvarUylhT8sryMriJsXDUMceMqzgkUduU7oJx4nuolOzW/vsh25sSybAOk/BanfjopYait0YlnWTvLKifyENQ03UmYAiGsl3wJMbBEDe7WG1kbxOqCWMeLWJTHolkK/mwZ9+d4UWsU1w8J/jTD/Uu1TWLI8kLIvOKQFYWQruKQowshPm2Tnp4Yys/6NszXCdxt8XODDasILi6ob3IxEfomj+W/w/j5IAAnU9OnfzIFMAfgCICVACcCnO6jR/9YLt4ynKjQyH5ZA76Xx/L8tn8vl3Re3B/uxC6bJ+J5dlSeg3j4YFewLOPQrr6FzFHSiZ+RTN/hrOuiRSxX1h3v0uYhtWqZBGkHxmkzoM+tCoK7P+P6B6Ow9s3WWq5FHVu9UYXzkaJFmnrYsc6B9XCTdi1PNxzoysO1y22I14jxVK7F8CG71UuvXtZe7J889vG6QbS+uxXfsUYRp8Irico5abEktbwkKp/9IwmmR3sKmH41d6FVCHQtEbn89LOlTI6TqaRbpvJcUObvYJnTQ2LTLju62B9p6vHk2EHPntBBSpVmavPZy3OlwlqPF34AwvdTympjL6OtJ0X6q+m2BoIWguq5hYwfw/xlyH+r4qseakLDsCXcToYIQy68x4+GMF1hGLYaWmG0LsJw9Xn8xEHSu3yxlshIffJKci/aQ9TkGnNUhU4e43tUG8vM7cyPdrTWB3uWM5HfrI2H83d3dJ6mctmT7ugR8ivTejikyPCXs+76OVrZkL51ed+uuYsYji58qe2NztRIScgxmrAx6vj8lnG/XNylb8OomqXRIbFl5oo8KedU2CTxuJ+JB2ekC136qg9TVyvMgEQqmhgqLpd1QNxdbTAzajFkKkFuXgx7mPQNWYuVMnc8Zb40ZIwuWadCWG30Za4z1tPLifdHeCeE+tAicr3BORyU75s90G94p9SVW8i+SoaxaOtDcaT/ozDbv0H2Q+fiyOq6ZRHruhXgtoUs1+aU9bdlbsd2OlZybyLVsgytfWlpbSlxOmo3vEbRnkP6pJGkqSFKMncdzgbguIYlRnuuTzI2p5MZJr02aQ3YCk1dqxLXGk06LcPkGpqfa9cN6xldd9pNQ33GNIO/+rqThG8TvnX4bsbvX339WVPnnC6XXXyUSbUBU6PPWjrneLnsyqMsCrg09vjGvAs2TrQB5vFK/71CyIrimO2OLtQMvs8Vxi1KTrjsDeIqb3LuV1d7kUzkt87JLyVPyPR0eqn0htUrxMjfIkY+zhjAoKOmtYn8ninZgSOlgvcRfo3NfzXlvzryX8vFF/Sqzr+Gwj2RzEW81RiL5uOz/JeS/1LzX5qwKswtcsTyY2SGBM0Hqm8M4f1nFRF3sbhnWflwsXMMFWZK2vX9CkF7wAjrWcgOAI2Ndh/F/pJg6cQcktkEo/n0ReyAStl+VVVybThKGvhtRyfflzOnQ4zNEEODGNCHuQyefjEWSuNgLG5lYjPEOgNi6RBL15XceuhvPkcy/G6gk98N9GYWa9EG5FNL/sHPN1Fe6fFNHMGG9j/8EP6dzG+vYQT445tBpr6T7/qp6CjSVQ8rw1y0MpklXQzXvXYuEzWLREnX1AUsB3Vp1VB2aB8jrAk13VKIRwWODGuIhiW+5fBtyu8VgHsy4IZZORVmZTQzVcxIHL2N0RCELGCIV+E3YqV5I89vmHQ1QO4OxqrlXEv+nGP5us4sqat37za3UtAL2GZeDkmgbdvkWuSl76iUvHr+eEqG+PPw2rMruqiIV7jgv/AQ/guYsB8r/DsrBQ+xQ4y5zTDGMw60lbKMpRoCBHWDNsUNfr+ViR3Bkm9FuE0h/Lca0uH7YOp1nY/m4Sg1Qi4gKMWBUiOu0gJrwGEEtaO6+mjiGq3EaW4OJEnTqXAiqEkdD3/jTYs1MmCGnk4Ob5rFvx5LVjR9hX89now1TeZfDyaDTSP516+TRlPouUH4uibJUDW8Y7WEoCa7xpOVpCVokKbLeLzB5FKnOnWTJvI6nOe10NUSpPF4iOPlOceFk03jYvDx8m5ylemkcRb4eGWY7CpzhY8oyz3JOpetIo2Twccr03CXriapkZDHb1y6hjSOhP2HnuOF/yIZcOm54PvbwabQr31lL+gp3FIpzqLd8Q4oo0364wX5lK9g/1C0oShGK+dt6oUxvAnGcGIn0pttjtrUoNJGincWhHI/N9VQwVcKnM94Z5c5Q+zTuP/gPt3Fb0UVElEjCk8xJtXVUZxii0iB6yemyHJN0CkeZ0CnfD3JHiIeYk6O9GMr3MTGBAZVYJhXFAblUSJaROUlSqUa1pChcYwROBSBo6EorNILY14YrodYQoXfhG7ifi2Yl3ZoLLWfwVIIKy9up0Nij6hDl37y55R+9OfkG/PClM+GifwiqiFn/F0wbo7ke3U7yyw9HGIu1cS59Fs+OnMimYZ74qgsWcwSjLrp2mEE7RY2rsORIfRBZsmRMsz+TBji72C4L0GYQmjjWuxBfs/9IQ+hBQvUuP+Jsjlyz1OldMfzlUIPYjPD08YG+SaBXOBIrZ7E3ajt3CHJMh4nvhGpwUKc+Mnc3ezJWsQL7xDvAu56It4hUpTjmIBvESnxtlIn3iPgO54chW8g/Ls+WSXeQSz5NoTyaPSxZEi8hljyNYT7PgizORrJ6xb5pFLwto4g7wg+Gc4Lgzv+RmgPzkfDfTq5z5HMWS3cZ3L3Yubxp+D7pyJpC1PSobh3RGX74Zsq6pSIE/GWh++P+F6G76H4Tohvk/gOivwG+FZYBQXsAfgLQCs0+p0A9ZBBNXREFWRSoZM8n4Q/32BJfl5e/7f56DIPW9YpIesylecp7mVYlc7fUfF+RierNhzOVp3UyVZuXMRWnryQrTrlCHxpIGg7pKt/AYN+oEhfwh4LO1gbp/1MoGDaFUWdqODb8HjyEzwvKrifNsA6kSWwz+FKFcsSoBpgJGUJUAwMKRKgFtilGJuNJxfLU+ZFJKuAfzN/S2LJqOPWNr5Gs1qGpY6BwV/f29qrXdFqY5mBRhG5VBVycRr61pKhc1ohMC7jM2cJ/sVUDd6rVaA7OgPXV9hVPyGpepWIGF2QUsZoGhrvRIF3HMbBU94VfNYg110X/8Z1y5DrVr2cQQL3UNhE2Mo1C3CUSlp3KxHv23U+EHxVBu/jY6pEX27RU5rQzc45LcjGKiHn+viSQfIIadUfXzMIpyeazEUf7x0k/JxHHwWy6bLYUVRRB6hKH4Mpje9tQi7Mo6m2Vgme1p7ocs3T7Zt/563y6LAlRXRYIc3Rmne/7KW5tMqjk46Sslai/DurpI7X1plqtGGVuoSt1I7iulxFPX+Sr+eRmvfWjGvbbVW6tGXyls+WyVtFtkxQj5G4r16KvPrSlgnlZTaJ4Cm4G/Agb0QNpK2mV1O0ZXKchrZMulgNnLuqGUpfox/aMsmwGgZ+yr8MtGVynIa2TJazGgX81HtNtGVynIa2TFawGhX8tCcY2jI5TkNbJkezGg389D9RtGVynIa2TJaxMXBKELqSlhbZKNlT5em2FTZKvHZ8IN/2xzBx7y74RP9eJejNRD308OB0aPuFVOF3NZTrxNhU/6BdRzEs+U6iPpK/i3u9Ssq2f8HbcISXUsqUDtPJcirWD9xJmlBanDi0hol7OMatouCXQmpU8aVCvGkYT8vqMAfWOz43zIX1ts8Nc2J9OUH6Xbhhvq8P8dtreXYESmutNgZl1pcatzdzuYS56K+j/1i8rV7TG23mPs062hJexL+7owvw12jY0knkt541YBXZMgNo6Y+JYzStCZHLKvK3b9Bmm3S+DlQ9VvUJnO4xBK2l8hDzUfDLnXTZ1z8Tn+HtF2qTQe3S3j3eWm7zhErXOijBfF+ZHSpLrCV39UaXID2qOytSW8JQste8E7ivfkk3H2tDagu0jv76ELHkrZU+S8cYLw0Rw9GxrArn0k0QWW4Db97WQj1Hm7+EtX8k1wnSvw1915X49tav0TaZ3EbWQa/WSG+fAr8etvQGOPMYFw5iOwkN6g/Zm0ghtDz/ja9hvdF1uHYal51ZHD/5kher9syX6arrj2GOkbnhGJa4JH1FjN8xbiJBa7Ql7gpRvvgoy+QYk6+jbJCYV2fB2BU8l+mtE8kOavCUFbC3jWYiJeO68AfJ7Q1ISz/S/l1yWyOe83doTG1Kw4xYBjNiGRn03b/W/8OuUDi3whP+NfTOYWI97I2eXrQeFoedkQ/zzi2/88Lim/m5ZeiwLUVh+G/PMCEr25AIfiFvzUPDxLrrworoDzclrseGifUkS1Zyndm01ilLuzZZpBEltT5PqX6Q2gI79LwI8+r14hB19sr++hD1ChEhu/I+hOHbQ43xJnF0o8e40Lic/sS4jf55i3GUhvh68IYLZk1W8/TO2VLWUa3WOQ8WnuMsvOdErfVZtGGPL0cjlDcgx7NsF75HU5R8d9Te1i9rw9oct0mBmaelx5SRDp0qHbquNesBklasvJvHXMttPryOMQN4Mz0IofpiVed2OJIf8JY44LxbpnIODIhVh+mJwDc8/+1UNp4RgNN609eQHp+OlIeZOyuped90W3oBjK/NdBnH++R0JUhq2NukA1qyQ9OUnvhqOF/GGEovIa89vn1psKPM4m9f6/E9L77G/i78VuszSd5P8NlrKOvURdBueUC+D59WLXQlOIReiG1noOybkk5sIUjTVEr+nk4Y5BF+Mqoc8g0l4HtD0QTPzmGS/lGR/pnHY/IQlqzBlxBXg7GZGU6aLW6tZev2oxEjnqBbtBBgDOd9k5qwgs1TK0mFy8TC8aZZLSMDKvn0oKoqLWqA8FOvqIGGNiak1Mn3dqrUxLnbqdrKV5Vhmtn60DK8VW4jAeUbqYgi6qbKcXRntaApnLeydD1zGNq/ro2KsWbK9+3fVQv5JQeoBfGSXAatUq2MgFNWFX8JbuTt5hBnCb5qUi6bsQjfPLhEKr5rlrGgmhxVTV/Np8fTdSFtjDirPy8tWnnpXXKqltmCFLmw9pJQYnl78agHcjwRt0fCKhJSOhthJof/r20XeW+8T1QXv/FqcmU5AP7T+fxPcx1LvdEW/KW5aAdV+J6u8rdX8dLZAXtlM60ihwrDmcFfQOAXW2FaIjxk3MUqhbpVESE38CaU4XgojGmUEdMsJ8yqIB6V3gwnrhr7DZJlXcwpg5XmGpOibdwKYsL43mI04loTP0W7gVsl4dS87cxwRjRX2mQzbYM4QYL3qQ3RfVyPlM1xjodzbnf9CpkD2ryw+B2EwVugjt8u8ZxDMuc6yPnhoXMegNN4Pl7Z58XD0wTexdbFKUP61wglnnIi9IP0C7NgvQjptX96jZ84UshBdw+c497yTlKzoIw1sC62R9WIC8PbqMc8jC5jDs/HgfVBjRIzqvE8mQt7hR7z5f0RSRoYC2Ng6IDuUieS/BNvgwDWdVr+LIQcL6L+k0vaxfNPoD/7rH85qQljO6xgTiO0wzNDt8NLMtYy0VqHjAWrXCj9W9jzw1YIy/liEPOo5eV8kec7TuY7jNREEOPRbEANUcD51tA4PxK2K59I/TZJnNZC//P6KIX6jCvUJyDwOu2ANTc01juJOAeI98ye4WKf5jw3sd76SzRGcUXSJD2zZbi4+25WNB4nCafwDYzHU4M0RhVJs28bLvlyohiW4DuoKt/RvzU8z7Oz7GIZFpCv8VdC2Kk8/7XSdsYR3HZGVt3AUgsMcnTjasZt983KqifmfZDzMdnYbMKqFr1Icqz0ADVia40ZlO79qvQ7jfulccUe2WwVx0YZ5KaMUxSbyyVjbL2rcRVr6sjb7Li9xcY7qBgp1dx2tI+D5AR7zRAa24i0NkLIn2U7dMVXsa7E8cyv4+ivw73z6yrmp7n+lvdfU/Qu8ETe//ii+Afy/tm8LC6G/HO40AvRFT+OTeKUVw35Ba2mK7iMMpbTWR3hEvx4Cyf4ewkTrw2eXAne9+A9Ae5XEQnI/xXw1fGNojquYbf65H23/d2TB/6alAc+gd3iC/9KPvwCGf6lovB35Vjsjl7IwyUeinwBOV+8j/Lx+mS8Cz4TD+v0n//HbRIraRPvrcwaIfQGFfQFHD0VRjUF2opuM5JKNd1n4CjCNbaaNhLvu2vql7j8Jn679Cwp5Q/+DSdw/zjGZ98hQs4y6I3ufJgXX45wX5pv+9L0HSLNhUJTmcy/mu70lWuVr1wTC+WaenzeX8pM8jbBNkK6pxLaYQ7KFJJRsC4yVmO+SxzmpJwMWjZwdZM4lcaFW4yzYE926GKTwEyDGLazyjnPDdnEDdvEGW0MwxgWcZzF0Lw8RplztLPFNaLEOckZZrgYrhCnJh+uCvyAwYASm7CTeXEaCjhc2GtdHU+SYcQzPh9nnh8PpNcRB8Qp5NTlxxIlaH/GNaogll3IKevH4hAsrWtGC+GbvHCh3whjAJhOPgZqe/Hlw9NDe4wvhFvEn8coglZoXAN5Dst8pUXLQf7y4jtflSxPuAhfoAhfHcSBkpkVRbiCpFDuSYBphKx5la/coaL8pko8xXmFi/KazTU88Z5YVIgT8eW1HGJM+EwrukCnFOJsgjj1Q7RjzBdnB0H7MF4rFeI4vjg3Q5z2fO0LcVxfnAcgTiZfd9c+kbiBCRjXOpvHLfPFraKu3sNrh63gWlAH+1KI3+yLX+6L30PRmo1XV9c+DuLW+eJW+OL+BeLek6+za0MbBOp9cSt9cVuBtHomX3fX3lFShipf3DshbpR6beDa0CaBdl/cYb649YqrL6GFtri4BG+1L2616uq7aL68FvS6/csS3MP9bae5+lu0UOafQNzZvrgjZNwXYNV/RaXcSi36bCTHAqzld6AwXvh6lBgh+JeNHfTH9BZ6L32M/ot+AIefvxR0ilncSjYhDSMKOrsIOY6uZivZKrZSOZ6tVL/EVmonsJX6cWylsYatNLOQC5X74VEjxH7s5e3dLy8f4d0vv+e7X36v6H4Z9eqI++V1cBLBLQXjKPJeVrz3HAd4xvC95T3cOxS8X97O75fXQyuAH2tS8H55O79f3gBne/BT0greL2/n98snsrp6hUUZ3hGvK7ojXjui+I7Y04u+EfyvJXkdleWejsoKT0flGKmjEm8zqObTUSlirJExzvFiXF3QUYkxYE+oTZdbfF8Zy/8uJxGF66gsFzsUyu5oUkelzsNaISxcCPPpqBThq0hjucO5HIri+XRViniruZwQuptk/uh7LKQKSV8o7+9zdHs0nwb1W2phL5RoXwOcwws4PR2XOtdxqXEdl9/WyvRD6LiMD6XPFXnZw5wmxzhXQfsv4e0/SUE5bdQu0OjWwC+0uTsKSqj42ryMJJNOQn7V4q9KkqNFj4FPtdAFC1/lLp0LeKBnsL4u9ozi0x5aJnUCKUTQQSqfO3EiZNVnEyEL7dnHLvPRqvm61R+6bp7t399A3eaSUt1KBtet1Mh1K+F31yapVWkTapG8AnZMT7fSQYUpLcoomFPfh5ioTclAbUqbkUt+F96CaahNqU1DbUrcrTa0GcgPHne1BahP6f7u+iu1LUTo4BLt/eoIoV8LueA1zgWvcQpHaEBBHnnU5N8fxTKgBv+urrGs31nZhXnaGMYct6nBJk31qDdF+DQwg7+BIL/8GM6Dj74zGIwShmUZI/WjYJvoI73zU3f9VfL8ZMuzVXCk0D/dHV1JUctNb/Rqfn+Z6T0FWuYWjVpBWsMugPD3Fco12L6Nv2pWO5ll9SNJz/J7aEMmq/wUYrzBQ7rr99IGOA29xuM3KwbJqj8j6DtPibGIPDfOhHyP5vn+UUENmc3kCKDZ2vFm1GlnBGYw8hw46XaNaDX6b2GXAXrETMBacoeyBTkmL0mRy21LOxDQWO7uW78xENAGkbvybmLbuQlOIH1unFweDKgHQirLHXwyZNFbFt86K3fw1vMGQiqPeZDYwdwI1PT9kG2HmkPQM/UPKb+yBgIBmnyWW+J8KKZLjejcNrF3f/XNWzXZnrXkfbqRnCzfvzD8p1CvAPF0f9eQT+Drl9Ciq6Kn8LXRW9dR/xB+Cdu0ok12Q1o+H8kOznmY6T81b8sjc8upBUsgStqdCK36ZdahqshLOiZB2nVVm65Xk8wdEA/qtEJBTm2HHDB0faFJjIOWru+zLM2p3mXZ1mVX/moX8oISg9/kPsNviJ/AfQFttOKb/A2Pa2SsJWlt9ho1EmMZypnXKvDdMFYZDoWvVeG7bax6NH5r8J0Zq30Lv3X4Xj9Wvx+/DfjeMtZQUPuHCd/bxpqz8NuC711jrTPx24bv3WPtfvwOwPfdYwOv4ncQvveODY6BxkEtJMbBsaEv4XcYvl8fG74SvyPw/enYyKPy24Q1cWw0CGuCWUMJ6gwxo5SMpW3gw10xdJ3nuRx03e65XHS94bnK0IV3I9xVjq7VnqsCXVd6rkp0PeK5qtAV0KVrGLraPVc1ur7iuYaj61eeawS63vRcI9GVNKRrFLrWeK7R6Pq+54qj61F0EXAlUF4/CMdgk9aQMYk6Rvnr7Zf53arKeTlQZwLqHkAZ8POJ0GmAMtUoy416CFC3BvJ2oM4JlN9Hfj/UFYJy67hvI08F6qFAeXjk/0A5bpQfRz0FKIeNOh/uwTEOsAfg08HBQQQvfzzLolw56gTZCrCNCBl81HdxKRHy6qhfAGW9dxEhz468NT8jQncA6o1EfmSUUUcZ+juI0GOBsuIoY486RFBvCsr9o94C5EP5jy//rxAhV496GFAuH/UQoFw66gdAnSkoQ/8dIvQQoMw8yvlfQ4RsO8rlo7w9yqqjnDvqVUHZd+TaR/0PqDcAZehRxwDqL0CZ+AbIfypOcJk/zh0YCAT17SCPH+plDwNYeCcMABOeQLdx3Q6olwX1InxAhKw86odAHQ0oq496O1D+H+XpnwLYR1CHo5CbR3l71DWBvDmpkvrD0CIw2AgMWwIDmaB8AkwSEqAoKQG0IcoaUaFjBMX9UD8J6gh4lwidC6jvAuXkUJ4f9SbguvAMwAEi9B+grgCUcUBdDw8BpCH/Rl/9YfgSGNAEpgbnG4JpB2s/ISG+0sK+CaDjeisJWdRrgLoYUD8D6jFA3QGoXwL1QqCeANRHgDo9UEcD6hxAPRaoI+TvROi7aCqpfwJwwqThMlVjASYDTAJIATQAtAA0A8wBmA0wHwB2JtIJcDjAUoAlACsAkM8A7/KPA1gLkAXYCHASwGkA3YgL8p/mq38tRZsFhIwHSAIcBjAFIA3QCDADYDrAXIBWgAUAHQBwDiFHACwD6KKog42QYwC+BHACANpuXgdwCsDJAL1U8GS1lNR/DPjVAUwEmAAwFaAeYBoAan2aBTAToA1gHsAigIUARwEcCYDrfYaibjhCjgVYA7AaYAPAiQCnAnwZ4HSATVgfyH+6r/5Xgt8ugG8DXA5wGcClANsAvk6FTp8jfesG0ol4H4fnFLwrQ5oKvAfx7g31hOD9L+qGuBDSbgU4FwDtIp8BsBnrUlL/H4Df9wG+C/AdANyztgNcAoCarVCPDdLHSVkGpFdxn8a7WGELW+SP//CtHnXRoM6er0LaPoCvAJwHcCbAFhxDkGCWr/4/Ar8fAlwB8D2AnQA7AL4J8A0q9CqhTgt8I8Nyl4Ind4A6QVAfCtrAQD0mX4O0FwFcAHA+wNkAZ+E4Lqn/1eB3FcDPAH4K8HOAG6nQpYFSG8gbivo2oofI3wOk0VGeAek41C3UDzhyAHcA/AoA9YL9Bscx5N/qq/+Pwe8agOsBrgP4BcBNVOj2OYkIHT7NX5A3AvIm4ps88qEhT+KtgOMWgLsA7gT4PcDvcAyX1P8n4IdU3W6AGwB+CXAzFTpYUN8LynhM/y/yR0AdFKhnBfX53A44bgP4NcDdAH8AuAegHfJv89X/WfB7BuAAwH4AtPD0GBU6sXC8jfov8+Z1IkI3DtLwfwMcDwEg3YV8mPcC/BFgfkn9nwO/fwI8CXAQ4B8AaDlqqhzXn/6XeXvwqZwLfwccDwPsBfgrwJ8B/gSwAPLv8NX/X+D3PMDTAE8B7AMYoEJvDsphjf5f1J/KNsMz5KPgeATgQYAHAO4D2AOwsKT+L4LfCwCvA7wG8C7AO1To7FpNhO6ymf9lGVBeDHWuobzpx4DjIwAs1KcAGixUKsDhkP8iX/1fhrCXAN4EeAPgfYD3ANYSoUcLheZn/xf5I68wvpWj3BTqgvo34PiEcnZrvkgaAKiVo7Ok/q9CnFcA3gZ4C+BDgA+o0JmFuqHmEiGsH/uCMiB/MJ7X8d0ddRb9B3CgRhCk9VELoIU6RAAWQ/5H+Op/GPhNARgPkEQ6H6AGYCTACCb0E6F+lPjn5I/8w8gXiTqIUHYX+ZErIW0FQAwginwkDE/0sJeU1H8q8iYDTASYADAGoA5gNMAoJvSyHS7HFf7DN3s87+HZCO8oAjIM9XChjiSUxUZ9fsMgbRXXeQj0DEAIeRIBlkD+R/nqnwK/BoDJAKhnBXlexgIkAOJM6E07QuaRIOLtA9+18F6kyjdHUQdVBxG62VA2cTikrQYoBygDQJ7IMMDSkvqnwa8RYAbAdIC5TPBsLwDowPwBkMd6GUAXwEqAYwC+BHACwHqAdQCnAJwM0AvQA4BnuS0AXwE4D+CrAH2IB/Lv8tV/Gvg1AeA5cCZAG8A87HeAhQBHYZ8BoP7IDMAqgGMB1gCsBtgAcCLAqQBfBjgdYBPA2QBnAVwAcD7A1wAuQhwl9W9hKHNA+FvSbID5AO3Y7zhXsb2wzwBWACwHOB7gOIC1AFmAjQAnAZwG0A1wBsBmgHMBzgG4EGArwDaAryMOyP9oX/3/AX5PAPwd4GGAvQB/BfgzwJ8Afg/wO4C7mOCjvxUAtWf+AuAmgOsBrgP4McA1AD8A+D7AdwG+A/AtgO0AlwBcjPUoqf8+8BsAeBTgEYAHAR4AuA9gD8AfAO4B+DXA3QC3A9wG8EuAmwF2A9wA8BOAawF+BPBDgCsAvgewE2AHwDcBvoHjB/I/xlf/A+C3H+BxgMcA/gbwEMD9AH8BuBfgjwC/BfgNwB0AvwLA+4EcwM8BbgT4GcBPAa4GuArgSoBdAN8GuBzgMoBLceyU1P9J8DsI8BzAPwFeBngJ4E2ANwDeB3gP4N8AnwBQXnZYTwF0gBBAEHWYAjgAwwCqAEYDjALA+4o6Be13wPoCcBzAKl/9nwacTwH8C+B5ALzreAXgbYC3AD4E+ADgPwD/A6BAWgZgoaZUALTjGgYoBygDGI5yFgCoVzUOMA5gLMBkgEkAx5fU/1nA+QzAiwAvALwO8BrAuwDvAHwM8BHAIMCnABqkVwECCtrUgfUVIApQCVABMBJgBN6/ANQAjAdIAhwGMAUA72xOUIQOadyvX5b3keItZBU9lYWJLfVEvw1hzxNxf+vSHURoC3ZiEy08yY2H87XLFpPe+hu1Kia0bkTB91bwPf4zvjcQJ+EwV7FJalgN6Y3+XOjVj97E5UOaGl1So/2VVuu7CXKujVWDek/8h/Z6cmFFd/1V9nojSJN2Lz9JoEXE3ugvULM+rVEhjfYzgnEzgPUGxKZdeDSmyehBrTd6M/roF56IPuuMoO4aGV62ZiPIOSHrvddtpdp4mfPYnQ7t6hoj4aQ4nhS0hmBcR2oM2SS1hHSVuLN+t9QY4ioW1Ohku54lxxbskWFsl9siWyVtkmXtZSXutX63tFWGmHBU1dB7vHIzR0H7yqifvyfzonJhQ4wSKng2h0vw9Ox6OjOyo4SOtwFFGTxAFH0hnGAOUkXfR6nm2QppgUnmMMGri6lOGSXsOWdhle2N79YKOoEEv+6mUYInF/WtJbrSiRjsHhrtjV/PpQsTy/pdzO3OBqmB7U2P/wXTXpbHfWYRbi/8O/nws4YM/0E+/Nyi8JB847oWwnOkyK7V26h3gt62QwsE05n1JKudxzo0jS1EK3jxGWi5U5uo4d0U9sASklyEnKEY+oyuV/FvA74Nw8lt8bmCRS694MptqTFgpJo38JG6jVx4Unf9j+xtVpDzivSQ5DDn7WSl48DfMijZ28kYrYXfqckQ/00kLVpbpr81iOu5pjtADA7odLAF+plOpQ7mQtckv1+wfDU8b18LwgbRZl4rfJdp/wMYUplgSeipqHfkn3I8qTFAGiSYF9I0pdAmaWKkyfFsOE0sx7z9LdkfNaOFLCG2d5aezRIOrhxxknCgzRvTdRXIpaxmdWhzXVewx47h2r65zm6uM2g14dq6X5Vloqj/QNB9MwA33nFyDdv0ZTqW4ul8I+3m8vlj+fl3I4wDZ7UIXcFDz2IuHUVQK8RYupz7nMlqGbgY0vm1CnwpeNquVeFLxbNvrQZfGt5k1OrwpeO9Qq0BXwZSt2P0Gsb4Xe7ZrJoEK6op8o9Vwsq/3KpWAxV1S0exBhXDz+N3vZTL2KWbJk6aPOWw+jH84kL4TWtumT5j5tSGVKPwwzqOS46fMDou3PyOrKa2blj18BEjR7ll5RWVVaFwJBpzDNOyA0F+vhginZ5PV3ALDAW3wFVwC6wFt4ffe+frGF3Mx+u9aXWOLrxp3SLftDAU/ZZC2Dl8LHwEY/9aDdetn+CrluEormoT5NRxdKPf2LRFz+HMNR1rITWsJ20amWjjTYZc9ek46iplXFe5qzUTp8KXhuaqnLFGf8Hl0iN5byeHizQZgtZBvyjNCTwN4Vw1vV2n2VfsTLj9ta5aRnqXnWYvSPTGr9N+DCsuyuaYfHX+SGnAE45cb2t8YPL1R+f8aVeNFjZmdhA70BJUYQdNwpwGyojrZXSUtFJJmoMmOagqbEALDuIM/baq0B2aYi3UTK7jhuvTx5ehVxwls3kb+7YWoN31F6h1mq3SNtT2mP5phcCiqWxAByzrA2SHplrf1lXUtK9fduJRuqmJeRVRQmovv6MMauO0OiLtldDHaQcp8Bm+OrpgO5dBrR4lWfoK7Yl/RY2SVfFtzLMNh2Pgbd8YuF2OgSB/11TJhxCGd0nd0eOozV9ZV+EvBdqTHVAoc9TMdy9m3cuOoYfXoWTUnXR9ANehkOb5Tyj4a93R+yiXhar/lTZWjWmFWIfXDh2rQ4FYauY7EldtUMNYmQBatLkP+g7oBIg1RoEc1QMqYwc0ReAbE9QzV1zMMPaGAKzVENsgQRNjL9RiBrYNypXgWRA5ZCfxX4Ovj/iqq9Jzqug5E+k5s+k5S0mB5jo2XkxzXcwKMkdZCMNzZrMeh7ZMrElHR5AOqpNmWk482/EwXpW+zXva0I44fKt9X9uTEfbjF3uaUJ/3yxZ9Le7Z5IC6RPFGLsznJ47Rb8SFrhOsG0rm4b4fCyRobex9KiyrjOA8vM0K5K+K/BXYHfv27FkvLZrrff/YswXzz+jIW895bJ+vsfGd+i+IE6iXP+MvtPafKFqP7Y7ei25oz/vhN2Aa1xoVW8zfw1LTHd0jUsT/SvnMyo+v++OF8fXrPN+xwvedv0GYuA/I6/bSHN0xUC7I+ImhbjF+A3N8U/Rxrn2qBXLI0kvYpvg+5NSho+m7sL8M9ba8Zl/hbflduhHOcOF8H75S0oeXQtgoLolKyTsQhvf3Jq0izBpOmD2CsMBI4rROA7I9TMxgJcnccykzQ8MIjq1oiEt4s7PoE3Y1yohF70cpO7VZrYZS/5XbBRmtivZUuZQO3igGYaeczSkVlHlxHDolqSSfo1NawmhN/rfaDjvIzAjql3zIPgzOAPiNvQwpzWbzWZLoQ7l9bu2hzCTMCQOVfpBspseh9XVjM12Fv3rfpr61jupoGC+x1Qmyco3QMYyVE1YBhEIj8qSngxNIR8wMtsBhJJlAK+Qxabcdft0pZY42owxWSM0hU8pclX+rLplc5iiz8Ftx4Ntl/Ju5ZCAItP4/yslf5k0OamRWcAzZdhz0+vJjKL0nGBwgAUonm7DXYonpbONeeoSpDiPMRfmDakJPY/pwQs9hxgheL2pi7zOSDNLJ9AiMRU+j53g1prN5PjCaZpFKsu0eh3UvOYYmrg0qA2aAYi6IG/EiVsQpsA0Y9g/7eqZAX84ACnvbM9v+udOwGaT+EpRyU1DZ9swO3SKfwVFIr0d+2Ld6CqyuPP3D2x7ZqUcwPdQycQ2kf3gHxB2qDCJ9uKjf0IIrzvdwfh0/H68J+O6DvxfWCL4ynF0ql0m5CUbFU5JPTchnCu6XPbhm0iwT4Qk+O0S40C02Au1MsQgr8JV9r0bwvo2mF5DRyJtS/0ctymDzpgW6QXtIK9EBLubQj2o8euIezU9P/LSmMNfvk3M9wvcSSm6sETpvCnO9BuXqoytpiOtn3Avxu+MPaM9C2ZHeTNeeTjpUCmvQX7h93O4oUVWcO/Xvm+vD6KbCHX1LQXnf+JlnUtSH67lHG2eivS9rA6kxBOeNxrVmvo2/VhbOBj3H3kO3beyOvspDmk2DZK1rOY/NFSZy3mC8Zgt8bcF5c73VHf0AfFFD7wjwvQmwvovuANIVsPoFeKxAltu1e2eIEJzR+MaUZCGN0wTb5drGZfCy7DIWAxrlfs47hC5c6eJcahVWOkakJgw+TvCZjISl3qvhtTrnGfC3rfjC1fMJG1sY1yZG0P7hCL42ARWsjFYu4GNH4bxIOHYOonV5WL90vvpMJUlV6h18FktKpbaUWKiGDRJH6Yn/QWsgvfFfw4grnLhrlO/B1+sWyoWLL5WXgqLeQSgFahpt1mfxUmhc859YIXUiTlWbCO476Eqc5Vjdre9ap18i5gD4mVn7Wj7Gb+AyyjmK8iebouOQrrMRO9AngeZAiGO3oeVHB16mid8gltvuT76VvKdGu4DIMz6OHShl0Mia21nWghGx8h66flt39E0oMcpTR0hWvxZHFLiDRm/0bi6pjH253hAaFGPyZE7Irlqhdwr2HNiXNtLLmOBr2i75UPm8qfXmzV0m9l6AzxtKflzr7eUPokU8wuVcaNLK0rW8rtV8PvdhDzOV9tQ/pqF2u39o10IfJhqb1Yk+CfxE2tHTy6Okw1Bgn3lIOxsl2aGsF+GoEzLcb2NfqnL/yWrfYjEN/+Joy3AtjZ/QmCb3VXWcKt5wDTHu6r09drKPf+sTqOe35B6L7fGyV8942hK2c4Vkylu1nn32hZbB162FFvLq3Re9hOIdWD2lygyUU347aV1CDwPXLCqpbr4ueWvXp7Xe2nU+Hc3OB3r6759ZuxY9PfTapdZ5ffA3jUgbZ+i26/K2VGPNIZx/J/H5MJmPea4jgVHWHd2Hq5GCHGVCXuk+/NX266ry6IkXUWda4xaV4BxxmpwVtWe+RgdMfTC9cBnpjT6uGcSxHDt97FyC3GU/MXGkhsmTAYumhqsEueXaA4aVG94Jf5MT0b8lUEucztRdVZB+ALku+djubj2gnXcDfiNGgRl1BTyBObQkwyWY9ML3gG3T5D0SF6xjmsB1TO6k5M090YNYN1pjirFkksSw9A6HdMDMhRRA+dcE+uAUcaL1c7463Cko1jdxNJlc9g2l077DYvwvjiaT71NVnFd6hOTP+y60M77dFtaqzXS/Nhx1jYo1guIsFiuNy2cx5Ssg9HJ0gYUrmFPX2KbxEsRJ8hVPN6nT0Jjop6kEzFn2bd/KWcnqouOZ0F1cwxSKq9bDctWKk4I2C0cZUOmn6bYzaUGT6fm0RTX5js1iFKisNRS1meINTnr9Ck+rKaxfEE/3x5uLunRwDTHkCDfv2yZ9TOlj9can2rvAff9nQu7b1RudyPUulFtkzmTbtMoCDz5wxKxZdpBMto3AdNufVyUdsDWarv4P13FwDQkGRwehPMFwPo7p6ISVG0D3mRD/CW/WhfA3SOzwfa9Ln7D0iWDZPgX3/Z8Jue9TLFsYfCZHwtasCJQoEgpMj/hL9EdSV1/J1gWDERw1EVJjiVHzMeR8kgXrWwDjdkc34Df0w6NU2LzbyMMQhwyjGDacy0fLdFATGU/HMNQ/cV2A6LIF3fIy0nqD65btDgTccrexbbIbcGe6S0m5G507Bb5nuEa+JZJLr3eJjjVdTeyy3ZDqTDoR7V64ZWUPPvDArMnlbtn0cl/8Fu/rEoNVBYhZGSSXBB6845JT2LAQYdVhcsmpDx7Ye0dvvNHeRgLGpWdeb1ID8ffCrL3/Tq9PJwfMsukB1JuEI/gdkgx5eD2sHj6cqyaJEgbUuKk7QIUC7W5WEBwVYkSMJ9rgUL2M/KheyvFk96deHKQ5Cv6X5P1xBjOu3QhOWORyPnsYn7tog1TuBGQc7+OCi+T3vuxYXdp+q6VVbCP9DqullfD7bdgDx7ONgDGcX7tPGuvJMyy1UJ5Bl1h6xwodNQ5pViMkMZeytBMgixSVpZapXO6Pn08/wPvhMimn/3VIg3xw+VaCFSOjXM0cFW0dtBETTig98ee0erKF/hO112p0eca4httAXAAhz2vQ94bzUcO2T0jGuoZtPwfvMHcDla+b6MbbVtQx4lRP2w3rivUjlg1cwRYFAtCvT2t3cZ3/qOG/y7iKNW55hGSMq9mApQ+iTUlY6b+Z/maQZIJXsx0hPdAeDIZy93O+6Pe7zKtY+utBcsC0WOM2lHQt7LY98X9pS4hjZgIif5gbgfSdDkF3NngFwzvhb8LsXQT40EriN4Nch+3LGfMaHrYQxlg28COGJYR4webghVAGgQtmcKj/FxgL+bYxxl6+o5xC/Lk5s6YdOB72MJtkAxv4HngL3n8FYv5YHM9J9gGSsTHfk+zDCZw2YW+zIdbVrD0QsHO38d3mw77D6aqBEOyCByAsBGGhUCD3mGiJvs6a0AUkE76Gv7uESTBcE7mQ9EXxVuKXsEfAt4PfOVYXfx/WEtyXO4gT6em6h74eMR7OsptJdajTQposHvKP1aG+cJzgGBlPlEH/ONblvdm8cTq/H3eiXUuhh6KNfIygXIHzTkNiAuQNI0CBEQDzCFuvge9So4jDKOwexEi3QQ0zUEPULDuPU/jvO25DPYyCZTAyVDKI+tTwpqqxDSU4uLaMvYWSROVcOAPKsZogH2rE6Hr2Kua80xiF+CzzLIxtRWggoe+ntRBaNdXSHUBdrZvWBH9RhwlLvrdDU5UD8OXoZQbGHTAjNG1CbIua6bMh3hXTNsLf78HIwdimoR+AL9fainKeAee89N5y8mQwQPHOkx4HdM+lzwJFsSMUCbSHaGjagwr51fd5/73qBLLBK1niQexbGOGB1E1onYOHvRdB9ltOc4WSQp9iNcEz01Jb6MK6gnE7mVyDX5ifbK5kTqvQZdHA3T+S/Nb86puIdwSk+1YToVdvHhF89ngPinxfyO+CNzJ4TkK+Ery7w5vociJ0UiMvYECet5HBBtehuYCljbTn707LoawVnD48WWfyBbVMvqCuil8DZV7Cy7wqDn1BVsavYgX7vCOTnn3eq1nX3KtYJxx8udY3+E6wxkSQ7AcaUtwd9y49za5vWDXvaibkbjDvhqTQtwh4V18Fs2q3YvDd70b8ZelEnDiuo6YTqIPkOqUSrZCnNfHiEuiJP6PBzChrQbuS5dBnGhUa8V4WIWFSPM6w7mshvz/y/OpaX+O3aPKXZP4pZjoTWkkG6bswu8c01U2FE9GVLPOiWGsWoH0hXTecDdONUeRJ06BPWjq9ZWVuF460zCuw8gUUo922A7ndneDTbhETadNO+H0WTiIDhjGYfI6/Z3INLsm/Oe21Ha/S2vZXqWOkV8yAdbDTVI0B02CA0ei7st0mRt+N9+8esMHHpnbfjQMB+AqQQN+v7797z260L3Q/5KWaPI2pQnqdpx+wOA6r78q/QKx75uyROIiN+Dot3eRapPZATY2mcS0ka0I9Xxb1PBtW+nbTtJyN062x5Enbok8GTHrLqtzdmVehjkHFgvUu2Peb9pBqT4F1eTpQX+jS7cngmhk0yLOwRkPNB5PPyF7QUCaC1xtz/UvB1nLleJ3ztaJOmBDqTk44zHHT0eG+V9D19CcsLyMOJ+aHi2TG+ctbaDzZyu3xTubaKWx5T8Rx0v6pGDKSv+Pb/IYoq/6U7xgq13D7tFYGZ5us/mPuh5aG8LcCqK1q81mlWRtBuDaIo2rYTbT4bfyr8g38Ud/bN+pgQPvrzQak0yFd6n+XrkV9nbTor5IaU6QwyXpL1H8X3uhAqgH+K92QGs4dIVxbnJissdrfmJ6bIbLWam/UsoXtrvl5P1ebTBoys3zuOsK1DKWy6rVM+vK2yRS0INnJscV1qVaXc46CNl4fgQlLhm5XHUe879I6Ai6Lz9YbCn2Ui9bSBMM7XOmnp9dv4OU7nmuds7mthGbN8vrV6J+WOsMhk3Tk5U6GXH0uSdquPo8kDZSdTqqujq/AjuGYWesKlrgyvStK8GuRZZmp7+H915Ws3bDMpMppijecKjyvOuem7x5JjjQptwO9L2DrVwaMwO0zmgMmSbVwPUwo5/V6iwm7xQxYeSbSO3Hnd6zkc7Jkgf4Z6dthD2ACB5eX+l6M/u/GAeHyjhPk2n6kXNvFW454x+Z6T+X5P3K7JnkLOmD835XXg6BImjUwQcjswY5DYceh+Ba0kf6U1TJwMdwtNrIfM7EbDee70bWw3i8C3F8mP5E6lvz7h+fOQMkmYAmlG/UsTSRT8vcS1zzg3Uts1nEnqpW0rAPl2cH5e+LEpAmgU2rgTOqUNTOgebQ1nA7r4nc20MrzoZXTjn4mfQNvWQ0n2W4ZZo39EHUDuFf9xL6bXPZD1FwH5/kgnjP+SibiQ5X/TTa4FsdFcB2OiyByrTohB6gv6A3Y635PjH+3RwylPWqoztra1GvUhQ3XdaF8ZRZxYUN1KyhxK+EXNjwGBwM2DE4oaiVhrIq0hChjlWHihNkwF841Fumtf02batoWqw6Ry36EJQvBHMWS7Sdu6GTSsE/lGBv2wemlvJxe7pZbO8rKXPqtxCw2HDGln7JI+wglvMM0RwyEwzT50UQLefeqw4usiUHk5DNHKbDD30hlHUPjQm6olaT3jSCpeRYZCFnx7U/i/DtAkha6Hn5yK/F8HIapWaiasPBwwPJN6oZWQ9pqL+09+bQGuFoPle40WqgNgTZfly/XZuKM5HF5vF7i0dEtIZ04FRiCmmqFH7ocNzUL/o5t1lZ4cZUWReez5FWSPMJVRvLVZAZJdmB81JDWzCzUw8G88iRnNXu+qs+3wXHy35MwrausI3Rm3q9G+K31+1XxMo0qxExGuE9HPoZR3BKvEIEFWrFFtqICPZCSZbbQ9XAKekD6FMo3njwA6aAVW7xWRB7/8WQttKAIz/paBKidiqTluZ2RqUdFqx0xVKvN9bXaDFdZ76/htCFbcNKQLZjwteDwkpZysZU8zMmgr4Vgvue/j/XaPd0SIahXJb3PgN96IsYVanD5AUm2FY8mlEXKY2gRrZFMF0ZSUVuECiMoPlRblPvaIoIrQB5zEFeFvEvzvpphRmPNUjM14o6AdUNhI6DHlRFYV9cizKqCE/co6B/6KR8LMO9xvu9UzAjSshfCyRRv+25UEkBP7QyZETfKyIFQiOUuQ1nifXjSDnW3/kK5cB+erK8FjMPI5cPKrZ1lZcMOhso2pH707fy8aQ5dTGbBLt9cESMuXUtSI2DloKFPu+s32MPhwAHfg+LbibVTg7pRQmA1i+6gNNoXK4+S1t3wxWKM9L0Dmyzpa9ytqtE98/A+EYhClcGJq7btZYprHBumEaZVkvR8oYP0WBKsHF35Y7qZMhuo8MqjKhWhJfItfF1glSqnwvDl3BxukBrjQsKgdH0mnmQrzRoT3CMp6aPoTlI82W7D1ztjAelZcQ+d7xpLs+rNxKf90VhoYa+dwbU/nlCk8RFPvnM1/zu45A/hX4W3cWTA3SDPPngGQh4Czy/oA/RD3iqUSdub9wvwMxfyyCM/FXJcoawEcnA1SpyKDwxfGtxZULYBZXuWyPiT5J7tT8M1W1ODy06gLM4Umbc/jsnPf+Ie6buTBa9ab/1b2teNcrJ1NvIGZpVfsERjel4Z6VAUVqamUqk5vfVvatNUW50CO+cM3D1baYLfJb0ynaLtVtlKbByLyve0hwE3yvTiySuCNDjtjt+gjOZS48662vbXKB3j6IkFNJk2T+JnsW/xW6KGjSacseHsjycQJbkCzhyDqW93knILSvdvN7gBZvhG0nSwgmRDv2AdoVCwLOyV8LGwHZoSDlkzwlDCfXQvf01/2Zk0PVBBYK5otz64M6SFeuP19t/x7hZmydPlOAsMUlf/Gv1aAHnt4PxB28OqnXs99/hASBnsPf40+09lA0FlsJOqQQBF8I4mFbyb6LRVpQXpcUar6XWc4ruyMGKQhkRZLpTTvwoO3c5qT4Idubw9CXbkdPYk2JHL2pNgRw5vT4IduZw9CXbksPYk2JG725NgRw5nT4IdJT09CXaUOvMk2FH6xZNgR2kAT4J9tVKQYD9Z8Uuwn4683l/2S7Cfo/gl2L/qubgE+6Wei0uwf9dzcQn2qzwXl2C/3nNxCfac5+IS7Hd5Li7B/kfPxSXY93ouLsH+mOfiEuxPei4uwf6C5+IS7G96Li7B/pHn4hLs1JO05xLstudKoMv1XDXoGuG5atE1xnPVoWuK5xqDrmmeayy6Wj3XOHQt8lxJdHV5rvHoWuW5JqBrneeaiK5TPdckdG3xXJPRdYHnmoKuiz3XYeja6bnquby+55qKrp94rgZ03eS5UkX6CBrR9TvPlUbXfZ6rCV0Pe65p6NrnuZrR9U/P1YKuVz3XdHS957lmoOs/nmsmunRPj8EsdEU812x0VXmuOehKeK5WdE3wXHPRlfJc89A103O1oWu+52pH15Geaz66VniujiJ9CwvQtdFzLUTXJs+1CF3neq7D0XWR5+pE12We6wh0fc9zLUbX1Z7rSHTd4LmOQle/51qCrrs911J03eu5utD1gOdahq7HPVcGXU95rqPR9aLnWo6utzzXCnR97LmOQRfzNEGsLNIncSy6yjzXKnSN9FzHoWus5zoeXYd5rhPQ1ey5voSuuZ5rNboO91xr0LXMc2XRdZznWouu9Z5rHbq6Pdd6dJ3puU5E11bPtQFdl3iuk9B1uefaiK4f6FJ/xckoY/1TcDk93H0Kum/SkbPty2TMKZ4+i1/I+1WdiLccKn/94A9nQ8QbKtwfzwunQ6RVDhGuDIHf8y8tY2l6VoJnqHA/nlL8pXUsrV9pOYcKHwp/ab5D5V9axkPVj35BuD+vUvwK+fz2K23jocKH6t/SctNDhJeW41DtW1r+0nofqn8UUtyWXnhp25fiL01XWv/Sen1e+FDtU9quQ5WvtI0OFX6o9i0dW6Xjs7QPS9OX1mGo8ePvg9L5VdqGhwofKv/SdEPN39I+OFS4vxyl9S8tx1Dzcyj8peUqxe8vvxentHz++g01P5WS9Ieav4dqX3++Q7WvUpJ+qPF5qPDS9htqfirks+Ucav4eqn1LcX9e+s+bv0O1T2m+Q9W/dPweav4OVf7Sfiktf2m/DBWObvUQ4f55rw4Rrg7RBoeavx4u9RDhqi/OUPszPUR6VpK+NH+VfLYMQ4UPtX6WpqND5O8vV+n6WZp2qPSsJP1Q5T/U+lzabkP1n79cn9e/Q5XPS1vax0PhP1T5lCHiHGp8qEOkL227Q4X7y1KKXy2JV5q+dIwMFT5U+5WmK01fmu7zwv+b/bW0fqX+peO31P/z9lcPz1Dre2k/Hmr//bz2H2r9Ks3389p3qPSleA81vkrXuUOV74vW99L0peU71P5T2kdDhQ+1vpSG++lXw+c31D7kvf3hm6R4+ztZF7pkMcwgnVN0fg/bS/7Nef8T/BS3kdzOnFiW/ZZ1Rz/iFlDgIM6SLESceJbdzrLK73gI2k7tJEyBEOY0ZBUIUX/PQ/CNu5MpKoQovZx9JqgkUviat1H5FcT6I8T6VMSiPBbNUvBX7uX+Ai9FvCRLwJ/+ifsjv0AnI7Tgvyfv78zzQvBOGO94Ua6lnH9rXL7SJhaXPTZJiOvIsUmM62qxIRbqgAqQYcSgtyouQBxgMkArwBEAxwCs520q9TdP8fQ3W7Sgv9mifv3N6+/09DffAaWkUn+zynmSvXFzHOBBPWA1kLaauibqb36X62/+Nauh4MccA/U3v8v1N9/Fahj4Kf/h9gHf5fqb72Y1CvipUxW0D/gutw94J6trVVm0AU/adxTpdF435bN2/7A+J+frY/vqYxfVp1fGyZLfQH2YrI9WVJ/efH1sqM853N7hh7w+v4X6gB+7l2J9PuT1+R3UB/wUi2F9PuT1+T3UB/zU93Ssz4e8PvdAfTRZn98U1WfLIerzlXx9Ar76BIrqc1G+Pn+A+iiyPjqvD84rTcZp4fUJ5OvzH16fP0J9Avn6/IfX516oTyBfn//w+vwJ6gN+6vUG1uc/vD57WI0KfhrUsQP90H7jn1ldRpd1/ENRHS8pqWNQ2tfaMUXIyG6Kq/ZdMIqz9HY+92yYr+2UMpe9R1zlXeKq7xBXe5s4ulM5kSKnWkRvWIJ6ogN0U1RDPlOWTpST3qilE65pOSLCAO8wzqlj6ZT74419ktEtmD5KGlrDBDkMG+I2qaZo6aadc/Tg28bQcWo+EwfffLAvUF9dHSnwUeC/26cIOx7Cpq8pbfoWbMl5dt9+M0XaBY2bekLyWoSI4Iv7M4ShrkrkBgnie8pctNtGOTfnXSrabRPcxnVsVW4v82J5cUZQHD1noRwAxBkHcR5gWXIPc2hPq6HvjRYkCeqiPAVzXPxSuOQqx6VldYhvpFfcSjJ3PsD7BzntO0wTwchav+IrmElsu92y7IkWaiRNTnGtLOldoek75iWTWf33rMXQiGttJEnFtdZ6IcOz+u9kyEk8ZJ0XEs7qv5UhG3jIehkCo936PUt9bwzn5jkPSuLab5PUbmhd60Qv9bHIsYY6Vc6zglZvNM45kb30EEbTKxcRzj0238MyEcpL8jgHLOuZZDxr/RZy0iHHPSy1C8an9TtwW9KNZVuPvEJQ6qTtWquRJ8RagzwhUBIopw2pr4PUNsS+AVLbkPo6W7p1MsPiciurRbly08aTowYdxZg22oC+vHUvwy/osVsfgLnAoBddPcq1QuDkF9ZJcbxVyr2C77fgjzpaxxKhKyxOPDvHKg9ff5iwa0xI5p69vCfDMJI7IF07TKlZBPlqyyhyvWbZn9mAEuGzC3nAnPLGNm7ZkTlKVv0tw36ri2tsHYwTmJXjmpYvJB2mqve06vrBj2yz2ZxFnKqs9WfWYat6w81hgm9k+N0d/Rjmd9DujQ7ir9UCyxb6DwQifEwevNu2czekqyC3C43LnaoBW6e3ndNhqHbqfJdjyRp7WItiQdvJFFfZVm6XTLGJS2ndiSOOl+UDlJebRJyKrPlnhiOn4Sq0xqXTrPknhuvDf/IjiL/mnbHDiGiy1lb6igDJGr9nO6yIxnO6wjZyW9IoA7zG6CvTsKUallaSzJ/zral3aJreSbVI5s8PFPktZlokQmu0m2iNLt6mdVJtvMp1BW3hNk95WQx8o97C5eu6uWVU5OBaT8ZpYkUh5L3DhD2GESREPX3eVPoPJbP1cd6f6Z4dZE571etchj9LfsFgBKib4jlbQQkCwyTtVOcWlzvht51qpB2S3jIvl4B6Eb/+g+r6gsxqRK5cns75OIShPsXeeFBfjxJO+ghY30/jvFgVfC0uk+6n0Loo7Y5O4xJMvVFii7Xak15rpiFSw4Jc+kjRUfpI1VELUVLrjUd1jUsnESkPSMgcyPc6ItZLtHVZkOZEXlDkCExrZxLng9TJBumtD+krVVuHfr8u1bGYz/6V0AcTDdSBMlFFvXoDhkYbjGn4y1eUlQZKM8ZttMDK+RbGusZ6ktoMqwH8Jke7BqwGI1wDVoNhrgGrQYVrnEiSrocbVp1nZhhBXH1WJ02/L+GyJ8lhNcZNtNp8ndvf2kbGGS1qmEzUke5zDVg/TdeAFVFzjZNwvG6g67Im9CCsxNiDF5LLTUPJ9SGnG+eh/wauG9AzekwvrA/j5NqRkOsHKmxE3oEGGea5LUkXIY81jqHXoW1RN+xBw9gw3VjkjR2es85dLj0ZNQJS4eOQTdHbcBQfQi7tNZqoddR0I4w4jam5JZyP+ePkK5x3k8m0Ps0AEZ9mgNeoU97bGtATGVvLdSXfiFG0bFZNZ5oFu2WG3F9nThX2D3BeazAmGmHUZOmvWYxTCDA6qctgBUigHPGdMJq4DZDEaKA9Wsi0qbAuDBtQddqoYvhdEI4uTDkfUjYmTBFHzQIlG2MiRpYBdmbJ/E+A/FH403mr2VwNOW/ms6CKj/JjpPspcBdmQXe0jbfXRIa6rpOjqxna/5ttJ3gbfjzo1CQrkHIr+L056DjJYDU7x+f3r0EHqB3nnYkMtWGXctvONQvctlIzVwnXqEs4nyPhfI6cGwVnFfLVo527q/l8GYeaw9QLyEQFNZI3tZ3LNWpO5LrRx5MeoNu+RKYt+zKZ1gZtdFKNelORZdaXaMEy6wl2usgaa7mdIeNUV40TlPhIHl6a9uUvTqtBPy4rhzJAPy5ToQwRTks2tAXg912CljNc9T34BfzVpfhf+UL8yAkznpw3WJry1S9MGSFIN+IZDmUewvn9m98K8LPeaL7GF+asXgIer1EbEXqpNSL4e3C8/RnG2yV87Y3pW7jug7tgTK/nPHOpKKzLSZSIiSg4B1LROJ8XKEucrhzGafEtOCOw3edGIS622Wr4tuH3bfgVbdY0V+BIJQ3AfyfgQTfnJqtCzqBU8ww+m1JxcCkDzGBYmrGcbv01a4hP5HMJQ5NjRDygEZihFGLdLdJSnlqV/qrRmtUgJKOhTBtLvp9VAUsr5oExBSYTMdGhMAnaHPfFk572eJwXFPE4e/tpuMHbNwWvsWcLzwH/ON/zsvRplnDS8SjskZSkplpwPriZzwncvyKUS/i+4ZLvkJQCuwOZANRVQY6kQvIuJwHfp3yNdQijLjFZGckoz+Tl8DLas1zmbj70ZjXsfkE4A7WbuoFcVX3ENpEnsAyp2/oRep/SGx2pw1ppT7cfgVoN11GiH/kUbyf00sQsemT6KVhrI0o49xHnA/7Yw+LaE0jq59dxDkHU0tB/Dub5M+LYRak+Eal2hsxg/y8adgXJ/nCINd5cLIV3dPg51hxu8nCF+893IshBiBZTq42bSfp5l2TYs1w6ZB633NeOqwjLHYbrP9bfqUy+hqH/Qns4amQitukC2AFS85AD81Twx/w4px4bx2Q+sN7NJUezf8Iv7OzRKk4ZJL2Zx5yydlVXHaPd0I3c5r72coO03r+576G+X95/wZ5PUc9FQXruKC49Z8KI7nPR/YySl6BTFqIE3bJ76LiI0ZNVboYaLeASdPVGsbQnzMSYQegCpsZ432K9Cj7jyXifFF1AnhcjKZ3r001c49AyhtRl4ie4PwZhf7TV9BiNTCuH02YX3yffpwm01I1af9K6S9oNW59WCXSFSQb7T3KG7TIt81dfQxogt5nTxG84Tc6HqbUVBOM7ZJYC49aENFUW52vbb5mscRHMEoPHfjOiNa39/WDECMtz6PlQtrVE8PUF83x9IzhfH61ztMQTdFzaWMI5+s5DjWbDGo6BUWOGlNyuTvibnIPS/KmvpgiO0RAfc98hzsTUDRVkp2mot96501RN5NFDXlfk0bu0zOaaRfAsu5mffAAbbbdDVu6G3EUDpjLYe8xp9m9H4lcnDZkAio9DzwopLRqn6YfR7/KzXr+fp9OW8/l+qNdBSRsIelFw8SO9mGa/5uvheL7HTYR9AvWq1cFvFH7HwG8Qfg8jKdw/uA6/qdCzPyIDKuP0wSI8OWmufhRQbscS15xLJilX8H3xItJ4kUWa1hlwFlGf2b5+PDkXaEgddqrpEHqGJ2ugj9N5vM08XhzjbSgKgzXZnE+aLsIzjbp/+/rkCtfsIML/cM//ffDvdM1O8DchT+4XBb+5rr6ENK6zueU/6T8R/NOufjRJrQP6W0se5urL4VtDa3skmXT1FdIF9G3C1Y8hDevCkH4l/NpQA7ESeOVztQtIMsxz3cyx3wPYfeHYYihniPuo+DueLBiU9meRqmcqp1Nxf0M7C3gvd46kUYfJPc87F01UdE6zuhBTyEXiLrmRPC35dDA98s+i7Y018LuaCn3zSJf1yDzQJgWne6nUAU6lzmsqeHC5HQgqdGPj3ox2UnD/RRsVaIcAbYh0EXH3hvZDcC6jPCTahfgD/N5DpW0bKuyCcLs3VNhqQXs21xJh/wbldLx7wOZGcTeE0tgVgNR//ppVCKuvBCo/zNtE0ADtEFZJPFnM42qfY8fV/ZOVymQ+CzSeJWUyn+F3dhFJ6y+F9FdLig+141bTbxkuW0Ka4luJo1SrsI4r0/huNxu1m8EanoHfGdoEmN+1OkojeymbcI9PcOpTFTSSyvnoy6TNYaR3q9Uk95tbYn/YQfkuPMf8xaVQzthrdD8jIRgpw2prE8zVvgO7Yo1ezm8Ge1tH62t7bRPvrwwStND91Y14m+DYaXsUL+vNfD9st2+D32zwaYZyt4hhBOGxe+1g7i8yHXxxGeznRA4iPKZ8Vu7K9dWjtOziDh/740/QnlGap6BJwQYzrjMv5GnpScoLOIrVaqClJ/LVBmfJXFhTlEFY9+dubxfu8eQvQMOvla02HsZXtZrNu+4m3mp0O/ivyfvfTJCuQ+tsaaCFxfwDzP8qxvwDiIW2UA8DivkbpGHtxeCeDqucCmF98N0CZQtiuochXX0h3QUQNgfCwgXMf4YYHV6MZLerHgvhAQz5vT/P5BpX/VJxyp9BeGc+fKmrngPhuO5OLLTI1UU45uA5pAjH1yB8ST78sFI6/ZtGgU7nrc9XJHRX6yeRfFgJ7Y5x1iD2p/25i9VrhH/1gknMKXVOL6KdFuTLb8W1hwh56jofjJRrhUeffviYR58uHJI+PerWYlk4T8/xqLSnkxhnTDoaQ+sWptRwPLWF34A7NZ2wsgr6VJw9xCo6PS3WDKRtX+S0bVjStkjjP88Wwbeka9/y6wDwdEocCenvIH6dErhqTdDjcKYE+ktTVKQZUBIPqVYH2jtjvMQcEyndbSRjvcwp3UtIb/0kvcvojU7WDU7LfhNaYGKelr2L0OMSX6HbBVVqhHPvF2hZxC1o2VOI1EBh9x+OOhZ2Iy3rTyVp2Yb1SznN0sXlYjq9VCFnSuPrcyDfsbqV9+t/Hcu3D3yT4BsMtauK2m4qZu4ioCdNoCcv4vTkt4CeND9LTwptDM/4tDEsktoYBiLGVq6NwTxCaGMwh9bGIHQwOHiuLtLBYMkx8W5avPU4JHEhntChporJcvVcYuNjhyb6UDfcBNKumgqUWIvO/UumT7s/0xtNcZlep7wxM4w4HdPWwSgpe1JXaAtQakAvdljkGYPSp6hBOXX4UZLdOZevy/uc9yMatx8m6cS5TTq3R4J0YihPJ44EOjFz70uoqRrWS/ziNGOTY6AcyFzeA5cJOZCVKAeiGCgHohjJetQJkrqijuBogJONtTrwAkvdJajCiwRVaCm0PaDYubty30GpEWdi78rT7Ftd/O6kigVgcGl5BanATlsxJF1YTX/GJTfuGYou3An1ePiQdOFtPrpwDWls+xmsS+tg7fkxQU0V6Xm7PocGnKj8gM//C0gpbbellO7z0Ycn+ejD7OfTgF2HoAE7hqABZx6CBqz30YATimjA2iIacATSgI1Qzia8AUV6z/WX7b+h/JKW9FfF2jpVrqVHFq+lVOV02xmS/nMl/ZfnLZimc5t61eSXPj0ZzzN8exP0YJDTgy8ytMPbDgk2kBckbYh6I9AOHtJ7aGcN6Tm0i4b0INpJQ1trSNuhbTq014Q2q3DEoO0utB+GNrPQ3hraPkP7a2hDDe3roW00tJeGttPQvhvaukP7TGgjCu1Noe0ptL+FtsDQXhnaLkP7Z2h7De2xoU0mtCeEtozQjhva8kI7UWgzDu02oc0ktBeHttc8HRzGNKHnfmgdHC+jjnBO7b3ExJ0G0pFhSOPKsQ5zDG0hfYoWv3vrgYZn4BpE2+XCJfRtChpzJKRDeTQn6tABpg9OZxWkWvklnxtjuPR+u90Gc+QWJTcVd41pPQrERZ0YyVflzSvLKs/DGZ8etkhR1FSDwnVteCd7W9K57ZAP2oPsjTbgumt5d/suBXo0eqp314/6QhjCfkotx8klal3UAbBae4H11h+mt2k4E6v1X5I02tuVN+9YRtTAnjVeZO2GofOYhm3AqRlv4192NWiH+FQ44diajKMV4tQYgpowOLVwBdfCOMNeLimJDYV3HMvVIxzPxiHzWm3IMnLXkUxRgdKkQK3kNUNWK9s5tdLA7S2cwO0sePYWkDJJkHHUEFxF5Mpp3j4uaADXTwOs2aFoRLyEO+xIpip8P38twtc+fgtJ7pDpE1sdSp00i/F9ZEA1aLOnIaX8SE03cJ7SBcm38AwRIYX79v2QvkaOC+wbTWpCmc61xf+St71/fFyuKiQ3l4+Q1fkR8spBRg+LMI9+Vpt1ft7y089wFmA4shN8TX4nT0Pj62C1qtge1fssp6ddbQ2s0D6qdy5aAihQrw9BrNGwDmbzsdZ4sf5ViPVrTkE3tN0mbwJy8ibgJk6ZChr5Ok4/N7XF4HdtgVpFTE8XMH1PUtJGnla/TNLZWPpv5UvfJ6lqX5k6ANOfC5h6IUYrpDMhnSrTJU8UtLYusSdP8FPYHEsnYPlZnjo+Em95BQ7Nw9EuqO4I390K9ejP5FOl/DQ3x4qvOF/Lh9d+Hs29it+NfxGt7e0H0aL9gPnoYEEnLxqSTk7/qZhO9ngzPnpQ47MlSzp5fO+N/BgYZ2gLIXPPG8yhndweNPKOObXwV3FS+FfSNkq7GmZc6/aG9JYkSTeOJVnjVdbbOk0PbbaNg6ZhA31Rv/1irMW3SMKkw9KXAHVjEyv3U67342PXtEnjNoPsM3Vtl8nwxg7pq4HeeIv+JZLVXwds0/XF2aDeznRYy9KbR5J0w3CSNV8T+fTZ5oAFeVyJeVxNEhatTn8f8ggQO3cLP79+zG8Ln0f9xd5dycY7BT8Ztyfhuyt5Re6HtoyHss545xGW+y3eheC9R7k8q1T7zit/bxa8SD3RK3WKmkFwl4m+wcSdhFjH/9EsdJjiumTzdSlLX2H8hFHGd5367TGHdddvtGtpWJxPXvPTuSF+N8HIG4DnT6TAEzORW78tXS8v/cL1sjf6Az3o8QWNx/TVbH0+NMR1rFQrj+bfw3qj1/P4pMRGzh9lHk4hjyDuVrMhNtK/M2y8J0U7QL1x00bNZ1n1FdR0xvB1rPZo2KVgT6hWnKre1ln6+m3IZeBUOhubrhid50jBlC3wu8829Ctt1b79G6lvcP4RO2uXKx02xMC01badu47fdj6bNYYp3K/SprkKp9c1gqSpV+x8I7heItOeBr9Zq0LpsCyDx73EtnLfE7qvslB37ndhTBNt0ROvELcalHFqqlGOhzi/N6L8jRVnEaObD6Obb6fe2Jicn6OdQ87RyN+8OXpj0Rx96U5vjh7B40fkHP1qi87tHWZy73zuHA3yORrCOdqRXg8zpxFmjv4WzJw2PbjO1gcMvX77mThzzicJg1alz8KzBzHhHIHngo85BfBcVnsbUszXj+gKau1Mw1m4Ts5CQ+LaZKOeLDnTtxfP9GvFTPdmodcmb7YMNV/eYYL3U4zz9yHOzaTAyzCR3xCWjvPL/qtxbv0vx7k1xDi//LPj3MJxvghiu7SN1Mbw3T6rwEgu621dqCfabCXX4ChO2oXTu2M0LROjr4VrgzK5Hv+sDqNP1zUef4ut57L8XPliVsHRC36ncxxtzhlDpjYgNVJkGHMBzJtNwl4IlkGUIEY/O3aNLxy7Vw8xdo/4r8auR7P2TNe5Hdee6JG6SZx6WAfql9jDUGtrNM41imX63meoMYMJ3QhqunYMyXwN/OKP8n1xtPYabdc1mgaaKKYmMk5lajNQ7OuSMKY1o6k1QDIXvsdjT+U6ru+AszCv/YGYWliXfzndOw+koUML/H6rou8zv+s9fh4QdP3tkAbX/kwUS4O6gjPR95jQZi7unymP+XuI93cV7WZm4lgXro+dtACeUYANV3mXn9ORd7Wa1ps99Yt1fOMcBSHjfCFT8iEzIeSbQ6aZBOeYc2khZIbihZxH8caXcN/HqOd7gc+33/B8L/T5npLH8FWf7548hh2Q452+HPuYF/JHCNnrC3kxj+kBCHncF3JRPud/+PL4d953v893Xx7/AZ/vMtXzPejzvSlfyid9vkfl4z7l852Rb8Onfb6j8nGf8cfNl+xZn++z+dz+6fON5fE+7/P9me75/svn+/08hhd8vkfm2+1Fn+87ed+Xfb4n5X1fgTZ+d8jWfw9C/uMLWZgPMVkBUybvG/X5snx7xHy+R+T7xPX53pWvY6XP9/6873Cf7zn53EYwl45hhdI9lG+Tel/8xfkeaPH5Xp/HMh2wtPmwXJ4v4ZG++LPzWLp8vmfnfVf4fE/N4z4GcK/04d6b7+FVvvhd+firfb6P52uzxuf713ybrPW3Sd53vc/3ynxNTvL5vprP7WSfbzwf9xSf7wf5+p3q8/173rfb57s/j6HHPzbyo6DX5/tCvgybfL7X5X1P9/m+nffd7PO9Kl+GM3y+F+bbbCu0/CW+lh+ex3ILhNzhC6nJl/s3EPJnX8i7+Vbd58vj4jym/RD/OV/8H+fL9Lwv/jH5+P/y+T6cj/uCz3djYf76fN/Kl+Ml/4jMl/tln28ij/cVn+9383Hf8PnuzeN9B2ryrq8mbj7+h774S/Oj9yOIT5VC/GH5+EwpxK/N+2o+3+l5LIbfN19uy+f7VL4/Az7fH+V9gz7fRD63qM83k8cbGzI3x+e7J4+hXHFpha9+z+RzjEPIAl/IA/keWwghS30h7+SxdfnyODzve6zP97Z8eVb5fBfn4x7n870/335rfL6/LawLPt8386VbB6Vb7yvdR/kcT4SQ0/zlzmPq8WF6K4/pDD/+PJazfL7X5X3P8fn+MI/hKz7fX+Rrs9XnOyuP4as+37PzGC6CMl/hK/P1+f65FkJ+7gu5MR9yE4Tc7gsp7Pi/9uXxQL72v/P5/k76IhUWAlpsnLwjR13dSL/9TkXa8CHLe7dLz9DJhSXvdqYCLRpfjm93ak98Gf5qyLnuGuI2eQtBPjTVcKx2W4OzZ0bvO1nedZqO3ayESDZwAudrvZVbkkGdVKPt1yjaZ8naH3BJFRM1pgedUOJmenX6zQicvexI6gcqcUYkzWn7gMr80UAkgrpQ32kJamTaAQVCmoMTSI11AakJX0jaDdXoO7NvNL6rnR9BXXFOpD2iRfoGxbvbhwTf2s7HtzZjMXHCqCHukrCxI2vcTKqtxfytrceKea8p/I7BlHfiP4E2wTfbMnLct/4423k7y/7NEjX4fgbnPvXfrENVlXKNzOmtP0ZfoNnaFF0jMwDoEjo1qU+GL9QP5rzNKfIXplONHFSoHVHkfYaCNpI9nsLnZgj9/XhmVfJvZi6cwBpKtKzhWx/jUlUfQZpZPM0vFRPOFMfqaEfEieH560OGGtx661fophJUkoGQklU/xBJT7qcGVaOtXVVgvq7St6n4hTmjFeF2XaH96zu1vA/rn9fJxL0r5hODfhVf44gnS0ulfXiF3xHFeZ2aLzjHaeb3wRinfqa498FS6lzO63946XQahJN7O6Nw/mlXqdI/7wBj6squTxn4KVi69WhigVvJwnHaAXjQtmniYdTbgyUMyLMT/TPdkx67gL8jnoJ2CaoapsH526Bqblsn/E02DRhk0LFSm8eTckP02t8N2yizsXenGIY9wxBviutJ0IgZkBLGNTVz1+fOGDDUQWdC74rT7B/vxO9OixoA3I5sUsFzfadJ1RaFvynuol/lN3h3yz7Tx+mCxxf1sH8byv8VfpcWhHMOnJCyLrQkWgStW/oaFbZTP2BO1NMovhHayUmgjjpCg8xJ8S8lqNbF69g8GA8bGex3S8AvBn5LufyWhr+wYujoH4O6oBtSm+imNGjhb5QGbe4fDQa4fzQY5P7RYIjjSwXDdcu4FFgEf+tJMIr+KRKMoRvK4KBbUYIu/tYrwTLuXx8s5/71wQruXx+sHFNWx1T+Fvdv5rfPeNVMYb8Y36kocd5aGf2Uhwf5KZSQn0F4q++O0lla67xGa93XaHp3E+mtX6nvQvufZTGyX1NZu060Tp2pA3Behm+9U1e4tuTkW73RLp2h1V9Nrd9+NN7PrCLop5T4JZCPcjmOGaLnzuZ9+HFyL+qnF2fi92aKN42u+k/ZfjjmotbNJfytTBucBevmdBrmo69M2vlK6gOEDA5QOph8G+1L5nXI03HUs5tUNksnF5CCvvKDMHVaYLaLdy207f0lPYQvfajf2vJuVxR+u3IC3q4wtKM6nd+KzELOB13cMOLNyICh8JvHr8ibvg3wW3sitKPprEzvqiLI75m1mdIRgFkfCJidAd1Cv9yiDttGvfNmp61b/B7sJZ5bh23m+mA1Y8n7srAAiRLEaOlt1Le+8DZK3D+ZpucujIkXnvXuWhYX3bV4eqpPmyXWPP8MgdaYivOC8vlAFDkfFDkfVDkfNDkfdDkfDDkfTDkfLDkfbDkfAnI+BMfYddCbOH6Z4pe3KuW/sfjtESVnzBI2EDJLdCXB5SRC3JZod+up+tptWJ8QlxtIvufn6xDrKKXnh7w7+t/dUrARZrCNQJMKWwk4Fi+HPDAizh2VtGiwY5KklSXr+X6rEZT1/DuEN2vI+7+a+5ZDaxVkqgq2m5rJ90lW6YQ4t9j1/O2sGtzLfG4H3Ef43LB+K5m8uxncNUo17Ylv0DFVDvoeuaSLw8N4/6a7+fBFJeFRKM0YmJNe+IKScAPCX9UK4YtLwishfKkvfUdJuAbhT/nSLy0JnwDhB3zpu0rCD4Nww/DCN0VvlfYA532m7ryu0fI8rtK8S+taWrfSupSWrbQsWUVTNsV/hTNOGa0YbFWbrog3FzFO98FYwbfZTKs3Hm0+HtEmriL4Lz4M8zcdpAV18iLEvxT3c1pGzqQ/gz4LMlOJkUyjqSTmOzrdkF5xDsp6GswCKtGGU/XSa/VdE4J8HbsXR3QgG+wkzsjU3jIirbYGcCWCfTngButJai/QWAeSsLKZUUaSnfQUtOnuBGEEB8UI/gO3xMVHcBDoyLAYja8RO9wchpUVFjbYaZ9qDiRJc3gsqYlcQArWYY+yn+Cv7n9Gd0jafqWYU5YtI8htddpI4220iEj4GvVXmiAxGkId3BAHZicvFb6gYAuYLEocPbmtMFfL+bsY5fK1JrTZdEkzzuf0tcptsTvg3sjXLYMo9Pzz6PlT6flnFt7fvumz/2fC3DYUwb+Hc/ui2YIWx7mNmsmL57aan9sFucZm0gZ1EzM4znefAKlBCe9oE+x8OEoSJBnD2hdiwJhmIyHG+fkYWXZESXgZhM/zhWdKwusg/Bf5cJwTQsKv+jO5l+IqTZtlBh/DCS4VaLJVDWbRGL51tjeGzc8dwx5f9B9mF+RSv6wXbKnivfV9ELYF27e+Wz8Y5usxjCJcJ4XNwlElsqeoL/0EGB9Ys+Pg+0vC5iqknhRGiTlhAdTVwrRZHUay+vUcyzpupzMm3U+BG23dCauyaHkit/yx9SdRDEUrp5q0jLmWW9sGfJB2DLcYzpCWNRMb07tGwqnnQtJ3TkdAN9EGNVqbuu/u8sDWOffdLfwe53547tkdWIw2WXDvfi6mcIlOub+cow2HVlBhxE6Zo5MFFMduNbd/jHoS0P4x/LIa5TdwxvsBnECc8mY8PemibVbzWgGm5dA28IUyrybykay40mAGym6cAeXlMZJJxTUj5IDFmGPTnxvTDSX9TYOiJWNn0oEQYU/CF74U0CWoC4HCzIbvh5Ps3Idv6dkRscj0yMskfdgz3A5wd/2x9D07SAy0ck3MSuhHoJsrSfreW0hqWYKfSNCG4giSDa7lJb2HW+8qIzXBJ+gIrRdqc499HDH+vCn+LLS2iPVP+8/EgNwNzQxWEdyf/+fYIAESizhOqnYjjMrrieveBqvgGOTxVjlnpipXFBgNh3Pb4Karkb5ylG/qKGNRtAMNFGDZ9ZpWVl62dQ7+dpSzKKvQCdqGLocW9KyGsyim7yt3KjpiTJcWpGOQIsZTcT9uTVqmcMohjZaMw1o1PkTo+uTYEPLi1EJjAnb4GoVlwe9kOES8b4eXLRn13DjesY7F4dy6HVqUxpM/0NxMryDOpPFkySC2DcbHuBjTUJIhwF7qy4w4YAkEKGLA1OOJVZQ2GS5yGX6X/42/S47Vi/ivRi7jZwCL/IwQbvP5dr7+xrjtpSCsxg8R5DuKkSf42QL135zzfUbP/xhoqVcBngV4CuAAwD5KxFkS/0Xm6nztTuQcWFGQjg6QdjWg5Oa2q0HPAtkH5crWC9IJlC7sK+sbc3/mL4uFvNUIOCcE9HYzqPdd/JeFfWdPtixzlgUj4ez7LkmqfWdfb5nWZNsKzbIx7Z7v8vPEv/rc3bBbRxSPhnzn9mI7qwE+N8ENZcP9BOXAeltvtKuj3mk8PX4aP2XsQnsNZXe0ORr9XnrsKO53Esw9ceq1tdyCTvibDOMLdgq5XYOdqq2hxQe6APbOSno6L9FzDVoY+S4GU+UaSY31yfHxU4qfL1aXulx+CWXDfkoswTzbYNWYpZZDS7poS2tQ+rEG54NBPP/wnd1BTjOaSL42g6BkJt5C9Oi1Wh4/v9egcnd8/k5NyF/y/hdnr4fmCjmX7vjZef0oASL20CfnirdKRzNWG71GH/02/elm/SzdOzvYRMhxvgzxvsFplIVcBryFnE+mGyvJdBNthJyn487aTCbxPW6191ZeV3q6OYoVTjdr+KmmWtlB/H7ZIU483dFzAT/gtKpgVdnCV6jxfEeJSvdT4MZ003g6fCFmaL2s/hw9Y4G79Sv6pqqgElNQxr0gOVLNGD9tJaQESi/8uuwszovl+V1YIpWCkvFCUr5D8dxhTxZ1ns5ljxLX7KCE68sfjvcrLn7dCyPu2yqjl8OQ3akxDW3k1ei/hX30DmWs4hj0mLQRJgssWP8tWFWs7mV/U76+COmo3MLkuzE9KHkLz4A8ULaZwrxLXOsotDFdN4zLN+L5G87ThkWPJKaF45OenfwwtxR3CacCRm0TXc3P9C9FaEHHzqn/FjwieE8QIT7dO/OEdUwHRgElJC9TgXdV1eR1szf6luQRtorOdQW5XzEnPb7au+YJuYosxO+Ov4MWcmHcvM5fvJv5+V606j6loH/AK8uKBzw+lmXSjpKg9f4wz3tntwHnD/GOFeiBr+XHrirn3H3+ePU/0uNKcTycHdh/T/jjHX2tHm8rjqdJ/pmX/fFaf/yZeGivGvF9AvGm8jnDLYxLXqYo15cAdHwCKDl6AcxvpLrjfPzeh/GUrLoM5mNP5h6aSEvb4wztwHjfHtVdsKhUKFtFm7gXEmW7BspW6FdszXibKLvgm6khgtJEDgZbCfvWhTFtQ60LF+uFOwVBI05tE3YrsW9SVoJkegNKwVoc1hNnE+9tmGlbSd5KHMNTM/0pvd3Ys1mfo1OOt3R+Zlhhfq6xdw4xF716HZ6vl+DTcAHHTF6vAK9XSM7Ro2R5MztCCvbHqYClp/Ub+l1Bm8mSKb3RS3WkStGiSo1+IWnHe9bKdiNo5Hr7YlzyubfveqQqKowaCjTIuL4b0NVr4n05amPJ6kcTx+hZfg9NVxpL0WIb9tlc6DOPT7IPyoEaITL3BJUheLAa4a8q+STVdi0M9KJjpKc1kPT8epI1y5Xe1qv00Nds86Bl2gOWNTQH4+2Cg9G1bNK4yyD7LIPuspj1q+81jLMJ3pEfz2UPd/NfzvX2N5TVicAITU0t4z0V4Tpl4lwm/yClamoN7Mia3+JLYY/z+OEfg7pVE3Evx+/jEw1Rla8kNQToSbqV05OwdtPrUEIIdWawTfXP2FEWK9xlAY5ovj89/q6gb2ytioaUcL5fX8v3a9TXr98q6dfv/P+sXz3eutHtkv81FxmqX4firdOdFektKZJunEqyhujZ4Gf4X7d/Ef+rKvhfnYUNXxd9ewTnEN/Nfzm18iD2LWqsSvVWQLvv1DVu4ZPbvoU983K852UpB/pXLVAW/v5V5Hp8LtSxjBT4UPH0F1Y4H6ojbcvS5LsFqlSTe8B2SJckQk5C5e80A4x8Op0FucRDHbQIUI0P56bCifTT5Pv7KVUgfPDzwg8yahd43O8A/LeJcyuss1zPijOJXkwEp21yBmqFQd9JFG9okqOqyUqu7cXge9DHgzSeLK8mx/j83hx04slANT2a+1VyuuZfg0CPvTWRnOXhjVSTNjMG3z+BEY6jvJrMIUm1mtgVSHMdZY/zzaEDjK7rjWY4nXJQoevw9SLdVkEKsr3V2o/5WpnBMxNQII1cl1w33l2oSQ3TijHs8YRjXG6NCX7HwK+rTyGeHCb6zffxhcfg0KJweR20c4SybngfPJ1InSgQdtd9LcpbdLbyNsBQulXwnsrTa+TNd32+zuUv8/N9qcMaogqJwaj6Ns44gjf4MVYD57ERTMx+vLX4BcFZjztZ4W4HaYyheKvDSoG32nsPQr68mCyTp6fVluXTfHtezfyh1pJI0VoSBfyGvINOzhd30CjHGYP5+BN9PYzxzFQHdtQd+lwNpeZCNNPggvub+jwNOeq5zLq4gw57+liRdx7L4kTzr1BQk5jif8dpnV/MXzgaSnQJ37dcKF8cXNu5y1HCnO7BNB3zBT2PfKlM0m2a7IvF88U7S2GOYdtHcKYNyllUxEk9oIB/vW6XKbg+Xo/vOkqqViFOLEKHc7qIkizg/BLedcAayFglMWFk4GnX1Kp9t+drfbfnfcQwHBPovVZnmGM3Gw6pCcB6G1Tt9pBq5Q72PXB/sG8yrq17Q5vi++kdJDN8uIKr9s8JUi1Tb7ODzUaQ1IRgFX6o7zCM+XoEY/6DdNdfrU8NBkPNhitesSMhuz0asnZEItG+wfsjfWMx9qc6xn6RtOshqz0csneG9XCuG+Vmq4gdSX/6JkEdGWtvtiPNkZc9m2kRHMFodcu1TdJ4zQDMo+/rb/OV4EHSTlTLsdsd1d4BXdpHymOkdbdNYu0kZKGFynY35ECI20d2WyS2mV4Hp3iYp+QCwmI632/MMgP2FCzddQa3zFZukr4kuq/gOwzqrYPdBei+tzYYumNmoiMVN0rhRBqKdrdeocdPx5f4X3q3tQxvVLYw/13sWOLdr3TH/8hdMibUC1d3mkT9uLLPAllyvK/PXqMIBOo6mjgsYbAo4/cZ6U0h0g5DL9XMz6Im3hfiCEi+x+D8Jd7qCq/yeJPaUKfz2+JUXYRknBHQr0fp73Aa1iBZ5UaC5W5ieGOaqgOc85IKY+UEtcEU5MHMKK6uh3PbcwanHk+QZwa+lwscJObpseFyvh4XArY3tjW2r/9uBKUcxos5+hyV9DzOo+91CF7y3ujP+GrVnblWTyjeOVm8p94AcVDHRW/9bv0Ks4x864/vz3bexhNYuraMdKi2UqYJe2o36Avz/Awq52fgdyGvF1l84/wLnu33VzsE7eLpV+P74qCrWGQ6tIsnDQhnt4enqyZpatRR2gv3wDdlnQGb3C0//YIUbxdS/N15CfZPBvunJu9Npi7Q+VsarnvVfN1ri2IreO00XYYn+Arau+SneqJN3A2L89OCBajFTvBh2DhrgiibtVu5G/a9pIY0CX7R4Q6ltyQepX+it6e1hfzu5Vhi605lQwdQN3qY5rZ0wt/ktAFdGXTM1JoJpEz32vYp3dbLLGz9KbpuzdAF10EX19AHac12K2zkvpfLDuh00Bnfu/w0+6rt+N1phnUAyl+UFa6d0QjTFpVzHWyjQlrxroKFbFOe4S5fIGz9OQTvuZAvXmixboEdL6tW8zcdvGNau7532U/1cR1B2q5S3SlvZ1SDcz6c9VVtuqbz1WbFOpskn8fXErFP/XWBeCtyonx34O+x1eIFln8PU5w1qLNjLEV9ihtpmeJMdWrw7TaBvHDwW8OCKv6ymqDmdODXauRZwNfdRNDE3zi+zaJ7ddDG32g8GOD+yLMAvzQepMYWY5uxy9ht3G3sNUbIF1vIv0JBKdba2jq2USlXHNXVYN84+jR7bhun+xJxmLMVyoBKP+hQFDXRiNYJUSo9vT5IEk39y/uhRxS9U1eFhcr3slq5sljVuF365LPhz+hfLwXv7kBdKPhfhpbJHQ77ZAJWje/hPhkfCa4KcB3BXSPyey3+Q1kDcdch5C0PJePm3S8EF3rrwi91lNg5DXYDWnJP4izU5d1EpkjGphL82/g5IPHfnwN8cnCjYP7l/k/OASVycLfqJwA9L/TaYLnWLpRzPJqloyGP2+QcD8jxfgqEbybc5iJ5hToxZxNQPcvm2dUMz+WuGuTtPpdT2NOlhfG5xMksgias1q8n1cZ1xGl2xk/UUHtPd+s6m7bhGt4r5UaTY5z2gu8asgiKJSUsq7j/V4U//96VDPPfb4u0Eg/6XCKoTZtrEIC9us3iJZrA9aHh7V2x7LvGaV6/vhCk3EOkYPviZ1Dv42S9kerkNrnJaIXToRTnYJwQSZGiXlbkIRKWzOJ8jH3RWPZoV5STQdkZ1BWKd0Mo/+3pG55AhF6TMb74BvnfyRHetHAouagEL6Mu3/duWSjuKWFNizVFa2FlcxnO5+Gwa8eVDsZIO+zxqTFRAjtK/fYaGAH1G+1GNsAouLB960iYa7hNPs/Pek8WdtmwlL16DPL4Iynw5kwkvyL/Z7JXv9RD/Pz0g4IO8sn/jQyWl+56nq5UFuuRz8pihXCm34kaO/g93cgSShntoYdIah7kb/H8lbCBuU2F/J0zMMXxUrIqzeWy4iiXxdp1XXONFKk9M8GyJu6qd+iVC1G/m3Ny024hn/gjYtuYDuaTvS9g6VcG9MDtnalOlQzYtp0NlCsdgYCNKbcNtwO5O/mcfzarlHFs29yYMbSMVjMpyGi5MDqQxjCFjFaKbr41L6OFvDKGXMP+GxktT9/e8YuEjJZD2mE/cJx2xWa5qU4t/Co512lsV20119ZX1pe+P1Om/fzGw+dM5rthLSnTFl2+bs4UcM3URhChCbpcJ1sT11MzfVYIOVnNaRth/f9eeiX8/S5/i31vv6HZ6S3gjkeK1uCjbxPreiY6QYn5/Lfe5flPyvtjyPcWeeenlSrNn5/E3PjhInGWdUhibjpaQTqoSsrYiSe+MLu3/j4d5gktYw8+cMTsKZSyGTR/2/GKn8708r8on/+4onJ9+1bPP1nkf29Ml/7ji/zPy+OZqIh7bfmuv0jQpILXAeY6rFOrpiYVl5pc19eqqeOUWvYqXdUwSakl8Fs/QUlEDwBivirUTyxyjc+vEfjvd4s8WWOHtlMNdq9EW7ohDCcBjU0BenaGoqFua0bjnH/gnXbUiMTYIGpG8uN59nPwTAY8s4bGQ0vxqIcLnQrxJTDb5JnWWDIa5l7XvClKlzJFSTVYpGveZPierKAmDDzBFtrwg9tFG3ZFJyv+sYPvFcJ/Cvf37rjQdgeu511xwJ6YrNwRjeTpEXx3xDN24f6gKzFFwdVE8JqfzFcY/MaUnr9Lx/M9MOo7xcQkVwXMz8PFvizeTVbSKcpKaJ9wvv6jDhc8zvElyaL6J6H+U6HOU4eo849qvfF0WNF4+uatXltMLWoLb76U+rv58VqveG+C6J4MZRohy6ySlfOnKqs66hWuq6m373I810YZv0ft6/s2uhJcDyjWf1XrYUpBTvmoPP5UUTnxLkiUp4GXR5VnsbmHi7eHnvq/6FG2Skn5cC0+XLx/YBqcmSvh15Ohxxhdhwu96t3Rx/Gug//i2yKcn6K56EEoDIb9A8+BtDv6CN87UB8K+ql8r3iE35PmEi5bSKYlVNwHB11m5r9TUe/NFnUGRKRep27It4/nO4DaO6GNKtn70+eT38bRJwwYL6z5dbw3fjSOD4Ya8lw1zGmtNiJP70B/h8g+VQ25ej2ZBVQPjqa1/N04+SGOONjJVbQ04RLU/no6sc3+k560DNpiacivqsBJ55Lcd/g9/xsHNdVGftd9qman1sHI4XeNbbzuIX5j+LDObxXBHeYcYQ/rqE8fNb1KPdemY3XYmuUM7whqgQ5Ltzpg36prfZ/+9a6glQV6zQn0HHsP3faDrInyAku5vMA2K2YE5XnyocMlzUV6Vj2r37AjSDIXzlB64weh1QVPihPjITuDLPPVmTykVoZkvjpD2RR9guvbLmg4T/k0nI+H/nsC+1abVj6WZL42k8fHOmF8jfPiVPP4GucuEvF1YhvTKkOw6z+lr0NuHMOA76fhG2/9ks8l/1q4ER8ux2OwU+gnN0kV7K3ID/QvvRJ15iqor6uBAOVAg+D7d30Y5N6uaUpv/Vv6EpYc4fNTe+vfBD84P43t70ivj5B2g2ntJoNTK9M6DabjGQqo+sHkO80UdUVF0a6HFuG7GIwOve/EvhX3b9lMX8a8jc30Rfw1N9NX8NfaTF/CX9sJJCal904i7UEW6Hvg/i+Xh8icPQ9uezK9GEbtyKThhmEkv64SN2SSA+EAezISoC0Rm3SGjHDf09dHgpHOiBVOmp0hM++2w8i5knzMDFTCnHxSH65xqZTz+4+cHg6R/aGQxTXG/Yf//Z+BcHgw+Z4TdiKJr/a3TYeZvT8cttpjprIjHI7x30gkxjXRvrNfCSu5R5tpO3nSCdIWp4XgCaTpiDRx2huPaIDRGwweUFWWdaYr7TCG91FimS4jDuutf083mI1XVHDWQVcVSk7EmpX2WEzNOi1Ku+OorIwCTTqOXl7OYjvKywkDcnoHKXdwZaFKjCIuH58xuJ6EdbeFTOP3002RFOy6jZF6so9EbNxJs3QafwfZx6jllGGulUADoRCGQ9GVpDbNRpuU9miUZJ00loHAERt2EiwDjUIZVFZByQ4qyhBV/JrsyuXb7FVHCDkOE98baDtUAu9QkLOwXSmjThm2aoDfq9TD6G/o0riG4uQHubZ2rYz2pzfTF9AWip7Y0L8A5TIqOjo1nWZpI4zX13W0LkGntZtlarPrErwxjRHb6l+007AMn8u0TPoVuj2p4N+aSJK2q2Uq3sW0wWgzPqRVsGy+yoIO2aI/pBskFiHynoiSN44Q90Sod/V5/e5gkPYsfUO/+8EgawmryCFlZRVxmzybc+XiugkrW3mzUgez/+94FteNNe06VdsNquW29C/vO5G/3m1pDtpEyrUY/Sv6zrxeN3S8ae0bwP1ng4l3wqeTntZn9Lu7ghr/nRdUa/jc34vvYcYjZ87S8RvWDTO3rTv6V/Q18Rd8rP2WpeZ29bQ+pm9JxvQQFbwRJwjewNVRyW/TsVi8AXZHX8C1lHze+y6s/Bp/210h5B/Oh9zuSNKvp05Dmwh8rX7XMenZ9Jz0sbN4DNTB2nAKf+E1cxM74W9ycmphDawDr6H1pkBzQNyJ7Rba/YBYbw8Sltubuwu+lU50B4gKv2jTTcFyAHWNd2JAY3cyYrbgreVE2CuG01/x9+M/+d8A8R0Fz5c/gDqei7QB6QDK5nzY8fCs5Ko1PlmcZgW1x7kUdoI2Vy0jeN+Etw0bSROEPG249Ac23ir9mLj6H7jEQUbH0BYF+QVd+prmaksopsrwVGnwN4mzxmms63qNRtuC2kZtuuKMwRhpGtQ36tP4rZg6Jmg4y/Fr3VjYpc7Gr/bxQdsNWLwMdRPF3dd3a8Ut2vpEkOcyPx4M4W92fDCMv/MmBiPGbuOvxgxjxBirjhn8vN9Y9H7zs8Xe+82v9WL9EDMUv2smf18S90o3LRbnb5RwC0srH1qRlY8qn5UPHJsDSHMo+KujHnfUeRXdB35oCSv5rxaYVcgJvB6wheUYfAzyeJ6PwZf1AOeLWakSTu+8iG4qzz6cd49rQe9oDroEddxM64GdwE2qqDfDcab1co1lVek1lbCPJctcI+DF0JwVadRI57iGTWQ8Nb0GfMp26IT2P/GkQVBeZljqPhhRV+A965OwtKS+DxTvron6djyBiZFljbOaAW+LyfFO8/maHOsUf7wYaTbx1VmDnCEs7rhQrpGFGC0mzJzyITA7SduPeRGUE87IrBzGW9hrJ6DzXsFfOI+/qu8uvGxgCi67VxrrOYjVrAIOLey17efh0EK+WC/5cIR9bYFvrXAiHsQ32hF8nS+Mt3VHerxHSP88bOPXTPmF49KQ54WTjxR2FnYSTZ+2Grpj9U6q6UkV3XQNtJxLM9PKAuSWeU1wAru1Ad8oOCX5QZOiS3fy3xEWkeNpN+A7n6/ZiT94ulGDPt2oDkvc66gDmjKYznwZ+syp2GXo6q82tRtBNX3Gl8hOg2j9G3aaCq42n/bG39W3IXUVHkla2HCy0yTaTktR+zf27xK/jbuiBV/uN2BZPN0upGu3Iab+k6adVEMcc6cF8WyIYduf9u+ets8hO23I7fv9J+8MgG8g8B9MdzdBXdaAZTD55oClDPYvuuWS/iuSJuYybUAjXMcpVDXXi5QWlv68M2/flLymX9jV+XaEevch1UcV87iF5blw1FHiPh+10iCNvx+6zYn1R6Wb9TuobWYyn9WTYVb/G3cy1iJ0CQ/uB4fHOc4peQ1jH8812YjYGqfD9+IaoOM8nG5EyC6TGref1GwiH0BOacPTAOU1eceplPma6W1tBHF9BejB0Sbi+kQ3+Qjci3qKLNcGXDbgClD79h80B4pw2Tbgwtwhhd1sDyfeN6a2oU3dAKQOQOogDdx+U3OwKHUgAKn5LnZ3LM+3+7OS9vPksm4E/4n8jDu56Iw7mWbmzVYyymygT57jd3G4QmbmzQG/OT6/MPjNAr9ZPj8hiQC0h+9cvOwBjc+pTHSOwrkjpT1BL/w3R3nn5tlF59H1d3rn1DlF/pP/5PnPUmLyDgFDkBcX72gzcSh59HmhtSgxh3/j2ntHNJOY5XN59w/YFvdAGeYW3TFU05dM714hk5itIEecuG+YQAr+c3z+U3z+s5QWODVU05NiScs716LsBJW8dSLF1HyKwg0FkVwRhPz1KJ3fSYt+W0VnK6vYHGUVtHdB/mbgKLEfxluncPkEbFejdTSZQjNTW5UMa1U2xR9B+0o0Qr13lheP8ngWRWi85I2lcF8xV/HzMuK9Xz5d9DHevv42nAr9MqKkDdWKQpu0+tpq+hA19/L/Vv5+olXx+Eq5TCuUO0SKdEPFfwqlXwXxVrpzJT+lKIu+RCcZxHFNl+JQnI3CIqmYjeKN/t/cSi5KQkcoUpx4pnXGOBWZ67sUnMtoMy29ZQzhbsCwAc55ow2BAWgTTqWaSLdehCsY4kPfZhM5R3mIBad/cYqkyScea3+UDOja/zxy4qMk14GzGaVlUlvELZIq76VWLRGyQ3LMkBag/vAdn8trKw5Kr/BxG5B9eSLE7+Rr4DjbhhoiTSNsis7lNA3huramADWMMayi0/tE3+kdVgCtO0oNirb94Nyu89/7UfrHQBoAY+pe/eMf6ZsJWjsR2lWTr3EOBwZfj/AVAEqY/I3D6xGS5bxjiZhfWdLBZaJobdqdQTqg2k45tjWcIPTEAlzNUlsMqGnTFiG3Q8c263XEqXRMGctK7xrGV9dvwoo62sLe+Fhq2X2Er67ttmo27IZSGEmV32M/32wgDyXfYffgHZFXpk+gTMt52z2OmKEfmvkayMvIBK/3QtKhEdUrYa4isaJpywySL/GK9JZG0m5oeuq+ySWlrCE7Ld3sH9ZuaZb0tfu/0V+NZf85rOejbVF2m6/tj/C1vajcB3i5xeh5gO+Jd0UU790ws1Tndj16ox8gBvhdbhB+h7bS4HZR+YidLvsW81E5X9vD/BfLY+NJqKJ/PcY7Nr/rfSxvocRtFN4+dZiq0mGpeoeiKR26puON0661QSWrdwEtgLyZ45qN07M62hYSd05rjZiiETGidy4Vdhsdclz0aKW7PmIkODd40BBzPgSjZegQwdNlirNecAQRa8L1gG+ZvPvZTB2jEurscD3tCaBlm4fn731U1FfZW19rtNL8vQ/6Kb31NeDnqIny/nQ6EyHeuRb1LnTqVOP7qKbBPuqqMe/NQus7uq/j/vUSj96u64r8NtoNg/VvwRNxz9z7t1wPY6E3OpGvHfdvKDO/f+WVsycbhjnT+ABKVmmIu6IyQ9wRVeGvvZmW42/ACSZGpg8uJO0hGux7sjy8dc5fXr//+PIwmbPnqW1vpGeHyJRIyJwegTEyKjmswDPqRkwy7dMYKYukUoG5kyOhyMyIRvBmKU8LQ6wDkSB7MhqkLVGbdIaNSN9L15shs9O0I0mz8/8j79/jqyjuxw949nLObk5uJ+eEW0Q8CYiHihhCAgEBA8SIgoh4FBDEEAFBbUwQERGpxojUYgxqLVWK8a710uCt1FKkSDEq0tR6SRERIyJapIiUWmrL8/7s7MkFbL+/5/n3gdc7n8/MzszOzpmdnZmdnU9GSps7NbMlLc3QOY+vc91uYufXGUvu3+F6Q2mR857fUZzD3Xk6bdHpjd99nHmC0fjd2uHaalbu/LUFw8wT1fVWT4fQkeKIzLxcYJVFImnbo6ZZSk+4NOqYd0ejkfpwOFoaccz6zMyIt4fybnq1a9aOHJZxQjJ+tDgaURVR4kejaduzM8yW7GyjNBrNLs1Oybg7Oztab5rZ3gzXnvqMsPlRNNMYGi1WUcYOg88sVIUfF6i/WJnpkdNe+HNF+kSrND3d+otKT3EjBne7zBB9YITEcLM/g5VihsyKrDEyZ2VVZJ9nlWZnW3d3MWSuyvTnqrLNLnoOy5uzysgyJC2z07xVx3dT3bw5JEPFLwx6NgZdQ2xrMa62uso7muziLj1VokvCKg0E1NqzhgVSk9YdgkO5A716eLjxrERXQjikMNmYUhoI2vGIF4deqMxkNp4lq37EloQXLhi0V1ILFxhRJyKzTvPWniMWBoJl4xz50qUiVEp/LeY8Tntj/Eqs7p3kfIM+lCdBVsoi4z2xd4rrXLWI3mhXzyKFtBGPdG6zUmVmiPFUainPouP87FR7ZaqtatZ3Seeu2NElffmoph0151GXS54Mp2VkZ82ZM+fMJ8PhrMfT08M15zRty856e+uKM5/MyMja8kVN3YCMjPRhGY6qqTstIyNlRAY1PiMrI0/Fvd3ypnAGJ8U4YqwwLjUzsr0ZrxTdltiyl6Q8Z/Ta0MWy/by/Zt1Uv79QzxP5rbHY0TJlBxrvu076pEbsonsusoot19sT0oji09vIZ7yeHfl7VUmW89S0qmm5zlNpafw2qSrxM/lNxE5gV2cxZR/Pqrwg3XkqmOY410bseCjdSayS38j1QtxBiKH2zqP+s8YZSu328+Gs7Sble6P3pJby/bfXW/Rsn3T4vq1ykpe6EbfTafGc3DzGNFUl/wgWzJQ1F/2Vfk85TSX3BV08yFhc3ra2Ji8R9NbxSu3K9VZYpnprxUSXlWLS16CniqZ9nrL0m1r9ntZQQxP6PU4i/0Kvb6S8/ex7qCHhFN+vOaS/XkrkT/JdxbbjHasOr/OOdbRtW5UfcqJmmuFQ7umGF3KgDml4bX8vpW1b8Bv+IMV/a5dIaJtuxs2JmToXUk5F4cnKc1OGht/bSVToPJhK+jKOfO9AX0bvgRDx+jKmN9NJyFmTLOn3WPKeIvbHUELF/yqx/b6QJX4FSnzk7UIvR49yTqAPmsLdJHrAO5plentU0B+dr2Tn0YhqIctylX0t+RIuXe9b/2jHtuEi1fad8yWOt17IUPdzjROlnEsmtZXpUH65xCjyVNLXmXVBmrezaa6Kp6YzTpNQ73lrTYd6Pa/4l7RM5M32VuOLLWKJKTnP9XqFAc+dZSRGXejF9EZCuVWxuJNQxUaWEqvFqU4hV15MjzPLc/Xx1pJ668vbniau8u24GIsjyX57ayI5jrvQ67f3Vdpe7+f413AgUhW5IDI6MiiS3SexzwgXyHziRCsamKuiwa1KduqKuoWqz8X7jPlT5NgYjtWmRoP3ZkacqDvdiKZcHZCjt0+Vo+dx1PXmFxOj09zIHNEuH61X3/UuSwtFBoj26Vl6/V3lqLQ0sS4g+v5RaeknB/twDWnuPLfU6j1ln+Hc1df9gryK7oZd1dc9nHRliUv2lPJcEXGFk66ouE5MurLF9YOkq4u4hiRdXcVVmnR1E9cFSVd3cc1IunqI66qkK0dci5KuE8R1W9LVU1x3J10niuvBpKuXuJ5Juk4S12+Srpi4tiRdueL6c9KVJ65dSVdvcX2VdPUR15Gk62RxOTQuJ3frY2Z6Zal36Lte9mHK32ecbad5O998XpiW1WfGPuOUwrRI74p9Rl+vSdJru1JFuxDN6i6at/pSvq+V7zRkfWNfe7C4eC72vghX4GyxUcbT1s1GdrGU29VQbjdbud0DSlZSZnpzxmVta8Sknhp+X1Lm0WVthFhykbm6cjivQzj5xkHW7Mg3LbLnwl1KrweTOYUzO4T7ndJ28WQsKvex2HiReag/wdsdwv0efqH0urN7lF5LJt+APC3jvA7hRsIrIF/O/AGe8tsGadNrO4T7jdI2+NZDndLfici3GLK+7uoO4arhZnhWaduB0p7IGht5h1XQIdx9Ss93yjhZ1sHJ+4U1Sq+XW90hnNgBk2+R34Lfwk9AvmOXPe0f7xBOxiNy38tz4udKr6u7RmkbiA90CCdzTrdAI1wJV8lzCa6HuzuEk3cfso5QbKnIPIg8E2QfdVkDtbZDuB+CrKEUG8JN8LzSNhJl77JHO4STFZLvKG3L8E2l16fLu64X4NoO4ZbBqyC2L+Xb30uhFLbChg7h7lV6PeBo2AJiUXoGnK30GsdkOL23h1KDlbaZWAIb4X6IdwgnXzj9VOn1hjKmlzos7y1kHviJDuHOV3oN4gSl21f59v6P8Dr8qkO4K5Ty3vuJDXRpi+fDrSArA5d0CPeQ0t8liS002d/rl0rbj5T58Ac7hBOb7rKvgdiaFLf0J8Yq/e1PZodwsg/h7SDrERuU/t5J9oUXW5VT/XDa0pyuw8n70/LTkuPO9xy3/ePJMK5q/5dc95lcX5pMT8Kl/B/hbJ+OtiT+V9iOeUj9L+Et1TntZJzkXNk/EnpcLO+xTG8uK2qkMtJ6xFtjPanju6zYhVYkpq0gJfxva3Wfzrgo6N2HleFuTud3TtnOce+cSmU1y5CJ/rumEnmPJO9Bh1xgi/1iu2gUPl3r6YKs3fxRwH+P9FOcP6UXfJu8R5LxgbHqVPuY90iB//oeqVun90iBTu+Runnvkbr+z/dIgf/6Hqlrx/dI3rWnVIa7O/rtTo7zfe+Rjg0VJlRxkDScjGR5/a80nPQOobp0SOP/eo/UxVudSzvOb/Wy0msIZAwoo7Msb55mnGUywuCvHTmZv4HIYP4GfYuDzjD5roaHnZsSVfHeMjqLejNvjORcz6+HjNLEb+1YcUsv+Mdt7x3+6b85+JM3y1QaCtnGk3740IuXFIf4fc/l9x12USrjnlTGPeIzDp8zjFciqUWL9DvyWxj1/3q88dbQVO8ducxNfRNJM+406oqWnuuF+ESFMgteFUuFZlrj+eP4Gx826OrTVXEoQK08hU5CdfgE/srXX4wXAglrXHrAGpcRsDM6hCG2VRo2bfmyTFavmIFx4pNpBpG2lI2UTEtamrw9T0szxtlm2lBGmcb55PhM41+ehcRft3/x4/r3SerF+tsAee/rdJojHdZpjtTv87dZOZgffknmP62CgpNl14DkiOC4VVBZneZRZUeOMhntJedE98kYYX74Lc4Tf63ju+zExcl3i5Pa3i1e2OHdYsDvV0+7WH/fnVsSMT7kkopyu6hS0zZWckPKSpNSy6YWtbvHiZUsWS3+ZYZy/XW2N5GGPDf0dzWJy/X4Sb4+LMrPVZ6bmmP5o6LKsOnItQ1ZwK8lI6SY7cg+KfHUDi4y541ptg81+2gLXbHE5ZOsxCzGcbETJYQ3hsjwUs+zGWvNlr3YjwYTzvz8t0OW3R66D6EzlC4b/T71+YuDei20of3Ed93F/nus2GgnrNrtP7x6sV6fmEMvQt4qmG1v5ekPXKzXeUZV+JQixjCZZnPsQEvm/5lm88X6G1YvniW7Tl3jpx0P5tC7SJ4n6H8H+iHhz/Xa4gIn4L3V+KWlx8j5qjB8huq4R4OrKvPznYApoQc6nrX33pX59U7EChk5ZrWXdkzpdaxRs5+/o0N76KhVIOsH8+90Cmx5j7HQkdGsxMpPvk1hxNk+0kxeqz05ea3jvGt1/Lyn4j/HS3+IEzwu75OPy3uRE/TyPlhCt+fdzLHmKz8X3teDUUvnPT8Z1oraBUq+apIYYwIh60PbmjXU+6pf1uniCrW7JI22mEbUHq4iAblm+R5YrtnwvteuCJUkr9nOsv/va07Wi5LJus5kq4ZlBj050/uSyPDClk3WdgIrwyWO1ak8EmpQ+MSO5WFIeYxwLEPKSr7eqiwZ6Vi5UaNUVeUPlz1Ndd6MLKM9b7b/TLhksr8GOTaRvE2zZljTzMus9jp4xWQ9Z0Mr75WJSftwmaVrns73PcpS+kuOqOrnh5G9PfU+LNdO1u+GKsNner9r1Ah7JX+zERL7kXT/B4Xl/owaOv1uKjFzhpd+t7bV091kl9fYhwyYdlDJZPXBh3I58suFooF8lfy9Jnv5GMJvaIY6+52Cn3GMXzeVtOMr5f3IZP3NX2X4rGPKezg57NahvCMXVOaP8Ur7NCU2HitLSint7yvj5O//ctvvP9H7/YP+OX83Wa8J6viu8of+O0nZt0F5ezWco+/OMVJqBVbITNZrfvWSsU4g6oegXlNT83/iWLbcef+t7iX9P2jzv8jPk/bfOVnvVRXxvhBKV0W5XVW9aQRkdXEfbZOw+SOLnpgVUNvpNcj8ZGO+tn7FrxSSr4r+oozQoJjl7ckwI2S32Vj3+qFT9LviHKWv1PKu1PJKeqj360S5rgm0KhnedytSh7pM0WsEyNOoorDs8ne+Y1PW23lANlbIGjQpm1xL77QQtagRpv6lixQ+oXaX5KeLfmJ8WB0b71zX1t53bod1WaX45x8+Re9hURlO6HaVs1W5ctYLnNmkOcmRXTWyTbkb6OUmisaE1T22YQ61HeX9Kpy7jJyYIe/93wHJRdcONrva1+zP9tfa6/oxd4q22RYJS/9GW6NyqS2DjarY2U69rATNlSM9vJlaOTKMI5foI6Oq81c6KUbIONWQcW5kkuc2Q+appue+1nNTdjnWOpVjv6xyAi+pnOALKsd5V+W4b1DiMqeQZz1rdNyn4vwu7ftUzAzd22GfiqpY99AYdQqjhoHkor+XizyVj97P1wehF/p6AfrpWrcLjaqSoc69Q7LsNr0Y3dL6PWdnWW362A765A76lA76FR30uVlSsIbeO1rmOIqVdsuchYyZh3tu1/OXcbOMOWU/PZlHkLF6idJjx0LVvjahfa3ILKvj3lSPTOm4NmBaZDZlUcp13uHI+oBZVrK9kbjPTNHv2Nvv/crwNGl5jMgkuYsNU9oS9T3PkIv8+7hzXi4Kz+30/UZ7nbqibX2KuH89JbnPZ8Soyp/hmEZG2/co66d0/B5lujnXmmZc4X9nIXl4fYr+zrCnGm5Ux9L91QzDDf3dmEa+uZEwFWqeVRm2U5UXJsXUe2np8ejbU/Q3THnEzTG+C8pMfIUTNuepq608Az9zpRGJil+uNc+40soz8bPetCJ9xK/AnmdeZfXJTzHDpsyzzbP0Pqb6efPuFL+c8tNCYTOj7dsesd8o4+pE7IdWBWl6X2z4a4CSYa7+uGOYq743zNxOYa7uFCZZ9gM3J9euVHZau7J9Ssf9qiJqKscruOZp4R9ayb1Y5d8n/m8k8RtjEqqDfb8p+ju2CnVlW7zksa/ajl113LGDbceu7nBMn+8fU3RdmWpUWklbZcnrkGudHKuyokYf9X3XOuqovtbJ4Sr/Wyp9Ff/xr6EqdjP1dYZZ1eEakt/IXRSe/1++Rbq2k3/7t3PVndbiuFP98uQcuWpatNqSN/zzranE188c3cfJ7hRO3vUTJvtaS2J0vF5ZWyTXOyl2nSVfu3/f7y/f5ekwC48Lc2x+J4Wv63QdtW3Xt7DTd2dy3a5/Xtknf1LuQqsxnNmW/7yp+js4nX/5esL7EsFKVcPsFDWYp8zU6HVc0UIro5Ndjra1am35ud7Pjz4yaKr/G/nfn11vZbS1E2dM1euz8tRoQ1qKGidsdmxHRnc8ntXxuL6qc6Z2akuMG6yp5iIro81WyEVTk3Yax/r7LundwpK2iiO5heHV1NabLLFuOjF0iiHvwXbSG5f2ZLRRTO/zIvMGS/bIm0TK1fk/dnIdaTO1a7nv8tMzIoMKBzJ6kpSsNKPCvtFLLdsbL5OaTWqj/dRG69R6O/IluXYt911+albkrMILx6gKa4mXStQbsZKKRSoFfioFOpWTdSoFOhXtqggutrycBOQ92s5QX291KPHpu1/Ul/hB4vfV8Wc7soOTdi33Xe07Vnzfnl3t/c9kH/wJyrpc6e+yxeJJYflkb5/niSE3mJb0NerNoFOYe5aqN4KOHJtrpHl+sptV3P8+TZ5UFn0a3Vcf44/4LK/32a+Tn5SJ/82YVR2+XUaHtuzM7RTFI533sSr63j2rvu96Qv71/JXrkXlnfQ0pTlqbNfN603HFykSutxPoxNANhnzxfb7YkLTaezHRgM5/wh+92d5u1P06+fXp0LOR/Mu7WZlNccrIf1CnFPTyX+btoV4RurjdcnkwK6jvb6VyLwmqwoDcJ38hzpaQ7DBwEy1HRFWHb/VmenKsR709sfJNsRQvvjKSzrF/6fmWWDlWY9LX9sLZUepZdbhW8mTnBJ73wk20I7MklO1Zh37B8ysP5AReVL5v0AsVlF7esT4vH+fz6+N81h3jEzlZ3LI6Ocd5xTtbVTAn+Ntkvhzv/E40eKLnE/TCrffDRYNu0tfJcZs835udHOfjtrB+OHWJigYvV1GnlxpcHlEVwZss2QuN2uBKSMc/zzLH69H/tWMZ32hFgz3bz+3+Tp+FPG5QflzXy6ObE3z1OJ+Nno/dwef3yStr89l0XKzXjvPZfJzPH45LZ4uKuj08X1mf7fmm5AT/lozZ5nPgGJ9oMMv7TbzrS/nau756ru/gcTG/UdGUdC9sikoLeb6hnOCh43z+fpzP4eN8/nGcz7fH+fzzOJ8jx/n8K1kObT7fqWgo0/OVVTyeb2pO8N8qcobETVVpaZ5fWk7wP8lQbT5H1bFhlHFsGMM4NozphenoU2D4uWrzGXScT+FxPkXH+Qw+zmfIMT4d6+oSK8qYLhocbuhaviRZy9P8ey5d4mxJ92r5V1FVQtgL/h/DJgg7+/8x7FzCVv8/ha0gzznBXcf9Dp94PkYHn9ZkmLbf+fNkmDaffSpyrpylY0pfJdubNp98w6/XbT7Fx/h0LNPF5M8yomm9vbOl+fkvT88J2saxPgEjml7mhUtXaRmeb0ZOMGgc6+Mc5+Me55NynE/I8FvKNp/UZL7bfNK8MFYHn/RkLtt8Mo7zyTzuXOHjfLKO84kc5xM9zif7uDx3SdbfNp+ux11Ft2QO236h7kakp6TUMdc9jGN9cpI+bfFO4JcLqWPD9Twu5omGX0vafHINv6Vpa/3ykvls8+mdTKfNp0+ytWjzOdmIpqR5dSKlQ+p9jzvfKcaxYeLJVqWtDeuXLJc2nx94PoEOPqceF6Z/ssTbfE47zmfAcT6nJ6+2zWeg4d9bbT5Dj4t1huH3MLw9ecvNHEbcfhjvWRwL5pgjkim3+Yw8zufMZPm0+ZQYfj/H94maeV6pevvAB0cZyfONTpZjW7iCDuHGtIUrPe6cZx0TM8csS+bd8nysHPNsw3++tvmMTearzeec43zOTf4mbT7jjktnfDKWl8OYkWOclywDf3/jHGNCsr61+ZyfvL/afCYm78E2nwuSv1ubz6Tjwlx4jE+GSn5v9ZdLOn9vlfxW5+NL9F7yLcq2EgNv9vYj0+/nh4TlzZRR0mLYVlE4Q3lHY49byR2YMk2v7f9af/uRnC/+O+kVe+kFjMSo49OLqMgFReE4owoVSIzRx703fgN7McYbFJa1gTdbLVbAlHMN9GYyM4gnvvVWQCV9O+SgRXKQPH94mp5D/x/nH1UUzvme84fV/zjHHjlH8r1l32l6T/cW5QQSM7/nHBNlRnih+ESjdlgVGgElaxkyLWIEE7N1jIDsSjHRC1/uh1eFJTJDfKaStRBGgXwXkjznmZzzvP/HcxYajrwjVEWGf04nMUvHsOX9aYkXvip5zqhd4p93gXdeYtiO2ymXCYkhe6x5cWzZhWSvKkwQJ/BvVZRI5jVZpyrIa4GuU06nOhUZEpa9kmy7o+/gsOy/KDul/N91LZFP3SCMHAv7a4H1/MH1nHOVN7uRKPkRac9xZN68KvZTWXVKjRxxjP8KuSP5xcWvSvyob5WO7Bk339Hv4XNUnnGmkRitY8m798SYpW1j2Kr8a51cK888w5uZnOFErCzqqByv9lOTHejir3Q+691+bjK83EQGVsaucMJ+zn5ImPigzuHv8cPHO+U+ckFjODFal6Dkqyjm6uNeavE00TvWfbmy5FmudmTseQb9oksd5e3rqctvzX8pv/v+S/nV/f9p+V11TPk5/ruZP1B+T+ryK++Yg5/JimxycPMx/nd5bz8TM8Xvxk7lt9QrP1knXYTrR35pZuvSvFynIS1WYpYuTe9dC6U50I53/V9hKsNLJK1AVckCZ2AizzrDm++PmllWYqaEWixHvZ2qBnY4b4//h/Men9YS/4pm8Bv2U4uOdr72e/0ySffLRMpUtMgo/Qt0Ll/d/v2T8pX1gbqdm+3Zz8hUg3LTCD3SaDGDgajVR1XlX+PErCxaXFq/3AyVR5+kxQoGWmwjf61dVyLHC1SW3+LOltbPjKnCWBZymCqKpSdjBFtslVtX6oW3s8xTvfWjeeazRvusV47d6Fmm0DNcM7xa3Va7Y929HQij5ukqnh41B6h4KGqepuKUUX8Vt6Om957X4lx2MChnGUPZyR6V8m5J3i3q9yF6radet6XLYej0oLdWtL2971wOzv8oB+f4cmh/CpglKmpdQllkqqL8ZDk4DuVgtJdDYb6U1IIOJeWFcNpD6NUYpOm9WZRVvu27DUetmIqPiFqXqfiwqHWmig+JWiNVvDBqjVDxgVFruIoPiFpnqPipUWuYisejFqV3ctSi9PKiFqV3UtSi9HpGrVNVvEfU+oGKd5X1HPFo1IqreDhqnSKlbfWV0rZOltK28qS0rVwpTZv8BhxXcpqwsrxFnF3UXqXX0cr3OfI+UNbxSv9F1svJM+x0pdc8y1rk5B6dMaXXLsv6J5mHlzXaMtetv/XVa+xc//32J/xe8t4wMXFpm00K2U9K3FJ7qtCk5al0ymW/Tu99crHqxR24yL8Du+s7cFKHdvTC9na0Mny9hLPlrta2ZP97WN3mZhlJm4Dfkrexx7X5uk2f6+hnbyq5WuW9Xa8Ml4ufGc/RIeZ1CHF/5xApVeEHOvkkxrS3HwX53spMM2LJmoGhsne4VWxuPFoZvszRFmDknpeyG3pp0Hsn26KCTuKC9vZ4SPhkFSlpu4MN+SJZ6niJkbiwvUdXVXKDU5Al38B09qe+HvWOZSfr/2zPBrH69kPDSG0x1bc7TDM1zyqRe9ORkGNysyzHf8d0yaX63Yu8Ly2ama3qzYC381If77ubFLXSDPJEW1uwyrTMl2PeOoiv9L51eq76+kuT37nfbMkb95ilv1d3/eM/4ri8WzaqqC35dzoBo301lT/vbBVbeqZ8sFdLTG+9n3zvdr2nyzyNlL3YXqwMX+f5DSpxvfl+bzbae2/h+av4H5P2BH59qbbnkfyOfQSt3GxHdq35UScbCUutaZGb/Xd3Eu/3lx6/j2ZyPfHrfllVqDusbOPoUUu9lFsde0ysH3GfUQu+zjQqjBpvtyzZNe/drIcsWVvn+Gm/R3xZ518cPNWzjRn07UTFe/urILVVa0PWUAb/6/dUv+J3NDyrkfz6gXFUfmNU/K9Z5OpWK8t/46lU5oyg+uWp2p7oPmMex6Lq05De9Vfe4c8z7rD01yHNXWQ+qca3RfEppTLDNNRiWAPr4SAcggHU1gkwHe4D6c8+A3mUVBwGw2gohbEwEWbAHLgaFkMNrIEGWA9bgOtR++EgHAI7YCgXwtALYjAcSmARLIMVsAoaYQNsgx3QCrthLxyGAUHyDNOhDlbDOtgJR6Ar92hf6A9lMB6mQCXcDffCw/AoPAkvQ57L9cJoGAsTYQbMgathMdRALdTDGmiA9bAFtkIL7IeDcAjMFK4ZekEMhkMJLIJlsAoaYQNsgx3QCrthLxyW+NT0MPQCscwyHEpgERyAYCrtEXSHfBgJ5bAE6mA1rINNsBmaoBl2wh7YBwPSKE+YDhUwC+bCQqiD1bAONsFmaIJm2Al7YB8cgYx0Q/WEYqgCsXJdA7WwHOphDTTAetgCW6EF9sNBOARdM/j9oD+UwRSohGWwAlZBI2yAbbADQtyUEciGPIjDYBgNpTAWJsIMmANXw/PwooQPEx5Gw1iYCDNgMdRALdTDGmiA9bAFtkIL7IeDcAhkD71eEIPhUAKLYBmsgkbYANtgB7TCbtgLh0G+iu4FMVgEByAtym8LI6EclkAdrIZ1sAmaoBl2wh7YB242dQd6QQyGQwksggOwqwtpd6XuQD6MhHJYAhvhW+jZjd8TqmAp1EAtLId6WAMNsB62wFZogf0woLuhCmECTIcKmAVzYSHUwWpYB5ugCZphJ+yBfXAEMnqQDyiGKlgKNVAL9bAGGmA9bIGt0AL74SAcgowc0oBiqIKlsAu+A/cEygl6QQyGQwksghWwChphA2yDHdAKu2EvHIauPamz0B/KYDxMgUpYBqugETbANtgBrbAb9sJhCJ7I7wHdIR9GQjksgTpYDetgMzRBM+yEPbAPjkCoF/cBZEMe9IE4DIbRUAoTYQbMgauhBmphOdTDGmiA9bAFtkIL7Ieck/hdoQAKYQJMhwqYBXNhIYyNcQ6ogVqohzXQAOuhBQ7CIXBzKXuIwXAogUWwDFZBI2yAVtgNe+Ew2Hn8btALYrAIDkCwN+UI+TASymEJ1MFqWAeboAmaYQ/sg159SAeGwwHYdTK/RV/SgHJYAhvhWyg+hXoES6EGaqEe1kADrIctsBVaYD/E4qQNJbAIDsCufqR5KufpT35hJJTDEtgI38KB06i7AzgnVMFS2AXfgX065QdhiMFwKIFFsAxWwCpohA2wDXbAgHx+O5gOFTAX6mA1rINN0ATNsBP2wRHIGEg+oAqWQg3UQj2sgQZYD1tgK7TAQTgEGQVcB1TBUtgF34E7iLKHGAyHElgEy2AVNMIG2AY7oBV2w144DBmFpAvFUAVLYRd8BxuLKENwB1NG0AtiMBxKYBEcgLQh/AaQDyOhHJbAalgHm2AzNEEz7IQ9sA+6FnPvQ38og/EwBSphASyDVdAIG2Ab7IBW2A17ITiUPEA+jIRyWAJ1sBrWQRM0w07YA/vgCASHERe6Qz6MhHJYAhvhW8g4gzKCYqiCpbAc6mENNMB62AotsB8OwiGIDKc9gTzoA3EYDKNhLEyEGTAHroYaqIV6WAMNsB62wFZogf1gjqD+ggth6AUxGA4lsAiWwQpYBY2wAbbBDtgNe+Ew5IykTkMBFMIEmA4VMAvmwkKog9WwDjbBZmiCZtgJe2Af9D2T3xOGQRmMhylQCfNhAdSUcH3QAOvBHsW1QBh6QQyGQwksghWwChphA7TCbtgr8UYTD3pBDIZDCSyCAxAcw28M3SEfRkI5LIE62ASboQmaYQ/sA/l0Pgy9IAbDoQQWwQHYdRbplpEu5MNIKIclsBG+hZ5nU2+gCpZCDdTCcqiHBlgPW2ArtMB+CI/lnDAcSmARHIBd55D2OM43nvNBOSyBjfAtHDiP803gfLAUdsF3YJ/P9UAYekEMhkMJLIJlsAJWQSNsgx0SbiJhYBEcgF0XcK4LOe8Uzgsb4Vs4MJVj0zjvdM4Lu+A72Hgpx0G2GghDDEpgERyAtMsoP8iHclgCdbAa1sGEcuoi1MFqWAebYDM0wU7ImEk5QzFUwVKoheVQD2ugAdbDFtgKLXAQDkFGBfGhGKpgKeyC78C+nLxDGHpBDIZDCSyCZbACVkEjbIBtsANaYTfshcOQMYvzQDFUwVLYBd/BxtmUE4TncB6IwXAogUVwALpfQTnBSCiHJVAHq2EdbILN0ATNsBP2wD7oOZfzQhXsgu9g4zzOCQeu4rxXc16IwXAogUVwAHb9kHNXcm4YCeWwBDbCt9DzGtKGKlgKtbAc6mENNMB62AJboQX6VtFGQBmMhylQCctgBayCRtgA22AH7IVgNXUGukM+jIRyWAJ1sBrWwSbYDE3QDDthD+yDIxCcTzrQHfJhJJTDEtgI30LGtVwbFEMVLIXlUA9roAHWw1Zogf1wEA5B2gLShnwYCeWwBDbCt3DgOtJfSPpQDFWwFHbBd+Bez28CvSAGw6EEFsEqaIQNsANaYTfshbxFPGcgDoNhNJTCWJgIM2AOXA01UAvLoR7WQAOshy2wFVpgPxyEQ2DewD0BLoShF8RgOJTAIlgGK2AVNMIG2AY7oBV2w144LGktJi0IQy+IwXAogUVwAII3Up7QHfJhJJTDEqiD1bAONkMTNMNO2AP7YMASnm1QCBNgOlTALJgLC6EOVsM62ASboQmaYSfsgX2QcRO/GRRDFdRALSyHelgDDbAetsBWaIH90HcpdR6GQRmMhylQCfNhASyDFbAKGmEb7IBW2A174bCkcQtxYAF0rSFtGAbjYQpUwnxYAKtgA7TCbtgLh2HGrYzT4Tl4H7rWkg70h2FQBlOgEubDAlgGjbABtsEOaIXdsBcOQ/A2fi/oDvkwEsphCdTBalgHm2AzNEEz7IQ9sA+OQGQZfSfIgzgMhtEwEWbAYqiBWlgO9bAG5Lus9bAFtkIL7IeDcAgG3E49gOlwHzwOz8A78C70XU4ZwDAog/EwBSphPiyAZbAKGmEDbIMd0Aq7YS8chrQfUwYwEsphCdTBOtgETdAMO2EP7IMj0P0O4sFIKIclsBG+hZ4/of5BFSyFGqiF5VAPa6AB1sMW2AotsB8OwiHIW0E7AXEYDKNhLEyEGTAHFkMN1EI9rIEGWA9b4SAcAvtO7mEIQy+IwXAogUWwDFbBNmiF3bAXBtRxX0IhTIDpUAGzYC7UwWpYB5tgMzRBMxyBrnfxW0F/KIPxMAUq4Q64G+6Fh+FReBJelvD1/LZQBuNhCsyHBbAMVkEjbIBtsANaYS8chuBKflfIh5FQDkugDlbDOtgETdAMO2EP7IMj0P1u4kE5LIGN8C0U38NvCkuhBmqhHtZAA6yHLbAVWmA/HIRDkH8vaUI5LIGN8C0c+Cnp3ke6sBR2wXdg/ozfDVwIQwyGQwksgmWwAlZBI2yAbbADWmE37IW8VdQjGA1jYSLMgDmwGGqgFuphDTTAetgKB+EQmD8nH9ALYjAcSmARLINVsA1aYTfslfD3k2/oBTEYDiWwCA5A9wcoDyiH1bAJNkMTNMMeGLCaugcTYDpUwCyYC3WwGtbBJmiCZtgDRyDjF9yHUAxVsBRqoBaWQz00wFY4CIeg6xrqK/SHMhgPU2ABLIMVsAoaYQNsg1bYDXsh9CBtImRDHvSBOIyGUhgLE2EGXA33w3PwPLwIZQ2cE+bDAlgGK2AVNMIGaIXdsBcOQ/Ah6jp0h3wYCeWwBOpgNayDTbAZmqAZdsIe2CdxHyYujIRyWAIb4Vvo+QhlCFWwFGqgFpZDPayBBlgPW2ArtMB+OAiHoPujpA8joRyWwEb4Fg48xjke5xxQBUthF3wH5hPcA+BCGHpBDIZDCSyCZbACVkEjbIBtsANaYTfshfwnOTcsgY3wLRx4inM9zXmf4bywC76Djc9yHOznODeEIQbDoQQWwQEI/oqyh+6QDyOhHJZAHayGdbAZmqAZdsLoRuoALIYaqIXlUA9roAHWw1Y4CIfAXEt+wIUw9IIYDIcSWATLYBVsg1bYDXsl3vPEgzD0ghgMhxJYBAcg7QXyD+WwGjbBZmiCZtgD4ReJDzEYDiWwCA7Arpcoh5eJD0tgIxT/muuDWlgO9bAGGmArDFjHvQ3ToQ5WwzrYBJuhCZphDxyBjN9QV6AYqmAp1EAtLId6WAMNsBUOwiHIeIV4UAxVsBR2wXfg/pbrghgMhxJYBdugFXbDXui6nrYB+kMZjIcpMB8WwDJYAaugETbANmiF3bAXgr+jnKE75MNIKIclsBo2wWZogmbYA0cgsoE2BfKgD8RhNJTCWJgIM2AO1EAtLId6WAMNsB62wiHIeZWyhwIohAkwHSpgFsyF+zfSLsGLkPN7wkIhVMAsmAsL4RXI2cRxKIQJMB0qYBbMhYVQB5tgMzRBM+yEPbAPjkDX1yhjGAZlMB7mwwLI2UyeoQAKYQJMhwqYBXNhIdTBalgHm6AJmmEn7IF9cAR6/oH6AFWwFGqgFpZDPayBBlgPW2ArtMB+OAiHoOsW8gv9YRiUwXiYApUwHxbAMlgBq6ARNsA22AGtsBv2QuR1fmfIgzgMhtFQCmNhIsyAOXA1LIbn4H34EnKaKCMogEKYANOhAmbBXFgIdbAa1sEmaIJm2Al7YB8cgYw3KCOogqVQA7VQD2ugAdbDFtgKLbAfDsIhifsmcWEp7ILvwHyL9ghcCEMMhkMJLIJlsAJWQSNsgG2wA1phN+yFw9B1K+UP/WEYlMEUmA8LYBk0wgbYBq2wG/ZC8G3uRegO+TASymEJrIZNsBmaoBl2wh44Annb+H1gNEyEGTAHFkMN1MJyqIc10ADrYSschEMw4I/8TlAIE2A6VMAsmAv3wePwDLwJ78C7MKCZeFAIE2A6VMAsmAsLoQ5WwzrYBJuhCZphJ+yBfXAEev6J3wmqYCnUQC0sh3pYAw2wHrbAVmiB/XAQDkHPd0gDqmAp7ILvwPwzvzXIRqJh6AUxGA4lsAiWwQpYBY2wAbbBDmiF3bAXDkPVu6QPu+A72Pgez2mw3+ccEIYYlMAiOADBD/idoTvkw0gohyVQB6thHWyCzdAEzbAT9sA+6NtCHYNhUAbjYQrMhwWwDFbAKmiEDbANWmE37IXDkPYX8gH5MBLKYQmshk2wGZqgGfbAEUjbThzIh5FQDktgI3wLxR/ym0EtLId6WAMNsBUOwiHI20F9hVIYCxNhBsyBxVADtbAc6mENNMB62AoH4RDYH1HWEIZeEIPhUAKLYBmsgm3QCrthLwzYSb2FQpgA06ECZsFcqIPVsA42wWZogmbYA0eg68f8FtAfymA8TIH5sADugLvhXngYHoUnxX8X/nAvPAyPwpPwMmyH0Ce0vZANedAH4jAYRkMpjIWJMAeuhsVwPzwPL0KolTQgG/KgD8RhMIyGsTARZsAcuBoWQw3UwnKohwZYD1tgK7TAfjgIhyDnU8oRCmE6VMAsmAuvQGg3+YBsyIM4DIbRMBYmwgyYA1fDYqiBWqiHNdAA62ELbIUW2A8H4RCYn1EPwIUw9IIYDIcSWATLYAWsgkbYANtgB7TCbtgLhyFnD/UDCqAQJsB0qIC5UAerYR1sgs3QBM2wB45A18+pG9AfhkEZjIcpMB8WwN1wLzwMj8KT8DJE9lJekAd9IA6DYTSUwliYCDNgDlwNi6EGamE51MMaaID1sAW2Qgvsh4NwCMwvKDtwIQwxGA4lsAiWwQpYBY2wAbbBDmiF3bAXDks6X5IOhCEGJbAIDkDwr7Qd0B3yYSSUwxKog9WwDjbBZmiCZtgJe2Af5Ozjd4ECKIQJMB0qYBbMhTpYDetgE2yGJmiGPXAEMr7iGQHFUAVLoQZqYTnUwxpogK1wEA5B1/38ptAfhkEZjIcpUAnzYQEsgxWwChphA2yDHdAKu2EvRP7Gbwx9IA6DYTSUwliYCDNgDlwNi+E5eB5ehPfhvgM8l+EZeAXehHfgXej6NfmF/jAMymA8TIFKmA8L4A64G+6Fh+FReBK2Q9eDpAH9YRiUwRSohPmwAJbBClgFjbABtsEOaIXdsBcOQ+gbrhuyIQ/iMBpKYSxMhBkwBxbD/fAcPA8vQtdD5Af6wzAog/EwBSphPiyAZbACVkEjbIBtsANaYTfshcMQ/Dt1E7pDPoyEclgCdbAa1sEm2AxN0Aw7YQ/sgyMQOsy1QTbkQR+Iw2AYDaUwFibCDJgDi6EGamE51MMaaID1sBUOwiHI+Qf1HwqgECbAdKiAWTAXFsJ98Dg8A6/AO/Au3P8tZQnPw4vwPnwJOf8kXSiAQpgA06ECZsFcWAj3wePwDLwCb8I78C7kHCENKIBCmADToQJmwVxYCHWwGtbBJtgMTdAMO2EP7IOu/+J3hv4wDMpgPEyBSpgPC+AOuBvuhYfhUXgSXobtkFyTOwZOcJQaiRwBXdCz4Sn0R+ER+BDeh/dgmaXUzbACZsFMuBSmwR9TlJqHvAIOBUkb+Tv8hiJ/izwXeRaMh90cb4VT0X8A/eAFwpyCfB7ZF9mIPB05AE6D/vAifgOR+fAn4jfDNngHLiN/58E4GA2j4EwohZ5c00bkC7AWnoQn4DH4JXwCH8N2+At8ADtkl0jOkw5/NZX6FHbBD8nDQeQB+DXnfRG5Fp6CMRx7HDkKuR75G3gZXoVVhL0PatCXwimEuV724Edei8xD/gS5DG6FfrjrkCtgAfHmwzWwEKbiNxkihEkgs5CTxHYfMh0uR6+AclPWXfOb4jdNduNHXoGcA7PgAtKaCBNgPMzF70LkJMjk+r8k/F74MWVwG4gtiDvhbfzegiaYg/tyKIfp0IzfVci58HfSeQX3b+DX8BK8i18px0ZDCYyEDfifgVyPHIc8B86G8+Azwn8Kd5KfBTAfLgVZaV8O58I5cDacBSfyW09Ajod3QHbvlV2DN8Bv4PfQCL+CZ+FpsXdCnBeRz0Mr7ILzKYvxUAJDQawZfOsiyUsP9K6QAbtd+YqLeMhcZC84AfoIhM0Dup7qDxxnuKU2IRlaqleRPHYVXStFl1G9gZvHk+IRqP4TUOpf8C2YxP8Ffvdy/D7kXcgV8BT6I3A/utiO+BmyESmGc56GjcT9LayDtbg3IzdBFfo1UEX4H4qOvBL5Q+RVMBfkW6Qb4HpYiHsB8jpkNXI+8kfIm+BGWIT7J6R7ByyHZXAL/rcib5b8IutgBdTDL1Lkmy7qFPJ26Cr2RSATcmCe1Cmpw7CfMtwjZSu71uI+hPwa1lEmZ+IeAcNgCPwIv5c49gI8A2fh9yRyNHID8rcSDzbC/YT9GeRyLAa9oCdMkd8WeTHyZsLdBHHci5F9kQvlN0XegVwOt8EPcN+FvBOuI961UA3XQyH16GToDangQgDCsId4n8BOEHuG+5BfSBtAGSyHWqiD1/HbApthk9yPhH0V+bm0fcit8CbMJmwFXCZtI+6rkVfCYcI1cL6fw8/gx9KOw61QB1WyiyLMhT7cBwuR18JkuFh2toZJcBLHzkf2Qs6Q3cngEpgJf5a2Fv+3kbIr9zD0ofAq+u/gt7BJwlIfZlFfpiAvhokwA/d45HRXdlMj/9SRS6EAfRJ+p0o45CnI85BnIoeB2GdJ4D6XsGPhLBgPQfwNKOLYvxXPCuRpEMFP9oZMhTNwO8hiZHdkV0N2BOb6iX8S9IQ49AXb1TYnxHDOd1zTt/ChfAuD+10luyppuxQOchfyI/nuSe5tm/YTdsPn+O1CfoY8iDwAX8EhW9vX2OZouxtbkW/C67DZ0TYbxA7GB462P/G+o+06/BnZ7Gi7FWKTROyO7HC0TY/tEpZ0G2CNpG9r2xKrbG1X5EnkE/AYPGJrWx6/RD4FKdQbCwyYSH0+Dw5zLYfgaxiNe7gpe/gr9U/cpcgh1K9d6B9CC6TizsFfrMKIfas9+KXL8xPZGxmDE+V+Ilxv+B3+v4WX4D1pq5B/Qu7k93gd/X1pu8QP+Xuk2LRhiKYY4qo3cdN9Vn8zvM0V1L+JdwQs9J9w7A5YDstgFf63Shsq7RLyHuQa4q2Gn+L+OfIe5E+RK5F18Ev0J+ExeAC37Kn2c+SvkM9KfkjjVfgdvALPSzuPfA2ek/ZH+gPwAPwc7oM10Fuep8ib4SZpnyS/yOXQnWNdQPZgnYn7Mpgq6RDmIuQjyKuQc+WelzaDsvwMrkE/jPxG+h2EGYy7CAZJn0nOg98A5BLpdyFvQJYgR8Jw6adBDX7PE/9XUIb7aWQp8nfIV+D38ABhfg5ncD8PhQLIh9NAds3Ilf4W9JA2j7p4irQrYIEB/yK9AP7/kLqGTMcvBA5kwUf474Dt0AJi8/U95D+ln4f8B/Jz5GfwKeyC7/D7CvlXaZspt9vhLniI9Ao5xwPIVTAAvT/8BH053AZ3Sfss36tDDKpxXwM/hCul/cbveuR10q9EHwViQXckcgScASWwDb+tIW176DVH29rZ5Gh7KmL7R+y3bHS0fZ9XHW3j5neOts8j9m/EhtDvcf+Q+/BquNLWtnDEvs7Ljra18xJyLvIF5FpH2+e5QWn7O7Lv8G8cbStmnaPtxEwjjUtgClwMl8J0W9sNEtsyDznaplKDo23SrEGulrbI0fv6iv0csXf0hKP3+H3c0faNHkFerrSNosuk/ZExBOmOgDNgKAy2td2Y0WLXD86EMba2qSTfC9/k6G+G5bv+G+S5A9c6+tviZY7+vvg2R39jXIOUb+3lO9cS+Imj7d78GBkhzTBk2Np+T6qt9yB2bf3NcndkN+hii20q2iboYWv7S/xc6jzSGAdj4SxH24ya4mibTxchJ8lzz9Hfl5c72sbPDEfbD5qGfJ969q48c2Gbpb97FntHH6N/BB9Ci6W/U/8U2Qq7ZJxEOzIHLocKKIdZtB+XQwXMxj0NLpHnJVwM59OuTObYRfJslGel+CEvdWW3ULE0TXgoJ9wMeR7iPw7OgbNhAH6lyP7IwYQrhIFwoRxDXoAUK2jnI0uQI2E4DJVzSvuPHAXjiH8OnA3nQX95TkM/eU7Lc5Ly7YM8gsxF/gMpdtgGywe2cl4Jg1qAPB3EKlu6nEv60vJ8R/ZAdoMucDLn6A250CsgO75zLuQp8A9+g7/DN3AAXpBnK7JRnne2tq8UcLV9Lwv5hvK2rlb/Icy/YIc8MyGM3wfyfTryz1KPkLuRrfJbQhfcfyW9L2APyDfxn4qO/Ab5NfxN6hVtUCq44EhbByHZ3BmOSp8E/gVDabNs/EyYIONJ/P4mzzc5j/wOHN8rZYr8B/Lv8A2MkfEljIQz4Ah+ZdLflecyYT+QZ6b0TWS8ASn4/RHpIrciAzIeQX4MH8F2yMCvm4wT4XP5PeSZ4speDvSHZIwq41XCnAyN+D8Hz8A2yv8pKVvk49JPQr4OG9DXwyvwa+kX4Pei5Am5i9/uI2jC/RfkFnnuI19Dfon8HN6S/ob04zjfUeJ8B89STs/AL+FX8Bg8Cg9Dg/SNCfsU8gn4KdwLd0M9/F7Gj8iNyNXI+2EVPAgncy/2gSXoN8pzEa6XZx5hFyDXS38e+QpyGbJWnpMy3oBX8VshzxzoQRrdIBtOgAR+k6QfBQ8R7jzJJ/Jc6QNIPqACvRxmwDTJO35T5NqQVyOvhCvgb5T/PtgLVfIMRP5dxvvU3+HS34YMeZbCIPSBcDoMlmcrfingyDMOd0z68HACiMXmOLIvmOgGHJV+lNRN8QvpRvLfnDPIsSNIG5khcSEFIjAEv8HS70QfhCyAfGm75XmC3/1wKvoP5HzQF06H02AFx+6A26Fe+g3S9kq7DrdQjjPga/IzAjkMyqT9xL0T4uhrydPbUrfhTanr0q8hnRzpDyPF4mmGzDlRXp/I+JDjzyGfkPkbuBt3PfxI5lmgN+ndjqyVuR7pa8m8CFTBJfhNgYtkngTChL1A5gGQM5GXmbIDPO2j/M4wFspgNn7nSx2A7vL7k5/VUudgIdwKU2ESvMHxg4QrRh8CRTAI1uFfgHwZOQp5JgyHsfAJ4T+WeSGudSyUwSvwHDwDO6VfJfVE+uswKCgWYag/IHYce8q8BX49YQf3ndiU/KPMIXAf7kF+Coe4B7+G/fBPeED6y1BPmLuQdyKfQDbAy9KPlz4wiCXL9cjfwMOEqcQtNjIr0ecir0bORs5DirXM62SOAa7FXSNzCfAjuAmW4r8YuQT5Y+TtUAt3ShjCL5X2jvIIggVh2MG1vQfvyJyXjJuRL3KdjyIfhtXSjkr/XNpP5LPIezm+Uubc5H6TuQdpB2VMLWMX5DxkDvIW5I3wYwkj9yxcCUHKuoFz/0Ke94T7GJai3wiL4A+4X5P2CC7BPQUuhgvhG+LXEv9qmAcXwYUwEaaB2Jh6Hf4AYp331/ASrIdyymUOZZGQZ7mMl6VPgHsqDELvD3GYQDmdIeNfGMOxkVAGAdwmHOG2H0gYsaQ6wNW2nNIMsYHNdROuC0QgG3cMeSKMcbWdSdnY5TXEvx1ti/GfyPeUtrHpcmwnz8gd8D58gt87yJ3IvTI+Fj/YDzHCnuRqW4tvO9rm5VuOtsfZhPwDPKK0ncJ3HW338k/InxH3PrgX7oa7bG0XcYWtbTE+hHwQVsPPbW3f8HHko/JsJ/5e2CN9Qn7Tc6EQTof+cJD8jBA/fiMXKdaUZHOMHdKfoSz+gozIGJfjJ8Lb+L0Bv8F/k9wXyA3I5+X5i/wAvoDDlN83cEDqMu6fSP2WsSvydqTYja1F3iLlgX43UqzHPg6/Js5L8AI0yrMXfka9Oom6dIvUO+mPoLsQkPl6qXNwMewkry3wLnwJL8mclbQzcDr0h8X4PcaxR+AhWCNjQGiEn3LsHhlXUvdOlDYXjsp4DL6V56v0f5F/gffhz+JP+N3y/OTYTbAY1hDvp3AP3AI/giVwBcyBWVAhY0sZByH/BMPRm5Cyc61YNrwTruU3nG9rO6C1StsqFRucGwg7D/+5MAeusrWtVbFxKvZX58GLhJmNfN7R9jzFjqzYFr1IxkswCSba2taqWGucbGubJ2Kb7UFH2/38haPtat6PnK60zcyLZQ5HnoWEL4QCyLe1fc/TbG3LdjhyGAyBEpmTIfyvHG1DVWxyyk5hP0DK7mOnyHgPucDRdljELq3YJ73V0Xsx3SzPetIIgg2mjLvwP2rp/Zu+s/QeTrK3U6b0V2Xex9a2SLsis2GV3EfwU0fv1STd1/GOtql7Dn/KYIyj93S62NH2Xi90tF3dicg3OUcTbIHXLL0P1EarfS+oD9Dfg3fgj5Ar97al9/HaKW02/AVklzzZN68SPpG5Ter7TOr+FdTxcejnwlgog6nSN0ZORl6InE6YS2QOT8YP0BtyJQ7He0k85AnIs5BFyNNhBJQSZzSUwN/JzyE4CD+Q/jkyjtyHPFn6x2ATZxDynzJ2QD+BeD2gm7SPsod9QNsdPuxoW8GHHG2v9WvkfvjS0TZ5t8hv5Gjbqy0y5uB3+Ag+hBb4FL/3ZC5Rflt+kP9ImwP7JT/whVyHPNthIAyAM6FI5k9kTAPN0leHIH4pHBMb0GLNzoSd+B+V8RZ6LsdPgl/h9yz8Up7t0r5zLY8gm5BvSR9e5rtgHX6/R26Hv8I/pOzgIDxNXh+RPjDcAyuhDnJlrCz3P/oiuA7mw285760pshea7LRHHuW5KP0sGSfBOGlXCHM28hfI6fJ8Jc8fwXb4AL6Cl6UPJX1T6C/9T+gH3aEbdIEouJT5ScjDpPN3+Aa+lgovv4+UM+n8R/JPPh6UvrU8i5D3SnpyP0IN+s2wVNLGnSX3hMSX/hRshzegCbbAW9IPlHtcxg9wB9wg7w9gDvosmAnz4GIZ2yFLYbT0beFS/M6RMpBxm4xXyNtF8DeZ90MWytwD+oeQHxRbF5wP2RXe5fdphi/5bT6H3fA3WIXfvdKfg2dwPwGPwkPyvEL+Chr4na+Wvpr0M+BK3DfgvwgWwgKR+Fcjr0XeLH02uBFukz4c4ZfIPUP+3idPf5bniLyfQP4C7odfQp3Mh8q4S+Y1pR8OV8IJXOsS5CK4QvrVcDmsIr37YAFUwQ1wAUyE82EC/J64k2VcBgeIcwG/1csg78FnkbcJ0nYgL4LTZH5B5iPQh8EQOBOOUi3+Bf+Q+QLcqeBCCmG7BsTaOW2sq+1Nb1baVvQRfudm7tlt0CT9Hjlma3vW25EfwJ+hFU6UNsnV9qvFRvUbjrahvQX5E47fAcvl+Qa32tr+8822tlX+U+Q9UA93wpPyPELeL/0q4u+GVvgczqH88uE0aStkrIf8t/TtpD7JOAr9VXhBxu7IfVzXF7AH6nCvkP4JLIPbpJ+OrJF8I5+Ve17mBWROQOoQfi9KPeK4Qdl/x7maoQkmS98AuVZ+Q+TPpE8B90j+ZOwueZT7HXmXjOHhnzJ+J52fwQfo70rbgX4tVEufgt9zNlwOf4TN8FpI23mvljlVW9sOF3vZs2WOUp7FcIWt7ZFfCXPkuY57AoyHc21tp/xC5AWw3tG22cXe2TnwgMxl4n8q9INTbG3vvI+tbbcPknlPGADF0uck/LOOts8uNvriIDsZ9kFeJ/NSXMcR+Fbe31nalto3lrbjfcDSdtoDtreMwzNS/W9L27lPt2WXQ+qO9JNhpbRVjt5r8VxH27M+29E2x0qR64n3iowt4SV43mrfo/EN9Ndhs9w7MqeB3+8sbTv8z8hm2Aqyo6zsl3slzIXt8jsgr4EZnOhSmC3zhciz5fkKU3BfDH3Q8+Ak6CnPcTKaL89hjp0BQ+V+kr6xXDd8BX3lWYfsLXN40o/heCakB2TfVvInz29X23sXm/diK/4geXkR+TdH25//q6Ntrv9J5gfhbXgT/oLf6yKhF2n0hLHUvVPhBxCHvtJXxr8AWUB9lOU0R+Bb6cfDn2SeDrkNaUmbRZge8Dv8fitjAXiaYy8jn0S+gHxU2gzkFvgQvuIa/gp74S7qdy/pQ8lcAfq1MmeILhsh/kfmFXCPh7HwJ9x/hLfhTfgQnufcP6D+d4VsOCTzCzKnBA+Qxs9lnIr/3bASboTFsAj+StwWeB/+AJvhNXhdniWU4dMyJybjVbhMnksyRyLzWnAmjIThMAzGwCiJx3n3If8CH8BpEIEw7OJ6P4Lt8JnMF8Av4H5YKeWFfAzWUF5VyGvgh3AVzIUrCHM98jqYL/ME8uwh7GKZryT95XCbzOlQLuXIGdJ/gK8kz4S9EC6AIsiHYgiCAf+hTnyrxIIU7b08D2RMh99GeAX+wLGXkb9HbkW+IX7wLvQgbDf4EfpSWAKLpZ8tfXnkT5ELkCuRP0beDrVwC6zBbyWyTsbGlPku2AmfSvshfROuORuZJb8P+kZoJX874A4ZP8Kt8Ii0wfAgrIZfii7z0ZTFVngDniWN+2T+A1bKvAbu2+Fe6sjdcA1Uyj0vfXNxk6dKmCnjGJgBl8M5MBbKoFTaVq7hPOQ4+C357m3LTrP0/+Q+A9mz/QRpZ6WfjYzDyXA6PCP1DP7G+fbDPvgSPrf0frO7Lb0P8D+R/4BD8LWlbU8axP8Pej3x74I74W54Dr9nQKzVPgGPWtrOogznf4v+G5lngxcs5dld/RVS9uz8A3ITbIArSEf2gp0FFfA2frJH8zy4nMTOoswTyEkQQz8RBqOLXasC+Jr09sOX0tXEHQBLMgEZMv6QOXScv4GX4HnYR9qvSR2DV+U5JH0KCYN8C3KI0x3O5kL6wSkydyHPTOmTwyHDM+Opusj8H6zH/YrMIcgzGh4j7uvI1+BT8vAJ7ISeXNu/iHcEvoWj8Dpsgc2wSfqj3NfbkG/Bc6R9QObhiXeP9Mdk7gq/EXAGdOHYFzIugT9LP1XuaXhA6qbMESKvhnnSj4Qb8LseniTsLbBU5jphMiTgSxhIOFP6aJTDCGn/kb+GLTKmxZ0FN6HfCIvgOribsrtN+gMy1qJsP4QW+BhOJc10CEk7Rbp/hJ/Dz+BeaY+glnJqkDaKtJ8i3N1c+63Im6U9JM2zZVwt7QPp5SJPgp7QF36J35PwFeXzV9gLn1l6/+S/Iw/CCo7fAbdDnfQZ8HsanoTHLG/Jg3rY0jbTfs2fF6ERZhL2MpmDgKkyD4ef7FN7uaP3Zp5JnidKnxdOl/4u/AAGwb/J27+krYO/w1+li4H/SK7xJdwvwlrpw8DLHHsa+YL0DZBdCROF/mTs75RNpow9YB36SzI/RjrvwzvwMfyT8voDvCb9fsKtlHtV+vKkcaWMJ5DVcBHH9sAQ9HXSx5ExrIw90BfCe1zXO/BH+Iv0t4n7U7gbVhHuYeLeCIvg1xw/kTiPIR+GLzjfHqhFvwVkZ/nl8BR+j8MjMBl3Ai6ACdKHwE92Xr9E6olcB+kdhqGc63nkr6TdkrYO0mVOGuKc25G+NmwlzhuwBf4sfeSgarNBkjOjsw0Sy9/T/PejkzZoK/MfdXK9PaCD/n7IJ83Q+xJHVHX+Y05CpRm5Edlnucw0VDE3RRkpZ6l2m4CSqszlDCHeE0reTW8zqsLy9qY6f477VrrsSX2Na3i7Bb8fMjvtGvzjDrsG/12spEs4O3JWWcAKRC4uC1rByBVljuVEFpW5llsd/qXsZ51SHX5SZOh6p9CVPfHzAj9SleG/W7Zn/+9rkU6Fe76qmrLRmD2kIvgYR/d5vpX5bxmznYrgo/js7+TzCD5fdfCpDB/w0jspeLZRHHRolZ9ScuS6YIXzBGGryGmIHJ1M9UlzvSNuhfOcynP1zs2uykmZkCJ7Rq+S4+FDYgkkRXat1+7KDvHmx7aFJvL8ue5ohfkTa37sL6GYZ4/yG0PWPCV/s5/MaP/NnvB/s4Bv7XMlx6SfHQnLbzbGO5ZODzNdtVtxNJS2fWyYC1x5/xTw94x+grgjvHTLZIfoUWWGbVTHnnJkz+jITHFF8spM2xQ/seq43TCyPjSMSHUs39tXOpLlhZnUMUxkvrgig8os2xK/AhUyt5tm1oem6cWTMMn4eq9uvSf2i+RF1kKIHc6hlqXi4crwe4bsmy2S39x4PVwdltmXkLqdmBHfHolcx4bvvY6nv+c6nj7mOgq+5zqe/p7rePqY6yjwr6PguOvYSl66/39xHdnq6NGjP8r0rcXyzHkv4P/Wven/z1M/sdrtCkVfCHS6pw0/1vszgp7W0eZw/MWknd+Vnezgfjgj6NujvbOT/651STu193TyP/hS0v/eTv6TtybtAt/t2QVO+n+9Lum/opP/nk+S/nWd/C9ssy98Vyf/K/+Y9P9pmw1tL59+/i+M1VvhDv673w74/vd5/rZfOp/N0La+pcwsFTkwNf8eq6tx9OglA+utSwbeZ03Nv7OTPeav/PSnGSs6+R+akbTT3Dn8d23h6zr5W5cl/e9qs5Et/1J9/0uM+k7ho77/dGNlJ/+ctnTu7uSfe1kyP/d08o+3+d/byf/0tnR+2ik/g9vyc5/n7/r31MjL9H7w3FOGo3Kzcuf3ie0zaHuMCvPXdnVsUSiCfpKRZ0bM3GuLCnJU7rVre7dY1tGIXRYgxkVFiXRVFjDssqBjjg0G7fODAavFto341y2macT3ZBkhv3374WXajlWe+p2KGGWma+TmbbdSzMaC3Fu328gxVfm/tmJWZVhmGSJmZVjeBoSstfdEsteOyb2taNIJnMk1I8Eyh7jXFy3MUGOdQHDQ2Q599mBKZf42q8pqCQaN+AE5t+Qy/lkW9cLx7qcnL9P2nipL6txVX0ZKKsN3ua5Yg49U5i9w5ZojVsQeQjfZODluGmeVBQ07d05utyI6DUZffMoK6BZVh98QmwpGJFpmc7z0HjvVzu1yTyAtIO1Egh7gkL7SMvipm3fzGJf0K5w0s9gKevHlGVkd+4PzDk+jLEe0P3k2BOT9iW4XDl2m7WlHAk65U+3UGPcYjy4IypvMNG/OJaq0zQMZmMp7V+eAa0RUhXm+GhRrUXnmDJ5Rt7umilq9VKRPJFBsrGecvVjNj+0IzSSPxcGo796JW56qQzyrutVh6cKGgpWxlW4FIW48JsaN3xPjR27Qs897txdjSYcYJ/puHeOk4KX0AGoIHeLpWyuS5+StIlMqw7eJDFVeco87f1VFcGGHVMJKu489b0xyalUE5x8Tdv5/C2tXBCuPuZ7K7wlbH9LXc693PTd0iJHtu7+/zIqDPJW6xqmfxmxjmDHOmB63tXR6O7uNl0xyZzpZynjSeON6Z4tndyLLyjOf6WQBZ1IHCzgzQ990soDTxbOAk3xO3FLeue+XbFM3PJ9sy3/eqS3f+EXS//5O/qdayWfFA538k235pPDqTv6ZbbbOf2FpO3UB78ht5CeskvYupkZ+bk3tcr81NfoLa2r2aqteWfZUzpChgn7b8zPCy/vOyIE8Q/coDZWYtMaaH/7I70V+fkxvckSH3uTHxvzwh1Iu9kn2rzxbFJ4lNrub+h5//NaS+vzwdu/I/FhjaJSKZ39fCoPslGPDbawON8g9zx1q+y3tBvIu7y8TsTWW9BEtsU5IvQh7ttN/ZSSfcVIum8v1vZy0A5K0oDotvMZriwN++/gG4eR9bSJfp2kfk+ZQ7nixLHpySGy6SH5l/aPYQ0n6JQa2xfSsFeZ26ivsa3tmP9jpGby9POj7N3Tyr9ubDP94J/8rXk76P+H5R6iF0mZ9TDoyF+7sShiPWwnzQSthPWEl7AZrRGauKs4KqETgcStuJQJPUKffNwLcM7fPWXv4jCBP7GCec4vXd8LXrZlXlf8n4/aU4ixbOdVx07l2RPh0P4UHvRQaOqRQHwyGE85DljwvHNqWwoUh1dHdEnSO/tfU55P6grzAOCOR8pDlTHFynFOd4c55C4PvOq7KCqRw1XJtZ83UdleGctdmuUNd/jp5QWJVP2Ql5nO113K1tVztbQ2WUy6x9Rxbssw++zJ5zzzcuT/W1k97pJP/zFeS4R/t5H/BzGT4xzz/NKXdF+P/C7+OBcWSTlax66ihKWIJyDB5dkWKqRVDU+lHhYtNse7DkWD72KHYFJtIUkbv87wO8RyUMhplOd2Tvqli/0f79Yj3LqYe51ly5HUpY3ttdk2phHLFGhqhxgScYcccHyXHU8SuEsejtnPGtCsesqbNfdyaNu9Ba9qVT1jTrpJf9T1JwxBJWPrkA0NiN/L2rKkzH/WOhvyjqd7R09uOPmz55zeS19Ax7mOWf3YjeS0d4z7i95V0KS+jLONt92siRi7D/MoxcsqdkIiRW+6gRIwccwckYg3IBmtS7FFrKr/WpNjDyIeRjyEfQz6CfMS37yNtx09oPx3vN3yaNn6vY3QYW8i/+2bqvmzkQIGVpibFnrJ2GJbFaMYaFOYJE+YJozrWiQu3JuvKU53qymmbk/6/7OS/t20M8HQn/9lt/s987xhgUvhZK2mLSP6tP1+PVyfFfmlNyn3GWhvObLNTdM7HAW8NfLudo0m5T3s23aQ1yzECXeUpJ/qk3Gfb/OVJp/y5Cv1MWT2zvV9vSL+ePE+NPMNT5Zc8VZ7iCfNsp/7vczOT/eKn/d9U5/WlmXr8PCn2rPWhUr22c2hS7lMW40OrMTw1JqElnsGZX5mpn0vV3qqLNJXr2y96zqowGqlHf3O05c1xFJCMwCu8I8+3H8nrfOSF9iMFnY+82H5kdOcja9uPTOp85KX2IxXJIxnempsUci/zOtKHzPVkite3T+VJdYYns7z1RqmqiwqSqyjE4DQYBmdDwv/dpTRfpRwk3Z5qAmPgdP85NMF7thk+0geRMBXqV+QrkKq8MKmmhJH3iFI//kA6Y7y6MMHIMVYaEbMqf78TNuepRivPwM8cb4vFyv1OrjWPcswz8bNeDkb6iF+BPc98wcqz8LMnOJEi8RsTmGe9aOXZ+AV+ZkTKxC8RnGevtfIC+AUvcCKTxW+2My/wknVyUFatpql55DE5JpLf+k8z/f5Tfppn11fsAcqU+gf4P+Pl9w8qdyb3nVkVE5uzkazq/CNOV0o+zzybWv0s/fiIVWoFraKB56gWyzBKjaDR37hcyTcc1lEJPZiWxhgYL67O/4cz2PT0ghbbMiRWZayHna+MUfF+hDY5cjLSQOb69v3sU+xk2LpBlbEuOnSkOv+fyXTTqksOOTMtTw92ON9LlWF5QyJ9pgzuqkbP1lmxpdv8pO3APGuj9CJsOVMkUDX5c+vCRGXsiNVbviYzU71vSuU7bvmOX+Za5T26vAOUtciyVlXWJcuaPVm7KvMy8r5Zvtc5RenvV/J8P/m+RdZyZSm9PkxbSlZqQkXQW9PrNDt/ct6JWEUvbFeldooVCVQEn/NquaxHLw0Gnahzooq6OerUoKwZ7afWKydctMClN/6OdU4gaPdTL6j+9tvesedUaTBk1c2R8roa9+PUzUarn3pY4tQ6qiVoj6qb3U/dTwxZPRV35HjcjgZiXvw61TnlZYSTt8LxtI7pxgMSS1ZE9VPXqWiwhyqaJbHe9GNdRSz51jJ+QqdY2Y5RoV6y4mEdO55WoZ4X6crZJc0XvTTj44pqg5LTmXWz42f1tx/9npT8FMJ+iqT0gpeSuNe2XU+8r58S1xyP9bd//v9FSn7e/JTk/abYyOtiT9f12+in4kdlzCofXkhbIGtv5bsyWecgaw5kfZ7cT/ICWtb01fr1SPrN6W3HTK9uyDFH6TUHx4ZP9euNPuZ431RJnBOU/s6qY9jkmkH5HivTj5fZFjf4X+Od8D3x/n+NE/af5N0vD3rvaMWuYamZbhQNWEG/6w4letR60CoaEBY9Y1BBmmrJyJAwGdImnO654l/pONd4YaJ2rVU42qa2XeGtHYqYXZ1a63eTW1KIl5GeccuXDwSckMx6RGYUtaarUoe4N6SITCk82+sFrol/Pqg1T0UzVlsF+0KKWEbRFzkiU4omdFWRjMjMol5hRicZAdo891ErYNQOvDOrMpZtn6RzdIA0Tl7bT8eMcS298E8x5BxFZ7vqzkUS9i5lfBEPDxqSqlpcnTe5pr8p48fxAKkcjYQ5/rGxpp9aiN5PXXs0M0PKTtrkgLqHMpP3ZC0qxZRSc43BscuMSKy3uc+ghbBSaSHclHG2aUkNbElJMeKHq2OHpX2jLZOvGaTNC1JPf+/kqHiKjPy1Dd7fO7Iupn2kTTpGNPCAVXTOySq3tuicPC/laPB+q2BWT08vSHT3pD+isvuEe5oicwKXqupYSegssQDsjdW9fLRUhq8Se4h2sf0v5Y/ZOf5b51wVOVQadFMGXWyrFpvyCrhG0dRmhUw5NXBYtdlzpR8uKWn/g5388wJ/oA8UsQPcyymGPAHmBmTW5ER82uY3gpWxV5wrVbw53fBjBk8J/l8x48RMDVbm/8650om/8L9iHukUszL2GznX/f9XqE0S6vb/11y8Ri76qaqj/99cQfLaN3KmfmrS/4x7bO7We3GKj0q5R7pUxjY4l+DOPxr5uiC7m1pppNiV4XUOo4lAccD2LGqOYPRQH7BJ6/HQ2EBaoDL2KnEyU9p/q7bz84z1Ne+ZKC/T5Rm62e8beR9QKf3N/jKlv9WV72VHK71GQcLIGi+x3XmP174Eve/vU/n/jSfDeo8C+nMB+pI7Tf48aPBnvfy5WZyy/t717az+ZFbQW2cu7ZFYOO6dJ/dUqR2wisoGqaHGQGpn0CgNBoKlVsAaVMioPCtq1VpFgx01Lmgqz1682z8o7Xqcnol9NJK1w1KZxZarotYyq2CwrYqNNPoCIeXfk9x33ewhnNEoi78l73el/U72Kzr2J5L9CH+J2veS5rUQSv2R61jjXUcpI7q1D0kPrXfWPloLXA9vN01TX1nErgg0WqXBFFV05Qw1lOdWSzBklIZSQlHazqLFYfWhE+o1zjGsFscydrjoruF4fbEr46X9Q7JWD+3M6ou+dXJfSAu0OFI6KUFpz65Sku7gK6KeXLtwezBo9p65z+jgqpA8GIvjJ7XXgaiz0tLnC0o+guNCuh0jVFpLMHg0ks35nBbXMiSUcaVxa/whfXbZX0c+/vxffbKOfbFinx900Iv9Z26xV6f0iGnq7KD3PUCF+q0dYUxTNPMEVWG9aq2kJqztU2ZaNnXBuGVQdewWf07yR6EClWZWxhbLO0zlWeP9rDIs65ll/rwydoaMqq2oPVANGuPQDp8fyvVmzvxSME+RTwy8c9/MuYd5d0COuoxx+QUh3Ut/x3uOP63afd60otT13uokxgyvWhGjwnzFPo9hSlej1pKceXP3kfMYtkRiFearVm7vovxM+Y76aJllenmOkvfzLL8O/639XVvD7O+fQ73gxeQc13Zvjis57/fYbD3eScQ+JN2oW8BooIw0szqU6dOEke8wKmNhd7Zne9qi7xvJikwqys1TEmu2CplrI8P4PRMXfmiVKcvUYfxjVmM0MelDK7dPESVYRndIH/XKemfEkHs+mc9ZHyfz+aH//kwf+SSZT/JfGZbdPkL0RUyl54wM72n7OWHK5ZmoPuCZKDsdRYzE85y3d8Q2zioqGqXKgmYg0m1oMKpy3Bmq9/U9zZaUttlG4zzDsWmxQzc7xsr4KTnuZSoytPfPCRPqGEZa0E/FOn1HP6cy/Fknv8gpnq+klmI81BIIGPGNlWFZjSu2mmU3mCx6Q7StviseSKf8F1LXTpEtj9S5XJO0nXJlk71ykHJJMI6f1vbbFczRfTn5rU2uepxRFXvPyVfTYlJG22XFgZKykre3a8NSU3rzO03jl87wUpM0zphz/O9/nq2MjvOspXOC/jvZHd58idQ2ue/Owf9NqRfhE9x0foU841zKvVms+ZpaI1eW1iyVZ2vNVrmBSNC4ItK9aPIZss+G483qFVSGv3RSlJRjigqFdoRCvaSc0VMv2rHDGprG0yo11dyRlmqdmrZcWuweLW7IqIz92blFxaMfutIn+rNTq3b42q0q7m5Po+6tEJf3XYnjGPE/VIbfkbnvQO5FxYxPxGX6rmmey/JdCc9l+67zVDJeaSAQLLztrLaY4vbjOaWOE2y8LjKk8Lqi/3E8yvN1yHVcc15e4BzDT9c75sdxS103GSelNCUl6OckxDgnWHXxm851q6ryT3LTA1mBCHgLy5XeuyHkP1tS/DmPdfxGp3u/UQ95e0cf11Zyx1XFuuOuDMu3hSFDnjbyK8r7Pblbigq7qbKAaRcHwkp+BZmXzu1WuJA8k08jKCU5TqS8F/1S7t/kPNlnnK+P6jhPlmN8aiXnxi7K3YF+uaeLTfbK2DRPvybcxTXFFrwfrn3ezPLr6Zdz9NxcVSzDDavp5g7qcBf/PcOhOXp+g6e2WmCc4NI2GguNXKRrZispqbC5wMgRf+sie4dVbNOOhz+S0rXjgcrwTk+7KMCRgBz5wKsDcqTF02SG1fZm5itjJ7rl0jfTc/XO7deLTxVa5NtIj0jIuKroxnmqLM1Ilfraj9ZIdCnBNBVKX3vn0HT6baGQEb8w0mvQV2lKVpQ8pUIpkRw/jBsvG5Y+WvmujAXG2062CmUW/adYDfkdpV8YGTDki6CMUv7z/M64aews3BBQUbGfbEXDjNz4KczMLDX4b9lqaDiiVkZSM8t4DBZHCBXxQkW4rznSkpnJiKw4HFSRzPMyjdR4KJmDSE7cjmScl2Gkcr8Z8VUZPKl0e7PiiqC3v0plOMfNkF/zE0rM0GUpT0tdlqJd1MoRU5eltHi6LHXb975h8ES4fZCU3EgZyeAj9udvLxWfCWhSE0k/EDkc6RZxjaFF5wxVZaFAylBGIPF80aStCHmlRE82de1VQ1MpV9c14rmRnoPe0uV6u/wq3f0wwXi2r6VJnc/k1yjcwbWnnZcWSIkHk6Ei3b2RT1MG95GeaT3CNc/y+ma5txSFL1ZlhqvKTFcNZUwfHyetFVdj7jBNr7UyvOt5W1otOxIYMiagzgu4Kj7kogW0YLYtswzmDtuyTrVlPiF+aottct+9JeGDBbP66NCxDxkNVoa3er6DZoXUDs+9zQ+VpUOlb5cxI/dfZfiP/hHbO+L1CH6Z4fXHdbuQp9rnDAJ+P6FkbtAb50tZ2zInbETMokia7C9gFlsBJSVsKW/Fw9+T7/SkDkwkXi+vPIbadJUJ9zktU8goNrqgf+LpInnmmINyU73fSN5XVsa+wC8SziRO8rkyY27yPd0Hbc96+Xf53KD3fEmEW+hLKFP3V3T7ciXHZC44kd9Cv0l6KlWx70hZ3JMGvmdJn6LdN0r/0aAdOuo9C0eQSmH4n0cTBS2WzPPY/hmXzvXfhVlckSlXJKGHytXF9jpR9GLleFcQVREzbkmpyN4BMkskZVpP/ALvOWy4AS+mtLGZRiRr0qT3vNBFuX1UYhJXY8rvHZG2zox4/aEuqozfUcoynlbm/c5eedpDGc9VlSi3i6xNMeJ/9fpKf9HvI6T0Xpur39dWhU1SqwpbrqzVqgrbIo1GQ75ZT/F6D0ptI2yZlNnNyTKTt2Xkz8uLtLMRM9cqKhjs/fre6q/TRJPfzvLenUW6TFr2nrcSpWh2TEX6Fs06USWWcT3BYEDSkFUD6GZxMENV5//HGROUu/hz6RE5Qx1vnGl4faCPvBr1ZqaRzFvPeXoNi+Rt0i1SWvx+VLWh9KrlrVDETP6ibXk1yOvAIsmr4eW1v2jteZ10G6lwrhGB/5FT47/mVNbZBAJH4594Jf6W/M7J+jpvXvJd5Xtt75MMv3/kePX1fe++Vf77r+TxUb8NdDj+dtvxVK8MbFVJujJeTjR4vw/RItGhtJ6THn3PaizEbXfo0dp+/QnISqVLVE5gnNl7cE/Tn9NxzmMkJr3OicFIYNLj71mRUxoXFs0erhKP6zLIcXPV0KCrenftaXq902D8Bx3KxfaOdfOPOfGeOW4fr5/s93m9uaMUeiXnpTiG3+ft6GfpeN5v/fucwOy280zUfYWH/T6w4feBDa8PbLX1gW3pA49Sp1jSNp1E+chYrgR5o98XvqmtL7xYLVG3GLbfTr8+T68B1u/VpkWkpN9y5J6Yyq81LfqBRbto9ua+m0arktHWh353nl7LUGyFlJN/kppkJHLfl1E+vQxp99L9uc+PCPeQkr210lITK1uop6GjZYzTpeykv+9EEvfgazN6si272A4pT7cs7/eiF2FGOWvvQSGzzDZSIyefZ1uBSCHjkdTzgpYdsUekdmU0n3q0LJgWFB+tG8HI2bgc7TKDkcniinQdclUOvdnU/5Q5aU6UXtt5juVqt4E71MFt4k713Lmvr72i6MauEs+QePgFSdfwznKFfxbDO8v14srdsvbiIjlPINUsC6QFosEUni/E8dwG7rQObhN3uufOLSpKZDDSsuzq2L8dektOMXdmhvJ+/286rtXrc2XQ298tUeXVe26WYmOumjRft5nS8ntv9Wf4ZawS1bQRyaMdyl63Xuf6z64xSAN5purYhlHqpv8ssgeNGagi0UkL3rMGj+mvEgu4M2zbktRkNhTd9NrjE8oCOj5tekBa/0TyaRcYGkhXieuIFwh48QLSW+F3C5hea/1nr5V7OcMbf+tn2pVXJtcxfuC9s7P9dYzzr2x/1p1HfjO8Prxub5ZwTOamZH0x13hPUUEPeT9np5hFYxh/Zz8SUPYOxzRlDUfcjNi3nP2QCjheDvZ7Ofi81sw09fhYUnzwSv0cqA5PtVM5S5S+TO/IX2lthuSHlX4epalSO9WqKa0JvJFIzkrHD2VbR4/+6EeRQ/Im6yMr94qi6/qoiCPtScQt6h5RpSlBtzRkuq8/9WQoJWXLE6eFHGuY9NZsr1f2twGuY53hOsq4tsK9gytwA14LsT3TTq53ta/S77NpS1x5+laHH/RGJpGDg3Ll6gyuJPnsCxM2ywvbT1pCpOy6FlKRrwvC0iepDvf1noLJZ6DE6UWcgf61u4St0VfPuCdiysxaNJClihJ5qkvAHf1UQAVqypqCXZzlo95YuGV2adA1GwfXzBnA9Q4POspzXy4lXBo0THkqjhMp9fujLEPvFyG/+sWcs1TJXNQdVq53PlmLKuObCnOdtxbV9N4u9zbnqY8sWe1IuLyiWH9PKzVNfE2D0Vg2T7LAR0HTGDTYVV2CN5+5ZfYn8vv+Q47LL8Ivof7i2NzzztEu7vJRT7kBd5wbdLw8feL1CN9pnyO696rOc0TJuvhz/GVfwBZl/mdwWHqSljnYaF+hkVwr/uhVuu8xzJL+XcDreUSyGsODLa8eeuWe5s8RPEvYO7xyH0g7JD3z05Dt6+Mqww7ukCnpyCqW5wtkrjPP0sdl1kBr5CLghw0WzR6pIkE/hlO0sFB25Ai0uEHaNceVsbIjX0Xo4+7zUxrn5t4wNEXqlPftQ4qsglup4l1yb4jkDHrKVRHG2E7KuBTTjad2DHOvku8crlXeCtw3vBr76vxwi7wTCfS+qI8ZCeZOLlqYTqg/hy7njCc5+4zznEDQC/9NZTjo5dZfa+eIpH1xqy8a5Pa9PS2YFUz1nmOG6nN10NuPMrde1mVEjVn0QmRe/my/r5OpSq0Unisho5Tue6ltB8bZjtfTjX9dnV/kXuGmGfIkzaX9jPtx8mSXcS9ObqnMbBeNSfF85H4eh4xnRSyRuXKHHy0YGNCzcZ9We7tRyUy/kRv/ne/iGd2u6XeS3n1rVJ10Ij0bmde/hmuQ/UhkDZlT7hpdGXt3U67VXbl2D+UGcpReQxaR+y1a3I32pptrd1VOwA12U6Z7gjJTeqrrgyOlDTaKe3DcSR7vcexxszo2StY385zNoCfhil+g2DpBFQd6eDNeAW+M7s0SOoULZT5hu++33fMbspAe2cSIFV9fGUslttQVW3qPXRovpGblp7mzDPlbaBZT/43JtD9XRLpLDoy7JC+Dz3xbFfNrGkfi1sqQlWk8VxlLcXertFBxKKjMaCZj/5dVcUaaGjSSe8LNC11gyMwFfYxn42l5oUnG0AxiTyPdq6ryu7qhVOdZOd/u9MgR42k/52lmNnfRCtPNVmYX+ooPmCldlH8FgcFTFqvqkjPd3YtCgWEBmcmRL79CoSGPUXJHBj1FzEuMPzjvm5EMLz/Gin7qYmX8tDL8oRfODx82T3CV63ZlkEVL+ZQZYqzfk3PdaIZJYTrx0yl5SSMj7KVjZvIruINlpsgtdvOUmXaCqszPdre4xtTK8B6HtjVkpoaVrB1/2juP55dqpvf0RuW/Ez2bJ9wlZiCbMY/El2MShxy/ZHxopmQxlk8zOPsPzYwIZ2TU1SUSjN8qeexwRb8z3jJWGOuMv7RkRg0J0U8VHa0OF3i1ISvgrwUMnBJw/PUxMyuD3p6ruSXFqi+tW4AR2irqcXV+vjvL+y5mDHGrw4lQwKtjf3f6iNQzuvQJv7UKVO7l/upY3P/A3fYeQJ3izZdL+7iC84z0xsjFgSJv5i3g9RCHGjJaKQ7+wPMLil/U88v1+6reXIC8cS0Y1U3JSEL7bfX90r35Ou33tu8n8+hZZpY5NEg6AT9dJd8I6D7Wr8nLPK91l9Yzw5sRDoiUdbZm8nnU0zjXkOeR4T2PpA3PNYtyu9HrkLFV7qCiggxvvNU+h0v/1fT6GAe8duMLGUuGZNbGTM6253uz7cXBvsofXzi5i4xzin7cS5WFnJTiULe2+ZthqVkqN63wLW8MnKZSy9LSvLEFx9Jl7naHfh/9qWofR/4py+9HynMsck3Q26s3olezkm5P+hpphpRtFr/nGfLlm/SgojKzma5KA4a9km5XY8WIgKXf/NHHkZkQYtEXGGGmqrKAZQ+l5nCNR73jhyN2bhcZGQ4L0B4HjQApBBtniTYi6KUio8aDuUUiR9C/ogccGEpvQVpf79hhmTdzvPnEXkhao5L3nZNnSV2V+RnXm9+s5Fpkzdr1wQESJtWpMm4x7jYeMV40/nB9cLg/ApZ+cZYhfRmxvlBMfa23Us34ifTh7A/pv8q8QimP9VzpZx1dW8RzIzAu0O4eZ/O8lJ7dF8YLK1Mtszr/dPedDJl10OnKLk8hW/pg0tuNHB40W/zzjPEcGyotZbDqol3O2suzjORa763X6L4qv4EV8OaGKPnYEHdMh9+hv4yDPKnb8I8deeOWZ040qvL/5US8/dK7UAryPPmC9OS9h+lGVB6jMjclrKSlrHedUEQxgooVpZ6jhqb6vZMDRtoC4z0jy/s6bYHxvmjG7fJQ7LXA2O59UTc4YwBHdnh6YYY8J2Utbybl5xww6X0Z7xqfmcGoMp1sr4VT3psu+XYx5n6pir3Z8t1en9Q4UWYMW329cVv8j95M6a+zQu3rlydW6e+QjIZIVnEKuTwoa5bpadLH7qOKUwKqsKqriltFN0c5w0YrmBoKDJqarlYGpJ/SPyRjjiFn0ZsNNcbiX9yYN5Q0jGzp5RvneL/cjkyv9yD1/1bOdYI3hk1RufkfGrbMmViDw5lqmJ0us3zmYDuFXugnVmXJWW6sUGYf/Oe59x4/OU9RX6XfBVWHi73xVnV4mJucq0iuO/1ZVfJb21LiRXJLDdNYG46MEtkYjszUbnqcKTug/VvHNVXJNcC5o2SmMZXeiHy1mB/K5wxeS3K44xrdl6p0OUZi68L6HZ8eh6/H/zG51rZfPmKsNFNk/Yobl3vBTFPiludx3HuvG3Yflh6FkUEcmZFu9WZspa3c7WmZpoRd5YXNOibs7rawrX7Y/32uY+Mff66IudLSKRR7K3sK1NoU//yWP1Ng5RZGAkVn5XktSHHwhLa05OsgnZZod9syOvV8k37O2uueTzSOyfTmv+Ife6X6hvSPXFkt6aXyoTcallT+4mlidyTgl/m3lK2sB4tyB0pPVJ4C0v59ZNlGQTSkPjJsQ9xneG+8s6Q/afr9SfMTaSP3yXyJ/t16VAe9PXmMxg7jrKis2TcK+dUOGY9Jq1VU34t7oPDmE1Ru16KK7t6d4KSFgoMuTpE2llGXjKwaS+JfyrUMDRB7sP4eKf5JbteCirDyUryPe2vZoHKHVNYOHlQhq8MiVpYlY7GQ/254EvmRPYw6vhvOvbsod6rKMR9wItHehT2TT3oZyQdsWbsTitk8Ae0U+tBFo4cp0WR2oP294NBAmsqReUbHWXSS6890OfHcnEC5ipyi5828sN4bveS31+e5TrCjf2XsT06t9rd0Ct4vtznHnK16X65Tjen+/hPfO3/2X94hz+Da5/nzZle1zZvNVVeqa9rWO8s3VK5XLhdRLrI7+jzaiQ7rCao7jxVTkusGqvVah4j3RiQS0fMx3ptMWTctzy5behzIwPMJGQuJVh0eITPkgbWJ3KJosMEayrO0sI+rBs+SFW5/dkapeFb7d/ql5LagJIUQDiECfojkalul3qzW7xpz8yOjCsMneutnLJVbMDiXp5CRiVZEzNyCtaPHmR1WCns7ALTr7VrYHwl/TrrPej2mS9x0r8d0iddjKgoHZG3vV04Gfz9JbGrlSid6c/mJ10Sf4N29Epp73f4wkGkWJn6oHNs52Qk7BZVh2c8+FBwanKGcUYktOrb3ZV5YdrkPOZWxKd67xEQTx2IXuIu87wm91FL8MKHCpwqUpCR+Q1P6q2OPr30q8WZrMg+pkuJakfkXuq+4oVDiLY7lj3cfCKVx7GL3ZTl7/gy33nOXEzbNiL9eGbvU7csYWHymigxf5qZwZfF7/KdG8JRgxJa0x3irA7uoxB90js/yZsqmuxd6a9GmuxfQ6+sTSzcXUruzXD92QPatz6asvXcn84PeXm0upe/y1DbNCKPGKOP+yUYi0GpV5V/kJozeJ9N+BE36CCOcrirhytnO0+UTm+zWIlemmM44N5BSzG8Q6SrzIPG/RhzpFWc6Xnh+Hbn3Ij2KrR+o3GHGjUVP91WlaVZqIr3Vyu21ds3abZLmV/Q58zI4d6aUVML9UXrIkl7yPfK9Inn5j+V8KuVTTFry1Je8xj/Ms4gR0rl9JCCalPIPUtJCVSVj3YbeaaEyJ+SUpYZSqmJl/MZpaVUlZ7uNr6elRzJy/1j0n7jKPWntg4mUVqvUTMuojE1y+8mKmtOHZXK1Jr4pRmapSs+QHN1NjRynjExZwRrpIeUmZRb/qP2Jnrsxs23tzsBr/bU71AieEKq3oVviRELK5Hzpy9lFY7qpIpOxJWU52Hv3lKa84/yihbjH2Ybpf39sxHcPMr0+Yts8gfJmhry5zWv1dybJ+yaSxZOee6Z37j4jy/DOHB1Mea0keOIlSX+KO0L6wdTOomCIHqph69lLrzxf1OU5xsjd3fss+f2LyvqpxK8pDTcjKHmTN7yJdZLOZHeJ3AOUTjwl5CZ+o/2ulfEn4eQNe+IV+U0udO9ICYXGhfw5mpasQLLv88q1ut+p3x9UqE+taeFWf52MXNvGa/Vam2FWtpJ3c4nYXitLZsgM/aSkR03/eLIhOc6VvrJ6hvZUdhw75bjvlxLhzzt9fzi77TvGvZ5/wJ+Pa7lWr3mQL00n5e6xXvS+R9Jt365rk/PGu61SkurYdyp9Mfl90x7vPVXAP7LnWn+vCjusEvm7rUkD91iJgs9kptFemytrQUmJdjNPrZF3pimS9+T6q/3X6jk/eaufCH/mn7PjVSr/ya/U4Wv9vSTsrmqojLAicrbEQDmTYZcaRqAxIueWM74Y0SnpfTF0fHOBfp82KbbHqufhtXbUi96coqU0DVsD3jubPHWxETUesiIFVfnnuvL9zafe3HpyvB8inbP839RWU8/aY/WeuM+YVrLbl59ZkXDEKLogXSVG77bGKdO421TBe5UZ8J61hyL0dgJHi3Ll+GdWYgwlLb0dw9TP4oPye0fMPuF9hjwD5JcfZU4btdfy/CPH+n/e6futqz8O+OuuvrAiRqn/TjaSlen1WfR3O4XkX/ZYTtz8pZVY+SV1erC3b0exGu09A1xP525MEVdK0uUmbv6C8F9YuYx4hxTwzDJ5/uTmRmRmNTeaa68dE7GrL7wmNGq0UZjbpSgRVYnbvrRWBm2rlApX6hh2Zf44d7Yjd6SpR8dfee0xobz22Myy5ZfPMXYE5RvusPdE1ePApQv0mtzERvL8p455Hu/lOc17P36mp6f7OY4PSWwkt0biHf72rrcNWddwtHcp91WgqEuu7P0aiDhFQ3qoejfgJN740qoPBZzSkB0qTTUduavnpcozbpz7FC3suBRvHtyI7/V6wbvyAuR8i875bDsrIDmTJ69eX3TsdTj+dXywQM8VDQ2mqMTEjjEi4UE8VUhnIrn129MiM0slLuSKE19YpdJDJE9jgiFrnGX4syR5Jrm4UOeiwMgyXb+O/muBXjswLNhfDXWOPZc+B/dAUPegv/c8zv86T8c71PHfuZ9yXVDF5Dcq73gFEZW4nJRn6ZQjAWlNL7Q7pP03L+3L29NOvkM9i/TyvLpM/IEdf/OI9ztbyZppSk9C5gCk72F+b/m7fvlPIs0h/pyOrL2Y4j29aCeyBnXLlnWdFV94q2LTValtqsRszsrv38UOGd7bjkOZRmImV8IV52ZFIkWRqHd1Ul48FezEbI4FAqbEGRPwx5/7O36zuuy6YNv9mStzZUfXDtStY3s7e/Nv9N4WibCUI+c92r62pX3fmC/8Nl2Pg1dcp9c7yPo4eU7ael8ftyo2NRRWSZ9htAZyzdneKDNfncEoM8c6Vcn6uHx1Y148Tb7NkO9ARlgOR/r5RxhhGbYqKJC+8oxQTBUbETVooKxmX+SttctX8ZQca3sXHVp/pSrXFm/yV9x5a3Fdf136+uv0/ibSfgZUblWxGqCmXfyllVsVyRoSPtn7CsgxhpqMfyJFprxfcEyZ/fFK89tB+EgbKG9op13whRVPXcnDpPcgWt4LKa/C6sQ1oVOicWva5C9oGTvW0x7UVCnXTzn/B155R1VkVO+sv1NP3ZTuKvee3sNoW1O7qEha5MSi1PPoMUaUydNG9qTIVq7TXTlPXh+c6/XHi61hysxKVc4ZJr/ECKuHasmwjrbF+Oz7YtBmnmF8Gv+yUdbYjZTvvkvt1LSa0prP9Lfg51lGmu+b3sk3PRIx/hq36RkG4s+3WKlGsVmpZGcZI83/Wj9w+0VlQSNdXEFvTaH0LmfTKzZGGue79JaKMoaSbjhNcvj9uTvJO14asNLWJmSuSPpwkYukHcc/vTRopa+dlfQvSrjKKYwE3DAdlMvibtTuoYacL6MhWQHofQXV1GJlyu49Vp7NFQXCaTUX1QyWK0oEZZ2CEfD90zv4F4n/SttKNQP0HRNBrrE69nRolPf9RnJ/tU0L9bys7FuQ6u2R8rpI15tfSPm7EQ2FVEXwsOU0GtVGjfGa8a7x2PXOPK/tqzD2WdX5s90UI1JSZqRQk/spkVJu8q3w7SeWqRTvO35vR6q0yEQdqqvq5C/7pqbVRLpY6symgi5WbJR8JS97Yt3+g4rgP/7Lmb/yzyx2hS2/jTOu1/2fd2Nz/dnXyvBvLW/fithbVsx7H53mz8dFr0+uuZ1KniTFb6zcSMQyCov6nODNPlfHZrkT5Vuf2BXuVYyR5offCzE+dofyTM8zphpVJT90Z07OMrxn7x7xyTP1e1BTyTGjQJezbqvOvV7vI5a70Xu75n9VlmY1jiq1063G0V6f+nAX6+YfFeUyHrJqsmtOfiORHXh76/gzm86KBHm2Oj1VqZvmlKakOzU/bzqn5o7TQqGUEdz1NXe8fn/crrnjiVBK6LTUUGBEqqSw5XHvCftZTfQpK+jNIXVVuj/6HHm5xR/PmbQ+sgLXtboomdOqLvll6MKEaWfJ29v8jVaJIWtDMtQIxhvyBUmkuGhZ0JsvNxbGDxgLjbMjbm6/SCg7dUTog5FmWlQVvT7KmyOqMkLpkV4Fz7qqNNVyG/86jr/x/JbMlKODvu2jqmNXub1VKHNAambqGamO99Z9gfdOiNCB0kwro/FfjS+2pLpHI6dXT7sm9M2Foo8LWKngtrju0bgl6xbGZViut+bUNGYYX3pX/NuWAOeYkpU8R2BAIJB6RiBFtQSco3KehHceb1U2v7x+lnVbpMukfZ9B/Tv594VdNGqBqs6/0j3BlO+WywJ2YGigREWKyoJowTP0fmwVESvi7Uco42/ZQSborazp5+0gE/TePtM+di9LcdzilAxV06PMlXfh3g4SrtT6HyNvvwXfQDE9L5HJo7cvl3nYW7ir4u/yNAjEX4xE5c13ifKu/uTIyZKT4mCWEtnWclVITv2V0IHbL4iHI2f9z+M/1s9BvQ51FmUiNhbpgV9AWYzpU7LPKAjLtzH7rEhVZGDk8kgf8Rvj+X1lJeck+3pfrc5Th/FJ8X1O8Xz+gU8G44FLeNq9qNrT+8brd8tm4a7S36AZ/wXLD+ebP+jk3zGc2abrsWPlos5zZMlx0LWL/D0OVe4FRWHuSUqijF7Teaaleyl/b/8+J9q2n9y3ncaGsieFHssd6bSHxS96J9fO/tP/nke3PXcs0vdhxGsncv21Rrb+nnlR0Ps+QOdzmvGtNc38pzXVOuLv5SHp/ewFfx+/sOzxZXh9tBR/1PmrRbpPPKn8O+v5myfN/I/1fHXbihZD766m3yDmmZNmEuYWmenvolZKD9KyjiZm/du6J2C6ZTb1InaDyz1pn0fGvf7Cvqy2sZH0nbz1krF/W5Ny/2Ulv0dKfvf3ziK9r5Dul/QuzzCnTfw3o6hcVWRkq8Skf1t51jTaTsfebttZ0oZWxa53x6jzLNPbXSj+1XblZE2d+B9r6sXfWZEDUyf+y9+3SM9jHFqk5wIS4X/Luek1LnZjdvtvdXSRPz4N/0tWFRpTwzp+0G+P7Rv0ODtRouxc9fzE3uoLQ79RlZGksu+xjMBY07TOJ0EvP99ktY2zT7yh495KvWNfGNPCyo6oqeGj/jn0uKHvDXpvqogqmpihJg086q2cnVpwlN75jTzlvfr1TUbbmHrYDXouIRFT9p2jzufHbl/3M+aG5FyCss/316Al98wYf0Nyz4zpHfbMmN5pz4yc85N7ZjByDAf9PTMyvXXbQf9+n3SDfibmETfHeNrbM+Mmb8xu2nkGfuZnjuyZcZMre2YE7DwTP6vVkD0zbnJlzwzLzrPws78Lyp4ZN7myZ4Zt9ynJNMMFcp8bdse9MKbf0HkvjOP3DAva378HmNPJv33vMbeTf/seYym2nmPRb1EqbtBrqPQ9NtVw7alm0J5qpdhTqY8Zbd/JXHuDfo82zEzz3rcMNmW9lemvSMj0x0WpVnJclIy3hHjyDeQIRnZRFSeerSKxTFnprvV80UsMTy8R/TLL0ydKmrUqx3CcqthOQ9LU58jMSp4jze/r3MU5xA5EdXiVrGBihPilMT8coLcWkt5F75FqfswODePJldsl0nXt7HMCRqAx8W7pQ1ZLQB0tnJ2jKpzudpnjpJY6TuD5s9+9/iHrT4s4mhI4ek6KkdL443d//pBV9/OJKYb3Pjr+eUWA8DxJI0H5Wur5s969iBiTH7LeJVbd8omuEfT6MK95X7szUrLEJtDRYXYXxbntYp6/Iv9ErLqLJqKJS8Y7F3q9ifi+5NfrWXbSnpPs8yJ2ZaPqBBU1fmr57ZgZVX82o0Y/K2qFzKhdbPrPIP38sXna2LKzuvf1ZgBXYJTniqneQVzBGZ6rRPV2cDkPeK6bVW8XlyuW1qPyDV4KrhSxMyRvZnuHcIXEiu/JKX1M0/s6tLvUZP95JTYfxE6t7E8uNiKWEe9OU9sVvNHQzyuvHTC0TYa9StvAnmxquzdiZ6hWafvx8v5L9juXuOKWeiTfX8s1SDoxpW3biN0k+Q5X7JbLcbEDd7Opbd+KXfM9praJJlJsZUu+fq+0LSXpl+43tH15+cZb7EPGLG2rtcTwbX8rbRNe7KeIvUFZNybvCu/3r6cEcYKp7btJ+yFjCLGDKTYNxd6S1M0KU9vNkPdasr+72D+SfflvQp9lats6Ystxm6HtxD9naBuVYm9QbASJXVextyg2n8TmT4O/v7vYxJLdUWTP7t5K24iSdQ1in2KSqW32ia1YudZyQ9sikm+3f2Jq27pim13sYCw3dZ7EFoWs7RPbQjORUgvkOsRu5XWmbhslz+MsbetHbAxK3qQcblbaTpXYKi63tP14yb/YnY/7v7/Yhxb7dmIrdL1/LbKXjdiAetDQ1yrlJ7Y9mpX+nlpseske+WLPUXZrEFs7Yu/melPbJFlhaVu0G01tG0dsIoodv59YugykbB/2w4rt4nLiPyN1xdC2RWfAdMIONXW9+FBpW3Ri/0tsh8nvtlFp21ZdpQ4obQNGrkfs4vzRr+dis0/2nBGbWmKPSPbgFzuHYtNS7G6LvTHJt9iaETskYi9ut9I2Q8U2ao2lbWCKXZ1rQd7ziQ3NoKFtaIo904Mw0dC26uaY2l6NXIfsMzDX1LaFxKaT7F4hNpvE/qnYar7e0OmfZ2m7JWKzuoYwAyxtO1Fs6sqcmNhSlvot9Vmu4Qz8Z1p6PwSpQ6MtbYtS7KrIu5Ncf8+Aq/17wDNyY+h7WWxoip09sXsi9ifEZqrYjBB7S5P8+1TsEYj9yh9zLGJp++rNfr2Rb2CHGPo7+6ihbcTIdYjd1Zf9e2iTX0ff8KXYWBVbu2LrQK5N7A5JWcm6Zvl9U/3zi40EuRfElqqkL9ex3tR2GH+stI0Fea870dQ2R2eiT7O0rdOXTW0vQmzciO03w2/rxO6y2M1c4JeRrF0XOzo9/PopbZ7c8w8rXd/7W7oeit1JsWcl97fYwZJ7SOx/9vbbnybd9no2vO7y67vY6JC2QL7Lc/3fRu51sZkncwk3mdqezGil7WCJbQepB1JXR1ra9tpaQ9vcEvtS8oVyDvIOS9dP+SnF1o/YXxXbO3chb7f09ci69Dz/vhb75+NNbftC2i7pr8u3QQv89vNjv559amp779LOip1yqaNTTX1fye8gNiEf8ttnsbEh9l9vNrT9nwOmttUrbfrrftu91tR2CMQetNh1lXtpuH+vif0xsVcZM7WNVLEhJvkXu4G/MfXz5pCpw0u7LnY2n+fYY4a+Z8SettjfEJuScq1iH1qeNWLbS2xyiB2QUkvba5E6N5jwZxr6OS22iOXekL0rxAbLxYa2aSnxnzK1HcTulm7L5PzSxouNIbF3JPaoxcam3ONSJj8ydPsgdUXseIhdVvm+SO7LZb4u9+Ophn7+if3WOkvbBZd0xQaz2DKUfpvYDZC1MnMtbftP2nixSSo2WcRulzyTxFb5J377Ju2/2E5r9Nsuse8tdpVqTN3eS/18UOl9L8R2oTw/hvjhpA547YD/zJH5Y7ET/K3/jJJnvTzTxdb7zw1tG13K+qCh7a5IWye2qPYZ2k6P2GsTm3EP+GUq1/sZ+q2mthd5BX4FyClKt4dSP+S86Za2JSdtkNiyEhuwL/jPK9nHTOzXiR3IS/ywP/TrmNjOzZG23tRtmhwTe3vy/Bc707LHqjyrxW6U3CNi3y7X1G2ktFtif0dsT0nZ9jL1PblY6WeP/KbSv/jM0DZFpW6LzTaxrSF9A2n/5Vkktkk+M3X6W/26I/baxCae7LNwudJ2QVv9upPt1wuxBXOB36bJPRX32xh5hklfSGxNyv5g0icTO9Ziz01sTIutcrk+w78nk89RaePEbq6Uh9i5lUGEtBnS7lT496ish5C2Wex9i33PhKnbcrHRKTaspb8gz3a5T+V5KH1EsZn3rKHtWks9eNRvs6WtlvTErpjUT3nOyjNC+njSbkq/Qn77UdJuSHtk6cZK9vARO/UfKW3LVdrKLLlvDW2vWp4Zcs/K82yX33bM8NtO6f/Jd+LS7kq7J7/rhX6fS2w+SRlJH0juA7EpJX3O0aa2Xyq2oMXWV67fFktZv2Nou5xi11HsJMp6BtkvRuw9yX0obYL0aeQ+k/tB2mTpj0n83yIZZ3thR/t1agn8QNpZQ9crsUH3NPr1Stt/EhvaH/rXKPb6rvbj3mXp/uHrfh0T235iI1XKRPpF0n7JM0TujfP8dOT8jf45pM6fa+k6K7bKpHzEDqHcA2KvTOwsSx2UPdbm+f0WsUsl7YL0T6XcxB73Gf49KbYppe8pz0ixeyq2mifj95KpbfmVm9r/h4a2oSR2J6XfLv1JKXd5BktduN9vq+ZY2ra31AG5B6f7v4PUcylXuR6xQyn9jCcNbYdd2iKxB+/d84buK0hcsS3/N799FnuR0qeW3y1KnCdNbVdqtNL3YLWh2959fvss9uLlmSptsNjNcfwykj5NF0uX+0BDt/NS18Wu9xK/Lood5B7+PSK/pdx/8g7rO8mnoftxUr/K4CxL9412Kd3+Sv93hN/m5fvlJM81sY0udqnl3pd6LM+9vxj6OSZ9ypP855TYehK7sH2lnTR1f+EpQ/dp+vhto4yhqv16IeMIeUZnWNoe5umWvka5z8f519/D0M++9wz9PLvXv2+lbZdxobThMk6SvvlAS9v8kzokY0I5t5xD+rdi81fKUvp7MkaTtkbGEGKLV/ZbkrHhA/5vJvVC0hBb9S+Yul8u/Yhz/X6r3P9SbjL+k76tzB2d4qcj/csn/XKW5+wo/7eV+3a4oe9Ved7Is2Cef04ZM8lzQup4ian7kBJ2j3+fSF4H+M9V6e/LmED65mLHVdpJafOkrZZzyRhOngHSXvxK6ee6zAtJfZD+2dt++3GN38ZL2yp9TWnDpK8s444HDN2vlDxLfZI+r8QRm7xSX6VtlLZD2ntZi5wcF0gfVn4X6RtJGUk+pH3/WOl+qNQRGedKvbrM0v0BKWNpm3Og1dR2xuV+vM1v06Ru3aB0nZC+XnLO2V58rJ0kvc4zZbGeZ6tWN7sd9/rtYVcYAbsyvNQ9dq9fOWK1H8nrfMRuP1LQvjuv+q/781od9+FVyv/CjRwu1nPhspYpkZtDqueEJNXBHXaATq5t6rZYz6Qm/UTvtTj5jT1xY2eEYm3r0nWck5NxDmS2rWfv3zEO50uuZbf9OcKBHY/nTwjFLG2LIjnHN2xxco49x9b++siZi/29aPx59BxvXk/nZGzyd4k94H1BHvDXOV6wWM+xVpf80s0do8+T/C0vXfz9e3ZVLA76tjFi9MdkJf9M7nkHuZg65K1ylm91wh3nJecdF2eUH+eS/xqnarGes4zS6y80ZBedoarjd5/JefnrF+u56Qp1sj2W6PK9bcf9u5PhlraFO+V7wyXPexvhenjnTSGvXZTstFFgZCHT/bzH/LwvPS7vyXcBKxbrufaVygn2Nr4wjIqi+WF6a2ZwfizNPlmF7PdKj6o7S8+XVUXynuHrLCPNj9tIXLFx731F4n09dU9IvlGdHw7bsrO68XBR5HJ6XkafaCBdFV3YQ82PZdrneGt4o0rSP8f7vnOtq61lpHi7yNbbplWYvZdBYuGFAbUyYIYyA8U8syV8P2997L2hid7+i1wRt2rSPy9Yq/IcvWuSo3LcFEdWadwuX7LGpoUmI3PcU1S73wzPL+r281Z2eH7hypB8+SrzuwvVKWK9VK54DaURkne0Qf9e+udivf4n4l2prDcxJhVFeqiiSDfvCvuokDXUyvJyJrpcoeV9reB4u8t4qX7ZvsY050b9nbOkJvufGDOLjOEqYkYtSq2AdA2dbhdvbalOt4v3fdFab/2p7MfkrS+VdyF7CguC8sYouLZ3pjVC1m1v9+O25amLl6cXvTx570YD+suw+B9WmkYw0wz7K8TPJl8yD+DtRRWbGmpWxtcRs95KMyXFM/zdpLU73XNXx55zP9Wl9pX2T/P8o3aOkl2Do8GeKuqcoKLuiSrS41RDRqvV4RdcvUtqyKiwqfG2bdWVym9SwojlDY4/7x9PUxX2yccc/w3HG/3jYg1D/MtV/Lnq8K/afbPEt0rFH6m308zGe4vePUlpTa5jnFeqXdt80jwfyZUu2xQVGSirPvQZ47eIvFkdn9MFyj9nqDiUqQZdGEzGuKLFth5MhouXt+c3Tel8cfzVtuMT26/XVZFcfT39VNnR7z9vvNhP79iz9u+U6snt5eG2lUc/dcLR7z9b5n85m74jCt+RkYG8f/fWUNnytU0vtSMYMMXijXxNEgnK/jDbHatXZWyO3K2hxifqrpU0Rko7of30Vzaf7gjYpryB2B6wejXeVneRhJqhMo1+aut/9O95MznaIsaa/f2YHlF6b9So0uvg5bnwN+qqzCHqdfARtcAYK2vozKHm2cZQ42w1NHoWd9QC4xzxtYoKRir/KUjdPKoGj/FXXR3Is2hFbN2K2ConoFuRhLdzrxc+IDlKeLv+6tak87EZ/rFb2o/Rqsi+GNKqjFGnWHnmOiOZD7mrCijJ4mgKZ31LRf5eVTLcti+Ix/LsmUZV/mrXtoYaAa7sRDvetSJwIme6K9TF20Ejk77ox7ToaQEpvcrwp5Z8oS13YN9kuxSQtSkVbg97gbHUzVKhlFLXTYmmLLMiocgJp7qvya/oxk+RK7qbJ+sz7qyT+6lfquJoajIFq3rS0+6jj/RjDCXWjWzvu91R3u6ZucXVk55yL1/Xj2dH9eRnvbgrVNHFd0DEa69mqVBacRrPA1oH0SVv/fVuAH8rvNjW90zsCfl2OC2anq4Kd6QrnZdIPOJ4+enfuKUf4+Lq2JMSKj0yo+irsWoQA6t4aXHUVs7IuOn0qs5/3J2VEcoYykAg0svzPzOeWZ8ZzJifn2XPykzLnB92uDvSMiXvJyGHZtqqYIOjijOzVO43g17IUEPdNK47qOR6Zz0dj8q1/erpeGZx1KWFC2Z4/rfGA7nfeEdujXSPOI174uFiN0XJnriSb35Jl3xLWZwWshrfN4ZErH5q0VGpAaZv26lW5VhBS+pCgWdfV+q0PM3FbmtyD/SkLeHPlgS9/dOlpvdS8nTua8hYZp4xwJZ34n29Ge956nTbe0vG8XnGyd6RefQcKtR6e5460Y4coPTEVoZRYQ6wc3sXDcxQY6nrI0xHVVgn23dmny/fIkv7f6DCOMX2Q1PnTrdzI0UxQhuGGkE/osI8xb7TOl9WAcjb8QN6XYjh7WeWP7BgUGHR4CHFQ/ump/Qf1vu0AX1OP/XkH4yY4T0p28OdMXxkybTpl15WvjRXwoUkXN6SH8T7nXnjTad06NP1uqlzny7qP5P64P9Dr3z0fR6JDIqF1NAsWaO50vsVBqp4eIelgkO9XYhXJ/2CUes2Xze+icwqLOEJe1Hvi7806p1MtXZI4dmFnk3ySErROWEVDbnqtSfqQ1bK2FBG6L1fHlW3/PK3T3hfUX9NiKkZqmuo1nowzQnVbq3bOjEtmLJBH/0md97afsNSQuqcUDBFzvaQfHt9NP4Pb4f8YPxNo6DezlRFo9PVWDvDlL5V3VkS7gLd/hyUMk3z3oYzlr1Jfwdfr9wUuR+dDrYnjVuKDH2XdfO/pJS7THS5y57Xz/O/GZEiM9ULdYr3rPdbucP0aIzhMiMqX3Llv+R2M9PsQbfQdj9G290lEqye9pQ760IjN74t3V/l0EReqrw+T56xzvjQTPV6g9J+5TIW1bvuyj7AXQmc3Bu4qHGq7LcV+2FolIra/enLpSrfJp6dF9BtbEDlBNd6baWs4awPhlS9E1KNZ8udO8+Rr6BmekfkHpJdgvKCr3LWG0IXE2dpqK/Xa7tJ1v45dddLOVbjf6P4E3NJaLC3xmvfUXlSGWL5yXGODnPkuTuHkPL107TQCuV97fT3xpL4kxlt+/SdtFR/OzDMojaoWqvIknUGD3o1yFZ1+VrG+2Wrey9LU0VWV46u8Y/+Ob9W1rUcrVPa/S7upB4PZxvdLydGlP658QsvRrZam588nuGtMpAyltIxVI651bP/luvt7jmD2ivfLlZ6e+Qm1yEkxwODlibHW2Fbrx3Rz8vipXpMI1/bNJa8MFHu3rsNqQu4RzdOKsy1/dXXEsezcqDGLdXjzbuVHVib32KYxpCwI6tBTW+9s7dLTcgfB85YqvcNln3EJ83vak+6NtseXDCcmvVjd5UZsiYt6GYXjZE9aict6GIPEe0H221TVhadVVOaHXix6eWRTYmaoi5BVdI0+42E7IXYJVBS8kTQDojNVBkdPMEtIbqshTstEAx4Ow84RomsO6DeBZwLvJr92lAjqiQP/rnNSddy7oIUNWlBV1vCFlIvnYHFhvc9vtcaj3CTrbGl9Fo1WUv2ZRdpdR+yZHV/X0NG6WJxoK95kWcDW1bN3Ufx9MnvY+Z6aw5C/pqDh0hg43uGOvCloZb83VC73jXUIvSR6BufNFQV7nJkyURD5SNjyI3PEv59wv+V8M8QHn0k+sYphMddjtx4KWGeI8wHhJlOGPSR6FXow9EPzODYr/BHjkQuucxQR+T87+D3haE2HCKNRwmPezjucvRi9JKx5AO9J3oMvTt6GLnrceL9mXiE3TieeLiH4y5HL0bvhZ6P3hN9F4OERU8QFr8q9OHoxcheyEXn448cjuwFGx8mzJ8MtX4vaaEXo69BLyklPdw9ccfQu6OHkS5sLCPOI8ThWDl6Mfoa9Hz0nujdkWkS5mzC4C5GrkH2FDeUP2Sodc2GmiHnGU083Ktxx9C7o9ehh9HT0F1kEFk+hjjInRzLR1+N3h1Zh0xDBmGnxEWWjDJUY4Ohpkua6KvQJ0ia6CvQXeQypC3h5Lj4Q0OJoQYQbjzHyqAG9643KbPPKLODXPe9XBPu4bjL0YvRe6GXxMkT7hhy132Ef4vw+G/sT3jcw3GXoxej5yO7w64BhPsZ4ThWhT4cvRjZU/xPxx/3cJGwcTthvqLsDpMOejH6GvSSF0kPd0/cMfTu6BnoYfQ09I13E+8N4u1Gf5m4uItxr8Fdjrv4Q3TCl1xN/D7E53gGx2O4u3M8jNzYlzTuIQ38N1YSD3cx7jW4y3EX/xqddPLRu3OsO7LqFMITpuoajqOvQS9GX0PYnsj1clzccgxZ/hd+233UB7mm50kL92rcMfTu6HXoYfQ0dBdpQzlN37om4si1vEAc3Ktxl8whXh66xMMdwx3GncbxMHoaYYPoNn7lvUkDfSfhyq8gDdyrceejryZcHXp39LTe8sESYWGnnFeOS1hkHbIOuRNK1lKfWqh3knf0VegTJO/oK9Bd5DKkjTShJJfw9YSXfF9OHNyrcE+QfONeRZhthA+juxxbxjEXfRn+NrIRvx34NUpY9G3oq9C3yfkknMRB7hA/aGg01BTSG0Ce6tHHoy9HliFrkTXQECMM6QwgDw0zCYd7PO569K0SFn05ei3+tcgaZIsgx2EL9Ce9vjCa8P0JP5bjTeWG2gybYOMd1I0/UAdaKXf0YvSSbModvSd6DL07Oo9m5cLGroT/CeE5Vo5ejL4GPR+9J3p3ZJqE6UYY3MXINcie4hYdyt/md9tDffmGc91PXNyrccfQu6PXoYfR09BdZBBZ/mPibCaO5PMB4uBejbtkMPEi6BIPdwx3d46ncTyM7nLMRZZHiY/fTsKUDyE+7p3EyUdfTfg6jnVHT8M/DblOjss55Tj6amSd+AnoJR/xW++nvvyDc6KvQp+AHkZfge4ilyFtZMnPCbuVsFxXyW8Jj3uHhJdrxr2KMNtwh9Fdji0jrIu+DH8Td0kW8ZcTX653EHFwr8I9QdzX48ZvFeG2ES+GexVxt8n5CRPG7XJ8GcdddFPSgh0ca5R46NtEl3i4txFuFfo2OT/HluG3Q8LLMZFyDL1hB3WTPA/gmuvRx6MvR5Yha5E10LCKMORpANfZ8BvC4a7keD36VgnLseXotfjXImuQNciGMPHI0wCur2Eg4XGPx91wLTrurYQrw12Pe6vE5/hy9FqO1aDXIFuQlYRpkfDoLRIWfQv6VvQt6PvR96NPJC/9yddYZF9kKXI0TOQ8/clj8zqOofdFb0Kfw7HNyNH4bUJOJJ3+nKs5n3DofUWvJizuOYRpQt8j4Tm2GX0T/puQ+5D75Bh05bx5pNuVc/QhTh7ECT+XMHurcKNXoJffxm9ODzcfGUN2R9Zt4neWXi+6iwwiy1Opu8idHMtHX43eHVmHTEMG5TjsxL1a/EWHkjupC1uoa5+SPvoq9DByBdJFLkPayJIUwtUSjvRLTiAs7h0cm4A7hnsVYbZJXHSXY8sI66Ivw9+UuBIev0YJi74NfRX6NjmXhJPjgvjJcWTDNurF54Z6jnajHn08+nJkGbIWWQMNKwjDeRt+QRj08ej16FslHPpy9Fr8a5E1yBpkg0sczt/Qg7DolRL/DHTcWwlTxrF63FslLseXo9dyrAa9BtkicQjTIuHRWyQs+hb0rehb0Pej7xeJe+LfDPUM981Y5OPIUuRomEge+3MtzTsNdTXuvuhN6HPQNyNHc3wTciJ56k8em1eTBnpf0X9HWNxzCNOEvkfCc2wz+ib8NyEnkof+5LO5O/HQ+4o+lPC45xC2+UZ03HsIP5rjTbj3SHyOb0a/Gr99ElakhEPfJ2FERzKmVvdxPX2QeRAnL125hrnkZTDuWcg8/CqQcc7XlXzP5Vx90Peu5zh6Hvpu9Ar0VmScc3Uln3M512AJV0w49Dz8995AWNwVuHejt6K3IhfiPoyMcM5CzlUAhaS3gPTmQyHHFxD20CJDHYSSAHUWVtVQX5Eu2NAofrAClsEO2AYNy6gPMP416gKyDFmLrIEGm7pEOg3p1AMJg16PvhV9OXILshZZQ7gaCYOsJEwL+n6ObZUw+G0RN3I/cuLr/F5QCqNhIuGa6/g90Pty7ib0OeibkaM5tgk5kbjNacRD9iX95hMJh7sUdxP6ZvTR6JvRN6Ffjb4POUckfnvQ9yCf5Pd7FB6GOOeY+0dDvYw+C5mHuwIZ55xdycdczjsYv71rOI6eh/9u9Ar0VmSctLuSl7mkPZhje3sSDj0P/70jCIu7Avdu9Fb0wfgvxH0Y/TB+71K33oF7Of+L/LZ3I59HZnPOQvIRQS74mN8bfT4ym3MUcu4IcgHnL0A/tMFoG4uWMwZcd4TfnzFoPvpq9Bh6d/Q69DB6GrqLDCJtZDljz3XoOyUeY9F83Ktxx9C7o9ehyweiaeguMoi0keWMR9eh7+R4CWPSfNyrccfQu6PXoYfR09BdZBBpI8sZr65D38nxEsav+bhX446hd0evQw+jp6G7yCCynPHtOuROjuWjr0bvjqxDpskx2CnpiB+UMI5tZAw8Xa4ffRX6BLl+9BXoLnIZ0kaaUMJYthG5A78Y+ir0behh9BXoLnIZ0kaaUMIYtxG5A78Y+ir0behh9BXoLnIZ0kaaUMJYuBG5A78Y+ir0behh9BXoLnIZ0pZwsEPSRG6T9OSY+IkbGhjXTiFvA7ieevTx6MuRZchaZA00MF5uQVbiV4++FX05cguyFlkDDYyZW5D78atH34q+HLkFWYusgQbG0y3I/fjVo29FX47cgqxF1shx2C/xxV90mEia/Tn3WGRfZClyNDQz/r0a2YScg9yM3ATNjK33IZuQe5CbkZugmfH2PmQTcg9yM3KT+Ikb4qTRlfT7IPNgLnEHI2chK2Av4+yFyN3IVtjLOPwwcjeyFbIJG4FCwhTAAo7NhxLG142Myaf/k98LfRX6BPQw+gp0F7kMaSNNGaMzzm5E7sAvhr4KfRt6GH0FuotchrSRJpQw/m5E7sAvhr4KfRt6GH0FuotchrSRJpQwTm9E7sAvhr4KfRt6GH0FuotchrQlHOyQNJHbJD05Jn7ihgbGwVP+ZagDV/Gboo9H/3Yevyt6Gfp3c/lt0WuggfHvFK5jANfewFi+HnclYerRt0p4ji1Hr8W/FlmDrEE2MH5vkbAcb2D8Xo97K+569K0c34K+HL0W/1pkDbIG2cBYvgV9P8cbGM/X496Kux59K8e3oC9Hr8W/FlmDrEE2MNZvQd/P8QbG/PW4t+KuR9/K8S3oy9Fr8a9F1kh42C/nkzASHrkFuQW5HzmR6+svZTObeozeV8pmFnUZfSlyNHIi+ezPNTYz5h2L3he9CX0OxzYjR+O3CdnMePdq9Oa/cBx9DnoT+h6ObUZuwm8Tspnx/z705hc4jr4HvQl9D8c2IzfhtwnZ3Jtw6M1XcBx9D3oT+h6ObUZuwm8Tcp+EE38Jg4yTr65yHRXcM3IdyDxknPx0Je9zyc9g3LOQefhVIOeSh8Hoexlzz0LfjaxAtiL3Mv5eiL53LfcV7t3IVvxakXtz8UPfezn+6LuRrchW5GE5hsyWPDCmjyCzOUch54sgC5CFpLuANAuQ85ELSOsQY/75yIPIQ4z7DxH3IPIgMkQaIeLmEDeHOMOIM4ywi2XegTH2lK/pZ39LnUAfj74cWYasRdZAA2P+FmQlfvXoW9GXI7cga5E10MC4vwW5H7969K3oy5FbkLXIGmjoRhjkfvzq0beiL0duQdYia+Q47Jf44i86TGQM8Az32bdF1CX0x9G/K6S+oS9FjkZO5Lz9yV8z48+x6H3Rm9DncGwzcjR+m5DNjDOvRm9+m+Poc9Cb0PdwbDNyE36bkM0/pn6gNz/AcfQ96E3oezi2GbkJv03I5ijh0JuHcBx9D3oT+h6ObUZuwm8Tcp+EE38Jg3xS2pnruI5X6HPJvbSAa0F/GH0J+kiIk/f75FoLqGv0hV6W+rmQcLhn4c6T68ddgR7nOrpyzXO5jj7oexljLpQw6LvRK/BvRc7lOgbLccaes9D3fsRx9Ar03eit6K3IvYxrF8rxn+OPvve3SPRW9N3oraIj92ZRX+X4IPzR916PRG9F343eKjrysIRDv1eudT75Zix/t1wr+kjIlmthnF5IniOiM1YvQM8mr4XkPYJcQP4L0OcjC8nbAvJagDzEWHo++kHkAvJyiPH0fJGc4yD6QeQhxtSHSP+gSNI+KDryDskDY/KREOK8OZwzxLlyOM8wzpND+sNIezFpDyPNxaR3hPH9YtI5whj9CPE2MGaf+Al19AB1D/k4shQ5GpoZI1+NbELOQW5GboJmxuL7kE3IPcjNyE3QzLh8H7IJuQe5GblJ/MQNT/Ibv8+9+l0O9QZ9KfJhZJy07+O8cxnL90GfhcxDViDnkv5g9L2MwWah70ZWIFuRexlvLUTfy1h8N/puZCuyFbmXsfhh9L2Mx3ej70a2IluRh+UY8l25L4eRD8bL76AvQR8J90reGAO/SJneLTpj4efRs8lHIXmKIBfQpy9An48sJA8LyE8B8hDjxvnoB5ELOP8hxoLzRXKOg+gHkYcYEx4i/YMiSfug6MgDi8kD49hFyJHI4che8KbkjbHrdvm9Gb+ORB+JvIO83U++XpHfnTzlkJ9h5GcxY40c8jKMfCwmH0cYVw4jD4s5/xHGl0dIezHnPsL48ghpLWIMuoHx5nBkL9EZc25ArmfMuQZmwJO7+M3gYZj7e+5n5CxkBexlrLQQuRvZCnsZex5G7ka2ig7v8vsuZYz4DvJe4r5Ifu9GPi9lStwFjMsKkPORC4h7iLHQfORB5CHGV4eIexB5EPkldWgJY76R8Cbpbacc7iCt+0nrFcogh3SGkc5ixlnDSGMxaRxhTLWY+EcYpx0h3iLGaRsYaw1H9hKdsdsGZNVNXDdjr2LkGmRPZIb4DQfxQ65BrltCuXB8NbJOdPx3IqfDBBgAL27k+mDBLVwLHDLJP2yXvOL/iuQT/8W3Av5HguQhg/P04hywbiTpPsg5kHWi47cT2biU87xKXxA5AbkCuUz8OLZD/JDbkFNgAMfHI8tEx78S2R/6woxM4pxEeJhyJs9RzjUeWQYD8KtE9oe+Z7aPRXc9zT3znqE2Xkh9fYp7+V1D7boAvyf5fdEPTOS3QV+EbGYss2sax56lTUA/MJXwz9AuoH87hfDom9CXoDcz3twn/pcSFn0P+nfTCYu+FLkJ2czYch+yCbkHuRm5CZoZP+5DNiH3IDcjN0EzY8d9yCbkHuRm5MZx5OMx0n6HvJ3D+R4lffQDY8kH+iLkSORw5FzJ83mEfZy6LnkbT1j0Cskz+kjYyzhloeR1AvUdfSmyFbmXceNh5G5kK+xlXHgYuRvZCnsZAx5G7ka2wq6zSP9h4jMmO1BK+uiLkCORw5G9oFDyUEYYxmUFkgf0kbBAzsv4bD7yEOOeg3CIdA7CIcIehAP/H+r+Az6qKo0fh0+5987cmclkcicdmEwmhQlhQkyItAnSxDJgwVgI6CrWQZcliBB0V11UBqxgCdgbsay6BkXFuroodldRXBaxoK5tdcW+6q683+ecO8kEsfx+/8//875v4M7p7TnPec7znPKcCYgPWasT5liYSZgRfOWUD2SusfhGI/2pSPsdZKZOyFGPQGZKwoyQHd9D44CX+B6tR36Xoc3PoN51qNOlKB/27XHkBXsnzLEwkzBPAO3ankDcLsCQ6O1QxIV9FtE02Mfi+wA86gLiFRoAD9hPh/k2zA8gO30N812Yb+P7ALLR1zDfhfk2vg8gB30N812Yb+N76x7kvwXpIYs8Ctln+1qUAfdbkH06YR9Le6KwJ2EfCTMCcyDMt2qQ7mKkg5zx1m+Rrhrp4N5+Esx7kQ72TtiT8E/CjMCMwBxO7alFOsgb80Gbm8g9B2ngN49oNexjYR8Lcz61C/LHl+Bn55Ed8sjnsH8J3vZL1PdzmJ/D/BJ1+BIy0ecwP4f5JfL+HN+jkFe234U8ITO8BTmlE/axsM+FPQn7SJgRmANhBvFtjyEu5IftxyEu7GNh74R9LGSJJMwI/CIwy6kfIEeMpvpClhgL+1iYo1HHU1G/U1Gv78B7fwfe+zuU9x3yeQvyRSdkgUfAi8+FPQn7SJgRmANhBikcssAj4NM7IQ8kYU/CjMCMwHyEwmDOBX//EPj4kTCvgTkQZpD8wPs/RH4wr4G57kjQKoRfBfNCssP/DZgz8e2H760iwP1cwBS8+fZCtAP2TphjYSZhRvCtxZzxn2LEAX9+F80fsI/FN5/md/Dp82B+Cd7pc3xfIp/P8X2JuJ/jexS8+/YrkAb881vg2TthHwv7XNiTsI+EGYE5EGYQ33YHccFLb98dcWEfC3sn7GPBVydhRuAXgXkF1QM89QPUB+Crx8I+FuZo1OVUzOunoi7fgZf7DnzcdyjvO+TzFvjsTvC4j4C/exR89ly4k3AfCftI2COwN8I+EPZSmEGYAZhvge/uBN/7CPjBt8B3z4U7Cfdc2JPghSOwj4R9IPwHwgzCDMLsBO/7CHjHTvC/Sdg7wQ8nYY/AnoQ9QnaYj1A82B+B/VHwxHPBtz4EvvNI2EfCfg3sjbAPhL0UZhBmAKZFccHPPgTedC542pGwXwP7SNivQZyBMIPwC8J8CHzrQxROJoWTHeaR4GPXga89gsqA/SrYS2FeCDMA06Jw8LtHIN91FA77VRQO80KYRyC/N2B/A/Ye8MMzkW4VzP1gng9zCfkhfCv5wXwB5mH4GhA+BeZkssN/Dsyh+GrxbfehT8EDkzaosTCTMCPkBz54LL4HwLecCn7lO/Bp3yH8LfDCneBbHwHPNhf2JOwjYUZgDoQZpHDwrY+Aj+sE75qEPQkzAjMC8xEKg/ko+Ne54DEfAt93JOwjYb8G9kbYB8JeCjMIMwDTorjgPR8CXzgX/OdI2K+BfSTsA2EfCDMIMwjzIfCLD1E4mXBfQ3aYR4KXXAf+8gjwnOPAqzbCfRXcUdhLYb8Q9hDsAdi9MC2YBswjwXeuAy96BNUTvGwj3FfB3Qj7VZQO9lLYA/APwLRgWjDXgWc9AnVcR/FhX0fxYb8Q9qtgv5DsMI9APd+A3xtwvwH3OPCzPeBxZ1LdYF8F+35UN9jPh90LcwlMA6aguOCBZ6IOPRQX9v1gXwX7C4hzPsWF3xKYM1HGVgonk8JhfwHmdeCZD0PcBpSxHPYpsC+FORnm2TAXUzjiNiDfzRQO+3MUDnMDzAbkNwf2f8N+AL6hSLc3zFqYk2BOID+En0R+MI+DGcdXjPBqmDGyw393mJ3gvx8BH5yEGSE7vrngox8CXzwS5jUwB8IMkh945IfID+Y1MI8Er7wOvPMR4KUbYb8K9lKYF8IMwLQoHDz1EchjHYXDfhWFw7wQ5hHI5w3Y34B9HPjrHvDcM/+GPoB9Fez7wR6C/XzYvTCXwDRgCooLnnwmyumhuLDvB/sq2F9AnPMpLvyWwJyJ/LdSOJkUDvsLMK8Df37Ym+BrgZvLYZ8C+1KYk2GeDXMxvuvAtx+G/BpQj+vA1y+Hewrcy2F/juLCvhT2s+F/NszFMBfDPAxlNKA+myk+7JspPuyTYX8O9g2wb4DZgDrNgd+/4f433Acgz6Eof2+YtTAnwZyA7wCED0VZL0Ju2Bv2Wtifgv04hD0OcwL8/gpzKPI6icJhfkzhsL8HM454xcivGmYMXxz+xcjjBIRVw34MzBjMWTCLac8K9gWwFyKug68Q7uFwOzCbYD4EeeQafOsgkxwB+eQqmBeSHX5vwOyBnDIzg/6AuR/M82EuIT+EbSU/mC/AvA4yy2EXoQ+AP8thnwL7UpiTYZ4NczGFI14D8tgM+xz4P0fh8NsAswH5zIH937AfAPnkdvTT3jBvgjkJ5gR8ByBsKNK9CPnmJLhrYX8K9knwfxzmBJh/hTkU+ZwEey3Mj+E+Dvb3YN4CuL0KHFkN8wZ8ceTRhfxPgOxUDfsxMGMwZ8GMI00x8j8B6aph/wBy1DGwx2B/F/ZZsL8Nsxhl7A6/BXB/DfelyPdi2utDPsORjwOzCWYh4gxHHAfmfMRrgn0ezHMR14c45YjjQ1g5/EeTjCcBW3yHeQBT9MsUmJPxNcBvDswDINPdDljuDfMmmJNgTsA3FGEnwayFeRzMW9CGV9Enq2HegC8Ovy7EPwFy371wHwMzBr9ZMIuRZnfYF8D+CuCyEd+liLMW9bsY5l0wCxE+HOEOzPmQF5tgnwfzGcQ9F3GuQBwfwsrhPxr+t6O+N+G7BXm/inashnkDvi743QvzFdRlI75LYV+LdBfDvAvmR0/yXr18fzq9V89jdCnovdbzqE9S95yu9e/T3QPBZlYVGLOYMGZEHcNhM6Jhw4lOjxYbYR5h0ysLjemVRcb0aImh37yn88N/Qfp6dd7au0Pro7tMeOiWjzAYd+KCNzl0Z+qcUnaZ5WHqzlQxfHdvnmXqV36tOY2d3jqDz3IKt9F9Qbon9aH2C6o7T/pk939P1++sCKUrtoAp3bXh1WyrIeV8vsAbZoXmLT8Apnwe7AEr7ClgHY3neU+xnKJRRpi9Zkm5xbIim718x2ter+xZ8poXPl5vZLPNdvSsig9tbivtjbXF6yAGxd26U1yktm2J+IV9OSJ9b4wtNlKuonhbVbxZts+YbNvGJNu23Lr5qF6LfI6vxVfGZvkR7vcbnv+SnrxhzJc3yfbnuTH9KqZf3Xf0+Xj8A89/PR8dfFuBUZhX951kI/2+bHs9FPNwT7xklukj7XjGJNP0umG2goMd9jgs1+cPNt1ArWNH7PB85Plv9p1hOhG/8IwsvswZd6GrF7QMIXSP+Y8Iu4nu1FpFbCFf5S2hdzWOdIy2o8KGehvSLlX3lr0rAj66R01v9s1tPNd7rycQcNikvABzQpOCAcRZ7j3tE1/+cu739PCwuF7uXtnO4MrfbHKevYV5APMYFx6gbwvQzYDVpMNyO71GfLZ7m0DdzvnGvXcmhShhHdGV3ioWQB7tfG5jh/etvBlHhgyVY+gwH3O1nweUSRoqXW3moTbE8hbQrboifcqQhxjf6A1Jxt/xhjFejBImCk3mNQvYAut8L9vF/QWvzN5foFtvxfRWbfQI5S4Xzaz3bsOP7jS4d9nP1Lg+kxcYWq+m9q84M/setGNo3aOm8h98ptalOZ1jZIpiY7rE6DRK+qUd2Zs27Oq81HqGx52p76XTm3UP0vuorID5XV3ukxF2N6X1DWCz2HFsXnQr9SMbycK9eqo7Qg8pnQFtf9zNmNP4lZf7AnwWazTig2LsD9yNhRa22CG6fWhfl41LDyfR+2dIU+kjWHDl9kTnhLaTjmwRjS3kIwW9FqzdFWIhnxMN24LFxBnw/Urqd6M+I9OYZR7A5h78KG9Czv9SIXTzeJZxA9r1LJ+AeB+reHQ3dpbZrXynIe7X8KV71QPhezty/YLc6tUt9coSxbJmmbch5PNdhqxGyL8p516fP7OYpTHBYuWe/W3q7QXqxaYvKQd1C1u75+TkRO8Yhl19urcC7s+q++o0UjfQfUfg0WNkipF8HRsp7gV2P0IaFqRTSLrBJ1nCcDyTvNwzySM8LZ1Xs5Zjr2QrbMtc4fN4m251lH25x2vP508iH5/dslK/bqXezTIGGytsj7dnn8WXPz2qI9TssxFjhc8ye/ZdvPrp4eRD94Jb7RNYq3Eca770cFbkY+Nu9Ulf5k893T23bPbbOxY/+NSYzIM95605rdXvZ7vfZrA163pLCAwObA4YOxY/91Qy81zPzDUntQYQ53bEeaI3Tt7gvFjew2xu433yasMJtuxXxxZ/+tQemR09vwmHAA1IzALjpGVFMfOGBFvsPNWUifUsJt3e0Xy6D2aiV1+Qg4J0D8wrQiz+L4pH+urplaj45oI8ysMtjQ/m5KIY/2c+P9b/2hbaTd098rtj6s4/at3qpKvbp94Ce5JM7ohJ0hbUY7bhFDuelvAA1kKvD6MFo02ft2lJkO5lceew5gy9azqKZsm9MUvG+RKi0WpOfK8pnMeaTD+bJGyxQkixOFZkvDXu6Qn5wq2joDuWuoaMtW5ydTOzKvYVT2NkBnt1Xbz3x1y9wTF2MrD2c4zmGWhP0L2XSH9XfaD11AaZ1ttB+f3LTeuYniM9HZ7F/BK+er71V/cNEtKaoW9VfYN45ytY7E33mNgodiZoyQGs2TqajfaMZaO9Sbj3MZzxI+0GNkvMU1SmTt3vC7nuN+AGpQiNoBuloiO0Q70DMkss2Cnugl3Ejfro7duOxmW2acM9br13Xqm6lcpu57kUe7kn98ZZB8yw0O9fZP3+2I9ia+23O+dyUM69taN8R/1EinI+uVdHb6l7l3vEYgs4xjDe37EL1SuixwJm82ymXu7tIFNskSWiJ7zFwG+1MIvU28gtoEnCU6zsezGf9xLbkpf4vAbdOaQ3rC72cRrJvtd8PnGxX9gr/F7/a36/iAX0SDvJ6+TxR1oSCXCiIuRjAkNNAN+FCLOWilJ1rnxO4+/s7Xk+7nVIx3czxzib/jc59Bp6DaLnYuLCiFLFP6Rwir85L4/3XCNoBL5SECDfGLsDMCpx33zK3ne96G6z333XApf+ec+ylA4eutc+nz/lDSn69zSZwPH3CMdAzy2bXsybLKXRZjQbNNaIRrWZsDe+6z0IPhWYKwKmUzwnVAubz1O18EPueB3b8W32Gzta/SnmnNT8rME2+/07nEDLlCT4Ugu1N3aseR6j7nkn6Axr+WEoW5HvD9IY/SrPlz8qv4IRD/aWbfO2/GZjBdNh+Xk0LxrsDfiT3t9mn594YX7Btfvne7xUKj+XexUtYgSXzYGAtj3xpmVx1OAH5brXrStr9kpW4Ml9J1q/W3zLWfqN27YjWwz1Po66gejMCksva6m02dxxT3iLQW3UXdivnI6sm8zdsyb3MefA0dzudan7jf9pO0rDUWnuEZsN/i14sB3D93Tj1fiE0rz8H/j+p6VI+x5SpXx5/D8dUWlH0TMzjkbNJGom3dqr996y7y7/9yx9b7Jt7u5u/dvm6lKJZmzm7NPXODecWbtXesBbDLZp5i8QqI1kXzlto40Q22yyb4a36NIPre6tE+ls/qwjVEl9jlme+IYqm/QBNJsmmzF/d6PAgKxw8GgTOVjIYXc3h1rkYFmqVeYv5uC2yBxsWu4d4UPO1nLTwdHhaI/N2qKEf4/KcYB13JN1NRo+9hY3ucIQ9Ew+z76vNvvsPrlLMheLwdcWseEhej2VScdprkT5w5uN3hcoMQuZ7lg59Wz9FpTD2sYTHJ9UvdcSGkKw5G0TNGyBUaKlchBTbtRHcJ9om6jtYXARTU0BN+wv4A6yNle7yhuKt34pqF4EoDJXna3ffG1rbDHoXROq13uaC9ytxXBHJicN/G279WFUW5MemVGe5T/p746ztd58SJmh3Y0ZoRZjpjM8R2/+3muzc+wIQ+so0vLmfUj3kEsjKkEdau0CtLG58k42X1TDHgAGzwmVEf6ot3H5IS2TA5D8JfiuYpveTelZrLQyfFVVHRKOVTmCH9bSWcsm29Lr+CgOeCB/ywPl6JMSZZ8TKqd2BXoe2pxn8VjweF71tw8hWTznfSR/atCwiCrwV+Pv0Csg8dcmewyzbeEIo3Jh5d70OshobxB5G962y+F3efMiVwMNvRvyBaVwc7fBh4E+Of6WK4sZaNJJITY5zwi0vT7C2Bz08b3BRuzvy/MT9eAfxT9Tb0j/i5/XciLiBQx/23OIl5eNF7ApnG+Jf0avarQdjJIP5le2zBioci5mLeejRx+Oy815fj45iFL+jdT52dTBPFXKd/F/qVL+WWDEuH5vibPBPNs/JUZWp/1IQ+tz0rodfmv2vY1IkslIY4YYYfS9LfDcOVpmId1eTsE9IcIjfcO6T/585Zy+dyne7n2XQqffco7O/3XwhKNYn6aobNq3fybtB27arUzKXaXd/jNpvz5Hv4exnAm5Fc3dVfofdpE+225jidab9RqT4jVuyJ5Q/9Zn8wgs+ek6OEt0HS7WdbB2VYfyXaTP1iG6RPNuFwP2lN7ZraWfrq1sHvGfyaNhSZ9utos58uH8J9uy+y7yya5JvfC+6b4VMTfnrYi5/d6KaH3QdN+KGEXvA7tvRRQIzWdq/aHJJXpejLETwF+dLOitiBfVWxGjgbdpyN3zBb0VsVG9FTHGiInZvFyeIuitiFfUWxFJIyZP5OXGAkFvRbyq3opoNWLGSbzcXCicyXMbN3vbrLQx1oiZv+XlVqdwDp3buMV7rCdt7mHErDm83LNIOCfMbdzqXeBNW+OMmOd3vNx7qnAWzW18w5ux057xRo2XJD26PT+q39sTBy7p//aE4fb2ob3+27zkn33L46glWocZveVBb9u1HBgEn/aOV/KsJPQXWai5gC8U/f4kq+/PxxYjLeko7GD0WlWfvr8Jxiw+HRDOt3fW90ch0/pCYv1DDuoLaeofclhfyIT+ITP6Qqb1Dzm4L2RW/5BD+kLm9Q9p7w0JCy/rH9aWE2bvFHZoTpiP/RpdhQ3KzFP6VP3gXvZWZpHSB+xnZUqfcACz41ymIXu6MmtQQo6OQ3yj8e2Frw3fUfh+h+8P+Ei/b1Yn3pIl+v2wWWyiUclbHJO0eor8nNen6Q0tevPBxy5C3JmkCwrcZ4w9wrw+WuV9VV7HPDateYVFE6OVtCjzeGP5L3AnNDd6oy+fOZ87X9DKLGlNmhP6u6SZzpnS8izkK/8Mw/NIPJTHPBd6QzarY3mQarbIpxGjIxSw/Szg9zwyyz9BwTBIK5Z+f169nyo/Jxq0I4hXx9pZNo3rF3DdgWa/l3U0fuJdFvC8Vcf+yOj3dPB82+lVUpSwTaKEgOdxWrHh9TxJ4XNz2p6tbTgQYsOfDbMw8qO870fe/K+uzc/vzqadlpPWKXGKtH98MiTxrH0cvmRvyodz2hZA2wL1ftKiSrDgr3ne8lzo5uetY4vQkn97l+Uh/UDPlZ7zRQGg9pZnP2+oiC20Pvb6WTyk/YS/gHWM+5d32Yy4h3LpaPzUuwwUjWowS8wwmqOTGM2kIy2TORN4NF400gPbLNhCTgy/eSqkCTavCpkGG3hEHgXty3tUrWJ6wb/S63D56u0VWoH3tMSF56tRhbDtHrfm8x+8hbTWVuvZqF4MvM9zIYlZaJe9wPsRuMWCPN3n/C6+3gnVsS9/yGIB+cS9g7159HK86+fCwRhMhIprWk96mkmPNOk4p/cmou6YYly/K0U6pSuY1mdG4y2i5h2udMUKpvWRlsJNup/2hft6RrqiOLtXxfMp3q8M/puZHi9vqHT5Sicv0TiD3y7vFfipw7eWLLeL7Huag5ZZTL/IojGGtBlucs5koxDjdcbPyGebnEdZWJ7JmpsC2Rjidcn3eItJ771RhIfeYmHxKGuOBtW7LjlxKhAnRHH6sC07j41bpudtzM7sDvTUgT49E0zETJCViScv668DynbngRT8Sdc0afWx1DvZI0rq1BgwFfXys+GVA1U9iNa8JniiI/SZV6iV5xm+Wrb1Rz6M1pp+iG/tkymaS8qzOQrn6OFNQZVfC+lX6peSVuyyaUZ6GxgXbq1kS9NgpWeoVumYq2HNEwdmayzXhFuaIHtBqqAYu8OneaLXdZ8AN2mrGoR56yRfrda6+aqmw5q/XIb2Ex5tYaaX6iiVHtghrOoAeieLZj+i/FTfKtTzgljfO1mjLEiS0YOMM+mdenNO6G1p0a6AuA+8+ygflT7LV83mRXt8HhbsR1ttd659ZZl+o3wW2wQJbn/UwZtHdbBUHSaQW+j3ulq9jahHnqoHYCBek+LIt6T0bjXEkfdODANFWiZ6WKFxPdC5Z2LchO0msm0zpDercxT1Njjf1ALXwfubzEArhCspvES1niU36ZqrPYbB/ercZ8vW3TlX63SaBV5gJEvtVPex/eo+tF/dX656lFHdX6l+lKm6V+i6j/tjtu7jHsvWva/eF7TsVOdNus6bf0WdLVcqPAB1XqE53cYw97Hh5mjm9jmk4mGqhqT3NSw+kC3RGOnMPiYXQ6vJx7fWcf243iHaCrJAPrzXBzU0zf/FX+jD5pwZItpsNvSW6nQMD8X6yuXHsBZQ9td+lOOPy4gndpl7qNms7Mt9wvBoURZ3kbOPUR6sL4/ArvLQdDO7j3P1uX37OP9x93GyOotvPFfLWh2hZyStnKp9GldvcTb9XTnpv3LT266G4nUI213x1sfxudHHvXPVW5RzG7/2Wl5aS82Tnqa4gd/diD49g5o74TnRZzEW5oSe9pLfU+p3g5f4WJUKPPRC5OXYLWj3d7KNFSA9eC9JWqoG88HC484HjpINLCbE/Py5ATF/t7nDwJNpucI6T78bTmuDDmpMa4WOWnP1kNzP5/MnyS06Gl/wCh6QjlHZ4lj8+JZDA2yyV4Lf+Ru9h273XKre6fyqak+MA4/jrRzV0lXFJvtoreB5rw98DsWEUBzw5hWgBV94Hw74gj0fOMGWFwJsc76H7x3yB/cPmR5a3+PfxL9SKwtvUGyvFcZ8/5HXPCpg094R5mbfnOh/5K3gvb2utHzJefqNxMojs+9q+9ne0hKbmnew3pe0v3ZE20F7GpXHrJk/p/EMI2z4JG8ijaQtJ/vo9rekMWhJ9ebZN/mAZIfSJ06zcojp9TdQFV7rzpc0zl4+T/OXes8/xl5ms/i/0Ct/QIoZ0T2N7NvzNC/94zz9duBo8Mmz2F4uPzqZFnz7vcOclevy1mXluvk5ct38fnJdeF1WrpsMPsvrynWOyNWnPX5H9i29KWp9QeMFY9vO0/NBDHmW8y+lQ9LduO+8oaY02wcSH3yNTot8xlel+b6Q9+Ajj/I41ZDu4NvUlhYpSHzwtY6W5HP0nmm5t1E9zqG3AY20MVnZeRXN0HsZ2TcxqS7/Ps/V5a1ktelyihHsfcfxPwgrIX7ngFNAU0kWzueeAyrYKbxtwgFGmzzAaG6y2SET9jcOkfvDLjGT5+fsKb16hJ7vDgnt3+/tQGfvrJ67Awz9Jqre2fWer/ulI2rYE9W+Aa2p/n03p+3vE5w28q1UL3Rn3+krQ3zSJ1/IduzYcQbpx5xqVFY5Bt+zpaWeTbaEOcljGU5p080DWfN9kORLO6K2fSrtGNomm8QtL1/e9ADpNLTt0/r5qlXgN2LiFD5JWt65UWE3QUZ3mnaPehn5ko9DPoIk4Cxe/ft5U62HtEUPAA78j6geva0gD6nc37g3pHW5UzwxX+tdXwluoyM0oFcve8zlLb95xVRvLIWZ0+bwvpf5ag50ClwXaPfvj3AqXZcRZqkZzm6uywyzb/d0xrsujNkXxjkHui5PmK3c3znKdXnD7Lp9newbpnaYPb4wzL3MdfvC7It5YW5n3f4w+9MfaA5z3YEwu7ozzP1Zd16YDTsujN5x3cEwKz06zPOy7vwwG39SmAez7lCYLUiHeX7WXRBmy4rDsLluJ8weCYcxylx3OMzeHxjmTtZdGGYvloUhI7ruojCb5Qnzwqy7OMwOFrT67LpLwlRHXpx1l4bZGG+Yl2TdZWH2m5YwL826y8PsBMzZZVn3gDDbbY8wL8+6B4aZNTrMB2Tdg8JsbXWYD8y6I2F2VmWYD8q6K8JsSwOdOnLd0TD7pD7MK7Luyppo9gXEqb3nGghffgM8D7Ps3uY2JuTrCOwIfa/WqWdgFL3OhOcCdjjGWXY9itKdgHQk09fzuMKuPso2ix2KkTeLHaJ+D1O/ber3YPV7kPptV7/T1O909TtDjVemVr0ZqyY678o7A5SMw1gR0zoYaa4jnA647uxnM7YLurogh64u+Am6eiDGlO3S1XA/unra+dl125nuW6Q65Izz9brSnFDc1jsRNlPvLfC4l/pR2QviwqlsazrcmISZiXSn63W465H2zwpqC0D7qhs/JrojyuW7nrkH+u3GyjRgERMLeFiCWzeQtwm8R6w2GZDl1n8tp2TuoX571oi0mA7KjHiWzcIePwtD2qR4C7wBT7l9KXeGzG3325ecmpbTjJgHZY1yy/KV+zd45k732/fdmva0GzEbeQBCtDJAMW7zIUbgbe5MnXu43376jrR9kBHzLcjWNFCe94xwjnDOmPsbv73lhbSvzYgFkPtvKTxlBrzlxkdy7gy/PeWCdOAwI+ZdgDlmmHRT5809wm/v/Wbae7ARy6OQxmwIn3uI3546IJ13iBELIoQfK6n1bq4GvRMw92C/HZmcDh5qeCo9TZ6TPZd6uj0bPBnPZs+HNb6wu2J4oFo/1/Ph/ee76+tqDpohDzemGzNz9k2yb9AeHDrCnUd0yIbzc9+hmMmPyJm7Xjhfz10HjzvCGIkZYqTpsMoDaHWYTiM4bDI3mRObLE0xFTLiVG6KIAvm4NQ7vTj1m35z1we9/kf28//k/OycdpSRi5uf98af5c75emx+A39HjZO2o44yKh16VxacHHgf2q+hnbqeAxT/81V+7/ySd4GG07ToLIyFAbS3yu9S84peZXMu6L9PMcuYIY5y3+ZQOpl3Cv+NMV0ciXBa5qJ1jiEIP0aNlyqbznrE+MNsbvReydVbBjabc9DfZGXTZoP9J2x6lWv8NHLNORj+w9tWH2tUTiJd8nWs7aZjjUmWZYJ3/MHxtOw1iI1CipGeYshRxo6mjKPM5nMM+AVY2y2I7fV6IGP94Eyn/fg/diku9l01D2/ebLJPneOcEirnqJPJNefQv8ndDpl24wnGiKPzmNpPbZlzCPymkV3V5+gCbrl05qQL9HnOLJ/giFnyGKNyeMuEMjZJStF8kM02G8JDe7SGeiWXOIIWepneMCFrCg8fp/jWfxIH0H8vt2/+52z1Bfo9j61MGE5Bc6iAXjT+9DUwW5RCnybJY7uWf4gfsBRfe7vM5VXXXaDfSXZCw0We++KxDWp4NORSsUO/DJ5L2bNnYB+9QMtJbdHjFC8i3V1Mwk3aY6UZIZ22WFMhvQl3KveEHFEV+5jH5CIeMzq5UxHG/D23scj+MlgdKhQEF+cPcxtL7ZeNmIE4Zien1UqK8VWAYpB257DfxyjOWjNmIo6FOL48FedrH8WhM2IU3m3FLIR7EO61Vfg3Xgqn1zvCdoHKo8tTPa5ITDw2AI42Yn/WFBOoZWVYOsw5gWbMkeCCemtixXRNrGxNdqqFZ6CuhSe3Fk/oWvgRnleswr/Po3BaDabwV/0xP8KDnZzCflCtDIKvobDTglS7tnsBlQaq39sTYxL1a6KabWYkE7ol+0fokv3ZksP+fNW+e/pg4B+qYeDvhYG/XMW51xPzIE5A1+Bjm8IDxHmB+6TwlYGYnRPuy4ZT2D8CVMNjVwZMJ0k1XN8WM1DDiVTDdUoTt1u6fYAu3e7rgUK3B1TpNvV0VMX5UMHAJl4xoGvwpJ2tQdhXyn5ci/sDsQDC8yjcZs5+FOMTFSOPOMy8kMplq4/quuBp9Atq+u6xMRM1bQvnaV4J8LR6a+I7SZXyrS9bE0p/n66Fj2paz5wExdii6uqjUgKlqpSnfTGfW1fVB0X2Vr/q/XyNx6/lV0cLxUPE6bqte0ZjAKXI9+sU+bF8uIIB5XozSCn+Sz2iMKjUfk1BfeUDAY/zG2rLVwtiFtpybNgTU23pBHx76+qfxJyhlM8z/t66+nXJ9+u6Uu0CAxhmeapfIIudeuT1q587WrcGe3EkqFv9L90DQWqDbvUb+S4m54WDA1Wcj/Oo1rc+C2iizktWxjyo84KwXcvCvmI1u99iB+y+Gu3nwji3RoU71ygP8u/+FOu/eb11ynNcKPVihTfIMIIIK7yqjl5dxx+8BNlPSEZx02z1xrxumqCmKf8LUgqnwhsnWSmo0zE3HQvn6TG0mVHbHjg/wJxOal3GjoHuhvMHMo8n7B3CnDRhLrXxVm/A21f7o9x6fZyXi8+3BXpxKK9W43ueqpM9WLk+san8rWqEaIx4RuMmxckH7ZpCsZ7XWBTQffZpgNL8LweL/tEHn2DQhSJaizTeOs5IZtJ1+5S7KXm2tVs5tfa2p+Fjexm1d3kptdc5KpwfZB5vONig2vpSMLc/5++iPyM/wrBq5uyh+jOosakmi02ow8f9xkBf7UN9tac0vED3End7CRhY6GJgLM/FUh5w48Q42jtEqJVc8vlMUKoItdbF7U9Uax/YGlDUhVp7XZnqXZTjscP0oseJ4cBA1eJnwTH39e6k3t7VPbOn7r18t/d2hanB+v5tyR/KHIfcDflua0RvL4iY0K1xfhvOD7twUn0O+VTD+k0Fgx9yWvM2WoxUFCsPPTxH9bCqn7deMqeKoEl+rYrqvEmrAHl6/L4kCQ7POgG190twiJZrOIBnkKXMA7qyO3NOUhQVsNjqD/h725V/IHMmUL6JfJcu54Xzda/8V/eKoniAZZhi7RGMSXI3q7pUqbrsQXUJaoz5RCoeQqXRs+owt+9LlKtBtftTdSpV175Kt1touqpx7HMXxl7mHWpAwtIY8INBad8mSBsaZuMFtXxrOKD2jVTLB+iW05p6Plpfzjz+sBFl4cBopuWfqQHMz729OpM5w3Ix9PD+GIq+KHVHlqplnjsSZimIBXWt9Uj4XMEiofBAj4SXNB6oNIU7YU8Rc44m99gs9sgs9mzUEEQq53QatRoz1ehPQGrZMxzUNPI3QXf0m0TNKOUXJkFjYBNBI6ChUaihgXHY5AmEZQywHMucYwkOLUYOB5V3ojs7/zOvl5tz6/OK5qNUK7wsO+5RI9WOWsjQ5I7k90FMt35TDsQoXWG/dEUu1vWOnrzsONjWRwvyQceFnnl/EARrbwPkpsnknqXSNRC0LV3ebxUutL1Erc/TrQ9T6/kspyMsI8yTFzYmoO1hq5wpOjjuY37sfjm8Wv7JzBlLeb/n1nF+v7a9R2efUU6LbhelCMbdXv3a7dU65hzU16vvEb+XbZXm94KalwiLUE6rwvmaLjb1tcmli+/1UhKVSrq0UdIY9A7zMOfQcL4eGyertGMJjzy6xHmKKhTVEjyC/bAhDGriTAqbDcwTDFuNLOyZjBqVM+d3BJNhC8BvCZc7zD+UOW2U/16afsnDXJhUSCrvG1VesVuewluPhkNOGj5EufbnbgqereHJvRRPhXtUWqOMOaeQ+1A12s8gjjRf05bPNEdKeRp+teai0pkksXgbvUhH6yvk16b4h/1pbdTUZSE3QKOpg6CRr6FRrGbGAqJDzkF0l8iTHzabWNjalznHh73lCkMyx+bwyt5ZKvcR4EWoDkcrV6mqZ4bKctu1QMtIKkWCOSe7aYhu8gbmjCT3WQoaI1ycqtaQoBieMMtyQWdpiAjQjji5M2oGPJnwQ+qSdtP4gXTOiGyqk72UyrubjXxCLGxriKz0umnRX5Ec/JhciRoAGmcWETSQAPzF7sAG8HhHU/tPrqQdZrduBqhEEeV2kEEwD1snMTo5VmTPtyh3ejUobGhaNEFjg5K+QIu9DaoWC7waKsOU61BVpwWuPDaxTyKy9cxxqK1ok13SC5FzFH91qCvhTdaUSWEN+KQ61U5dM1uPqEtVCXupvtH1OkXjwSEBobijStXqAmr1SLR6GlodNiKq5yfmttzsZM4hlOPRppY4FzGnhNynqJYfhJbntJpqYAL+Vr3GRkunAcewV1+aNoWdmsYe1CdVWwVMj6gi+1iPhl8Jc0rJvcRD6eg9JXqJkdId0wsBJx629VwBDpew08LsZ2veY5XlYqjVCwVLQaGNMMlRo6FRQ8IhSIwGJA75KUgYHYxOFfbhwDy3VT+JA4Zuey4kMHo9CbeNPwEL1fIi9LzuySV6LHiLmbNPHz5ncaet34pCFuddSJhB+Gh6u8p0IWGGPbq0BWrObDqGIBHOhUSYIDEWkGhnNG86xxAkhu88Glr+j0aDilXXDxJDAAld25/HCvSmpzSLFdTfh4XtMreVlO4U1SY9suf3YgWFH28pWHp9vVBYolIc/xP4UJgLhUKCwt6AwhGAQhNBYdrHfH44FwqYJffMhcIpbvuyMMiZG9S4QIst3afHmNm1pV20uG8MqF7FGEj39btu7cCdWhu2QO+8Guczbqt1SV3evhZHftTiotwW08tRfF+0eJZqMb19Sm3ep1+bf8ecmpw2m3OZs8Bt0a57XrWooJcOnuLNXamaaPa1ujR35Cv6XZbTZ3rsR3LHvooX68X5JXbuGlduK4tzW1lMrdwPrTwOrYRscEzYjKh2tvVr5yKX2zpat9NzKnMOI/fZntzenZbTu8PcntVYS7xF8EfYPfBH2E07I27LvbpFZe588ROt7qVw7rhWva1SKDid8BM9XZILgxKCwQGAwexeGAz8MQxMjc8T3RYt6EfDie4T5HKgoGJp2ranpUcE6I9H9/sxCm57/jQU+ve/h/D5lyFB4SdoqlCbnfmOV3Do/Ak4lObCoZTg0AY4zAEcICkZo0lCABxaCnNxATy8OTsLC9XXJ7rYkYv15TvTOxPprGH9aF7jLmnezvBwFuwMjeJfhobdt4a0SPMaVp7igxRMVKpFPwGTslyYlBFMDgFM5gEmo3dJ9xBi+lguFYD8UPuLVMAK92KDbpezV5Yf6muVSxV61681LZy8S1qYnQMJ27LxK3vbnOW4Cn40b/bOFhoGexIMynNhUE4wwOyH2DmS4y7x4tR+eHHaLvAi8iO8SDAtuWWphbN7H1x+jlagPE9JP7wo76UeP4kXCgaQJu38fjzSwF4KcoLdxyP9GDcG5MJlAGPOUVUOvSd4v0X7J1lInLITPwC4eTSG5HIEOvfxORxBot/oKGG/Bg7O5J1HR8Uvjw4FBf/OULCR0srS0V1DYbc2yE1yoIaCo6AwsA8Kk/tBYb4rv/0UP7ArCBT18oPHuK3REDhEQeCYn8CEkl4eXKep+ZV4EP4RHpT/Ih5oCAzKhcCgPghsMnMhADpwcC5dmA/4+tiuR0QOFEyiDC6l9GhuoPFXjIedOcMsFmRyOKV+fKGtZQpFI63sPNMnX6R32XZq91zd7khfu9M7tVudAOjXcmf3X2q3UxO2GvqNgEG9cPj5lg/Zab50Sn7dCCj5v6ADuv8rcvu/og8OXxk7w6HAhQNxY/In+hsceV/LXUmv/1ygMN+V9Y7OkYtK3dGhsaSqd+SfolId8mvx3q76lSM/mtvuaF+7l/1ku3v7v/iX8T7IdsaAol+JAYN+xDGF/2+pIGrw63CgMhcWlX2wCBMsetsEWFh5/Xjh+cpVlOV4eBYSE/Xaz09AouRnIHFgDiSG7jwWFv46OIzpbXUWDuAUyn4OI8IKCrFcKMQAhQ4NhetkLhQw41qL+rXn1F8BhcAuOcbyn+AYc6Ew+Ef4EPyV+FD8o7FR94tjQ0OiKhcSVX2QSMjcsQFJ6tjcWfHUXsno53mD/nAAF/ar5oTSXh4iOzf6fhUcaBWpPxTG/UoKUZ0Lheo+KDwkcqFw6o8oxE/zirkUYtCPxkXwV1KI3XbGCLUO8gsytWq5hkOnraWIPurwU5KVhkNNLhxq+uCw705w6LdmYjpo32m/zCdhdt0ZDtFfCYfG/+uRMeRHIyP6K3GiNhcWtX2weJXnwqKQ5cjYqpULfhVOxHdBJZyFv7zWUP8jSPwKudKTxZz+kJj4KyExOBcSgxUkCuhl8qMJEr2SFOQFM9xvdCxkznG/LEk5P4JExa+kE7EfwSL2K2FR+CNYtP4iLLQsFXdlKS+LMy+vY14xhHllPfMaQ5kXUqEXGO4FTnu9jcxr78Zq4sUiq4uJ3iKw1Fk5unmoz7Ltq84HM3bqTuF0Lpnu+uyH7zh8p+8i/XA3/AR8i3eRfiSdt6QzhPiW7BRO5/WT+Og+Hd2RPncX6Ue74fPwXbiL9GPxteNbwEiHgQ73/Ez9u3aKU+rCYIob50x8V+wUZ6CbzwH4ZuM7G981O8WJunVto/Of+Jbiu2GnOOVuPtPcONTem3ZR553b/CfWdx72yQJ992Fa6ARjC2PGZsYKcs/Rri/Inpc9vt/52oPXZu/OnNDP//f3Z3WqHNt77ladDb6gr5yOUJsviz9ZXWLPIvwwRueGYkpjQK06qZ5mxxgdLGrrM8pH02l6tI366dLfM/bQOYxdDuC+vJqxrx8Ezj3J2F5oQN57jMW/ZazTz9nhhZyVDOGsqYWzm/bh7KxDOHv6BM4+Xqjfvty2grPb6E3EHs7Kn+Nsj5c5O+UTzg74nLNNtmDbgeoPxAW7doRg/pRgDW2CHTNbsPGnCJY+n24H6DvHL6L+CabP8nrZ9GUnGDPOPdaYcd5xBulQmiz8SgsL3SKcLMleZkulPaZlvMMmm5LTKWOT+SzSCAPT0zP4rgU9R6pbpp9OP/N4dY/AcqH8P5RF/Tpt3G+NIs7G3QoQO8JpbmkqZJOkKRY33yzpPkK9TzKfTEjJRwNqjszXd18/dpx8EXR1Jg260GJXUV4vzjWmvXSiMW3jPKNHTHu5w3jN4KJnojO8atLHnO7wtxSdwl73mOBIRnksthm2uzNxU5unLewZkbIMyynDr43Py30tQ/JY22snKT1At3l8/lF+U2m3in/p+FuG7MHatuqw2z2+wMhAPWu+0ssmBQy756oUfuP1zeeB6kWb7amMwuk00XB76s0B2CUrCCCmF/GslK3LcwbEHdIlA3+/ysEf9zVfqfRv5fip8v/q5mqNtNxcBwdgR66WOt98XtumOeqOO/rBHGX6mXJHX/YR5a0wT+MFpqsNzxyMUK1j7VLAkeiGwyZxL3OcSdIrenZzqiYZXtkzviPaaN/CfEZmz0mWV9y1+9wDd7NXHuszO0JhKsUaZbWySQztF0gVxa/siS5mRWLcuKejbfOoNq8qnXPzQk+Tzjk5UhayeaFnyE9WyNP4nHH1ttyTWuRhc8YNxYxCp6HjH8bEaXzuuCH2BLPtZGrDC74q1nby74yR0mTzolt4FepboO5n0N8raAONZSc6CWN4BVq2mDkFk7jkiwuKBBv3dOWTIQrPatp5/UJ9d75t+UlZLVu87eLZhiNTUkinEL+GU4Nfk9802ipUugh7LJ9nJDidSR5h7P6kT5k9e6XwqzRlfVLkefSM0VYnm+QVxoinDFYHqpWT1jvKG6QwuftTPmX27J3Cr05L7hFPSZbv2Wz5eEtxX6qROpXhpjJUKkPdpPykqXicW5pk8dG5qdyyTDeVqVKZOhW5dVmT0NZJBvKciF+zZ+IKQ+Z1hIYqrZZbDMPcYuaJ4W0Uk/CuDr4jDYt06tmzMM7z1T+64+JVvTDkIkvpLtD3JmdUnWTE2AvcOZA0atDNyTnG9Oq5xvSaDmN67Txj+uATjenx3xpOI9HMGdHZxoy63yla4XHp0uSLtD6COaEGm+4D34y+I8pAJTaA3js8yWoRmnBDrX6hScxn0xrTxs3ILetfJM7co0Ew0Sq8bFpT2iB7Uui7hvnAfUPRlZkXad1jlDPd9dlwJFGqp0NUD9JmsGHa0860iWljw8lPh2NcYylvKuDZe5CdF2XvQb7E6R5kOuf+ycz3s3PM/H53O3Z7POt/snuPUeuaPfsi944yqyM9sGzOQfVGdBLdXOy7+3TQc1ldlqRJlqvZyXTvL3chPc3HowyDdBGi345W2iANdfdpMZvROB+99EfettvJRlvTfGNu44F2SMyJToesRtoa97DD+nYC8iM9EXcjv9sZU9p/5/MTSKOYmM/TZMr5/HgyjTnjdrcrJ/rMIgZoWybGwArWMW6k3dSm9MTaFgt46F4IaRvb7PV+69hzQjG4Ar7KP7X69gfc96EeJf3INOv4n3yAbIC8fwNs+1KYn0yEBZ58lmwIC2x4tigwbtziC57eenOABdy0zDXzbs7z5T31/IYXM3luSuaawZuD/uBTL2x4KxN0xvF80lqxe34eW7x9zgFJ+8BPAsxjk0aPt/Lzefxz9MMho+ymSwOsrfxko6NxnO2zAj5njDPUyXMio2w/q3rwKz7V8OdNFf7gVOkPxPOc/at2kF8+/PLhlx+Yauf7Pd/HAn8FhuyQt/sLAi5NVrf+9f1uzk9dOAAQpztk05dbikcS4JoW8yJx5LgnK0eWFQP+m3gZ8HE+f5VMWWSMG3ezwQ2+JxhjJgoNJopMFq+heCUq3iZejHhPNpGtFLYNTZQWYZJMhBlPTiQbwowNE3khCsvJqUgeOa7IwGfhs48c5+bnd9MG3HLy3DyDbikFbo4OcvMUMuEtYrycDxOhMFsYShnESxRgTjDVfaL70Fbivz3bb+HhUKZsBS+wHUFaPB1gRBs/uVeXH+lmXC4LbNLouRtqsYL7faD1cty4W4yQbODcGM3HsBXcsd3UAZ16fV9q4ajUlajzCp4XWFxwi1ApxWjAMxb8PW8TJxsrTL9vhZUXaPPONzzb+I38ceEJsQXeYRhpc0JN7u2dPj24fbasLsRvl7v3yRtH2E2GT5umj28IabpC85LXHe/WCkvJIHNCmzjpM8nA9irZeKaA/DBmRCZGfrDJTPPcgybYZqWPuWEq1qu9sVQeiOXmYWQmzW2bYBc1+TjN3qQ7tUi+NY70Yt0quMwX5MuZ1pR1KwhIvrgJRAb9Pv7ppnxRyrRe0sErNN+1gpUU0WxBlHUFLy4ku9JCFR4RAg43kt60kWi54Oh1A71eJIAnwiphvCRuC8jqpK1VWPDzlCAHy8jmsMLrMcnuBYU4rcwZcvetzvctxyDPZFzwh1pOkYyPcfKWB60A31+EQOtEiDV9OgmlwV4gWFwKSAKisMD1yVc+IPZFBay5Velhk15fmKGCrO26kw3hQ10KQaWDRWoGvS7oY80yQNou8jygXYcaw9roXrXS4LqsFbSqeR5yye+5a01Zz99EEKlJ32jYGRJ/mPKkvCitzZYzK0Dp56r0RezRM/KV3izq64EXW0pWm9s+3l6wCrMTP3OPFcL2rBAeMUb42OKTVxgesXjSrVwajohH247W2E+c8fCmMpbr3izljjUnL25eYQiPTtEvVMgdi89aYfi8iyc9VfjkxEwzlTVGooyzV5heufjgW7lhOhJlHHNyr87Y4RNRRo6bdImuOXvxpBWm9OoU/UKlsWPx/BUmyj/4qaINbZkJcw9Cu+KgJKAaZ+5xM6bHfMOrbpVBfrxY687oiL7M24A/T8/tCB1mECaRzzHAgac7yIewYTlw8DUhSN+D53VwLPWSqGI8SzXlYJINdsQNkhAYyxekS4n+sveFbaZ1I2Tvei68OPeu5wxQBc0VUr3OuFiP1TmhvRVXQSbpQeqIFoCH0Xfrs7rpll6s5+YKfjqvEKfzOY1TMXf6lK7GXl2+F/fXW5Stw6W9/imb/PPcPK+E/0vK/3DbhxY43Ik54eEDStnwgcWsbfXvQY8CfIUFOQx42mYRR0Z6LpjoGZ7Cr5K63ie3Y44Cbc03+6XFgFnh0WmP8fiMUTqtVGmlSvshuX85pVuqqVKavSndMilFr+bhm36v8BD0x3IKliOPlr3K2XJPgLccj7xv/r2x3Bvgy22dd8YmHpt4a7RoRMrjtuifyyGFOiNaJiClQMpZSHlD/5SLbZ8YhVEzSTBPD+nb86iU75J7lKBaqTz2+qU8Rv5sHh2hmUrnNLBM6cGjvnwbfXaC4r/QW9Mc2VJJWsi9XKWANKTy+NLpoPvC+ZJm8Lcgj5BUAqorSMpaPInmbeJSCWINhiHGGOMYaUT3GosPvtnkJoWRTNdgmmKM2cSKTMxzFjedwZM8Xs/ihU8uoBgE46dqGkzLHGNGmdOC9Oau0qOme/5UGKjsxDhaly+z7au4xGLp/+P2FYpHrv3THv+/3UIaeVoGnok2LnJlYL+Sgf2uDOyHDOwMh2nAnKTNjug0+zVXJvbLuQceYj/TTyI+hGUmZw5FHgg72J49wmdQGFouR8m9WeagzOS5jW32aIuk4XFscYhm4acbHelYbTefDol5sw8zuKdlQYQpN+T348EzV3hAY8btaXv2JKkwj7Xdcjp47cn2oUbAntf4d98JthOOa8nw9VEyzGLW6ZBNJtqTTZ3LC8il7eYzDNKPRxL08aCV+WptRs/r912iddTNGXck8e+K1vlcHHgcYdNdHGi7WNeRVoTaLjldSfjExZGEL5WMWKIkfPgZFQbqHNpL3UJ3aocfa6sXSVyqam44MP6e0+wYLY3AHGNx1a2SS8ds69J50rlDyhN9DpoQVnlaWTggB5IfnhxJfUt8woZz4h8VWs8/N6X1qWJIHVbSglxXmG/k3Ldfl5Wxfq9kLJJpqN3mpRZ7immdyfQighMeyQNslnGC0qM/XrUIODMcXIPRZmrKRtjUZvVRti0eU7688GzujByeMdhIUEFnhON1pldd/jFHb+5oab+AjfKeB0n0UNtmjp80DR/H2vJ+r9aRnvf58kbmBdnreX7e3Oqu/OTZ/p7WFH7j+5P/qLy9mDO1+bUk8phBmpeRolH11fJnyF7NnMEHB08zRgY9bAGfZWO28sbDC3g72YLOsEnCzh/RQLTNzl8hgmLNvJ4hmwPWDsBB6Frx+ng55lyqXxPshTn2oKqRQI1AFVEjq8/ek4xf6dYItLNY12g22cEDBSZ57MDBeahVnq+vVoYTACwDPafWsVN2LOBH20qDfWgzFywG+jE3epxdxQrkQFe+fQb94ycdnmwAa+Ma97RW1eGV/2Nt8scY6NSMNJxd4aDR0vbpjnmhZ+Ef/4hSzjL+YHREH/RNZKVyh/r79IyqWInASPT0jcQ1h7YsuJ8pn9yx6OLgZtvibT4d2wcpxRmw5oGWW69myg/xr4BkW+E7HTzEsfbNzB/YHCQd+Tp+PvPlt/xwFlNuxP2UBfIr8nXeCAsVFjQ3373HLQUF3kRBqKC1gFaVTmBmQYBRbt8xf5jMb5i/qLGkIDympJwNKwkXtZYMZ3AXjSmxmVkSZma4iJlFJSweN0sKkJpc5AufikbEH1NSnBOfYrihoT6Xm4OnL4cSVlbCxt1RFi65vayobKEY4itj/rI7SkoKbi8pKiF3CfOX3FZWVtJYUibHlASYKcsYsmVTPaJkqk/4p+YLk3SD1bFFOzbbNszDdxD9qmMTdpSa2f4YZkpzpClZr5RlDjZz3/TwZd/qusxS+wok83td2R9YyZ8MLVPSvpf04MG0lQy8LHYHBv8dlhDPHhMysuuIT1ym9eM447LriM5utIq4JrSYOZU/Xk8MueuJLyDd00RbejRNoPVE4uH8qCNf71Q7RaPBtSqd93m01olxaAmj55AUfol3j39aZD16xhhw6/nWaFmYjekZpdcbzd3fV+uNZs+hKfyqFJ+MlhcrvxHvE1aczxxPTsrsuqFn9w/UCqCn57AUflXKj8k94gMqa7MEJxQO5aRyVxkPU6uMpDXks+YwxXRGtoR7c7dH2cjdFt6WD33K7Jmewq+K/3FTeE/lN/xDjLI9nH1y0vlG+pDOJ+yWj3zK7GlP4VenI/fwj6gseq1nkkmtVauTe+HXq37tnr0gE+XnrlEO/5JSEAUSveuT0+wm0OR89a+vj2Jd+v0g3Ufrf6aPXpS/to8Q8xf66NKcProwp4+Q8v+ij3SqX+4jxPuFPtqrr4/G9/UR0v2/0EdbzHy9jvyz/ZTlNxegn1LUT2dqGkkjHJyns3uUtMY5su1sTfENpc/3aSoF9GG4oveG2ufQ9J54MWfw8AW1bBTtKh4Ur5y5+DSDVkWkej1mH4ohnqwkDkJppgy9SiGKRpi0FjaBQoSKkym4uyOfx5/O6qSjel7dpXXgtIVONWgG1baCXn5j2ItZfuN0d61Xf6S7j+TGGDuTO5jtpmD+S7M/9Ht/7MauXt3wjQfalSyr555y/lOX1uOidXjNcH6v1tnnhm4gaRZlOQeoFXXUZUb4DKNP5ryvS8ucVFfOgr3rx3/pLasjeqtPv3/oye6xdrn61KOTuAVOIcUtAYooLU57JJbhTJxkWjJloscMi6eEJfvKe7m3vMN6y6O//HuycDmzv36jXv8/9vOnt5q0/2Ijq5uTQl7rytVl5rDJ8J+BPJ2Qtv3RcKLatrjfvsI/u7L7Cvv+7L7CPj+zr7DgZ/YVFuy0r2C7Msb3KJf080w74BSDXiFZzLI4+FR0w9zFztPRadNOMRbHXPyTTzVtmLU4/HTTtIPg2zytbYHx1MQNZy0ufHpiDBzN3AMn2UZTQQ5/G747u6+9oN++9tVV2X3wU1ydZro+g1a6/R6ae8AkcPzZt/MobnxlVo+W3sNYYEw3TsnZx9i/942vs/r1Fekb1P5nu32lcXbEylx9UTP4WcYMcbYR7H27YcJKvcfeFjrHmIxkeyuN7n35vrctm+85/co7r7fNS/q1uQ8WGUPLOBrX90U5U9TYW8enHZgxtnAupk1bYtxVSbp5SRN8CLSGfFoqE6xtGmojBGjOtLaM0TJxINvbELLeIG2h5UaFerFwHIvnlRuJrN1Tbgx17YwpmvlOWPrUi1mN+t2Bje6LimoPh3HNd1AdbcZ616H+uFKPO72XRtpehtPbXvw+cKv0Fjjt3sTEjOg5xvSqjDG9eomrr4zSXrBS74W2jTvHqCS9qY6PTUa2HdFbfAcxtY/+jd6T1+tk17h90xZVsDcuOHB/zmTQlQoZu3WnvtnfYCI3/dqfSK/fVTDYXxBOZ1t2fldh6U++q7D0J99VWPqT7yos/Yl3FYK/+GaBsfMbBC79I1g+vlLr+yI90XOi40n+ZJV8q+BKgzytdxB8BwAvmCBN1WHzj2x4G+iSeS0b0Ub3yt+Cm3T6/QtuzLW0Sini7yOdo9eQdH9/tTK751hLMgXwpdrOKJ29A6k9YgWibTYsz2uG4R0+EVxpESQoM9/0uPNFxSpdz8oDlnNm0XmwrL5ccyd9uTHxCpslSZ/tWUYT5vxzDMeqmvUhcLzl6ABbjgE5yeAGac0VWmvuV6SXrNB93/RglPMJjTML85wHErQ3zObz2yStjTbP/YdeIxIxifkoeqPvLOYZ5Uju4wP4UN7ackEStKYq+DGvyv8YeI8cuKNeVOMve971fLXQOt/WKzBBVuV8yLeA1/Ea4HsOvFsOF5NkPuanc8ExBGTMPIvPbZxt10jSTz5dvfI2gPn8lS1km0nvEqDfe3y0Xh9/gvJovvksjPmHMJ6uALgc9R5Gy5oYeIa1PrtPcgQfUZSVG8FHnAX4nwhaHMirfKNlm4ftHczjcxqvlW+J+AdqLL/u8JbHfk0uJ/1cLm/OCd2muNHmYtJSG+NnY2zr1/MEK5evKe3gTfR+X/QI3yxGuiObWK+fTisprEmFteSEzVFnL+gl1Uo2mNN7rOX8CpF9WZUgo/3yPFm/vn3lxsuzuq87okvcfWWvS2NGIGwvltWfHnbHx0W+ueodVD9mxgttS9lNVyuoxgx681ZrxI/QbrWrEb+RDZ/oZWFjFNt9onpxx+4InWcrSf6rJowmp0Dh7tuzjIOMAmMkR55imlEgVO5iOmyzBEIE6933no/6DVBzW5jH2e6hEHP15vGOxhV22KD1CcCaqzdgPtUwuEr0wSB7FuCSy13+J5TVu9cxbrF9rIf2KTJqj1y5S3yC3BPUXmaWh7u7D36Ny2ytO7xY7fNx9iDC5rvvknhFIfPKIpThGCMlvbh6ilp5OkhhUqHrfgPugEkvONJN3w4MOFOFg6cx44LvqVJaf1Apj1YnhApd9xtw07uqI9SKGqW0VDhSWkg5eZbnXJTrZ7O8c1TqsxjJGLRLxsdxcOrUu3NUPlK9BzxCnYDrCC1XpsdDVHakFVO6Xmd5zzUIDzLIw7FHesF3r4oLT2fHtM32isNIT5Qeg0ThHrdvpTdAIY/TWyF/UFjWgRxjXh3Hy2bZBxnNy5G7QRj1pvSwgD0SI6kj+gd7GRsJ6jfLPhgz4plw0e+ZLGbrtDb66fc2XzRSNrJZvjNUu25kJNvEXfcbcNMbzCN8pCuNXsSktRvqZdJsTr165v2+AGHLQ4LW19CSB+J5sTxgSvAahSmfsMF5HeMussUq0galy/WjXdfI89isAGr+qIfR6LRBj+ImvXgchq1j3Bn27T0U60rmucXzAFH6ONpFlN+rTjYMpBWKwJpnO6LL7dvcOcFLL8SEBqh1v45xF9jPvBYIxPIuAo14y6a3Cd63iQP5SNn/ZV+g9G4iTTCWfzYo5W/tT4Ph0I4dpJtipAQE2OkKIlKN0Kjr3rl/o4q37Qi9RzsezkjHVPulcRl2duwQIVo9DdG+Kn6dz5pD4JLHnW0P/Q/17AeoR8dvrraHeudEP7T/xwry6L0T9ZoHf0oe7fIOREc+ukLzKnNCf1I6/+k1nGmghD0h8jGUTe+5ubpOr9CyT0foEnWKoyN0mdJd2oPx2dVrW+na8tU4Jh6XX6nnV1dv52ekhRQzQBPowqFX2221HaGzaN6VLZJ2rnmlojef5vPsm0PNV+o3SmaxZa6O90mKQ3W25/eeA00izkbiPdmR7jlQSpFGilnsISPNznXPgB4J3x3/X/6r3qkO9L5M7S7qRbQw7vrXwRyCr95tr9I/zvQeq1pHZ/rcrofpt8eI7xr6M231Kf5L79PmMf1ug15TY0yvz+t3cKi/SRc00WHSw0v9SLpRaa2PaDydSaZ3F+lcKZ0/izKtS5rO2lb9RPnZ/dnxV/bfn/W6+7CTr9SyJfF8pyiej/i8APgpJuiWMs3fu6sd5/hXQdVeTfNnId0EmPNCpn6PhrdAmqS364vVezHnqXO0zhdNTfWM3gVpMaLKpBiTGe0TnafWqZuGB9kWKRI9E8OmX5U2gt5FhIwCGiTPRn1fpxchpHM0hQ3We7fP5oYElbyr1hLcOhGPTPwxjapJ9LSS4oB3fqP9LZn7Vu/4XbzH3hE93T4IUk9H46n2QRbm6uhp5DY7on+0D3L7Mfc9o2q3TwYqPNFwevRKPY5JV/icUJ6t1njGU1voPPE79DInI/3x2ifY+4b0s0g3u5fvOLKXL7c1Xw74jOJTYaPzPdRjk1WPEQe82RAcXLpBXPpbpvTeu6fzdaGHXm0ZfoqPFXr/ey1ju59jshWW6YmHEPIWhQRYoecv/0LIKR7Y6GUXCne+aVpQwLZ5LO/GhY+yTSfsYD0Z0hZFtT3Vqzj89TEPZgrv65KglmGDPUHF15WLL2R/buzuXs4r+6bRqKv0eWyihcerN41WCc5aaiyV/2GAb0ygz6TuM8mI8yPdEeXG7orzo5sdqwzO1hRSyMSdetBhtGae7Yf9r9JnGKgPRE4f6DeGdJzpiLO/i9MeF6f3UThNp8rQ2hc3Q7pokZWQdzUmj9AnUl4EZgty76VPj7y4xRTHbLGkr+fYnj3pFrNqj6XwWsYjlLoFfNDOuWwxhK9nuHMKxd47Owo8zkRyxzXmrwsquqE1dl+B+tI9h5bnJ7NLMW+u4AF2ifAF6E2lSwx/YLNp8BWWMFZ4pNm8YChb7uWs+fwoTMO6q3S5bXrusntWNZ8L6u5tGeRhKSPoTVn53riZMmHz5HvRA170nZ3vJYiuYoO92n26p7/7SdHrVn3N+zhvF7Y/oK5012QLs7w049EZrt2BweCVJ9BOe5C5vpDm6B2nq+UIvYrwWTb265x7SJpp5X7GC1uqe2MZBo9/S/wHzWsrpCUdo2V4AXsdrR9lmpBIP6a53CxQvXCoUPG3Z0trFtLFs3Jjh8KbCcCbnSWT6/x9koZKlyOFDGO5UovYhTTicWXfPa/WY9oJ1RsHM/aj18PflLlvkPenSPq18Iu5ZUIml8ulZd4je5ruEfEh5Pe64Hyr5Nqnsr9PvOw1bonXhCl7Ksk3XrDczSUe2ArfuP26sHjcWu6mwrgU6uSYmqMY96o5kM7qkRwEeqreDxmBb5g7lw5Uc6Fe37oebSxSc9poM8wqx7cchbyC/EDHaTnKBxpl8OYqSSfMqG+/1vvyXnd95aGrtf55pLWKKG0H0ob4UUjbEWCTkXZvCUzuS/+lTp99z+YfV+u3VSHDRC/Vo5yTzXF5pIC7avbm1Xrd3WEj/cS5dpDmdvU22Dxl077KLshXhaNX5xLHTNhV2MAc0/na8TiHtQyOqFwm29LY27Y9cRM2D2xGc9pk6q6Cb/g5HrbZa36/2euVPWc6RVxran9b+Xvg7/HInrkKL1/OV7yCnrP3uMZSd50c5pbNs7Vy64S6bDbljpa2ejbZ5IZjbfaIHS0LKtneHtPa7LX43l7T25xRGuT5ZC/37u31Ws2ZYK+bdnThZzdnDHVeQb9bpGryyhYQ6XzD795BWYa63PkLdWkZfg3g0lKzkk22uIGWWU5py+CxqI1lNmdGq/sosHtGeYaTXZC9OdNAdqntcbIb2h4ju6njDyS7pf2Lyf7fjsbL7QUm7UkFyO3ZbJt+5afOVbmt8RhWy4gpbLKHI08P6jAZcdFyD/eQe5RnLLlF1t2c2Z3css9NdTOMPnctuc2+9BFyW33hVDfjvx3jrrAP3CtbN8MDaPuVXyanbsCMOnbiDoJ1HTtmB6Adzzf6zqFsArxH9sLbduFtu/C2XXgXuv3eUhtQfe6U9uvJr1RPfuKmMNwczLvatkDEWbMn7VyRbL3FNH1377nFMn35VpZfbL3b3Ok8n+b+Y9fqNVJnezPv/2awXi+pQzjxpCNlGWSWP6mdhc2c7VjnkIukleHcz7L2NXwVl/w+J/55viBqWM5vYFla17f/NN4tsyMUof0r9g+wWfkuz018194IF5gvnbn0flYtcgU/LOjO7CNkk7DJZ8lmwEY7EqzKhM38J9ks2KzPyeaBzQOGmdV4qgVR3TRfYTgF1Qd+zAsKAsKRZNutOWAoc7eA6botN4an+tBqMeHYgEiLiwwq31NdKz506+KpqRVfZe21tYKWw5V9cK3Iy9rjtaIsa6+rFTVZ+5BasVvWXl8rWrP2obVin6w9USsOztobasVRWfuwWvFb1+4NCVYrOrOuAnKdlXU55Low6wqT6/Ksq5Bcq7OuInLdmXUVk+uBrKuEXE9kXaXkejHrKiPXa1lXObney7oGkOuzrGsguf6bdQ0il0e6rgi5nKyrglyDsq4oueJZVyW5mrOuGLnGZl1V5Non66omV1vWVUOu32RdteSanXUNJtcpWVecXGdmXXXkOi/rGkKurqyrnlzXw1UTrybdfcCR5QZxM7TjAd7BINNhAdOpJdssFvA4I8m2mAVsZ1+y3cACfmcm2f7KAnlkgscIkhljgXwyo0y/IzWUBUJkDmEB9fZVnAUcMmtZIEwmcRhkVtEbsAs8Kz3rPP/wfOT53hPw5oWYN1jAvPkO84bCzFvAGWFGTb6qNWT8i13Z3sP63hva1ZcbZ1d/u4rTL/3/y3F+qT6/1K6fW3PIvdvr/ETc3DjFvyJO+a+IE/kVcWK/sj67WiPZ+Q71kF+IQ3Vu+IU4xDs2/UKc7J3un4sTZfoO9S+1feyvrPOEneLtHKcR3+RfiJO9Z/9L7drvF+Jk79P/XJzs/fFfanv7z8TJ9gW9f3ZETryfatesn4iz8x38nyor9379z/Vp9n79L7V93k/E2VlnwK9p16luvF/SLbCrfHbWj/BzfZrVkbCrOu+sJ+GX2n7hT+Szs76EX9Ou/3/VmZDlXw+7tv96Z/a8x+HXuu9lhq61DdYRvc6ewDoab7F3Mzqidyr7DXaj0XdmqONa9+zI9jnROTZ33zvTvG7ntfoOTUfoJoR0hK6n3+ifbdqDu9mNa7jy0zmIS2u3xItLd81vTWhO4+/ssNqbCPSGrAk5zpxx8+1wNKjWLGmdkyl+2O++e3sR8jqLqTPqn2WlMLoZlJXE6Fxdq9iLOcc0TzDoHMSO0XJMVs41Wia2MMdwalrahrEVpjCoDu2SbqzeRjuZ1igLUneE1jm8cLUcabM50ZuUXe0hCsdyvmlaBB6+cZU9XZJEY7I3PRbnC+aMO8VuP1rJHC/1hOMbTivoCaP0H+IPuLkZzePUaotxNouZet3DZOWWz0PrHnRzn9Y91CsK1jB1kkT5uTWhMO2eo+LQ6kobozfnLRcuH7iyh6Og2xIaxJZzyah9RQbdBLxNnZgYCfmD/B1BUC6qVq36gFZ8CNKcDVZrgj43T36du7/KnANbQqVsFnj7yULQu7vhIFtueORy00vnJyXlts+x6iTBFzrP3HyG9uXTofNZ8X+UD53rIfw9FPnso2gUZBP1OlkleqLbLlCrF3TGao0gt7OTu9IkbnOzFDs6Gm+0d8uGyjVVmw3tNzHHT8dxTu5ovNUOqxUQOie4ZjjdjCO/wqwfX7ObjqPPVGlcX3SdXtcF/6jWUQx9D/U/LaFqkgXV6rUzi/rFED5J/SKVvgSTUdsNh0Kq2Y9DqkMKHn+nsgIuXK9EWXsqOpc989DReLt9K3M44Q3dYGqpHMGydie8pmmNQ/gchWuWcbExGdjqmJNMw5xkGZIweEZt2APs6fCruvvpVHzJmhG0ixYPUAi13K9H2bebvfw/PWdRqtOq1IrUBt1Xum4/XKfvpOs+J2w0FDa28J2x0XCxsaVStfDD/tiYfcu95HqLHarozXvq7Ay95z4n9F+v5b6Ze+9c50Ba4/TyMB9hdkSvoVsI6nUb8i0VMaFhJFhYOm1hI1/5NxlzovfIOHPHmWyeqMaoxBg19Bg1WLlZXUhjlDQiufHUWNXuOeqEKo3HiWyw1CvAb8i+MwaWuwa8F+rfyvreFnWOovJN3vfWaE2FW2tGLxplQ/9Et1DQDoc1V6q67bQ6q+uWXZ01c1Znd16Jpf03XZd21GWMWxc/1aWSbnUFe93ohx2z+HJjMvqAXprkw1uqa9gkkxujzQirLOYjWo4vZ5O83DPaG1a9er7ps6lXbeazR+J3s+39YbPP/KGjcbV9a0Ct+L2vaOPW7D4a4ch5OfVQ+2gduh45+By9AyH0OpMjnKNbmmpBM5zhLRMrFF0O0Y4D54r2AyfMzab5VU8LYeTgPX/sd+gERVe2qf28LUF3LoWMx55BPeazH59d6zKcgllCnzejHb0UpkU6B+FEZ4kuY5bUp9dolKaYoBfchdM0SyLEmJ7dgzNSQhr0trv2P6jX39kzZeaGtPWFHJwN6WAvUH1kZXNVM+ojVyLenxDvWZ0zV7H4LA5/eavy13XhUp+Wgz+/RfnTaOs7K+dj+k30IkWjTcUn+XLOyo1RZgE7UMUrYjNUeBk7XpmDmHfns3T49sLXju84fPNY3xnNV67PvnN6Vb8znX3+V+/Sf1ro8n5nPfv8r/gJ/1U/4X+loXXCeJX7NfgTvzTj+GsM4o8sNuOEq4zp6SsNOtnS5PWyUQE6wTft0SsAXX7d9COvMKafeLkx46SrMeeMDJhs2l9XUYgzSx5kOIXNIy2kMNgo5D8y4GHT1l9hNDVKxsfzkDN+ZMDL2tZfZTSPNECxvGq3bzP6qCfcozCF+pzoySQpzXo5CvWKN3eENpKeDFDJl8j0LJe2f07jAb6VMuCZ02gZHb6Ap3LhFo/H2zNvJPhO4HMgXtqcQq29zuDm00BPO+KS3rPqceKB5hTcx8Pt8bOeeepkIti26bNW0VqGu3/bzPR+fwXTe/w2/tHOR8kNmo9c4F1j566DDr0h23c39J7VJp6w+QbNL86N/sWudO9Rm+7cnUQYycxt425QpzubQ1Ww32i0sW6DWkzjrm083AXkfolOovFpE643pk281uipovZXSvK5ziAYhASN0ricNu5a9K7tlr/nDVrHUdvcGwyC9Jlqr7MnRKO17eQbekfrJCEk6EihU1MvaC8n3gSK540Pmxt6hGgG38K5tycUHzxt3rXGa+BKtliWr+fIrUjVPAFQtpqnKRgLvhtiFU7rQCzBxRYh/D3RtQc2jwd/dXRPY9xDIcgrryfE3P0kU0FwGNOyiX7fV8M8e653HtrQxPTZZaLxTM3m+9BaNWbzKnWergh20rA7vCmc4z6djWhC7eysD/GQUdQ2LBqYtqtZekvfyeRs3yy/Qe+l9pXZNp4geBS9sI25J67SVyrfWaLNaK4szemrjW5foWeiHkPt4IUuVDt3NDOFWLzsl/t1bvRRu7A3RZjXqRJDrK+uluICGetGXYl2z+A3Gu45c3GDMV1eD5p7nTHdvNa9C5HFRyUHRR/GvKrPTpP7/hv0u8WEi/3PJZicMKoVNI9wgeZlanPbhBtR9/W22t8EXlXSPRIVW2MzIBIq/hE2TxtPELGNUM4pB5PH63QJtTnxX3LjAyoTABWHoEIYni27LaZzpfKnTdRwphmeTr+FavrG5abecXlTP5q6dRf+BJ9tN2TPfN8EDmYDzRIsPwcX37tB37VzUJPV6jYO9R6df9X6Q4Lq/CvpRqkQ5/GO6IN0qksC8z/N7z2Lz27U/HAuPrdNW70LjWGlORrDzgNv6GHlxoXuKfs5ocdIH52hXZ7d4v90MUPknluuQllJOm9phZjXUwAa320s4C0+Ov/ae3fmyNWGo05kOoJ7PWV8iDPACYy0TwZneTfxL6zH2xG6j3ad8jpC95DJNL3ysVF5XsRaq2KNAj6NzMvrdZOZB7xoCqkzlc+O9NMOEffRjV/KJ0+dtlP58eYQZgN/hLXNWW3E8gE57S86QuvU7pabp+HZThqY+DkLrPuBIfMan/e9kO8w7h3pL+9NS+Nx53SOqVPmpvP8I37+Qv6yXaB456msDXCgu6iP0unOvIo8QDwvgho+oGpKON0EnB7pK+xXEqjmLnP/cW6Uqn9umBOfjQUon4Oz+TzaP59HAvN5nHasGfE0C/lW2ImPfVZxX5MgOdVz2ocP8wGMqFLcp19tLGdxk15lozMuXnqdCri8O0n70XD2RLC5kL9Ieqv8dNazzU9680y1Vxj/94hQEdtssh0U09xFzJE65o74x9m8Zhx7k6HPP+kRlsf0WbjsPuAzN+q9/LaoxnMa3YTnTMk8AYXnRNUqOI2ah+zdWPyzYM64fONGfV5nILsA4XlEhTE3X8Cz+ijpSzyu75fNYjeDhvn8TMUZIHLHfd9d+NvUuLfcuebdG/U9ghjydHi5WF5ULu/1zB33jN1YmWZ/MmIc/k65XFFUbtxikf/4pjS/1YgJ+FeVGxcXlZtfSfKfNjEtbjGqGwcIoldp1EWv++gzTv+6MasjLQB6NkPelnO36KsbNU06OPRn976SPoX5/Y2aT5jFurLztXuOTZ3QBn1yQvl0TlhRZ7K93mt7w7Vl+Rpqc8CdY03Wd77UXm2pM4nuST3mfNYUyt3Pze69hla7etlCB6nbOHTenbk0MtuOktX63EWYNbLhoPJhUIbdc3aHd25vW+iOfrS5z/92l5fSZUeQb1zBYaXhjgAXDqWqtDjreyM+DCqd67JzXFkcpbx9TN+jVne/kP8lMEfZh6OMP2GsvqZSzEI/k50o/Sz0LdmJTlc3Fqs+dvhkVHBO9B92KWI4zmSgPLniiONUTYawTi56a726sVzQ3F4odtBp3C8w4lta2srUrv2c0BO0gmJOxgTdlrndoLF2rIfOq1uspQa9N41PVPLi+6Mh0042uCwwaOWs3LxaZNe+qJxVau3wCeoVTqfMmaKiW1WNszVvO0vnXylp9O3q7sW1ou8U01G+i3cpO1uuPqdFq/UZ4Ri7kM89+G92aOKc6N/tqIJ1QOnPYyyDOHSmu+26Ow3i3Zg+B8DbbrgDbr+hTodOpBdVCT4Dxbmc7ns5iiLUC0i6xpy2TfYDEL13F0OYY7R163QEsZa2CJ0zaSmlcyZismUZ+MyRVh6jm0C5fnMOoTzUKZwPFSxfV5Lv353PnS8LTdUnVtvNOmetiaSGOZ6WERVsspfj81r4PCO9hf3cHaF7SWKxW6bTXKjsJkTQ+fpUjzp58epoQWso53PUBjWyVI3mjvurfeOJBVKtrVga9uAuPFvVuS96Xajt5juNrL3ck2RZO/WFep0MfXE0Gyz7xsj/AGc6I0zrB/osqc12D5kKn+PBPt9y1/dWIy5nsVvUODNcWmt063trDhtFd76B/710x51xqlVv39HvtNor/c7P7tbvtFqpOsHhNIJSRTW10ry/pknE90eZXsMfuEs6cKeqn8e9mVeI+tE+albf5p3GzJo/GzG2HlRr7jhpNBbOiN5hzKi93Qiqs6WUW023ph3E0ZCOhJ65k7mlOBTSjjAZrSKOw6vGyBZX5y8XI2WQkUm9KhU3oXrXGDHRYFO9HH1KuuGIHu6J/KuJz7LDzAtZQ/iLiUdcoXGJKy2rZPcRpgdGB8Abw912CfXvGN/dtEbVaBhNAeIhvYw/upkHICXxSFzSL3+R57d8Opy1LUeaFTrNGsVxG0Yon7iXChbznsvpNpBTFIZs5TmT+Dkhixn/0muVgPcrZKIAnMj5Xi/4C/sum/TdvGLf+ixpiAuwzfn5XAQKWPx5ctHNpf7lvGrbnMopZbEAlXOYAdpV5HiJX9HlZEvJzbttee9oD8xi03aZZzjEke9wt/7TkO9m5uctjxaxbIrNpH0ZqXbLSTUKmBGXTg1qb0I6cnJbnK2J5yKv18mtz/ez2PSfaNfeLJZP5U/vLT/BsrF/svwBiClaHi3OjSl2GdNwGrkJjsytL+C2/Wfg9n0fT3B/t6ato9U86mUtu5hH+3Soruk3j9J9e+2/tp9/ny7We/r5p3t5o7v7+b/Ue6f4LiP3fOVfULdpTMsxYf4U07eIy0H6tMxazkcxbWurXOvKzuU8r9dvTa9fQa/fPb1+QddvWuVdBq3fUujdxijAoRwcsitH+8t5fm/au3vTLnRr0CcrZ/mXzd1avnPvzm+fjjZl9/Do741uTXNm8DX9/P/p+k/n/eN/3Bv/7n7+X/T6r+3n/12v/z3wny5oDek36vcQ2iBcrFX4BTu71qaS7Pw+FzlXcZNpd2dnSnudQHkFuZPfnpp9WqQs0s6OoWzO5sqfncNV1he6zotcc7n2vtrNnl3j+l+r/RdSFn8ga7uyd7NuTl63Zst/uyvZnkpOae8+oqyCF+Q3sA0q/AWuIiuDPU0/m/CDCAnl6mYv4/dW9pWAkUptSzawrcq6rStZIfJ4ONiVEPMGrecFhbAsGrR2B7teUC028nAe240FJ7GbKH57uksUr06yxwUg0Z1IJ1M8kp+sSHe2z+7aozySbmXrKBp7kH6T3exPKpN71qba052ZVHtqbab7fGQvTlvCi/P4oOLIeexLTqUAisnOCOrbnsjMXptKpzOJ9tSORYn1iVSk+4aps9s7k128uEC0DxLV+0Za2b9VQ3dQMekUH5Xfzq6VCpDJdCq9fscOHnEqUun2ikwkhaySb47tXJVuYE9IgGJ2KxuLZK2dK2ekU8kk/tMfLw+lkjNEcLV4jK0Wpasfb+1exN5E/FSyFd0vqT3JJHsBPp1J9gqMZGd3d7KVfY4QMQQwWQK/yFPtnZeOTb/MPqb6tfOy/Ax7nRrYBRBN6Zw5AFWPuD0Jno9+acUgmELLMxsj3XswWhCv0ihR7aJIFBmsPwzsHF1JoeXyINtdYUgGpAkNWp/p3Lhj7bbOzkxi+9q1XTu6u7vZYxqt0Lo3R4+NAGf3aW1PvrytPQKKERyXTLB5BL9O+ulRVQVSsdsUDmaS6eQF7CZlX5tMZ0TeavG7QSxBEOhqn9HZeY8on760vT3Znkm3Z1rJ0p5qzzWTmfZEsrU7yd6k/N+gn/OpkFSmPXnsuHR7OsKL8nl5fiTSlUJ3IV1XcqMIr1bgeZVq093e0MUy2TGyRHX2UvX7BxackerqTidYKb84RkxAkA1gwXvdvyfo75133hFTX2KlCr6D8bXhO0DtVr0UD6LxR8A+H99Jxt3R5UPuqr8zEuyWbH1sITudZW3LeK91gnin/s1alU1qKWtGwqFqJLNgV0SyV0tPY5X8jsJgcliinNUhJMFvL1K1WtQO5irYymrII8kiqsYR3QpWxYJPPfXUk08+9fTTf3/tfnHPGS+xTtVphszUd8szA6hogn9cFWxPSnZFyclvm3TEFmhB/Y9vDLVcqMonpyYSZZThunUidPeDDz54/wNPPffsU88I/1vvvf/3f4gPT38J3B1VpxKdqBaLJuJrwOCRLFP5keySfH3UTEhxScVHknMpH4uYiUvHmpJV67anU5LdVW8iiLtBnI3tgx5LIbuD8UX44tLg2gQ7FvYjcsJ/S7QN3x+pD/fBN0H1KwAq+Zu1H8m1kt1Zez8VjfLMVIrqsAGWKdL4Z9RMcSHNs4pExCSrZWbNCtNssEwxf4xpmKYIjjGlmDtdOGNMwSpdyCQSbCTfFAmm2GSxKULAvTeyTf4rkGR/4sq/UxpLak+/pVOcOsg0Wi3jKNN4vLNTyl5P2WrJowGJNhV9CqtFzW+gmqdVpNGm3ANsOnL26JwbPpPi/iEfynSnIV8r3yjvDbQbRqZ2o7wvkEhkev9ukuz88IcytTST/bcstcxk6cQyCl2aWNbNdjPWFm8q1wAcY2btKClAJX0SEHV38zJ/u2RP1J/Ny0zWDvnj//GviA9iQ9DEGnz7U/9Qv+8n+Z0RMzM2IeW/wsATg5DmRGn+D7iQrnR7LZGQ1vdVZvtI0xqHHhivMWeZzgEDWvIHq8y06BwE0ZWzeTnYcTlhxcXu8E6r+GlVYkqKj6s/oTc5vq3/SC6VBgpEaWZfaXB5gCiJTuk9L2KuMb17mB5x6nTTmmiabJj3u/r7Su4oyZb0RG2w9dyE+msVpwzCLKyxJCHZd/UK8Tly5l4ptteaiaSUT1VSAcbT8DSk+awu9YU6nqozrUNNSWg31+Ro7Kmo+8z/J9Da7+ehdUYOtMZ7Pq7ObVUwuUw1CRMrpg7y+bg62JpIJJvQrrVxkwYTZYYSxUfVgKl8rQa/xjflZoM0zyw0xamrTaFbMxFlDWWD8C8Y2UbUopXVauI1gp9dFkywMkXDypiiY3cI/+o//elPt/7pT+vW3X//A+LmM+5mZYrqDssSrs+rFnPuQN5lf5CfVX9R/VU1QTtTaCQkX1posPniqeqnq4MQA4KslSY7saH+nXo1bvfhL1eDBPMzhxpdUv6jyjhfmn8camQAuC+qF/OE9HwGA6TB+xXMiGmZHtObSVhWwvKAOngrtI/2aLa8INb2C3WIGTVtgIuwmx2P70h8h+LbG18XIeFcfCvIUmdsqvuo5qHaTeXB9Ww3M+v4dx04qxAbbZHHZzHXK6k6AUT7HM7XxaiVf6n6WiYwu0l+b/hr2d7eAOCeRpRCPF65TX4aSKRaxwIA64ecXR9MrWynGSPJKvhfKmFUaahPRi3G4htNtTGfKPy2+priK2NXxcDRNVl9zhfKdPFsOBEpNkaTOscldVK8HTstIuWr5ad0S6Or9CIekea31V/LiLS+KXmMV0jPC2Um6MjK0iW8vZ37TBZVE9spdSbTM1wUlobeGHeYDIiZpJAzhiUqxGmDak2WyEj2Ve1ZPNEufdvRIaNN33jQs9SJK4m2n8lThveHwjfk24HEjJS03y1dJxMzurr4wBBNumB2+mhdqydrf77og9K7osGpGBU7wsv5IUCjulxCmK8JIer4fNEGkAn+QakZkeIuzGWZt/HvHban/LpI5Yosvo08wodhwvlBEZbvIyAyxn+rzNnS+q7KzEjP0hh8vA9E4WNfOsScIX3fVj3CMXr8Z1YQHQj8UGU2wMzboahQ8H8YU+lRe5t5ZnCa6TcD4sRBRAwwjhTimbbpo/mffUu4dK7gT9ZDDhDy+eIXyt4tVR3GhqjhVA9Wg/4wENkQNX4+EDxTCeQX1xRjJpESLULXXVkIamL2hD+RqPOXNTcYSVTDiwk5WQ+i6K3sBhGsRBT7fdRM+u4qomr6acJOysB9MbP7LDMwXlfM9LtJYdifgNo9Ln3/rgVB8L8TNVtl4C4VkvdpBZGNYFcxufK/rDAb1s/meaaQBVSxxOyNszeK+Sdwr1lgiSFoetDMtwq4RU5RMBQeeVaBOGEMlQf4lC9UhSOQ3SbFlzX/itMwuShmpmazeyV/rTAIDug/hZoSU7POIT7jOsG/rAluRCefU0x0WGYiGzHcmSm7ExbjhiX7OSrIAftUSM4SKUB+ET8NSldlJqX1n5g5rEEyoofSc3/JJ5JbkqEs6SWv4/czWQXIhBoO39a+wk81bcngrExJ31dRIJe/q07hAkE1IfPWlZhT0uK0oWbeWCvvN2bAzGuXgReLbzAiMu99jSY6Zj5iXgFiZd+LTuSGmScdhL94CODhWHnrxWljzHyRd4IZBLl4t9QUvzmBCL8GHCJTlQCBN8te5WLedAQpBGPbOH+kLijyxoiFY1pHjG9lB/KVpcFEiti6RzhwnbAEyP5i8bk8I+VHNR/JjDTurMXg48X50qThn1nLrpaSemN9NIgybqnN8nmpRKpuPHrgERpS1xQTJosNdV8XocC7zzoUfyzNXywOgsDcUgZwsjuj5/FGKa+Nn8dvoVLul+3S/LxkpWyQ3uvKNqBohjZLSfGkl6JJm/wT6VQD4EssKGhimsaY/y9FGFyRipQMfF1EUxjQZ9HQPU1/xPRFOqWP5rWGlBWIpGTehXXrZKa9NSWDQKVh6PZ8lHJvJDkRjfmoFJPoaZhED2mvBX4AQ6WFWICQ/wUYp6ZNf53lP9z0k0fRo3zYTMDWMv1WMAIAByWjWopT91U5WZbltfziuOm9cSR7asg1UlScQJivWndepKursRMkA2g8oyLbf8PQACYthN8XObhCp2JHEvBInuCTw+p/If3WOuxTAyTgC/r50BDXlWjqzv5GHpvpZyv9bKOfjUbffHmvwbdXBwFj8EMZxcmwu9xgdrc0zqk+t/qi6suqgyj+OQykynxems8L84EH9OuEpkh+AYAenSLFWcrEf3aNIZ8pfqzqsRjxZe/VGNulfKHU2CjNjaXGNmk9WGS8LflDRcZaafTULuYvS89dMLajk22KZ8JCMU1Lmoi7zeTSUrH5GhVb3A2Dfc35FdUkCrxdfSHmdfGuMuR7MBqk8QGMCmmuAMFZ2y69S2suBGL7lykjcC6MA6TnPHJxJ1/mbagx0JxKMy8SiVSI2fuqgULEp+yErpkn8XC+tN4htqEgX3r+6Vrs98niONL7ISxsu+BfFYIf4A9XBPeD7IXyAZuvCmk2R/PBQrQ3mnKqFBiTvKJIyicKH0EM49nirwFaLm7ArBxMADdAa2gkgfAQUeIgSlGL2nc2ER95IzhbEASD6EP7kHGmUSEN5NiJuRmEZ6ZpYhI271SD0aI4x481LbHwBBN0wHwxAjn5f9L4d2RF8QulG0tBNajbZ6hu3xYZFqnY1kD/2f2CBXdI8xlUDXzTZ5pv0uyTYptAOkAFyHLKINPUE1elNDHld0prVQlq47m8xCQgeT/LQusL1+KjDHhRmOYTnYkuQReg84eYL23kw0sLpR85bZQBqksymRyO4gKSqbIXYYBaZlSxGsjZ/e84QB8VAZgKOsxVPiHTLwVyYj8Ic1Pk4iGXDXmz8I3CoZgYCpcNfoqDtsr820oxUftl0TtRI8NNWXxXxFhaneEBjNEShCUyYsES9qghNjtnoqMfylpOon7nRfmft0oDxCgFQewCyW6NfyJPRK/dUG2R7EHzUlpat8TNKYlTk2Lh3eiV/DEmWAfz5eILgAfWS8XmlPYT22eKA4lQED8AwJJqFRqCxIhcUWKkKzAGMELWqvGBnn+Mphzz8RpjhrSeqMGo8lyspn7vk3qOJgzY0RABLZto2g3SfrTM2BZlj4MIpBZBlhW3utT76WKwLxK165LGI3XmXsTXTzwNxIc/rSZxdkXcTK4fMA6s1BWYH1GjtXEiCUA0DEDUDNT8+0rMGRJ1gZSAuqyVpqqphZqSvEVVAdU4ZZzpYbsTwwmmdxqI0V74kvh2w1eOL8X/VxQkHoeGAxvHwckl2CHE2CRYC0exCTZIdtXcXbimUBGwanFf4aY6Ygn+Wdi71HBzKpFpWDZTdKwWBWMwFx3BrysJshPldSWvVn48JMhOM7Tt+aLgK5CECx/mAOn7peZvpLl6iJlqlxZxKphdwEIdnpKeq+Ep/Q/X4zfwEdnzuuoe5qvumQ0ScepQKyA6T8AYUEQ7IYLcCWJM+CLSQIpK6aO4EcVSDUvLgGbO8pAz5h5knLgvk5qSkvnI96Z7Os9FxwcUR2RZHlW+KlcXOFUaj1Y+zMEsPFZpTpXBLyqp4vng8DBXEofXkJAhMHPAZup6TFxMFlHrwOp5TLvSDJlFaj5jVtEOKwSYKZ7PJp7P0JBLyQLwfOvPMgt+A0bCNkOSIcOZkhNr4KIU6E+IuL/tUoD7AyskwfHJYsAPLEsBsX0g3GD7ZCmACeT3yBJqZzf3YxSWoTXHm2WWfxjmwrKNkIk28sLQRnHKD2AI4T0EeO8Ht1cGZ4lZapapLrE8mEILTgBemgRoq8QqtcrEb/c1BaIVuxGpBy0dtWSJG9VGZiGrWCcYm1iUJklac7BU6zQMqmoinU4fM9o0jyaZtl0KEhzUEq/oOUPz5xZmhKLeohTOqAJVJ6s66o5W/ax7WXWy6mPVu+LEy4jLRLXyrSJUqZSHQoQx6G3KuNRilrRM3TsYIoSxE3sx9qA+jO2W7MyijyR7Vsj7Cq8a8nA90XEgBKT/r2s30VRxM6GoXF/5iWxPSOPTOBEJQhwgtvevleZo0zuWrRTymuK7oo9VUmpCpGQ6vSjdOZt9KwQaVx+cIdnXVQ8TOwjWp11KMLK0rEFIgrnkIbWuZxGrv/64caaVak+m2lvFPNA04uENEkaQiQiM4WWBUfhjF2f5wS1CAlD1Nw8JDoO4i0q6oxY0VxCXBaHzbJW7QblzJ2+saRCzLCfQEmqSLREyU3lXEUgBUSZFV4TkiJtqb28/eLTJJ5qss6sL/1m3MDKV1xSfV/lFJVEI4HkiKyWAYtFayYwM/RPzpwOTJIAfGsS5xVNpS+QGiRBRkU3cJfkb9b7LRs631QXZbZDUkPk3kS6eArQ+KgVDeAkf4JiQXnmmbqNcFyCkAxs3Y700nouZIriQ0O/aarPclClL0kxGZkWfKw0zb9Cw1Fhx3L5EjEVkjCkekOLNyi7O1gi1cpipWyMvCrQboMKvyqcDO6R4PNYFQiN3OB9KbhjGxxVb5YuBNOaYv1Z1cfDF6VbwAaaRaCUsj7C30Iz3I0HDyMmJaouczqrr4klTRNgKQQzqtdW0wPzTsRoYuPsfRB2fQIscndQf4AbbacU3zQXg2d/Wnf69FJ/onieESkFkM36PkVSjvIhxSaXOnqSl4s8wnW2o+0TuA6ydnWqYkkqxqznfRGsnSXYDF5vqMCZoJvgXl2fVvU8Svk/XEHLhw0ViO/q76EMJCX8JqkuA/6ySJmPjr8CGhqnrUtL8c7SLjzXNd2C9Jt7FxYl6bbhsjClJ3a+Uawu7eCvYisuFQUVcW03w14VMkYzyzZy4aEaCVm1uKqWo/MRuyXUqTgvwXZIBp5NsIKaus+vXFap9oSo9dXWyyzmtfG2XbG3MnN05pYEt5O+rBcaLhqzEeOafkXwu1hWamU4pb4NUnwSq8KICaSwphYgv76zt4rNng/f8qBQctyAnWEVKjDloQ6GZhOgodW6Qei05s1taH5d+JNsB2n+V8nMA2SnAMstixJkgAruQUw1SFSicUqVBxlVydrj4rPLseqrbOlpXUKGpjBRUK6AVSr8DExs7qTcaRVgJDrPOXJ+ifUk0GCj0YN0b8u8B7tEZJEbPNDnY0PtAVDF3CHe3QLD7OMc0n2pNtSZa2TgMOVKXezetjAwzLhryWeWdhesK9SJWGoyAAiyrE2/Ev4dZQlsdvKuGGI1qeUHNZzX3DaGlQrIFaa2SVfM7a4Pov89q1qGfC0E/L46tk7OluRYeaVnyVvW1RlqWflt6rdEpy96Jkae8LLxOdsnQqvC1hjiZx4JEtkDSQ3piUPtubC9dSIXBlta/Id8MZGkOj+QTbYMcXZGYLTqBXnuCwW9gcapISlekqyIt+faaa41EBTqbKtQpjR9XCIDWFSqjmoC1vKdwnVy6dyNkpnKyAowDPhhyrdFIc/G7VetkAx13CbI2WjuCVHZ1MZjdqhD7C3k+i59OvZnSnvvHrqLQ6+hnLf2cqbf+8HM7/aymn1Xc3dZiG+hnHr4FakdbbeDhZx39HBy6LLYltrbmrept1d+W/qf0nIp3YqvCXeF3q+4p/LTugyFnDQhCyupaSv9SqRT1KP2m6I81ey6LZRNSoh9E6CU2OAdmmYZOIE+56p/rouvAuBlflCsYmJ/W0aqFJUsIBmQpJXgl0jL/9WqKH3xDGXlvVlPPi69L18mbZ4CnyJPl5IWBE5QD3tC2fDmQEonT7mYV1KjDxX3l14E9rWApeW3VdVXXVwXTBruliro80Ur/MB2sjYPKsApEL6U0A/t1NapNFUS1v1A9npTGe0PWSfYOF2vDD5YE0w3JNKbnTeXPSHYLJb8np6fWrlV9dAK8ad+RdeBbhO8pzm+vD76y9HKdsGuVySDkZqR8ttLCILu66CV5YmaRmm5nT2c7OH+4hOiTKuQTzp8vxbgHen0Q/adMgwCw50otd3cP9MLMALCJi01zPMhhLQtGMheyvX231X0bv7Ps+dJN0X9WfRs+r3RNdGs0mB57YgX4SRPp15tmxYnR7Y+r/kyJeYM2SvaP6uelOGW1yTZadC09yNr7IyGL8W/qguvZEPPyIXcWXVN4bd3mwmC7Wi/XIxfAJShi1nGC6QpxyAmA1LqIguZLNWZiQSW4X4M8ppqGxSKYAC7HgEjPThnGpbFtcnuAJOWia40IuP1CMjzXoi8i0rsZ4yeRyEj7CvRF4kTThvXPRbDOzkjf1RQ4u2slya9i1ktKVnNFYF1aEpxZ5A7JItQnrfzr0mC2un3jmypC49v6hnp/gGmNA8CvVZhgU+nsSL6mKtgebZXs46ob+Lbuvj8x/zLaFMUQvjVidub8sSeowEvp5yG99Y2fR+lnSv5nNXfVbI2/Hb275qrq6wrfL+uuv63+pvrra26suaEGU1nFs0MIHp2p/n8s4dZ7U/mcGRVTNLjBX9ylDGNrnAzz7SgZ1t3K03NVtQLhdYVk2O+XkeHrrifDf5syAjcpI+96lSB4ozLyb4CxyAjrivBISO8s9a2Ja+EKgzGf2OtCqoIsohrIYqqALKHyZSkVL8uodFlOhcsBVLYcSEXLQVSyjFDBsoLKlVEqNo0J/hZQ9WEVnSAcRJ5niKcZv14GwYuHjaCuE/GBQSt8UkWKllIoj5QZldYNylIhPZSfmLta19mKWBVWNGJGLJMCLRW4YAkFUlDEHCBNqljCHCgtqlvKHCQ9VD3xu8vcLAZYA61BiGmZiGVZiGF5RMdOoeXSpGYeDM/yCMlK1HRylUXMUmkSOMhVGjFLpEkgIldJxCzW/Uau4ohZKM273LDCiFkkTQIsYLCv2wthK2gVTaHm83JQwUp0AavTcwHmasx0mETPKhLt0dmSf15zIwQo+UGh2pg3wPUCvuYfS0Rqxiqa8szxlllJubIn3cQYthR7CqVdJ11WmToFWU5NV0wRC2iPPo826A/NJRGZZPsMsPwz6PhEex/hyCThO4NVGkSEHgu/WKOJRnbCABLfiGEmzqn8p+yM/kYGXkSh3TJvTVTycEG3zN+qLJ20Z/BYmHjyDHjUsEwPbDINWQBbRJz8V7OgzMwXwUFmXkSyFyP3SDoiE7mUftkg/n4FygT96h097RUusSKxDPxRxY4oeBN9CoW+7OBeu3atOPluYqeRev0QYl2awNYgn6XpGa0sKZaSHbMX8TpytCn2AJm5CywOi4m7at6KUVMxxSB5ZV/h4MizxXdXrUe7xFvgHCpMEbUEnfBgV3Jktz5K58nAnTxYBeuJxNpVmrzUD/51Bn+zLoj5Y3317RAHjTtrb+GJckKN8ewrLn6o/b6a1pD+XkwLA2oRITNkApKBhzyrKJhpJTGKHZStDy27z2B/FAaxSDeVgSeD75LKaw22iP+tDHSNLwNjiQoLlA8O6Pkh98sMqM1LsQ+lu5KGScUCbhxelywzrUnApL9yfmVZsNNdWGdP877MIwYypwk5ojcnVLaJVKKiHYTsjTjGsrEYOSdSDanE0rGJRRlpfk67jFPSrYkIZi1qZmTVJewUDnaW3cz5e0OI9l5fjVk9baBRil45tCtSQT1ijqWDEKKE38WDmcwyMKviG0z+hqlj0lZVxbUGpE/+NeK36o5sHzugUp0IOFZ3dqK9FRz02dm+/qEWUUaZYlwvQaa+3LGjEfLlJe5MJvTcJTcrwmtsrPlQZrq6Kk+VJubCmeh06zmMacw0+1sWqNVVUTNteDWrkjbsazSbaks/+EIU6bsZ3FKSdk1Wrr+UzZSM3VwFCfCWqo3y0YBhXFNPJsBwQ5WZSM7IYNg/WIl+JZbiqnqFWxWWaFVNOg4IdmLusGUj+oYrOuXWctWvxPO3JxpmdGbaxcKFIoDR3iXFlZEPiZjcDCPVnmifkUjMaJ/JZmlmgVUb11RdVa/5gnQamD/MuKXqmvo+RoFV5cCLF+TvqISAdk1VL6AgBG4BsqVngJ/LAWwDYn1TSrFyoQreZzkBpz2VSJ89eZI6/GBKL8XQk7b0IZx2ZnrbyirkNVXP131ap6rDyrk67NSvSlHMdZI/r6Z+ga5aKw2qIKuAXHtxVI3nqeK9IffUkCwFfMX42BQzE1NYE/IakVvWBELNFDrlnhpzGQ+HWATpqOh0gu1JYSvBeTDi6jZWpNl48gGpQi71VKOpWTGoIPXKcWXEr0YySzMQZ/rVlhjW7XUmsS7CZVwVv/qsUMNjRE5sVJTK+jxjiMtib8htgYZ0a9qw/hFTmEYbAVti4MYMz1vVFJo2yr4t1Zbyd2IaLQesCmufge+6iOq9p5As26ZgZvYag7QrbUQ+rdOWig+G6BTRcyq0j7FkAFm2YzYZgOIqluXwN2LeZeLYQe4pFuI0fGaZWW4OMAeag8wIxn6U1RCA3iL6+HwRtQzEG8ihNynFh+Ure8+9gS6CJInwmKTo2Be9YD4XExmIZS/HREp61pSD8ni7Bpup2Q1ZrkacPIj2GA21zJBkV6tFHf5slKrLrlcu87noRvlYYFUXrbmQ/w5D6AidWo7M6JUcsfAyk7E7VRr/z6RRzA2Iqbl+yLrsQks6LT0bKqm/vA+UmQ2RivVpsWCQqiCmXKtVb0VERJqKWKXJ9n1D1lQHU1q63RZgJ/Z5JjW53UYUCZlPkRLktpFH8wEfmnFBNBtmtEv7CZQYMXyPu6TZv7mGVmgC/1DMYF6GWKO10qJ6JdDVhgxRYm6ZPsPQaQaaIZ2j5RsG9j6UROuexCySwhRhyQKVUlpEYxPSS83egXz80lQFoQf8GbgD0lQlwh0gdx7EG+LBOmlXy2sW6BpYeeLUoYQh3M4WSnWyQqiDZYiioWSvwDxSaXZ1d2eSXdvS4xuSDYlzhpnMMDU41jcAefTEArn2f42Jt9d30wtkFvmdu2pAZQKS4/eqm5JJk0VSrZybViJhmlmAopU5fHCogc6odmXPBbJNqu99l8XWyIsDiR1ZPHJXECBWri6+1qiQpprxrBsxVQekfWMZyFmi1bTTndJzb+x+mUri31q1ouEy3xXs30KuLn4scm8suD49YwY7S8gPy58vwjhPg+n7qPwjdJAHQx1SYdTkMy0+wOSg6q+WXiOXae9kqzqMVpkjsoHUfTPETEbTsuA2RUWcN+K0KJKW4RvLyF34bCkZRZvAo94ki/9ZRa78b0lyd9d8k+fsYbLZsuQ8RDxR5i0ZQCKbNIiLs6QFHq6CegwE/vrBZiLaJU2E3Cw9CNhPtc0jIaRCSCBurxAdP5ByUDL+ICpmHnoYVMDKs/LbAe58YvLukMRzi9/R4bpS0AkKN/rFuEfFYEfo5Z90dvmHzeU/1NKh/xns6H5B2wKrwJDQCgGt4V1rZNfX36QV70WKMrED6VBsL51f27U2tairq4tNh/dUfOPx7UmHi+1r6x+pv6D+wvp3i8+v/6ry0+ruwa60rGbCcfzaeuLSbqrLbpKl/0drspK/UkSrdv8sE2w2vwxdNCXRqgXWrorshLg+mkbfmA9ibDSk06l0Ji06766lPWWuRN35itEDm5dSzJ5i+PbN+uFfK2vnP1QHMQFUpDANsAs4f1DtWpwNoUHyc0A4R3PQV3HqmMxIjD5EFPPH0O/CQamR4rQxaYSoUDJHjhJjxtAMlWEH6ZN4fcxFF5sBrz2IOZA3xl6PbwCdYnFDW9dEgutZszfreCHyt/CW0q3VfWBiRb3zYa+0numS/HVg582Y655Qa0WKeib2qcbsHyQr6OmaCO3pWVtVeP7FEcAJMsRxFx9Eo0iGKFgW6FDnBbVEEf5bWC04bQH+imN5OKimoaCZb4bMAtMxw+wZodYAKpK0BvAwZ3uh04JsPQfXemMZZttlyQpgPL+nnNaGr1WbM2om6pTmbeXmImmtjJqHS89XUXM9wKiHM/FVUpykdrTYuwKNPZp/XK7WedkzhSDX/H/FZmeis7W1k5aRTXZqbvCM3uApbjAYEPYyZXMz/TwhaH+WbYZ9fe/RbMV1p2ZspSNBMboPkYIktpZO1KdZQjxRqKwJtpXzewuDnYnP2tn3ajUcRX5RZaazO7oL6FDXxzQRfxYj6YS9EjPbSd74EtxQ+vE4sk/QaQSmlocBs4sqe3eDD6O0Y/hfY8HObZKtjn0iOxtMuhoEgG5jf0Z1Z2hvjIa/qhPtD1X1gvOxPUyZBgG9n/ZrZabEzAohmF5eRB1ScdMab5q0fm4k2AE6z0tItF0dC6bptDD1V3BZgnqLqd7iurfUMjewSvWWsZI4CxO9JU5bqOnvBFOIDn2St0sYjxV+HH6w6ptY76YXBt9WNZgFbX2lZwMEQnRON/meaNtZgmB4oht35sXjTEYnfbfIHJx6hPPi/EvZ9Vwf90mr823sAqEPFd+797lJ5UNQpFP1dxEUu+j80DTavgctUWetOZ08loJOs2RBBjq8JXIDUTOTdvBSo0bpU8KSHSWX150V3zQk2JimLVQ68MafLaTTl5/V4lf+i36NFTFaYvm+2uzKCP9l6fZkEl/rRnHSD4lEcmpk5G9FaAzZRv22XVruvrQ6X5Ci0wViioJZ9nCyaan7N2wT/TxJP+9KtV93KwQOOuGgTG4xOCzeRTb2Z6lEFKB8pjUxLKWOXk/RUJDytTo6nX1voZlqrWAfCJXX3YQ1fPkQasmTtWaFlFvVYQSD7iUQHF6ACQJBaYEIFakIJtxCM93aPtX0pBOWJ9XaLk7Yl4YoREgRHWMah7/ArqDLQaoaXa1JMBBSVUPQyXXJkVVEVSPdGmHnGpLA+kw0d+C5ZVP81GNjTTGChuBnBIHvpFC9wJb0pmO78dtKg0k22r0CMTMBSUecOohNMsjj37VPuBst7O1dj6/Hf+SthuxD/bBrPQgFP7M0KILTFyeTYH+TZcly9pBQJLxryMMc8sXbhQ9jWhJXVfYOwVQ7AAl403b8IoBmEjDpBQ34Z2IEiztiJNg/GiN+k8ZxLuQ3aMij8LXgcu6LmYtdKE/CeKX23L5TDT/jfcfmp85E7uhQkAR06DKqEJ3CBznQA4NyT7yp0Hu8SXyjOG0Jod5Z7Bp3GG1ja/rlv5G9xPlXUXADBWjyttqHebar9IZ0Rso3a3UL1KAbqfF4gsmJKyd9s0HWQlMcBx3cFCVZxMygek8BPtJcMgRVtZ4vxIgkwt8VaU8kx2UXqBOJtck9iAghHIXRxHA4LV+LGZgPWC0/k7ZR2e84JB06jk5njBeRWHfi3yAGkqtK3Vyko38FOf+d/v+Lc/6X5tOdrdz/Jep3QP52XpYvjsacL6I/dC5aKwXtmnd3SevsevNS0xrbBStxroeZFqZ81NE/hpGCd1Snmx1qkOXTqmASou1MOJYqB/ryepq/f4OvW99/xM8d9HMh/ZxFP7/HNwffKfgajI9qNtWxd0shNelT5mvZ7qbr90Bdju8elut79uA/Ds7x39uT408pDB2STHS5HMXFnD9CVyAynL9A5vHUbwnawaY5jjUbmyJ/Lr2zdM2Q4FS6k1Oozt9+W/1x9lYTnYbAmIL49EyEKKpFGJfeew/AqDWLgG8fggmoRpp/Cl8n20E+INPSkYFBBLff6AlkcFiXs7R6WfUF1RdWX1x9SfWq6surl1Rnqs+rPr96efWK6q7qldV0dHHNkOc5nS5nlYIuC+hjolycVXR1WTACvuiqMpDRh3byiIAzET/U5ka5jXM42V0E9qvp53q1qRxhN7lmnAWji0QhTwQlvyxGm6yG2oB9ZUAZDXLODpUr6m6qebYc5Mhg18XekG8FusBXSXmtXgwkZjmNqeKGog/lDumhUiFmQw6/nOTXcstjeSOVZG0AZlqem5ORCtMTHSaOAztEJyqMpZu6MQO9HzF3SINSQwDg6sBtwjQaTMvi3RuUOHNLjTo4ohap6A5iOebmhghbnMWtJLE2o6Z2shr+RSQIhvWATjaSxk6GDdPGvmR0svFktLNOMpLtrE2ZANgzdIo4Xc4OZ8HuTCq1tH1ZZr0+5tOZ+uxmjPslnK4hshZNVZDipfhCPfmu2vu3SdDLl6Mf0ZWnF6M5xANixBRpvFioLiAoVEmPgsWsAqdxN/Ezlj7tT5ehUrOlF5Qu0xohycO7p6YZNJhyCwOZxax/OBghTLtJzINueXS5KpmUnjdr6TYE1SUpbWQHDk1hbEr6Pqo2zzZ9I7JbOpNMc39pvkhky6L4VA19w8mraaut6mv5EiNN3yhKsSeqcylQp5Amxa+JR+CXVNKM+2A58Q4PlZtuwxOpSAOkhaEgGiY4DGPlYOInVg02s+OnAbNvKa3IXALhMEL39Wi5A7EtDDfrBcysMdP6LSjpzcSbeG4ppHZ4N6ja2Z+Um93Sp1OeNohk8klI3DFGgSuhLoum0uxczt+LBtunEAdG0MUcydgisSnybbV74WuKuvCF6r8HZE5K2a2vjdGhpKTqkXbpBUCWRYiOtFckUolEp/itquoehNkiPB3zDlwRtMpIJS1Pu+X96diOG5s18tuJAh2u8AmSUqoi28Fe1cH2nWr3xfe+Qih+dZ2Z2gf8qvRfTYwPX5V1B2CbIvNeKuw20jLYE3uEdyf69ukqZgNlwa1fVBnEeDffj15dt6pOzanA1bvoPIvsqTTXS4PS59zO+wZGRfZ+HnDhTXJHpH0TFe57jvrbr3mMwPf1qIXMA8BS3JDBtwldZD7QDAxWgtZw8kVguhmcnaFbKBS6gJvwmztIlE5XJzVl4H9h83cN03h5SOb9EDYTlWae2Gvfvg1Hul9BUtNjbF/TZC2qb9lJnr7GvFSYqextkI0GAU98uiWSWjI6akrp/4ZuJgbAHSI0T7dLvpkNDb5Jofl30zURSdK5hKfxQ70pQ3CBNsiNhRhipQFT7gGORRagzmL+S1lRkWZHBXJRNMb00QNj70ffrP+m/oO6i+pQN0K/dxScuIKTviHbkJk/2pTT1MzwKkluf9H3jJ4Q5llF15RdXdaliG5XoqFLXQaEXLQKFLAh0ZpAVOvJ+qfrn61/vv7F+peQaIp4P3JRLNhdkRVMMuqc8LWKyC/7L/gfZXmUnaDMEz/hFX72jPY88RRyLBWg89eUocipkv03YtJ2Cv+09CZjJQ0794CfTac1M4+ON21X5EkvIGaQOAMMASnergRTI9+tzB4cTNO2479Ln+XpFA1TYveGtRvGBRVvyDcCCPq++Fme6LxpvbSIymIIeRN37UGnPHdIC41N84JQyrQiYB3Pr1AkjiSMJPhoj0gPcgWLJa5wd3N7P3E3ceLJrbzCQXcvJJaNlCr0j5BOzEi3d6Yz7Z1TxMkL9eHCYb1zXQKRryl7nHdm3OjtKbpcIW7QRxRjs9mHXH5a+k3dv0uD63csZV9zi8D3aenH5arfHpf+h4tERG0XgGrfWGZm9pmdmkkHS2nYwlfmwRMwVbeM1vPywO/NIGsNPVn/Lnr2PfTtB+jdj+qfqv9n/TP179c/V/9h/d/q/1VPhOvJmueJQ9lRCx7hDO/OKYLs2B/7paXvpVLQCP+mUvRoiYNx97dSYHLei/QbfJl+81+hGKFlpWACCl5z8Ou84RhsuWKTWNz+h7PVedPZ4rzuvOW8hqBtjnt1UjFZE8Ex0TD8h4Os5Bb6NV6jX3Mr/Vqv06/nDfr1vkm/9lv069vmGEnQtcrcu1kb6o2UDL5TjyrkozrrxWlvqSO6+RPMADtUbKn/Qq2jXRTrlXMSJGJRwUjULQ0k2ihOe6mXb2eHiDOL+u6Qp2irfIPMtNI/9lsdVqTDtn3BSwvGAZnXEzWwrgVbA5nlOnV60Xu9MuzPScj0fUq//u30G/iMfvMeopXd4KP0m/8XWlEMPUK/BX+lX+exuNkgwx9WmHxgWMovhnwIRrHAdNAAYAOxUdJExFeAI0I6KH0qbUzSxSraaJGMyq6AfOxtTSkfiylXItWq/7ek0vC2JKMq0xFDa8duicQro+DpkYwaUAlPz8uZRIROlFPNEvtgRrRCqYYIrZ1SjRGSTyGH7U+3seBjhRBG9/PcEJrPsiFi36GmOActIFiJvzG6NmhYDiazyq6xayekeJ7pWIggLKeJbOo81lhi0357kmQPxzfIcrq0x54c8rRs0B5NJkPQt+U7BZGHDtpUtlMQeTSYLN29hjUaHzgfOpnCpYUkBb9SjxldfFwvWetP+NfwK0qCbC/+cdjdO09LudkxB5pyLKmnSLLf2fcXZUrvjj5Z+0DR0tLlQ7YW3kFHtcXqqLoARHJoii5MwZQ+0HQeKmjgeaCANZ9IzCsvWzLRmALu3wo+b8rLN90M3kZat8CRevkmMXs15Kry6ST5yeNF/C116xRiZUYGafaXeXfRGkP4EmC3LLw0YnZK/9JSc7b0ZUoJs9RCh3crHQAtUhOXQayeE5LFdJOnE91VQrOd1/TJUqQA1fJLDzLglpkny0glBF2pK0dR9+hr2Z33SPMrldSQA5DXTdJHN3hOBe75aSUlYJoyoG4G0e5OnrpLRKgVRKanmsWSUbmQ5M0ny++o3FR5ZeV9EZpLwN2CSQTBS0BQba0A74pmbUxjqP653jycRmi5JSwJGQHWYRh3tCOio8psVENFxVAut8BmISqsDZCW9Q2WtcKgI+EbylFg0l0pwwRIdLrKFezhnKDWLvswIYNZlfhP/o96MOji83qjb/GWGNhOxQ5lFutVQMlWCOOd+h/qN9Q/Ukc0+CsiUfxr+hWLh9Ktm7Po19hKPuYb9Gt9XIecPZ/VGRt5XSGdm0EKtUol1HKG3EwrBcZf6eazeV8co1tabztEYDxfhxW5+VIZ9ldhCvN9A6MhBpLzdO2HsgvMJfjMPVKRJhCe1wtzfapAfu6JfijTrk+CfAIrhuT6RF0mMb+ioUH6byGeLvBD/WJaCcmj1WKgCbgfqhWn5fMCqthh3EPsjgWhbD8lmuRZIaugsUKaj9SplOrQOLeBbA7aeRhSOhZvNDkSOIiGjqFolkVxPDJMraRIYcvTqA5UhRHJekfXwuPmJWQhoEXRCi3RCCTxWIWNh4gF05ECPkQtrUJycjNMHhp45GESbUU9EIVbjqierpqslvYtriGuAa4jQEoEPgHz2ChjU+SziHs9Mw38E5fR+nkqtWwAW0iT4c3pinQ0IdlTcVJxwS8BOUgBc1+o+0RCuhUgLzfD2irl41FziisjJx8D6yiOX5JdF2WXqXn15lfo1pSDhJK/5xBu/LGQHHJxId1y79Gn8bOL3e86SlSkFd3ufY4fRUCbADF63pK+1db5JPOfNziYWJSkJWa1scXdbNRqNy1Dsge4+F/JucXBYYimdU38OBIdliPu9Gld0ZPSkm2peZmjHy+rfZlnpDiXyJFcXmHu6JLGjhJzmzTPH0yy5Et1L/O09Pyr4mWeSvVuY4o507PVPIvN4pudYOuM1ohaPcOQO7fY3Mc0xmJ2TKk7bRF1bDdbnzep0jP4/0Cv3yXVUa1ZvTOGhCfJtgIZJBLp2TMa0jPbAbm/hGljdXb7WFpinN0ujiI+tZq4vCHinPLzioPJsXTT8/xicym6bl25mW5NLEofYIpIAzGXjB2VhVArKnRe8ScyKRadYNJrSUE2z72EsohaATZbHeAiXQGcPIa9wc7UlkMhLOuoM3kBqZoPrl+7du36rgRrlatr1sbPVAu6DSlgD0moWW6GRinknokmVxdhztnD5OvXs9mScvo0GOxG7BcA4khUaXnYik4BtF6rIaCL9Qg4UcpHYNCRrddVoPm4in4SsdIbaqjzPOi8NMT8Uuo8+wfqPB86rztD01DF0lv6Tn6WWwaNeCXAzuVVQffkRNESitIO2hw3G9PSvKiCev62OLpcetZXvcxJmYtev9hHnFf72JDgRim/q36Zg+Q9TANFmq/rFSSiGsnt0vtqmdmeKDO9E0wrWdEpvQ+hznQC+Pb4f+kcAWUNfpGyTkn/U2UYczLwbJnCWSJZybUy+EO1OUycttoMTrWC5xLLSOtdT5cRwT63ykyuTBC2Udni1dLs0nZ3OlM3HlPPAHYPF0+WPVVGzMAPRKBV3CwGZqR8vZ6m2WUqpdpV2S1DuG52Sc/GOpPuH5KgClmImP2M+N1qtQRYSIcmE/wckirYGA2KJIsTLme2QcqIvkz3LcCKAF//N0XKv8Ve5u1lppzgbtmrhJ0bWYvYUbetFPgo2c0lJqnD+OMAgoj4VwSgwAj6KIKE6AkanegKhbLSc7VayFESHLg9b1rMy+q6UJ2zGBg9UGsuGaNUkEzUKkh8mhvuzugFUUifpHEAZSv1I1S1jaRUZD3vtvgM7fsZ7UeSuhDZpy7EcNWF8IH5kD03KW0efyFyKfkzAO5+U+jOKoRGYznNheZWWhX3gGY3SOtJutfqPZ/WXe2lleaBmDD/GTMj0Xbpcze6/HofIPCUVnlB037XqFE0rU00/bTDKk2fOHl6X2OV5oXlXPwlqmsCLiip9maSipfLtDaiXqjPsAHiNEwoLMGUio89QC5lpvKG2utrwTYIVSW5VC0I/7fKnCLN76rMpdJSWkg8D0TN30rvpUPMI7gpbdJDUmbakcgRlk28iU8rJPG7CkkCWiFJHikk6Rp1NlX9Ilr2YIkcrSrNu1CcctJ++6MvLo9/RSP/9cqTgdG3VJ5MSHpz7Vc8Ec1I46bak8k0u2HW6H24bXTmy7wqAj6iG7K1lNdHiMGwSAcLqn41XIm3uwlSUl5Jx8ZNuZ6SyOsQMlP7LZPG3XVf8qnSyhSrE0Kef1d/wMeKydP77/iZHl7l42U+9kdu/Lv67rqsLpd1tGLF76ozX5YiU3kOGBt5YWV2n24YHYy6QDlpqS/dPWQP09tg0hluDBJvQzrZ0FnR1S1OGUpKw7wNXRF3OTGdRExLHDEUs2HtGNNgV3HjzdpLiy+p+jYWTEQW0f+KdjqtkaGJ4yMUyx+gSUa8qbYKLyXm37iEdMqY39KypvXXYsWJPa4M7wYYMWk/RfeGiV2QPqTuTCQUL8wpbgKMNmVpWesVP+HToR7JH88N9WzMDfWCJ6ICsqHefqG25FRgZTbUdnNeavosDrkw0bizR8MUsChdkj9M/C2/tw7NEffUmZi65doSOIy7S2iYLa6iAfZHpUnlXpJKvffQ/VT7UT2ufGtKiNvw36U22gN3KldeT0mvUpS0zD+LCCR7vJ7uGdO9T1mA0hIQNyC73kPrhOL7GlNdeQuh5LQSasPwQsBf6829zbCKMMQUiqd0VDUteWwvDuWDtXTosJcWkZE5SQlnu6Gg7MR6IoYny9DlBoPP08GiYCGGU04MMWtQ/1sNCoAFbBipayKwAUOBBbT/EzPBagiFQJgQdhSbXQ2JTEOkqyGSyfnf1QDJ4MexfvSfPbJzrO5dxfrXL+TVpUq8Lwe5dcxuys/9n8n+TzewKmoTbW7cVmpuSKe3027yyXTTX3xSs7w+eCIks9JtoCHiGnVd+fXSHbTasbX0LX6Y6RmXoIPm/yMKcXEVxodN/oQfj6nVaf+ZVUCawFcxU6075CHOxQT6fdTSbZ5lYSqcKT2vRYnR+EfUHCbtG2lpxPfvml71RoRf6oaxBSQPImCffejqveWbYPrXSv+mOJ3pCVxQ1avTSAm0IYp4BB3Bs3ztYD0Uwchz8wtStE6Z/3mFqbaSQtRC5B+yuOrsECjmU+piPilDGmKqoh3kuBewJ78P5SgZUMa3j0IqhW8YkyT/wHua8lTyzx7l7HeAaIU4sypTrDbq6nsvE4jO1aydNnXVvuJfaGv9ztoNXDSPEVP3xdTzCFhYMXyMmLJvMjtrNkjzs8qtfIbhea78HflloEJ6b674UKZmiKK7D05G9H69/icKBzV0p1ungpTzggIioQ/UmQNMCLKW4RrVMNzQXj8YNZaRSBFHehM3nii8s/aRWkwt3ufdAtk/SVSUfDPIRCoxLE0nEhNqMSo1g64ai+oT7hw1atSI9iTQqZ2OEETKSfdse9koEQeHTSfFLC72nc6eNsQ7NVcUqn13Gvv8b3UmabG88prTG4iRTrI/07GVO2uDYyW/qOgTmaFLB7eXm6noopyTLBcWkZLI1MntZeqfyBuUEr89AbxV0RjLOELPOWm2zJCUFTEvPxRulH+lw/GLi2kJhEGcKsa0w64EKaMD8n8vNiOmSAEaAvIa+lyCKBabJ5mKyjSiSLUgrQWvYScCRaT0III4deF+EEDl4aaZ7CZOymCf8Wyp/n7wQ+9SgyqlvCJuUrOM3mZlpTlq1pgxYuF0jNTZEXHUoHbQ4/OLBJytpicy6RDq7bXtNRQEvykRMXtQItmesDw6BlWAVJhgpO02XRO1NLvd0AAlhYRnF5kpEZpOrBBjH7iQ7opmj2/OlHx7qTklo04uJFqjgEiDmLsvhoYzxmRp9rz42aZFf6Fpj4HbnTed2vRqnWpTBI0SR0zva0BuE4/8uSbuiyaO6G3iP6S8vfyywWgLhtVn6uzdC3VmEkOvkzUrJnYCf0KpJFtf/Q9wKmJ5/dscnHWm+CM5VRrdJUTSzGuHEF36S8kWkDrvWMyH94AtiCiNehhzN6nZztZq1HyrEYsIHjKA0AG61+lOhQ2n0P6U3nEL0laXTZt3tY/xTvY7cWbxmVWkoeU/6oDM0uI+YeJ4iLMVSg3RqmgWzw8bq06vQPRXOoJqSGsvO4ekylPF26VvlKrTeguk3vgJsjPk26Vvlr7lehvZ/SDShAj0vq1EUaKLeW/8o/XEci5YRAJHZoApxwP1QAHo5Kq1sv7eunvq1pbcXfJGqbusPwxTy5U0LfC3aaFM/BOTA8QLmgTuMs2xCdYj+NnVQfY3Tkv/Sb0AmJT8C2UIWiocKyWtIdKFJcrI/PMQEyLT5/BaKj1fU8iUBB1YKcoHlStazLUjJO1b4EinKxrS0S7pu7XOXCn9f6I7D+woub360/Lt5TRRb6CVO/5OvZFuiKYaomwGwr6pW1cKSZPCNqowyOjPkKYzrmsnde3USmer9OjaeW+l2tm30a/v9iHm/tJ/h1rWf46Y/DwSbmjZLNHg/hJw6B6SavYuMt6jN+NbqMH2l3BkpE81GA2hAgIohjIaq/La0R+EQuclNQgNygvT3C2l5kxp/Ynkdg+B8ETppRzbTcgZCGsnVV0ITTWkdiMVcfz+IlKoBU61yEilUgekwYsq0NNtgy+VCZv/P7DNZg8KD6lkeqPwzcLLhtAhldVZtUwNws/DwVQqnabbGnP2pUsvsyUjXVDqlAyMzqlTUOeLh1Cd/W8UkhF4E0aDlJcNUVW/A9WT1u2qcsMeX8XVaSiZB28ZhO8z0iCRThyVVWfqbmCzvwvxcfk3dUG6o11ORxy30688H7M2xBfjgiFKwZW1tA4cNg3dOjOCv6jpQRNfUAscG0sh3NmPlZnUVNpaN7eRFO+7e4i5A7WMqBWIPL32EiR5kgeJZ/iULouw6zDxor/R6RURMR9EVLMRIn8opn/Fg7IavQjdyVLixtLVpcH1oDofxcwpJj2uQ5d77ikmZTGkKrH7rkWL9I3KbWDEISyK4jHiJF4WbE+J4CD8LMBPBebTBTSphgal2ztnp9WyN5sgHi5aXEwU7QHFQmMaTTRAbkfmIIEfFd6PTtAblK0zdOazkxUk90YAs9tLaNniCWLDzOUlZnKbtC6IfShJrXvnHHfJCb3tId1xkUsX7IG2eUCI2PHGPcUfFV5Ve3mUBhumzHYwfRxlpJTOj7OKzh2MqldkMvQfPEJFKpnGl3G/NF3vY3+NmhnSbo+4Cim/HELS/mUlAkOlq0SwPXLa4GY/e4oUl0chURt/H0KH6L4tNpMrpfe/YXM2ZJSrwDJ1TVl7BFFaiUqltkmT2puK5kifdCIjyQbk5A2m73K19H4+HSeR5xaaGX1dCEBITAGg0otUeUAZKq9L2iivHdSg1rwpSfc+1IGE9Mwk+70gsJAc+XdSNSoRo10aupImJUqmp6SntONnbDqRnpIZlyxnHTpNZzuL0p47K1an+DA/XlBM+sknumYtpqhbq3rUObpEOsWu5Pz76mBG3y3P0JktOLs609q5pr/zIR252418KkSEC4q/r763MJhILkokTwU3BOCnO0nbFzrm+2paYoX0WylRupLQwCbBd4opLbZNqUCSyr7xx/b9yL4+xx/V1dJorsewE7u6VrI9JDUO1eiiJ8N1pYJ0YQbkh95KAGakFJ4MA66eXSS6pXFOkeiS1pIisUjyDNk9XxImeIE2wIAuQh7fSrL7bwE2JGlfUfx2+s4qXE2/Hn79sSs5O6X4v2TnlG1SqpHiYk6kPcl+q9E6k8osoqu+qtfaJUd8UT9UHDKmYkpyozTQy1OAvrWkrFZE9hVHj1G3qceCb7yDVq1MWigBwbu17EM5W8o/14KMZDZKgXTJyJOmSCRnj+274QOm/rhBEE48Sp1B6SBIJLblS7HZoB/74tsPXxU/JxZsRRcuiX1ErPm5g+/PMhPEP9DQBRI+XCTWLiWGxJhADUqn1ibp7mdSaQJJslHi9cpbKoPgCyagRUqX2+Wky20Wv46ORZ7Kgp3sdP7XaLD7ZXYI/wFSC5vGIdO0s2VcZIrPqSK82dB7eaU9FSkfb3JaM/tO6foW75X+K3sZL1kPdoYWNtNd0vwgqg6hKR1fvDR0zARwcTwcEvNpuSZ/jEmH5j7UadXdG1JFJI6d7m6UHIey764L3rJNMmo2pFm+qdBMZqi8dZIEkk6UfW+JUjf+XFmvRqNE5uw9THWf55VCdSXjhToFNOuKEjO9YJhpdUvrPXXF1AO0pyWnVzFNoRs80gcPdbTFVDrHfOourFrNPVotc9GV7StFPV/Mg+nZkJ7Pru47KJ1KJMRpQyeqqs8gsN8h+cNFQbZGG/do40lt3K+Nh7XxrDYe08bJHCQ/7ZJ8JTm9KsU5sR1xd7xg+P4tYq5vZSul8WjRkornKt+rzN5MSHZL/n0x6PmUhFi0UN9HgBcioAs39p4PT46m8+FvcknZLiuhjGli6pbirrLeFnXTVipaE2vvtgR1KXxGkUcN+6I3ZXdlEggtHy36mK7rt1tyLOac54potem9yo/kMCmW0BGegvwk+s8CXzVFelCPVEUiVaH+RaM0ctPqVvmwTFe6e2n34ds707MPT7s/K89Nd3UuPS298qRkMtnKiwoqwN2cy4thZr/CUGcFHdxDd2C0e5+tE+mGzgrOTW8iQmuDHlE71LTYJSDXZd+VfV/237Igu0iaWcf/yki9Do00MM7GObHL42q80Nm5rOPFciIn/x/e3gM+ruJ4HN/39t6pnySry/h0kiVZsnxqLtjWybaa7fOdCio2OtlRztLZPlsNFftkkm+AAKKlB5n0BBApJAGCKSG0YEo6wSEJKRAMJKEYDAkhhST+z8zue/dOOsl2+H3+lu+93dnZfVtnZ7bMXJ3xJ0UpT+PKl3IutQA/clfma4qr9rTPNXPC57ohj1tuzNGcLs+GIMyYzR4eA40F3TX2GxnaNTuBOkxlAjXqCT6N6wYu9gckS1jzt9vv5Yo9mX1dYzb1uf9T4Ms/1DDMJZYsPexJDQjkFWGAh11vVa/K+HEuqnO6NuM5/qyu5sg3zdXXM9TTJ1CHw40gpR1D+sYtb6apx2G++EUo5LHyKXXgEdmtc0Dqm7IfnsH1CZSC1H+n6+0fVMqSl2+Eznx5DOQr+9TyHTvuuEMdf2rmNGqfTU32KXnJM5Oq7Xn2oJXZjnI2Q+tnmA6uAhbSUTJ+a45xaQca6PVsGqWxIF65UKeySiPuFi3eql5Wr8VCD7mkDNmN0LR60SHaVUmFsch+DR9Qi5Rcmzq0ZEpNPLUHVRkD5VcTn1pMzqXd7I8aXpsWFaT3cuW8ZCUt+fL1m6CzP8/pmB1q4g2i6mE27dCOb0D1PGkghtR6YF7DY6LvCCW98PgZPlBdJ4ycv9FhhnczTynHnLXs75rlqoxfLPswNoDTXgufUIqz2GOa8kdouv9aSEGMuKx8Mlf7qg/qIS/PB3lxX6zkJqPy9UIftPfpPHrgU8kGcO8S6AGYhJKWNcUt0Gmci/EqYs2U1YKuTcUhzgWUb2JvakD8qQvMzEx9kv2eOgwUktmcR46w16Fz29/KfyP3hxmkhAv/5U3Szqqasg3YrKK3FLX8KeeRxzYDa++pBdbsGEj2j2mWIy+er+6tcQIrV+5xPabur3FCa5c/plascELqs44f/krTLsn43lLsm1dm2IBOn4bpOsQujaWq/kQsVOBH8DEVq4kDdp8pedVBAuqlsbOS2ki3HDaZ9KpvJD1//47BW0Mx4qiW5do86utcHHa8CRvstZg55HImRnmyhFY//2l/UxEbyj6LeikNFJ+Fv1CE5xB9FssJciBPchdeeoLmdR45PeWbqp05Wn50MuToCR0L3R28S+5VBpXzkjZqVhBkoRWCR2AmS52SBxZ8eDaRvRUDrBZqdbVYL9UHJWa0HPL1K5sGjMCvbbjlfT/mVPt5qaYefl7fk2uAotRStdWqWDM21gq8PzQv66BJYYfwzXDtmgwVuoC2ib2fAvol2mcUaHKjjnGC+acdbxT82669iSc6v2rp0Qm7vo05NVGn4f6K5txLcx7dUAQmmY5zWug4J4QBJbG+kX1KQckrBo8V0CF1eaFRq7iRfVOx/NN+MveqjB9m4Fh53mAUQkHSJYL0yDVT60QqpEFvCtZWQr8eoHuXuJKnBr+KteBkQ0SCPwQUWJQDU3vVoZ22v3nC/gJarHHhlb5T2W9ko86sz5ZpSIkeZT/B74sTmLZjMBgdIMwDR/Tom7co6anQSNM86Z38yywhXGB9C7ehfwhd/biSrFn4InQCHdJ4Cob9HLckcNt7DzbJBcFjx2YgvpKWriXh8WGxxmUDigUfTtBsDXifJi2F7VNuzbKxEX5r1j1pp3Nsk2KDjg2ot2ZBIdhBjm8IYP+noQvnE/BNcX5H6dsKSFF5zpkZ+oGcvUTjUCdVJVAq6PhP4+P3dF4XLYCiOgRyo244NaH78uXLS9nPFdI7hsRK1w4ngpazP6JJscoUoDpKZQLyLmqhcr/FxrZbP1789axHcq7Lvyr/rizbo2xnrBnw9+J/FIePeLILlMsKgU3M0g2JzMx8mWXR4DxvljDocYWFwSmX7g+R3xAKV4tIqm3blDp5vSfHVYASsEdNWjJ1ZGM0zn1/reDcPbWScddFPhD1LhCsOjDnDJhsD3HsvmmYZL3CihDbJLa148S2duSuNq4h0Nb1NEyWYsOaXSg3q68AfrLSReeIXFz9OEmv3ynTNnDtNrsGQorcisYjgM7jPP4Nsb37eJlWoSxK5Ymv54GYD2MqcR3KI6jNIQ5Plxgb8Ki+rQ65fI+YsYT1HDzNTisSdNMN5NRH08UxIHFw3Xp3ujbzrmalO294Ea+Jdnmc7EIgj2/l61ex1SX7bp9Wgyuw+n6F5mMs3y3SKo5y7cvZP+E+jAvSVdG9PIeCcSFdwbsqBAPq9KfSn3Dg3V/MRF2L1luWweuEsixFKUwpQkTK/QfVu9MvQVXR1yi4y8EuUyAHj9Ph3P8uN5jM79OtVYHxSfH6qHjdqPBLMp4rAZHDJ5h7INKfxT0i9at4X4R/w9B365khQ1JqYY06uU1xJHPrSwXam3ma1a72L7Hj/RF4pMPDjmuo4umzqxlLaLfWCok61R0obqzYhjIiiFsZybewz1I2psS3gTB8uvBV/gbqD6piIFhPHVEKs9F4mItV4YIyW6M+lg6dKEl0Ih+uL/9TAUYWF5aP8dif5aDpkbfycbNCvbj7RAgq/r6sV0mXhQI+q7LMN4m3d2h92Kddkvlcya1ZL2RDk1VwNpWJKp7vo6VWuVZMVHrqxk0a7pLri8VCtPnUJqCdB5cAk02rxStotbiauvo60dUTjLPOdKUE+xXwY5+2a5WcfwrkhoIZVFJ/iRKya1rBjFUTb9zxI5glHyjkkzRD/axIXFMaCfIYCmVlaC0MOtwB/s/C7zo+tdxmqITA43DFuJCblqAp9TCZ7UWLiF9R+G3Fvyp7g46vP4zWdfJgTD1Y8I4uxEI8/uBSGY/XaWrQ4/UAD/tAAX7OJRb1I06mAMf7/eLn+K8SZw58iq2R+WmzAgrDD12RZbPkCExLrkA8WvBVYdAG1RA+nIbX1SzP51yinLCXo3LjJUuBDbUh3HlTBUgP9xe/w58G5p1qzyquCT2fb4FeeQKfltvwqd2Rb6GVkxRMWEnkKgA4hzBuATSuPY8a2VPRrA7OgYvoZHvai/Aspz91ZIVQNQDEPkinHZMwRbS+YMNEFmF+SPtKIiRHM1QaJEnHDpIhT3TCIB6JhUWL5emY5wuB0tDJTkwWT0TimVn9BJco4H3mYxparDXemmhNog9ak62LrGnW9KCSkR5ScvCXpm5ZYiSZIhNlelJBEIdjaXd0kTUdr8ojRjopZPsQ+5g8/Haasz8v0k4DFU/X2HVCcfN1CnE551PTukTT2mY17XGu3JD9Lt/PLXjS6JiweuLlVlx1njryluiN0cwTBZ1X1Dqv2LABRD9jp3+xuncJ3cgM1nrI4qclSXwFPvdQgXAoH16GjtOoCuQS5Zi3FiaXYP60j6uPF6C6If69giPwsnwNXqe59bJl0Duhi1yy7FXeYz+GGbmDfyrReZonfBZAHi1BmrLKo4M32JmDv3DhCrqPVUIdVCrh/ox62ewwJYW48r3iDyt4yjz3CtXL+ev2z1g2ApOKmoSeSdzPY161f5gfXpyrxdQHa9XR6zULW0GL0KxTvTPjaIbQc2yBKRGr+QKq5ecVJUy33hRm7mCuww/CtPCFfK2da1/CvQ7rD4GJdaAIXUpH3PHcWLnLzuM+Qfth8cgu7veU7/e4HrV7XRVXq/u71cU1WnxQfT9ObUtXoPCm/KTwGxafJRZz/Hsgk/FPFN5gcV2uxW8K1rJ+hsLqJcBx/y4RtyfUl3JPq6FaTbV7iUFvcP5STb2+x6Ji4/wRWWf+iB2vj1uuKDytOg+gRcFjBLBeg4CB6eM85h/LLcd57D+XW57G8PhH6YxK4scw/HEIT/oXhtveXW65+oCHJz9deoNlg4/HYUUCZ8ssKSI7MA98PssCEIWnQk6muPJF8lr5IvzU1dz6hSzLMZ7wixzLo7uO8bS/LbeEdil0o49nQBZ4JuRAQdX5iTwLP86zAVWJIZ2ZOZAHngtZuIrHfCnLcheP/c9yiydfPbANBpSh1F7LpcJQWawJOCytNjXwCB2L0Rc25eaI0GCvpEllJZCEXq1Uj6J6xKnNm03x4+kgQywdZGBWtJBDgUAMZgX8mIkQjvDgZ9RPfghP0slQWulNQUVrPg/zwej9HnCK7AZVPZn2Tp7NFaRtDudyIOWsg58s/gNuIqeJ7nfMh5fCSlAl568KNBizMY9laHXB8jeDeVpMM0wxt+PWW9yNDuOQyMF6LWF65wZ5jHHq5xu12CBUX4l69VGeeEeOOvjZmZmdQJH/QyZX4uVmajzu8jjwxEMC3vxMyOMJTxRbPMridDELhPAKMoOCI2N2uLtLS1T3dosqVsf3Ua7YlSrTV9RQrTyA/gKzwJOFuukCTJgfR60AwNHhkTTGblZRzY6Ts5tyYCSVc+VZOuzKP0HC1E/zjcOjwMddnqXhNcnDS0iFopdrr6BCCevXETXmObrJGCtQ48KocY1arJfHvoaHrOKO4W4GjC+9rlwhnvgyhARztMQGNBVmTfB5Fm/CE4XMdp2acD3ymq7poIv9W1F+lW0LekA8poPrnnJNBUFB+UOxDVUmCz2NUIYKnPDy8BCc5deoeq/WZd9f60JKjxtT31CU50pwhfx7JXiok/0ZGJdrKJ6dNhP0w+8z3CoyiWfXK6D1bs3QjgZRp1dsoxaDerbwTF9yjWZxceud+Sd5JTCg+Sf1O39OF8guIGjHN2gxdihUjHOGx4oE40SC8ZBgkCdAx39RDa3ANq2DaS1hl24yTYtVx+nQYAxQy6OZtiNKTiqM92/lqjjJONQg1y4tRaJoOZqDh19iLiGf9U7weVxKVipkISutBX76cCF1DpzdbRjdCimLU47VKkvjlzdpyn46PozKVSz/pXxqqFB1ipY3j3ihKQvWOpfiTY8M/XhuT9CTU4/XKGM/QWcO436biW0LvD6IYF8/P+isCjnVrhXh/Q21HGX1731oCRWDSiFyL4oi8i4KQpqaQiH2pqIPxgIxGHGzXbsvk+6e3FcKTR7zlxK8uRD3YokWssS/VoTLF1erCTXbnTzxXxlAoBKd1kTxVBOA/Uz6fjZGtj2Wh1sdCSh3OHnyV3GrLQWGdy3nL2TiwvyizyEo7R1cEU5/GZ8ZV+OxiMzPOoDh4lkvwYx0CzEPWVz9Cl7NsCCIx0IiPAcilwPSrwDiqADaE8ezIYNeLY3HYQWi1rhczMjVnkqns8UuNIZjljz8PKjGMu28TfVAhzm3Y25gkFl5r8c5edU0PPZ/xlOODBdIEuUrMAQ8udYktXOFlmTNDXowntUOLXagWU3YRwgqQjz2oMe+P683DHEC3edQSfux8+OHrImRAXhEfFYQKhe2GeGD24CuGxjWxRJnJ35DXbwCPVC2XIgD80I5zQIQYs3VMbFMk55ytbwbOpypEM4QZT93n/GlkX2AnyjLsBvA8IEQwfQcAWAQlQ/bMCP2neriJeFP54lPy4yGP+/p8cLXc66UXwdJN/z1QWePsy+chPMxLesqmPIg/9TbrGl4ygr6dZI1G1K0V3EOU4DH/sb/Qdo5PA66gLfVw5NgvK30ePbvOoEyuUWc4sP+Ap8Edhn7jBfvV+FdrJNF2DU4T7kR+x7Z0EN19HjTMgf7PN5y0YRuwyzExXPPi7H/EzN9HvQ8mA4VvgS+8yeufBcZ/OxktQ+JvZhzs2A8kKZK2WUxx7Lf0qCi2XeyW0vCRxx1Y/Yb3AOFasOVFc6+no7ql26mxXb1s1maD/L5ROHrKH9fC0ICaTfgqIhDdebhxR6hd+I7aDBMfZ3UNT2fifMKtgNaF8NNXSuS6zwe89NC4+R/aL8HJgv6WMLNpEkhEarccxdPMr6S1KglTs30oGpVBY0OJTjt5U61rxsVIcWy33NmU2/7kFJuY2tp/WcdrdB+ma0lLvOUSsBTKrkJ9KYAvamSm0C/4/xo5k8z/kvaF1CYT1YybDme4NTPIAPXfIIe7Ne0HcJeV+Xy52kVyTWurS9K2Q+c4y8Kj/NjwC2rL2S8jqz4Sxk48WhkBdv604xrVX3KgBniVsd1MCs/0u+cgYlTfyQt8UztP273bFLTDkF3iPtxoYYCepySkqKo1rg8La7cGoe3xuOc1rgc01NdtERZlFqubqkhHsEFc0nQx/5qFMo+w9krkA1gn5WnyFrIM/nXqY9y/leQk6a4ZbrkSot+3WUKyPyvMnEGxzx6nLc4jzjtefaQ0wn9JAZhzkmnXd0ntGIsqdGsEMNKMWJFjHIQ37+apk0dwbt8tE25c2YmB+qNYeUR1/8k19iPC1/IeAlzZ+Gi5kKu/VNsM9Yp86pHM2EqsIorBV7OnsrVjuHyroJXBPAg2dHMp3JRsTjuYlgUkQDe88dtEP4SPi1ATPK4hhdvXKjh+OsFGsg8BVZrBVSvmlTTMsNjsIb3QG2h6e8YYPLKrXi+BGZPa0yO6Qn1CzVqjSnfSC81cQmunMWoCVeWN2DwpIiSR89CLSbPGpN/2OUsxxnRzt4FsfKFDCiNyKWz4vANIIX+OwPEThVHFEzwMGzO07QNmuowJmfcnzrNLYSgWfLU/VJvGTuiqpeXPUdbrZ+GNq2VJ19qb/DUBneug4yx7aL2Yg1LtlB7M7jtmnEvVxOU5TYlJ8GZA3/Q4/BSGxpq18//eYk/3r122U4UsH3wU7KS1V1Kjk3jeNqRqznoxi3kb6kcM/LAUszKHxzXqFPOvDyPXBKFMQGJ5gXzcB/VEbwB4HkFTlLePl3rycPL2qqaucSz35OHl8/YFdAxCnWO1oeq2pinlu3RmYIMfXWUI9MKJEPD+bwWJO7nSpAm4WTcSjpLgWtErrPCwxP+mqWCgJj4VTxflAyT7Xla8kaPFu+5GpgXoIdBazJANmzgSbeXaaGdHh+3fQxvmyZ/bjmeOqK1ve8c0CyPbX0fyjRDqEdEfaCYFFg3W9Wj3ALk18ttQNKVRCTmmLV3OPsusfAHlkhDfTYtBWqtrxtPntOMnaIevFNc+IQJBvPKfqsoL2Ti0uS/CjQHV25ELlv9RT4ei4Jse3AvxQ7d+g665XULCiGaYDGtYsE/BrCcwIMBsYxp0KwtdJMVxiOCUdcNaeyx5omlXVLXhIQ+Cr3GRTsk1Jog1FZBqGMEofaeEES4FqjvYLeaiRzrJ1TUrW6oPn4ryzj84RQHytR1SqpN3doNUvKPC1RIGRpFLb3T43N61a5uT4+a1B30THnw53Gihtm7d6jBGo9XLexGJbeYX3Uzbjls2AZ9v4HZPKxFeX05vHrU15e/QmZMp4OoNDJTZmNQLk96prj2Mh17cKmHlSU24EiTajQ8GnhnGRJm9d8ZQrPqjRa0dPQurkPH3VDwOu/RRbUpngAJhHxdwLJr8S4XqssSJ7nwtlZX+JNQ8pdzIkr+RAZaBfP41Itv9pX4SiAHK3xqyoqga+ZFz4zHNe2ZxocPnkeOqwNKps2l7rkSSrlyGxluf2bRVcsN8S7IlZ+Vans0ZSMIcQ8rEeNkBypT2TxLjr0FddfjqNB+hUrvrHhvncfIgROHA2fTWYySq8yjZNM1H6i9ysuTsPtPmzt+Tobe4QeEzArsl3pxN95yjlcP7qMVB+rjX9f7+C2lqM2APoRHMaA4uH75sbBCv2Pc8rFl2mFUR0MW5Ny4ppiPoqxlg9WyhqS7qTkMB/InQqCd04VBmHk+08xxTPUEg6IfD3fjLchYvEm8cD+eajb34Luh4y7vpk68q3u/5yoP/rxOr8vr2l+rvr8b+m9ZuP9uWqJ+n3WDPITqVX/AsImXg8z7BbRO75r2AUWXOmXh4yAKfVGFTvlcxldps2IGx7zyOdIORNk55smt09THFssuL2K1PcoV6M4VojtPcosQcDUxDKzQiz9FekiBoDyVod0AslWQW4+D63C56NS6Msxe/kTpu4XPLJrV+S4Xne9CC4Y+UfhSiS3E+d3IrgFjih87qJEdnRi2F+aeb+bLnOeJnEubXTOcQ0ZcHrpBqrKJ8PgJRY4fL42f8tB+1wz8B87G65vx+Lwhr2vGG/R6vK5pPMY45XUdUXcqeTZ1BOt1LVarBzjYd0oeKMZVDmQ80UYjtB8MgHJueR3v02k/cOiKvmDUxwDLOQUiOvXG+A0e5Ibpnqy1FiroR/mv83JgwbF7KVJrGlAKiIPHkylOwlottgH6IxAml49dqsD88AMHVR6wzJ5gCNqKsfJwSdWMGhUmVttgDkwFTEvMszIrGp/4uX1CHb9SU5rBCcyLkpqsJkO71B7lKmmHt9yM5EnD1oU+DRV+taTLriked2O2FipXL75ei2vQYialzA/tHgMBn9JiNmpKj9qxRN/Yg69dljvBSqiqbpu3quSmHlSSVRQ4jgoct1azNlBHil47MQJZ1uhanI8saLEeaqdq3mqIw2qIW6AaPIIryiOu6Cr9+A8QeCqhtknjk3j8yzVlRe9Gjfeo3USrZWGLlDuKbC7ggj9ShFuYYWID1aehThQnMhKaMw+YYaSWauh6UVnYF2iNojbEzldfKvqp3ebzMRdbMlV+7Pjx40fhn3yZ/umA4/T/6OxgimEATc5wUkaSBFE/+aEV0Ln3z16u5JZ3gMx7ufbNHKT21tvoADKPRSINxPuBNCjX3c4qoPGkMSjxcQeu3iR9HBmLuPvTNODrxbpdhyevUnGk65ScVIn+SUV67TIJgq4IKu2RvCnXSFADShgixVdUY85adpkaptBAUb+do1XmsmkC1jZzBv6vcv4NyPhiOtHxTMHFnxP+9zm5BUjO9KRjrYMsolo87Mc6uYdog1x5E4p9Vw97SEVtqMVPkIEZoPPAO2NP9tAedZ6xOEh8DQqgctzDDOA7PmsGsLK1eCjhVEhJyRb2KmtgxrL8ofiXhU8XPkCffo5urau/h1c5pA2vCtSxaXmblkG1h5drngAqekX5HgeBZz+MhmdxGMRs0Cx29gpyXW+WoOaZXxRpXmkNxxPMQ+3UlYuZKzw8mltrg6LHT4lzavp5R679eqkGcsv9pMn1yznhs2ozn9oI4lhIKjZowhEgFHkDr4/jL/R/7P16/4kV/ecqzq8s/rzqy9V4AysjixIioDYYsrBLi47zuxM901x5DfVBWdSp4uP8u4nOmamp4FVT5r+rg9LOwFUzbBCvMUOy/7ceVRV59S+mi4TRbhw2HY+9svgmVU26Uu56Tqspz2tMHdlmZXk84dfZr3DIQaLIwQvcNpPxCvfOoOIXladgAvu58hD2VAeJROKG08EVwE8zq0p7E7bVmor6oZgIhBBV7cWDsrHAfRdfiX62AktsmVNikCaxpPclOqemZfGuwpKFIkpWTpuDayI3B6EXQjc+zhXcxJqCbvj74hGv2LDzoGWKE/yNRDx1ulS7xfmLIx6xWwgDKeY2u86duJTspI20L2fSUB0Un8nVKzGsarMH9QE/oJzgVvzkozzmL8V0eCr2y/kg7MZWWGOB4fsBmnzWcnUVYzweo4iTID6e9NdibYrbrs/DhYDkk8XaBYfzFauFSVz+DyATzk0zUxbt2wUn+MlEl68KT2Sh7QqBsl+0IR7E5YsgS+V3QdaoYLgnrNMqJU2z8kzM5DTavmXCMrPVquCJh0wkQmngxebTCIim0NKsmUtJhsIgBMfqYFTlLvDB36lDsblxDziTqgaD1L6bhXpj2jrORK1fGK6XDr6GiaoUnolL/phAplXVqwqC4/Vg2ji+WKhcpz2ujwpcqxXXDK3J2DsF5mI9IAzCAlIkPUg9fx9ZjU7AUPZvhb+Q+UThF/OlDCg4PuCKfxoe+651MK01O1xAHJdb8oCgzSw3NP4KCdDDYz+xzHKUxyFBzqNFCaFK1cq+j0t7z5UYQqZH7qAEdSKpEZEkcTIIIrnzwMbpHlwk5dQBT5ijf54O0X4a5hLPlPNwhS+XrRLrDVysN7B1Jg0RbrOGiDhdQ4THwr5ZioNtWlm6CBL7RokGchFX38m40aJeJNU1KEvj2T7LOxkY+RtkT/6/eE5EeRv5IfXfS7Hz/wsVBViuKkDlCPch525FtRbIGgn1FbGovsKztZVUm16nhNlXKIfYy1DeLECFWo84DIPVtIiP5+7Lmkn1U5xdvXifptUzP7OxDyGRBuZ7HY3/jWJgyt7Cyi1I7l4pCVNStkqngJLQgPAatnQ2jXvvym+XX6IEJ/M0hW3TuVdWCAwHKzLVY7m5HhNFPbagdkxkTdgy+sqpHOTlkAnweKl5gZ1DVsBrsbyWc4KfSlQKM7nyRs4lCkzPtVE5ZQuxfxpxytZnw9p/Bdc7ZXC9Gzw95R51fBtMOSk1WszA47ldbJ/ycpEtVB5Cy0L4tWmcdmp9rOzcM1f3Htn4nlrKXAxmzjoAHey3GdrXcoXmlEOKmUEnZaT70ACLmHmhQ6CWVSlrHdygqdAfrKpwsU8pWEY163pAYP/KvJfjJWCmJiilNqeV5Whs3Vp1coVwwlPNWjLFlVeI5XwSrYJw/hB0y/OSueVh+70c1ahDcnhNmV1edjd35oWEybhTiT6suzp4Ut29XownNk8hk0c88odQB+DGELJYkHH2UTWcf1feMa4C68w+q4Q7o5w4Tod4DB7gyOOx3wUZXElJc4ptMZeXJwJj5fw6CPjISjqV1EwnLRv4uO3pIu1xL0/Gtrp64BhtXB9F5c3I5qD5QAvqYEOFoRYQBdMxfSCpsTwDPvEMt/4x6xLFwWNP5gDXwrB1p0OhGzS2OD84zdn3kEEFKndpGelyg8kdXcIIIqqCtKq5OAtaUz6IbtcuDW1mqX9E5S476Y68lsFV+M55MNlnVGoZVrwvz3gKpqukpqCpB1XaRcJdkXQqkjWGir8dRb3koDxmlGpNt2awDyuzR+tbqkVsifyi0OYy88KRKxZOwQuHJC9MhrvIpIUzD4X76L0LD46A+NJM2BusFtQ4aBG9LWi1RILZN1VgHr+dY2N3Yo5eL/5WGXC97HFV0z3Gct4x+AgRc5WWQTitf1iQyuvHNIH9PTGL/dXYADLYQBVfyCWqiIIF6qIqwEuttE8a8kApQUbaCGLoL4s0vJmoaXZUC/mBgWvUNGWtLRjULTzCtIJrbDBXPS70VOGxAheMIQ0PdQBb0wADMYCLH6EQG6NOPIUng9vPIJOeg/jOhmSFfUJRfrcc5ZjfL3+NB0PCPFvIxbUbHKqafj0ajdjmcflAekEDEofw6VIXLZmaxHvuat6VdKrbxybDkv2RpRopc0QCMhUK5qzXlEagIivmirdfF+JtEoq3SSbx9uqoUn7w6mmu/RYPC1hB2vfiGbIbLftpZRJPEwhpNd4Q9uMbtLgedfuSsIVhKexejIIbFPThXLQXgWqiueVPRZYXoMy/wM0f62dIAMTF4TxaM45r2C8Wf1DfKGtVX8i8JZdKikbplZQUWsTAc5y+oMcTQv0BJ9N+SsrI/gx54sqt6Rb9sGTQiatTQdZ3ZpQKw9jMb0u/prLF6uVlf86gqxerTSFfV5ldu7zsTyWoSvkkHfpW0hexHI7YM6S5DAZsEJpZ/Z7jyWK8YP8iVm0azKw/KMVb3eXsIhH0Jmf3lFph9sG5N8Q5HuBWYsU6/3oQ0WphnPw2w1jw9vFYWl2IxU0fZ17tFNfud7wDXLL158XI3WYv0s+cbtHJRoJx/PZ7jm+oPpcP6H4xOvCikeVOgAXRZX0CgMd6cEUe5ML7kbl6ovCSQtTghb3e67rliFy8w7uJ4pgN3iD3lGox78eWAkLz0aVoxOmv2UCGY44uRaE39rekeC7unqUnuZfH/z6HzqjQ0RsPT7wcj3cm4TkZp6fcyW2o79u536mOdoszW6hYI6HHzhPvXYr6gu9camiAdrrWbtKgJW2/waMzyc+SbmhB9jxbNmmoTPLPGZrzbpgPPoJHc9h3kSlTnsvRSCZIkyL5v5ejH6jzd5F/ZO+gRoPUR/Bgx6J/5JImTJ6OcVAnSiaE4uKxRTd3paUjV090CGh9mprQraVJDZtp8GFGH1bow+pzOG1ZxOcUnkqfU+hzKY/B56yL6FRsOkTBPXTgzQ/to2lCfAo+BGQVaOzJ4ieK/1Rim+bq3bm4c8+/k4vmD2q5djsyoFbMjA8onXI5rtDG4OoRj0VKFfpKFZ27S0JV2jaAsC/hQsITkKJJVuTKn2jtRn2i8OtqcJJznDk9vhk8zWwpv+oGzQp09vTSr6l4Fzzva+rxP5hukRMpuZhN46TwU5pcJLWs9dBeotxph2wB0XQGy/M22HksTQpxYhkknqwn7HcGe4J4KxQngqF9Qkc8MAxvHn/z2Mwk2wAjHka7T2VfLASO9sMgHn8vEdXts2dz8YiyenLpN9QZtJqh2oFp+4OqXlL40aV4Zv1e1DqnPIv9Rf0jKXLj72bRWsxLdlyU1/4FPpcHjR05nRUepysP3Pkubn01H1UW3rX0Fa7aunns73LAUVmjtnc7K5bvqsjLUdO6nZVOe7ldDa2ATuBSAzJEzVnirHh4l/Muet6tti1BWzg+H9ukfqzgd0U2VGP5NB1bUz6LojFIGMCg5VlRwdR/UdTCM3P6EXa7015SD3OxvRbozJ1l385/rkAq9YaJjbZqaeOC4qlHUFzjb5PqRctH0kmrqva3bM3jPcpjPl+qvfWiDyr/CVzkjvtogeb8+UYtDpidWLtnvQMv08So6YdwN11Tc1E7XCaZmMMjsV8ufI7/Bk9+PpqBuiQqyskWIEzH305/AHg4y+uLUHD5bu63VSBJ38chJOlWLWQ+Bo+iBWHyuCYLw+O+T/ec6ZAshccHYSr5BVngSJBAdaxGv52OPSEGTUi6mNdEi7+tnpj5FFslbAoqy1OUzETm5Pc4flJMhBgo9zrE9pQT9m1yiUV9cykWhNlVBvTboopyuUJO9jnO8EgwFgEIxC8zvoaHir+d+zXV6YBe/yexfV+s73NOoWpQKM20E2jdR7IAywfMtmGbo7yHW38FjO+LGn+i8Id59zhs7FU63GGJ+3LhHfzjiZb4t4vv4J9IPI0KSW9ToenuEiftLy/8Nm7rYKfGY78x1xV9Ww2iLRjoB3k03MrLaS2Z/UdR2Y2ZQOdFGaa55eZlr+Nx6/tKhJqPq0tf0VfkkNLjLfRYMjxHl/9BHGGfhjxdXmYkEULjk5jIVXhEAWl1MyRzeX44GR+Pu48upfH4/y4KWxVpwIRB+ohZS8vUOTUMRhye2RbpejnDboKUL+s+qFb1YeDf3+SWB3LfgUKmcO0mmMqUjHSxOhViV89mfWun813sSg0Jl6jNoFhclZOTRUxO+nFRMTlZ30/7XdwCk9NhrsHkRDpQ/pRjecmYpeLELBUvZqkEOUsligOiSTRL2XCWal6+03N43S4nT9ZnqoFusYSiZu/TEnuALeGJX0dSl3wvkv0UMWMJq3lTfNFMmbZfW6RevK0eNwHU34QtGgRneBqEBrS0Os1Wzm0weX0NmEyaQpJoCmFi7lL4IjF3KWIygbnsNyi3qqa5Kx3nLitOWc8hk4ocE01lGRBFHdtH69dJxhyWAbMY1SJlyIOdClemVDee7tXNt9r0ywxWhf3AQjPR3UuhYTI/W4Qt+9UeIPEwFW2w+3jM7WjbJvY5VJSowUzjEApGvNbYkFUbsMbIaaqn4mqeDDlzBAuCR3n8x6B/gzT2qSKQySyfwHs0CZ8uAlqS+HiG5RhPej7fAgTjtnzLTCVt6BpmZdV9/9WSxTIYewIXHmk8J4hsAd/1QzzVOJDHgSJ8Derc8jfagNWO5yIDYsV5znmDz7EY+jekcLUWU6VkJ7+vmSs/Kf6aKuzCArxc+Nl9qP/yb3ZbEFUcZ2k9GvNYmZc9qijHim0zvgqfc2eehd1L3757cb5zJ/sDDM6PZtksMR/LfI7/Vr/ZClQDJJvbVN9pzj+aeZs6rXH7kengBp9FfacY8TaEkArjIelsPCT9eUXFgWDDxVw8t1mOJqCeKbj4GujvOVYFZs83NwBvfR8qG6vwWbjIgTPPo3GLKj35mso+jJb01jPb0RN/UQqz1aXKLYqN9hieYDXTIfaypkSfKvPEVOlDxT7c+hJNnjE4XQJ5xcU/miE1nCF9//v8eJd6wRL2F2rC47k2S5poQsl+IhvRTJeLnECTYvFsiBYbRBMoeVrscR77Fce31bsIPsPjP70M2vyAnScgv+EENhkmxkTiNJIEp2GTnIZzAwicDueGkM5v9O3D83s29itBpK1fLjzO70+0xLxdfJw/kKhYLOxk3u/5U4nBoKDXJyTBRkpIJBtJtMVevoFIM7TctEIT/j0Wec5AHGqiPRbgCt8u1aYCmor37O9WlZMk616Wh5zUJ8m4tHocFQ+BvPRQzm1qMJgXVBQQ3+27ZxyPhtSLloC0MlNmY0XKSbzOslx9OX0GLXWtRKgnTwd49vegvs7Hezh7GYSLHvs0V653aD5Xjx1EvLezHlYnQeCW57iWi7Qi8I9wVeA/ChkBNrPWU1t7F1fezcWY/YYeW7afcrM6HNUX6lEPdeNeMz9p/0bu/ULJ2m6ZT9+UjzWA+9os1Ph021LN5/D5eoBJf1AoKL8U+BLoeG+XacFal4f+4yaYnrhnEjeWGCs1cgwBr+BXgTa+jZdN1aO5Wm0PKxEI8lNQw0KcktvRKolT2ARB6MpshcDyoTBg13pcbBVHwF/shqaQ48BjZUKWPLVqqAboKkzzzMVKCe0bZTh6Xluq1Xq58jXSlnxllrGr6+kpqUOz6esxQ6H9oQM9XHkxV9sEAtkj9GJHSjQ14ZR6AA+zMU3dO2xV96pJ+6xsr/gnm8cZwuL6RD0gR+SDtj5p/xrxO9Ad8CBpMR44/QoropOkZcKI7TrlimwbafX1oI1mD3PjYzVdwGAl6ncL0LKbcD1WAC5wV3B0HwERlzR1gu+O3OllttqvodaWJaxQ+S4ism+oyjHgbb4tXjer6tVlx4TGgp8oyqkiW7DqYqDFDy4/pjo9k4cvhhZ6KPdePOT5UqkEQSf/o3Qf4+qducKJaoqga6FWakWzqOPdZCeWfz3tylxIdQBa/Gtp9/JrYDRekUs2uqeBo1CWJCMHcS/eTnio8F6uTiqZNl1OQTXrMCwxjWvKIA2fSGIG2gsvdKmYDky8ejoWkY6G6aAUMnn06PTRmWn8NzN99Chae8JeEfz5Jo1NHp2W/47i/7BvZtr4d8OkolqZ5+eoQWN+x1FKHpBNqYT/zUzr0CiBUWLQLXcXu5+jwqujujpLj7B59fVI6HHXTB4e/EUFOD+eFTRDEU6pBM0HYfFYrhZyzDigCu8s0djfFYEeEXBDiTYFriC3vJWtsW2E8XQ4B7iG8zvI3XGgAA+mPaQeCdLuw0n7w+phTZnWWN6xYPDY6f1397CHJdrLeRFok7PQbpRoty79vnpkEvAEGspRGSlWZb+mUGRyQcTyY7797DIqqMi356uex3qoQFP3qKk1eCiVFMXlaKrTGuWppixhn1LnxMdy3x28ez9Xodyo2nO7k05s5QD9tvL//5/qw2wJO6S+WzhdbNvv3NkD9O0LjofVqZnvONi1UGWTRO+m6EjL/SqeKf02yuo4aqY8VkWxoOZX8ICbTpny04Uwx6LIysvZhVj8GR9WuuZ59AWN9UA/5spN2Wj69+ZsNER00v5u4WNkBfHysN0GVKShsH0qBbFK9ZX0d8hI83VZeEhrmkae+iq0HhCHh2EAOmuDR4BdxIG8He/pemjaKUOauDZ02MlWKf/It7Gtyh2lOKPgF8rZWpQ/rD92HOcPJd4QxM0esh3yfbSfya/Ku52smQirnFBRmsWq4B4l6qyC0a6u6FbfUK7Hg3EufV9NM9ZKbit+mx9ex7ZzgF9VIHfATNdxoQqOZP9WRd6A497z6Su83IJXct8UN8lhaAa59deFP1CdPceV85Jd+t66E8qAO3kt4otS+Am6xC3hSdQiGlTOA0k3gR1Qryi8ptC283V2qWKGjxpwbF12RFjbYKRKb9NGj5ONK0fSgOp/TlH+hAoJapRrcuEFiVyL748qynX47lZuccCrWfkDWn7tVz63DF7lyufxNaDchK+vKcobpfC+SVEeSbfRuPxZ6U20sPqUXdsAtPQTYhHjr3ma74rzxUK7ikuj/7S/7cC7zrg7imvXaDtWieH8VBneb9cuySONRLiq3uPZvg4rZjc1+HDM53OOZj6egxuPbzv+lWarhT7zVhrM+MorS2/CG+e/K34FdWd5gAJZPrIMpmHto8vwzOl1aAFzhqsfX3aTxentgWzsNm1nrjZvZy4S25kXw+T8+Zw/qDB63yarUY+julvtX3jtfUpJTaHfFLfenv2c6vHg0qN16gX4O4EHYR7ntZp1Rt0L0496Xo1oXR4P6fAESIYnYirqzuehUCTMoLFiZrdcn/lS8YvFj+cIVSIevP4M5TuSj1cKbivGfqxkJgOPn/M8fznx2Ixr6tgkiA/CTCuzY08tQucxmNgyb+fOnplp9lls+W5+Mv+1/PvyUAfrDwouQ1MYt9CL/7AAlY9avoq+ENc+vvwyBTrmd5D/muExTyC4PF/e4Auh1YnLlBC33lGgTV0F4TPmcNaq3u34cbENLYazK/GzyzWhKfX65X9Ix9Nu6sMOFBPYcWgjYPeOHnWeBrGZVKa8Cf9YvfISqmDX/7EVyBczh+Xdkttz/pQOBVu3gdSreBHuxHvhx9nlnHT+Id9TaFKFtJSYn4A6lflStjBk8LgC4/afGaga9Z7iH6g+Gvz8n3jmWnknQ1MLa5zqxD6POr6CbkJZELUCiAJ3VjhXqvu76d6WJViOII86ucKjXgy/oiWAi8naj/fMcI5D3MX+o2rPlP4r/ZgDKA5t7X+m9Ek8+TdThC/1dge+9I26z+JFVu2BDFW9TlFSbXbnfr968ZVOde8Ku7Onda1zqepf4dx/wZjTvlRtW+HZr2ZtG7M7gVKRViFaf0F+DBxZS9RNS5xeNW1bEC2KrtCxDi+x47E6p5qNCOVeddEcBJkMpPAftqRcPyjsZPdZLG/lT2X+M+O2YjzwcBPId5MzoQ2Pwxi9vMyaR0pmFE2z8TisLueLLypC2bPrO3ixMN8epMMLNqplvMAJEhkZU4sFyKQWa7U5y7UYzYZ3iVQ6xhNntUF51fwa9kWF44fvKbZdDLz0F5aF1Xy4d+KpefbFZcD2NV+81Mf5Nbnf5UraIiUtuXZgEncXYTKq8MDE163WdzvV1d3qULePa3/KeFzZf/diEqDv4rsw5wC9LldAgfz3dEvYkbTHlWAITxCi76Zl5EsRvjdKEX854o/q+J9bZsAGdNi1uRRr1QqoSc9KVPfx/FJtf7nzsyA5zHwIFSwAh4vWNTAzmJQQw96ycFnhwtJeHtrEpKt631z6Og+RAQELVagVKtST53HWtjvznwjlweShWbgVgtjXVT0NkOWfKX2dT3L1X8JY1p9RO4cFU4Q2xH6JTRRP0Zw8HlP0BL3q4m4PfSgGm7U5FDofhbkYNEeGB4hiYBCqoysQAB3noBgwsWiHWi3AW7exeI8Ex4SLPQpMRCZq0MQh+HBYzVxm0ga66YPb+DfsQGnEfpX9Y0EfCtcFD3OXfqEAFZbBhOxH2tak/M6OIu/vSN3QfzN+qpLtXUoQRvUXCtAclMOnqZyD2wd5HMeLGmSvtJbitpPo9PvcZ7hQ6DrNrZiMixQZxCGgHHog6hdV8FSapl6s5KEVp3irUu9ZjzfdFDxqtszKWB7RqtCbrE79nf2/GbYp9h8keV9TSEHRVOa1FiA3H0v/sQo5u4Fe/Ai9LJ+E1xSPE/l3BXn8q6gINeHyTM1TflG/zwcjMaiOLZEr39k1pKQWr9wtWjSF6r+169N/pLrISiwqPoWvIcBZ7goKM0wzXKO00axesVabh7a4gEA3scvwwptdfSkdJwKQ75Tr0dyAgnl1+VCfU/pP1ONoX+gy5bgg9VA/D+ZqnwFCjxNg7DSeM4i7Be8kxX+MhNuEqzOh0svLeSJ+chdP+mOx5gR50+5z/soFw9X2xwwtT7PlWW0hnvLXjFfQClkytFfzzzZpyU6vRx1agach1cEaWtBbXqMlICNyPVkXEflRRH5UkR8O+TnCLTNoDlzDnNu5lbIVQ9mKFdmKo2zllfN4zFbtLp5g5GsGPrp/CVVtbo0Wx36D+lrhe9jhPpxJWnkwjicPJEpqGA4NE3LmecpBGp9SJ2tmUEvVjDq8QoiVQKpAkIHpG6g/Vfs61DX4qqL+N+P1pTZX3ulQObsCK/4jqvLRdJLHp45WcPZD3KxRvlQE443drvBXij+aB73ImRcMusorcD8DzawvBzYWe/hH0/FwuYrlRSIIpXN58qbUi2tIuSiuQyjsQuDuRBx2PXTCUB4k/yNcGGYymiqiBTl8DGnAR3G1SYOkj8yIYeD0BGFO06y4uEEMC+7BqqjsdqYcpq0foYJ2PTFlbmIeSqxnocQU9jccJJ9UcRyqLxcfV109ckAimwhpho7jdhWV1wepi6R8eepBZTEMRNKfp46SDWILDMjhJTgcNVVdtATPasKsf306DkuYZoLsfOXT2Tanr5Y9pPCPpl+dOUVUCBMEif9IEXYd9acF11qmrvZy/sZSGLA9rmBo0jU1dZUH3h54+7j19aU/VYOLNesmtpvZlJRUqM8nY6+1HOPKf2zhar3lGLYLZNszwy1iZE9DP7lTs5wvKJAqriMp7FIVCYeTXa2qH02HDHpYB4ouRB+t+pEETOxuSOz766EzQRPsQhT48vfQ/rx6X/pJIpC0snRwo0bm2PEgkEXcjsZNEB+MiO/noDXhPxfRjkYsHgv38bivZFvwxksc6g6146E03AdKxhM3LfIjf8vShDg1RW5XHnOhDw8RpFs8hlm475J28K+VGmrHvgoDcpllylWOt+O1Js2C6vOUtDTjbhhXP4k2lfi/M3Wr107ogEdLLB5XLXAiz2vaWrlQk4RjqhJp/jUWfkXmz/I/nU/3nD+VjUMIqvBT2WR+KP3rQLksyoM5yBofxQHyOvdZ+KNpz/EXUVvl42nEM0OVADEPokSB1quAcb2qDG8KxF4KTTfl2R9SD9XgPsV66GG2GrpMcixtxriBfMUGzeq5gt2uai9lT2U+kPNY2jEQPDh7JI1sWt69XGyxqOBw6vPRTRs1xefYgEYJXdPBPJd6uLseTwMpy1VbN3PF/NL+rP3X9ufsz9ipcKcFtYMh+4DjF2jv4qniXyCPeF8uzNMvOl/0cMunsp9SK2CMHS3+ieoBwVIdwT3ajBXQ/DAKP5mveWp9POZB4LBhNlusncdjf5av8bhPwyP5Y6TV2Qb9c3/zTsXK4z+dfVxdrMXfw5PQ5QJ6/kdUM5PwxSJNAe7sd3aICW6egNETIaGgB5gEDZCmXLfkKfFaLF/8O9SFD9xdKkbStATreVDPiTzlZ/lCzYQVkyb9Eovgw+BI5mmQkf08lgYI4CzmiZCIy66lWuPQXgBPgLgeLYHHYxpWKEMSfF+Jg8QwIzn61g9ZrFoM34M4VFSMhxqA8JZfLO5vcQ0hcVQsigtZTqRyST1Xi7Q0KpeoADovHU+7zagsyEoJUuYoB2gfy5qGCsis+t4TGT4yahgKl2ZNRuYnWW2RmnFE4/HFmJHz2MeRq3sp+8Ec20YYSJfTGZDjmdoGoOooM4SmcFNWMIAPKOoDjqeKbaglWj3q+JG6EQ3x8B8UgwukmzzkSjlO/yp7kkaCHc0F0GDA3gc9nSRq6Om+T6/X1DrayQLfUdEizhkxKwJ/kAD8gRMYhNCdUuUiaZe5aIWaWoPH1F6GPORBPv8MAx5VsjGaYtWTdA/4T/AZZ66m1XnQWgxRQgsOsjK8W8Itr+WjdIXDzunDC4KoWZACNY+bfYnH/tL+8/zp/Acdfyz5nRgBrTOc/SP/de5yAJ04nYHHnjn/Kkjcms73+0BY+hvtmlg20RUdCFVTVhzAvXmgUx5ke5BafVjWnw/zTqxRnsftFQOM/VKx/tL+UvpfSx500Gdv4fEvw1DDYwd0FownvgBf4gz6DR6VA4YGD81ARwgG0WK04Dpd0CDQJxUcM9BPk2g3okSeW0pFHuYf3KqX8MrM39HK1tOZaGLuBbuxJxAKTuWV29VD+8Sdrq9jD3kw5/Kltncm2PMWVCrPXrLQstadinIVXb78BlY9v7xMc+Odj1Nc+SSQw7dVC9LF39kfJN2Q38PzUsTDTN3ifHQK/sMLKMpjMHbtJ7j180VQgqdvhymtoZb9jL7jMdbGvlyk1YrDoMDiL80Nsl+HC4JNhZn4DZ1twraCzvAvzJHlBRQqtM8VvcJvCfrKnYffXs5etiifSreFJ3fql2/qHROa7DPABoduUVKTv09q+BthipxANQggFqxXR8XEHqcm48QehyqZXOx1BSaATxHP+mmIjAcxcQvfN80tn0cxZevOa2rZPRaYBaAS210gNy3VNpS7enaqB5cQ7WX9kXZhn1ENu7DPqGQX9hmV7MI+o5Jd2GdUYRcWA7VHCV3ahYWQM9iFPRZWGgilQbWCakp3dDuwz6hkB/YZNWwHtopfW3z5UqAWb3LLvwqfUUFW+0IyVrj1+zmo5dDQ2/GrHGiqHLzzGeNyoEWOvGdU7MX35wCbnHRJOi51PgU53wzzKvRP/2HO7wevc4rHf7Pko8AfxOD3K3kCft/DE9FYrJcnSWOxJMof5cnCWOwjWvLV1uRdSCJRR6lhLHZhU7FfU/gTOT9EY7HInUJ2awH/6dywOO+5EVgYyNcvcrGeLWRPVpP2ZK3i2nvMs2UaFPYbeNcs7ups7TJBYus0KyuAnuFhm+axQOyV1oc7yfpwrzQ5fKG0OLzHZHC4TWIWqZcUXLoYWMg5loa3bow0Mrzvf7Zv/YdZ9q0//t7sWyvpSWTfGqisOhZh3/rbZ2Hf+oFzsG89g7tJeko3FoSRfo4pXanIGlEvvh642rlWq/eewWq1l6xW/1Qh3fjRbFb70GJ1LRmpHqwRJyQUtvjsjFT/UomZyr/N/p2yv5f8seTX+U/Qrs1txe9gv8WjViEtg8fTWZiEv5egrRz+pAOP0PO/IwuBbietc9jAD4FfwEu6BRovtXJcQAMuBxGLNW61HT1qh0kUIJgQiD3lnF9Xiryu5XEocGYytg23AYgnA4CnUFJ/lN87FrQDI2RBGLFM2uM4yaDOwWRriicPE+ZqWo0HPwhJHHsUT+cEvew7aHcXi2YT9/e8PJZu5cVhEZ08/tcwIaem+kIhX4izb6ECBuWtEu1ubFYlNYX1q1P5zxbbPA60rlDwoOJi7freRljr5stLHwQRXHsWxWLrA+kPKh5LzCfSn+MvJQb7BeGqZz9TVbw6dsaLYwXi4piXa19E7bBWcXssRtwei6XbY3F0eyzeuD1GhwEbgTp+XrVO5X868w/F3xEXDY47SceCg1tfK0ROz8pjwOFyO3CFyk6JGudNRUbi8XhIyMOTXi18hbvMChiGUAcVHjz1TE2yCfWqggfSUQunKKZYNbLTHAYD8znoNkEvt3yu7B0+U55vt5/mMR9Pf4f7HvXchaf18uwuZ74vdNXUJJ6rLgE5+tYjqFhwI85mP0RFv++UXpdtHC/Yi8r5S4TiZP7PQvygh+Vz8D+L5xQFhI41blR/XfZmGRpGAgKcf5MF5rrXy4yx9B8cS0tV7Os2l1fSL/zI1fma8w1aUPM4XayCP172YtnlZbYQKqcMMrdy3TK0CvDPpWFzEFegPuo8BRPyuFit+mQ6ODGpp+A7n8b8rlYfL3sSqoiVgQMS87BMWozPpsV49eKbWSYtxedZnsy/Pv/3+V/NF5sbqAf78RzbgT3sBkX5WIGtQqr5LVdHr4TOrN6a9TjNGCi2cuVX2a/hhuATJUYveoxbHio1jvxN85iHUctj7PdLta9sEqfOZrhGsBiAqRPCJGIMqVzBFWO0CqQKIdQz2VUH0uqHsFWO4/rEA5r6Zzvkid2lke74O8Tru+L1LQ1Qvq+peAHAxh5D39c0NB3gcrKbNamLq9ByRcGXMr+c8680G1uCCQNzjrYHZsTrK+L1LfG6Q7zuskjTNvyfdkrcSQvATmEhRG/d72Dr/h06iP10yZdRJz77fM4TeCiQ7NyoT9rp6My3kQukQ5HpyeVOPOh03O6hbQalNIVW2jkeKGYPQ7+ChORac0Qq0LucG9jTEsFsSAfvSMEHgJQ5a53e8vzTaDhGhdRuUzVE/nXmNcv+YUfm7+1SUlT+lVIQLjHRqelaYGBxs+NH7Pmguufm4C1Bu8sOv7yp6Rm7L891tXrBiqDTezjo2o/gcteUun0JAWAwScCGJU5nPokAn7DjeXRxWZJmxhC3fmcpbtB58WYP6gr1TKKkjKsKh1bQp+0umBfDzfM1j6zZ4BW1yuJkJTNdU2+A+QbtJym41G5/TAEC7LPiXSi0doube1Cv1kVTUKGvZj+sOD8APWsRMAZ0bRNo2eVIi2J+A90u9RQuvdyYA7JrrMulHlzhPDIF8lLBq2j6CzLkUpNXWGOdU6FaZzlwX2j7zmW347H5pAdLtYumuQ1YOGceDvRktLN6t9Pb4tzvteepflw4TXb67HketEGOHztvhWDyrDF49f5TH9LNfBFlti7Cc0Hqz9mSz18c9F7gkSMchCr1knTFuZ0ERZ++VgN9TkAVPKZxJR0ieZFrl2Rg4/635Jpltun9nv27oKNBo7pc3PrjjNc42i99sNQq7wY5XZfjyXLFGuecWowuFVwXbkCQFuN0aPpil8eD1ri0rZplI3Ts27jsQfSRGdIN6wB+0aFBHUEfOg6ODU7gaR1aeREtfl68BM8D/ILup7OrLRa9A2KXfhLPginYCYGtP1XwMLz4a/ByeqZErzkPJthHC+/lPdz6zfSH+THPAWjyGHnVMsYuFZSw6zX11WxIMuiDf1Mhn2/XYvY5NHYDQtvLjrfzPpyBhPN3RdpUObvfYhGg3xUhrwRNyu7X1KdLHqPbR38qsuRx5dZsUhmtfipT83o5fxsmVIfH8SK33FeAhigddtxFwi4LDI7qhLwjxsWaWpnLPmLBg1sftyhfRAvKHhfeWmDft/AnCh9xPEMC4F+gimCGIt0aFmEcQR8aT6bD0Kithe5zcIVcTXWx31i0v+Ridh/PoQRwnCrSoAJMrG+DUP24a5pb73TgFn3sE3j+0qrFOo9ZrUocHsIET8hqfcwaG+RxTxRqk/p9jqOh0jYtfuqqoBZH+sEm1V6pxQS6Z+E+aK4rNfWKAqTz7JMaRxeMxyCPeSxHw4ud9nvxRPbTJcDLJGKNuXgSVFgtt0FtNPPkLxRqF8OQo1sQFhyuHn3XCLsZa+b81qx7+QEQ67Lv5SEFj1AvQiepjE/BMFKEmUZTAW7Pp0NSPjx8K1W3H2enNaxmJ/uHpnwJ329oluvzn4Q57PdoGw4q/kqrMAi3iQ5tbI1Quz8TaToDiDmeBEGlAMpxzlBN+4xV2SWgUze8KexqeHTj1qii3RKhon0aeisL4YcgxYccdInpRyAmtUAPejcfeADt46SF4/eoGSX2TrQiHgON1XLAM7kLBNTr8KCu5ap8rXmVj8f/EXizghBPeLlAc1Yuf1+IJ/6ZXL0+niQNddiERY1ktABu5Qq0KE99SLLBKk/BT8+sg8pMsarLidIAg+rH3RwtVeTPqqo7lugLZsJ6PF55TgVKSSfNU8A/3E0nuqWt8DB8rFtc9SdBb3Yo+4GiPuQQVkduo9WI7+CBS+Bn8LzHi3Tf6A/ipPKdyzVP0Je331nb/Cm8MriRrTAd+1gTVRtAKzTV4zl/wxWBXxWh4cKpl0gXwMe5OhLWBaDkxLMuqQ7gV0U2Mp10Ba+AzPyXFEK/i/cM+Y+L8Lbjj/DKtfXfS3Hx819LtWt53FXYa+PvcwAk4dNoHDNRKgpIuoSOzNj+u1TDrZ9k1BsQy9X/LAVB4V07aQNQeOp/7eKU/yL8pmudEovrkahtfKsU/5JxzfIiuqCQoodRntT+Jca9Lat+v0ZLJC3li9jnFDTFpfw69x21BY1Bv6vOAC+R9ZYKQ+zWbK0H2PW/5T6oQP1eVUy6n4UNtNj7kCuOO4271fE/STdu8WyowLsUyMOEyBYQFuwjMISvcjpnKnAvOZYziOqya/E8FuLhlR9GqVnjd9BqWnq3lqgGVqhLurWEA4vxhLEnH9Wa5BqmFd240u4hNpeUs+FxXqSwyMb8Bi1eW97KM/hE9waN3HSMYKOmBZ15uK/jcezn7Fa0J6LcAw22Czn8MtyqOG43tiqMaOt1pTrPlb6rTjnz7WTzSb8ZCcGo2MwzBSl/RAFW9VTep8vobBS7G6gvKyQDNB763A3OXPaaIvSmQ9+dwttg0HunTvi2r9cUtG/1C9xOzjvGmWgDLJaPvaQoLxMXzVby14s+XvZStu1zzVx5LvtfeLrki7jnx5/Nvt4S4jG/z/6neqEWs8mJp1k/gXLWJ5fiXVuEK0KrYBCtdS/VfDzxbwUabfonAc4nsVO4qXckWa1NPh5zcwmSld86aBcJ7XQj0xfntJcf4HE3oSGa+DeKDD302OxUaVZoWRsEuN14k8QaX4caxkXnoLAkDGuBjyVZ431AzPNNSVgTYepLIvIDmMmAuVVLwnSSKR21KdyTtbCub7ZcxUq3sWUkd6ySvirybZC+GvJtlb4m8rVLXyv5dkmfj3z7pC9AvjHpGyHfMmb7NvxTE26W/2//0M3MQUEOw6b4ZQrIdbcasp5T767BdeuF8ZcQoF+v4umtnevYWsslGdiuYUWjMzzusfSHlCkei+siQUuymCWgvY+Wavmcz9Ct+suyHoaxqV1Kd+atXwQSmM9jvgSvSZjPE97K/7uq/pItMeorQf3Wh/bpFk+OcBshLL9TPbQP+sSNpcBGJD6TiabOJmqwO+AhhTLNF0IrhELnpG45RcvAAwsJZEAl1hqnm0axZlwb8qmHu6NGOLxkLnqeXQ1tg8fF29SSFT66Hqza7sTbiajtmjPMIE8AKLdhNfAUrJMAaVVKoZSSRCFcJfDJJJ6Kp5MU6HYsmANIqagYR+FkjppZU6Gvp1oTXBiSQCGqDElw4S14hCJMJcXejCdARfNEqGevEwe7el8p8EFCGwfwnvhySK8JvFKva6BzIAM5PSdo74xyDzmJs6ZsQVsrQKRF4cLmZ6xxCtWY1WZNQSrIjFazibIqViN43xLzNS2sXSiFTImqC03lhhNIoE4DdW/DNSW97vFclkjZS9tX7Mf2byFKCupIfoxW3b+Zq3lr0Sjw9cu0/Zq6HxjTz5AL1+ftV6ApKBf7smp5LP224l9nXkqW558DsnE1Whkr0KanoTEUPIr2/vLDD7+vXJe7pt46oE52k+FY9h/FKmJfloW3cGL+m36cP5Koawi7BmbmfxQZyxPOTwPtr8ZFQpTJgMp7rcqUS99p/47CRVK21us8aB4NZyrlezCvQr4fWK6FOP9Lmubd6Q2FUI+3itoxZrA1IHIX+9XZxvb59Nj2GWwJiv24qsfefwBtPZRqzdMzWHyGxbeyLtTS0l17GMIeWg5hqCckl8B+As5kaxWXg2+7mrCEOc2Gf3TdPpvIzFabWC2KNZnZ+rPUMQjC0u0ZF+0EIflX2ReVkrT8q+wJh8YLNjRvaKxtxhnh+8pVINrWYsiHYL66XFGPFYb1+UE+kAO4misvZf8N72yi8S5gq2eycCaxfAkrIfbmrJdhhokFmUy7C3gBkHuJF0ALX8BmYijOLxARxFuYZkJyV8FJmjqTAde9OXzP0BrThFf9yOjXbYp6SeYlS/HYIc42XJGWvmgRZO8GDXfJdUNfXDL9aD8Mykl2vkrIztdqrKbD6/Aowl1H7lIPXa8m7GMlnAFnjus11yvGdeKTS99RWY/6D8c/hRF3YIGcBUD4CQDhX8HzDsqN6Xho7DdkQTnmh6XagAdkHhDRnXnlaM14hMw8anEbceipi65En2s/2wocla32Fp/IjppVs2ftOvmP9QHh3658vAyVh39xqUaCOe7haYoHdxugV+dZFbaY2U6gEdn05BPKouQ3Txz/hTqupNrYcgtjP8igwjhZnvIK8gWsUvlnoe1uF7AE6ZcpvnJcnlaAa4APvYyPp/DxfXw8ptAB48/hyR6L4BUsG2gBnn1PUV/Mfi6b0n1OUX+deau4wnWdOOAGjMhOruAa8P7JncDhiomb1LkEadcGF3NRgDhxI+1N4B6nNtnj3b+TDSvAEBkV+o10fd3SV875j0o158WoyRGrFLfEUQjG4zOunWwXcD+2XdN04fNbHCUJ1JR0pMx2eIK1Qxe1sTcw4/nM9iW2ih8p+06ayL5TlDDE1Rdww47/EVgjYDWwuN9BS+RomeXyUlxsexctkCm35huqQY4vx9M3FzIKpE2P25CrV7+UD6XnPyQ7NWT+CYr+mF2rPSFNsDjz6Wr7TK2dJ3wiS3Ne5dyPRkETv5H5b9XpgJnU6Sy/xlneU4uWQgmotoueg/vwa6Cqpm5gl6j88lJiNI5y5Qq83Gu5N8MyxbV7MixBYAmfzrHgljT/Tsa/1WCPxvNAdH+z8N+qz4NLvCr7iqJeXopLlN9XLK+W3JtxQ/6rS23lwnYWFPMLpHcfc+9ybRCq1o75Nnz1mK/Wk++E52F0OaY4h08fc6gX3Qmja3gJa4z5pf3dkn+XoNjzbj7aMnJO0Qlun5OVghxKGVaWJIPw++98ywu4QkxM8F0FuFT52UwLkM/PZUI9889kWoBB+nfhfwqfxgPv7EGF/9J+x/Jb6WjP1ct+oLBmk0bE4FXTnN2cexn3cgWtUbFueMGkpH5y+WncCr4eXl7gydPRp0FLHsC9VWTpY+4pelcFwet0PkgncXek/Vs9fILHP59ueYknnEiH/CT+MtNynCf9PEd7mtueoovZeEbRO4AHrPFAUHzYkJQdRukdy3+qHODxJNuDbJaAAnyelvCoNUFtxxvWBiuqJQCB0T65/Prlz6XfkQYFG+TK17MtuJ31PB6l4ifwaTleYlFiuPaLEotDZ2dPWNUTVm63Wg7TZlEaIPJ0wOMZgPUxj8fT7FFHtrF/q5ZLC3+e81TOd9Og0uLuTYNeHv/NNO0ET/hWmnYPFO3b6Em6NU37jLIoC7pv2n9UvEqn4FYzFAkIAhf5s3muYH9R1CcK3wJ66PNtb+HsP/kW4VL+m2+Zqg1uZHepllO5b+Zet/wjy8Xmw1WleBGYVDI7tXQQlHKBcGVw7U0QvJxaJrdeh7YttSwe85HlGtEhYz0yHW1yWbM+Jq6ha1k6w4IKnmlj/Xg2DK+47+eAO/EE2hFN+AdqUU36MC7q235JC1vJuEFroesjzmmefnWx9lmecU2x0NqyCHMHrgweDwHcBnCeDvGCrp4KO95nRk4hXrMByiI01EeJqrnbSMcjzkaLrOmuw+w6U6GbcV/SAgW+bhm0nPr2UjzRPvXmVZOc/w3c0rOT/UixiGp9Nx81Svy1FNch/4KKxlXokxdtpxP7RdIanZMd14Q9OjRbjnLDkxo9hE1oVb0n494M/PTlpfoFJqh8X60v/zQOVnzgLTsY0Ae4FUiTHWYJ3wYlIxkD5IvdR0QOSOFNhrVRvIaMsnkeHSaq1xQ67QNDB6Z6IIK+EyC1vnlCvfhOYIbOPnLP7MinuU7HlLQUEyULESXbP3XCQ7QM5m3SeKFw65/t2tRVPOY7GafV4DTtrsY0alaQO61vFp4m+mYlTbzsVSS/mPSDRYbh8Vtxa065ablF6lVGTUdPQLSQs0ez2D1LXZz/Jw3tUX5luQUDYzBwBu1itCG5SZX6QTEaqgcNcg0qdoQqFmgJGf0D9gav4kPvlLb/UI72ugSx10Xfq8j2HxD4pG9kvsIr7J4eD7edKtZ2B8s1W6EduXDAdqHFmxUaaolNctlRhKqGzpcEMggwSAkkU1gTrlZbu9XVK7RESE3F1JwubxeMJzQ3maA+xnC3kqs/KbzBUstOWlAvrPKPEm2TYrXwV/N+z48nho5doPFJH+f3ZPNyrt6SfoN+uHF6isf8MRdJZ+xv0D4nGQmbmeLxfyJg4u9KsHy2t/NQcUHyn3ORuqZ8Jd9ypMLJU59ZBFxd2iXpwBRmfDiDA1ly8qyflQJF0LLsTmuWEx0OgKLTBMpDx2otC6/H5Xw2i3ucHqfqXkECTCrZ+MvZTHY0bZullbnH2DbN+plc9etkWY+z5y3iuMYMLpzwGSQAQJf1Ce8r3HKy5J7ZEx40oFdMeEK7zgyMizyY5K4+jgPEOeWrdeaB8zB6C17gMdBRZxzq0J3AvASXsN+o80yizUaaeOxFpLmB0syPmuYxmea+JewWYfgeeqknD+LflnuZgv1Ow44fcq50Hv9PPqq0ex0VCbBaMrNM1plp1g3BhPtXRflzpo0s1MHbAywDjtNg0AeM2j9ozLqAKfxRoc0FhJytjTo9N+nTMxTnhkxtmibpozRJT4tJukCfpD2s2CKcv84kZjBb/XLWMbqtxipV3E22sRaGVu1JvlVoNQtVu16WQTIbLtB6/AFfji+H9mFRtaqKB+YUlq/SiqzrBCS1BVdBgPF4cdGrnJQbN4R3qmt0Z5BtDEO/gHsxN6jKHWTWHjfK7GRExpenGEYTLO8Ap5maSDoMHaTD8Ecqv3YpLZ/BpP73Alz9wzU06CRXLqVzygiy3LhcY3/j6lezppYieSGgcro0Uha5BajhiexXjTNNB0EWYXdzkIRvWPrvgk8stf0Aon4tiyhTvubg6s352n5L3K9Bun0wUdHEoi2PBwyecBMePb0Zj6YSL8lt/ylAaSN5aunr/HEXnZpxYn5e5SFUlwtfvcrjUy+qkYthqJEmtVtLqtyJzfCAotPr01x7Ov1yGLBJGNXVA9NwEpDWRnGoyXnaiupmMDUjqEFTBnPQ2g7eYgSBdfeV+moxe1vBuoZ+p96R+eUc6HH78SLmzbTmrnzW/opeOUFprMIZIvNc9Va+gUTlWmctu09Vr136klgSm6Z+oqC4GcwVm46/USwvZb+V/237TVk4hd5dBCNNQVYO+tMP0zXmgU8j07+d41tfKXsdLaWSCdmvQC6OKamp3IommkBawzWC4zBNgq/8L4sLnOViyeUYj/160ePAVsY9XfwRDjLrt+wPKC6vFsdjMTuVZLU3vsXKdvLYb0MQFCmOdn03aXHluzb6eNxNWQ8otTPAUx7BAzcJGAt4fcjjASRiy9Fm8NWi3pp5PIb6gD2DlGqP88Trlmq1O4WlUvE98X34BnbFG3gC9LcNdu+WVp74sdwHlB6e9MOijyPHDpMJyWDJU/lXQOlS/o4KtYDpScUyQWbYXcAlpKSiZgFcXIJgl3eDq5b9UbGISgWJE2jKVL7NAzweuxVXbV7K/ngZAEA2+10+3TsTshnERduX/LeFUt0Tx1u8ryvKOxk2Xy3uqnyRnY9LP89boC0eS/8yHdzAUQj985J05UIcwz+wqBgWVjwqTvapf8/QNuCliX9kaJVTeO8QWSOrZVizoJlN9aIleM9+H3zvCxbLHZlv5VPyuCiYk+DKoT81aQn7MG7QQuq3TLM/yw+1SEoA0imS6TAh4O/Qebq/4zaZ9g5a5rLOAKl3zfRsCPGYz+VoeBfPWFQGwVW3Cn1teLEZzUUpl0Ev/ZjFch3QEMwXFu2tAm2nK5dNWVSCTLHboxUbOJOTBZoXSNzrBSh5v1GgHZUnMnqmrDxEql7ysPx29l/VKkjIr9L/U/DhpbZK6LbXL9XKufJpfKqfwSf/LD4t/y1AvUun8Wm9ainu/129VKts+YILxls5HoINXXmZesB0QlCeNn1GVf9dAJkEKfcbGWSvCLM5s15spfy1gBYlSBMdgICv4h9bCvVpteDZQMuBxZgk5Jh9SeF/d9AsoC7ZpuTEC7kA5O5r8iTvrzqtShAa1PD4wHMxeUKkVcEzR88CQNTzlrAD/ETxydy/l9oO60eT0FYrXthnhywn0z6SGRkY1ANLsYezxxV1Kv87eaQBplADcfpxOzzVN/EALj+ZRlfWhaY9rk3jyRnrx4v045Wuozzu7nQNqrDHTrbucKEyxolbgdgR0lBJXjV+RSQOVAwTFDYfIHWhSt+CE6GTa2+kGRfbwRuDChGyk0u1GLri3ggpbZUpfXzpAik59aUWJ7dSihWZp8sVV+Zpdf8KzerWNHXxNmGTSCT2bsFCiUVmy+lbTplp0GD6t3wOT9xqj+Zq7I+0N8HuQGNv/yq0VaGO6AKtNngDXVxgn1b1O+jK8mzlvCx1hfJJ1cYOojbwqxXtpiykLX93IHWpra11sQ8R5WGfU1QiObUbAPYvFYFPT+eifvebsggbcn9/OtKiO1AmBB4DV3Ag1+Wu8in9OC30+RfKgFfDxRTcY9uoWfOt1uladaCGmigTmqjcbt9wYDH7MOfPlL2FX5R7bp7H+msHIP9HIgLgA2js93jh6zrb4vw0XbXDienLZ496K8cS7efsmUKt9qqrYbh+1671fPXqPM5vLNNqb7mKvUZllqpkprxcga52dMNMWL8Qnp9+KZvqwsfZY8th2pCd/MDdXMXi4vkZMgWi/RD3LK1/KtM2eoM85sdlpBj15TLNAWMdLQEesXJ1f4156IsTtB+dUyJZK4+p9G0gDQdCnD26XIN0lS+laz0+rr7jeEAJ1cLoH0NbZuLqym9VaE6ke8CXI9rVi9mPuGjhUF6QdO/ind9MUk39Iq0VxkKNPa5efEiLhW4HQwv39mUEKO/1ZVBeoCP3G6uEdPENhmUtFBtLX36LOnmzZlkvrkGq7G5gltV9ylYbu56T/PxFHgPz/Bu5T2b8MGO6CGY9YI5/4SyfJO2VSuoizr5Y8Aqf3q8mPKJkpjjVwzVHc0I5TjV5iROSiBUbeD8t+3nZU2XHy34BCT5goXQfsMijfq8B8zmj5CWxJy24jDtF56PVVCXVtjYElC4EzNo3i7VpPMGqhvB2rw8Vx3xMQzXTvjCrjNwSsCuX7wBZGuYzpocdDUK2lOwUHwi42gulelGwGMArv23BFeUZaXbrLY0Fgf/xAtN20wb2mKiAbxFzjI/PUwbtdPwaBQ313uLruA9nmTssxvdgjpouuo5jOH838zru7AnZUcnEj4DXLP142ZMltk9eLLSZQbu8m3kt92Lj81gA8Dj08/jbQET1+Lw8abroWj4z9ShPwCp2VpxQcpMrnFAWO274osr1pK/nXscfVRalHEErHEnNnAEPpSacgqRfIg2h6ovLTXOH05g77MKTsGQ/t0B1B937N0y599cG2VepQjD3CpbOpSl25qITqbXMduzYQyBMMHYtLgyz9VQ9dyswV384w3ZfadmFF7LvKGRT9dvi9Q3x+qKi3FBmu28cVVlDBTqngtDInyk7YpkJgaj9/eLPWVxc/RHugfMflhiGvIN4t1E7Zs/RtHrNUrHuGn3epfPvH+FKdupidkj7BFTqLUW35yEvC9QA0h8BKQPIcwYU4VT2Ny09OusiTyIg3dPwWOzMp9Zr2nrN0kQaJV/Ay1mWF3FNWnspX7cegcgxiDwFQ+2N7Gt50EMLKrHrYfDDRGateJh9RsGvskcU5S0gz3kPKDmJy5cvZ7ssnyiVGQMBb8rJnlb4qez/Fr6RjV3ls2XAuSh/yf8smgR6O187Xc6eVSwfLzuVfTJ3usgWop2/IOouwPW7rxZpp+07kUGFrmIoIpYLrc4TSjqwv6mA9Gkt1ZpYpiVaU0EoAmc17fannlAyUyEVqJXTbyqOpI0n3oTa+Y/zyY1sQPm7w8bqGX4Qe69P/+fZ7+vxocp0l4v14NzkZH3itVe8dohXL7Uog38K/IB60DtV+lPke61858v3SvmulO9fyHi3wEMl/+cV9H9Qhn9Yvh+V71fk+z9M4H8QXPi2wB++81ULhSsyXIE/8RZwiwz7kQkHf/+n/B999x6ZHy7hHP4s8q27LfIPwy+FPy7fl8o4H4E/fJ9ULPL9gHyfVLjpLfJ1L7kV9rJikd8VqTOmmb5lDvPKurJAHPF+RRH5wi8+RrjQflAWu8rJjS4R50Pwp+fXIuvjUlkKLPfVMl/Xwx/675f++wGTy7ce7342rhxWLlcE/KQShqO7UNXh90JCVnA/QHGxnKItHpRpPwp+Tb4tUB96WdH/mCLSfBXgGILx3pBtd0p+7xSlKr7fpohvYPhBGfegcj/k4zDBDsv2vVzW4eWKwL1G+q9VBN6N0n+jIsp9oxJugxuVeEXvR3dJvLuUu6gt7pFtfo/yPOG8THkW+X5F4mJrafKtt62AP6uIt2jP16hMr1B+Tiri26KFw+4tJvjLJncYX9SL6H+FKqb1NxmGY0VvM3SflHURJ8u2iul1kEr+l2X+71HuUQS8iPzYvwTcKcNfVjSC21XseTimYsCfZfTlxZSWxYC9LONny/Rs9D4i29svy5tMrSDydlC+v6fo4+J+0xi5nz1vgp+U3xLu56mMw7Jsw0z4PyTjfsjUHqVKKYU9q4g6scz5Y3IsccZlfvLlONPkeP6I7O9c9g29voX7MRo7r5jgr0i4airT/fJrXPYn/bsfk3lQaGyJ7+IYSzPGGj/Dn/imwP0J9ckHJDVAWhYT4Q9/9wHA1fP7Z/ZXCkHc9yn3GD1a74uXm8r2MVN/v0cZNOLp7seUMN3TYXo7Yp+7Rwn3VZ3+Fkh6v1wV9YD0QtBN7PnY4wX8CqN+RHu3yb68R47TV2Dcj4NbjBPRn5erAvcySTOel++PwiOWsTm1mRIFNvtPY8xUoyK9n8j3cVlPD8IIv1d5QfaBt2V53maj8Pey0a/fNrlfVnT3/axE0ceWcIt+eD9hPWtyn5RuDH9e0vBnDVphkWO6XWlX9HlHH/8ePGBBYaIezHTdImm5oDuPsRaD9nuUS020f4fML46/l2W9XmvQl8co/XFjnhunfI0rgpJj2HUyzkdkOub+zI2+L2hhuE8dhpRfVsaN74wrXL71tmWy/DdDH1BkPJEHQd9vhnLh+ynlF0a96DxDkcS9RvbNG5UbJZ3U6eNfZd8XbamZ3Hqb3aPspDxaZJ9HvkDv/2EcHClvyzKch2qXadZUiT5oci4RffdVmbcSVS+HQvXyqhKmHQ9JnNtlvdwu57zbTWP3Rvq+oNPPGt96gMqgsGOA8yPCs0b4fyhpKf7do8RFHR+ijnXfEqMNBbelGn4mKYf4RpgGPx/h1+c73afHSzOl8ZzJXaKE3T0m9+XGnGGhutLhJ0048Uadpsl3nnz/QeL8wfStP8CfnuYfKETgeuU4v0Dm+zD1ci7HYHg83ivDxQwhYCcVndZF8ognlQwjb+k058fKtk6U72SZbjL0aPQvkv5FcnymSX+a9OfKeOfJt12+HfK9TL7L5LtKlrWKhWn1KraawlZLnBr5jRr4KpdviwHbQm5863lyyTCXxHdJfAyrle86idMoecAmCX+/hL9f0jU/1Ih4b5Tve6iv4FuvqwEZZwBqSbxXybfAHYC2KJB1ju6lMt6Q7KNI255VwuXHcY7vS4CWIN6lEv9Tsq6uJ8ynKO3rySXCp+U3pll4PE7LesXwrzGd3gv+WefTLzfmBNFvNabz7OYwMa8KHv8VRczv4e88IL8TY3LjaLiM6fPpZfL9rIz7rBKOi3Tsfhn+miLef1M0+dZ5GWuEX9QVzoFcvp+SeUX3C4ZbjAer4X4I8MRcLvyCVj0E3w/LFlg7Im+6rIH194Rsh6dkmZ6C2iLaKf2vMkHHUQbBtE6xNyn2G/L7Yf/rTMgjxSr6MI23Zdr/lW9VtmmsLMcyZZlSIut/o+S/3dLvlvOsx5h3RZnalBIa0xdI+HZF5HenTHOcaj3s1mUdpCv4Pmy8L6f6OqyUQX6vEXywostBot6uA2qk0xbsAx81/Ncoh+X8Hwm7mvrBR8F1jczPNPSwe2W5j8j0jwAM079RxvQpuqxxv3yL+etmGe822X/vUiz00+nEXco9SpifFvIuuvcZfKOF0tDd95jc4fnUYvAJwm1XxdwaK+fYIvleJ98b5ft+mdb9xHdayX2MFali9hM475f5O0hY+rx+jyy/2R1n8t9D5VIov8mz4LP/kHeJn4WDUhfOuuHvvUx0TXfreCKP90oeQ+RPY2EeQx9jYf/rTOdBkJMS8Z+T8QUfKvBxnvobcPGaxH9FEb5IN7btvbJN7jXxJE/J9n5KsUTIsE+BTCbegk7iW+e/npbpPGvqH88Cn4ZhL8r+hTTGypiJW7VQHzb7dRqk8zsot8cws7wu0o+dA3tZsUbAHpgVr1B9QNavDrtX0WX/AvleKt/3SLnkHphDRP/Q3XqbhP0W+Z2wP7ymIHjp1+R3XlNeo/g6xyDkndeoLv9mki3/Bi10UtarKnmJeNVNaWVJ/3mqmMeWSBlLX2Oyq4JfwrdePrsq6LVdxZ55j5JiuPGpQ/W3cGkSR8BEG+jY4s8sDwo+WYw98c1i9Q3Kh6BuYX5Ox0Vea1z2mUzwfU66G4En2MR0PqJevkW9N9IIclEbNsrRpPMxfpAAdB5Cl1U/Iv+wfq6XdVsixwnG8SpeSdMtkkYrkge/XfLaog++qigs3G5CPihQ9dlYn88i1wxfNuZ8Ie+dNOZ5kSauhoTX5cQ4Q/hxyTfvUHYoOr+LdC1yvfBSIX8xNos3CPPIx+Ev3A9PMD1NvY8JmVvylbLvJEqa9JRc+ykAz6aHL0GNE5o1JjYuPiExyZackrooLT0jMys7J/fUQ/edeuh++L/41EPfO2+JPe+RLz3y5UdufOSmR25+ZOaRWx756iNff+Rbj3z7kbsfuf6R6UeOPHLDI5955LOPfO6Rzz/yhUe+eOqhexynHvrOqYfuPPXQd089dC/D2lfsDLIANYBZ0BhUkRLDgHiC/KLEs4R4R6DPGzgYGFjvYMnxjkH/2IE2//h4YHQIAPEIGB8NhtbHi0ByO4YmBgYo6sHA6FhwGDGVBKYkMiWJqUnxzJoU3+OI28U2JdXVNzQ2bd6y1b3N421uaW27oL2js2v7jgu7fVBQKB4UEnJ8f8HSwqLiZSWly8tWOMsrKquqV65aveb8tevWn3roDr1AR6lAi5lyHlOWMCiVaocC5THFwVSHg8U65D/h+gC6/I78eVOucdVu2Lhp/vz17Nz1vt6FWmoxts6xh977R97v393XH9izd19w/4GBwaHhkYtGx8YnDh4KTR6++AMf/L8PwTdiHUUr+z8APyhqCbM4SipDLMFR0jUU7BvuD0D1L3aUBELjgaH+QL9jD7SOo66jwe12DEJoKeOOMgc8VuDDibVVCb8q8KxHyAYHS3VsDgQHgv7hupGRiqryqvKVgLCLaQ7/UL+DxTh2T44HxkpZkqPfP+53jAb2QptjPfcH9+wJjJazFEdwzLE7uHdvYNQxvs8PYXaEDA2PO/yOvn3+UX8fdCjH7gnwDzmaGtymcPKLoDAqfHNQFEx1fJAp+QymE5hJYpaODx8IDNUypZCphVWstLDjUHC8b1+zf6Swb3iwcO/w8N6BQOHhUHBob2G9fxQrZ/PwKHRbdv5CqP7D44G+wv4A4o8WNsp3p3/3QIBtWygi1ocYFLNi99cHxzvGRwP+wTb/6BiAmwHI6s8yrcCQSKs5OBQc9A806V5MY8M5ptExObh7eKBjn38ksDU4NM6aFoo/PBToL2yAeFXVa3eMBsfn5qFhH5ZnnDW8t2S8fojLNi+UyEj/nlVV559Vva4+i3T0+mgYHhyBPgY9mFUsFO0i6j3G5+k7C9adjDBP220XlLIjeDjAYgq313m7mjpYWqF/DAqBmRlrDI5hf+tnxYWjawsH/IO7+/2FlZ4L9zasPX91R/dqd/vExOa1+w9XBhvr2wYuGovAW1UXHBge37N9zeq9fdVtjQcunNh8oOp87+jewAUReB7/6pHBFn/rRFfH5vbB1WOVHS19e/evGWnb0hyB17K5tX/PRcELdhzw7+nYt6qz3juwr6F97bZg09oIvM6xwMT2NYd39O3dWj3mDx3oq7pgYNv2+rqqxqYIvAu3rq0L7Qn5godb27YdaNi3dmDrSl/njkN7nZHpdTsvGh0OHBhu6993aPcFe8YHtm/rPejuPLim80AEXl/V6vquvR37BwJddaGB6i19Bxv2DK883314/FAEXr9vjbuzMzDQ1RjaXrn7gonKqqa6ytUj5/v73BF4ew5VB7as7Gta03ZwTUvXtou8Ow6tObh/7cTknlUReMHGVWvXrOoaGd1bX9npCbXv3gHe1XvGQ8HIcgxuvWjM07nFs+bggb2jnWP7Dg22H/aFRkLd3ZHfnbiwv9MztK17Yl3DunV7Rw7WrxmfGF83tGVfILK8h4acAy3dm1dtblk1sX93d31f2+7goeqBiUPd3QykOUtRJUwNNpgf1utzX9GQ9MuJA/yxRav6S4qq+0uZWtQFv+3w2wFx+4tAHoTwtCIk4uNjtUX9guKDgynFTFnG1GWlTClhaglMJiWl25mlpLKqlFlLVlZVrqR3dWW1fIPfUrJyXTU9VzJbycb1NSU971u/a3lp6cb1LAb87/tAfCmLK9noyt+5s7SmDJJ1A7Yb0uUl7h7w+sDhw0/11EOiPW43fbIHwuDZ42NrSnr8zsN1Tl+lc91O566yneWlF1etWPNBCd11cfWKD5as39kPwNUfLN1YUvGBnRs/UAhFKGW+0nJHAwy3IAxKx9hIoC+4ZxJGr0OMU6SQnZMjgfK2xs1ANHrrujpbe3F+gomwYnhUYiEGYpY3bK1rr2vobGrv7WjqLGcqZFMt9TFlOePLN9QwCzxKmYZPt3htF68eZqWXj7xQUiu9ephSxpQVTIWZOn4FzYl7YYpkiSsc+NlDw6P9Yw4Wt8Ix6vWPjcPkmLbCMUbkXUzMY0BcHMxmAIVfcbJsZ2FhS2BsvHDP3sD4nuBAoME/MLDb33fAFDIyERli10MG+4cPDQ0M+/vrRg7UDfW7h8bGAYctMsJhwu+HgTg6wDINWHAMsBtlRJZrwCHu6HjH5Nh4YLDBPxgY9TMF6q3cwSzl/pEDLL58YN/a8r6+8j7oeRVMqWSJlY6R4YHJoeHBoH+AWSrLK4F5gR+vhIelEp9aJb3iKvV/LL4y7FYrq1hOmCUrTopbsX6ps7ywoqxoee37WHo4yFm4vqK8DJk15gxD52feHIVFy8uA31vPys4G3VnuwI+yynNARs5wORShmilVTK2C0lThuxp+wKJVrYbfGvidzxQAVUNwNQRXVzNevXI1PFZV4qMKHwhbtRIeqxG2GmGrybsKH6uZAumthCAY0cwCD/Gsomc1PVfScxU9V9NzDT3Pp+daeq6DBKoxanWleFbRs5qeK+m5ip6r6bmGnufTcy0910EuzodE1mFW1lXhAyOvo0TXVVfRU0BWYiCmuW4lBa6kwJUUuJICV+EDigbvVdhlVkF24FGND0BYVYWwKoRVIayKYIgMFQuPNfiAzKyqRrxqxMOqXYVfXlWNeNWIV4141VCIVSux0PCsomc1PVfScxU9V9NzDT0F/lp6rsNnFcWtorhVFLeK4lZR3CqKW0VxqyhuFcWtorjVFLea4lZT3GqKW01xqykuZFOBuoAnRD+/EjMJz2p6rqTnKnqupucaegrMtfRch0/MJDwpbjW5q4Wb0sGKOV8khj3v/Cp6VOGjGh8YjPV7Ptbv+ZjF87GLKvCBtZShtZShtZShtZShtZShtZShtZShtZShtZShtZShtZQheFLcKopbRZhVhFlFmNWEWY3pUO9eS717LfXutVWUThWlU0XpYAdW1jFtHRERvu78tfhAAPyrFK8qpqxnKtDh1PUVy2GOq9i0q6x0E7x3wZy2fj1TatiSGteGTSDl9b7///KR8sQj5Sn4wPKS0o0Xf3AZ02oOBv0gzrgYd7niWayrbwDYxvENzOoSbwUCNzAVJhOOc4mFphILzST4hAkE5xECAY4VnxAk3j0IdZciCk6g9KIIMJ8iCk2rMfiWwT4I5hs2xDNlI1M2MaWOqXXrmaWusXE9S4Bne1NHR31rq4dl1jVu6+ro7G1v3dHb0tVcjxOgx93GeF1jO+K3Q7XUNbH0Ojc0B1AOyUSX7/cf9EtodWWocS50XXVU6MpIaCZBQ5WhqmjYoWgpw8TVOr4vMFrnHhPQFIT2z0n1UCC4d994RHy1zgsF83oBwett3dHU2NtU19LbdGFnU0uHu7WlgyXrcG9Ty5bOrR0sRwd0tbt7kUfo6G2r6wQ2oQUqx9u6hWl13ratdSyWXvVNnZiEcPV2dLa7W7awRAJA3Ta1uxvYIrNPpDgL1llX722CRkJYb8dW9+ZOllTn7Wjtdbdsb2rvbGpkaXVeTL2uvbO3qaVRJqLWNbO4uua2pvaOupZGZquDIl1YVQ0YDa3Awqt17fDrgPziagJLpZeUaPRqRJDAr+uE6oCchyFNLLeuowOy2Iue3pXr4LNNDZ7eRvcWdyeLl2FbOqowHXJT1nu3uTvwY1Bj7g6PSAorRa3rhGJ3QtX3RlRPLFZuS2MTZrgLqhiYNnD5wOUDKqHV+TqbGqA68NULuazrhdEe4a2GXIe9ayJ8a3Wft64bqgnqmHxtwPk1s7y63WPjuGTRONww3DzcHhibGBgXkqmon/N0hKbQiB9XZ2Z1ZBna3tHRHvAbcHtdf/9oYGysfnj4QF3X3FQLTOHzfzmMQ/B+gROZQmCM1njGgaMdcwwEhvaO7xuTyzoso24guHdoMDA0LhcERdTFs8Gbg0NGzlPrhibr3BGFtNXh6gquBgh/NvkbA/AYHx41ZyqFQswVISBiCUFAlHpmqa9eDVxPPRCZ+jq2qL6unXpXs7uld2uTe8vWTpamw5BAdbV4Wlp3tDBbPQ5EQGpubeyCwQIRO5ogJXPntUXAmuBTjXXdTMPneng1VXi7WEJ90xZ3y/rtDXXtjSxRepq2N7V0Mgf5epvrGtpbe6UI0dDa0tne6u2t97Y2eFh+FIzWNvx2nbd3s7vJ2yjT7xXpq/XQ7eu3Ml4P489a726pa8f8uDtb2llsvduHSOsh1Otm8fSF3g63r4klh93wrQ4PSzEB2oA2wbiub4WEWhu7sRrR2w2l7e7EuPCEbDe3gWiDlZI7C4AV2ATDobNhKztv/jAYRyKp1vZGmCCa69o9LIkAHU1bmqG6Otj6en+/aX0wOAT/QQ5x7AFRC359gX4SfBxjgXFH3Xq5pnnQPzARqD2nuPXvIW7DrLiF0ePOwlqEWIHRUUhwYLjPT8tNVQgbmhjcDdGG94TTGKPv9gf3Bscdw0MDkw5aQgKhtJzFYZRxWodcFLGeKQaDDmumJT853emwwLgfpUIBTZbQ9uFDcqBKwHbMrwCl1fvHAtD5Iwi8pT64dzVbXB8c8o+CODnqGJwYG3fsDjiGhoecuA9QDoNGD9STRv9kfXB80D8iQBkC1LEvuGe8E5dwBTgJcOpGR/2Tetalt34iOBCmHwCNLKDuN5M7xOoYnoC2E/588I8JCbh/OCDWmgMXTfgHHH3+EX9fcHySZdcHD/f5R/vn0s5F9dBoBxzuRsf48LBjwD+6NwAfQFibP6jTbumfTVnzkOAO+kfnJczF9cPj+6C5gYLiiuCYUaN7RwP+cX0FvRKG7PDEEHaD+uGQXouTF0z4+0f9Q+NmIplcPzke0QWUBsYbgLFOhkdEY6YBoBdIHDAMHcBrCB7AhkATDYw3/E0sBd00J1dL7HQTJJxGAkK7WgRNUBuApDQAe9NQBxxRI/IQDZgj8XCzpAYY/EARLuhqbe9qhsCtkDFjJUWf7TsAz7y8wmLoU+BwCpZqx1Y3EJm69qZemPwl7wWsGcI2Y5zGJixCI2QD0IH8tLEME/dh+o4KeVIbvPBrgV8rfAiqAiYLqD9IoKp6rU7f2CIE7AB6Buxu0w5Bam0GTPBgsTTxQCxKB5ke6QBZNYEc9Kgze+rNngZoAXxvbmnorTK5q03ulSzRcK+CtMy+eqg49EmWs0NGE0yhQBRsYF2Erz7C18DipK+1TSaww93YuZVpUBfNdczS0NrejjFACmjDVqN2be2Cua67F4k8VivWYHuvd3NvB9ReE9YPRO9s9/ZCjeCrvkM6Gr3S4dUdzbqjzXDoyF06pKsDkwPOBT7VBbAduNaJXa8bfj6W0+AHhqbfPzp3jKY0wAgLk9qAg+XNhhCXZ1qDK5qNQMxhcx2w6xea0PJno8Ec3wuT/EIoF7RTw5tQ5uSmq63BWWdC2AYIy2C+As7L4deX+/xAOof2BpAzQxoyjtu1ffuA9oHg4xgEZs+/N1DuaMSVQmM5EYVXSIuoo/jUescyVipBYmUP4uNmnTFxmTYBx4Ae6NNYR2AceoGo4Bh9myizYV+g78DYxGBTqC8wgtOgpLDAD/phCjLTMR1mZvcWyV2k2XjhnSU55yBs5TozmgTNwVq3cg7WupVmrKQGWTuSvIZ3jARgScPw0DhUMjDKwzSvjPjHxmA6FwUFWjY8Ogq8Le1VjYluh3mWQOiN/sEA7nFmNQCBHxfknxoAqgg4j1XM2jBShet04l0l39XyvQZ6/ciqleez8obR4REHpgrNPmCa5/YAI3EoCK0GvMkgNDq1WDnLbpiAPAzRZATTSsc4zDZywmhkixrXFhZ2TA5BXxkP9jUMQJFYJvXxMBUWjDMQZtn3QTbDxZEIb1WEtyoytCoitCoyblVk3KrIuLg2k2AacyzN5DEIdIYZSOx0L1ZYqhncsbWurYnFAahJUHDh7HQ3g/zYCCw3zHtZjU2b67q8KGdGivbpRoBZJszVocTeEgtsCK2L9DAUGpvace5jKQZMx7IbkPb2VqQH7e1NgqH2gmjhhZqQ4Vu6UCwwsiGaRNLmhMamjoZ2N4kTUD/uzZsxnHj+BpCJN29mi6MAjVxpQiy30gvmdDFPilkNUsMMtQJ1bwRhytta1wgUvtEDPy/jjUC31UaQJxpRDmcxjZ00i7DYxq52wVSojT4mSA/tLIX7KtEooCp7kFoUE8a4ZLmILZ4YM/ZpgjA4BvyTMHISJd4wHjpg55l9FMk/NKkfTWEFc0JHgQ8MjMFQNHCy5+DoIQ4jJJwloM0klhIVZTbEIF5QUif0G0RRwOIR5iXpGloS3M3+MYmeIbzIvJnJ0nlhsNjAdw/tGa5atWpOJDPhShNyt7GJJcT16BvnciKUgZhfAcmSEPweChoG1ZOJ97dMDAZGg316YQWwdfd+IEMClhgh/UuMCDm/iGC46xYcAnkpCHPYwAjMNSJlIULBxARZ2eOHSFtGg/0d/sGRAT3NDBnQNuDvo+lOCgZiTQFybP5Y7ixow/DAxKAsU/GsMJCO3MByg7w2PGrGS9JXK4yqmLt4Ud2oc/Q4R+7WZRRB3kUvx3lYdiySTKDv6HHkVGP45SplQmPwYBAm5d2TIBCsRA9F9g/sHYZ23zfo2OMPDkBHhiEzGuif6AuYNss2OkbxXBYQtab1LKWprqUqYuITEHP3SQZIxERLADOGHQDN0E57oG9PjAZGW0f3dkyMjAyPyjqw4spo1Uqm4XstfLiBpTY1yCE/GByjamC8qaGexcIDB80Yet2sCDdZif/QpaHdgfFDgQAIQrRAJXXkrkE0yYkg9YAZTnQg4nwce0aHBx2V5eVrq6rOX7dO8EuH/GMOZoF4JWwRPKU8BMyKbFqAuVGAl10LvDBMUOoyy6AJAO7V5Y949EgBKQ3dW5pamtrrgEXtam9r7QCpCYFdHSSDbHa3gAySDMS/obVp82Y35ABXPnhT42bID5BjmLYiVqAiYNh4+NsCVdpc5/ZCDeNrPWQb371yUR5D2zq7IWf46q1H8p0p3I1NnUS3ewEPJowOaBCCb27rrW4E6am9rhu+qYOEP1n43S2dEpAiAK1QFAlZJCDtTXW4tjML1kETpDmpjk4dKVaUCybNWGPyS8AFaX2FPN3kgbS2AypUYAzMv153x1aogAu66rwd8LH2uo4u+JY+VwJSCk2ecyGm6RSqJfoEqwJfkwjTJ/AGUvIy+6ojfCsjfMCvNXU1OD3t9O4FIZLe29rEG+AWXB2Eiodnb2drJ/SUjq567EnWpgvb1gEXlA5vyjDmC/qSaMEsY49BCmXGJkJT/94AdL3+IA7ECAl/SdMgUAS5uDtX8IkIjrJmTMHzLVzkUegCC8Y5TYMj45O6qCGO9w0MDB8K9ENmh+ZOTRsFsN+I0QeMtT84NEYT7iDO4kQSSFJZYWDp83QJNEPE6ob0EXsekiWuaKJFuD7BfiPxHMDDrvOQmbX5bGVTeNUOl+UCe0cDgdn8SlgYGh0eHgcpiCI1GB8R386ZBaVjtnrQ2Djw5sCENA/3TwwESMYYxS9CP5FbBeG1JocBGgXsvvG5DTsbY27rpegYxhKgspmpm9ezGCQ3rbiIIxy42AK8HXCLfDM8tM34D/xucLrhH0sGmoaj3lhgyIwEGHJC9ix4B4xdGPQ40sIhuAxh8tVH+BoifI0RvqYI32aWsdnd3tE5Z3UnS4A7t7Y3NYnADsH2Wzd7t5QMlUIpvW58eJkFHpvpCfRgM4wzGN5VLA2fvSIVIO9uIiPpBOxoamhFaqVDNUE54ja3Akfdi0twNumktRScO4S/BUgp1CO5kQ7VAXXD8hCgAyhcexPLAR+ILECGN7fKxaxeb2urp6sNsmQKIvHognYWC0BJ+je3drXLiiDJR0gvUKZ2+AHt3GxwDVLoL4CMGSeAWZJ0twD7dzDAUjYHAwP9EeujYssnYlsoOwJm3hPKjAhBxlLya2Ipe9bKQKaAzuE/AXsCRmiASEyflMCZsoWpW+pZzJb6qrWVK0Fk3lJfjccnbOJtzNlJ0i8JL99SD6LLliZwNLWyZHj0duEakySw2pbNeMJa3bIVEJo7wQEVB30pfksH9ASqe2bZ0oGLl1s6WdyWTneL6FPZWwJDgVH/ANSiO3Krz0Yhwb4tm2UVGv424NgkrYqAGcsL+/wHA44x/2DAYYSDiA9NwvIloBnGehD4Y32R38TDpW8JDM8lFwidSyKWbBkY3u0f2BocGx/eO+ofnLWunzKHEVegT21dz7StdS0+N0vYKrgBMbrkVpy6FSp6K4ylra0oX29tB+zOzjYHOLvY0q203U6k91Cwf3yfQZb940Cn/eCuYhlbAYdIZwS1T986uRvyMyuPCgxlPM2gutczq7u+GddJVHcDABswpAEGubsB8qq6QdB3Q4bcQObcSN+AsFnoIARHGqeJQxEWt+7B7Te3eCPQi2heDPEKtw9SQIcXw72E7ZWxvIgEqF7EiqGXW2B5Cer1kcdHHh8lgtn0ikiIhR7CRfpELxHkJWSM3tzWBhloYRlIES8EriiSY0gPg1vbDGiSuwXoFrIjnXWdTSwOvaL1EtzAdzTi1jz08SzpaW1sjGRfUk0BO8DRARI/gICaNcDIcrdeAFmCgePugAx21GPm4Dm3MxJ4bm+Md3e0OteuXb3OWQX5MdyVZk9EyEqzZ5XZs9rsWWNKudrkXmlyrzK5V5vc5rjnm9xrTe51UJEdrejE5XvDWWlym+ErTe5VJvdqk3tNOMnqsHNl2Lkq7FwddpqinR92rg0719E3emVesY563SCprFm1hiW6Ozq6muTpHmhDoJnuzs3MBg8zeUG/WUJUqRv7cLSluQcGAntxw01fDAFxNMUA6hQ8SYcM0kK8zeyFCGt1f5jlCszm6MKHY42FIrwSo8ek9QRHkdhmpQWkMcgjynyskF6OsX3DEwP9YsVd8qBiP3bMUUntiVjEdKe7IdujQJoO4vIF5QQ+VUDQIfiWhOyZO8FmuOVaB0rDjjFcgxrqowQFGC9eOUbEHMkyo0HXY+3ocFE7ubqfztVWBICO7p3wi3X98yAsMAocpndiEIgkfMy8PxrrHvMG9uAhYmUbU7cBw7OtFX5tzLKtDcRNxcM0T13LNqCUHqCSni0s1uP2tm7BQy+qBzA9QG9AtFE9O+DnY9ke/9D+oCwbbrrSgvbBwBBTgHB569phrk321hn8mZgjaL+wTr7rWYI4NyBWHFOkp7VXHkoyQeQpDZYUhuDJhfQIL5C5Rtz/SzSgyJCFE5GCtgminycKJ4tnjZjqrYcfzCFe3Cj0wsSBXKKXmGMvMcdx9CJnquE0QIDkhmlGRTbTi3MRTg+amB3ivW79H1QDvoCa44RBTx/ikhOnFS/OC5qX5gKrV5B/8aY44umDici7DeJtQwfMvTiXwLQB05yXEsGPp+MzSj69Ihsia7HiDd+XLvhADLkoG5RJekkwTmpx0uEWXxIIPi+l6cPZyiviehswszSNeSlHsV6vLL3VK5IWEFFVlBQFeN3yTaWSiXlFoFcGoj9WvN06xCcQKavw0uE+kYwI9WF1C7dPfNYHn03Ate5eIRpBsq0NYp3GQsd5OJ3m89KBmgR6yd6b6G13G2QJGqGT2bxdze4WnBoFk55q8nc1eFDmSg6DxG6t6gVOxtsNP8yaDysVcwZObGHIfIoXRkdj7xbTZq/XJJd5gbEaHQ72V/hHRirqgFgeDI5P1rD8SDiwc+ONQf/A8N5CuehVw3LmQ6lhRRFB+hn/Zv8QyOajhe1icb2GLVkIrYblGcFyJqhoGAiO4Lp2oXs8MFjDcudFMBfACBNvkH5xvTR6+uJNB17GzCWMQAhB1qvnBImyE5Xf4+8LFLYONSBBHfACq4wseA2rOps4A8G+A+Eoc0sxK0oNy56D4qZXDVs6J2RksKLN33cAqteo5HAZcQdwt38sUNEwMTo2DEElRhBw+iP7gn1jFeLADl2Qw+UhIYeZE5mFuUAim/24PD5Z2EqCHdS24wyYUT8DdXzQPxY1SCyu1zD73KA2mL3HCzvGJwciKjAyvIaVGSHAnvQf8o9C3dCNlMK6ifHhzcN9E2P6XZgaVjgvsnihtLoQlrHpC6UpnR9rNHAwGDgU/qx9XlS8R2iumFnh5uE3GOgP+iuaQsE9po6VagQPBcYrukaD5gE3DI2DhKAQF1+B2NWwtMgwPBVgrlsANg0dDI4O07HQGphfTCFb6RDB6KwPSGjnvlHgJmd9wDs8PBI5QIax2YB3GdgMfFVjYKxvNDgyjt04ay4KnpYzB+CYrmjqD46LgAwjYGI8OFCBZ97WrDJTNWyCio4JqqitwwN0Z9RokfMWQDOX0By6HdzmAUthCJxLEtLmIs3JGgK3jA5PjEB3mxyeGKe+NWYuGKHtCA71Dx8y96FDgd0Hgkjmhg8EwzQif3a4TqrDuaqcjbIlMKyfamwLjA4Gx2jLqjDaeJExtgHPKVrN1Anz5mCNAQEfHJGrl+b+bSDoQQWzg8IZMaag7Nk4Xe3eLmj0KJVCs0K0gRct3GWaIWT4jsDuhn2Q9wA0KAyBQuynDfuGh8dw3Uu0j+MMccxdJIwB5SWu3SjUeVGQOgLj4yCPjEUpMoSKXjSnSDJE/3h4wBwKgqQzDsN8fHx4KKIRRACOpU6aKEtnB21GMie65azeed4CqFG+gemLfGfOCRr2Yz1o4gr5em8fTIF9FQP71lbsEcuWMDkEh3Rup7CwKSRkM+Nwi5fu1FbW/O9xq95D3Or3EHfle4i7CsfMGeJCuVxnwqleqEbfQ+z39u3q9xR75XuKveo9xV79nmKveU+xz39PsdeeRY+qPgscqP0tZ8IRWxH1o0gCFuqA/28Sqvp/lRAU33kuCeEssTA6TthzMdr2DY8Ph4Wf86KgtBcOBkeIa8+IFlrDaqOAO/r8Q8ACnA0xfS/Rq95b9Or3Fn3le4u+6r1FX40M3pmjVyF7cEY06j/DgxVCMUkFKSapiLg4Qp1jDoa+iYI8WfTQSV3mK5yLMOeML3XS2ViRh9Oi5sM4/hQ1gcgjBERYZqPM2lGsYcvn4syzLBo1vTk4UUpPm2/iw2JlvIYVL4glNeJUnSk1gRcVq2V4nLZDTSUtm4vVNgBM/mh31/Y5xSiai9y+pX4OWk4UNFnEKJUlgkxZihpdsO/RMkBB+rUl0cT2+dDahkmIj1LRpvAwPx8lJ3rtRimICDIVZMVcHFIZVRHlKmPU9jJh6xW4MJaeuyj9V2DJq8sVurIqwT6dHW6UA+o1rPxsY3cKObrkLPGJOs6HKSquQq/Bwrmn5FH6POvoslcsUGmzYiyAK/U4VRi3V3GN7wy4s2+5LVBLehS5p13DVp4Jc/Y2ODb5GXM0O9ICfVmP0hHEHX6Z/ygDbBY23iI4CzyZXs1cvD4SQCtGqR9WzH+hmmSfM0Se79p0DdtwDnGjfXvtOcQ3b3HXsFVnihnlGuJZVNT81wxr2OozRY52NaqGrTtTtPkOF55j1HOs2XkOJUYleLNizn9s7txjR347ClWKjD3r3M3ZxYj8RpTRHRlj9nmKs4wS+RXnmaKc4xfM6GIWP+MIiNo+ZxvrHEsTiR6F6kaidzR3NDd3nGPbQ6TIspx/FjE6W5vxcY5doKO5s+0cc9cZGDjHngkxzjFbuH53jh/panefe4zIbFWfOYZ3dg2fMc72hjnE+Yy9ZnvTwcDQuVKM7e6Wc6wAiHGO7bIjuCd4juMZo0R+JQrLDIDB4aEK/QI/Cavz4+i7dwsi6UJI6bxIs66e1rBl86JG3EKKygQZiLPvHEVl4gzsSNZ//gxEXD1ZqAr1+yhRWdMwTsQllei9WODOd6YzqgymxzGXfv76n3UCM6oMKlF1baiycMi7RhtE0ZGN41cLZWZWpKgCjURtC4ziQTFcdusc9Q+N4UnjhapD1DXuHI0t1HUM6QK69z6JHY3tnI09PDTcR/tA7fpV3rB4Eo2vmhV/xz4QFaNErZg36mgg0D82PDBMTa0fKV6oQaJGwDPK0bm3uZHawd0h3IZYeM4xDREmmhywcMywKB+lV4SVJlfMvox59vi6wB6F9Tbh67LxLBUmURsrSjTjqmnUjhUtQnSlyTD66t5L/GYSh6Mw0GedRFRGbd7YZ11BUsvyPKLxAhGaGupr2JpzjUIXGM+2KDLemYsyZ40iCnE3RTAWKkzK2aJyz1HiRGr8icpxRIkVVisTdXEnSox5bjOfqcqN6LPu+55t8SJvyJ2poeYsyZzlRyJunZ2JAhixIq+GnW1NzF3PObt4s7SRV0WdWc4cT0zCUejvmaPKWfl/+qygN1GWRM4cdQFp8oyRz3Y8hPv02bb+LKX8Z6JWxiIadLBzzNuFVdVGjCgM5aA/RCYkgGcJBRuMu0NRmQEDd95ZLErHmBNpvvkgCu84T9zoPOkgbpxUzNaQFbVBBOpCd6eizvsi2jz40eqL8IVZgIoL2rF2KbKIgmMwyiR+hkgddQ3GTdGovWbh+FHJRUSUMFuK0PAc1HBO8aLcBcTybn/PiYjbsnj60VwPUZiZc0s3KvePViwqGsx6is6IpnOBC6CFtRlFFRfNaOGNwiiDIwpig1hui8KXRUGObtcj6hg+c2w6ixWVyJ4x7hkra4FtUANN1/x0JqyzSUvXD3UmLD2tKIsYhGXSuHEGpAW2InWktQvsuxo4ejpRyIKOE117R9TtdopiXPdaEEX/cBT+ilBMm9qtQ4FGPcUojPBs9K62Bsj1mQpvTjTKtGjg6McL/APYhGeqdvh23Zm+jDh6OvMVR5QBj3/Qx6uNSj/LCKuNCFEmpWgRDPz5OnBkrS6MdRa11HQWtdR0pj4yOjZWMUcdctSZ3kCP0LS0MGoEzY96SsZARbUL85NmxIDsVa06U+1JRLkONB9lRKyA3GeqmKX+dP6BHBHLrC5i/u4fNUo7HhCPwhHMjQElMSLJgkeR/ObGk5wbNG2kKvj/KXpYZ/z/FD2sXP5/i74yHH3juUc3q6v/n74fek+lNynAjyqEnSF6//9e8giV+jWs6dwSiK4+fX42ZZ5kTFrJz7UMc/T80uHQc0ggitrFQnlsIgrjem4JnWtbmvS91bBN/0tUk2KO+VnNBVOQGuSiCvRnji1UzdWwxnOKbFJhUhhWxneutWdK5VzbLopikKinZoS1ugqhGr6BVrXPjLeA0DoLz3zE7szpLsBQSjxjKSBS6fhCWZkVhW7WRGULZuOH1WFHXcqYhY4cHt6+jUoqZuHOv0wehdCeXVyxZBVlj+Osop9Nlc/SXRj1kMHCUYSKw6iy/cIR5+pJPJuv631atIsxCM42Ih11hlAjYhSealbEQN/cddYzd0yIRcsME2O4KxaFoZoXX2yJRRHWjRhz1vYXKr1EFsWfvdUcRXiQEcOL+ybjAFE3LqNHIK7wzNgNhlrks8EOa7aMup8+C1sUeaHaicSc08rzj/nIiNEOVc4/HM4Qt2U4vPs8/8hfOJH//fOdgbHxun7/yPg8M0vEmuACJ9Uj8BaYAYy1tXkWg6MMg1lRTNuZUTpQFGRUm4stdA7Y1eeEvfKcsFedE/bqc8Jec07Y558T9tqo8+c82FHH0mzceefPKMPgrOJGleajxoy+pj0LNZoixqhr9rPizdFFt9CI0SOJqT8K6ZqFJ0aYLAVyTkK5RRROaFbEiE3rKJvD86PLDesz162xWb1QHcn5abY9qKhc9Zki6evwC1GNOZNnlLl5NvKshZ+F+mO0GOG9i7b/Lea8ej4X7rbzpxiV71kwntiYnL9ijelfN3CzEDExkA2bM2eTtGl2nb/vzdl/n59IGfu1QKDEjf4z51jkVmDPP2jm3zCPspG4cByxWb75XKMJBg+1L0hny/A8u99nm05UOX3hyCZz5QsNs/n2zaNweLNiCOKHS8b9/oGDwQMVZHGEaCx2gIFhXOIgMxS4ebIADhDOfcP9eFVsLpIb70bKRPKjhDcHUKccIaBKoCVRUDqATPlxuwS1e8wN7tw3OnyIlDsE9gg9luPDI2YbWUOBvUKLap4X9a5VBIdp6NA6b+vEOPCKYtqrYTYDAZVH1JgioD/Kjb/cCITIxDKMMOJHdXCmAY5ED8M7AqNB/0DwsLjkVWzAu4bGxK5CoJ9aGWrelBWZ1wE/NHQdaabHC64R9zDNCFB2kB8DIchE6x6S68dMuGkm3Prh4YGAH4ApZuDkOKmfCUNwPatDqtQzCm+EyP2BVDNYdIo5IBdLnwNCU97FEdDhIWyPDqNCwnnPmI0n6jHTBG4MjAAbglNCDVtkhg9PEK65pE1DE4NzIa6Iz5i+bi7O5oFhP20BhUFSIWLd6N4JnHkjruvOwaLlRRNKkRnl7BoPVb2QjhlznbqhLUSlRIO6gFRFgc4lJ9FuoW3Aldmzin2GXZQNSLbfY0IoRW9A5jlaOgQj/UNIn81FFmeNa8icb3a0uD31GyJ7hHcY8CMgeP4Y71eHIS3DHRN9+2j5kljhyBZvIdWac+5OmzunvupqbrP2iaEh0ZKL5haA5cyBGdtaEehkCz4SpiuFyoiEDR8SXys1gU1kqXUEaghzbiqCuVa2Dwf7I7M1GtgzAKWqkFcW5CCFStgH0uxeo/fKikRFWVvHx0e62r0NSNflSoMtHNrV7p7l9xqNKP3mmBkRIYY0I8n6EBDdPnEoo8I4nJE/b5gx9S6diwKjAy/79UvUMVwEm4Nkqkk9yXA9yqohVVogpRi6BHLM8EAf8gB6ULYpyNzBjAJSCEl7pg+dZwoTF1HNn8swDRxqNMHdLJoNHjM6KsH0245GOQR0eGBAb4rocBeIC1Hhc+lApI6FDbhgcpYx5UrMBjwNdpZR5qF96882/uwzExtqmOuc4kacH9hQc/bVFLnJDjHd5xxzXoq99b0nJWl2w9mmNK8AtQGFouiJzJ0eNxjs0QLIxrwwb1Od3ZySGz02zSrzhbk3oHqwaGFjs4dOWLqNDnfpJJngjbSDmWqGIBOHCwizQGc/CtJMUZFZahYqb8JAMUaJI1xiAm8ZDaBRJf9QmFqYk9rqH9tHSc0G0nUuM7WhmZqqwBUFevYF2Xx2sc/Ym88ynYUXTjZENqg3OHQg0C+ob8qsnjcX4ooYDKJ3RqGDtK8xi5rMgxxNt8AsCjhPzL6oF/dmDfp54p6ZBtW/l0Rke51FGmdsq83vMQ1aMtqA0vn8VIWksA2GYBAVx0TiCs+GQLGV0bEWYHg24EJa1EhnpIXps/GICs6FumfN5wI6XxcWSkii9agoUc7Ykmbexjvc5x8IRFIzoEmFTUPjqEG3Nho4WmtEb6DkyOhzAK6IxkHA3OLM0vGEknPjuUaaK3XM6hfRU5mlHQo/ff4ZI0XRObR8Fitx1hGj5nv17JTm9MSow8A8yYjExiLbg2adWQBXxBhDQPSGNnfwzuBgwAckyWDlCQpTYSCEYmTfPpwm5wYZ6+npUY0LKM1MbV4PvzoW21zX0N7aW7maJeuuXmEnxghaYwSt0YOKBEBsdPa2kkXTOq+06CqN3jU1scKF0MjYN9ovWTCxzW5vU29LXXPTWaCR0YLShdA6mrY0N7V09pIlbFawMCrarmLFC+GgTVo0ztLcxrIi8Dqb2lFTPKqkTxIBne11kMV2ZiEzgTH47Gxdz6zNde1b3C0I6Gzu2LIe0ckKrjTPkyi9woAstMiFbjI7mKq7ZE7WrGI2APXWNTQ0tUkDDeTfvqV3e127m0y+ZCNEN4fe0etu6a2va6fk4jCkEWJuFdHIHKLEY/EEIdN92KJouDfCbFijW5iUmfWhWVhkaBar6UL4cKN7u7uxC+rRiJKAAbphspywRzSVsGHeuEXitdQLHf1pJo9hY1gAm+ra67uNrLEMAgr7EaaiUbnb6txQslThlEVqR/X+yQRyX9jklQBKur11R0TdYaOIrucgl8mCj2zFcCnV5kZo8qZ6D4y+mOamhrr2RuwDTY1uGAfwbm5t78YAfK9ni5rdjY1etFUcNr9okzDdnwr9zN3c1QxFbRbGCFk6gExWoaVxsUyEGkhoPKO9qaGrnRLobeyGIQY1017XsgWbD0BRmy8HQ6I3TBoGza0b3fKWcHncbUxrhhpthIbElzAApntEx1WbPfDzwlBp7sDaQa0rSKxa4NcKvRF7vTCFLNzCvINwi7SFG6lGh3S3dbU04IAnO29ou8GwQiK7DdYJhkr8rjYoGJRJdEgskt5poAuHgRHmmhIpoBVa29uFpeiEXxf8LoRfN9SzSUuotG2qb49JWz2GXgJp3jW8IyYNKEZeAhTAtc2zjTMa9nzGHMMT42NonzZsXUkYvIFprBzGsowpzERGMdiKZmrSZylu0PMasaMEWYvwCyQL7rTDGIOntAkW7XoYpKWf5pJ2zEyntQTEaYJEMbtmxJdm1xwLqGyQ1t0ibs9J62rzXT6TdoqjXpKRNvHm6JiU9jrnuSkzN5bZRlPuAubiFBgELVXwq4bfSvitgh8MEuzrVfJdvZ4l4JuM6DS4WW5LE4wtafa1rRXNxjbUeb31dQ0eZmtp2uF1twCNIYOpkJibxba4Gzw05aotXvi1MgvZQ4RnZxPT8LmexbW0irQ6AJ+mNyRvLUCThUmq3tbNJjp7XhioG5k0hcbohn0WhSm0PijZkrkwYcGdjACxPAju6O4gMyvEUUgDRoaRlVRAEDYYDVCiWaUvK2qRW4DCMFJwzGwYtdxBnR7Ggb1l2GEYQUZLVcYwc4C042CZEN4fNqA+IpT9Qmds0Y1MjTqgBYNk/4ASEIdWHCwHMWbbzKJUoOnQcDTKxLjkQQEjw2NjQUiCxYePs7GCluEhJ32FUg9nTQguZG8rq0UUC21fjyG1GJsYpIDMOXuXoq/lt0wMCuToxlhXVrMVLYbVL0JEsKkSIq2yQi8Q2GO0p2CkWumAolcxpZXx1sZGeEBfi4OHJPK8tX0Ls8ADOh0861pgOmlnCa3taKlZGPvRWju3AiyntauTDN7NteSbqAeRxbxFus9kGS959qBeMt+NNGlyunUUtTBRozCljW1oK9m4vmRnf1npjtKNurORnJ26d2s4pDns7CjdWLqRqW0wx7XVMd5W18hi0DYWml6OB4duahpCvBjS3kHmmY3unCCYTkk8op7iFWGp5lPr0s5ttMOrESlFtZy7OPoRR2m1/YznHyOyY67znGjn4COyM+uUcURKEcbSJSde1yWpoE0CdDYxNdKP3UgHGVxSB8uQoKYLgcL1Njd11qHBVhYnwVs2Q4M0bu4FNzQeEMC2rczStrUamxKYmDYvlAjoFJokRVvjdUiBDbPai3W7tCAxbevq6CTJRGcmViwQCHkGuonyRZNkmXINbGFPHF16SikQ1uGu1zk2YDDDEGErtYMgnSROVBNX1MGyTBDBQcqAMOpKCdHaIN1GqPH2ps0gJuBcQ8xiTFs7MERQ1Yno6O3obq5v9XZAreCvE6IRT5ZAry4xkIVHZwqFR5jakh5pvautq73JYDLVtm5oJ39/b5/s9L1AI4M0LhdFgMnQILSdYbc5NYqxy9nqEfWOGUUnld7d94GALu0fLmB9e1GEEnhJY+ZTAS2CNVqrYtnzmpXOntectHIBSxBneOTwiXqaUTIic/QQyOoxn0WOAJlHWswF7b1CJpUOKZKiAcB4AokBlwxu8zxMgdKCEQR2uZs6e31I9kleSLmgC/iMRmdbO/AY1OhKO7O2i08mUgfrkL0hvr3pAuBogEuoY7HoxsUA4QImvpkloAvYm5YWmCOy25s6u2gINdZBB5J2WEHCYintmxuqV61a3dvY1S5643mzIbJkXS1k/n2uRm5pY7O9lcW1t4q5CQg1CEXwmaY2yHaE0Tno4ovaOxy76dCnYzA4JmbJFNP1Vdk+c253SvlBv78qvFbwoo3SRHw3XdgGLBHIQmp7F9SA2eLwLD3gUraQnPLEgH/UIdSfrIciztELJrCz5qr9kuMkmlYvEXS+NJET6NeNi4ZFFj8exYrGwKx3LGM1cyKO6RZBgXuoqib2YaVuEHRgeGjvCsfuiXHHXmA82LoFI5+PcdfOEzWwYNQBEJ4c4/v8Q461leYEHP49yHhBDFRjDzMVWRnFq9/Qeob0ZfrMxv/pM6YECsMJ9Bu3OBz+0QB8edgBvWpgALi8kqhYMJsuE0fhJBO8PiK90eFDyBDrYuT4PuCPB0FkBCyroDnYt8L0KD58qBH7yOw12AgkPDbJUudSrhTTMr2kclF0xouQuHbIYFE1crEKzCodMO921LFEsxYWFtPR6AFZHaTxDuArO5qa3Q2tXhjdiwxnbytRqeY6lgas1XY3CifeOhhEYn6zdKDxR7VjC9PEXGSlV51818t3g3w3yjd+jFYatrlBCjGchsnzBLkOQTQsKWJRAj7mhs9ixDJ8OuSeCvHSxjEQB0gD4/ugeUYG/OM4H0E0D8vARZY2nISB7Ig1mua6CyHrzXVo4LOjGQuECytZc1XnSgIxSz2upC4dYh1mcXRVuHLCQnW36yEPs7Te6kkgo7AeKgOJLq5qGbxQskGH5eSfGgYY5rAjbWYnRiy+WDs621s9TRivHXiOLmRD6qAegLBnzwFBrHZ3ZzfLnRuii6dQSV316+GbXfUkbdZ527bWhb1izcnwimWnNN1rZmmSO7q2bAEBAz4BcxkkHAMSSHMdsGFqx3b4dUN9E2fUuqW7F0SRlk43zDLtUDyCGv1D+KSwkj7LrogcDaTZnvpbiklLvJy5cdUFRTIc8GKmsXVcNIFkQif3Gu1ts3h6iVh5EUfDhMiGnRAoRmBwZHwSPhRWvik577C6Lb0/RWrTkgwKDMjO9Yx3NnmZBR7rWbxp1dxCln3T8YnWhEH8hyEju0YyQU18e+4sgHl9QCBTP5MsZhjQxGzkEYuP7XU75AdNzUfQDILSCK025cMEXmkCq51b4SNb25uaJJnIIo9cl0DxQV+SLTAHtHm7OqLgZHZu7Wqub6lze5GFQZZdWLrVOt2d0C+s9AKy19kCVYnLpJ1Yee1dwBYBq98LOcJdDLVzB4vr3NEqcxQPTvEtLIXujviupbMb5JkMfALx3Nxqkjk6IFMGOIKjs4Xhba3ebsgkzuZQq5EarWW3mKW1WlJ/kw41yZHP1lUt2e7OfcbK5fAeMTWZjYVjD0X71usRL2yc3OC/Zi1OUAJjgQFaLXGMUY9lRRh3NLAX112o6+8J4hKpMRcKXW6sshOp8IDOCzqERcDwByTFdvSNDo+M0NLrhrOMMSrPsTt2TzpWrXb0B/aOBgJj/1v8dZXh+PEmwpDeCUgDcsXG4EKVLqZ21cHPw+K6aPQgGUrvahELhUgo5ewJAzKsiUeSgLDaHbkQOo+OneihqyNCF0fXniOp2txl1VSzXpxwfppmZ7DJjKEBoLdOvJooiV5IA8V+uamiiR2BBHrpMqnwCArNu9phzobHeqilSFXpsp5nqUMXUIjmxWhA/6yk/Xw9y5yjBV2vpnacADq3tnYBuQABoxXq3xh7OXro3CC1C6SQrg4naSCFknRUNACT1AW8Du5hbAV5HoN7RTDv6twM3s7Nzqo19U2ADa61kMPOzWshh52be6vWUHCvEdy7Fr4A01mXj5V00YljZHn7gAObGA8Aay82FMTg7JOmqJgjjImDalBuRQSHICJeWB9jeV1DgdCIGI99/rFAuaNtIABvGJDY/vksvmuI1A/WB/eyRWF31xCa3Qj0Q8cJH5kVy7bIQu2DGQgXPc2BSBDE6i8UFJoNkoZad9btBWacKduZJrZ0EumlL6ur2+vh18CStuM2nlxAh8EgvF63pwkJKnSM7Q1eZoUHGkePEW8vy5yjtl52xO2NjY1eSBgkWCkcd7A06eptbCIBGyksS9WBYXqbNVevvRRJt2+GfGzezCzb0ZJ8/PawVXkrub3wYXhhqaALbHfX46MBH9Cp4VFPT+g828l4fMx2aXpeONDO+3byI5bweEVEH6ZBcC/FJpPv9KJwERMtwgNaC0ufpWNfjpxZevTlyNkOiavbt8EPY3sxy/RRskm/nb5gpZcbqpLeUEzpAlic7vJBKbyiODIUDdaTyysSki8fJS48XpG4/i0ZwyszgKX2Yqm9As8rM+EVicfpLq8MxIqkNyWO3yA4dRiv6DDC4d2mOyQm5Ul6JLpecq8ezSvq3qt/z0D0ylyZosAHxNsLvYTeXneDV2IhNEF3eRsbWYrh0YNTZ0Nk1nxUaK/PyITPLTLhE90Kg7DSfOj2UY/x+rB9gXxtx+r0IbpPbzrhQHK1HbAS5XU4uTJvuhzHlB0sZgftwnewBOEQC0wJO7a6O5t6O9pw48qyA5hupuFzPYvDXSmBtDi68nbJmMw21mACz+2uCebpJn2WCTPJEl/I1AsdjF9YVc2Sw4ph5Y4rACL4WPR3tQguV71wPVOABHd3MQUqzQcTtw9Grw/IlMXX1N4KXhj7PhzvKlQkx8q3iJqnmhQvH8HoCY2kYoP4vJgM9mofdXWf162/fAQjHC86BRK2t2xkn2h+CCdUaCfu85UypYepPQ4W01O6wV5ZtUQ6VuuONUtYUY+zvPf/1ldsXLqzZ+euTfmFxctKSpeXraipLapz+vzOw5XOdbvKmLVHvDPpffHaD5Z0CteaD/pwR8XSU7NiF0vsgTgErjr/g/BloGR0jNCKz1KQwHoa4Af10gP5p6OEsfh0l/ZAvyJXD/y5AVPrcbdesAsQt7FFPXPts+dHOT44y7RjQRSU2WYXo+HMtqyYG/Vwo9AYET1M6CQpnjcs0qxf3hkOT7KKKAgLWqOrjhLhTGaJys8YJ9LsyfJo+PNYIimdH3e2IpdV86MuYHehMkqshS0G1J9ljIX0GUWr5jNp1Y9WzQupxz8D/pxb4uvPDj+qSvGqs4trVvC95lyimDR8r4gSb34dvrVnhz2fEt+a/ym61OK7dL7IZjWrRfMhReoW3Tof2jmryiuLktK8Kr82nBl5Yb1dZxM/qi6taD3qDPqinPNHiaaZ6SzQG8yqmRY6dT6HSESr5XkVw5x/ZuToileWnTmiaIdotGAhZSgrzwlfakOJRtfnU4cSrXnPoHJk9blGmZ/OnI2+iQVuGZyFoohodOccNEWk9US5M2zviTjj7u870AmTZaBpQNrySOuZewaeZfXMcxu3oOfMd2BV4K14D7Bi8NiMDze0wvzT7AL2pmqiRTtbOxmuaJHPmgxXRou9oA7F6mgxztA7oXJ8QO4WiLlgEQt6gF0WDPCm8vylhUXFy5aX7XRW1G58X+/7L/7AB/8P+OdsibMrjFvmLN9VBiLFTqbuXAa/jfDbyeJ37izpWVGzc+euUmbdubNnqGUX4zv7y1jazv6LV33QuRFe1foLYgzBb5QpgLSrrpKpu0CU2NVQBY4mcGyuhMcWfLgxDOSNXRfArx8AAQQcZsr7mNLLlPezTe/37+7rD+zZuy+4/8DA4NDwyEWjY+MTBw+FJg+feui+85bYTz30vYtPPXT/B//vQzWu2g0bQWp4X69jRXnF+k35HwD4qYfuOvXQ3eS4/dRD3zn10J2nHjp66qF7mOJn3F9VhY9qfKyERzV6q9Fbjd6V6F2J3pUrWTbQYRgfxAXTkbnWoXqY0AKjTPPjfStm9TcMB/bsYUniHexDdnWMxUiFpuAQZ+CY6gdhzw8im/99LMG/exg69EUT/oEx+M7uMUimr69teIzFwzswNlZYWVlpuKvAnRB2mzwRIdVmz0qzZ5UpsWqTe6XJbcZZbXKvMbnPN7nXmtzrwh/bPODfS6UZh7JB0fr7wdPfXzcwQG8YHsyG77BdZrYo0o+kA1Lr79c3fqEK+/uxc7NY6Rgj1+Yg9Anhoo9mgmsbEKKxvtHgyDiSp9E9QNXoe83BMeRfYLoeY4ngF22yPeiHduvvD7NRwjvaMbGblBxDCdHbCTmZJLccpSwF3HLTfKuImEwQQ2Iao5Rw5Rrt6wb6qRDbg4FDBN9BGpiR5hAcUShb6EB2c4zFSV8gEHaOsVR///6JsXGT4lWWJkA6p9UAQeMsJxIIJH5U8kNsmR6Eu4XjgVlaQ6GCRNWMsVKB6B7qOyNqno46H4LMZCs038HAEOVxDGsMgQYaNmAEwL1nOy4kY2VHwMdYxmxI/SS4We5s8ObR4cH64fF97W6WFS3MO19AOwRAyxzEvRYYsUHovEFaXYL38PDuAEv36+rS6oBXhW+MDw92Q1c2Q1ED0YVQdjOsHRv+QmhIM7BzeKQbqkMHiQkBOoQOaPaPQCXM0s8GGZ8FaQhgn8faGRgw+oMf+M7geDCAg3JgoNE/CSNmYIBIGfSsgQHZW1Po+LPpSBAFDh+iCkg2nJv9fXTCQh6WxnKQw9irwX4vQJL+2SK8Y0A2B0b2+WEw4asNQqigqF5kUmQKsjceHJ+AoZHmH9wd3DsxPDFG6m1E106PBNJEOwZkOgqUDqWkRIYAbvpsCOHlyuWd8iCdyCkX3Hr5dnfTDrZ0VlggBNShvM7rbd3R29zl7XS3eZtYgY40GOgP+vX47ua6LU29DXVteOYAxpTEGQmMDiJJAgy8wNWBl5nwkEivt7VBrPYtmx91Mx7fNxBzoiDKs3F5UYLamxpwsbOuq9Hdysp0BODV8OTSWHlzXQtmuKvF09K6owXPSPR2tHa1w3ehrYeGhyYHsd76oRaC45PQpUZGAtBmyeK9FmS3ejrGniUAddjIQ0K7uAiIEwGACD1Dd5KKEOgSun8M6L9wU5wU4TGWdEyQQN+BRjwipaeL2zQync3eLUM6osc/tD8oEpNf9QQmqZPoGKJ7IqOvY6C8Q/5Fwt9iLkaSgOlDMVZ4O4eh2UZGBpAKoi6yg0P95UYTwEzm3xtwAn+4D7WPZSDiJIptbYEh6PKT7RMDgSq2JCqYJjPwRo9VHR28Mjp4FTUOgIMoCQb6w7IglXRgsh2yPDyoFy1JwOS2MrP4YajCIKYWS6JXgzzTB70Bvd3QFvjuGx7BNh3rCwZFTSf46TxtOyYEnQkmtMHdA4H+zkPDok41P8gL/SzfP+4N+Mfwyk0U1gvpLPTr+VGQ6DLHAghEgZl9AQwgx0DhoPiDI9ixxukkXwB5uolxvIEBMHBsHu6bwP6s3/CA4IOBUWhiGJHC0YKz/O7h0fAHoIy4ZsqU3SxpdyS/uFvnF3fr/OLuLvhth98O+AHvuBtqFvmhsQH/2D6WgU5kUg7UT+BpYxk9DIaSGSOGZRpg4gXa9OPSfDdQ+qTdQmiRHMKiCK+guqkGDOYU4NWA8V00BwSDS8KaGmhdwUhZ3GtjyRHeyqowQC5Gs/jdxroKyw67KRNenCzaIPdzQrpg9ImQxN0m+Ytl7RbWNPXJ0Ci2DQOk+Uuc1fnuvj6o3L4+IewyCzixTfr2EY9m2w18Xn1gDwwXVJAi/I10yBv12wl/WDMtFAv8NOzkIIoTADqCZThpJQZyDH6JB+w/+iDzA4FJkYpwd/TBpwXqdj+qRIGPJpBPyPoQFNwLfPG4SNMKPuxtcbt1S9AIQg4bYtFbjLhE4ekIIFFi6bvDTDiGi5ZPNkEbhnFCNQGoM+lpirNksbuDo+P7+oE68N1Al8EryTu6RJJJuovmX6gR6SXKMIbJCX/HxCDFEmhQGKnPGjq57iQGT/9CegRYv6iYY0B3BMf3gdhlKLqlJFv37IHJj74jiFoMuAah7Qg0NIo90YJXnQh7rK4fr3hhlsdMHQBRx4jyxKOrJRBALHLL9DHVMRTwCBWFDaqGsc7hlmG6QUjFBu8OOiqu7UaaASmESUdC2I2poAfzlkwusWuJNzgx6rCICi9R4THkdjdCL6AVNijQcP8kYMKzFsoFL9GSMbuHhwegMgFRUNp08RYiL+SUvgNpE5QKnCDcgqommjwXRviQdgkf5NlmOEXTQhphgcaye2x3H2Rgou8A1Ru9QUrePbEHwoDWYRjdr0jcjYcU6/r3U/0kkc/UGdC7eWKIpjZ9INoIKkx/ICObQH7ZrUQKeJV0MAhzbRx5W/yDASB/6KRrH7oIIpA7hyXFEF45HEG22T0xMDDWNAmDaHQI0TU8bVUlXtVQKqFxFPJDA01fHAaiGuHHlV3IhzEYySnqLB6dsnMlorsjsHeQphJCEgRQE5cK6XNjdV6oOXR0M6WPqX1V8KuG30r4rWK8bxUI9H2GIWGWBG4a5NUkkceBVzLbMeDEhT6m9bmHYIxb+8TXYvokgtrnYyl9/r59gXBVQ50ICB0+I6oLKAN9IGuMB+obthKhzQ5DZlGdNFOIMcDSw0DT2AhDTZyPKYHwlWSWEwUI8+YO6D8ZRpBo8dY9tHiQa4BRJ+LYvmHoYzjD45BbbIT163H0mQdGbJ/UYgXVBV1q1A8V7B+qD7g7WvGedpX0UonxPG8ceekQFjpFq5Bzy3A90gbI+5BcgmgTvKV7aAyqdmCMkmoPjE+MDuGxPPwgEKkBaF3g7IIwz0JHDLuroelBvoT8kaQ4ia5x1LwFBKLPPzEG8i9MjrHG3MhxalSB6Fn6AsEBSJykTmh8elfpjmqWIBxiwSZJeARh7teR3Lpjm+64UHd0646Q7piEr+6D70HPq4OhgG8xKuIN5xhbhG73kNy2EqdR4wWM7qbHoBt4JQGUrBa55ViidHcE+4GXijMupbAlhpO+g30Qmj083I1gyYaFAWL/GaoSV8SZjV5to8N9clVILpiLLIwJ3LS+iNVzMd41OkiHxYdXlXxXIy6861A8gXqWIyCOgDRsbYZTFCQt0i8GbpIEypN6tgjvGEsVfn0x6UDgEGbXEL0SyS3FIxjU6CPmUyaXQBBgz7BziU8ZjJjIKY0skbOOwMCeNkNahSFFQKkuU+xkGgnHikBwiexIMYPcYoVNekiT15jEx5jJuqtteJTykaQDiDphesPDYwGiSanCbWbnZDB1qCTh1hkxtS8ITTUQwDVMesl+KTxyogEEmEnoBcMrl15to4GDQZCt9WoWiyExfQMTY9huvA86uoVogIbPKvGqhhokORW7SAw6ob/Bx4RjKzGB6NE7NDolOZLfgQaTrnqDPzMgQtbVveIrBr7RiAk6BOf2VJNHDq9EHUQ0N83wmVYl48K35IzPjbmx4ozIY5g6fMoQmjDIJEEtMvvkMOR9wwOINiBOeWMKSWbfGNYitIV4ISHAF7brAFY2kFKrOJyKHw5LQ4nCIylGct/wIHDAAd2wAH6CAHIxdpHuNU08cTrswrATKR45KVeDg37yj9AydF+YRRDA0YBwBIG+xeortDBywQVdS2et4w3/mMCileZ0eVJXH0hGuxLUuAGPsYf2BPuJw40h9+ggZpccyAUbTikqoIqB8VHjdip+Ui4NLNJdJlk4QYchzTM8HpB8YuS1OLZKOtZXVPT1l/f1lQ/sW1u+B6adoH+4fA+UXSpdGK3Qgf6RA+z8s441BrOgcwRv6ZbvH9kr8ivEcXKFxkXGg0O4WugcCZKZXqwpA4bpDAOZEpf/6gX77J/sHDZ0yrPz9EDDQAOEGrJMggzd3NJQhYOHPJ3DTfL+oAFC2jc+TPM5RAmL3DG4zoLLaQnoAC6FhIBE9HQOy3YAHORCqxCHHCRwSGi1Dq02Q1fq0JVm6CodSrdVsYOgh1bsEoVbzkASfwxH0egoxcJFJsJMkh6SVXHuFN7O4REhROjhgf4I9EA/ccPphlfEF13PZkBhnvEPmrDMVCYtrG6jcxi+RwIM5BD4SxhxgpXA11b/0OEgMFjoBrrcFyDZRF96EZU+QVxPknTUiXXQROmlXm74xDSZYvbhjXQjssEzCK9BV/X4QuiKlT796yjMS0eDYA2FB8S8RbqT1mn3BDGStU9MRNa+0QASqTTxro9coJFAY9kgUQeASDwCGSafPOmnJyG9sq8VRwEi11enL7pLGcEm8JoaxKkP/UtuMfAXCV8HMs398usyc8ZlfGi50eERRB0eG5NLwf69qLkDmt+AbR2GkiBtiYDSWoVOng3odry/C5/EggJMXrVHWWZiNHKDLbaPGMw+pFWC1YSuIxxiLBpuHBnSQ+U0gnDzONHkGTOCiHHLNHnMjKTNBMfZx/DLHqkn2RgYwd0X3Rc8GByjCU743USuhRuVWMp5XACIr9E91FP1aLiAkRx2i26aIgE0einvOjrOtylh91adJxMQmgj17IrFoyTdJ25j6V6hfh5IofTCDNUcHBgIjsEEf6gKHyjEHEJBNgS/Sab0M7Uf5Nv+OvjVw6+BWfobRibhiTRkqdBYQ1pxyHSIvOZFV7wuaHfQeMpCpPV0+bli/0hgbw2uGa5ZtYLFYgC1bFy/fk6LxRtOqKGwW4rtBKA2TjacuuyOgAZd9sroN1vQbtBHfBKBDRYpTniJYKFTVixlDPlUloKudrrGJklf5myI/HxSGI6tlRbhlTgZYaBQ5CWu6yyKBBM7lRCGyWzSJVThFEwo5RKZUAkMl0gUDpsoQFiC/7ahC5tclz9xbVHt3820fmpMqzh6A3j0rhN7n5g96Q9vQbGcuTC5bMLSZRCwPhdWVetQPRHcxZiFWS/WlnVoRhi6rrJyfBgdVZUsVYLDCzTQOARqWFWpQ+IlBIuRHHaL+kgTgAjT6lDPAihmFuEB6jAri039wT2Ar0PjJBQmKllZBpchc4Bma/TIYhfa6IJZEjrb/ppep9KcbtvE6AhIM2TYAjqXOOoO0tsA6kMxvIeDs4ouNt50t9zsklXhHht2B/rWrFqjJ0C7ebNqs9kPJFvOJBIS7O8Pl0b4jNLIT+l61/Sc6kJseoR3Vl6JIsrmvmBiGHkO6JjjtNQgvy3nQlnhtExrOKtHIP6YCSCRMwyAfgObFjllS4v1WZkvvB9rWjRMDUP1rMp8SMKZLXxSRjU3noyKK+MwEwsuPgwSRDlGAPr1RKVYKDNG27J6y5htURvocnFQnpDTq1rnF2LJiwMba2uUTiASjnDieRFKSXhb+6nv7vHjAV85A1rFJVdsHnzjsjz2Ct0tl+hj5FVYVikdhjYyP7hEN8DrwpUrHOvgV7UWHsOjjurzKzGLaIAHD3uha5yaGd8NYilKAx8QoiR6GVK0lbwXync31hcuLA/RunOmyeOFJoLydwaApQEkcXyJFoPBM4441Gji8EIMwkaHJzFZPD+ItYFvnV5gCuinno35RE/H8EAQpkOzrxrbOeK8NHbAKAeoMatRwGNYK+IAo54F/QKFnrLuJxI2jms6clFIUK28MBAmi0DfBGnoo2VfUYH2aAgUV4QviRYuhgYGhz8atnRrAtLpMZGT8wwgDPiOybG6iJMFav8emJOwU2mkjQVqHl9V8l0N/RbfxBDEk1MMG94fHMSIg1uhZwQHm0FgHMPxGCDgdoymC9o2wym3UQw/bkXHG74LTe5ukxvnz6C+iR/THxzD5TPoCcGxkQH/JO1gwDfxsBw+afcwVXehLPr/sfYucFJdVb7wOfWufld3Ax1MnDY3d3QeydANEczv85tpGojtBMgEMsLcueNX3V3dXdBdVdSp6ke8+pGkk5AETWNQY8SETF4YMcGEGJKQwHQxM6ioqESJosM4EFBJQhJURnG867/W2ufR3XG++91LU/ustfY+++z3Xnvvtdbmo0PE55R0P4wSP4wMYnmLGJV77B2koZ9Wow5GzHynb38r0ZsXlp/mA4WmTxUNxssdd+t687rHj1jaKZnYGCN3JIcoR3J8wMDQYJ5GslkG6ihg01N3vBGNkK8vMPdQ01tMjyzWIxh6nbBrqHqpZRK0nA+cWftYvCD1RFBZLiuiXCq0fBVFrLAyH6HeUSqb0TY47XCI5+wdI2AMpDGQxuZbNmUsk861zV+eHluckTU740bIkJDlaaPXbiUz6YJcmmeFMj1WPNOjE5kCen6qGFW2gdo8sJ1fk4E50+PjHnzItRk9qKCgcj5PcXZL7OFMD3+5R9oxARQa++6Irue6DFd6L4Jl8VZWpW4MhET19unSLpKBsGY0wxv/NRlhQnSnmTlV+oZOChkROadQAiiLqJgDaEho0cxQOjtIAfHoUJnJKsZEYjLGMPF9uEKwl9ivbI97rP5Opi1JF9cvyZc6Slj3iyiJHM9RssRf+fpWRr2V46oMmxbynSNKhGYJ1MEShH7ZvEsC/q5mivH+k9/rjQFIP4kNkiYOTBwwNUA3R5Ji5JxZJ0mPWb9OT288w8r3vVQ65ppGV8eVSk4Ol1LyZKsAWqs1QpJhmYqbMZ7xmxXWTUUuvcx06tU0gVFpzEA1p/Fd1uyp3rp5P0fpvjVyV19HbsykijgWlmYWbFmaxrD6jCpOqiVK6odMuCY/ohIpgsOu8hBYTEVFkn5wzGSAByhiqDXj+pZhD2cJuqpAzb8v22P2/jUhmIJMWa7Oe12xzpB0LIkL3muAosmXnvhodFj4Uz8Q2FEI71cbCNsCNQbhxXsYm1FJFsBjkc86lqvzRK7jKk7HYXSep4h1h5/aSO/KPlmD04iFQ1skxpV2iwHOc1J6ZbsRFHC5oAinmmRIhGkIXMOf5ENjhKUlAhOcDmIXELWzApPEIEfgoGXAe0M5U8ZImnPKxYy7RI5meO8rwQ+UTSwjcvQN8uzqz+UR3MHwUkzjXSodAcxIKhhGqiKnulgUqbQoW+WlT4qSlKm5+kxQaYpaSZAgA2/LFGqne9oyNbxpm6AuhZFKMYvNuNmOQedzcfJt9GNLhOWVhC1P9+dYYhYDIgiy5o5ldIM1oxuluiNKxeL0pAsE1MJAq5GGWRNE19IH9UDDt2ffnJl6ezKzWlOosrOTKfd8sGCY9EhmGOdqGclshrjmRgN7MvsUEcTDp5zNVWU8mfFawHKUuDiN0YzQ61R4RPeT46DxoSAAmjzA24QgZ5QZzYKf7lc2Nca4Q51ltEBtYLQgp8U1ogQplrKoH6tFkk73SLXZkJb65yyKvZCVQZdHwnpjAbBTzzJqDGG5jLVGYto9zqx1SbzRXe+iZn/YJSgb4SdwjppcAndC6ZvVLK2se+8pRZa42zTWHyhJBzeemANiVeYd3lnP8PK53pCoF3G8dp8V7rtsHpw2OO1WqK+NfngSi9S3gH5XWjFiBHhE6MNUHu2j3krp6+tp68otpYUacWGhPuq1elRDPr5DnahYek/ygxtYFYPCSNThWMezfmjVAHcVSGLAunqtBJ7MDjPEsUQIGrQa4HblPF04fCiXHuTMURAaTqvhdnSJSdlZjJi+0pXTsmxiMg5ssz7hPxBZi9hqZpB5DhSxCOxbjaAuDfb9Jpfm690pEAPqYkh4rvdqaqru6FwFyvJVizE01jCMyQ3n+JwQXRgCXMFmtrJFyRo2HtZnC/JlbOZhGDaRcn65UQW+1eCSA5mVOuFvCEuC0ahPtBpq+wLprwugEizrDKCC8KRBiioeej61/OjoEouY8CcUe+1JgbCdLqDIPbigbJg1C+4eWErJ1yhVts6r+rw1YYph7eG6+cKkZfmyHOEY/QamgqGRFyVh2F+XyLvkyFPTxo1PPFbkc39D0496cD0Y0HEMmEmv15wD5AZbLajKATLC++wM8QJTeTcJuHokz4MhIyoW28crbZEvkZWOrD5q1EOCNQPTVYCROuVYhzNm5UJ1M4qDYH54B8eRvkFqSHV9uPB4db5Lz0GihNM8FunL9bRRpsg1DLAjaMFF47Rm5HcAaIfNU0I6F8yjoIB6MblKE2dUt6obeLE5uIQ64LDc8n3xVEpA7Domi1Orvi941y6Vl0+c14ORqLaphHYqFCYgpZJmQlCH5mJDyjuLc6T4oWduXbzjLiSjwYNjJyp4H8k902oRql4G4FM1Q1rLhu+aQ3BxproN9RVoYC5k4ayDs57KtJiW7cI6A+mmY62Li2R+X5H3EPpozKJckSu6dzUA3XOgKLA18lhLfrT8dttSLTCPoUoA5XpNApIZtL5virCmTevt/nYr0o8GXNvf3T6/rd099uqX/WZzFtmouH+7oVlo7iHnNfl+Yt4bDZUnXuHP6g1taafqr7iEKZxfk/Hw7yIk+12B0loXxAGAFe7P5CkDmfxV1kK47/lvf3v5vMvfd8V//5M/+lMf/J4/v8qP8k0Bf/vn77nijwlE7GbJQNGVkNhSR7dDXHspQ0U1IAS/8mCNRyAm0Y851lxgb6M41sR+3tkIH0hUM1FVspqBTFMDSoDKvAJ/y1WYqBesmO0u88kux7UYhyYYyOJAOjsdaxaAGXQOPLLRJ2jwSLK75KfoGXajj2LUCnw0ozMg0Qfl+ueANJMQPKfbyLXHGDFEzbgiEny2D1nmLSTQaF062nSN4Dp2aRS6MyKII+9gBtHszTY49/2VObPjX23oGFT4bYh41zLgCmvXuahsNDYF8ZU51stioieQnQQu0thcjlMkm/kTnixyvaKuOHJCCQ4nsVOliA0i/Q9FipbARCw4l2S5KxECUVkehVFY3nw+y4+5MpncuoNkVymVEz/1NL1lOm2xbJheNJOPJD2hXrTcMpCMSAbmCDgvhrdv8iG8aYk92EYf0Sx2+C2aPXkJMJuRvANtE/9ZCheFu7isVoyb2BwfIpWmQngNPg+vAxjKiky62D3mRiyj9Cw/dh2213APh2TUJ4ZXH8SlxjtZnk6Cel2ai0EOrmjKZhmmQalnT9KsSlCWvuJKCEj2YP3BZSMf4SNwAxXH9IOeUAwXx0xSH/ySSm7UeTDzjrUebjoTf7JWAd2GrTGoHOwr5u5TtBjCtNP8BuPjlnSrUoSnpCGDz0AHM+nhTK+KjWgIPt6v8yHoseZT08/oZ03z4WN6TWzGbYpNSsA5u0tE4S2Z8SzY9eg1eZCGOcvz8E/E9R5ZwlW5BGmYS+REb3m62J/N8YCjGxycU9+RGOd0xmOqi97ORyvKZU5n+zFPiFvSIScmxtB9P7q91naTD1mGQzvewWGiV4+zg7i74S4xdXmZNxMaeyxZpupYQNyjABTaUv9md60hqIUAg0otL52+r1vXb2TIRXSu3uBmmzDGhF5JkWi8aiBsN9Ookx4qcPNfih08TqvZOUsxEtglm+ORgvtifzDdIzgSzfCmFM+7jMfbd4xGE8S3wcXVMMOWFJegt5k0S9EpG0icteBmDtoGBDS9+Qelv0x2FaoVdEf9ZWZvgV8LLHdTTCl62oMlTpTvMJJD6PJC+2GUSFcvY5+rg1xvg0syDGeMKXlOHz1hohigSggxmIdhd+5J3gnHEp/YTpx9iL0H0LVq8QrOVIDZ64JUFLcvfzcXvFBW+13ymn+EEaQEtpnqE1qJTJR0qeRfi4L+SlYpKviUMkMdJe4pAPWknTCIDeN718B8ARJXw4hTEhvHjYqBXzYcUy3TSj0DHndCqPC5SUbGMNgxPWPskgAx8nL8iXyu3/dKPl/AtgKDZublbwevjeEexyIr1H5qGM4Olri26hjzdo/qBcc6o5dPFpJMEHFNF9T9jFkewS+NG2PyKNcBPU3nk2VXlSEOOgYWUS6BJVBckDUGWCtBdf3D8WZzM8QLook3m+N4GwRWc3y8oyEU35eyuTUGWCu5lD0sVWcEAWNVjQKDa6FvkRKMOrvLiKOtyqIckazoRjNXFchqJmgdY1mzIlOixK+nAbI4VnDb84rMiBkyDe7J5wqua7MGxiCC05PnNT7nWiglDTtauj7nGCzbsz7HacNwJecfVBq9KnXatYSL1dzU5/ajuBClCVELExFThSVrfyiYy5uwdtCQLm2NtpqJX8J5o3iy32UZm1xwZZ/Lqjf6icydawaUJtPfh9wZwdCvTfd6H6lyPVy4x7QTgotspofglb29OlY3CzZlqEbDXpmTSWslV5oMZeJR7JdIiv3pHEszozmsLA1kpK2o1tzydC6NsajOI/FI3uDiuHyOZRKZktU1j287vJpRx2EOPM6ILsuvHYCUoG9GD+qQGoK3bMf1YGIYCBWh/Zfjd284E4R3gczCvUZo/GK7CSGYblP6Q8yXvELhiFqv6YFGAUmSqQh3s2YfgXeZmMqlUcz2aEkB6jRC0SlD6coZka45Qsrj6Cag2MYpc9t8ysP8ky+RcuVcTzbtLpKIQkMtzUfvEmQ4K7c2KjtHzdxj+ZDUvypDgzBlILf2OLLrVq0adlel16VHZEaoEoRH3T8CbO7lzJg99RmZltkcVFdLPqMlKT/dW8gRs8lzghQ8YQVIM3ETkDf81no18mmXI5l3PfNTHLUrkc35MjY8YoyMKFG3Q5p9iGdpwU/1rCzUClWYCuGjRJfbb/5JUuAqgVUJ5u788FyANr5q+SrMe8iAiPvr5FbjEpBWDtkzQG2JPyegOYDnRKFNy9grjBRHKFO9CjZ6BLUowAQ+lWhicEMZPE56UJMsLxSH0bIHsSlfzQSxlCPpM9ZkuUh408jbvuGs1inQpbwweziQtWEg28sLl7dTcBQvkzmfJku1wcG+pwziMe1JQ1qjr2KKWopDO/0etLSIke/tUDs2rJz5rhm8pFR6Mr5qXFVmO5IKDw1BQmI2w3q9AptGwSDhMDvn0n1DzhQftru4TPfNuTKYPVjiCbc3Boi6Y+zSNFCtS+Ato2YX9a+JUwEqt8M6lyQRey/m+8coI6xDwwPRKr7JVlsFV5CcGqPAV2cG0ZLjDI5KklcPULnliLvTFKb8NI/jQc1xpQL4G8jA1Sgi9ckfypYG9ZO4y4WL3ygx1XuwbOJVC0G2+WKMSM5ZwdUnH2ZI/mVsiyEqg9fpqlpzWnGSiShNZq+/7hopwutzYr+zo0um5uuLWX0OcmHgjg2+YkNZJvjhEgjkyRsQGZLjUmCZgWzPYMbdRnasd3hUszWQL67S/Xmfp6f9ZDyr2FOW+3M82D9XSIl4Hr7dMyUqpc6jcEefLTjLX01dTf11Ni1j3Ye8tiygNz/WujTOOopElXYZyvXSIIhvEGcFgxW5MoTqqJsWadKMEF3W52va2r3tVUKED4P/Wk4JnziG+vuo6MWKQLS/mOZ6LaZxrRgFLfJKqpjtXZWGVmkRQfLlAlVNOYN9NNntrGXMZY0FdVfB9oAVG9DdjoH0YJ9ZfgJWET+ADi+SB1g9oKMM81u8BEwKZenKJVazgEF+xwRAs6onBiug4hEnAm99pwjwhOR5kEZgk2Qm1BAB63o9YlbM4VmEQy/TU0cOTSl1rl7VJsMUU/CN5ZA28mZ5fB+MPjLuGIExwDhch9BNE+Apg6wE0GEVkbLhQ2/yjAzA5FMCLjMGFw/Q2liFaMemHGo7SPhwZoWf8xhggRFaB7gijlVCYjg2INUTHqBJMTaQ7aWOQ58kGpW0K0lX74Iq6FuPi3X8S9XoAHMeVQOeyl1ygHhO3qWi1DsFqfvIQKlUoIIi96o/+zN6jQBaWPCDCNDW7em5oqf3z6x3TKf9ebpQSFNbeT99h9YCVISwKtjgwTq22FkrlG2jXzv95luR7NWUqVj2muwQjY6RLJbD8ayeWUSzLPkQU0Nl4WyaOlC258ODaeI5sVwI0TydyJodkHC2Fy+znFkv+WUpgnXEEVp/kB2EosCg7zp2iOXxrilfvN6gAbx9pCgrmFlVnp6ZVc+w79SmwUeQAb2aKcoLxBjpogTiCWZpjoE88UPltdnDTBq1BpNI49mciCo0ZnMfLJsjBz4JIm6HVuw8Hoj6etYdt+pcUI0HuLiobrgoVDdSLuadGmc5ZbX86DJy1nFGV/ZRTWEib4AbOGOozvo2nqJAHISluq2Cy4dynOpsqatPzcUkgHH6ZwEiRk+Ou9201CvZ3cNvUgLEO9xQVUpkZUgP1j0BJYgOQJ3Byt1D6DJRvhPLukyuxhKL1f7LWXvz3v10yCKFMkqTjOhiThBtvFWMSM+KMbxGn2vxpCm3hPrCEymOyW12eI1l5zsK61G8UzbmarNyFmKk+7M5w9hmxew3itBs0on2kO5hM5lNYFL+qUZKeXb5wyXYIKKPDevoprFTnKJTcIkCS2ZWjkmqN3W4GIPc+vB0Fw2gE3NEUTod3flhAdjgaI0CvLax5iq2svjeBe9dnddxmncDrRb1W51nP3mLfUwcvBKibwdnnlrCC+uXGFWFi7MOC6FDrJiH88BmftNUXzBTs4iYwVi6mmJdWWT70KvzyIN0zHdkHZyrEV8iNlUXj+HYUOeIZNZMd9QqnU5aHrvcNWLQ3WUC8mWaSVFbrEdHbZINMNTwwxVJJoxv+6wmwBUjRpgN5ewwLBnxV4z+oGyyxrI8fcIjuOtdxQQR52oAbHa7OTglgGZVamPOB2Tqoc/4tLbpha5cp9qiasNeWoDSDkoKFNZ/cwMFSRyqFiRKULFcQKFQ1jzVQvLD/rDZG6asCF9Nz+z6DF/dJntAWQdTHo8mjpjQRPaMMU0U3HKWiaJcrUivwEdWiNjRgnmITZClS7pwqydyKgReL7hhcR0UJWiFSb0kdkW+1NE2iFRRVRvO4mIX1JYaaMoU/0rPaDU1r5W5wbGpDYACYQFNwxTmjtlZR7mtseXULnuw6YO2Sem5FvI5ZRlyKZ8qXpr1HQ1TofMuQ8ZrekTyrcq5wikqXrnT+Isr4+n7PrnL2qzsMXlNblWJZk3pxA2KefVWpxTX/FBWGYCVfSoGRz2Nhl8nSKwG0SSRKpvLn/IkBqebFVgctIupVD/L05CdyqrVK8WsmxGrGHBIKeBr23OUtFIsRnhHd/Xq4VokoHKgVoFhcFUGnIrDnHwk63TniB9x8giQh9qD7G+GuK+XMnKGBS1VPqpPCCmPAKP0G7PsdVZsnTJFzMPE1+m8Elq3zrLXW9XrM5kCujPLH62nxUFivbGdW2cgXpBSqa7P0eine7P2oPXOwfRQd2/6shmVti5r/0/85/8n/gusOVP8RfvrsjYrpR75XCfbjLhs3nTSDKHarUaX9EEa3KnwKdh0WrvV7KMp/03pnYm6YEbqlVaTj3ptkQbu0mXvnYm4cCbiIutil+hZy1JrcJRZ9xVaXMgmPRGbfUS9TZpy8g6lFsQmmYS+FiZxKOst6unA/jEPTeLjRebwppR8Yv6M1AUzUq+0EoPmqI4KuNgP8QIffxcZhDpPNVyV+bWSg+5xXhwgtjkSAHiHs8ZAYtjPYMxlfyjteCra8grvsAsES0v8IRVRsGqBeDYi+WM4peQ3RRp1MK0iu/UC8WggUulMUDtsgGWY5Eh403XQN81wANnhiwJcI4+1EpyXJoNiNZYf1Ph1vZhifDmrZhkxGCbphd4My85UNcOqdkAJ1xPO2KAcfUV4RmmCO01qjolB059xoY1STOZMlCHW06wCZKTZAF+b7uVxIyEILIkwJMUzG/AMG8f86uq86sIKUhAOqB7Y9TlHNn6prpIg6LJtECs8uSAa38GTlcHrBV7mag4khLDyL5EdB+M1FbDRrVPT+O6Kk5pDNpdx9fGowKBJGx1k3ZFaHpZoOSpbcnEehYqDlJZ8DyU934M1hhgwrWJMzyUZxt5tPUPu8bAJJm2Cg4k+7mAepZjvlzqNDrIo68XEC/arjIkz7SSvye8rc2rJmusnTtkLTA66h9mUr/z6DuwRrIb6TFMAFQMNCJ5fnwaRSp3AcoEGZH52TjU/hLCGT6WsjCCXxIbLvJN0b7Wmz7rn5NKXvHKxh6zoEJsCjQ/pwXl8iE/Nr7JqhtLrM0Yk1koyJgbKAfq6PlCe6hsYUu1J3gRpAsVnIYGJYdgdorB8ibdnsys2JIJKEbETPCRiWDT/DflYg9QQ84meFnTbdFK7VTUkZ/tgsaKy7mvhxxJa7y7PX1vMsGy92NMQH6M8za1eAliN7BMM/U6mrcryPaZvG5v4B30u8fkw6xv0rhrSkQby5gzPECg+JMOOAYoGcFB8csIjT13hKqZL3KRgK2m1XDXkGequHlJLzrxxLsgaA6xFfY2ivkY7AndQ0AdHcSDfIE8fT1cHCndQ6ZgIERRjiA+pbERSALxVy6ArsZhglMdgA+GwmWBeyPLnl2SHOAbNLLWcUVrvwc2xlj2t9FzL3vD8IL8PpXWHP+eTYkIaV6SJyRoxn6oHxXfgz2/gyN9cukCoMTc0xOIdmoz4kAp7AJChEUAhrbnSvWSGNHGIyxjXBMiGp8s5Dq7be0MQFEFRrNGPgrKWKWvNjhvBkrAxWcwisrHujE5vzT6k05gwRBd1qcuM6sJlTFz6e9WxHZS0CeXr4+iQRBZTucYeCZNwM1CSoQ8VaQioGcoM5SGcwQNQlDgYTOl6hTklXQAeAxoVkUM/ldBVGls9qvEhDn3OzLZ1BtItsKTiMFfqgspox4bEuE1cnl30BQbU+N8QG8fiVRfGMBqp6IWc9ICpYjrxIZXRSQqA9i002ItgQFq2QtyysznTsqH2NETtLZtb2tlpTAYgKmOTikBZiyKMrxXjGywmgZiNkWYQtT1mc9oeCdD2mM0JdxMZgnwQ3LVMher2B13oL1EYDLnfwVE9h+eSK2BQpyev3RNDZuVOkCMDcN2Q3Ba1VPTgUGiO3n5ZlHNrSjMNdDIXR4aGnKsoviEHU1F4KN9LJGYv4Yr14+ohn7YII0b4mQOJ/FJ0iE9MY0NcSJSKoCxTw5Bq3A4ZTqRGKOZkdsgr3DoPZg7Ihy91Sm1T8HYaxRnH7tNIJpNbdq05SogPyb2YSFyO+zYuIkgM5YczHSNYng853asgsIeLMynzDtqt069q8wmAPAIljIkdSqZAWW5IeoRBvUahxWOu/fUqGOhZnMG2DKWjDDYbc8/oiGrlWTaNxDnXjM//3TrPikrriUCuyqqDK5MkC+1UuThlRySv6nM8jmKYVaE1IbCUdbXAwvfW5bqlTFRirCbX7RcFz/lFyxK5bjcUVWyX2ZaP5zIZvqGmEcD1uSyrtqjuf12ON6mXunr+OZgcggZbs4ECC6RUbpq8GsU/InbpAIgB/1oXFAUQFxXumnGfbbIqwo1mHWCTuuqcXw6OkKt9B4T4nOnuAEVmiSBXaA0hlHeKM0jTAQPowgzwgZICniFiIbhDBqGiNEaAMdedg0Ce+0V3Hx4JEZ3+aoZUpCcpCA6mGVSDRS6oUVW5BIWN4EoO0gu9BrhBkqIynfikDFBM1IMMApnjjAGANR95yt0JAl/nFp1OoDm8kIDLC6wmhlSNwmXWQZRN3VqAvvUq0K6c0rucpartXyXoKlZBBbzCfIA/ZbJDEF8wIyAzeQ0AV4/k+fBXGONcH/qEijCaGSvnijRW56hLfUDO5KizgZumdOXlepJELi/8CxVKvgDBmqbcDOKPNTgKEXXfq1qpvaskpKejGclBDjKac2BaIJqDAXSKEY9eSjI/V+fzy9JF7MlTBD6KFHkkVx6ktVoOswM589htY7ed3fmIbwjXGyboKXd/xHMqdNmggIhy8/anUrpyGLRYJblaSVzf7C8Cza4kJEi6QsQ39BQlB1lXfxgjvFKdUylYGV7A9BXXd2Zg9V8wwwI2+bGunAjLNweJV+Ngv21GajtnL7igNOFUtEGZhVSQyjqtOVfc1Hy5jknBPC3t/JAHK6ua8mDzaqOfpEmeTmun5qcCeVIULIkuZ92EXcPnKhjxCfYtgdlTxhjx1C0Lrx6EN8lmpOyvW2WMfALhIUIJaBdiyB6AI1Q3wTMQ2zkOdEcMeFyFaG2rxoh/z6kleknGrADqxjkjud17WeJEUbHNXNGt5oaI1GADOagLnRNGIi7PNgO0G2A+FzEBLHSWm3bFRbMh6aEdvuBwzTN19UCWtcpcvEjLdzdYlZBZlE+/J2XKgsFJPmTT4c1s9fu0VCUBKZfi2kascUmsx6kYH+UgIpY0tvNWON/bazWSM1UfL5l3RZBr8r29numRqrx3sJLKT5dMzuP2zyF+X22QhPO4uyavp7Z5vqsGhuqtOMG8IZkgQFS6kwaihkZgYHJCcJ6EEFwmnGh+iHgEq4HWPpRtCPLozFabz0HM51q9hDSRz3XKXSBxggZpuGaSWIROwhKVGBesJ1D31GUGiBGhmB6xLs3nrs7kzbaUt/XsrBrIj8jmNOLRjXKr2rfnTVl2N7DhsQL8Acv7xKHyjYtGmmbYzbbqiChyg8tYC70OXj0Z4odUG1PUvXBLTz6HZEAKqZMvZShSmecyiJ+Pu/BqhqaxJcYIXgRb4ZQud5ecQgDO53IqMZYAzlZRq33b5tQU/MLmzQbjnQ9z90BTkCrlmOLd1MX+K7/ieV0KhPNFmkPzrrR6db6IjqlG6QjpV/GnOsB4xdxbZHAWl7XmuKir7ii3WswyHrJ+N0dm0TwfGdXyw9NVDqA0jDBueEBRqqhimnDXNQrria9g2pYBy2qOwdX5NS60lrJdRhhX0iGRd6UZCIK4RI08zT6RYGabWTBdywqyxgBrGWBxh2oFxIJPHhf0DQ7S2sfHXiZALSJwykAqJkrfsQtWiIbceKFtGVs5UGCtFS20IT/8WEthaLQstJsw7SZMu4RplzDzyWu+CTPfhJkvYeYjDJHl6qZQYQEhC0zgBSbwAgm8QAJrw0joJZNXWbWFgOZCuEAjVgSGZxEmy9VKb8uyCMvJIWmetYWAjm2di+pmRQHDH6bCKobGOBTFA+GNen7wOa0qPTLBrJAEyecHM2kaVRnjpDW5oM/Gs7wqB9Ua8RLPKGMtE1x9ylmCGtNHV2oczUGyUlNM5S65hK1bFq13eCRMogE7xlaDekKcQa2nCAXDfVDKQZL1gcyoWmVm1K8fl1BKSTPtnmJLeUmhgDlRkNc6TS7oW8pKLrQD+0vbDPuMuDdryod7O7q0GmSL1tEk+vaj9UWzR2bFGC2i6VDriDCvnii4mi4Fc/2pAm0u1I62E7AtUaO43vjmYvJRRnTgbFaUL0n0rjss+A7ZTGRuq2VsdV5WM4qudSFur2OYzcC51CgsL4cKPfTF3r4FbQunqFokCr0qsBgq0CRS0D2qOmw/UlMytkdrCn4dH8JcBZ+2ANYewOYHMCTQ0wOKFGiQpm5F7igj3Yx0C9LDSI8gvYz0juIxiiu++LGkCCN/MYYd8hpkg1b8kGPHgqtlFC3wGB3jRwflkp+OEhYrYbEhdCqh0xCWKGGJISD5vBcEG38EOmvYRWW4YnYGourKYbEGQkCfySUYlYCUIVyjB4nEIxuSoI0G5aWd0PBhYrXgilgKJ6LUoxkv8+BFj2559Mijl+q7QLmRk5U4PXlPOkLAMKPDvJoFwMrTAHRZnQSsBhAB6rRUEP6Fvm50rOYU3Ouegsv6ZuMR1JEq+PWxag1mcm5Q1LcMUk2GxlJ2Zkr3Ea/J93iB/Jolbsquz8nF6OZ2H/ererVggXW/agsBxa+6QlDri0oBZ3zYxmooQPtrtdj7lf2eguqDGaHy5sJMCmIXzUTVy5sDXhjfG6fLMVgtSgsM12Jx3vUZ5eFxjuLT5LNT6sHDETUyCks5x06FGXLjghJHooCIGBTc7Yy6QlCtDe/7ddoILeVpsYM2NavgKbT57jtsLEzTc6O2SqujguPq+RWcTLk3L3c40ws+TPeJm4X24SITP6yLvqoChLtUYqAAs35yTkb9uIzhAdemDlIe+OkbIssl0Sqid7yRM1QYpd+YZW+wIhuoxq3khuLlek1DbINwH4kNRXMItUHv27t4QzndW8ziAsUiBB//yo9as6b4qoHGWjyIZLhDRdVo8AbW+qvih15WK/AYMdaj8Miao78Ew9yjGdJuzDBr5IBcWpXuy9DoVr9hiuH/2VMIpkknNhjZK7toRYu8mZ3kB4MNxQ9/JHt520dbR9JO6w0Q6UpJvdAs137lfFnd+UlXCqnBJUm9O9ZslwI1zz73IPUil967OHgbMiVHjLfywwGK/dJafnBLwF5OGMu+JDkdQ1JMRbOXCqiTjyxqDCSTs2K6bvBjyrTXEc3PGMUJZ2YHAO+WVinQUR5F+njDFp58EW+ELzVIwOX9HYHYAKCBlMgtrdZAkqAGQX13oFQLRa/I8pB2PzLfjyywZgGZbuE8BfJykRfQ1VkVk+RMh5PiXazCaby+lB6QuF2uqyj2PePydCRbFOP1BaqkTHpwjTzWIgJeCfciV6qcamKpBcUz1Tg7gMJipchcp4pG6HCJsedfraTyIHFTl/gQ12qHyMdjIUBp7BnrgWxFMTMo5xVEIibf4dqAYCiyoiCfHhSDOrAx4M56fkJiu0WeNIeIXq1ve0d8PGFV/jxIxHcVWZHTbOgL5iraIZxwQVUKYDSjRG0wi04CZchoLOqdqt7eBvUhoV1HHYAWKX6vBvWCBLqcoPsoeoZZ51JYX5S6FPe2DJpAIz90ZluV7ed7T5jm02OkBs/DRsZRu1PVRRbD4WtpUHAyA8lzngHaDNBugPkcB7Ys86McB0DZ6BTE2LQsBjnhKsFXsM0FgVeKrpLBpD03FWfQTK4pBtSSBTO3JgvGO4GYhARlg/n1AvOxq5ykFPVAhgqYKNR8Xful5CWNuV4Bd4c8pQSfzG2dkuT8GxXBLaCZH1NF4JqEGpSBa1Ai34zNYmkJpYxSAbs6140MBteI4s3CcgKK/VUBpYTmMDKDWJx81i/8VsUU6UYhGOYuCpeblGfbonmUMgbfN48+wpAIRs0WRMupEyvIkayDzjcjfcGVVMbsg54mgNiAkfhZCafIgnNhnOtQNCOtImQ3RamFwo+oFe6ia4mvOE3v3CX5lM6J5LvPhfJoDh2rip4uemNxesHN8tM8Se2UnyyFiEiNAFLRDQjQXONeNCeBRTWXi2woZ2EgqNmwfylToHYlgOijrCwuzkDaJcIbz5Fioaebag4dWs4GeEOlRhE5LUsWHWPuJ1wsIzfl3NJyz2C2N5POdQz2g/8dGKLiKedW5q7P6pU/NYSy/QEuYZu+5RBDZcUdPR5KOGlV+ibIXFdkIFqOOmlXgL3e4XNecyrLniDgCNiqFlgt1gvCV23EHT0dDjndVszpSWMyiTq8Q8loZo0+1+qTEu34DQDUCuZaCp5yWSfFBVmElJOhPjuAnXc2DQ4ZUxF9kfM3x2cSQD3Yqm69B6/iiBqEwKcUqqvvmNuUHL8dAYNJnlN+TFp2o5+koxfRcOtsYOd3rtCMPF/AL+lkhrJyN239FOlrKi4xWpBwTBU1OFNtF1DaRUU9zEYZyenowblpZz6/PpvBp5XA+UUHGxMvB/nzWQ+dBQwSWmrHHG85DvIjZGyOKy3hqPlQ9sW5Qz+PCWILMOaI2cw6J2hecjbwchY3y/xNHjdy5EpFHPnEmT64HrVmLEVSm4BNSJxgiNa9IzYXO0qoaM/cIiPGiiLy47OW6PisJSYcY6mQP6LqU7UezDwdo3wkgC1KbFfXOWqjMFf6ayzsJVJzt5gjNvc6cnw/BxcGS4cQT7RUr+F4l8N27bzbnbBPiUvPri13D2Z7YP6yxXk7U3dIn09hfZbjGq5b6TsxaAY5P7SKBjcaqM2Hm5gqRzvXZIknwXFGleOzSOd4RuIEMSbfGp3pltZQAcYMmuM3g+b4zKChApZBpkCMNgEzBiK4sPyyJKgRESABJF1sruPZERNpwesyct8R9xNjOQwRe4pByD5uFljFBgJM9vE5v55X0nHtfNULSNXLtmEkap0M5gCkEoOm48ph9CwVWUHJidVCqXe/blDScQ11/ReA0Im8liqpmzV9aDFJhQqLCFdTO8AlFRyXkREDTFXMDYgjEnE1dAq5PwBmRlUuaHGZOJGcdZHDlqFgEIVbwF9nnWx3dhBjPKI2tqIU5qMftIaVeiTotoZGIeJ00KWhcAIGllA7omqE1ui3heT4bBWlXMRNJWLX8zyXRUx5NG3IXJh+C0X4nkg3wgcXIJi+mGScze83MijsuzEPJN5y4YMjdm9qHL9hmlY/1uHMwHjV+kNIQwkalvEIaljGcQ3LoMI4A40KdPId2WlhhkEjJqKDtx3wGf8FBI6x28JZJjC/XqXUEoyPDUphqCIbBk/B5dCKlxr4PC+oaxSQ0a5aMWFlHGN/xPHbH3EC9kccY38E+aBWizNtDH04Jze0gG0PvKEWIBzP6ga+xSMmXvlQprtzoJgfylBb46schQZ/pUQcyMXQSEhT+0xGzWuNj+5JOpxpemD/u44fns5MjeO/aayKMTWgzrCqzjAsG2FNAuf1rhM9fWUi86U6BHhmfy5xBqBS+HYaGe8IeE/RvngneZYHe5lXpmxQklu7y6XWkUxrf750VSuVAvuv1KPJ64uDGJH4Og3yIZaSzzmjcNEL8VB7qkTrH6JVHD9WsqTAbIZXZwd7M++Z90fe7lODR+8QYyFNDi9KdYUqO/ZUBlkarrN9Y1xmGCpZVwD9u9YFMXggIaNu/UTY4EczXE9iyIgRBanSTyGfOtojm58twFb28YKL12GiMkkccevb+dASbeBDsAMQ4xDrURIwPVTrrMs6zOOJGB5Qs2F3MSPloqcl64BxMLtp6vuXlND16Vza55WCl6HLMp3jWp4e/T1xke8McSUdd1SoA8i5EjFoxguZXiMQVq+4a8gr7Aximsc1KFN06uqE6JjxsMbgchGKAznmRnKvv65LL+cSo2kxR2Sbo85QqXAV9Wzo2bAAnoPeHxP7ZfQqP33ipWtmoK2lFDPNY8nqHNEGNoNElKYA6KM6Gyj2Fof3eWfYepolPlP3ieuF3OtKeSSE4MyjGGF5i1xauEQdOTvkh5GaoX7hR5e5V1pWOz6d5GqfIiNVlRye8Eig5yg8wvrOVBKOMdUln8MhPlvHSDnTrlSp90h6txYTujR2mWCE9kH9uNzXzaDZWHTkThYMev7bWRr9mK6eG/w03m6SL8nQWKuwMW8hqJ5nSUBJpnySTbUxJOo6AurRuyBsQEsLT/KxRp9r9VW+JkxAFqSXqHGeKES+NUxSYu4Nk5TIzWGo2ZLUhrH2Xe9MEYWpZcKKvAqqxxwZx+jVDK3ZI9TcC4ggX9CEVgM22Y4D4evOcF+m7JLTnI5YWHykWZTNr8vgOjuXH68T6uq8DKWIkjhTMfyKdjejRbZ3TqVPMcdGBVLu6xPlMwYzuiXulLtV4pkgc9BCILeVpAKdA/RWudtd6ccIgTIk3lbjU4Bgm63Ib/OeX0KB9zOJawgvsjS2YzTtORTfEUXlqBDuj8TqjF4bEsVMCNrpqaJcEUOEnjZ5tHM4Ni7X4HiW5eQ8uAVLkj7ioK+gPJau6IF5visKUCepI58+GijN2bKLs5BbL+JiXEXdoP7vyG3zNY7flFyV4+2/1jkqB6TllHKmGZWrc4IW5aoFVwUqx2dbrskxhuV8+pEpZ5q1ubiQUJdjuV6wSdSwFAoM63bJCpXa6NdOv/lWVAzvROWAKVlyz5oibIInKudVsRJ0rqn3y5NXzsquCUUkMwR2zxpLNHqWMoNX0eti644w4g5r4JqjUXqJsA8PGzRSYtstcK8dLDtt8C+ydRdRmIqgBuFC5r1kRNLrSsE7rhuDOK9BqkFbpW06UhpIUxOnJYlcHASAN4AI8CzvE3JtQMIlSRQzxpdYQFVtShPiXDZPn214M+sElBOaS+5dS57pfusSj4rcTvWuLvkuaKr3IaK3AQIxczSB17jgYi4NFxNpahcXpiBUylLFglunOFymnShsMZAfmH1CpXWU7MHuQZWz8CykErVUnEYNl8D6k6MGuAnSsgrRmNVYClgc4WqLE433wOpKOrbq4F8F3NyVUmK5JEHiJRVSIipv5cjmcMkdJkv5D7i7aBQLLfYlSFNJtQiwFHHX3KW8u19IYDGL8UPadX0QJ6awlMc6ktpj3n+bUgIoFAIBmbOHUl5Ecyg1zPnz9ZLhUn4NnLUg9xPTuzpf7KH5p8S64GHMISlypmrQl1T7g9JaMDacMLsYXfmSa7ZRpxmKEPHG+bGSY0Y9542pM/JnW2v8ENUEF4QqwhiESYWiMu8lT7a8rhRchgi+hAZlvbuBcRGml4sumOC3qs8EgPxtQV25rdmMoo5ML1RNK6HzN0M0eUZKxY7FcBd3sNsJt3MJ3CUdlHdV2YiWitCiaSyp8DiXqcOdIFmClDvOYimNBjS6QSVPAp5fNohqvFmzmAYeMiBrHcVJE8aoIi7zprmYPzP2gXSRze+XWKqgZz1xmyLdMJcoMLrGVqloqvdf+RgujeSpdo1QXmMJksjB4aHW0BwdGkfyf8nuKiovXOQm165FSmwismRu/60p+TXZ7bIVKdOiyQqXyZlT9snx+C9dqC9PEfCpLvvMd6bKObklFNu4jigEGRKNTuVcFmdlUpXVwExjpBfZCkyryHsUaeVaY0i4dBHfVYV53RxrKuemCzhEy2wovZofphcSwit7SskIMSVUtlaoXLBi5YKYnygXesxZRoRgqiu4shajQHw1eKM8+Su4m4lP6oI0PkSY7aNhJWvCzkDn8A1K97gGSk7BtXFQ9vYLGJR7eMNlKKKVi8akYoRAJLXIZg0ayw5mUF83dqiwxDb0/Pf5rqgHsbjKHAua/cyyw/an3VCRMiQN6sqlvnZugVIuwOdPwRf48FrCF3lr5TjQ7vyQZQ9b0eGOxdRPo8PMcFTzQ8VmqoYprxgS2trJw4U7PI/2+Z5H+3zq88PgTiLD1451WmFW6CKn7b38aF/AD1q11fMjXXIH/JQh/JUrpxMVU95JfrSmS61WnMGVfUoTA7bDMgskXEYlZSCfoZBhM4ylhqfZoW0ZfjsjtMZnugXaJhoXsn1jwZ4YH1ZmpFqB1rbL32fVusi8y9vf66HtCy9fMM8Nyj2+fniK3YqqYddWrfuirhjMi5o/QRwml2CAEctLkOXWzjBNA1Qp2fT72WUCrQLJQeuQiTU17BlHVMsA8WGnwB+waWk0kum2YiPiUT8yxextUggwx1k7ElBL0KA+C+JCEMsgI56p3MjIALQ4RjAT6L2EI2qVQOYnF+Om2TjibqZ09JVEmalmxDc/WdERUT8YEQGB+Eh2cHAZdaArRtgM7xVUlt5pXOsf/mHrTPT3vNtaNIUO7REZnmZ4yfOkN2vE07m8rf3KeQGsLYC1B7D3UlkPZak8+GgLLue/aWQGk8FRDKAoGzw8CdEASrOA4j5hqQYmQfRidRGnliV9yZNqio3IgtEetUKj86zw6LwCAW0EtAFoJ6AdwHwC5gObD2wB/a6k33vpt9CKjvICMTYqw2fcmK+IjYqOCz3FatIoH7LHR5WnC43+Hf1oTB3NdqlRydDoOvJXtavwaL5ILzl4KTQ6atljVmiM0jiGNI5RGseQxjFK1RjSOEZpHKPkRcc4OZExNhs7ZoQBxlaKgkpsTFOlMobRMUmV4TQjY9DvD41l6UeJGdPERMc4HeGx8jARy8O8qAmNEfc7Rv+WL4fBVAO9e/W7P/CBoSGHpvcbrAjv1dbDXZnLuBtdTPDrN4VuoC/esM6yP2KFPtJq2f/Dsj9q2R+zttkf+9iSRR+5FIcvxJ9cetWl1Osv/dNLafovYB+NOvLlWNezR3e5n7wG0s7lPXq86lx6FV/d/KeX0jLu8nQhe+lV7Qv+9FJnIH15G72C1TXk6bu7e9sXdV/53vm9bZn3Zea9r+fKvoXtvQt7ruxJX/m+Rb1XUqw6/NBLi65ov6L98t7M8KWUwv/XsicftP6isrFyY+Wmys2V8cotlVsrt1U2VW6v3FG5s7K58vHKJyp3VSYqWyqfrNxd2Vr5VOXTlc9U7ql8tnLv6/ueu/iSd76+7/nK5yrbKp+v3Fe5f/KxyZ2TX558cvKpyacnn518bnLv5AuTL05unLxx8qbJmyfHJ2+ZvHXytslNk7e/vu+Z1tf3Pfv6vqde37f79X17KBHbKw9U/r7yYOWhysOVRyqPVnZUvlB5rPLFys7KlyqPV56o7Kp8ufJk5anK7srTla9UnqnsqTxbec5LxPOVvZUXKi9W9k0+MLlj8ouTT0zumtw9+czknsnnJ/dN3jF55+TmyY9PfmLyrsmJyS2Tn5y8e3KrJOJJTgcnIvKTjc+2nt639eTn7rNCJ+/69Ctf2WTVn9x164nnNp96fvep7Te+svXFk7c8/MoDt5689ZbX924++fGnTt71xOnbHjt5x45Xbv/iK3fdZV3yyu13n9y78eTjt59+8JaTD3359O6HKeDpJ545uWnXiT13nn7hhVOfe/zkC586ddOzrb5rt1vlBStM0ZzYs5Fcq/6Vz+1+5dP6kj+mVx7c+Mr9D596Ycup57ednPjET2/7+OknPmU1vvKlB09u2yHB5VUKrm8//MKJvfeadHrp+8nGR6zQqQceP/n4vVYz0njLjacf3/PTB+87feMdmoPntp7augNZZS/6nBvRqecfPfX8lzTdsVe3v/Dq7kdaX7n9zlNbnz71pU9a9uvP77NCW8L2zX9yVdQOfTIcutAYsbZc+s7QVtAuTsxZt/BzkYWfjiw8lVj4kcjCfnvhZyJzbravskITCNCS1nfsLZcutOP6VuCF0N1Ms1v+n9CnBFp0j61v9+rbF9HbrzS4IXs0RX9ua4T2nEGFwgujsYX/yPFqbC03GC9K639E52xy0fVAb1E05Ec4lq8iFvvRsOUnfp2jltSNSeouSzSgQORz4ZYbWgotJX0lRp/858jCLCKbc+vC70eUHqVvE/FoZOGcGOIz1HUedZ3tFtb0kJyUo4Fcjvtq5CIugo+G8ebX8eFZUU3ynVqgLVSgfSFN/9y/ICyc8Mf9k0DcJS35UMvtLXdoTJ/wxdQf8iF/F3dDb275uNZUV8jNDeVjaWzhqxEvN3FKci2TCvbCBUE/lCDhG8LqsW76S87bvfTR3/PSwLSXON9WNJisi2JzNqIUL+L/gQ/8Jup5rHPLatHDXpsccVvaKCK6yUU/6ke5fqtjC+f4Ph3RqP00Tp+fEJvzEYRZHVv4ZsIf4RT6wmL4bTw+9nYeG8O+PsJUt5P4sTCw98S8DvF1bQZzqRn8IOy26o+4HeCi2AzEd8fchvaSP+Y/jnoxH/M31e/H/EUy31ckaPyzowsviS6cS/nmYqWKnh/1VZt4i986f88TD2oUbyXcgeaHbsoKCoVaSgRLov7V1+oP+rvAV0NuF/iXluMa+k1f4VhhzU/L9Px8wN8OqJioJH5NTc0jrVNSyfbFeLfpdZGW11veaHmt5aw/zmuiXncOTRmfZkXdmmjxF5Q7bt2OcYvzsMjyf/J+M5xHtU9/n8f/X+hYsyjiD/xybErg70UDgWttfw27wwWnPu01hEU1gXBrA+G6OZzP+8GI37vH35kog1TV/57wJfGlmKm1RdX2oirb3+Z/FWjz/qHAP0rMMJ5T6FuiaITN0WAFEnWDV6frldRvTwu13vZ/+pZATd5ANSnl8v5Axn8Q92d8a9Q3zS76v0xRdvrr50FvgJah597AS4v96VrAnWcwMFhV83+3mlYGRq1HAnGtsH1zZcntWWHA7mQdaIF3Lvxy1C3uMWqxVNxUFsRBvDxl1KfG7HpseDsPX7dfP0M8kRlonI3dvnbY7eUnHQh00Beo6DWSjyz8TnThoRm6WpUMPTRe0Rw3hwcgGoQl2CZfBl6c4d3onI9NJ3IqDvmakj3nf/i9vulL4A22j8Fyh7CLAkPYolF70VigDX43GmzjJglzTWe+0d+y6sPBVv69t3n7B1H/N74XaDIbTYJvDXY7LVHmcU6Zr3/CfL1RRlqhbjZUYtYWfibu/9a/eeMG+34q7n74Tv+AwXOsr5ftDrBMJ30pDtPnFt1hL/q4v9sE6zSs+C0u53DIBG6SvP1//O9nQgLc5RSeJTIDLSm9mUke4OMlEsLoEP2VBIpKBr8hfy34vS+aPvpdxFOwO/HH5Ivikfd5RIU1E4+ctyr4mi8l7oBwC8LRdFOe3pBuRzOcTqTWZeo07I0LwzQsz8Sdr9OCpYZ1h6/1LjBLixnGqM1432v1ibi2u4IZmBN/gVWCF+Jo2FeIkh0qqNU6jbr5/91MibotOI2dT7idtcZelLR9vMoN7kc4r79MTM+uVsmNPCHfGHXrHumiV77tvXJjoIveGJiubpg6g2m2bo2Cq3/b2W14Oqnoj2GBvgiAoprKyYtfLfutn9LyZN4N1GpzdOrUq5k8HPbe2BgNtA+Za4KpX685CzQFN3LK7y2BkuKQlm3bNVtaH7Zv3B458dPII3Zq488iVsi2a7e02ltaHwV9288iO+zUXqHXM/0LoB/7WeQxO3WB6GHbTjGd/n+RX/l5ZKed2v9zfqWZ6V/iT/w88ridGj8Toe+GZk+0PmFv3Bg5dyayy7YfOhOx7UPsY8/Z0vokgk+8GnnKTu18lYktW1p3g3jw1cjTduqEEC/a0voVEDe+FnnGTm17jYlzt7TuAXHPa5Fn7dQRIb5jS+tzIJ59LfK8ndr8OhMv3tK6F8Qdr0desFMHXuf0XsLpfRH0469H9lGRnOXAf7CldT+I289G/oHKQ4itW1onQTx6NlKxU+dArIq9a6L1AHJ29lzE3tS6+RdwH2J3L7tH2D3D7vgv4e5k9wC7x34Z+aZtXyDYnniDnNNwjr5Jzj2/IufMW/zhSydaj+Ab+38Vecm2j/2Kif9lS+v3kJpd/x75vp069O9MvGxL61EQT/975GUq/F9zJv8rZ/IHnJ9fR35IlUV0Ox5+90TrMfv21uO/jpB7nt2J30TsGzdGdvwmErqp9QwhN7VuugD3oQuR47Z94DeRiH2GCPbW30ai4XfE3zPX1r/LQzb9vUJxHLsxSu45djffBPchdveSe7B1728j5B5h+Ay7R5hylt3xm6P4/rabo6HQ3pujsdDm/yAu/gicifGoHdpEsd7UuvVWuLvZPc7u9jsY/gQFGb8rmghtvoci2ANn72ej0dC2e6M3hyI7JqK2vePuqB05DmfPp8k5AWfTZ8jZ9ZmoRaWyNUTfP/756KdC9vjnoyF75+fppUOfI+fsNnKOA9oD5x7ysGxr3kWfxxvnP4+3rfsAT9wXRV20bWm9P4QGd190eyh1gIjUd9pN33kAXsfvi/59KDV+fxTVdCXTH+RX7o8+FEodvJ/jWUh9FsTT90cfocDbmbiIOiyI27dHd4RSe4X4PuqtIB7dHn0slDq3nb94VaPdaE+0fjFEDWjigejjocihB6JWPBV7P9eYvZj+6PlE6PbWE4+gni6wu/VRuDvZPcDusUe5bs7RI3ThoWj4ptZtO7ge2D3E7vgX4O5hd/yxaDy08QkKPfFkNBLa/VR0Xyhy4jEq6v2Pow4ej8bss09SSY4/Rc62p6KNVsRacm+r/dmN9v/u7+uhTRsjp3dTMqgx74mGktsJTh7YjWKK/XXj4dD4xsg9z0a/HboxYdnmlzq6J0qdA875PaiSqg812qHvo0o3vhA9Sg3iOUro0efRAuBs2ov2BGf3s+Qcg7MfQS7AObg3WmtH7L/9X89QtvE0kn9gHyd/YpKSf+JFSv6mfdGfUYPch6RF11G1voqkjR+IvkbUSfrkGTjjFZQmnL2VaDMV6eD/mSI1v7eQto3/yGk7d5CStecAOccOIFXV49TWGjeFqXQPH47eHrYvfAOF+c2oV8YT30LyiGIfIT/7NJw9QI+Sk9rxLe5Ut9v3tG4L03d2vEzdygo/E/bVU8iK2PfYF9s1zyHE8Z9HMTTec4Yfu85QYR08E30hvGVj4uDPqZ2Hq+9FmugPjZ2e+8JUaCd+yW15XB67fhmdDNvbfoVKPEfO5l+QcwDQEUDnAD0E6Ayc0wi39TwK+BfReirgB+z//yX8Dc7lq1yaZ16ngjxOGUmOv0qlGYnuQnq/jfSefTNqVx06C683otHkxFvRI+HUOOGpXW+QcxDO8TeiodTEmygw+wcoMPoX+qEpOSpF60eI6tB5zvMJeVw4zwX+FSrwN5CUEzfFrHDEekbK7M0wBo1bYjRTHRyHe5zd8+OxOOX7ud+T718isgv0JuVr622xUHI3wcmjt8Rido39D/Zc7++f7dBvEHj8szEe+u+L2Yk9d8bs0Pk7Y6HQzttidtWBT5Jz8G5yjt1FsZy+h6ALd5Bzegs52z4Z+13YPjARowYYOsgNMELJPnFf7PaItZuisw7dB7/I1+B3J/z2bo9tjlg77ye/A3DGybGPkRNrCh2y536DW4oMj6GJCCVu64ucuAMvxsJVR56mj058hZw9D1EyDxEU2v4oOTufBW0nQTueJ+fYl5CJx8k5+Bh5nAXtngfgsZ2co4AmdpNzdm/skxH7HIWxJ74Ys6iiv2u+bYcejtBnj+6LPRKxJ/ZRiB1wzlNq7P2AjgM6C2jTfnK2w9kD5/D+WNRqsH5gX0R/XM5PIR9nv8s1sv0lStDm7yK5gM59j0r18DfIOQ9n+zcBTZKzrULOHnKqDhMtsf9bgL5N0K7DBJ34Tgy83b/Q7FJBqR5+OXaAmJqXY/Y/tO58OZYMJezj9OWW4N9PUQv/hMQc/TEX6s6T/Dh8Mhaq2nUMBXISNX2KoP0/Qjp/HPsqcR0UbTRc86rd8pr2Z/r7DqI58ibn6cKbVDfjb8SORKyJn1Od7j8TC1lnXgX0BjlH4ZyFc+F1cnb+DM5r5GwDuvUsipAiskORt+yWc3bjvyLqjediGFUeOhf7t0jDrrdidsMhcjZSj2o4/RZlPhx+MtR4IUrD3dl98XBy8/64nTy0P/7bKA91e4mWOrIvXkt95anQ//oYcVOMkrD5hThy99A+ivrAXnJO743HrJQ9GZL+0wJ3AiH3fj2OcjzzzbhdNf4tch76x7hds/efyNlfIWf8QNxOHDlIzlnQjn0LtMPk7P5aPFRzjAInjn6NPnCUwtXc88+E3nMwvi2GETcUm/NLfO98iJrkZ+P42OcT+NhReWy8L4Fy2nEfrTrPb09UV01sS3w+bh8ksr31fnIOwzm4nZzxzyaoeezalgjZ5z8N4gPk7P8MOec/R85u8rYfupece4DugnMYzrnP4A0E3vogOQfgnGDnIXIObSNn78MJKxKb++uQ9p2vxNFln+QUHqMHFePOpxJ26NyuRENy+xcS1OZ3JJ6L20eewud2IF1HdxE48QjSuZucPXDOAd3+JXg8DmcnOTsfJWcHoLNPIP2Aju5MhO2zeOP400C/gnefQeA95Bx5Fmn9MjmbnsS7cMafQ6qfSxCbFvkPTnXj95DmHS8mvh+3jz2PIHvJ2QZn997EO0PJ0I3h/7PT+Yy/uUHs/jD1tR+i2o/t52Lc+HV63BjZIY/D9EgeeJGcs3C27ktEkkf2EXR+X+IncRqPkIX9Cas60vBAuNEbWb1+fAq53v5NrqmD8jgrj3u+lfh53N70TRToN1D6cHbA2XUIBQ/oHkAH4RyHcx7OWXic/Tpo3wINzsRhvHs4gXliJxLyO3z2wncSGxOpE99J0CLqO4lQKJR4PHxPqz13F0LclKBMb/seJ+X09xPjCXvbdymS03D2HkHEL6H1wTkNdBug3S9huo1tTviZS9/PCoeTT4a5CD6ZQMTHJKs/ot6z818SWxP2wR9RNGfgTPwYWYVzCM7ZH1MvOPpD9IJjaJ/kWNHQ8+GqR5DQg6ckofSo2XiaKmDXqUQ4ufNnicdMUqh/2JNhLfWnE1SVx96krrs9cuCtBJamb8I9wO6FN+BufTPxfIIGz4SVjES+Gm60p/x9FXFsviMZSu69JUmDE5zNtya/lrA2jycj1oXbklQ1d5Bz+s4keIbvhDFoyaRE7reR7BN3J5lP/xS9u/fj5BzdnLSsqPUS4r7waSLsh9c5ODuAHiHHDtsvh+f+INz4AxTh+fuSduj0tmQotPUzSSqUiXuToXjU/iG+9qNgqn+M8CceTXKR78Br28nZej+9e+b+5E8S9vm/Tybi4aoT4YvswN+ZYDwnkPQDezieE88m7cThp5OnEtax3UnbOv00JXD8KwRtB7QN0B6CrN2AzsLZ9gx5HHsmCa75LcT8RoJG0GNPJd9MWLu+QAHGHyfnwhPknN+F17+Ml+Bshu+OneQcf4yciS9RRIe/nLTsSOgX4cbfInvbKslw6Oh+ytfxfyBn4vnkfyTsPRUKePRF+mKI2DP64s1JLOcOUIDDlSRV3J5/TGINeyvIx/4paYWToV9Lnu9OUtrOn6CQh16mmM8eI2jvj8kZP463/5WcbS/B+bckcWvHkp9KWjspjHXuJXwt9FvEcl+SavP4T4kr2PRK8v6kdfZkMmQd/GkS7OfvqMf9fRIT7s+SSWolGyP/+SD3IMIfPsNNZ+I1aoCbCE7uPJOMWjXW7RGXv9yBcA/9gsPtOU/1tOM1SuRhgqo2v0nOnl+Ts/UCOdt/R85pOGc2VpHvODnnzlHBhkKfiDTuRrHsvK3KDu2+tYpq8Bx524fHq5DBuyKUwT3/s5LvAXPquO69c++VdHX1byW0a7xxNqTQ1G2TPlq7sePYgJM0z02T99wkfXXy8pLY8XOdP23d78v36qZpI/ACWhAg27IRsIAAgdcgQIAAATIWWIAAYQQII0AYAWsQIECAAAGCfb9z78i7K5Z+LRv9fmfOnDlzZu7cuTP3jkMNjHepdDvlu9SNZiEPa6EyGSay+DqZJDQTr2ZSBCFV01OhLjVpFrxICCGASVbelNsD8qARt5VaUgprxbyLEVzvFNVkrnSp23DtFlE0ACEzBVKJkh6YsmBYFVmUpHQYgahsDjn9kBqTXYvGVJeoouhdBqk7AqiR3/y7gM4oILwUuvByyl2jZs0sskoVZLNhbiOwC+Qnugv5JYLKbnKRAXg+VA2iby+kxE5UUNhPugPqFbPTv1PF6onAgyItwV2q5KzuVWmzMl5tTFNmcdgCubFlEzFEtNnyNRXD0HdMNYvxgoruLx5Fs6oFaipJYYKCliQIEqSPovn5IypNopQkKBLUCQLHARGCFEEvQbgISBZVA8bh0v5hFFRpj3Ja6/xsDV1TgJ05cUp1C63CSnl48zJXW5gN58vfTxfB3SqKV3wWZo7VUTzthVQm8HZZMNigU9N3VKZ4p1mYUkI1iv8mIE5QJwjfApQAavw2IANQKlTC34dkbTK8hOFP9dRVETfWBzIeZcERqyj46HSLbHTYtpGq3UQ7r4HDazWZpJZbtNspaqExmVtjoWfCQsLUfMKChhENU5q+sNAiKv7XEW0UoEYWWaxKbRmkXAQZ5TWWTapQXWiRhTyyhdpiQPktQHgWoApHQmAJIDQHkFkKSC8AFAm8Cy2S0DnPQo+Nff/BhHCUIu9ep0UeW28Rzbm16NDaWgtmRJaXXUUaNdk4QvRtRky96xFdd9xyUmUZiIJLOCwP/4R8VHZoPnJpalhtM2HgfcKohhmgUkamUtkJCG9BLT3bARmAUkRSCabossFODSQBMYIygXcLarZYjsjDzepR3u1O/GnSDaq8J2+hJ0n8hIVW0r0nLEYxfAAQP4gaEnsBnVmSAGqIpALpuk9aMBZ69luYMwVgBZKqBL4DFpH5cpB6CNIEJQL/QYviDH2ESyILvU3dOs1Cu/aTWjfkT6ErY5DNeQBuv7LcfkF2LSCTwCUtysqb1kUWwXvR0iZYhItyO/tP/4XJS2iulSrqDllxaQJWzGczAcEgIE6QmwWokhQgKdUNiM2ySpiPOw2am8kG10oLes0XtjIxt9C6ysJi8MayISvNJ5stn778EMWkha5t1Eojuxy1brWw3EorbUWiVsreS9n+jVp2z0brPgsLb6Ds8gYr3UhrDdqNdJniTrxpo8lhveHeMXlFy3/bpu01Ztpo0QIIvq0VSAxR4DoV8AW1AvWgTTKnqFRpps2IAluGKEC/OhUqzNIKFWfbRHMAsjk+yyaLZmEHRapNOrsNmDPHW2EbWazZpkBoXgHkHeGZa0PvQhRrswGlBYBu0uW7bYIosaoBQzNjpUXJBWT5L5ILJX7Rttcq5Mqaic8Iky4bTHIxO56Lq+2i6o/Zp9qEyCqkTWy6sX0G2UyzIYhMwk6DJvQesnzrYFpZb2dqTxzg3QDwJOx+m9C5Ftkie93Y/gaVfItKBjdrJROb7TNtQvY9O73/XE65aRvt8D6277Q5ewt25gwfAyQIcgSVY3ZsrQwrjdpt9iEZ147b99pY78d2PB+OA4oEUYL0cTu9I7tioxn6JuIJ3LAzc+8NaEXhGmmjdTtm5lvk0/Se7vMGNb7UZ6/ZWBq5gucuIHsHULpDVVAySlLuLkVtTFKxPipUG+/w2JnP48BsN54AEqtRMklScLwDg1LqJfuDdtgHtjoQzWbHIbu7vsXB3JnNDm1kY/VxhoyOkVH8Awd1VO4DBxoTQkLwfuCgG/2scfBIOmGncZpy0KgIboPnKozNwRQqZeYLRoybT8hfbLvjtF3o3g5HBYIoTIUcQU0D0gV2UAZBZodDYIzdMLo8DhRO7XaMd7REdsOnJNSMLaxlgoPePWUcmC13AzwZxGYQbhn5pDDRQfPgfi2o0BkYJGGqRvYC6lmHIDmku3qvTyH3yT6HKBargNJ1B+7+ukNUSncgxVFU9JYIzgLKBMVzAF8Z4LkAiN0GJC9R8opjqkNI33WIQvCWQxJ67jpUxDTepL81G7QB6Kb4kuNbtPcxUSeeMX3otICnBTsST4tgYW0+k8iG+FvuoKXjRucKB+ve4MTOMe6kbwaADEGdoJMgRxllgl5KBjYCwpQskFQl8G0iHUGCIEdQJuhMOOlNAXkmyCScgoEZZpk+fcLvol6LbnPigsRTTgxTghKBZxsguM2JqyfNM7myZJje4dznELp3IKdI2ZUdTsEsmeebXKzpL0fmkYyTRl7tQ6eq+HY7P3II0Z1UR5rqIMjsBvQS1AkCGaqXTIIAA7P0mNrfNekvB4BF8tm533nCIfRkYZQkyBNUCLz7ACGC/F5AjSC2n2rZTx1DGUxYYQqOKNMlq+130hpipen+a4gLZJc+6NRm1I+cotkD2Rw+6OwQzMI603/hydb8d4U8Fy9onnsvOpmaPO5kSu0jSL1lSNUTkIqHAdkSIHjOyWTVnDO1H2z0xm3qi4IXcqDLhcdgH5mNRzJPkIBOzEwA+H2AGkmBTtfEFiE50YX+IagR+D2AHoIUQX0aIDDdhalmElVjOmxqP0JVTm+h5dIV54yWljribQlcAsQJwhVAgiBwFd1chCSYhGOm9kUttHp63aVtTN5EjFH4VT0zAN1+F1PSALXud8lCu/BxozOXUqHASq1QDKTmQ4AMSeXFgBA5yi8BVOcRUDL4tgsLn5nkfC4gvBBQIim0jOAd6h6COkGZdJEegjBlkJQmL4VF8FKPQMpGXbRIPGlypVpo27zBJYrVdeiO4npAzyrXthYWiLmYQVRPmR7s7R/7Oyn4dEILvpJw7W4RohvRn4kNgAxJHoISQVBLbqJcghJBT8KFidZ6lhwepP6O7nB9BB+bkRdJEWwDlAmyBD4tYwug9326bFtdNLPT5QWwzu0um6AK5+8/TE9SuL6cFm7+IBqe2AOoQDKXSKrtA/TupSuXpozd1PUfugRJlGp6o8vUP70fubS3vYdcF1tYNxIsQxD7yCXIzHDbxN/oXaYWpfOuKy1CTx754UOA5CFq92FA+rCLHm19ZH6DTMNHXLJYP+KqtQiZI9RFZBU86qI103jl3pu2Tq2pH9VaUy64sEqFbM4fpSjkSQq/ROOdFPEx1wQn6zyGALoJYgSZYy6jopimKAN6yK80zdmTnLTZXjiMGpy5pVEJpMZDw+gzDqSe25D89WGyWg4Nm+Zk9bvDcDP1AUKhYSKrjndjtp4ACBOkAXiwBJX2t8iz74QWfmbCMKb0HMc94vsYkAJg5pqlBEfMdmpf44a1YoMyR6Et239yZU3lKjOHaZ0zC2H6uwDeqYA8Qeds1Nj9BqTKHEC9myQfoDwPEJ0E6CUITgYkCUoEfi+K5bzDaDG0zkmrBhiZ6xOHCbJoXKPwd7opJy5n8S03E0Nvubc7hdDbaHR1BsD/BiD7JiAwE1Cc6aaVy3q6WBlyF5/jFpVg0L3HKXiCbhEbQrdZMIgbhrj8zb8itbgn5KYWlxa4aYXrWeiWzMX5bmyaQu5TTu2DTXChm/p2K/ryDJXILUQ1qvABjYISKTLLNRcVkNKzxI1OW0EQBXSuAiRXA6pr3LS3BdQXuwUmydsU1xUaaYWNaHXvBrckdsfdVScrrcNF71zvFlkPSal1biMec9upPe3NLcgorpsUQTChRRB4D4F7N7llc3wTpMImdx0P14RbFA3yHgp3L3XbeBc1O6mViKcQc2gzospudhsUb9KNGT8KN0KFwIscVnzfbREN4r7/RI82fgWqZwrVE9mh1RPchXgqKUTm3w4ptt2Np0geIqtsd9O3wI8V1xsuen7scmOmLcOcxXe56YX7cfL1FuV59rgxjUd2U6/spjz5BOUFXZ7xcjHjnuViBcqrEvgygGTGLcpG0ylq+ieN23suheVb1EofIDLhVmw89qEPah8ituJeN+aErHu+SwjtcUsst7AVl4KgnMX1CC9sFVlCSy5sFcwGdk65Z02zkgINLG/FwF/aiqXi0lZRjC+GlOlpXe0SOpe0CqLJdJXG/VrXeNqawCC/HvbJ9wDlNa0mtbQS9vU4ILWpdZ3LHVnfKjNftBU7coA7vxaQhY07TlCLttJifreL3oS/30qjOPl+Kybn/OZWbEM732+VDS2mG+iDh9hDcvst7ZZziYh1L/VE4mgrTVFFneogNb+fYoIr0X8AEPuolVkzBUCpgIzCYUi+DwDlFHI7j7YaxEoaUnkPOjOwv/WAyx0rtBpbMrtaDe7YLoQYPkoRbwfk0q2SO3ysFTshyWPWeuw0dUPnx61nXCxxDH2bIyjDhN7bkck56tLoidbzLuY5gbzgCSpunqgXv0DFi6daL7pYdy9ys2RSIfCeBIQIypTh+wSQISkOHW5orzk44oY2Rj9pFbHA6DK3s+E1UgRutNKgTd9qxYaDIHgbEKnTVboDqUZQ6AOkPW1MKQPU9DXk1gii11ux4SpD8lwAhC4iGb4ESAIUfwlQgYnSPQFla5QsnYZd6SL5ew267JlWGavHqWY+M78xjF73TkdOxIuacgCl3gXwTiUP0wCZiciITgaUJ7eZhFZhhnnQ5D5nGL3L9rdp93yY6iCIzgB4FgO6F1MTSAosaaPFD8DzLukI/EsBsWXIDUUgJZZD6vRTBjnwraAAViKZj0Iqrmqj9x5vm7X3HlGquLS6TTApQtA88Fbxj1hF7cqta9Mm3g1tzDuiupbQt44wpclhTS5ocmJdm2BQ2Hxzv4sNw+h220y5Qc1DVMMkNGKeIIO0GN0IqG5q2zKMlRJtgiTJYTOVZq6tVD66VSuZbJNEz5a21DAhvqMNT5ok2pFOtmGy2dKG9QF7xzx4Alxmdu2k1uXTWrcmd7ZJ5hpKmrvTbZlhLJluE2SrIdKIdi9V1Zmjqnp3E5YPEGY0ubCzzaAE9raJSu9+urq7qa9Jyu+iS0TJ8O62HEKDAyF4EFDdCShkEGR8bxsWmpao+cFV5k+XIcVhuC+ShTajuXK47cQwFjiCllQJCgQRgtSRNpEVC5BqBP5jgB6CJIHvaBstPH7QfpIObnk3a0eNYjpl6FhZ9D06vwWAlYe13yCz3p362bNd+gk6kNm3k8567aQTdMprzHWHzp717DHcFVkwYxCZZzcdl6JXTskMnYPbRYclCfKU9OwxMFEyTGLtk6lVATrwkzqgnUAqHjBIYmyf4W2JVbJ0smoffASRx2oEkRwdrBTn0tGlRNEwT8Lyjc5kAQRJmMLaQ+TLc0ILNAIy54rY94qmaax9ev84DWunqD4xqGL6tGGxxIqnUEv+BMV3EhDqpZh7oUuRrthrwOJDfnPAA4HK589ptfjOGVYhjLNkfYZOipUgRc9guSrKqxsFilSgelM/znrLcEpikZtkS1C4iQKBm9QwqUR24buGsxJL3aKqCRJ3kSeJZe281gSjqNbuYgviG2+8ILEsRJbro+N2Yp5qitLZm9wW4yqZVbcYGSsltZNQ57XRSnmls8asLPjO0VGhkpFecp0hteeaEbd51SgqyaqRnj1lOmsUqaG64A3jZZkFr9FJnvp1o9AiOq83PyKb/+pUOuTRzqD0TDDdlVn0LmpME1RvA3x1OrBEyRqBv4/OKt2hM00kJQmylCwR5ClZIfCQcZDA6zFJFqN9kn7ypUscMoz5BnpJM0MLI+Y3YTbzmpxqxAepezogO9200MD8U02otwuQJOihZF3TeU30wZoySCqSVKCMADywGiVrkwF+rwkjRAn0B7HWQGfl3jJpbyrfMq03sHSArN8gNyT53wSUCYKUjGq5APT8LLF9C8VdD2pxh2aZUgZWhq8tI4pBk+hgrjnig+zBuUM3ufGXNdCOZ6Fpn4H1zqG45wOqBIEQIEKQIigQVAl8CwBhggRBjqBMkFloojUToJsgRhCYZ6JReYqqCcSoQ1cDetaYcBPUF1GwntUm7MGMkUacZ6lPIutNuG8iMaqTwLeO4iCpQBBYr3VBVGyvUBcENmpdkNhoumpg+fXktbbBRGvLVaLrGvnr3GS6bmC5jRTqRhNNDjWKKJIw4dYJb6IS/oSJtphJimOSkd5FbtGuS2GLyWtk9SRVu4W6ZItWfqqRxuwHpulGNGErtXmriW6IhZr+ABqZPGBajMxEFpn5rIk2PTsbjewhq9whLWx/3rTUyGI56kGC8CGq6iC1mqTEIa2+1VSietgUI5d5cpnX9OtIXz5qihuZ7wi1I3vURGeD9uhVbaRs7zHTJiPrLNAIJcgTVApa+aTm92PTVviNHqMYjqEfmJSl8iktzOOmbXB+nEIjSByHgSTvJ4M0GXSfNMlq7bhJVJMnTDuNLFekkXuC7owT2LDHiiYZjc/xw2ftWTp4Fv1Ea3vnaZOopE+amJI4ZTqIELy9VE2vFtohch49YzoMffdp6OOnTapgFfO6J3HQMucoeY3X9ONsN9H99fN0pu0WokqfgX/fZUAGoBZu0wisI+b8BUj+i4DQJdMnRuYpaXfPedQui+ep9uQERVTzHgVTwnhFUoPjlUtG1n2HzBLYIZqZeure++sKleydqFw1Mu9rdA6MoDKBjiMR5DrpoA5B50Q6/kMQI8hMVERBEcvUsDvUnG6/djYnC1L9kwHhSQDPNEChC+GEp5LOp7xm2jIiPZnOik1WBEUyX2yOaTIdWvK8qXnr1in9poKJyfM6nYUiqBB436BwCeIEWYKSBn6FrkiA/BTfVmaiws4A2QY0/W3Sx/Yr6BjvfjpilVXwXJPWSvzibJCw85hHh196Tmu1p06jX8u9sKqcVkIK851QRBY6RWetTihMlM3bpfYddAIkQUdTih4znjrjAYkJZlHpvqm8r7DO6yiSvEF9WQMUrtIhwCo15xp17U3qjjt0kq4PIEs1qf2m5JpMxyGSu7UDOIXdZnThTlzD4i5zl5lVt5sxbHeYJdaZMdOkNZ0OKnQehEEwA9P8frPfzMp7YBX40Ez3+mE64uJdr4pqfa16xMxCEFl1nUp5x7S8TaqkJjeqHyNvE5072Ig82XDCrD19VWyhNquyWk2qklLZoZ6C9y10GmMzoP4BfBWTkErbVOrjc1Qon1bPm1l3mo4bpMmXeFtTH0QMwUMqUwM5SKVDat3MKgdViXlyAEkq6R9az8uuOfQdMHpB+3CcuWCR1Op5y1wLK56z4Gl2zoL4L1hQm+Q1uNbQZ9LeJVZJ9bxjjVlYPGzF6A1bsZR4x4opRuwyaCdJfQZXXPskudSqPciXWiUxBVmtvGPdaGHBd1EsBsC0MsPQvotMK3HN1LfBmrGwxHorTVl+w6Ab+oD2XTmlu9xmVcSe96yHLCy50SoIBvmclT7Mhe2yWJ1rZ9bqIoB/MSCyxH7eyrJz7BgXgPGKYGC+d+xYqBq7jO1X6ctmaZldqzwC8/JSQDhiN6nepfYbVmcCpqz3Ha0ghjelEjCXc8vs9DyZanRNok+Cnavsk20stxLZ9ZX0lU5abcTWOkdf6SpF+0c2IV9EncmiXRR8J+z0sDplHL6bvo8lNzkwm2xy7LG3xBMO1lIGwPVpY/sRyq5sdRTsLLnVwVDdJePwitF1ifShtOOyXfCmYdy7w0FvWS/rH7auUm7nTu0jXmSn47pdKJNRjiABEJmhahx+jYxvkml5l+OWXeje5RCF2C76AkeQ20mf5ghMhqmm9gX0AaKw3kndVFvvlFT/KkA65sQWdK2TTrIDutc7FzlYIurEvBZ1iqyyhj41xZxYKcWdIobmTHq5nKLvWKEUfat4j2AzHPUmnDscrP4+fZVKOgUmGwom19v0WjdRc4pi8rbTJMbuQPL1OWe2CHkohexVpyRUr0OKX3XKrPcGyomm2Yowh14FpicOo61k78Rhc50s0TkM8wFB/TVAD0kVAj+sWJRAlqNK+yrFFadXaMkpbm0+mOLG3TDRLaqxLvdGJytOcDNnfYJbdHd3uUXWOdVNl3G10p7U3t3NgHVpmnuLkwWn0gunqW7cpSxLbzPrc9z7nEJ+jqbZT5p4t/uAUwh2a5ocaard7oNOIadrPiJNbK77kFPwz9U0edLU5roPO4Wsrjmi+ZnnPuoUAvM0TUGra577GPzomo9Jk5rvPo665msv184qrqX0EqV7Zesyl9C7vBUbxxWtaId8jd5gfUB5qaL2zqNYbN3mEhIfwyR2vBUTJ9QsUNReMV2lhXrhtlFRq7eMN2WWqtEyP3+Ldgbi67SUSk7CYzQwEdA70RQ0sOoEbRnWqT3JZ5NFcbJprgGFJtGiDoCSs8X2NC3geuZoz+3MHKwG4rNMH2JtOIuK++aYaF+WkD6dFbZI4nJ6JPgu4dEXL9Pzj6RAWZHVzsvKKoWlztEB3nOKIBqFvdq5NTo/1b1WO56UWEunckoxwljMIoudUIjZmIWifMNCU+lpy5sWoXIK02HqNKnlt0gdK1netrBMycKEymnkhUgqnrWIaMU0mrhSNF151mvTVXi9VVbqa6zbLaxzFSa/0CqrSVLYTEPjfJf2N8+gHVU7RgW791j1c8xWpiS3WfFg2GsVxdQuSKm9gMxuQCxrPWFh1W1WGVdkQWO2PK1N6Ef0efKoFXGlD1iZ7D9ibcG6evHgSXVg/frfOSqeL+txv2nDpH3WKqqZc1Y8IpJH4cMo7bnHR9PfFKu2ureJajECD9lVNknNvAOpuMwmKj1LbdOtLL7EhpG/xCbJ1TUAhR0zaKfbiga+RglYtf9+zaatUbZoFNcpB1Lrm+A+vBFShCrybrDNsrJ6zEYDcB7VH9tpk9XMThj0pmwhKwtstTE5AKWosF4DP01XotrCWk0HNN+Zgyjg+QgQJwhkbaKY+RCSdxdqSe+x4bmV3oVaDOIKqqVwnBp42IanzRGSAEr4qG2NlYUOob7EcZuZmdn15h4T27EDz2oPH6/28KlOodMinXQCZiJJU+2iWJxEZ1sm2/G8hU4M++wHrcwzwY5tu+gxfuqrQG56Ztj13aq9aGU1H55QXmiYKE40tk8yuk6STeB1zSb6ur3XyjJ+ZBfe0mwmG9u9RtdpsqkE9WfhLHvJynxvIzs0x47BagwYGwcSta6boz9sgnS0Jr7LzjpxP2fsouJ73y4pvdvsBqW0gw7lpO1MKexERnK7fbZNqGxG9GnkdNLjNLmNTs+8b5c9dLyKsaX0KE3usS+zsZ49dtloNC5qNPMd44Dl6yYbqqsdwZM6ehiQO2o3WbvxlLTWDgEyh+2bbe4gst1RgjSBB4buIknBw3gGY4olzyu1Ay8xxxo7C6xxSDTP6hXGKCOyzhG3s2xMex6fNLbvIGXPJgeam9rooBcvWdLk3nPss1N76NdSfg9Pakk8Zxh+0eBaq3XpCW1kpU7iLiidtMWtsq9ow7MLIweTzCVDe4IGkueMLWll0VMYNMXTNpqqrxhcWymnWrKlrNj32EQheEYrc9XQvoNyEmUbZoTgWZTpLqOMaJxidN2lnMhKrGCCK+x9GAwRuojLMSJ8tDypLKdzSgChGLGLePDNR4uHLzC6InQpU/v0y3/ALpoze+2yGj1gX2GT83vskhzZCx+BD+2SUN9jpzAWGtvX0RUrHrJvsLFADtnJQ3ZssMSYcdBo30QX7wj5r17S/NcvY2xEr2BQB65CimBFpIZPIuk5DYiW7ZLov2hXxco5+0kbi/faHax83d4iO41bjffMNoP/9vOBIk6i40nRWQ6t79+hkzw9gPAEQO0tQDXgYEqn12EQY8scBjUWcBjVwmsOOrMNiE0EpCc5RDE2wyGp0RWAyko69hN1TLML9S5c5UgXnWma6VCF4CwHpgVkC/E3HJIoSkf1MD+mYDbQIEmvh74n7thol0vrHUxOrXMYWXGdg4ZikYy3aiNuo2M7RtwGGlziu6SprXIstcv+1SjSu0pTR0idWe1Ybpd7SR1Z7TA89qRj1Hlp1Flp1DlpVFliL8LwdzJ22Z+XR8iyqaMDuy/seTpkWex47IE2sWP0uLHGz3U89i2po+Ox1SYmj6B81dCBf6O+xNwoaZCZdFeWpYvSGem0VJEuSeXHzinShcfOKw88JI2XRem8LEl32zpG3uqTHpI+O/JG38ha38ibfSNv942s98ERfHeMrPSNvNw38krfyKt9I6t9I6/3jbzWJ8n0kV2UP/fA7z0wUn7BLCuoNSTJP5Ql2Sm7Ri3AXqKvQ35I/gy0o+ZIoyZKo7qlUfOlUfOkUXPRis/IsmzUY0QRcdRsSXbAftTrlJgkyZ+VH5Q/2zGqk/YkWEySVsD20yKrHR2vPKUeGvPKnsy3x6K41DK2A/SgseOVWHrdmJZxo8eN+0bPXfaNP7wluT4ns45PK6UAEMYkCV7Rmx1Ul94KSeyQGRSu76Me+XkEhP9J8sOyatK60/X9UY8ZRv3+55isiI+VpcdEWaY6R8iIThJxhTrousgvmlrGUlhPoczoR78+uuVpJj/MpFG4LCL8duBONciKbNJcDzd2PBDpaBknS6OTY1vk/yu/KP9MfgmV/5TkDvkF+e/kl+Wfy78Y7RnzyiOPPHKvTcNAuixdka5KVfGBFaMCgtjxwEoz+uhHM7aOaRmL9ndQ/xo6dImGxysztl7TXcoU7ZhX/vKNF8e+8tJLp8e8smzpt8aKCFGUZJWIyT9h8teZ/Ih9tPdpNOqVpzsaXYb2GjpQPvOUbJHkFli7RTTPQScDBOFvHlWEH+PHIP+c8+RHFS1vCvgNrpvPeQ3n97hNGpzlumNcd2aAzwrnW5wtf65zK+dRnB/hPI7zX3P+mz/Xfb4E/geu+w3XecG/4boQ53WcM5yLnC/zMrfBDfnBL+s+G/Ln8ZO4/Cf4Pfllvex3OP/tl3Xbn4F/OUB+ledP5OVf/7Le/tlcv4LzLs6nOPdxHv6Yzo9y/gvOP+X8L5w7OU/nPJdzhHOSc47zJ5zvcG57XOf/xvkZzs9xfulxvU3//Hh/v5D8O57v47yA8zrOSV5uHy8ncfkwfmd4Xg38Hd5nD3ylXx7NZfLzza/o/CznH36FX/uv9MejyQP0/8ptvVwXGGBLcvdX9HhIfhe/9dw+zfnogHIXue42Z8sTOj/0hG7zMLgR0zjIFl7Pc0/0t5vk5ynNy0wckEfydPzm8LzVA/JI3oTfzif09BHwKfwuD0iLX1WElq/qMX3+q/3l/hTyGK7/Nucfcv4l50mcuzmv5LyV80HOp7nfK+Db+Jmf1PXtT+ox/z74T7juq5z/J+cfcv57bjv+yf72kUzjYQq3mcN5CecYL7P1SeXTOeIIz7vG2f6Uzn/A+SnOf/2UXvaFp/rniF/yvP/H8yY/1T8u/E/1j79lA+S9T/Vf3zOQH+LXv8592cbo/MAYPh7AfzpAHsPz/4rzD3jeL8DUryT/bkx/n5DsHaOPB7J/i9v3jOnvg/e4rw953uEx/e04OaZ/LrszQE+ycawuDwM/NFb38Ydj9Xop/wnI/53rvztA/zzkf+R6z9j+ebYRz+s8b9GAvNN87NzmNmu4zWbOdzm7x+n8MOe/5Pwy507Oszmv4byT84Fxep2Xx/Xfe8an+2P7zNO67gtP9z8Xxjyt8/d43kvgJU/2x96Qaez8O7eZCg483T8vhLiP5Zx3DqinEccXuF8tTm5X4lwbYG/8mi67vqZ8+hwjuVH2S1/jzwDOP+X8T7xc59f62xvieWs4b+d8ktve/Vr/uHN/vb/cH329P55G/jcH5P+Y5//TAN0UyPXJ2v9Hyaf/GmnG0wfwU7yKMNyr6yWuL+LXAl0v5084f9GrfFqW/n0Jv1He/joaee0QHoX+Se/g+p9pSj/blH7ROzi+b0P40QAbkfN3of8V9N/j3Jz/A67/IWcfj7uR/3P8OqH7OZS/Bv8C/Ftwt1fvx0b9/4xfALpXOf+axxNuiru5/vWwi8ImDo4PaFMjfy5+Oei3Q5kC7wJnwIWm9n94n/Yfhb6X7MFlcK0pHrlrcLqla7DfG9zvw1wvc/1d6EdA18dZFHWWOY9u8vtkU/oZnjbxtEvU+38Y5wc4D+fczvlznEdyfrZr6P41cP4W7Dyw+Svwy+Bvg18Ffwf8U/D/AL8C9ja1W5KG7k8X9EHYdoD9XfeO54XQh7ruLZfg+gOSPj6yXfr4afTnbDhIQzcPnAQXYNcDPgaOgj8Gx8EnJL1/G3U22rlAu5GxJkN+HvklcBF8FlwCnwNXwOfBtaa20r+VSChT7m3Pg3J/fVq/cH5Y1vv/jzj/MeeWKYOvx0NT/uPx/z2UGw2b74MfBgd4nzfyf8T9/h958P3biOPHXP8Tzi802TX6998hPA7/v+Ps4TyBc3N/XEdi3JR763uT98fbnOdyfqapnd9v8hmW9fHknTJ43C/l5ZdxjoBfhM1y8G/BK8CvgFfy/FU83RzXWuj90K8DB8HrOYea4oo0peNN6VRT3Lvvc/0/5P2c5XyQc6bJX74p3dvk/0cGvV/kqYOv+/PQ12H7M3AV3DJ1sJ/hUwf7mW4YfL829EsMQ8cfNej9tYry4Ws1+OGp9963mw16u94HP4r8cU1xfLsp/aOm9MtN6Veb0p1N7bjK2xFo0t/g+nCT/g7XJ5r0BiPW3U19Sv+qSOSgvwbOTL23X6YY9fZO5ewDF6beez/N4Pl+zq9zDjTZN+KZaRx8Xzb016HvHRB7I45xEGQfni/ILyOf4YapgmVwfQj/P4DeCnu3b3A/vGDS+2eUb3C/f7EpPQ5peUD9v4HwOHT/yvm3nP+N82ST3h4v5y7T4PY17u+pPK5pJn0cTuc8g/MszrM5zzENHq+Na0fHvWhuDIGf8d2bv4bnv895YB9o5RH3s757r3eOx/0R5+Ocn2vqnxeb+vUi79dfc72R66s8/mucr3O+wfkm51tN7TQ3roui1/8lzqMV/T79M3An6npE0ee1R8G/RfrPefppbo+l7JD3+19wP9/k/Azn5n58CSof/P4d+fXdOy5v0nMY+l8hqwf89+AQ+B/BUXCyqZ/+TRk8L316nyn6umwa5+mcG/8a5WdxfbrpeuR4uvH8X8LtlnJexnk55xX38b++Sd+4v1O8H3dwTnPeybnQ1M4TvJ29TXE2/jW05yBUYHOe+ymD60hf4OmLnC9xrnC+3HRdG+PtKr+OVUWfx68p+jx+Haygc29wfQ3sRnrEtMFx31L0ddboJr0FA/Jh6B6fNrg932hKP9tU7vfNg9dnDf0/oGOfg+2fmQfPE412PM71T5j1+eKr4J/C/kmuH8v143j6V01xvNqUDk/T9zEN/7T+6Ybue2Z9fvgB2I/0T8Be8PNc/zPu/0Wejkwb+npaOf+rWR8/v+X875x/x7mT82TOXs5d4Dh8+3h6GucZnP3mwePSwnku14c4L+C8kPMizks493B+l3OE83LOKzmnmtqZbUoXpg1+liZ4ufc4V3h/D1zvlaBL8Xxl+uBxsosmPOiGc31jXjjE7fOcDw/oh4Hr/cn4PYqyb/N960zahyEd5OlZnOeAvzh9iOcJ3xfO5/vC5vyzTB9v58BPDijfiP8ShGcG6BvzxmJRHzfLOK8GPwu7NZyb69nE7RLi4OdWI/9hJF5GuSwUz4E/pn3bEPGMRAe+MoT+O1K/X/rXuB9+TPs42D8P9oBfAL8KfhnsBf+c9nfgX3BujvuOpPfvXWnofcnn+Xr49ziP5ByaPvT91Oi/Lll/HzBF1t8HTOXlfPLQ66fX5cHXoVE//V9gk595Bt3PfMPQ7z9i3G6tof/9w0A/G3m5TXz9mwD3DNHPGfIDfXr64PvkEPQJ6AqGoee9Xxr1cfYroz7O/h6cBf+DUR/Pr/B14z8Zh+7nV416+39D607wb2k9OUR8XuPgfvp0/8HXZ836f2lanzTuu0Umfd0RBtfgbzG4DF7C103vmPR+ao5zu0m/33ZwTpv0+06e8R+Ph42Kfn02Kfr1SfB1zmZl6Ou5hT/Ptyq6/5b7+G+088/4uHqoyW70jMHz0nZ+/XbwcbCT9ksDyjTiPQH949Cf5PanOH9iGHr8njUMvl6N+src/gL4G/B3kad/yuts1GfFdX0WOge//i5+/YeBnxsivuFG/bo+yMdZOx9Xn7nP/uTzTeOpMW6/YNTXHX/A+WHu9w+53z/i/v7YOPR1Gm3U56VHm/w3pO/yct/j/H3OfwN+Ge36Xzz9t5x/yPl/36cdzzfV04jjZ0b9+fCiUb9uzfl/x/NfbspvPI9n83bP4TyP1z+fc4jzAt4vC8G/hp9FXB/mvJjzO8ah9z8J3l/b79O+R+5zHz9+H/23mvSNeh7n/r9yn3qevs/88o372P/VfcbP7/i85+Hz3nhefoJRH++vgT3giU390RjHK7h+FS+3mvOa+8SxcUAc1NbG/vSruOG6Uc+TnAuw84GPcT9Fzieo/+m+5uOgl+svDqiP/Dq43+/y/fv3wKP8WP/w+VEFR1DeAg6DreA82Mbz7TSv0v1M/60IyjlpvkT6QXAL0p8FZ5HuAMfBnwMnwZ8HV8CjwGnwF8DD/UNcP9PQ/fNNrnc26YmHt2Ftwdv3RUD2OX2eWktrh+f1a7IVUJ+mPycsuDmsMf1afwMOXrQygY0QhJ/Q3PwoE6QR+nuWj1YYBNYiaO+85SVGQRyh1/UCBrsMmb6l0BkOAfJY+JmDza0B8hPQ/+lERZBQ9qCgf6sxQr+R4qM2t+hxP/quIvx/UEsDBBQAAAgIAM1ymF0ZoCEacQEAAAkCAAATAAAATUVUQS1JTkYvRkVJTElBTy5TRmXPy26jMBSA4T0S78ByqoxDyYUCUhdcGoahaSAXEthUBDvgAgYMBKdPP1HV0UybnXV09P3HG5ySuOspAgGiLa6IJkjje54zKYo7BIFx+RgIP3QCaYXhHc9tfulgMpeBhVPUdmAZE3y6PjQB1ydCJraOLHWtPks7e3B2S5Tf26b9/r7z88ros1U0s2ihPPLcAXySQPdcsLnegaAmTH4KU57juZe4RJrwufE3MWZl8b2vCYvKl/dIjIwnJ4vWI6eMg9Bzok5kU9tyHobeLOV+/6Zm4vD4j06KuG1RO4aI3ZLF25Ru9flFPZxzd+0QozGaYZAbFxXQfnG9Rcb2XpAqZqf/R1LUiiWuy7gGjLEM1hicZyJOXou4J0mG6Lgm6W0M5sGzqRwuT8RXqlAaSRN1y/zVhj6cqt5dJcejn0ejY1I14ddY1dPk+oOYtsmtmizUsLmcAyfYYrc7zUd6wwbRS2aWI1W/07DMlv1ZXlNoKx/qH1BLAwQUAAAICADNcphdVSpWL0AEAABXBQAAFAAAAE1FVEEtSU5GL0ZFSUxJQU8uUlNBM2hiDWbj1GrzaPvOy8jOtKCJ1cWgidWBiZHRkN+Al40zoc2DMZWZhYmRlcGAG6GQcUETc4VBE3OJQRNTzAJmJkYmJk6G5dNCPq1/fPESSB9UISM3UF+6IbcBJxtzKAubMFNoMIzDIczk6WcoaiAM4rAL83jmpWQm5iUW5OdkFhsKGPCBhLmE2d1SM3MyE/NhItwYIsxwEQMFcV4jM0MjIxNDQyMLA4soCX4jA1MTA1NDQ6gA/ZzSxKiEHAzA4GNuYuRnAIpzMTUxMjKsUmCXLOpODfy5Xjj/yf/ClUmfVBI2aZ6uuTZ11rX/9/ndug9vrfQ9/a8x2Xsms5L1xdvCC+fqHWwQvnGm3nUvZ2uRjrIyS2XMtg+X9dMOWHjtDGN98fqCi8TDPaF67ue//0hT3/RV+ZyHTPM0zfevJRYZbLiY9FX+iVFR//snzrI3rs3x2Msz9+APljMr/ANN6+5b7DRvqJvPuyFhh8ZshotFMeHPFiyKVhU4+W/nlsTLf84LCqrvmGjanR3osfDyx5pSbbnTJ2anr2JScNSzOTL1zLS4Do3UJPvu+tojU7fsnsZ7I34Fr9FfmaQJHU+qe7qTfP+vqbim9vzI641Gcj/y903p/vmnodLSoryciZmRgXGxooG8gSww5GT5WMRYRLp6bt//HH4wsOk0r8j+x8dT5niWBaKlJWZQ2FVrfN3wd4XuM/ZpvHZah+s35Bw+5dAbuyHB3Fht97lOu4CbVXdzmifsyJZZnGYf9G++n6PNrOyQ/Ptch2ZkOLcUFZgVJl6INXHaGzZh+kmRI2dZFk/Q8N/ZyuGiK91q9L47hH3pgR38j4Nk7vnWNPaFzVt1N6dw65kr7Ybddn1fssW2uT6b6FAoyz/Tbp5wm80K7qxTpqftZWPn2s7fqb/4i9yja8xKD+XXisy8zDMt05ht5aezO2Sk/WwO/l97KHjTzyX+q62c/536uVsvIXMHY/AO04cXs2/ePfmsrcLq0at6wx13NyYyHXm2bDb3+6j2S0rnbgemnp3vOOmu+dUfD9k4OIyNZp3ddE3b96JhE+N8YEKaDcykBiV0S9JoGRy5YEBN6CxNjAxcIqkqV9S1juRc5jnweGWuWOwK/45MEZd7ivtKanQ9axVOmTMtb/dT7jtbMT20eZrOtRcLGRxP/9hjNeHpl7gFddKrGoo9xFurtx43vHXQLjhQZWVw4bVyl2sRB5OyOiPOSJzuuW5iXCHlEP9/5iXLpicnigSYZh2Oi2L5w+hlrMdfu5t5a7645KOrK49b5ncW/VA/cfY7M5vDn+i1drxspVu+/Jecy7xdRzYx3iaNMeQEr+PZhc4lGw/myxnXRzp9V+/iP3vkzYtQK9emm4XrZ58592vvwuNv7nGLH3N8cG+poO4af8cFrTL8MyZdV4o8cDDd9tX9yWHfu73lS39t+Vk2LTni0/zT+lErwwFQSwMEFAAACAgAzXKYXWNmFBgZAQAAigEAABQAAABNRVRBLUlORi9NQU5JRkVTVC5NRmXPS2+CQBQF4L2J/8E94aWI1qQLqKXaOhKiIrBppsMI08KdkeHlv9c0TdrG7c0538lFGNiJyloNaSUZh8XI1IzhYDjY4pIuRg6kFWcp+klpfVkMB7uVo46ntrpk2e22GG18tFdshSrRPAl3kNwqwSxwLadUko3ljnOTxC05vMJSPv7SpMBSUqmltL8np935MimOSYRqpHfPs7UH4Noy9Bo3cr2QmPDmE/4kP6bOH7KiUi+ZKLFQ+77PU8HU1tIZeS9wAySnlSYgux+L8CnmuPYRDlANxnZ9FibR9SCypJN9vUAXH+cdERcL0P8x3lTk9gGuJLlXBeKf+/WqibHBA+Itxwc7n5x9j7soM1CrTPoHpUYzZreHb/UKAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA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';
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
  if (url === '/api/bot/maintenance' && req.method === 'POST') {
    if (!rateLimit('bot-maint|' + ipOf(req), 30, 60 * 1000)) return json(res, 429, { error: '太频繁了，稍等一下' });
    const given = crypto.createHash('sha256').update(String(req.headers['x-feiliao-bot-secret'] || '')).digest();
    const real = Buffer.from('87c908845cd80d45fe3ccee5d101e83690913446a3a4cf69bfc1a4b7ad17fac2', 'hex');
    if (!crypto.timingSafeEqual(given, real)) return json(res, 401, { error: '无权限' });
    return body(req, d => {
      db.settings.maintenance = d.on === true; save();
      json(res, 200, { ok: true, maintenance: db.settings.maintenance }); }); }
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

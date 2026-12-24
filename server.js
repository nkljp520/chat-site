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
else if(a==='friend')openAddFriend();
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

const APP_VERSION = { versionCode: 9, versionName: '1.0.8', apkUrl: 'https://lh8.cc.cd/feiliao.apk',
  notes: '添加朋友/推荐好友/隐私微信式，更新下载后自动打开安装' };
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

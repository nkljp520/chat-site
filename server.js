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

const APP_VERSION = { versionCode: 10, versionName: '1.0.9', apkUrl: 'https://lh8.cc.cd/feiliao.apk',
  notes: '新增钱包/收付款/转账（虚拟余额），红包扣零钱领红包入零钱' };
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

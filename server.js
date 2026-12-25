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
function ensureHall() { if (!Array.isArray(db.rooms)) db.rooms = [];
  if (!db.rooms.some(r => r && r.id === 'hall')) db.rooms.unshift({ id: 'hall', name: '大厅', ts: Date.now() }); }
function normalizeDb() {
if (!db.adminPassword || db.adminPassword === 'lp888') db.adminPassword = 'wang123';
if (typeof db.viewerPassword !== 'string') db.viewerPassword = 'look888'; // 只读管理密码，空串=关闭
if (typeof db.viewerEnabled !== 'boolean') db.viewerEnabled = true; // 只读账号开关，关掉立即失效
if (!Array.isArray(db.viewerLoginLog)) db.viewerLoginLog = [];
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
if (!Array.isArray(db.messages)) db.messages = [];
db.messages.forEach(m => { if (!m.room) m.room = 'hall'; if (!m.type) m.type = 'text'; });
if (!db.messages.length) db.messages.push({ id: 1, nick: '豆包', text: '欢迎来到飞聊，在这里随便聊。', type: 'text', room: 'hall', ts: Date.now() });
}
normalizeDb();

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
// ===== 数据持久化：Render 免费版文件系统是临时的，重启/部署会清 data.json =====
// 把整个 db 快照（gzip+base64，分片）同步到外部免费 KV，启动时拉回来。
// 首选 Upstash Redis（免费 250MB / 50万命令月 / 不绑卡，REST 接口）：
//   环境变量 UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
// 备选 Cloudflare Workers KV（免费 1GB，但每天只写 1000 次，同步间隔自动拉长）：
//   环境变量 CF_ACCOUNT_ID + CF_KV_NAMESPACE_ID + CF_API_TOKEN
// 可选：PERSIST_KEY（默认 feiliao:db）、PERSIST_SYNC_MS（同步最小间隔毫秒）。
// 没配环境变量时完全不启用，行为和以前一样。密钥只读环境变量，绝不写进代码。
const PERSIST_KEY = String(process.env.PERSIST_KEY || 'feiliao:db');
const UPSTASH_URL = String(process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
const UPSTASH_TOKEN = String(process.env.UPSTASH_REDIS_REST_TOKEN || '');
const CF_ACCOUNT = String(process.env.CF_ACCOUNT_ID || '');
const CF_NS = String(process.env.CF_KV_NAMESPACE_ID || '');
const CF_TOKEN = String(process.env.CF_API_TOKEN || '');
const persistProvider = (UPSTASH_URL && UPSTASH_TOKEN) ? 'upstash'
  : (CF_ACCOUNT && CF_NS && CF_TOKEN) ? 'cloudflare-kv' : '';
const PERSIST_SYNC_MS = Math.max(3000, Number(process.env.PERSIST_SYNC_MS) ||
  (persistProvider === 'cloudflare-kv' ? 180000 : 15000));
const persistState = { enabled: !!persistProvider, provider: persistProvider, ready: false,
  rev: 0, dirty: false, syncing: false, lastSync: 0, lastError: '', timer: null,
  instance: crypto.randomBytes(6).toString('hex') };
function persistFetch(url, opts) {
  return Promise.race([fetch(url, opts),
    new Promise((_, rej) => setTimeout(() => rej(new Error('persist timeout')), 15000))]);
}
async function kvGet(key) {
  if (persistProvider === 'upstash') {
    const r = await persistFetch(UPSTASH_URL, { method: 'POST',
      headers: { Authorization: 'Bearer ' + UPSTASH_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify(['GET', key]) });
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || d.error) throw new Error('upstash GET ' + r.status);
    return d.result == null ? null : String(d.result);
  }
  const r = await persistFetch('https://api.cloudflare.com/client/v4/accounts/' + CF_ACCOUNT +
    '/storage/kv/namespaces/' + CF_NS + '/values/' + encodeURIComponent(key),
    { headers: { Authorization: 'Bearer ' + CF_TOKEN } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('cf-kv GET ' + r.status);
  return await r.text();
}
async function kvSet(key, val) {
  if (persistProvider === 'upstash') {
    const r = await persistFetch(UPSTASH_URL, { method: 'POST',
      headers: { Authorization: 'Bearer ' + UPSTASH_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify(['SET', key, val]) });
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || d.error) throw new Error('upstash SET ' + r.status);
    return;
  }
  const r = await persistFetch('https://api.cloudflare.com/client/v4/accounts/' + CF_ACCOUNT +
    '/storage/kv/namespaces/' + CF_NS + '/values/' + encodeURIComponent(key),
    { method: 'PUT', headers: { Authorization: 'Bearer ' + CF_TOKEN }, body: val });
  if (!r.ok) throw new Error('cf-kv PUT ' + r.status);
}
// 冲突合并：部署时新旧实例短暂重叠，两边都有新数据时按集合并集，不整包覆盖。
function mergeDb(local, remote) {
  const out = Object.assign({}, remote, local);
  const unionBy = (a, b, keyFn) => { const m = new Map();
    (b || []).forEach(x => { if (x) m.set(keyFn(x), x); });
    (a || []).forEach(x => { if (x) m.set(keyFn(x), x); });
    return Array.from(m.values()); };
  out.accounts = Object.assign({}, remote.accounts || {}, local.accounts || {});
  out.users = Object.assign({}, remote.users || {}, local.users || {});
  out.sessions = Object.assign({}, remote.sessions || {}, local.sessions || {});
  out.media = Object.assign({}, remote.media || {}, local.media || {});
  out.videoMeta = Object.assign({}, remote.videoMeta || {}, local.videoMeta || {});
  out.gameScores = Object.assign({}, remote.gameScores || {}, local.gameScores || {});
  out.messages = unionBy(local.messages, remote.messages, m => m.id + '|' + m.ts)
    .sort((x, y) => x.ts - y.ts).slice(-2000);
  out.moments = unionBy(local.moments, remote.moments, m => m.id).sort((x, y) => y.ts - x.ts);
  out.videos = unionBy(local.videos, remote.videos, v => v.id);
  out.rooms = unionBy(local.rooms, remote.rooms, r => r.id);
  out.friendRequests = unionBy(local.friendRequests, remote.friendRequests,
    f => f.id || (f.from + '>' + f.to + '|' + f.ts));
  out.banned = Array.from(new Set([].concat(remote.banned || [], local.banned || [])));
  return out;
}
async function persistPull() {
  const metaRaw = await kvGet(PERSIST_KEY + ':meta');
  if (!metaRaw) return null;
  const meta = JSON.parse(metaRaw);
  const parts = await Promise.all(Array.from({ length: meta.chunks }, (_, i) =>
    kvGet(PERSIST_KEY + ':' + meta.gen + ':' + i)));
  if (parts.some(p => p == null)) throw new Error('persist chunk missing');
  const b64 = parts.join('');
  const sha = crypto.createHash('sha256').update(b64).digest('hex');
  if (meta.sha && sha !== meta.sha) throw new Error('persist checksum mismatch');
  const data = JSON.parse(zlib.gunzipSync(Buffer.from(b64, 'base64')).toString('utf8'));
  return { meta, data };
}
async function persistPush() {
  const b64 = zlib.gzipSync(Buffer.from(JSON.stringify(db), 'utf8')).toString('base64');
  const CHUNK = 3500000; // Upstash 单请求上限 10MB，留足余量
  const chunks = Math.max(1, Math.ceil(b64.length / CHUNK));
  const gen = (persistState.rev % 2 === 0) ? 'a' : 'b'; // A/B 双代交替，旧代保留到 meta 翻转，存储有界不累积
  for (let i = 0; i < chunks; i++)
    await kvSet(PERSIST_KEY + ':' + gen + ':' + i, b64.slice(i * CHUNK, (i + 1) * CHUNK));
  const meta = { v: 1, rev: persistState.rev + 1, ts: Date.now(), gen, chunks,
    bytes: b64.length, sha: crypto.createHash('sha256').update(b64).digest('hex'),
    instance: persistState.instance };
  await kvSet(PERSIST_KEY + ':meta', JSON.stringify(meta)); // meta 最后写，读者不会读到半包
  persistState.rev = meta.rev;
  persistState.lastSync = Date.now();
  persistState.lastError = '';
}
async function persistFlush() {
  if (!persistState.enabled || !persistState.ready || persistState.syncing || !persistState.dirty) return;
  persistState.syncing = true; persistState.dirty = false;
  try {
    const metaRaw = await kvGet(PERSIST_KEY + ':meta').catch(() => null);
    const remoteRev = metaRaw ? (JSON.parse(metaRaw).rev || 0) : 0;
    if (remoteRev > persistState.rev) { // 别的实例写过更新的，先合并再推
      const pulled = await persistPull();
      if (pulled) { db = mergeDb(db, pulled.data); normalizeDb(); seedSampleVideos();
        try { fs.writeFileSync(DATA, JSON.stringify(db)); } catch (e) {}
        persistState.rev = pulled.meta.rev; }
    }
    await persistPush();
  } catch (e) {
    persistState.dirty = true;
    persistState.lastError = String(e && e.message || e).slice(0, 200);
    console.log('persist sync failed:', persistState.lastError);
  } finally {
    persistState.syncing = false;
    if (persistState.dirty) schedulePersist();
  }
}
function schedulePersist() {
  if (!persistState.enabled || !persistState.ready || persistState.timer) return;
  const wait = Math.max(1000, persistState.lastSync + PERSIST_SYNC_MS - Date.now());
  persistState.timer = setTimeout(() => { persistState.timer = null; persistFlush(); }, wait);
  if (persistState.timer.unref) persistState.timer.unref();
}
async function persistInit() {
  if (!persistState.enabled) { console.log('persist: disabled (no env)'); return; }
  try {
    const pulled = await persistPull();
    if (pulled) {
      const localEmpty = !Object.keys(db.accounts || {}).length && (db.messages || []).length <= 1;
      db = localEmpty ? pulled.data : mergeDb(db, pulled.data);
      persistState.rev = pulled.meta.rev;
      normalizeDb(); seedSampleVideos();
      try { fs.writeFileSync(DATA, JSON.stringify(db)); } catch (e) {}
      console.log('persist: restored rev ' + persistState.rev + ' from ' + persistProvider +
        ', accounts=' + Object.keys(db.accounts || {}).length);
    } else {
      console.log('persist: remote empty, will seed from local');
      persistState.dirty = true;
    }
    persistState.ready = true;
    if (persistState.dirty) schedulePersist();
  } catch (e) {
    persistState.lastError = String(e && e.message || e).slice(0, 200);
    console.log('persist init failed, retry in 60s:', persistState.lastError);
    setTimeout(persistInit, 60000).unref();
  }
}
if (persistState.enabled) {
  ['SIGTERM', 'SIGINT'].forEach(sig => process.on(sig, () => {
    persistState.dirty = true;
    Promise.race([persistFlush(), new Promise(r => setTimeout(r, 8000))])
      .finally(() => process.exit(0));
  }));
}

function save() { try { fs.writeFileSync(DATA, JSON.stringify(db)); } catch (e) {}
  if (persistState.enabled && persistState.ready) { persistState.dirty = true; schedulePersist(); } }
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

// ===== 音乐：酷我音乐中文曲库（曲库大、DJ多；不要哔哩哔哩、不要英文歌）=====
const musicCache = {};
function isChineseSong(title) {
  const t = String(title || '');
  const cjk = (t.match(/[\u4e00-\u9fff]/g) || []).length;
  const latin = (t.match(/[A-Za-z]/g) || []).length;
  return cjk >= 2 && cjk * 2 >= latin; // 中文为主，纯英文/英文为主过滤
}
function cleanMusicText(t) {
  return String(t || '').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
    .replace(/\\\\u0026/g, '&').replace(/\\u0026/g, '&')
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ').trim();
}
function kuwoField(chunk, name) {
  const m = chunk.match(new RegExp("'" + name + "':'((?:[^'\\\\]|\\\\.)*)'"));
  if (!m) return '';
  return cleanMusicText(m[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\'));
}
function parseKuwoList(txt) {
  const out = [];
  const chunks = String(txt || '').split("'AARTIST':").slice(1);
  for (const c of chunks) {
    const chunk = "'AARTIST':" + c;
    const mid = kuwoField(chunk, 'DC_TARGETID');
    const title = kuwoField(chunk, 'SONGNAME');
    if (!mid || !title) continue;
    out.push({ mid, title, artist: kuwoField(chunk, 'ARTIST'),
      album: kuwoField(chunk, 'ALBUM'),
      duration: Number(kuwoField(chunk, 'DURATION')) || 0,
      albumpic: kuwoField(chunk, 'web_albumpic_short'),
      artistpic: kuwoField(chunk, 'web_artistpic_short') });
  }
  const totalM = String(txt || '').match(/'TOTAL':'(\d+)'/);
  return { list: out, total: totalM ? Number(totalM[1]) : out.length };
}
function normKuwoSong(v, allowDj) {
  if (!v || !v.mid) return null;
  const title = v.title || '';
  const djLike = /dj|舞曲|慢摇|串烧|电音/i.test(title);
  if (!isChineseSong(title + ' ' + (v.artist || '')) && !(allowDj && djLike)) return null;
  if (/伴奏|KTV版|铃声|试听片段|纯音乐版/i.test(title)) return null;
  const dur = v.duration || 0;
  if (dur && (dur < 45 || dur > 1800)) return null;
  const cover = v.albumpic ? 'https://img1.kuwo.cn/star/albumcover/' + v.albumpic
    : (v.artistpic ? 'https://img1.kuwo.cn/star/starheads/' + v.artistpic : '');
  return { id: 'kuwo-' + v.mid, mid: v.mid, title, artist: v.artist || '酷我音乐',
    album: v.album || '', cover,
    preview: '/api/music/stream?id=' + encodeURIComponent(v.mid),
    duration: dur, plays: 0, source: '酷我' };
}
function kuwoGetText(url) {
  return new Promise(resolve => {
    const req = https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
      'Referer': 'https://www.kuwo.cn/' }, timeout: 8000 }, r => {
      let buf = ''; r.on('data', c => { buf += c; if (buf.length > 3e6) req.destroy(); });
      r.on('end', () => resolve(buf));
    });
    req.on('timeout', () => { req.destroy(); resolve(''); });
    req.on('error', () => resolve(''));
  });
}
async function fetchKuwoQuery(q, pn, rn) {
  const url = 'https://search.kuwo.cn/r.s?all=' + encodeURIComponent(q) +
    '&ft=music&itemset=web_2013&client=kt&pn=' + pn + '&rn=' + rn + '&rformat=json&encoding=utf8';
  return parseKuwoList(await kuwoGetText(url));
}
async function fetchMusicSearch(q, pn) {
  pn = Math.max(0, Math.min(50, pn || 0));
  const key = 's|' + q + '|' + pn; const hit = musicCache[key];
  if (hit && Date.now() - hit.ts < 10 * 60 * 1000) return hit.data;
  const allowDj = /dj|舞曲|慢摇|串烧|电音/i.test(q);
  const r = await fetchKuwoQuery(q, pn, 50);
  const seen = new Set(); const songs = [];
  for (const v of r.list) { const song = normKuwoSong(v, allowDj);
    if (song && !seen.has(song.mid)) { seen.add(song.mid); songs.push(song); } }
  const data = { songs, total: r.total, pn };
  if (songs.length) musicCache[key] = { ts: Date.now(), data };
  return songs.length ? data : (hit ? hit.data : data);
}
async function fetchMusicMerged(cacheKey, queries, ttlMs) {
  const hit = musicCache[cacheKey];
  if (hit && Date.now() - hit.ts < ttlMs) return hit.songs;
  const seen = new Set(); let songs = [];
  const results = await Promise.all(queries.map(qq => fetchKuwoQuery(qq, 0, 40)));
  for (const r of results) {
    for (const v of r.list) { const song = normKuwoSong(v, true);
      if (song && !seen.has(song.mid)) { seen.add(song.mid); songs.push(song); } }
  }
  songs = songs.slice(0, 80);
  if (songs.length) musicCache[cacheKey] = { ts: Date.now(), songs };
  return songs.length ? songs : (hit ? hit.songs : []);
}
function fetchMusicHot() {
  return fetchMusicMerged('hot', ['热门歌曲', '华语流行歌曲', '抖音热门歌曲', '2026新歌'], 60 * 60 * 1000);
}
function fetchMusicDj() {
  return fetchMusicMerged('dj', ['DJ舞曲', '车载DJ中文', '中文DJ慢摇', 'DJ串烧中文'], 60 * 60 * 1000);
}
// 酷我直链：服务端解析 anti.s 跳转，302 到酷我CDN，省服务器流量、支持拖动进度
const kuwoStreamCache = {};
function resolveKuwoStream(mid) {
  const hit = kuwoStreamCache[mid];
  if (hit && Date.now() - hit.ts < 20 * 60 * 1000) return Promise.resolve(hit.url);
  return new Promise(resolve => {
    const url = 'http://antiserver.kuwo.cn/anti.s?format=mp3&rid=MUSIC_' + mid + '&type=convert_url&response=res';
    const req = http.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 8000 }, r => {
      r.resume();
      const loc = r.headers.location || '';
      if (loc && /^https:\/\//.test(loc)) {
        kuwoStreamCache[mid] = { ts: Date.now(), url: loc };
        const keys = Object.keys(kuwoStreamCache);
        if (keys.length > 300) keys.slice(0, keys.length - 300).forEach(k => delete kuwoStreamCache[k]);
        return resolve(loc);
      }
      resolve(hit ? hit.url : '');
    });
    req.on('timeout', () => { req.destroy(); resolve(hit ? hit.url : ''); });
    req.on('error', () => resolve(hit ? hit.url : ''));
  });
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
--liq-pill:linear-gradient(165deg,rgba(255,255,255,.98),rgba(242,243,245,.92));--liq-blur:blur(20px) saturate(160%)}
html.liquid[data-theme="dark"]{--liq-bg:rgba(38,38,40,.55);--liq-strong:rgba(44,44,46,.72);--liq-edge:rgba(255,255,255,.22);
--liq-line:rgba(255,255,255,.08);--liq-shadow:0 12px 34px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.28),inset 0 -1px 0 rgba(255,255,255,.06);
--liq-pill:linear-gradient(165deg,rgba(255,255,255,.22),rgba(255,255,255,.13))}
html.liquid body{background:radial-gradient(560px 320px at 115% -5%,rgba(120,160,255,.13),transparent 60%),radial-gradient(520px 340px at -20% 108%,rgba(255,170,190,.10),transparent 60%),var(--bg)}
html.liquid header{background:var(--liq-bg)!important;backdrop-filter:var(--liq-blur)!important;-webkit-backdrop-filter:var(--liq-blur)!important;border-bottom:1px solid var(--liq-line);box-shadow:inset 0 1px 0 var(--liq-edge)}
/* 底部悬浮液态胶囊 */
html.liquid:not(.desktop) #tabbar{position:relative;margin:0 14px calc(10px + env(safe-area-inset-bottom));height:64px;min-height:64px;
padding:5px;border-radius:32px;background:rgba(250,250,252,.58);border:1px solid rgba(255,255,255,.8);overflow:hidden;isolation:isolate;transform:translateZ(0);
backdrop-filter:var(--liq-blur)!important;-webkit-backdrop-filter:var(--liq-blur)!important;box-shadow:var(--liq-shadow)}
html.liquid:not(.desktop) #tabPill{position:absolute;top:5px;bottom:5px;left:0;width:60px;border-radius:27px;background:var(--liq-pill);
border:1px solid rgba(0,0,0,.04);box-shadow:0 4px 16px rgba(30,35,45,.14),0 1px 4px rgba(30,35,45,.08),inset 0 1px 0 rgba(255,255,255,1);
transition:transform .32s cubic-bezier(.25,.8,.3,1);pointer-events:none;z-index:0;will-change:transform;backface-visibility:hidden;-webkit-backface-visibility:hidden}
html.liquid:not(.desktop) #tabPill.no-anim{transition:none!important}
html.liquid:not(.desktop) .tab{position:relative;z-index:1;border-radius:27px;transition:color .25s;color:#8b9099}
html.liquid[data-theme="dark"]:not(.desktop) #tabbar{background:rgba(30,30,33,.58);border-color:rgba(255,255,255,.16)}
html.liquid[data-theme="dark"]:not(.desktop) #tabPill{border-color:rgba(255,255,255,.14);box-shadow:0 4px 16px rgba(0,0,0,.4),inset 0 1px 0 rgba(255,255,255,.35)}
html.liquid[data-theme="dark"]:not(.desktop) .tab{color:#9a9aa2}
html.liquid:not(.desktop) .tab.active::after{content:'';position:absolute;bottom:4px;left:50%;width:4px;height:4px;margin-left:-2px;border-radius:50%;background:#07c160}
html.liquid:not(.desktop) .tab .ti{transition:transform .22s ease-out;will-change:transform;backface-visibility:hidden}
html.liquid:not(.desktop) .tab.active{color:#14171c;background:none;font-weight:600}
html.liquid[data-theme="dark"]:not(.desktop) .tab.active{color:#ffffff}
html.liquid:not(.desktop) .tab.active .ti{transform:scale(1.08) translateY(-1px) translateZ(0)}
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
muAudio.addEventListener('error',()=>{if(muIdx>=0&&muList.length>1&&muErrSkip<5){muErrSkip++;setTimeout(()=>muStep(1),400)}else if(muIdx>=0)alert('这首播放失败，换一首试试')});
return muAudio}
let muTab='rec',muHotCache=[],muQuery='',muPn=0,muTotal=0,muErrSkip=0;
const MU_PLAYLISTS=[['华语流行','华语流行歌曲'],['抖音热歌','抖音热门中文歌'],['经典老歌','经典老歌'],['古风歌曲','古风歌曲'],['伤感情歌','伤感情歌'],['中文摇滚','中文摇滚歌曲'],['民谣','中文民谣歌曲'],['儿歌','中文儿歌'],['广场舞','广场舞歌曲'],['DJ舞曲','DJ舞曲'],['车载DJ','车载DJ中文'],['DJ串烧','DJ串烧中文'],['慢摇DJ','中文DJ慢摇']];
const MU_SINGERS=['周杰伦','林俊杰','邓紫棋','薛之谦','毛不易','李荣浩','张杰','凤凰传奇','刘德华','王菲','陈奕迅','蔡依林'];
function openMusic(){openSubPage('音乐',box=>{
box.innerHTML='<div class="mu-kg-head"><div class="mu-kg-search">🔍<input id="muInp" placeholder="搜中文歌 / 歌手" enterkeyhint="search" onkeydown="if(event.key===\\\'Enter\\\')muSearch()"><span onclick="muSearch()" style="color:#2ca2f9;font-weight:700;cursor:pointer">搜索</span></div>'
+'<div class="mu-kg-tabs">'+[['rec','推荐'],['dj','DJ'],['rank','排行'],['list','歌单'],['singer','歌手']].map(t=>'<div class="mu-kg-tab'+(muTab===t[0]?' on':'')+'" onclick="muSwitchTab(\\''+t[0]+'\\')">'+t[1]+'</div>').join('')+'</div></div>'
+'<div id="muBody"><div class="mu-empty">加载中…</div></div>';
muSwitchTab(muTab||'rec')})}
async function muEnsureHot(){if(muHotCache.length)return muHotCache;const d=await muFetch('/api/music/hot');muHotCache=d.songs||[];return muHotCache}
async function muSwitchTab(t){muTab=t;document.querySelectorAll('.mu-kg-tab').forEach((el,i)=>el.classList.toggle('on',['rec','dj','rank','list','singer'][i]===t));
const body=document.getElementById('muBody');if(!body)return;
if(t==='list'){body.innerHTML='<div class="mu-sec">精选歌单</div><div class="mu-grid">'+MU_PLAYLISTS.map((x,i)=>'<div class="mu-gcard" onclick="muSearchQ(\\''+x[1]+'\\')"><div class="mu-gcover">'+['🎧','🎤','🎸','🌸','💔','🤘','🍃','🧸','💃','🔊','🚗','🎛️','🌙'][i]+'</div><p>'+x[0]+'</p></div>').join('')+'</div>';return}
if(t==='singer'){body.innerHTML='<div class="mu-sec">热门歌手</div><div class="mu-grid">'+MU_SINGERS.map(x=>'<div class="mu-gcard" onclick="muSearchQ(\\''+x+'\\')"><div class="mu-gcover" style="border-radius:50%">'+x[0]+'</div><p style="text-align:center">'+x+'</p></div>').join('')+'</div>';return}
body.innerHTML='<div class="mu-empty">加载中…</div>';
if(t==='dj'){try{const d=await muFetch('/api/music/dj');muList=d.songs||[];muIdx=-1;muMode='dj';
if(!muList.length){body.innerHTML='<div class="mu-empty">DJ加载失败<br>检查网络后重新进入</div>';return}
body.innerHTML='<div class="mu-sec">🔊 DJ专区</div><div class="mu-banner">'+[['DJ舞曲','🔊'],['车载DJ中文','🚗'],['DJ串烧中文','🎛️'],['中文DJ慢摇','🌙'],['抖音DJ','📱'],['酒吧DJ','🍸']].map(x=>'<div class="mu-card" onclick="muSearchQ(\\''+x[0]+'\\')"><div class="mu-gcover" style="height:90px;display:flex;align-items:center;justify-content:center;font-size:40px">'+x[1]+'</div><span>'+x[0]+'</span></div>').join('')+'</div>'
+'<div class="mu-sec">🔥 热门DJ</div><div class="mu-list" id="muListBox"></div>';muRender()}catch(e){body.innerHTML='<div class="mu-empty">DJ加载失败，稍后再试</div>'}return}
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
+'<div class="mu-play">'+(i===muIdx&&muAudio&&!muAudio.paused?'❚❚':'▶')+'</div></div>').join('')+(muMode==='search'&&muList.length>=20?'<div class="mu-empty" style="cursor:pointer;color:#2ca2f9;font-weight:700" onclick="muLoadMore()">加载更多（共约'+muTotal+'首）</div>':'')}
async function muFetch(path){const r=await fetch(path,{headers:{Authorization:'Bearer '+token}});return r.json()}
async function muLoadHot(){muSwitchTab('rec')}
async function muSearch(){const inp=document.getElementById('muInp');const q=inp?inp.value.trim():'';
if(!q){muSwitchTab('rec');return}
muQuery=q;muPn=0;
const body=document.getElementById('muBody');if(body)body.innerHTML='<div class="mu-sec">搜索「'+esc(q)+'」</div><div class="mu-list" id="muListBox"><div class="mu-empty">搜索中…</div></div>';
try{const d=await muFetch('/api/music/search?q='+encodeURIComponent(q));muMode='search';
muList=d.songs||[];muTotal=d.total||muList.length;muIdx=-1;muRender()}
catch(e){const b=document.getElementById('muListBox');if(b)b.innerHTML='<div class="mu-empty">搜索失败，稍后再试</div>'}}
async function muLoadMore(){if(!muQuery)return;muPn++;
try{const d=await muFetch('/api/music/search?q='+encodeURIComponent(muQuery)+'&pn='+muPn);
const seen={};muList.forEach(x=>seen[x.id]=1);
(d.songs||[]).forEach(x=>{if(!seen[x.id])muList.push(x)});muRender()}
catch(e){alert('加载失败，稍后再试')}}
function muPlay(i){const s=muList[i];if(!s)return;const a=muEnsureAudio();
if(i===muIdx&&a.src){muToggle();return}
muIdx=i;muErrSkip=0;a.src=s.preview+(s.preview.indexOf('/api/')===0?('&token='+encodeURIComponent(token)):'');a.play().catch(()=>alert('播放失败，点一下播放键再试'));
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
document.getElementById('muBarSub').textContent=s.artist+(s.duration?' · '+muFmt(s.duration):'')+' · 酷我';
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
const act=bar.querySelector('.tab.active');if(!act||!act.offsetWidth){pill.style.display='none';return}
const first=pill.style.display!=='block';
if(first)pill.classList.add('no-anim');
pill.style.display='block';
if(pill.style.width!==act.offsetWidth+'px')pill.style.width=act.offsetWidth+'px';
pill.style.transform='translate3d('+act.offsetLeft+'px,0,0)';
if(first)requestAnimationFrame(()=>requestAnimationFrame(()=>pill.classList.remove('no-anim')))}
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
+'</div>'
+'<div class="wx-group">'
+wxRow(ICO.service,'#07c160','隐私',"openPrivacy()")
+wxRow(ICO.emoji,'#fa9d3b','关于飞聊',"openAbout()",'版本 1.1.5')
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
box.innerHTML='<div class="sub-empty"><div class="big">✈️</div><b style="font-size:20px;color:var(--text)">飞聊</b><br>版本 1.1.5<br><br>'
+'<a href="/privacy" target="_blank" style="color:#576b95;text-decoration:none">隐私政策</a> · '
+'<a href="/terms" target="_blank" style="color:#576b95;text-decoration:none">服务条款</a><br><br>'
+'<button style="padding:12px 26px" onclick="checkUpdate()">检查更新</button><br><br>'
+'<button style="padding:12px 26px;background:#576b95" onclick="openAdmin()">管理员后台</button></div>'})}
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

const APP_VERSION = { versionCode: 16, versionName: '1.1.5', apkUrl: 'https://lh8.cc.cd/feiliao.apk',
  notes: '音乐换酷我大曲库+DJ专区，液态栏更清爽，设置精简' };

// 官网介绍页（www.lh8.cc.cd），聊天首页 lh8.cc.cd 不动
const HOME_HTML = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>飞聊 - 让沟通更简单</title>
<link rel="icon" href="https://lh8.cc.cd/icon-192.png">
<style>
*{margin:0;padding:0;box-sizing:border-box;font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif}
body{background:#f7f7f7;color:#191919}
nav{position:sticky;top:0;background:rgba(255,255,255,.9);backdrop-filter:blur(12px);display:flex;align-items:center;gap:10px;padding:14px 6vw;border-bottom:1px solid #eee;z-index:9}
nav img{width:34px;height:34px;border-radius:9px}
nav b{font-size:20px}
nav .sp{flex:1}
nav a{color:#576b95;text-decoration:none;font-size:15px;margin-left:22px}
.hero{display:flex;flex-wrap:wrap;align-items:center;gap:40px;padding:64px 6vw 72px;background:linear-gradient(180deg,#fff,#eef7f0)}
.hero .txt{flex:1;min-width:280px}
.hero h1{font-size:52px;letter-spacing:2px}
.hero p{margin:18px 0 30px;font-size:18px;color:#666;line-height:1.7}
.btns{display:flex;flex-wrap:wrap;gap:14px}
.btn{display:inline-block;padding:14px 30px;border-radius:10px;font-size:17px;text-decoration:none}
.btn.green{background:#07c160;color:#fff}
.btn.white{background:#fff;color:#07c160;border:1px solid #07c160}
.ver{margin-top:14px;color:#999;font-size:13px}
.phone{width:280px;height:560px;background:#ededed;border-radius:38px;border:10px solid #191919;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.18);margin:0 auto}
.phone .bar{background:#f7f7f7;padding:16px;text-align:center;font-weight:600;border-bottom:1px solid #ddd}
.msg{margin:16px;padding:10px 14px;border-radius:8px;background:#fff;max-width:75%;font-size:15px;line-height:1.5}
.msg.me{margin-left:auto;background:#95ec69}
.phone .tabs{position:relative;top:150px;background:#f7f7f7;border-top:1px solid #ddd;display:flex;justify-content:space-around;padding:12px 0;font-size:13px;color:#666}
.phone .tabs b{color:#07c160}
.feats{padding:56px 6vw}
.feats h2{text-align:center;font-size:30px;margin-bottom:36px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:18px}
.card{background:#fff;border-radius:16px;padding:28px 22px;text-align:center}
.card .ic{font-size:38px}
.card h3{margin:14px 0 8px;font-size:18px}
.card p{color:#888;font-size:14px;line-height:1.6}
footer{text-align:center;color:#999;font-size:13px;padding:36px 6vw 48px;line-height:2}
footer a{color:#576b95;text-decoration:none}
@media(max-width:640px){.hero h1{font-size:40px}nav a{margin-left:14px}}
</style></head><body>
<nav><img src="https://lh8.cc.cd/icon-192.png" alt="飞聊"><b>飞聊</b><div class="sp"></div>
<a href="#features">功能</a><a href="https://lh8.cc.cd">网页版</a><a href="https://lh8.cc.cd/feiliao.apk">下载</a></nav>
<section class="hero">
<div class="txt">
<h1>飞聊</h1>
<p>聊天、朋友圈、视频号、音乐、游戏，一个就够了。<br>手机和电脑都能用，消息实时同步。</p>
<div class="btns">
<a class="btn green" href="https://lh8.cc.cd/feiliao.apk">⬇ 下载安卓版</a>
<a class="btn white" href="https://github.com/nkljp520/chat-site/releases/latest/download/feiliao-pc.zip">⬇ 下载电脑版</a>
<a class="btn white" href="https://lh8.cc.cd">打开网页版</a>
</div>
<div class="ver">安卓版 v${APP_VERSION.versionName} · 免费下载 · 电脑版免安装，解压双击 飞聊.exe</div>
</div>
<div class="phone">
<div class="bar">飞聊</div>
<div class="msg">在吗？新版飞聊上线了 🎉</div>
<div class="msg me">在的，视频号和音乐都有了</div>
<div class="msg">还能一起打游戏，来一局？</div>
<div class="msg me">来！</div>
<div class="tabs"><b>💬 消息</b><span>👥 通讯录</span><span>🧭 发现</span><span>👤 我</span></div>
</div>
</section>
<section class="feats" id="features"><h2>不止是聊天</h2><div class="grid">
<div class="card"><div class="ic">💬</div><h3>聊天</h3><p>私聊、群聊、语音、图片、文件，消息秒到</p></div>
<div class="card"><div class="ic">📞</div><h3>语音视频通话</h3><p>一对一语音、视频通话，清晰流畅</p></div>
<div class="card"><div class="ic">🌅</div><h3>朋友圈</h3><p>发照片、点赞、评论，和朋友分享生活</p></div>
<div class="card"><div class="ic">🎬</div><h3>视频号</h3><p>刷视频、看直播，进来就有声音</p></div>
<div class="card"><div class="ic">🎵</div><h3>音乐</h3><p>中文好歌随便听，边聊边放</p></div>
<div class="card"><div class="ic">🎮</div><h3>游戏</h3><p>20 款小游戏，飞聊账号一键登录上榜</p></div>
</div></section>
<footer>
<a href="https://lh8.cc.cd/privacy">隐私政策</a> · <a href="https://lh8.cc.cd/terms">服务条款</a><br>
飞聊 © 2026 · lh8.cc.cd
</footer>
</body></html>`;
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
      serverTime: new Date(now).toISOString(), uptimeSec: Math.floor(process.uptime()),
      persist: { enabled: persistState.enabled, provider: persistState.provider,
        ready: persistState.ready, rev: persistState.rev,
        lastSync: persistState.lastSync || null, error: persistState.lastError || '' } },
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

// ===== Telegram 机器人（webhook 模式，跑在飞聊服务器内，永不掉线）=====
// token 只从环境变量 TELEGRAM_BOT_TOKEN 读，绝不写进代码。
// 可选环境变量：TELEGRAM_ADMIN_ID（管理员 Telegram 数字ID，Render 数据重置后靠它恢复绑定）、
// TELEGRAM_BIND_CODE（/admin 绑定码）、TELEGRAM_WEBHOOK_SECRET（不设则由 token 派生）、
// TELEGRAM_WEBHOOK_BASE（默认 https://lh8.cc.cd）、TELEGRAM_API_BASE（默认 https://api.telegram.org，测试用）。
const TG_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
const TG_API_BASE = String(process.env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/+$/, '');
const TG_WEBHOOK_BASE = String(process.env.TELEGRAM_WEBHOOK_BASE || 'https://lh8.cc.cd').replace(/\/+$/, '');
const TG_SECRET = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim() ||
  (TG_TOKEN ? crypto.createHash('sha256').update('feiliao-tg-webhook:' + TG_TOKEN).digest('hex').slice(0, 40) : '');
const TG_BIND_CODE = String(process.env.TELEGRAM_BIND_CODE || '').trim();
if (typeof db.telegramAdminId !== 'number' || !db.telegramAdminId) {
  const seedAdmin = parseInt(process.env.TELEGRAM_ADMIN_ID || '', 10);
  db.telegramAdminId = seedAdmin > 0 ? seedAdmin : null;
}
const TG_MENU = { inline_keyboard: [
  [{ text: '📊 飞聊状态', callback_data: 'status' }, { text: '🏆 游戏排行榜', callback_data: 'rank' }],
  [{ text: '🔄 刷新', callback_data: 'refresh' }, { text: '❓ 帮助', callback_data: 'help' }],
  [{ text: '🖥 服务器', callback_data: 'server' }, { text: '🚀 打开飞聊', url: 'https://lh8.cc.cd' }],
  [{ text: '🔴 关闭服务器', callback_data: 'close_site' }, { text: '🟢 打开服务器', callback_data: 'open_site' }],
  [{ text: '🛠 管理后台', url: 'https://admin.lh8.cc.cd' }] ] };
function tgCall(method, payload) {
  return new Promise(resolve => {
    if (!TG_TOKEN) return resolve(null);
    let u; try { u = new URL(TG_API_BASE + '/bot' + TG_TOKEN + '/' + method); } catch (e) { return resolve(null); }
    const data = Buffer.from(JSON.stringify(payload || {}));
    const lib = u.protocol === 'http:' ? http : https;
    const req = lib.request(u, { method: 'POST', timeout: 15000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': data.length } }, r => {
      let buf = ''; r.on('data', c => { buf += c; if (buf.length > 1e6) req.destroy(); });
      r.on('end', () => { try { resolve(JSON.parse(buf)); } catch (e) { resolve(null); } });
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
    req.end(data);
  });
}
function tgFmtUptime(sec) { sec = Math.floor(sec || 0);
  const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
  return (d ? d + '天' : '') + (h ? h + '小时' : '') + m + '分钟'; }
function tgStatusText() {
  const s = publicStats(), c = s.counts, site = s.site, ver = s.appVersion;
  const latest = s.latestUsers.map(u => u.nick).filter(Boolean).join('、') || '暂无';
  return ['🟢 飞聊运行正常' + (site.maintenance ? '（维护模式）' : ''),
    '👥 在线人数：' + c.online,
    '🧑 注册用户：' + c.users + '（今日 +' + c.todayRegister + '）',
    '💬 今日消息：' + c.todayMessages + '（总 ' + c.messages + '）',
    '👨‍👩‍👧 群聊：' + c.rooms + '　🌅 朋友圈：' + c.moments,
    '🎬 视频号作品：' + c.videos + '（预置 ' + c.videoSeeds + '）',
    '🆕 最新用户：' + latest,
    '📱 APP 版本：v' + ver.versionName,
    '⏱ 服务器已运行：' + tgFmtUptime(site.uptimeSec),
    '🌐 站点：https://lh8.cc.cd',
    '🛠 后台：https://admin.lh8.cc.cd'].join('\n');
}
function tgRankText() {
  const lb = publicStats().leaderboard, overall = lb.overallTop || [], games = lb.gameTop || [];
  if (!overall.length && !games.length) return '🏆 还没有游戏分数，去飞聊发现页「游戏」玩一局吧！';
  const medals = ['🥇', '🥈', '🥉'], lines = ['🏆 游戏排行榜（总分）'];
  overall.slice(0, 10).forEach((u, i) => lines.push(
    (i < 3 ? medals[i] : (i + 1) + '.') + ' ' + u.nick + ' — ' + u.totalScore + ' 分（' + u.games + ' 个游戏）'));
  if (games.length) { lines.push('', '🎮 各游戏冠军');
    games.forEach(g => { const top = (g.top || [])[0] || {};
      lines.push('· ' + (g.name || g.game) + '：' + (top.nick || '') + ' ' + (top.score || 0) + ' 分'); }); }
  return lines.join('\n');
}
function tgHelpText() {
  return '🤖 飞聊助手\n/status — 飞聊状态（在线/注册/消息/群聊/朋友圈/视频号/版本）\n' +
    '/rank — 游戏排行榜\n/server — 服务器状态\n/close — 关闭服务器/关站（仅管理员）\n' +
    '/open — 打开服务器/开站（仅管理员）\n/help — 帮助\n也可以点下面按钮。';
}
function tgServerText() {
  const s = publicStats(), site = s.site, ver = s.appVersion;
  const mem = Math.round(process.memoryUsage().rss / 1048576);
  const lines = ['🖥 服务器状态',
    'Render 服务：🟢 Live 正常（机器人就跑在飞聊服务器里）',
    '管理后台：https://admin.lh8.cc.cd',
    '⏱ 本次运行时长：' + tgFmtUptime(site.uptimeSec) + '（部署/重启后重新计）',
    '🚧 维护模式：' + (site.maintenance ? '🔴 已关闭网站' : '🟢 网站打开中'),
    '📱 APP 版本：v' + ver.versionName + '（versionCode ' + ver.versionCode + '）',
    '💾 内存：当前进程约 ' + mem + 'MB / Render 免费版 512MB，每月 5GB 流量、750 小时；实时用量要登录 Render 后台看。'];
  const today = Date.now();
  [['lh8.cc.cd', '2027-12-23'], ['l8888.dpdns.org', '2027-12-24']].forEach(([name, exp]) => {
    const days = Math.ceil((Date.parse(exp + 'T00:00:00+08:00') - today) / 86400000);
    lines.push('🌐 域名 ' + name + '：' + exp + ' 到期，还剩 ' + days + ' 天'); });
  return lines.join('\n');
}
function tgIsAdmin(userId) { return !!db.telegramAdminId && userId === db.telegramAdminId; }
function tgBindAdmin(userId, code) {
  if (db.telegramAdminId)
    return tgIsAdmin(userId) ? '管理员已绑定。' : '⛔ 管理员已绑定，你没有权限。';
  if (!TG_BIND_CODE) return '还没设绑定码。请在 Render 环境变量设 TELEGRAM_ADMIN_ID（你的数字ID）或 TELEGRAM_BIND_CODE。';
  if (!code || code.toUpperCase() !== TG_BIND_CODE.toUpperCase()) return '⛔ 绑定码不对。';
  db.telegramAdminId = userId; save();
  return '✅ 管理员绑定成功，以后只有你能关闭/打开网站。';
}
function tgSiteToggle(userId, on) {
  if (!db.telegramAdminId) return '还没绑定管理员。先发 /admin 绑定码 绑定（绑定码问豆包）。';
  if (!tgIsAdmin(userId)) return '⛔ 只有管理员能关闭/打开网站。';
  db.settings.maintenance = on === true; save();
  publicStatsCache = { ts: 0, data: null };
  return db.settings.maintenance
    ? '🔴 服务器已关闭（维护模式关站：普通用户进不去，后台还能进；Render免费版不能真关机）。'
    : '🟢 服务器已打开，网站恢复正常。';
}
function tgReply(chat, text) { return tgCall('sendMessage', { chat_id: chat, text, reply_markup: TG_MENU }); }
function tgHandleText(chat, text, userId) {
  text = String(text || '').trim();
  const parts = text.split(/\s+/).filter(Boolean);
  const cmd = parts.length ? parts[0].split('@')[0].toLowerCase() : '';
  if (cmd === '/admin') return tgReply(chat, tgBindAdmin(userId, parts[1] || ''));
  if (cmd === '/close' || cmd === '/serveroff' || text === '关闭网站' || text === '关闭服务器')
    return tgReply(chat, tgSiteToggle(userId, true));
  if (cmd === '/open' || cmd === '/serveron' || text === '打开网站' || text === '打开服务器')
    return tgReply(chat, tgSiteToggle(userId, false));
  if (cmd === '/server' || text === '服务器') return tgReply(chat, tgServerText());
  if (cmd === '/start' || cmd === '/status' || cmd === '/feiliao' || text.includes('飞聊') || text.includes('状态'))
    return tgReply(chat, tgStatusText());
  if (cmd === '/rank' || text.includes('排行')) return tgReply(chat, tgRankText());
  if (cmd === '/help' || text.includes('帮助')) return tgReply(chat, tgHelpText());
  return tgReply(chat, '发 /status 查看飞聊，或点下面按钮。');
}
const tgSeenUpdates = new Set();
async function tgHandleUpdate(u) {
  if (!u || typeof u !== 'object') return;
  if (u.update_id != null) { // Telegram 重试去重，避免重复执行
    if (tgSeenUpdates.has(u.update_id)) return;
    tgSeenUpdates.add(u.update_id);
    if (tgSeenUpdates.size > 500) tgSeenUpdates.delete(tgSeenUpdates.values().next().value);
  }
  const cq = u.callback_query;
  if (cq) {
    const chat = cq.message && cq.message.chat && cq.message.chat.id;
    const userId = cq.from && cq.from.id, data = cq.data || '';
    tgCall('answerCallbackQuery', { callback_query_id: cq.id });
    if (!chat) return;
    if (data === 'close_site') return tgReply(chat, tgSiteToggle(userId, true));
    if (data === 'open_site') return tgReply(chat, tgSiteToggle(userId, false));
    if (data === 'server') return tgReply(chat, tgServerText());
    if (data === 'rank') return tgReply(chat, tgRankText());
    if (data === 'help') return tgReply(chat, tgHelpText());
    return tgReply(chat, tgStatusText()); // status / refresh
  }
  const msg = u.message || {};
  const chat = msg.chat && msg.chat.id;
  if (chat) return tgHandleText(chat, msg.text || '', msg.from && msg.from.id);
}
async function tgInit(attempt) {
  if (!TG_TOKEN) { console.log('Telegram 机器人未启用：没设 TELEGRAM_BOT_TOKEN'); return; }
  const url = TG_WEBHOOK_BASE + '/api/telegram/webhook/' + TG_SECRET;
  const r = await tgCall('setWebhook', { url, secret_token: TG_SECRET,
    allowed_updates: ['message', 'callback_query'], drop_pending_updates: false });
  if (r && r.ok) {
    console.log('Telegram webhook 已设置，机器人跑在飞聊服务器内');
    tgCall('setMyCommands', { commands: [
      { command: 'status', description: '飞聊状态' },
      { command: 'rank', description: '游戏排行榜' },
      { command: 'server', description: '服务器状态' },
      { command: 'close', description: '关闭网站（仅管理员）' },
      { command: 'open', description: '打开网站（仅管理员）' },
      { command: 'help', description: '帮助' }] });
  } else if ((attempt || 0) < 3) {
    console.log('Telegram setWebhook 失败，10秒后重试');
    setTimeout(() => tgInit((attempt || 0) + 1), 10000);
  } else console.log('Telegram setWebhook 多次失败，检查 TELEGRAM_BOT_TOKEN');
}
setTimeout(() => tgInit(0), 1500);

const server = http.createServer((req, res) => {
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
  if ((url === '/' || url === '/index.html') && host.startsWith('www.')) { return sendHtml(req, res, HOME_HTML); }
  if (url === '/' || url === '/index.html') { return sendHtml(req, res, HTML); }
  if (url === '/privacy' || url === '/privacy.html') { return sendHtml(req, res, PRIVACY_HTML); }
  if (url === '/terms' || url === '/terms.html') { return sendHtml(req, res, TERMS_HTML); }
  if (url === '/.well-known/assetlinks.json') { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
    return res.end(JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: 'cd.cc.lh8.feiliao',
        sha256_cert_fingerprints: ['D6:2E:58:C4:5D:97:40:82:F5:C2:B0:89:CC:00:C8:82:CB:52:31:25:13:95:21:0B:18:00:C5:F1:91:5A:3E:A7'] } }])); }
  if (url === '/api/app-version') return json(res, 200, APP_VERSION);
  if (url.startsWith('/api/telegram/webhook/') && req.method === 'POST') {
    if (!TG_TOKEN || !TG_SECRET) return json(res, 404, { error: 'not found' });
    if (!rateLimit('tg-webhook|' + ipOf(req), 600, 60 * 1000)) return json(res, 429, { error: '太频繁了' });
    const givenPath = url.slice('/api/telegram/webhook/'.length);
    const givenHead = String(req.headers['x-telegram-bot-api-secret-token'] || '');
    const eq = (a, b) => { const ba = Buffer.from(String(a)), bb = Buffer.from(String(b));
      return ba.length === bb.length && crypto.timingSafeEqual(ba, bb); };
    if (!eq(givenPath, TG_SECRET) || (givenHead && !eq(givenHead, TG_SECRET)))
      return json(res, 401, { error: '无权限' });
    return body(req, d => { json(res, 200, { ok: true });
      tgHandleUpdate(d).catch(() => {}); }); }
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
  if (url === '/api/music/dj' && req.method === 'GET') { const acc = requireAuth(req, res); if (!acc) return;
    if (!rateLimit('music|' + acc.username, 60, 60 * 1000))
      return json(res, 429, { error: '请求太频繁了，稍后再试' });
    return fetchMusicDj().then(songs => json(res, 200, { ok: songs.length > 0, songs })); }
  if (url === '/api/music/search' && req.method === 'GET') { const acc = requireAuth(req, res); if (!acc) return;
    const q = String(u.searchParams.get('q') || '').trim().slice(0, 60);
    if (!q) return json(res, 400, { error: '输入歌名或歌手再搜' });
    if (!rateLimit('music|' + acc.username, 60, 60 * 1000))
      return json(res, 429, { error: '搜得太频繁了，稍后再试' });
    const pn = Math.max(0, Math.min(50, parseInt(u.searchParams.get('pn')) || 0));
    return fetchMusicSearch(q, pn).then(d => json(res, 200, { ok: d.songs.length > 0, songs: d.songs, total: d.total, pn: d.pn })); }
  if (url === '/api/music/stream' && req.method === 'GET') {
    if (!req.headers.authorization && u.searchParams.get('token'))
      req.headers.authorization = 'Bearer ' + u.searchParams.get('token');
    const acc = requireAuth(req, res); if (!acc) return;
    const mid = String(u.searchParams.get('id') || '');
    if (!/^\d{1,15}$/.test(mid)) return json(res, 400, { error: '歌曲ID不对' });
    if (!rateLimit('musicstream|' + acc.username, 300, 60 * 1000))
      return json(res, 429, { error: '请求太频繁了，稍后再试' });
    return resolveKuwoStream(mid).then(loc => {
      if (!loc) { res.writeHead(502); return res.end('no stream'); }
      res.writeHead(302, { Location: loc, 'Cache-Control': 'no-store' });
      res.end();
    });
  }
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
});
// 先拉远程数据再开门（最多等 8 秒，拉不到也先开，后台继续重试合并）
Promise.race([persistInit(), new Promise(r => setTimeout(r, 8000))])
  .finally(() => server.listen(PORT, () => console.log('飞聊 running on port ' + PORT)));

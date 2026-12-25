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

const APP_VERSION = { versionCode: 15, versionName: '1.1.4', apkUrl: 'https://lh8.cc.cd/feiliao.apk',
  notes: '纸飞机机器人搬到飞聊服务器，永不掉线' };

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
});
// 先拉远程数据再开门（最多等 8 秒，拉不到也先开，后台继续重试合并）
Promise.race([persistInit(), new Promise(r => setTimeout(r, 8000))])
  .finally(() => server.listen(PORT, () => console.log('飞聊 running on port ' + PORT)));

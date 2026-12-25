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
<link rel="manifest" href="/manifest.json"><link rel="dns-prefetch" href="https://api.qrserver.com">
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
if('serviceWorker' in navigator){navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).catch(()=>{})}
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
  if (body.length > 1024 && ae.includes('br')) {
    const br = zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } });
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': 'br', 'Content-Length': br.length, 'Vary': 'Accept-Encoding', 'Cache-Control': 'no-store' });
    return res.end(br); }
  if (body.length > 1024 && ae.includes('gzip')) {
    const gz = zlib.gzipSync(body);
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': 'gzip', 'Content-Length': gz.length, 'Vary': 'Accept-Encoding', 'Cache-Control': 'no-store' });
    return res.end(gz); }
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(body); }
const htmlCache = {};
const HTML_CACHE = 'public, max-age=60, stale-while-revalidate=600';
function sendHtml(req, res, html) {
  let c = htmlCache[html.length];
  if (!c || c.html !== html) { c = { html, gz: zlib.gzipSync(html, { level: 9 }),
    br: zlib.brotliCompressSync(html, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }),
    etag: '"' + crypto.createHash('sha1').update(html).digest('hex').slice(0, 16) + '"' };
    htmlCache[html.length] = c; }
  if (req.headers['if-none-match'] === c.etag) { res.writeHead(304, { 'ETag': c.etag, 'Cache-Control': HTML_CACHE }); return res.end(); }
  const ae = String(req.headers['accept-encoding'] || '');
  if (ae.includes('br')) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8',
    'Content-Encoding': 'br', 'Content-Length': c.br.length, 'ETag': c.etag,
    'Cache-Control': HTML_CACHE, 'Vary': 'Accept-Encoding' }); return res.end(c.br); }
  if (ae.includes('gzip')) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8',
    'Content-Encoding': 'gzip', 'Content-Length': c.gz.length, 'ETag': c.etag,
    'Cache-Control': HTML_CACHE, 'Vary': 'Accept-Encoding' }); return res.end(c.gz); }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'ETag': c.etag, 'Cache-Control': HTML_CACHE });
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

const APP_VERSION = { versionCode: 17, versionName: '1.1.6', apkUrl: 'https://lh8.cc.cd/feiliao.apk',
  notes: '打开更快：页面压缩+缓存，二次打开秒开' };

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
const SW_JS = "const C='feiliao-v2';"
  + "self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(['/','/manifest.json','/icon-192.png','/icon-512.png'])).then(()=>self.skipWaiting()))});"
  + "self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});"
  + "self.addEventListener('fetch',e=>{const u=new URL(e.request.url);"
  + "if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/')||u.pathname.startsWith('/auth/')||u.pathname==='/sw.js'||u.pathname==='/feiliao.apk')return;"
  + "const shell=u.pathname==='/'||u.pathname==='/index.html'||u.pathname==='/manifest.json'||u.pathname.startsWith('/icon-');"
  + "if(shell){e.respondWith(caches.open(C).then(async c=>{const hit=await c.match(e.request,{ignoreSearch:true});"
  + "const net=fetch(e.request).then(r=>{if(r.ok)c.put(e.request,r.clone());return r}).catch(()=>hit);"
  + "return hit||net})) ;return}"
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

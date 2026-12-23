// 聊天小站 - 零依赖 Node 服务器（部署到 Altare 用）
const http = require('http');
const fs = require('fs');
const path = require('path');
const PORT = process.env.PORT || 3000;
const DATA = path.join(__dirname, 'data.json');
let db = { messages: [], announcement: '', banned: [], adminPassword: 'lp888' };
try { db = Object.assign(db, JSON.parse(fs.readFileSync(DATA, 'utf8'))); } catch (e) {}
if (!db.messages.length) db.messages.push({ id: 1, nick: '豆包', text: '欢迎来到聊天小站，在这里随便聊。', ts: Date.now() });
function save() { fs.writeFileSync(DATA, JSON.stringify(db)); }
save();
const HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>聊天小站</title><style>
*{box-sizing:border-box}body{margin:0;font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;background:#ededed;height:100dvh;display:flex;flex-direction:column}
header{background:#f7f7f7;padding:10px 14px;border-bottom:1px solid #ddd;display:flex;align-items:center;gap:10px}
header b{font-size:17px;flex:1}.stats{color:#888;font-size:12px}
button{border:0;border-radius:8px;padding:7px 12px;background:#07c160;color:#fff;font-size:14px;cursor:pointer}
button.ghost{background:#fff;color:#333;border:1px solid #ccc}
#announce{display:none;background:#fff8e1;color:#8a6d00;padding:8px 14px;font-size:13px}
#msgs{flex:1;overflow-y:auto;padding:14px}
.row{display:flex;gap:8px;margin:10px 0}.row.me{flex-direction:row-reverse}
.av{width:36px;height:36px;border-radius:6px;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;flex:none}
.bub{max-width:72%;background:#fff;padding:9px 12px;border-radius:8px;word-break:break-word}
.me .bub{background:#95ec69}.meta{font-size:11px;color:#999;margin-bottom:3px}.me .meta{text-align:right}
.del{color:#bbb;font-size:11px;cursor:pointer;margin-left:6px}
footer{background:#f7f7f7;border-top:1px solid #ddd;padding:8px}
.emo{display:flex;gap:4px;margin-bottom:6px}.emo span{cursor:pointer;font-size:20px}
.bar{display:flex;gap:8px}.bar input{flex:1;border:1px solid #ccc;border-radius:8px;padding:10px;font-size:16px}
#nickBox{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:9}
.card{background:#fff;border-radius:14px;padding:24px;width:86%;max-width:340px;text-align:center}
.card input{width:100%;padding:11px;border:1px solid #ccc;border-radius:8px;font-size:16px;margin:14px 0}
#admin{display:none;position:fixed;inset:0;background:#fff;z-index:10;overflow-y:auto;padding:16px}
#admin table{width:100%;border-collapse:collapse;font-size:13px}#admin td,#admin th{border-bottom:1px solid #eee;padding:7px;text-align:left}
#admin input,#admin textarea{width:100%;padding:9px;border:1px solid #ccc;border-radius:8px;margin:6px 0}
h3{margin:20px 0 6px}
</style></head><body>
<header><b>聊天小站</b><span class="stats" id="stats"></span>
<button class="ghost" onclick="copyUrl()">复制网址</button>
<button class="ghost" onclick="openAdmin()">管理</button></header>
<div id="announce"></div><div id="msgs"></div>
<footer><div class="emo" id="emo"></div><div class="bar">
<input id="inp" placeholder="说点什么…" maxlength="500"><button onclick="send()">发送</button></div></footer>
<div id="nickBox"><div class="card"><h2>聊天小站</h2><p style="color:#888">起个昵称开始聊天</p>
<input id="nickInp" value="lp" maxlength="20"><button style="width:100%" onclick="setNick()">进入聊天</button></div></div>
<div id="admin"><button class="ghost" onclick="document.getElementById('admin').style.display='none'">← 返回聊天</button>
<h2>管理员后台</h2><div id="adminBody"></div></div>
<script>
let nick=localStorage.getItem('nick')||'';
if(nick)document.getElementById('nickBox').style.display='none';
const COLORS=['#07c160','#fa9d3b','#10aeff','#f26d6d','#9b7ede','#e0a100'];
const color=n=>COLORS[[...n].reduce((a,c)=>a+c.charCodeAt(0),0)%COLORS.length];
const esc=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function setNick(){nick=document.getElementById('nickInp').value.trim()||'lp';localStorage.setItem('nick',nick);
document.getElementById('nickBox').style.display='none';load();}
'😀 😂 👍 ❤️ 🎉 😎 🤔 👏'.split(' ').forEach(e=>{const s=document.createElement('span');s.textContent=e;
s.onclick=()=>{const i=document.getElementById('inp');i.value+=e;i.focus()};document.getElementById('emo').appendChild(s)});
async function load(){const r=await fetch('/api/state');const d=await r.json();
const box=document.getElementById('msgs');const atBottom=box.scrollHeight-box.scrollTop-box.clientHeight<80;
box.innerHTML=d.messages.map(m=>'<div class="row '+(m.nick===nick?'me':'')+'"><div class="av" style="background:'+color(m.nick)+'">'+esc(m.nick[0]||'?')+'</div><div><div class="meta">'+esc(m.nick)+' '+new Date(m.ts).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})+(m.nick===nick?'<span class="del" onclick="delMsg('+m.id+')">删除</span>':'')+'</div><div class="bub">'+esc(m.text)+'</div></div></div>').join('');
if(atBottom)box.scrollTop=box.scrollHeight;
document.getElementById('stats').textContent='今日 '+d.todayCount+' 条 · '+d.todayUsers+' 人';
const a=document.getElementById('announce');a.style.display=d.announcement?'block':'none';a.textContent='📢 '+d.announcement;}
async function send(){const i=document.getElementById('inp');const t=i.value.trim();if(!t||!nick)return;i.value='';
const r=await fetch('/api/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nick,text:t})});
const d=await r.json();if(!r.ok)alert(d.error||'发送失败');load();}
document.getElementById('inp').addEventListener('keydown',e=>{if(e.key==='Enter')send()});
async function delMsg(id){if(!confirm('删除这条消息？'))return;
await fetch('/api/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,nick})});load();}
function copyUrl(){navigator.clipboard.writeText(location.href).then(()=>alert('网址已复制：'+location.href))}
let adminPw=sessionStorage.getItem('adminPw')||'';
async function openAdmin(){document.getElementById('admin').style.display='block';
if(!adminPw){adminPw=prompt('管理员密码')||'';sessionStorage.setItem('adminPw',adminPw)}renderAdmin()}
async function adminApi(action,extra){const r=await fetch('/api/admin',{method:'POST',headers:{'Content-Type':'application/json'},
body:JSON.stringify(Object.assign({action,password:adminPw},extra||{}))});const d=await r.json();
if(!r.ok){alert(d.error||'失败');if(r.status===401){adminPw='';sessionStorage.removeItem('adminPw')}}return d}
async function renderAdmin(){const d=await adminApi('state');if(!d.messages)return;
document.getElementById('adminBody').innerHTML=
'<p>总消息 '+d.messages.length+' · 今日 '+d.todayCount+' 条 · 参与 '+d.users.length+' 人</p>'+
'<h3>公告</h3><textarea id="annInp" rows="2">'+esc(d.announcement)+'</textarea><button onclick="setAnn()">发布公告</button>'+
'<h3>封禁昵称</h3><input id="banInp" placeholder="要封禁的昵称"><button onclick="ban()">封禁</button>'+
'<p>已封禁：'+(d.banned.map(b=>esc(b)+' <a href="#" onclick="unban(\\''+esc(b)+'\\');return false">解封</a>').join('、')||'无')+'</p>'+
'<h3>全部消息</h3><button style="background:#e64340" onclick="clearAll()">清空全部消息</button>'+
'<table><tr><th>昵称</th><th>内容</th><th>时间</th><th></th></tr>'+
d.messages.slice().reverse().map(m=>'<tr><td>'+esc(m.nick)+'</td><td>'+esc(m.text)+'</td><td>'+new Date(m.ts).toLocaleString('zh-CN')+'</td><td><a href="#" onclick="adminDel('+m.id+');return false">删除</a></td></tr>').join('')+'</table>'+
'<h3>修改管理员密码</h3><input id="pwInp" placeholder="新密码"><button onclick="setPw()">修改</button>'}
async function setAnn(){await adminApi('announce',{text:document.getElementById('annInp').value});renderAdmin();load()}
async function ban(){await adminApi('ban',{nick:document.getElementById('banInp').value.trim()});renderAdmin()}
async function unban(n){await adminApi('unban',{nick:n});renderAdmin()}
async function adminDel(id){await adminApi('delete',{id});renderAdmin();load()}
async function clearAll(){if(confirm('确定清空全部消息？')){await adminApi('clear');renderAdmin();load()}}
async function setPw(){const p=document.getElementById('pwInp').value.trim();if(!p)return;
await adminApi('setPassword',{newPassword:p});adminPw=p;sessionStorage.setItem('adminPw',p);alert('密码已修改')}
load();setInterval(load,3000);
</script></body></html>`;
function json(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); }
function body(req, cb) { let s = ''; req.on('data', c => s += c); req.on('end', () => { try { cb(JSON.parse(s || '{}')); } catch (e) { cb({}); } }); }
function stats() {
  const today = new Date().toDateString();
  const tm = db.messages.filter(m => new Date(m.ts).toDateString() === today);
  return { todayCount: tm.length, todayUsers: new Set(tm.map(m => m.nick)).size, users: [...new Set(db.messages.map(m => m.nick))] };
}
http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/' || url === '/index.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(HTML); }
  if (url === '/api/state') return json(res, 200, { messages: db.messages.slice(-200), announcement: db.announcement, ...stats() });
  if (url === '/api/send' && req.method === 'POST') return body(req, d => {
    const nick = String(d.nick || '').trim().slice(0, 20), text = String(d.text || '').trim().slice(0, 500);
    if (!nick || !text) return json(res, 400, { error: '昵称和内容不能为空' });
    if (db.banned.includes(nick)) return json(res, 403, { error: '你已被管理员封禁' });
    db.messages.push({ id: Date.now() + Math.floor(Math.random() * 1000), nick, text, ts: Date.now() }); save();
    json(res, 200, { ok: true });
  });
  if (url === '/api/delete' && req.method === 'POST') return body(req, d => {
    db.messages = db.messages.filter(m => !(m.id === d.id && m.nick === d.nick)); save(); json(res, 200, { ok: true });
  });
  if (url === '/api/admin' && req.method === 'POST') return body(req, d => {
    if (d.password !== db.adminPassword) return json(res, 401, { error: '管理员密码不对' });
    if (d.action === 'state') return json(res, 200, { messages: db.messages, announcement: db.announcement, banned: db.banned, ...stats() });
    if (d.action === 'delete') db.messages = db.messages.filter(m => m.id !== d.id);
    if (d.action === 'clear') db.messages = [];
    if (d.action === 'announce') db.announcement = String(d.text || '').slice(0, 200);
    if (d.action === 'ban' && d.nick && !db.banned.includes(d.nick)) db.banned.push(d.nick);
    if (d.action === 'unban') db.banned = db.banned.filter(b => b !== d.nick);
    if (d.action === 'setPassword' && d.newPassword) db.adminPassword = String(d.newPassword);
    save(); json(res, 200, { ok: true });
  });
  res.writeHead(404); res.end('not found');
}).listen(PORT, () => console.log('聊天小站 running on port ' + PORT));

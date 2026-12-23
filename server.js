// 飞聊 - 零依赖 Node 服务器（Render 免费版部署）
// 功能：群聊房间、图片/视频、语音消息、1对1语音通话(WebRTC+轮询信令)、头像/昵称、公告、管理员后台
const http = require('http');
const fs = require('fs');
const path = require('path');
const PORT = process.env.PORT || 3000;
const DATA = path.join(__dirname, 'data.json');
let db = { messages: [], rooms: [{ id: 'hall', name: '大厅', ts: Date.now() }], media: {}, announcement: '', banned: [], adminPassword: 'lp888' };
try { db = Object.assign(db, JSON.parse(fs.readFileSync(DATA, 'utf8'))); } catch (e) {}
if (!db.rooms || !db.rooms.length) db.rooms = [{ id: 'hall', name: '大厅', ts: Date.now() }];
if (!db.media) db.media = {};
db.messages.forEach(m => { if (!m.room) m.room = 'hall'; if (!m.type) m.type = 'text'; });
if (!db.messages.length) db.messages.push({ id: 1, nick: '豆包', text: '欢迎来到飞聊，在这里随便聊。', type: 'text', room: 'hall', ts: Date.now() });
function save() { try { fs.writeFileSync(DATA, JSON.stringify(db)); } catch (e) {} }
save();
// 通话信令与在线状态（内存，不持久化）
const signals = {}; // nick -> [event]
const presence = {}; // nick -> ts
function pushSignal(to, ev) { if (!signals[to]) signals[to] = []; signals[to].push(ev); if (signals[to].length > 100) signals[to].splice(0, signals[to].length - 100); }

const HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>飞聊</title><style>
*{box-sizing:border-box}body{margin:0;font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;background:#ededed;height:100dvh;display:flex;flex-direction:column}
header{background:#f7f7f7;padding:8px 10px;border-bottom:1px solid #ddd;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
header b{font-size:17px}.stats{color:#888;font-size:12px;flex:1}
button{border:0;border-radius:8px;padding:7px 11px;background:#07c160;color:#fff;font-size:14px;cursor:pointer}
button.ghost{background:#fff;color:#333;border:1px solid #ccc;padding:6px 9px}
button.danger{background:#e64340}
#announce{display:none;background:#fff8e1;color:#8a6d00;padding:8px 14px;font-size:13px}
#msgs{flex:1;overflow-y:auto;padding:14px}
.row{display:flex;gap:8px;margin:10px 0}.row.me{flex-direction:row-reverse}
.av{width:38px;height:38px;border-radius:8px;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;flex:none;overflow:hidden;font-size:18px;background:#07c160}
.av img{width:100%;height:100%;object-fit:cover}
.bub{max-width:74vw;background:#fff;padding:9px 12px;border-radius:8px;word-break:break-word}
.me .bub{background:#95ec69}.meta{font-size:11px;color:#999;margin-bottom:3px}.me .meta{text-align:right}
.del{color:#bbb;font-size:11px;cursor:pointer;margin-left:6px}
.bub img,.bub video{max-width:62vw;max-height:320px;border-radius:6px;display:block}
.bub audio{width:200px;max-width:62vw}
footer{background:#f7f7f7;border-top:1px solid #ddd;padding:8px}
.emo{display:flex;gap:4px;margin-bottom:6px}.emo span{cursor:pointer;font-size:20px}
.bar{display:flex;gap:6px;align-items:center}.bar input[type=text]{flex:1;border:1px solid #ccc;border-radius:8px;padding:10px;font-size:16px;min-width:60px}
.iconbtn{background:#fff;border:1px solid #ccc;color:#333;font-size:18px;padding:6px 9px}
.iconbtn.rec{background:#e64340;color:#fff}
.modal{position:fixed;inset:0;background:rgba(0,0,0,.45);display:none;align-items:center;justify-content:center;z-index:20}
.card{background:#fff;border-radius:14px;padding:22px;width:88%;max-width:360px;max-height:86dvh;overflow-y:auto}
.card input[type=text]{width:100%;padding:11px;border:1px solid #ccc;border-radius:8px;font-size:16px;margin:8px 0}
.card h2,.card h3{margin:6px 0}
.roomitem{display:flex;justify-content:space-between;align-items:center;padding:10px 6px;border-bottom:1px solid #eee;cursor:pointer}
.roomitem.cur{color:#07c160;font-weight:700}
.avpick{display:flex;gap:8px;flex-wrap:wrap;font-size:28px;margin:8px 0}.avpick span{cursor:pointer;padding:4px;border-radius:8px}.avpick span.sel{background:#d9f5e3}
#admin{display:none;position:fixed;inset:0;background:#fff;z-index:30;overflow-y:auto;padding:16px}
#admin table{width:100%;border-collapse:collapse;font-size:13px}#admin td,#admin th{border-bottom:1px solid #eee;padding:7px;text-align:left}
#admin input,#admin textarea{width:100%;padding:9px;border:1px solid #ccc;border-radius:8px;margin:6px 0}
h3{margin:20px 0 6px}.hint{color:#888;font-size:12px}
#callCard{text-align:center}#callState{font-size:16px;margin:14px 0}
</style></head><body>
<header><b>飞聊</b><button class="ghost" id="roomBtn" onclick="openRooms()">💬 大厅 ▾</button><span class="stats" id="stats"></span>
<button class="ghost" onclick="startCallPrompt()">📞 电话</button>
<button class="ghost" onclick="openProfile()">👤 资料</button>
<button class="ghost" onclick="copyUrl()">复制网址</button>
<button class="ghost" onclick="openAdmin()">管理</button></header>
<div id="announce"></div><div id="msgs"></div>
<footer><div class="emo" id="emo"></div><div class="bar">
<button class="iconbtn" title="发图片" onclick="document.getElementById('imgFile').click()">🖼️</button>
<button class="iconbtn" title="发视频" onclick="document.getElementById('vidFile').click()">🎬</button>
<button class="iconbtn" id="voiceBtn" title="语音消息" onclick="toggleRecord()">🎤</button>
<input type="file" id="imgFile" accept="image/*" hidden>
<input type="file" id="vidFile" accept="video/*" hidden>
<input type="text" id="inp" placeholder="说点什么…" maxlength="500"><button onclick="send()">发送</button></div>
<div class="hint" id="recHint"></div></footer>

<div class="modal" id="nickBox"><div class="card"><h2>飞聊</h2><p class="hint">起个昵称开始聊天</p>
<input type="text" id="nickInp" value="lp" maxlength="20"><button style="width:100%" onclick="setNick()">进入聊天</button></div></div>

<div class="modal" id="roomBox"><div class="card"><h3>群聊</h3><div id="roomList"></div>
<input type="text" id="newRoom" placeholder="新群名，如：家人群" maxlength="20">
<button style="width:100%" onclick="createRoom()">创建群聊</button>
<button class="ghost" style="width:100%;margin-top:8px" onclick="closeModal('roomBox')">关闭</button></div></div>

<div class="modal" id="profileBox"><div class="card"><h3>个人资料</h3>
<label class="hint">昵称</label><input type="text" id="profNick" maxlength="20">
<label class="hint">头像：选一个 emoji，或上传图片</label>
<div class="avpick" id="avPick"></div>
<input type="file" id="avFile" accept="image/*">
<div id="avPreview" style="margin:8px 0"></div>
<button style="width:100%" onclick="saveProfile()">保存</button>
<button class="ghost" style="width:100%;margin-top:8px" onclick="closeModal('profileBox')">关闭</button></div></div>

<div class="modal" id="callBox"><div class="card" id="callCard"><h3>📞 语音通话</h3>
<div id="callState">—</div>
<div id="callBtns"></div>
<p class="hint">通话需要双方同时打开飞聊页面，对方昵称要填对。</p></div></div>

<div id="admin"><button class="ghost" onclick="document.getElementById('admin').style.display='none'">← 返回聊天</button>
<h2>管理员后台</h2><div id="adminBody"></div></div>
<audio id="remoteAudio" autoplay></audio>
<script>
let nick=localStorage.getItem('nick')||'';
let avatar=localStorage.getItem('avatar')||'';
let room=localStorage.getItem('room')||'hall';
let rooms=[{id:'hall',name:'大厅'}];
if(nick)document.getElementById('nickBox').style.display='none';else document.getElementById('nickBox').style.display='flex';
const COLORS=['#07c160','#fa9d3b','#10aeff','#f26d6d','#9b7ede','#e0a100'];
const color=n=>COLORS[[...n].reduce((a,c)=>a+c.charCodeAt(0),0)%COLORS.length];
const esc=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function closeModal(id){document.getElementById(id).style.display='none'}
function openModal(id){document.getElementById(id).style.display='flex'}
function setNick(){nick=document.getElementById('nickInp').value.trim()||'lp';localStorage.setItem('nick',nick);
closeModal('nickBox');load();}
'😀 😂 👍 ❤️ 🎉 😎 🤔 👏'.split(' ').forEach(e=>{const s=document.createElement('span');s.textContent=e;
s.onclick=()=>{const i=document.getElementById('inp');i.value+=e;i.focus()};document.getElementById('emo').appendChild(s)});
function avHtml(m){const a=m.avatar||'';
if(a.indexOf('data:image')===0)return '<div class="av"><img src="'+a+'"></div>';
if(a)return '<div class="av" style="background:#fff;border:1px solid #ddd">'+esc(a)+'</div>';
return '<div class="av" style="background:'+color(m.nick)+'">'+esc((m.nick||'?')[0])+'</div>'}
function msgBody(m){
if(m.type==='image')return '<img src="/api/media/'+m.mediaId+'" onclick="window.open(this.src)">';
if(m.type==='video')return '<video src="/api/media/'+m.mediaId+'" controls playsinline></video>';
if(m.type==='audio')return '<audio src="/api/media/'+m.mediaId+'" controls></audio><div class="hint">语音 '+(m.dur||'')+'秒</div>';
return esc(m.text)}
async function load(){if(!nick)return;
try{const r=await fetch('/api/state?room='+encodeURIComponent(room)+'&nick='+encodeURIComponent(nick));const d=await r.json();
rooms=d.rooms||rooms;
const cur=rooms.find(x=>x.id===room);document.getElementById('roomBtn').textContent='💬 '+(cur?cur.name:'大厅')+' ▾';
const box=document.getElementById('msgs');const atBottom=box.scrollHeight-box.scrollTop-box.clientHeight<120;
box.innerHTML=d.messages.map(m=>'<div class="row '+(m.nick===nick?'me':'')+'">'+avHtml(m)+'<div><div class="meta">'+esc(m.nick)+' '+new Date(m.ts).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})+(m.nick===nick?'<span class="del" onclick="delMsg('+m.id+')">删除</span>':'')+'</div><div class="bub">'+msgBody(m)+'</div></div></div>').join('');
if(atBottom)box.scrollTop=box.scrollHeight;
document.getElementById('stats').textContent='在线 '+(d.online||[]).length+' 人 · 今日 '+d.todayCount+' 条';
const a=document.getElementById('announce');a.style.display=d.announcement?'block':'none';a.textContent='📢 '+d.announcement;
(d.signals||[]).forEach(handleSignal);
}catch(e){}}
async function post(url,obj){const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(obj)});
const d=await r.json().catch(()=>({}));if(!r.ok)alert(d.error||'发送失败');return d}
async function send(){const i=document.getElementById('inp');const t=i.value.trim();if(!t||!nick)return;i.value='';
await post('/api/send',{nick,avatar,room,type:'text',text:t});load();}
document.getElementById('inp').addEventListener('keydown',e=>{if(e.key==='Enter')send()});
async function delMsg(id){if(!confirm('删除这条消息？'))return;await post('/api/delete',{id,nick});load();}
function copyUrl(){navigator.clipboard.writeText(location.href).then(()=>alert('网址已复制：'+location.href))}
// 群聊
function openRooms(){openModal('roomBox');renderRooms()}
function renderRooms(){document.getElementById('roomList').innerHTML=rooms.map(r=>
'<div class="roomitem '+(r.id===room?'cur':'')+'" onclick="switchRoom(\\''+r.id+'\\')"><span>💬 '+esc(r.name)+'</span><span>'+(r.id===room?'当前':'进入')+'</span></div>').join('')}
function switchRoom(id){room=id;localStorage.setItem('room',room);closeModal('roomBox');load()}
async function createRoom(){const name=document.getElementById('newRoom').value.trim();if(!name)return alert('填个群名');
const d=await post('/api/rooms',{name,nick});if(d.room){room=d.room.id;localStorage.setItem('room',room);
document.getElementById('newRoom').value='';closeModal('roomBox');load();alert('群聊「'+name+'」建好了，把网址发给朋友，进来选这个群就能聊')}}
// 图片/视频
function fileToDataUrl(f){return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(f)})}
async function compressImage(f,maxSide,quality){const url=await fileToDataUrl(f);
return new Promise(res=>{const img=new Image();img.onload=()=>{let w=img.width,h=img.height;
const s=Math.min(1,maxSide/Math.max(w,h));w=Math.round(w*s);h=Math.round(h*s);
const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(img,0,0,w,h);
res(c.toDataURL('image/jpeg',quality))};img.onerror=()=>res(url);img.src=url})}
document.getElementById('imgFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
let data=await compressImage(f,1280,0.82);
if(data.length>2.8*1024*1024)data=await compressImage(f,800,0.7);
if(data.length>2.8*1024*1024)return alert('图片太大了，换一张小点的');
await post('/api/send',{nick,avatar,room,type:'image',media:data});load();});
document.getElementById('vidFile').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
if(f.size>8*1024*1024)return alert('视频不能超过 8MB，选个短一点的');
const data=await fileToDataUrl(f);
await post('/api/send',{nick,avatar,room,type:'video',media:data});load();});
// 语音消息
let recorder=null,recChunks=[],recStart=0;
async function toggleRecord(){const btn=document.getElementById('voiceBtn'),hint=document.getElementById('recHint');
if(recorder&&recorder.state==='recording'){recorder.stop();return}
try{const stream=await navigator.mediaDevices.getUserMedia({audio:true});
recorder=new MediaRecorder(stream);recChunks=[];recStart=Date.now();
recorder.ondataavailable=e=>{if(e.data.size)recChunks.push(e.data)};
recorder.onstop=async()=>{stream.getTracks().forEach(t=>t.stop());btn.classList.remove('rec');btn.textContent='🎤';hint.textContent='';
const dur=Math.max(1,Math.round((Date.now()-recStart)/1000));
const blob=new Blob(recChunks,{type:recorder.mimeType||'audio/webm'});
if(blob.size>1.5*1024*1024)return alert('语音太长了，短一点');
const data=await fileToDataUrl(blob);
await post('/api/send',{nick,avatar,room,type:'audio',media:data,dur});load();};
recorder.start();btn.classList.add('rec');btn.textContent='⏹️';hint.textContent='录音中…再点 🎤 发送';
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
function saveProfile(){const n=document.getElementById('profNick').value.trim();if(!n)return alert('昵称不能为空');
nick=n;avatar=profAvatar;localStorage.setItem('nick',nick);localStorage.setItem('avatar',avatar);
closeModal('profileBox');load();alert('资料已保存')}
// 电话（WebRTC 1对1语音）
let pc=null,localStream=null,callPeer='',callTimer=null,callSecs=0,pendingOffer=null,iceQueue=[];
function signal(to,data){return post('/api/call',{from:nick,to,data})}
function callUI(state,btns){openModal('callBox');document.getElementById('callState').textContent=state;
document.getElementById('callBtns').innerHTML=btns||''}
function newPC(){pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun1.l.google.com:19302'}]});
pc.onicecandidate=e=>{if(e.candidate&&callPeer)signal(callPeer,{kind:'ice',candidate:e.candidate})};
pc.ontrack=e=>{document.getElementById('remoteAudio').srcObject=e.streams[0];startCallTimer()};
pc.onconnectionstatechange=()=>{if(pc&&(pc.connectionState==='disconnected'||pc.connectionState==='failed'||pc.connectionState==='closed'))endCall(false)};
return pc}
async function getMic(){localStream=await navigator.mediaDevices.getUserMedia({audio:true});return localStream}
function startCallTimer(){if(callTimer)return;callSecs=0;
callUI('通话中 · '+callPeer+' · 0:00','<button class="danger" onclick="endCall(true)">挂断</button>');
callTimer=setInterval(()=>{callSecs++;const m=Math.floor(callSecs/60),s=('0'+callSecs%60).slice(-2);
document.getElementById('callState').textContent='通话中 · '+callPeer+' · '+m+':'+s},1000)}
async function startCallPrompt(){const to=(prompt('输入对方昵称（对方要同时打开飞聊）')||'').trim();if(!to)return;
if(to===nick)return alert('不能给自己打电话');
callPeer=to;callUI('正在呼叫 '+to+' …','<button class="danger" onclick="endCall(true)">取消</button>');
try{const stream=await getMic();newPC();stream.getTracks().forEach(t=>pc.addTrack(t,stream));
const offer=await pc.createOffer();await pc.setLocalDescription(offer);
await signal(to,{kind:'offer',sdp:pc.localDescription});
}catch(err){alert('没有麦克风权限，无法通话');endCall(false)}}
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
document.getElementById('remoteAudio').srcObject=null;callPeer='';pendingOffer=null;iceQueue=[];closeModal('callBox')}
async function handleSignal(ev){const d=ev.data||{};
if(d.kind==='offer'){if(pc||pendingOffer){signal(ev.from,{kind:'reject'});return}
pendingOffer={from:ev.from,sdp:d.sdp};
callUI('📞 '+ev.from+' 来电','<button onclick="acceptCall()">接听</button> <button class="danger" onclick="rejectCall()">拒绝</button>');
if(navigator.vibrate)navigator.vibrate([300,200,300]);}
else if(d.kind==='answer'){if(pc){await pc.setRemoteDescription(d.sdp);
for(const c of iceQueue){try{await pc.addIceCandidate(c)}catch(e){}}iceQueue=[]}}
else if(d.kind==='ice'){if(pc&&pc.remoteDescription){try{await pc.addIceCandidate(d.candidate)}catch(e){}}
else iceQueue.push(d.candidate)}
else if(d.kind==='reject'){alert(callPeer+' 拒绝了通话或不在线');endCall(false)}
else if(d.kind==='hangup'){endCall(false)}}
// 管理员
let adminPw=sessionStorage.getItem('adminPw')||'';
async function openAdmin(){document.getElementById('admin').style.display='block';
if(!adminPw){adminPw=prompt('管理员密码')||'';sessionStorage.setItem('adminPw',adminPw)}renderAdmin()}
async function adminApi(action,extra){const r=await fetch('/api/admin',{method:'POST',headers:{'Content-Type':'application/json'},
body:JSON.stringify(Object.assign({action,password:adminPw},extra||{}))});const d=await r.json();
if(!r.ok){alert(d.error||'失败');if(r.status===401){adminPw='';sessionStorage.removeItem('adminPw')}}return d}
function roomName(id){const r=rooms.find(x=>x.id===id);return r?r.name:id}
async function renderAdmin(){const d=await adminApi('state');if(!d.messages)return;rooms=d.rooms||rooms;
document.getElementById('adminBody').innerHTML=
'<p>总消息 '+d.messages.length+' · 今日 '+d.todayCount+' 条 · 参与 '+d.users.length+' 人 · 群聊 '+rooms.length+' 个</p>'+
'<h3>公告</h3><textarea id="annInp" rows="2">'+esc(d.announcement)+'</textarea><button onclick="setAnn()">发布公告</button>'+
'<h3>封禁昵称</h3><input id="banInp" placeholder="要封禁的昵称"><button onclick="ban()">封禁</button>'+
'<p>已封禁：'+(d.banned.map(b=>esc(b)+' <a href="#" onclick="unban(\\''+esc(b)+'\\');return false">解封</a>').join('、')||'无')+'</p>'+
'<h3>全部消息</h3><button style="background:#e64340" onclick="clearAll()">清空全部消息</button>'+
'<table><tr><th>群</th><th>昵称</th><th>内容</th><th>时间</th><th></th></tr>'+
d.messages.slice().reverse().map(m=>'<tr><td>'+esc(roomName(m.room))+'</td><td>'+esc(m.nick)+'</td><td>'+esc(m.text)+'</td><td>'+new Date(m.ts).toLocaleString('zh-CN')+'</td><td><a href="#" onclick="adminDel('+m.id+');return false">删除</a></td></tr>').join('')+'</table>'+
'<h3>修改管理员密码</h3><input id="pwInp" placeholder="新密码"><button onclick="setPw()">修改</button>'}
async function setAnn(){await adminApi('announce',{text:document.getElementById('annInp').value});renderAdmin();load()}
async function ban(){await adminApi('ban',{nick:document.getElementById('banInp').value.trim()});renderAdmin()}
async function unban(n){await adminApi('unban',{nick:n});renderAdmin()}
async function adminDel(id){await adminApi('delete',{id});renderAdmin();load()}
async function clearAll(){if(confirm('确定清空全部消息？')){await adminApi('clear');renderAdmin();load()}}
async function setPw(){const p=document.getElementById('pwInp').value.trim();if(!p)return;
await adminApi('setPassword',{newPassword:p});adminPw=p;sessionStorage.setItem('adminPw',p);alert('密码已修改')}
load();setInterval(load,2500);
</script></body></html>`;

function json(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); }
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
const TYPE_LABEL = { image: '[图片]', video: '[视频]', audio: '[语音]' };
function publicMsg(m) {
  return { id: m.id, nick: m.nick, avatar: m.avatar || '', type: m.type || 'text', text: m.type && m.type !== 'text' ? '' : (m.text || ''), mediaId: m.mediaId || '', dur: m.dur || 0, room: m.room || 'hall', ts: m.ts };
}
function adminMsg(m) { const p = publicMsg(m); if (p.type !== 'text') p.text = TYPE_LABEL[p.type] || '[媒体]'; return p; }
const MEDIA_LIMIT = { image: 2.8 * 1024 * 1024, video: 11 * 1024 * 1024, audio: 2.2 * 1024 * 1024 };

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const url = u.pathname;
  if (url === '/' || url === '/index.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(HTML); }
  if (url.startsWith('/api/media/')) {
    const item = db.media[url.slice('/api/media/'.length)];
    if (!item) { res.writeHead(404); return res.end('not found'); }
    const buf = Buffer.from(item.data, 'base64');
    res.writeHead(200, { 'Content-Type': item.mime, 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=86400' });
    return res.end(buf);
  }
  if (url === '/api/state') {
    const room = u.searchParams.get('room') || 'hall';
    const nick = (u.searchParams.get('nick') || '').slice(0, 20);
    if (nick) presence[nick] = Date.now();
    const now = Date.now();
    const online = Object.keys(presence).filter(n => now - presence[n] < 10000);
    let sig = [];
    if (nick && signals[nick]) { sig = signals[nick]; signals[nick] = []; }
    const msgs = db.messages.filter(m => (m.room || 'hall') === room).slice(-200).map(publicMsg);
    return json(res, 200, { messages: msgs, rooms: db.rooms, announcement: db.announcement, online, signals: sig, ...stats() });
  }
  if (url === '/api/rooms' && req.method === 'POST') return body(req, d => {
    const name = String(d.name || '').trim().slice(0, 20);
    if (!name) return json(res, 400, { error: '群名不能为空' });
    if (db.banned.includes(String(d.nick || ''))) return json(res, 403, { error: '你已被管理员封禁' });
    const exist = db.rooms.find(r => r.name === name);
    if (exist) return json(res, 200, { ok: true, room: exist });
    if (db.rooms.length >= 50) return json(res, 400, { error: '群聊数量已达上限' });
    const room = { id: 'r' + Date.now().toString(36) + Math.floor(Math.random() * 999), name, ts: Date.now() };
    db.rooms.push(room); save();
    json(res, 200, { ok: true, room });
  });
  if (url === '/api/send' && req.method === 'POST') return body(req, d => {
    const nick = String(d.nick || '').trim().slice(0, 20);
    const type = ['text', 'image', 'video', 'audio'].includes(d.type) ? d.type : 'text';
    const room = db.rooms.some(r => r.id === d.room) ? d.room : 'hall';
    let avatar = String(d.avatar || '');
    if (avatar.length > 200 * 1024) avatar = '';
    if (!nick) return json(res, 400, { error: '昵称不能为空' });
    if (db.banned.includes(nick)) return json(res, 403, { error: '你已被管理员封禁' });
    const msg = { id: Date.now() + Math.floor(Math.random() * 1000), nick, avatar, type, room, ts: Date.now() };
    if (type === 'text') {
      msg.text = String(d.text || '').trim().slice(0, 500);
      if (!msg.text) return json(res, 400, { error: '内容不能为空' });
    } else {
      const media = String(d.media || '');
      const m = media.match(/^data:([\w/+.-]+);base64,(.+)$/s);
      if (!m) return json(res, 400, { error: '媒体格式不对' });
      if (media.length > MEDIA_LIMIT[type]) return json(res, 413, { error: '文件太大了' });
      const mediaId = 'm' + Date.now().toString(36) + Math.floor(Math.random() * 1e6);
      db.media[mediaId] = { mime: m[1], data: m[2] };
      msg.mediaId = mediaId; msg.text = '';
      if (type === 'audio') msg.dur = Math.min(600, Math.max(1, parseInt(d.dur) || 1));
    }
    db.messages.push(msg);
    if (db.messages.length > 2000) { const drop = db.messages.splice(0, db.messages.length - 2000); drop.forEach(x => { if (x.mediaId) delete db.media[x.mediaId]; }); }
    save();
    json(res, 200, { ok: true, id: msg.id });
  });
  if (url === '/api/delete' && req.method === 'POST') return body(req, d => {
    const target = db.messages.find(m => m.id === d.id && m.nick === d.nick);
    if (target && target.mediaId) delete db.media[target.mediaId];
    db.messages = db.messages.filter(m => m !== target); save(); json(res, 200, { ok: true });
  });
  if (url === '/api/call' && req.method === 'POST') return body(req, d => {
    const from = String(d.from || '').trim().slice(0, 20), to = String(d.to || '').trim().slice(0, 20);
    if (!from || !to || !d.data) return json(res, 400, { error: '参数不全' });
    pushSignal(to, { from, data: d.data, ts: Date.now() });
    json(res, 200, { ok: true, online: !!(presence[to] && Date.now() - presence[to] < 10000) });
  });
  if (url === '/api/admin' && req.method === 'POST') return body(req, d => {
    if (d.password !== db.adminPassword) return json(res, 401, { error: '管理员密码不对' });
    if (d.action === 'state') return json(res, 200, { messages: db.messages.map(adminMsg), rooms: db.rooms, announcement: db.announcement, banned: db.banned, ...stats() });
    if (d.action === 'delete') { const t = db.messages.find(m => m.id === d.id); if (t && t.mediaId) delete db.media[t.mediaId]; db.messages = db.messages.filter(m => m.id !== d.id); }
    if (d.action === 'clear') { db.messages = []; db.media = {}; }
    if (d.action === 'announce') db.announcement = String(d.text || '').slice(0, 200);
    if (d.action === 'ban' && d.nick && !db.banned.includes(d.nick)) db.banned.push(d.nick);
    if (d.action === 'unban') db.banned = db.banned.filter(b => b !== d.nick);
    if (d.action === 'setPassword' && d.newPassword) db.adminPassword = String(d.newPassword);
    save(); json(res, 200, { ok: true });
  });
  res.writeHead(404); res.end('not found');
}).listen(PORT, () => console.log('飞聊 running on port ' + PORT));

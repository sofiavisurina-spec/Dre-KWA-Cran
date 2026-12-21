// Вставь сюда URL и anon/public key своего проекта Supabase (Project Settings → API).
const SUPABASE_URL = "ВСТАВЬ_SUPABASE_URL";
const SUPABASE_ANON_KEY = "ВСТАВЬ_SUPABASE_ANON_KEY";

const $ = (id) => document.getElementById(id);
const configured = SUPABASE_URL.startsWith("https://") && !SUPABASE_ANON_KEY.includes("ВСТАВЬ");
let db = null, currentUser = null, currentProfile = null, activeChat = null, messageChannel = null;
let chats = [];

function status(id, msg, good=false){ const el=$(id); el.textContent=msg; el.style.color=good?"#6ee0b1":"#f5bf75"; }
function initials(s){ return (s||"?").trim().slice(0,1).toUpperCase(); }
function escapeHtml(s){ return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function showTab(tab){
  document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x.dataset.tab===tab));
  $("loginForm").classList.toggle("hidden",tab!=="login"); $("signupForm").classList.toggle("hidden",tab!=="signup"); status("authStatus","");
}
document.querySelectorAll(".tab").forEach(x=>x.addEventListener("click",()=>showTab(x.dataset.tab)));

if(!configured){ $("configNotice").classList.remove("hidden"); }
else { db = window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY); db.auth.getSession().then(({data})=>{ if(data.session) boot(data.session.user); }); }

$("loginForm").addEventListener("submit",async e=>{
  e.preventDefault(); if(!db)return;
  status("authStatus","Входим…");
  const {error}=await db.auth.signInWithPassword({email:$("loginEmail").value.trim(),password:$("loginPassword").value});
  if(error) status("authStatus",error.message); else { const {data}=await db.auth.getUser(); boot(data.user); }
});
$("signupForm").addEventListener("submit",async e=>{
  e.preventDefault(); if(!db)return;
  status("authStatus","Создаём аккаунт…");
  const name=$("signupName").value.trim(), email=$("signupEmail").value.trim(), password=$("signupPassword").value, code=$("inviteCode").value.trim();
  const {data,error}=await db.auth.signUp({email,password,options:{data:{display_name:name}}});
  if(error){status("authStatus",error.message);return;}
  if(!data.user){status("authStatus","Не удалось создать аккаунт.");return;}
  if(!data.session){status("authStatus","Проверь почту для подтверждения, затем войди. После входа введи код приглашения в профиле.");return;}
  const {error:inviteError}=await db.rpc("redeem_invite",{p_code:code,p_display_name:name});
  if(inviteError){await db.auth.signOut();status("authStatus","Код не принят: "+inviteError.message);return;}
  boot(data.user);
});
async function boot(user){
  currentUser=user;
  const {data:profile,error}=await db.from("profiles").select("*").eq("id",user.id).maybeSingle();
  if(error){status("authStatus","Ошибка профиля: "+error.message);return;}
  if(!profile || !profile.is_active){await db.auth.signOut();$("authView").classList.remove("hidden");status("authStatus","Для входа нужен действующий код приглашения.");return;}
  currentProfile=profile;
  $("authView").classList.add("hidden");$("appView").classList.remove("hidden");$("logoutBtn").classList.remove("hidden");
  $("myName").textContent=profile.display_name;$("myAvatar").textContent=initials(profile.display_name);
  const {data:invite}=await db.rpc("get_my_invite_code");
  $("myInvite").textContent=invite||"Код ещё не создан администратором";
  await loadChats();
}
$("logoutBtn").addEventListener("click",async()=>{if(db)await db.auth.signOut();location.reload();});
$("copyInvite").addEventListener("click",async()=>{const v=$("myInvite").textContent;if(v&&v!=="—"&&!v.includes("не создан")){await navigator.clipboard.writeText(v);$("copyInvite").textContent="Готово ✓";setTimeout(()=>$("copyInvite").textContent="Копировать",1500);}});
$("newChatBtn").addEventListener("click",()=>{ $("newChatDialog").showModal();status("newChatStatus","");});
$("newChatForm").addEventListener("submit",async e=>{
  e.preventDefault();const name=$("friendName").value.trim();status("newChatStatus","Ищем друга…");
  const {data,error}=await db.rpc("start_direct_chat",{p_display_name:name});
  if(error){status("newChatStatus",error.message);return;}
  $("newChatDialog").close();await loadChats();const found=chats.find(c=>c.id===data);if(found)openChat(found);
});
async function loadChats(){
  const {data:members,error}=await db.from("conversation_members").select("conversation_id, conversations(id, created_at)");
  if(error){console.error(error);return;}
  const ids=[...new Set((members||[]).map(x=>x.conversation_id))]; chats=[];
  for(const id of ids){
    const {data:people}=await db.from("conversation_members").select("user_id, profiles(display_name)").eq("conversation_id",id);
    const peer=(people||[]).find(p=>p.user_id!==currentUser.id);
    chats.push({id,peer:peer?.profiles?.display_name||"Групповой чат"});
  }
  renderChats();
}
function renderChats(){
  $("chatList").innerHTML=chats.length?chats.map(c=>`<div class="chat-item ${activeChat?.id===c.id?"active":""}" data-id="${c.id}"><div class="avatar tiny">${escapeHtml(initials(c.peer))}</div><div><b>${escapeHtml(c.peer)}</b><small>Личная переписка</small></div></div>`).join(""):'<div class="empty-small">Пока нет переписок.<br>Создай чат с другом.</div>';
  document.querySelectorAll(".chat-item").forEach(el=>el.addEventListener("click",()=>{const c=chats.find(x=>x.id===el.dataset.id);if(c)openChat(c);}));
}
async function openChat(chat){
  activeChat=chat;renderChats();$("emptyChat").classList.add("hidden");$("chatRoom").classList.remove("hidden");
  $("peerName").textContent=chat.peer;$("peerAvatar").textContent=initials(chat.peer);
  if(messageChannel)await db.removeChannel(messageChannel);
  await loadMessages();
  messageChannel=db.channel("messages-"+chat.id).on("postgres_changes",{event:"INSERT",schema:"public",table:"messages",filter:"conversation_id=eq."+chat.id},payload=>appendMessage(payload.new)).subscribe();
}
async function loadMessages(){
  const {data,error}=await db.from("messages").select("*").eq("conversation_id",activeChat.id).order("created_at",{ascending:true}).limit(150);
  if(error){console.error(error);return;}
  $("messages").innerHTML="";(data||[]).forEach(appendMessage);$("messages").scrollTop=$("messages").scrollHeight;
}
function appendMessage(m){
  if(!activeChat||m.conversation_id!==activeChat.id)return;
  if($("messages").querySelector(`[data-message="${m.id}"]`))return;
  const el=document.createElement("div");el.className="message"+(m.sender_id===currentUser.id?" mine":"");el.dataset.message=m.id;
  const d=new Date(m.created_at);el.innerHTML=escapeHtml(m.body).replace(/\n/g,"<br>")+`<time>${d.toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"})}</time>`;
  $("messages").appendChild(el);$("messages").scrollTop=$("messages").scrollHeight;
}
$("messageForm").addEventListener("submit",async e=>{
  e.preventDefault();const body=$("messageInput").value.trim();if(!body||!activeChat)return;
  $("messageInput").value="";
  const {error}=await db.from("messages").insert({conversation_id:activeChat.id,sender_id:currentUser.id,body});
  if(error){status("newChatStatus","Не отправлено: "+error.message);$("messageInput").value=body;}
});


// WebRTC calling (audio/video + screen sharing) via Supabase Realtime broadcast.
let callChannel = null, peerConnection = null, localStream = null, remoteStream = null;
let isCaller = false, callKind = "audio", micMuted = false, cameraOff = false, screenTrack = null;
const rtcConfig = {iceServers:[{urls:"stun:stun.l.google.com:19302"},{urls:"stun:stun1.l.google.com:19302"}]};
function callSignal(event,payload={}) {
  if(callChannel) callChannel.send({type:"broadcast",event,payload:{...payload,from:currentUser.id,conversationId:activeChat?.id}});
}
async function ensureCallChannel(){
  if(callChannel) await db.removeChannel(callChannel);
  callChannel=db.channel("call-"+activeChat.id,{config:{broadcast:{self:false}}})
    .on("broadcast",{event:"signal"},async ({payload})=>handleCallSignal(payload))
    .subscribe();
  await new Promise(resolve=>setTimeout(resolve,350));
}
async function handleCallSignal(p){
  if(!p||p.from===currentUser.id||p.conversationId!==activeChat?.id)return;
  if(p.type==="offer"){
    if(peerConnection){callSignal("signal",{type:"busy"});return;}
    const accepted=window.confirm(`${activeChat.peer} звонит. Ответить?`);
    if(!accepted){callSignal("signal",{type:"decline"});return;}
    callKind=p.kind||"audio";isCaller=false;
    await startCallMedia(callKind);
    createPeerConnection();
    await peerConnection.setRemoteDescription(new RTCSessionDescription(p.offer));
    const answer=await peerConnection.createAnswer();await peerConnection.setLocalDescription(answer);
    callSignal("signal",{type:"answer",answer:peerConnection.localDescription});
    showCallUI("Вызов: "+activeChat.peer,"Соединяем…");
  } else if(p.type==="answer"&&peerConnection&&isCaller){
    await peerConnection.setRemoteDescription(new RTCSessionDescription(p.answer));
    $("callStatus").textContent="На связи";
  } else if(p.type==="ice"&&peerConnection&&p.candidate){
    try{await peerConnection.addIceCandidate(new RTCIceCandidate(p.candidate));}catch(e){console.warn(e);}
  } else if(p.type==="hangup"){cleanupCall(false);}
  else if(p.type==="decline"){ $("callStatus").textContent="Друг отклонил вызов";setTimeout(()=>cleanupCall(false),1400);}
  else if(p.type==="busy"){ $("callStatus").textContent="Друг уже разговаривает";setTimeout(()=>cleanupCall(false),1400);}
}
async function startCallMedia(kind){
  localStream=await navigator.mediaDevices.getUserMedia({audio:true,video:kind==="video"});
  $("localVideo").srcObject=localStream;
  $("localVideo").classList.toggle("hidden",kind!=="video");
  remoteStream=new MediaStream();$("remoteVideo").srcObject=remoteStream;
}
function createPeerConnection(){
  peerConnection=new RTCPeerConnection(rtcConfig);
  localStream.getTracks().forEach(t=>peerConnection.addTrack(t,localStream));
  peerConnection.ontrack=e=>{e.streams[0].getTracks().forEach(t=>remoteStream.addTrack(t));$("remotePlaceholder").classList.add("hidden");};
  peerConnection.onicecandidate=e=>{if(e.candidate)callSignal("signal",{type:"ice",candidate:e.candidate});};
  peerConnection.onconnectionstatechange=()=>{if(peerConnection&&["connected","connecting"].includes(peerConnection.connectionState))$("callStatus").textContent=peerConnection.connectionState==="connected"?"На связи":"Соединяем…";if(peerConnection&&["failed","disconnected"].includes(peerConnection.connectionState))$("callStatus").textContent="Связь прервалась";};
}
function showCallUI(title,subtitle){$("callTitle").textContent=title;$("callPeerName").textContent=activeChat.peer;$("callPeerAvatar").textContent=initials(activeChat.peer);$("callStatus").textContent=subtitle;$("callOverlay").classList.remove("hidden");}
async function beginCall(kind){
  if(!activeChat){alert("Сначала открой чат с другом.");return;}
  if(!navigator.mediaDevices?.getUserMedia){alert("Браузер не поддерживает звонки. Открой сайт по HTTPS в актуальном Chrome.");return;}
  try{
    callKind=kind;isCaller=true;micMuted=false;cameraOff=false;
    await startCallMedia(kind);createPeerConnection();await ensureCallChannel();
    const offer=await peerConnection.createOffer();await peerConnection.setLocalDescription(offer);
    showCallUI(kind==="video"?"Видеозвонок":"Голосовой звонок","Вызываем "+activeChat.peer+"…");
    callSignal("signal",{type:"offer",kind,offer:peerConnection.localDescription});
  }catch(e){console.error(e);alert("Не удалось начать звонок: "+(e.message||e));cleanupCall(false);}
}
$("audioCallBtn").addEventListener("click",()=>beginCall("audio"));
$("videoCallBtn").addEventListener("click",()=>beginCall("video"));
$("endCallBtn").addEventListener("click",()=>{callSignal("signal",{type:"hangup"});cleanupCall(false);});
$("muteBtn").addEventListener("click",()=>{micMuted=!micMuted;localStream?.getAudioTracks().forEach(t=>t.enabled=!micMuted);$("muteBtn").classList.toggle("off",micMuted);$("muteBtn").textContent=micMuted?"🔇":"🎙";});
$("cameraBtn").addEventListener("click",()=>{cameraOff=!cameraOff;localStream?.getVideoTracks().forEach(t=>t.enabled=!cameraOff);$("cameraBtn").classList.toggle("off",cameraOff);});
$("shareScreenBtn").addEventListener("click",async()=>{
  if(!peerConnection){return;}
  if(!navigator.mediaDevices?.getDisplayMedia){alert("Этот браузер не поддерживает демонстрацию экрана. Попробуй Chrome на компьютере или другое устройство с поддержкой screen capture.");return;}
  try{
    const display=await navigator.mediaDevices.getDisplayMedia({video:true});
    screenTrack=display.getVideoTracks()[0];
    const sender=peerConnection.getSenders().find(s=>s.track?.kind==="video");
    if(sender){await sender.replaceTrack(screenTrack);}
    else{peerConnection.addTrack(screenTrack,new MediaStream([screenTrack]));}
    $("localVideo").srcObject=display;
    screenTrack.onended=async()=>{const cam=localStream?.getVideoTracks()[0];const s=peerConnection?.getSenders().find(x=>x.track?.kind==="video");if(s&&cam)await s.replaceTrack(cam);$("localVideo").srcObject=localStream;};
    $("callStatus").textContent="Ты демонстрируешь экран";
  }catch(e){if(e.name!=="NotAllowedError")alert("Не удалось начать демонстрацию: "+e.message);}
});
function cleanupCall(removeChannel=true){
  if(peerConnection){peerConnection.close();peerConnection=null;}
  if(localStream){localStream.getTracks().forEach(t=>t.stop());localStream=null;}
  if(screenTrack){screenTrack.stop();screenTrack=null;}
  if(callChannel&&removeChannel){db.removeChannel(callChannel);callChannel=null;}
  $("localVideo").srcObject=null;$("remoteVideo").srcObject=null;
  $("callOverlay").classList.add("hidden");$("remotePlaceholder").classList.remove("hidden");
  isCaller=false;micMuted=false;cameraOff=false;
}

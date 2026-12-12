const $=id=>document.getElementById(id);
const profiles=[[1,'Анна Белова','Преподаватель'],[2,'Илья Соколов','Студент · два курса'],[3,'Мария Волкова','Студентка · один курс']];
let me, active, chats=[], first=0, last=0, remaining=false, loading=false;
const drafts=new Map();
async function request(path,data){
 const response=await fetch('/api/'+path,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Campus-Request':'1'},body:JSON.stringify(data)});
 const value=await response.json();if(!response.ok){const e=new Error(value.error);e.status=response.status;throw e;}return value;
}
function showError(error){$('notice').textContent=error.message;$('notice').hidden=false;}
function act(fn){return async event=>{event?.preventDefault();$('notice').hidden=true;try{await fn();}catch(e){if(e.status===401&&me)location.reload();else showError(e);}};}
function node(tag,text){const item=document.createElement(tag);item.textContent=text;return item;}
for(const [id,name,role] of profiles){
 const button=node('button',name);button.append(node('small',role));button.onclick=act(async()=>{await request('session',{user:id});location.reload();});$('profiles').append(button);
}
async function list(){
 chats=await request('chats');$('chats').replaceChildren();
 for(const chat of chats){const b=node('button',chat.name);b.append(node('small',chat.title+(chat.unread?' · Новых: '+chat.unread:'')));b.setAttribute('aria-current',String(chat.id===active));b.onclick=act(()=>select(chat));$('chats').append(b);}
 if(!chats.length)$('chats').append(node('small','Пока нет диалогов'));
}
function bubble(m){
 const mine=m.sender_id===me.id, item=node('div','');item.className='bubble'+(mine?' mine':'');
 item.append(node('small',(mine?'Вы':$('name').textContent)+' · '+new Date(m.created_at).toLocaleString('ru-RU')),document.createTextNode(m.body));return item;
}
let generation=0;
async function select(chat){
 const version=++generation;active=chat.id;first=last=0;remaining=false;
 $('empty').hidden=true;$('conversation').hidden=false;$('name').textContent=chat.name;$('course').textContent=chat.title;
 $('messages').replaceChildren();$('older').hidden=true;$('draft').value=drafts.get(active)?.text||'';
 const data=await request('chats/'+active+'/messages');if(version!==generation)return;
 $('messages').replaceChildren(...data.map(bubble));first=data[0]?.seq||0;last=data.at(-1)?.seq||0;
 remaining=first>1;$('older').hidden=!remaining;$('history').scrollTop=$('history').scrollHeight;
 await mark();await list();
}
async function mark(){if(active&&last&&document.visibilityState==='visible' && atBottom())await request('chats/'+active+'/read',{seq:last});}
function atBottom(){const h=$('history');return h.scrollHeight-h.scrollTop-h.clientHeight<45;}
async function refresh(){
 if(loading||!me||document.hidden)return;loading=true;
 try{const id=active,version=generation;
 if(id&&last>=0){const after=last, data=await request('chats/'+id+'/messages?after='+after);
 if(version===generation&&last===after){const bottom=atBottom();for(const m of data){$('messages').append(bubble(m));last=m.seq;if(!first)first=m.seq;}
 if(bottom&&data.length)$('history').scrollTop=$('history').scrollHeight;await mark();}}
 await list();
 }finally{loading=false;}
}
$('older').onclick=act(async()=>{const id=active, bound=first, version=generation;
 const data=await request('chats/'+id+'/messages?before='+bound);if(version!==generation||first!==bound)return;
 const h=$('history'),old=h.scrollHeight;$('messages').prepend(...data.map(bubble));first=data[0]?.seq||first;remaining=first>1&&data.length>0;$('older').hidden=!remaining;h.scrollTop+=h.scrollHeight-old;});
$('draft').oninput=()=>drafts.set(active,{text:$('draft').value,key:crypto.randomUUID()});
$('composer').onsubmit=act(async()=>{const id=active, draft=drafts.get(id);
 if(!draft?.text.trim())throw Error('Введите текст сообщения');
 const button=$('composer').querySelector('button');button.disabled=true;
 try{await request('chats/'+id+'/messages',draft);
 if(drafts.get(id)===draft){drafts.delete(id);if(active===id)$('draft').value='';}
 await refresh();}finally{button.disabled=false;}});
function options(select,items,label){select.replaceChildren(...items.map(item=>new Option(item[label],item.id)));}
async function peers(){const course=$('courses').value;$('open').disabled=true;options($('peers'),[],'name');
 const people=await request('peers?course='+course);if($('courses').value!==course)return;options($('peers'),people,'name');$('open').disabled=!people.length;}
$('start').onclick=act(async()=>{options($('courses'),await request('courses'),'title');await peers();$('picker').showModal();});
$('courses').onchange=act(peers);
$('open').onclick=act(async()=>{const chat=await request('chats',{course:$('courses').value,peer:$('peers').value});$('picker').close();await list();await select(chats.find(c=>c.id===chat.id));});
$('logout').onclick=act(async()=>{await request('logout',{});location.reload();});
try{me=await request('me');$('who').textContent=me.name;$('logout').hidden=false;$('login').hidden=true;$('workspace').hidden=false;await list();setInterval(act(refresh),2500);}catch(e){if(e.status!==401)showError(e);}

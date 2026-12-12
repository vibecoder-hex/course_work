import http from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import mysql from 'mysql2/promise';

const db = mysql.createPool({host:process.env.DB_HOST || '127.0.0.1', port:Number(process.env.DB_PORT || 3306),
  user:process.env.DB_USER || 'campus', password:process.env.DB_PASSWORD, database:process.env.DB_NAME || 'campus',
  timezone:'Z', connectionLimit:10});
const sessions = new Map();
const ttl = 8*60*60*1000;
setInterval(() => { for(const [key,s] of sessions) if(s.until<Date.now()) sessions.delete(key); }, 60000).unref();
const access = ` FROM conversations c JOIN conversation_members m ON m.conversation_id=c.id AND m.user_id=?
 JOIN enrollments e ON e.course_id=c.course_id AND e.user_id=m.user_id AND e.active=1 `;
function fail(status,message){ throw Object.assign(new Error(message),{status}); }
function number(value){ const n=Number(value); if(!Number.isSafeInteger(n)||n<0||n>2147483647) fail(400,'Некорректный номер'); return n; }
async function rows(sql,args=[],conn=db){return (await conn.execute(sql,args))[0];}
async function transaction(fn){
  const conn=await db.getConnection();
  try {await conn.beginTransaction(); const result=await fn(conn); await conn.commit(); return result;}
  catch(error){await conn.rollback(); throw error;} finally{conn.release();}
}
async function body(req){
  if(req.headers['x-campus-request']!=='1') fail(403,'Недопустимый запрос');
  let size=0; const chunks=[];
  for await(const chunk of req){ size+=chunk.length; if(size>24000) fail(413,'Запрос слишком велик'); chunks.push(chunk); }
  try{const data=JSON.parse(Buffer.concat(chunks).toString()||'{}'); if(!data||typeof data!=='object'||Array.isArray(data)) throw Error(); return data;}
  catch{fail(400,'Ожидается JSON');}
}
async function allowed(id,user,conn=db,lock=false){
 const [chat]=await rows('SELECT c.last_seq'+access+' WHERE c.id=?'+(lock?' FOR UPDATE':''),[user,id],conn);
 if(!chat) fail(404,'Диалог недоступен'); return chat;
}
const sendCookie=(res,value,age)=>res.setHeader('Set-Cookie',`campus=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}`);
async function api(req,res,url){
 const path=url.pathname, method=req.method;
 const token=(req.headers.cookie||'').match(/(?:^|; *)campus=([a-f0-9]+)/)?.[1];
 const data=method==='POST'?await body(req):{};
 if(path==='/api/session' && method==='POST'){
   // Standalone educational installation uses three explicitly selectable demo identities.
   const [person]=await rows('SELECT id,name FROM users WHERE id=?',[number(data.user)]);
   if(!person) fail(400,'Профиль недоступен');
   const key=randomBytes(32).toString('hex'); sessions.delete(token); sessions.set(key,{user:person.id,until:Date.now()+ttl});
   sendCookie(res,key,ttl/1000); return person;
 }
 const session=sessions.get(token); if(!session||session.until<Date.now()) fail(401,'Выберите учебный профиль');
 const user=session.user;
 if(path==='/api/logout' && method==='POST'){sessions.delete(token);sendCookie(res,'',0);return {};}
 if(path==='/api/me' && method==='GET') return (await rows('SELECT id,name FROM users WHERE id=?',[user]))[0];
 if(path==='/api/courses' && method==='GET') return rows('SELECT c.id,c.title FROM courses c JOIN enrollments e ON e.course_id=c.id WHERE e.user_id=? AND e.active=1 ORDER BY c.id',[user]);
 const peers=` FROM enrollments me JOIN enrollments peer ON peer.course_id=me.course_id AND peer.role<>me.role
 JOIN users u ON u.id=peer.user_id WHERE me.user_id=? AND me.course_id=? AND me.active=1 AND peer.active=1`;
 if(path==='/api/peers' && method==='GET') return rows('SELECT u.id,u.name'+peers+' ORDER BY u.name',[user,number(url.searchParams.get('course'))]);
 if(path==='/api/chats' && method==='GET') return rows(`SELECT c.id,k.title,u.name,
 (SELECT COUNT(*) FROM messages msg WHERE msg.conversation_id=c.id AND msg.sender_id<>m.user_id AND msg.seq>m.last_read_seq) unread`+access+
 ' JOIN courses k ON k.id=c.course_id JOIN users u ON u.id=IF(c.a=m.user_id,c.b,c.a) ORDER BY c.id DESC',[user]);
 if(path==='/api/chats' && method==='POST') return transaction(async conn=>{
   const course=number(data.course), peer=number(data.peer);
   if(!(await rows('SELECT u.id'+peers+' AND u.id=? FOR SHARE',[user,course,peer],conn)).length) fail(403,'Адресат недоступен');
   const a=Math.min(peer,user), b=Math.max(peer,user);
   const result=await rows('INSERT INTO conversations(course_id,a,b) VALUES(?,?,?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)',[course,a,b],conn);
   await rows('INSERT INTO conversation_members(conversation_id,user_id) VALUES(?,?),(?,?) ON DUPLICATE KEY UPDATE last_read_seq=last_read_seq',[result.insertId,a,result.insertId,b],conn);
   return {id:result.insertId};
 });
 const match=path.match(/^\/api\/chats\/(\d+)\/(messages|read)$/);
 if(!match) fail(404,'Адрес не найден');
 const id=number(match[1]);
 if(match[2]==='messages' && method==='GET'){
   await allowed(id,user);
   const forward=url.searchParams.has('after');
   const cursor=number(url.searchParams.get(forward?'after':'before')??2147483647);
   const list=await rows(`SELECT seq,sender_id,body,created_at FROM messages WHERE conversation_id=? AND seq ${forward?'>':'<'} ? ORDER BY seq ${forward?'ASC':'DESC'} LIMIT 30`,[id,cursor]);
   return forward?list:list.reverse();
 }
 if(method!=='POST') fail(405,'Метод недоступен');
 return transaction(async conn=>{
   const chat=await allowed(id,user,conn,true);
   if(match[2]==='read'){
     const seq=number(data.seq); if(seq>chat.last_seq) fail(400,'Сообщение отсутствует');
     await rows('UPDATE conversation_members SET last_read_seq=GREATEST(last_read_seq,?) WHERE conversation_id=? AND user_id=?',[seq,id,user],conn);return {};
   }
   const text=typeof data.text==='string'?data.text.trim():'';
   if(!text||[...text].length>2000) fail(400,'Введите от 1 до 2000 символов');
   if(typeof data.key!=='string'||!/^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(data.key)) fail(400,'Неверный ключ отправки');
   const [old]=await rows('SELECT seq,body FROM messages WHERE conversation_id=? AND sender_id=? AND request_id=?',[id,user,data.key],conn);
   if(old){if(old.body!==text) fail(409,'Ключ уже использован для другого текста');return {seq:old.seq};}
   const seq=chat.last_seq+1;
   await rows('INSERT INTO messages(conversation_id,seq,sender_id,body,request_id) VALUES(?,?,?,?,?)',[id,seq,user,text,data.key],conn);
   await rows('UPDATE conversations SET last_seq=? WHERE id=?',[seq,id],conn);return {seq};
 });
}
const assets={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/app.css':['app.css','text/css']};
http.createServer(async(req,res)=>{
 try{
   const url=new URL(req.url,'http://localhost');
   res.setHeader('Cache-Control','no-store');
   if(Object.hasOwn(assets,url.pathname)&&req.method==='GET'){
     const [file,type]=assets[url.pathname];res.setHeader('Content-Type',type+'; charset=utf-8');
     return res.end(await readFile(new URL('./public/'+file,import.meta.url)));
   }
   res.setHeader('Content-Type','application/json; charset=utf-8');
   res.end(JSON.stringify(await api(req,res,url)));
 }catch(err){if(!err.status) console.error(err);res.statusCode=err.status||500;res.end(JSON.stringify({error:err.status?err.message:'Ошибка сервера'}));}
}).listen(Number(process.env.PORT||3080),()=>console.log('Учебная почта запущена'));

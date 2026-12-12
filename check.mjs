import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

// Run against a local demo installation. Test messages remain visible in its history.
const base='http://127.0.0.1:3080/api/';
async function call(cookie,path,data,status=200){
  const res=await fetch(base+path,{method:data?'POST':'GET',headers:{cookie,'X-Campus-Request':'1','Content-Type':'application/json'},body:data?JSON.stringify(data):undefined});
  const payload=await res.json();
  assert.equal(res.status,status,JSON.stringify(payload));return payload;
}
async function login(user){
 const res=await fetch(base+'session',{method:'POST',headers:{'X-Campus-Request':'1','Content-Type':'application/json'},body:JSON.stringify({user})});
 assert.equal(res.status,200);return res.headers.get('set-cookie').split(';')[0];
}
const [teacher,student,third]=await Promise.all([1,2,3].map(login));
assert.deepEqual((await call(student,'peers?course=1')).map(p=>p.id),[1]);
console.log('1. Course recipients: OK');
const {id}=await call(student,'chats',{course:1,peer:1});
assert.equal((await call(teacher,'chats',{course:1,peer:2})).id,id);
console.log('2. Same course and pair reuse chat',id);
const messages='chats/'+id+'/messages', read='chats/'+id+'/read';
const draft={text:'Уточните, пожалуйста, какой ключ указать в задании?',key:randomUUID()};
const {seq}=await call(student,messages,draft);
await call(student,messages,{text:'   ',key:randomUUID()},400);
console.log('3. Valid message saved, blank rejected');
const history=await call(teacher,messages);
assert.equal(history.at(-1).seq,seq);assert.deepEqual(await call(teacher,messages),history);
console.log('4. History preserved on reload');
const unread=async()=>Number((await call(teacher,'chats')).find(c=>c.id===id).unread);
assert.ok(await unread()>0);await call(teacher,read,{seq});assert.equal(await unread(),0);
console.log('5. Unread count reset');
await call(third,messages,undefined,404);await call(third,messages,draft,404);
console.log('6. Non-member denied read and write');
assert.equal((await call(student,messages,draft)).seq,seq);
assert.equal((await call(student,messages)).at(-1).seq,seq);
console.log('7. Retry returns original sequence',seq);
const pair=await Promise.all([call(student,messages,{text:'Нужен ли составной индекс?',key:randomUUID()}),call(teacher,messages,{text:'Укажите первичный ключ и объясните выбор полей.',key:randomUUID()})]);
assert.deepEqual(pair.map(m=>m.seq).sort((a,b)=>a-b),[seq+1,seq+2]);
assert.deepEqual((await call(teacher,messages+'?after='+seq)).map(m=>m.seq),[seq+1,seq+2]);
console.log('8. Concurrent messages persisted:',seq+1,seq+2);

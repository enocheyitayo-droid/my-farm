import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {rmSync} from 'node:fs';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';

const db=fileURLToPath(new URL('./data/order-test.sqlite',import.meta.url));
const portProbe=createServer();
await new Promise(resolve=>portProbe.listen(0,'127.0.0.1',resolve));
const port=portProbe.address().port;
await new Promise((resolve,reject)=>portProbe.close(error=>error?reject(error):resolve()));
const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(port),DB_PATH:db,ADMIN_PASSWORD:'test-only-password-12345'},stdio:'pipe'});
let cookie='';
let serverError='';
let serverOutput='';
child.stderr.setEncoding('utf8');
child.stderr.on('data',chunk=>{serverError+=chunk;});
child.stdout.setEncoding('utf8');
child.stdout.on('data',chunk=>{serverOutput+=chunk;});

async function call(path,data,token){
  const response=await fetch(`http://127.0.0.1:${port}/api/${path}`,{method:data?'POST':'GET',headers:{'Content-Type':'application/json',Cookie:cookie,...(token?{'X-Access-Token':token}:{})},body:data?JSON.stringify(data):undefined});
  if(response.headers.get('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];
  return {status:response.status,data:await response.json()};
}

try{
  let ready=false;
  for(let attempt=0;attempt<50&&!ready;attempt++){
    if(child.exitCode!==null)throw Error(`Server exited ${child.exitCode}: ${serverOutput}${serverError}`);
    try{ready=(await fetch(`http://127.0.0.1:${port}/api/session`)).ok;}catch{}
    if(!ready)await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(ready,`Server failed to start: ${serverOutput}${serverError}`);
  const created=await call('request',{kind:'processing',name:'Test customer',phone:'08012345678',address:'Test address',date:'2030-01-01',window:'Morning',terms:true,chickens:10,turkeys:0});
  assert.equal(created.status,201);
  const {id,token}=created.data;
  assert.equal((await call('customer?id='+id)).status,400);
  assert.equal((await call('admin/list')).status,401);
  assert.equal((await call('customer?id='+id,undefined,token)).status,200);
  await call('login',{password:'test-only-password-12345'});
  await call('admin/settings',{teams:[{name:'Test team',capacity:100}],workingDays:[0,1,2,3,4,5,6],openHour:0,closeHour:24,minutesPerBird:1,travelBufferMinutes:0,bank:'Test bank instructions'});
  const quote=await call('admin/quote',{id,items:[{label:'Processing',quantity:10,rate:1000}],discount:0,required:5000,expiry:'2030-01-02T00:00:00Z',due:'2030-01-01',terms:'Test terms',total:1});
  assert.equal(quote.data.total,10000);
  cookie='';
  assert.equal((await call('accept?id='+id,{},token)).status,200);
  await call('payment?id='+id,{amount:5000,details:'Test reference'},token);
  let customer=(await call('customer?id='+id,undefined,token)).data;
  assert.equal(customer.status,'Awaiting Payment');
  assert.equal(customer.payments[0].verified,0);
  await call('login',{password:'test-only-password-12345'});
  await call('admin/verify',{id,payment:customer.payments[0].id});
  customer=(await call('customer?id='+id,undefined,token)).data;
  assert.equal(customer.status,'Awaiting Payment','Payment without capacity must not confirm');
  assert.equal((await call('admin/hold',{id,team:'Test team',start:Date.parse('2030-01-01T09:00:00+01:00'),workload:10})).status,200);
  await call('admin/verify',{id,payment:customer.payments[0].id});
  customer=(await call('customer?id='+id,undefined,token)).data;
  assert.equal(customer.status,'Confirmed');
  assert.equal(customer.payments.filter(p=>p.verified).reduce((sum,p)=>sum+p.amount,0),5000,'Duplicate verification must not duplicate payment');
  await call('admin/status',{id,status:'Team En Route'});
  await call('admin/status',{id,status:'Processing'});
  await call('admin/status',{id,status:'Completed'});
  assert.equal((await call('customer?id='+id,undefined,token)).data.status,'Completed');
  console.log('PASS: access control, quote totals, invoice acceptance, unverified payment, missing capacity, verified confirmation, idempotent verification, completion');
}finally{
  if(child.exitCode===null&&child.signalCode===null){
    child.kill();
    await new Promise(resolve=>child.once('exit',resolve));
  }
  for(const suffix of ['','-wal','-shm','-journal'])try{rmSync(db+suffix)}catch{}
}

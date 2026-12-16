import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {readFileSync,rmSync} from 'node:fs';
import {createServer} from 'node:net';
import {runInNewContext} from 'node:vm';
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
  assert.equal((await call('login',{password:'test-only-password-12345'})).status,200);
  const settings=(await call('admin/settings')).data;
  const variant=settings.catalog.find(p=>p.id==='chicken').variants.find(v=>v.id==='2-5kg');
  variant.price=17000;
  settings.zones=[{name:'Ikeja',fee:3000}];
  assert.equal((await call('admin/settings',settings)).status,200);

  const submitted=await call('request',{kind:'live',name:'Amina Sample',phone:'08012345678',email:'amina@example.com',date:'2030-01-01',window:'Morning',area:'Ikeja',address:'12 Sample Road, Ikeja',preparation:'live',fulfillment:'delivery',products:[{productId:'chicken',variantId:'2-5kg',quantity:1}],instructions:'Call on arrival',terms:true});
  assert.equal(submitted.status,201);
  const {id,token}=submitted.data;
  const record=(await call('admin/list')).data.find(order=>order.id===id);
  assert.ok(record,'submitted request must be visible to admin');
  assert.equal(record.status,'New Request');
  assert.equal(record.data.name,'Amina Sample');
  assert.equal(record.data.phone,'08012345678');
  assert.equal(record.data.email,'amina@example.com');
  assert.equal(record.data.products[0].variantLabel,'2.5 kg');
  assert.equal(record.data.products[0].unitPrice,17000);
  assert.deepEqual(record.data.pricing,{currency:'NGN',itemSubtotal:17000,deliveryFee:3000,totalOrderAmount:20000});
  assert.equal(record.data.instructions,'Call on arrival');
  assert.ok(record.created);
  assert.equal((await call('customer?id='+id,undefined,token)).status,200);
  const appSource=readFileSync(new URL('./public/app.js',import.meta.url),'utf8');
  const summaryStart=appSource.indexOf('orderSummary=(d,id)=>');
  const summaryEnd=appSource.indexOf('\nconst renderAdminBase=admin;',summaryStart);
  assert.ok(summaryStart>=0&&summaryEnd>summaryStart,'admin order details renderer must be present');
  const renderOrderSummary=runInNewContext(`let orderSummary;${appSource.slice(summaryStart,summaryEnd)};orderSummary`,{cash:value=>'NGN '+value,esc:value=>String(value??''),s:{siteQuestions:[]}});
  const detailHtml=renderOrderSummary(record.data,id);
  const whatsappHref=detailHtml.match(/href="(https:\/\/wa\.me\/[^"]+)"/)?.[1];
  assert.ok(whatsappHref,'admin order details should provide a WhatsApp action');
  assert.ok(whatsappHref.startsWith('https://wa.me/2348012345678?text='));
  assert.match(new URL(whatsappHref).searchParams.get('text'),/Hello Amina Sample, thank you for your request/);

  variant.price=22000;
  assert.equal((await call('admin/settings',settings)).status,200);
  const historical=(await call('admin/list')).data.find(order=>order.id===id);
  assert.equal(historical.data.products[0].unitPrice,17000,'catalog edits must not change historical prices');
  assert.equal(historical.data.pricing.totalOrderAmount,20000);

  for(const status of ['Contacted','Awaiting Payment','Payment Confirmed','Processing','Completed']){
    assert.equal((await call('admin/status',{id,status})).status,200);
  }
  const updated=(await call('admin/list')).data.find(order=>order.id===id);
  assert.equal(updated.status,'Completed');
  console.log('PASS: saved live order, customer details, selected price snapshot, configured delivery total, admin visibility and status updates');
}finally{
  if(child.exitCode===null&&child.signalCode===null){
    child.kill();
    await new Promise(resolve=>child.once('exit',resolve));
  }
  for(const suffix of ['','-wal','-shm','-journal'])try{rmSync(db+suffix)}catch{}
}

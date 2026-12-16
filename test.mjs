import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync} from 'node:fs';import {orderPricing,price,reserve} from './domain.mjs';
test('item totals, minimum charge and discount are calculated server-side',()=>{assert.equal(price([{label:'Chicken',quantity:10,rate:1000},{label:'Travel',quantity:1,rate:2000}],500,0),11500);assert.equal(price([{label:'Chicken',quantity:1,rate:1000}],500,5000),4500);assert.throws(()=>price([{label:'x',quantity:-1,rate:5}],0,0));assert.throws(()=>price([{label:'x',quantity:1,rate:5}],6,0));});
test('order pricing snapshots selected option prices and only configured delivery fees',()=>{const products=[{unitPrice:17000,quantity:1}];assert.deepEqual(orderPricing(products,{preparation:'live',fulfillment:'delivery',area:'Ikeja'},[{name:'Ikeja',fee:3000}]),{currency:'NGN',itemSubtotal:17000,deliveryFee:3000,totalOrderAmount:20000});assert.deepEqual(orderPricing(products,{preparation:'live',fulfillment:'delivery',area:'Unknown'},[{name:'Ikeja',fee:3000}]),{currency:'NGN',itemSubtotal:17000,deliveryFee:null,totalOrderAmount:null});assert.deepEqual(orderPricing(products,{preparation:'live',fulfillment:'pickup'},[]),{currency:'NGN',itemSubtotal:17000,deliveryFee:0,totalOrderAmount:17000});assert.equal(orderPricing([{unitPrice:null,quantity:1}],{preparation:'live',fulfillment:'pickup'}).totalOrderAmount,null);});
test('overlapping reservations conflict and expired holds release capacity',()=>{const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('./migration.sql',import.meta.url),'utf8'));for(const id of ['a','b'])db.prepare('INSERT INTO requests(id,token,data,created) VALUES(?,?,?,?)').run(id,id,'{}','now');const h={team:'A',start:200000,end:300000,workload:10,capacity:10,minutes:1};reserve(db,'a',h,100000);assert.throws(()=>reserve(db,'b',h,100000),/conflict/);reserve(db,'b',h,170000);assert.equal(db.prepare('SELECT COUNT(*) n FROM holds').get().n,1);db.prepare('UPDATE holds SET confirmed=1').run();assert.throws(()=>reserve(db,'a',h,180000),/conflict/);});

import postgres from 'postgres';
import { decodeData } from './lib/data.mjs';
import { readFileSync as readSource } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('Neon JSONB objects and legacy strings render the same order and WhatsApp draft', async () => {
  const db=postgres({transform:{value:{from:decodeData}}});
  const customer={name:'Amina',phone:'+234 (0)801 234 5678',address:'1 Example Street',
    products:[{productName:'Chicken',variantLabel:'2 kg',quantity:2,unitPrice:5000}]};
  const column={name:'data',type:3802};
  const read=value=>db.options.transform.value.from(db.options.parsers[3802](db.options.serializers[3802](value)),column);
  const source=readSource(new URL('./public/app.js',import.meta.url),'utf8');
  const render=runInNewContext(source.slice(source.indexOf('function orderSummary('),source.indexOf('const renderAdminBase'))+';orderSummary',{esc:String,cash:String});
  for(const value of [db.json(customer).value,JSON.stringify(customer)]){
    const data=read(value);
    assert.deepEqual(data,customer);
    const html=render(data,'KDF-test');
    assert.match(html,/1 Example Street/);
    const link=new URL(html.match(/href="(https:[^"]+)"/)[1]);
    assert.equal(link.pathname,'/2348012345678');
    assert.match(link.searchParams.get('text'),/Amina.*KDF-test.*Chicken.*2 kg.*make any changes/);
  }
  assert.equal(decodeData('unchanged',{name:'details'}),'unchanged');
  await db.end();
});

import {invoiceEditor} from './public/invoice-editor.js';
import {invoicePdf} from './lib/invoice.mjs';

test('invoice editor carries delivery once and switches to billing corrections after acceptance',()=>{
  const r={id:'sample',quotes:[],invoices:[],data:{products:[{productName:'Chicken',variantLabel:'Large',quantity:2,unitPrice:17000}],fulfillment:'delivery',pricing:{deliveryFee:2000}}};
  const render=()=>invoiceEditor(r,{minimum:0},{esc:String,field:()=>'',text:()=>''});
  const draft=render();
  assert.equal(draft.match(/data-delivery="true"/g).length,1);
  assert.match(draft,/value="2000"/);
  r.invoices.push({id:'INV-1',created:new Date(),data:{}});
  assert.match(render(),/Edit invoice details/);
  assert.doesNotMatch(render(),/Issue quote/);
});

test('long invoice renders multiple PDF pages',async()=>{
  const items=Array.from({length:30},()=>({label:'Chicken',quantity:1,rate:1000}));
  const doc=await invoicePdf({id:'INV-1',created:new Date(),data:{items,total:30000,required:30000,due:'2027-01-01'}},{name:'Sample',address:'Example street'},{brand:'Test farm',phone:'08012345678'},0);
  assert.equal(doc.subarray(0,4).toString(),'%PDF');
  assert.ok(doc.toString('latin1').split('/Type /Page\n').length>2);
});

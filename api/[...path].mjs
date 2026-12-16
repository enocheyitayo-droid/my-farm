import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { sql } from '../lib/db.mjs';
import { createSession, isAdmin, tokenHash, constantTimeTextEqual } from '../lib/auth.mjs';
import { integer, orderPricing, price, states } from '../domain.mjs';
import { notificationContent } from '../mailer.mjs';

export const config = { api: { bodyParser: false } };
const now = () => new Date().toISOString();
const uid = p => `${p}-${randomBytes(8).toString('hex')}`;
const defaults = {brand:'Kings Delights Farms',phone:'2349033361617',email:'',hours:'',areas:'',cateringUrl:'/',preparation:'Preparation requirements will be confirmed with your quote.',terms:'Orders are requests until stock, delivery and price are confirmed by the farm.',packaging:false,siteQuestions:[],rates:[],zones:[],minimum:0,depositPercent:null,bank:'',teams:[],workingDays:[1,2,3,4,5,6],openHour:8,closeHour:18,blockedDates:[],minutesPerBird:5,travelBufferMinutes:60,holdMinutes:1440,offers:[],catalog:[{id:'chicken',name:'Chicken',active:true,variants:[{id:'2-5kg',label:'2.5 kg',price:17000,available:true},{id:'3-5kg',label:'3.5 kg',price:22000,available:true},{id:'4-5kg',label:'4.5 kg',price:25000,available:true},{id:'5-5kg',label:'5.5 kg',price:35000,available:true}]},{id:'noiler',name:'Noiler',active:true,variants:[{id:'male',label:'Male (12 months)',price:35000,available:true},{id:'female',label:'Female (12 months)',price:25000,available:true}]},{id:'broiler',name:'Broiler',active:true,variants:[{id:'2-5kg',label:'2.5 kg',price:17000,available:true},{id:'3-5kg',label:'3.5 kg',price:22000,available:true},{id:'4-5kg',label:'4.5 kg',price:25000,available:true},{id:'5-5kg',label:'5.5 kg',price:35000,available:true}]},{id:'old-layer',name:'Old Layer',active:true,variants:[{id:'ask-size',label:'Available size — price on request',price:null,available:true}]},{id:'local-turkey',name:'Local Turkey',active:true,variants:[{id:'female',label:'Female',price:40000,available:true},{id:'male',label:'Male',price:85000,available:true}]},{id:'imported-turkey',name:'Imported Turkey',active:true,variants:[{id:'standard',label:'Imported Turkey',price:150000,available:true}]},{id:'ram',name:'Ram',active:true,variants:[{id:'standard',label:'Available ram',price:null,available:true}]},{id:'goat',name:'Goat',active:true,variants:[{id:'standard',label:'Available goat',price:null,available:true}]},{id:'cow',name:'Cow',active:true,variants:[{id:'standard',label:'Available cow',price:null,available:true}]}]};

async function getSettings(db=sql) {
  const rows = await db`INSERT INTO settings (id,data) VALUES (1,${sql.json(defaults)}::jsonb) ON CONFLICT (id) DO NOTHING RETURNING data`;
  if (rows.length) return {...defaults,...rows[0].data};
  const [row] = await db`SELECT data FROM settings WHERE id=1`;
  const saved={...defaults,...row.data};
  const catalog=Array.isArray(saved.catalog)?saved.catalog:[];
  const known=new Set(catalog.map(p=>p.id));
  saved.catalog=[...catalog,...defaults.catalog.filter(p=>!known.has(p.id))];
  return saved;
}
async function audit(actor,action,id='',db=sql) { await db`INSERT INTO audit (actor,action,request_id,created) VALUES (${actor},${action},${id},${now()})`; }
async function logNotice(id,event,status,detail) { await sql`INSERT INTO notifications (request_id,event,status,detail,created) VALUES (${id},${event},${status},${detail},${now()})`; }
const norm = r => r ? {...r,created:r.created instanceof Date?r.created.toISOString():r.created} : r;
async function getRequest(id,db=sql) { const [r] = await db`SELECT * FROM requests WHERE id=${id}`; return norm(r); }
async function requestAccess(req,url,adminOk=false) {
  const id=url.searchParams.get('id'); const [r]=await sql`SELECT * FROM requests WHERE id=${id}`;
  if(!r) throw Object.assign(new Error('Request not found'),{status:404});
  if(adminOk && await isAdmin(req)) return norm(r);
  const provided=req.headers['x-access-token']||'';
  if(!provided||!constantTimeTextEqual(tokenHash(provided),r.token_hash)) throw Object.assign(new Error('Access denied'),{status:403});
  return norm(r);
}
async function related(requestId,db=sql) {
  const [quotes,invoices,payments,gateway,hold]=await Promise.all([
    db`SELECT id,request_id,data,accepted,created FROM quotes WHERE request_id=${requestId} ORDER BY created`,
    db`SELECT id,request_id,quote_id,data,created FROM invoices WHERE request_id=${requestId} ORDER BY created`,
    db`SELECT * FROM payments WHERE request_id=${requestId} ORDER BY created`,
    db`SELECT reference,amount,authorization_url,status,created,paid_at FROM paystack_transactions WHERE request_id=${requestId} ORDER BY created DESC LIMIT 1`,
    db`SELECT team,start,"end",expires,confirmed,workload FROM holds WHERE request_id=${requestId}`
  ]);
  return {quotes:quotes.map(norm),invoices:invoices.map(norm),payments:payments.map(norm),gateway:norm(gateway[0]),hold:hold[0]?{...hold[0],start:Number(hold[0].start),end:Number(hold[0].end),expires:Number(hold[0].expires)}:null};
}
async function summary(r,isAdmin=false) {
  const [rel]=await Promise.all([related(r.id)]);
  const out={id:r.id,data:r.data,status:r.status,created:r.created,...rel};
  if(isAdmin){const [auditRows,notices]=await Promise.all([sql`SELECT * FROM audit WHERE request_id=${r.id} ORDER BY id`,sql`SELECT * FROM notifications WHERE request_id=${r.id} ORDER BY id`]);out.internal_notes=r.internal_notes;out.audit=auditRows.map(norm);out.notifications=notices.map(norm);}
  return out;
}
async function notifyAutomation(id,event) {
  const endpoint=process.env.N8N_WEBHOOK_URL||process.env.N8N_WEBHOOK,secret=process.env.N8N_WEBHOOK_SECRET;
  if(!endpoint||!secret)return {status:'Unavailable',detail:'n8n webhook not configured'};
  let target;try{target=new URL(endpoint);if(target.protocol!=='https:')throw Error();}catch{return {status:'Unavailable',detail:'Invalid n8n webhook URL'};}
  const r=await getRequest(id);if(!r)return {status:'Unavailable',detail:'Request not found'};
  const [quote]=await sql`SELECT data FROM quotes WHERE request_id=${id} ORDER BY created DESC LIMIT 1`;
  const [payment]=await sql`SELECT reference,amount,authorization_url,status FROM paystack_transactions WHERE request_id=${id} ORDER BY created DESC LIMIT 1`;
  const [invoice]=await sql`SELECT id,data FROM invoices WHERE request_id=${id} ORDER BY created DESC LIMIT 1`;
  const payload={event,reference:id,created:r.created,status:r.status,payment:payment||null,customer:{name:r.data.name,phone:r.data.phone,email:r.data.email||'',address:r.data.address||'',area:r.data.area||'',whatsappOptIn:r.data.whatsappOptIn===true},customerLink:process.env.PUBLIC_URL?.startsWith('https://')?process.env.PUBLIC_URL.replace(/\/$/,'')+'/farms/customer#'+new URLSearchParams({id:r.id,token:r.token_value}):'',order:{kind:r.data.kind,products:r.data.products||[],preparation:r.data.preparation||'',fulfillment:r.data.fulfillment||'',date:r.data.date,window:r.data.window||'',totalEstimate:r.data.totalEstimate??null},quote:quote?.data||null,invoice:invoice?{...invoice.data,id:invoice.id}:null};
  const raw=JSON.stringify(payload),signature=createHmac('sha256',secret).update(raw).digest('hex');
  let status='Failed',detail='Webhook request failed';
  try{const response=await fetch(target,{method:'POST',headers:{'Content-Type':'application/json','X-KDF-Signature':signature,'X-KDF-Webhook-Secret':secret,'X-KDF-Event':event},body:raw,signal:AbortSignal.timeout(8000)});status=response.ok?'Accepted':'Failed';detail=response.ok?'n8n accepted the event':'n8n returned HTTP '+response.status;}catch{}
  await logNotice(id,'n8n: '+event,status,detail);return {status,detail};
}
async function sendMail(mail) {
  const resendKey=process.env.RESEND_API_KEY||process.env.RESEND_KEY;
  if(!resendKey||!process.env.EMAIL_FROM||!mail.to)return {status:'Unavailable',detail:'Email provider or recipient not configured'};
  const test=process.env.EMAIL_MODE!=='live',to=test?process.env.EMAIL_TEST_TO:mail.to;
  if(!to)return {status:'Unavailable',detail:'Development email needs EMAIL_TEST_TO'};
  try{const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+resendKey,'Content-Type':'application/json'},body:JSON.stringify({from:process.env.EMAIL_FROM,to:[to],subject:(test?'[TEST] ':'')+mail.subject,text:mail.text}),signal:AbortSignal.timeout(15000)});return {status:response.ok?'Accepted':'Failed',detail:response.ok?(test?'Provider accepted (test recipient)':'Provider accepted request'):'Provider rejected: HTTP '+response.status};}catch{return {status:'Failed',detail:'Email connection failed'};}
}
async function notify(id,event) {
  const r=await getRequest(id);if(!r)return [];
  const row={id:r.id,token:r.token_value,data:JSON.stringify(r.data)};
  const content=notificationContent(row,event,process.env.PUBLIC_URL,'2349033361617');
  const mails=[{to:r.data.email,...content,event}];
  if(event==='Request received')mails.push({to:process.env.ADMIN_NOTIFICATION_EMAIL||process.env.ADMIN_EMAIL,subject:'New '+(r.data.kind==='live'?'live poultry order':'processing request')+' — '+id,text:`New request ${id}\nCustomer: ${r.data.name}\nPhone: ${r.data.phone}\nDate: ${r.data.date}\nItems: ${(r.data.products||[]).map(p=>`${p.productName} ${p.variantLabel} x ${p.quantity}`).join('; ')}\nArea: ${r.data.area||''}`,event:'New request admin alert'});
  return Promise.all(mails.map(async m=>{const result=await sendMail(m);await logNotice(id,m.event,result.status,result.detail);return {event:m.event,...result};}));
}
async function initializePaystack(requestId) {
  const key=process.env.PAYSTACK_SECRET_KEY||process.env.PAYSTACK_SECRET;if(!key)return {status:'Unavailable',detail:'Paystack is not configured'};
  const r=await getRequest(requestId);const [invoice]=await sql`SELECT * FROM invoices WHERE request_id=${requestId} ORDER BY created DESC LIMIT 1`;
  if(!r||!invoice)return {status:'Unavailable',detail:'Accepted invoice not found'};
  if(!r.data.email)return {status:'Unavailable',detail:'Customer email is needed for Paystack checkout'};
  const [existing]=await sql`SELECT reference,amount,authorization_url,status FROM paystack_transactions WHERE request_id=${requestId} AND invoice_id=${invoice.id} AND status='pending' ORDER BY created DESC LIMIT 1`;
  if(existing?.authorization_url)return {status:existing.status,reference:existing.reference,url:existing.authorization_url,amount:existing.amount/100};
  const amount=integer(invoice.data.required,'required payment',1)*100,reference=uid('KDFPAY');
  try{const response=await fetch('https://api.paystack.co/transaction/initialize',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({email:r.data.email,amount,currency:'NGN',reference,metadata:{request_id:requestId,invoice_id:invoice.id}}),signal:AbortSignal.timeout(15000)});const result=await response.json();if(!response.ok||!result.status||!result.data?.authorization_url)return {status:'Failed',detail:'Paystack could not initialize checkout'};await sql.begin(async tx=>{const [latest]=await tx`SELECT data FROM invoices WHERE id=${invoice.id} FOR UPDATE`;if(latest.data.required*100!==amount)throw Error("Invoice changed");await tx`INSERT INTO paystack_transactions(reference,request_id,invoice_id,amount,authorization_url,status,created) VALUES(${reference},${requestId},${invoice.id},${amount},${result.data.authorization_url},'pending',${now()})`;});return {status:'pending',reference,url:result.data.authorization_url,amount:amount/100};}catch{return {status:'Failed',detail:'Paystack connection failed'};}
}
function billingFields(body){
  const fields={};
  for(const [key,max] of Object.entries({billTo:150,billingAddress:1000,deliveryMethod:80,issuedOn:10,customerReference:100,invoiceNote:1000})){
    const value=String(body[key]??'').trim();
    if(value.length>max)throw Error('Too long: '+key);
    if(value||key==='customerReference'||key==='invoiceNote')fields[key]=value;
  }
  if(fields.issuedOn&&!/^\d{4}-\d{2}-\d{2}$/.test(fields.issuedOn))throw Error('Invalid issue date');
  return fields;
}
async function rawBody(req) { if(req.body!==undefined) return Buffer.isBuffer(req.body)?req.body.toString('utf8'):typeof req.body==='string'?req.body:JSON.stringify(req.body); let value='';for await(const c of req){value+=c;if(value.length>65536)throw Error('Request too large');}return value; }
function cookie(res,name,value,maxAge) { res.setHeader('Set-Cookie',`${name}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${process.env.NODE_ENV==='production'?'; Secure':''}`); }
function json(res,status,data){res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.end(JSON.stringify(data));}
function verifyPaystack(raw,signature,secret){if(!secret||!signature||!/^[a-f0-9]{128}$/i.test(signature))return false;const expected=createHmac('sha512',secret).update(raw).digest(),received=Buffer.from(signature,'hex');return expected.length===received.length&&timingSafeEqual(expected,received);}
async function rateLimit(req,key,max,windowSeconds){const forwarded=String(req.headers['x-forwarded-for']||'').split(',').map(x=>x.trim()).filter(Boolean);const ip=String(req.headers['x-real-ip']||forwarded.at(-1)||'unknown');const id=`${key}:${ip}`;const [row]=await sql`INSERT INTO rate_limits(key,count,window_started) VALUES(${id},1,now()) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN rate_limits.window_started < now()-(${windowSeconds}*interval '1 second') THEN 1 ELSE rate_limits.count+1 END,window_started=CASE WHEN rate_limits.window_started < now()-(${windowSeconds}*interval '1 second') THEN now() ELSE rate_limits.window_started END RETURNING count`;await sql`DELETE FROM rate_limits WHERE window_started < now()-interval '2 days'`;if(row.count>max)throw Object.assign(new Error('Too many attempts. Try again later.'),{status:429});}

export default async function handler(req,res) {
  const url=new URL(req.url,'https://vercel.invalid'),path=url.pathname.replace(/^\/api\/?/,'').replace(/\/$/,'');
  let raw='',body={};
  try {
    if(req.method==='POST'){raw=await rawBody(req);body=JSON.parse(raw||'{}');}
    if(req.method==='OPTIONS'){res.statusCode=204;return res.end();}
    if(req.method==='POST'&&req.headers.origin){const proto=req.headers['x-forwarded-proto']||'https';if(req.headers.origin!==`${proto}://${req.headers.host}`)return json(res,403,{error:'Origin rejected'});}
    if(req.method==='GET'&&path==='settings'){const s=await getSettings();return json(res,200,{brand:s.brand,phone:s.phone,hours:s.hours,areas:s.areas,cateringUrl:s.cateringUrl,preparation:s.preparation,terms:s.terms,packaging:s.packaging,siteQuestions:s.siteQuestions,catalog:s.catalog,paystackEnabled:!!(process.env.PAYSTACK_SECRET_KEY||process.env.PAYSTACK_SECRET)});}
    if(req.method==='GET'&&path==='session')return json(res,200,{admin:await isAdmin(req)});
    if(path==='login'&&req.method==='POST'){
      await rateLimit(req,'admin-login',10,600);
      if(!process.env.ADMIN_PASSWORD||process.env.ADMIN_PASSWORD.length<8||!constantTimeTextEqual(body.password||'',process.env.ADMIN_PASSWORD))return json(res,401,{error:'Invalid login or admin password not configured (minimum 8 characters)'});
      const session=await createSession();cookie(res,'farms_session',session,28800);return json(res,200,{ok:true});
    }
    if(path==='logout'){cookie(res,'farms_session','',0);return json(res,200,{ok:true});}
    if(path==='request'&&req.method==='POST'){
      await rateLimit(req,'order-request',10,3600);
      if(body.website)throw Error('Submission rejected');
      for(const key of ['name','phone','address','area']) body[key]=typeof body[key]==='string'?body[key].trim():'';
      if(!['processing','live'].includes(body.kind)||!body.name||!body.phone||!body.date||!body.terms)throw Error('Complete required fields and acknowledge terms');
      if(body.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email))throw Error('Invalid email address');
      if(String(body.name).length>150||String(body.address||'').length>1000||body.phone.replace(/\D/g,'').length<7||!/^[+]?[0-9 ()-]{7,25}$/.test(body.phone))throw Error('Invalid customer details');
      if(body.kind==='live'){
        const s=await getSettings();if(!Array.isArray(body.products)||!body.products.length||body.products.length>20)throw Error('Add at least one bird to your request');
        const products=body.products.map(line=>{const p=s.catalog.find(x=>x.id===line.productId&&x.active),v=p?.variants?.find(x=>x.id===line.variantId&&x.available);if(!p||!v)throw Error('That bird or size is no longer available');const quantity=integer(line.quantity,'quantity',1,1000);return {productId:p.id,productName:p.name,variantId:v.id,variantLabel:v.label,quantity,unitPrice:Number.isSafeInteger(v.price)&&v.price>0?v.price:null};});
        if(!['live','dressed','home-processing'].includes(body.preparation))throw Error('Choose how the birds should be prepared');
        if(body.preparation!=='home-processing'&&!['pickup','delivery'].includes(body.fulfillment))throw Error('Choose pickup or delivery');
        if((body.preparation==='home-processing'||body.fulfillment==='delivery')&&!body.address)throw Error('Address is required for home service or delivery');if((body.preparation==='home-processing'||body.fulfillment==='delivery')&&!body.area)throw Error('Area or neighbourhood is required for delivery or home service');if(!['Morning','Afternoon','Flexible'].includes(body.window||'Flexible'))throw Error('Choose a valid preferred time');
        body.instructions=String(body.instructions||'').slice(0,1000);if(!/^\d{4}-\d{2}-\d{2}$/.test(body.date)||new Date(body.date+'T23:59:59+01:00')<new Date())throw Error('Choose a future preferred date');
        const total=products.reduce((n,x)=>n+x.quantity,0);body.products=products;body.fulfillment=body.preparation==='home-processing'?'home-service':body.fulfillment;body.address=String(body.address||'').slice(0,1000);body.area=String(body.area||'').slice(0,120);body.window=String(body.window||'Flexible').slice(0,40);body.chickens=products.filter(x=>!/turkey/i.test(x.productName)).reduce((n,x)=>n+x.quantity,0);body.turkeys=total-body.chickens;body.pricing=orderPricing(products,{preparation:body.preparation,fulfillment:body.preparation==='home-processing'?'home-service':body.fulfillment,area:body.area},s.zones);body.itemSubtotal=body.pricing.itemSubtotal;body.deliveryFee=body.pricing.deliveryFee;body.totalOrderAmount=body.pricing.totalOrderAmount;body.totalEstimate=body.pricing.itemSubtotal;body.whatsappOptIn=body.whatsappOptIn===true;
      }else{if(!body.address)throw Error('Address is required');integer(body.chickens,'chickens',0,10000);integer(body.turkeys,'turkeys',0,10000);if(body.chickens+body.turkeys<1)throw Error('At least one bird required');}
      const id=uid('KDF'),token=randomBytes(32).toString('hex'),created=now();body.submittedAt=created;if(!body.pricing)body.pricing={currency:'NGN',itemSubtotal:null,deliveryFee:null,totalOrderAmount:null};const [saved]=await sql`INSERT INTO requests(id,token_hash,token_value,data,status,created) VALUES(${id},${tokenHash(token)},${token},${sql.json(body)}::jsonb,'New Request',${created}) RETURNING id`;if(!saved)throw Error('Order could not be saved');await audit('customer','Request submitted',id);const notifications=await notify(id,'Request received');const automation=body.kind==='live'?await notifyAutomation(id,'order_received'):null;return json(res,201,{id,token,email:notifications[0],emailMode:process.env.EMAIL_MODE==='live'?'live':'test',automation});
    }
    if(path==='paystack/initialize'){const r=await requestAccess(req,url);const payment=await initializePaystack(r.id);if(!payment.url)return json(res,400,{error:payment.detail||'Paystack checkout unavailable'});return json(res,200,payment);}
    if(path==='paystack/webhook'&&req.method==='POST'){
      if(!verifyPaystack(raw,req.headers['x-paystack-signature'],process.env.PAYSTACK_SECRET_KEY||process.env.PAYSTACK_SECRET))return json(res,401,{error:'Invalid signature'});
      if(body.event!=='charge.success')return json(res,200,{ok:true});const d=body.data||{};const [payment]=await sql`SELECT * FROM paystack_transactions WHERE reference=${d.reference}`;if(!payment||d.status!=='success'||d.currency!=='NGN'||Number(d.amount)!==payment.amount)return json(res,400,{error:'Payment does not match an open order'});if(payment.status==='success')return json(res,200,{ok:true});
      const claimed=await sql.begin(async tx=>{const [updated]=await tx`UPDATE paystack_transactions SET status='success',paid_at=${now()} WHERE reference=${payment.reference} AND status<>'success' RETURNING reference`;if(!updated)return false;await tx`INSERT INTO payments(id,request_id,amount,verified,details,created) VALUES(${uid('PAY')},${payment.request_id},${payment.amount/100},true,${'Paystack reference '+payment.reference},${now()})`;const [invoice]=await tx`SELECT data FROM invoices WHERE id=${payment.invoice_id}`,[r]=await tx`SELECT data FROM requests WHERE id=${payment.request_id}`,[paid]=await tx`SELECT COALESCE(SUM(amount),0)::int AS total FROM payments WHERE request_id=${payment.request_id} AND verified=true`,[hold]=await tx`SELECT * FROM holds WHERE request_id=${payment.request_id}`;if(invoice&&r&&paid.total>=invoice.data.required&&((r.data.kind==='live'&&r.data.preparation!=='home-processing')||(hold&&(hold.confirmed||Number(hold.expires)>Date.now())))){await tx`UPDATE holds SET confirmed=true WHERE request_id=${payment.request_id}`;await tx`UPDATE requests SET status='Confirmed' WHERE id=${payment.request_id}`;}await audit('customer','Paystack payment verified',payment.request_id,tx);return true;});if(!claimed)return json(res,200,{ok:true});await notify(payment.request_id,'Payment verified');await notifyAutomation(payment.request_id,'payment_confirmed');return json(res,200,{ok:true});
    }
    if(path==='customer'){const r=await requestAccess(req,url,true);return json(res,200,await summary(r,await isAdmin(req)));}
    if(path==='accept'){
      const r=await requestAccess(req,url);const [q]=await sql`SELECT * FROM quotes WHERE request_id=${r.id} ORDER BY created DESC LIMIT 1`;if(!q)throw Error('No quote');if(new Date(q.data.expiry)<=new Date())throw Error('Quote expired');if(q.accepted||q.data.adminIssued)return json(res,200,{ok:true});const s=await getSettings();
      await sql.begin(async tx=>{await tx`SELECT id FROM requests WHERE id=${r.id} FOR UPDATE`;const [latest]=await tx`SELECT id FROM quotes WHERE request_id=${r.id} ORDER BY created DESC LIMIT 1`;if(latest.id!==q.id)throw Error('Quote changed. Refresh your order.');await tx`UPDATE quotes SET accepted=true WHERE id=${q.id}`;await tx`INSERT INTO invoices(id,request_id,quote_id,data,created) VALUES(${uid('INV')},${r.id},${q.id},${sql.json({...q.data,bank:s.bank})}::jsonb,${now()})`;await tx`UPDATE requests SET status='Awaiting Payment' WHERE id=${r.id}`;});await audit('customer','Quote accepted; invoice issued',r.id);await notify(r.id,'Invoice issued');const payment=await initializePaystack(r.id);const automation=await notifyAutomation(r.id,'payment_requested');return json(res,200,{ok:true,payment,automation});
    }
    if(path==='payment'){
      const r=await requestAccess(req,url);await sql.begin(async tx=>{const [invoice]=await tx`SELECT id FROM invoices WHERE request_id=${r.id} FOR UPDATE`;if(!invoice)throw Error('Invoice required');integer(body.amount,'amount',1);await tx`INSERT INTO payments(id,request_id,amount,verified,details,created) VALUES(${uid('PAY')},${r.id},${body.amount},false,${String(body.details||'').slice(0,2000)},${now()})`;});await audit('customer','Payment details submitted; awaiting verification',r.id);return json(res,200,{ok:true});
    }
    if(path==='change') {const r=await requestAccess(req,url);if(!['Cancelled','Reschedule Requested'].includes(body.status))throw Error('Invalid request');await audit('customer',body.status+': '+String(body.reason||'').slice(0,1000),r.id);await sql`UPDATE requests SET status='Reschedule Requested' WHERE id=${r.id}`;return json(res,200,{ok:true});}
    if(path==='pdf') {
      const r=await requestAccess(req,url,true);const [invoice]=await sql`SELECT * FROM invoices WHERE request_id=${r.id} AND id=${url.searchParams.get('invoice')}`;if(!invoice)throw Error('Invoice not found');const s=await getSettings(),customer=r.data;const [paid]=await sql`SELECT COALESCE(SUM(amount),0)::int AS total FROM payments WHERE request_id=${r.id} AND verified=true`;const {invoicePdf}=await import('../lib/invoice.mjs');const doc=await invoicePdf(invoice,customer,s,paid.total);res.statusCode=200;res.setHeader('Content-Type','application/pdf');res.setHeader('Cache-Control','no-store');res.setHeader('Content-Disposition',`attachment; filename="${invoice.id}.pdf"`);return res.end(doc);
    }
    if(path.startsWith('admin/')) {
      if(!await isAdmin(req))return json(res,401,{error:'Admin login required'});
      if(path==='admin/list'){const records=await sql`SELECT * FROM requests ORDER BY created DESC`;return json(res,200,await Promise.all(records.map(async r=>summary(norm(r),true))));}
      if(path==='admin/settings'){
        if(req.method==='GET')return json(res,200,await getSettings());const s={...defaults,...body};integer(s.minimum,'minimum');if(s.depositPercent!==null)integer(s.depositPercent,'deposit percent',1,100);integer(s.openHour,'opening hour',0,23);integer(s.closeHour,'closing hour',s.openHour+1,24);integer(s.minutesPerBird,'duration',1,120);integer(s.travelBufferMinutes,'travel buffer',0,1440);integer(s.holdMinutes,'hold duration',1,10080);if(!Array.isArray(s.teams)||!Array.isArray(s.zones)||!Array.isArray(s.rates)||!Array.isArray(s.catalog))throw Error('Invalid settings');for(const p of s.catalog){if(!p.id||!p.name||!Array.isArray(p.variants)||p.variants.length>50)throw Error('Invalid catalog product');for(const v of p.variants){if(!v.id||!v.label||v.label.length>100||(v.price!==null&&(!Number.isSafeInteger(v.price)||v.price<0)))throw Error('Invalid catalog variant');}}for(const t of s.teams)integer(t.capacity,'team capacity',1,10000);await sql`UPDATE settings SET data=${sql.json(s)}::jsonb WHERE id=1`;await audit('admin','Settings updated');return json(res,200,{ok:true});
      }
      const [r]=await sql`SELECT * FROM requests WHERE id=${body.id}`;if(!r)throw Error('Request not found');
      if(path==='admin/customer-link'&&req.method==='POST'){
        if(!r.token_value)throw Error('No private link available');
        await audit('admin','Retrieved private customer link',r.id);
        return json(res,200,{path:'/farms/customer#'+new URLSearchParams({id:r.id,token:r.token_value})});
      }
      if(path==='admin/invoice'&&req.method==='POST'){
        const fields=billingFields(body);
        if(!fields.billTo||!fields.issuedOn||!fields.deliveryMethod)throw Error('Complete invoice details');
        fields.billingAddress=fields.billingAddress||'';
        await sql.begin(async tx=>{
          const [current]=await tx`SELECT data FROM invoices WHERE request_id=${r.id} AND id=${body.invoice} FOR UPDATE`;
          if(!current?.data.items)throw Error("Invoice unavailable");
          const revision=current.data.revision||0;
          if(body.revision!==revision)throw Error("Refresh before editing");
          const next={...current.data,...fields,revision:revision+1};
          if(body.items){
            const [locked]=await tx`SELECT 1 FROM payments WHERE request_id=${r.id} UNION ALL SELECT 1 FROM paystack_transactions WHERE request_id=${r.id} LIMIT 1`;
            if(locked)throw Error("Payment activity recorded. Refresh to edit billing details only.");
            const total=price(body.items,body.discount,current.data.minimum);
            if(body.items.some(i=>typeof i.label!=="string"||!i.label.trim())||!body.due)throw Error("Enter descriptions and due date");
            integer(body.required,"required payment",1,total);
            Object.assign(next,{items:body.items,discount:body.discount,required:body.required,due:body.due,total});
          }
          await tx`UPDATE invoices SET data=${sql.json(next)}::jsonb WHERE request_id=${r.id} AND id=${body.invoice}`;
          const action='Revised '+body.invoice+' v'+next.revision+' (NGN '+current.data.total+' to '+next.total+')';
          await tx`INSERT INTO audit(actor,action,request_id,created) VALUES('admin',${action},${r.id},${now()})`;
        });
        return json(res,200,{ok:true});
      }
      if(path==='admin/quote'||path==='admin/issue'){
        const [locked]=await sql`SELECT id FROM invoices WHERE request_id=${r.id}`;if(locked)throw Error('Accepted quote is immutable; agree changes separately before issuing an additional invoice');const s=await getSettings();const total=price(body.items,body.discount,s.minimum);if(body.items.some(i=>typeof i.label!=="string"||!i.label.trim()))throw Error("Enter descriptions");integer(body.required,'required payment',1,total);if(!body.terms||!body.due||new Date(body.expiry)<=new Date())throw Error('Terms, due date and future expiry required');const quote={...billingFields(body),items:body.items,required:body.required,terms:body.terms,due:body.due,expiry:body.expiry,discount:body.discount,minimum:s.minimum,total};
        const quoteId=uid('Q'),direct=path==='admin/issue';
        await sql.begin(async tx=>{
          await tx`SELECT id FROM requests WHERE id=${r.id} FOR UPDATE`;
          const [existing]=await tx`SELECT id FROM invoices WHERE request_id=${r.id}`;
          if(existing)throw Error('An invoice already exists. Refresh to view it.');
          if(direct)quote.adminIssued=true;
          await tx`INSERT INTO quotes(id,request_id,data,accepted,created) VALUES(${quoteId},${r.id},${sql.json(quote)}::jsonb,false,${now()})`;
          if(direct){
            await tx`INSERT INTO invoices(id,request_id,quote_id,data,created) VALUES(${uid('INV')},${r.id},${quoteId},${sql.json({...quote,bank:s.bank})}::jsonb,${now()})`;
            await tx`UPDATE requests SET status='Awaiting Payment' WHERE id=${r.id}`;
          }else await tx`UPDATE requests SET status='Under Review' WHERE id=${r.id}`;
        });
        if(direct){await audit('admin','Invoice issued directly',r.id);return json(res,200,{ok:true,total});}
        await audit('admin','Quote created',r.id);await notify(r.id,'Quote ready');const automation=r.data?.kind==='live'?await notifyAutomation(r.id,'quote_ready'):null;return json(res,200,{ok:true,total,automation});
      }
      if(path==='admin/hold'){
        const s=await getSettings(),team=s.teams.find(t=>t.name===body.team);if(!team)throw Error('Configure team first');const dt=new Date(body.start),parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23',weekday:'short'}).formatToParts(dt).map(p=>[p.type,p.value]));const day=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(parts.weekday),date=`${parts.year}-${parts.month}-${parts.day}`;if(!s.workingDays.includes(day)||s.blockedDates.includes(date)||Number(parts.hour)<s.openHour)throw Error('Outside configured availability');const end=Number(body.start)+(body.workload*s.minutesPerBird+s.travelBufferMinutes)*60000;if(Number(parts.hour)+(end-Number(body.start))/3600000>s.closeHour)throw Error('Visit exceeds working hours');integer(Number(body.start),'start',Date.now());integer(Number(body.workload),'workload',1,10000);
        await sql.begin(async tx=>{await tx`SELECT pg_advisory_xact_lock(hashtext(${team.name})::bigint)`;await tx`DELETE FROM holds WHERE confirmed=false AND expires<=${Date.now()}`;const rows=await tx`SELECT workload FROM holds WHERE team=${team.name} AND start<${end} AND "end">${Number(body.start)} AND request_id<>${r.id}`;if(rows.reduce((n,x)=>n+x.workload,0)+Number(body.workload)>team.capacity)throw Error('Reservation capacity conflict');await tx`INSERT INTO holds(request_id,team,start,"end",expires,confirmed,workload) VALUES(${r.id},${team.name},${Number(body.start)},${end},${Date.now()+s.holdMinutes*60000},false,${Number(body.workload)}) ON CONFLICT(request_id) DO UPDATE SET team=EXCLUDED.team,start=EXCLUDED.start,"end"=EXCLUDED."end",expires=EXCLUDED.expires,confirmed=false,workload=EXCLUDED.workload`;});await audit('admin','Capacity held',r.id);return json(res,200,{ok:true});
      }
      if(path==='admin/verify'){
        await sql.begin(async tx=>{const [p]=await tx`SELECT * FROM payments WHERE id=${body.payment} AND request_id=${r.id} FOR UPDATE`;if(!p)throw Error('Payment not found');await tx`UPDATE payments SET verified=true WHERE id=${p.id}`;const [invoice]=await tx`SELECT data FROM invoices WHERE request_id=${r.id} ORDER BY created DESC LIMIT 1`,[h]=await tx`SELECT * FROM holds WHERE request_id=${r.id}`,[paid]=await tx`SELECT COALESCE(SUM(amount),0)::int AS total FROM payments WHERE request_id=${r.id} AND verified=true`;const d=r.data;if(invoice&&paid.total>=invoice.data.required&&((d.kind==='live'&&d.preparation!=='home-processing')||(h&&(h.confirmed||Number(h.expires)>Date.now())))){await tx`UPDATE holds SET confirmed=true WHERE request_id=${r.id}`;await tx`UPDATE requests SET status='Confirmed' WHERE id=${r.id}`;}else await audit('admin','Payment verified; capacity/payment review required',r.id,tx);});await audit('admin','Payment verified',r.id);await notify(r.id,'Payment verified');const automation=r.data.kind==='live'?await notifyAutomation(r.id,'payment_confirmed'):null;return json(res,200,{ok:true,automation});
      }
      if(path==='admin/status'){
        if(!states.includes(body.status))throw Error('Invalid status');await sql`UPDATE requests SET status=${body.status} WHERE id=${r.id}`;if(body.status==='Cancelled')await sql`DELETE FROM holds WHERE request_id=${r.id}`;await audit('admin','Status: '+body.status,r.id);await notify(r.id,body.status);return json(res,200,{ok:true});
      }
      if(path==='admin/note'){await sql`UPDATE requests SET internal_notes=${String(body.note||'')} WHERE id=${r.id}`;await audit('admin','Internal notes updated',r.id);return json(res,200,{ok:true});}
      if(path==='admin/email'){
        const recipient=process.env.NODE_ENV==='production'?r.data.email:process.env.EMAIL_TEST_TO;if(!(process.env.RESEND_API_KEY||process.env.RESEND_KEY)||!process.env.EMAIL_FROM||!recipient){await logNotice(r.id,'Manual invoice email','Unavailable','Email provider or recipient unavailable');return json(res,503,{error:'Email provider or recipient unavailable. Download PDF and share manually.'});}const [invoice]=await sql`SELECT * FROM invoices WHERE request_id=${r.id} ORDER BY created DESC LIMIT 1`;if(!invoice)throw Error('Invoice required');const origin=process.env.PUBLIC_URL;if(!origin?.startsWith('https://'))throw Error('Configure HTTPS PUBLIC_URL for secure customer links');const link=origin.replace(/\/$/,'')+'/farms/customer#'+new URLSearchParams({id:r.id,token:r.token_value});const result=await sendMail({to:recipient,subject:'Kings Delights Farms invoice '+invoice.id,text:'Your invoice '+invoice.id+' for booking '+r.id+' is ready. View your private order page: '+link+'\nPayment requires administrator verification.'});await logNotice(r.id,'Invoice email',result.status,result.detail);await audit('admin','Invoice email '+result.status,r.id);return json(res,result.status==='Accepted'?200:502,result.status==='Accepted'?{ok:true,status:result.detail}:{error:result.detail});
      }
    }
    return json(res,404,{error:'Not found'});
  } catch(e) { if(res.headersSent)return;const status=e.status||(e.code?500:400);const message=e.code?'Request could not be completed. Please try again.':(e.message||'Request failed');return json(res,status,{error:message}); }
}

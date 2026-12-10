export function notificationContent(request,event,publicUrl='',contactPhone='2349033361617'){
 const d=JSON.parse(request.data),items=(d.products||[]).map(p=>`${p.productName} — ${p.variantLabel} × ${p.quantity}`).join('\n'),valid=/^https:\/\//.test(publicUrl)&&!publicUrl.includes('your-domain.example');
 const link=valid?publicUrl.replace(/\/$/,'')+'/farms/customer#'+new URLSearchParams({id:request.id,token:request.token}):'';
 const intro=event==='Request received'?'We have received your '+(d.kind==='live'?'live poultry order request':'processing visit request')+'. Submitting a request does not confirm your booking. We will confirm availability and send your final quote.':'Your request has an update: '+event+'.';
 return {subject:'Kings Delights Farms — '+event+' — '+request.id,text:`Hello ${d.name},\n\n${intro}\n\nReference: ${request.id}\nPreferred date: ${d.date} (${d.window||'Flexible'}, Africa/Lagos)\n${items?'Order: '+items:'Chickens: '+d.chickens+'; turkeys: '+d.turkeys}\nPreparation: ${d.preparation||'Processing visit'} · ${d.fulfillment||''}\n\n${link?'View your request securely: '+link:'Keep your reference. Online tracking links will be available when the website is publicly launched.'}\n\nQuestions? WhatsApp: https://wa.me/${String(contactPhone).replace(/\D/g,'')}\nKings Delights Farms`};
}
export async function sendEmail(env,mail,fetcher=fetch){
 const resendKey=env.RESEND_API_KEY||env.RESEND_KEY;
 if(!resendKey||!env.EMAIL_FROM||!mail.to)return {status:'Unavailable',detail:'Email provider or recipient not configured'};
 const test=env.EMAIL_MODE!=='live',to=test?env.EMAIL_TEST_TO:mail.to;
 if(!to)return {status:'Unavailable',detail:'Development email needs EMAIL_TEST_TO'};
 try{const r=await fetcher('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+resendKey,'Content-Type':'application/json'},body:JSON.stringify({from:env.EMAIL_FROM,to:[to],subject:(test?'[TEST] ':'')+mail.subject,text:mail.text}),signal:AbortSignal.timeout(15000)});return {status:r.ok?'Accepted':'Failed',detail:r.ok?(test?'Provider accepted (test recipient)':'Provider accepted request'):'Provider rejected: HTTP '+r.status};}catch{return {status:'Failed',detail:'Email connection failed'};}
}

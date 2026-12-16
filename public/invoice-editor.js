export function invoiceEditor(r,config,{esc,field,text}){
  const invoice=r.invoices.at(-1);
  const d=invoice?.data||r.quotes.at(-1)?.data||{};
  const order=r.data;
  const date=n=>new Date(Date.now()+n*86400000).toLocaleDateString('en-CA',{timeZone:'Africa/Lagos'});
  const delivery=order.fulfillment==='delivery'?'Door-to-door':order.fulfillment==='pickup'?'Pickup':'Home service';
  const editable=!r.payments?.length&&!r.gateway;
  const billing=field('billTo','Billed to','text',true,d.billTo||order.name)
    +field('deliveryMethod','Delivery method','text',true,d.deliveryMethod||delivery)
    +field('issuedOn','Issue date','date',!!invoice,d.issuedOn||(invoice?new Date(invoice.created).toLocaleDateString('en-CA',{timeZone:'Africa/Lagos'}):''))
    +field('customerReference','Customer reference (optional)','text',false,d.customerReference||'')
    +text('invoiceNote','Invoice notes (visible to customer)',d.invoiceNote||'')
    +text('billingAddress','Billing address',d.billingAddress??(order.address||''));
  if(invoice)return `<h3>Invoice ${esc(invoice.id)}</h3>
    <button type="button" data-download="${esc(invoice.id)}" data-request="${esc(r.id)}">Download invoice PDF</button>
    <details><summary>Edit invoice details</summary>
    <form class="invoice" data-minimum="${Number(d.minimum)}" data-percent="100" data-id="${esc(r.id)}">
    <input type="hidden" name="invoice" value="${esc(invoice.id)}">
    <input type="hidden" name="revision" value="${Number(d.revision||0)}">
    <div class="grid">${billing}</div>
    ${editable?`<div class="charges">${(d.items||[]).map(i=>charge(i,esc)).join('')}</div>
    <button type="button" class="secondary add-charge">Add line</button>
    <button type="button" class="secondary add-delivery">Add delivery</button>
    <div class="grid">${field("discount","Discount (NGN)","number",true,d.discount||0)}
    ${field("required","Payment requested (NGN)","number",true,d.required)}
    ${field("due","Payment due","date",true,d.due)}</div>
    <strong class="amount"></strong>`:"<p>Amounts are locked after payment activity.</p>"}
    <p>Saving updates the customer’s copy immediately. Agree any price changes with them first.</p>
    <button>Save invoice details</button></form></details>`;
  const rows=order.products?.length?order.products.map(p=>({label:p.productName+' — '+p.variantLabel,quantity:p.quantity,rate:p.unitPrice})):
    ['chickens','turkeys'].filter(k=>order[k]>0).map(k=>({label:'Processing — '+k,quantity:order[k]}));
  if(order.preparation==='home-processing'||order.preparation==='dressed')
    rows.push({label:order.preparation==='dressed'?'Dressing and cleaning':'Home processing',quantity:1});
  if(order.fulfillment==='delivery'||order.kind==='processing')
    rows.push({label:order.kind==='processing'?'Travel / call-out':'Delivery',quantity:1,rate:order.pricing?.deliveryFee,delivery:true});
  return `<h3>Prepare invoice</h3>
    <p>Check prices and any delivery fee. Generate directly for confirmed orders, or send a quote for approval first.</p>
    <form class="quote" data-id="${esc(r.id)}" data-minimum="${Number(config.minimum)}" data-percent="${Number(config.depositPercent||100)}">
    <div class="grid">${billing}</div><p>Leave the issue date blank to use the day the invoice is generated.</p>
    <div class="charges">${(d.items||rows).map(i=>charge(i,esc)).join('')}</div>
    <button type="button" class="secondary add-charge">Add line</button>
    <button type="button" class="secondary add-delivery">Add delivery</button>
    <div class="grid">${field('discount','Discount (NGN)','number',true,d.discount||0)}
    ${field('required','Payment requested (NGN)','number',true,d.required||'')}
    ${field('expiry','Quote expiry · Lagos','datetime-local',true,date(1)+'T18:00')}
    ${field('due','Payment due','date',true,d.due||date(1))}</div>
    ${text('terms','Terms',d.terms||config.terms,true)}
    <p>Minimum charge applies at ₦${esc(config.minimum)}. <strong class="amount"></strong></p>
    <button type="submit" value="issue">Generate invoice</button> <button type="submit" class="secondary">Issue quote for approval</button></form>`;
}

function charge(item,esc){
  return `<div class="charge" data-delivery="${item.delivery===true}">
    <label>${item.delivery?'Delivery':'Description'}<input required maxlength="160" name="description" value="${esc(item.label)}"></label>
    <label>Qty<input required type="number" name="quantity" min="1" max="10000" value="${Number(item.quantity)}"></label>
    <label>Rate (NGN)<input required type="number" name="rate" min="0" value="${item.rate==null?'':Number(item.rate)}"></label>
    <button type="button" class="secondary remove-charge">Remove</button></div>`;
}

export function invoiceItems(form){
  return [...form.querySelectorAll('.charge')].map(row=>({
    label:row.querySelector('[name=description]').value.trim(),
    rate:Number(row.querySelector('[name=rate]').value),
    quantity:Number(row.querySelector('[name=quantity]').value),
    delivery:row.dataset.delivery==='true'
  }));
}

export function wireInvoice(form,cash,esc){
  const payment=form.elements.namedItem('required');
  let manual=payment.value!==''&&Number(payment.value)!==invoiceItems(form).reduce((n,i)=>n+i.rate*i.quantity,0)-Number(form.elements.discount.value);
  function update(){
    const subtotal=invoiceItems(form).reduce((n,i)=>n+i.rate*i.quantity,0);
    const total=Math.max(subtotal,Number(form.dataset.minimum))-Number(form.elements.discount.value);
    form.querySelector('.amount').textContent='Total '+cash(total);
    payment.min=1;
    payment.max=total;
    if(!manual)payment.value=Math.ceil(total*Number(form.dataset.percent)/100);
  }
  form.oninput=e=>{
    if(e.target===payment)manual=!!payment.value;
    update();
  };
  form.onclick=e=>{
    if(e.target.matches('.remove-charge'))e.target.closest('.charge').remove();
    else if(e.target.matches('.add-charge,.add-delivery')){
      const delivery=e.target.matches('.add-delivery');
      form.querySelector('.charges').insertAdjacentHTML('beforeend',charge({label:delivery?'Delivery':'',quantity:1,delivery},esc));
    }else return;
    update();
  };
  update();
}

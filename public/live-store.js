export function mount(ctx){
  const {app,api,cash,esc,message,s}=ctx;
  const products=(s.catalog||[]).filter(p=>p.active);
  let cart=[];
  let step='browse';
  const dateInLagos=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());

  const art=p=>{
    const photos={chicken:'flock.png',noiler:'noiler.jpg',broiler:'broiler.png','old-layer':'flock.png','local-turkey':'local-turkey.png','imported-turkey':'imported-turkey.png',ram:'ram.png',goat:'goat.png'};
    const photo=photos[p.id];
    const animalIcons={ram:'🐏',goat:'🐐',cow:'🐄'};
    return photo
      ?`<div class="product-art ${esc(p.id)}"><img src="/assets/${photo}" alt="${esc(p.name)} photo"></div>`
      :`<div class="product-art ${esc(p.id)} turkey-placeholder"><span aria-hidden="true">${animalIcons[p.id]||(/turkey/i.test(p.name)?'🦃':'🐓')}</span><small>${esc(p.name)} photo coming soon</small></div>`;
  };

  function totalItems(){return cart.reduce((n,x)=>n+x.quantity,0);}
  function totalPrice(){const ready=cart.every(x=>x.price!==null);return ready?cart.reduce((n,x)=>n+x.price*x.quantity,0):null;}

  function renderBadge(){
    const existing=document.querySelector('.cart-badge');
    if(existing)existing.remove();
    if(!cart.length||step!=='browse')return;
    const count=totalItems();
    const total=totalPrice();
    const badge=document.createElement('button');
    badge.className='cart-badge';
    badge.innerHTML=`<span class="cart-badge-count">${count}</span> View your bag${total!==null?' · '+ctx.cash(total):''}`;
    badge.onclick=()=>{step='bag';render();};
    app.prepend(badge);
  }

  function renderSteps(){
    const steps=['Browse','Your bag','Your details'];
    const idx=step==='browse'?0:step==='bag'?1:2;
    return `<ul class="checkout-steps">${steps.map((s,i)=>`<li class="${i<idx?'done':i===idx?'active':''}">${esc(s)}</li>`).join('')}</ul>`;
  }

  function renderBrowse(){
    app.innerHTML=`<section class="shop-intro"><div class="eyebrow">Kings Delights Farms · Farm animal orders</div><h1>Choose animals for your table.</h1><p>Browse poultry, rams, goats and cows. Pick a type, size or age, and quantity. We confirm stock and your preferred date before payment.</p><p class="muted" style="margin-top:8px"><strong>Prices are negotiable and include delivery.</strong> The farm will confirm your final price and delivery details before any payment is due.</p><div class="livestock-gallery"><img class="livestock-banner" src="/assets/livestock-banner.jpeg" alt="Rams and goats at Kings Delights Farms"><img class="livestock-banner" src="/assets/ram-herd.png" alt="A group of farm rams"></div></section>
    <section><div class="section-heading"><div><div class="eyebrow">Our farm animals</div><h2>Browse the selection</h2></div><span class="muted">Sizes and ages are per animal</span></div>
    <div class="poultry-grid">${products.map(p=>`<article class="poultry-card" data-product="${esc(p.id)}">${art(p)}<div class="poultry-card-body"><div class="eyebrow">${/turkey/i.test(p.name)?'Turkey':/ram|goat|cow/i.test(p.name)?'Livestock':'Farm raised'}</div><h3>${esc(p.name)}</h3><p class="muted">Choose a size or age, then add the number you want.</p><label>Size / age<select class="variant">${p.variants.filter(v=>v.available).map(v=>`<option value="${esc(v.id)}" data-price="${v.price??''}">${esc(v.label)}${Number.isSafeInteger(v.price)&&v.price>0?' · '+cash(v.price):''}</option>`).join('')}</select></label><label>Quantity<input class="quantity" type="number" min="1" max="1000" step="1" value="1"></label><div class="price-hint">Price confirmed by the farm</div><button type="button" class="add-to-cart" ${p.variants.some(v=>v.available)?'':'disabled'}>Add to cart</button></div></article>`).join('')}</div></section>`;
    app.querySelectorAll('.poultry-card').forEach(card=>{
      const product=products.find(p=>p.id===card.dataset.product),variant=card.querySelector('.variant'),hint=card.querySelector('.price-hint');
      const updateHint=()=>{const v=product.variants.find(x=>x.id===variant.value);hint.textContent=Number.isSafeInteger(v?.price)&&v.price>0?cash(v.price)+' per bird':'Price confirmed by the farm';};
      variant.onchange=updateHint;updateHint();
      card.querySelector('.add-to-cart').onclick=()=>{
        const v=product.variants.find(x=>x.id===variant.value),quantity=Number(card.querySelector('.quantity').value);
        if(!v||!Number.isInteger(quantity)||quantity<1||quantity>1000)return message('Choose a valid quantity.');
        const existing=cart.find(x=>x.productId===product.id&&x.variantId===v.id);
        if(existing)existing.quantity=Math.min(1000,existing.quantity+quantity);
        else cart.push({productId:product.id,variantId:v.id,productName:product.name,variantLabel:v.label,price:Number.isSafeInteger(v.price)&&v.price>0?v.price:null,quantity});
        message(`${product.name} added to your cart.`);
        renderBadge();
      };
    });
    renderBadge();
  }

  function renderBag(){
    const total=totalPrice();
    app.innerHTML=`${renderSteps()}<h1>Your bag</h1>
    ${!cart.length?'<p>Your bag is empty.</p><button type="button" class="back-browse secondary">Continue browsing</button>':`
    <div class="order-builder"><div class="cart-list">${cart.map((line,i)=>`<div class="cart-line"><div><strong>${esc(line.productName)}</strong><small>${esc(line.variantLabel)} · ${line.price!==null?cash(line.price)+' each':'price to be confirmed'}</small></div><label class="cart-qty">Qty<input data-qty="${i}" type="number" min="1" max="1000" value="${line.quantity}"></label><button type="button" class="remove-line" data-remove="${i}">Remove</button></div>`).join('')}</div>
    <div class="order-total">${total!==null?`Estimated subtotal <strong>${cash(total)}</strong><small>Prices are negotiable and include delivery. Any special delivery details are confirmed by the farm.</small>`:'The farm will confirm your total before payment. Prices are negotiable and include delivery.'}</div></div>
    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:20px"><button type="button" class="back-browse secondary">Add more animals</button><a class="button secondary" href="${ctx.wa('Hi Kings Delights Farms, I would like to negotiate the price for: '+cart.map(x=>x.productName+' ('+x.variantLabel+') x '+x.quantity).join(', ')+'. Please confirm availability and delivery.')}" target="_blank" rel="noopener">Would you like to negotiate?</a><button type="button" class="go-details">Continue to checkout</button></div>`}`;
    app.querySelector('.back-browse')?.addEventListener('click',()=>{step='browse';render();});
    app.querySelector('.go-details')?.addEventListener('click',()=>{step='details';render();});
    app.querySelectorAll('[data-qty]').forEach(input=>input.onchange=()=>{const n=Number(input.value);if(Number.isInteger(n)&&n>0&&n<=1000){cart[Number(input.dataset.qty)].quantity=n;renderBag();}});
    app.querySelectorAll('[data-remove]').forEach(button=>button.onclick=()=>{cart.splice(Number(button.dataset.remove),1);renderBag();});
    const existing=document.querySelector('.cart-badge');if(existing)existing.remove();
  }

  function renderDetails(){
    app.innerHTML=`${renderSteps()}<h1>Your details</h1><p class="muted">Fill in your details so we can confirm your order and reach you.</p>
    <form id="live-order" class="order-builder">
    <h3>How should we prepare your birds?</h3>
    <div class="choice-grid"><label class="choice"><input type="radio" name="preparation" value="live" checked><span><strong>Live</strong><small>Collected or delivered live</small></span></label><label class="choice"><input type="radio" name="preparation" value="dressed"><span><strong>Dressed at the farm</strong><small>Prepared before pickup or delivery</small></span></label><label class="choice"><input type="radio" name="preparation" value="home-processing"><span><strong>Process at my home</strong><small>Our team comes to you; service fee quoted</small></span></label></div>

    <div id="fulfillment-wrap"><h3>Pickup or delivery?</h3><div class="choice-grid"><label class="choice"><input type="radio" name="fulfillment" value="pickup" checked><span><strong>Pickup</strong><small>Collect from the farm</small></span></label><label class="choice"><input type="radio" name="fulfillment" value="delivery"><span><strong>Delivery</strong><small>We deliver to your address</small></span></label></div></div>

    <h3>When and where</h3>
    <div class="grid"><label>Preferred date<input name="date" type="date" min="${dateInLagos}" required></label><label>Preferred time<select name="window"><option>Morning</option><option>Afternoon</option><option>Flexible</option></select></label><label>Area / neighbourhood<input name="area" maxlength="120" placeholder="e.g. Ikeja"></label><label>Full address<input name="address" maxlength="1000" placeholder="Required for delivery or home processing"></label></div>

    <h3>How can we reach you?</h3>
    <div class="grid"><label>Your name<input name="name" required maxlength="150" autocomplete="name" placeholder="Full name"></label><label>WhatsApp / phone number<input name="phone" type="tel" required maxlength="25" autocomplete="tel" placeholder="e.g. 080..."></label><label>Email (optional)<input name="email" type="email" autocomplete="email" placeholder="For order receipt"></label><label>Anything else?<input name="instructions" maxlength="1000" placeholder="Special instructions"></label></div>

    <label class="order-consent"><input type="checkbox" name="whatsappOptIn"><span>Send me updates about this order on WhatsApp (optional).</span></label>
    <label class="order-consent"><input type="checkbox" name="terms" required><span>I understand this is an order request. Kings Delights Farms will confirm stock, final price and date before payment.</span></label>
    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:10px"><button type="button" class="back-bag secondary">Back to bag</button><button class="submit-order" type="submit">Place order request</button></div>
    </form>`;

    app.querySelector('.back-bag').addEventListener('click',()=>{step='bag';render();});
    const prepInputs=[...app.querySelectorAll('[name=preparation]')],fulfillWrap=app.querySelector('#fulfillment-wrap'),address=app.querySelector('[name=address]'),area=app.querySelector('[name=area]');
    function syncChoices(){const home=app.querySelector('[name=preparation]:checked')?.value==='home-processing',delivery=app.querySelector('[name=fulfillment]:checked')?.value==='delivery';fulfillWrap.hidden=home;address.required=home||delivery;address.placeholder=home?'Required for home processing':delivery?'Required for delivery':'Optional for pickup';area.required=home||delivery;}
    prepInputs.forEach(x=>x.onchange=syncChoices);app.querySelectorAll('[name=fulfillment]').forEach(x=>x.onchange=syncChoices);syncChoices();

    app.querySelector('#live-order').onsubmit=async e=>{
      e.preventDefault();
      if(!cart.length)return message('Your bag is empty. Go back and add birds.');
      const d=Object.fromEntries(new FormData(e.target));
      d.kind='live';d.products=cart.map(x=>({productId:x.productId,variantId:x.variantId,quantity:x.quantity}));d.terms=!!d.terms;d.whatsappOptIn=!!d.whatsappOptIn;
      if(d.preparation==='home-processing')d.fulfillment='pickup';
      try{
        const r=await api('request',d);
        step='confirmed';
        renderConfirmation(r,d);
      }catch(err){message(err.message);}
    };
    const existing=document.querySelector('.cart-badge');if(existing)existing.remove();
  }

  function renderConfirmation(r,d){
    app.innerHTML=`<div class="confirmation-page">
      <div class="confirmation-icon" aria-hidden="true">✓</div>
      <h1>Order request received!</h1>
      <p class="confirmation-ref">${esc(r.id)}</p>
      <p>Thank you, <strong>${esc(d.name)}</strong>. Your order request has been received and is being reviewed.</p>
      <p>We will confirm stock, your final price, and preferred date before any payment is due. All prices are negotiable.</p>
      <div class="confirmation-summary" style="background:#f5f0e8;padding:16px 20px;border-radius:10px;margin:20px 0;text-align:left">
        <strong>Your order summary</strong>
        <p style="margin:8px 0">${cart.map(x=>`${esc(x.productName)} · ${esc(x.variantLabel)} × ${x.quantity}${x.price!==null?' · '+ctx.cash(x.price*x.quantity):''}`).join('<br>')}</p>
        <p style="margin:4px 0">Preparation: <strong>${esc(d.preparation==='home-processing'?'Home processing':d.preparation==='dressed'?'Dressed at farm':'Live')}</strong> · ${esc(d.fulfillment==='delivery'?'Delivery':'Pickup')}</p>
        <p style="margin:4px 0">Preferred date: <strong>${esc(d.date)}</strong> · ${esc(d.window||'Flexible')}</p>
        ${d.address?'<p style="margin:4px 0">Address: '+esc(d.address)+'</p>':''}
      </div>
      <p class="muted">Delivery fees: ₦3,000 within Ibadan · Dressed + delivery ₦3,000 · Home dressing + delivery ₦5,000 · Turkey dressed delivery ₦5,000 · Turkey home service ₦10,000. These will be added to your final confirmed price.</p>
      <div style="margin-top:24px;display:flex;gap:12px;flex-wrap:wrap">
        <a class="button" href="/farms/customer#${new URLSearchParams({id:r.id,token:r.token})}">View your order</a>
        <a class="button secondary" href="${ctx.wa('Hi Kings Delights Farms! I just placed order '+r.id+'. My name is '+d.name+'. Please confirm my order. Thank you!')}">Chat with us on WhatsApp</a>
      </div>
      <p class="muted" style="margin-top:16px">Save this page for your reference.</p>
    </div>`;
    const existing=document.querySelector('.cart-badge');if(existing)existing.remove();
  }

  function render(){
    if(step==='browse')renderBrowse();
    else if(step==='bag')renderBag();
    else if(step==='details')renderDetails();
  }

  render();
}

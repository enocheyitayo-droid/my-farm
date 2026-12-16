export const states=['New Request','Contacted','Awaiting Payment','Payment Confirmed','Processing','Completed','Cancelled','Requested','Under Review','Confirmed','Team En Route','Reschedule Requested'];
export function integer(v,name,min=0,max=Number.MAX_SAFE_INTEGER){if(!Number.isSafeInteger(v)||v<min||v>max)throw Error(`Invalid ${name}`);return v;}
export function price(items,discount,minimum){if(!Array.isArray(items)||!items.length||items.length>30)throw Error('Provide itemised charges');let total=0;for(const i of items){if(!i.label||i.label.length>160)throw Error('Invalid item label');total+=integer(i.quantity,'quantity',1,10000)*integer(i.rate,'rate');}integer(discount,'discount');integer(minimum,'minimum');total=Math.max(total,minimum)-discount;if(total<0||!Number.isSafeInteger(total))throw Error('Invalid total');return total;}
export function orderPricing(products,{preparation,fulfillment,area},zones=[]){
  const itemSubtotal=products.every(p=>Number.isSafeInteger(p.unitPrice)&&p.unitPrice>=0)
    ?products.reduce((sum,p)=>{const line=p.unitPrice*p.quantity;if(!Number.isSafeInteger(line)||!Number.isSafeInteger(sum+line))throw Error('Invalid order total');return sum+line;},0)
    :null;
  let deliveryFee=0;
  if(preparation==='home-processing')deliveryFee=null;
  else if(fulfillment==='delivery'){
    const zone=zones.find(z=>typeof z.name==='string'&&z.name.trim().toLowerCase()===String(area||'').trim().toLowerCase());
    deliveryFee=zone?integer(zone.fee,'delivery fee'):null;
  }
  const totalOrderAmount=itemSubtotal===null||deliveryFee===null?null:itemSubtotal+deliveryFee;
  if(totalOrderAmount!==null&&!Number.isSafeInteger(totalOrderAmount))throw Error('Invalid order total');
  return {currency:'NGN',itemSubtotal,deliveryFee,totalOrderAmount};
}
export function reserve(db,rid,h,now=Date.now()){integer(h.start,'start',now);integer(h.end,'end',h.start+60000);integer(h.workload,'workload',1,10000);integer(h.capacity,'capacity',1,10000);if(!h.team)throw Error('Team required');db.exec('BEGIN IMMEDIATE');try{db.prepare('DELETE FROM holds WHERE confirmed=0 AND expires<=?').run(now);const rows=db.prepare('SELECT * FROM holds WHERE team=? AND start<? AND end>? AND request_id<>?').all(h.team,h.end,h.start,rid);if(rows.reduce((s,r)=>s+r.workload,0)+h.workload>h.capacity)throw Error('Reservation capacity conflict');db.prepare('INSERT OR REPLACE INTO holds VALUES(?,?,?,?,?,?,?)').run(rid,h.team,h.start,h.end,now+integer(h.minutes,'hold minutes',1,10080)*60000,0,h.workload);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}

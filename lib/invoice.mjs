import PDFDocument from 'pdfkit';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const normal = require.resolve('@fontsource/noto-serif/files/noto-serif-latin-400-normal.woff');
const extended = require.resolve('@fontsource/noto-serif/files/noto-serif-latin-ext-400-normal.woff');
const format = n => Number(n).toLocaleString('en-NG');

export async function invoicePdf(invoice, customer, settings, paid) {
  const d = invoice.data;
  const pdf = new PDFDocument({size:'A4',margin:0,info:{Title:'Invoice '+invoice.id}});
  const chunks = [];
  const result = new Promise((resolve,reject)=>{
    pdf.on('data',chunk=>chunks.push(chunk));
    pdf.on('end',()=>resolve(Buffer.concat(chunks)));
    pdf.on('error',reject);
  });
  pdf.registerFont('serif',normal).registerFont('extended',extended);
  const bold='Helvetica-Bold';
  function write(value,x,y,width,size=10,font='serif',align='left'){
    pdf.fillColor('#161616').font(font).fontSize(size).text(String(value),x,y,{width,align});
    return pdf.y;
  }
  function amount(n,y,right,width=80){
    const value=format(n);
    let size=10;
    pdf.font('serif').fontSize(size);
    while(pdf.widthOfString(value)+size>width && size>5) pdf.fontSize(--size);
    const x=right-pdf.widthOfString(value);
    write('₦',x-size,y,size+1,size,'extended');
    write(value,x,y,right-x+1,size);
  }
  function rule(y){pdf.moveTo(145,y).lineTo(550,y).lineWidth(.5).stroke('#bbbbbb');}
  function frame(){
    pdf.save().translate(30,515).rotate(-90).font(bold).fontSize(54).text('INVOICE',0,0,{lineBreak:false}).restore();
    pdf.rect(32,730,72,74).fill('#727272');
    pdf.moveTo(122,45).lineTo(122,804).lineWidth(1).stroke('#777777');
    write('BUSINESS NAME',145,51,300,11,bold);
    write(settings.brand,145,67,325,17);
    write(settings.email||settings.phone,145,102,330,10);
    pdf.rect(480,50,68,68).lineWidth(7).stroke('#666666');
    write('KD',485,68,58,22,'Times-Roman','center');
    write('INVOICE #'+invoice.id+(d.revision?'   /   Rev. '+d.revision:''),145,142,405,11,bold);
  }
  function headings(y){
    for(const [label,x] of [['NO.',145],['DESCRIPTION',174],['QTY',359],['RATE',426],['AMOUNT',505]]) write(label,x,y,90,9,bold);
    rule(y+16);
    return y+24;
  }
  frame();
  write('BILLED TO',145,176,200,11,bold);
  let y=write(d.billTo||customer.name,145,193,210,11);
  const address=d.billingAddress??(customer.address||'Pickup');
  const issue=d.issuedOn||new Date(invoice.created).toLocaleDateString('en-CA',{timeZone:'Africa/Lagos'});
  let rightY=write('Issue: '+issue,375,193,175);
  rightY=write('Delivery: '+(d.deliveryMethod||(customer.fulfillment==='pickup'?'Pickup':'Door-to-door')),375,rightY+3,175);
  rightY=write('Customer: '+customer.name,375,rightY+3,175);
  const lines=str=>String(str).replace(/\r\n/g,'\n').split(/\r?\n/).flatMap(line=>line.match(/.{1,30}(?:\s|$)|.{1,30}/gu)||['']);
  for(const line of lines(address)){
    if(y>750){pdf.addPage();frame();y=175;rightY=0;}
    y=write(line,145,y,210);
  }
  y=Math.max(y,rightY)+12;
  if(d.customerReference)y=write('Reference: '+d.customerReference,145,y,405);
  y+=11;
  if(y>710){pdf.addPage();frame();y=175;}
  y=headings(y);
  for(const [index,item] of d.items.entries()){
    const h=pdf.font('serif').fontSize(10).heightOfString(item.label,{width:166});
    if(y+h>765){pdf.addPage();frame();y=headings(175);}
    write(String(index+1).padStart(2,'0'),145,y,26);
    write(item.label,174,y,166);
    write(item.quantity,344,y,36,10,'serif','right');
    amount(item.rate,y,461,74);
    amount(item.quantity*item.rate,y,550);
    y+=Math.max(36,h+16);
    rule(y-7);
  }
  if(y>525){pdf.addPage();frame();y=175;}
  const delivery=d.items.filter(i=>i.delivery).reduce((a,i)=>a+i.quantity*i.rate,0);
  const subtotal=d.items.reduce((a,i)=>a+i.quantity*i.rate,0);
  function total(label,value,strong=false){
    write(label,145,y+2,290,10,strong?bold:'serif','right');
    amount(value,y,550,108);
    y+=21;
  }
  total('Products and services',subtotal-delivery);
  if(delivery) total('Delivery / logistics',delivery);
  if(d.minimum>subtotal) total('Minimum charge adjustment',d.minimum-subtotal);
  if(d.discount) total('Discount',-d.discount);
  total('INVOICE TOTAL',d.total,true);
  if(paid) total('Verified payments',paid);
  total('Balance',Math.max(0,d.total-paid),true);
  if(d.required>paid) total('Payment due '+d.due,d.required-paid);
  y+=18;
  write('BANK DETAILS',145,y,180,10,bold);
  write('Thanks for your patronage',328,y,223,17,'Times-Italic','right');
  write('WE APPRECIATE YOUR BUSINESS.',330,y+25,220,9,bold,'right');
  y+=17;
  for(const line of lines(d.bank||'Contact the farm for payment details.')){
    if(y>755){pdf.addPage();frame();y=175;}
    y=write(line,145,y,180);
  }
  y+=40;
  for(const line of [d.invoiceNote,d.terms].filter(Boolean).join('\n').match(/[^\n]{1,70}/gu)||[]){
    if(y>760){pdf.addPage();frame();y=175;}
    y=write(line,145,y,405,9);
  }
  pdf.end();
  return result;
}

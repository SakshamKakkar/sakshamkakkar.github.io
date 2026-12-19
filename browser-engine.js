const MatchdayLocal=(()=>{
// Each lab is a bounded aggregate. Mutations are committed by revision in api.js.
const fans = ['A','B','C','D','E','F'];
function initial(lab){
  if(lab==='seat')return {holder:null,queue:[],sale:null};
  if(lab==='ledger')return {journal:[]};
  return {items:[],limit:5};
}
function advance(s,now){
  if(s.sale)return;
  if(s.holder && s.holder.until<=now)s.holder=null;
  if(!s.holder && s.queue.length){
    s.holder={fan:s.queue.shift(),ticket:crypto.randomUUID(),until:now+30000};
  }
}
function reserve(s,p,now){
  advance(s,now);
  if(p.action==='read')return 'Seat refreshed';
  if(!fans.includes(p.fan))throw Error('Select a fan');
  if(s.sale){
    if(p.action==='confirm' && p.ticket===s.sale.ticket && p.fan===s.sale.fan)return 'Booking already confirmed';
    throw Error('Seat already sold');
  }
  if(p.action==='hold'){
    if(s.holder?.fan===p.fan)return 'Already holding';
    if(s.queue.includes(p.fan))return 'Already waiting';
    s.queue.push(p.fan);
    advance(s,now);
    return s.holder.fan===p.fan?'Hold granted':'Joined waitlist';
  }
  if(!s.holder||s.holder.ticket!==p.ticket||s.holder.fan!==p.fan)throw Error('Hold expired or owner changed');
  if(p.action==='confirm'){
    s.sale={fan:p.fan,ticket:p.ticket};
    s.holder=null;s.queue=[];
    return 'Payment accepted · A07 booked';
  }
  if(!['release','fail'].includes(p.action))throw Error('Unknown operation');
  s.holder=null;advance(s,now);
  return p.action==='fail'?'Payment declined · hold released':'Hold released';
}

function reconcile(s){
  let wallet=200000,club=0;
  for(const t of s.journal){
    wallet+=t.debit;club+=t.credit;
  }
  return {wallet,club,balanced:wallet+club===200000 && s.journal.every(t=>t.debit+t.credit===0)};
}
function pay(s,p,now){
  if(p.action==='read')return 'Reconciled';
  if(!['pay','refund'].includes(p.action)||!Number.isSafeInteger(p.amount)||p.amount<100||p.amount>200000||typeof p.id!=='string'||!/^[a-zA-Z0-9-]{1,48}$/.test(p.id||''))throw Error('Invalid transfer');
  const found=s.journal.find(t=>t.id===p.id);
  const value=p.action==='refund'?-p.amount:p.amount;
  if(found){
    if(found.credit!==value || found.ref!==(p.ref||null))throw Error('ID already used with a different payload');
    return 'Receipt replayed · no new charge';
  }
  if(s.journal.length>=100)throw Error('Journal full. Reset this sandbox.');
  if(value<0){
    if(!s.journal.some(t=>t.id===p.ref&&t.credit===p.amount)||s.journal.some(t=>t.ref===p.ref))throw Error('No refundable transfer');
  }else{
    if(p.ref)throw Error('Invalid reference');
    if(p.amount>reconcile(s).wallet)throw Error('Insufficient funds');
    if(p.amount>100000||s.journal.filter(t=>t.credit>0&&now-t.at<10000).length>=3)
      throw Error('Risk rule blocked this transfer · over ₹1,000 or too many payments');
  }
  s.journal.push({id:p.id,at:now,ref:p.ref||null,debit:-value,credit:value});
  return value>0?'Payment posted':'Reversal posted';
}

function cache(s,p,now){
  s.items=s.items.filter(it=>!it.end||it.end>now);
  if(p.action==='read')return 'Ready';
  const args=String(p.command||'').trim().split(/\s+/);
  const [verb,k,v,ex,ttl]=args;
  const cmd=verb.toUpperCase();
  const at=s.items.findIndex(x=>x.key===k);
  const item=s.items[at];
  if(cmd==='PING'&&args.length===1)return 'PONG';
  if(cmd==='KEYS'&&k==='*'&&args.length===2)return s.items.map(i=>i.key).join(' ')||'(empty)';
  if(!k||k.length>48)throw Error('Expected a short key');
  if(cmd==='SET'&&v&&v.length<=128&&(args.length===3||(args.length===5&&ex.toUpperCase()==='EX'&&/^\d+$/.test(ttl)&&+ttl>0&&+ttl<=86400))){
    if(item)s.items.splice(at,1);
    s.items.unshift({key:k,value:v,end:ttl?now+1000*Number(ttl):0});
    return s.items.length>s.limit?'OK · evicted '+s.items.pop().key:'OK';
  }
  if(args.length!==2||!['DEL','GET','TTL'].includes(cmd))throw Error('Use SET key value [EX seconds], GET key, TTL key, DEL key, KEYS * or PING');
  if(cmd==='TTL')return String(item?(item.end?Math.ceil((item.end-now)/1000):-1):-2);
  if(item)s.items.splice(at,1);
  if(cmd==='DEL')return item?'1':'0';
  if(!item)return '(nil)';
  s.items.unshift(item);
  return item.value;
}

// A reproducible fictional fixture. xG is an illustrative distance/angle model.
const fixture=Array.from({length:30},(_,i)=>{
  const side=(i*7%5)<3?0:1;
  const x=68+(i*13%30), y=10+(i*23%81);
  const distance=Math.hypot(105-x,y*.68-34);
  const angle=Math.atan2(Math.abs(y*.68-34),105-x);
  return {seq:i+1,minute:i*3+2,side,player:side?['Dev','Ari'][i%2]:['Sam','Rio'][i%2],
    x:side?105-x:x,y,goal:[2,7,24].includes(i),xg:+(1/(1+Math.exp(.11*distance+angle-1.3))).toFixed(2)};
});

function newSale(){return {queue:[],holds:[],orders:[],sales:[],events:[],seq:0}}
function stadium(s,p,now){
 const log=msg=>{s.events.unshift('#'+ ++s.seq+'  '+msg);s.events.length=Math.min(12,s.events.length);return msg};
 function advance(){
  s.holds=s.holds.filter(h=>{if(now<h.until)return true;log('Expired · '+h.fan);return false});
  for(const f of [...s.queue]){
   if(s.holds.length+s.orders.length>=4)break;
   if([...s.holds,...s.orders,...s.sales].some(h=>h.seat===f.seat))continue;
   s.queue.splice(s.queue.indexOf(f),1);
   s.holds.push({...f,token:crypto.randomUUID(),until:now+45000});log('Hold · '+f.fan+' · N'+f.seat);
  }
 }
 advance();
 if(p.action==='read')return 'Ready';
 if(p.action==='join'){
  if(typeof p.fan!=='string'||!/^F[0-9]{1,5}$/.test(p.fan)||!Number.isInteger(p.seat)||p.seat<1||p.seat>24)throw Error('Invalid fan or seat');
  if([...s.holds,...s.orders,...s.sales,...s.queue].some(h=>h.fan===p.fan))return 'Already entered';
  if(s.sales.some(h=>h.seat===p.seat))throw Error('Seat sold');
  if(s.queue.length>=150)throw Error('Queue full');
  s.queue.push({fan:p.fan,seat:p.seat});advance();
  return s.holds.some(h=>h.fan===p.fan)?'Admitted':'Queued';
 }
 const get=list=>list.find(h=>h.token===p.token);
 if(p.action==='settle'){
  if(get(s.sales))return 'Existing receipt · no duplicate charge';
  const order=get(s.orders);
  if(!order)throw Error('Missing authorisation');
  s.orders.splice(s.orders.indexOf(order),1);
  s.sales.push({...order,receipt:crypto.randomUUID(),at:now});
  s.queue=s.queue.filter(f=>f.seat!==order.seat);
  advance();return log('Ticket issued · '+order.fan+' · N'+order.seat);
 }
 if(p.action==='authorize'&&(get(s.orders)||get(s.sales)))return 'Already authorised';
 const hold=get(s.holds);
 if(!hold)throw Error('Unknown or expired hold');
 s.holds.splice(s.holds.indexOf(hold),1);
 if(p.action==='authorize'){
   s.orders.push({...hold,paise:75000});return log('Authorised · ticket pending · '+hold.fan);
 }
 if(p.action==='cancel'){advance();return log('Released · '+hold.fan)}
 throw Error('Unknown action');
}

function call(lab,p){
  const key='sk:pages:'+lab;
  function update(){
    const stored=JSON.parse(localStorage.getItem(key)||'null');
    const prior=stored?.session===p.session?stored:null;
    const now=Date.now();
    const state=prior?.state||(lab==='stadium'?newSale():initial(lab));
    const storedText=JSON.stringify(state);
    const msg=({stadium,seat:reserve,cache,ledger:pay})[lab](state,p,now);
    let rev=prior?.rev||0;
    if(!prior||storedText!==JSON.stringify(state)){
      rev++;
      localStorage.setItem(key,JSON.stringify({session:p.session,state,rev}));
    }
    return {state,msg,rev,now,...(lab==='ledger'?reconcile(state):{})};
  }
  if(navigator.locks?.request)return navigator.locks.request(key,update);
  return Promise.resolve().then(update);
}
function stream(start){
  let i=start;
  const source={close:()=>clearInterval(timer)};
  const timer=setInterval(()=>{
    if(i>=fixture.length){source.close();return}
    source.onmessage?.({data:JSON.stringify(fixture[i++])});
    if(i===fixture.length)source.close();
  },750);
  return source;
}
return {call,stream,fixture};
})();

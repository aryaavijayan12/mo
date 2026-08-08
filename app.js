import { firebaseConfig } from "./firebase-config.js";

let db=null, firebaseEnabled=false;
let game=null, roomId=null, playerId=null, unsubscribe=null;
const $=s=>document.querySelector(s);
const money=n=>'$'+Math.round(n||0).toLocaleString();
const uid=()=>crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)+Date.now();
const clone=x=>JSON.parse(JSON.stringify(x));

const groups=[
 {name:"Azure",props:[["Harbor Walk",60,4],["Maple Street",80,6]]},
 {name:"Rose",props:[["Cedar Avenue",100,8],["Orchid Lane",120,10]]},
 {name:"Amber",props:[["Riverfront",140,12],["Sunset Road",160,14]]},
 {name:"Emerald",props:[["Central Plaza",180,16],["Lakeside Drive",200,18]]},
 {name:"Ruby",props:[["Grand Market",220,20],["Kingsway",240,22]]},
 {name:"Violet",props:[["Skyline",260,24],["Garden District",280,26]]}
];

function makeProps(){
 let a=[],id=0;
 for(const g of groups)for(const p of g.props)a.push({id:id++,name:p[0],group:g.name,price:p[1],rent:p[2],owner:null,trust:null,market:false});
 return a;
}
function makeBoard(){
 const seq=[null,0,null,1,null,2,null,3,4,null,5,6,null,7,8,null,9,10,null,11,null,null,null,null,null,null,null,null];
 return seq.map((pid,i)=>pid===null?
  {type:["start","rest","special","auction"][i%4],name:["START","Free Rest","Exchange","Auction Square"][i%4]}:
  {type:"property",pid,name:""});
}
function newGame(host,name,count){
 let players=[];for(let i=0;i<count;i++)players.push({id:uid(),name:i===0?name:`Player ${i+1}`,money:1250,pos:0,props:[],ready:false});
 return {status:"lobby",hostId:players[0].id,players,props:makeProps(),board:makeBoard(),turn:0,round:1,dice:null,phase:"setup",logs:["Game created."],trusts:[],loans:[],market:[],nextTrust:1,nextLoan:1,draftIndex:0};
}

async function initFirebase(){
 if(!firebaseConfig.apiKey){firebaseEnabled=false;return}
 const {initializeApp}=await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js");
 const {getDatabase}=await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js");
 const app=initializeApp(firebaseConfig);db=getDatabase(app);firebaseEnabled=true;
}
async function setRoom(state){
 if(!firebaseEnabled){game=state;localStorage.setItem("trustopoly-demo",JSON.stringify(state));render();return}
 const {ref,set}=await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js");
 await set(ref(db,"rooms/"+roomId),state);
}
async function listenRoom(){
 if(!firebaseEnabled){game=JSON.parse(localStorage.getItem("trustopoly-"+roomId)||"null");render();return}
 const {ref,onValue}=await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js");
 if(unsubscribe)unsubscribe();
 unsubscribe=onValue(ref(db,"rooms/"+roomId),snap=>{game=snap.val();if(game)render()});
}
async function patch(fn){
 let s=clone(game);fn(s);game=s;render();await setRoom(s);
}
function log(s){game.logs=game.logs||[];game.logs.unshift(`[R${game.round}] ${s}`);game.logs=game.logs.slice(0,80)}

async function createRoom(){
 const name=$('#hostName').value.trim()||"Host",count=+$('#playerCount').value;
 playerId=uid();roomId=Math.random().toString(36).slice(2,8).toUpperCase();
 game=newGame(roomId,name,count);game.players[0].id=playerId;game.hostId=playerId;
 if(firebaseEnabled)await setRoom(game);else localStorage.setItem("trustopoly-"+roomId,JSON.stringify(game));
 await listenRoom();showGame();
}
async function joinRoom(){
 roomId=$('#roomCode').value.trim().toUpperCase();playerId=uid();
 if(!roomId)return;
 if(firebaseEnabled){
  const {ref,get}=await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js");
  const snap=await get(ref(db,"rooms/"+roomId));if(!snap.exists())return alert("Room not found.");
  game=snap.val();
 }else game=JSON.parse(localStorage.getItem("trustopoly-"+roomId)||"null");
 if(!game)return alert("Room not found in demo mode.");
 game.players.push({id:playerId,name:$('#joinName').value.trim()||"Player",money:1250,pos:0,props:[],ready:false});
 await setRoom(game);await listenRoom();showGame();
}
function home(){
 document.querySelector('#app').innerHTML=`<div class="screen setup"><div class="card">
 <h1>TRUSTOPOLY</h1><p class="muted">Realtime multiplayer prototype. Create a room and share the code/link with friends.</p>
 <div class="status">${firebaseEnabled?"🟢 Realtime database enabled":"🟡 Demo mode — add Firebase config for cross-device sync"}</div>
 <h2>Create Game</h2><div class="field"><label>Your name</label><input id="hostName" value="Host"></div>
 <div class="field"><label>Players</label><select id="playerCount">${[2,3,4,5,6].map(n=>`<option>${n}</option>`).join("")}</select></div>
 <button onclick="createRoom()">Create Game</button><hr>
 <h2>Join Game</h2><div class="field"><label>Your name</label><input id="joinName" value="Player"></div>
 <div class="field"><label>Room code</label><input id="roomCode" placeholder="ABC123"></div>
 <button onclick="joinRoom()">Join Game</button>
 </div></div>`;
}
function showGame(){render()}

function render(){
 if(!game){home();return}
 if(game.status==="lobby")return lobby();
 if(game.phase==="draft")return draftScreen();
 document.querySelector('#app').innerHTML=`<div class="game"><div class="boardWrap"><div class="board" id="board"></div></div>
 <aside class="sidebar">
 <div class="panel"><b>Room</b><div class="code">${roomId}</div><button class="secondary" onclick="copyLink()">Copy Game Link</button><div class="muted">Round ${game.round} · ${active()?.name||""}'s turn</div></div>
 <div class="panel"><b>Turn</b><h2>${active()?.name||"—"}</h2><div class="actions">
 <button onclick="roll()" ${active()?.id!==playerId?"disabled":""}>🎲 Roll</button>
 <button class="secondary" onclick="endTurn()" ${active()?.id!==playerId?"disabled":""}>End Turn</button>
 <button onclick="bankModal()">Bank / Transfer</button><button onclick="auctionModal()">Auction</button>
 <button onclick="trustModal()">Trusts</button><button onclick="loanModal()">Loans</button><button onclick="tradeModal()">Trade</button>
 </div></div>
 <div class="panel"><b>Players</b><div class="players">${game.players.map(p=>`<div class="player ${p.id===active()?.id?"active":""}"><b>${p.name}</b> <span class="money">${money(p.money)}</span><br><span class="muted">${p.props?.length||0} properties · position ${p.pos}</span></div>`).join("")}</div></div>
 <div class="panel"><b>Log</b><div class="log">${(game.logs||[]).map(x=>`<div>${x}</div>`).join("")}</div></div>
 </aside></div>`;
 drawBoard();
}
function lobby(){
 document.querySelector('#app').innerHTML=`<div class="screen setup"><div class="card"><h1>Game Lobby</h1><p>Room code:</p><div class="code">${roomId}</div><button onclick="copyLink()">Copy Game Link</button>
 <h2>Players</h2><div class="list">${game.players.map((p,i)=>`<div class="item">${i===0?"👑 ":""}${p.name} ${p.id===playerId?"(you)":""}</div>`).join("")}</div>
 <p class="muted">Share this link/code. The host starts when everyone has joined.</p>
 ${game.hostId===playerId?`<button onclick="startDraft()">Start Game</button>`:"<div class=\"status\">Waiting for host…</div>"}
 </div></div>`;
}
function startDraft(){
 patch(s=>{s.status="playing";s.phase="draft";s.draftIndex=0;log.call({game:s},`${s.players[0].name} started the property setup phase.`)});
}
function active(){return game.players[game.turn]}
function drawBoard(){
 let b=$('#board');if(!b)return;
 const map=[0,1,2,3,4,5,6,13,20,27,34,41,48,47,46,45,44,43,42,35,28,21,14,7];
 for(let i=0;i<49;i++){
  if(i===8){b.innerHTML+=`<div class="space center"><div><h1>TRUSTOPOLY</h1><p>Trade · Trust · Borrow · Build</p></div></div>`;continue}
  let idx=map[i%map.length],s=game.board[idx],html="";
  if(s.type==="property"){let p=game.props[s.pid];html=`<div class="stripe"></div><div class="name">${p.name}</div><div class="price">${money(p.price)}</div><div class="muted">${p.group} · Rent ${money(p.rent)}</div>`}
  else html=`<div class="name">${s.name}</div><div class="muted">${s.type}</div>`;
  let tokens=game.players.filter(p=>p.pos===idx).map(p=>`<span class="token">${p.name[0]}</span>`).join("");
  b.innerHTML+=`<div class="space">${html}${tokens}</div>`;
 }
}
async function roll(){
 if(active().id!==playerId)return;
 await patch(s=>{
  let p=s.players[s.turn],d=Math.floor(Math.random()*6)+1+Math.floor(Math.random()*6)+1,old=p.pos;p.pos=(p.pos+d)%s.board.length;s.dice=d;
  if(p.pos<old)p.money+=200;log.call({game:s},`${p.name} rolled ${d} and landed on ${s.board[p.pos].type==="property"?s.props[s.board[p.pos].pid].name:s.board[p.pos].name}.`);
  resolveState(s);
 });
}
function resolveState(s){
 let p=s.players[s.turn],sp=s.board[p.pos];if(sp.type!=="property")return;
 let x=s.props[sp.pid];
 if(x.owner===null&&x.trust===null)log.call({game:s},`${p.name} may buy ${x.name} or leave it for auction.`);
 else if(x.trust!==null){let t=s.trusts.find(t=>t.id===x.trust);if(p.money>=x.rent){p.money-=x.rent;t.balance+=x.rent;log.call({game:s},`${p.name} paid ${money(x.rent)} into ${t.name}.`)}}
 else if(x.owner!==p.id){let o=s.players.find(q=>q.id===x.owner);if(p.money>=x.rent){p.money-=x.rent;o.money+=x.rent;log.call({game:s},`${p.name} paid ${money(x.rent)} rent to ${o.name}.`)}}}
async function endTurn(){if(active().id!==playerId)return;await patch(s=>{s.turn=(s.turn+1)%s.players.length;if(s.turn===0)s.round++;s.dice=null;log.call({game:s},`It is ${s.players[s.turn].name}'s turn.`)})}
function copyLink(){navigator.clipboard?.writeText(location.href+"?room="+roomId);alert("Copy the room code "+roomId+" or this page URL.")}
function modal(title,body){let d=document.createElement("div");d.className="modalBack";d.innerHTML=`<div class="modal"><button class="close" onclick="this.closest('.modalBack').remove()">×</button><h2>${title}</h2>${body}</div>`;document.body.appendChild(d)}

function bankModal(){modal("Bank & Transfers",`<div class="field"><label>Amount</label><input id="amt" type="number" value="100"></div><button onclick="bankGet()">Get money from infinite bank</button><hr><div class="field"><label>Send to</label><select id="to">${game.players.filter(p=>p.id!==playerId).map(p=>`<option value="${p.id}">${p.name}</option>`).join("")}</select></div><button onclick="sendMoney()">Transfer to player</button>`)}
async function bankGet(){let a=+$(`#amt`).value;if(a>0)await patch(s=>{s.players.find(p=>p.id===playerId).money+=a;log.call({game:s},`${s.players.find(p=>p.id===playerId).name} received ${money(a)} from the bank.`)});document.querySelector(".modalBack")?.remove()}
async function sendMoney(){let a=+$(`#amt`).value,to=$(`#to`).value;await patch(s=>{let p=s.players.find(p=>p.id===playerId),q=s.players.find(p=>p.id===to);if(a>0&&p.money>=a){p.money-=a;q.money+=a;log.call({game:s},`${p.name} transferred ${money(a)} to ${q.name}.`)}});document.querySelector(".modalBack")?.remove()}

function auctionModal(){let a=game.props.filter(p=>p.owner===null&&p.trust===null);modal("Auction",a.length?a.map(p=>`<div class="item"><b>${p.name}</b> · ${money(p.price)} <button onclick="auction(${p.id})">Auction</button></div>`).join(""):"<p>No properties are available.</p>")}
function auction(pid){modal("Enter bids",`<p>Minimum bid: ${money(game.props[pid].price)}</p>${game.players.map(p=>`<div class="item">${p.name}: <input id="bid${p.id}" type="number" min="${game.props[pid].price}"></div>`).join("")}<button onclick="finishAuction(${pid})">Award Highest Bid</button>`)}
async function finishAuction(pid){
 let x=game.props[pid],best=null;for(let p of game.players){let b=+$(`#bid${p.id}`).value||0;if(b>=x.price&&b<=p.money&&(!best||b>best.b))best={p,b}}if(!best)return alert("No valid bid.");
 await patch(s=>{let p=s.players.find(q=>q.id===best.p.id),z=s.props[pid];p.money-=best.b;z.owner=p.id;p.props.push(pid);log.call({game:s},`${p.name} won ${z.name} for ${money(best.b)}.`)});document.querySelector(".modalBack")?.remove()
}

function trustModal(){
 let list=game.trusts.map(t=>`<div class="item"><b>${t.name}</b> · ${t.group}<br>Balance ${money(t.balance)}<br>${t.members.map(m=>`${game.players.find(p=>p.id===m.player).name}: ${m.pct}%`).join(" · ")}<br><button onclick="withdrawModal(${t.id})">Withdraw</button></div>`).join("");
 modal("Trusts",`${list||"<p>No trusts yet.</p>"}<hr><h3>Create Trust</h3><div class="field"><label>Name</label><input id="tn" value="New Trust"></div><div class="field"><label>Colour</label><select id="tg">${groups.map(g=>`<option>${g.name}</option>`).join("")}</select></div><div id="tform"></div><button onclick="createTrust()">Create Trust</button>`);trustForm();$("#tg").onchange=trustForm
}
function trustForm(){
 let g=$("#tg").value,ps=game.props.filter(p=>p.group===g&&p.owner!==null&&p.trust===null),owners=[...new Set(ps.map(p=>p.owner))];
 $("#tform").innerHTML=`<b>Properties</b>${ps.map(p=>`<label style="display:block"><input type="checkbox" name="tp" value="${p.id}"> ${p.name} — ${game.players.find(q=>q.id===p.owner).name}</label>`).join("")}<br><b>Members</b>${owners.map(id=>`<div class="row"><span>${game.players.find(p=>p.id===id).name}</span> <input class="pct" data-id="${id}" type="number" value="${Math.floor(100/owners.length)}">%</div>`).join("")}`
}
async function createTrust(){
 let ids=[...document.querySelectorAll("[name=tp]:checked")].map(x=>+x.value),m=[...document.querySelectorAll(".pct")].map(x=>({player:x.dataset.id,pct:+x.value})).filter(x=>x.pct>0);
 if(ids.length<2||m.length<2||m.reduce((a,x)=>a+x.pct,0)!==100)return alert("Choose 2+ properties, 2+ members, and percentages totaling 100%.");
 await patch(s=>{let t={id:s.nextTrust++,name:$("#tn").value||"Trust",group:$("#tg").value,props:ids,members:m,balance:0};s.trusts.push(t);ids.forEach(id=>{let p=s.props[id];p.trust=t.id;s.players.find(q=>q.id===p.owner).props=s.players.find(q=>q.id===p.owner).props.filter(x=>x!==id)});log.call({game:s},`Created ${t.name}.`)});
 document.querySelector(".modalBack")?.remove()
}
function withdrawModal(tid){let t=game.trusts.find(x=>x.id===tid);modal(`Withdraw from ${t.name}`,t.members.map(m=>`<div class="item">${game.players.find(p=>p.id===m.player).name}: ${m.pct}% · Max ${money(Math.floor(t.balance*m.pct/100))}<br><input id="wd${m.player}" type="number"><button onclick="withdraw(${tid},'${m.player}')">Withdraw</button></div>`).join(""))}
async function withdraw(tid,pid){let t=game.trusts.find(x=>x.id===tid),m=t.members.find(x=>x.player===pid),a=+$(`#wd${pid}`).value,max=Math.floor(t.balance*m.pct/100);if(a<=0||a>max)return alert(`Maximum is ${money(max)}.`);await patch(s=>{let t=s.trusts.find(x=>x.id===tid),p=s.players.find(x=>x.id===pid);t.balance-=a;p.money+=a;log.call({game:s},`${p.name} withdrew ${money(a)} from ${t.name}.`)});document.querySelector(".modalBack")?.remove()}

function loanModal(){
 let rows=game.loans.map(l=>`<div class="item"><b>Loan #${l.id}</b><br>${game.players.find(p=>p.id===l.borrower).name} owes ${money(Math.ceil(l.principal*(1+l.rate/100)))} · ${l.rate}% · due round ${l.due} · ${l.closed?"CLOSED":"OPEN"} ${!l.closed?`<button onclick="closeLoan(${l.id})">Close</button>`:""}</div>`).join("");
 modal("Loans",`${rows||"<p>No loans.</p>"}<hr><h3>New Loan</h3><div class="grid2"><div class="field"><label>Lender</label><select id="ll">${game.players.map(p=>`<option value="${p.id}">${p.name}</option>`).join("")}</select></div><div class="field"><label>Borrower</label><select id="lb">${game.players.map(p=>`<option value="${p.id}">${p.name}</option>`).join("")}</select></div><div class="field"><label>Amount</label><input id="la" type="number" value="500"></div><div class="field"><label>Interest %</label><input id="li" type="number" value="10" step=".1"></div></div><br><button onclick="newLoan()">Create 20-round loan</button>`)
}
async function newLoan(){let l=$("#ll").value,b=$("#lb").value,a=+$(`#la`).value,r=+$("#li").value;if(l===b)return alert("Lender and borrower must differ.");if(game.players.find(p=>p.id===l).money<a)return alert("Lender cannot afford it.");await patch(s=>{let lender=s.players.find(p=>p.id===l),borrower=s.players.find(p=>p.id===b);lender.money-=a;borrower.money+=a;s.loans.push({id:s.nextLoan++,lender:l,borrower:b,principal:a,rate:r,start:s.round,due:s.round+20,closed:false,collateral:null});log.call({game:s},`${borrower.name} borrowed ${money(a)} at ${r}% for 20 rounds.`)});document.querySelector(".modalBack")?.remove()}
async function closeLoan(id){let l=game.loans.find(x=>x.id===id),due=Math.ceil(l.principal*(1+l.rate/100)),b=game.players.find(p=>p.id===l.borrower);if(b.money<due)return alert(`Needs ${money(due)}. If overdue, collateral is required.`);await patch(s=>{let l=s.loans.find(x=>x.id===id),b=s.players.find(p=>p.id===l.borrower),le=s.players.find(p=>p.id===l.lender);b.money-=due;le.money+=due;l.closed=true;log.call({game:s},`${b.name} closed loan #${id} for ${money(due)}.`)});document.querySelector(".modalBack")?.remove()}

function tradeModal(){let p=game.players.find(x=>x.id===playerId);modal("Trade",`<p>Prototype trade: exchange one property plus optional cash for another player's property.</p><div class="field"><label>Other player</label><select id="trto">${game.players.filter(x=>x.id!==playerId).map(x=>`<option value="${x.id}">${x.name}</option>`).join("")}</select></div><div class="field"><label>Your property</label><select id="tra">${p.props.map(id=>`<option value="${id}">${game.props[id].name}</option>`).join("")}</select></div><div class="field"><label>Their property</label><select id="trb">${game.players.flatMap(x=>x.id!==playerId?x.props:[]).map(id=>`<option value="${id}">${game.props[id].name}</option>`).join("")}</select></div><div class="field"><label>Cash you add</label><input id="trc" type="number" value="0"></div><button onclick="trade()">Confirm Trade</button>`)}
async function trade(){let p=game.players.find(x=>x.id===playerId),o=game.players.find(x=>x.id===$("#trto").value),a=+$(`#tra`).value,b=+$(`#trb`).value,c=+$(`#trc`).value;if(!a&&a!==0||!b&&b!==0)return;if(p.money<c)return alert("Not enough money.");if(game.props[a].owner!==p.id||game.props[b].owner!==o.id)return alert("Property ownership changed.");await patch(s=>{let p=s.players.find(x=>x.id===playerId),o=s.players.find(x=>x.id===$("#trto").value);p.props=p.props.filter(x=>x!==a);o.props=o.props.filter(x=>x!==b);p.props.push(b);o.props.push(a);s.props[a].owner=o.id;s.props[b].owner=p.id;p.money-=c;o.money+=c;log.call({game:s},`${p.name} traded ${s.props[a].name} for ${s.props[b].name} plus ${money(c)}.`)});document.querySelector(".modalBack")?.remove()}

function draftScreen(){
 let me=game.players.find(p=>p.id===playerId);
 document.querySelector("#app").innerHTML=`<div class="screen setup"><div class="card"><h1>Property Setup</h1><p class="muted">Before the main game, properties are distributed for negotiation. This prototype lets players trade, create Trusts, and then buy or leave cards for the market.</p>
 <div class="status">Room <b>${roomId}</b> · ${game.players.length} players</div><h2>Your Properties</h2><div class="list">${me.props.length?me.props.map(id=>{let p=game.props[id];return `<div class="item"><b>${p.name}</b> · ${p.group} · ${money(p.price)} <button onclick="buyCard(${id})">Buy</button><button class="secondary" onclick="marketCard(${id})">Market</button></div>`}).join(""):"<p>No cards yet.</p>"}</div>
 <button onclick="tradeModal()">Trade</button> <button onclick="trustModal()">Trusts</button> <button class="secondary" onclick="finishSetup()">Finish Setup</button>
 <hr><h3>All Players</h3>${game.players.map(p=>`<div class="item">${p.name}: ${money(p.money)} · ${p.props.length} cards</div>`).join("")}</div></div>`
}
async function buyCard(id){let p=game.players.find(x=>x.id===playerId),x=game.props[id];if(p.money<x.price)return alert("Not enough money.");await patch(s=>{let p=s.players.find(x=>x.id===playerId),x=s.props[id];p.money-=x.price;x.owner=p.id;p.props=p.props.filter(q=>q!==id);log.call({game:s},`${p.name} bought ${x.name} for ${money(x.price)}.`)});render()}
async function marketCard(id){await patch(s=>{let x=s.props[id],p=s.players.find(q=>q.id===playerId);p.props=p.props.filter(q=>q!==id);x.market=true;s.market.push(id);log.call({game:s},`${p.name} placed ${x.name} into the market.`)});render()}
async function finishSetup(){await patch(s=>{if(s.players.some(p=>p.props.length>0))return; s.phase="main";log.call({game:s},"The main game has begun.")});render()}

(async()=>{await initFirebase();const params=new URLSearchParams(location.search);if(params.get("room")){$("#app").innerHTML=`<div class="screen setup"><div class="card"><h1>Joining Trustopoly…</h1><p>Please enter your name.</p><div class="field"><input id="joinName" value="Player"></div><button onclick="joinRoom()">Join Room ${params.get("room").toUpperCase()}</button></div></div>`;$("#roomCode")?.setAttribute("value",params.get("room").toUpperCase())}else home()})();

window.createRoom=createRoom;window.joinRoom=joinRoom;window.copyLink=copyLink;window.roll=roll;window.endTurn=endTurn;window.bankModal=bankModal;window.bankGet=bankGet;window.sendMoney=sendMoney;window.auctionModal=auctionModal;window.auction=auction;window.finishAuction=finishAuction;window.trustModal=trustModal;window.trustForm=trustForm;window.createTrust=createTrust;window.withdrawModal=withdrawModal;window.withdraw=withdraw;window.loanModal=loanModal;window.newLoan=newLoan;window.closeLoan=closeLoan;window.tradeModal=tradeModal;window.trade=trade;window.buyCard=buyCard;window.marketCard=marketCard;window.finishSetup=finishSetup;

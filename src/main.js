import { initializeApp } from "firebase/app";
import {
  getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, onAuthStateChanged, updateProfile
} from "firebase/auth";
import {
  getFirestore, collection, addDoc, updateDoc, deleteDoc,
  doc, query, where, onSnapshot, setDoc
} from "firebase/firestore";
import { firebaseConfig } from "../firebase-config.js";

const firebaseReady = firebaseConfig.apiKey !== "YOUR_FIREBASE_API_KEY";
let auth = null, db = null, currentUser = null, unsubscribe = null;

if (firebaseReady) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
}

const $ = id => document.getElementById(id);
const today = new Date();
let currentDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
let events = [];
let editingId = null;
let firstDay = Number(localStorage.getItem("weekStart") ?? 1);
let activeTheme = localStorage.getItem("theme") || "light";
let filters = {blue:true,purple:true,green:true,orange:true};

const pad = n => String(n).padStart(2,"0");
const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const fromKey = s => new Date(`${s}T12:00:00`);
const uid = () => crypto.randomUUID();

function showModal(id) { $(id).classList.add("open"); }
function hideModal(id) { $(id).classList.remove("open"); }

function applyTheme(theme) {
  activeTheme = theme;
  document.body.classList.toggle("dark",
    theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches));
}

applyTheme(activeTheme);

function visibleEvents() {
  const search = $("searchInput").value.toLowerCase();
  return events.filter(e => filters[e.calendar] &&
    `${e.title} ${e.location || ""} ${e.description || ""}`.toLowerCase().includes(search));
}

function getStartOfWeek(date) {
  const d = new Date(date);
  const offset = (d.getDay() - firstDay + 7) % 7;
  d.setDate(d.getDate() - offset);
  return d;
}

function renderMini() {
  const year = currentDate.getFullYear(), month = currentDate.getMonth();
  $("miniMonth").textContent = currentDate.toLocaleDateString("en-AU",{month:"long",year:"numeric"});
  const first = new Date(year,month,1);
  const offset = (first.getDay()-firstDay+7)%7;
  const count = new Date(year,month+1,0).getDate();
  const labels = ["S","M","T","W","T","F","S"];
  const order = labels.slice(firstDay).concat(labels.slice(0,firstDay));
  $("miniGrid").innerHTML = order.map(x=>`<span>${x}</span>`).join("");
  for(let i=0;i<offset;i++) $("miniGrid").innerHTML += "<span></span>";
  for(let d=1;d<=count;d++) {
    const key = dateKey(new Date(year,month,d));
    const cls = key === dateKey(today) ? "today" : "";
    const selected = key === dateKey(currentDate) ? "selected" : "";
    $("miniGrid").innerHTML += `<button class="${cls} ${selected}" data-date="${key}">${d}</button>`;
  }
  $("miniGrid").querySelectorAll("[data-date]").forEach(b=>b.onclick=()=>{
    currentDate=fromKey(b.dataset.date);render();
  });
}

function eventButton(e) {
  return `<button class="event ${e.calendar}" data-id="${e.id}" title="${escapeHTML(e.title)}">${e.allDay?"":escapeHTML(e.time || "")+" "}${escapeHTML(e.title)}</button>`;
}

function escapeHTML(s="") {
  return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}

function renderMonth() {
  const year=currentDate.getFullYear(),month=currentDate.getMonth();
  $("currentHeading").textContent=currentDate.toLocaleDateString("en-AU",{month:"long",year:"numeric"});
  const start=new Date(year,month,1);
  start.setDate(1-((start.getDay()-firstDay+7)%7));
  let html=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  html=html.slice(firstDay).concat(html.slice(0,firstDay)).map(d=>`<div class="day-heading">${d}</div>`).join("");
  const shown=visibleEvents();
  for(let i=0;i<42;i++){
    const d=new Date(start);d.setDate(start.getDate()+i);
    const key=dateKey(d);
    const dayEvents=shown.filter(e=>key>=e.date && key<= (e.endDate||e.date));
    html+=`<div class="day-cell ${d.getMonth()!==month?"outside":""}" data-date="${key}">
      <span class="day-number ${key===dateKey(today)?"today":""}">${d.getDate()}</span>
      ${dayEvents.slice(0,4).map(eventButton).join("")}
      ${dayEvents.length>4?`<small>+${dayEvents.length-4} more</small>`:""}
    </div>`;
  }
  $("calendar").className="calendar-grid";
  $("calendar").innerHTML=html;
  $("calendar").querySelectorAll(".day-cell").forEach(cell=>{
    cell.ondblclick=()=>openNew(cell.dataset.date);
  });
  $("calendar").querySelectorAll(".event").forEach(b=>b.onclick=e=>{
    e.stopPropagation();openEdit(b.dataset.id);
  });
}

function renderPeriod(mode) {
  const start=mode==="week"?getStartOfWeek(currentDate):new Date(currentDate);
  const days=mode==="week"?7:1;
  $("currentHeading").textContent=mode==="week"
    ? `${start.toLocaleDateString("en-AU",{day:"numeric",month:"short"})} – ${new Date(start.getTime()+6*86400000).toLocaleDateString("en-AU",{day:"numeric",month:"short",year:"numeric"})}`
    : currentDate.toLocaleDateString("en-AU",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
  let html=Array.from({length:days},(_,i)=>{
    const d=new Date(start);d.setDate(start.getDate()+i);
    const key=dateKey(d);
    const list=visibleEvents().filter(e=>key>=e.date && key<=(e.endDate||e.date));
    return `<div class="day-cell"><span class="day-number ${key===dateKey(today)?"today":""}">${d.toLocaleDateString("en-AU",{weekday:"short",day:"numeric"})}</span>
    ${list.map(eventButton).join("")}
    <button class="event" data-new="${key}">＋ Add event</button></div>`;
  }).join("");
  $("calendar").className="calendar-grid";
  $("calendar").style.gridTemplateColumns=`repeat(${days},minmax(0,1fr))`;
  $("calendar").innerHTML=html;
  $("calendar").querySelectorAll(".event[data-id]").forEach(b=>b.onclick=()=>openEdit(b.dataset.id));
  $("calendar").querySelectorAll("[data-new]").forEach(b=>b.onclick=()=>openNew(b.dataset.new));
}

function renderAgenda() {
  $("currentHeading").textContent="Upcoming events";
  const list=visibleEvents().slice().sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
  $("calendar").className="calendar-grid";
  $("calendar").style.gridTemplateColumns="1fr";
  $("calendar").innerHTML=list.length?`<div class="agenda-list">${list.map(e=>`
    <div class="agenda-item" data-id="${e.id}">
      <strong>${escapeHTML(e.title)}</strong>
      <span>${escapeHTML(e.date)} · ${escapeHTML(e.time || "All day")} · ${escapeHTML(e.location || "No location")}</span>
    </div>`).join("")}</div>`:`<div class="empty">No events yet. Create your first event!</div>`;
  $("calendar").querySelectorAll(".agenda-item").forEach(b=>b.onclick=()=>openEdit(b.dataset.id));
}

function render() {
  $("calendar").style.gridTemplateColumns="";
  const mode=$("viewSelect").value;
  if(mode==="month")renderMonth();
  else if(mode==="agenda")renderAgenda();
  else renderPeriod(mode);
  renderMini();
}

function openNew(date=dateKey(currentDate)) {
  editingId=null;
  $("eventForm").reset();
  $("eventId").value="";
  $("eventDate").value=date;
  $("eventEndDate").value=date;
  $("modalTitle").textContent="New event";
  $("deleteEvent").hidden=true;
  showModal("eventModal");
}

function openEdit(id) {
  const e=events.find(x=>x.id===id);
  if(!e)return;
  editingId=id;
  $("eventId").value=id;
  $("eventTitle").value=e.title;
  $("eventDate").value=e.date;
  $("eventEndDate").value=e.endDate||e.date;
  $("eventTime").value=e.time||"09:00";
  $("eventEndTime").value=e.endTime||"10:00";
  $("eventCalendar").value=e.calendar;
  $("eventLocation").value=e.location||"";
  $("eventDescription").value=e.description||"";
  $("eventAllDay").checked=!!e.allDay;
  $("eventRepeat").value=e.repeat||"none";
  $("modalTitle").textContent="Edit event";
  $("deleteEvent").hidden=false;
  showModal("eventModal");
}

async function persistEvent(data,id) {
  if(currentUser && firebaseReady) {
    const ref=collection(db,"users",currentUser.uid,"events");
    if(id) await updateDoc(doc(db,"users",currentUser.uid,"events",id),data);
    else await addDoc(ref,data);
  } else {
    if(id) events=events.map(e=>e.id===id?{...data,id}:e);
    else events.push({...data,id:uid()});
    localStorage.setItem("bluomEvents",JSON.stringify(events));
    render();
  }
}

$("eventForm").onsubmit=async e=>{
  e.preventDefault();
  const data={
    title:$("eventTitle").value.trim(),
    date:$("eventDate").value,
    endDate:$("eventEndDate").value,
    time:$("eventTime").value,
    endTime:$("eventEndTime").value,
    calendar:$("eventCalendar").value,
    location:$("eventLocation").value.trim(),
    description:$("eventDescription").value.trim(),
    allDay:$("eventAllDay").checked,
    repeat:$("eventRepeat").value
  };
  if(!data.title||!data.date||!data.endDate)return;
  if(data.endDate<data.date){alert("End date must not be before start date.");return;}
  try {
    await persistEvent(data,editingId);
    hideModal("eventModal");
  } catch(err) { alert(err.message); }
};

$("deleteEvent").onclick=async()=>{
  if(!editingId||!confirm("Delete this event?"))return;
  try {
    if(currentUser&&firebaseReady)await deleteDoc(doc(db,"users",currentUser.uid,"events",editingId));
    else {
      events=events.filter(e=>e.id!==editingId);
      localStorage.setItem("bluomEvents",JSON.stringify(events));
      render();
    }
    hideModal("eventModal");
  } catch(err){alert(err.message);}
};

$("createEvent").onclick=()=>openNew();
$("closeModal").onclick=$("cancelModal").onclick=()=>hideModal("eventModal");
$("todayButton").onclick=()=>{currentDate=new Date(today);render();};
$("prevButton").onclick=()=>move(-1);
$("nextButton").onclick=()=>move(1);
$("miniPrev").onclick=()=>move(-1);
$("miniNext").onclick=()=>move(1);

function move(n) {
  const mode=$("viewSelect").value;
  if(mode==="month")currentDate.setMonth(currentDate.getMonth()+n);
  else currentDate.setDate(currentDate.getDate()+(mode==="week"?7:1)*n);
  render();
}

$("viewSelect").onchange=render;
$("searchInput").oninput=render;

document.querySelectorAll("[data-filter]").forEach(c=>{
  c.onchange=()=>{filters[c.dataset.filter]=c.checked;render();};
});

$("calendar").addEventListener("click",e=>{
  const cell=e.target.closest(".day-cell");
  if(cell&&!e.target.closest(".event")&&cell.dataset.date)openNew(cell.dataset.date);
});

$("menuButton").onclick=()=>document.querySelector(".sidebar").classList.toggle("show");

$("settingsButton").onclick=()=>{
  $("themeSelect").value=activeTheme;
  $("weekStart").value=String(firstDay);
  $("timezone").value=localStorage.getItem("timezone")||"Australia/Brisbane";
  showModal("settingsModal");
};

$("saveSettings").onclick=()=>{
  firstDay=Number($("weekStart").value);
  activeTheme=$("themeSelect").value;
  localStorage.setItem("weekStart",firstDay);
  localStorage.setItem("theme",activeTheme);
  localStorage.setItem("timezone",$("timezone").value);
  applyTheme(activeTheme);
  hideModal("settingsModal");
  render();
};

document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>hideModal(b.dataset.close));

$("accountButton").onclick=$("profileButton").onclick=()=>showModal("accountModal");
$("externalAccountSettings").onclick=()=>location.href="https://dimain.netlify.app/account-settings";

$("loginTab").onclick=()=>{
  $("loginTab").classList.add("active");$("signupTab").classList.remove("active");
  $("loginForm").hidden=false;$("signupForm").hidden=true;
};
$("signupTab").onclick=()=>{
  $("signupTab").classList.add("active");$("loginTab").classList.remove("active");
  $("signupForm").hidden=false;$("loginForm").hidden=true;
};

function authError(err) {
  $("authMessage").textContent=err.code?.replace("auth/","").replaceAll("-"," ")||err.message;
}

$("loginForm").onsubmit=async e=>{
  e.preventDefault();
  if(!firebaseReady){$("authMessage").textContent="Add your Firebase API key to firebase-config.js first.";return;}
  try {
    await signInWithEmailAndPassword(auth,$("loginEmail").value,$("loginPassword").value);
    $("authMessage").textContent="Signed in successfully.";
  } catch(err){authError(err);}
};

$("signupForm").onsubmit=async e=>{
  e.preventDefault();
  if(!firebaseReady){$("authMessage").textContent="Add your Firebase API key to firebase-config.js first.";return;}
  try {
    const credential=await createUserWithEmailAndPassword(auth,$("signupEmail").value,$("signupPassword").value);
    const name=$("displayName").value.trim();
    await updateProfile(credential.user,{displayName:name});
    await setDoc(doc(db,"users",credential.user.uid),{
      firstName:$("firstName").value.trim(),
      lastName:$("lastName").value.trim(),
      displayName:name,
      email:$("signupEmail").value,
      birthday:$("birthday").value,
      createdAt:new Date().toISOString(),
      timezone:localStorage.getItem("timezone")||"Australia/Brisbane",
      weekStart:firstDay
    });
    $("authMessage").textContent="Your BLUOM account has been created!";
  } catch(err){authError(err);}
};

$("logoutButton").onclick=async()=>{if(auth)await signOut(auth);};

function updateAccountUI() {
  $("authForms").hidden=!!currentUser;
  $("logoutButton").hidden=!currentUser;
  $("accountStatus").textContent=currentUser
    ? `Signed in as ${currentUser.email}`
    : "Sign in or create a BLUOM account.";
}

if(firebaseReady) {
  onAuthStateChanged(auth,user=>{
    currentUser=user;
    updateAccountUI();
    if(unsubscribe)unsubscribe();
    if(user) {
      const q=query(collection(db,"users",user.uid,"events"));
      unsubscribe=onSnapshot(q,snapshot=>{
        events=snapshot.docs.map(d=>({id:d.id,...d.data()}));
        render();
      },err=>console.error("Calendar sync:",err));
    } else {
      events=JSON.parse(localStorage.getItem("bluomEvents")||"[]");
      render();
    }
  });
} else {
  events=JSON.parse(localStorage.getItem("bluomEvents")||"[]");
  updateAccountUI();
}

render();

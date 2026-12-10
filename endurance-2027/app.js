
"use strict";
const KEY="endurance-2027:v1", START="2026-12-14";
const defaults=()=>({version:2,overrides:{},profile:{name:"",age:"",base:"",hours:7,goal:"finish",run:"",bike:""},trips:[],logs:[],checks:{},recovery:[],nutrition:[],gear:{},notes:""});
let data=defaults(), storageOK=true, initialReadFailed=false, tab="Home", week=weekFor(today()), selected=today(), month=today().slice(0,7);
function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function validDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
function validMinutes(value, min = 0) {
  return Number.isInteger(value) && value >= min && value <= 1440;
}
const availabilityOptions = () => ["Limited", "Moderate", "Rest"];
function validTrip(trip) {
  return record(trip) && typeof trip.label === "string"
    && (!trip.start || validDate(trip.start)) && (!trip.end || validDate(trip.end))
    && (!(trip.start && trip.end) || trip.start <= trip.end)
    && availabilityOptions().includes(trip.availability);
}
function normalize(d) {
  if (!record(d) || ![1,2].includes(d.version) || !record(d.profile)) throw Error("Backup incompatible");
  const clean = defaults();
  for (const key of Object.keys(clean.profile)) {
    const value = d.profile[key];
    if (typeof value === "string" || (key === "hours" && Number.isFinite(value))) clean.profile[key] = value;
  }
  const validators = {
    trips: validTrip,
    logs: log => record(log) && validDate(log.date) && typeof log.type === "string"
      && validMinutes(log.minutes,1) && (typeof log.id === "string" || Number.isFinite(log.id)),
    recovery: entry => record(entry) && validDate(entry.date)
      && ["energy","fatigue","sleep"].every(key => typeof entry[key] === "string"),
    nutrition: entry => record(entry) && validDate(entry.date)
      && ["carbs","water","note"].every(key => typeof entry[key] === "string")
  };
  for (const [key, validate] of Object.entries(validators)) {
    if (d[key] === undefined) continue;
    if (!Array.isArray(d[key]) || !d[key].every(validate)) throw Error("Registros inválidos: " + key);
    clean[key] = d[key];
  }
  if (new Set(clean.logs.map(log => log.id)).size !== clean.logs.length) {
    clean.logs = clean.logs.map((log,index) => ({...log,id:"legacy-"+index}));
  }
  for (const key of ["checks","gear","overrides"]) {
    if (d[key] === undefined) continue;
    if (!record(d[key])) throw Error("Configuración inválida: " + key);
    const entries = Object.entries(d[key]);
    const validEntry = ([date,value]) => key === "overrides"
      ? validDate(date) && record(value) && typeof value.type === "string" && value.type.trim()
        && validMinutes(value.minutes) && typeof value.travel === "boolean"
      : typeof value === "boolean" && (key !== "checks" || validDate(date));
    if (!entries.every(validEntry)) throw Error("Configuración inválida: " + key);
    clean[key] = Object.fromEntries(entries);
  }
  clean.notes = typeof d.notes === "string" ? d.notes : "";
  return clean;
}
function save(next = data) {
  if (initialReadFailed && next === data) {
    notice("No se pudieron leer los datos locales. Importá un backup para reemplazarlos.");
    return false;
  }
  try {
    localStorage.setItem(KEY,JSON.stringify(next));
    data = next;
    initialReadFailed = false;
    storageOK = true;
    notice("Guardado en este navegador.");
    return true;
  } catch {
    storageOK = false;
    notice("No se pudo guardar. Exportá un backup antes de cerrar.");
    return false;
  }
}
function notice(s){document.getElementById("notice").textContent=s}
function el(tag,txt,cls){const n=document.createElement(tag);if(txt!==undefined&&txt!==null)n.textContent=String(txt);if(cls)n.className=cls;return n}
function add(p,...nodes){p.append(...nodes);return p}
function card(title){return add(el("section",null,"card"),el("h2",title))}
function btn(txt,fn,cls){const b=el("button",txt,cls);b.type="button";b.addEventListener("click",fn);return b}
function field(form,label,key,value,type="text",opts=[]){const l=el("label",label),x=el(type==="select"?"select":type==="textarea"?"textarea":"input");if(type==="select")opts.forEach(o=>{const item=el("option",o);item.value=o;x.append(item)});else if(type!=="textarea")x.type=type;x.name=key;x.value=value??"";l.append(x);form.append(l);return x}
function form(parent,submit,fn){const f=el("form"),b=el("button",submit,"primary");b.type="submit";f.addEventListener("submit",e=>{e.preventDefault();if(fn(Object.fromEntries(new FormData(f)))!==false)render()});parent.append(f);return {f,finish:()=>f.append(b)}}
function dateAt(i){const d=new Date(START+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+i);return d.toISOString().slice(0,10)}
function today(){const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")}
const phases=[["2026-12-14","Base / adaptation",4],["2027-01-11","Base building",5],["2027-02-01","Bike base",6],["2027-03-01","Bike build",7],["2027-04-01","GFNY preparation",9],["2027-05-03","Taper / race",5],["2027-05-17","Recovery",3],["2027-06-01","Run base",5],["2027-07-01","Run build",6],["2027-08-01","Trail build",7],["2027-09-01","Trail build",8],["2027-10-01","Trail specific",9],["2027-11-01","Stage race preparation",10],["2027-12-01","Taper / provisional race",4]];
const first=[[35,45,25,30,0,70,25],[35,50,25,30,0,80,25],[35,55,30,35,0,90,30],[30,40,20,25,0,60,20]];
const dayNames=["Lunes","Martes","Miércoles","Jueves","Viernes","Sábado","Domingo"];
function phase(d){return phases.filter(p=>p[0]<=d).at(-1)||phases[0]}
const DAY = 86400000;
function weekFor(date) {
  return Math.floor((Date.parse(date) - Date.parse(START)) / 604800000);
}
function tripOn(date) {
  const priority = {Rest:0, Limited:1, Moderate:2};
  return data.trips.filter(trip => trip.start && trip.end && trip.start <= date && date <= trip.end)
    .sort((a,b) => priority[a.availability] - priority[b.availability])[0];
}
function session(date) {
  const w = weekFor(date);
  const i = (new Date(date).getUTCDay()+6)%7;
  const trip = tripOn(date);
  const custom = data.overrides[date];
  const trail = date >= "2027-06-01";
  const types = trail
    ? ["Strength A","Easy run / walk","Easy ride","Strength B","Rest","Long hike / trail","Easy run / walk"]
    : ["Strength A","Easy ride","Run / walk","Strength B","Rest","Long ride","Easy run / walk"];
  const weights = trail ? [.12,.14,.12,.10,0,.37,.15] : [.12,.15,.10,.10,0,.43,.10];
  let minutes = 0;
  let type = "Rest";
  const inSeason = date >= START && date <= "2027-12-31";
  if (inSeason) {
    const factor = (w+1)%4===0 ? .72 : 1;
    minutes = w < first.length ? first[w][i] : Math.round(phase(date)[2]*60*weights[i]*factor/5)*5;
    type = minutes ? types[i] : "Rest";
    if (date === "2027-05-16") {
      type = "GFNY — race day";
      minutes = 0;
    }
  }
  if (custom) ({type,minutes} = custom);
  const original = {type,minutes};
  if (trip && (!custom || custom.travel) && (minutes || type === "GFNY — race day")) {
    const limits = {Rest:0,Limited:20,Moderate:40};
    minutes = Math.min(minutes,limits[trip.availability],[20,25,25,20,0,40,25][i]);
    type = minutes ? ["Bodyweight strength","Walk","Easy run / walk","Bodyweight strength","Rest","Hike / walk","Easy run / walk"][i] : "Rest";
  }
  return {date,day:dayNames[i],type,minutes,trip,original,custom};
}
function plan(w) {
  return Array.from({length:7},(_,index)=>session(dateAt(w*7+index)));
}
function metric(label,value){return add(el("div",null,"card"),el("small",label),el("div",value,"metric"))}
function open(name){tab=name;render();window.scrollTo(0,0);document.querySelector("#nav [aria-current=page]")?.focus({preventScroll:true})}
const sections=[
  ["Home","Hoy","◉"],["Training","Plan","▦"],["Fuel","Nutrición","◇"],
  ["Recovery","Descanso","☾"],["Progress","Progreso","↗"],["Admin","Ajustes","⚙"]
];
function render(){const nav=document.getElementById("nav");nav.replaceChildren(...sections.map(([name,label,icon])=>{
  const button=btn(label,()=>open(name),tab===name?"active":"");
  const symbol=el("span",icon,"nav-icon");
  symbol.setAttribute("aria-hidden","true");
  button.prepend(symbol);
  if(tab===name)button.setAttribute("aria-current","page");
  return button;
}));const app=document.getElementById("app");app.replaceChildren();if(!storageOK)app.append(el("p","El almacenamiento local no está disponible. Exportá antes de salir.","warn"));({Home:home,Training:training,Fuel:fuel,Recovery:recovery,Progress:progress,Admin:admin}[tab])(app)}
function dateLabel(date, options={dateStyle:"full"}) {
  return new Intl.DateTimeFormat("es",{...options,timeZone:"UTC"}).format(new Date(date+"T12:00:00Z"));
}
function showDay(date, log=false) {
  selected=date;
  month=date.slice(0,7);
  week=weekFor(date);
  open("Training");
  if (log) document.querySelector("#workout-date").focus();
}
function duration(minutes) {
  return minutes ? minutes+" min" : "Sin duración prevista";
}
function home(app) {
  const date=today(), sessionToday=session(date), p=phase(date);
  const c=el("section",null,"card hero");
  c.append(el("small",dateLabel(date)),el("h2",sessionToday.type),el("p",duration(sessionToday.minutes)),
    btn("Registrar sesión",()=>showDay(date,true)),btn("Ver calendario",()=>showDay(date)));
  if(sessionToday.trip)c.append(el("p","Disponibilidad de viaje: "+sessionToday.trip.availability));
  app.append(c);
  const w=plan(weekFor(date));
  const actual=data.logs.filter(log=>weekFor(log.date)===weekFor(date));
  app.append(add(el("div",null,"grid"),
    metric("Plan esta semana",w.reduce((sum,s)=>sum+s.minutes,0)+" min"),
    metric("Registrado esta semana",actual.reduce((sum,s)=>sum+s.minutes,0)+" min")));
  const season=card("Temporada");
  season.append(el("strong",p[1]),el("p","GFNY · 16 mayo 2027"),el("p","El Cruce · diciembre, fecha provisional."));
  const roadmap=add(el("details"),el("summary","Ver fases del plan"));
  phases.forEach(p=>roadmap.append(add(el("div",null,"session"),el("strong",p[0]+" · "+p[1]),el("small",p[2]+" h/semana orientativas"))));
  app.append(add(season,roadmap));
}
function moveMonth(offset) {
  const date=new Date(month+"-01T12:00:00Z");
  date.setUTCMonth(date.getUTCMonth()+offset);
  month=date.toISOString().slice(0,7);
  selected=month+"-01";
  week=weekFor(selected);
  render();
  document.querySelector(offset<0?"#prev-month":"#next-month").focus();
}
function calendar() {
  const c=card("Calendario");
  const start=month+"-01", first=new Date(start+"T12:00:00Z");
  const previous=btn("‹",()=>moveMonth(-1));
  previous.id="prev-month";
  previous.setAttribute("aria-label","Mes anterior");
  const next=btn("›",()=>moveMonth(1));
  next.id="next-month";
  next.setAttribute("aria-label","Mes siguiente");
  c.append(add(el("div",null,"row"),previous,el("strong",dateLabel(start,{month:"long",year:"numeric"})),next));
  const grid=el("div",null,"calendar");
  ["L","M","X","J","V","S","D"].forEach(day=>grid.append(el("small",day)));
  const offset=(first.getUTCDay()+6)%7;
  for(let i=0;i<offset;i++)grid.append(el("span"));
  for(let i=0;i<31;i++){
    const date=new Date(first.getTime()+i*DAY).toISOString().slice(0,10);
    if(!date.startsWith(month))break;
    const s=session(date), logged=data.logs.some(log=>log.date===date);
    const button=btn(i+1,()=>{
      selected=date;
      week=weekFor(date);
      render();
      document.getElementById("day-"+date).focus();
    },(date===selected?"active ":"")+(date===today()?"today":""));
    button.id="day-"+date;
    button.setAttribute("aria-pressed",String(date===selected));
    button.setAttribute("aria-label",dateLabel(date)+" · "+s.type+(s.trip?" · Viaje":"")+(logged?" · Registrado":""));
    if(s.minutes || s.trip || logged || s.type!=="Rest")button.append(el("span",null,"dot"));
    grid.append(button);
  }
  c.append(grid,btn("Volver a hoy",()=>showDay(today())));
  return c;
}
function editSession(s) {
  const editor=add(el("details"),el("summary","Editar sesión del plan"));
  const {f,finish}=form(editor,"Guardar cambios",v=>{
    if(!v.type.trim()){notice("Ingresá una actividad.");return false;}
    data.overrides[s.date]={type:v.type.trim(),minutes:Number(v.minutes),travel:v.travel==="on"};
    save();
  });
  field(f,"Actividad planificada","type",s.original.type).required=true;
  const minutes=field(f,"Minutos planificados","minutes",s.original.minutes,"number");
  minutes.min=0;
  minutes.max=1440;
  minutes.required=true;
  const adapt=field(f,"Adaptar durante viajes","travel","","checkbox");
  adapt.value="on";
  adapt.checked=s.custom?.travel??true;
  finish();
  if(s.custom)editor.append(btn("Restaurar plan original",()=>{delete data.overrides[s.date];save();render()}));
  return editor;
}
function training(app) {
  app.append(calendar());
  const s=session(selected), daily=card(dateLabel(selected));
  daily.append(el("strong",s.type),el("p",duration(s.minutes)));
  if(s.trip)daily.append(el("p","Viaje · "+s.trip.availability,"warn"));
  const check=add(el("label"),el("input"),document.createTextNode(" Marcar como completada"));
  check.firstChild.type="checkbox";
  check.firstChild.checked=!!data.checks[s.date];
  check.firstChild.onchange=()=>{data.checks[s.date]=check.firstChild.checked;save()};
  daily.append(check,editSession(s));
  const dailyLogs=data.logs.filter(log=>log.date===s.date);
  dailyLogs.forEach(log=>daily.append(el("p",log.type+" · "+duration(log.minutes),"session")));
  app.append(daily);
  const w=plan(week), weekly=card("Semana del "+dateLabel(w[0].date,{day:"numeric",month:"short"}));
  const planned=w.reduce((sum,item)=>sum+item.minutes,0);
  const actual=data.logs.filter(log=>weekFor(log.date)===week).reduce((sum,log)=>sum+log.minutes,0);
  weekly.append(el("p",planned+" min planificados · "+actual+" min registrados","muted"));
  w.forEach(item=>weekly.append(add(el("div",null,"session"),btn(item.day,()=>{
    selected=item.date;month=item.date.slice(0,7);render();document.getElementById("day-"+selected).focus();
  }),el("p",item.type+" · "+duration(item.minutes)+(item.trip?" · Viaje":"")+(data.checks[item.date]?" · Completada":"")))));
  app.append(weekly);
  const log=card("Registrar entrenamiento"),{f,finish}=form(log,"Guardar sesión",v=>{
    data.logs.push({id:crypto.randomUUID?.()??String(Date.now())+Math.random(),date:v.date,type:v.type,minutes:Number(v.minutes),rpe:Number(v.rpe),distance:Number(v.distance)});
    selected=v.date;month=v.date.slice(0,7);week=weekFor(v.date);save();
  });
  const date=field(f,"Fecha","date",selected,"date");
  date.required=true;
  date.id="workout-date";
  field(f,"Actividad","type","Easy ride","select",["Easy ride","Long ride","Run / walk","Trail / hike","Strength","Other"]);
  const min=field(f,"Minutos","minutes","","number");min.min=1;min.max=1440;min.required=true;
  const r=field(f,"RPE (1–10)","rpe","","number");r.min=1;r.max=10;
  const d=field(f,"Distancia km (opcional)","distance","","number");d.min=0;d.step=".1";
  finish();app.append(log);
  const gym=card("Strength routines");gym.append(el("h3","A · 2 sets to start"),el("p","Squat 6–8 · Romanian deadlift 8 · Bulgarian split squat 8/side · calf raises 12 · plank 30s."),el("h3","B · 2 sets to start"),el("p","Leg press 8 · step-ups 8/side · slow step-downs 6/side · hip thrust 10 · seated calf raises 12 · side plank 30s."),el("small","Moderate load, controlled technique; leave 2–3 reps in reserve. Easy running: alternate jogging and walking, use the talk test."));app.append(gym)}
function fuel(app){const c=card("Fuel & hydration");c.append(el("p","Comé suficiente para entrenar y recuperar. Probá el combustible en sesiones largas antes de la carrera. No hay metas personalizadas de calorías sin evaluación."));const {f,finish}=form(c,"Guardar nota",v=>{data.nutrition.push({date:v.date,carbs:v.carbs,water:v.water,note:v.note});save()});field(f,"Fecha","date",today(),"date").required=true;field(f,"Carbohidratos durante la sesión (g)","carbs","","number").min=0;field(f,"Líquidos durante la sesión (ml)","water","","number").min=0;field(f,"Tolerancia / nota","note","","textarea");finish();app.append(c);const h=card("Registro");data.nutrition.slice(-7).reverse().forEach(x=>h.append(el("p",x.date+" · "+(x.carbs||"—")+" g · "+(x.water||"—")+" ml · "+(x.note||""))));app.append(h)}
function recovery(app){const c=card("Recovery check-in");c.append(el("p","Registro opcional. No ingresar información médica sensible en esta versión compartida de GitHub Pages.","warn"));const {f,finish}=form(c,"Guardar check-in",v=>{data.recovery.push(v);save()});field(f,"Fecha","date",today(),"date").required=true;field(f,"Energía","energy","Normal","select",["Baja","Normal","Alta"]);field(f,"Fatiga","fatigue","Normal","select",["Baja","Normal","Alta"]);field(f,"Sueño (percepción)","sleep","Normal","select",["Malo","Normal","Bueno"]);finish();app.append(c);const h=card("Últimos check-ins");data.recovery.slice(-7).reverse().forEach(x=>h.append(el("p",x.date+" · energía "+x.energy+" · fatiga "+x.fatigue+" · sueño "+x.sleep)));app.append(h)}
function progress(app){const g=el("div",null,"grid");g.append(metric("Horas registradas",(data.logs.reduce((a,x)=>a+(Number(x.minutes)||0),0)/60).toFixed(1)),metric("Sesiones",data.logs.length));app.append(g);const c=card("Weekly volume");const sums={};data.logs.forEach(l=>{const d=new Date(l.date+"T12:00:00Z");if(!Number.isFinite(d.getTime()))return;d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);const k=d.toISOString().slice(0,10);sums[k]=(sums[k]||0)+Number(l.minutes||0)});const values=Object.entries(sums).sort().slice(-12),max=Math.max(1,...values.map(x=>x[1]));values.forEach(([d,m])=>c.append(el("small",d+" · "+(m/60).toFixed(1)+" h"),add(el("div",null,"bar"),Object.assign(el("div"),{style:"width:"+Math.min(100,m/max*100)+"%"}))));if(!values.length)c.append(el("p","Todavía no hay sesiones."));app.append(c);const h=card("Workout history");data.logs.slice().reverse().forEach(x=>h.append(add(el("div",null,"session"),add(el("div",null,"row"),el("strong",x.date+" · "+x.type+" · "+x.minutes+" min"),btn("Eliminar",()=>{if(confirm("¿Eliminar esta sesión?")){data.logs=data.logs.filter(y=>y.id!==x.id);save();render()}})))));app.append(h)}
function admin(app){const p=card("Athlete profile");const {f,finish}=form(p,"Guardar perfil",v=>{data.profile={...data.profile,...v};save()});field(f,"Nombre (opcional)","name",data.profile.name);field(f,"Edad (opcional)","age",data.profile.age,"number");field(f,"Base / ciudad","base",data.profile.base);field(f,"Horas habituales disponibles","hours",data.profile.hours,"number");field(f,"Objetivo","goal",data.profile.goal,"select",["finish","competitive"]);field(f,"Experiencia running","run",data.profile.run,"textarea");field(f,"Experiencia ciclismo","bike",data.profile.bike,"textarea");finish();p.append(el("small","El perfil es informativo; las cargas son orientativas y no se recalibran automáticamente."));app.append(p);const t=card("Viajes");
  t.append(el("p","En viajes superpuestos se aplica la disponibilidad más restrictiva. Los viajes sin ambas fechas quedan como pendientes."));
  data.trips.forEach((trip,index)=>{
    const details=add(el("details",null,"session"),el("summary",(trip.label||"Viaje")+" · "+(trip.start||"Pendiente")+" — "+(trip.end||"Pendiente")));
    tripForm(details,trip,index);
    details.append(btn("Eliminar viaje",()=>{
      if(confirm("¿Eliminar este viaje?")){data.trips.splice(index,1);save();render();}
    }));
    t.append(details);
  });
  tripForm(t,{label:"",start:"",end:"",availability:"Limited"},null);
  app.append(t);
  const g=card("Admin & Gear");["GFNY registration","El Cruce lottery / registration","Confirm race dates and rules","Bike tune-up","Trail shoes","Hydration vest","Race nutrition practice","Travel and accommodation","Review readiness with coach"].forEach(k=>{const l=el("label"),x=el("input");x.type="checkbox";x.checked=!!data.gear[k];x.onchange=()=>{data.gear[k]=x.checked;save()};l.append(x,document.createTextNode(" "+k));g.append(l)});app.append(g);const b=card("Data & backups");b.append(el("p","El código es público. Los registros quedan en este navegador, sin autenticación ni sincronización. Las otras apps del mismo dominio pueden acceder a localStorage; no guardes datos sensibles. Para privacidad real, usar un origen separado y almacenamiento autenticado.","warn"),btn("Exportar JSON",()=>{const a=el("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));a.download="endurance-backup.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}));const file=el("input");file.type="file";file.accept=".json,application/json";file.setAttribute("aria-label","Importar backup");file.onchange=async()=>{try{if(!file.files.length)return;const next=normalize(JSON.parse(await file.files[0].text()));if(confirm("¿Reemplazar los registros locales con este backup?")){if(save(next))render()}}catch(e){notice("No se pudo importar: "+e.message)}finally{file.value=""}};b.append(el("label","Importar backup (reemplaza datos locales)"),file);app.append(b)}
function tripForm(parent,trip,index) {
  const {f,finish}=form(parent,index===null?"Agregar viaje":"Guardar viaje",v=>{
    if(!validTrip(v)){notice("Revisá las fechas del viaje.");return false;}
    if(index===null)data.trips.push(v);
    else data.trips[index]=v;
    save();
  });
  field(f,"Nombre del viaje","label",trip.label);
  field(f,"Inicio del viaje","start",trip.start,"date");
  field(f,"Fin del viaje","end",trip.end,"date");
  field(f,"Disponibilidad","availability",trip.availability,"select",availabilityOptions());
  finish();
}
try{const raw=localStorage.getItem(KEY);if(raw)data=normalize(JSON.parse(raw))}catch(e){storageOK=false;initialReadFailed=true}
try{render()}catch(e){document.getElementById("app").replaceChildren(el("p","Error al iniciar la app: "+e.message,"warn"))}

if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
  navigator.serviceWorker.register("./sw.js").catch(error => console.warn("Offline setup failed",error));
}

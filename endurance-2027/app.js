
"use strict";
const KEY="endurance-2027:v1", START="2026-12-14";
const defaults=()=>({version:3,schedule:{},overrides:{},profile:{name:"",age:"",base:"",hours:"7",goal:"finish",run:"",bike:""},trips:[],logs:[],checks:{},recovery:[],nutrition:[],gear:{},notes:"",raceDeadlines:{}});
let data=defaults(), storageOK=true, initialReadFailed=false, tab="Home", week=weekFor(today()), selected=today(), month=today().slice(0,7);
let planMode="weekly", progressWeek=weekFor(today());
const reviewOptions = {date:today(),name:false,age:false,base:false,context:true,experience:false,travel:false,actual:false};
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
let cloud = null;
let cloudError = "";
const cloudConfigured = globalThis.ENDURANCE_CLOUD !== null && globalThis.ENDURANCE_CLOUD !== undefined;

function legacyId(entry) {
  const canonical = JSON.stringify(Object.entries(entry).filter(([key]) => key !== "id").sort(([a],[b]) => a.localeCompare(b,"en")));
  let hash = 14695981039346656037n;
  for (const char of canonical) hash = BigInt.asUintN(64,(hash ^ BigInt(char.codePointAt(0))) * 1099511628211n);
  return hash.toString(16);
}
function validStrengthSet(set) {
  return record(set) && typeof set.exercise === "string" && /^[a-z0-9_-]{1,48}$/.test(set.exercise)
    && Number.isFinite(set.kg) && set.kg >= 0 && set.kg <= 1000
    && Number.isInteger(set.sets) && set.sets >= 1 && set.sets <= 30
    && Number.isInteger(set.reps) && set.reps >= 1 && set.reps <= 300;
}
function normalize(d) {
  if (!record(d) || ![1,2,3].includes(d.version) || !record(d.profile)) throw Error("Backup incompatible");
  const clean = defaults();
  for (const key of Object.keys(clean.profile)) {
    const value = d.profile[key];
    if (typeof value === "string" || (key === "hours" && Number.isFinite(value))) clean.profile[key] = String(value);
  }
  const validators = {
    trips: validTrip,
    logs: log => record(log) && validDate(log.date) && typeof log.type === "string"
      && validMinutes(log.minutes,1) && (typeof log.id === "string" || Number.isFinite(log.id))
      && (log.elevation === undefined || (Number.isFinite(log.elevation) && log.elevation >= 0 && log.elevation <= 30000))
      && (log.strength === undefined || (Array.isArray(log.strength) && log.strength.length <= 30 && log.strength.every(validStrengthSet))),
    recovery: entry => record(entry) && validDate(entry.date)
      && ["energy","fatigue","sleep"].every(key => typeof entry[key] === "string"),
    nutrition: entry => record(entry) && validDate(entry.date)
      && ["carbs","water","note"].every(key => typeof entry[key] === "string")
  };
  for (const [key, validate] of Object.entries(validators)) {
    if (d[key] === undefined) continue;
    if (!Array.isArray(d[key]) || !d[key].every(validate)) throw Error("Registros inválidos: " + key);
    const ids = new Set();
    const counts = new Map();
    clean[key] = d[key].map(entry => {
      let id = entry.id === undefined ? "" : String(entry.id);
      if (d.version < 3 && (!id || ids.has(id))) {
        const hash = legacyId(entry);
        const count = (counts.get(hash) ?? 0) + 1;
        counts.set(hash,count);
        id = "legacy-" + hash + "-" + count;
      }
      if (!id || ids.has(id)) throw Error("Identificadores inválidos: " + key);
      ids.add(id);
      if (key === "logs") {
        const log = {...entry,id,archived:!!entry.archived,rpe:Number(entry.rpe)||0,distance:Number(entry.distance)||0};
        if (!log.strength?.length) delete log.strength;
        return log;
      }
      return {...entry,id};
    });
  }
  for (const key of ["checks","gear","overrides","schedule"]) {
    if (d[key] === undefined) continue;
    if (!record(d[key])) throw Error("Configuración inválida: " + key);
    const entries = Object.entries(d[key]);
    const validEntry = ([date,value]) => ["overrides","schedule"].includes(key)
      ? validDate(date) && record(value) && typeof value.type === "string" && value.type.trim()
        && validMinutes(value.minutes) && (key === "schedule" || typeof value.travel === "boolean")
      : typeof value === "boolean" && (key !== "checks" || validDate(date));
    if (!entries.every(validEntry)) throw Error("Configuración inválida: " + key);
    clean[key] = Object.fromEntries(entries);
  }
  if (d.raceDeadlines !== undefined) {
    if (!record(d.raceDeadlines) || !Object.entries(d.raceDeadlines).every(([id,date])=>raceTasks.some(task=>task.id===id) && validDate(date))) {
      throw Error("Fechas límite inválidas");
    }
    clean.raceDeadlines = {...d.raceDeadlines};
  }
  if(d.schedule === undefined) clean.schedule = generateSchedule(legacySession);
  clean.notes = typeof d.notes === "string" ? d.notes : "";
  return clean;
}
function save(next = data) {
  if (cloudConfigured) {
    if (!cloud?.save(next)) {
      notice("No se pudo guardar. Exportá los cambios antes de cerrar.");
      return false;
    }
    data = next;
    notice("Guardado en este dispositivo.");
    return true;
  }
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
// Used only to reconstruct the baseline from v1/v2 backups that predate stored schedules.
const legacyPhases=[["2026-12-14","Base / adaptation",4],["2027-01-11","Base building",5],["2027-02-01","Bike base",6],["2027-03-01","Bike build",7],["2027-04-01","GFNY preparation",9],["2027-05-03","Taper / race",5],["2027-05-17","Recovery",3],["2027-06-01","Run base",5],["2027-07-01","Run build",6],["2027-08-01","Trail build",7],["2027-09-01","Trail build",8],["2027-10-01","Trail specific",9],["2027-11-01","Stage race preparation",10],["2027-12-01","Taper / provisional race",4]];
const first=[[35,45,25,30,0,70,25],[35,50,25,30,0,80,25],[35,55,30,35,0,90,30],[30,40,20,25,0,60,20]];
const dayNames=["Lunes","Martes","Miércoles","Jueves","Viernes","Sábado","Domingo"];
function legacyPhase(d){return legacyPhases.filter(p=>p[0]<=d).at(-1)||legacyPhases[0]}
const DAY = 86400000;
function weekFor(date) {
  return Math.floor((Date.parse(date) - Date.parse(START)) / 604800000);
}
function tripOn(date) {
  const priority = {Rest:0, Limited:1, Moderate:2};
  return data.trips.filter(trip => trip.start && trip.end && trip.start <= date && date <= trip.end)
    .sort((a,b) => priority[a.availability] - priority[b.availability])[0];
}
function legacySession(date) {
  const w = weekFor(date);
  const i = (new Date(date).getUTCDay()+6)%7;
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
    minutes = w < first.length ? first[w][i] : Math.round(legacyPhase(date)[2]*60*weights[i]*factor/5)*5;
    type = minutes ? types[i] : "Rest";
    if (date === "2027-05-16") {
      type = "GFNY — race day";
      minutes = 0;
    }
  }
  return {type,minutes};
}
function generateSchedule(prescription=Coaching.reference) {
  const days = (Date.parse("2027-12-31")-Date.parse(START))/DAY+1;
  return Object.fromEntries(Array.from({length:days},(_,index)=>{
    const date=dateAt(index);
    return [date,prescription(date)];
  }));
}
function session(date) {
  const i = (new Date(date).getUTCDay()+6)%7;
  const trip = tripOn(date);
  const custom = data.overrides[date];
  let {type,minutes} = custom ?? data.schedule[date] ?? {type:"Rest",minutes:0};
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
const iconPaths = {
  Home:"M2 12h5l3-7 4 14 3-7h5",
  Training:"M7 3v4m10-4v4M4 10h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z",
  Progress:"M5 20v-5m7 5V9m7 11V4",
  Guide:"M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14",
  Admin:"M4 6h5m4 0h7M4 12h10m4 0h2M4 18h3m4 0h9M9 4v4m5 2v4m-7 2v4",
  Next:"m9 6 6 6-6 6",
  Previous:"m15 6-6 6 6 6",
  Check:"m5 12 4 4L19 6",
  Clock:"M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
};
function icon(name) {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace,"svg");
  svg.setAttribute("viewBox","0 0 24 24");
  svg.setAttribute("aria-hidden","true");
  svg.setAttribute("class","icon");
  const path = document.createElementNS(namespace,"path");
  path.setAttribute("d",iconPaths[name]);
  svg.append(path);
  return svg;
}
function iconButton(label,name,action,cls) {
  const button = btn(label,action,cls);
  button.prepend(icon(name));
  return button;
}
function open(name) {
  const changed = tab !== name;
  tab = name;
  render();
  window.scrollTo(0,0);
  document.querySelector("#nav [aria-current=page]")?.focus({preventScroll:true});
  if (changed && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    document.getElementById("app").animate(
      [{opacity:.6,transform:"translateY(5px)"},{opacity:1,transform:"translateY(0)"}],
      {duration:180,easing:"ease-out"}
    );
  }
}
const sections=[
  ["Home","Today"],["Training","Plan"],["Progress","Progress"],["Guide","Guide"],["Admin","More"]
];
function render() {
  const nav = document.getElementById("nav");
  nav.replaceChildren(...sections.map(([name,label])=>{
    const button = iconButton(label,name,()=>open(name));
    if(tab===name) button.setAttribute("aria-current","page");
    return button;
  }));
  const app = document.getElementById("app");
  app.replaceChildren();
  if(cloudConfigured && !cloud?.status().hasData) {
    app.append(accountCard());
    updateSyncStatus();
    return;
  }
  if(!storageOK) app.append(el("p","El almacenamiento local no está disponible. Exportá antes de salir.","warn"));
  const views = {Home:home,Training:training,Progress:progress,Guide:guide,Admin:admin};
  views[tab](app);
  updateSyncStatus();
}
function viewHeading(title,context) {
  const heading = el("div",null,"view-heading");
  if (context) heading.append(el("p",context,"caption"));
  heading.append(el("h2",title));
  return heading;
}
function activityName(value) {
  return Coaching.prescribe({type:value,minutes:0}).name;
}
function dateLabel(date, options={dateStyle:"full"}) {
  return new Intl.DateTimeFormat("es",{...options,timeZone:"UTC"}).format(new Date(date+"T12:00:00Z"));
}
function setSelectedDate(date) {
  selected = date;
  month = date.slice(0,7);
  week = weekFor(date);
}
function showPlan(mode,date=today()) {
  setSelectedDate(date);
  planMode = mode;
  open("Training");
}
function duration(minutes) {
  return minutes ? minutes+" min" : "Sin duración prevista";
}
function trainingLoad(planned, actual) {
  const total = el("div",null,"load-totals");
  for (const [value,label] of [[actual,"Registrados"],[planned,"Planificados"]]) {
    total.append(add(el("div"),el("strong",value),el("span"," min"),el("small",label)));
  }
  const gauge = el("progress",null,"load-track");
  gauge.max = Math.max(planned,actual,1);
  gauge.value = actual;
  gauge.setAttribute("aria-label",actual+" minutos registrados de "+planned+" planificados");
  return add(el("div",null,"training-load"),total,gauge);
}
function home(app) {
  const date = today();
  const next = session(date);
  const tomorrow = session(Coaching.plusDays(date,1));
  const phase = Coaching.phase(date);
  app.append(viewHeading("Today",dateLabel(date)),workout(next));
  if (date < START) {
    app.append(add(el("p",null,"season-notice"),document.createTextNode("El plan de referencia empieza el "),
      el("strong",dateLabel(START,{day:"numeric",month:"long"})),document.createTextNode(".")));
  }
  const context = card("Dónde encaja");
  context.append(el("p",blockName(phase),"coach-label"),
    el("p",phase.objective),btn("Ver bloque anual",()=>showPlan("annual",date),"quiet"));
  const preview = card("Mañana");
  preview.classList.add("tomorrow-card");
  const prescription = Coaching.prescribe(tomorrow);
  preview.append(sportBadge(prescription.sport),
    el("p",prescription.name+" · "+prescription.durationLabel,"coach-label"),
    btn("Ver el entrenamiento de mañana",()=>showPlan("daily",tomorrow.date),"quiet"));
  app.append(add(el("div",null,"coach-columns"),context,preview));
}
function sportBadge(sport) {
  return el("span",Coaching.sports[sport].label,"sport-badge sport-"+sport);
}
function disclosure(title,cls) {
  return add(el("details",null,cls),el("summary",title));
}
function workout(s,{expanded=false}={}) {
  const prescription = Coaching.prescribe(s);
  const panel = el("section",null,"card coach-workout sport-"+prescription.sport);
  panel.append(add(el("div",null,"workout-meta"),sportBadge(prescription.sport),
    add(el("span",null,"workout-duration"),icon("Clock"),document.createTextNode(prescription.durationLabel))));
  panel.append(el("h2",prescription.name),el("p",prescription.goal,"workout-objective"));
  panel.append(add(el("div",null,"workout-facts"),
    add(el("div"),el("small","Intensidad"),el("strong",prescription.effort)),
    add(el("div"),el("small","Dónde"),el("strong",prescription.place))));
  if (s.trip) panel.append(el("p","Viaje · "+s.trip.availability,"warn"));
  const instructions = disclosure("Cómo hacerlo","workout-execution");
  instructions.open = expanded;
  const steps = el("ol",null,"workout-steps");
  for (const phase of prescription.parts) {
    steps.append(add(el("li"),add(el("div",null,"step-heading"),el("strong",phase.label),
      phase.minutes ? el("span",phase.minutes+" min") : el("span")),
    el("p",phase.text)));
  }
  instructions.append(steps);
  if (prescription.exercises.length) {
    const grid = el("div",null,"exercise-grid");
    prescription.exercises.forEach(exercise=>grid.append(exerciseCard(exercise)));
    instructions.append(grid);
  }
  panel.append(instructions);
  const nutrients = Coaching.fuel(prescription.sport,s.minutes,prescription.key==="race");
  const support = disclosure("Nutrición y recuperación","workout-support");
  support.append(el("h3",nutrients.title),el("p",nutrients.text),el("h3","Recuperación"),
    el("p",Coaching.recovery(prescription.sport,s.minutes)));
  support.append(nutritionForm(s.date),recoveryForm(s.date));
  panel.append(support);
  const check = add(el("label",null,"completion"),el("input"),document.createTextNode("Marcar como completada"));
  check.firstChild.type = "checkbox";
  check.firstChild.checked = !!data.checks[s.date];
  check.firstChild.onchange = ()=>{
    data.checks[s.date] = check.firstChild.checked;
    save();
    if (tab === "Training") document.querySelector(".calendar-card")?.replaceWith(calendar());
  };
  panel.append(check,workoutLog(s,prescription));
  const dailyLogs = activeLogs().filter(log=>log.date===s.date);
  if (dailyLogs.length) {
    const list = add(el("div",null,"day-logs"),el("h3","Registrado"));
    dailyLogs.forEach(log=>list.append(add(el("p"),icon("Check"),el("span",activityName(log.type)+" · "+duration(log.minutes)))));
    panel.append(list);
  }
  return panel;
}
function exerciseDiagram(exercise) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns,"svg");
  svg.setAttribute("viewBox","0 0 145 65");
  svg.setAttribute("role","img");
  svg.setAttribute("aria-label",exercise.name+" · posición inicial y final, de izquierda a derecha");
  exercise.poses.forEach((pose,index)=>{
    const [headX,headY,shoulderX,shoulderY,hipX,hipY,kneeX,kneeY,footX,footY,elbowX,elbowY,handX,handY] = pose;
    const group = document.createElementNS(ns,"g");
    group.setAttribute("transform","translate("+(index*82)+",0)");
    const head = document.createElementNS(ns,"circle");
    head.setAttribute("cx",headX);
    head.setAttribute("cy",headY);
    head.setAttribute("r","4");
    const body = document.createElementNS(ns,"path");
    body.setAttribute("d","M"+shoulderX+" "+shoulderY+"L"+hipX+" "+hipY+" "+kneeX+" "+kneeY+" "+footX+" "+footY
      +"M"+shoulderX+" "+shoulderY+"L"+elbowX+" "+elbowY+" "+handX+" "+handY+(exercise.extra?.[index]??""));
    group.append(head,body);
    svg.append(group);
  });
  const arrow = document.createElementNS(ns,"path");
  arrow.setAttribute("d","M61 31h16m-5-5 5 5-5 5");
  svg.append(arrow);
  return svg;
}
function exerciseCard(exercise) {
  const reps = exercise.reps+(exercise.unit?" "+exercise.unit:" reps")+(exercise.side?" por lado":"");
  const box = el("article",null,"exercise-card");
  box.append(exerciseDiagram(exercise),el("h3",exercise.name),
    el("p",exercise.sets+" × "+reps+" · "+exercise.rest+" s de descanso","exercise-sets"),el("p",exercise.cue));
  if (exercise.id) {
    const last = activeLogs().slice().sort((a,b)=>b.date.localeCompare(a.date))
      .flatMap(log=>(log.strength??[]).map(set=>({...set,date:log.date}))).find(set=>set.exercise===exercise.id);
    if (last) box.append(el("small","Último registro: "+last.kg+" kg · "+last.sets+" × "+last.reps));
  }
  return box;
}
function workoutLog(s,prescription) {
  const details = disclosure("Registrar sesión","workout-log");
  const choices = [...new Set([s.type==="Rest"?"Other":s.type,"Easy Ride","Hill Ride","Long Ride","Run / Walk","Hill Run","Long Trail","Strength A","Strength B","Bodyweight Strength","Walk","Mobility","Other"])];
  const {f,finish} = form(details,"Guardar sesión",v=>{
    if (!validDate(v.date) || !validMinutes(Number(v.minutes),1)) return false;
    const log = {id:crypto.randomUUID(),date:v.date,type:v.type,minutes:Number(v.minutes),
      archived:false,rpe:Number(v.rpe)||0,distance:Number(v.distance)||0};
    if (v.elevation !== "") log.elevation = Number(v.elevation);
    const lifts = prescription.exercises.filter(exercise=>v["kg-"+exercise.id] !== undefined && v["kg-"+exercise.id] !== "").map(exercise=>({
      exercise:exercise.id,kg:Number(v["kg-"+exercise.id]),sets:Number(v["sets-"+exercise.id]),reps:Number(v["reps-"+exercise.id])
    }));
    if (!lifts.every(validStrengthSet)) {
      notice("Revisá las cargas, las series y las repeticiones.");
      return false;
    }
    if (lifts.length && Coaching.discipline(v.type)==="strength") log.strength = lifts;
    data.logs.push(log);
    if(v.done==="on" && v.date===s.date) data.checks[s.date] = true;
    save();
  });
  field(f,"Fecha","date",s.date,"date").required = true;
  const activity = field(f,"Actividad","type",choices[0],"select",choices);
  for (const option of activity.options) option.textContent = activityName(option.value);
  const entry = (label,key,value,min,max,step="1")=>{
    const input = field(f,label,key,value,"number");
    Object.assign(input,{min,max,step});
    return input;
  };
  entry("Minutos","minutes",s.minutes||"",1,1440).required = true;
  entry("RPE (1–10)","rpe","",1,10);
  entry("Distancia km (opcional)","distance","",0,2000,".1");
  entry("Desnivel positivo (m)","elevation","",0,30000);
  if (prescription.exercises.length) {
    const loads = el("fieldset",null,"exercise-loads");
    loads.append(el("legend","Cargas realizadas"),el("small","Usá 0 kg para peso corporal. Dejá la carga vacía para omitir el ejercicio."));
    const group = el("div",null,"load-entry-grid");
    for (const exercise of prescription.exercises) {
      const entryGroup = el("div",null,"exercise-load-row");
      entryGroup.append(el("strong",exercise.name));
      const row = el("div",null,"load-fields");
      const kg = field(row,"Carga en kg","kg-"+exercise.id,"","number");
      Object.assign(kg,{min:0,max:1000,step:".25"});
      const sets = field(row,"Series","sets-"+exercise.id,exercise.sets,"number");
      Object.assign(sets,{min:1,max:30});
      const reps = field(row,exercise.unit?"Segundos":"Reps","reps-"+exercise.id,exercise.reps,"number");
      Object.assign(reps,{min:1,max:300});
      entryGroup.append(row);
      group.append(entryGroup);
    }
    loads.append(group);
    f.append(loads);
    const updateLoads = ()=>{loads.disabled = loads.hidden = Coaching.discipline(activity.value)!=="strength";};
    activity.addEventListener("change",updateLoads);
    updateLoads();
  }
  const done = field(f,"Marcar el entrenamiento del día como completado","done","on","checkbox");
  done.checked = true;
  finish();
  return details;
}
function moveMonth(offset) {
  const date=new Date(month+"-01T12:00:00Z");
  date.setUTCMonth(date.getUTCMonth()+offset);
  month=date.toISOString().slice(0,7);
  selected=month+"-01";
  week=weekFor(selected);
  render();
  const dates = document.querySelector(".plan-calendar");
  if (dates) dates.open = true;
  document.querySelector(offset<0?"#prev-month":"#next-month")?.focus({preventScroll:true});
}
function calendar() {
  const c = card("Calendario");
  c.classList.add("calendar-card");
  const headings = c.firstChild;
  const start = month+"-01", first = new Date(start+"T12:00:00Z");
  const previous = iconButton("","Previous",()=>moveMonth(-1),"icon-button");
  previous.id = "prev-month";
  previous.setAttribute("aria-label","Mes anterior");
  const next = iconButton("","Next",()=>moveMonth(1),"icon-button");
  next.id = "next-month";
  next.setAttribute("aria-label","Mes siguiente");
  const label = el("strong",dateLabel(start,{month:"long",year:"numeric"}));
  label.setAttribute("aria-live","polite");
  const toolbar = add(el("div",null,"calendar-toolbar"),label,add(el("div",null,"calendar-arrows"),previous,next));
  const grid = el("div",null,"calendar");
  ["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"].forEach(day=>grid.append(el("small",day)));
  const logs = new Set(activeLogs().map(log=>log.date));
  const offset = (first.getUTCDay()+6)%7;
  for(let i=0;i<offset;i++) grid.append(el("span"));
  for(let i=0;i<31;i++) {
    const date = new Date(first.getTime()+i*DAY).toISOString().slice(0,10);
    if(!date.startsWith(month)) break;
    const s = session(date), logged = logs.has(date), completed = !!data.checks[date];
    const state = logged || completed ? "done" : s.trip ? "travel" : s.minutes || s.type!=="Rest" ? "planned" : "rest";
    const button = btn(i+1,()=>selectCalendarDay(date),"calendar-day "+state);
    button.id = "day-"+date;
    button.setAttribute("aria-pressed",String(date===selected));
    if(date===today()) button.setAttribute("aria-current","date");
    button.setAttribute("aria-label",dateLabel(date)+" · "+activityName(s.type)
      +(s.trip?" · Viaje":"")+(logged?" · Registrado":completed?" · Completada":""));
    if (state!=="rest") button.append(el("span",null,"dot"));
    grid.append(button);
  }
  const legends = el("div",null,"calendar-legend");
  for (const [state,label] of [["planned","Plan"],["done","Hecho"],["travel","Viaje"]]) {
    legends.append(add(el("span",null,state),el("i",null,"dot"),document.createTextNode(label)));
  }
  c.replaceChildren(add(el("div",null,"card-heading"),headings,btn("Volver a hoy",()=>showPlan("daily"),"quiet")),
    toolbar,grid,legends);
  return c;
}
function selectCalendarDay(date) {
  showPlan("daily",date);
  focusPlanPanel();
}
function focusPlanPanel() {
  const heading = document.querySelector(".plan-panel h2");
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus({preventScroll:true});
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
  app.append(viewHeading("Plan"));
  const levels = el("div",null,"plan-levels");
  levels.setAttribute("role","group");
  levels.setAttribute("aria-label","Nivel del plan");
  for (const [mode,label] of [["annual","Anual"],["weekly","Semanal"],["daily","Diario"]]) {
    const button = btn(label,()=>{
      planMode = mode;
      render();
      document.querySelector(".plan-levels [aria-pressed=true]").focus({preventScroll:true});
    });
    button.setAttribute("aria-pressed",String(planMode===mode));
    levels.append(button);
  }
  const review = btn("Coach Review",()=>{
    planMode = "review";
    render();
    document.getElementById("review-heading").focus({preventScroll:true});
  },"review-entry");
  review.setAttribute("aria-pressed",String(planMode==="review"));
  app.append(add(el("div",null,"plan-tools"),levels,review));
  const panel = el("div",null,"plan-panel");
  if (planMode==="annual") annualPlan(panel);
  else if (planMode==="weekly") weeklyPlan(panel);
  else if (planMode==="review") coachReviewPanel(panel);
  else dailyPlan(panel);
  app.append(panel);
}
function coachReviewPanel(parent) {
  const section = card("Coach Review");
  section.classList.add("review-card");
  section.firstChild.id = "review-heading";
  section.firstChild.tabIndex = -1;
  const days = new Set([...Object.keys(data.schedule),...Object.keys(data.overrides)]).size;
  section.append(el("p",days
    ? "Exportá el plan que ves en la app. Podés compartir un resumen de 6 páginas o las "+days+" sesiones y días de descanso del calendario."
    : "No hay sesiones guardadas para exportar.","muted"));
  const controls = disclosure("Fecha y privacidad","review-options");
  const date = field(controls,"Fecha de revisión","review-date",reviewOptions.date,"date");
  date.required = true;
  date.max = today();
  date.onchange = ()=>{reviewOptions.date = date.value;};
  const options = el("fieldset");
  options.append(el("legend","Información para compartir"));
  for (const [key,label] of [
    ["name","Nombre"],
    ["age","Edad"],
    ["base","Ciudad base"],
    ["context","Objetivo y disponibilidad"],
    ["experience","Experiencia declarada"],
    ["travel","Fechas exactas y nombres de viajes"],
    ["actual","Minutos registrados y evidencia de hitos"]
  ]) {
    const check = field(options,label,key,"on","checkbox");
    check.checked = reviewOptions[key];
    check.onchange = ()=>{reviewOptions[key] = check.checked;};
  }
  controls.append(options,el("p","Los archivos incluyen el estado diario. Las adaptaciones del plan pueden indicar los días de viaje. Revisá el contenido antes de compartirlo.","caption"));
  section.append(el("p","Incluye el plan y el estado diario. Podés elegir qué datos personales agregar.","caption review-hint"));
  const actions = el("div",null,"actions");
  const status = el("p",null,"review-status");
  status.setAttribute("role","status");
  for (const [format,label] of [["pdf","Generar PDF"],["xlsx","Generar Excel"]]) {
    const button = btn(label,async ()=>{
      if (!date.checkValidity()) {
        controls.open = true;
        date.reportValidity();
        return;
      }
      try {
        const report = CoachReview.collect(data,session,{...reviewOptions,date:date.value});
        const file = CoachReview.createFile(report,format);
        if (navigator.canShare?.({files:[file]})) {
          try {
            await navigator.share({files:[file]});
            status.textContent = "Archivo generado.";
            return;
          } catch (error) {
            if (error.name==="AbortError") return;
          }
        }
        const link = el("a");
        link.href = URL.createObjectURL(file);
        link.download = file.name;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(()=>URL.revokeObjectURL(link.href),60000);
        status.textContent = "Archivo listo para compartir.";
      } catch (error) {
        status.textContent = "No se pudo generar el archivo. Volvé a intentar.";
        console.error("Coach Review could not generate the file",error.name);
      }
    },format==="pdf"?"primary":null);
    button.disabled = !days;
    actions.append(button);
  }
  section.append(controls,actions,status);
  parent.append(section);
}

function changeWeek(offset) {
  setSelectedDate(dateAt((week+offset)*7));
  render();
  document.getElementById(offset<0?"week-previous":"week-next")?.focus({preventScroll:true});
}
function periodControls(label,onPrevious,onNext,prefix) {
  const previous = iconButton("","Previous",onPrevious,"icon-button");
  previous.id = prefix+"-previous";
  previous.setAttribute("aria-label","Semana anterior");
  const next = iconButton("","Next",onNext,"icon-button");
  next.id = prefix+"-next";
  next.setAttribute("aria-label","Semana siguiente");
  return add(el("div",null,"period-controls"),previous,el("strong",label),next);
}
function weekLabel(days) {
  const options = {day:"numeric",month:"short"};
  return dateLabel(days[0].date,options)+" – "+dateLabel(days[6].date,options);
}
function weeklyPlan(parent) {
  const days = plan(week);
  const reference = Coaching.phase(days[0].date);
  const objective = card("Objetivo semanal");
  const logged = activeLogs().filter(log=>weekFor(log.date)===week);
  objective.append(periodControls(weekLabel(days),()=>changeWeek(-1),()=>changeWeek(1),"week"),
    el("p",blockName(reference),"coach-label"));
  if (reference.recovery) objective.append(el("p","Descarga de referencia · mantené fácil el esfuerzo.","coach-secondary"));
  objective.append(el("p",reference.objective),
    trainingLoad(days.reduce((sum,day)=>sum+day.minutes,0),logged.reduce((sum,log)=>sum+log.minutes,0)));
  const list = card("Sesiones de la semana");
  for (const day of days) {
    const rx = Coaching.prescribe(day);
    const line = btn("",()=>selectCalendarDay(day.date),"schedule-row sport-"+rx.sport);
    const done = !!data.checks[day.date] || logged.some(log=>log.date===day.date);
    line.append(add(el("span",null,"schedule-date"),el("small",day.day.slice(0,3)),el("strong",Number(day.date.slice(-2)))),
      add(el("span",null,"schedule-label"),el("strong",rx.name),el("small",rx.durationLabel+(day.trip?" · Viaje":""))),
      icon(done?"Check":"Next"));
    if (done) line.setAttribute("aria-label",day.day+" · "+rx.name+" · completada · "+rx.durationLabel);
    if (day.date===selected) line.setAttribute("aria-current","date");
    list.append(line);
  }
  const dates = disclosure("Ir a otra fecha","plan-calendar");
  dates.append(calendar());
  parent.append(objective,list,dates);
}
function dailyPlan(parent) {
  const date = selected;
  const day = session(date);
  const toolbar = el("div",null,"period-controls");
  const step = offset=>{
    setSelectedDate(Coaching.plusDays(date,offset));
    render();
    document.getElementById(offset<0?"day-previous":"day-next")?.focus({preventScroll:true});
  };
  for (const [offset,label,name,id] of [[-1,"Día anterior","Previous","day-previous"],[1,"Día siguiente","Next","day-next"]]) {
    const button = iconButton("",name,()=>step(offset),"icon-button");
    button.id = id;
    button.setAttribute("aria-label",label);
    if (offset<0) toolbar.append(button,el("strong",dateLabel(date)));
    else toolbar.append(button);
  }
  parent.append(toolbar,workout(day,{expanded:true}),editSession(day));
}
function totalsBySport(records) {
  const totals = Object.fromEntries(Object.keys(Coaching.sports).map(sport=>[sport,0]));
  for (const item of records) totals[Coaching.discipline(item.type)] += item.minutes;
  return totals;
}
function formatMinutes(minutes) {
  if (minutes<60) return minutes+" min";
  return Math.floor(minutes/60)+" h"+(minutes%60?" "+minutes%60+" min":"");
}
function distribution(records) {
  const totals = totalsBySport(records);
  const included = Object.entries(totals).filter(([,minutes])=>minutes>0);
  const legend = el("div",null,"discipline-legend");
  if (!included.length) return el("p","Sin minutos planificados.","muted");
  const bar = el("div",null,"discipline-bar");
  bar.setAttribute("aria-hidden","true");
  for (const [sport,minutes] of included) {
    const segment = el("span",null,"sport-"+sport);
    segment.style.flexGrow = minutes;
    bar.append(segment);
    legend.append(add(el("span",null,"sport-"+sport),el("i"),document.createTextNode(Coaching.sports[sport].label+" · "+formatMinutes(minutes))));
  }
  return add(el("div",null,"distribution"),bar,legend);
}
function blockName(block) {
  return block.name.includes(block.race) ? block.name : block.name+" · "+block.race;
}
function annualPlan(parent) {
  const races = card("Objetivos de la temporada");
  const raceList = el("div",null,"race-list");
  for (const race of Coaching.races) {
    raceList.append(add(el("div",null,"race"),add(el("div"),el("strong",race.name),el("small",race.label)),el("span",race.sport,"caption")));
  }
  const current = Coaching.phase(selected);
  const context = add(el("div",null,"annual-context"),el("small",selected<START?"Primer bloque":
    selected===today()?"Bloque actual":"Bloque de la fecha seleccionada"),
    el("strong",blockName(current)),el("p",current.objective));
  races.append(context,raceList);
  const timeline = card("Bloques de entrenamiento");
  const active = current.start;
  Coaching.blocks.forEach((block,index)=>{
    const end = Coaching.blocks[index+1]?.start ?? "2028-01-01";
    const days = [];
    for (let date=block.start;date<end;date=Coaching.plusDays(date,1)) days.push(session(date));
    const perWeek = new Map();
    for (const day of days) {
      const key = weekFor(day.date);
      if (!perWeek.has(key)) perWeek.set(key,[]);
      perWeek.get(key).push(day);
    }
    const full = [...perWeek.values()].filter(items=>items.length===7);
    const volumes = (full.length?full:[...perWeek.values()]).map(items=>items.reduce((total,item)=>total+item.minutes,0));
    const minimum = Math.min(...volumes), maximum = Math.max(...volumes);
    const range = minimum===maximum?formatMinutes(minimum):formatMinutes(minimum)+"–"+formatMinutes(maximum);
    const stage = el("article",null,"season-block");
    if (block.start===active) stage.classList.add("current-block");
    const details = disclosure(blockName(block),"block-details");
    details.open = block.start===active;
    details.append(el("p",block.objective),distribution(days));
    for (const items of perWeek.values()) {
      const first = items[0];
      const recovery = Coaching.phase(first.date).recovery;
      const volume = items.reduce((sum,item)=>sum+item.minutes,0);
      details.append(btn(dateLabel(first.date,{day:"numeric",month:"short"})+" · "+formatMinutes(volume)
        +(recovery?" · Descarga de referencia":""),()=>showPlan("weekly",first.date),"text-row"));
    }
    stage.append(el("small",dateLabel(block.start,{day:"numeric",month:"short",year:"numeric"})+" · "+range+"/semana"),details);
    const trips = data.trips.filter(trip=>trip.start && trip.end && trip.start<end && trip.end>=block.start);
    for (const trip of trips) stage.append(el("p","Viaje · "+(trip.label||trip.availability)+" · "+trip.start+" a "+trip.end,"trip-line"));
    timeline.append(stage);
  });
  parent.append(races,timeline,milestoneCard());
}
function nutritionForm(date) {
  const section = disclosure("Registrar combustible","inline-log");
  const {f,finish}=form(section,"Guardar nota",v=>{
    data.nutrition.push({id:crypto.randomUUID(),date:v.date,carbs:v.carbs,water:v.water,note:v.note});
    save();
  });
  field(f,"Fecha","date",date,"date").required = true;
  field(f,"Carbohidratos durante la sesión (g)","carbs","","number").min = 0;
  field(f,"Líquidos durante la sesión (ml)","water","","number").min = 0;
  field(f,"Tolerancia / nota","note","","textarea");
  finish();
  data.nutrition.filter(note=>note.date===date).forEach(note=>section.append(
    el("p",(note.carbs||"—")+" g · "+(note.water||"—")+" ml"+(note.note?" · "+note.note:""),"coach-secondary")));
  return section;
}
function recoveryForm(date) {
  const section=disclosure("Registrar recuperación","inline-log");
  if (!cloudConfigured) section.append(el("p","Modo de prueba. Evitá ingresar datos sensibles.","warn"));
  const {f,finish}=form(section,"Guardar check-in",v=>{data.recovery.push({...v,id:crypto.randomUUID()});save()});
  field(f,"Fecha","date",date,"date").required = true;
  field(f,"Energía","energy","Normal","select",["Baja","Normal","Alta"]);
  field(f,"Fatiga","fatigue","Normal","select",["Baja","Normal","Alta"]);
  field(f,"Sueño (percepción)","sleep","Normal","select",["Malo","Normal","Bueno"]);
  finish();
  data.recovery.filter(note=>note.date===date).forEach(note=>section.append(
    el("p","Energía "+note.energy+" · Fatiga "+note.fatigue+" · Sueño "+note.sleep,"coach-secondary")));
  return section;
}
function guide(app) {
  app.append(viewHeading("Guide"));
  const principles = card("Cómo entrenar");
  const goal = data.profile.goal==="competitive"
    ? "Para buscar rendimiento, repetí primero las sesiones clave y usá el registro para decidir con tu coach qué ajustar."
    : "Para llegar y terminar bien, priorizá repetir semanas sostenibles. Una sesión omitida no se recupera duplicando la siguiente.";
  if (Number(data.profile.hours)>0) principles.append(el("p","Disponibilidad declarada: "+data.profile.hours+" h/semana. Si la semana no cabe, acortá antes de sumar intensidad.","coach-label"));
  principles.append(el("p",goal),el("p","RPE es esfuerzo percibido de 1 a 10. RPE 3–4 permite hablar en frases completas. A RPE 5–6 la respiración es más profunda y las frases se acortan."),
    el("p",Coaching.progression[0]));
  const library = card("Biblioteca de Strength");
  const grid = el("div",null,"exercise-grid guide-grid");
  Object.entries(Coaching.moves).forEach(([id,exercise])=>grid.append(exerciseCard({id,...exercise})));
  library.append(grid);
  const nutrition = card("Nutrición e hidratación");
  for (const [label,sport,minutes] of [["Easy Ride o Run / Walk · menos de 75 min","run",50],
    ["Long Ride o Long Trail · desde 75 min","ride",90],["Strength","strength",35]]) {
    const note = Coaching.fuel(sport,minutes);
    nutrition.append(add(disclosure(label,"guide-topic"),el("p",note.text)));
  }
  const recovery = card("Recuperación y prevención");
  recovery.append(el("p",Coaching.progression[2]),el("p",Coaching.progression[1]));
  const travel = card("Viajes y NYC");
  travel.append(add(disclosure("Cycling","guide-topic"),el("p","Usá una bici fija si no conocés las calles o el tránsito no permite entrenar con calma. En NYC, elegí un tramo seguro y poco concurrido de la Hudson River Greenway o usá un rodillo.")),
    add(disclosure("Running y Trail","guide-topic"),el("p","Central Park sirve para tiempo de pie y pendientes suaves. La cinta inclinada replica una subida sostenida; una bajada técnica requiere terreno y luz adecuados.")),
    add(disclosure("Strength sin equipo","guide-topic"),el("p","Alterná Squat, Glute Bridge y Plank en un espacio despejado. Con poco tiempo, elegí una ronda controlada y conservá los descansos.")));
  app.append(principles,nutrition,recovery,travel,library);
}
function activeLogs(){return data.logs.filter(log=>!log.archived)}
function milestoneCard() {
  const box = card("Hitos para las carreras");
  const logs = activeLogs().sort((a,b)=>a.date.localeCompare(b.date));
  for (const race of Coaching.races) {
    box.append(el("h3",race.name));
    const list = el("ul",null,"milestone-list");
    for (const target of Coaching.milestones.filter(target=>target.race===race.name)) {
      const evidence = logs.find(log=>target.match(log,data.nutrition,logs));
      list.append(add(el("li",null,evidence?"evidenced":""),el("strong",target.label),
        el("small",evidence?"Registrado · "+dateLabel(evidence.date,{day:"numeric",month:"short",year:"numeric"}):"Sin evidencia registrada"),
        el("p",target.detail)));
    }
    box.append(list);
  }
  box.append(el("small","Son ensayos observables. La decisión de competir requiere revisar también la recuperación, las condiciones y el plan de carrera."));
  return box;
}
function progress(app) {
  const logs = activeLogs();
  const days = plan(progressWeek);
  const logged = logs.filter(log=>weekFor(log.date)===progressWeek);
  const planned = totalsBySport(days), actual = totalsBySport(logged);
  const volume = card("Planificado vs. registrado");
  const step = offset=>{
    progressWeek += offset;
    render();
    document.getElementById(offset<0?"progress-previous":"progress-next")?.focus({preventScroll:true});
  };
  volume.append(periodControls(weekLabel(days),()=>step(-1),()=>step(1),"progress"),
    trainingLoad(days.reduce((sum,day)=>sum+day.minutes,0),logged.reduce((sum,log)=>sum+log.minutes,0)));
  const breakdown = el("div",null,"sport-breakdown");
  for (const [sport,definition] of Object.entries(Coaching.sports)) {
    if (!["ride","run","trail","strength"].includes(sport) && !planned[sport] && !actual[sport]) continue;
    breakdown.append(add(el("div",null,"discipline-row"),sportBadge(sport),
      el("span",actual[sport]+" de "+planned[sport]+" min")));
  }
  volume.append(breakdown);

  const evidence = card("Resistencia y desnivel");
  for (const [label,test,field,suffix] of [
    ["Running · sesión más larga",log=>Coaching.discipline(log.type)==="run","minutes"," min"],
    ["Cycling · salida más larga",log=>Coaching.discipline(log.type)==="ride","minutes"," min"],
    ["Trail · mayor desnivel en una sesión",log=>Coaching.discipline(log.type)==="trail","elevation"," m"]
  ]) {
    const longest = logs.filter(log=>test(log) && Number.isFinite(log[field])).reduce((best,log)=>!best || log[field]>best[field]?log:best,null);
    const value = longest ? longest[field]+suffix+" · "+dateLabel(longest.date,{day:"numeric",month:"short"}) : "Sin registro";
    evidence.append(add(el("div",null,"evidence-row"),el("strong",label),el("small",value)));
  }
  const strength = card("Progresión de Strength");
  const weights = new Map();
  for (const log of logs.slice().sort((a,b)=>a.date.localeCompare(b.date))) {
    for (const set of log.strength??[]) {
      if (!weights.has(set.exercise)) weights.set(set.exercise,[]);
      weights.get(set.exercise).push({...set,date:log.date});
    }
  }
  if (!weights.size) strength.append(el("p","Registrá una carga en una sesión de Strength para ver la evolución.","muted"));
  for (const [id,entries] of weights) {
    const last = entries.at(-1);
    const comparable = entries.filter(entry=>entry.sets===last.sets && entry.reps===last.reps);
    const first = comparable[0];
    const unit = Coaching.moves[id]?.unit ? " s" : " reps";
    const progression = comparable.length>1?first.kg+" → "+last.kg+" kg":"Última carga: "+last.kg+" kg";
    strength.append(add(el("div",null,"evidence-row"),el("strong",Coaching.moves[id]?.name??id),
      el("small",progression+" · "+last.sets+" × "+last.reps+unit)));
  }
  if (weights.size) strength.append(el("small","La comparación usa series y repeticiones iguales."));
  const history = card("Historial de entrenamiento");
  for (const log of logs.slice().sort((a,b)=>b.date.localeCompare(a.date))) {
    const remove = btn("Eliminar",()=>{
      if (!confirm("¿Eliminar esta sesión?")) return;
      if (cloudConfigured) data.logs.find(item=>item.id===log.id).archived = true;
      else data.logs = data.logs.filter(item=>item.id!==log.id);
      save();
      render();
    },"quiet danger");
    history.append(add(el("div",null,"history-row"),add(el("div"),el("strong",activityName(log.type)),
      el("small",log.date+" · "+duration(log.minutes)+(log.distance?" · "+log.distance+" km":"")
        +(log.elevation!==undefined?" · "+log.elevation+" m de subida":""))),remove));
  }
  if (!logs.length) history.append(el("p","Todavía no hay sesiones registradas.","muted"));
  app.append(viewHeading("Progress"),volume,add(el("div",null,"coach-columns"),evidence,strength),milestoneCard(),history);
}

const raceTasks = [
  {id:"gfny-registration",label:"GFNY · inscripción",check:"GFNY registration"},
  {id:"cruce-registration",label:"El Cruce · sorteo o inscripción",check:"El Cruce lottery / registration"},
  {id:"rules",label:"Confirmar fechas, recorrido y reglamento",check:"Confirm race dates and rules"},
  {id:"travel",label:"Reservar viaje y alojamiento",check:"Travel and accommodation"},
  {id:"coach",label:"Revisar la preparación con tu coach",check:"Review readiness with coach"}
];
function raceAdmin() {
  const section = card("Administración de carrera");
  section.append(el("p","Cargá los plazos publicados por la organización. Las fechas del plan son referencias.","muted"));
  for (const race of Coaching.races) section.append(el("p",race.name+" · "+race.label,"coach-label"));
  const {f,finish} = form(section,"Guardar fechas límite",values=>{
    data.raceDeadlines = Object.fromEntries(raceTasks.filter(task=>validDate(values[task.id]))
      .map(task=>[task.id,values[task.id]]));
    save();
  });
  for (const task of raceTasks) {
    const row = el("div",null,"race-task");
    row.append(gearCheck(task.check,task.label));
    const deadline = data.raceDeadlines[task.id];
    field(row,"Fecha límite · "+task.label,task.id,deadline,"date");
    if (deadline && !data.gear[task.check]) {
      const days = Math.round((Date.parse(deadline)-Date.parse(today()))/DAY);
      row.append(el("small",days===0?"Vence hoy":days<0?"Vencido hace "+Math.abs(days)+" días":"Vence en "+days+" días"));
    }
    f.append(row);
  }
  finish();
  return section;
}
function gearCheck(key,label) {
  const input=el("input");
  input.type="checkbox";
  input.checked=!!data.gear[key];
  input.onchange=()=>{data.gear[key]=input.checked;save();};
  return add(el("label",null,"completion"),input,document.createTextNode(label));
}
function admin(app) {
  app.append(viewHeading("More"),raceAdmin());
  const equipment = card("Equipamiento");
  for (const [key,label] of [["Bike tune-up","Revisar la bici"],["Trail shoes","Probar zapatillas de trail"],
    ["Hydration vest","Probar chaleco de hidratación"],["Race nutrition practice","Ensayar combustible de carrera"]]) {
    equipment.append(gearCheck(key,label));
  }
  const travel = card("Viajes y disponibilidad");
  travel.append(el("p","Si los viajes se superponen, el plan usa la disponibilidad más restrictiva. Sin ambas fechas, el viaje queda pendiente.","muted"));
  data.trips.forEach(trip=>{
    const details=disclosure((trip.label||"Viaje")+" · "+(trip.start||"Pendiente")+" — "+(trip.end||"Pendiente"),"session");
    tripForm(details,trip);
    details.append(btn("Eliminar viaje",()=>{
      if(confirm("¿Eliminar este viaje?")) {data.trips=data.trips.filter(item=>item.id!==trip.id);save();render();}
    }));
    travel.append(details);
  });
  tripForm(travel,{label:"",start:"",end:"",availability:"Limited"});
  const profile = card("Perfil");
  const {f,finish} = form(profile,"Guardar perfil",v=>{data.profile={...data.profile,...v};save()});
  field(f,"Nombre (opcional)","name",data.profile.name);
  field(f,"Edad (opcional)","age",data.profile.age,"number");
  field(f,"Base / ciudad","base",data.profile.base);
  field(f,"Horas habituales disponibles","hours",data.profile.hours,"number").min = 0;
  field(f,"Objetivo","goal",data.profile.goal,"select",["finish","competitive"]);
  field(f,"Experiencia running","run",data.profile.run,"textarea");
  field(f,"Experiencia ciclismo","bike",data.profile.bike,"textarea");
  finish();
  profile.append(el("small","La guía usa tu disponibilidad y objetivo declarados. Las cargas se ajustan con el editor del plan."));
  app.append(equipment,travel,profile);
  if (cloudConfigured) app.append(accountCard());
  const b = card("Datos y respaldos");
  if (!cloudConfigured) b.append(el("p","Modo local en un origen compartido. Usá solo datos de prueba y exportá un respaldo antes de cambiar de navegador.","warn"));
  b.append(btn("Exportar JSON",()=>{
    const link=el("a");
    link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
    link.download="endurance-backup.json";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }));
  const file=el("input");
  file.type="file";
  file.accept=".json,application/json";
  file.setAttribute("aria-label","Importar backup");
  file.onchange=async()=>{
    try {
      if (!file.files.length) return;
      const imported=normalize(EnduranceSheets.fromBackup(JSON.parse(await file.files[0].text())));
      const question=cloudConfigured
        ? "¿Importar registros nuevos y aplicar los ajustes del respaldo? Se conservan los registros existentes."
        : "¿Reemplazar los registros locales con este backup?";
      if (confirm(question) && save(cloudConfigured ? EnduranceSync.importRecords(data,imported) : imported)) render();
    } catch (error) {
      notice("No se pudo importar: "+error.message);
    } finally {
      file.value="";
    }
  };
  b.append(el("label",cloudConfigured?"Importar y combinar respaldo":"Importar backup (reemplaza datos locales)"),file);
  app.append(b);
  b.append(btn("Regenerar el plan futuro",()=>{
    if (!confirm("¿Usar las sesiones de referencia desde mañana? Se conservan las sesiones editadas, el plan anterior a hoy y el historial.")) return;
    for (const [date,session] of Object.entries(generateSchedule())) {
      if (date>today()) data.schedule[date]=session;
    }
    save();
    render();
  }));
}
function tripForm(parent,trip) {
  const {f,finish}=form(parent,!trip.id?"Agregar viaje":"Guardar viaje",v=>{
    if(!validTrip(v)){notice("Revisá las fechas del viaje.");return false;}
    if (!trip.id) data.trips.push({...v,id:crypto.randomUUID()});
    else {
      const index = data.trips.findIndex(item=>item.id===trip.id);
      if (index===-1) { notice("El viaje ya fue eliminado."); return false; }
      data.trips[index] = {...v,id:trip.id};
    }
    save();
  });
  field(f,"Nombre del viaje","label",trip.label);
  field(f,"Inicio del viaje","start",trip.start,"date");
  field(f,"Fin del viaje","end",trip.end,"date");
  field(f,"Disponibilidad","availability",trip.availability,"select",availabilityOptions());
  finish();
}
function accountCard() {
  const section = card("Cuenta y sincronización");
  const status = cloud?.status();
  if (cloudError) section.append(el("p",cloudError,"warn"));
  if (!status) return section;
  const login = el("form");
  login.id = "cloud-login";
  if (!status.hasData) {
    field(login,"ID de la hoja (vacío para crear una)","sheet","");
    login.append(el("p","En otro dispositivo, pegá el ID de la misma hoja y elegí la misma cuenta de Google.","muted"));
  }
  const submit = el("button","Conectar con Google","primary");
  submit.type = "submit";
  login.append(submit);
  login.onsubmit = event => {
    event.preventDefault();
    cloud.connect(String(new FormData(login).get("sheet") ?? "").trim());
  };
  section.append(login);

  const actions = el("div",null,"actions");
  actions.id = "cloud-actions";
  const retry = btn("Sincronizar ahora",()=>void cloud.sync());
  retry.id = "cloud-retry";
  actions.append(retry);
  if (status.spreadsheetId) {
    const link = el("a","Abrir hoja");
    link.href = "https://docs.google.com/spreadsheets/d/" + encodeURIComponent(status.spreadsheetId) + "/edit";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    actions.append(link,el("small","ID: "+status.spreadsheetId));
  }
  section.append(actions);

  const decisions = el("div",null,"actions");
  decisions.id = "cloud-conflict";
  for (const [choice,label] of [["local","Conservar cambios de este dispositivo"],["remote","Conservar cambios de la nube"]]) {
    decisions.append(btn(label,()=>{
      if (confirm("¿Aplicar esta elección a los registros en conflicto? Los demás cambios se combinarán.")) void cloud.sync(choice);
    }));
  }
  section.append(decisions);
  return section;
}

function updateSyncStatus(status = cloud?.status()) {
  const panel = document.getElementById("sync-status");
  if (!cloudConfigured) return;
  panel.hidden = false;
  const when = date => date ? new Date(date).toLocaleString("es") : "Sin confirmación";
  panel.textContent = status
    ? status.message + " · Pendientes: " + status.pending + " · Última sincronización: "
      + when(status.lastSync) + " · Último respaldo externo: " + when(status.lastBackup)
    : "Sincronización no disponible";
  if (!status) return;
  const login = document.getElementById("cloud-login");
  if (login) {
    login.hidden = status.hasData && !status.needsSignIn;
    login.querySelector("button").disabled = status.busy || !status.ready;
    document.getElementById("cloud-actions").hidden = !status.hasData;
    document.getElementById("cloud-retry").disabled = status.busy || !!status.conflict;

    document.getElementById("cloud-conflict").hidden = !status.conflict;
  }
}

if (cloudConfigured) {
  try {
    cloud = EnduranceSync.start(globalThis.ENDURANCE_CLOUD,{
      defaults:()=>({...defaults(),schedule:generateSchedule()}),normalize,
      onData: snapshot=>{
        data=structuredClone(snapshot);
        if (!document.activeElement?.matches("input,textarea,select") || document.activeElement.closest("#cloud-login")) render();
      },
      onStatus: updateSyncStatus
    });
  } catch (error) {
    cloudError = error.message;
  }
} else {
  data.schedule=generateSchedule();
  try {
    const raw=localStorage.getItem(KEY);
    if (raw) data=normalize(JSON.parse(raw));
  } catch {
    storageOK=false;
    initialReadFailed=true;
  }
}
render();

if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
  navigator.serviceWorker.register("./sw.js").catch(error => console.warn("Offline setup failed",error));
}

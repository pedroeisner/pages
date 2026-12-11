"use strict";

const CoachReview = (() => {
  const sports = Object.entries(Coaching.sports);
  const colors = ["0.12 0.35 0.62","0.72 0.25 0.13","0.10 0.43 0.30","0.43 0.25 0.60","0.45 0.46 0.43","0.16 0.18 0.20"];
  const seasonEnd = "2027-12-31";
  const assumptions = [
    "El plan efectivo se obtiene de las sesiones guardadas, las ediciones por fecha y las adaptaciones por disponibilidad que muestra la app.",
    "Los nombres de bloque y las semanas de descarga provienen del calendario de referencia. No son etiquetas definidas por el atleta.",
    "Las instrucciones estructuradas corresponden a las plantillas ya usadas por la app. Si una actividad no tiene plantilla identificable, se dejan los detalles sin especificar.",
    "Una actividad registrada ese día no confirma que se ejecutó la sesión prescrita. La marca de completado se informa por separado.",
    "La fecha de GFNY es el objetivo del plan. La fecha exacta de El Cruce sigue pendiente de confirmación.",
    "Una carrera sin duración guardada figura con cero minutos; no se estima una duración."
  ];
  const total = values=>Object.values(values).reduce((sum,n)=>sum+n,0);
  const blank = ()=>Object.fromEntries(sports.map(([sport])=>[sport,0]));
  const monday = date=>Coaching.plusDays(date,-((new Date(date).getUTCDay()+6)%7));
  const inSeason = date=>date>=Coaching.blocks[0].start && date<=seasonEnd;
  const displayDate = date=>date.slice(8,10)+"/"+date.slice(5,7)+"/"+date.slice(0,4);
  const hours = minutes=>minutes>=60 ? Math.floor(minutes/60)+" h"+(minutes%60?" "+minutes%60+" min":"") : minutes+" min";
  const number = value=>new Intl.NumberFormat("es").format(value);
  function blockFor(date) {
    if (inSeason(date)) return Coaching.phase(date);
    const before = date<Coaching.blocks[0].start;
    return {start:before?"":"9999",name:before?"Antes del ciclo de referencia":"Después del ciclo de referencia",
      race:"",objective:"Sesiones guardadas fuera de las fechas del ciclo de referencia."};
  }
  function fingerprint(rows) {
    // The fingerprint identifies the exported prescription, independent of privacy options and activity logs.
    const text = JSON.stringify(rows.map(row=>[
      row.date,row.block.name,row.base,row.original,row.type,row.minutes,row.custom,row.tripAvailability,row.adapted,
      row.details && [row.details.effort,row.details.place,row.details.goal,row.details.parts,row.details.intervals,
        row.details.exercises.map(({id,sets,reps,rest,cue})=>[id,sets,reps,rest,cue])]
    ]));
    let hash = 14695981039346656037n;
    for (const char of text) hash = BigInt.asUintN(64,(hash^BigInt(char.codePointAt(0)))*1099511628211n);
    return "E27-"+hash.toString(16).toUpperCase().padStart(16,"0");
  }
  function collect(data,sessionAt,options) {
    const dates = [...new Set([...Object.keys(data.schedule),...Object.keys(data.overrides)])].sort();
    if (!dates.length) throw Error("Empty schedule");
    const logs = data.logs.filter(log=>!log.archived && log.date<=options.date).sort((a,b)=>a.date.localeCompare(b.date));
    const nutrition = data.nutrition.filter(note=>note.date<=options.date);
    const logsByDay = new Map();
    for (const log of logs) {
      if (!logsByDay.has(log.date)) logsByDay.set(log.date,[]);
      logsByDay.get(log.date).push(log);
    }
    const rows = dates.map(date=>{
      const session = sessionAt(date);
      const details = Coaching.prescribe(session);
      const recorded = logsByDay.get(date)??[];
      const marked = !!data.checks[date] && date<=options.date;
      const status = marked?"Completada (marca)":recorded.length?"Actividad registrada":date>options.date?"Futura":"Sin registro";
      const adapted = session.original.type!==session.type || session.original.minutes!==session.minutes;
      return {
        date,block:blockFor(date),type:session.type,sport:details.sport,minutes:session.minutes,
        base:data.schedule[date] ? [data.schedule[date].type,data.schedule[date].minutes] : null,
        original:[session.original.type,session.original.minutes],
        custom:session.custom ? (session.custom.travel?"Editable para viaje":"Conservar en viaje") : "",
        tripAvailability:session.trip?.availability??"",adapted,
        details:details.key==="other"?null:details,
        status,marked,recorded:recorded.length,
        actual:options.actual?recorded.reduce((sum,log)=>sum+log.minutes,0):null
      };
    });
    const buckets = new Map();
    function getWeek(date) {
      const start = monday(date);
      if (!buckets.has(start)) buckets.set(start,{start,days:[],planned:blank(),actual:blank()});
      return buckets.get(start);
    }
    for (const row of rows) {
      const week = getWeek(row.date);
      week.days.push(row);
      week.planned[row.sport] += row.minutes;
    }
    if (options.actual) {
      for (const log of logs) getWeek(log.date).actual[Coaching.discipline(log.type)] += log.minutes;
    }
    const weeks = [...buckets.values()].sort((a,b)=>a.start.localeCompare(b.start)).map(week=>({
      ...week,recovery:week.days.length>0 && inSeason(week.days[0].date) && Coaching.phase(week.days[0].date).recovery
    }));
    const blockRows = new Map();
    for (const row of rows) {
      if (!blockRows.has(row.block.start)) blockRows.set(row.block.start,{...row.block,days:[],planned:blank(),weeks:new Map()});
      const item = blockRows.get(row.block.start);
      item.days.push(row);
      item.planned[row.sport] += row.minutes;
      const start = monday(row.date);
      item.weeks.set(start,(item.weeks.get(start)??0)+row.minutes);
    }
    const profile = [];
    function detail(label,value) { if (value!=="" && value!==undefined) profile.push([label,String(value)]); }
    if (options.name) detail("Nombre",data.profile.name);
    if (options.age) detail("Edad",data.profile.age);
    if (options.base) detail("Ciudad base",data.profile.base);
    if (options.context) {
      detail("Objetivo declarado",{finish:"Completar las pruebas",competitive:"Buscar rendimiento competitivo"}[data.profile.goal]??data.profile.goal);
      detail("Disponibilidad semanal",data.profile.hours===""?"":data.profile.hours+" h");
    }
    if (options.experience) {
      detail("Experiencia de Running",data.profile.run);
      detail("Experiencia de Cycling",data.profile.bike);
    }
    const trips = data.trips.map(trip=>({
      availability:trip.availability,pending:!trip.start || !trip.end,
      ...(options.travel?{label:trip.label,start:trip.start,end:trip.end}:{})
    }));
    const evidence = Coaching.milestones.map(target=>({
      race:target.race,label:target.label,detail:target.detail,
      date:options.actual?(logs.find(log=>target.match(log,nutrition,logs))?.date??null):null
    }));
    return {rows,weeks,blocks:[...blockRows.values()],profile,trips,evidence,options,version:fingerprint(rows)};
  }

  function adjustment(row) {
    if (row.adapted) return "Aplicada · "+row.tripAvailability+" · antes: "+row.original[0]+" ("+row.original[1]+" min)";
    if (!row.tripAvailability) return "";
    return row.custom==="Conservar en viaje"
      ? "Sesión conservada por edición" : "Coincide con disponibilidad · "+row.tripAvailability;
  }
  function exerciseLine(exercise) {
    const units = exercise.unit?" s":" reps";
    return exercise.name+" · "+exercise.sets+" × "+exercise.reps+units+(exercise.side?" por lado":"")+" · descanso "+exercise.rest+" s";
  }
  function milestoneStatus(evidence,options) {
    if (!options.actual) return "Evidencia no compartida";
    return evidence.date?"Evidencia registrada · "+displayDate(evidence.date):"Sin evidencia registrada";
  }
  function book(report) {
    const {rows,weeks,profile,options,version,evidence,trips} = report;
    const workoutHeaders = ["Fecha","Bloque (referencia)","Objetivo de carrera","Origen","Tipo guardado antes de viaje","Minutos antes de viaje",
      "Sesión efectiva","Deporte","Minutos planificados","Intensidad","Objetivo de sesión","Dónde","Warm-up","Main set","Cool-down",
      "Intervalos","Strength · ejercicios, series, reps, descanso y técnica","Adaptación por viaje","Estado diario al corte",
      "Marca completada","Actividad registrada"];
    if (options.actual) workoutHeaders.push("Minutos registrados ese día");
    const workoutRows = rows.map(row=>{
      const rx = row.details;
      const phase = index=>{
        const stage = rx?.parts[index];
        return stage ? (stage.minutes?stage.minutes+" min · ":"")+stage.text:"";
      };
      const interval = rx?.intervals;
      const values = [row.date,row.block.name,row.block.race,row.custom?"Edición por fecha":"Base guardada",...row.original,
        row.type,Coaching.sports[row.sport].label,row.minutes,rx?.effort,rx?.goal,rx?.place,
        phase(0),rx?phase(1):"Sin plantilla identificable. Revisar la sesión guardada.",phase(2),
        interval?interval.rounds+" × ("+interval.work+" min trabajo + "+interval.rest+" min suaves)"+(interval.remaining?" + "+interval.remaining+" min suaves":""):"",
        rx?.exercises.map(exercise=>exerciseLine(exercise)+". "+exercise.cue).join("\n"),adjustment(row),row.status,
        row.date>options.date?"":row.marked?"Sí":"No",row.date>options.date?"":row.recorded?"Sí":"No"];
      if (options.actual) values.push(row.date>options.date?null:row.actual);
      return values;
    });
    const volumeHeaders = ["Semana desde","Días del plan","Descarga de referencia",
      ...sports.map(([,sport])=>sport.label+" plan (min)"),"Total plan (min)"];
    if (options.actual) volumeHeaders.push(...sports.map(([,sport])=>sport.label+" registrado (min)"),"Total registrado (min)");
    const volumeRows = weeks.map(week=>{
      const values = [week.start,week.days.length,week.recovery?"Sí":"",...Object.values(week.planned),total(week.planned)];
      if (options.actual) values.push(...Object.values(week.actual),total(week.actual));
      return values;
    });
    const summary = [
      ["Fecha de revisión",options.date],["Versión del plan",version],
      ["Rango incluido",rows[0].date+" a "+rows.at(-1).date],
      ...profile,
      ...Coaching.races.map(race=>[race.name,race.label]),
      ...assumptions.map(text=>["Supuesto",text]),
      ...Coaching.progression.map(text=>["Criterio de la guía",text]),
      ...evidence.map(item=>[item.race+" · "+item.label,item.detail+" "+milestoneStatus(item,options)])
    ];
    const tabs = [
      {name:"Plan diario",headers:workoutHeaders,rows:workoutRows,
        widths:[14,24,18,19,24,15,24,14,15,28,39,34,46,56,45,34,62,36,24,16,16,16].slice(0,workoutHeaders.length)},
      {name:"Volumen semanal",headers:volumeHeaders,rows:volumeRows,widths:volumeHeaders.map((_,index)=>index===0?16:24)},
      {name:"Contexto",headers:["Campo","Detalle"],rows:summary,widths:[37,106]}
    ];
    if (options.travel) tabs.push({name:"Viajes",headers:["Nombre","Inicio","Fin","Disponibilidad","Estado"],
      rows:trips.map(trip=>[trip.label,trip.start,trip.end,trip.availability,trip.pending?"Fechas pendientes":"Fechado"]),widths:[35,15,15,18,19]});
    return ReviewFormats.workbook(tabs);
  }

  function brief(report) {
    const {version,options,rows,weeks,blocks,profile,trips,evidence} = report;
    const pdf = ReviewFormats.pdf();
    const left = 44, right = 551, width = right-left;
    const light = "0.95 0.95 0.94";
    const label = {size:9,bold:true,color:pdf.accent};
    const note = {size:9,color:pdf.muted,maxLines:3};
    let pageNumber = 0;
    function page(title,name) {
      const p = pdf.page();
      p.text("ENDURANCE 2027  /  COACH REVIEW",left,40,label);
      p.text(title,left,77,{size:27,bold:true});
      p.rule(left,95,right);
      p.rule(left,796,right);
      p.text(version+"  ·  "+displayDate(options.date)+"  /  "+name,left,815,{size:8,color:pdf.muted});
      p.text(++pageNumber+" / 6",520,815,{size:8,color:pdf.muted});
      return p;
    }
    function section(p,title,y) {
      p.text(title,left,y,{size:14,bold:true});
      return y+20;
    }

    const overview = page("Resumen para el coach","Resumen");
    overview.paragraph("Revisión del "+displayDate(options.date)+" · Versión "+version,left,120,width,{size:11,bold:true,maxLines:1});
    overview.paragraph("Plan guardado del "+displayDate(rows[0].date)+" al "+displayDate(rows.at(-1).date),left,142,width,{size:10,maxLines:1});
    const metrics = [
      [number(rows.length),"Días en el plan"],
      [hours(rows.reduce((sum,row)=>sum+row.minutes,0)),"Volumen planificado"],
      [number(rows.filter(row=>row.marked).length),"Marcados completados"]
    ];
    for (const [index,[value,title]] of metrics.entries()) {
      const x = left+index*170;
      overview.rect(x,165,162,58,light);
      overview.text(value,x+10,191,{size:15,bold:true});
      overview.text(title,x+10,208,{size:8,color:pdf.muted});
    }
    let y = section(overview,"Perfil compartido",257);
    if (!profile.length) y = overview.paragraph("Sin datos de perfil incluidos.",left,y,width,note);
    for (const [field,value] of profile) {
      overview.text(field,left,y,{size:9,bold:true});
      y = overview.paragraph(value,left+138,y,width-138,{size:9,leading:12,maxLines:field.startsWith("Experiencia")?3:1})+5;
    }
    y = section(overview,"Objetivos de carrera",y+17);
    for (const race of Coaching.races) {
      overview.text(race.name,left,y,{size:10,bold:true});
      y = overview.paragraph(race.label+(race.date?" · verificar con la organización":""),left+87,y,width-87,{size:9,maxLines:2})+6;
    }
    y = section(overview,"Supuestos de la revisión",y+14);
    for (const text of assumptions) y = overview.paragraph("• "+text,left,y,width,{size:9,leading:12,maxLines:2})+4;

    const season = page("Periodización anual","Temporada");
    season.paragraph("Volumen efectivo por bloque, con ediciones y adaptaciones aplicadas. Los objetivos describen el bloque de referencia.",left,119,width,{...note,maxLines:2});
    y = 151;
    for (const [index,block] of blocks.entries()) {
      const largest = Math.max(...block.weeks.values());
      const smallest = Math.min(...block.weeks.values());
      if (index%2===0) season.rect(left,y-11,width,38,light);
      season.paragraph(block.name+(block.race && !block.name.includes(block.race)?" · "+block.race:""),left+6,y,345,{size:9,bold:true,maxLines:1});
      season.paragraph(hours(smallest)+(largest===smallest?"":" a "+hours(largest))+"/sem.",410,y,135,{size:8,maxLines:1});
      season.paragraph(displayDate(block.days[0].date)+"–"+displayDate(block.days.at(-1).date)+" · "+block.objective,left+6,y+12,width-12,{size:8,maxLines:2,leading:9});
      y += 41;
    }
    season.paragraph("El rango semanal suma solo los días de cada bloque, incluidas semanas parciales. Los minutos de carrera sin duración planificada no se estiman.",left,773,width,note);

    const volume = page("Volumen por disciplina","Volumen");
    volume.paragraph("Barras apiladas en minutos. "+(options.actual
      ?"Por semana, arriba planificado y abajo registrado hasta la revisión."
      :"El volumen registrado no está incluido en esta copia."),left,119,width,note);
    sports.forEach(([,sport],i)=>{
      const x=left+(i%3)*169;
      const row=146+Math.floor(i/3)*16;
      volume.rect(x,row-7,8,8,colors[i]);
      volume.text(sport.label,x+13,row,{size:9});
    });
    const shown = weeks.length>90 ? weeks.slice(0,90) : weeks;
    const cols = shown.length>62?3:2;
    const split = Math.ceil(shown.length/cols);
    const columnWidth = width/cols;
    const barWidth = columnWidth-(cols===3?85:100);
    const max = Math.max(1,...weeks.flatMap(week=>[total(week.planned),total(week.actual)]));
    volume.paragraph("Escala común · "+number(max)+" min por barra completa. Fechas de inicio de semana.",left,184,width,note);
    for (const [index,week] of shown.entries()) {
      const x = left+Math.floor(index/split)*columnWidth;
      const row = 204+(index%split)*17;
      volume.text(week.start,x,row,{size:7,color:pdf.muted});
      const barX = x+(cols===3?48:55);
      function bar(minutes,yBar,height) {
        let at = barX;
        for (const [i,[sport]] of sports.entries()) {
          const w = minutes[sport]/max*barWidth;
          if (w>0) volume.rect(at,yBar,w,height,colors[i]);
          at += w;
        }
      }
      volume.rect(barX,row-7,barWidth,options.actual?4:7,light);
      bar(week.planned,row-7,options.actual?4:7);
      if (options.actual) {
        volume.rect(barX,row-2,barWidth,3,light);
        bar(week.actual,row-2,3);
      }
      volume.text(String(total(week.planned))+(options.actual?"/"+total(week.actual):""),barX+barWidth+4,row,{size:7,color:pdf.muted});
    }
    if (shown.length<weeks.length) volume.text("El Excel contiene el resto de las semanas ("+(weeks.length-shown.length)+").",left,756,note);
    volume.paragraph("Los minutos registrados corresponden a todas las actividades registradas y no se asignan automáticamente a una prescripción.",left,777,width,note);

    const examples = page("Viajes y semanas tipo","Semanas");
    const adjusted = rows.filter(row=>row.adapted).length;
    const weekday = ["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"];
    y = section(examples,"Restricciones de disponibilidad",122);
    const types = ["Limited","Moderate","Rest"];
    const constraints = types.map(type=>type+": "+trips.filter(trip=>trip.availability===type).length).join(" · ");
    y = examples.paragraph(trips.length?constraints+" · "+trips.filter(trip=>trip.pending).length+" con fechas pendientes. "+adjusted+" sesiones cambiaron por disponibilidad."
      :"Sin restricciones de viaje registradas.",left,y,width,{size:9,maxLines:2,leading:12})+5;
    if (options.travel) {
      for (const trip of trips.slice(0,4)) {
        const dates = trip.pending?"fechas pendientes":displayDate(trip.start)+" a "+displayDate(trip.end);
        y = examples.paragraph((trip.label?trip.label+" · ":"")+dates+" · "+trip.availability,left,y,width,{size:8,maxLines:1,leading:11})+2;
      }
      if (trips.length>4) y = examples.paragraph("Fechas restantes en la hoja Viajes del Excel.",left,y,width,note);
    } else if (trips.length) {
      y = examples.paragraph("Se omitieron los nombres y las fechas exactas de los viajes.",left,y,width,note);
    }
    y = section(examples,"Semanas de descarga de referencia",y+12);
    const recovery = weeks.filter(week=>week.recovery);
    y = examples.paragraph(recovery.length
      ? recovery.map(week=>week.start+" ("+total(week.planned)+" min)").join(" · ")
      : "No hay semanas con esta marca en el tramo guardado.",left,y,width,{size:8,maxLines:4,leading:11});
    if (recovery.length>10) y = examples.paragraph("Todas las marcas aparecen en Volumen semanal del Excel.",left,y,width,note);
    y = section(examples,"Semanas representativas guardadas",y+14);
    for (const race of Coaching.races) {
      const candidates = weeks.filter(week=>week.days.length>=4 && !week.recovery
        && week.days.some(day=>day.block.race===race.name) && total(week.planned)>0);
      const target = candidates[Math.floor(candidates.length*0.6)];
      if (!target) {
        y = examples.paragraph(race.name+" · sin una semana adecuada guardada en este tramo.",left,y,width,note)+10;
        continue;
      }
      examples.text(race.name+" · desde "+displayDate(target.start)+" · "+hours(total(target.planned)),left,y,{size:10,bold:true});
      y += 15;
      for (const [index,row] of target.days.entries()) {
        if (index%2===0) examples.rect(left,y-9,width,14,light);
        const day = weekday[(new Date(row.date).getUTCDay()+6)%7];
        examples.text(day+" "+row.date.slice(8,10),left+6,y,{size:8,bold:true});
        examples.paragraph(row.type,left+57,y,241,{size:8,maxLines:1});
        examples.text(row.minutes+" min",352,y,{size:8});
        examples.paragraph(row.status+(row.adapted?" · Adaptada":""),413,y,134,{size:7,maxLines:1});
        y += 14;
      }
      y += 14;
    }

    const support = page("Strength y nutrición","Ejecución");
    y = section(support,"Rutinas en el plan efectivo",122);
    const routines = new Map();
    for (const row of rows) {
      if (!row.details?.exercises.length) continue;
      const previous = routines.get(row.details.key);
      if (!previous || row.details.exercises.length>previous.details.exercises.length) routines.set(row.details.key,row);
    }
    if (!routines.size) y = support.paragraph("Sin ejercicios estructurados en el plan guardado.",left,y,width,note)+10;
    for (const row of routines.values()) {
      y = support.paragraph(row.details.name+" · "+displayDate(row.date)+" · "+row.minutes+" min",left,y,width,{size:10,bold:true,maxLines:1})+1;
      for (const exercise of row.details.exercises) {
        y = support.paragraph(exerciseLine(exercise),left+10,y,width-10,{size:9,maxLines:1,leading:12});
      }
      y += 9;
    }
    y = section(support,"Estrategia de combustible e hidratación",y+12);
    const strategies = new Map();
    for (const row of rows.filter(row=>row.details && (row.minutes>0 || row.details.key==="race"))) {
      const strategy = Coaching.fuel(row.sport,row.minutes,row.details.key==="race");
      if (!strategies.has(strategy.title)) strategies.set(strategy.title,{...strategy,example:row.details.name});
    }
    if (!strategies.size) y = support.paragraph("Sin sesiones con una pauta identificable.",left,y,width,note);
    for (const strategy of strategies.values()) {
      y = support.paragraph(strategy.title+" · "+strategy.example,left,y,width,{size:10,bold:true,maxLines:1});
      y = support.paragraph(strategy.text,left,y,width,{size:9,leading:12,maxLines:4})+9;
    }
    support.paragraph("Las rutinas se muestran como ejemplos de fechas guardadas. El Excel incluye las variantes, ejercicios e instrucciones de cada sesión.",left,761,width,note);

    const readiness = page("Progresión y preparación","Preparación");
    y = section(readiness,"Criterios de progresión de la guía",122);
    for (const rule of Coaching.progression) y = readiness.paragraph("• "+rule,left,y,width,{size:10,leading:14,maxLines:3})+5;
    y = section(readiness,"Hitos observables por carrera",y+14);
    for (const item of evidence) {
      y = readiness.paragraph(item.race+" · "+item.label,left,y,width,{size:10,bold:true,maxLines:2});
      y = readiness.paragraph(item.detail,left,y,width,{size:9,leading:12,maxLines:2});
      y = readiness.paragraph(milestoneStatus(item,options),left,y,width,{...note,maxLines:1})+7;
    }
    readiness.paragraph("Estos hitos organizan la revisión. El coach debe valorar recuperación, condiciones y contexto de las pruebas antes de decidir cómo progresar.",left,y+12,width,note);
    y = section(readiness,"Notas del coach",Math.max(y+57,625));
    for (let i=0;i<4;i++) readiness.rule(left,y+i*26,right);

    return pdf.bytes();
  }
  function createFile(report,format) {
    const base = "endurance-coach-review-"+report.options.date+"-"+report.version;
    if (format==="pdf") return new File([brief(report)],base+".pdf",{type:"application/pdf"});
    return new File(book(report),base+".xlsx",{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  }
  return {collect,createFile};
})();

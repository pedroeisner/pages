"use strict";

// Public reference sessions. The athlete's materialized schedule and travel stay in private storage.
const Coaching = (() => {
  const sports = {
    ride:{label:"Cycling",color:"ride"}, run:{label:"Running",color:"run"},
    trail:{label:"Trail",color:"trail"}, strength:{label:"Strength",color:"strength"},
    rest:{label:"Recovery",color:"rest"}, other:{label:"Other",color:"rest"}
  };
  const races = [
    {id:"gfny",name:"GFNY",sport:"Cycling",date:"2027-05-16",label:"16 mayo 2027 · objetivo del plan"},
    {id:"cruce",name:"El Cruce",sport:"Trail",date:null,label:"Diciembre 2027 · fecha por confirmar"}
  ];
  // Each week specifies actual workouts and minutes for Monday through Sunday.
  // Recovery weeks have their own mix of sessions, not a percentage of the surrounding week.
  const weeks = {
    start:"a25 e30 run20 b20 off long45 walk20",
    foundation:"a30 e40 run25 b25 off long65 walk25",
    foundation2:"a30 e45 run30 b25 off long75 walk25",
    bike:"a30 e50 run25 b25 off long90 walk25",
    bike2:"a35 e60 run25 b25 off long105 walk30",
    hills:"a30 hill55 run25 e35 off long110 walk30",
    hills2:"a30 hill65 run30 e40 off long125 walk30",
    gfny:"a25 hill65 run25 e45 off long135 walk25",
    gfny2:"a25 hill70 run25 e45 off long150 walk25",
    easyBike:"a20 e35 walk20 off off e55 walk20",
    taperBike:"a20 hill35 walk20 e30 off e50 walk20",
    raceBike:"a15 e30 walk20 e25 off e15 off",
    reset:"off walk20 off mobility20 off walk25 off",
    run:"a30 run35 e35 b25 off trail55 walk25",
    run2:"a30 run40 e40 b25 off trail65 walk30",
    trail:"a35 run45 e40 b25 off trail80 run25",
    trail2:"a30 climb50 e40 b25 off trail95 run30",
    trails:"a30 climb55 e35 b25 off trail105 trail45",
    trails2:"a30 climb60 e40 b25 off trail120 trail55",
    stages:"a30 climb60 e35 b25 off trail135 trail60",
    stages2:"a25 climb65 e40 b25 off trail150 trail70",
    easyTrail:"a20 run25 e25 off off trail45 walk25",
    taperTrail:"a20 run30 e25 off off trail50 walk25"
  };
  const block = (start,name,race,objective,pattern)=>({start,name,race,objective,pattern});
  const blocks = [
    block("2026-12-14","Adaptación","GFNY · El Cruce","Encontrá un ritmo fácil y aprendé la técnica de fuerza antes de sumar duración.",["start","foundation","foundation2","easyBike"]),
    block("2027-01-11","Base aeróbica","GFNY","Acumulá minutos fáciles y practicá la cadencia. Terminá la salida larga con margen.",["foundation","foundation2","bike"]),
    block("2027-02-01","Bike endurance","GFNY","Sostené una salida larga conversacional y practicá comer y beber en movimiento.",["bike","bike2","bike2","easyBike"]),
    block("2027-03-01","Subidas sostenidas","GFNY","Aprendé a dosificar las subidas sin perseguir velocidad. Priorizá la salida larga sobre los intervalos.",["hills","hills2","hills2","easyBike"]),
    block("2027-04-05","Específico GFNY","GFNY","Ensayá terreno, alimentación y equipo de la carrera en una salida controlada.",["gfny","gfny2","gfny2","easyBike"]),
    block("2027-05-03","Taper · GFNY","GFNY","Reducí la duración, guardá energía y mantené un toque breve de ritmo.",["taperBike","raceBike"]),
    block("2027-05-17","Transición","El Cruce","Recuperá del ciclismo antes de volver al impacto de correr.",["reset","easyTrail","easyTrail"]),
    block("2027-06-07","Run base","El Cruce","Volvé al impacto de forma gradual alternando trote y caminata a un ritmo que permita conversar.",["run","run2","run2","easyTrail"]),
    block("2027-07-12","Fuerza y trail","El Cruce","Practicá caminar las pendientes y bajar con control. Conservá una bici suave para sumar minutos con poco impacto.",["trail","trail2","trail2","easyTrail"]),
    block("2027-08-16","Desnivel","El Cruce","Sumá tiempo en pendientes sostenibles. Practicá descensos sin apurar el paso.",["trail2","trails","trails2","easyTrail"]),
    block("2027-09-20","Días consecutivos","El Cruce","Probá una salida larga seguida de una corta al día siguiente. Conservá el segundo día fácil.",["trails","trails2","trails2","easyTrail"]),
    block("2027-11-01","Ensayo por etapas","El Cruce","Probá mochila, calzado y alimentación en días consecutivos. Revisá qué podrías repetir durante la prueba.",["stages","stages2","stages","easyTrail"]),
    block("2027-12-01","Ventana de carrera","El Cruce","Confirmá la fecha oficial y ubicá el taper con tu coach. El calendario conserva sesiones suaves hasta entonces.",["taperTrail","easyTrail"])
  ];
  const shorthand = {
    a:"Strength A", b:"Strength B", e:"Easy Ride", hill:"Hill Ride", long:"Long Ride",
    run:"Run / Walk", climb:"Hill Run", trail:"Long Trail", walk:"Walk", off:"Rest", mobility:"Mobility"
  };
  const recoveryWeeks = new Set(["easyBike","easyTrail","reset"]);
  const plusDays = (date,days)=>new Date(Date.parse(date)+days*86400000).toISOString().slice(0,10);

  function phase(date) {
    const index = blocks.findLastIndex(block=>block.start<=date);
    const active = blocks[Math.max(0,index)];
    const offset = Math.max(0,Math.floor((Date.parse(date)-Date.parse(active.start))/604800000));
    const pattern = active.pattern[offset%active.pattern.length];
    return {...active,pattern,recovery:recoveryWeeks.has(pattern)};
  }
  function reference(date) {
    if (date < blocks[0].start || date > "2027-12-31") return {type:"Rest",minutes:0};
    if (date === races[0].date) return {type:"GFNY — race day",minutes:0};
    const day = (new Date(date).getUTCDay()+6)%7;
    const [,key,minutes="0"] = /^([a-z]+)(\d*)$/.exec(weeks[phase(date).pattern].split(" ")[day]);
    return {type:shorthand[key],minutes:Number(minutes)};
  }

  // Side-view start and finish figures. Each pose has head, shoulder, hip, knee, foot, elbow, and hand points.
  const moves = {
    squat:{name:"Goblet Squat",sets:2,reps:8,rest:75,cue:"Sostené la carga cerca del pecho. Bajá entre las caderas con el pie entero apoyado y subí sin rebote.",
      poses:[[21,10,22,20,24,34,24,46,24,58,32,29,31,22],[28,17,28,27,18,41,36,44,29,58,38,33,38,25]]},
    hinge:{name:"Romanian Deadlift",sets:2,reps:8,rest:90,cue:"Flexioná apenas las rodillas. Llevá la cadera atrás con la carga cerca de las piernas; volvé cuando sientas tensión en los isquiotibiales.",
      poses:[[23,10,23,20,24,34,24,46,24,58,29,31,29,41],[42,22,37,28,17,34,26,47,26,58,38,39,37,49]]},
    split:{name:"Split Squat",sets:2,reps:6,side:true,rest:75,cue:"Un pie adelante y otro atrás. Bajá de forma vertical y empujá el suelo con el pie delantero. Cambiá de lado antes de descansar.",
      poses:[[25,9,25,18,25,33,38,44,47,58,18,31,21,39],[26,16,26,25,26,40,44,44,47,58,19,37,22,44]],
      extra:["M25 33l-10 12-10 13","M26 40l-11 11-10 7"]},
    step:{name:"Step-up",sets:2,reps:6,side:true,rest:75,cue:"Usá un escalón firme y bajo. Apoyá todo el pie, subí usando esa pierna y bajá despacio.",
      poses:[[19,12,19,22,20,35,29,43,43,43,26,30,22,38],[34,3,33,12,33,24,35,33,38,43,40,20,35,26]],
      extra:["M20 35l-1 12v11M37 58V44h21","M33 24l-9 10-6 12M37 58V44h21"]},
    calf:{name:"Calf Raise",sets:2,reps:12,rest:45,cue:"Sostenete si hace falta. Elevá los talones, pausá un segundo y bajá sin dejar caer el peso.",
      poses:[[22,10,22,20,23,34,23,46,24,58,33,27,39,24],[22,6,22,16,23,30,23,43,27,54,33,23,39,23]],
      extra:["M24 58h9","M27 54l6 4"]},
    plank:{name:"Plank",sets:2,reps:20,unit:"s",rest:45,cue:"Hombros encima de los codos; costillas y pelvis alineadas. Respirá durante todo el apoyo.",
      poses:[[46,31,41,38,25,45,20,54,10,58,43,56,53,56],[47,27,42,35,26,40,15,46,9,57,43,55,54,55]]},
    bridge:{name:"Glute Bridge",sets:2,reps:10,rest:45,cue:"Apoyá ambos pies. Elevá la cadera apretando los glúteos y bajá con control, sin arquear la espalda.",
      poses:[[11,50,18,55,31,56,42,42,50,58,21,58,28,58],[11,50,18,55,32,42,43,40,50,58,20,58,29,58]]}
  };

  const workouts = {
    easyRide:{sport:"ride",name:"Easy Ride",effort:"RPE 3–4/10 · conversacional",goal:"Sumar resistencia aeróbica y practicar un pedaleo fluido.",place:"Ruta llana y segura o rodillo.",warm:"Pedaleá con un cambio liviano; aumentá la cadencia de a poco.",work:"Pedaleá sentado con presión pareja. Mantené una intensidad que te deje conversar.",cool:"Aflojá el cambio y dejá bajar la respiración."},
    hillRide:{sport:"ride",name:"Hill Ride",effort:"RPE 5–6/10 · frases cortas en subida",goal:"Aprender a sostener el esfuerzo de una subida sin salir demasiado fuerte.",place:"Subida sin cruces o rodillo con resistencia ajustable.",warm:"Pedaleá suave, acelerando la cadencia durante los últimos dos minutos.",interval:{count:3,hard:5,easy:3,work:"Subí sentado, con un cambio liviano y esfuerzo parejo.",recover:"Pedaleá suave hasta volver a conversar."},cool:"Pedaleá suave hasta que la respiración se normalice."},
    longRide:{sport:"ride",name:"Long Ride",effort:"RPE 3–4/10 · conversacional",goal:"Sostener tiempo en sillín y ensayar la alimentación para GFNY.",place:"Circuito seguro con regreso corto y opciones de cargar agua.",warm:"Empezá con un cambio fácil y los primeros minutos bien controlados.",work:"Sostené una intensidad conversacional. En subidas, bajá un cambio; usá un aviso cada 20–30 min para revisar agua y combustible.",cool:"Terminá con pedaleo fácil y anotá qué comiste y cómo te cayó."},
    run:{sport:"run",name:"Run / Walk",effort:"RPE 3–4/10 · conversacional",goal:"Acumular tiempo de pie con impacto moderado y técnica estable.",place:"Superficie llana o cinta con inclinación baja.",warm:"Caminá rápido y soltá los tobillos antes de trotar.",interval:{count:6,hard:3,easy:1,work:"Trotá con pasos cortos a ritmo conversacional.",recover:"Caminá. Reanudá solo si podés hablar en frases completas."},cool:"Terminá caminando y dejá que la frecuencia respiratoria baje."},
    hillRun:{sport:"trail",name:"Hill Run",effort:"RPE 4–5/10",goal:"Practicar la transición entre trote y caminata en ascenso.",place:"Pendiente estable, sendero fácil o cinta inclinada.",warm:"Caminá y trotá suave en llano antes de acercarte a la pendiente.",interval:{count:4,hard:4,easy:3,work:"Subí caminando rápido o trotando sin perder el control de la respiración.",recover:"Volvé caminando; en bajada usá pasos cortos."},cool:"Caminá en llano hasta sentir que podés respirar con calma."},
    trail:{sport:"trail",name:"Long Trail",effort:"RPE 3–4/10 · conversacional",goal:"Practicar tiempo de pie, caminar pendientes y bajar con control para El Cruce.",place:"Sendero conocido y con escapatorias, o cinta inclinada en tramos.",warm:"Caminá primero y soltá las piernas en terreno fácil.",work:"Caminá las subidas antes de quedarte sin aire. En bajada acortá el paso, mirá el terreno y desacelerá si perdés control.",cool:"Cerrá en terreno fácil y registrá el desnivel real si lo mediste."},
    strengthA:{sport:"strength",name:"Strength A",effort:"Terminá cada serie pudiendo hacer 2–3 reps más",goal:"Fortalecer caderas y piernas para sostener el pedaleo y el apoyo al correr.",place:"Gimnasio o espacio con mancuernas.",warm:"Mové tobillos y caderas. Hacé una serie fácil de cada uno de los dos primeros movimientos.",work:"Hacé un ejercicio por vez. Empezá sin peso si estás aprendiendo el movimiento.",cool:"Caminá suave y anotá la carga, las series y las repeticiones.",moves:["squat","hinge","calf","plank"]},
    strengthB:{sport:"strength",name:"Strength B",effort:"Terminá cada serie pudiendo hacer 2–3 reps más",goal:"Mejorar la estabilidad de una pierna y el control en subidas y bajadas.",place:"Gimnasio o escalón firme con un punto de apoyo.",warm:"Hacé movilidad de cadera y tobillo. Ensayá cada movimiento primero sin peso.",work:"Alterná lados con control. Usá una altura que te permita subir sin impulso.",cool:"Soltá las piernas y anotá las cargas y las repeticiones reales.",moves:["step","split","bridge","plank"]},
    body:{sport:"strength",name:"Bodyweight Strength",effort:"Terminá cada serie pudiendo hacer 2–3 reps más",goal:"Mantener el gesto de fuerza durante un viaje sin necesidad de equipo.",place:"Habitación o zona despejada.",warm:"Caminá en el lugar y probá el rango de movimiento sin apuro.",work:"Completá una ronda sin peso. Si no tenés base estable, elegí el movimiento en el piso.",cool:"Caminá suave y recuperá la respiración.",moves:["squat","bridge","plank"]},
    walk:{sport:"rest",name:"Walk",effort:"RPE 2–3/10",goal:"Moverte sin sumar fatiga y conservar la rutina.",place:"Ruta llana, parque o cinta.",warm:"Salí a un paso tranquilo.",work:"Caminá a un ritmo que puedas mantener hablando cómodamente.",cool:"Bajá el paso durante los últimos minutos."},
    mobility:{sport:"rest",name:"Mobility",effort:"RPE 1–2/10",goal:"Mover tobillos y caderas con poca carga.",place:"Espacio despejado.",warm:"Caminá suave.",work:"Hacé círculos de tobillo, movilidad de cadera y movimientos suaves de hombros. Usá un rango cómodo y respirá.",cool:"Volvé a una posición cómoda y dejá bajar el esfuerzo."},
    race:{sport:"ride",name:"Race Day · GFNY",effort:"Ritmo acordado y sostenible al inicio",goal:"Ejecutar el plan de ritmo, equipo y combustible que ya probaste.",place:"Recorrido y horarios publicados por la organización.",warm:"Revisá frenos, presión, agua y combustible. Si hay espacio, rodá suave 10–15 min.",work:"Salí controlado; en las primeras subidas mantené margen. Aplicá el plan de combustible ensayado y usá los puestos previstos.",cool:"Cuando sea seguro, pedaleá muy suave y recuperá con líquidos y comida tolerada."},
    rest:{sport:"rest",name:"Rest Day",effort:"Sin carga programada",goal:"Asimilar el entrenamiento y llegar fresco a la siguiente sesión.",place:"El lugar que te permita descansar.",warm:"No hace falta preparar una sesión.",work:"Tomate el día libre de entrenamiento estructurado. Si querés moverte, elegí un paseo cómodo.",cool:"Priorizá comidas habituales y sueño."},
    other:{sport:"other",effort:"RPE 3–4/10 como referencia",goal:"Completar el objetivo que anotaste para esta sesión a una intensidad controlada.",place:"Espacio seguro para la actividad que elegiste.",warm:"Empezá a intensidad baja y ensayá el gesto con calma.",work:"Sostené la parte central a un esfuerzo en el que puedas hablar. Evitá convertir una sesión sin pauta de intensidad en un esfuerzo máximo.",cool:"Terminá más suave que la parte central."}
  };

  function keyFor(name) {
    const value = name.trim().toLowerCase();
    if (/gfny.*race/.test(value)) return "race";
    if (/bodyweight|sin equipo/.test(value)) return "body";
    if (/strength b|fuerza b/.test(value)) return "strengthB";
    if (/strength|fuerza/.test(value)) return "strengthA";
    if (/long ride|salida larga en bici/.test(value)) return "longRide";
    if (/hill ride/.test(value)) return "hillRide";
    if (/ride|cycling|bici/.test(value)) return "easyRide";
    if (/hill run/.test(value)) return "hillRun";
    if (/trail|hike|senderismo/.test(value)) return "trail";
    if (/run|trote|correr/.test(value)) return "run";
    if (/mobility|movilidad/.test(value)) return "mobility";
    if (/walk|caminata/.test(value)) return "walk";
    if (/^(rest|descanso)$/.test(value)) return "rest";
    return "other";
  }
  function discipline(type) {
    return workouts[keyFor(type)].sport;
  }
  function prescribe(session) {
    const key = keyFor(session.type);
    const template = workouts[key];
    const minutes = session.minutes;
    const warm = Math.min(10,Math.floor(minutes*.24));
    const cool = Math.min(7,Math.floor(minutes*.17));
    const main = minutes-warm-cool;
    const isRest = key==="rest";
    const isRace = key==="race";
    const intervals = template.interval;
    const rounds = intervals ? Math.min(intervals.count,Math.floor(main/(intervals.hard+intervals.easy))) : 0;
    const remaining = rounds ? main-rounds*(intervals.hard+intervals.easy) : 0;
    let execute = template.work;
    if (rounds) {
      execute = rounds+" × ("+intervals.hard+" min de trabajo + "+intervals.easy+" min suaves). "
        +intervals.work+" "+intervals.recover+(remaining?" Completá "+remaining+" min suaves al final.":"");
    } else if (intervals) {
      execute = "Mantené toda la parte central a ritmo conversacional. Alterná con caminata o pedaleo más fácil cuando haga falta.";
    }
    const sets = main>=20 ? 2 : 1;
    const exercises = minutes>=8 && template.moves
      ? template.moves.slice(0,Math.min(template.moves.length,Math.max(1,Math.floor(main/4))))
        .map(id=>({id,...moves[id],sets})) : [];
    if (template.moves && !exercises.length) execute = "Hacé una práctica suave sin peso del primer movimiento de la biblioteca.";
    if (exercises.length) execute += " Si el tiempo se termina, dejá los ejercicios restantes para otra sesión.";
    return {...template,key,name:template.name || session.type,exercises,
      intervals:rounds ? {rounds,work:intervals.hard,rest:intervals.easy,remaining} : null,parts:[
      {label:"Warm-up",minutes:warm,text:template.warm},
      {label:"Main set",minutes:main,text:execute},
      {label:"Cool-down",minutes:cool,text:template.cool}
    ],durationLabel:isRace ?"Según el recorrido":isRest ?"Sin sesión programada":minutes+" min"};
  }
  function fuel(sport,minutes,isRace=false) {
    if (isRace || (["ride","run","trail"].includes(sport) && minutes>=75)) return {
      title:"Practicá el combustible",text:"Llevá agua y carbohidratos que ya toleres. Como punto de partida para sesiones largas, probá 30–60 g de carbohidratos por hora en porciones pequeñas. Ajustá los líquidos por calor y sudor; registrá cómo te cayó. En carrera usá lo que ya ensayaste."
    };
    if (sport==="strength") return {title:"Llegá con energía",text:"Comé normalmente. Si hace horas que no comés, probá una colación conocida antes. Después incluí proteína y carbohidratos en tu próxima comida."};
    return {title:"Agua y alimentación habitual",text:"Para una sesión corta, tomá agua según sed y condiciones. Comé normalmente antes y después; llevá una colación si salís con hambre."};
  }
  function recovery(sport,minutes) {
    if (sport==="strength") return "Si mañana sentís rigidez, empezá suave y reevaluá tras el calentamiento. Anotá cómo te sentiste y mantené el peso si perdiste técnica.";
    if (sport==="rest") return "Priorizá una noche de sueño regular. Si hay fatiga acumulada, conservá el descanso en vez de recuperar sesiones perdidas.";
    return minutes>=75
      ? "En la próxima comida, reponé líquidos y comé una combinación de carbohidratos y proteína. Dejá la siguiente sesión suave si seguís fatigado."
      : "Cerrá con el cool-down. Si el esfuerzo fácil se sintió alto, reducí la próxima sesión o cambiála por una caminata.";
  }

  const progression = [
    "Aumentá una cosa por vez: duración, pendiente o intensidad. Dejá en fácil cualquier sesión que se sienta exigente desde el calentamiento.",
    "Cuando retomes después de una pausa, empezá con una versión más corta y fácil. Aumentá gradualmente cuando la sesión se sienta normal y hayas recuperado bien.",
    "Dejá al menos un día fácil entre sesiones exigentes. Si un dolor cambia cómo corrés o pedaleás, frená la sesión. Si persiste o empeora, consultá a un profesional."
  ];

  const milestones = [
    {race:"GFNY",label:"Salida continua de 90 min",detail:"Primer ensayo sostenido de ritmo y equipo.",match:log=>discipline(log.type)==="ride" && log.minutes>=90},
    {race:"GFNY",label:"Combustible durante una salida larga",detail:"Una salida de 90 min o más con carbohidratos registrados el mismo día; evaluá tu tolerancia.",match:(log,nutrition)=>discipline(log.type)==="ride" && log.minutes>=90 && nutrition.some(note=>note.date===log.date && Number(note.carbs)>0)},
    {race:"El Cruce",label:"Trail de 75 min",detail:"Ensayo de ritmo sostenible a pie sobre terreno irregular.",match:log=>discipline(log.type)==="trail" && log.minutes>=75},
    {race:"El Cruce",label:"Dos días consecutivos a pie",detail:"Dos sesiones de Running o Trail de 45 min o más en días seguidos.",match:(log,_,logs)=>["run","trail"].includes(discipline(log.type)) && log.minutes>=45 && logs.some(next=>next.date===plusDays(log.date,1) && ["run","trail"].includes(discipline(next.type)) && next.minutes>=45)},
    {race:"El Cruce",label:"500 m de subida registrados",detail:"Un ensayo con desnivel de Trail medido en una sola sesión.",match:log=>discipline(log.type)==="trail" && log.elevation>=500}
  ];
  return {blocks,races,moves,sports,milestones,progression,phase,reference,prescribe,discipline,fuel,recovery,plusDays};
})();

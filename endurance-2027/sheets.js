"use strict";

const EnduranceSheets = (() => {
  const SCHEMA = {
    Profile: ["id","name","age","base","hours","goal","run","bike"],
    "Training Plan": ["id","type","minutes","travel","removed"],
    Workouts: ["id","date","type","minutes","rpe","distance","archived","elevation_m","strength_sets"],
    Nutrition: ["id","date","carbs","water","note"],
    Recovery: ["id","date","energy","fatigue","sleep"],
    Travel: ["id","label","start","end","availability","removed"],
    Admin: ["id","checked","removed"],
    Gear: ["id","checked","removed"],
    Settings: ["id","notes","last_backup_at","race_deadlines"]
  };
  const originalColumns = {Workouts:7, Settings:3};
  const META = "endurance-record";
  const metaValue = (name, id) => JSON.stringify([name, id]);
  const quote = title => "'" + title.replaceAll("'","''") + "'";
  const rowsById = rows => new Map(rows.map(row => [row.id,row]));
  const equalCell = (a,b) => (a ?? "") === (b ?? "");
  const extensions = {Workouts:["minutes","rpe","distance"],"Training Plan":["minutes"]};
  const boolean = {Admin:["checked","removed"],Gear:["checked","removed"],Travel:["removed"],Workouts:["archived"],"Training Plan":["travel","removed"]};
  const escapes = new Set(["__proto__","constructor","prototype"]);
  const validateId = id => typeof id === "string" && id.trim() === id
    && id.length > 0 && id.length <= 180 && !escapes.has(id);

  function unpack(name, rows) {
    const columns = SCHEMA[name];
    const required = originalColumns[name] ?? columns.length;
    const allowed = columns.every((column,index)=>{
      const header = rows[0]?.[index];
      return header===column || (index>=required && (header==null || header==="")
        && rows.slice(1).every(row=>row[index]==null || row[index]===""));
    });
    if (!allowed) throw Error("Encabezados inválidos: " + name);
    const ids = new Set();
    return rows.slice(1).flatMap((cells,index) => {
      if (!cells.some(cell => cell !== "")) return [];
      const id = String(cells[0] ?? "");
      if (!validateId(id) || ids.has(id)) throw Error("ID vacío, inválido o duplicado en " + name);
      ids.add(id);
      const row = Object.fromEntries(columns.map((column,i) => [column, cells[i] ?? ""]));
      row.id = id;
      for (const column of extensions[name] ?? []) {
        if (row[column] === "" && column === "minutes") throw Error("Faltan minutos en " + name);
        row[column] = Number(row[column] || 0);
        if (!Number.isFinite(row[column])) throw Error("Número inválido en " + name);
      }
      for (const column of boolean[name] ?? []) {
        if (![true,false,"","TRUE","FALSE","true","false"].includes(row[column])) throw Error("Valor lógico inválido en " + name);
        row[column] = row[column] === true || String(row[column]).toLowerCase() === "true";
      }
      for (const column of ["date","start","end"]) {
        if (typeof row[column] === "number") {
          row[column] = new Date(Date.UTC(1899,11,30)+Math.floor(row[column])*86400000).toISOString().slice(0,10);
        }
      }
      for (const column of columns) {
        if (![...(extensions[name] ?? []),...(boolean[name] ?? [])].includes(column)) row[column] = String(row[column]);
      }
      return [{...row, rowIndex:index+1}];
    });
  }

  function decode(tables) {
    const omit = (row, ...keys) => Object.fromEntries(Object.entries(row).filter(([key]) => !["rowIndex","removed",...keys].includes(key)));
    const singleton = name => {
      const rows = tables[name];
      if (rows.length !== 1 || rows[0].id !== name.toLowerCase()) throw Error("Falta la fila de " + name);
      return rows[0];
    };
    const plan = tables["Training Plan"].filter(row=>!row.removed);
    if (plan.some(row=>! /^(base|override):\d{4}-\d{2}-\d{2}$/.test(row.id))) throw Error("ID inválido en Training Plan");
    const settings = singleton("Settings");
    function workout(row) {
      const log = omit(row,"elevation_m","strength_sets");
      if (row.elevation_m !== "") log.elevation = Number(row.elevation_m);
      if (row.strength_sets !== "") log.strength = JSON.parse(row.strength_sets);
      return log;
    }
    return {
      snapshot:{
        version:3, profile:omit(singleton("Profile"),"id"),
        overrides:Object.fromEntries(plan.filter(row=>row.id.startsWith("override:")).map(row=>[row.id.slice(9),omit(row,"id")])),
        schedule:Object.fromEntries(plan.filter(row=>row.id.startsWith("base:")).map(row=>[row.id.slice(5),omit(row,"id","travel")])),
        ...Object.fromEntries(Object.entries({logs:"Workouts",nutrition:"Nutrition",recovery:"Recovery",trips:"Travel"})
          .map(([key,name])=>[key,tables[name].filter(row=>!row.removed).map(name==="Workouts"?workout:row=>omit(row))])),
        checks:Object.fromEntries(tables.Admin.filter(row=>!row.removed).map(row=>[row.id,row.checked])),
        gear:Object.fromEntries(tables.Gear.filter(row=>!row.removed).map(row=>[row.id,row.checked])),
        notes:settings.notes,
        raceDeadlines:settings.race_deadlines ? JSON.parse(settings.race_deadlines) : {}
      },
      lastBackup:settings.last_backup_at || null
    };
  }

  function encode(snapshot) {
    return {
      Profile:[{id:"profile",...snapshot.profile, hours:String(snapshot.profile.hours)}],
      "Training Plan":[...Object.entries(snapshot.schedule).map(([date,row])=>({id:"base:"+date,...row,travel:false})),
        ...Object.entries(snapshot.overrides).map(([date,row])=>({id:"override:"+date,...row}))],
      Workouts:snapshot.logs.map(log=>({...log,rpe:log.rpe??0,distance:log.distance??0,archived:!!log.archived,
        elevation_m:log.elevation??"", strength_sets:log.strength?.length?JSON.stringify(log.strength):""})),
      Nutrition:snapshot.nutrition, Recovery:snapshot.recovery, Travel:snapshot.trips,
      Admin:Object.entries(snapshot.checks).map(([id,checked])=>({id,checked})),
      Gear:Object.entries(snapshot.gear).map(([id,checked])=>({id,checked})),
      Settings:[{id:"settings",notes:snapshot.notes,
        race_deadlines:Object.keys(snapshot.raceDeadlines).length?JSON.stringify(snapshot.raceDeadlines):""}]
    };
  }

  function cell(value) {
    if (typeof value === "boolean") return {userEnteredValue:{boolValue:value}};
    if (typeof value === "number") return {userEnteredValue:{numberValue:value}};
    return {userEnteredValue:{stringValue:String(value ?? "")}};
  }

  function metadataId(value, occupied) {
    let hash = 2166136261;
    for (const char of value) hash = Math.imul(hash ^ char.codePointAt(0),16777619);
    let id = (hash >>> 1) || 1;
    while (occupied.has(id)) id = id === 2147483647 ? 1 : id+1;
    occupied.add(id);
    return id;
  }

  function api(token, apiOrigin = "https://sheets.googleapis.com") {
    async function request(url, body, method) {
      const controller = new AbortController();
      const timer = setTimeout(()=>controller.abort(),20000);
      try {
        const response = await fetch(url,{
          method:method ?? (body ? "POST" : "GET"),
          headers:{Authorization:"Bearer "+token,...(body?{"Content-Type":"application/json"}:{})},
          body:body?JSON.stringify(body):undefined,cache:"no-store",credentials:"omit",redirect:"error",signal:controller.signal
        });
        if (!response.ok) {
          const error = Error("HTTP " + response.status);
          error.status = response.status;
          throw error;
        }
        return await response.json();
      } finally {
        clearTimeout(timer);
      }
    }
    const endpoint = id => apiOrigin + "/v4/spreadsheets/" + encodeURIComponent(id);
    async function spreadsheet(id) {
      return request(endpoint(id)+"?fields=spreadsheetId,spreadsheetUrl,sheets(properties(sheetId,title),developerMetadata),developerMetadata");
    }
    return {
      async identity() {
        const host = apiOrigin === "https://sheets.googleapis.com" ? "https://openidconnect.googleapis.com" : apiOrigin;
        const identity = await request(host+"/v1/userinfo");
        if (typeof identity.sub !== "string" || !identity.sub) throw Error("Cuenta de Google inválida");
        return identity.sub;
      },
      async create() {
        const sheets = Object.keys(SCHEMA).map((title,index)=>({
          properties:{sheetId:index+1,title,gridProperties:{frozenRowCount:1}}
        }));
        return (await request(apiOrigin+"/v4/spreadsheets",{properties:{title:"Endurance 2027"},sheets})).spreadsheetId;
      },
      async initialize(id,snapshot) {
        const source = await spreadsheet(id);
        const ranges = Object.keys(SCHEMA).map(name=>"ranges="+encodeURIComponent(quote(name))).join("&");
        const existing = await request(endpoint(id)+"/values:batchGet?"+ranges);
        if (existing.valueRanges.some(range=>range.values?.some(row=>row.some(value=>value!=="")))) {
          throw Error("La hoja ya contiene datos. Revisá los encabezados antes de vincularla.");
        }
        const rows = encode(snapshot);
        const requests = Object.entries(SCHEMA).map(([name,columns])=>({
          updateCells:{
            start:{sheetId:source.sheets.find(sheet=>sheet.properties.title===name).properties.sheetId,rowIndex:0,columnIndex:0},
            rows:[{values:columns.map(cell)},...rows[name].map(row=>({values:columns.map(column=>cell(column==="removed"?false:row[column]))}))],
            fields:"userEnteredValue"
          }
        }));
        await request(endpoint(id)+":batchUpdate",{requests});
      },
      async read(id) {
        const sheet = await spreadsheet(id);
        const ranges = Object.keys(SCHEMA).map(name=>"ranges="+encodeURIComponent(quote(name))).join("&");
        const response = await request(endpoint(id)+"/values:batchGet?valueRenderOption=UNFORMATTED_VALUE&"+ranges);
        const tables = Object.fromEntries(Object.keys(SCHEMA).map((name,index)=>[name,unpack(name,response.valueRanges[index]?.values ?? [])]));
        const headers = Object.fromEntries(Object.keys(SCHEMA).map((name,index)=>[name,response.valueRanges[index].values[0]]));
        return {...decode(tables),tables,sheet,headers};
      },
      async write(id, remote, snapshot) {
        const desired = encode(snapshot);
        const known = new Map();
        const occupied = new Set();
        const all = [remote.sheet,...remote.sheet.sheets].flatMap(sheet=>sheet.developerMetadata ?? []);
        for (const item of all) {
          occupied.add(item.metadataId);
          if (item.metadataKey === META && item.location?.dimensionRange?.dimension === "ROWS") {
            if (known.has(item.metadataValue)) throw Error("Metadatos de fila duplicados");
            known.set(item.metadataValue,item);
          }
        }
        const headers = [];
        const claims = [];
        const inserts = [];
        const patches = [];
        for (const [name, columns] of Object.entries(SCHEMA)) {
          const sheetId = remote.sheet.sheets.find(sheet=>sheet.properties.title===name).properties.sheetId;
          columns.forEach((column,index)=>{
            if (remote.headers[name][index] === column) return;
            headers.push({updateCells:{
              start:{sheetId,rowIndex:0,columnIndex:index},rows:[{values:[cell(column)]}],fields:"userEnteredValue"
            }});
          });
          const existing = rowsById(remote.tables[name]);
          const wanted = rowsById(desired[name]);
          // Workouts are archived. Temporary plan overrides and other intentional removals clear their row.
          for (const row of existing.values()) {
            if (wanted.has(row.id)) continue;
            if (!columns.includes("removed") || row.removed) continue;
            prepare(row.id,row,columns.map(column=>column==="removed" ? true : null));
          }
          for (const row of wanted.values()) {
            const old = existing.get(row.id);
            const changes = columns.map(column=>{
              const value = column==="removed" ? false : row[column] ?? "";
              return column==="last_backup_at" || (old && equalCell(old[column],value)) ? null : value;
            });
            if (changes.some(value=>value!==null)) prepare(row.id,old,changes);
          }
          function prepare(rowId, old, changes) {
            const value = metaValue(name,rowId);
            const knownRow = known.get(value);
            const rowIndex = old ? old.rowIndex : 1;
            if (knownRow && (!old || knownRow.location.dimensionRange.sheetId !== sheetId
                || knownRow.location.dimensionRange.startIndex !== rowIndex)) {
              throw Error("La fila se movió o cambió de ID. Revisá la hoja " + name);
            }
            const tag = knownRow?.metadataId ?? metadataId(value,occupied);
            if (!old) {
              inserts.push({insertDimension:{range:{sheetId,dimension:"ROWS",startIndex:1,endIndex:2},inheritFromBefore:false}});
              inserts.push({updateCells:{start:{sheetId,rowIndex:1,columnIndex:0},rows:[{values:changes.map(cell)}],fields:"userEnteredValue"}});
            }
            if (!knownRow) (old ? claims : inserts).push({createDeveloperMetadata:{developerMetadata:{
              metadataId:tag,metadataKey:META,metadataValue:value,visibility:"DOCUMENT",
              location:{dimensionRange:{sheetId,dimension:"ROWS",startIndex:rowIndex,endIndex:rowIndex+1}}
            }}});
            if (old) patches.push({id:rowId, dataFilter:{developerMetadataLookup:{metadataId:tag}},values:[changes]});
          }
        }
        if (headers.length || claims.length || inserts.length) {
          // Each insertion and its unique metadata ID are committed in the same atomic batch.
          await request(endpoint(id)+":batchUpdate",{requests:[...headers,...claims,...inserts]});
        }
        if (patches.length) {
          const checked = await request(endpoint(id)+"/values:batchGetByDataFilter",{
            valueRenderOption:"UNFORMATTED_VALUE",dataFilters:patches.map(patch=>patch.dataFilter)
          });
          const matched = new Map(checked.valueRanges.flatMap(item=>item.dataFilters.map(filter=>[
            filter.developerMetadataLookup.metadataId,String(item.valueRange.values?.[0]?.[0] ?? "")
          ])));
          if (patches.some(patch=>matched.get(patch.dataFilter.developerMetadataLookup.metadataId)!==patch.id)) {
            throw Error("Los IDs cambiaron durante la sincronización. Revisá la hoja.");
          }
          await request(endpoint(id)+"/values:batchUpdateByDataFilter",{
            valueInputOption:"RAW",data:patches.map(({dataFilter,values})=>({dataFilter,values}))
          });
        }
      }
    };
  }

  function fromBackup(backup) {
    if (backup?.format !== "endurance-sheets-v1") return backup;
    const tables = Object.fromEntries(Object.keys(SCHEMA).map(name=>[name,unpack(name,backup.tables?.[name] ?? [])]));
    return decode(tables).snapshot;
  }
  return {api,fromBackup};
})();

const assert = require("node:assert/strict");
const {createServer} = require("node:http");
const {readFile} = require("node:fs/promises");
const {join} = require("node:path");
const {chromium,devices} = require("playwright");

const sheetId = "synthetic-workbook";
const clientId = "synthetic.apps.googleusercontent.com";
const types = new Map([[".html","text/html"],[".js","text/javascript"],[".css","text/css"],
  [".webmanifest","application/manifest+json"],[".png","image/png"],[".webp","image/webp"]]);
let workbook;
let dropInsertResponse = false;
let dropped = 0;
const array = item => item.rows.map(row=>row.values.map(cell=>Object.values(cell.userEnteredValue)[0]));
const clone = structuredClone;

function handleApi(request,url,body) {
  assert.equal(request.headers.authorization,"Bearer synthetic-token");
  if (url.pathname==="/v1/userinfo") return {sub:"synthetic-user"};
  if (url.pathname==="/v4/spreadsheets") {
    assert.equal(workbook,undefined);
    workbook = body.sheets.map(({properties})=>({properties,developerMetadata:[],rows:[]}));
    return {spreadsheetId:sheetId};
  }
  const base = "/v4/spreadsheets/"+sheetId;
  assert.ok(url.pathname.startsWith(base));
  const action = url.pathname.slice(base.length);
  if (!action) return {spreadsheetId:sheetId,sheets:workbook.map(({properties,developerMetadata})=>({properties,developerMetadata}))};
  if (action==="/values:batchGet") return {valueRanges:url.searchParams.getAll("ranges").map(range=>({
    values:workbook.find(sheet=>"'"+sheet.properties.title+"'"===range).rows
  }))};
  if (action===":batchUpdate") {
    const saved = clone(workbook);
    let inserted = false;
    for (const item of body.requests) {
      const patch = item.updateCells;
      const insert = item.insertDimension?.range;
      const claim = item.createDeveloperMetadata?.developerMetadata;
      const range = patch?.start ?? insert ?? claim.location.dimensionRange;
      const sheet = saved.find(sheet=>sheet.properties.sheetId===range.sheetId);
      if (patch) array(patch).forEach((values,target)=>{
        const row = sheet.rows[range.rowIndex+target] ?? [];
        values.forEach((value,column)=>{row[range.columnIndex+column]=value});
        sheet.rows[range.rowIndex+target]=row;
      });
      if (insert) {
        inserted = true;
        sheet.rows.splice(insert.startIndex,0,[]);
        for (const {location:{dimensionRange}} of sheet.developerMetadata) {
          if (dimensionRange.startIndex>=insert.startIndex) {
            dimensionRange.startIndex++;
            dimensionRange.endIndex++;
          }
        }
      }
      if (claim) {
        if (saved.some(sheet=>sheet.developerMetadata.some(tag=>tag.metadataId===claim.metadataId))) {
          return {error:{code:400,message:"Developer metadata ID already exists"}};
        }
        sheet.developerMetadata.push(claim);
      }
    }
    workbook = saved;
    if (inserted && dropInsertResponse) {
      dropInsertResponse = false;
      dropped++;
      return {drop:true};
    }
    return {};
  }
  function locate(filter) {
    const id = filter.developerMetadataLookup.metadataId;
    for (const sheet of workbook) {
      const meta = sheet.developerMetadata.find(item=>item.metadataId===id);
      if (meta) return sheet.rows[meta.location.dimensionRange.startIndex];
    }
    throw Error("Missing row metadata");
  }
  if (action==="/values:batchGetByDataFilter") return {valueRanges:body.dataFilters.map(filter=>({
    dataFilters:[filter],valueRange:{values:[locate(filter)]}
  }))};
  if (action==="/values:batchUpdateByDataFilter") {
    for (const item of body.data) {
      const row = locate(item.dataFilter);
      item.values[0].forEach((value,index)=>{if(value!==null)row[index]=value});
    }
    return {};
  }
  throw Error("Unexpected "+action);
}

const server = createServer(async (request,response)=>{
  try {
    const url = new URL(request.url,"http://127.0.0.1:"+server.address().port);
    if (url.pathname==="/v1/userinfo" || url.pathname.startsWith("/v4/spreadsheets")) {
      const buffers = [];
      for await (const chunk of request) buffers.push(chunk);
      const result = handleApi(request,url,buffers.length?JSON.parse(Buffer.concat(buffers)):null);
      if (result.drop) return response.destroy();
      return response.writeHead(result.error?.code ?? 200,{"Content-Type":"application/json"}).end(JSON.stringify(result));
    }
    const name = url.pathname.split("/").at(-1) || "index.html";
    const type = types.get(name.slice(name.lastIndexOf(".")));
    const files = ["index.html","app.css","app.js","cloud-config.js","sheets.js","sync.js","manifest.webmanifest","icon-192.png","icon-512.png","coaching.js","review-formats.js","coach-review.js","sw.js"];
    if (!type || !files.includes(name)) return response.writeHead(404).end();
    let body = await readFile(join(__dirname,name));
    if (name==="cloud-config.js") {
      body = "globalThis.ENDURANCE_CLOUD = "+JSON.stringify({appOrigin:url.origin,clientId,testApiOrigin:url.origin});
    }
    response.writeHead(200,{"Content-Type":type,"Cache-Control":"no-store"}).end(body);
  } catch (error) {
    console.error(error);
    response.writeHead(500).end();
  }
});

(async ()=>{
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const url = "http://127.0.0.1:"+server.address().port+"/pages/endurance-2027/";
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,args:["--no-sandbox"]});
    async function device() {
      const context=await browser.newContext(devices["iPhone 13"]);
      await context.addInitScript(()=>{
        globalThis.google={accounts:{oauth2:{initTokenClient(options){
          return {...options,requestAccessToken(){this.callback({access_token:"synthetic-token",expires_in:3600})}};
        }}}};
      });
      const page=await context.newPage();
      await page.clock.setFixedTime(new Date("2027-01-05T15:00:00Z"));
      page.on("dialog",dialog=>dialog.accept());
      await page.goto(url);
      return {context,page};
    }
    const first = await device();
    const {page,context} = first;
    function click(page,name) {return page.getByRole("button",{name,exact:true}).click()}
    function status(page,value) {
      const panel = page.locator("#sync-status").filter({hasText:value});
      return (value==="Sincronizado"?panel.filter({hasText:"Pendientes: 0"}):panel).waitFor({timeout:12000});
    }
    const tab = name => workbook.find(sheet=>sheet.properties.title===name);
    await click(page,"Conectar con Google");
    await status(page,"Sincronizado");
    assert.equal(tab("Training Plan").rows.length,383+1);
    // Simulate an existing workbook from the release before the optional fields.
    tab("Workouts").rows[0].length = 7;
    tab("Settings").rows.forEach(row=>{row.length = 3});
    await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
    await context.setOffline(true);
    await page.getByText("Registrar sesión",{exact:true}).click();
    await page.getByLabel("Minutos",{exact:true}).fill("29");
    await page.getByLabel("Desnivel positivo (m)",{exact:true}).fill("140");
    await page.getByLabel("Marcar el entrenamiento del día como completado",{exact:true}).uncheck();
    await click(page,"Guardar sesión");
    await status(page,"Pendientes: 1");
    await page.reload();
    await status(page,"Pendientes: 1");
    await context.setOffline(false);
    await click(page,"More");
    dropInsertResponse = true;
    await click(page,"Conectar con Google");
    await status(page,"Sincronizado");
    assert.equal(dropped,1);
    assert.equal(tab("Workouts").rows.length,2);
    assert.equal(tab("Workouts").rows[1][3],29);
    assert.equal(tab("Workouts").rows[0][7],"elevation_m");
    assert.equal(tab("Workouts").rows[1][7],140);
    tab("Workouts").rows[1][3] = 31; // A direct spreadsheet edit.
    tab("Settings").rows[1][2] = "2027-01-05T12:00:00Z";
    await click(page,"Sincronizar ahora");
    await status(page,"Sincronizado");
    await click(page,"Progress");
    await page.getByText(/31 min/).last().waitFor();

    // Concurrent edits to the same field require selection. Other remote fields survive.
    await context.setOffline(true);
    await click(page,"More");
    await page.getByLabel("Horas habituales disponibles",{exact:true}).fill("8");
    await click(page,"Guardar perfil");
    tab("Profile").rows[1][4] = "9";
    tab("Profile").rows[1][3] = "Synthetic remote field";
    await context.setOffline(false);
    await status(page,"Hay cambios simultáneos");
    await click(page,"Conservar cambios de este dispositivo");
    await status(page,"Sincronizado");
    assert.equal(tab("Profile").rows[1][4],"8");
    assert.equal(tab("Profile").rows[1][3],"Synthetic remote field");
    await page.getByLabel("Fecha límite · GFNY · inscripción",{exact:true}).fill("2027-01-20");
    await click(page,"Guardar fechas límite");
    await status(page,"Sincronizado");
    assert.equal(JSON.parse(tab("Settings").rows[1][3])["gfny-registration"],"2027-01-20");
    await click(page,"Plan");
    await click(page,"Diario");
    await click(page,"Día anterior");
    await page.getByText("Registrar sesión",{exact:true}).click();
    await page.getByLabel("Carga en kg",{exact:true}).first().fill("12");
    await click(page,"Guardar sesión");
    await status(page,"Sincronizado");
    const bikeId = tab("Workouts").rows.find(row=>row[3]===31)[0];
    const strength = tab("Workouts").rows.slice(1).find(row=>row[8]);
    const strengthSet = JSON.parse(strength[8])[0];
    assert.equal(strengthSet.kg,12);
    assert.equal(strengthSet.exercise,"squat");

    assert.ok(await page.evaluate(()=>Object.values(localStorage).every(value=>!value.includes("synthetic-token"))));


    // Device replacement and browser-storage deletion both start with an empty account cache.
    const replacement = await device();
    await replacement.page.getByLabel("ID de la hoja (vacío para crear una)").fill(sheetId);
    await click(replacement.page,"Conectar con Google");
    await status(replacement.page,"Sincronizado");
    await click(replacement.page,"Progress");
    await replacement.page.getByText(/31 min/).last().waitFor();
    await replacement.page.evaluate(()=>localStorage.clear());
    await replacement.page.reload();
    await replacement.page.getByLabel("ID de la hoja (vacío para crear una)").fill(sheetId);
    await click(replacement.page,"Conectar con Google");
    await status(replacement.page,"Sincronizado");

    // Restore a versioned workbook backup into a fresh synthetic spreadsheet.
    const backup = {format:"endurance-sheets-v1",tables:Object.fromEntries(workbook.map(sheet=>[sheet.properties.title,sheet.rows]))};
    await first.context.close();
    await replacement.context.close();
    workbook = undefined;
    const restored = await device();
    await click(restored.page,"Conectar con Google");
    await status(restored.page,"Sincronizado");
    await click(restored.page,"More");
    await restored.page.getByLabel("Importar backup",{exact:true}).setInputFiles({
      name:"synthetic.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(backup))
    });
    await restored.page.getByText("Guardado en este dispositivo.",{exact:true}).waitFor();
    await status(restored.page,"Sincronizado");
    await click(restored.page,"Progress");
    await restored.page.getByText(/31 min/).last().waitFor();
    assert.equal(tab("Workouts").rows.length,3);
    await click(restored.page,"More");
    await click(restored.page,"Regenerar el plan futuro");
    const restoredRide = tab("Workouts").rows.find(row=>row[0]===bikeId);
    assert.equal(restoredRide[3],31);
    assert.equal(restoredRide[7],140);
    assert.deepEqual(JSON.parse(tab("Workouts").rows.find(row=>row[0]===strength[0])[8])[0],strengthSet);
    assert.equal(JSON.parse(tab("Settings").rows[1][3])["gfny-registration"],"2027-01-20");
    console.log("PASS Sheets API simulation: offline reload, ambiguous-write retry, direct edits, conflict resolution, replacement, deletion and backup restore");
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});

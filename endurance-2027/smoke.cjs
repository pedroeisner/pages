const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const { readFile } = require("node:fs/promises");
const { join } = require("node:path");
const { chromium, devices } = require("playwright");

const types = {
  "index.html":"text/html", "app.css":"text/css", "app.js":"text/javascript",
  "cloud-config.js":"text/javascript", "sheets.js":"text/javascript", "sync.js":"text/javascript",
  "sw.js":"text/javascript", "manifest.webmanifest":"application/manifest+json",
  "icon-192.png":"image/png", "icon-512.png":"image/png", "coaching.js":"text/javascript"
};
let release = 1;
const server = createServer(async (request,response) => {
  const path = new URL(request.url,"http://localhost").pathname;
  const scope = "/pages/endurance-2027/";
  if (path === "/test-client") {
    response.writeHead(200,{"Content-Type":"text/html"}).end("<!doctype html><title>Update test</title>");
    return;
  }
  const name = path.slice(scope.length) || "index.html";
  if (!path.startsWith(scope) || !Object.hasOwn(types,name)) {
    response.writeHead(404).end();
    return;
  }
  const file = await readFile(join(__dirname,name));
  const body = name==="sw.js" ? file.toString().replace(/(const cacheName = .*);/,'$1 + ":test-'+release+'";') : file;
  response.writeHead(200,{"Content-Type":types[name],"Cache-Control":"no-store"}).end(body);
});
const key = "endurance-2027:v1";

async function exercise(browser, options) {
  const context = await browser.newContext(options);
  let page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("dialog", dialog => dialog.accept());
  await page.clock.setFixedTime(new Date("2027-01-05T15:00:00Z"));
  await page.addInitScript(key => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
      version: 1, profile: {}, logs: [], trips: [], checks: {}, gear: {}
    }));
  }, key);
  const url = "http://127.0.0.1:"+server.address().port+"/pages/endurance-2027/";
  await page.goto(url);
  if (options.hasTouch) {
    const cdp = await context.newCDPSession(page);
    const {width,height} = page.viewportSize();
    const point = {x:Math.round(width/2),y:Math.round(height/3),gestureSourceType:"touch"};
    const scale = () => page.evaluate(() => visualViewport.scale);
    const initialScale = await scale();
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).touchAction),"manipulation");
    await cdp.send("Input.synthesizeTapGesture",{...point,tapCount:2});
    assert.equal(await scale(),initialScale);
    const touches = offset => [
      {x:point.x-offset,y:point.y,id:1},
      {x:point.x+offset,y:point.y,id:2}
    ];
    await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:touches(15)});
    for (let offset=25;offset<=105;offset+=12) {
      await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:touches(offset)});
    }
    await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    await page.waitForFunction(initial => visualViewport.scale > initial,initialScale,{timeout:5000});
    await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:initialScale});
    await cdp.detach();
  }
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const fill = (name,value) => page.getByLabel(name,{exact:true}).fill(value);
  const text = value => page.getByText(value,{exact:true}).first().waitFor();
  const state = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)),key);
  assert.deepEqual(await page.locator("#nav button").allTextContents(),["Today","Plan","Progress","Guide","More"]);
  assert.equal(await page.locator("#nav [aria-current]").textContent(),"Today");
  const prescription = page.getByRole("heading",{name:"Easy Ride",exact:true});
  assert.ok(await prescription.isVisible());
  const aboveFold = await prescription.boundingBox();
  assert.ok(aboveFold && aboveFold.y+aboveFold.height<=page.viewportSize().height);
  assert.equal(await page.getByText("Warm-up",{exact:true}).isVisible(),false);
  await text("Cómo hacerlo");
  await page.getByText("Cómo hacerlo",{exact:true}).click();
  await text("Warm-up");
  await text("Main set");
  await text("Cool-down");
  await click("Plan");
  await click("Anual");
  await text("Bloques de entrenamiento");
  await text("Diciembre 2027 · fecha por confirmar");
  await click("Semanal");
  await page.getByText("Ir a otra fecha",{exact:true}).click();
  await click("Mes anterior");
  await text("diciembre de 2026");
  await click("Mes siguiente");
  await page.locator("#day-2027-01-05").click();
  await page.getByText("Editar sesión del plan",{exact:true}).click();
  await fill("Actividad planificada","Intervalos");
  await fill("Minutos planificados","35");
  await click("Guardar cambios");
  await text("Intervalos");
  await page.getByLabel("Marcar como completada",{exact:true}).check();
  const openLog = ()=>page.getByText("Registrar sesión",{exact:true}).click();
  for (const minutes of [15,20]) {
    await openLog();
    await fill("Minutos",String(minutes));
    await click("Guardar sesión");
  }
  assert.equal((await state()).logs.length,2);
  await click("Día anterior");
  await text("Strength A");
  await page.getByRole("img",{name:/Goblet Squat/}).waitFor();
  await openLog();
  await page.getByLabel("Carga en kg",{exact:true}).first().fill("12");
  await click("Guardar sesión");
  const strength = (await state()).logs.at(-1);
  assert.equal(strength.strength[0].exercise,"squat");
  assert.equal(strength.strength[0].kg,12);
  await click("Día siguiente");
  await click("More");
  await fill("Nombre del viaje","Escenario de prueba");
  await fill("Inicio del viaje","2027-01-05");
  await fill("Fin del viaje","2027-01-04");
  await click("Agregar viaje");
  await text("Revisá las fechas del viaje.");
  await fill("Fin del viaje","2027-01-06");
  await click("Agregar viaje");
  await page.locator("summary").filter({hasText:"Escenario de prueba"}).click();
  await page.locator("details").getByLabel("Disponibilidad").selectOption("Rest");
  await click("Guardar viaje");
  await click("Plan");
  await text("Viaje · Rest");
  assert.equal((await state()).overrides["2027-01-05"].minutes,35);
  await click("Today");
  await page.getByText("Nutrición y recuperación",{exact:true}).click();
  await page.getByText("Registrar combustible",{exact:true}).click();
  await fill("Carbohidratos durante la sesión (g)","10");
  await click("Guardar nota");
  await page.getByText("Nutrición y recuperación",{exact:true}).click();
  await page.getByText("Registrar recuperación",{exact:true}).click();
  await click("Guardar check-in");
  await click("Guide");
  await text("Biblioteca de Strength");
  await text("Viajes y NYC");
  await click("Progress");
  await text("Historial de entrenamiento");
  await text("Última carga: 12 kg · "+strength.strength[0].sets+" × 8 reps");
  await text("Sin evidencia registrada");
  await page.getByRole("button",{name:"Eliminar",exact:true}).first().click();
  assert.equal((await state()).logs.length,2);
  await click("More");
  await fill("Horas habituales disponibles","4");
  await click("Guardar perfil");
  await page.getByLabel("Revisar la bici").check();
  await fill("Fecha límite · GFNY · inscripción","2027-01-20");
  await click("Guardar fechas límite");
  assert.equal((await state()).raceDeadlines["gfny-registration"],"2027-01-20");
  const beforeRegeneration = await state();
  await click("Regenerar el plan futuro");
  const regenerated = await state();
  assert.deepEqual(regenerated.logs,beforeRegeneration.logs);
  assert.deepEqual(regenerated.overrides,beforeRegeneration.overrides);
  assert.deepEqual(regenerated.schedule["2027-01-04"],beforeRegeneration.schedule["2027-01-04"]);
  assert.notDeepEqual(regenerated.schedule["2027-01-11"],beforeRegeneration.schedule["2027-01-11"]);
  const exported = page.waitForEvent("download");
  await click("Exportar JSON");
  const backup = await (await exported).path();
  const snapshot = await state();
  const file = page.getByLabel("Importar backup",{exact:true});
  await file.setInputFiles({name:"invalid.json",mimeType:"application/json",buffer:Buffer.from('{"version":2,"profile":{},"logs":[null]}')});
  await page.getByRole("status").filter({hasText:"No se pudo importar"}).waitFor();
  assert.deepEqual(await state(),snapshot);
  await file.setInputFiles(backup);
  await text("Guardado en este navegador.");
  assert.deepEqual(await state(),snapshot);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const manifest = await page.evaluate(async () => (await fetch("./manifest.webmanifest")).json());
  assert.equal(manifest.display,"standalone");
  await context.setOffline(true);
  await page.reload();
  await text("Viaje · Rest");
  assert.deepEqual(await state(),snapshot);
  await context.setOffline(false);
  release++;
  await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.ready).waiting);
  const closedPage = page;
  page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.clock.setFixedTime(new Date("2027-01-05T15:00:00Z"));
  await closedPage.close();
  await page.goto(new URL("/test-client",url).href);
  await page.waitForFunction(async release => {
    const names = await caches.keys();
    return names.length===1 && names[0].endsWith(":test-"+release);
  },release);
  await page.goto(url,{waitUntil:"domcontentloaded"});
  await page.waitForFunction(() => navigator.serviceWorker.controller!==null);
  await text("Viaje · Rest");
  assert.deepEqual(await state(),snapshot);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException("Test","QuotaExceededError"); };
  });
  await page.getByLabel("Marcar como completada",{exact:true}).uncheck();
  await text("No se pudo guardar. Exportá un backup antes de cerrar.");
  assert.deepEqual(await state(),snapshot);
  assert.deepEqual(errors,[]);
  await context.close();
}

(async () => {
  await new Promise((resolve,reject) => server.once("error",reject).listen(0,"127.0.0.1",resolve));
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,args:["--no-sandbox"]});
    await exercise(browser,{...devices["iPhone 13"],timezoneId:"America/Los_Angeles"});
    console.log("PASS iPhone 13 viewport, touch and mobile emulation (Chromium)");
    await exercise(browser,{viewport:{width:1280,height:900},timezoneId:"UTC"});
    console.log("PASS desktop Chromium");
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

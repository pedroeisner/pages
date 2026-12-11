"use strict";

const EnduranceSync = (() => {
  const lists = new Set(["logs", "nutrition", "recovery", "trips"]);
  const maps = new Set(["checks", "gear", "overrides", "schedule", "profile", "raceDeadlines"]);
  const equal = (left, right) => {
    if (left === right) return true;
    if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
    const keys = Object.keys(left);
    return Array.isArray(left) === Array.isArray(right) && keys.length === Object.keys(right).length
      && keys.every(key => Object.hasOwn(right, key) && equal(left[key], right[key]));
  };

  function merge(base, local, remote, preference) {
    let conflicts = 0;
    function value(before, mine, theirs) {
      if (equal(mine, before)) return theirs;
      if (equal(theirs, before) || equal(mine, theirs)) return mine;
      conflicts++;
      return preference === "remote" ? theirs : mine;
    }
    function entries(...objects) {
      const keyed = objects.map(Object.entries);
      const keys = new Set([keyed[2], keyed[1], keyed[0]].flat().map(([key]) => key));
      const maps = keyed.map(items => new Map(items));
      return [...keys].map(key => [key, value(...maps.map(items => items.get(key)))])
        .filter(([, item]) => item !== undefined);
    }
    const snapshot = Object.fromEntries(Object.keys(local).map(key => {
      const values = [base[key], local[key], remote[key]];
      if (lists.has(key)) {
        return [key, entries(...values.map(items => Object.fromEntries(items.map(item => [item.id, item])))).map(([, item]) => item)];
      }
      if (maps.has(key)) return [key, Object.fromEntries(entries(...values))];
      return [key, value(...values)];
    }));
    return {snapshot, conflicts};
  }

  function importRecords(current, imported) {
    const snapshot = {...current};
    for (const key of lists) {
      const combined = new Map(current[key].map(item => [item.id, item]));
      for (const item of imported[key]) if (!combined.has(item.id)) combined.set(item.id, item);
      snapshot[key] = [...combined.values()];
    }
    for (const key of maps) snapshot[key] = {...current[key], ...imported[key]};
    if (imported.notes) snapshot.notes = imported.notes;
    return snapshot;
  }

  function start(config, {defaults, normalize, onData, onStatus}) {
    const loopback = ["localhost","127.0.0.1"].includes(location.hostname);
    if (!isSecureContext || location.origin !== config.appOrigin || !navigator.locks
        || (!loopback && (location.protocol !== "https:" || /(^|\.)github\.io$/i.test(location.hostname)))
        || !config.clientId?.endsWith(".apps.googleusercontent.com")) {
      throw Error("Configurá un origen HTTPS dedicado para sincronizar datos personales.");
    }
    const key = "endurance:sheets:" + config.clientId;
    let store;
    let api;
    let tokenClient;
    let tokenExpires = 0;
    let ready = false;
    let busy = false;
    let timer;
    let failures = 0;
    let conflict = 0;
    let volatile;
    let message = "Abriendo almacenamiento…";
    function pending() {
      if (!store) return 0;
      const before = store.base;
      const after = volatile ?? store.current;
      let count = 0;
      for (const key of [...lists,...maps,"notes"]) {
        if (equal(before[key],after[key])) continue;
        if (lists.has(key)) {
          const previous = new Map(before[key].map(item=>[item.id,item]));
          const current = new Map(after[key].map(item=>[item.id,item]));
          count += [...new Set([...previous.keys(),...current.keys()])]
            .filter(id=>!equal(previous.get(id),current.get(id))).length;
        } else if (maps.has(key)) {
          count += [...new Set([...Object.keys(before[key]),...Object.keys(after[key])])]
            .filter(id=>!equal(before[key][id],after[key][id])).length;
        } else count++;
      }
      return count;
    }
    const connected = () => !!api && Date.now()<tokenExpires;
    const status = () => ({
      ready, hasData:!!store, busy, message, conflict, pending:pending(),
      needsSignIn:!connected(), spreadsheetId:store?.id,
      lastSync:store?.syncedAt, lastBackup:store?.lastBackup
    });
    const report = value => { message = value; onStatus(status()); };
    function persist(next) {
      localStorage.setItem(key,JSON.stringify(next));
      store = next;
    }
    function schedule(delay) {
      clearTimeout(timer);
      timer = setTimeout(()=>void sync(),delay);
    }
    async function sync(preference) {
      if (!ready || !store || busy) return;
      if (!navigator.onLine) return report("Sin conexión. Cambios guardados en este dispositivo.");
      if (!connected()) return report("Conectá tu cuenta de Google para sincronizar.");
      busy = true;
      conflict = 0;
      report("Sincronizando…");
      let delay = 60000;
      try {
        if (volatile) {
          persist({...store,current:volatile});
          volatile = undefined;
        }
        const remote = await api.read(store.id);
        const snapshot = normalize(remote.snapshot);
        const merged = merge(store.base,store.current,snapshot,preference);
        if (merged.conflicts && !preference) {
          conflict = merged.conflicts;
          persist({...store,lastBackup:remote.lastBackup});
          report("Hay cambios simultáneos. Resolvelos en Ajustes.");
          return;
        }
        if (!equal(snapshot,merged.snapshot)) {
          // Store the result of explicit reconciliation before submitting or retrying writes.
          if (preference) {
            persist({...store,base:snapshot,current:merged.snapshot});
            onData(store.current);
          }
          const sent = store.current;
          await api.write(store.id,remote,merged.snapshot);
          const confirmed = await api.read(store.id);
          const accepted = normalize(confirmed.snapshot);
          // Verify the projected records. Never acknowledge a dropped or partially applied batch.
          const verification = merge(snapshot,merged.snapshot,accepted);
          if (verification.conflicts || !sameRecords(verification.snapshot,accepted)) {
            throw Error("Cambios sin confirmar");
          }
          const current = merge(sent,store.current,accepted);
          if (current.conflicts) throw Error("Cambios simultáneos sin confirmar");
          finish(accepted,current.snapshot,confirmed.lastBackup);
        } else {
          finish(snapshot,merged.snapshot,remote.lastBackup);
        }
        failures = 0;
        if (pending()) delay = 0;
        report(pending()?"Cambios pendientes":"Sincronizado");
      } catch (error) {
        if (error.status===401 || error.status===403) {
          api = undefined;
          report("Volvé a conectar Google y verificá el acceso a la hoja.");
        } else {
          delay = Math.min(60000,2000*2**Math.min(failures++,5));
          report(error.status || error.name==="TypeError" || error.name==="AbortError"
            ? "No se pudo sincronizar. Reintentando…" : "Sincronización pendiente: "+error.message);
        }
      } finally {
        busy = false;
        onStatus(status());
        if (!conflict && connected() && navigator.onLine) schedule(delay);
      }
      function finish(base,current,lastBackup) {
        const changed = !equal(store.current,current);
        persist({...store,base,current,lastBackup,syncedAt:new Date().toISOString()});
        if (changed && !volatile) onData(store.current);
      }
    }
    function sameRecords(a,b) {
      return Object.keys(a).every(key=>lists.has(key)
        ? equal(Object.fromEntries(a[key].map(item=>[item.id,item])),Object.fromEntries(b[key].map(item=>[item.id,item])))
        : equal(a[key],b[key]));
    }
    let loadingGoogle = false;
    function loadGoogle() {
      if (window.google?.accounts?.oauth2) return setupClient();
      if (loadingGoogle) return;
      loadingGoogle = true;
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.onload = setupClient;
      script.onerror = ()=>{ loadingGoogle=false; script.remove(); report("No se pudo cargar el acceso a Google. Volvé a intentar con conexión."); };
      document.head.append(script);
    }
    function setupClient() {
      loadingGoogle = false;
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id:config.clientId,
        scope:"openid https://www.googleapis.com/auth/drive.file",
        include_granted_scopes:false,
        enable_granular_consent:true,
        callback:()=>{},
        error_callback:()=>{busy=false;report("Google no abrió o se cerró la ventana. Probá en Safari.");}
      });
      report(store?"Copia local disponible. Conectá Google para sincronizar.":"Conectá tu cuenta de Google.");
    }

    navigator.locks.request(key,{ifAvailable:true},async lock=>{
      if (!lock) return report("La app está abierta en otra pestaña. Cerrala y recargá esta página.");
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          const cached = JSON.parse(raw);
          if (cached.version!==1 || !cached.id || !cached.account) throw Error("Copia incompatible");
          store = {...cached,base:normalize(cached.base),current:normalize(cached.current)};
        }
        ready = true;
        if (store) onData(store.current);
        loadGoogle();
        report(store?"Copia local disponible":"Cargando acceso a Google…");
      } catch {
        report("No se pudo abrir la copia local. Conservá los datos del navegador.");
      }
      await new Promise(()=>{});
    }).catch(()=>report("No se pudo bloquear el almacenamiento local."));
    addEventListener("online",()=>{
      if (ready && !tokenClient) loadGoogle();
      if (!conflict) void sync();
    });
    addEventListener("offline",()=>report("Sin conexión. Cambios guardados en este dispositivo."));
    document.addEventListener("visibilitychange",()=>{if(!document.hidden && !conflict) void sync();});

    return {
      status,
      sync,
      save(snapshot) {
        if (!store) return false;
        volatile = normalize(structuredClone(snapshot));
        try {
          persist({...store,current:volatile});
          volatile = undefined;
        } catch {
          report("No se pudo guardar el cambio en el dispositivo. Exportá los datos antes de cerrar.");
          return false;
        }
        if (!busy && !conflict && pending()) report("Cambios pendientes");
        else onStatus(status());
        if (!conflict && !busy && connected()) schedule(0);
        return true;
      },
      connect(id) {
        if (!ready || busy) return;
        if (!tokenClient) {
          if (navigator.onLine) loadGoogle();
          return report("El acceso a Google aún no está disponible. Volvé a intentar.");
        }
        if (id && !/^[A-Za-z0-9_-]{10,}$/.test(id)) return report("Ingresá el ID de la hoja, sin la URL.");
        void navigator.storage?.persist?.().catch(()=>{});
        busy = true;
        report("Esperando acceso de Google…");
        tokenClient.callback = async token => {
          try {
            if (token.error || !token.access_token || !Number.isFinite(Number(token.expires_in))) throw Error("Google no autorizó el acceso");
            const client = EnduranceSheets.api(token.access_token,loopback?config.testApiOrigin:undefined);
            const account = await client.identity();
            if (store && account!==store.account) throw Error("Elegí la cuenta que vinculó este dispositivo");
            if (!store) {
              let remote;
              if (!id) {
                const pendingKey = key + ":provision";
                let pendingSheet = JSON.parse(localStorage.getItem(pendingKey));
                if (pendingSheet && pendingSheet.account!==account) throw Error("Elegí la cuenta que empezó a crear la hoja");
                if (!pendingSheet) {
                  pendingSheet = {id:await client.create(),account};
                  localStorage.setItem(pendingKey,JSON.stringify(pendingSheet));
                }
                id = pendingSheet.id;
                try {
                  remote = await client.read(id);
                } catch (error) {
                  if (!error.message.startsWith("Encabezados inválidos: Profile")) throw error;
                  await client.initialize(id,defaults());
                }
              }
              remote ??= await client.read(id);
              const snapshot = normalize(remote.snapshot);
              persist({version:1,id,account,base:snapshot,current:snapshot,
                lastBackup:remote.lastBackup,syncedAt:new Date().toISOString()});
              localStorage.removeItem(key + ":provision");
              onData(store.current);
            }
            api = client;
            tokenExpires = Date.now()+Number(token.expires_in)*1000-30000;
            report("Google conectado");
          } catch (error) {
            report(error.status ? "Google rechazó el acceso a la hoja ("+error.status+")." : error.message);
          } finally {
            busy = false;
            onStatus(status());
            if (connected()) void sync();
          }
        };
        try {
          tokenClient.requestAccessToken({prompt:"select_account"});
        } catch {
          busy = false;
          report("No se pudo abrir Google. Probá en Safari.");
        }
      }
    };
  }

  return {start, importRecords};
})();

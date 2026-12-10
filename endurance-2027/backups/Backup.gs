// Put these values in Apps Script → Project Settings → Script Properties.
// Run installDailyBackup as the account that can edit the private source spreadsheet.
const backupTabs = ["Profile","Training Plan","Workouts","Nutrition","Recovery","Travel","Admin","Gear","Settings"];

function installDailyBackup() {
  dailyBackup();
  if (!ScriptApp.getProjectTriggers().some(trigger => trigger.getHandlerFunction() === "dailyBackup")) {
    ScriptApp.newTrigger("dailyBackup").timeBased().everyDays(1).atHour(3).create();
  }
}

function dailyBackup() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  let copy;
  try {
    const config = PropertiesService.getScriptProperties().getProperties();
    for (const key of ["SHEET_ID","TEMP_FOLDER_ID","S3_BUCKET","S3_REGION","AWS_ACCESS_KEY_ID","AWS_SECRET_ACCESS_KEY"]) {
      if (!config[key]) throw Error("Missing script property: " + key);
    }
    const source = DriveApp.getFileById(config.SHEET_ID);
    // A Drive copy provides a single snapshot before reading the individual tabs.
    copy = source.makeCopy("Endurance backup staging " + Utilities.getUuid(),DriveApp.getFolderById(config.TEMP_FOLDER_ID));
    const spreadsheet = SpreadsheetApp.openById(copy.getId());
    const createdAt = new Date().toISOString();
    const tables = Object.fromEntries(backupTabs.map(name => {
      const sheet = spreadsheet.getSheetByName(name);
      if (!sheet) throw Error("Missing sheet tab: " + name);
      const rows = sheet.getDataRange().getValues();
      return [name,rows.map(row=>row.map((value,index)=>value instanceof Date
        ? Utilities.formatDate(value,spreadsheet.getSpreadsheetTimeZone(),
          ["date","start","end"].includes(rows[0][index]) ? "yyyy-MM-dd" : "yyyy-MM-dd'T'HH:mm:ssXXX")
        : value))];
    }));
    const body = JSON.stringify({format:"endurance-sheets-v1",createdAt,tables});
    const object = "endurance/" + createdAt.slice(0,10) + "/" + Utilities.getUuid() + ".json";
    const digest = sha256(body);
    const checksum = Utilities.base64Encode(digest);
    const retainUntil = new Date(Date.now() + 95*86400000).toISOString();
    const put = signedS3(config,"PUT",object,"",body,{
      "content-type":"application/json",
      "x-amz-checksum-sha256":checksum,
      "x-amz-object-lock-mode":"COMPLIANCE",
      "x-amz-object-lock-retain-until-date":retainUntil,
      "x-amz-server-side-encryption":"AES256"
    });
    const version = Object.entries(put.getAllHeaders()).find(([key])=>key.toLowerCase()==="x-amz-version-id")?.[1];
    if (!version || version === "null") throw Error("S3 did not assign an object version");
    const query = "versionId=" + encodeURIComponent(String(version)).replace(/[!'()*]/g, c=>"%"+c.charCodeAt(0).toString(16).toUpperCase());
    const verified = signedS3(config,"GET",object,query,"",{});
    if (Utilities.base64Encode(sha256(verified.getContentText("UTF-8"))) !== checksum) throw Error("Backup verification failed");
    const status = SpreadsheetApp.openById(config.SHEET_ID).getSheetByName("Settings");
    const headers = status.getRange(1,1,1,3).getValues()[0];
    if (headers.join("|") !== "id|notes|last_backup_at" || status.getRange("A2").getValue() !== "settings") {
      throw Error("Backup uploaded and verified; the Settings status row could not be updated");
    }
    status.getRange("C2").setValue(new Date().toISOString());
  } finally {
    try {
      if (copy) copy.setTrashed(true);
    } finally {
      lock.releaseLock();
    }
  }
}

function sha256(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text,Utilities.Charset.UTF_8);
}

function hex(bytes) {
  return bytes.map(byte=>(byte & 255).toString(16).padStart(2,"0")).join("");
}

function hmac(secret,text) {
  return Utilities.computeHmacSha256Signature(Utilities.newBlob(text).getBytes(),secret);
}

function signedS3(config,method,object,query,body,extraHeaders) {
  if (!/^[a-z0-9-]+$/.test(config.S3_BUCKET) || !/^[a-z0-9-]+$/.test(config.S3_REGION)) throw Error("Invalid S3 configuration");
  const host = config.S3_BUCKET + ".s3." + config.S3_REGION + ".amazonaws.com";
  const path = "/" + object;
  const stamp = new Date().toISOString().replace(/[:-]|\.\d{3}/g,"");
  const shortDate = stamp.slice(0,8);
  const scope = shortDate+"/"+config.S3_REGION+"/s3/aws4_request";
  const payloadHash = hex(sha256(body));
  const headers = {
    ...extraHeaders, host, "x-amz-date":stamp, "x-amz-content-sha256":payloadHash
  };
  if (config.AWS_SESSION_TOKEN) headers["x-amz-security-token"] = config.AWS_SESSION_TOKEN;
  const names = Object.keys(headers).sort();
  const signed = names.join(";");
  const canonical = names.map(name=>name+":"+headers[name]+"\n").join("");
  const data = [method,path,query,canonical,signed,payloadHash].join("\n");
  const key = hmac(hmac(hmac(hmac(Utilities.newBlob("AWS4"+config.AWS_SECRET_ACCESS_KEY).getBytes(),shortDate),
    config.S3_REGION),"s3"),"aws4_request");
  const signature = hex(hmac(key,["AWS4-HMAC-SHA256",stamp,scope,hex(sha256(data))].join("\n")));
  delete headers.host;
  headers.Authorization = "AWS4-HMAC-SHA256 Credential="+config.AWS_ACCESS_KEY_ID+"/"+scope+
    ", SignedHeaders="+signed+", Signature="+signature;
  const request = {method:method.toLowerCase(),headers,followRedirects:false,muteHttpExceptions:true};
  if (method === "PUT") {
    request.contentType = "application/json";
    request.payload = body;
  }
  const response = UrlFetchApp.fetch("https://"+host+path+(query?"?"+query:""),request);
  if (response.getResponseCode() !== 200) throw Error("S3 "+method+" failed: HTTP "+response.getResponseCode());
  return response;
}

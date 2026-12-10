const assert = require("node:assert/strict");
const {createHash,createHmac} = require("node:crypto");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const vm = require("node:vm");

const source = readFileSync(join(__dirname,"Backup.gs"),"utf8");
function simulate(corrupt) {
  const calls = [];
  let upload;
  let success;
  let trashed = false;
  let released = false;
  let installed = false;
  const bytes = text=>Buffer.from(text,"utf8");
  const config = {
    SHEET_ID:"fixture",TEMP_FOLDER_ID:"fixture-folder",S3_BUCKET:"test-fixture",
    S3_REGION:"us-east-1",AWS_ACCESS_KEY_ID:"synthetic",AWS_SECRET_ACCESS_KEY:"synthetic"
  };
  const context = {
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{released=true}})},
    PropertiesService:{getScriptProperties:()=>({getProperties:()=>config})},
    DriveApp:{
      getFileById:()=>({makeCopy:()=>({getId:()=>"copy",setTrashed:value=>{trashed=value}})}),
      getFolderById:id=>id
    },
    Utilities:{
      DigestAlgorithm:{SHA_256:"sha256"},Charset:{UTF_8:"utf8"},
      getUuid:()=>"synthetic-version",newBlob:value=>({getBytes:()=>bytes(value)}),
      computeDigest:(algorithm,text)=>[...createHash(algorithm).update(text).digest()],
      computeHmacSha256Signature:(value,key)=>[...createHmac("sha256",Buffer.from(key)).update(Buffer.from(value)).digest()],
      base64Encode:value=>Buffer.from(value).toString("base64")
    },
    SpreadsheetApp:{openById:id=>({getSheetByName:name=>{
      if (id==="copy") return {getDataRange:()=>({getValues:()=>[["id"],["fixture-"+name]]})};
      return {getRange:range=>{
        if (range===1) return {getValues:()=>[["id","notes","last_backup_at"]]};
        if (range==="A2") return {getValue:()=>"settings"};
        assert.equal(range,"C2");
        return {setValue:value=>{success=value}};
      }};
    }})},
    ScriptApp:{
      getProjectTriggers:()=>[],
      newTrigger:name=>{
        assert.equal(name,"dailyBackup");
        return {timeBased:()=>({everyDays:count=>{
          assert.equal(count,1);
          return {atHour:()=>({create:()=>{installed=true}})};
        }})};
      }
    },
    UrlFetchApp:{fetch:(url,options)=>{
      calls.push({url,options});
      assert.match(options.headers.Authorization,/AWS4-HMAC-SHA256 Credential=synthetic\//);
      if (options.method==="put") {
        upload=options.payload;
        assert.equal(options.headers["x-amz-object-lock-mode"],"COMPLIANCE");
        assert.ok(Date.parse(options.headers["x-amz-object-lock-retain-until-date"])-Date.now() > 94*86400000);
        assert.equal(options.headers["x-amz-checksum-sha256"],createHash("sha256").update(upload).digest("base64"));
        return {getResponseCode:()=>200,getAllHeaders:()=>({"X-Amz-Version-Id":"a+b"})};
      }
      assert.match(url,/\?versionId=a%2Bb$/);
      return {getResponseCode:()=>200,getContentText:()=>corrupt?"wrong":upload};
    }}
  };
  vm.createContext(context);
  vm.runInContext(source,context);
  if (corrupt) assert.throws(()=>vm.runInContext("installDailyBackup()",context),/Backup verification failed/);
  else vm.runInContext("installDailyBackup()",context);
  assert.equal(calls.length,2);
  assert.equal(JSON.parse(upload).format,"endurance-sheets-v1");
  assert.equal(Object.keys(JSON.parse(upload).tables).length,9);
  assert.equal(Boolean(success),!corrupt);
  assert.equal(installed,!corrupt);
  assert.ok(trashed && released);
}
simulate(false);
simulate(true);
console.log("PASS backup simulation: all tabs, retention, exact-version checksum verification and failure handling");

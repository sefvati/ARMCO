const $=id=>document.getElementById(id);
function loadCurrentCount(){try{const value=Number.parseInt(localStorage.getItem("rc_current_count")||"0",10);return Number.isFinite(value)&&value>=0?value:0;}catch(_){return 0;}}
let count=loadCurrentCount(), persistedCount=count, countPersistenceWarningShown=false, countStream=null, dataStream=null;
// Invalidate pending getUserMedia requests whenever a camera is stopped.
let countCameraRequest=0, dataCameraRequest=0;
function normalizeRecords(value){
 if(!Array.isArray(value))return[];
 return value.filter(r=>r&&typeof r==="object"&&!Array.isArray(r)&&Number.isFinite(Number(r.count))&&Number(r.count)>=0)
  .map(r=>({op:String(r.op??"عملیات ثبت‌شده"),productFamily:["unspecified","heater-405","heater-pride","other"].includes(r.productFamily)?r.productFamily:"unspecified",count:Number(r.count),date:String(r.date??"تاریخ نامشخص"),memo:String(r.memo??"")}));
}
function loadRecords(){try{return normalizeRecords(JSON.parse(localStorage.getItem("rc_records")||"[]"));}catch(_){return[];}}
let records=loadRecords();
let samples=[];
const DB_NAME="RadiatorCounterDB", STORE="samples";
function openDB(){return new Promise((resolve,reject)=>{if(!("indexedDB"in window)){reject(new Error("ذخیره‌سازی محلی در این مرورگر پشتیبانی نمی‌شود."));return;}const req=indexedDB.open(DB_NAME,1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE,{keyPath:"id",autoIncrement:true});};req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>db.close();resolve(db);};req.onerror=()=>reject(req.error||new Error("بازکردن آرشیو تصاویر ناموفق بود."));req.onblocked=()=>reject(new Error("آرشیو در برگهٔ دیگری باز است؛ آن برگه را ببندید و دوباره تلاش کنید."));});}
async function dbAdd(item){const db=await openDB();return new Promise((resolve,reject)=>{let settled=false;const finish=error=>{if(settled)return;settled=true;db.close();error?reject(error):resolve();};try{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).add(item);tx.oncomplete=()=>finish();tx.onerror=()=>finish(tx.error||new Error("ثبت تصویر در آرشیو ناموفق بود."));tx.onabort=()=>finish(tx.error||new Error("ثبت تصویر لغو شد؛ فضای ذخیره‌سازی را بررسی کنید."));}catch(error){finish(error);}});}
async function dbAll(){const db=await openDB();return new Promise((resolve,reject)=>{let settled=false;const finish=(error,value)=>{if(settled)return;settled=true;db.close();error?reject(error):resolve(value);};try{const tx=db.transaction(STORE,"readonly"),r=tx.objectStore(STORE).getAll();r.onsuccess=()=>finish(null,r.result);r.onerror=()=>finish(r.error||new Error("خواندن آرشیو تصاویر ناموفق بود."));tx.onabort=()=>finish(tx.error||new Error("خواندن آرشیو تصاویر لغو شد."));}catch(error){finish(error);}});}
async function dbReplaceAll(items){const db=await openDB();return new Promise((resolve,reject)=>{let settled=false;const finish=error=>{if(settled)return;settled=true;db.close();error?reject(error):resolve();};try{const tx=db.transaction(STORE,"readwrite"),store=tx.objectStore(STORE);store.clear();for(const item of items)store.add(item);tx.oncomplete=()=>finish();tx.onerror=()=>finish(tx.error||new Error("جایگزینی آرشیو تصاویر ناموفق بود."));tx.onabort=()=>finish(tx.error||new Error("جایگزینی آرشیو تصاویر لغو شد."));}catch(error){finish(error);}});}
async function dbClear(){const db=await openDB();return new Promise((resolve,reject)=>{let settled=false;const finish=error=>{if(settled)return;settled=true;db.close();error?reject(error):resolve();};try{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).clear();tx.oncomplete=()=>finish();tx.onerror=()=>finish(tx.error||new Error("پاک‌کردن آرشیو ناموفق بود."));tx.onabort=()=>finish(tx.error||new Error("پاک‌کردن آرشیو لغو شد."));}catch(error){finish(error);}});}
async function dbDelete(id){const db=await openDB();return new Promise((resolve,reject)=>{let settled=false;const finish=error=>{if(settled)return;settled=true;db.close();error?reject(error):resolve();};try{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).delete(id);tx.oncomplete=()=>finish();tx.onerror=()=>finish(tx.error||new Error("حذف تصویر ناموفق بود."));tx.onabort=()=>finish(tx.error||new Error("حذف تصویر لغو شد."));}catch(error){finish(error);}});}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function csvCell(value){let text=String(value??"");if(/^[\s\u0000-\u001f]*[=+@-]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';}
function buildXlsxFiles(rows){
 const xml=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[char]));
 const columnName=index=>{let number=index+1,name="";while(number){number--;name=String.fromCharCode(65+number%26)+name;number=Math.floor(number/26);}return name;};
 const sheetRows=rows.map((row,rowIndex)=>'<row r="'+(rowIndex+1)+'">'+row.map((value,columnIndex)=>{const ref=columnName(columnIndex)+(rowIndex+1);if(typeof value==="number"&&Number.isFinite(value))return'<c r="'+ref+'"><v>'+value+'</v></c>';return'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>';}).join("")+'</row>').join("");
 return{
  "[Content_Types].xml":'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  "_rels/.rels":'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  "xl/workbook.xml":'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="گزارش تولید" sheetId="1" r:id="rId1"/></sheets></workbook>',
  "xl/_rels/workbook.xml.rels":'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
  "xl/worksheets/sheet1.xml":'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+sheetRows+'</sheetData></worksheet>'
 };
}

function renderCount(){
 $("count").textContent=count;
 $("adjust").value=count;
 // Persist only when the value changes; inference frames must not trigger
 // repeated synchronous storage writes on the mobile main thread.
 if(count!==persistedCount){
  try{
   localStorage.setItem("rc_current_count",String(count));
   persistedCount=count;
   countPersistenceWarningShown=false;
  }catch(error){
   // Never imply that a production count is durable when browser storage fails.
   if(!countPersistenceWarningShown){
    countPersistenceWarningShown=true;
    setAiStatus("هشدار: ذخیرهٔ دائمی شمارش در مرورگر ناموفق است؛ پیش از بستن صفحه از گزارش خروجی بگیرید.",true);
   }
  }
 }
}
function getFilteredRecords(){
 const family=$("recordFamilyFilter")?.value||"all";
 const operation=$("recordOperationFilter")?.value||"all";
 return records.filter(record=>(family==="all"||record.productFamily===family)&&(operation==="all"||record.op===operation));
}
function renderRecords(){
 const format=n=>Number(n).toLocaleString("fa-IR");
 const operationFilter=$("recordOperationFilter");
 if(operationFilter){
  const selected=operationFilter.value||"all";
  const operations=[...new Set(records.map(record=>record.op).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"fa"));
  operationFilter.innerHTML='<option value="all">همه عملیات</option>'+operations.map(op=>'<option value="'+escapeHtml(op)+'">'+escapeHtml(op)+'</option>').join("");
  operationFilter.value=operations.includes(selected)?selected:"all";
 }
 const visible=getFilteredRecords();
 const total=visible.reduce((sum,r)=>sum+Number(r.count),0);
 $("recordSessions").textContent=format(visible.length);
 $("recordTotal").textContent=format(total);
 $("recordAverage").textContent=format(visible.length?Math.round(total/visible.length):0);
 const familyTotals={"heater-405":0,"heater-pride":0,other:0,unspecified:0};
 for(const record of visible){const family=Object.hasOwn(familyTotals,record.productFamily)?record.productFamily:"unspecified";familyTotals[family]+=Number(record.count);}
 const familyLabels={"heater-405":"رادیاتور ۴۰۵","heater-pride":"رادیاتور پراید",other:"سایر محصولات",unspecified:"بدون دسته‌بندی"};
 const familySummary=$("recordFamilySummary");
 if(familySummary)familySummary.innerHTML=Object.entries(familyTotals).map(([family,value])=>'<div class="family-stat"><span>'+familyLabels[family]+'</span><strong>'+format(value)+'</strong></div>').join("");
 const list=$("records");
 list.innerHTML=visible.length?visible.slice().reverse().map(r=>'<article class="record"><div class="record-main"><b>'+escapeHtml(r.op||"عملیات ثبت‌شده")+' · '+(familyLabels[r.productFamily]||familyLabels.unspecified)+'</b><strong>'+format(Number(r.count)||0)+' <small>عدد</small></strong></div><div class="record-meta"><time>'+escapeHtml(r.date||"تاریخ نامشخص")+'</time>'+(r.memo?'<span>'+escapeHtml(r.memo)+'</span>':"")+'</div></article>').join(""):'<div class="records-empty"><span aria-hidden="true">▤</span><b>رکوردی با فیلتر انتخاب‌شده پیدا نشد</b><p>فیلتر محصول یا عملیات را تغییر دهید یا فیلترها را پاک کنید.</p></div>';
}

function stop(which){if(which==="count")countCameraRequest++;else dataCameraRequest++;let s=which==="count"?countStream:dataStream;if(s)s.getTracks().forEach(t=>t.stop());if(which==="count"){countStream=null;const video=$("video");video.pause();video.srcObject=null;$("startCamera").disabled=false;$("stopCamera").disabled=true;$("cameraHint").textContent="برای شروع شمارش زنده، دوربین را فعال کنید.";$("cameraHint").dataset.state="normal";$("cameraHint").hidden=false;}else{dataStream=null;const video=$("datasetVideo");video.pause();video.srcObject=null;$("datasetCamera").disabled=false;$("addSample").disabled=true;$("datasetStop").disabled=true;$("datasetHint").hidden=false;}}
async function waitForCameraVideo(video,stream,{metadataTimeout=10000,frameTimeout=8000,requireFrame=false}={}){const waitFor=(ready,events,timeout,message)=>new Promise((resolve,reject)=>{let timer;const tracks=stream.getVideoTracks();const cleanup=()=>{clearTimeout(timer);for(const event of events)video.removeEventListener(event,onReady);for(const track of tracks)track.removeEventListener("ended",onEnded);};const finish=error=>{cleanup();error?reject(error):resolve();};const onReady=()=>{if(ready())finish();};const onEnded=()=>finish(new Error("اتصال دوربین پیش از آماده‌شدن تصویر قطع شد."));for(const event of events)video.addEventListener(event,onReady);for(const track of tracks)track.addEventListener("ended",onEnded,{once:true});timer=setTimeout(()=>finish(new Error(message)),timeout);onReady();});if(video.videoWidth>0&&video.readyState>=1)return;await waitFor(()=>video.videoWidth>0&&video.readyState>=1,["loadedmetadata","resize","loadeddata"],metadataTimeout,"دوربین متصل شد، اما اطلاعات تصویر دریافت نشد. مجوز دوربین و وضعیت گوشی را بررسی کنید.");if(requireFrame&&!(video.videoWidth>0&&video.readyState>=2&&!video.paused)){await waitFor(()=>video.videoWidth>0&&video.readyState>=2&&!video.paused,["loadeddata","canplay","playing","timeupdate"],frameTimeout,"دوربین متصل شد، اما فریم زنده به صفحه نرسید. دوربین را ببندید و دوباره فعال کنید.");}}
async function start(which){
 const isCount=which==="count";
 const requestId=isCount?++countCameraRequest:++dataCameraRequest;
 const isCurrentRequest=()=>requestId===(isCount?countCameraRequest:dataCameraRequest);
 const video=$(isCount?"video":"datasetVideo");
 let stream=null;
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw new Error("مرورگر یا نشانی فعلی از دوربین پشتیبانی نمی‌کند؛ صفحه باید با HTTPS باز شود.");
  const preferred={video:{facingMode:{ideal:"environment"},width:{ideal:1280},height:{ideal:720}},audio:false};
  try{
   stream=await navigator.mediaDevices.getUserMedia(preferred);
  }catch(cameraError){
   // Some Android devices reject ideal camera constraints even though a usable camera exists.
   if(!["OverconstrainedError","NotFoundError"].includes(cameraError?.name))throw cameraError;
   if(!isCurrentRequest())return;
   stream=await navigator.mediaDevices.getUserMedia({video:true,audio:false});
  }
  if(!isCurrentRequest()){stream.getTracks().forEach(track=>track.stop());return;}
  video.autoplay=true;video.muted=true;video.playsInline=true;video.setAttribute("autoplay","");video.setAttribute("muted","");video.setAttribute("playsinline","");
  video.srcObject=stream;
  await waitForCameraVideo(video,stream);
  if(!isCurrentRequest()){stream.getTracks().forEach(track=>track.stop());if(video.srcObject===stream)video.srcObject=null;return;}
  await video.play();
  await waitForCameraVideo(video,stream,{requireFrame:true});
  if(!isCurrentRequest()){stream.getTracks().forEach(track=>track.stop());if(video.srcObject===stream)video.srcObject=null;return;}
  if(isCount){
   countStream=stream;$("cameraHint").textContent="برای شروع شمارش زنده، دوربین را فعال کنید.";$("cameraHint").dataset.state="normal";$("cameraHint").hidden=true;$("startCamera").disabled=true;$("stopCamera").disabled=false;
   setAiStatus(aiDetector?"دوربین فعال است؛ در حال آماده‌سازی تشخیص زنده…":"دوربین فعال است؛ "+( $("aiStatus")?.textContent||"مدل تشخیص هنوز آماده نیست"));
   stream.getVideoTracks().forEach(track=>track.addEventListener("ended",()=>{if(countStream===stream){stop("count");setAiStatus("اتصال دوربین قطع شد. برای ادامه دوباره دوربین را فعال کنید.",true);}}));
  }else{
   dataStream=stream;$("datasetHint").hidden=true;$("datasetCamera").disabled=true;$("addSample").disabled=false;$("datasetStop").disabled=false;stream.getVideoTracks().forEach(track=>track.addEventListener("ended",()=>{if(dataStream===stream){stop("data");setDatasetStatus("اتصال دوربین آرشیو قطع شد؛ برای ادامه دوباره دوربین را فعال کنید.",true);}}));
  }
 }catch(e){
  if(stream)stream.getTracks().forEach(track=>track.stop());
  if(!isCurrentRequest())return;
  if(video.srcObject===stream||!stream)video.srcObject=null;
  const messages={
   NotAllowedError:"مجوز دسترسی به دوربین رد شده است. مجوز Camera را در مرورگر فعال کنید.",
   NotFoundError:"هیچ دوربین قابل استفاده‌ای در دستگاه پیدا نشد.",
   NotReadableError:"دوربین در برنامهٔ دیگری مشغول است یا سیستم‌عامل اجازهٔ استفاده نمی‌دهد.",
   OverconstrainedError:"تنظیمات درخواستی دوربین پشتیبانی نمی‌شود."
  };
  const message=messages[e?.name]||e?.message||"خطای ناشناخته در راه‌اندازی دوربین.";
  if(isCount){countStream=null;const hint=$("cameraHint");hint.textContent="دوربین فعال نشد: "+message;hint.dataset.state="error";hint.hidden=false;$("startCamera").disabled=false;$("stopCamera").disabled=true;setAiStatus("دوربین فعال نشد: "+message,true);}
  else{dataStream=null;$("datasetCamera").disabled=false;$("datasetStop").disabled=true;}
  console.error("Camera startup failed:",e);
 }
}
async function photo(video){if(!video?.videoWidth||!video?.videoHeight)throw new Error("تصویر زنده هنوز آماده ثبت نیست.");const c=document.createElement("canvas");c.width=video.videoWidth;c.height=video.videoHeight;const ctx=c.getContext("2d");if(!ctx)throw new Error("امکان آماده‌سازی تصویر وجود ندارد.");ctx.drawImage(video,0,0);return new Promise((resolve,reject)=>c.toBlob(blob=>blob?resolve(blob):reject(new Error("ساخت فایل تصویر ناموفق بود.")),"image/jpeg",.88));}
$("startCamera").onclick=()=>start("count");$("stopCamera").onclick=()=>stop("count");
$("plus").onclick=()=>{count++;if(aiLoopRunning&&aiTracker)aiCountBase=count-aiTracker.total;renderCount();};$("minus").onclick=()=>{count=Math.max(0,count-1);if(aiLoopRunning&&aiTracker)aiCountBase=count-aiTracker.total;renderCount();};$("reset").onclick=()=>{if(confirm("شمارش جاری صفر شود؟")){count=0;aiCountBase=0;if(aiTracker)aiTracker.reset();renderCount();}};$("applyAdjust").onclick=()=>{let n=parseInt($("adjust").value,10);if(Number.isInteger(n)&&n>=0){count=n;if(aiLoopRunning&&aiTracker)aiCountBase=count-aiTracker.total;renderCount();}};
$("saveRecord").onclick=()=>{
 if(!count){alert("ابتدا تعداد را وارد کنید.");return;}
 const record={op:$("operation").value,productFamily:$("productFamily")?.value||"unspecified",count,date:new Date().toLocaleString("fa-IR"),memo:$("memo").value.trim()};
 const nextRecords=[...records,record];
 try{
  localStorage.setItem("rc_records",JSON.stringify(nextRecords));
  records=nextRecords;
  renderRecords();
  alert("عملیات با موفقیت ذخیره شد.");
 }catch(error){
  alert("ذخیرهٔ گزارش ناموفق بود؛ فضای ذخیره‌سازی مرورگر در دسترس نیست. گزارش به‌عنوان ذخیره‌شده ثبت نشد.");
 }
};
$("clearRecords").onclick=()=>{
 if(!confirm("سوابق پاک شوند؟"))return;
 try{
  localStorage.removeItem("rc_records");
  records=[];
  renderRecords();
 }catch(error){
  alert("پاک‌کردن سوابق ناموفق بود؛ اطلاعات فعلی حفظ شدند.");
 }
};
$("createBackup").onclick=async()=>{try{const [{createBackup},samples]=await Promise.all([import("./ai/web/backup.js"),dbAll()]);const blob=await createBackup({storage:localStorage,samples});download(blob,`ARMCO-backup-${new Date().toISOString().slice(0,10)}.json`);alert(`پشتیبان کامل با ${samples.length.toLocaleString("fa-IR")} تصویر آرشیو ساخته شد.`);}catch(error){alert("ساخت پشتیبان ناموفق بود: "+(error?.message||error));}};
$("restoreBackup").onclick=()=>$("backupFile").click();
$("backupFile").onchange=async event=>{const file=event.target.files?.[0];event.target.value="";if(!file)return;if(!confirm("بازیابی، شمارش و گزارش‌های فعلی و تمام تصاویر آرشیو را با اطلاعات فایل جایگزین می‌کند. ادامه می‌دهید؟"))return;let oldSamples;const keys=["rc_current_count","rc_records","rc_ai_line_settings"];const oldValues=Object.fromEntries(keys.map(key=>[key,localStorage.getItem(key)]));try{const {parseBackup}=await import("./ai/web/backup.js");const restored=await parseBackup(file);oldSamples=await dbAll();await dbReplaceAll(restored.samples);try{localStorage.setItem("rc_current_count",restored.app.currentCount);localStorage.setItem("rc_records",restored.app.records);localStorage.setItem("rc_ai_line_settings",restored.app.lineSettings);}catch(storageError){await dbReplaceAll(oldSamples);for(const key of keys){if(oldValues[key]===null)localStorage.removeItem(key);else localStorage.setItem(key,oldValues[key]);}throw storageError;}count=Number(restored.app.currentCount);persistedCount=count;records=normalizeRecords(JSON.parse(restored.app.records));aiLineSettings=(()=>{const v=JSON.parse(restored.app.lineSettings);return{position:Math.min(90,Math.max(10,Number(v.position)||50)),direction:["both","negative-to-positive","positive-to-negative"].includes(v.direction)?v.direction:"both"};})();renderCount();renderRecords();renderAiLineSettings();await renderSamples();alert(`بازیابی موفق بود: ${restored.samples.length.toLocaleString("fa-IR")} تصویر و ${records.length.toLocaleString("fa-IR")} گزارش بازیابی شد.`);}catch(error){alert("بازیابی انجام نشد: "+(error?.message||error));}};
$("exportCsv").onclick=()=>{const visible=getFilteredRecords();if(!visible.length){alert("برای فیلتر انتخاب‌شده گزارشی وجود ندارد.");return;}const familyNames={"heater-405":"رادیاتور ۴۰۵","heater-pride":"رادیاتور پراید",other:"سایر محصولات",unspecified:"بدون دسته‌بندی"};const rows=[["عملیات","خانواده محصول","تعداد","تاریخ","یادداشت"],...visible.map(r=>[r.op,familyNames[r.productFamily]||familyNames.unspecified,r.count,r.date,r.memo])];const csv="\uFEFF"+rows.map(x=>x.map(csvCell).join(",")).join("\r\n");download(new Blob([csv],{type:"text/csv;charset=utf-8"}),"armco-report-filtered.csv");};
$("exportXlsx").onclick=async()=>{const visible=getFilteredRecords();if(!visible.length){alert("برای فیلتر انتخاب‌شده گزارشی وجود ندارد.");return;}if(typeof JSZip==="undefined"){alert("برای ساخت فایل Excel، کتابخانهٔ ZIP در دسترس نیست؛ صفحه را با اینترنت باز و دوباره تلاش کنید.");return;}const familyNames={"heater-405":"رادیاتور ۴۰۵","heater-pride":"رادیاتور پراید",other:"سایر محصولات",unspecified:"بدون دسته‌بندی"};const rows=[["عملیات","خانواده محصول","تعداد","تاریخ","یادداشت"],...visible.map(r=>[r.op,familyNames[r.productFamily]||familyNames.unspecified,Number(r.count),r.date,r.memo])];try{const zip=new JSZip();for(const[path,xml]of Object.entries(buildXlsxFiles(rows)))zip.file(path,xml);const blob=await zip.generateAsync({type:"blob",compression:"DEFLATE"});download(blob,"armco-report-filtered.xlsx");}catch(error){alert("ساخت فایل Excel ناموفق بود: "+(error?.message||error));}};
$("recordFamilyFilter")?.addEventListener("change",renderRecords);
$("recordOperationFilter")?.addEventListener("change",renderRecords);
$("clearRecordFilters")?.addEventListener("click",()=>{if($("recordFamilyFilter"))$("recordFamilyFilter").value="all";if($("recordOperationFilter"))$("recordOperationFilter").value="all";renderRecords();});

function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1500);}
$("datasetCamera").onclick=()=>start("data");$("datasetStop").onclick=()=>stop("data");
$("addSample").onclick=async()=>{if(!dataStream)return;try{const blob=await photo($("datasetVideo"));if(!blob)throw new Error("گرفتن تصویر از دوربین ناموفق بود.");await dbAdd({blob,label:$("sampleType").value,date:new Date().toISOString()});await renderSamples();setDatasetStatus("تصویر با موفقیت به آرشیو اضافه شد.");}catch(error){setDatasetStatus("ذخیرهٔ تصویر انجام نشد: "+(error?.message||error),true);}};
let sampleObjectUrls=[];
function setDatasetStatus(message,isError=false){const el=$("datasetHint");if(el){el.textContent=message;el.dataset.state=isError?"error":"normal";}}
async function renderSamples(){
 const box=$("sampleList");
 try{
  const all=await dbAll();
  for(const url of sampleObjectUrls)URL.revokeObjectURL(url);
  sampleObjectUrls=[];
  $("sampleCount").textContent=`${all.length.toLocaleString("fa-IR")} تصویر در آرشیو نمونه‌ها · نمایش ۱۲ نمونهٔ آخر`;
  box.innerHTML="";
  if(!all.length){
   const empty=document.createElement("div");empty.className="samples-empty";
   empty.innerHTML='<span aria-hidden="true">▧</span><b>آرشیو هنوز خالی است</b><p>با فعال‌کردن دوربین آرشیو، اولین تصویر را ثبت کنید.</p>';
   box.append(empty);return true;
  }
  for(const s of all.slice(-12).reverse()){
   const card=document.createElement("article");card.className="sample";
   const img=document.createElement("img");img.loading="lazy";img.alt="نمونهٔ تصویری "+(s.label||"رادیاتور");
   img.src=URL.createObjectURL(s.blob);sampleObjectUrls.push(img.src);
   const info=document.createElement("div");info.className="sample-info";
   const label=document.createElement("strong");label.className="sample-label";label.textContent=s.label||"نمونهٔ بدون برچسب";
   const date=document.createElement("time");date.className="sample-date";
   const parsedDate=new Date(s.date);date.textContent=Number.isNaN(parsedDate.getTime())?"تاریخ نامشخص":parsedDate.toLocaleString("fa-IR",{dateStyle:"medium",timeStyle:"short"});
   info.append(label,date);
   const actions=document.createElement("div");actions.className="sample-actions";
   const deleteButton=document.createElement("button");deleteButton.type="button";deleteButton.className="sample-delete";deleteButton.dataset.sampleId=String(s.id);deleteButton.textContent="حذف تصویر";
   actions.append(deleteButton);card.append(img,info,actions);box.append(card);
  }
  return true;
 }catch(error){
  $("sampleCount").textContent="آرشیو تصاویر در دسترس نیست";
  box.textContent="خطا در خواندن آرشیو: "+(error?.message||error);return false;
 }
}
$("sampleList").addEventListener("click",async event=>{
 const button=event.target.closest("button[data-sample-id]");
 if(!button)return;
 const id=Number(button.dataset.sampleId);
 if(!Number.isSafeInteger(id)||id<1)return;
 button.disabled=true;
 try{await dbDelete(id);await renderSamples();setDatasetStatus("تصویر انتخاب‌شده از آرشیو حذف شد.");}
 catch(error){button.disabled=false;setDatasetStatus("حذف تصویر انجام نشد: "+(error?.message||error),true);}
});
$("exportDataset").onclick=async()=>{try{const all=await dbAll();if(!all.length){alert("هنوز تصویری ثبت نشده است.");return;}if(typeof JSZip==="undefined"){alert("برای ساخت ZIP اینترنت لازم است. صفحه را با اینترنت باز کنید و دوباره تلاش کنید.");return;}const zip=new JSZip();let csv="filename,label,date\r\n";for(let i=0;i<all.length;i++){const s=all[i],name="image_"+String(i+1).padStart(4,"0")+".jpg";zip.file("images/"+name,s.blob);csv+=[name,s.label,s.date].map(csvCell).join(",")+"\r\n";}zip.file("metadata.csv","\uFEFF"+csv);zip.file("README.txt","تصاویر هنوز bounding box یا برچسب مکانی YOLO ندارند؛ برای آموزش تشخیص شیء باید هر رادیاتور جداگانه کادرگذاری شود.");const blob=await zip.generateAsync({type:"blob"});download(blob,"radiator-training-samples.zip");}catch(error){setDatasetStatus("خروجی گرفتن از آرشیو ناموفق بود: "+(error?.message||error),true);}};
$("clearDataset").onclick=async()=>{if(confirm("تمام تصاویر آرشیو پاک شوند؟")){try{await dbClear();await renderSamples();setDatasetStatus("آرشیو تصاویر پاک شد.");}catch(error){setDatasetStatus("پاک‌کردن آرشیو انجام نشد: "+(error?.message||error),true);}}};
const appTabs=[...document.querySelectorAll(".tab")];
function activateTab(button){
 appTabs.forEach(tab=>{const selected=tab===button;tab.classList.toggle("active",selected);tab.setAttribute("aria-selected",String(selected));tab.tabIndex=selected?0:-1;const page=$(tab.dataset.tab);page.classList.toggle("active",selected);});
}
appTabs.forEach((button,index)=>{
 button.tabIndex=button.classList.contains("active")?0:-1;
 button.addEventListener("click",()=>activateTab(button));
 button.addEventListener("keydown",event=>{
  if(!["ArrowRight","ArrowLeft","Home","End"].includes(event.key))return;
  event.preventDefault();
  const next=event.key==="Home"?0:event.key==="End"?appTabs.length-1:(index+(event.key==="ArrowLeft"?1:-1)+appTabs.length)%appTabs.length;
  appTabs[next].focus();activateTab(appTabs[next]);
 });
});
renderCount();renderRecords();renderSamples();
if("serviceWorker"in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));

let aiDetector=null,aiTracker=null,aiLoopRunning=false,aiBusy=false,aiInferenceTask=null,aiRunGeneration=0,aiLastDetections=[],aiFrameTimes=[],aiCountBase=count,aiLastUiUpdate=0;
const AI_TARGET_FPS=12,AI_LINE_STORAGE="rc_ai_line_settings";
let aiLineSettings=(()=>{const defaults={position:50,direction:"both"};try{const v=JSON.parse(localStorage.getItem(AI_LINE_STORAGE)||"{}")||{};return{position:Math.min(90,Math.max(10,Number(v.position)||defaults.position)),direction:["both","negative-to-positive","positive-to-negative"].includes(v.direction)?v.direction:defaults.direction};}catch(_){return defaults;}})();
function saveAiLineSettings(){try{localStorage.setItem(AI_LINE_STORAGE,JSON.stringify(aiLineSettings));}catch(_){setAiStatus("تنظیم خط شمارش در این نشست اعمال شد، اما مرورگر امکان ذخیره دائمی آن را نداد.",true);}}
function renderAiLineSettings(){const p=$("linePosition"),d=$("lineDirection"),out=$("linePositionValue");if(p)p.value=aiLineSettings.position;if(d)d.value=aiLineSettings.direction;if(out)out.textContent=`${aiLineSettings.position}٪`;}
renderAiLineSettings();
$("linePosition")?.addEventListener("input",event=>{aiLineSettings.position=Math.min(90,Math.max(10,Number(event.target.value)||50));renderAiLineSettings();saveAiLineSettings();if(aiTracker&&$("video").videoHeight){aiCountBase=count;aiTracker.reset();aiTracker.line={x1:0,y1:$("video").videoHeight*aiLineSettings.position/100,x2:$("video").videoWidth,y2:$("video").videoHeight*aiLineSettings.position/100};}drawAiOverlay();});
$("lineDirection")?.addEventListener("change",event=>{aiLineSettings.direction=event.target.value;saveAiLineSettings();if(aiTracker)aiTracker.direction=aiLineSettings.direction;});
function setAiStatus(message,isError=false){const el=$("aiStatus");if(!el)return;el.textContent=message;el.dataset.state=isError?"error":"normal";}
function drawAiOverlay(){const canvas=$("aiOverlay"),video=$("video");if(!canvas||!video||!video.videoWidth)return;const w=video.videoWidth,h=video.videoHeight;if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}const ctx=canvas.getContext("2d");ctx.clearRect(0,0,w,h);ctx.strokeStyle="#35d07f";ctx.lineWidth=Math.max(2,w/500);ctx.beginPath();ctx.moveTo(0,h*aiLineSettings.position/100);ctx.lineTo(w,h*aiLineSettings.position/100);ctx.stroke();ctx.font=`bold ${Math.max(14,w/45)}px Arial`;ctx.fillStyle="#35d07f";for(const d of aiLastDetections){ctx.strokeRect(d.x,d.y,d.width,d.height);ctx.fillText(`رادیاتور ${Math.round(d.score*100)}٪`,d.x,Math.max(18,d.y-5));}}
async function loadOrtRuntime(){if(window.ort?.InferenceSession)return window.ort;setAiStatus("در حال دریافت موتور ONNX Runtime Web…");await new Promise((resolve,reject)=>{const script=document.createElement("script");script.src="https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.webgpu.min.js";script.crossOrigin="anonymous";script.async=true;script.onload=resolve;script.onerror=()=>reject(new Error("دریافت ONNX Runtime Web از CDN ناموفق بود."));document.head.appendChild(script);});if(!window.ort?.InferenceSession)throw new Error("کتابخانه ONNX Runtime بارگذاری شد اما API آن در دسترس نیست.");if(window.ort.env?.wasm)window.ort.env.wasm.wasmPaths="https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/";return window.ort;}
async function stopAi({disposeModel=false}={}){aiLoopRunning=false;aiRunGeneration+=1;$("stopAi").disabled=true;if(aiInferenceTask){try{await aiInferenceTask;}catch(_){} }if(disposeModel&&aiDetector){try{await aiDetector.dispose();}catch(_){}aiDetector=null;}if(aiTracker){aiTracker.reset();aiTracker=null;}aiLastDetections=[];aiFrameTimes=[];$("aiMetrics").textContent="تشخیص: — | ردیابی فعال: — | FPS واقعی: — | زمان پردازش: —";drawAiOverlay();}
async function startAiLoop(){const video=$("video");if(document.hidden||!aiDetector||!countStream||aiLoopRunning||!video.videoWidth)return;if(aiBusy){setTimeout(()=>{if(countStream&&aiDetector&&!aiLoopRunning)startAiLoop();},100);return;}const runGeneration=++aiRunGeneration;const{RadiatorLineCounter}=await import("./ai/web/line-counter.js");if(runGeneration!==aiRunGeneration||!countStream||!aiDetector)return;aiCountBase=count;aiTracker=new RadiatorLineCounter({line:{x1:0,y1:video.videoHeight*aiLineSettings.position/100,x2:video.videoWidth,y2:video.videoHeight*aiLineSettings.position/100},maxDistance:Math.max(60,video.videoWidth*.09),maxMissedFrames:10,minConfidence:.4,direction:aiLineSettings.direction,reidWindowFrames:30,maxLostTracks:60});aiFrameTimes=[];aiLoopRunning=true;$("stopAi").disabled=false;setAiStatus("مدل آماده است؛ تشخیص زنده فعال شد.");const loop=async()=>{if(!aiLoopRunning||runGeneration!==aiRunGeneration||!countStream||!aiDetector)return;if(aiBusy){setTimeout(loop,16);return;}aiBusy=true;const started=performance.now();try{aiInferenceTask=aiDetector.detect(video);const detections=await aiInferenceTask;if(!aiLoopRunning||runGeneration!==aiRunGeneration||!aiTracker)return;aiLastDetections=detections;const result=aiTracker.update(aiLastDetections);const nextCount=aiCountBase+result.total;if(nextCount!==count){count=nextCount;renderCount();}drawAiOverlay();const completedAt=performance.now();aiFrameTimes.push(completedAt);while(aiFrameTimes.length>1&&completedAt-aiFrameTimes[0]>2000)aiFrameTimes.shift();const measuredFps=aiFrameTimes.length>1?(aiFrameTimes.length-1)*1000/(aiFrameTimes[aiFrameTimes.length-1]-aiFrameTimes[0]):0;if(completedAt-aiLastUiUpdate>=500){aiLastUiUpdate=completedAt;$("aiMetrics").textContent=`تشخیص: ${aiLastDetections.length} | ردیابی فعال: ${result.activeTracks.length} | موتور: ${aiDetector.executionProvider||"WASM"} | FPS واقعی: ${measuredFps.toFixed(1)} (هدف 12) | زمان پردازش: ${Math.round(completedAt-started)} ms`;}}catch(error){if(runGeneration===aiRunGeneration){aiLoopRunning=false;setAiStatus("خطا در اجرای مدل: "+(error?.message||error),true);$("stopAi").disabled=true;}}finally{aiInferenceTask=null;aiBusy=false;}if(aiLoopRunning&&runGeneration===aiRunGeneration){const elapsed=performance.now()-started;setTimeout(loop,Math.max(0,1000/AI_TARGET_FPS-elapsed));}};loop();}
async function loadDefaultModel(){
 aiDetector=null;
 let detector=null;
 try{
  const response=await fetch("./ai/artifacts/radiator_detector.onnx",{cache:"no-store"});
  if(!response.ok){setAiStatus("مدل اختصاصی رادیاتور هنوز منتشر نشده؛ شمارش خودکار تخصصی غیرفعال است.",true);return;}
  const modelData=await response.arrayBuffer();
  if(modelData.byteLength<1024){setAiStatus("فایل مدل اختصاصی معتبر نیست؛ شمارش خودکار غیرفعال است.",true);return;}
  setAiStatus("مدل اختصاصی دریافت شد؛ در حال آماده‌سازی موتور پردازش…");
  const ort=await loadOrtRuntime();
  const{RadiatorOnnxDetector}=await import("./ai/web/radiator-inference.js");
  detector=new RadiatorOnnxDetector({ort,modelData,confidenceThreshold:.35,inputSize:640});
  await detector.load();
  aiDetector=detector;
  setAiStatus("مدل اختصاصی بارگذاری شد؛ شمارش زنده آماده است. دقت نهایی باید در خط تولید ارزیابی شود.");
  if(countStream)await startAiLoop();
 }catch(error){
  if(detector){try{await detector.dispose();}catch(_){}}
  aiDetector=null;
  setAiStatus("مدل اختصاصی بارگذاری نشد؛ شمارش خودکار غیرفعال است: "+(error?.message||error),true);
 }
}
$("stopAi").addEventListener("click",stopAi);
const originalStopCamera=stop;
stop=async function(which){if(which==="count"){originalStopCamera(which);await stopAi();const canvas=$("aiOverlay");if(canvas)canvas.getContext("2d").clearRect(0,0,canvas.width,canvas.height);return;}return originalStopCamera(which);};
const originalStartCamera=start;
start=async function(which){await originalStartCamera(which);if(which==="count"&&countStream&&aiDetector){const video=$("video");if(video.readyState>=2)await startAiLoop();else video.addEventListener("loadeddata",()=>startAiLoop(),{once:true});}};
loadDefaultModel();

// Avoid burning battery and heating Android devices while the app is in the
// background. The visible count is persisted, then tracking resumes on return.
document.addEventListener("visibilitychange", async () => {
  if (document.hidden) {
    if (aiLoopRunning) {
      await stopAi();
      setAiStatus("برنامه در پس‌زمینه است؛ پردازش دوربین برای صرفه‌جویی در باتری متوقف شد.");
    }
    return;
  }
  if (countStream && aiDetector && !aiLoopRunning) {
    setAiStatus("برنامه فعال شد؛ شمارش زنده از سر گرفته می‌شود.");
    await startAiLoop();
  }
});


// Offer the native install prompt on supported Android browsers.
let deferredInstallPrompt = null;
const installButton = $("installApp");
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  deferredInstallPrompt = event;
  if (installButton) installButton.hidden = false;
});
installButton?.addEventListener("click", async () => {
  if (!deferredInstallPrompt) return;
  installButton.disabled = true;
  try {
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installButton.hidden = true;
  } catch (error) {
    console.warn("PWA install prompt failed:", error);
  } finally {
    installButton.disabled = false;
  }
});
window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  if (installButton) installButton.hidden = true;
  setAiStatus("برنامه با موفقیت روی دستگاه نصب شد. برای استفاده، آن را از صفحه اصلی باز کنید.");
});
if (window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone) {
  if (installButton) installButton.hidden = true;
}

// Release camera hardware when the document is being navigated away from or
// placed into the back-forward cache. This prevents a stale camera session
// from holding the device after leaving the app.
window.addEventListener("pagehide", () => {
  // Invalidate permission prompts still pending when the page is suspended.
  // stopAi invalidates its inference generation immediately; camera tracks below
  // are stopped synchronously because pagehide may suspend this document.
  void stopAi();
  countCameraRequest++;
  dataCameraRequest++;
  // pagehide may suspend the document immediately: stop tracks synchronously
  // instead of waiting for an in-flight inference promise to settle.
  for (const stream of [countStream, dataStream]) {
    if (stream) stream.getTracks().forEach(track => track.stop());
  }
  countStream = null;
  dataStream = null;
  $("video").srcObject = null;
  $("datasetVideo").srcObject = null;
  aiLoopRunning = false;
  aiRunGeneration += 1;
  $("startCamera").disabled = false;
  $("stopCamera").disabled = true;
  $("cameraHint").hidden = false;
  $("datasetCamera").disabled = false;
  $("datasetStop").disabled = true;
  $("datasetHint").hidden = false;
  $("stopAi").disabled = true;
});

"use strict";
const embedded = location.pathname.startsWith("/studio-local/");
const studioBase = embedded ? "/studio-local" : "";
let studioCsrf;
async function studioHeaders(headers){
 if(!embedded)return headers;
 if(!studioCsrf){
  const response=await fetch("/api/auth/me");
  studioCsrf=(await response.json()).csrf;
 }
 return {...headers,"X-CSRF-Token":studioCsrf};
}
const sections = [
 ["inicio","Inicio","⌂"],["chat","Conversación","◫"],["voz","Voz y audio","♬"],
 ["personalidad","Personalidad","☺"],["animaciones","Animaciones","✧"],["musica","Música","♫"],
 ["ia","Inteligencia artificial","◎"],["automatizacion","Automatización","◷"],
 ["dispositivo","Dispositivo","▣"],["diagnostico","Diagnóstico","≋"],["config","Configuración","⚙"],
];
const $ = id => document.getElementById(id);
let catalog={visuals:[],songs:[]}, config={values:{},choices:{},voices:{}}, snapshot={}, page, toastTimer;
let preview=null, selected=60, latest=null, pinned=false, drawing=null, frameKey="", elapsed=0;
let models={models:[],available:false}, outputs=[];
let playlistDraft=[], musicFavorites=new Set(JSON.parse(localStorage.getItem("yaku-music-favorites")||"[]"));
let filtering="", favorites=new Set(JSON.parse(localStorage.getItem("yaku-favorites")||"[]"));
const main=$("main");
function node(tag, text, cls) {
 const el=document.createElement(tag); if(text!==undefined) el.textContent=text; if(cls) el.className=cls; return el;
}
function append(parent,...children){ parent.append(...children); return parent; }
function button(text, action, cls){const b=node("button",text,cls);b.addEventListener("click",action);return b;}
function notify(text){$("toast").textContent=text;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").textContent="",5000);}
async function api(path, data){
 const response=await fetch(studioBase+"/api/"+path,data===undefined?{}:{method:"POST",headers:await studioHeaders({"Content-Type":"application/json","X-Yaku-Studio":"1"}),body:JSON.stringify(data)});
 const out=await response.json(); if(!response.ok) throw new Error(out.error);return out;
}
async function control(action, args={}, quiet=false, onReceipt=null){
 try {
  const r=await api("control",{action,...args});
  if(onReceipt)onReceipt(r.id);
  if(!r.id){if(!quiet)notify("Orden enviada al agente.");return r;}
  for(let i=0;i<200;i++){
   await new Promise(resolve=>setTimeout(resolve,350));
   const event=await api("result/"+r.id);
   if(!event) continue;
   if(event.error)throw new Error(event.error);
   if(!quiet)notify(event.confirmed?"Confirmado por el agente.":"Orden recibida.");
   return event;
  }
  throw new Error("La operación sigue sin confirmación. Consulta Diagnóstico.");
 } catch(e){notify(e.message);return {error:e.message};}
}
async function save(key,value){
 try {await api("config",{[key]:value});config.values[key]=value;notify("Configuración guardada.");}
 catch(e){notify(e.message);}
}
function title(name,desc){const h=node("div",undefined,"heading");const a=node("div");append(a,node("h1",name),node("p",desc));return append(h,a);}
function metric(name,id){const box=node("div",undefined,"metric");const value=node("strong","—");value.id=id;return append(box,value,node("small",name));}
function section(name,...content){return append(node("section",undefined,"section"),node("h2",name),...content);}
function actions(...items){return append(node("div",undefined,"actions"),...items);}
function face(){
 const box=node("div",undefined,"face-wrap"), pic=node("img");pic.alt="Rostro de Yaku";pic.hidden=true;drawing=pic;
 latest=node("span","Esperando confirmación","tag");return append(box,pic,latest);
}
function inputRow(label,key,initial,options){
 const v=config.values[key]??initial, row=node("div",undefined,"row"), lab=node("label",label);
 let input;
 if(options){input=node("select");for(const [value,name] of options){const option=node("option",name);option.value=value;input.append(option);}input.value=v; input.addEventListener("change",()=>save(key,typeof initial==="number"?Number(input.value):input.value));}
 else if(typeof initial==="boolean"){input=node("input");input.type="checkbox";input.checked=v;input.addEventListener("change",()=>save(key,input.checked));}
 else {input=node("input");input.type="range";input.min=key==="speed"?.75:key==="frequency"?.25:key==="brightness"?20:0;input.max=key==="speed"?1.5:key==="frequency"?3:key==="brightness"?100:1;input.step=key==="brightness"?1:.01;input.value=v;input.title=v;const valueLabel=node("small",String(v));lab.append(valueLabel);input.addEventListener("input",()=>valueLabel.textContent=input.value);input.addEventListener("change",()=>save(key,Number(input.value)));}
 input.id="setting-"+key;lab.htmlFor=input.id;return append(row,lab,input);
}
function textRow(label,key,initial,maxLength){
 const input=node("input");input.value=config.values[key]??initial;input.maxLength=maxLength;input.id="setting-"+key;
 input.addEventListener("change",()=>save(key,input.value));const lab=node("label",label);lab.htmlFor=input.id;
 return append(node("div",undefined,"row"),lab,input);
}
const choice=(key,initial,label)=>inputRow(label,key,initial,(config.choices[key]||[]).map(x=>[x,x]));
const music = (command,title) => control("music",{command,title});
const miniPlayer = () => {
 const bar=node("div",undefined,"pane player"), sh=node("strong","Sin reproducción");sh.id="playing";
 const p=node("progress");p.id="progress";p.max=1;p.value=0;
 return append(bar,sh,p,actions(button("Anterior",()=>music("previous")),button("Pausa",()=>music("pause")),button("Continuar",()=>music("resume")),button("Siguiente",()=>music("next")),button("Detener",()=>music("stop"))));
};
const show=(id,val)=>{const el=$(id);if(el)el.textContent=val;};
function home(){
 const details=node("div",undefined,"details");
 for(const [label,id] of [["Dispositivo","port"],["Modelo local","model"],["Personalidad","person"],["Perfil acústico","profile"],["Sensibilidad","sens"],["Salida","output"]])details.append(metric(label,id));
 const right=node("div",undefined,"hero-info");const state=node("h2","En espera");state.id="session";
 append(right,node("small","SESIÓN DE YAKU"),state,details);
 const stage=append(node("div",undefined,"hero"),face(),right);
 return [title("Centro de control","Estado de Yaku y acceso rápido al dispositivo."),stage,section("Control rápido",
  actions(button("Despertar",()=>control("wake"),"primary"),button("Escuchar",()=>control("listen")),button("Reposo",()=>control("idle")),button("Dormir",()=>control("sleep")),
  button("Silenciar micrófono",()=>save("muted",!config.values.muted)),button("Música navideña",()=>music("christmas")),
  button("Reconectar",()=>control("reconnect")),button("Reiniciar agente",()=>control("restart")))),section("Reproducción",miniPlayer())];
}
const chatKinds = {
 mic:["🎙","Micrófono físico"], web:["⌨","Chat web"],
 spoken:["◖","Yaku · voz"], written:["◇","Yaku · texto"],
 touch:["◎","Pantalla Nextion"], notice:["◌","Reconocimiento"], diagnostic:["≋","Diagnóstico"],
};
const chatTime = new Intl.DateTimeFormat("es-PE",{hour:"2-digit",minute:"2-digit",second:"2-digit"});
let chatEvents=[], chatBusy=false, chatPoll=0, chatView=null;
function drawChatWave(){
 const canvas=$("chat-wave"); if(!canvas)return;
 const ctx=canvas.getContext("2d"), t=snapshot.telemetry||{}, now=Date.now()/1000;
 const fresh=snapshot.agent?.stage==="listo" && now-(t.mic_at||0)<1.3;
 const peaks=fresh?t.mic_wave:null;
 ctx.clearRect(0,0,canvas.width,canvas.height);
 ctx.fillStyle=getComputedStyle(canvas).getPropertyValue("--blue").trim();
 if(peaks?.length){
  const width=canvas.width/peaks.length;
  for(let i=0;i<peaks.length;i++){
   const amplitude=Math.max(1,Math.min(canvas.height-2, Math.sqrt(peaks[i]/32768)*canvas.height));
   ctx.fillRect(i*width+1,(canvas.height-amplitude)/2,Math.max(1,width-3),amplitude);
  }
 }
 show("chat-input",fresh?(t.input_state||"Audio recibido")+" · "+Number(t.microphone?.rms_dbfs??0).toFixed(1)+" dBFS":"Sin muestras recientes");
 const stage=snapshot.agent?.stage==="listo"?(t.chat_stage||t.session||"Esperando activación"):"Desconectada";
 show("chat-stage",stage);
 $("chat-stage")?.classList.toggle("busy",["Transcribiendo","Procesando consulta","Generando respuesta","Hablando"].includes(stage));
}
async function pollChat(){
 if(page!=="chat"||chatBusy)return;
 chatBusy=true;
 try{
  chatEvents=(await api("chat")).events;
  if(page==="chat")chatView?.();
 }catch{}finally{chatBusy=false;}
}
function chat(){
 let activeRequest=null, lastRender="", pending=false;
 const panel=node("div",undefined,"chat-panel");
 const history=node("div",undefined,"chat-history");history.id="history";history.tabIndex=0;history.setAttribute("aria-label","Historial de conversación");
 const diagnostic=node("details",undefined,"chat-diagnostic");
 const diagnosticList=node("div",undefined,"chat-diagnostic-list");
 append(diagnostic,node("summary","Diagnóstico de reconocimiento"),inputRow("Registrar descartes durante esta sesión","chat_diagnostics",false),diagnosticList);
 const waveform=node("canvas");waveform.id="chat-wave";waveform.width=192;waveform.height=28;
 waveform.setAttribute("aria-label","Picos recientes del micrófono físico");
 const stage=node("strong","Esperando activación");stage.id="chat-stage";
 const audio=node("small","Sin muestras recientes");audio.id="chat-input";
 const live=append(node("div",undefined,"chat-live"),waveform,append(node("div"),stage,audio));
 function message(event, diagnosticItem=false){
  const [icon, source]=chatKinds[event.kind]||chatKinds.notice;
  const user=["mic","web"].includes(event.kind);
  const line=node("article",undefined, "chat-line "+(user?"from-user":"from-yaku"));
  const avatar=node("span",icon,"chat-avatar");avatar.setAttribute("aria-hidden","true");
  const box=node("div",undefined,"chat-bubble");
  const stamp=new Date(event.time*1000);
  append(box,append(node("div",undefined,"chat-meta"),node("span",source),node("time",chatTime.format(stamp))),
   node("p",event.text));
  if(event.original || event.activation){
   const extra=node("details",undefined,"chat-original");
   append(extra,node("summary",event.activation?"Detalle de activación":"Texto original de Whisper"));
   if(event.original)extra.append(node("p",event.original));
   if(event.activation)extra.append(node("p",event.interpreted?"Consulta extraída: "+event.interpreted:"Activación aceptada."));
   box.append(extra);
  }
  if(!diagnosticItem&&["spoken","written"].includes(event.kind)){
   const replay=button("Escuchar",async()=>{replay.disabled=true;try{await control("replay",{message:event.id});}finally{replay.disabled=false;}},"chat-link");
   append(box,actions(button("Copiar",async()=>{try{await navigator.clipboard.writeText(event.text);notify("Respuesta copiada.");}catch(e){notify(e.message);}},"chat-link"),replay));
  }
  return append(line,avatar,box);
 }
 const orderedKey=()=>chatEvents.map(m=>m.id).join("|");
 chatView=()=>{
  const key=orderedKey();
  if(lastRender===key)return;
  const follow=history.scrollHeight-history.clientHeight-history.scrollTop<50;
  // Append only new events, preserving open details and manually selected scroll position.
  const visible=chatEvents.filter(m=>m.kind!=="diagnostic"), prior=history.querySelectorAll("[data-event]");
  const keep=new Set(visible.map(m=>m.id));
  for(const item of prior)if(!keep.has(item.dataset.event))item.remove();
  const existing=new Set([...history.querySelectorAll("[data-event]")].map(e=>e.dataset.event));
  history.querySelector(".chat-empty")?.remove();
  for(const event of visible)if(!existing.has(event.id)){
   const item=message(event);item.dataset.event=event.id;history.append(item);
  }
  if(!visible.length)history.append(node("p","Di «Hola Yaku» o escribe un mensaje para iniciar.","chat-empty"));
  diagnosticList.replaceChildren(...chatEvents.filter(m=>m.kind==="diagnostic").map(event=>message(event,true)));
  if(!diagnosticList.childElementCount)diagnosticList.append(node("small","Sin descartes registrados."));
  if(follow)history.scrollTop=history.scrollHeight;
  lastRender=key;
 };
 const field=node("textarea");field.placeholder="Escribe un mensaje…";field.maxLength=1000;field.rows=2;field.setAttribute("aria-label","Mensaje para Yaku");
 const send=button("Enviar",async()=>{
  if(pending||!field.value.trim())return;
  pending=true;send.disabled=true;const text=field.value.trim();field.value="";
  const r=await control("chat",{text},true,id=>{activeRequest=id;stop.disabled=!id;});
  activeRequest=null;stop.disabled=true;pending=false;send.disabled=false;
  if(r.error&&r.error!=="Respuesta cancelada.")field.value=text;
  pollChat();field.focus();
 },"primary");
 const stop=button("Cancelar",async()=>{if(activeRequest)try{await api("cancel",{id:activeRequest});}catch(e){notify(e.message);}});stop.disabled=true;
 field.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();send.click();}});
 const clear=button("Nueva conversación",async()=>{await control("clear");pollChat();});
 const composer=append(node("div",undefined,"chat-composer"),field,actions(send,stop,button("Activar micrófono",()=>control("listen")),clear));
 append(panel,live,history,composer);
 lastRender="initial";chatView();
 return [title("Conversación","Micrófono físico y chat web en una sola sesión."),panel,diagnostic,inputRow("Leer respuestas del chat","voice_chat",true)];
}
function gallery(){
 const list=node("div",undefined,"catalog"), search=node("input");search.type="search";search.placeholder="Buscar estado o identificador";search.value=filtering;search.setAttribute("aria-label","Buscar animaciones");
 const chosen=node("h2");chosen.id="chosen";
 function items(){
  list.replaceChildren(...catalog.visuals.filter(v=>(!pinned||favorites.has(v.id))&&(v.name+" "+v.id).toLowerCase().includes(filtering.toLowerCase())).map(v=>{
   const item=button(v.name,()=>{selected=v.id;preview=v.id;frameKey="";show("chosen",v.name);items();});item.classList.toggle("selected",selected===v.id);item.append(node("small",`ID ${v.id} · ${v.frames.length} fotogramas`));return item;
  }));
 }
 search.addEventListener("input",()=>{filtering=search.value;items();});items();
 chosen.textContent=catalog.visuals.find(v=>v.id===selected)?.name||"Catálogo";
 const seconds=node("select");seconds.setAttribute("aria-label","Duración en pantalla");for(const n of [5,8,15,30,60,0]){const option=node("option",n?n+" s":"Permanente");option.value=n;seconds.append(option);}seconds.value=8;
 return [title("Animaciones","71 identificadores instalados. El modo de previsualización solo cambia el navegador."),
  append(node("div",undefined,"hero"),face(),append(node("div",undefined,"hero-info"),chosen,actions(
  button("Previsualizar",()=>{preview=selected;frameKey="";}),button("Enviar a Nextion",async()=>{const r=await control("visual",{id:selected,seconds:Number(seconds.value)});if(r.confirmed){preview=null;frameKey="";}},"primary"),seconds,
  button("Volver a automático",()=>{preview=null;control("automatic");}),button("★ Favorito",()=>{favorites.has(selected)?favorites.delete(selected):favorites.add(selected);localStorage.setItem("yaku-favorites",JSON.stringify([...favorites]));items();})))),
  section("Catálogo",actions(search,button("Alternar favoritos",()=>{pinned=!pinned;items();})),list)];
}
function audio(){
 const phrase=node("textarea");phrase.value="Hola, soy Yaku. Estoy lista para ayudarte.";phrase.setAttribute("aria-label","Texto de prueba");
 return [title("Voz y audio","Selecciona la voz, las salidas y la sensibilidad del micrófono físico."),
  inputRow("Voz","voice","es-PE-CamilaNeural",Object.entries(config.voices)),
  inputRow("Velocidad","speed",1),inputRow("Tono de Edge","pitch",0,[-15,-5,0,5,15].map(x=>[x,x+" Hz"])),
  choice("acoustic_profile","interior","Perfil acústico"),
  inputRow("Sensibilidad de activación","wake_sensitivity",.55,[[.25,"Baja"],[.55,"Media"],[.75,"Alta"],[.95,"Muy alta"]]),
  inputRow("Detectar «Hola»","wake_hola",true),inputRow("Detectar «Hola Yaku»","wake_yaku",true),
  inputRow("Silenciar micrófono","muted",false),
  metric("Último nivel medido del INMP441","microphone"),
  inputRow("Salida","audio_output","yaku",[["yaku","Solo Yaku"],["laptop","Solo laptop"],["both","Laptop y Yaku"],["silent","Silencio total"]]),
  inputRow("Dispositivo de salida de Windows","windows_audio_device",-1,[[-1,"Predeterminado"],...outputs.map(d=>[d.id,d.name])]),
  inputRow("Ganancia general de Yaku","yaku_volume",1),inputRow("Voz en Yaku","volume",1),inputRow("Música en Yaku","music_volume",.65),
  inputRow("Ganancia general de laptop","laptop_volume",1),inputRow("Voz en laptop","laptop_voice_volume",.8),inputRow("Música en laptop","laptop_music_volume",.65),
  inputRow("Compensación manual","audio_delay_ms",0,[-200,-100,-50,0,50,100,200].map(x=>[x,x+" ms"])),
  section("Reconocimiento avanzado",
   inputRow("Umbral Silero","vad_threshold",.55,[[.4,"0,40"],[.55,"0,55 · Actual"],[.7,"0,70"]]),
   inputRow("Silencio para cerrar frase","silence_ms",1000,[600,800,1000,1400,1800].map(n=>[n,n+" ms"])),
   inputRow("Longitud máxima de captura","max_seconds",12,[8,12,18,25].map(n=>[n,n+" s"])),
   button("Aplicar y reiniciar",()=>control("restart"))),
  section("Prueba de voz",phrase,button("Reproducir prueba",()=>control("voice_test",{text:phrase.value}),"primary"))];
}
function musicPage(){
 const file=node("input");file.type="file";file.accept=".wav,.mp3";file.hidden=true;
 file.addEventListener("change",async()=>{
  if(!file.files[0])return;
  const song=file.files[0];
  try{
   const response=await fetch(studioBase+"/api/import",{method:"POST",headers:await studioHeaders({"X-Yaku-Studio":"1","Content-Type":"application/octet-stream","X-Yaku-Filename":encodeURIComponent(song.name)}),body:song});
   const imported=await response.json();if(!response.ok)throw new Error(imported.error);
   catalog=await api("catalog");render();notify(imported.name+" incorporada.");
  }catch(e){notify(e.message);}
 });
 const list=node("ol"), playlists=node("select"), name=node("input");name.placeholder="Nombre de la lista";name.maxLength=40;
 const refresh=()=>{
  list.replaceChildren(...playlistDraft.map((title,i)=>append(node("li"),node("span",title+" "),
   button("Quitar",()=>{playlistDraft.splice(i,1);refresh();}))));
  playlists.replaceChildren(...Object.keys(config.playlists||{}).map(name=>{const o=node("option",name);o.value=name;return o;}));
 };refresh();
 const apply=async(remove)=>{
  try{await api("playlist",remove?{name:playlists.value,delete:true}:{name:name.value,tracks:playlistDraft});
   config=await api("config");refresh();notify("Listas actualizadas.");
  }catch(e){notify(e.message);}
 };
 const queue=node("p",undefined,"muted");queue.id="music-queue";
 return [title("Música","Biblioteca WAV y MP3 del reproductor local."),miniPlayer(),queue,
  inputRow("Repetir lista","music_repeat",false),inputRow("Animaciones navideñas","festive_enabled",true),
  section("Biblioteca",actions(button("Villancicos",()=>music("christmas"),"primary"),button("Mezclar",()=>music("shuffle")),
  button("Importar audio",()=>file.click()),button("Reproducir favoritas",()=>control("music",{command:"playlist",tracks:[...musicFavorites]}))),file,
  ...catalog.songs.map(s=>append(node("div",undefined,"row"),append(node("div"),node("strong",s.name),
  node("small",s.seconds===null?"Duración no disponible":format(s.seconds))),actions(button("Reproducir",()=>music("title",s.name)),
  button("Añadir a lista",()=>{if(playlistDraft.length<60){playlistDraft.push(s.name);refresh();}}),
  button(musicFavorites.has(s.name)?"★":"☆",event=>{musicFavorites.has(s.name)?musicFavorites.delete(s.name):musicFavorites.add(s.name);localStorage.setItem("yaku-music-favorites",JSON.stringify([...musicFavorites]));event.currentTarget.textContent=musicFavorites.has(s.name)?"★":"☆";}))))),
  section("Listas de reproducción",list,actions(name,button("Guardar lista",()=>apply(false)),button("Reproducir selección",()=>control("music",{command:"playlist",tracks:playlistDraft}))),
  actions(playlists,button("Abrir lista",()=>{playlistDraft=[...(config.playlists?.[playlists.value]||[])];refresh();}),
  button("Eliminar lista guardada",()=>apply(true))))];
}
async function render(){
 page=location.hash.slice(1)||"inicio";
 drawing=null; frameKey="";preview=null;
 document.querySelectorAll("nav a").forEach(a=>a.getAttribute("href")==="#"+page?a.setAttribute("aria-current","page"):a.removeAttribute("aria-current"));
 let body=[];
 if(page==="inicio")body=home();
 if(page==="chat"){
  if(embedded){const link=node("a","Abrir Agente IA");link.href="/#agente";link.target="_top";body=[title("Conversación","Yaku conserva el historial compartido en Agente IA."),link];}
  else body=chat();
 }
 if(page==="voz")body=audio();
 if(page==="animaciones")body=gallery();
 if(page==="musica")body=musicPage();
 if(page==="personalidad")body=[title("Personalidad","Ajustes de comportamiento compartidos con el agente."),
  choice("personality","equilibrada","Personalidad"),choice("mode","mascota","Modo"),
  inputRow("Expresividad","expression_intensity",1),inputRow("Brillo","brightness",100),
  textRow("Saludo inicial","greeting","",180),textRow("Despedida","farewell","",180),
  inputRow("Espera entre preguntas","sleep_seconds",12,[[8,"8 segundos"],[12,"12 segundos"],[20,"20 segundos"],[30,"30 segundos"]])];
 if(page==="personalidad"){
  const preset=node("select"), name=node("input");name.placeholder="Nombre del perfil";name.maxLength=40;
  for(const value of config.presets||[]){const option=node("option",value);option.value=value;preset.append(option);}
  const change=async(mode,key)=>{try{await api("preset",{mode,name:key});config=await api("config");render();notify("Perfil actualizado.");}catch(e){notify(e.message);}};
  body.push(section("Perfiles",actions(preset,button("Aplicar",()=>change("apply",preset.value)),
   button("Eliminar perfil guardado",()=>change("delete",preset.value)),name,button("Guardar ajuste actual",()=>change("save",name.value)))));
 }
 if(page==="automatizacion")body=[title("Automatización","Control de actividades durante el reposo."),inputRow("Actividades autónomas","autonomous",true),
  inputRow("Frecuencia","frequency",1),inputRow("Tiempo antes de dormir","autonomous_sleep_seconds",300,[[180,"3 minutos"],[300,"5 minutos"],[600,"10 minutos"]]),
  inputRow("Intervalo mínimo base","activity_min",4,[2,4,8,12,20].map(x=>[x,x+" s"])),
  inputRow("Intervalo máximo base","activity_max",12,[8,12,20,30,60].map(x=>[x,x+" s"])),
  inputRow("Probabilidad de actividad por intento","activity_probability",1),
  inputRow("Inicio del horario autónomo","activity_start_hour",0,Array.from({length:24},(_,x)=>[x,x+":00"])),
  inputRow("Fin del horario autónomo","activity_end_hour",24,Array.from({length:25},(_,x)=>[x,x+":00"]))];
 if(page==="automatizacion"&&config.activities){
  const enabled=()=>new Set(config.values.activity_filter||Object.keys(config.activities));
  body.push(section("Actividades permitidas",...Object.entries(config.activities).map(([key,label])=>{
   const input=node("input");input.type="checkbox";input.checked=enabled().has(key);input.id="activity-"+key;
   const lab=node("label",label);lab.htmlFor=input.id;
   input.onchange=()=>{const list=enabled();input.checked?list.add(key):list.delete(key);save("activity_filter",[...list]);};
   return append(node("div",undefined,"row"),lab,input);
  })));
 }
 if(page==="ia")body=[title("Inteligencia artificial","La conversación conserva la memoria del agente y el conocimiento de YakuToring."),
  metric("Modelo del agente","model"),node("p",models.available?"Ollama local disponible.":"Ollama local sin respuesta.","muted"),
  append(node("div",undefined,"details"),metric("Última respuesta local","llm-latency"),metric("Última síntesis de voz","tts-latency")),
  inputRow("Modelo para el próximo inicio","llm_model","qwen2.5:7b",models.models.map(m=>[m,m])),
  inputRow("Temperatura","temperature",.2,[[0,"0 · Precisa"],[.2,"0,2 · Moderada"],[.5,"0,5 · Flexible"],[.8,"0,8 · Creativa"]]),
  inputRow("Límite de respuesta","response_tokens",120,[[60,"60 tokens"],[120,"120 tokens"],[180,"180 tokens"],[250,"250 tokens"]]),
  inputRow("Memoria corta","history_turns",4,[1,2,4,6,8].map(n=>[n,n+" turnos"])),
  textRow("Instrucciones de estilo","custom_instructions","",700),actions(button("Aplicar y reiniciar",()=>control("restart")),button("Abrir conversación",()=>location.hash="chat")),
  section("Memoria",button("Limpiar memoria",()=>control("clear")))];
 if(page==="dispositivo")body=[title("Dispositivo","Información de la conexión controlada por el agente de voz."),
  append(node("div",undefined,"grid"),metric("Puerto y velocidad","port"),metric("Captura del agente","device"),metric("Último estado visual confirmado","visual"),metric("Tiempo de conexión","uptime"),metric("Firmware","firmware"),metric("Heartbeat","heartbeat"),metric("Nextion","link-panel")),
  section("Acciones",actions(button("Iniciar",()=>control("start")),button("Desconectar",()=>control("stop")),button("Reconectar",()=>control("reconnect")),button("Probar comunicación",()=>control("ping")),button("Probar pantalla",()=>control("visual",{id:60,seconds:6}))))];
 if(page==="diagnostico"){
  const log=node("pre","Cargando…","pane"), search=node("input");search.placeholder="Filtrar eventos";let lines=[];
  const filter=()=>log.textContent=lines.filter(l=>l.toLowerCase().includes(search.value.toLowerCase())).join("\n");
  search.addEventListener("input",filter);
  const reload=async()=>{try{lines=(await api("logs")).lines;filter();}catch(e){notify(e.message);}};
  body=[title("Diagnóstico","Eventos del agente y pruebas de comunicación y audio."),
    actions(search,button("Actualizar",reload),button("Probar micrófono",async()=>{const r=await control("mic_test",{},true);if(r.metrics)notify("Nivel RMS "+r.metrics.rms_dbfs+" dBFS · saturación "+r.metrics.clip_samples+" muestras.");}),button("Descargar registro",()=>{
      const a=node("a");a.href=URL.createObjectURL(new Blob([lines.join("\n")],{type:"text/plain"}));a.download="registro-yaku.txt";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    })),log];reload();
 }
 if(page==="config"){
  const file=node("input");file.type="file";file.accept=".json";file.hidden=true;file.addEventListener("change",async()=>{
   try{const values=JSON.parse(await file.files[0].text());await api("config",values);config=await api("config");render();notify("Configuración importada.");}catch(e){notify(e.message);}
  });
  body=[title("Configuración","Los ajustes se guardan en el perfil local de Yaku."),actions(button("Exportar ajustes",()=>{
   const a=node("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(config.values,null,2)],{type:"application/json"}));a.download="yaku-config.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }),button("Importar ajustes",()=>file.click()),button("Reiniciar agente",()=>control("restart")),
  button(config.startup?"Desactivar inicio con Windows":"Iniciar con Windows",async()=>{
   try{const r=await api("startup",{enabled:!config.startup});config.startup=r.enabled;render();notify("Inicio con Windows actualizado.");}
   catch(e){notify(e.message);}
  })),file,
  section("Aplicación",node("p","La interfaz funciona en 127.0.0.1. Cerrar esta pestaña deja el agente y el reproductor en ejecución.","muted"))];
 }
 main.replaceChildren(...body); repaint(); if(page==="chat"){pollChat();drawChatWave();}
}
function format(s){const total=Math.floor(s||0);return Math.floor(total/60)+":"+String(total%60).padStart(2,"0");}
function repaint(){
 const a=snapshot.agent||{}, t=snapshot.telemetry||{}, connected=a.stage==="listo";
 $("side-dot").classList.toggle("on",connected);show("side-status",connected?"Conectada · "+a.port:a.stage==="reconectando"?"Reconectando":a.stage==="preparando"?"Preparando agente":"Desconectada");
 show("session",connected?t.session||"Conectada":"Desconectada");show("device",connected?"Captura inicializada":a.stage||"Desconectada");
 show("port",connected?`${a.port} · ${(t.baud||921600).toLocaleString("es")} baudios`:"—");show("model",t.model||"—");show("person",config.values.personality||"Equilibrada");show("profile",config.values.acoustic_profile||"Interior");
 show("sens",({.25:"Baja",.55:"Media",.75:"Alta",.95:"Muy alta"})[config.values.wake_sensitivity??.55]||"Personalizada");
 show("output",({yaku:"Solo Yaku",laptop:"Solo laptop",both:"Laptop y Yaku",silent:"Silencio total"})[config.values.audio_output||"yaku"]);
 show("visual",t.visual==null?"—":"ID "+t.visual);show("uptime",t.started?format(Date.now()/1000-t.started):"—");
 show("firmware",t.firmware||"—");show("heartbeat",t.heartbeat?"Habilitado":"—");
 show("link-panel",t.nextion_confirmed?"Confirmada":"—");
 show("microphone",t.microphone?`${t.microphone.rms_dbfs} dBFS · ${t.microphone.clip_samples} saturadas`:"—");
 show("llm-latency",t.llm_seconds!=null?t.llm_seconds.toFixed(2)+" s":"—");
 show("tts-latency",t.tts_seconds!=null?t.tts_seconds.toFixed(2)+" s":"—");
 if(t.song){show("playing",t.song+" · "+format(t.music_seconds));const track=catalog.songs.find(s=>s.name===t.song);if($("progress"))$("progress").value=track?.seconds?Math.min(1,t.music_seconds/track.seconds):0;}
 else{show("playing","Sin reproducción");if($("progress"))$("progress").value=0;}
 show("music-queue",t.song&&t.music_queue?.length>1?"A continuación · "+t.music_queue.slice(1,5).join(" · "):"");
}
function frame(){
 if(!drawing||!latest)return;
 const t=snapshot.telemetry||{}, id=preview??t.visual, key=(preview===null?"real":"preview")+id;
 if(key!==frameKey){frameKey=key;elapsed=performance.now();}
 const data=catalog.visuals.find(v=>v.id===id);
 const ids=data?.frames||[];
 drawing.hidden=ids.length===0;
 latest.textContent=preview!==null?"Previsualización · ID "+preview:id==null?"Esperando confirmación":ids.length?"Confirmado · ID "+id:"Confirmado · ID "+id+" · Sin vista previa";
 if(ids.length){const src=studioBase+"/frames/"+String(ids[Math.floor((performance.now()-elapsed)/80)%ids.length]).padStart(3,"0")+".png";if(drawing.getAttribute("src")!==src)drawing.src=src;}
}
async function tick(){try{snapshot=await api("status");}catch{snapshot={};}repaint();if(page==="chat"){drawChatWave();if(Date.now()-chatPoll>=350){chatPoll=Date.now();pollChat();}}setTimeout(tick,page==="chat"?400:800);}
for(const [id,label,icon] of sections){const a=node("a");a.href=embedded&&id==="chat"?"/#agente":"#"+id;if(embedded&&id==="chat")a.target="_top";append(a,node("span",icon),node("span",embedded&&id==="chat"?"Agente IA":label));$("nav").append(a);}
$("collapse").onclick=()=>document.querySelector(".shell").classList.toggle("collapsed");
if(embedded){
 document.body.classList.add("embedded");
 $("theme").hidden=true;
 const system=matchMedia("(prefers-color-scheme: dark)");
 const applyTheme=()=>{
  const theme=localStorage.getItem("yakutoring-theme")||"system";
  document.body.classList.toggle("light",theme==="light"||(theme==="system"&&!system.matches));
 };
 window.addEventListener("storage",applyTheme);
 system.addEventListener("change",applyTheme);
 applyTheme();
}else{
 $("theme").onclick=()=>{const light=document.body.classList.toggle("light");localStorage.setItem("studio-theme",light?"light":"dark");};
 document.body.classList.toggle("light",(localStorage.getItem("studio-theme")||localStorage.getItem("yaku-theme"))==="light");
}
window.addEventListener("hashchange",render);
Promise.all([api("config"),api("catalog"),api("models"),api("outputs")]).then(([c,m,llm,windows])=>{
 config=c;catalog=m;models=llm;outputs=windows.outputs;render();tick();setInterval(frame,80);
}).catch(e=>notify(e.message));

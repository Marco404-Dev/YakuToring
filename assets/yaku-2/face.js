"use strict";
const $ = id => document.getElementById(id);
const ctx = $("face").getContext("2d");
const geometry = {centerX:240, centerY:123, separation:109, width:64, height:68,
                  corner:16, glow:10, gazeX:34, gazeY:18};
const poses = {
  Neutral:{}, Atenta:{open:1.15}, Feliz:{open:.76,tilt:7,mouth:"smile"},
  "Muy feliz":{open:.48,tilt:10,mouth:"smile",blush:.55},
  Curiosa:{left:1.12,right:.78,tilt:-6,x:10,y:-5},
  Pensativa:{open:.79,x:14,y:-11}, Concentrada:{open:.69,tilt:9},
  Sorprendida:{open:1.22,width:.82,mouth:"dot"}, Confundida:{left:.51,right:1.08,tilt:-10},
  Aburrida:{open:.45,x:-10}, Cansada:{open:.29,y:8}, Dormida:{open:.06,y:12},
  Sonrojada:{open:.70,blush:.9,mouth:"smile"}, Agradecida:{open:.55,blush:.65,mouth:"smile",symbol:"heart"},
  Entusiasmada:{open:1.08,tilt:8,mouth:"smile",symbol:"star"},
  Triste:{open:.68,tilt:-12,y:13,mouth:"sad"}, Preocupada:{open:.82,tilt:-9,y:7},
  "Molesta adorable":{open:.51,tilt:14,blush:.36}, Traviesa:{left:.54,right:.82,tilt:10,x:9,mouth:"smile"},
  Riendo:{open:.22,tilt:10,blush:.6,mouth:"smile"}, "Guiño":{left:.07,right:.9,mouth:"smile"},
  Encantada:{eye:"heart",blush:.7}, Mareada:{eye:"spiral",open:.9}
};
const motions = {
  "Sin animación":"still", "Parpadeo rápido":"blink", "Parpadeo lento":"slow", "Doble parpadeo":"double",
  "Arriba":"up", "Abajo":"down", "Izquierda":"left", "Derecha":"right",
  "Ojos independientes":"independent", "Cerrar párpados":"close", "Despertar":"wake",
  "Pelota":"ball", "Burbujas":"bubble", "Planta":"plant", "Sueño":"dream",
  "Mariposa":"butterfly", "Pez":"fish", "Estrellas":"stars", "Gotas de agua":"drops",
  "Leer":"book", "Boya":"buoy", "Lupa":"lens", "Dibujar":"draw", "Baile":"dance",
  "Nieve":"snow", "Confeti":"confetti", "Corazones":"hearts", "Bostezo":"yawn"
};
const themes = {
  "Azul clásico":"#72d7ff", "Azul oceánico":"#4cb9ee", "Verde ambiental":"#6be6bf",
  Violeta:"#b1a7ff", "Rosa pastel":"#ffacce", Navidad:"#8fe7d6", "Gota original":"#72d7ff"
};
function options(id, values) {
  for (const [label, value] of Object.entries(values)) {
    $(id).add(new Option(label, typeof value === "string" && id === "animation" ? value : label));
  }
}
options("expression", poses); options("animation", motions); options("theme", themes);
const dialogue = Object.fromEntries(Object.entries(window.yakuDialogue||{}).map(
  ([key,scene])=>[key,{...scene,key}]));
for(const scene of Object.values(dialogue)) $("scene").add(new Option(scene.title,scene.key));
const voice = $("voice"), song = $("song");
let previousMouth=false, mouthPose=speechShapes.closed.slice();
let epoch = performance.now(), last = -100, frames = 0, rateStart = epoch;
let current = {}, hit = [], effect = null, taps = [], hiddenObject = null, listening = false;
let level = 0, nextBlink = epoch + 3500, blinkAt = -1000;
let speakingSince = null;
const clamp = (n, a=0, b=1) => Math.min(b, Math.max(a, n));
const ease = n => { n=clamp(n); return n*n*(3-2*n); };
const mod = (n, d) => ((n%d)+d)%d;
const wave = (t, period) => Math.sin(t * 2 * Math.PI / period);
function path(draw, color, width=2) {
  ctx.beginPath(); draw(); ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineCap="round";ctx.lineJoin="round";ctx.stroke();
}
function disc(x,y,r,color) {
  ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fillStyle=color;ctx.fill();
}
function rounded(x,y,w,h,r,color) {
  ctx.beginPath();ctx.roundRect(x,y,w,h,Math.min(r,h/2,w/2));ctx.fillStyle=color;ctx.fill();
}
function heart(x,y,s,color) {
  ctx.save();ctx.translate(x,y);ctx.scale(s,s);
  ctx.beginPath();ctx.moveTo(0,9);ctx.bezierCurveTo(-22,-3,-11,-18,0,-8);
  ctx.bezierCurveTo(11,-18,22,-3,0,9);ctx.fillStyle=color;ctx.fill();ctx.restore();
}
function star(x,y,r,color) {
  path(()=>{ctx.moveTo(x-r,y);ctx.lineTo(x+r,y);ctx.moveTo(x,y-r);ctx.lineTo(x,y+r);},color,1.5);
}
function droplet(x,y,s,color) {
  ctx.save();ctx.translate(x,y);ctx.scale(s,s);
  path(()=>{ctx.moveTo(0,-9);ctx.bezierCurveTo(-19,10,19,10,0,-9);},color,2);
  ctx.restore();
}
function props(kind,t,color) {
  const x=360+34*wave(t,2.7), y=139+26*wave(t+.3,2.3);
  const pale="#a8d8e4";
  let shapes=[];
  if(kind==="ball") {
    const d={x,y:173-63*Math.abs(wave(t,2.2)),r:17,type:"ball"};
    if(hiddenObject?.type==="ball") d.x=480-d.x;
    disc(d.x,d.y,d.r,color);
    path(()=>ctx.arc(d.x,d.y,11,3.5,5.4),"#0b3751"); shapes.push(d);
  }
  if(kind==="bubble"||kind==="dream") {
    for(let i=0;i<3;i++){
      const d={x:345+i*36+9*wave(t+i,3),y:216-135*mod(t*.43+i*.28,1),r:8+i*3,type:"bubble",i};
      if(hiddenObject?.type==="bubble"&&hiddenObject.i===i) continue;
      path(()=>ctx.arc(d.x,d.y,d.r,0,7),pale,1.4);
      disc(d.x-3,d.y-4,2,color);shapes.push(d);
    }
    if(kind==="dream"){ctx.fillStyle=pale;ctx.font="16px monospace";ctx.fillText("Z z",338,64+5*wave(t,2));}
  }
  if(kind==="plant") {
    rounded(365,182,35,22,5,"#587884");
    const bend=8*wave(t,2);
    path(()=>{ctx.moveTo(382,182);ctx.quadraticCurveTo(386+bend,153,382+bend,143);},"#69d5ab",3);
    disc(374+bend,153,7,"#69d5ab");disc(391+bend,144,7,"#8bdfbf");
    droplet(405,114+47*mod(t,.85)/.85,.60,color);
    shapes.push({x:385,y:169,r:30,type:"plant"});
  }
  if(kind==="butterfly") {
    for(const dx of [-1,1]){ctx.save();ctx.translate(x,y);ctx.scale(dx,1);ctx.beginPath();
      ctx.ellipse(9,0,Math.max(3,10*Math.abs(wave(t,.3))),13,.5,0,7);ctx.fillStyle="#b3a7ff";ctx.fill();ctx.restore();}
    disc(x,y,3,pale); shapes.push({x,y,r:20,type:"prop"});
  }
  if(kind==="fish") {
    ctx.save();ctx.translate(x,y);
    rounded(-21,-9,36,18,9,"#68cbda");path(()=>{ctx.moveTo(-19,0);ctx.lineTo(-32,-9);ctx.lineTo(-32,9);ctx.closePath();},pale);
    disc(6,-2,2,"#071829");ctx.restore();shapes.push({x,y,r:19,type:"prop"});
  }
  if(["stars","snow","confetti","hearts","drops"].includes(kind)) {
    for(let i=0;i<12;i++){
      const px=20+(i*83)%440, py=38+mod(i*59+t*(kind==="stars"?3:47),180);
      if(px>130&&px<333&&py>77&&py<180)continue;
      if(kind==="hearts")heart(px,py,.45,"#ffa6be");
      else if(kind==="drops")droplet(px,py,.53,color);
      else if(kind==="confetti")rounded(px,py,5,9,1,[color,"#ffaebb","#ffe5a4"][i%3]);
      else star(px,py,3+i%5,pale);
    }
  }
  if(["book","buoy","lens","draw"].includes(kind)) {
    ctx.save();ctx.translate(367,191);
    if(kind==="book"){
      rounded(-28,-14,26,29,4,"#d5e4eb");rounded(0,-14,26,29,4,"#9fbfda");
      rounded(-15*wave(t,2),-13,5,27,1,"#f2f7ff");
    } else if(kind==="buoy"){
      rounded(-15,-9,30,21,10,"#f1b589");path(()=>{ctx.moveTo(0,-9);ctx.lineTo(0,-22);},pale);
      disc(0,-22,4,color);
    } else if(kind==="lens"){
      path(()=>ctx.arc(-4,-5,15,0,7),color,3);path(()=>{ctx.moveTo(7,6);ctx.lineTo(21,20);},pale,4);
    } else {
      rounded(-25,-13,50,26,4,"#18364b");
      path(()=>{for(let j=0;j<14;j++){const px=-20+j*3,py=6*wave(j+t,6);if(j)ctx.lineTo(px,py);else ctx.moveTo(px,py);}},color);
      disc(4+18*wave(t,2),-7,3,"#f3cf9a");
    }
    ctx.restore();shapes.push({x:367,y:191,r:31,type:"prop"});
  }
  return shapes;
}
function eye(x,y,width,height,theta,color,kind) {
  ctx.save();ctx.translate(x,y);ctx.rotate(theta*Math.PI/180);
  ctx.shadowColor=color;ctx.shadowBlur=height>7?geometry.glow:4;
  if(kind==="heart")heart(0,0,2.7,color);
  else if(kind==="spiral") {
    path(()=>{for(let i=0;i<100;i++){const a=i*.116, r=i*.26; const xx=r*Math.cos(a),yy=r*Math.sin(a);if(i)ctx.lineTo(xx,yy);else ctx.moveTo(xx,yy);}},color,5);
  } else {
    rounded(-width/2,-height/2,width,height,geometry.corner,color);
    if(height>12){ctx.shadowBlur=0;rounded(-width*.4,-height*.36,width*.8,Math.min(height*.12,8),4,"#ffffff2b");}
  }
  ctx.restore();
}
function audioValue(kind, audio, envelope) {
  const data=envelope||window.yakuEnvelopes?.[kind]; if(!data?.length)return 0;
  const i=(audio.currentTime||0)*50,k=Math.floor(i);
  return (data[k]||0)*(1-i+k)+(data[k+1]||0)*(i-k);
}
function hat(color) {
  ctx.beginPath();ctx.moveTo(178,69);ctx.quadraticCurveTo(192,13,249,28);
  ctx.quadraticCurveTo(272,40,268,54);ctx.lineTo(236,48);ctx.lineTo(258,69);ctx.closePath();
  ctx.fillStyle="#a44762";ctx.fill();rounded(174,63,88,12,6,"#def1ef");disc(268,54,8,color);
}

function talkingEyes(seconds, sceneKey, blinkAge) {
  if(seconds<=.22)return {x:0,y:0,height:geometry.height,tilt:0};
  const easeIn = ease((seconds-.22)/.45);
  const blink = seconds > .65 && blinkAge >= 0 && blinkAge < .20
    ? 1-.94*wave(blinkAge,.4)**2 : 1;
  let aperture = 1+.028*easeIn*wave(seconds,2.6);
  if(sceneKey==="sorpresa")aperture+=.055*easeIn;
  if(sceneKey==="preocupacion")aperture-=.045*easeIn;
  return {x:3.5*easeIn*wave(seconds,3.4), y:1.6*easeIn*wave(seconds,2.5),
          height:geometry.height*aperture*blink,
          tilt:sceneKey==="preocupacion"?-3*easeIn:0};
}

function render(now) {
  requestAnimationFrame(render);
  const fps=Number($("fps").value), interval=1000/fps;
  if(now-last<interval-.5)return;
  last=now-mod(now-last,interval);
  if(now-rateStart>=1100){$("actual").textContent=Math.round(1000*frames/(now-rateStart))+" FPS";frames=0;rateStart=now;}
  frames++;
  const t=(now-epoch)/1000;
  let kind=$("animation").value, theme=$("theme").value;
  const singing=!voice.paused&&!voice.ended, playing=!song.paused&&!song.ended;
  if(singing&&speakingSince===null)speakingSince=now;
  if(!singing)speakingSince=null;
  const scene=dialogue[$("scene").value];
  const pose=poses[singing&&scene?scene.pose:$("expression").value];
  const intensity=facialIntensity[$("intensity").value]??1;
  const target=audioValue(singing?"camila":"music",singing?voice:song,singing?scene?.levels:null);
  level+=((singing||playing?target:0)-level)*(target>level?.50:.34);
  const festive=theme==="Navidad"||playing;
  const eyes=$("eyeColor").value;
  const style=$("speechStyle").value;
  if(playing)kind="dance";
  ctx.fillStyle="#030a14";ctx.fillRect(0,0,480,272);
  const bg=ctx.createRadialGradient(240,135,26,240,135,240);
  bg.addColorStop(0,"#0c1c2d");bg.addColorStop(1,"#030811");
  ctx.fillStyle=bg;ctx.fillRect(0,0,480,272);
  droplet(24,25,.88,"#6fbbd7");
  if(festive){props("snow",t,eyes);hat("#dff4ef");}
  if(effect&&now>effect.until)effect=null;
  if(hiddenObject&&now>hiddenObject.until)hiddenObject=null;
  const objects=props(kind,t,eyes);
  if(playing){
    for(let i=0;i<3;i++){const x=110+i*133,y=205+10*wave(t+i,1.6);
      disc(x,y,3,eyes);path(()=>{ctx.moveTo(x+2,y);ctx.lineTo(x+2,y-12);ctx.lineTo(x+8,y-9);},eyes);}
  }
  if(pose.symbol==="heart")heart(338,70,.55,"#ffa9ca");
  if(pose.symbol==="star")star(335,65,8,"#ffeabf");
  let x=pose.x||0,y=pose.y||0,open=pose.open??1,left=pose.left??1,right=pose.right??1;
  let tilt=pose.tilt||0;
  if(objects.length && kind!=="dream"){
    x+=clamp((objects[0].x-geometry.centerX)*.17,-geometry.gazeX,geometry.gazeX);
    y+=clamp((objects[0].y-geometry.centerY)*.18,-geometry.gazeY,geometry.gazeY);
  }
  if(kind==="up")y-=25*wave(t,3)**2;
  if(kind==="down")y+=25*wave(t,3)**2;
  if(kind==="left")x-=36*wave(t,3)**2;
  if(kind==="right")x+=36*wave(t,3)**2;
  if(kind==="dream"){open=.06;y+=12;}
  if(kind==="dance"){x+=13*wave(t,.94);y+=7*wave(t,.47);tilt+=4*wave(t,.94);open*=.8+.22*level;}
  if(kind==="yawn"){open*=.30+.70*Math.abs(wave(t,3.6));}
  if(kind==="close")open*=1-.94*ease(mod(t,2.6)/1.25);
  if(kind==="wake")open*=.06+.94*ease(mod(t,2.6)/1.45);
  if(kind==="independent"){left*=.82+.17*wave(t,2.4);right*=.82+.17*wave(t+.55,2.4);}
  if(now>=nextBlink){blinkAt=now;nextBlink=now+3200+Math.random()*2400;}
  const blink=(at,length)=>{const a=mod(at,3.1);return a<length?1-.94*wave(a,length*2)**2:1;};
  if(kind==="blink")open*=blink(t,.18);
  else if(kind==="slow")open*=blink(t,.62);
  else if(kind==="double")open*=blink(t,.15)*blink(t-.32,.15);
  else if(now-blinkAt<200)open*=1-.92*wave((now-blinkAt)/1000,.4)**2;
  if(singing){
    const speechTime=voice.currentTime;
    const pitch=scene?.pitch ? audioValue("camila",voice,scene.pitch) : 0;
    x+=2.5*intensity*wave(speechTime,2.7);
    y+=(1.9*wave(speechTime,1.4)-2.2*pitch)*intensity;
    open*=(.97+(.10*level+.028*pitch)*intensity);
    if(scene?.key==="sorpresa")open+=.10*level*intensity;
  }
  if(listening){open*=1.10;y-=4;}
  if(effect?.kind==="left")left*=.06;
  if(effect?.kind==="right")right*=.06;
  if(effect?.kind==="forehead"){open*=.15;tilt+=7;}
  if(effect?.kind==="tickle"){x+=6*wave(t,.17);open*=.43;}
  if(effect?.kind==="plant")open*=.59;
  if(effect?.kind==="bubble")star(effect.x,effect.y,11,eyes);
  const targetPose={x,y,left:geometry.height*open*left,right:geometry.height*open*right,tilt};
  for(const [key,value] of Object.entries(targetPose))current[key]=(current[key]??value)+.46*(value-(current[key]??value));
  const speakingEyes=singing?talkingEyes((now-speakingSince)/1000,scene?.key,(now-blinkAt)/1000):null;
  const w=geometry.width*(speakingEyes?1:pose.width||1), h=4, sep=geometry.separation;
  hit=[...objects];
  for(const [side,dir] of [["left",-1],["right",1]]){
    const independent=!speakingEyes&&kind==="independent";
    const xx=geometry.centerX+(speakingEyes?.x??current.x)+dir*sep/2+(independent?7*wave(t+dir,2.9):0);
    const yy=geometry.centerY+(speakingEyes?.y??current.y)+(independent?7*wave(t+dir,3.1):0);
    const wink=speakingEyes&&now-speakingSince>220&&effect?.kind===side;
    eye(xx,yy,w,wink?h:Math.max(h,speakingEyes?.height??current[side]),
        dir*(speakingEyes?.tilt??current.tilt),eyes,speakingEyes?null:pose.eye);
    hit.push({x:xx,y:yy,r:43,type:side});
  }
  if(pose.blush||effect?.kind==="plant"){
    const amount=pose.blush||.65;ctx.globalAlpha=clamp(amount*(singing?intensity:1));
    rounded(132+current.x,168+current.y,23,6,3,"#f7a0bc");
    rounded(325+current.x,168+current.y,23,6,3,"#f7a0bc");ctx.globalAlpha=1;
  }
  const mx=240+current.x*.35,my=185+current.y*.35;
  if(singing&&style==="mouth") {
    if(previousMouth || !scene){
      const mouth=Math.max(3,3+13*level);
      rounded(mx-13,my-mouth/2,26,mouth,6,eyes);
    } else {
      const goal=articulation(scene,voice.currentTime,level,intensity);
      mouthPose=mix(mouthPose,goal,1-Math.exp(-interval/62));
      drawSpeechMouth(ctx,mx,my,mouthPose,eyes);
    }
  } else if(singing&&style==="wave") {
    for(let i=-3;i<=3;i++) {
      const b=2+level*(13+7*wave(t+i,.38))*(1-Math.abs(i)/5);
      rounded(mx+i*7-1.5,my-b/2,3,b,1,eyes);
    }
  } else if(!singing&&(pose.mouth||playing||effect?.kind==="forehead"||effect?.kind==="tickle")) {
    if(pose.mouth==="dot"&&!playing)disc(mx,my,3,eyes);
    else path(()=>{ctx.moveTo(mx-9,my);ctx.quadraticCurveTo(mx,my+(pose.mouth==="sad"?-9:9),mx+9,my);},eyes,2.5);
  }
}
function refresh() {
  epoch=performance.now(); hiddenObject=null;
  const original=$("theme").value==="Gota original";
  $("original").hidden=!original;
  const refs={ball:"pelota",bubble:"burbujas",plant:"planta",dream:"sueno"};
  $("original").src="../animations/autonomia/"+(!voice.paused?"speaking":refs[$("animation").value]||"idle")+".gif";
  $("compare").setAttribute("aria-pressed",String(original));
  $("status").value=listening?"Escuchando":!song.paused?"Música":!voice.paused?"Camila":$("expression").value;
  $("mic").setAttribute("aria-pressed",String(listening));
}
function stop() { voice.pause();song.pause();voice.currentTime=0;song.currentTime=0;refresh(); }
async function start(audio) {
  stop(); listening=false;
  mouthPose=speechShapes.closed.slice();
  try{await audio.play();refresh();}catch{$("status").value="Audio no disponible";}
}
function selectScene(){
  const scene=dialogue[$("scene").value];
  if(scene&&voice.getAttribute("src")!==scene.file) voice.src=scene.file;
}
for(const id of ["expression","animation","speechStyle","intensity","fps"]) $(id).addEventListener("change",()=>{listening=false;refresh();});
$("scene").addEventListener("change",()=>{stop();selectScene();});
$("compareSpeech").onclick=()=>{
  previousMouth=!previousMouth;
  $("speechStyle").value="mouth";
  $("compareSpeech").setAttribute("aria-pressed",String(previousMouth));
  $("compareSpeech").textContent=previousMouth?"Volver a la boca expresiva":"Comparar con la boca anterior";
};
$("theme").addEventListener("change",()=>{$("eyeColor").value=themes[$("theme").value];refresh();});
$("compare").addEventListener("click",()=>{
  $("theme").value=$("theme").value==="Gota original"?"Azul clásico":"Gota original";
  $("theme").dispatchEvent(new Event("change"));
});
$("speech").onclick=()=>start(voice);$("music").onclick=()=>start(song);$("stop").onclick=stop;
$("mic").onclick=()=>{stop();listening=true;refresh();};
voice.addEventListener("ended",refresh);song.addEventListener("ended",refresh);
$("face").addEventListener("pointerdown",event=>{
  const rect=$("face").getBoundingClientRect(),x=(event.clientX-rect.left)*480/rect.width,
        y=(event.clientY-rect.top)*272/rect.height,now=performance.now();
  if($("expression").value==="Dormida"||$("animation").value==="dream") {
    $("expression").value="Atenta";$("animation").value="wake";listening=true;refresh();return;
  }
  const object=hit.find(o=>Math.hypot(x-o.x,y-o.y)<=o.r);
  taps=taps.filter(at=>now-at<850);taps.push(now);
  let kind=object?.type;
  if(taps.length>=3){kind="tickle";taps=[];}
  else if(!kind&&x>135&&x<345&&y>47&&y<104)kind="forehead";
  if(kind==="bubble"||kind==="ball")hiddenObject={...object,until:now+800};
  if(kind)effect={kind,x,y,until:now+650};
  if(kind==="ball"){effect.kind="forehead";effect.until=now+290;}
});
selectScene();refresh();requestAnimationFrame(render);

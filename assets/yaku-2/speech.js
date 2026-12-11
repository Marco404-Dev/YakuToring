"use strict";

const speechShapes = {
  closed:[12,2,0,0], soft:[17,2,4,0], wide:[25,4,7,0],
  ajar:[12,5,1,0], oval:[15,12,1,0], round:[9,11,0,0],
  flat:[18,3,0,0], narrow:[8,3,0,0], asymmetric:[17,3,4,3],
  sad:[14,2,-4,0], surprise:[10,9,0,0], laugh:[22,8,6,0],
  thoughtful:[9,2,-1,2]
};
const speechMood = {
  saludo:"soft", ciencia:"thoughtful", chiste:"asymmetric", gracias:"soft",
  sorpresa:"surprise", preocupacion:"sad", despedida:"soft", cotidiana:"closed"
};
const facialIntensity = {low:.67, medium:1, high:1.24};
const mix = (a,b,f) => a.map((value,index) => value + (b[index]-value)*f);
const articulations = new Map();

function wordShapes(word) {
  if (!articulations.has(word)) {
    const letters = word.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"")
      .replace(/qu([ei])/g,"k$1").replace(/gu([ei])/g,"g$1").replace(/[^a-zñ]/g,"");
    const units = letters.match(/[aeiou]|[mpb]|[^aeioumpb]+/g) || [];
    const shapes = {a:"oval",e:"flat",i:"narrow",o:"round",u:"round",m:"closed",p:"closed",b:"closed"};
    const cues = units.map(unit=>[shapes[unit]||"ajar", /^[aeiou]$/.test(unit)?2.4:1]);
    articulations.set(word,cues);
  }
  return articulations.get(word);
}

function articulation(scene, seconds, energy, intensity) {
  const base = speechShapes[speechMood[scene.key]||"closed"];
  const word = scene.words.find(([start,duration])=>seconds>=start-.025&&seconds<start+duration+.018);
  if (!word || energy < .055) {
    const afterPhrase = seconds > scene.words.at(-1)[0] + scene.words.at(-1)[1];
    const rest = afterPhrase && scene.key === "chiste" ? speechShapes.laugh
      : afterPhrase && scene.key === "saludo" ? speechShapes.wide : base;
    return mix(speechShapes.closed,rest,.78);
  }
  const [start,duration,spelling] = word;
  const progress = Math.min(.999,Math.max(0,(seconds-start)/Math.max(.07,duration)));
  const cues = wordShapes(spelling);
  let position = progress * cues.reduce((sum,cue)=>sum+cue[1],0);
  const selected = cues.findIndex(cue=>{if(position<cue[1])return true;position-=cue[1];return false;});
  if(selected<0)return base;
  const cue=cues[selected], next=cues[selected+1]||cue;
  const blend = Math.max(0,(position/cue[1]-.67)/.33) * .58;
  const phonetic = mix(speechShapes[cue[0]],speechShapes[next[0]],blend);
  const stress = /[¡!¿?]/.test(scene.text) ? .10 : 0;
  const openness = Math.min(.96,(.24 + Math.sqrt(energy)*.62 + stress)*intensity);
  return mix(base,phonetic,openness);
}

function drawSpeechMouth(ctx,x,y,shape,color) {
  const [width,height,curve,asym]=shape;
  const left=x-width/2, right=x+width/2;
  ctx.beginPath();
  ctx.moveTo(left,y-asym/2);
  ctx.quadraticCurveTo(x,y+curve-height/2,right,y+asym/2);
  ctx.quadraticCurveTo(x,y+curve+height,left,y-asym/2);
  ctx.closePath();
  ctx.fillStyle=color;
  if(height>3.8)ctx.fill();
  else {
    ctx.beginPath();ctx.moveTo(left,y-asym/2);
    ctx.quadraticCurveTo(x,y+curve,right,y+asym/2);
    ctx.strokeStyle=color;ctx.lineWidth=Math.min(2.8,height);ctx.lineCap="round";ctx.stroke();
  }
}

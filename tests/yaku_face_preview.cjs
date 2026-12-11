const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const path = require("node:path");
const noop = () => {};
const canvas = new Proxy({ createRadialGradient: () => ({ addColorStop: noop }) },
                         { get: (target, key) => target[key] ?? noop });
const elements = {};

function element(id) {
  return elements[id] ??= {
    value: { eyeColor: "#72d7ff", speechStyle: "eyes", fps: "20" }[id] ?? "",
    paused: true, ended: false, currentTime: 0, listeners: {},
    add(option) { this.value ||= option.value; },
    getAttribute(name) { return this[name]; },
    setAttribute: noop,
    getContext: () => canvas,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 480, height: 272 }),
    addEventListener(name, callback) { this.listeners[name] = callback; },
    dispatchEvent(event) { this.listeners[event.type](); },
    pause() { this.paused = true; }
  };
}

const sandbox = { document: { getElementById: element }, performance: { now: () => 0 },
  requestAnimationFrame: noop, Option: function(_, value) { this.value = value; },
  Event: function(type) { this.type = type; }, window: {}, assert };
const folder = path.join(__dirname, "../assets/yaku-2");
vm.createContext(sandbox);
for (const name of ["envelopes.js", "dialogue.js", "speech.js", "face.js"]) {
  vm.runInContext(fs.readFileSync(path.join(folder, name), "utf8"), sandbox);
}
vm.runInContext(`
  assert.equal(Object.keys(poses).length, 23);
  assert.equal(Object.keys(motions).length - 1, 27);
  assert.equal(Object.keys(themes).length, 7);
  assert.equal(Object.keys(dialogue).length, 8);
  assert.equal(Object.keys(speechShapes).length, 13);
  for (const scene of Object.values(dialogue)) {
    const onset = talkingEyes(0, scene.key, .1);
    assert.equal(onset.height, geometry.height);
    assert.equal(onset.tilt, 0);
    assert.equal(onset.x, 0);
    for (let t=.25; t<9; t+=.1) {
      const eye = talkingEyes(t, scene.key, 1);
      assert.ok(eye.height >= .92*geometry.height && eye.height <= 1.09*geometry.height);
      if (scene.key !== "preocupacion") assert.equal(eye.tilt, 0);
    }
  }
  assert.ok(talkingEyes(2,"cotidiana",.1).height < .2*geometry.height);
  for (const scene of Object.values(dialogue)) {
    assert.ok(scene.words.length > 4);
    const unique = new Set();
    for (let i=0; i<scene.levels.length; i++) {
      const shape=articulation(scene,i/50,scene.levels[i],1);
      assert.ok(shape.every(Number.isFinite));
      unique.add(shape.map(Math.round).join());
    }
    assert.ok(unique.size > 4);
  }
  for (const pose of Object.keys(poses)) {
    for (const animation of Object.values(motions)) {
      $("expression").value = pose;
      $("animation").value = animation;
      render(last + 101);
    }
  }
  $("expression").value = "Neutral";
  $("animation").value = "still";
  current = {};
  render(last + 101);
  $("face").listeners.pointerdown({ clientX:185, clientY:123 });
  assert.equal(effect.kind, "left");
  voice.paused = false;
  voice.currentTime = window.yakuEnvelopes.camila.findIndex(value => value > .4) / 50;
  for (const style of ["eyes", "mouth", "wave"]) {
    $("speechStyle").value = style;
    render(last + 101);
  }
  assert.ok(audioValue("camila", voice) > .39);
  $("compareSpeech").onclick();
  assert.equal(previousMouth, true);
  render(last + 101);
  voice.paused = true;
  song.paused = false;
  song.currentTime = window.yakuEnvelopes.music.findIndex(value => value > .4) / 50;
  render(last + 101);
  assert.ok(audioValue("music", song) > .39);
  $("compare").listeners.click();
  assert.equal($("original").hidden, false);
  $("mic").onclick();
  assert.equal($("status").value, "Escuchando");
`, sandbox);
console.log("644 combinaciones y controles principales verificados.");

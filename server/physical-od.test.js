import test from "node:test";
import assert from "node:assert/strict";
import { equilibrium, salinityProxy, compareEquilibrium } from "../src/physicalOD.js";
test("Benson-Krause: escenario explícito 25 a 30 °C",()=>{
 const a=equilibrium(25,35,1013.25), b=equilibrium(30,35,1013.25);
 assert.ok(Math.abs(a-6.772116)<1e-5);
 assert.ok(Math.abs(b-6.236598)<1e-5);
 assert.ok(Math.abs(compareEquilibrium(b,a).relative+7.907687)<1e-5);
});
test("No sustituye datos ausentes ni acepta extrapolaciones",()=>{
 for(const [t,s,p] of [[null,35,1013.25],[41,35,1013.25],[25,41,1013.25],[25,35,400],[25,NaN,1013.25]]) assert.equal(equilibrium(t,s,p),null);
 assert.equal(salinityProxy(null),null);
 assert.equal(salinityProxy(60),null);
 assert.equal(compareEquilibrium(1,0),null);
});
test("La salinidad reduce el equilibrio a igual temperatura y presión",()=>{
 assert.ok(equilibrium(25,35,1013.25)<equilibrium(25,0,1013.25));
 assert.equal(salinityProxy(0),0);
});

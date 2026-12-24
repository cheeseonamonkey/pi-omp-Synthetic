import test from 'node:test';
import assert from 'node:assert/strict';
import {A,B,row,roster,price,metadata,model,build,target} from './support.mjs';
const hosts=[['pi','SYNTHETIC_PI','src/adapters/pi.ts'],['omp','SYNTHETIC_OMP','src/adapters/omp.ts']];
for(const [host,env,path] of hosts){
 const adapter=()=>target(env,path);
 test(`${host}: projection preserves wire id, provider, limits and actual pricing`,async()=>{const {projectModel}=await adapter();const p=projectModel(model(await build()));assert.equal(p.id,A);assert.equal(p.provider,'synthetic');assert.equal(p.contextWindow,32768);assert.equal(p.maxTokens,4096);assert.equal(p.cost.input,1.4);assert.equal(p.cost.output,4.4);});
 test(`${host}: missing pricing does not project`,async()=>{
  const {projectModel}=await adapter();const m=model(await build({pricing:[]}));assert.equal(projectModel(m),null);
 });
 test(`${host}: missing verified limits do not project`,async()=>{
  const {projectModel}=await adapter();const m=model(await build({syntheticMetadata:[]}));assert.equal(projectModel(m),null);
 });
 test(`${host}: verified roster model projects as selectable chat`,async()=>{
  const {projectModel}=await adapter();const m=model(await build({roster:roster(row(A))}));const p=projectModel(m);assert.ok(p);assert.equal(p.api,'openai-completions');
 });
 test(`${host}: explicit modality and reasoning metadata projected faithfully`,async()=>{const {projectModel}=await adapter();const p=projectModel(model(await build({syntheticMetadata:[metadata(A,{vision:true,reasoning:true})]})));assert.ok(p.input.includes('image'));assert.equal(p.reasoning,true);});
 test(`${host}: registration exposes native discovery callback exactly once`,async()=>{const {registerSynthetic}=await adapter();let published;const registrations=[];const hostPort={registerProvider:(id,config)=>{registrations.push(id);published=config;},unregisterProvider:()=>{},on:()=>{},registerCommand:()=>{}};const catalog=await build();const controller=await registerSynthetic(hostPort,{refresh:async()=>catalog,snapshot:()=>catalog,close:async()=>{}});assert.deepEqual(registrations,['synthetic']);const refresh=host==='pi'?published.refreshModels:published.fetchDynamicModels;assert.equal(typeof refresh,'function');await controller.close();});
}
for(const [host,env,path] of hosts){
 test(`${host}: projected model is detached from canonical pricing and capabilities`,async()=>{const {projectModel}=await target(env,path);const m=model(await build());const p=projectModel(m);p.cost.input=999;p.input.push('image');assert.equal(m.pricing.input,1.4);assert.equal(m.vision,false);});
 test(`${host}: free and paid siblings retain exact IDs`,async()=>{const {projectModel}=await target(env,path);const ids=[A,`${A}:free`];const c=await build({roster:roster(...ids.map(id=>row(id))),pricing:ids.map((id,i)=>price(id,{input:i,output:i})),syntheticMetadata:ids.map(id=>metadata(id))});assert.deepEqual(c.models.map(m=>projectModel(m).id).sort(),ids.sort());});
 test(`${host}: unregister own provider on close, idempotently`,async()=>{const {registerSynthetic}=await target(env,path);const removed=[];const hostPort={registerProvider:()=>{},unregisterProvider:id=>removed.push(id),on:()=>{},registerCommand:()=>{}};const c=await build();const controller=await registerSynthetic(hostPort,{refresh:async()=>c,snapshot:()=>c,close:async()=>{}});await controller.close();await controller.close();assert.deepEqual(removed,['synthetic']);});
}

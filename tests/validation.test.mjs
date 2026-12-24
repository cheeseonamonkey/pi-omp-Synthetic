import test from 'node:test';
import assert from 'node:assert/strict';
import {A,B,FREE,row,roster,price,metadata,model,selected,build,core,input} from './support.mjs';

// Unit-level edge cases. Fixtures deliberately do not assert unverified
// Synthetic billing schemas. Selection requires verified pricing AND limits.
for (const id of ['', ' ', 'vendor/model\n', 'vendor/\u0000model', 'vendor/\u001b[31m']) {
  test(`invalid wire identity ${JSON.stringify(id)} rejects roster`, async()=>{
    const {buildCatalog}=await core(); await assert.rejects(async()=>buildCatalog(input({roster:roster(row(id))})));
  });
}
for (const value of [0,-1,1.5,Infinity,NaN,'32768',Number.MAX_SAFE_INTEGER+1]) {
  test(`invalid context ${String(value)} is not a host limit and blocks selection`,async()=>{
    const c=await build({syntheticMetadata:[metadata(A,{contextWindow:value})]});
    assert.equal(model(c).contextWindow,null); assert.deepEqual(selected(c),[]);
  });
  test(`invalid output limit ${String(value)} stays unset and blocks selection`,async()=>{
    const c=await build({syntheticMetadata:[metadata(A,{maxOutput:value})]});assert.equal(model(c).maxOutput,null);assert.deepEqual(selected(c),[]);
  });
}
for (const value of [-1,Infinity,NaN,'4',null]) {
  test(`invalid output price ${String(value)} exposes model without pricing or selection`,async()=>{
    const c=await build({pricing:[price(A,{output:value})]});assert.equal(model(c).pricing,null);assert.deepEqual(selected(c),[]);
  });
}
for (const field of ['tools','vision','reasoning']) {
  test(`${field}: invalid boolean falls through, not truthy coercion`,async()=>{
    const c=await build({syntheticMetadata:[metadata(A,{[field]:'false'})],openrouter:[metadata(A,{[field]:false})]});
    assert.equal(model(c)[field],false);assert.equal(model(c).provenance[field],'openrouter');
  });
  test(`${field}: explicit Synthetic false cannot be overridden by cached true`,async()=>{
    const c=await build({syntheticMetadata:[metadata(A,{[field]:false})],cached:[metadata(A,{[field]:true})]});assert.equal(model(c)[field],false);
  });
}
test('missing output limit stays null and blocks selection',async()=>{
 const c=await build({syntheticMetadata:[{id:A,contextWindow:32768}]});assert.equal(model(c).maxOutput,null);assert.deepEqual(selected(c),[]);
});
test('conflicting duplicate price leaves pricing unknown, not order-resolved',async()=>{
 for(const pricing of [[price(A),price(A,{input:9})],[price(A,{input:9}),price(A)]]){
  const c=await build({pricing});assert.equal(model(c).pricing,null);assert.deepEqual(selected(c),[]);
 }
});
test('invalid cache rate is unknown, never negative accounting',async()=>{
 const c=await build({pricing:[price(A,{cacheRead:-1,cacheWrite:Infinity})]});assert.equal(model(c).pricing.cacheRead,null);assert.equal(model(c).pricing.cacheWrite,null);assert.deepEqual(selected(c),[A]);
});
test('partial pricing cannot borrow other provider output rates',async()=>{
 const c=await build({pricing:[price(A,{output:null})],openrouter:[metadata(A,{pricing:price(A)})]});assert.equal(model(c).pricing,null);assert.deepEqual(selected(c),[]);
});
test('metadata for same family but different revision cannot donate benchmark',async()=>{
 const c=await build({openrouter:[metadata(B,{benchmarks:[{source:'artificial-analysis',metric:'intelligence',value:99,version:'v3',scale:'index'}]})]});assert.deepEqual(model(c).benchmarks,[]);
});
test('unverified alias cannot donate context',async()=>{
 const c=await build({syntheticMetadata:[],openrouter:[metadata(B)],aliases:[{id:A,upstreamId:B,verified:false}]});assert.equal(model(c).contextWindow,null);
});
test('cached metadata cannot override verified live limits',async()=>{
 const c=await build({cached:[metadata(A,{contextWindow:999999,maxOutput:99999})]});assert.equal(model(c).contextWindow,32768);assert.equal(model(c).maxOutput,4096);
});
test('invalid benchmark value rejected without discarding model',async()=>{
 const benchmarks=[{source:'artificial-analysis',metric:'intelligence',value:NaN,version:'v3',scale:'index'}];const c=await build({openrouter:[metadata(A,{benchmarks})]});assert.deepEqual(model(c).benchmarks,[]);assert.deepEqual(selected(c),[A]);
});
test('benchmark versions remain distinct and do not average',async()=>{
 const benchmarks=[{source:'artificial-analysis',metric:'intelligence',value:20,version:'v2',scale:'index'},{source:'artificial-analysis',metric:'intelligence',value:45,version:'v3',scale:'index'}];const c=await build({openrouter:[metadata(A,{benchmarks})]});assert.deepEqual(model(c).benchmarks,benchmarks);
});
test('one invalid metadata record cannot poison a valid peer',async()=>{
 const c=await build({roster:roster(row(A),row(B)),pricing:[price(A),price(B)],syntheticMetadata:[metadata(A,{contextWindow:-1}),metadata(B)]});
 assert.equal(model(c,A).contextWindow,null);assert.equal(model(c,B).contextWindow,32768);assert.deepEqual(selected(c),[B]);
});
test('large roster has no unexplained omissions',async()=>{
 const ids=Array.from({length:1200},(_,i)=>`vendor/model-${i}`);const priced=ids.filter((_,i)=>i%3!==0);const c=await build({roster:roster(...ids.map(id=>row(id))),pricing:priced.map(id=>price(id)),syntheticMetadata:ids.map(id=>metadata(id))});assert.equal(c.models.length,ids.length);assert.deepEqual(selected(c),[...priced].sort());
});

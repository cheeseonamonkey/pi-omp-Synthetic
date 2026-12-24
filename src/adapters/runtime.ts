import { join } from 'node:path';
import { homedir } from 'node:os';
import { createDiscovery, createCache, createHttpSources, normalizeSynthetic, reconcile } from '../core/index.ts';
import { projectModel, register, PROVIDER, type Host } from './shared.ts';
import { isRecord, type Catalog, type ModelRecord } from '../core/catalog.ts';
import type { Discovery } from '../core/discovery.ts';
import type { Source, SourceName } from '../core/http.ts';

type NativeModel = {id:string; provider:string; api:string; baseUrl:string; cost?:unknown; [key:string]:unknown};
type StreamOptions = {apiKey?:unknown; signal?:AbortSignal; [key:string]:unknown};
type Context = {modelRegistry?:{getApiKeyForProvider(id:string):Promise<string|undefined>};model?:NativeModel; sessionManager?:{getBranch():unknown[]}; hasUI?:boolean; ui?:{notify(s:string,level?:string):void; confirm(title:string,message:string):Promise<boolean>}};
type HostPort = {
  registerProvider(id:string,config:Record<string,unknown>):void;
  unregisterProvider(id:string):void;
  on(event:string,fn:(event:unknown,ctx:Context)=>unknown):unknown;
  registerCommand(name:string,config:{description:string;handler:(args:string,ctx:Context)=>unknown}):void;
};
type EventStream = AsyncIterable<unknown> & {push(event:unknown):void;end(message?:unknown):void};
type Transport = {
  createStream:()=>EventStream;
  stream:(model:NativeModel,context:unknown,options:StreamOptions)=>EventStream;
};
export type RuntimeOptions = {
  credential?:string;
  baseUrl?:string;
  sources?:Partial<Record<SourceName,Source>>;
  cacheDirectory?:string;
};

const API = 'https://api.synthetic.new/openai';
function previousModel(ctx:Context) {
  const branch=ctx.sessionManager?.getBranch() ?? [];
  for (let i=branch.length-1;i>=0;i--) {
    const e=branch[i] as {type?:string;provider?:string;modelId?:string};
    if (e.type==='model_change') return {provider:e.provider,id:e.modelId};
  }
  return undefined;
}

export function createLiveDiscovery(options:RuntimeOptions = {}, onUpdate?:(catalog:Catalog)=>void,
  credential:()=>string|undefined = ()=>options.credential ?? process.env.SYNTHETIC_API_KEY):Discovery {
  const sources=options.sources ?? (() => {
    // Roster, pricing and provider metadata all live in the one /models
    // document; optional enrichment (OpenRouter, Models.dev) can only fill
    // fields the document itself leaves unknown.
    const raw=createHttpSources({credential,urls:{
      roster:(options.baseUrl ?? API+'/v1')+'/models',
      openrouter:'https://openrouter.ai/api/v1/models',modelsDev:'https://models.dev/api.json',
    }});
    // Share the single document fetch within each refresh; the normalizer
    // derives pricing and metadata from the same bytes the roster validated.
    let pending:Promise<unknown>|undefined;
    const fetched=(signal:AbortSignal)=>{
      if(!pending){
        const work=raw.roster!(signal);
        pending=work;
        void work.then(()=>{if(pending===work)pending=undefined},()=>{if(pending===work)pending=undefined});
      }
      return pending;
    };
    return {...raw,roster:fetched,
      pricing:async s=>normalizeSynthetic(await fetched(s)).pricing,
      syntheticMetadata:async s=>normalizeSynthetic(await fetched(s)).metadata};
  })();
  return createDiscovery({sources,cacheStore:createCache({directory:options.cacheDirectory ??
    join(process.env.XDG_CACHE_HOME ?? join(homedir(),'.cache'),'synthetic')}),onUpdate});
}

export async function install(host:Host,api:HostPort,transport:Transport,options:RuntimeOptions={}) {
  const envKey=()=>options.credential ?? process.env.SYNTHETIC_API_KEY;
  const validKey=(value:unknown):string|undefined=>{
    if(typeof value!=='string') return undefined;
    const key=value.trim();
    return key && !/[\s\x00-\x1f\x7f]/u.test(key) &&
      !['SYNTHETIC_API_KEY','$SYNTHETIC_API_KEY'].includes(key) ? key : undefined;
  };
  let discoveryKey=validKey(envKey());
  let registry:Context['modelRegistry'];
  const resolveKey=async()=>validKey(await registry?.getApiKeyForProvider(PROVIDER)) ?? validKey(envKey());
  const baseUrl=options.baseUrl ?? API+'/v1';
  const nativeApi='openai-completions';
  let owner:Awaited<ReturnType<typeof register>> | undefined;
  let current:Catalog={availability:'unverified',models:[]};
  const displayed=new Map<string,ModelRecord>();
  function project(c:Catalog) {
    return c.availability==='verified'?c.models.flatMap(m=>{
      const p=projectModel(m);if(!p)return [];
      return [{...p,api:nativeApi}];
    }):[];
  }
  function publish(c:Catalog) {
    current=c;
    for(const m of c.models) if(!displayed.has(m.id))displayed.set(m.id,m);
    owner?.publish(c);
  }
  const discovery=createLiveDiscovery(options,publish,()=>discoveryKey);
  let active:Promise<Catalog>|undefined;
  function refresh(key:string|undefined):Promise<Catalog> {
    // Never let a credential rotation reuse a different account's in-flight roster.
    if(active) return key===discoveryKey ? active : active.then(()=>refresh(key),()=>refresh(key));
    discoveryKey=key;
    const work=discovery.refresh();
    active=work;
    void work.then(()=>{if(active===work)active=undefined},()=>{if(active===work)active=undefined});
    return work;
  }
  const oauth=host==='omp'?{name:'Synthetic (API key)',login:async(callbacks:{onPrompt(prompt:{message:string;secret:boolean}):Promise<string>;signal?:AbortSignal})=>{
    const key=validKey(await callbacks.onPrompt({message:'Enter your Synthetic API key',secret:true}));
    if(!key||callbacks.signal?.aborted) throw Error('Synthetic login cancelled or empty key');
    return key; // OMP persists this as an API-key credential, not an OAuth grant.
  }}:undefined;
  const notify=(ctx:Context,s:string)=>{if(ctx.hasUI)ctx.ui?.notify(s,'warning');else process.stderr.write(s+'\n');};
  function streamSimple(model:NativeModel,context:unknown,opts:StreamOptions={}) {
    const out=transport.createStream();
    void (async()=>{
      try {
        const key=validKey(opts.apiKey) ?? await resolveKey();
        if(!key) throw Error('Synthetic API key required; use /login');
        const catalog=await refresh(key);
        if(opts.signal?.aborted) throw Error('Synthetic request cancelled');
        const previous=displayed.get(model.id);
        const result=reconcile({reference:{provider:PROVIDER,id:model.id},previous,current:catalog});
        if(result.action!=='use'||!result.model) throw Error('Synthetic model '+model.id+' unavailable or price confirmation required');
        const next=projectModel(result.model)!;
        if(result.notices?.length) process.stderr.write('Synthetic '+model.id+': '+result.notices.join(', ')+'\n');
        displayed.set(model.id,result.model);
        const native=transport.stream({...model,...next,api:'openai-completions',baseUrl},context,{...opts,apiKey:key,maxRetries:0,maxHttpAttempts:1});
        for await(const event of native)out.push(event);
        out.end();
      }catch(e){
        const stopReason=opts.signal?.aborted?'aborted':'error';
        const error={role:'assistant',content:[],api:model.api,provider:PROVIDER,model:model.id,timestamp:Date.now(),stopReason,
          errorMessage:e instanceof Error && e.message.startsWith('Synthetic ') ? e.message : 'Synthetic request failed',
          usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
        out.push({type:'error',reason:stopReason,error});out.end(error);
      }
    })();
    return out;
  }
  owner=await register(host,api,discovery,{baseUrl,apiKey:options.credential || (host==='pi'?'$SYNTHETIC_API_KEY':envKey()?'SYNTHETIC_API_KEY':undefined),
    oauth,nativeApi,staticCatalog:true,project,streamSimple,refresh:()=>refresh(discoveryKey)});
  // Startup refresh runs in the background: registration above used the
  // snapshot, and discovery publishes the verified catalog when it lands.
  // There is no refresh command; inference refreshes again before use.
  void refresh(discoveryKey).catch(()=>{});
  let blockedRestore:string|undefined;
  const session=async(_event:unknown,ctx:Context)=>{
    registry=ctx.modelRegistry;
    const key=await resolveKey();
    if(key!==discoveryKey) void refresh(key).catch(()=>{});
    const prior=previousModel(ctx);
    if(prior?.provider===PROVIDER&&prior.id&&!current.models.some(m=>m.id===prior.id)){
      blockedRestore=prior.id;notify(ctx,'Synthetic model '+prior.id+' no longer available; select a model explicitly.');
    }
  };
  api.on('session_start',session);
  api.on('model_select',(event:unknown)=>{
    if(!isRecord(event)) return;
    if(typeof event.source==='string' && ['set','cycle','user','command'].includes(event.source)){
      blockedRestore=undefined;
      const selected=isRecord(event.model)?event.model:undefined;
      const m=typeof selected?.id==='string'?current.models.find(m=>m.id===selected.id):undefined;
      if(selected?.provider===PROVIDER&&m)displayed.set(m.id,m);
    }
  });
  api.on('input',(_event,ctx)=>{
    if(blockedRestore){notify(ctx,'Synthetic model '+blockedRestore+' unavailable; select a model explicitly.');return {action:'handled'};}
  });
  api.registerCommand('synthetic',{description:'Synthetic model details',handler:async(args,ctx)=>{
    const id=args.replace(/^info\s*/,'').trim()||ctx.model?.id;
    const m=current.models.find(m=>m.id===id);
    if(!m){notify(ctx,'Synthetic: '+current.models.length+' models discovered');return;}
    notify(ctx,JSON.stringify({id:m.id,pricing:m.pricing,context:m.contextWindow,output:m.maxOutput,benchmarks:m.benchmarks,metrics:m.metrics,provenance:m.provenance},null,2));
  }});
  return owner;
}

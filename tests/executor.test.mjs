import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {BuildChatWorker,buildUsageScript} from '../src/build-chat.mjs';
import {body} from './helpers.mjs';
import {parseCompletion} from '../src/protocol.mjs';
import {encodeEnvelope} from '../extensions/build-standalone-adapter/transport.js';
import {BuildFileContext} from '../src/build-file-context.mjs';

function fixture({level='low',wireLevel=level,wireModel='gemini-4-argon',wireUser='0',wire=true,context=false,cleanupFails=false,text='VERIFIED',apiBody,threshold,initialState,withMarker=true,usage='subscription',header='Gemini 4 Argon'}={}) {
  const listeners=new Set(),events=[],request={};const testSegments=[{message:0,part:0,role:'system',source:'main',placement:'inline',text:'PRESET'}, {message:1,part:0,role:'user',source:'chatHistory-1',placement:'file',text:'HISTORY'}];const input=parseCompletion(apiBody||(context?{model:'build-st/gemini-4-argon-'+level,messages:[encodeEnvelope(testSegments,'normal',30)]}:{...body,model:'gemini-4-argon-'+level}));
  const send=async()=>({});send.onEvent=fn=>{listeners.add(fn);return()=>listeners.delete(fn);};
  const worker=new BuildChatWorker({cdp:fn=>fn(send),responseSettleMs:1,pollInterval:2,contextThreshold:threshold??(context?1:96*1024)});
  worker.current=request;worker.context=async()=>{};if(!initialState)worker.wait=async()=>({ready:true,count:0,running:false});
  let page=initialState,submitted=false;
  worker.click=async(_send,_sid,label)=>{events.push(label);if(initialState&&label==='Start new chat')page={ready:true,count:0,running:false,error:'',pageError:'',responseError:''};};worker.configureThinking=async(_send,_sid,value)=>events.push('thinking:'+value);
  let ctx,composer;
  worker.evaluate=async(_send,_sid,script)=>script===buildUsageScript?usage:script.includes('const responses')?(page&&!submitted?page:{ready:true,count:1,running:false,text:ctx?.marker&&withMarker?ctx.marker+'\n'+text:text,header}):null;
  worker.fillAndSend=async(_send,_sid,prompt)=>{composer=prompt;events.push('Send');submitted=true;if(!wire)return;const data=Array(19).fill(null);data[7]='models/'+wireModel;data[18]=[null,null,null,{low:1,medium:2,high:3}[wireLevel]];
    for(const fn of listeners)fn({sessionId:'page',method:'Network.requestWillBeSent',params:{requestId:'fixture',request:{method:'POST',url:'https://alkalimakersuite-pa.clients6.google.com/CodeAssistantOffline',headers:{'x-goog-authuser':wireUser},postData:JSON.stringify(data)}}});
  };
  worker.contextTransport={state:async()=>({files:['index.tsx']}),clear:async()=>assert.fail('no legacy context to clear'),upload:async()=>assert.fail('new requests must not upload project files')};
  worker.attachmentTransport={clear:async(_s,_sid,options)=>{events.push('attachment-clear');if(options&&cleanupFails)throw new Error('cleanup failed');},upload:async(_s,_sid,value)=>{ctx=value;value.uploadStarted=true;events.push('attach');},verify:async()=>{events.push('attachment-verify');}};
  return {events,request,worker,get context(){return ctx;},get composer(){return composer;},run:()=>worker.generateOne(input.alias,input.body,request)};
}

const googlePolicyRefusal="error\nThe model output could not be generated. This output contains sensitive words that violate Google's [Generative AI Prohibited Use policy](https://policies.google.com/terms/generative-ai/use-policy).";
const googleFilterRefusal="error\nThis request was blocked by Gemini's filters. They can occasionally trigger by mistake on safe coding, security, or biology-related queries. Please try rephrasing your prompt. You can [send feedback](https://ai.google.dev/gemini-api/docs/troubleshooting#file-bug) or read more about [our policies here](https://policies.google.com/terms/generative-ai/use-policy).";
const previousRefusal={ready:true,count:1,running:false,error:googlePolicyRefusal,pageError:'',responseError:googlePolicyRefusal};

test('Usage is recognized only in current visible chat settings',()=>{
  const button=(text,visible=true)=>({innerText:text,checkVisibility:()=>visible});
  const free=button("Free requests\nYou're currently using free tier requests.\nSelect an API key");
  const paid=button('Using your Google AI subscription for requests in chat.');
  const api=button('Using a paid API key for requests in chat.');
  const settings=(buttons,visible=true)=>({checkVisibility:()=>visible,querySelector:()=>true,querySelectorAll:()=>buttons});
  const inspect=(dialogs)=>runInNewContext(buildUsageScript,{document:{body:free,querySelectorAll:()=>dialogs}});
  assert.equal(inspect([settings([free])]),'free');
  assert.equal(inspect([settings([paid])]),'subscription');
  assert.equal(inspect([settings([api])]),null);
  assert.equal(inspect([settings([free,paid])]),null);
  assert.equal(inspect([settings([free],false),settings([api])]),null);
});

test('Free can send Hydrogen, blocks Paid models before send, and refuses unknown usage',async()=>{
  const hydrogen=fixture({usage:'free',wireModel:'gemini-4-hydrogen',header:'Gemini 4 Hydrogen',apiBody:{...body,model:'gemini-4-hydrogen-low'}});
  assert.equal(await hydrogen.run(),'VERIFIED');
  assert.equal(hydrogen.events.filter(x=>x==='Start new chat').length,1);
  const argon=fixture({usage:'free'});
  await assert.rejects(argon.run(),e=>e.status===403&&e.rotationReason==='model_permission_denied');
  assert.ok(!argon.events.includes('Send'));
  const neonOptions={wireModel:'gemini-4-neon',header:'Gemini 4 Neon',apiBody:{...body,model:'gemini-4-neon-low'}};
  const neon=fixture({...neonOptions,usage:'free'});
  await assert.rejects(neon.run(),e=>e.status===403&&e.rotationReason==='model_permission_denied');
  assert.ok(!neon.events.includes('Send'));
  const subscribed=fixture(neonOptions);
  assert.equal(await subscribed.run(),'VERIFIED');
  assert.ok(subscribed.events.indexOf('Gemini 4 Neon')<subscribed.events.indexOf('Send'));
  let clicked=false;
  const option={innerText:'Gemini 4 Neon\nNew\nPaid',checkVisibility:()=>true,getAttribute:()=>null,click:()=>{clicked=true;}};
  const worker=new BuildChatWorker({});
  worker.evaluate=async(_send,_sid,script)=>runInNewContext(script,{document:{querySelectorAll:()=>[option]}});
  await worker.click(null,'page','Gemini 4 Neon');
  assert.equal(clicked,true);
  const unknown=fixture({usage:null});
  await assert.rejects(unknown.run(),e=>e.code==='build_usage_unverified');
  assert.ok(!unknown.events.includes('Send'));
});

test('document worker reads saved full answer instead of chat receipt then cleans up, with one generation',async()=>{
 const f=fixture({apiBody:{...body,model:'gemini-4-argon-low-抗截断'},text:'Saved the file.'}),answer='  完整正文\n😀\n  ';
 f.worker.documentTransport={prepare:async()=>f.events.push('document-prepare'),read:async()=>{f.events.push('document-read');return answer;},clear:async()=>f.events.push('document-clear')};
 assert.equal(await f.run(),answer);assert.match(f.composer,/write the complete answer/);
 assert.ok(f.events.indexOf('document-prepare')<f.events.indexOf('Send'));assert.ok(f.events.indexOf('document-read')<f.events.indexOf('document-clear'));assert.equal(f.events.filter(x=>x==='Send').length,1);
});
test('document read errors never return a chat receipt or generate a retry',async()=>{
 const f=fixture({apiBody:{...body,model:'gemini-4-argon-low-抗截断'},text:'Done.'});
 f.worker.documentTransport={prepare:async()=>{},read:async()=>{throw new Error('document mismatch');},clear:async()=>f.events.push('document-clear')};
 await assert.rejects(f.run(),/document mismatch/);assert.equal(f.events.filter(x=>x==='Send').length,1);assert.ok(f.events.includes('document-clear'));
});
test('attachment cleanup failure still attempts document cleanup',async()=>{
 const f=fixture({apiBody:{...body,model:'gemini-4-argon-low-抗截断'},cleanupFails:true});
 f.worker.documentTransport={prepare:async()=>{},read:async()=> 'answer',clear:async()=>f.events.push('document-clear')};
 await assert.rejects(f.run(),e=>e.code==='context_cleanup_failed');assert.ok(f.events.includes('document-clear'));
});
test('ended previous response errors are cleared before a distinct new request uploads files',async()=>{
 for(const error of [googlePolicyRefusal,googleFilterRefusal,'Request timed out','Something went wrong. Please try again.']){
  const f=fixture({initialState:{...previousRefusal,error,responseError:error},context:true});
  assert.equal(await f.run(),'VERIFIED');
  assert.ok(f.events.indexOf('Start new chat')<f.events.indexOf('attach'));
  assert.equal(f.events.filter(x=>x==='Start new chat').length,1);
  assert.equal(f.events.filter(x=>x==='Send').length,1);
 }
});
test('preflight still blocks global page errors and previous quota errors without sending',async()=>{
  for(const state of [{...previousRefusal,pageError:'Sign in required'}, {...previousRefusal,running:true}, {...previousRefusal,count:0}, ...['Quota exceeded','RESOURCE_EXHAUSTED','HTTP 429','Rate limit exceeded','Sign in required','Permission denied','Subscription required','请求频率超过限制'].map(error=>({...previousRefusal,error,responseError:error}))]){
    const f=fixture({initialState:state});await assert.rejects(f.run(),e=>e.code==='google_page_error');assert.ok(!f.events.includes('Send'));
  }
});
test('a Google policy error from the new request is classified and never automatically retried',async()=>{
 for(const error of [googlePolicyRefusal,googleFilterRefusal]){
  const f=fixture(),evaluate=f.worker.evaluate;
  f.worker.evaluate=async(...args)=>args[2].includes('const responses')?{ready:true,count:1,running:false,error}:evaluate(...args);
  await assert.rejects(f.run(),e=>e.status===422&&e.code==='content_refused');
  assert.equal(f.events.filter(x=>x==='Send').length,1);
 }
});

test('configured request deadline permits a slow reply past the old 150 second cutoff',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1000000});
  const f=fixture();f.request.deadline=Date.now()+420000;const evaluate=f.worker.evaluate;let polls=0;
  f.worker.evaluate=async(...args)=>{
    if(args[2].includes('const responses')){polls++;t.mock.timers.tick(50000);if(polls<5)return {running:true,count:1};}
    return evaluate(...args);
  };
  assert.equal(await f.run(),'VERIFIED');assert.ok(polls>=6);
});

test('unlimited worker can keep waiting past all previous response deadlines',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1000000});const f=fixture(),evaluate=f.worker.evaluate;let polls=0;
  f.request.deadline=Infinity;
  f.worker.evaluate=async(...args)=>{if(args[2].includes('const responses')){polls++;t.mock.timers.tick(3600000);if(polls<4)return {running:true,count:1};}return evaluate(...args);};
  assert.equal(await f.run(),'VERIFIED');assert.ok(polls>=5);
});

test('an upstream timeout remains the primary error when subsequent cleanup also fails',async()=>{
  const f=fixture({context:true,cleanupFails:true}),evaluate=f.worker.evaluate;
  f.worker.evaluate=async(...args)=>args[2].includes('const responses')?{running:false,count:1,error:'Request timed out'}:evaluate(...args);
  await assert.rejects(f.run(),e=>e.status===504&&e.code==='google_response_timeout'&&e.cleanupCode==='context_cleanup_failed');
});

test('a pre-generation identity failure is logged before bounded cleanup and releases with its original error',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1000});
  const f=fixture({context:true});f.request.deadline=Infinity;const seen=[];
  f.worker.context=async(_send,_sid,phase)=>{if(phase==='after_attachment_upload')throw Object.assign(new Error('identity check failed'),{status:503,code:'identity_control_missing'});};
  f.worker.log=async(event,extra)=>seen.push({event,...extra});
  const transport=new BuildFileContext(f.worker,{timeoutMs:10}),clear=f.worker.attachmentTransport.clear;
  f.worker.attachmentTransport.timeoutMs=10;let cleanupPolls=0;
  f.worker.attachmentTransport.clear=async(send,sid,options)=>{
    if(!options)return clear(send,sid,options);
    return transport.wait(send,sid,async()=>{if(++cleanupPolls>1)throw new Error('unbounded_failure_cleanup');t.mock.timers.tick(20);return false;},'FAILED_CLEANUP',{cancel:false});
  };
  await assert.rejects(f.run(),e=>e.code==='identity_control_missing'&&e.status===503&&e.cleanupCode==='context_cleanup_failed');
  assert.equal(cleanupPolls,1);assert.ok(!f.events.includes('Send'));assert.equal(f.request.deadline,Infinity);
  assert.ok(seen.findIndex(x=>x.event==='execution_error'&&x.code==='identity_control_missing')>=0);
  assert.ok(seen.findIndex(x=>x.event==='execution_error')<seen.findIndex(x=>x.event==='context_cleanup_failed'));
});
test('direct worker selects model then thinking, verifies actual RPC, and resets new chat',async()=>{
  for(const level of ['low','medium','high']){
    const f=fixture({level});assert.equal(await f.run(),'VERIFIED');assert.equal(f.request.googleThinkingLevel,level);
    assert.ok(f.events.indexOf('New chat')<f.events.indexOf('Gemini 4 Argon, Paid'));assert.ok(f.events.indexOf('Gemini 4 Argon, Paid')<f.events.indexOf('thinking:'+level));assert.ok(f.events.indexOf('thinking:'+level)<f.events.indexOf('Send'));
  }
});
test('actual model/level mismatch or absent metadata fail closed',async()=>{
  for(const options of [{wireLevel:'high'},{wireModel:'gemini-3.8-flash'},{wire:false}])await assert.rejects(fixture(options).run(),e=>e.status===502&&e.rotationReason==='thinking_configuration_failed');
});
test('ST attaches context after fresh chat and verifies before sending',async()=>{
  const f=fixture({context:true});assert.equal(await f.run(),'VERIFIED');assert.ok(f.events.indexOf('Start new chat')<f.events.indexOf('attach'));assert.ok(f.events.indexOf('attach')<f.events.indexOf('attachment-verify'));assert.ok(f.events.indexOf('attachment-verify')<f.events.indexOf('Send'));assert.equal(f.events.at(-1),'attachment-clear');
});
test('cleanup failure is reported, but Google refusal text is returned unchanged',async()=>{
  await assert.rejects(fixture({context:true,cleanupFails:true}).run(),e=>e.code==='context_cleanup_failed');
  assert.equal(await fixture({text:'I cannot comply with this content policy request.'}).run(),'I cannot comply with this content policy request.');
});
test('actual Google RPC with a different account index is rejected',async()=>{
  await assert.rejects(fixture({wireUser:'1'}).run(),e=>e.code==='account_mismatch');
});

test('ST worker always uploads background and sends preset directly, even under ordinary file threshold',async()=>{
  const segments=[{message:0,part:0,role:'system',source:'main',placement:'inline',text:'PRESET_ONLY'}, {message:1,part:0,role:'user',source:'chatHistory-1',placement:'file',text:'HISTORY_ONLY'}];
  const f=fixture({context:true,threshold:1000000,apiBody:{model:'build-st/gemini-4-argon-low',messages:[encodeEnvelope(segments,'normal',30)]}});
  assert.equal(await f.run(),'VERIFIED');assert.equal(f.request.contextMode,'sillytavern_split');
  assert.ok(f.composer.includes('PRESET_ONLY'));assert.ok(!f.composer.includes('HISTORY_ONLY'));
  assert.ok(f.context.files[0].text.includes('HISTORY_ONLY'));assert.ok(!f.context.files.some(x=>x.text.includes('PRESET_ONLY')));
  assert.ok(f.events.indexOf('attach')<f.events.indexOf('Send'));assert.equal(f.events.at(-1),'attachment-clear');
});


test('ordinary models always attach the exact context after new chat, even for short inputs',async()=>{
 for(const content of ['short request','long 😀 history\n'.repeat(40000)]){
  const f=fixture({apiBody:{model:'gemini-4-argon-low',messages:[{role:'system',content:'SYSTEM_ONLY'},{role:'user',content}]}});
  assert.equal(await f.run(),'VERIFIED');assert.equal(f.request.contextMode,'chat_attachment');
  const payload=JSON.parse(f.context.files[0].text);assert.deepEqual(payload,{system:'',messages:[{role:'system',content:'SYSTEM_ONLY'},{role:'user',content}]});
  assert.ok(!f.composer.includes(content));assert.ok(!f.events.includes('upload'));assert.ok(!f.events.includes('clear'));
  assert.ok(f.events.indexOf('Start new chat')<f.events.indexOf('attach'));assert.ok(f.events.indexOf('attach')<f.events.indexOf('Send'));
  assert.ok(f.events.indexOf('attachment-verify')<f.events.indexOf('Send'));
  assert.equal(f.events.at(-1),'attachment-clear');assert.equal(f.events.filter(x=>x==='Send').length,1);
 }
});
test('ST answers without receipts, unfamiliar receipts, and refusals are not discarded or retried',async()=>{
 for(const text of ['  ## 正文\n原样保留。  ','[[BUILD_CONTEXT:other:request]]\nreply','CONTEXT_INCOMPLETE','I cannot comply with this content policy request.']){
  const f=fixture({context:true,withMarker:false,text});assert.equal(await f.run(),text);assert.equal(f.events.filter(x=>x==='Send').length,1);
 }
});

test('both attachment modes touch the project tree only to recover existing legacy context files',async()=>{
 for(const context of [false,true])for(const legacy of [false,true]){
  const f=fixture({context});let clears=0;
  f.worker.contextTransport={state:async()=>({files:legacy?['__bridge_ctx_0123456789abcdef01234567_history.jsonl','index.tsx']:['index.tsx'],dirty:true}),clear:async()=>{clears++;},upload:async()=>assert.fail('ordinary models must not upload project files')};
  assert.equal(await f.run(),'VERIFIED');assert.equal(clears,legacy?1:0);
 }
});

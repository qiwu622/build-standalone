import {checkAbort,error} from './errors.mjs';
export class Scheduler {
  constructor(maxQueue=8,maxConcurrent=1){
    this.maxQueue=maxQueue;this.maxConcurrent=maxConcurrent;this.running=0;this.queue=[];this.closed=false;
  }
  get busy(){return this.running>0;}
  run(fn,signal,ready=()=>true) {
    checkAbort(signal);
    if(this.closed)return Promise.reject(error('服务正在关闭',503,'shutdown'));
    if(this.queue.length>=this.maxQueue&&(this.running>=this.maxConcurrent||!ready()))return Promise.reject(error('请求队列已满',503,'queue_full'));
    return new Promise((resolve,reject)=>{
      const job={fn,signal,ready,resolve,reject};
      job.abort=()=>{const i=this.queue.indexOf(job);if(i>=0){this.queue.splice(i,1);reject(signal.reason);this.pump();}};
      signal?.addEventListener('abort',job.abort,{once:true});
      this.queue.push(job);this.pump();
    });
  }
  pump(){
    while(!this.closed&&this.running<this.maxConcurrent){
      const index=this.queue.findIndex(job=>job.ready());
      if(index<0)return;
      const [job]=this.queue.splice(index,1);
      this.running++;
      void this.execute(job);
    }
  }
  async execute(job){
    job.signal?.removeEventListener('abort',job.abort);
    try {checkAbort(job.signal);job.resolve(await job.fn());}catch(e){job.reject(e);}finally{this.running--;this.pump();}
  }
  close(){this.closed=true;for(const job of this.queue.splice(0)){job.signal?.removeEventListener('abort',job.abort);job.reject(error('服务正在关闭',503,'shutdown'));}}
}

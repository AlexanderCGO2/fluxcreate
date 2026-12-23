const page=search=>({limit:search.has('limit')?Number(search.get('limit')):undefined,before:search.get('before')??undefined});
const GET={'/jobs':(jobs,search,options)=>jobs.list(page(search),options),'/spending':(jobs,search,options)=>jobs.spending(options)};
const POST={'/jobs/status':(jobs,body,options)=>jobs.status(body,options),'/jobs/cancel':(jobs,body,options)=>jobs.cancel(body,options),'/spending':(jobs,body,options)=>jobs.setLimits(body,options)};
const routes={GET,POST};
/** What a browser needs to know about a failed request besides its message. */
export const outcomeFields=error=>({...(['rejected','uncertain'].includes(error?.outcome)?{outcome:error.outcome}:{}),...(error?.pending===true?{pending:true}:{})});
/** The job routes shared by the local and hosted servers. Callers check origin and session first. */
export const jobRoute=(lab,method,route)=>{
 const run=Object.hasOwn(routes,method)&&Object.hasOwn(routes[method],route)?routes[method][route]:undefined;
 return run&&lab.jobs?(input,options)=>run(lab.jobs,input,options):undefined;
};

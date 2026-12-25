// Does every glen finish with the music's beat reaching the physics? node tools/v3-beat-check.mjs [id,id]
const R = new URL('../src/', import.meta.url).href;
const {LEVELS}=await import(R+'world/levels/index.js');const {Game}=await import(R+'game/sim.js');const {Autopilot,planChainRoute}=await import(R+'game/autopilot.js');
const ids=LEVELS.map(l=>l.id);const only=process.argv[2]?process.argv[2].split(','):ids;
for(const id of only){const n=ids.indexOf(id);const bps=[80,120,60,120,90,60,160,80][n]/60;const out=[];
for(const ph of [null,0,.33,.66]){
const g=new Game({levels:LEVELS,progress:{unlocked:ids,completed:ids.slice(0,n),fragments:[],notes:[]}});g.loadLevel(n);
const ap=new Autopilot(g.world,planChainRoute(g.world,g.level),{seed:1});let t=0,done=null,log=[];
for(;t<60*280&&done===null;t++){const inp=ap.done?{x:0,y:0,hop:false,grip:false,run:false,rest:false}:ap.input(g.state);if(ph!==null)inp.beat=(t/60*bps+ph)%1;g.step(inp,1/60);
 for(const e of g.state.events){if(e.type==='level-complete')done=t/60;if(!/part|contour|cross|land|roll|climb|crest|proxim|hop|near|skim/.test(e.type)&&only.length===1)log.push((t/60).toFixed(0)+e.type+':'+(e.poiId||e.poi?.id||''));}if(ap.done&&t>60*275)break;}
out.push(done?done.toFixed(0):'STUCK');if(only.length===1)console.log(ph,done,log.slice(0,45).join(' '),JSON.stringify(g.state.chainProgress).slice(0,500));}
console.log(id,out.join(' '));}

// Keep only message data in the backlog. History is independent of playback.
export function chatPreview<T>(display:(line:T|null)=>void,count:(waiting:number)=>void){
  const pending:T[]=[];
  let since:number|null=null;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const duration=()=>Math.max(500,5000/(pending.length+1));

  function advance(){
    clearTimeout(timer);
    const now=performance.now();
    // Recalculate from the original start, never extend a message on arrival.
    if(since===null||now-since>=duration()){
      const line=pending.shift();
      since=line===undefined?null:now;
      display(line??null);
    }
    count(pending.length);
    if(since!==null)timer=setTimeout(advance,Math.ceil(duration()-(now-since)));
  }
  return {
    push(line:T){pending.push(line);advance();},
    clear(){
      clearTimeout(timer);pending.length=0;since=null;
      display(null);count(0);
    }
  };
}

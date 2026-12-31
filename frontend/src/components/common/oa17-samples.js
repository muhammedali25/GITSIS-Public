/* Shared button samples. No imports, network, project, or clipboard access.
   const dispose = OA17Samples.mount(host, {lang:'tr', reduced:()=>false, open:false, second:false});
   Call dispose() when removing the host. Optional preference is a change event source. */
(function (root) {
  'use strict';
  const mounts=new WeakMap();
  let weekId=0;
/* OA09-1 · Shared motion primitives */
function oa09Motion(reduced) {
 const E='cubic-bezier(.2,.72,.2,1)', jobs=new WeakMap();
 const scale=(...xs)=>xs.map(x=>({transform:'scale('+x+')'}));
 const tx=x=>({transform:'translateX('+x+'px)'});
 function play(el,frames,duration,delay=0,easing=E,extra={}){
  if(!el)return;
  jobs.get(el)?.cancel();
  if(reduced()||typeof el.animate!=='function')return;
  const a=el.animate(frames,{duration,delay,easing,fill:delay?'backwards':'none',...extra});
  jobs.set(el,a);
  return a;
 }
 function travel(el,from,to,d,e=E){
  if(!el)return;
  el.style.transform=to;
  return play(el,[{transform:from},{transform:to}],d,0,e)
 }
 return {
  save(spinner,bar){
   play(spinner,[{transform:'rotate(0deg)'},{transform:'rotate(720deg)'}],1150,0,'linear',{iterations:Infinity});
   return play(bar,[{transform:'scaleX(0)'},{transform:'scaleX(.72)',offset:.54},{transform:'scaleX(.94)'}],1150,0,E,{fill:'forwards'})
  },
  result(icon,fail,button){
   play(icon,scale(.4,1.26,1),360);
   if(fail)play(button,[0,-4,3,-2,0].map(tx),300)
  },
  press(el){return play(el,scale(1,.94),100)},
  done(el,path,ring){
   play(el,scale(.94,1.05,1),310);
   play(path,[{strokeDasharray:'1',strokeDashoffset:1},{strokeDasharray:'1',strokeDashoffset:0}],330);
   return play(ring,[{opacity:.95,inset:'0px'},{opacity:0,inset:'-10px'}],490)
  },
  segment(el,from,to){return travel(el,from,to,320,'cubic-bezier(.23,1.32,.47,1)')},
  copy(icon,label){
   play(icon,[{transform:'rotate(-65deg) scale(.4)'},{transform:'rotate(6deg) scale(1.2)'},{transform:'none'}],360);
   play(label,[{transform:'translateY(6px)'},{transform:'translateY(0)'}],240)
  },
  outline(el){return play(el,[{strokeDashoffset:100},{strokeDashoffset:0}],455)},
  arrow(el){return play(el,[tx(0),tx(24)],330)},
  fly(el,x,y,dx,dy,lift,sign=1){
   return play(el,Array.from({length:29},(_,i)=>{
    const t=i/28,r=4*t*(1-t);
    return {transform:'translate('+(x+dx*t)+'px,'+(y+dy*t-lift*r)+'px) rotate('+(sign*144*t)+'deg) scale('+(.94+.38*r)+')'}
   }),580,0,'cubic-bezier(.30,.08,.38,1)')
  },
  pulse(el){return play(el,scale(1,1.14,.97,1),350)},
  bell(el,badge,rings){
   play(el,[0,-23,18,-12,7,-3,0].map(x=>({transform:'rotate('+x+'deg)',easing:'ease-in-out'})),610,0,'linear');
   play(badge,scale(.65,1.32,.92,1),390);
   rings.forEach((ring,i)=>play(ring,[{transform:'scale(.94)',opacity:0},{transform:'scale(1.12)',opacity:.72,offset:.18},{transform:'scale(1.84)',opacity:0}],720,i*125,'cubic-bezier(.16,.48,.28,1)'))
  },
  hold(el){return play(el,[{transform:'scaleX(0)'},{transform:'scaleX(1)'}],900,0,'linear',{fill:'forwards'})},
  cancel(el,from){return play(el,[{transform:from},{transform:'scaleX(0)'}],140)},
  stop(el){jobs.get(el)?.cancel()}
 }
}
/* OA11-1 · Second selection. Shared WAAPI curves. Use inner visual nodes. */
function oa11Motion(reduced){
 const running=new WeakMap();
 function run(el,f,t,d=0,e='cubic-bezier(.2,.75,.25,1)'){
  if(!el)return;running.get(el)?.cancel();
  if(reduced()||!el.animate)return;
  const a=el.animate(f,{duration:t,delay:d,fill:d?'backwards':'none',easing:e});running.set(el,a);return a
 }
 const tr=transform=>({transform});
 const y=n=>tr('translateY('+n+'px)');
 return {
  printer(last,paper,led){
   run(led,[1,.15,1,.15,1,.15,1].map(opacity=>({opacity})),830,0,'steps(2)');
   run(last,[{...y(0),opacity:1},{...tr('translate(0,3px) rotate(-3deg)'),offset:.2,opacity:1},{...tr('translate(28px,-22px) rotate(15deg)'),offset:.56,opacity:.94},{...tr('translate(86px,-72px) rotate(36deg)'),opacity:0}],430,0,'ease-in');
   return run(paper,[[0,105],[.26,105],[.47,64],[.52,64],[.68,30],[.73,30],[.93,-2],[1,0]].map(([offset,v])=>({...y(v),offset})),960,0,'linear')
  },
  plane(el,scale=1){
   return run(el,[[-40,0,42,1],[28,-4,36,1.08],[86,-27,9,1],[93,-52,-84,.96],[70,-59,-150,.94],[49,-40,-196,.92],[64,-24,-278,.95],[95,-32,-330,1.07],[165,-92,-362,.6]].map(([x,y,d,s],i)=>({transform:'translate('+x*scale+'px,'+y*scale+'px) rotate('+d+'deg) scale('+s+')',opacity:i===8?0:1})),830,0,'cubic-bezier(.28,.12,.64,1)')
  },
  roll(el,from,to,fill=false){return run(el,[tr(from),tr(to)],fill?330:390)},
  zoom(chart,from,to,mark,before,after){run(chart,[tr(from),tr(to)],195);return run(mark,[{top:before},{top:after}],195)},
  date(panel){return run(panel,[{...tr('perspective(500px) rotateX(-58deg) scale(.9)'),opacity:0},{...tr('perspective(500px) rotateX(3deg) scale(1.01)'),opacity:1},tr('none')],390,55)},
  preview(sheet){return run(sheet,[tr('perspective(650px) rotateY(-12deg) translateX(8px)'),tr('none')],300)},
  wave(group,from,to,paths){
   run(group,[tr(from),tr(to)],600,0,'cubic-bezier(.3,1.3,.52,1)');
   paths.forEach((p,i)=>run(p,[tr('translateX('+(i?-72:72)+'px)'),tr('translateX(0px)')],950+i*230))
  },
  stop(el){running.get(el)?.cancel()}
 }
}
  function node(tag,cls='',...children){
    const el=document.createElement(tag);
    el.className=cls;
    el.append(...children);
    return el;
  }
  const span=(cls,...children)=>node('span',cls,...children);
  const transform=el=>getComputedStyle(el).transform;
  function art(tag,attributes){
    const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [k,v] of Object.entries(attributes))el.setAttribute(k,v);
    return el;
  }
  function glyph(path){
    const s=art('svg',{'aria-hidden':true,viewBox:'0 0 24 24',width:16,height:16,fill:'none',stroke:'currentColor',
      'stroke-linecap':'round','stroke-linejoin':'round','stroke-width':1.7});
    s.append(art('path',{d:path}));
    return s;
  }
  const drawings={
    down:'M6 9l6 6 6-6',check:'M5 12l4 4L19 6',close:'M6 6l12 12M18 6 6 18',
    back:'M15 6l-6 6 6 6',forward:'M9 6l6 6-6 6',
    star:'M12 3l3 6 6.5 1-4.7 4.6 1.1 6.4-5.9-3.1L6.1 21l1.1-6.4L2.5 10 9 9Z',
    spinner:'M20 12a8 8 0 1 1-8-8',save:'M4 3h12l4 4v14H4ZM8 3v6h8V3M8 21v-7h8v7',
    copy:'M8 8h12v13H8ZM4 16V3h11',arrow:'M4 12h16m-6-6 6 6-6 6',
    bell:'M4 18h16c-5-5 0-14-8-14S9 13 4 18ZM10 21q2 2 4 0M12 2v2',
    archive:'M3 4h18v5H3ZM5 9v11h14V9M10 13h4'
  };
  const icon=name=>glyph(drawings[name]);
  const mark=()=>node('span','oa9-mark');
  const text=label=>node('span','',label);

  function first(grid,tr,reduced,preferenceSource){
    const controller=new AbortController(),signal=controller.signal;
    const listen=(el,type,fn,opts={})=>el.addEventListener(type,fn,{signal,...opts});
    const timers=new Set();
    function later(fn,ms){
      const id=setTimeout(()=>{timers.delete(id);fn();},ms);
      timers.add(id);
      return ()=>{clearTimeout(id);timers.delete(id);};
    }
    const motion=oa09Motion(reduced);
    const onPause=[];
    function pause(){
      onPause.forEach(fn=>fn());
      grid.getAnimations({subtree:true}).forEach(a=>a.cancel());
    }
    function preference(e){if(e.matches)pause();}
    preferenceSource.addEventListener('change',preference);
    listen(document,'visibilitychange',()=>{if(document.hidden)pause();});
    function cell(id,label,hint){
      const slot=node('div','oa9-cell'),title=node('div','oa9-name'),row=node('div','oa9-scene');
      const note=node('div','oa9-note',hint);
      slot.dataset.demo=id;
      note.setAttribute('role','status');
      title.append(node('span','oa9-number',slot.dataset.demo),label);
      slot.append(title,row,note);grid.append(slot);
      return {row,note,reset:()=>note.textContent=hint};
    }
    function button(parent,...children){
      const b=node('button');b.type='button';b.dataset.oa17Action='';
      if(parent.matches('.oa9-scene')&&['01','02','05','07','08','10'].includes(parent.parentElement.dataset.demo)){
        b.classList.add('primary');
      }
      b.append(...children);parent.append(b);
      return b;
    }

    // 01. Deliberately simulated completion; the preview never invokes the file service.
    {
      const {row,note}=cell('01',tr('Kaydetme sonucu','Save result'),tr('Hata seçeneğiyle tekrar dene.','Try success or an error.'));
      const bar=node('span','oa9-progress'),glyph=mark(),label=text(tr('Kaydet','Save'));
      glyph.append(icon('save'));
      const b=button(row,bar,glyph,label),option=node('label','oa9-error'),box=node('input');
      box.type='checkbox';option.append(box,tr('Hata','Error'));row.append(option);
      let finish;
      function result(){
        if(!finish)return;
        finish();finish=null;
        motion.stop(glyph);motion.stop(bar);
        const failed=box.checked;
        b.removeAttribute('aria-busy');box.disabled=false;
        glyph.replaceChildren(icon(failed?'close':'check'));
        label.textContent=failed?tr('Tekrar dene','Retry'):tr('Kaydet','Save');
        note.textContent=failed?tr('Örnek kaydetme başarısız.','Sample save failed.'):tr('Örnek kaydetme tamamlandı.','Sample save complete.');
        motion.result(glyph,failed,b);
      }
      listen(b,'click',()=>{
        if(finish)return;
        box.disabled=true;b.setAttribute('aria-busy','true');
        glyph.replaceChildren(icon('spinner'));label.textContent=tr('Kaydediliyor','Saving');
        motion.save(glyph,bar);
        finish=later(result,1150);
        if(reduced())result();
      });
      onPause.push(result);
    }
    // 02
    {
      const {row}=cell('02',tr('Tamam mührü','Done stamp'),tr('Onay işaretini çizmek için bas.','Press to draw the tick and ring.'));
      const glyph=icon('check'),path=glyph.querySelector('path'),ring=node('span','oa9-ring');
      
      path.setAttribute('pathLength',1);
      const b=button(row,glyph,tr('Tamam','Done'),ring);b.classList.add('oa9-done');
      listen(b,'pointerdown',e=>{if(e.button===0)motion.press(b);});
      listen(b,'keydown',e=>{if(!e.repeat&&[' ','Enter'].includes(e.key))motion.press(b);});
      listen(b,'click',()=>motion.done(b,path,ring));
    }
    // 04. Relative translations remain correct after font or container changes.
    {
      const {row}=cell('04',tr('Kayan seçim','Sliding selection'),tr('Sıklık seçimini değiştir.','Choose a different density.'));
      const group=node('div','oa9-options'),slider=node('span','oa9-slider');
      group.append(slider);row.append(group);
      const choices=[tr('Sıkı','Compact'),tr('Normal','Normal'),tr('Rahat','Relaxed')].map(str=>button(group,str));
      function select(index,initial=false){
        choices.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
        const to='translateX('+index*100+'%)';
        if(initial)slider.style.transform=to;
        else motion.segment(slider,transform(slider),to);
      }
      choices.forEach((b,i)=>listen(b,'click',()=>select(i)));
      select(1,true);
    }
    // 05
    {
      const {row,note,reset}=cell('05',tr('Kopyalandı','Copied'),tr('Önizleme panoyu değiştirmez.','Try without changing the clipboard.'));
      const code=node('code','','PRJ-2048'),glyph=mark(),label=text(tr('Kopyala','Copy'));
      row.append(code);glyph.append(icon('copy'));
      const b=button(row,glyph,label);
      let clear;
      function restore(){glyph.replaceChildren(icon('copy'));label.textContent=tr('Kopyala','Copy');reset();}
      listen(b,'click',()=>{
        clear?.();
        const tick=icon('check');glyph.replaceChildren(tick);
        label.textContent=tr('Kopyalandı','Copied');
        note.textContent=tr('Önizleme · Pano değişmedi.','Preview · Clipboard unchanged.');
        motion.copy(glyph,label);clear=later(restore,1550);
      });
    }
    // 06
    {
      const {row}=cell('06',tr('Yolu çiz','Trace the route'),tr('Üzerine gel ve tıkla.','Hover, then click the arrow.'));
      const edge=art('svg',{'aria-hidden':true,class:'oa9-outline',width:'100%',height:'100%'});
      const rect=art('rect',{x:1,y:1,rx:16,pathLength:100,fill:'none',stroke:'currentColor','stroke-width':2});
      edge.append(rect);
      const arrow=icon('arrow'),clip=node('span','oa9-tunnel');clip.append(arrow);
      const b=button(row,tr('Oraya git','Go there'),clip,edge);
      function outline(on){
        if(edge.classList.contains('oa9-active')===on)return;
        edge.classList.toggle('oa9-active',on);
        if(on)motion.outline(rect);else motion.stop(rect);
      }
      listen(b,'pointerenter',()=>outline(true));
      listen(b,'pointerleave',()=>outline(b.matches(':focus-visible')));
      listen(b,'focus',()=>outline(true));listen(b,'blur',()=>outline(b.matches(':hover')));
      listen(b,'click',()=>motion.arrow(arrow));
    }
    // 07. Only a transient, non-interactive star crosses the gap.
    {
      const {row}=cell('07',tr('Favoriye uçuş','Fly to favorites'),tr('Yıldız ekle veya geri al.','Pin or unpin the sample.'));
      const star=icon('star'),label=text(''),b=button(row,star,label);
      const target=node('span','oa9-target'),total=text('2'),end=icon('star');
      target.append(end,total);target.setAttribute('role','status');row.append(target);
      const flyer=icon('star');flyer.classList.add('oa9-flyer');
      flyer.setAttribute('hidden','');row.append(flyer);
      let active=false,revision=0;
      function update(){
        label.textContent=active?tr('Kaldır','Unpin'):tr('Sabitle','Pin');
        b.setAttribute('aria-pressed',String(active));
      }
      function settle(){
        revision++;motion.stop(flyer);flyer.setAttribute('hidden','');total.textContent=active?'3':'2';
      }
      update();
      listen(b,'click',()=>{
        active=!active;update();
        const turn=++revision;
        const start=(active?star:end).getBoundingClientRect(),dest=(active?end:star).getBoundingClientRect();
        const bounds=row.getBoundingClientRect();
        const x=start.x+start.width/2-10-bounds.left,y=start.y+start.height/2-10-bounds.top;
        const dx=dest.x+dest.width/2-10-bounds.left-x,dy=dest.y+dest.height/2-10-bounds.top-y;
        const lift=Math.max(0,Math.min(43,Math.abs(dx)*.35,Math.min(start.y,dest.y)-6));
        flyer.removeAttribute('hidden');
        const flight=motion.fly(flyer,x,y,dx,dy,lift,active?1:-1);
        function arrive(){if(turn===revision&&!signal.aborted){settle();motion.pulse(active?target:label);}}
        if(flight)flight.finished.then(arrive,()=>{});else arrive();
      });
      onPause.push(settle);
    }
    // 08
    {
      const {row}=cell('08',tr('Tek seferlik zil','One-time ring'),tr('Bir bildirim örneği gönder.','Each press adds one sample notification.'));
      const b=button(row,tr('Yeni bildirim','New notification'));
      const target=node('span','oa9-target oa9-bell'),bell=icon('bell'),badge=node('span','oa9-badge','0');
      const rings=[node('span','oa9-ring'),node('span','oa9-ring')];
      badge.setAttribute('role','status');target.append(bell,badge,...rings);row.append(target);
      listen(b,'click',()=>{
        badge.textContent=String(Number(badge.textContent)+1);
        motion.bell(bell,badge,rings);
      });
    }
    // 10. This sample can only change its caption. There is no archive operation.
    {
      const {row,note,reset}=cell('10',tr('Basılı tut ve onayla','Hold to confirm'),tr('Arşivlemek için 0,9 sn basılı tut.','Archive example. Hold for 0.9 s.'));
      const bar=node('span','oa9-progress'),label=text(tr('Basılı tut','Hold down'));
      const b=button(row,bar,icon('archive'),label);
      let cancelTime,pointerId,key;
      function release(){
        cancelTime?.();cancelTime=null;
        if(pointerId!=null&&b.hasPointerCapture(pointerId))b.releasePointerCapture(pointerId);
        pointerId=key=null;
        b.removeAttribute('aria-busy');
      }
      function cancel(){
        if(!cancelTime)return;
        release();
        motion.cancel(bar,transform(bar));reset();
      }
      function begin(e){
        if(cancelTime||document.hidden)return;
        if(e.type==='pointerdown'){
          if(e.button!==0||!e.isPrimary)return;
          pointerId=e.pointerId;b.setPointerCapture(pointerId);
        }else{
          if(![' ','Enter'].includes(e.key))return;
          e.preventDefault();if(e.repeat)return;
          key=e.key;
        }
        b.setAttribute('aria-busy','true');
        note.textContent=tr('İptal için bırakın.','Release to cancel.');
        motion.hold(bar);
        cancelTime=later(()=>{
          release();motion.stop(bar);motion.pulse(label);
          note.textContent=tr('Örnek onaylandı. Veri değişmedi.','Sample confirmed. No data changed.');
        },900);
      }
      listen(b,'pointerdown',begin);listen(b,'keydown',begin);
      listen(b,'pointermove',e=>{
        if(e.pointerId!==pointerId)return;
        const r=b.getBoundingClientRect();
        if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)cancel();
      });
      for(const type of ['pointercancel','pointerup','pointerleave','lostpointercapture']){
        listen(b,type,e=>{if(e.pointerId===pointerId)cancel();});
      }
      listen(b,'keyup',e=>{if(e.key===key)cancel();});
      listen(root,'keydown',e=>{
        if(e.key==='Escape'&&cancelTime){e.preventDefault();e.stopPropagation();cancel();}
      },{capture:true});
      listen(b,'blur',cancel);listen(root,'blur',cancel);
      onPause.push(cancel);
    }
    return ()=>{
      controller.abort();
      preferenceSource.removeEventListener('change',preference);
      timers.forEach(clearTimeout);timers.clear();
      grid.getAnimations({subtree:true}).forEach(a=>a.cancel());
      grid.replaceChildren();
    };
  }

  function linePlot(){
    const g=art('svg',{'aria-hidden':true,class:'oa11-line',viewBox:'0 0 180 92',fill:'none'});
    const d='M0 74 14 61 26 67 44 42 55 52 69 39 78 51 90 46 101 25 112 34 129 14 143 33 157 28 169 10 180 16';
    g.append(art('path',{d:d+' V92H0Z',fill:'currentColor',opacity:'.14'}),
      art('path',{d,stroke:'currentColor','stroke-width':2,'stroke-linejoin':'round'}));
    return g;
  }
  function button(cls,...children){
    const b=node('button',cls,...children);
    b.type='button';b.dataset.oa17Action='';
    return b;
  }
  function second(grid,tr,reduced,preferenceSource){
    const life=new AbortController(),signal=life.signal;
    const on=(el,event,fn,options={})=>el.addEventListener(event,fn,{...options,signal});
    const motion=oa11Motion(reduced);
    const resetters=[];
    const timers=new Set();
    function wait(fn,ms){
      const timer=setTimeout(()=>{timers.delete(timer);fn();},ms);
      timers.add(timer);
      return ()=>{clearTimeout(timer);timers.delete(timer);};
    }
    function reset(){
      resetters.forEach(fn=>fn());
      timers.forEach(clearTimeout);timers.clear();
      grid.getAnimations({subtree:true}).forEach(animation=>animation.cancel());
    }
    const changed=e=>{if(e.matches)reset();};
    preferenceSource.addEventListener('change',changed);
    on(document,'visibilitychange',()=>{if(document.hidden)reset();});
    function cell(number,title,description){
      const heading=node('div','oa11-heading',span('oa11-number',String(number)),title);
      const scene=node('div','oa11-scene'),note=node('div','oa11-note',description);
      const slot=node('div','oa11-cell',heading,scene,note);
      slot.dataset.demo=number;note.setAttribute('role','status');
      grid.append(slot);
      return {scene,note};
    }
    // 12 · Paper is layered behind the body, so the feed never passes over the switch.
    {
      const {scene}=cell(12,tr('Mini yazıcı','Mini printer'),tr('Her baskıda yeni bir fiş çıkar.','Print a different chart each time.'));
      const motor=span('oa11-led'),vents=span('oa11-vents',span(''),span(''),span(''));
      const trigger=button('oa11-print',glyph('M6 9V3h12v6m-12 8H3V9h18v8h-3M6 14h12v7H6ZM17 12h.1'),tr('Yazdır','Print'));
      const body=node('div','oa11-machine',motor,vents,trigger);
      const stage=node('div','oa11-printer',body);
      scene.append(stage);
      let serial=0,paper,previous,finish;
      function next(){
        const id=++serial,chart=span('oa11-bars');
        for(let i=0;i<16;i++){
          const bar=span('');
          bar.style.height=(25+(i*i*9+i*id*7+id*19)%76)+'%';
          bar.style.setProperty('--bar-hue',(id*67+i*5)%360);
          chart.append(bar);
        }
        const sheet=span('oa11-receipt',span('oa11-serial','#'+String(id).padStart(3,'0')),chart,span('oa11-barcode'));
        sheet.setAttribute('role','status');stage.prepend(sheet);
        return sheet;
      }
      function clear(){
        finish?.();finish=null;
        if(previous){motion.stop(previous);previous.remove();previous=null;}
      }
      paper=next();
      on(trigger,'click',()=>{
        clear();previous=paper;paper=next();
        previous.setAttribute('aria-hidden','true');previous.classList.add('oa11-eject');
        motion.printer(previous,paper,motor);previous.style.opacity='0';
        if(reduced())clear();else finish=wait(clear,960);
      });
      resetters.push(clear);
    }
    // 13 · The flight and its fading trail stay confined to the sample.
    {
      const {scene}=cell(13,tr('Kâğıt uçak','Paper plane'),tr('Uçağı göndermek için bas.','Try a sample send animation.'));
      const plane=glyph('M3 10 21 3l-7 18-3-8-8-3Zm8 3L21 3');
      const fly=span('oa11-plane',plane),label=span('',tr('Gönder','Send'));
      const send=button('oa11-send',fly,label),check=icon('check');
      check.setAttribute('hidden','');
      send.prepend(check);send.setAttribute('aria-live','polite');scene.append(send);
      const trail=art('svg',{class:'oa11-trail',viewBox:'-50 -100 220 110','aria-hidden':true,fill:'none'});
      trail.append(art('path',{d:'M-40 0C55 1 91-18 93-52S20-30 64-24Q107-14 165-92',stroke:'currentColor','stroke-width':1.6,'stroke-dasharray':'4 5'}));
      scene.prepend(trail);
      let settle,restore;
      function idle(){
        settle?.();restore?.();motion.stop(fly);
        trail.getAnimations().forEach(a=>a.cancel());
        send.removeAttribute('aria-busy');check.setAttribute('hidden','');fly.hidden=false;
        label.textContent=tr('Gönder','Send');
      }
      function sent(){
        fly.hidden=true;check.removeAttribute('hidden');label.textContent=tr('Gönderildi','Sent');
        restore=wait(idle,1400);
      }
      on(send,'click',()=>{
        idle();send.setAttribute('aria-busy','true');
        if(reduced())return sent();
        const factor=Math.min(1,scene.clientWidth/356,scene.clientHeight/204);
        scene.style.setProperty('--flight',factor);
        motion.plane(fly,factor);
        trail.animate([{opacity:0},{opacity:.8,offset:.28},{opacity:0,offset:.87},{opacity:0}],{duration:830});
        settle=wait(sent,830);
      });
      resetters.push(idle);
    }
    // 14 · Both lines share one accessible label and a one-line viewport.
    {
      const {scene}=cell(14,tr('Yuvarlanan etiket','Rolling label'),tr('Üzerine gel veya Tab ile odaklan.','Hover or focus with Tab.'));
      const label=tr('Raporu aç','Open report'),fill=span('oa11-fill'),copy=span('',label);
      copy.setAttribute('aria-hidden','true');
      const track=span('oa11-track',span('',label),copy),arrow=glyph('M5 19 19 5M6 5h13v13');
      const roll=button('oa11-roll',fill,span('oa11-mask',track),arrow);
      scene.append(roll);
      let active=false;
      function move(next){
        if(active===next)return;
        active=next;
        function rollTo(el,to){motion.roll(el,transform(el),to,el===fill);el.style.transform=to;}
        rollTo(fill,next?'translateY(0)':'translateY(104%)');
        rollTo(track,next?'translateY(-100%)':'translateY(0)');
        rollTo(arrow,next?'rotate(45deg)':'rotate(0deg)');
        roll.classList.toggle('oa11-active',next);
      }
      on(roll,'pointerenter',()=>move(true));
      on(roll,'pointerleave',()=>move(roll.matches(':focus-visible')));
      on(roll,'focus',()=>move(true));on(roll,'blur',()=>move(roll.matches(':hover')));
      on(roll,'click',()=>move(true));
    }
    // 16 · A native vertical range keeps the keyboard, drag and AT semantics.
    {
      const {scene}=cell(16,tr('Hassas yakınlaştırma','Precision zoom'),tr('Kadranı sürükle, yüzdeye basarak sıfırla.','Drag the dial. Press the percentage to reset.'));
      const scale=button('oa11-percent'),plot=node('div','oa11-chart',linePlot());
      const box=node('div','oa11-chart-box',plot,span('oa11-anchor'),scale);
      const plus=button('oa11-zoom-in',glyph('M5 12h14M12 5v14')),minus=button('oa11-zoom-out',glyph('M5 12h14'));
      plus.setAttribute('aria-label',tr('Yakınlaştır','Zoom in'));minus.setAttribute('aria-label',tr('Uzaklaştır','Zoom out'));
      const mark=span('oa11-grip'),input=node('input','oa11-dial');
      input.type='range';input.min=50;input.max=200;input.step=5;
      input.setAttribute('aria-label',tr('Yakınlaştırma','Zoom'));input.setAttribute('aria-orientation','vertical');
      const ticks=node('div','oa11-ticks',mark,input);
      scene.append(box,node('div','oa11-controls',plus,ticks,minus));
      let value;
      function adjust(n){
        const first=value==null;
        value=Math.max(50,Math.min(200,n));
        input.value=value;plus.disabled=value===200;minus.disabled=value===50;
        const status=tr('%'+value,value+'%');
        scale.textContent=status;scale.title=tr('Yakınlaştırmayı sıfırla','Reset zoom');
        scale.setAttribute('aria-label',status+' · '+scale.title);input.setAttribute('aria-valuetext',status);
        const top=(200-value)/150*100+'%',to='scale('+value/100+')';
        if(!first)motion.zoom(plot,transform(plot),to,mark,getComputedStyle(mark).top,top);
        plot.style.transform=to;mark.style.top=top;
      }
      adjust(100);
      on(plus,'click',()=>adjust(value+5));on(minus,'click',()=>adjust(value-5));on(scale,'click',()=>adjust(100));
      on(input,'input',()=>adjust(input.valueAsNumber));
      on(input,'wheel',e=>{
        if(document.activeElement!==input||e.ctrlKey||!e.deltaY)return;
        e.preventDefault();adjust(value-5*Math.sign(e.deltaY));
      },{passive:false});
    }
    // 17 · Local dates at noon avoid DST-related changes to the weekday.
    {
      const {scene}=cell(17,tr('Katlanan takvim','Folding calendar'),tr('Bir gün seçerek tarihi değiştir.','Select a date or switch weeks.'));
      const label=span('',tr('Termin seç','Pick a due date'));
      const pick=button('oa11-pick',glyph('M3 5h18v16H3ZM3 10h18M7 3v4M17 3v4'),label,icon('down'));
      const back=button('oa11-prev',icon('back')),next=button('oa11-forward',icon('forward'));
      back.setAttribute('aria-label',tr('Önceki hafta','Previous week'));next.setAttribute('aria-label',tr('Sonraki hafta','Next week'));
      const range=span('oa11-range'),days=node('div','oa11-days'),presets=node('div','oa11-presets');
      const panel=node('div','oa11-week',node('div','oa11-dates',back,range,next),days,presets);
      panel.hidden=true;panel.id='oa17Week-'+(++weekId);range.setAttribute('aria-live','polite');
      pick.setAttribute('aria-expanded','false');pick.setAttribute('aria-controls',panel.id);
      scene.append(pick,panel);
      const locale=tr('tr-TR','en-GB'),today=new Date();today.setHours(12,0,0,0);
      const add=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n,12);
      const first=d=>add(d,-((d.getDay()+6)%7));
      const date=(d,year=false)=>d.toLocaleDateString(locale,{day:'numeric',month:'short',year:year?'numeric':undefined});
      let selected,week=first(today);
      function close(returnFocus=false){
        if(panel.hidden)return;
        motion.stop(panel);panel.hidden=true;pick.setAttribute('aria-expanded','false');
        if(returnFocus)pick.focus({preventScroll:true});
      }
      function choose(d){selected=d;label.textContent=date(d,true);close(true);}
      const buttons=tr(['Pzt','Sal','Çar','Per','Cum','Cmt','Paz'],['Mon','Tue','Wed','Thu','Fri','Sat','Sun']).map((day,i)=>{
        const number=span(''),b=button('',span('',day),number);
        on(b,'click',()=>choose(add(week,i)));days.append(b);return {b,number};
      });
      function render(){
        range.textContent=date(week)+' – '+date(add(week,6),true);
        buttons.forEach(({b,number},i)=>{
          const d=add(week,i);
          b.setAttribute('aria-pressed',String(selected?.getTime()===d.getTime()));
          b.setAttribute('aria-label',d.toLocaleDateString(locale,{dateStyle:'full'}));
          if(d.getTime()===today.getTime())b.setAttribute('aria-current','date');else b.removeAttribute('aria-current');
          number.textContent=d.getDate();
        });
      }
      for(const [title,offset] of [[tr('Bugün','Today'),0],[tr('Yarın','Tomorrow'),1],[tr('Haftaya','Next week'),7]]){
        const b=button('',title);on(b,'click',()=>choose(add(today,offset)));presets.append(b);
      }
      on(pick,'click',()=>{
        if(!panel.hidden)return close(true);
        week=first(selected||today);render();panel.hidden=false;pick.setAttribute('aria-expanded','true');
        motion.date(panel);buttons[((selected||today).getDay()+6)%7].b.focus({preventScroll:true});
      });
      on(back,'click',()=>{week=add(week,-7);render();});
      on(next,'click',()=>{week=add(week,7);render();});
      on(document,'pointerdown',e=>{if(!panel.contains(e.target)&&!pick.contains(e.target))close();},{capture:true});
      on(document,'focusin',e=>{if(!scene.contains(e.target))close();});
      on(root,'keydown',e=>{
        if(panel.hidden||e.key!=='Escape')return;
        e.preventDefault();e.stopPropagation();close(true);
      },{capture:true});
      on(root,'blur',()=>close());resetters.push(()=>close());
    }
    // 19 · Hovering or tabbing between examples never commits a view.
    {
      const {scene}=cell(19,tr('Canlı görünüm','Live preview'),tr('Önizlemek için yaklaş, seçmek için bas.','Hover to preview. Click to select.'));
      const views=node('div','oa11-views'),sheet=node('div','oa11-sheet');
      const names=tr(['Özet','Takvim','İş yükü'],['Summary','Calendar','Workload']);
      const stats=tr(['%78','4 teslim','32 saat'],['78%','4 deliveries','32 hours']);
      const calendar=span('oa11-calendar'),columns=span('oa11-columns');
      for(let i=0;i<21;i++)calendar.append(span([2,5,10,15].includes(i)?'highlight':''));
      for(const n of [36,72,58,91,74,47,66]){
        const column=span('');column.style.height=n+'%';columns.append(column);
      }
      const pictures=[linePlot(),calendar,columns];
      scene.append(views,sheet);
      let selected=0,displayed=-1;
      function show(i){
        if(i===displayed)return;
        sheet.replaceChildren(span('oa11-stats',stats[i]),pictures[i]);
        if(displayed!==-1)motion.preview(sheet);
        displayed=i;
      }
      names.forEach((name,i)=>{
        const b=button('',name);views.append(b);
        b.setAttribute('aria-pressed',String(i===selected));
        b.setAttribute('aria-label',name+' · '+stats[i]);
        on(b,'pointerenter',()=>show(i));
        on(b,'focus',()=>show(i));
        on(b,'click',()=>{
          selected=i;show(i);
          for(const btn of views.children)btn.setAttribute('aria-pressed',String(btn===b));
        });
      });
      on(views,'pointerleave',()=>show(selected));
      on(views,'focusout',e=>{if(!views.contains(e.relatedTarget))show(selected);});
      show(0);
    }
    // 20 · The two crest paths end in their static positions after each step.
    {
      const {scene}=cell(20,tr('Dalgalı ilerleme','Wave progress'),tr('Her adım ilerlemeyi %25 artırır.','Each step adds 25%.'));
      const dial=node('div','oa11-wave'),percent=span('oa11-stat');
      const waves=art('svg',{viewBox:'0 0 72 72',fill:'currentColor','aria-hidden':true});
      const group=art('g',{}),paths=[1,-1].map((s,i)=>{
        const d='M-72 0'+(' q18 '+s*9+' 36 0 t36 0').repeat(3)+' V88H-72Z';
        return art('path',{d,opacity:i?.56:.34});
      });
      group.append(...paths);waves.append(group);dial.append(waves,percent);
      dial.setAttribute('role','progressbar');dial.setAttribute('aria-label',tr('İlerleme','Progress'));
      const go=button('oa11-next'),dots=node('div','oa11-steps');
      for(let i=0;i<4;i++)dots.append(span(''));
      scene.append(dial,node('div','oa11-wave-actions',go,dots));
      let progress=0;
      function update(initial=false){
        percent.textContent=tr('%'+progress,progress+'%');dial.setAttribute('aria-valuenow',progress);
        go.textContent=progress===100?tr('Yeniden başla','Restart'):tr('Adımı tamamla','Complete step');
        Array.from(dots.children).forEach((dot,i)=>dot.classList.toggle('oa11-complete',i*25<progress));
        const y=progress===100?-6:progress===0?78:72-progress*.72;
        const to='translateY('+y+'px)';
        if(!initial)motion.wave(group,transform(group),to,paths);
        group.style.transform=to;
      }
      update(true);
      on(go,'click',()=>{progress=(progress+25)%125;update();});
    }
    return ()=>{
      life.abort();
      preferenceSource.removeEventListener('change',changed);
      reset();grid.replaceChildren();
    };
  }

  function mount(host,options={}){
    if(!host || host.nodeType!==1)throw new TypeError('OA17Samples.mount requires a host element');
    mounts.get(host)?.();
    const en=String(options.lang||host.closest('[lang]')?.lang||'tr').toLowerCase().startsWith('en');
    const tr=(a,b)=>en?b:a;
    const os=root.matchMedia('(prefers-reduced-motion: reduce)');
    const reduced=()=>document.hidden||os.matches||Boolean(options.reduced?.());
    const preferenceSource=new EventTarget();
    const section=node('div','oa17-samples');
    section.lang=en?'en':'tr';
    const firstGrid=node('div','oa9-grid'),secondGrid=node('div','oa11-grid');
    const nested=node('details','oa11-preview',
      node('summary','',tr('İkinci seçki','Second selection'),icon('down')),secondGrid);
    const details=node('details','oa9-preview',
      node('summary','',tr('Düğme hareketlerini dene','Try button animations'),icon('down')),
      node('div','oa9-notice',tr('Önizleme · Veriler değişmez','Preview · Data stays unchanged')),firstGrid,nested);
    details.open=!!(options.open||options.second);
    nested.open=!!options.second;
    section.append(details);host.append(section);
    const life=new AbortController(),signal=life.signal;
    let offFirst,offSecond,wasReduced=reduced();
    function sync(){
      if(signal.aborted)return;
      const active=details.open&&!host.closest('[hidden]');
      if(active){
        offFirst??=first(firstGrid,tr,reduced,preferenceSource);
      }else{
        offFirst?.();offFirst=null;
      }
      if(active&&nested.open){
        offSecond??=second(secondGrid,tr,reduced,preferenceSource);
      }else{
        offSecond?.();offSecond=null;
      }
    }
    function changed(){
      const now=reduced();
      if(now&&!wasReduced)preferenceSource.dispatchEvent(Object.assign(new Event('change'),{matches:true}));
      wasReduced=now;
    }
    os.addEventListener?.('change',changed,{signal});
    options.preference?.addEventListener('change',changed,{signal});
    document.addEventListener('visibilitychange',changed,{signal});
    details.addEventListener('toggle',sync,{signal});
    nested.addEventListener('toggle',sync,{signal});
    const observer=new MutationObserver(()=>{changed();sync()});
    for(let parent=host;parent;parent=parent.parentElement)
      observer.observe(parent,{attributes:true,attributeFilter:['hidden','data-motion','data-reduced-motion']});
    function dispose(){
      if(signal.aborted)return;
      life.abort();observer.disconnect();
      options.preference?.removeEventListener('change',changed);
      offSecond?.();offFirst?.();section.remove();
      mounts.delete(host);
    }
    mounts.set(host,dispose);
    sync();
    return dispose;
  }
  root.OA17Samples=Object.freeze({mount});
})(window);

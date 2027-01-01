'use strict'
const $=q=>document.querySelector(q), canvas=$('canvas'), panel=$('section')
const ratios={'16:9':[1920,1080],'1:1':[1600,1600],'9:16':[1080,1920],'4:5':[1440,1800]}
const defaults=()=>({src:'',title:'',artist:'',ratio:'16:9',mode:'여백 흐림',zoom:100,x:0,y:0,light:100,contrast:100,sat:100,shade:20,flip:false,items:[],sel:-1})
const layer=(text,y=.5,size=10)=>({text,x:.5,y,size,font:'기본',bold:true,color:'#ffffff',outline:'#000000',stroke:0,shadow:5,angle:0,opacity:100,box:0,align:'center'})
let doc=defaults(),tab=0,preview=false,historyBack=[],forward=[],boxes=[],fontMap={'기본':'sans-serif','명조':'serif','모노':'monospace'},photos=new Map()
let db,timer,autosave,seq=0,requests=new Map(),query='',entity='song',results=[],status='',searchId=0
function toast(msg){
  $('#notice').textContent=msg;$('#notice').hidden=false
  clearTimeout(timer);timer=setTimeout(()=>$('#notice').hidden=true,2600)
}
function native(action,value){
  return new Promise((resolve,reject)=>{
    const id=++seq
    requests.set(id,v=>v?resolve(v):reject(Error(action)))
    window.Pics.request(id,action,value)
  })
}
window.answer=(id,v)=>{requests.get(id)?.(v);requests.delete(id)}
function storage(key,value){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('local',value===undefined?'readonly':'readwrite')
    const table=tx.objectStore('local')
    const req=value===undefined?table.get(key):table.put(value,key)
    tx.oncomplete=()=>resolve(req.result)
    tx.onabort=()=>reject(tx.error)
  })
}
function persist(){
  clearTimeout(autosave)
  $('#state').textContent='저장 중…'
  autosave=setTimeout(saveDraft,350)
}
function saveDraft(){
  clearTimeout(autosave)
  storage('draft',doc).then(()=>$('#state').textContent='기기 내 자동 저장').catch(()=>$('#state').textContent='임시 저장 실패')
}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&db)saveDraft()})
function copy(){return {...doc,items:doc.items.map(i=>({...i}))}}
function remember(){
  historyBack.push(copy());forward=[]
  if(historyBack.length>45)historyBack.shift()
  while(new Set(historyBack.map(d=>d.src)).size>3)historyBack.shift()
  for(const key of photos.keys())if(key!==doc.src&&!historyBack.some(d=>d.src===key))photos.delete(key)
}
function change(fn,refresh=true){remember();fn();update(refresh)}
function update(refresh=true){preview=false;draw();persist();if(refresh)show(tab)}
function travel(from,to){
  if(!from.length)return
  to.push(copy());doc=from.pop();update()
}
$('#undo').onclick=()=>travel(historyBack,forward)
$('#redo').onclick=()=>travel(forward,historyBack)
$('#gallery').onclick=()=>$('#photo').click()
$('#find').onclick=()=>show(1)
$('#save').onclick=()=>show(5)
$('#clean').onclick=()=>{preview=!preview;draw()}
function select(){return doc.items[doc.sel]}
function render(c,w,h,editing){
  const ctx=c.getContext('2d')
  c.width=w;c.height=h
  ctx.fillStyle='#17181d';ctx.fillRect(0,0,w,h)
  const img=photos.get(doc.src)
  if(img){
    ctx.save()
    if(doc.flip){ctx.translate(w,0);ctx.scale(-1,1)}
    const cover=Math.max(w/img.width,h/img.height),fit=Math.min(w/img.width,h/img.height)
    const fx='brightness('+doc.light+'%) contrast('+doc.contrast+'%) saturate('+doc.sat+'%)'
    function paint(z,x=0,y=0){
      ctx.drawImage(img,(w-img.width*z)/2+x,(h-img.height*z)/2+y,img.width*z,img.height*z)
    }
    if(doc.mode==='여백 흐림'){
      ctx.filter=fx+' blur('+Math.min(w,h)*.036+'px) brightness(65%)'
      paint(cover*1.25)
    }
    ctx.filter=fx
    paint((doc.mode==='채우기'?cover:fit)*doc.zoom/100,doc.x*w*(doc.flip?-1:1),doc.y*h)
    ctx.restore()
    ctx.fillStyle='rgba(0,0,0,'+doc.shade/100+')';ctx.fillRect(0,0,w,h)
  }
  if(editing)boxes=[]
  const unit=Math.min(w,h)/100
  doc.items.forEach((t,index)=>{
    ctx.save()
    ctx.translate(t.x*w,t.y*h);ctx.rotate(t.angle*Math.PI/180)
    const size=t.size*unit,lines=t.text.split('\n')
    ctx.font=(t.bold?'bold ':'')+size+'px '+(fontMap[t.font]||'sans-serif')
    const width=Math.max(size,...lines.map(line=>ctx.measureText(line).width))+2*unit
    const height=lines.length*size*1.2+unit
    ctx.globalAlpha=t.opacity/100
    if(t.box){ctx.fillStyle='rgba(0,0,0,'+t.box/100+')';ctx.fillRect(-width/2,-height/2,width,height)}
    ctx.textBaseline='middle';ctx.textAlign=t.align;ctx.lineJoin='round'
    ctx.fillStyle=t.color;ctx.strokeStyle=t.outline;ctx.lineWidth=t.stroke*size/50
    lines.forEach((line,i)=>{
      const x=t.align==='center'?0:(width/2-unit)*(t.align==='left'?-1:1),y=(i-(lines.length-1)/2)*size*1.2
      ctx.shadowColor='#000e';ctx.shadowBlur=t.shadow*unit*.55;ctx.shadowOffsetY=t.shadow*unit*.21
      if(t.stroke){ctx.strokeText(line,x,y);ctx.shadowColor='transparent'}
      ctx.fillText(line,x,y)
    })
    if(editing){
      boxes.push([width,height])
      if(index===doc.sel&&!preview){
        ctx.shadowColor='transparent';ctx.globalAlpha=1;ctx.lineWidth=unit*.38;ctx.strokeStyle='#c4fa69'
        ctx.strokeRect(-width/2,-height/2,width,height)
      }
    }
    ctx.restore()
  })
}
function draw(){
  const [w,h]=ratios[doc.ratio],m=$('main'),z=Math.min((m.clientWidth-18)/w,(m.clientHeight-14)/h)
  canvas.style.width=w*z+'px';canvas.style.height=h*z+'px'
  const scale=Math.min(1,Math.max(.45,z*devicePixelRatio))
  render(canvas,Math.round(w*scale),Math.round(h*scale),true)
  $('#empty').hidden=!!doc.src||!!doc.items.length||preview
  $('#size').textContent=doc.ratio+'  ·  '+w+' × '+h
  $('#undo').disabled=!historyBack.length;$('#redo').disabled=!forward.length
  $('#clean').textContent=preview?'편집으로':'미리보기'
}
new ResizeObserver(draw).observe($('main'))
let drag
canvas.onpointerdown=e=>{
  if(preview){preview=false;draw();return}
  const r=canvas.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height
  let hit=-1
  for(let i=boxes.length-1;i>=0;i--){
    const t=doc.items[i],a=t.angle*Math.PI/180,dx=(x-t.x)*canvas.width,dy=(y-t.y)*canvas.height
    if(Math.abs(dx*Math.cos(a)+dy*Math.sin(a))<boxes[i][0]/2+10&&Math.abs(dy*Math.cos(a)-dx*Math.sin(a))<boxes[i][1]/2+10){hit=i;break}
  }
  doc.sel=hit
  const target=select()||doc
  drag={target,x,y,ox:target.x,oy:target.y,r}
  canvas.setPointerCapture(e.pointerId)
  draw();show(hit<0?3:2)
}
canvas.onpointermove=e=>{
  if(!drag)return
  const {target,x,y,ox,oy,r}=drag
  if(!drag.started){remember();drag.started=true}
  function shift(n){return target===doc?Math.max(-1,Math.min(1,n)):Math.abs(n-.5)<.012?.5:Math.max(0,Math.min(1,n))}
  target.x=shift(ox+(e.clientX-r.left)/r.width-x)
  target.y=shift(oy+(e.clientY-r.top)/r.height-y)
  draw()
}
canvas.onpointerup=canvas.onpointercancel=()=>{drag=null;persist()}
function node(tag,text,parent=panel,cls=''){
  const el=document.createElement(tag);el.className=cls;el.textContent=text;parent.append(el);return el
}
const row=(cls='')=>node('div','',panel,'row '+cls)
function button(text,fn,parent=panel,cls=''){
  const b=node('button',text,parent,cls);b.onclick=fn;return b
}
function range(title,obj,key,min,max,step=1){
  const l=node('label','');node('span',title,l)
  const i=node('input','',l);i.type='range';Object.assign(i,{min,max,step,value:obj[key]})
  const o=node('output',obj[key],l)
  i.onpointerdown=()=>remember()
  i.oninput=()=>{o.value=obj[key]=+i.value;preview=false;draw();persist()}
}
function choices(obj,key,values){
  const r=row('wrap')
  for(const [k,v] of Object.entries(values))button(v,()=>change(()=>obj[key]=k),r,obj[key]===k?'on':'')
}
function add(t){doc.sel=doc.items.push(t)-1}
function fitTitle(t){
  const [w,h]=ratios[doc.ratio],ctx=canvas.getContext('2d')
  ctx.font='bold 100px sans-serif'
  t.size=Math.max(2,Math.min(t.size,Math.floor(9200*w/Math.min(w,h)/Math.max(1,ctx.measureText(t.text).width))))
  return t
}
function template(){
  change(()=>{
    const mark=layer('[가사해석]',.48,13);mark.color='#ff3546';mark.stroke=3
    add(mark);add(fitTitle(layer(doc.title||'곡 제목',.69,9)));tab=2
  })
}
function show(i){
  tab=i;panel.replaceChildren();$('article').scrollTop=0
  Array.from($('nav').children).forEach((b,k)=>b.className=i===k?'on':'')
  if(i===0){
    const r=row()
    button('＋ 사진 열기',()=>$('#photo').click(),r)
    button('앨범아트 검색',()=>show(1),r)
    const b=button('[가사해석]  ＋  곡 제목',template,panel,'card')
    node('small','빨간 문구와 흰색 제목을 두 레이어로 추가',b)
    node('p','사진을 교체해도 문구와 스타일은 유지돼. 글씨를 눌러 이동하고 빈 곳을 끌어 사진을 옮겨 봐.')
    button('새 작업 시작',()=>change(()=>doc=defaults()))
  }
  if(i===1)searchPanel()
  if(i===2)textPanel()
  if(i===3){
    choices(doc,'ratio',Object.fromEntries(Object.keys(ratios).map(k=>[k,k])))
    choices(doc,'mode',{'여백 흐림':'여백 흐림','채우기':'채우기','맞춤':'맞춤'})
    range('확대',doc,'zoom',30,350)
    const r=row()
    button('좌우 반전',()=>change(()=>doc.flip=!doc.flip),r)
    button('위치 초기화',()=>change(()=>Object.assign(doc,{x:0,y:0,zoom:100})),r)
    range('어둡게',doc,'shade',0,95);range('밝기',doc,'light',20,200)
    range('대비',doc,'contrast',0,200);range('채도',doc,'sat',0,220)
    button('보정 초기화',()=>change(()=>Object.assign(doc,{shade:0,light:100,sat:100,contrast:100})))
  }
  if(i===4){
    node('h3','레이어  ·  '+doc.items.length)
    doc.items.map((t,k)=>({t,k})).reverse().forEach(({t,k})=>{
      const r=row(),b=button(t.text.slice(0,16)||'빈 글씨',()=>{doc.sel=k;show(2);draw()},r,doc.sel===k?'on':'')
      b.style.cssText='flex:4;overflow:hidden;text-overflow:ellipsis'
      for(const d of [1,-1])button(d===1?'↑':'↓',()=>change(()=>{
        doc.items.splice(k,1);doc.items.splice(k+d,0,t);doc.sel=k+d
      }),r).disabled=!doc.items[k+d]
    })
    button('배경 사진 편집',()=>{doc.sel=-1;show(3);draw()})
  }
  if(i===5){
    node('h3','이미지 저장  ·  '+$('#size').textContent)
    const r=row()
    button('JPG  95%',()=>exportImage('jpg'),r,'primary');button('PNG  무손실',()=>exportImage('png'),r)
    node('p','갤러리 › Pictures › Pics에 새 파일로 저장돼. 선택 테두리는 결과에 포함되지 않아.')
  }
}
function textPanel(){
  const r=row()
  button('＋ 글씨',()=>{change(()=>add(layer('새 문구')));$('textarea').select()},r,'primary')
  button('가사해석 세트',template,r)
  button('＋ 폰트',()=>$('#fonts').click(),r)
  const t=select()
  if(!t){node('p','글씨를 추가하거나 캔버스에서 선택해 봐. TTF와 OTF 파일은 앱에 저장돼.');return}
  const input=node('textarea','');input.value=t.text;input.rows=2
  input.onfocus=remember
  input.oninput=()=>{t.text=input.value;preview=false;draw();persist()}
  const bar=row(),fonts=node('select','',bar)
  fonts.style.flex=2
  for(const name of Object.keys(fontMap))node('option',name,fonts).value=name
  fonts.value=t.font;fonts.onchange=()=>change(()=>t.font=fonts.value)
  button('굵게',()=>change(()=>t.bold=!t.bold),bar,t.bold?'on':'')
  button('중앙',()=>change(()=>t.x=.5),bar)
  range('크기',t,'size',1,55,.5)
  const colors=row()
  for(const [key,label] of [['color','글자색'],['outline','외곽선']]){
    const l=node('label',label,colors),color=node('input','',l);color.type='color';color.value=t[key]
    color.onclick=remember;color.oninput=()=>{t[key]=color.value;draw();persist()}
  }
  const swatches=row()
  for(const c of ['#ffffff','#080808','#ff304a','#ffbc28','#ccff64','#709aff','#dca1ff']){
    const b=button('',()=>change(()=>t.color=c),swatches);b.style.background=c;b.style.height='32px';b.ariaLabel=c
  }
  range('선 두께',t,'stroke',0,18)
  range('그림자',t,'shadow',0,20)
  range('배경 띠',t,'box',0,100)
  range('불투명도',t,'opacity',5,100)
  range('회전',t,'angle',-180,180)
  choices(t,'align',{left:'왼쪽',center:'가운데',right:'오른쪽'})
  const controls=row()
  button('복제',()=>change(()=>add({...t,y:Math.min(.95,t.y+.1)})),controls)
  button('삭제',()=>change(()=>{doc.items.splice(doc.sel,1);doc.sel=doc.items.length-1}),controls)
}
async function register(file){
  const family='custom'+(++seq)
  const face=new FontFace(family,await file.arrayBuffer())
  document.fonts.add(await face.load());fontMap[file.name]=family
}
let stored=[]
$('#fonts').onchange=async e=>{
  const list=Array.from(e.target.files);e.target.value=''
  let last,failed=0
  for(const file of list){
    try{
      if(!/\.(ttf|otf)$/i.test(file.name)||file.size>40e6)throw Error()
      await register(file)
      stored=stored.filter(f=>f.name!==file.name).concat(file)
      last=file.name
    }catch{failed++}
  }
  try{
    await storage('fonts',stored)
    if(last&&select())change(()=>select().font=last)
    toast('폰트 '+(list.length-failed)+'개 저장'+(failed?' · 실패 '+failed+'개 (TTF/OTF 40MB 이하)':''))
  }catch{toast('폰트 저장 실패 · 남은 용량 확인')}
}
function imageFrom(src){
  return new Promise((ok,fail)=>{const img=new Image();img.onload=()=>ok(img);img.onerror=fail;img.src=src})
}
async function place(src,title='',artist=''){
  const img=await imageFrom(src)
  const z=Math.min(1,2560/Math.max(img.width,img.height))
  if(z<1||src.startsWith('blob:')){
    const c=document.createElement('canvas');c.width=img.width*z;c.height=img.height*z
    c.getContext('2d').drawImage(img,0,0,c.width,c.height)
    src=c.toDataURL('image/jpeg',.96)
  }
  const photo=await imageFrom(src)
  change(()=>{
    photos.set(src,photo)
    Object.assign(doc,{src,title,artist,x:0,y:0,zoom:100,sel:-1})
    tab=0
  })
}
$('#photo').onchange=async e=>{
  const f=e.target.files[0];if(!f)return
  e.target.value=''
  const url=URL.createObjectURL(f)
  try{await place(url)}catch{toast('사진을 열지 못했어. JPG 또는 PNG로 시도해 봐.')}finally{URL.revokeObjectURL(url)}
}
function searchPanel(){
  const bar=row()
  for(const [key,name] of [['song','곡'],['album','앨범']])button(name,()=>{
    entity=key;results=[];status='';searchId++;show(1)
    if(query.trim())search()
  },bar,key===entity?'on':'')
  const r=row(),q=node('input','',r)
  q.type='search';q.placeholder='가수, 곡 또는 앨범 이름';q.value=query;q.style.flex=4
  q.oninput=()=>query=q.value;q.onkeydown=e=>{if(e.key==='Enter')search()}
  button('검색',search,r,'primary')
  node('p',status||'iTunes 미국 · 커버를 누르면 배경으로 적용돼. 사용할 권한이 있는 이미지를 선택해 줘.')
  const grid=node('div','');grid.id='results'
  for(const item of results){
    const b=button('',async()=>{
      const id=++searchId
      toast('큰 이미지 불러오는 중…')
      try{
        const src=await native('art',item.art)
        if(id!==searchId||tab!==1)return
        await place(src,item.title,item.artist);toast('가사해석 세트를 누르면 제목이 들어가.')
      }catch{toast('커버를 열지 못했어. 다른 결과를 선택해 봐.')}
    },grid)
    const img=node('img','',b)
    if(item.thumb)img.src=item.thumb
    else native('thumb',item.art).then(src=>img.src=item.thumb=src).catch(()=>img.alt='표지 없음')
    node('b',item.title,b);node('small',item.artist,b)
  }
}
async function search(){
  if(!query.trim())return toast('검색어를 입력해 줘.')
  const id=++searchId
  status='검색 중…';results=[];show(1)
  try{
    const list=JSON.parse(await native(entity,query.trim()))
    if(id!==searchId)return
    results=list;status=list.length?'':'검색 결과가 없어. 다른 이름으로 검색해 봐.'
  }catch{if(id!==searchId)return;status='검색 실패 · 인터넷 연결을 확인하고 다시 시도해 줘.'}
  if(tab===1)show(1)
}
async function exportImage(fmt){
  if(!doc.src&&!doc.items.length)return toast('사진이나 글씨를 먼저 추가해 줘.')
  try{
    const c=document.createElement('canvas')
    render(c,...ratios[doc.ratio],false)
    const data=c.toDataURL(fmt==='jpg'?'image/jpeg':'image/png',.95)
    await native(fmt,data.split(',')[1])
    toast('갤러리 › Pics에 저장했어.')
  }catch{toast('저장 실패 · 기기 저장 공간을 확인해 줘.')}
}
window.back=()=>{
  if(preview){preview=false;draw();return true}
  if(tab){show(0);return true}
  saveDraft();return false
}
async function start(){
  document.body.inert=true
  try{
    db=await new Promise((ok,fail)=>{
      const req=indexedDB.open('pics',1)
      req.onupgradeneeded=()=>req.result.createObjectStore('local')
      req.onsuccess=()=>ok(req.result);req.onerror=fail
    })
    stored=await storage('fonts')||[]
    for(const f of stored)try{await register(f)}catch{toast('일부 폰트 복원 실패')}
    const draft=await storage('draft')
    if(draft){
      if(draft.src)photos.set(draft.src,await imageFrom(draft.src))
      doc=draft
    }
  }catch{toast('이전 작업을 복원하지 못했어.')}
  document.body.inert=false
  ;['시작','검색','글씨','사진','레이어'].forEach((label,i)=>button(label,()=>show(i),$('nav')))
  show(0);draw()
}
start()

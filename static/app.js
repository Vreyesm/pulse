'use strict';
const $=id=>document.getElementById(id), set=(id,value)=>$(id).textContent=value;
const colors={cpu:'#c4f480',memory:'#ad98ee',rx:'#78c8ed',tx:'#ad98ee'};
let data=null,range=300,paused=false;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function bytes(n){if(n==null)return '—';if(n===0)return '0 B';const units=['B','KiB','MiB','GiB','TiB'];const i=Math.min(4,Math.max(0,Math.floor(Math.log(n)/Math.log(1024))));return `${(n/1024**i).toLocaleString('es-CL',{maximumFractionDigits:i>1?1:0})} ${units[i]}`;}
const rate=n=>n==null?'—':bytes(n)+'/s';
const pct=n=>n.toLocaleString('es-CL',{minimumFractionDigits:1,maximumFractionDigits:1})+'%';
const clock=t=>new Date(t*1000).toLocaleTimeString('es-CL',{hour:'2-digit',minute:'2-digit',hour12:false});
function chart(id,series,max=100,grid=false,windowSeconds=range){
 const canvas=$(id),r=canvas.getBoundingClientRect(),dpr=window.devicePixelRatio||1;
 if(!r.width||!r.height)return;
 canvas.width=Math.round(r.width*dpr);canvas.height=Math.round(r.height*dpr);
 const ctx=canvas.getContext('2d');ctx.scale(dpr,dpr);const w=r.width,h=r.height;
 if(grid){ctx.strokeStyle=getComputedStyle(document.documentElement).getPropertyValue('--line')||'#2a3037';ctx.lineWidth=1;ctx.setLineDash([3,5]);for(let i=0;i<=4;i++){const y=1+(h-2)*i/4;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}ctx.setLineDash([]);}
 if(!data)return;
 const end=data.current.timestamp,start=end-windowSeconds,points=data.history.filter(p=>p.timestamp>=start);
 if(!max)max=Math.max(1024,...points.flatMap(p=>series.map(key=>p[key]||0)))*1.2;
 for(const key of series){const coords=points.filter(p=>p[key]!=null).map(p=>[Math.max(0,(p.timestamp-start)/windowSeconds*w),h-2-Math.min(max,p[key])/max*(h-4)]);if(!coords.length)continue;
 const color=colors[key];ctx.beginPath();coords.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.strokeStyle=color;ctx.lineWidth=1.8;ctx.lineJoin='round';ctx.stroke();
 const last=coords.at(-1);ctx.lineTo(last[0],h);ctx.lineTo(coords[0][0],h);ctx.closePath();const fill=ctx.createLinearGradient(0,0,0,h);fill.addColorStop(0,color+'28');fill.addColorStop(1,color+'00');ctx.fillStyle=fill;ctx.fill();ctx.beginPath();ctx.arc(last[0]-1,last[1],2.4,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();
 }
}
function draw(){if(!data)return;drawDockerHistory();chart('activity-chart',['cpu','memory'],100,true);chart('cpu-mini',['cpu'],100,false,60);chart('ram-mini',['memory'],100,false,60);chart('network-chart',['rx','tx'],0,true);const end=data.current.timestamp;$('chart-times').innerHTML=Array.from({length:5},(_,i)=>`<span>${clock(end-range+range*i/4)}</span>`).join('');const span=Math.max(0,end-data.history[0].timestamp);set('history-note',`${Math.floor(span/60)} min ${Math.floor(span%60)} s de historial`);}
function renderProcesses(){if(!data)return;const query=$('process-search').value.toLowerCase(),sort=$('process-sort').value;const rows=data.current.processes.filter(p=>`${p.name} ${p.pid} ${p.user}`.toLowerCase().includes(query)).sort((a,b)=>sort==='pid'?a.pid-b.pid:b[sort]-a[sort]||a.pid-b.pid);$('process-rows').innerHTML=rows.slice(0,100).map(p=>`<tr><td><span class="process-name" title="${esc(p.name)}">${esc(p.name)}</span><small>${p.pid} · ${esc(p.user)}</small></td><td>${pct(p.cpu)}</td><td>${bytes(p.memory)}</td></tr>`).join('')||'<tr><td colspan="3">Sin resultados</td></tr>';set('process-footer',`${Math.min(rows.length,100)} de ${rows.length} procesos${rows.length>100?' · primeros 100':''}`);}
function render(){const m=data.current;set('side-host',m.hostname);set('machine-info',`${m.hostname} · ${m.os} · ${m.threads} hilos`);set('cpu-value',pct(m.cpu));set('cpu-detail',`${m.cores??'—'} núcleos · ${m.threads} hilos lógicos`);$('ram-value').innerHTML=`${esc(bytes(m.memory.used))}`;set('ram-detail',`${pct(m.memory.percent)} de ${bytes(m.memory.total)}`);const disk=m.disks.find(d=>d.mount==='/')||m.disks[0];set('disk-value',disk?pct(disk.percent):'—');$('disk-bar').style.width=(disk?.percent||0)+'%';set('disk-detail',disk?`${bytes(disk.free)} libres de ${bytes(disk.total)}`:'Sin discos disponibles');const days=Math.floor(m.uptime/86400),hours=Math.floor(m.uptime%86400/3600),minutes=Math.floor(m.uptime%3600/60);set('uptime-value',days?`${days}d ${hours}h`:`${hours}h ${minutes}m`);set('uptime-detail',`Desde ${new Date((m.timestamp-m.uptime)*1000).toLocaleDateString('es-CL')} · ${m.process_count} procesos`);set('legend-cpu',pct(m.cpu));set('legend-memory',pct(m.memory.percent));set('load',`Carga media ${m.load.map(x=>x.toFixed(2)).join(' / ')}`);set('rx',m.warming_up?'—':rate(m.interfaces.reduce((sum,i)=>sum+(i.rx||0),0)));set('tx',m.warming_up?'—':rate(m.interfaces.reduce((sum,i)=>sum+(i.tx||0),0)));
 $('interfaces').innerHTML=m.interfaces.map(i=>`<div class="interface"><strong><i class="dot ${i.up?'lime':''}"></i>${esc(i.name)}</strong><span>${esc(i.addresses.join(', ')||'Sin IPv4')} · ${i.up?'activa':'inactiva'}</span></div>`).join('');
 $('disks').innerHTML=m.disks.map(d=>`<div class="disk"><div class="disk-title"><span>${esc(d.mount)} <small>${esc(d.device)} · ${esc(d.fs)}</small></span><span>${pct(d.percent)}</span></div><div class="bar"><i style="width:${d.percent}%;background:${d.percent>90?'#eead7b':'#c4f480'}"></i></div><div class="disk-detail"><span>${bytes(d.used)} usados / ${bytes(d.total)}</span><span>${bytes(d.free)} libres</span></div></div>`).join('')||'<p>Sin discos disponibles</p>';
 set('disk-read',rate(m.disk_io.read));set('disk-write',rate(m.disk_io.write));set('swap',m.swap.total?`${bytes(m.swap.used)} / ${bytes(m.swap.total)}`:'No configurada');set('cpu-model',m.cpu_model);$('cores').innerHTML=m.per_cpu.map((v,i)=>`<div><div class="core-title"><span>CPU ${String(i).padStart(2,'0')}</span><b>${pct(v)}</b></div><div class="bar"><i style="width:${v}%;background:${v>85?'#eead7b':'#c4f480'}"></i></div></div>`).join('');$('temperatures').innerHTML=m.temperatures.length?m.temperatures.map(t=>`<span class="temperature">${esc(t.name)}<b style="color:${t.high&&t.value>=t.high?'#eead7b':'inherit'}">${t.value.toFixed(0)} °C</b></span>`).join(''):'El hardware no reporta temperaturas';set('process-count',m.process_count);renderIntegrations();renderProcesses();draw();set('sample-status',`Última muestra ${new Date(m.timestamp*1000).toLocaleTimeString('es-CL')} · cada 2 s`);
}
async function poll(){if(!paused){try{const response=await fetch('/api/metrics',{cache:'no-store',signal:AbortSignal.timeout(7000)});if(!response.ok)throw new Error('Sin muestra válida');const next=await response.json();if(!next.current||Date.now()/1000-next.current.timestamp>12)throw new Error('Métricas desactualizadas');if(!paused){data=next;render();$('error').hidden=true;set('connection','● En vivo');$('connection').classList.remove('offline');}}catch(e){if(!paused){set('connection','● Sin conexión');$('connection').classList.add('offline');$('error').hidden=false;set('error','No se puede actualizar el monitor. Se conservan las últimas métricas; reintentando automáticamente.');}}}setTimeout(poll,2000);}
$('pause').addEventListener('click',()=>{paused=!paused;set('pause',paused?'▶ Reanudar':'Ⅱ Pausar');set('connection',paused?'● En pausa':'● Reconectando');$('connection').classList.toggle('offline',paused);});document.querySelectorAll('[data-range]').forEach(button=>button.addEventListener('click',()=>{range=Number(button.dataset.range);document.querySelectorAll('[data-range]').forEach(b=>b.classList.toggle('selected',b===button));draw();}));$('process-search').addEventListener('input',renderProcesses);$('process-sort').addEventListener('change',renderProcesses);new ResizeObserver(draw).observe($('activity-chart'));setInterval(()=>set('clock',new Date().toLocaleTimeString('es-CL',{hour12:false})),1000);poll();

function relativeTime(timestamp){if(!timestamp)return 'Sin actividad registrada';const seconds=Math.max(0,Math.floor(Date.now()/1000-timestamp));if(seconds<60)return `hace ${seconds} s`;if(seconds<3600)return `hace ${Math.floor(seconds/60)} min`;if(seconds<86400)return `hace ${Math.floor(seconds/3600)} h`;return `hace ${Math.floor(seconds/86400)} días`;}
const number=n=>Number(n||0).toLocaleString('es-CL');
function renderIntegrations(){
 const d=data.current.docker||{status:'loading',containers:[]},containers=d.containers;
 set('docker-count',containers.length);
 const running=containers.filter(c=>c.state==='running');
 set('docker-summary',d.status==='ok'?`${running.length} en ejecución · ${containers.length-running.length} en otros estados · CPU total ${pct(running.reduce((sum,c)=>sum+(c.cpu||0),0))}`:'Métricas de Docker no disponibles');
 $('docker-notice').hidden=d.status==='ok';set('docker-notice',d.message||'Consultando Docker…');
 $('docker-rows').innerHTML=containers.map(c=>`<tr><td><span class="process-name" title="${esc(c.name)}">${esc(c.name)}</span><small title="${esc(c.image)}">${esc(c.image)}</small></td><td><span class="badge ${c.state==='running'?'healthy':'neutral'}">${esc(c.state)}</span><small>${esc(c.detail)}</small></td><td>${c.cpu==null?'—':pct(c.cpu)}</td><td>${esc(c.memory||'—')}<small>${c.memory_percent==null?'Sin estadísticas':pct(c.memory_percent)+' del límite'}</small></td></tr>`).join('')||(d.status==='ok'?'<tr><td colspan="4">No hay contenedores en este motor Docker.</td></tr>':'');
 set('docker-footer',d.timestamp?`Última consulta ${new Date(d.timestamp*1000).toLocaleTimeString('es-CL')} · solo lectura`:'Se reintenta automáticamente · el resto del monitor sigue actualizándose');
 const agents=data.current.agents||{processes:[],hermes:{status:'unavailable',sessions:[]}},processes=agents.processes;
 set('agent-count',processes.length);
 $('agent-cards').innerHTML=['Hermes','Codex'].map(kind=>{const rows=processes.filter(p=>p.agent===kind);return `<article class="agent-card"><div class="agent-title"><h3>${kind}</h3><span class="badge ${rows.length?'healthy':'neutral'}">${rows.length?'En ejecución':'No detectado'}</span></div><div class="agent-resources"><span>CPU <b>${pct(rows.reduce((n,p)=>n+p.cpu,0))}</b></span><span>RAM <b>${bytes(rows.reduce((n,p)=>n+p.memory,0))}</b></span></div><div class="agent-processes">${rows.map(p=>`<div><span>${esc(p.name)} <small>PID ${p.pid}</small></span><span>${pct(p.cpu)} · ${bytes(p.memory)}<small>${esc(p.status)} · iniciado ${relativeTime(p.started_at)}</small></span></div>`).join('')||'<p>No se encontraron procesos identificables.</p>'}</div></article>`;}).join('');
 const h=agents.hermes;
 set('hermes-heartbeat',h.heartbeat_age==null?'Heartbeat no disponible':h.heartbeat_age<60?`Heartbeat ${Math.floor(h.heartbeat_age)} s`:`Heartbeat antiguo · ${Math.floor(h.heartbeat_age/60)} min`);$('hermes-heartbeat').classList.toggle('healthy',h.heartbeat_age!=null&&h.heartbeat_age<60);
 $('hermes-summary').innerHTML=h.status==='ok'?[['Sesiones totales',number(h.total)],['Actividad en 24 h',number(h.recent)],['Turnos con lease vigente',h.active_turns==null?'—':number(h.active_turns)],['Tokens entrada / salida',`${number(h.input_tokens)} / ${number(h.output_tokens)}`],['Llamadas a herramientas',number(h.tool_calls)]].map(([label,value])=>`<div><span>${label}</span><strong>${value}</strong></div>`).join(''):`<p>${esc(h.message||'Estado de Hermes no disponible')}</p>`;
 $('hermes-sessions').innerHTML=(h.sessions||[]).map(s=>`<tr><td><span class="process-name" title="${esc(s.model||'—')}">${esc(s.model||'—')}</span><small>${relativeTime(s.last_activity_at||s.started_at)} · ${s.ended_at?'cerrada':'sin cierre registrado'}</small></td><td>${number(s.message_count)}</td><td>${number(s.tool_call_count)}</td><td>${number(s.input_tokens)} / ${number(s.output_tokens)}</td></tr>`).join('')||'<tr><td colspan="4">No hay sesiones disponibles.</td></tr>';
}
function syncPreferences(){const light=document.documentElement.dataset.theme==='light';set('theme-toggle',light?'☾':'☀');$('theme-toggle').setAttribute('aria-label',light?'Activar tema oscuro':'Activar tema claro');const hidden=document.documentElement.classList.contains('nav-hidden');$('nav-toggle').setAttribute('aria-expanded',String(!hidden));$('nav-toggle').setAttribute('aria-label',hidden?'Mostrar navegación':'Ocultar navegación');$('sidebar').inert=hidden;Object.assign(colors,light?{cpu:'#548720',memory:'#7852c5',rx:'#1684b3',tx:'#7852c5'}:{cpu:'#c4f480',memory:'#ad98ee',rx:'#78c8ed',tx:'#ad98ee'});draw();}
$('theme-toggle').addEventListener('click',()=>{const theme=document.documentElement.dataset.theme==='light'?'dark':'light';document.documentElement.dataset.theme=theme;savePreference('pulse-theme',theme);syncPreferences();});
$('nav-toggle').addEventListener('click',()=>{const hidden=document.documentElement.classList.toggle('nav-hidden');savePreference('pulse-nav',hidden?'hidden':'shown');syncPreferences();});
syncPreferences();

let dockerRange=300,dockerCardSignature='';
function drawDockerHistory(){
 if(!data)return;
 const d=data.current.docker||{containers:[]},containers=d.containers||[],history=d.history||{};
 const signature=JSON.stringify(containers.map(c=>[c.id,c.name]));
 if(signature!==dockerCardSignature){
  dockerCardSignature=signature;
  $('docker-history').innerHTML=containers.map((c,i)=>`<article class="docker-history-card"><div class="docker-history-title"><h3>${esc(c.name)}</h3><span id="dc-state-${i}" class="badge"></span></div><div class="container-chart-title"><span><i class="dot lime"></i> CPU</span><strong id="dc-cpu-${i}">—</strong></div><div class="container-chart"><span id="dc-cpu-max-${i}" class="container-axis"></span><span class="container-zero">0%</span><canvas id="dc-cpu-chart-${i}" role="img" aria-label="Historial de CPU de ${esc(c.name)}"></canvas></div><div class="container-chart-title"><span><i class="dot purple"></i> Memoria utilizada</span><strong id="dc-memory-${i}">—</strong></div><div class="container-chart"><span id="dc-memory-max-${i}" class="container-axis"></span><span class="container-zero">0 B</span><canvas id="dc-memory-chart-${i}" role="img" aria-label="Historial de memoria de ${esc(c.name)}"></canvas></div><div class="container-times" id="dc-times-${i}"></div><p class="container-history-note" id="dc-note-${i}"></p></article>`).join('')||'<p class="container-history-note">Los gráficos aparecerán cuando haya contenedores disponibles.</p>';
 }
 const end=data.current.timestamp,start=end-dockerRange;
 containers.forEach((c,i)=>{
  const points=(history[c.id]||[]).filter(p=>p.timestamp>=start);
  const cpuMax=Math.max(1,Math.ceil(Math.max(0,...points.map(p=>p.cpu||0))*1.15));
  const memoryMax=Math.max(1024,...points.map(p=>p.memory||0))*1.15;
  const latest=(history[c.id]||[]).at(-1);
  set(`dc-state-${i}`,c.state);$(`dc-state-${i}`).classList.toggle('healthy',c.state==='running');
  set(`dc-cpu-${i}`,c.cpu==null?'—':pct(c.cpu));set(`dc-memory-${i}`,latest?.memory==null?'—':bytes(latest.memory));
  set(`dc-cpu-max-${i}`,Math.round(cpuMax)+'%');set(`dc-memory-max-${i}`,bytes(memoryMax));
  dockerLine(`dc-cpu-chart-${i}`,points,'cpu',start,end,cpuMax);
  dockerLine(`dc-memory-chart-${i}`,points,'memory',start,end,memoryMax);
  $(`dc-times-${i}`).innerHTML=[start,start+dockerRange/2,end].map(t=>`<span>${clock(t)}</span>`).join('');
  const valid=points.filter(p=>p.cpu!=null||p.memory!=null).length;
  set(`dc-note-${i}`,valid<2?'Recopilando muestras reales para el historial…':`${valid} muestras en este rango · pasa el cursor sobre un gráfico para ver el detalle${c.state==='running'?'':' · sin consumo medido mientras está detenido'}`);
 });
}
function dockerLine(id,points,key,start,end,max){
 const canvas=$(id),rect=canvas.getBoundingClientRect(),dpr=devicePixelRatio||1;
 if(!rect.width||!rect.height)return;
 canvas.width=Math.round(rect.width*dpr);canvas.height=Math.round(rect.height*dpr);
 const ctx=canvas.getContext('2d');ctx.scale(dpr,dpr);const w=rect.width,h=rect.height;
 ctx.strokeStyle=getComputedStyle(document.documentElement).getPropertyValue('--line');ctx.lineWidth=1;ctx.setLineDash([3,5]);
 for(let i=0;i<3;i++){const y=2+i*(h-4)/2;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}ctx.setLineDash([]);
 const color=colors[key];let segment=[],segments=[],previous=null;
 for(const point of points){if(point[key]==null||(previous!=null&&point.timestamp-previous>20)){if(segment.length)segments.push(segment);segment=[];}if(point[key]!=null)segment.push([(point.timestamp-start)/(end-start)*w,h-2-point[key]/max*(h-4)]);previous=point.timestamp;}
 if(segment.length)segments.push(segment);
 for(const coordinates of segments){ctx.beginPath();coordinates.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.strokeStyle=color;ctx.lineWidth=2;ctx.lineJoin='round';ctx.stroke();const last=coordinates.at(-1);ctx.lineTo(last[0],h);ctx.lineTo(coordinates[0][0],h);ctx.closePath();const fill=ctx.createLinearGradient(0,0,0,h);fill.addColorStop(0,color+'30');fill.addColorStop(1,color+'00');ctx.fillStyle=fill;ctx.fill();ctx.beginPath();ctx.arc(last[0],last[1],2.5,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();}
 canvas.onmousemove=event=>{const t=start+Math.max(0,Math.min(1,(event.clientX-canvas.getBoundingClientRect().left)/w))*(end-start);const closest=points.reduce((best,p)=>!best||Math.abs(p.timestamp-t)<Math.abs(best.timestamp-t)?p:best,null);canvas.title=closest&&Math.abs(closest.timestamp-t)<15?`${new Date(closest.timestamp*1000).toLocaleTimeString('es-CL')} · ${key==='cpu'?'CPU':'Memoria'}: ${closest[key]==null?'sin datos':key==='cpu'?pct(closest[key]):bytes(closest[key])}`:'Sin muestras en este momento';};
}
document.querySelectorAll('[data-docker-range]').forEach(button=>button.addEventListener('click',()=>{dockerRange=Number(button.dataset.dockerRange);document.querySelectorAll('[data-docker-range]').forEach(b=>b.classList.toggle('selected',b===button));drawDockerHistory();}));

const navigationSections=Array.from(document.querySelectorAll('.nav'),link=>({link,section:$(link.hash.slice(1))}));
function syncNavigation(){
 const root=document.documentElement;
 const offset=parseFloat(getComputedStyle(root).scrollPaddingTop)||0;
 let active=navigationSections[0];
 for(const entry of navigationSections){
  if(entry.section.getBoundingClientRect().top<=offset+1)active=entry;
 }
 const maxScroll=root.scrollHeight-root.clientHeight;
 if(maxScroll>0&&window.scrollY>=maxScroll-1)active=navigationSections.at(-1);
 for(const entry of navigationSections){
  const selected=entry===active;
  entry.link.classList.toggle('active',selected);
  if(selected)entry.link.setAttribute('aria-current','location');
  else entry.link.removeAttribute('aria-current');
 }
}
window.addEventListener('scroll',syncNavigation,{passive:true});
window.addEventListener('resize',syncNavigation);
const navigationObserver=new ResizeObserver(syncNavigation);
for(const {section} of navigationSections)navigationObserver.observe(section);
syncNavigation();

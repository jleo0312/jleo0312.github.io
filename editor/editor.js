(function(){
'use strict';
const M=window.PortfolioModel,defaults=window.PortfolioDefaults,$=s=>document.querySelector(s),clone=M.clone;
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const REPO='jleo0312/jleo0312.github.io',API='https://api.github.com/repos/'+REPO;
const phone=matchMedia('(max-width:800px) and (pointer:coarse)');
let data,baseData,baseSha='',key='home',selected='',mode='section',imagePath='',textPath='',objectEditing=false,objectSnapshot=null,objectChanged=false,token='',dirty=false,ready=false,device=phone.matches?390:1200,saving=false,history=[],future=[],assets=new Map(),pendingUpload='',pendingMotionPath='',pendingMotion='',mediaTarget='',mediaTargetMotionPath='',newKind='page',draftRecord=null,draftTimer,previewTimer,fieldEditing=false,resizeEditing=false,inlineEditing=false,previewLoadTimer;
const get=(path,fallback='')=>{const value=path.split('.').reduce((o,k)=>o?.[k],data);return value??fallback;};
function set(path,value){const parts=path.split('.');if(parts.some(p=>['__proto__','prototype','constructor'].includes(p)))throw new Error('Invalid field.');let at=data;parts.forEach((p,i)=>{if(i===parts.length-1)at[p]=value;else{if(!at[p]||typeof at[p]!=='object')at[p]=/^\d+$/.test(parts[i+1])?[]:{};at=at[p];if(['heroImage','portraitImage','imageStyle','thumbnailStyle','videoStyle','previewStyle'].includes(p))at.enabled=true;}});if(/^projects\.\d+\.(gallerySection|projectGallery)$/.test(path))M.ensureFutureGallery(data);}
function status(text){$('#status').textContent=text;}
const HISTORY_LIMIT=200;
let draftReady=false,draftVersion=0,draftSavedVersion=0,draftSavingVersion=-1,draftSavedTime=0,draftError='',draftMissingAssets=[],draftWritePromise=null,latestRemote=null,inlineChanged=false,resizeChanged=false;
function mark(refresh=true){dirty=true;status('Draft changes · not published');queueDraft();clearTimeout(previewTimer);if(refresh&&!objectEditing)previewTimer=setTimeout(preview,120);updateUndo();}
function captureEdit(label=''){
 return {data:clone(data),key,selected,mode,imagePath,textPath,time:Date.now(),label:label||'Before editing '+(M.pageInfo(data,key)?.title||'your portfolio')};
}
function restoreEdit(record){
 const source=record.data||record;data=M.upgrade(source);key=M.pageInfo(data,record.key||key)?.key||'home';selected=record.selected||'';mode=['section','page','site'].includes(record.mode)?record.mode:'section';imagePath=source.futureProjectsRepairVersion===1?record.imagePath||'':'';textPath=source.futureProjectsRepairVersion===1?record.textPath||'':'';fieldEditing=inlineEditing=objectEditing=resizeEditing=false;
}
function remember(label=''){history.push(captureEdit(label));if(history.length>HISTORY_LIMIT)history.shift();future=[];updateUndo();}
function updateUndo(){$('#undo').disabled=!history.length;$('#redo').disabled=!future.length;}
function mutate(fn){remember();fn();mark();renderAll();}
function sectionList(){
 const project=M.pageInfo(data,key)?.project,previous=project?.sections;
 const sections=M.sections(data,key,true);
 // An older saved selection can point one row too early after splitting.
 if(previous&&previous!==sections&&project.useSections){
  const base='projects.'+data.projects.indexOf(project)+'.sections.';
  const remap=path=>{
   if(!path?.startsWith(base))return path;
   const suffix=path.slice(base.length),old=previous[Number(suffix.split('.')[0])];
   const index=old?sections.findIndex(s=>s.id===old.id):-1;
   return index<0?'':base+index+suffix.slice(suffix.indexOf('.'));
  };
  imagePath=remap(imagePath);textPath=remap(textPath);
 }
 return sections;
}
function section(){return sectionList().find(s=>s.id===selected);}
function sectionLabel(s){return s.type==='mediaPair'&&s.autoBalance?'Balanced media grid':s.type==='galleryGrid'?(s.projectSection==='future'?'Future projects':'Main gallery'):s.type==='mediaPair'&&[2,3].includes(s.items?.length)?(s.items.length===2?'Double media + text':'Triple media + text'):M.types[s.type]||'Section';}
let menuSection='',layoutSection='',layoutPage='';
function closeSectionMenu(restoreFocus=false){$('#section-menu').hidden=true;if(restoreFocus)outlineButton(menuSection)?.focus();}
function outlineButton(id){return [...$('#sections').querySelectorAll('[data-select]')].find(button=>button.dataset.select===id);}
function showSectionMenu(id,x,y){
 selectSection(id);menuSection=id;const menu=$('#section-menu'),canChange=M.layoutOptions(section()).length>1;
 $('#menu-layout').disabled=!canChange;$('#menu-layout').title=canChange?'Choose a preset layout':'This section uses the page’s built-in layout. Use Edit section for its controls.';
 menu.hidden=false;menu.style.left=Math.max(4,Math.min(x,innerWidth-menu.offsetWidth-4))+'px';menu.style.top=Math.max(4,Math.min(y,innerHeight-menu.offsetHeight-4))+'px';
 (canChange?$('#menu-layout'):$('#menu-controls')).focus();
}
function openLayout(id){
 closeSectionMenu();selectSection(id);const s=section(),options=M.layoutOptions(s);if(options.length<2)return;
 layoutSection=id;layoutPage=key;$('#layout-current').textContent='Current layout: '+sectionLabel(s);
 $('#layout-preset').innerHTML=options.map(([value,label])=>`<option value="${value}">${escape(label)}</option>`).join('');$('#layout-preset').value=M.layoutType(s);
 if(!$('#layout-preset').value){
  const prompt=new Option('Choose a layout','',true,true);prompt.disabled=true;prompt.hidden=true;
  $('#layout-preset').prepend(prompt);$('#layout-preset').value='';
 }
 updateLayoutWarning();$('#layout-dialog').showModal();$('#layout-preset').focus();
}
function updateLayoutWarning(){
 const s=M.sections(data,layoutPage).find(value=>value.id===layoutSection);if(!s)return;
 const target=$('#layout-preset').value,warning=$('#layout-warning');
 if(!target){warning.hidden=true;$('#apply-layout').disabled=true;return;}
 const plan=M.layoutPlan(s,target);
 warning.hidden=!plan.overflow.length;
 warning.textContent=plan.overflow.length?`You have ${plan.count} ${plan.kind}${plan.count===1?'':'s'} in this section. This layout holds ${plan.slots}. The extra ${plan.overflow.length===1?plan.kind:plan.kind+'s'} will move to ${plan.overflow.length===1?'a new section':'new sections'} below.`:'';
 $('#apply-layout').disabled=target===M.layoutType(s);
}
function sectionPath(){const info=M.pageInfo(data,key),i=sectionList().findIndex(s=>s.id===selected);return info.project?`projects.${data.projects.indexOf(info.project)}.sections.${i}`:info.page?`pages.${data.pages.indexOf(info.page)}.sections.${i}`:`pageLayouts.${key}.sections.${i}`;}
function url(path){return assets.get(path)?.url||path||'';}
function plainField(label,path,type='text',fallback='',hint=''){
 const value=get(path,fallback),attr=`data-path="${escape(path)}"`;
 if(type==='checkbox')return `<label class="field checkbox"><input type="checkbox" ${attr} ${value?'checked':''}>${escape(label)}</label>`;
 return `<label class="field">${escape(label)}${type==='textarea'?`<textarea ${attr}>${escape(value)}</textarea>`:`<input type="${type}" ${attr} value="${escape(value)}">`}${hint?`<small>${escape(hint)}</small>`:''}</label>`;
}
function select(label,path,values,fallback){const value=get(path,fallback);return `<label class="field">${escape(label)}<select data-path="${escape(path)}"${path.endsWith('.rotation')?' data-number="true"':''}>${values.map(item=>{const [k,name]=Array.isArray(item)?item:[item,item];return `<option value="${escape(k)}" ${String(k)===String(value)?'selected':''}>${escape(name)}</option>`;}).join('')}</select></label>`;}
function range(label,path,min,max,fallback,unit=''){const value=get(path,fallback);return `<label class="field"><span class="range-label">${escape(label)}<output>${value===0&&path.endsWith('.height')?'Auto':escape(value)+unit}</output></span><input type="range" min="${min}" max="${max}" step="1" data-path="${escape(path)}" data-number="true" data-unit="${unit}" value="${escape(value)}"></label>`;}
function mediaField(label,path,type='image',fallback='',clearLabel='Clear',motionPath=''){const value=get(path,fallback);return `<div class="media-field">${type==='image'&&value?`<img src="${escape(url(value))}" alt="${escape(label)}">`:''}${plainField(label,path,'text',fallback,type==='video'?'Video / GIF files up to 30 MB. You can also paste a video address.':'Photo files up to 30 MB. You can also paste an image address.')}<div class="button-row"><button data-upload="${escape(path)}" data-media-type="${type}" data-video-motion="${escape(motionPath)}">Upload ${type}</button><button data-library="${escape(path)}" data-media-type="${type}" data-video-motion="${escape(motionPath)}">Choose existing</button><button data-clear="${escape(path)}" ${clearLabel==='Remove thumbnail'&&!value?'disabled':''}>${clearLabel}</button></div></div>`;}
function mediaControls(path){const media=M.mediaPaths(data,path),hasThumbnail=!!get(media.imageSrcPath,media.fallbackImage),hasVideo=!!get(media.videoSrcPath);return `<details open><summary>Photo, video or GIF</summary>${mediaField('Photo / thumbnail',media.imageSrcPath,'image',media.fallbackImage,'Remove thumbnail')}<p class="help">${hasThumbnail?'A custom photo is used as the thumbnail. Remove it to use the video’s first frame.':hasVideo?'Using the video’s first frame as the thumbnail. Add a photo to override it.':'Videos use their first frame as the thumbnail unless you add a photo.'}</p>${mediaField('Video / GIF',media.videoSrcPath,'video','','Clear',media.motionPath)}${select('Media type',media.motionPath,[['still','Photo'],['controls','Video player'],['loop','GIF / animated video'],['hover','Hover preview']],hasVideo?media.defaultMotion:'still')}<p class="help">Video player shows playback controls. GIF / animated video loops automatically; Hover preview plays when pointed at. Select Crop video in the canvas toolbar to reframe it.</p></details>`;}
function imageControls(path,{caption=true,position=false}={}){
 return `<details open><summary>Image size and position</summary><div class="presets">${[['Small',40],['Medium',65],['Large',85],['Full width',100]].map(([label,value])=>`<button data-preset="${escape(path)}.width" data-value="${value}">${label}</button>`).join('')}</div>${range('Width',path+'.width',10,100,100,'%')}${range('Height',path+'.height',0,1200,0,' px')}${select('Photo rotation',path+'.rotation',[[0,'Original'],[90,'90° clockwise'],[180,'180°'],[270,'90° counterclockwise']],0)}${select('Aspect ratio',path+'.aspect',[['auto','Original proportions'],['square','Square'],['portrait','Portrait · 4:5'],['tall','Portrait · 3:4'],['landscape','Landscape · 4:3'],['wide','Wide · 16:9']],'auto')}${select('Image alignment',path+'.align',[['left','Left'],['center','Center'],['right','Right']],'center')}${position?select('Photo position',path+'.position',[['above','Photo above text'],['below','Photo below text'],['left','Photo left'],['right','Photo right']],'above'):''}${select('Fit',path+'.fit',[['contain','Show whole photo'],['cover','Fill and crop']],'contain')}${range('Crop focus · horizontal',path+'.focalX',0,100,50,'%')}${range('Crop focus · vertical',path+'.focalY',0,100,50,'%')}${range('Space around image',path+'.margin',0,120,0,' px')}${range('Padding inside frame',path+'.padding',0,80,0,' px')}</details>${caption?`<details><summary>Caption</summary>${plainField('Caption',path+'.caption','textarea')}${captionControls(path)}</details>`:''}`;
}
function captionControls(path,visibility=path+'.showCaption'){return `${plainField('Show caption',visibility,'checkbox',true)}${select('Caption position',path+'.captionPosition',[['below','Below photo'],['above','Above photo']],'below')}${select('Caption alignment',path+'.captionAlignment',[['left','Left'],['center','Center'],['right','Right']],'left')}`;}
function hasTextPanel(s){return s&&['text','heading','photoText','projectPhoto','projectThumbnail','mediaPair','videoText','video'].includes(s.type);}
function panelControls(s,path){
 if(!hasTextPanel(s))return '';
 const p=path+'.panelStyle',plain=s.type==='heading'||s.id==='more-projects';
 return `<details open data-background-controls><summary>Background and shape</summary>${plainField('Background color',p+'.color','color','#f3f1ec')}${plainField('Transparent background',p+'.transparent','checkbox',plain)}${plainField('Text color',p+'.textColor','color','#3f3f43')}${select('Background shape',p+'.shape',[['square','Rectangle'],['rounded','Rounded rectangle'],['pill','Pill / oval'],['custom','Custom corners']],plain?'square':'rounded')}${range('Custom corner radius',p+'.radius',0,120,16,' px')}<p class="help">Custom corner radius applies when Custom corners is selected.</p>${range('Padding inside background',p+'.padding',0,120,plain?0:32,' px')}<button data-reset-panel>Reset background</button></details>`;
}
function layoutControls(path,photo=true){return `<details open><summary>Section layout</summary>${photo?`${select('Photo placement',path+'.imagePosition',[['left','Photo left / text right'],['right','Photo right / text left'],['above','Photo above text'],['below','Photo below text']],'left')}${range('Photo column size',path+'.imageWidth',10,90,56,'%')}${range('Text column size',path+'.textWidth',10,90,44,'%')}`:''}${select('Content width',path+'.contentWidth',[['default','Default'],['narrow','Narrow'],['wide','Wide'],['full','Full width']],'default')}${select('Vertical alignment',path+'.alignment',[['start','Top'],['center','Center'],['end','Bottom']],'center')}${select('Text alignment',path+'.textAlign',[['left','Left'],['center','Center'],['right','Right']],'left')}${select('Text size',path+'.textSize',[['small','Small'],['normal','Medium'],['large','Large']],'normal')}${range('Gap between photo and text',path+'.gap',0,100,46,' px')}${range('Space above section',path+'.spacingTop',0,200,0,' px')}${range('Space below section',path+'.spacingBottom',0,200,0,' px')}${plainField('Show section',path+'.visible','checkbox',true)}</details>`;}
function projectFields(project){const p=`projects.${data.projects.indexOf(project)}`;return `${select('Visibility',p+'.publicationStatus',[['draft','Draft · keep in editor'],['public','Public · include when publishing']],M.isProjectPublic(project)?'public':'draft')}<p class="help">Draft projects and their new uploads stay in this browser when you Publish. Download changes includes them in your backup.</p>${plainField('Project title',p+'.title')}<label class="field">Homepage phrase<input type="text" data-path="${p}.buildPhrase" value="${escape(project.buildPhrase||'')}" placeholder="${escape(window.defaultBuildPhrase?.(project)||project.title)}"><small>Complete “I like to build …” with a short phrase like “camera mounts”. Leave blank to use the suggested words.</small></label>${plainField('Include in homepage rotation',p+'.showBuildPhrase','checkbox',true)}<p class="help">Automatic homepage phrases follow public main gallery projects. Custom phrases can be set in Homepage scrolling text.</p>${plainField('Project address',p+'.slug','text','','Lowercase letters, numbers and dashes. Changing this also changes its link.')}${plainField('Description',p+'.description','textarea')}${select('Project gallery',p+'.projectGallery',[['personal','Personal projects'],['professional','Professional projects']],M.projectGallery(project))}${select('Gallery section',p+'.gallerySection',[['main','Main gallery'],['future','Future projects']],M.projectPlacement(project))}${plainField('Show project card',p+'.showInGallery','checkbox',true)}${plainField('Feature on homepage',p+'.featuredOnHomepage','checkbox',true)}${select('Homepage order',p+'.homepageOrder',[['auto','Automatic'],...Array.from({length:9},(_,i)=>[String(i+1),String(i+1)])],'auto')}<p class="help">Without a custom thumbnail, new project videos use their first frame and play on hover.</p>${mediaField('Thumbnail image',p+'.thumbnail','image','','Remove thumbnail')}${plainField('Image description',p+'.thumbnailAlt')}${imageControls(p+'.thumbnailStyle',{position:true})}${mediaField('Thumbnail preview video',p+'.previewVideo','video')}${select('Preview behavior',p+'.thumbnailMotion',[['hover','Play on hover / while visible'],['loop','Loop automatically'],['still','Thumbnail image only']],'hover')}${select('Thumbnail fit',p+'.thumbnailFit',[['cover','Fill frame'],['contain','Show entire video']],'cover')}${plainField('Cover text when no photo',p+'.coverText','textarea')}${select('Cover color',p+'.theme',[['silver','Silver'],['dark','Dark'],['blue','Blue']],'silver')}`;}
function removeBoxControl(){
 const mediaMatch=(imagePath||textPath).match(/\.items\.(\d+)\./),current=section();
 if(mediaMatch&&current?.type==='mediaPair'&&(current.autoBalance||M.futureMediaSections(data,key).includes(current.id)))return `<button class="danger" data-remove-media-card="${Number(mediaMatch[1])}">Remove box</button><p class="help">The other cards rebalance automatically. Undo restores this box.</p>`;
 const match=(imagePath||textPath).match(/^projects\.(\d+)\./),project=match&&data.projects[Number(match[1])];
 return project&&['galleryGrid','highlights'].includes(section()?.type)?`<button class="danger" data-remove-project-card="${escape(project.slug)}">Remove box</button><p class="help">Removes this card from this section. The project and its media are kept. Undo restores the card.</p>`:'';
}
function setupBackground(panel){
 const path='website.backgroundColor',fallback='#242426';
 const wheel=panel.querySelector('#bg-wheel'),dot=wheel.firstElementChild;
 const brightness=panel.querySelector('#bg-value'),hex=panel.querySelector('#bg-hex');
 let h=0,s=0,v=1,editing=false;
 function decode(color){
  const [r,g,b]=color.slice(1).match(/../g).map(x=>parseInt(x,16)/255);
  v=Math.max(r,g,b);
  const d=v-Math.min(r,g,b);
  s=v?d/v:0;
  h=d?((v===r?(g-b)/d:v===g?2+(b-r)/d:4+(r-g)/d)+6)%6:0;
 }
 function paint(save){
  const channel=n=>{
   const k=(n+h)%6;
   return Math.round(255*v*(1-s*Math.max(0,Math.min(k,4-k,1)))).toString(16).padStart(2,'0');
  };
  const color='#'+[5,3,1].map(channel).join('');
  hex.value=color;
  brightness.value=Math.round(v*255);
  dot.style.left=(50+50*s*Math.sin(h*Math.PI/3))+'%';
  dot.style.top=(50-50*s*Math.cos(h*Math.PI/3))+'%';
  wheel.style.setProperty('--shade',1-v);
  if(save&&get(path,fallback)!==color){
   if(!editing)remember('Change portfolio background');
   editing=true;
   set(path,color);
   $('#preview').contentWindow?.applyPortfolioBackground?.(color);
   mark();
  }
 }
 function point(e){
  const box=wheel.getBoundingClientRect(),x=(e.clientX-box.left)*2/box.width-1,y=(e.clientY-box.top)*2/box.height-1;
  s=Math.min(1,Math.hypot(x,y));
  h=(Math.atan2(x,-y)*3/Math.PI+6)%6;
  paint(true);
 }
 wheel.onpointerdown=e=>{if(e.button!==0||!e.isPrimary)return;wheel.setPointerCapture(e.pointerId);point(e);};
 wheel.onpointermove=e=>{if(wheel.hasPointerCapture(e.pointerId))point(e);};
 wheel.onlostpointercapture=brightness.onchange=()=>{editing=false;};
 brightness.oninput=()=>{v=brightness.value/255;paint(true);};
 hex.onchange=()=>{
  const value=hex.value.trim().replace(/^#/,'');
  if(/^[0-9a-f]{6}$/i.test(value))decode('#'+value);
  paint(true);editing=false;
 };
 panel.querySelector('#bg-reset').onclick=()=>{decode(fallback);paint(true);editing=false;};
 const saved=get(path,fallback);
 decode(/^#[0-9a-f]{6}$/i.test(saved)?saved:fallback);paint(false);
}
function resumeControls(){
 const path=data.resumePdf;
 const preview=typeof path==='string'&&/^\/media\/[a-z0-9_-]+\.pdf$/i.test(path)?(assets.get(path)?.url||path):'';
 return `<details open id="resume-settings"><summary>Resume PDF</summary>
 <p class="help">Resume appears beside LinkedIn and opens your PDF in a new tab. Publishing makes the PDF public. Previous files may remain accessible by their old links.</p>
 <label class="field">${preview?'Replace PDF':'Upload PDF'}<input type="file" accept=".pdf,application/pdf" id="resume-upload"></label>
 ${preview?`<div class="button-row"><a href="${escape(preview)}" target="_blank" rel="noopener noreferrer">Preview PDF ↗</a><button type="button" id="resume-remove">Remove button</button></div>`:'<p class="help">The button stays hidden on the live site until you publish a PDF.</p>'}</details>`;
}
async function uploadResume(input){
 const file=input.files?.[0],draft=data;
 if(!file||saving)return;
 try{
  if(file.size>30*1024*1024)throw new Error('Choose a PDF of 30 MB or less.');
  if(!/\.pdf$/i.test(file.name)||await file.slice(0,5).text()!=='%PDF-'||!(await file.slice(-2048).text()).includes('%%EOF'))throw new Error('Choose a valid PDF file.');
  const blob=new Blob([await file.arrayBuffer()],{type:'application/pdf'});
  if(data!==draft||saving||!input.isConnected)return;
  const path='/media/resume-'+crypto.randomUUID()+'.pdf';
  assets.set(path,{blob,url:URL.createObjectURL(blob)});
  mutate(()=>{data.resumePdf=path;});
  status('Resume added to draft · Publish to update the public button.');
 }catch(error){input.value='';status(error.message);}
}
function inspector(){
 syncPanelButtons();
 const panel=$('#inspector'),info=M.pageInfo(data,key);
 if(mode==='site'){
   panel.innerHTML=`<h2>Website settings</h2>${resumeControls()}<details open><summary>Portfolio background</summary><div id="bg-wheel" aria-hidden="true" style="position:relative;width:min(85%,190px);aspect-ratio:1;margin:16px auto;border-radius:50%;cursor:crosshair;touch-action:none;background:linear-gradient(rgb(0 0 0 / var(--shade)),rgb(0 0 0 / var(--shade))),radial-gradient(circle closest-side,white,transparent),conic-gradient(red,yellow,lime,cyan,blue,magenta,red)"><i style="position:absolute;width:14px;height:14px;border:2px solid white;box-shadow:0 0 0 1px black;border-radius:50%;transform:translate(-50%,-50%);pointer-events:none"></i></div><label class="field">Brightness<input type="range" min="0" max="255" id="bg-value"></label><label class="field">Hex color<input id="bg-hex" maxlength="7" spellcheck="false"></label><button type="button" class="wide" id="bg-reset">Reset to charcoal</button><p class="help">Applies to every page. Text adjusts automatically for contrast.</p></details><details open><summary>Professional projects</summary>${plainField('Show professional projects','website.professional.show','checkbox',true)}<p class="help">Controls the Professional navigation button, homepage button, professional gallery, and professional project pages on the public website. Your work stays available in the editor. Publish to apply this setting to the website.</p></details>${mediaField('Website icon','siteIcon')}${Object.entries(defaults).filter(([group])=>group!=='professional'&&group!=='footer').map(([group,fields])=>`<details ${group==='home'?'open':''}><summary>${{identity:'Name and browser titles',navigation:'Navigation',home:'Homepage text',gallery:'Personal gallery text',footer:'Footer',project:'Project labels',carousel:'Slideshow',messages:'Other messages'}[group]}</summary>${Object.entries(fields).filter(([name])=>name!=='siteIcon').map(([name,value])=>{const path=`website.${group}.${name}`,label=({linkedinLabel:'LinkedIn button text',linkedinUrl:'LinkedIn profile URL'})[name]||name.replace(/([A-Z])/g,' $1').replace(/^./,s=>s.toUpperCase());if(name==='linkedinUrl')return plainField(label,path,'url',value,'Leave blank to hide the LinkedIn button.');if(typeof value==='boolean')return plainField(label,path,'checkbox',value);if(name==='source')return select(label,path,[['selected','Selected projects'],['demo','Demo placeholders']],'selected');if(typeof value==='number')return range(label,path,1,30,value,' seconds');return plainField(label,path,'textarea',value);}).join('')}</details>`).join('')}`;setupBackground(panel);return;
 }
 if(mode==='page'){
   panel.innerHTML=`<h2>${escape(info.title)}</h2>${info.project?projectFields(info.project):info.page?`${plainField('Page title',`pages.${data.pages.indexOf(info.page)}.title`)}${plainField('Page address',`pages.${data.pages.indexOf(info.page)}.slug`)}${plainField('Show in navigation',`pages.${data.pages.indexOf(info.page)}.showInNavigation`,'checkbox',false)}`:'<p>Choose a section to edit its content, or use Website settings for shared text and labels.</p>'}<hr><p class="help">The original editor fields remain available in Pages CMS.</p><button id="import-button">Import content backup</button>`;return;
 }
 if(textPath){panel.innerHTML=`<h2>Text box</h2>${removeBoxControl()}${plainField('Text',textPath,'textarea')}${textPath==='website.identity.brand'?`<details open><summary>LinkedIn button below your email</summary>${plainField('LinkedIn button text','website.identity.linkedinLabel','text',defaults.identity.linkedinLabel)}${plainField('LinkedIn profile URL','website.identity.linkedinUrl','url',defaults.identity.linkedinUrl,'Leave blank to hide the LinkedIn button.')}<p class="help">This button appears beneath your name and email and opens LinkedIn in a new tab. Click Open page to try the published link.</p></details>${resumeControls()}`:''}<p class="help">Drag the selected box or its border to move it. Use its handles to resize. Double-click to type. The toolbar changes font size and alignment.</p>${panelControls(section(),sectionPath())}<button data-back-section>Back to section</button>`;return;}
 const s=section();if(!s){panel.innerHTML='<h2>Choose a section</h2><p>Click a section in the preview or add a new one.</p>';return;}
 const p=sectionPath();let fields='';
 if(imagePath?.endsWith('.previewStyle')){const basePath=/^projects\.\d+\.previewStyle$/.test(imagePath)?imagePath.replace(/\.previewStyle$/,'.thumbnailStyle'):imagePath.replace(/\.previewStyle$/,''),style=get(basePath,{}),inherited=style.enabled===false?{}:style;panel.innerHTML=`<h2>Preview video crop</h2><p class="help">Drag the video in the preview to change its framing. This crop is separate from the thumbnail photo.</p>${select('Video fit',imagePath+'.fit',[['cover','Fill and crop'],['contain','Show entire video']],inherited.fit||M.mediaPaths(data,basePath).defaultFit)}${range('Video crop · horizontal',imagePath+'.focalX',0,100,inherited.focalX??50,'%')}${range('Video crop · vertical',imagePath+'.focalY',0,100,inherited.focalY??50,'%')}<button data-back-section>Back to section</button>`;return;}
 if(imagePath){const captionPath=imagePath==='portraitImage'?'personal':imagePath.includes('.photos.')?imagePath.replace(/\.imageStyle$/,'.shortCaption'):imagePath.includes('.items.')?imagePath+'.caption':imagePath.includes('.sections.')?imagePath.replace(/\.imageStyle$/,'.caption'):imagePath+'.caption';const visibility=imagePath.includes('.items.')?imagePath+'.showCaption':imagePath.includes('.sections.')?imagePath.replace(/\.imageStyle$/,'.showCaption'):imagePath.includes('.photos.')?imagePath.replace(/\.imageStyle$/,'.showCaption'):imagePath+'.showCaption';fields=`${mediaControls(imagePath)}${removeBoxControl()}<p class="help">Selected image</p>${imageControls(imagePath,{caption:false,position:imagePath.endsWith('thumbnailStyle')||imagePath.startsWith('hobbies.')})}${plainField('Caption',captionPath,'textarea')}${captionControls(imagePath,visibility)}<button data-back-section>Back to section</button>`;panel.innerHTML=`<h2>Image controls</h2>${fields}`;return;}
 switch(s.type){
  case 'hero':fields=plainField('Small heading','website.home.eyebrow','textarea',defaults.home.eyebrow)+plainField('Main heading','website.home.headline','textarea',defaults.home.headline)+plainField('Second heading line','website.home.subheadline','textarea',defaults.home.subheadline)+plainField('Personal button text','website.home.button','text',defaults.home.button)+plainField('Personal button destination','website.home.buttonLink','text','/?view=gallery')+plainField('Professional button text','website.home.professionalButton','text',defaults.home.professionalButton)+plainField('Professional button destination','website.home.professionalButtonLink','text',M.professionalURL(data))+mediaField('Homepage photo','heroPhoto')+plainField('Photo description','heroPhotoAlt')+imageControls('heroImage');break;
  case 'about':fields=plainField('Section heading','website.home.aboutTitle','text',defaults.home.aboutTitle)+plainField('About me','bio','textarea')+mediaField('About-me photo','portrait')+plainField('Photo description','portraitAlt')+plainField('Caption under the photo','personal','textarea')+captionControls('portraitImage')+imageControls('portraitImage',{caption:false});break;
  case 'hobbies':fields=plainField('Section heading','website.home.hobbiesTitle','text',defaults.home.hobbiesTitle)+plainField('Text under Hobbies','hobbiesIntro','textarea')+Array.from({length:3},(_,i)=>`<details ${i===0?'open':''}><summary>Hobby ${i+1}</summary>${mediaField('Photo',`hobbies.${i}.photo`)}${plainField('Title',`hobbies.${i}.title`)}${plainField('Text',`hobbies.${i}.text`,'textarea')}${imageControls(`hobbies.${i}.imageStyle`,{position:true})}</details>`).join('');break;
  case 'highlights':fields=plainField('Heading','website.home.highlightsTitle','text',defaults.home.highlightsTitle)+plainField('Gallery link text','website.home.galleryLink','text',defaults.home.galleryLink)+range('Seconds between slides','website.carousel.seconds',1,30,2.5,' seconds')+'<p class="help">Homepage highlights use Main gallery projects. Mobile shows one at a time.</p>'+data.projects.map((project,i)=>`<details><summary>${escape(project.title)}</summary>${select('Gallery section',`projects.${i}.gallerySection`,[['main','Main gallery'],['future','Future projects']],M.projectPlacement(project))}${plainField('Show project card',`projects.${i}.showInGallery`,'checkbox',true)}${plainField('Feature on homepage',`projects.${i}.featuredOnHomepage`,'checkbox',true)}${select('Homepage order',`projects.${i}.homepageOrder`,[['auto','Automatic'],...Array.from({length:9},(_,n)=>[String(n+1),String(n+1)])],'auto')}</details>`).join('');break;
  case 'galleryIntro':{const g=info.page?.projectGallery==='professional'?`pages.${data.pages.indexOf(info.page)}.gallerySettings`:'website.gallery',fallback=info.page?.gallerySettings||defaults.gallery;fields=plainField('Small heading',g+'.eyebrow','text',fallback.eyebrow)+plainField('Main heading',g+'.headline','textarea',fallback.headline)+plainField('Description',g+'.subtitle','textarea',fallback.subtitle);break;}
  case 'galleryGrid':{const gallery=info.page?.projectGallery==='professional'?'professional':'personal',g=gallery==='professional'?`pages.${data.pages.indexOf(info.page)}.gallerySettings`:'website.gallery';fields=plainField('List label',g+'.allProjects','text',defaults.gallery.allProjects)+plainField('Show count',g+'.showCount','checkbox',true)+data.projects.filter(project=>M.projectGallery(project)===gallery&&M.projectPlacement(project)===(s.projectSection==='future'?'future':'main')).map(project=>`<details><summary>${escape(project.title)}</summary>${projectFields(project)}</details>`).join('');break;}
  case 'projectTitle':fields=plainField('Project title',`projects.${data.projects.indexOf(info.project)}.title`);break;
  case 'projectIntro':fields=plainField('Description',`projects.${data.projects.indexOf(info.project)}.description`,'textarea',info.project.summary||'');break;
  case 'projectVideo':fields=mediaField('Project video',`projects.${data.projects.indexOf(info.project)}.video`,'video')+imageControls(`projects.${data.projects.indexOf(info.project)}.videoStyle`);break;
  case 'projectPhoto':{const photo=M.photoSource(data,key,s),path=`projects.${data.projects.indexOf(info.project)}.photos.${info.project.photos.indexOf(photo)}`;fields=mediaField('Photo',path+'.src')+plainField('Image description',path+'.alt')+plainField('Heading beside photo',path+'.title')+plainField('Text beside photo',path+'.text','textarea',photo.text??photo.caption??'')+plainField('Short caption under photo',path+'.shortCaption','textarea')+captionControls(path+'.imageStyle',path+'.showCaption')+imageControls(path+'.imageStyle',{caption:false});break;}
  case 'projectThumbnail':{const p=`projects.${data.projects.indexOf(info.project)}`;fields=mediaField('Project cover photo',p+'.thumbnail')+imageControls(p+'.thumbnailStyle',{position:true});break;}
  case 'projectEnd':fields=plainField('Footer text','website.project.endText','text',defaults.project.endText)+plainField('Gallery button','website.project.galleryButton','text',defaults.project.galleryButton);break;
  case 'photoText':fields=mediaField('Photo',p+'.image')+plainField('Image description',p+'.alt')+plainField('Heading',p+'.heading')+plainField('Text beside photo',p+'.text','textarea')+plainField('Caption',p+'.caption','textarea')+captionControls(p+'.imageStyle',p+'.showCaption')+imageControls(p+'.imageStyle',{caption:false});break;
  case 'mediaCarousel':fields=plainField('Heading',p+'.heading')+plainField('Play slideshow automatically',p+'.autoplay','checkbox',true)+range('Seconds between slides',p+'.seconds',1,30,3,' seconds')+'<p class="help">Three cards at a time on desktop; one on mobile. Use the arrows to reach the next group. Photos, videos and GIFs use the same media tools as other sections.</p>'+(s.items||[]).map((item,i)=>{const path=p+'.items.'+i;return `<details><summary>Card ${i+1}${item.alt?' · '+escape(item.alt):''}</summary><div class="button-row"><button data-carousel-item="up" data-item-index="${i}" ${i===0?'disabled':''}>Move left</button><button data-carousel-item="down" data-item-index="${i}" ${i===(s.items.length-1)?'disabled':''}>Move right</button><button data-carousel-item="delete" data-item-index="${i}">Remove card</button></div>${plainField('Image description',path+'.alt')}${mediaControls(path+'.imageStyle')}${imageControls(path+'.imageStyle')}</details>`;}).join('')+'<button data-carousel-item="add">+ Add photo / video card</button>';break;
  case 'mediaPair':fields=(s.autoBalance?'<p class="help">Cards rebalance automatically. Use the gray + below the grid to add one, two or three boxes.</p>':'')+plainField('Text below photos',p+'.text','textarea')+(s.autoBalance?s.items||[]:(s.items||[]).slice(0,3)).map((item,i)=>{const path=p+'.items.'+i,video=item.type==='video',label=(video?'Video ':'Photo ')+(i+1);return `<details ${i===0?'open':''}><summary>${label}</summary>${s.autoBalance?`<button class="danger" data-remove-media-card="${i}">Remove box</button>`:''}${mediaField(label,path+'.src',video?'video':'image')}${plainField('Description',path+'.alt')}${imageControls(path+'.imageStyle')}</details>`;}).join('');break;
  case 'text':case 'heading':fields=plainField('Heading',p+'.heading')+select('Heading size',p+'.headingLevel',[['h1','Large heading'],['h2','Section heading'],['h3','Small heading']],'h2')+(s.type==='text'?plainField('Paragraphs',p+'.text','textarea'):'');break;
  case 'video':fields=plainField('Heading',p+'.heading')+mediaField('Video file',p+'.video','video')+mediaField('Poster image',p+'.poster')+plainField('Loop video',p+'.loop','checkbox',false)+plainField('Mute video',p+'.muted','checkbox',false)+plainField('Caption',p+'.caption','textarea')+plainField('Show caption',p+'.showCaption','checkbox',true)+plainField('Text',p+'.text','textarea')+imageControls(p+'.imageStyle',{caption:false});break;
  case 'spacer':fields=range('Height',p+'.height',0,200,40,' px');break;
 }
 panel.innerHTML=`<h2>${escape(sectionLabel(s))}</h2>${fields}${panelControls(s,p)}${layoutControls(p,['photoText','projectPhoto','projectThumbnail','hero','about'].includes(s.type))}`;
}
function renderOutline(){
 closeSectionMenu();
 const futureOption=$('#section-type option[value="futureGallery"]');futureOption.hidden=futureOption.disabled=key!=='gallery'&&!M.pageInfo(data,key)?.page?.projectGallery;if(key!=='gallery'&&!M.pageInfo(data,key)?.page?.projectGallery&&$('#section-type').value==='futureGallery')$('#section-type').value='photoText';
 $('#page-select').innerHTML=M.pages(data).map(info=>`<option value="${escape(info.key)}" ${info.key===key?'selected':''}>${escape(info.kind==='project'?'Project · '+info.title+(M.isProjectPublic(info.project)?'':' · Draft'):info.title)}</option>`).join('');
 const values=sectionList();if(!values.some(s=>s.id===selected)&&!textPath)selected=values[0]?.id||'';
 $('#sections').innerHTML=values.map((s,i)=>`<div class="section-item ${s.id===selected?'selected':''} ${s.visible===false?'is-hidden':''}" draggable="true" data-index="${i}"><button class="section-select" data-select="${escape(s.id)}">${escape(s.heading||sectionLabel(s))}</button><div class="section-tools"><button data-action="up" data-index="${i}" aria-label="Move section up" ${i?'':'disabled'}>↑</button><button data-action="down" data-index="${i}" aria-label="Move section down" ${i===values.length-1?'disabled':''}>↓</button>${M.layoutOptions(s).length>1?`<button data-layout="${escape(s.id)}" aria-label="Change section layout">Layout…</button>`:''}<button data-action="duplicate" data-index="${i}">Duplicate</button><button data-action="hide" data-index="${i}">${s.visible===false?'Show':'Hide'}</button><button data-action="delete" data-index="${i}" class="danger">Delete</button></div></div>`).join('');
 const info=M.pageInfo(data,key),draft=info.project&&!M.isProjectPublic(info.project),link=$('#open-page');
 if(draft)link.removeAttribute('href');else link.href=info.url;
 link.textContent=draft?'Draft · preview only':'Open page ↗';link.setAttribute('aria-disabled',String(!!draft));$('#project-draft-notice').hidden=!draft;if(phone.matches)fitPreview();updateUndo();
}
let catalogGallery='personal';
const catalogTitle=gallery=>gallery==='professional'?'Professional projects':'Personal projects';
function renderProjects(){
 projectSorter.cancel();
 const entries=M.projectEntries(data,catalogGallery),drafts=entries.filter(entry=>entry.publication==='draft').length;
 $('#projects-title').textContent=catalogTitle(catalogGallery);
 $('#catalog-new-project').textContent=catalogGallery==='professional'?'+ New professional project':'+ New personal project';
 $('#project-list').setAttribute('aria-label',catalogTitle(catalogGallery)+' order');
 $('#projects-summary').textContent=`${entries.length} projects · ${entries.length-drafts} Public · ${drafts} Draft${drafts===1?'':'s'}`;
 $('#project-list').innerHTML=entries.map(entry=>`<div class="project-placement-row" data-project-id="${escape(entry.id)}"><button type="button" class="project-drag-handle" data-project-drag aria-label="Reorder ${escape(entry.title)}" aria-describedby="project-order-help" aria-pressed="false" title="Drag to reorder · Space for keyboard controls"><svg viewBox="0 0 12 18" width="12" height="18" aria-hidden="true" fill="currentColor"><circle cx="3" cy="3" r="1.5"/><circle cx="9" cy="3" r="1.5"/><circle cx="3" cy="9" r="1.5"/><circle cx="9" cy="9" r="1.5"/><circle cx="3" cy="15" r="1.5"/><circle cx="9" cy="15" r="1.5"/></svg></button>${entry.thumbnail?`<img class="project-list-thumbnail" src="${escape(url(entry.thumbnail))}" alt="" loading="lazy">`:'<div class="project-list-thumbnail project-list-placeholder" aria-hidden="true">↗</div>'}<div class="project-list-copy"><button type="button" class="project-list-title" data-edit-project="${escape(entry.id)}">${escape(entry.title)}</button><span class="project-publication-badge" data-state="${entry.publication}">${entry.publication==='draft'?'Draft · excluded from Publish':'Public · included when publishing'}</span><span>${entry.visible?'': 'Card hidden · '}${entry.kind==='media'?'Gallery media card':'Project page'}</span></div><label class="field">Visibility<select data-project-publication="${escape(entry.id)}" aria-label="Visibility for ${escape(entry.title)}"><option value="draft" ${entry.publication==='draft'?'selected':''}>Draft</option><option value="public" ${entry.publication==='public'?'selected':''}>Public</option></select></label><label class="field">Gallery section<select data-project-placement="${escape(entry.id)}" aria-label="Gallery section for ${escape(entry.title)}">${[["main","Personal · Main gallery"],["future","Personal · Future projects"],["professional-main","Professional · Main gallery"],["professional-future","Professional · Future projects"]].map(([value,label])=>`<option value="${value}" ${(entry.gallery==='professional'?'professional-':'')+entry.placement===value?'selected':''}>${label}</option>`).join('')}</select></label></div>`).join('')||'<p class="help">No '+catalogTitle(catalogGallery).toLowerCase()+' yet. Add your first project below.</p>';
}
function renderAll(){renderOutline();inspector();preview();if(mediaOpen)mediaTray.render();if($('#projects-dialog').open)renderProjects();if($('#history-dialog').open)renderHistory();}
function preview(){if(!data||!ready||inlineEditing||objectEditing)return;$('#preview').contentWindow.postMessage({portfolioEditor:true,action:'render',data,key,selected,imagePath,textPath,mediaOpen,assets:Object.fromEntries([...assets].map(([path,item])=>[path,item.url]))},location.origin);}
function selectSection(id,path='',text=''){selected=id;imagePath=path;textPath=text;mode='section';renderOutline();inspector();$('#preview').contentWindow.postMessage({portfolioEditor:true,action:'select',id,imagePath:path,textPath:text},location.origin);}
// Keep the iframe mounted while switching panels so selection and scroll survive.
function phoneTools(open){
 document.body.classList.toggle('phone-tools-open',open);
 $('#phone-tools').setAttribute('aria-expanded',String(open));
}
function phonePanel(name){
 phoneTools(false);
 document.body.dataset.panel=name;
 for(const button of $('#phone-nav').children)button.setAttribute('aria-pressed',String(button.id==='phone-'+name));
}
function switchPanel(name){
 if(document.body.classList.contains('notes-open'))$('#close-notes').click();
 if(mediaOpen)mediaPanel(false);
 if(document.body.classList.contains('details-open'))details(false);
 if(name==='media')mediaPanel(true);
 else if(name==='edit')details();
 else phonePanel(name);
}
$('#phone-tools').onclick=()=>phoneTools(!document.body.classList.contains('phone-tools-open'));
$('#phone-nav').onclick=e=>{if(e.target.matches('button'))switchPanel(e.target.id.slice(6));};
$('#page-select').addEventListener('change',()=>{if(phone.matches)switchPanel('preview');});
$('.outline').addEventListener('click',e=>{
 if(!phone.matches)return;
 if(e.target.closest('[data-select],#add-section,#add-text-box'))switchPanel('preview');
});
function syncPhone(){
 if(phone.matches){
  $('#reload-preview').setAttribute('aria-label','Reload preview');
  $('#open-page').setAttribute('aria-label','Open page');
 }
 $('#phone-nav').hidden=$('#phone-tools').hidden=!phone.matches;
 if(phone.matches)phonePanel(mediaOpen?'media':document.body.classList.contains('details-open')?'edit':'preview');
 else delete document.body.dataset.panel;
}
phone.addEventListener('change',()=>{syncPhone();fitPreview();});
function details(open=true){if(open&&mediaOpen)mediaPanel(false);if(phone.matches)phonePanel(open?'edit':'preview');document.body.classList.toggle('details-open',open);$('#toggle-details').setAttribute('aria-pressed',String(open));syncPanelButtons();fitPreview();}
function loadPreview(){
 ready=false;inlineEditing=false;resizeEditing=false;objectEditing=false;objectSnapshot=null;clearTimeout(previewLoadTimer);$('#preview-notice').hidden=false;$('#preview-notice').textContent='Loading the editable page…';
 const url=new URL('/portfolio-preview.html',location.origin);url.searchParams.set('editorPreview','1');url.searchParams.set('session',Date.now().toString(36));$('#preview').src=url.href;
 previewLoadTimer=setTimeout(()=>{if(!ready)$('#preview-notice').textContent='The preview has not loaded yet. Check that portfolio-preview.html and the editor files were uploaded, then click Reload preview.';},12000);
}
function fitPreview(){
 const pane=$('.preview-pane');
 const width=Math.max(240,pane.clientWidth-(phone.matches?12:36));
 const scale=Math.min(1,width/device);
 let height=window.innerWidth<=800?650:Math.max(360,window.innerHeight-215);
 if(phone.matches){
  const controls=$('.preview-toolbar').offsetHeight+$('.preview-hint').offsetHeight+$('#project-draft-notice').offsetHeight;
  height=Math.max(180,pane.clientHeight-controls-10);
 }
 $('#preview-shell').style.width=device*scale+'px';
 $('#preview-shell').style.height=height+'px';
 $('#preview').style.width=device+'px';
 $('#preview').style.height=Math.ceil(height/scale)+'px';
 $('#preview').style.transform=`scale(${scale})`;
 $('#preview-size').textContent=device+' px';
 // Use the parent device, since a desktop user can also preview a narrow page.
 const doc=$('#preview').contentDocument;
 if(!doc?.head)return;
 let sheet=doc.getElementById('phone-canvas');
 if(!phone.matches){if(sheet){sheet.remove();doc.documentElement.style.removeProperty('--phone-zoom');}return;}
 if(!sheet){
  sheet=doc.createElement('link');sheet.rel='stylesheet';sheet.id='phone-canvas';
  sheet.href='/editor/phone-canvas.css?v=1';doc.head.append(sheet);
 }
 doc.documentElement.style.setProperty('--phone-zoom',String(1/scale));
}
$('#preview').addEventListener('load',()=>{if(phone.matches)fitPreview();});

let mediaOpen=false,mediaUploading=false;
syncPhone();
const mediaFile=src=>typeof src==='string'&&/\.(png|jpe?g|webp|gif|svg|heic|heif|mp4|mov|webm|m4v|ogv)(?:[?#].*)?$/i.test(src);
const mediaVideo=src=>/\.(mp4|mov|webm|m4v|ogv)(?:[?#].*)?$/i.test(src);
function mediaOwner(pageKey=key){const info=M.pageInfo(data,pageKey);return info&&(info.project||info.page||M.container(data,pageKey,true));}
function projectMedia(){
 const owner=mediaOwner();if(!owner)return [];
 const items=new Map(),hidden=new Set(owner.mediaLibraryHidden||[]);
 const add=item=>{if(item&&mediaFile(item.src)&&!hidden.has(item.src)&&!items.has(item.src))items.set(item.src,{src:item.src,name:item.name||item.src.split('/').pop(),type:mediaVideo(item.src)?'video':'image'});};
 (owner.mediaLibrary||[]).forEach(add);
 function walk(value){if(!value||typeof value!=='object')return;for(const [field,item]of Object.entries(value)){if(['mediaLibrary','mediaLibraryHidden','elements'].includes(field))continue;if(typeof item==='string'&&['src','image','photo','thumbnail','poster','previewVideo','video'].includes(field))add({src:item});else if(item&&typeof item==='object')walk(item);}}
 walk(owner);return [...items.values()];
}
function keepMedia(owner,src,name=''){
 if(!owner||!mediaFile(src))return;
 owner.mediaLibraryHidden=(owner.mediaLibraryHidden||[]).filter(path=>path!==src);
 owner.mediaLibrary||=[];if(!owner.mediaLibrary.some(item=>item.src===src))owner.mediaLibrary.push({id:M.id(),src,name:name||src.split('/').pop(),type:mediaVideo(src)?'video':'image'});
}
function syncPanelButtons(){const open=document.body.classList.contains('details-open');$('#site-settings').setAttribute('aria-pressed',String(open&&mode==='site'));$('#site-settings').setAttribute('aria-expanded',String(open&&mode==='site'));}
function mediaPanel(open){
 mediaOpen=!!open;document.body.classList.toggle('media-open',mediaOpen);$('#media-toggle').setAttribute('aria-pressed',String(mediaOpen));$('#media-toggle').setAttribute('aria-expanded',String(mediaOpen));$('#media-sidebar').hidden=!mediaOpen;
 $('.preview-hint').textContent=mediaOpen?'Drag media from the panel into a box, or drag it back to the panel. Close Media to move boxes on the page.':'Click a photo box and paste (Ctrl+V / ⌘V). Drag to move. Use handles to resize. Double-click text to type.';
 if(mediaOpen){details(false);mediaTray.render();}if(phone.matches)phonePanel(mediaOpen?'media':'preview');fitPreview();
 if(ready)$('#preview').contentWindow.postMessage({portfolioEditor:true,action:'media-mode',open:mediaOpen},location.origin);
}
function validMediaSlot(path){return typeof path==='string'&&!!$('#preview').contentWindow.PortfolioObjects?.current?.images?.has(path);}
// Apply portrait framing only on first placement. Keep replacements and custom frames intact.
function setMediaSource(target,src){
 if(src&&!get(target)&&!mediaVideo(src)&&!/[.]gif(?:[?#]|$)/i.test(src)){
  const path=target==='heroPhoto'?'heroImage':target==='portrait'?'portraitImage':
   target.endsWith('.thumbnail')?target.replace(/\.thumbnail$/,'.thumbnailStyle'):
   target.replace(/\.(src|image|photo)$/,'.imageStyle');
  if(path!==target){
   const slot=M.mediaPaths(data,path),style=get(path)||{};
   const presetSquare=target.includes('.items.')&&style.aspect==='square'&&style.enabled==null;
   if(slot.imageSrcPath===target&&!slot.primaryVideo&&!get(slot.videoSrcPath)&&!style.height&&(!style.aspect||presetSquare)){
    set(path+'.aspect','tall');
    if(!style.fit)set(path+'.fit','cover');
   }
  }
 }
 set(target,src);
}
function setVideoDefault(target,motionPath,motion='controls'){
 // Project settings can upload a preview without passing a separate motion field.
 const card=target.match(/^(projects\.\d+)\.previewVideo$/);
 if(card&&motion!=='loop'&&!get(card[1]+'.thumbnail')){
  set(card[1]+'.thumbnailMotion','hover');
 }else if(motionPath)set(motionPath,motion||'controls');
}
function placeMedia(src,path=imagePath){
 path=$('#preview').contentWindow.PortfolioObjects?.current?.images?.get(path)?.basePath||path;
 const item=projectMedia().find(item=>item.src===src);
 if(!item||!validMediaSlot(path)){mediaTray.report('Select a media box in the page first, then click Use.');return;}
 const slot=M.mediaPaths(data,path);
 mutate(()=>{
  // Keep replaced files in the tray for reuse, even when their last box changes.
  const owner=mediaOwner();for(const previous of [get(slot.imageSrcPath,slot.fallbackImage),get(slot.videoSrcPath)])keepMedia(owner,previous);
  if(item.type==='video'){set(slot.videoSrcPath,src);set(slot.imageSrcPath,'');setVideoDefault(slot.videoSrcPath,slot.motionPath);}
  else{setMediaSource(slot.imageSrcPath,src);set(slot.videoSrcPath,'');set(slot.motionPath,'still');}
 });if(phone.matches){switchPanel('preview');return;}mediaTray.report('Media placed. Drag it back to this panel to empty the box.');
}
function removeTrayMedia(src){
 if(!projectMedia().some(item=>item.src===src))return;
 mutate(()=>{const owner=mediaOwner();owner.mediaLibrary=(owner.mediaLibrary||[]).filter(item=>item.src!==src);owner.mediaLibraryHidden=[...new Set([...(owner.mediaLibraryHidden||[]),src])];});
 mediaTray.report('Removed from this library. Undo restores it.');
}
function returnMedia(payload,trash=false){
 if(payload.key!==key||!validMediaSlot(payload.path))return;
 const slot=M.mediaPaths(data,payload.path),sources=[get(slot.imageSrcPath,slot.fallbackImage),get(slot.videoSrcPath)].filter(mediaFile);
 if(!sources.includes(payload.src))return;
 mutate(()=>{const owner=mediaOwner();for(const src of sources){keepMedia(owner,src);if(trash){owner.mediaLibrary=owner.mediaLibrary.filter(item=>item.src!==src);owner.mediaLibraryHidden.push(src);}}
  set(slot.imageSrcPath,'');set(slot.videoSrcPath,'');set(slot.motionPath,'still');
 });mediaTray.report(trash?'Media removed from the box and library. Undo restores it.':'Media returned to the library. The box is empty.');
}
async function uploadMediaBatch(files,report){
 if(mediaUploading)return;mediaUploading=true;const uploadKey=key;let added=0;const errors=[];
 try{for(const [index,original]of files.entries()){
  report(`Uploading ${index+1} of ${files.length}: ${original.name}`);
  try{
   const video=original.type.startsWith('video/')||mediaVideo(original.name),result=await window.PortfolioMediaUpload.prepare(original,{video,onStatus:report}),file=result.file,owner=mediaOwner(uploadKey);
   if(!owner)throw new Error('The project is no longer available.');
   const src='/media/'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7)+'-'+file.name.toLowerCase().replace(/[^a-z0-9._-]/g,'-');
   const stableBulkMedia=new Blob([await file.arrayBuffer()],{type:file.type});
   if(!added)remember('Before bulk media upload');
   assets.set(src,{blob:stableBulkMedia,url:URL.createObjectURL(stableBulkMedia)});
   if(result.poster){const poster=src+'-first-frame.jpg';assets.set(poster,{blob:result.poster,url:URL.createObjectURL(result.poster)});data.videoPosters||={};data.videoPosters[src]=poster;}
   keepMedia(owner,src,original.name);added++;mark(false);mediaTray.render();
  }catch(error){errors.push(original.name+': '+error.message);}
 }
 const saved=await saveDraft(),info=M.pageInfo(data,uploadKey),draft=info?.project&&!M.isProjectPublic(info.project);const message=`Added ${added} of ${files.length} files to ${info?.title||'the media library'}.${errors.length?' '+errors.join(' '):saved?missingIn().length?' Draft text saved. Replace missing media listed in Download changes.':draft?' Draft saved in this browser. Make the project Public to publish these files.':' Draft saved; Publish saves them to the website.':' Use Download changes to keep a backup.'}`;report(message);status(message);
 }finally{mediaUploading=false;}
}
const mediaTray=window.PortfolioMediaPanel.mount({root:$('#media-sidebar'),getItems:projectMedia,getTitle:()=>M.pageInfo(data,key)?.title||'Media',getKey:()=>key,url,place:placeMedia,receive:returnMedia,remove:removeTrayMedia,upload:uploadMediaBatch,close:()=>mediaPanel(false)});
$('#media-toggle').onclick=()=>mediaPanel(!mediaOpen);

function canonical(value){if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));return value;}
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
function githubError(response,path,payload={},label='the request'){
 const errors=Array.isArray(payload.errors)?payload.errors:[],detail=[payload.message,...errors.map(error=>typeof error==='string'?error:error.message||[error.field,error.code].filter(Boolean).join(': '))].filter(Boolean).join(' · ');
 let message=`GitHub rejected ${label} (HTTP ${response.status}): ${detail||'No additional reason was returned.'}`;
 if(response.status===401)message='The GitHub token was not accepted. Reconnect GitHub and try again.';
 else if(response.status===403&&/rate limit|abuse|secondary|spam/i.test(detail))message='GitHub temporarily limited requests. Wait a few minutes, then try Publish again. '+detail;
 else if(response.status===403)message='GitHub denied '+label+'. This editor needs Repository permissions → Contents: Read and write. '+detail;
 if(response.status===413||/too large|size limit|exceeds.*size/i.test(detail))message+=' Compress or trim the file, then replace it and try again.';
 const error=new Error(message+' Your edits remain in the editor; check the draft status before refreshing.');error.status=response.status;error.path=path;return error;
}
function networkError(path,label){
 const error=new Error('Could not reach GitHub during '+label+'. Check your internet connection or try Publish again in a moment. Your edits remain in the editor; check the draft status before refreshing.');
 error.path=path;error.network=true;return error;
}
const retryableGitHubError=error=>error.network||[502,503,504].includes(error.status);
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function request(path,{method='GET',body,auth=token,label='the request',retry=true}={}){
 // Creating unattached Git objects is safe to retry. Moving the branch is handled separately.
 const safe=retry&&(method==='GET'||(method==='POST'&&['/git/blobs','/git/trees','/git/commits'].includes(path)));
 const options={method,cache:'no-store',headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(auth?{Authorization:'Bearer '+auth}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})};
 for(let attempt=0;;attempt++){
  let failure,response;
  try{response=await fetch(API+path,options);}catch{failure=networkError(path,label);}
  if(response){
   if(!response.ok){let payload={};try{payload=await response.json();}catch{}failure=githubError(response,path,payload,label);}
   else if(response.status===204)return {};
   else{try{return await response.json();}catch{failure=networkError(path,label);}}
  }
  if(!safe||!retryableGitHubError(failure)||attempt>=2)throw failure;
  if(saving)status((failure.network?'No response from GitHub':'GitHub HTTP '+failure.status)+' · '+label+'. Retrying ('+(attempt+1)+'/2)…');
  await pause(750*(attempt+1));
 }
}
function decode64(text){return new TextDecoder().decode(Uint8Array.from(atob(text.replace(/\s/g,'')),c=>c.charCodeAt(0)));}
function encode64(buffer){const bytes=new Uint8Array(buffer);let result='';for(let i=0;i<bytes.length;i+=32768)result+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(result);}
async function readRemote(auth='',ref='main'){const result=await request('/contents/content.json?ref='+encodeURIComponent(ref),{auth,label:'loading the published content',retry:!!auth});return {data:JSON.parse(decode64(result.content)),sha:result.sha};}
function mediaReferences(snapshot=data){if(!snapshot)return '';const {videoPosters,...content}=snapshot;const references=JSON.stringify(content,(field,value)=>field==='mediaLibraryHidden'?undefined:value);let text=references;for(const [source,poster]of Object.entries(videoPosters||{}))if(references.includes(source))text+=' '+poster;return text;}
function usedAssets(snapshot=data){const text=mediaReferences(snapshot);return [...assets].filter(([path])=>text.includes(path));}
function missingIn(snapshot=data){const text=mediaReferences(snapshot);return draftMissingAssets.filter(path=>text.includes(path));}
async function publishBase(expected){
 const head=await request('/git/ref/heads/main',{label:'checking the latest website revision'}),sha=head.object.sha;
 const [remote,commit]=await Promise.all([readRemote(token,sha),request('/git/commits/'+sha,{label:'reading the latest website revision'})]);
 if(!same(remote.data,expected))throw new Error('The content changed in another editor. Your draft is preserved. Download a backup before reloading the latest website.');
 return {sha,tree:commit.tree.sha};
}
async function updatePublishedRef(commit,base){
 for(let attempt=0;;attempt++){
  try{await request('/git/refs/heads/main',{method:'PATCH',body:{sha:commit,force:false},label:'updating the website'});return;}
  catch(error){
   if(!retryableGitHubError(error))throw error;
   // The update could have succeeded even if its response never reached this browser.
   status('Connection interrupted. Checking whether GitHub saved the website…');
   let current;
   try{current=(await request('/git/ref/heads/main',{label:'confirming the website update'})).object.sha;}
   catch{throw new Error('GitHub did not confirm the website update. It may have completed. Keep this editor open and check your connection before trying Publish again.');}
   if(current===commit)return;
   if(current!==base)throw new Error('The website changed while the connection was interrupted. Keep your draft and download a backup before reloading.');
   if(attempt>=2)throw error;
   await pause(750*(attempt+1));
  }
 }
}
async function savePublishedFiles(files,expected){
 let base=await publishBase(expected);
 for(let attempt=0;attempt<3;attempt++){
  const tree=await request('/git/trees',{method:'POST',body:{base_tree:base.tree,tree:files},label:'the page and media files'});
  const commit=await request('/git/commits',{method:'POST',body:{message:'Update portfolio from visual editor',tree:tree.sha,parents:[base.sha]},label:'the website save'});
  try{await updatePublishedRef(commit.sha,base.sha);return;}
  catch(error){
   if(error.path!=='/git/refs/heads/main'||![409,422].includes(error.status))throw error;
   const latest=await publishBase(expected);if(latest.sha===base.sha)throw error;
   if(attempt===2)throw new Error('The website kept changing during this save. Try Publish again. Your draft is still safe.');
   base=latest;status('The website changed during this save. Retrying…');
  }
 }
}
// Restored drafts contain the original Blobs but lose the upload cache.
// Compare Git object IDs before sending large files again. A path alone
// is not enough to establish that the bytes in the draft are unchanged.
async function publishedMedia(treeSha,pending){
 const files=new Map();
 if(!globalThis.crypto?.subtle||!pending.some(([,item])=>!item.sha))return files;
 status('Checking for media already on GitHub…');
 try{
  const result=await request('/git/trees/'+treeSha+'?recursive=1',{label:'checking published media',retry:false});
  for(const file of result.tree){
   if(file.type==='blob'&&file.path.startsWith('media/'))files.set('/'+file.path,file);
  }
 }catch{
  // The lookup is optional. A missing entry uses the normal upload path.
 }
 return files;
}
async function matchesPublishedBlob(bytes,file){
 if(!file||file.size!==bytes.byteLength||!file.sha)return false;
 try{
  const header=new TextEncoder().encode('blob '+bytes.byteLength+'\0');
  const payload=new Uint8Array(header.length+bytes.byteLength);
  payload.set(header);
  payload.set(new Uint8Array(bytes),header.length);
  const digest=await globalThis.crypto.subtle.digest('SHA-1',payload);
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('')===file.sha;
 }catch{return false;}
}
// Work on the publish snapshot so a failed save leaves the original draft intact.
async function compactPastedPhotos(pending,snapshot){
 const replacements=new Map();
 for(const [path,item] of pending){
  if(item.sha||item.blob.size<4*1024*1024||!/-pasted-photo\.png$/i.test(path))continue;
  const target=path.slice(0,-4)+'.webp';
  let copy=assets.get(target);
  if(!copy){
   status('Optimizing pasted photo for upload…');
   let bitmap;
   try{
    bitmap=await createImageBitmap(item.blob);
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,2560/Math.max(bitmap.width,bitmap.height));
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext('2d');
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.92));
    if(blob?.type!=='image/webp'||!blob.size||blob.size>=item.blob.size)continue;
    copy={blob,url:URL.createObjectURL(blob)};
    assets.set(target,copy);
   }catch{continue;}
   finally{bitmap?.close();}
  }
  replacements.set(path,target);
 }
 replacePhotoPaths(snapshot,replacements);
 return replacements;
}
function replacePhotoPaths(value,replacements){
 if(!replacements.size||!value||typeof value!=='object')return;
 for(const [field,child] of Object.entries(value)){
  if(replacements.has(child))value[field]=replacements.get(child);
  else replacePhotoPaths(child,replacements);
 }
}
async function publishMedia(pending,baseTree,tree){
 const published=await publishedMedia(baseTree,pending);
 for(const [path,item] of pending){
  if(!item.sha){
   const name=path.split('/').pop(),size=(item.blob.size/1024/1024).toFixed(1);
   let bytes;
   try{bytes=await item.blob.arrayBuffer();}
   catch{throw new Error('Could not read '+name+' from this browser. Download changes to back up your other edits, then replace or remove this media file before publishing.');}
   const file=published.get(path);
   if(await matchesPublishedBlob(bytes,file))item.sha=file.sha;
   else{
    const label=name+' ('+size+' MB)';
    status('Uploading '+label+'…');
    const blob=await request('/git/blobs',{method:'POST',body:{content:encode64(bytes),encoding:'base64'},label:'uploading '+label});
    item.sha=blob.sha;
   }
  }
  // Include reused objects in the commit even if main moves during upload.
  tree.push({path:path.slice(1),mode:'100644',type:'blob',sha:item.sha});
 }
}
async function publish(){
 if(!token){$('#connect-dialog').showModal();return;}if(saving)return;
 try{saving=true;$('#publish').disabled=true;status('Checking the latest saved content…');
 const working=clone(data),snapshot=M.publishSnapshot(working),drafts=working.projects.filter(project=>!M.isProjectPublic(project)).length,expected=clone(baseData),pendingAssets=usedAssets(snapshot),tree=[{path:'content.json',mode:'100644',type:'blob',content:JSON.stringify(snapshot,null,2)+'\n'}];
 M.validate(snapshot);
 for(const [path,item]of pendingAssets)window.PortfolioMediaUpload.checkSize(item.blob,/^video\//.test(item.blob.type)||/\.(mp4|mov|webm|m4v|ogv|gif)$/i.test(path));
 if(drafts&&!await saveDraft(true))throw new Error('Your draft projects could not be saved in this browser. Use Download changes to keep a backup before publishing.');
 const missing=missingIn(snapshot);if(missing.length)throw new Error('Replace or remove the unavailable media before publishing: '+missing.map(path=>path.split('/').pop()).join(', ')+'. Download changes for a backup.');
 const base=await publishBase(expected);
 const replacements=await compactPastedPhotos(pendingAssets,snapshot);
 if(replacements.size){
  M.validate(snapshot);
  tree[0].content=JSON.stringify(snapshot,null,2)+'\n';
 }
 await publishMedia(usedAssets(snapshot),base.tree,tree);
 status('Saving the page and media…');await savePublishedFiles(tree,expected);
 replacePhotoPaths(data,replacements);
 replacePhotoPaths(working,replacements);
 baseData=snapshot;baseSha='';dirty=!same(data,snapshot);draftVersion++;await saveDraft(true);status(!same(data,working)?'Saved to GitHub. Newer draft edits are still unpublished.':drafts?`Saved to GitHub. Public changes published; ${drafts} draft project${drafts===1?'':'s'} kept in this browser.`:'Saved to GitHub. The website will update after publishing finishes.');
 }catch(error){status(error.message);}finally{saving=false;$('#publish').disabled=false;}
}
function updateDraftStatus(){
 const node=$('#draft-status'),missing=missingIn();node.dataset.error=String(!!draftError||!!missing.length);
 if(draftError){node.textContent='Draft not saved · '+draftError;return;}
 if(draftVersion>draftSavedVersion){node.textContent='Saving draft…';return;}
 if(missing.length){node.textContent='Draft text saved · '+missing.length+' media file(s) need replacement. Download changes for a backup.';return;}
 node.textContent=draftSavedTime?'Draft saved on this device · '+new Date(draftSavedTime).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})+(dirty?' · not published':''):'Autosave on · publish when you’re ready';
}
function draftSnapshot(){
 return {version:2,data:clone(data),baseData:clone(baseData),key,selected,mode,imagePath,textPath,device,dirty,history:clone(history),future:clone(future),missingAssets:draftMissingAssets.slice(),assets:[...assets].map(([path,item])=>({path,blob:item.blob})),time:Date.now()};
}
function queueDraft(){
 if(!draftReady)return;draftVersion++;updateDraftStatus();clearTimeout(draftTimer);draftTimer=setTimeout(saveDraft,150);
}
function saveDraft(force=false){
 clearTimeout(draftTimer);
 if(!data||!draftReady)return Promise.resolve(false);
 if(!force&&draftSavingVersion===draftVersion&&draftWritePromise)return draftWritePromise;
 if(!force&&draftSavedVersion===draftVersion&&!draftError)return Promise.resolve(true);
 const attempt=draftVersion,record=draftSnapshot();draftSavingVersion=attempt;
 draftWritePromise=window.PortfolioDraftStore.save(record).then(result=>{
  draftSavedVersion=Math.max(draftSavedVersion,attempt);draftSavedTime=Math.max(draftSavedTime,result.time);draftMissingAssets=result.missingAssets||[];draftError='';updateDraftStatus();return true;
 }).catch(error=>{
  draftError=(error?.message||'Browser storage is unavailable.')+' Use Download changes to keep a backup.';draftSavingVersion=-1;updateDraftStatus();return false;
 });
 return draftWritePromise;
}
function normalizeHistory(entries){
 return (Array.isArray(entries)?entries:[]).filter(record=>Array.isArray((record.data||record)?.projects)).slice(-HISTORY_LIMIT).map(record=>record.data?record:{data:record,key:'home',time:0,label:'Earlier saved edit'});
}
function restoreSaved(record){
 const saved=clone(record.data);
 restoreEdit({...record,data:saved});
 history=normalizeHistory(record.history);future=normalizeHistory(record.future);
 if(saved.futureProjectsRepairVersion!==1){history.push({data:saved,key:record.key||'gallery',time:Date.now(),label:'Before repairing future projects'});history=history.slice(-HISTORY_LIMIT);}
 baseData=clone(record.baseData||record.data);dirty=!!record.dirty;device=phone.matches?390:[390,1200].includes(record.device)?record.device:1200;
 for(const item of record.assets||[]){if(typeof item.path==='string'&&item.blob instanceof Blob){const previous=assets.get(item.path);if(previous)URL.revokeObjectURL(previous.url);assets.set(item.path,{blob:item.blob,url:URL.createObjectURL(item.blob)});}}
 draftMissingAssets=Array.isArray(record.missingAssets)?record.missingAssets.slice():[];draftSavedTime=Number(record.time)||0;updateUndo();updateDraftStatus();
}
function renderHistory(){
 $('#history-summary').textContent=history.length||future.length?history.length+' previous '+(history.length===1?'edit':'edits')+' · '+future.length+' redo '+(future.length===1?'step':'steps'):'Your previous edits will appear here as you work.';
 $('#history-list').innerHTML=history.map((record,index)=>({record,index})).reverse().map(({record,index})=>'<div class="draft-history-row"><div><strong>'+escape(record.label||'Earlier edit')+'</strong><span>'+escape(record.time?new Date(record.time).toLocaleString():'Saved earlier')+'</span></div><button type="button" data-restore-edit="'+index+'">Restore this edit</button></div>').join('');
}
$('#open-history').onclick=()=>{if(!data)return;renderHistory();$('#history-dialog').showModal();};
$('#history-list').addEventListener('click',event=>{
 const button=event.target.closest('[data-restore-edit]');if(!button)return;
 const record=history[Number(button.dataset.restoreEdit)];if(!record)return;
 mutate(()=>restoreEdit(record));$('#history-dialog').close();status('Earlier edit restored to your draft · not published');
});
// Small dependency-free ZIP writer. Files are stored without compression, preserving uploaded bytes.
function zip(files){const table=Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});const crc=bytes=>{let n=0xffffffff;for(const b of bytes)n=table[(n^b)&255]^(n>>>8);return(n^0xffffffff)>>>0;};let offset=0;const local=[],central=[];for(const file of files){const name=new TextEncoder().encode(file.name),bytes=file.bytes,checksum=crc(bytes),header=new Uint8Array(30+name.length),v=new DataView(header.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint32(14,checksum,true);v.setUint32(18,bytes.length,true);v.setUint32(22,bytes.length,true);v.setUint16(26,name.length,true);header.set(name,30);local.push(header,bytes);const entry=new Uint8Array(46+name.length),c=new DataView(entry.buffer);c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint32(16,checksum,true);c.setUint32(20,bytes.length,true);c.setUint32(24,bytes.length,true);c.setUint16(28,name.length,true);c.setUint32(42,offset,true);entry.set(name,46);central.push(entry);offset+=header.length+bytes.length;}const size=central.reduce((n,b)=>n+b.length,0),end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,files.length,true);v.setUint16(10,files.length,true);v.setUint32(12,size,true);v.setUint32(16,offset,true);return new Blob([...local,...central,end],{type:'application/zip'});}
function downloadBlob(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);}
async function download(){try{const missingMedia=new Map(missingIn().map(path=>[path,'This file was not available in the saved draft.']));const files=[{name:'content.json',bytes:new TextEncoder().encode(JSON.stringify(data,null,2)+'\n')}];for(const [path,item]of usedAssets()){try{files.push({name:path.slice(1),bytes:new Uint8Array(await item.blob.arrayBuffer())});missingMedia.delete(path);}catch(error){missingMedia.set(path,error?.message||String(error));}}if(missingMedia.size)files.push({name:"RECOVERY.txt",bytes:new TextEncoder().encode("Some local media files could not be read. The included content.json retains the editor content and media references. Locate and reselect these files before publishing to avoid broken media.\n\n"+[...missingMedia].map(([path,error])=>path+": "+error).join("\n")+"\n")});files.push({name:'UPLOAD.txt',bytes:new TextEncoder().encode('This editor backup includes all projects, including Draft projects, and new uploaded media. Restore content.json with Page settings > Import content backup in the portfolio editor. Use the editor Publish button to upload Public projects and their media; Draft projects are skipped. Manually uploading this backup to GitHub would also upload its Draft projects.\n')});downloadBlob(zip(files),'portfolio-content-changes.zip');status(missingMedia.size?"Partial backup downloaded. "+missingMedia.size+" media file(s) could not be read. See RECOVERY.txt before publishing.":"Downloaded an editor backup, including Draft projects and new media. Publish updates Public projects only.");}catch(e){status(e.message);}}
async function upload(file,options=null){
 if(!file)return;
 const target=options?.target??pendingUpload,motionPath=options?'':pendingMotionPath,motion=options?'':pendingMotion,video=!options?.photoPaste&&(/\.(video|previewVideo)$/.test(target)||get(target.replace(/\.src$/,'.type'))==='video');
 if(!options){pendingMotionPath='';pendingMotion='';}
 if(options?.photoPaste)status('Pasting photo…');
 try{
  const result=await window.PortfolioMediaUpload.prepare(file,{video,onStatus:status});file=result.file;
  const name=file.name.toLowerCase().replace(/[^a-z0-9._-]/g,'-'),path='/media/'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7)+'-'+name;
  const stableSingleMedia=new Blob([await file.arrayBuffer()],{type:file.type});
  if(options?.guard&&!options.guard()){status('The draft changed while pasting. Select the photo box and paste again. Existing media is unchanged.');return;}
  assets.set(path,{blob:stableSingleMedia,url:URL.createObjectURL(stableSingleMedia)});const posterPath=path+'-first-frame.jpg';if(result.poster)assets.set(posterPath,{blob:result.poster,url:URL.createObjectURL(result.poster)});
  mutate(()=>{setMediaSource(target,path);if(result.poster){data.videoPosters||={};data.videoPosters[path]=posterPath;}setVideoDefault(target,motionPath,file.type==='image/gif'||/\.gif$/i.test(file.name)?'loop':motion||'controls');});
  if(result.converted)status('Photo added to draft · HEIC converted to JPEG.');
  else if(result.posterUnavailable)status('Video added to draft. This browser could not create its thumbnail; add a Photo / thumbnail if the first frame looks blank.');
  else if(options?.photoPaste)status('Photo pasted into draft · not published');
 }catch(e){status(e.message);}
}
function pastePhoto(file,path,page){
 if(!data||!draftReady||saving||page!==key||inlineEditing||objectEditing||resizeEditing||!validMediaSlot(path)||!(file instanceof Blob)||!file.type.startsWith('image/'))return false;
 const item=$('#preview').contentWindow.PortfolioObjects.current.images.get(path);
 if(item.preview)return false;
 const target=M.mediaPaths(data,item.basePath||path).imageSrcPath;
 if(!target)return false;
 // A video-only source must not be replaced with image bytes; its thumbnail is a separate field.
 if(target.endsWith('.src')&&get(target.replace(/\.src$/,'.type'))==='video'){status('Select a photo box to paste an image.');return true;}
 const sourceData=data,version=draftVersion;
 upload(file,{target,photoPaste:true,guard:()=>data===sourceData&&draftVersion===version&&key===page&&!saving&&!inlineEditing&&!objectEditing&&!resizeEditing});
 return true;
}
document.addEventListener('paste',event=>{
 if(!imagePath||document.querySelector('dialog[open]')||event.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]'))return;
 const file=window.PortfolioMediaUpload.clipboardPhoto(event.clipboardData);
 if(file&&pastePhoto(file,imagePath,key))event.preventDefault();
});
async function mediaLibrary(path,type='image'){mediaTarget=path;$('#media-dialog').showModal();const found=new Set(),video=src=>/\.(mp4|webm|mov|m4v|ogv)(?:[?#].*)?$/i.test(src),matches=src=>type==='video'?video(src)||/\.gif(?:[?#].*)?$/i.test(src):!video(src);function walk(value){if(typeof value==='string'&&/\.(png|jpe?g|webp|gif|svg|ico|mp4|webm|mov|m4v|ogv)(?:[?#].*)?$/i.test(value))found.add(value);else if(value&&typeof value==='object')Object.values(value).forEach(walk);}walk(data);for(const path of assets.keys())if(!/\.pdf$/i.test(path))found.add(path);function draw(){$('#media-grid').innerHTML=[...found].filter(matches).map(src=>`<button data-choose-media="${escape(src)}">${video(src)?'▶ Video':`<img src="${escape(url(src))}" alt="">`}${escape(src.split('/').pop())}</button>`).join('')||'<p>No matching media found. Upload a file instead.</p>';}
 draw();try{const tree=await request('/git/trees/main?recursive=1',{auth:token});for(const item of tree.tree||[])if(item.type==='blob'&&/\.(png|jpe?g|webp|gif|svg|ico|mp4|webm|mov)$/i.test(item.path))found.add('/'+item.path);draw();}catch{/* Content already referenced by the portfolio is still available. */}}

$('#inspector').addEventListener('focusout',()=>{fieldEditing=false;});
$('#inspector').addEventListener('input',e=>{const control=e.target,path=control.dataset.path;if(!path)return;if(!fieldEditing){remember();fieldEditing=true;}const previous=get(path);set(path,control.type==='checkbox'?control.checked:control.dataset.number?Number(control.value):control.value);if(path.endsWith('.panelStyle.color')){const transparentPath=path.replace(/\.color$/,'.transparent');set(transparentPath,false);const checkbox=$('#inspector').querySelector(`[data-path="${transparentPath}"]`);if(checkbox)checkbox.checked=false;}if(imagePath&&!imagePath.endsWith('.previewStyle')&&!previous&&control.value){const media=M.mediaPaths(data,imagePath);if(path===media.videoSrcPath)setVideoDefault(path,media.motionPath,/\.gif(?:[?#]|$)/i.test(control.value)?'loop':'controls');}if(control.type==='range')control.closest('label').querySelector('output').textContent=control.value==='0'&&path.endsWith('.height')?'Auto':control.value+(control.dataset.unit||'');mark();});
$('#inspector').addEventListener('change',e=>{if(e.target.id==='resume-upload'){uploadResume(e.target);return;}const path=e.target.dataset.path;if(path==='website.professional.show'){fieldEditing=false;return;}if(path?.endsWith('.publicationStatus')||path?.endsWith('.projectGallery')){M.ensureFutureGallery(data);renderOutline();if($('#projects-dialog').open)renderProjects();}else if(path?.endsWith('.slug')){const info=M.pageInfo(data,key);if(!info){const target=path.startsWith('projects.')?data.projects[Number(path.split('.')[1])]:data.pages[Number(path.split('.')[1])];key=(path.startsWith('projects.')?'project:':'page:')+target.slug;}renderOutline();}else if(path?.endsWith('.title'))renderOutline();});
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
 if(b.id==='resume-remove'){mutate(()=>{delete data.resumePdf;});return;}
 if(b.dataset.removeMediaCard!==undefined)canvasCommand({command:'remove-media-card',id:selected,index:Number(b.dataset.removeMediaCard),imagePath,textPath});
 if(b.dataset.removeProjectCard)canvasCommand({command:'remove-project-card',id:selected,slug:b.dataset.removeProjectCard,imagePath,textPath});
 if(b.dataset.layout)openLayout(b.dataset.layout);
 if(b.dataset.close)$('#'+b.dataset.close).close();
 if(b.dataset.select)selectSection(b.dataset.select);
 if(b.dataset.carouselItem&&section()?.type==='mediaCarousel'){
  const action=b.dataset.carouselItem,index=Number(b.dataset.itemIndex);imagePath='';textPath='';
  mutate(()=>{const s=section();s.items||=[];if(action==='add')s.items.push(M.makeCarouselItem());else if(index>=0&&index<s.items.length){if(action==='delete')s.items.splice(index,1);else{const to=index+(action==='up'?-1:1);if(to>=0&&to<s.items.length){const [item]=s.items.splice(index,1);s.items.splice(to,0,item);}}}});
 }
 if(b.dataset.backSection!==undefined){imagePath='';textPath='';inspector();}
 if(b.dataset.resetPanel!==undefined&&section())mutate(()=>{delete section().panelStyle;});
 if(b.dataset.upload){pendingUpload=b.dataset.upload;pendingMotionPath=b.dataset.videoMotion||'';pendingMotion=pendingMotionPath?'controls':'';clearTimeout(previewTimer);$('#file-upload').accept=b.dataset.mediaType==='video'?'video/*,image/gif':'image/*,.heic,.heif';$('#file-upload').value='';$('#file-upload').click();}
 if(b.dataset.library){mediaTargetMotionPath=b.dataset.videoMotion||'';mediaLibrary(b.dataset.library,b.dataset.mediaType);}
 if(b.dataset.clear)mutate(()=>set(b.dataset.clear,''));
 if(b.dataset.preset)mutate(()=>set(b.dataset.preset,Number(b.dataset.value)));
 if(b.dataset.chooseMedia){mutate(()=>{setMediaSource(mediaTarget,b.dataset.chooseMedia);setVideoDefault(mediaTarget,mediaTargetMotionPath,/\.gif(?:[?#]|$)/i.test(b.dataset.chooseMedia)?'loop':'controls');});mediaTargetMotionPath='';$('#media-dialog').close();}
 if(b.dataset.device){device=Number(b.dataset.device);document.querySelectorAll('[data-device]').forEach(n=>n.setAttribute('aria-pressed',String(n===b)));fitPreview();}
 if(b.dataset.action){const index=Number(b.dataset.index),action=b.dataset.action;imagePath='';textPath='';mutate(()=>{if(action==='up'||action==='down')M.reorder(data,key,index,index+(action==='up'?-1:1));if(action==='duplicate')selected=M.duplicateSection(data,key,index).id;if(action==='delete')M.deleteSection(data,key,index);if(action==='hide')sectionList()[index].visible=sectionList()[index].visible===false;});}
 if(b.id==='import-button')$('#import-content').click();
});
$('#sections').addEventListener('contextmenu',e=>{const node=e.target.closest('.section-item');if(!node)return;e.preventDefault();showSectionMenu(node.querySelector('[data-select]').dataset.select,e.clientX,e.clientY);});
$('#sections').addEventListener('keydown',e=>{if(e.key!=='ContextMenu'&&!(e.shiftKey&&e.key==='F10'))return;const node=e.target.closest('.section-item');if(!node)return;e.preventDefault();const rect=node.getBoundingClientRect();showSectionMenu(node.querySelector('[data-select]').dataset.select,rect.left+20,rect.top+20);});
$('#section-menu').addEventListener('keydown',e=>{
 if(e.key==='Escape'){e.preventDefault();closeSectionMenu(true);return;}
 if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;e.preventDefault();
 const buttons=[...$('#section-menu').querySelectorAll('button:not(:disabled)')],index=buttons.indexOf(document.activeElement);
 buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(index+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus();
});
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#section-menu'))closeSectionMenu();});
document.addEventListener('focusin',e=>{if(!e.target.closest('#section-menu'))closeSectionMenu();});
document.addEventListener('scroll',()=>closeSectionMenu(),true);window.addEventListener('resize',()=>closeSectionMenu());window.addEventListener('blur',()=>closeSectionMenu());
$('#menu-layout').onclick=()=>openLayout(menuSection);
$('#menu-controls').onclick=()=>{const id=menuSection;closeSectionMenu();selectSection(id);details();};
$('#layout-preset').onchange=updateLayoutWarning;
$('#layout-dialog').addEventListener('close',()=>outlineButton(layoutSection)?.focus());
$('#layout-form').onsubmit=e=>{
 e.preventDefault();if(key!==layoutPage)return;const index=sectionList().findIndex(value=>value.id===layoutSection);if(index<0)return;
 const target=$('#layout-preset').value;if(!target||target===M.layoutType(sectionList()[index]))return;
 mutate(()=>{selected=M.changeLayout(data,key,index,target).id;imagePath='';textPath='';mode='section';});$('#layout-dialog').close();
};
let dragIndex=-1;$('#sections').addEventListener('dragstart',e=>{const node=e.target.closest('[data-index]');if(node){dragIndex=Number(node.dataset.index);e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(dragIndex));}});$('#sections').addEventListener('dragover',e=>e.preventDefault());$('#sections').addEventListener('drop',e=>{e.preventDefault();const node=e.target.closest('[data-index]');if(node&&dragIndex>=0){imagePath='';textPath='';mutate(()=>M.reorder(data,key,dragIndex,Number(node.dataset.index)));}dragIndex=-1;});
$('#add-section').onclick=()=>mutate(()=>{const s=M.makeSection($('#section-type').value),values=sectionList(),index=values.findIndex(v=>v.id===selected);if((key==='gallery'||M.pageInfo(data,key)?.page?.projectGallery)&&s.type==='galleryGrid'&&s.projectSection==='future')delete M.container(data,key,true).futureGalleryRemoved;values.splice(index<0?values.length:index+1,0,s);selected=s.id;imagePath='';textPath='';mode='section';});
$('#add-text-box').onclick=()=>canvasCommand({command:'add-text',id:selected||sectionList()[0]?.id});
$('#page-select').onchange=e=>{key=e.target.value;selected='';imagePath='';textPath='';mode='section';renderAll();queueDraft();};
const projectSorter=window.PortfolioProjectOrder.mount({list:$('#project-list'),dialog:$('#projects-dialog'),announce:$('#project-order-status'),onMove:(id,beforeId)=>{
 const entries=M.projectEntries(data,catalogGallery),order=entries.map(entry=>entry.id),from=order.indexOf(id);
 if(from<0||id===beforeId||beforeId!==null&&!order.includes(beforeId))return;
 order.splice(from,1);order.splice(beforeId===null?order.length:order.indexOf(beforeId),0,id);
 if(order.every((value,index)=>value===entries[index].id)){$('#project-order-status').textContent='Project order unchanged.';return;}
 const scrollTop=$('#projects-dialog').scrollTop;remember('Before reordering projects');
 const movedId=M.reorderProjects(data,id,beforeId,catalogGallery);imagePath='';textPath='';mark();renderAll();
 $('#projects-dialog').scrollTop=scrollTop;
 const handle=[...$('#project-list').querySelectorAll('[data-project-id]')].find(row=>row.dataset.projectId===movedId)?.querySelector('[data-project-drag]');
 handle?.focus({preventScroll:true});
 $('#project-order-status').textContent='Project moved to position '+(order.indexOf(id)+1)+' of '+order.length+'. Draft updated.';
}});
function openProjectCatalog(gallery){if(!data)return;catalogGallery=gallery;$('#project-order-status').textContent='';renderProjects();$('#projects-dialog').showModal();}
$('#manage-projects').onclick=()=>openProjectCatalog('personal');
$('#manage-professional-projects').onclick=()=>openProjectCatalog('professional');
// The homepage's animated endings are independent of the project catalog.
let phraseRows=[],customPhrases=false;
const phraseDialog=$('#build-phrase-dialog'),phraseList=$('#build-phrase-list');
const phraseRow=value=>({id:M.id(),value});
function refreshPhrasePreview(){
 const first=M.cleanBuildPhrase(phraseRows[0]?.value)||'things';
 $('#build-phrase-preview').textContent='I like to build '+first+'.';
 $('#build-phrase-mode').textContent=customPhrases?'Custom list · independent of gallery order':'Automatic · follows visible main gallery projects';
 $('#build-phrase-reset').disabled=!customPhrases;
 $('#build-phrase-error').textContent='';
}
function renderPhraseRows(focusId,focusKind='input'){
 phraseList.innerHTML=phraseRows.map((row,index)=>`<div class="project-placement-row build-phrase-row" data-project-id="${escape(row.id)}"><button type="button" class="project-drag-handle" data-project-drag aria-label="Reorder phrase ${index+1}" aria-describedby="build-phrase-help" aria-pressed="false" title="Drag or press Space to reorder"><svg viewBox="0 0 12 18" width="12" height="18" aria-hidden="true" fill="currentColor"><circle cx="3" cy="3" r="1.5"/><circle cx="9" cy="3" r="1.5"/><circle cx="3" cy="9" r="1.5"/><circle cx="9" cy="9" r="1.5"/><circle cx="3" cy="15" r="1.5"/><circle cx="9" cy="15" r="1.5"/></svg></button><label class="field"><span class="build-phrase-field-label">Phrase ${index+1}</span><input type="text" data-phrase-id="${escape(row.id)}" value="${escape(row.value)}" placeholder="e.g. camera mounts" maxlength="160"></label><button type="button" data-remove-phrase="${escape(row.id)}" aria-label="Remove phrase ${index+1}" ${phraseRows.length===1?'disabled':''}>Remove</button></div>`).join('');
 refreshPhrasePreview();
 if(focusId){const row=[...phraseList.children].find(row=>row.dataset.projectId===focusId);row?.querySelector(focusKind==='drag'?'[data-project-drag]':'input')?.focus({preventScroll:focusKind==='drag'});}
}
const phraseSorter=window.PortfolioProjectOrder.mount({list:phraseList,dialog:phraseDialog,announce:$('#build-phrase-order-status'),itemLabel:'phrase',onMove:(id,beforeId)=>{
 const from=phraseRows.findIndex(row=>row.id===id),before=beforeId===null?phraseRows.length:phraseRows.findIndex(row=>row.id===beforeId);
 if(from<0||before<0||before===from||before===from+1)return;
 const scrollTop=phraseDialog.scrollTop,[row]=phraseRows.splice(from,1);
 phraseRows.splice(before>from?before-1:before,0,row);customPhrases=true;renderPhraseRows(id,'drag');phraseDialog.scrollTop=scrollTop;
 $('#build-phrase-order-status').textContent='Phrase moved to position '+(phraseRows.indexOf(row)+1)+' of '+phraseRows.length+'.';
}});
$('#manage-build-phrases').onclick=()=>{
 if(!data)return;
 customPhrases=Array.isArray(data.website?.home?.buildPhrases);phraseRows=M.homeBuildPhrases(data).map(phraseRow);
 renderPhraseRows();phraseDialog.showModal();
};
phraseList.addEventListener('input',event=>{
 const row=phraseRows.find(row=>row.id===event.target.dataset.phraseId);
 if(!row)return;row.value=event.target.value;customPhrases=true;refreshPhrasePreview();
});
phraseList.addEventListener('click',event=>{
 const button=event.target.closest('[data-remove-phrase]');if(!button||phraseRows.length<=1)return;
 const index=phraseRows.findIndex(row=>row.id===button.dataset.removePhrase);if(index<0)return;
 phraseRows.splice(index,1);customPhrases=true;renderPhraseRows(phraseRows[Math.min(index,phraseRows.length-1)].id);
});
$('#build-phrase-add').onclick=()=>{const row=phraseRow('');phraseRows.push(row);customPhrases=true;renderPhraseRows(row.id);};
$('#build-phrase-reset').onclick=()=>{phraseRows=M.automaticBuildPhrases(data).map(phraseRow);customPhrases=false;renderPhraseRows();};
$('#build-phrase-form').onsubmit=event=>{
 event.preventDefault();
 const values=phraseRows.map(row=>M.cleanBuildPhrase(row.value));
 const empty=values.findIndex(value=>!value);
 if(empty>=0){$('#build-phrase-error').textContent='Enter text for every phrase, or remove the empty row.';phraseList.children[empty]?.querySelector('input')?.focus();return;}
 if(new Set(values.map(value=>value.toLowerCase())).size!==values.length){$('#build-phrase-error').textContent='Use a different text for each phrase.';return;}
 const current=data.website?.home?.buildPhrases;
 if(customPhrases?!same(values,current):Array.isArray(current)){
  remember('Before editing homepage scrolling text');data.website||={};data.website.home||={};
  if(customPhrases)data.website.home.buildPhrases=values;else delete data.website.home.buildPhrases;
  mark();renderAll();
 }
 phraseDialog.close();
 status('Homepage scrolling text is ready in your draft. Publish to update the website.');
};
let projectsBackdropDown=false;
function outsideProjects(event){const rect=$('#projects-dialog').getBoundingClientRect();return event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom;}
$('#projects-dialog').addEventListener('pointerdown',event=>{projectsBackdropDown=event.target===$('#projects-dialog')&&outsideProjects(event);});
$('#projects-dialog').addEventListener('pointerup',event=>{const close=projectsBackdropDown&&event.target===$('#projects-dialog')&&outsideProjects(event);projectsBackdropDown=false;if(close)$('#projects-dialog').close();});
$('#projects-dialog').addEventListener('pointercancel',()=>{projectsBackdropDown=false;});
$('#catalog-new-project').onclick=()=>{$('#projects-dialog').close();newDialog('project',catalogGallery);};
$('#project-list').addEventListener('change',e=>{
 const publicationId=e.target.dataset.projectPublication;
 if(publicationId){const entry=M.projectEntries(data).find(value=>value.id===publicationId);if(!entry||entry.publication===e.target.value)return;const publication=e.target.value;let project;mutate(()=>{project=M.setProjectPublication(data,publicationId,publication);});[...$('#project-list').querySelectorAll('[data-project-publication]')].find(control=>control.dataset.projectPublication==='project:'+project.slug)?.focus();return;}
 const entryId=e.target.dataset.projectPlacement;if(!entryId)return;
 const entry=M.projectEntries(data).find(value=>value.id===entryId);if(!entry)return;
 const gallery=e.target.value.startsWith('professional-')?'professional':'personal',placement=e.target.value.replace('professional-','');
 if(entry.placement===placement&&(entry.gallery||'personal')===gallery)return;
 let project;mutate(()=>{project=M.setProjectPlacement(data,entryId,placement,gallery);});
 const changed=[...$('#project-list').querySelectorAll('[data-project-placement]')].find(control=>control.dataset.projectPlacement==='project:'+project.slug);
 if(changed)changed.focus();else $('#project-order-status').textContent='Moved '+project.title+' to '+catalogTitle(gallery)+'. Open that project menu to edit it.';
});
$('#project-list').addEventListener('click',e=>{
 const button=e.target.closest('[data-edit-project]');if(!button)return;
 const entry=M.projectEntries(data).find(value=>value.id===button.dataset.editProject);if(!entry)return;
 $('#projects-dialog').close();key=entry.kind==='project'?'project:'+entry.slug:'gallery';selected=entry.sectionId||'';imagePath='';textPath='';mode=entry.kind==='project'?'page':'section';renderAll();details();
});
$('#site-settings').onclick=()=>{if(mode==='site'&&document.body.classList.contains('details-open')){details(false);return;}mode='site';imagePath='';textPath='';inspector();details();};$('#page-settings').onclick=()=>{mode='page';imagePath='';textPath='';inspector();details();};
$('#toggle-details').onclick=()=>details(!document.body.classList.contains('details-open'));$('#reload-preview').onclick=loadPreview;
$('#undo').onclick=()=>{if(!history.length)return;future.push(captureEdit('Redo edit'));restoreEdit(history.pop());mark();renderAll();};$('#redo').onclick=()=>{if(!future.length)return;history.push(captureEdit());if(history.length>HISTORY_LIMIT)history.shift();restoreEdit(future.pop());mark();renderAll();};
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!e.target.matches('input,textarea,[contenteditable]')){e.preventDefault();$(e.shiftKey?'#redo':'#undo').click();}});
$('#connection').onclick=()=>{if(token){token='';$('#connection').textContent='Connect GitHub';status('Disconnected from GitHub. Check the draft status for local save progress.');}else $('#connect-dialog').showModal();};
$('#connect-form').onsubmit=async e=>{e.preventDefault();const value=$('#token').value.trim();try{const repo=await request('',{auth:value});await readRemote(value);if(repo.permissions&&repo.permissions.push===false)throw new Error('This token can read the repository but cannot publish. Create a fine-grained token for jleo0312.github.io with Repository permissions → Contents: Read and write.');token=value;$('#token').value='';$('#connect-error').textContent='';$('#connect-dialog').close();$('#connection').textContent='Disconnect GitHub';status('Connected with repository write access. Use Publish to save your draft to GitHub.');}catch(error){$('#connect-error').textContent=error.message;}};
$('#publish').onclick=publish;$('#download').onclick=download;$('#file-upload').onchange=e=>upload(e.target.files[0]);
$('#import-content').onchange=async e=>{try{const imported=M.upgrade(JSON.parse(await e.target.files[0].text()));M.validate(imported);mutate(()=>{data=imported;key='home';selected='';});}catch(error){status(error.message);}};
function newDialog(kind,gallery=null){newKind=kind;$('#new-title').textContent=kind==='page'?'New page':'New project';$('#new-name').value='';$('#new-slug').value='';$('#new-error').textContent='';$('#new-project-placement').hidden=kind!=='project';$('#new-project-gallery').hidden=kind!=='project';$('#new-project-hint').hidden=kind!=='project';const professional=gallery==='professional'||(gallery===null&&(M.pageInfo(data,key)?.page?.projectGallery==='professional'||M.pageInfo(data,key)?.project?.projectGallery==='professional'));$('#new-gallery').value=professional?'professional':'personal';$('#new-placement').value=professional?'main':'future';$('#new-dialog').showModal();}
$('#new-page').onclick=()=>newDialog('page');$('#new-project').onclick=()=>newDialog('project');$('#new-name').oninput=e=>{$('#new-slug').value=e.target.value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');};
$('#new-form').onsubmit=e=>{e.preventDefault();const title=$('#new-name').value.trim(),slug=$('#new-slug').value.trim();const trial=clone(data);if(newKind==='project')trial.projects.push({title,slug});else{trial.pages||=[];trial.pages.push({title,slug});}try{M.validate(trial);}catch(error){$('#new-error').textContent=error.message;return;}mutate(()=>{if(newKind==='project'){data.projects.push({title,slug,publicationStatus:'draft',showInGallery:true,gallerySection:$('#new-placement').value,projectGallery:$('#new-gallery').value,featuredOnHomepage:false,photos:[]});M.ensureFutureGallery(data);key='project:'+slug;}else{data.pages||=[];data.pages.push({title,slug,showInNavigation:false,sections:[{...M.makeSection('heading'),heading:title}]});key='page:'+slug;}selected='';imagePath='';textPath='';mode='section';});$('#new-dialog').close();if(phone.matches)switchPanel('preview');};
function addTextBox(value='New text box',sourcePath=''){
 const target=section();if(!target)return;target.textBoxes=Array.isArray(target.textBoxes)?target.textBoxes:[];
 const box={id:M.id(),text:String(value)},sourceId=sourcePath?'text:'+window.PortfolioObjects.stableKey(data,sourcePath):'';
 const previous=(target.elements||[]).find(element=>element.id===sourceId);
 target.textBoxes.push(box);textPath=sectionPath()+'.textBoxes.'+(target.textBoxes.length-1)+'.text';imagePath='';
 if(previous){target.elements||=[];target.elements.push({...clone(previous),id:'text:'+window.PortfolioObjects.stableKey(data,textPath),x:Math.min(previous.x+2,100-previous.width),y:previous.y+3});}
}
function canvasCommand(msg){
 inlineEditing=false;
 if(msg.command==='add'){const control=$('#section-type');control.scrollIntoView({block:'center'});control.focus();status('Choose a section type, then click + Add Section.');return;}
 if(msg.command==='add-media-cards'){
  const target=sectionList().find(value=>value.id===msg.id);if(!target||!(target.autoBalance||M.futureMediaSections(data,key).includes(target.id)))return;
  mutate(()=>{const added=M.addMediaCards(data,key,msg.id,Number(msg.count));selected=added.section.id;imagePath=sectionPath()+'.items.'+added.start+'.imageStyle';textPath='';mode='section';});mediaPanel(true);return;
 }
 if(msg.command==='undo'||msg.command==='redo'){$('#'+msg.command).click();return;}
 const values=sectionList(),index=values.findIndex(s=>s.id===msg.id);if(index<0)return;
 selected=msg.id;if(typeof msg.imagePath==='string')imagePath=msg.imagePath;if(typeof msg.textPath==='string')textPath=msg.textPath;
 mutate(()=>{
  const action=msg.command;
  if(action==='add-text'){addTextBox();}
  else if(action==='duplicate-text'&&textPath){addTextBox(get(textPath),textPath);}
  else if(action==='remove-media-card'){
   const item=M.removeMediaCard(data,key,selected,Number(msg.index));if(!item)return;
   for(const src of [item.src,item.poster,item.imageStyle?.poster,item.imageStyle?.previewVideo])keepMedia(mediaOwner(),src);imagePath='';textPath='';
  }
  else if(action==='remove-project-card'&&['galleryGrid','highlights'].includes(values[index].type)){
   const project=data.projects.find(project=>project.slug===msg.slug);if(!project)return;
   for(const src of [project.thumbnail,project.previewVideo])keepMedia(mediaOwner(),src);
   if(values[index].type==='highlights')project.featuredOnHomepage=false;else project.showInGallery=false;
   imagePath='';textPath='';
  }
  else if(action==='delete-text'&&textPath){const oldId='text:'+window.PortfolioObjects.stableKey(data,textPath),match=textPath.match(/\.textBoxes\.(\d+)\.text$/);if(match)values[index].textBoxes.splice(Number(match[1]),1);else set(textPath,'');values[index].elements=(values[index].elements||[]).filter(e=>e.id!==oldId);textPath='';}
  else if(action==='up'||action==='down'){imagePath='';textPath='';M.reorder(data,key,index,index+(action==='up'?-1:1));}
  else if(action==='move-to'){
   const target=values.findIndex(s=>s.id===msg.targetId);if(target<0||target===index)return;
   let insertion=target+(msg.after?1:0);imagePath='';textPath='';const [moving]=values.splice(index,1);if(index<insertion)insertion--;values.splice(insertion,0,moving);
  }
  else if(action==='move-project'){
   const highlights=values[index].type==='highlights';
   const rank=value=>Number.isInteger(Number(value))&&Number(value)>=1&&Number(value)<=9?Number(value):10;
   const legacy=data.projects.some(p=>p.homepageHighlight!=null&&p.homepageHighlight!=='');
   const projects=highlights?data.projects.filter(p=>p.showInGallery!==false&&M.projectPlacement(p)==='main'&&(typeof p.featuredOnHomepage==='boolean'?p.featuredOnHomepage:!legacy||rank(p.homepageHighlight)<=9)).slice().sort((a,b)=>rank(a.homepageOrder??a.homepageHighlight)-rank(b.homepageOrder??b.homepageHighlight)).slice(0,9):M.galleryProjects(data,values[index].projectSection==='future'?'future':'main');
   const from=projects.findIndex(p=>p.slug===msg.slug),to=projects.findIndex(p=>p.slug===msg.targetSlug);if(from<0||to<0||from===to)return;
   let insertion=to+(msg.after?1:0);const [moving]=projects.splice(from,1);if(from<insertion)insertion--;projects.splice(insertion,0,moving);
   if(highlights)projects.forEach((p,i)=>{p.homepageOrder=String(i+1);});else{let next=0;const members=new Set(projects);data.projects=data.projects.map(project=>members.has(project)?projects[next++]:project);}imagePath='';textPath='';
  }
  else if(action==='duplicate'){selected=M.duplicateSection(data,key,index).id;imagePath='';textPath='';}
  else if(action==='delete'){M.deleteSection(data,key,index);imagePath='';textPath='';}
  else if(action==='hide'){values[index].visible=false;imagePath='';textPath='';}
  else if(action==='add'){const next=M.makeSection('photoText');values.splice(index+1,0,next);selected=next.id;imagePath='';textPath='';}
  else if(imagePath&&action==='image-layout'&&['left','right','above','below'].includes(msg.position)){
   const inlineCard=/^hobbies\.\d+\.imageStyle$/.test(imagePath)||imagePath.endsWith('.thumbnailStyle')&&['galleryGrid','highlights'].includes(values[index].type);
   set(inlineCard?imagePath+'.position':sectionPath()+'.imagePosition',msg.position);
  }
  else if(imagePath&&action==='image-align'&&['left','center','right'].includes(msg.align))set(imagePath+'.align',msg.align);
  else if(imagePath&&action==='image-fit'&&['contain','cover'].includes(msg.fit)){set(imagePath+'.fit',msg.fit);if(msg.fit==='contain'&&get(imagePath+'.cropZoom'))set(imagePath+'.cropZoom',1);}
  else if(imagePath&&action==='image-rotate'&&[-90,0,90].includes(msg.degrees)){const previous=M.numeric(get(imagePath+'.rotation',0),0,-36000,36000);set(imagePath+'.rotation',msg.degrees===0?0:((previous+msg.degrees)%360+360)%360);}
  else if(imagePath&&action==='remove-video'){const media=M.mediaPaths(data,imagePath);if(msg.path===media.videoSrcPath){if(media.primaryVideo&&get(media.imageSrcPath,null)==null&&media.fallbackImage)set(media.imageSrcPath,media.fallbackImage);set(media.videoSrcPath,'');}}
  else if(imagePath&&action==='remove-thumbnail'){const media=M.mediaPaths(data,imagePath);if(msg.path===media.imageSrcPath){keepMedia(mediaOwner(),get(media.imageSrcPath,media.fallbackImage));set(media.imageSrcPath,'');}}
  else if(imagePath&&action==='video-behavior'&&['controls','hover','loop','still'].includes(msg.value))set(M.mediaPaths(data,imagePath).motionPath,msg.value);
  else if(imagePath&&action==='image-aspect'&&['auto','square','portrait','tall','landscape','wide'].includes(msg.aspect)){set(imagePath+'.aspect',msg.aspect);set(imagePath+'.height',0);}
  else if(imagePath&&action==='caption-visibility'){
   const path=imagePath.includes('.items.')?imagePath+'.showCaption':imagePath.includes('.sections.')||imagePath.includes('.photos.')?imagePath.replace(/\.imageStyle$/,'.showCaption'):imagePath+'.showCaption';set(path,!!msg.visible);
  }
 });
}
window.addEventListener('message',event=>{
 if(event.origin!==location.origin||event.source!==$('#preview').contentWindow||!event.data?.portfolioPreview)return;
 const msg=event.data;
 if(msg.action==='media-place'&&msg.key===key)placeMedia(msg.src,msg.path);
 if(msg.action==='media-return'&&msg.key===key){mediaPanel(true);returnMedia(msg);}
 if(msg.action==='upload-start')clearTimeout(previewTimer);
 if(msg.action==='upload-cancel')preview();
 if(msg.action==='ready'&&msg.canvas){ready=true;clearTimeout(previewLoadTimer);$('#preview-notice').hidden=true;preview();}
 if(msg.action==='select'&&data)selectSection(msg.id,msg.imagePath||'',msg.textPath||'');
 if(msg.action==='show-resume-settings'){mode='site';inspector();details();$('#resume-settings').scrollIntoView({block:'nearest'});}
 if(msg.action==='show-contact-settings'){selectSection('','','website.identity.brand');details();}
 if(msg.action==='show-details'){selectSection(msg.id,msg.imagePath||'',msg.textPath||'');details();}
 if(msg.action==='show-background'){selectSection(msg.id,'',msg.textPath||'');details();$('#inspector [data-background-controls]')?.scrollIntoView({block:'start'});}
 if(msg.action==='object-start'&&data){
  if(!objectEditing){objectSnapshot={data:clone(data),dirty,history:history.slice(),future:future.slice()};objectChanged=false;}objectEditing=true;clearTimeout(previewTimer);selected=msg.id||'';imagePath=msg.imagePath||'';textPath=msg.textPath||'';mode='section';renderOutline();
 }
 if(msg.action==='object-change'&&objectEditing&&Array.isArray(msg.elements)&&typeof msg.path==='string'){
  const allowed=/^(?:pageLayouts\.(?:home|about|gallery)|(?:projects|pages)\.\d+)\.sections\.\d+\.elements$|^website\.elementLayouts\.(?:header|footer)$/;
  if(allowed.test(msg.path)&&msg.elements.every(e=>e&&typeof e.id==='string'&&e.id.length<600)){
   if(!objectChanged){remember();objectChanged=true;}set(msg.path,msg.elements.map(window.PortfolioObjects.clean));mark(false);
  }
 }
 if(msg.action==='object-end'&&objectEditing){
  objectEditing=false;if(msg.cancel&&objectSnapshot){data=objectSnapshot.data;dirty=objectSnapshot.dirty;history=objectSnapshot.history;future=objectSnapshot.future;updateUndo();status(dirty?'Draft changes · not published':'Ready');queueDraft();saveDraft();preview();}else if(objectChanged)mark(false);
  objectSnapshot=null;objectChanged=false;inspector();
 }
 if(msg.action==='text-start'){if(!inlineEditing)inlineChanged=false;inlineEditing=true;clearTimeout(previewTimer);}
 if(msg.action==='text-change'&&typeof msg.path==='string'&&typeof msg.value==='string'){if(!inlineChanged){remember();inlineChanged=true;}set(msg.path,msg.value);if(msg.visiblePath)set(msg.visiblePath,true);mark(false);}
 if(msg.action==='text-end'){inlineEditing=false;renderOutline();inspector();}
 if(msg.action==='resize-start'){if(!resizeEditing)resizeChanged=false;resizeEditing=true;clearTimeout(previewTimer);selected=msg.id;imagePath=msg.path;mode='section';renderOutline();}
 if(msg.action==='resize'&&typeof msg.path==='string'){
  if(!resizeChanged){remember();resizeChanged=true;}
  if(msg.width!=null)set(msg.path+'.width',M.numeric(msg.width,100,10,100));if(msg.height!=null){set(msg.path+'.height',M.numeric(msg.height,0,0,1200));set(msg.path+'.aspect','auto');}
  if(msg.cropZoom!=null)set(msg.path+'.cropZoom',M.numeric(msg.cropZoom,1,1,8));
  if(msg.focalX!=null){set(msg.path+'.focalX',M.numeric(msg.focalX,50,0,100));set(msg.path+'.focalY',M.numeric(msg.focalY,50,0,100));set(msg.path+'.fit','cover');}mark(false);
 }
 if(msg.action==='columns-change'&&typeof msg.path==='string'){
  if(!resizeChanged){remember();resizeChanged=true;}
  const base=sectionPath();set(base+'.imageWidth',M.numeric(msg.imageWidth,50,10,90));set(base+'.textWidth',M.numeric(msg.textWidth,50,10,90));set(base+'.imagePosition',msg.position==='right'?'right':'left');set(msg.path+'.width',100);mark(false);
 }
 if(msg.action==='resize-end'){resizeEditing=false;if(resizeChanged)mark();resizeChanged=false;inspector();}
 if(msg.action==='canvas-command')canvasCommand(msg);
 if(msg.action==='paste-photo'&&typeof msg.imagePath==='string')pastePhoto(msg.file,msg.imagePath,msg.key);
 if(msg.action==='replace-file'&&msg.file&&typeof msg.path==='string'){pendingUpload=msg.path;pendingMotionPath=typeof msg.motionPath==='string'?msg.motionPath:'';pendingMotion=['controls','loop'].includes(msg.motion)?msg.motion:'';upload(msg.file);}
});
$('#preview').addEventListener('load',()=>{if($('#preview').getAttribute('src')!=='about:blank')$('#preview').contentWindow.postMessage({portfolioEditor:true,action:'ping'},location.origin);});
new ResizeObserver(fitPreview).observe($('.preview-pane'));
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&draftVersion>draftSavedVersion)saveDraft();});
window.addEventListener('pagehide',()=>{if(draftVersion>draftSavedVersion)saveDraft();});
window.addEventListener('beforeunload',event=>{
 if(draftVersion>draftSavedVersion)saveDraft();
 if(draftError||draftVersion>draftSavedVersion){event.preventDefault();event.returnValue='';}
});
$('#restore-draft').onclick=()=>{
 restoreSaved(draftRecord);
 if(latestRemote&&!same(latestRemote.data,draftRecord.baseData)){
  history.push({data:clone(latestRemote.data),key:'home',time:Date.now(),label:'Latest published website'});history=history.slice(-HISTORY_LIMIT);
 }
 if(latestRemote)baseData=clone(latestRemote.data);
 dirty=true;draftReady=true;$('#draft-dialog').close();queueDraft();renderAll();status('Continuing your saved draft · publish when you’re ready');
};
$('#discard-draft').onclick=()=>{
 restoreSaved(draftRecord);
 history.push({...captureEdit('Saved draft before switching to the latest website'),data:clone(draftRecord.data)});history=history.slice(-HISTORY_LIMIT);future=[];
 data=M.upgrade(latestRemote.data);baseData=clone(latestRemote.data);dirty=false;key=M.pageInfo(data,key)?key:'home';selected='';imagePath='';textPath='';mode='section';
 draftReady=true;$('#draft-dialog').close();queueDraft();renderAll();status('Latest website loaded · your earlier draft is in Previous edits');
};
loadPreview();
(async()=>{
 try{
  try{draftRecord=await window.PortfolioDraftStore.open();}catch(error){draftError=error.message+' Use Download changes to keep a backup.';updateDraftStatus();}
  try{
   latestRemote=await readRemote();
  }catch{
   try{const response=await fetch('/content.json?editor='+Date.now(),{cache:'no-store'});if(!response.ok)throw new Error();latestRemote={data:await response.json(),sha:''};}catch{if(!draftRecord?.data)throw new Error('Could not load portfolio content.');}
  }
  const hasDraft=Array.isArray(draftRecord?.data?.projects);
  let continuedDraft=false;
  if(!latestRemote){
   restoreSaved(draftRecord);continuedDraft=true;draftReady=true;status('Offline · continuing your saved draft');
  }else{
   baseData=clone(latestRemote.data);baseSha=latestRemote.sha;data=M.upgrade(latestRemote.data);
   const matches=hasDraft&&(same(latestRemote.data,draftRecord.baseData)||same(latestRemote.data,draftRecord.data));
   if(hasDraft&&matches){
    restoreSaved(draftRecord);continuedDraft=true;baseData=clone(latestRemote.data);dirty=!!draftRecord.dirty&&!same(draftRecord.data,latestRemote.data);draftReady=true;status(dirty?'Saved draft reopened · publish when you’re ready':'Ready · previous edits restored');
   }else if(hasDraft&&(draftRecord.dirty||draftRecord.data.projects.some(project=>!M.isProjectPublic(project)))){
    renderAll();$('#draft-dialog').showModal();status('Your saved draft is safe · choose which version to continue');
   }else{
    if(hasDraft){
     restoreSaved(draftRecord);history.push(captureEdit('Earlier published version'));history=history.slice(-HISTORY_LIMIT);future=[];
     data=M.upgrade(latestRemote.data);baseData=clone(latestRemote.data);dirty=false;key=M.pageInfo(data,key)?key:'home';selected='';imagePath='';textPath='';mode='section';
    }
    draftReady=true;status('Ready · drafts save automatically; Publish updates the website');
   }
  }
  const previous=continuedDraft?draftRecord.data:latestRemote?.data;
  if(draftReady&&previous&&(previous.futureProjectsRepairVersion!==1||previous.professionalGalleryVersion!==1||previous.navigationBubblesVersion!==1||previous.professionalSectionVersion!==1)){
   if(!continuedDraft||previous.futureProjectsRepairVersion===1){history.push({data:clone(previous),key,time:Date.now(),label:previous.professionalSectionVersion!==1?'Before enabling separate project galleries':previous.navigationBubblesVersion!==1?'Before updating navigation and professional visibility':previous.professionalGalleryVersion!==1?'Before adding the professional gallery':'Before repairing future projects'});history=history.slice(-HISTORY_LIMIT);}
   dirty=true;queueDraft();status(previous.professionalSectionVersion!==1?'Personal and professional galleries ready · Publish updates the website':previous.navigationBubblesVersion!==1?'Navigation and project visibility ready · Publish updates the website':previous.professionalGalleryVersion!==1?'Personal and professional galleries ready · Publish updates the website':'Future projects repaired · Publish updates the website');
  }
  renderAll();fitPreview();document.querySelectorAll('[data-device]').forEach(button=>button.setAttribute('aria-pressed',String(Number(button.dataset.device)===device)));
  $('#preview').contentWindow.postMessage({portfolioEditor:true,action:'ping'},location.origin);updateDraftStatus();
 }catch(error){status(error.message);}
})();
})();

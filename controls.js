"use strict";
// Every slider stores a change from the original look, so 0 is always the original.
// Three kinds turn that change into a multiplier:
//   signed  -400% = -3x   0 = 1x   +400% = 5x   (-100% is off, lower is inverted)
//   amount  -400% = none  0 = 1x   +400% = 5x
//   size    -400% = 1/5x  0 = 1x   +400% = 5x
// "degrees", "minutes" and "step" are used as they are.
const tune={};
const controls=(()=>{
  const mesh=[0,1,3,7,8,9,10], lakes=[9,10], woods=[10], screen=[4,6], solid=mesh, notSky=[...mesh,6];
  const groups=[
    ["Forest",[
      ["timeOfDay","Time of day","minutes",woods],
      ["dayPass","Speed of time","signed",woods],
      ["season","Autumn and blossom color","amount",woods],
      ["woods","Trees in the forest","amount",woods]
    ],[["colors","Himalayan colors"],["banyan","Banyan tree"],["timePass","Let time pass"]],woods],
    ["Sunlight and sky",[
      ["golden","Golden hour warmth","amount",woods],
      ["rayleigh","Rayleigh scattering","amount",woods],
      ["haze","Sun haze","amount",woods],
      ["ibl","Light from the sky","amount",woods],
      ["shadows","Shadow strength","amount",woods],
      ["shadowSoft","Shadow softness","amount",woods],
      ["through","Light through leaves","amount",woods],
      ["clouds","Clouds","amount",woods]
    ],[],woods],
    ["Fog and sun rays",[
      ["mist","Fog","amount",woods],
      ["mistHeight","Fog height","size",woods],
      ["rays","Sun rays","amount",woods]
    ],[],woods],
    ["Wind direction and surfaces",[
      ["windTurn","Wind direction","degrees",woods],
      ["windShift","Changes in the wind","amount",woods],
      ["normals","Moving ripples","amount",woods],
      ["displace","Surface displacement","amount",woods],
      ["planar","Mirror reflection","amount",woods]
    ],[],woods],
    ["Tree and lake",[
      ["leaves","Leaves on the tree","amount",lakes],
      ["leafSize","Leaf size","size",lakes],
      ["shape","Tree shape","step",lakes],
      ["groundWind","Wind on the ground","amount",lakes],
      ["pile","Mound height","amount",lakes],
      ["waves","Lake waves","amount",lakes],
      ["waveSize","Wave size","size",lakes],
      ["reflect","Reflections","amount",lakes],
      ["puddles","Wet ground","amount",lakes]
    ],[["mounds","Let leaves pile into mounds"]],lakes],
    ["ASCII",[
      ["density","ASCII density","size"],
      ["ink","Character strength","signed"],
      ["fill","Fill behind characters","amount"],
      ["sharpen","Sharpness","signed"],
      ["edges","Outline characters","amount",screen]
    ],[["points","ASCII characters",true]]],
    ["Bloom",[
      ["bloom","Bloom strength","signed"],
      ["bloomSize","Bloom size","size"]
    ],[["bloom","Bloom"]]],
    ["Light streaks",[
      ["streakDensity","Streak density","amount",notSky],
      ["streak","Streak strength","signed",notSky],
      ["streakLength","Streak length","size",notSky],
      ["streakAngle","Streak angle","degrees",notSky]
    ],[["streak","Light streaks"]]],
    ["Depth",[
      ["fog","Depth density","signed",notSky],
      ["depth","Depth amount","signed",notSky.filter(i=>i!==9)],
      ["scale","Image size","size"]
    ]],
    ["Color and light",[
      ["exposure","Brightness","amount"],
      ["contrast","Contrast","signed"],
      ["saturation","Saturation","signed"],
      ["hue","Hue","degrees"],
      ["shine","Highlights","amount",solid],
      ["rim","Rim light","amount",solid]
    ]],
    ["Motion",[
      ["speed","Animation speed","signed"],
      ["drift","Camera drift","signed",notSky],
      ["spin","Spin per second","degrees",notSky],
      ["pointer","Pointer effect","signed"],
      ["dwell","Time per image","size"]
    ]],
    ["In this image",[
      ["wind","Wind","signed",[0,1,9,10]],
      ["falling","Falling leaves","amount",[1,9,10]],
      ["stars","Stars","amount",[...mesh,4]],
      ["starSize","Star size","size",mesh],
      ["aurora","Aurora brightness","amount",[4]],
      ["ripples","Lake ripples","signed",[4]],
      ["pointSize","Photo point size","size",[6]]
    ]],
    ["Performance",[["detail","Render resolution","size"]]]
  ];
  // The empty places belonged to scenes that were removed.
  const names=["Peonies","Cherry tree",null,"Bouquet","Aurora",null,"Your photo","Classic watch","Soft watch","Silver Lake","Forest"];
  const hashes=["peonies","tree",null,"bouquet","aurora",null,"","classic-watch","soft-watch","silver-lake","forest"];
  // The state each switch starts in.
  const switches={bloom:true,streak:true,points:false,mounds:false,colors:true,banyan:false,timePass:true};
  const rates=[0,120,60,30,24,12,8];
  const keys=hashes.map(hash=>hash||"photo");
  function images(){
    const choices=[0,1,9,10,3,4,7,8];
    if(photo.cloud)choices.push(6);
    return choices;
  }
  const store="afterglow-controls", presetStore="afterglow-presets";
  // These belong to the player. Images and presets never change them.
  const player=["dwell","detail"];
  function read(key,fallback){
    try{return JSON.parse(localStorage.getItem(key))||fallback;}catch{return fallback;}
  }
  function write(key,value){
    try{localStorage.setItem(key,JSON.stringify(value));return true;}catch{return false;}
  }
  const saved=read(store,{});
  if(saved.values&&!saved.looks){
    // The first version kept one look for everything, tuned on the cherry tree.
    saved.looks={tree:{values:saved.values,flags:saved.flags||{}}};
    saved.player={dwell:saved.values.dwell,detail:saved.values.detail};
  }
  const looks=saved.looks||{};
  // Silver Lake was called tree-2 at first.
  if(looks["tree-2"]){looks["silver-lake"]??=looks["tree-2"];delete looks["tree-2"];}
  let shared=saved.shared||null, separate=saved.separate!==false, filling=false;
  let presets=read(presetStore,[]);
  if(presets.some(p=>p.image==="tree-2")){
    for(const p of presets)if(p.image==="tree-2")p.image="silver-lake";
    write(presetStore,presets);
  }
  const values={}, rows={}, toggles={};
  let limit=rates.includes(saved.limit)?saved.limit:0;

  function make(tag,props={},...children){
    const node=Object.assign(document.createElement(tag),props);
    node.append(...children);
    return node;
  }
  function multiplier(kind,v){
    if(["degrees","minutes","step"].includes(kind))return v;
    if(kind==="signed"||v>=0)return 1+v/100;
    return kind==="amount"?1+v/400:1/(1-v/100);
  }
  // A look holds only what differs from the original.
  function look(){
    const changed=Object.entries(values).filter(([id,v])=>v&&!player.includes(id));
    return {values:Object.fromEntries(changed),
      flags:Object.fromEntries(Object.keys(switches).map(flag=>[flag,view[flag]]))};
  }
  function apply(from){
    filling=true;
    for(const id in rows)if(!player.includes(id))set(id,from?.values?.[id]);
    for(const [flag,normal] of Object.entries(switches))
      view[flag]=typeof from?.flags?.[flag]==="boolean"?from.flags[flag]:normal;
    filling=false;
  }
  let saving;
  function flush(){
    clearTimeout(saving);
    saving=0;
    write(store,{looks,shared,separate,limit,open:!panel.hidden,
      player:Object.fromEntries(player.map(id=>[id,values[id]]))});
  }
  function save(){
    if(filling)return;
    const now=look(), key=keys[scene];
    if(separate)looks[key]={...now,preset:looks[key]?.preset};
    else shared={...now,preset:shared?.preset};
    showPreset();
    clearTimeout(saving);
    saving=setTimeout(flush,250);
  }
  addEventListener("pagehide",()=>{if(saving)flush();});
  const current=()=>(separate?looks[keys[scene]]:shared)||{};
  function same(a,b){
    const ids=new Set([...Object.keys(a.values),...Object.keys(b.values)]);
    return [...ids].every(id=>(a.values[id]||0)===(b.values[id]||0))
      &&Object.entries(switches).every(([flag,normal])=>(a.flags[flag]??normal)===(b.flags[flag]??normal));
  }
  function set(id,v){
    const row=rows[id];
    v=Math.round(Math.min(row.max,Math.max(-row.max,Number(v)||0)));
    values[id]=v;
    const k=multiplier(row.kind,v);
    // Fog and streaks start out faint, so past the original they grow with the square.
    tune[id]=(id==="fog"||id==="streak")&&Math.abs(k)>1?k*Math.abs(k):k;
    row.range.value=v;
    if(document.activeElement!==row.number||Number(row.number.value)!==v)row.number.value=v;
    const at=50+50*v/row.max;
    row.range.style.setProperty("--from",Math.min(50,at)+"%");
    row.range.style.setProperty("--to",Math.max(50,at)+"%");
    row.reset.style.visibility=v?"visible":"hidden";
    if(id==="detail")resized=true;
    save();
  }

  const panel=make("aside",{id:"panel"});
  panel.setAttribute("aria-label","Controls");
  const opener=make("button",{id:"opener",type:"button",textContent:"Controls",title:"H"});
  const picture=make("select",{id:"picture"});
  const pictureLabel=make("label",{htmlFor:"picture",textContent:"Image (stays on your choice)"});
  function button(text,title,action){
    return make("button",{type:"button",textContent:text,title,onclick:action});
  }
  const next=button("Next image","Right arrow",()=>{advance(1,touring);remember();});
  const auto=button("Auto-play images","A",()=>{touring=!touring;dwell=0;});
  const pause=button("Pause","Space",()=>paused=!paused);
  const replay=button("Restart","R",()=>{elapsed=0;paused=false;});
  const open=button("Photo…","Open a photo (O)",()=>picker.click());
  const reset=button("Reset look","Return to the original look",()=>{
    apply(null);
    if(scene===10)forest.passed=0;
    delete current().preset;
    save();
  });

  const own=make("input",{type:"checkbox",checked:separate});
  own.onchange=()=>{
    if(own.checked){
      separate=true;
      apply(looks[keys[scene]]);
      announce("Each image has its own settings");
    }else{
      shared={...look(),preset:current().preset};
      separate=false;
      announce("Every image uses these settings");
    }
    fillPresets();
    save();
  };
  const list=make("select",{id:"preset"});
  const presetName=make("input",{type:"text",maxLength:40,autocomplete:"off",spellcheck:false});
  presetName.setAttribute("aria-label","Preset name");
  const create=button("Save as new","Save the current look as another preset",createPreset);
  const keep=button("Update","Save the current look into the chosen preset",updatePreset);
  const drop=button("Delete","Delete the chosen preset",removePreset);
  const find=name=>presets.find(p=>p.name===name);
  // Numbers a name when it is taken, so a new preset never replaces an old one.
  function unused(name,n){
    while(find(name+" "+n))n++;
    return name+" "+n;
  }
  const suggest=()=>unused(names[scene],1);
  // The day in Forest moves on by itself. Its hour becomes part of the look when that is saved.
  function holdTime(){
    if(scene!==10)return;
    const minutes=Math.round(tune.timeOfDay+forest.passed*60);
    set("timeOfDay",((minutes+720)%1440+1440)%1440-720);
    forest.passed=0;
  }
  function choose(name){
    const key=keys[scene];
    if(separate)(looks[key]??=look()).preset=name;
    else (shared??=look()).preset=name;
  }
  function storePreset(name,image){
    holdTime();
    const entry={name,image,...look()}, at=presets.findIndex(p=>p.name===name);
    if(at<0)presets.push(entry);
    else presets[at]=entry;
    const stored=write(presetStore,presets);
    choose(name);
    fillPresets();
    calm();
    save();
    announce(!stored?"The browser could not store this preset":at<0?"Saved preset "+name:"Updated preset "+name);
  }
  // Another tab may have added presets since this page opened, so both read the list first.
  function createPreset(){
    presets=read(presetStore,[]);
    const name=presetName.value.trim();
    storePreset(!name?suggest():find(name)?unused(name,2):name,keys[scene]);
  }
  function updatePreset(){
    const name=current().preset;
    presets=read(presetStore,[]);
    storePreset(name,find(name)?.image||keys[scene]);
  }
  let sure;
  function calm(){clearTimeout(sure);sure=0;drop.textContent="Delete";}
  function removePreset(){
    const name=current().preset;
    if(!sure){
      drop.textContent="Sure?";
      sure=setTimeout(calm,3000);
      return;
    }
    calm();
    presets=read(presetStore,[]).filter(p=>p.name!==name);
    write(presetStore,presets);
    choose(undefined);
    fillPresets();
    save();
    announce("Deleted preset "+name);
  }
  // Presets made on the current image come first. All of them work on every image.
  function fillPresets(){
    const here=keys[scene], group=(label,items)=>{
      const box=make("optgroup",{label});
      box.append(...items.map(p=>make("option",{value:p.name,textContent:p.name})));
      return items.length?[box]:[];
    };
    list.replaceChildren(make("option",{value:"",disabled:true}),
      ...group("Made on "+names[scene],presets.filter(p=>p.image===here)),
      ...group("Made on other images",presets.filter(p=>p.image!==here)));
    presetName.value="";
    presetName.placeholder="New name: "+suggest();
    showPreset();
  }
  function showPreset(){
    const preset=find(current().preset), clean=preset&&same(preset,look());
    list.options[0]&&(list.options[0].textContent=preset?preset.name+" (changed)"
      :presets.length?"Choose a preset":"No presets yet");
    list.value=clean?preset.name:"";
    list.disabled=!presets.length;
    drop.disabled=!preset;
    keep.disabled=!preset;
  }
  list.onchange=()=>{
    const preset=find(list.value);
    if(!preset)return;
    apply(preset);
    choose(preset.name);
    if(scene===10)forest.passed=0;
    calm();
    save();
  };
  presetName.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)createPreset();};
  addEventListener("storage",e=>{
    if(e.key===presetStore){presets=read(presetStore,[]);fillPresets();}
  });
  const hide=button("Hide","H",()=>show(false));
  const rate=make("select",{id:"rate"},...rates.map(n=>
    make("option",{value:n,textContent:n?n+" fps":"Display maximum"})));
  rate.value=limit;
  rate.onchange=()=>{limit=Number(rate.value);save();};
  const litterMeter=make("p",{className:"meter"}), clockMeter=make("p",{className:"meter"});
  const meter=make("p",{className:"meter"});

  // Reloading the page comes back to a chosen image.
  function remember(){
    if(touring)return;
    try{history.replaceState(null,"","#"+(hashes[scene]||""));}catch{}
  }
  picture.onchange=()=>{select(Number(picture.value));remember();};

  function slider([id,name,kind,scenes]){
    const max=id==="streakAngle"?90:{degrees:180,step:40,minutes:720}[kind]||400;
    const range=make("input",{type:"range",id:"range-"+id,min:-max,max,step:1});
    const number=make("input",{type:"number",min:-max,max,step:1});
    number.setAttribute("aria-label",name+" value");
    const back=button("↺","Reset "+name,()=>set(id,0));
    back.setAttribute("aria-label","Reset "+name);
    range.oninput=()=>{
      // A small detent makes the original value easy to find with the mouse.
      set(id,range.matches(":active")&&Math.abs(range.value)<max*.015?0:range.value);
    };
    number.onchange=()=>set(id,number.value);
    const field=make("span",{className:"value"},number,{degrees:"°",step:" ",minutes:"m"}[kind]||"%");
    const row=make("div",{className:"row"},
      make("label",{htmlFor:range.id,textContent:name}),back,field,range);
    rows[id]={range,number,reset:back,row,kind,max,scenes};
    return row;
  }
  const head=make("div",{className:"head"},
    make("div",{className:"bar"},make("strong",{textContent:"Controls"}),reset,hide),
    pictureLabel,picture,
    make("div",{className:"buttons"},next,auto,pause,replay,open),
    make("label",{className:"switch"},"Own settings for each image",own),
    make("label",{htmlFor:"preset",textContent:"Presets"}),list,
    make("div",{className:"changing"},keep,drop),
    make("div",{className:"naming"},presetName,create));
  panel.append(head);
  const special=[];
  for(const [name,items,switches_=[],scenes] of groups){
    const body=make("div",{className:"rows"});
    for(const [flag,text,inverse] of switches_){
      const box=make("input",{type:"checkbox"});
      box.onchange=()=>{view[flag]=inverse?!box.checked:box.checked;save();};
      toggles[flag]={box,inverse};
      body.append(make("label",{className:"switch"},text,box));
    }
    if(name==="Performance")body.append(make("label",{className:"switch"},"Frame rate",rate));
    body.append(...items.map(slider));
    if(name==="Performance")body.append(meter);
    const section=make("details",{open:true},make("summary",{textContent:name}),body);
    if(name==="Tree and lake")body.append(litterMeter);
    if(name==="Forest")body.prepend(clockMeter);
    if(scenes)special.push([section,scenes]);
    panel.append(section);
  }
  document.body.append(panel,opener);

  function show(visible){
    panel.hidden=!visible;
    opener.hidden=visible;
    save();
  }
  opener.onclick=()=>show(true);
  // Give the keyboard back to the artwork after a mouse action, but not after typing.
  panel.addEventListener("click",e=>{
    if(e.detail&&e.target.matches("button,input[type=range],input[type=checkbox],summary"))
      document.activeElement.blur();
  });
  panel.addEventListener("change",e=>{if(e.target.matches("select"))e.target.blur();});
  panel.addEventListener("keydown",e=>{
    if(e.key==="Escape"||(e.key==="Enter"&&e.target.matches("input")))e.target.blur();
  });
  addEventListener("keydown",e=>{
    if(e.repeat||e.metaKey||e.ctrlKey||e.altKey||busy(e))return;
    if(e.key.toLowerCase()==="h")show(panel.hidden);
  });
  // Shortcuts stay quiet while a control has the focus.
  function busy(e){return e.target instanceof Element&&!!e.target.closest("#panel,#opener");}

  let state="", frames=0, since=0;
  function sync(now){
    frames++;
    if(now-since>=500){
      if(since)meter.textContent=Math.round(frames*1000/(now-since))+" fps · drawing at "+view.width+" × "+view.height;
      if(scene===9)litterMeter.textContent=silverLake.meter;
      if(scene===10)[clockMeter.textContent,litterMeter.textContent]=forest.meter||["",""];
      frames=0;
      since=now;
    }
    const status=[scene,touring,paused,!!photo.cloud,...Object.keys(switches).map(flag=>view[flag])].join();
    if(status===state)return;
    state=status;
    const choices=images();
    if(picture.length!==choices.length)picture.replaceChildren(...choices.map(i=>
      make("option",{value:i,textContent:names[i]})));
    picture.value=scene;
    for(const [section,scenes] of special)section.hidden=!scenes.includes(scene);
    auto.setAttribute("aria-pressed",touring);
    pause.textContent=paused?"Play":"Pause";
    for(const flag in toggles)toggles[flag].box.checked=toggles[flag].inverse?!view[flag]:view[flag];
    for(const id in rows){
      const {row,range,number,scenes}=rows[id];
      const off=(scenes&&!scenes.includes(scene))
        ||(view.points&&["ink","fill","edges"].includes(id))
        ||(!view.bloom&&id.startsWith("bloom"))||(!view.streak&&id.startsWith("streak"));
      row.classList.toggle("off",!!off);
      range.disabled=number.disabled=!!off;
      row.title=off?"No effect on this image or while its switch is off":"";
    }
    save();
  }
  return {
    busy,sync,hashes,images,
    get limit(){return limit;},
    // Called whenever the image changes, before its first frame.
    enter(){
      if(separate)apply(looks[keys[scene]]);
      calm();
      fillPresets();
    },
    nudge(id,by){set(id,values[id]+by);},
    start(){
      filling=true;
      for(const id of player)set(id,saved.player?.[id]);
      filling=false;
      apply(current());
      fillPresets();
      show(saved.open!==false);
    }
  };
})();

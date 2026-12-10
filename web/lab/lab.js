import {createPanels} from "../explorer/panels.js";
import {energyExperiment,waveExperiment,stationExperiment,interiorExperiment} from "./simulations.js";
import {aftershockExperiment,frequencyExperiment} from "./observations.js";
import {node} from "./ui.js";

const experiments={
  energy:{tab:"Seismic energy",title:"Seismic energy",mount:energyExperiment,
    intro:"Compare two moment magnitudes and change the energy axis to see what a unit of magnitude means.",
    equation:"log₁₀(E / J) = 5.24 + 1.44 Mw\nEᵦ / Eₐ = 10^[1.44(Mwᵦ − Mwₐ)]",
    notes:["One magnitude unit corresponds to about 27.5 times as much energy in this USGS moment-magnitude relationship.",
      "This empirical rule estimates energy radiated as seismic waves. Individual events can differ, and radiated energy excludes other parts of the rupture's energy budget."],
    refs:[["USGS · Magnitude and energy","https://www.usgs.gov/programs/earthquake-hazards/earthquake-magnitude-energy-release-and-shaking-intensity"]]},
  waves:{tab:"Wave propagation",title:"Seismic wave propagation",mount:waveExperiment,
    intro:"Change the path length and wave speeds, then play or scrub the pulse to compare what reaches the receiver.",
    equation:"tₚ = d / vₚ\ntₛ = d / vₛ\nΔt = tₛ − tₚ",
    notes:["P waves compress and expand material along the direction of travel. S waves shear material across that direction.",
      "A uniform solid, common straight path and constant velocities isolate the effect of speed. Particle displacements are exaggerated; amplitudes and attenuation are illustrative."],
    refs:[["EarthScope · Seismology","https://www.earthscope.org/what-is/seismology/"]]},
  stations:{tab:"Epicenter location",title:"Epicenter triangulation",mount:stationExperiment,
    intro:"Move three stations and infer epicentral distance from the P–S arrival difference. Add timing error or change the assumed speed to test the solution.",
    equation:"d = (tₛ − tₚ) / (1/vₛ − 1/vₚ)\nmin Σ (distance to station − inferred radius)²",
    notes:["The exercise uses distance circles, a form of trilateration. Simulated arrivals use 6.0 km/s P and 3.5 km/s S. The inversion keeps the S speed fixed while you can change the assumed P speed.",
      "Circles use horizontal distances in a flat plane with a surface source. Real seismic locations use depth, phase picks, curved travel paths, network geometry and Earth velocity models. The residual measures circle mismatch, which can be small even for a biased location."],
    refs:[["USGS · How earthquakes are located","https://www.usgs.gov/programs/earthquake-hazards/science-earthquakes"]]},
  interior:{tab:"Earth’s interior",title:"Earth’s interior",mount:interiorExperiment,
    intro:"Change the takeoff angle and wave phase to trace a ray through the Earth. Compare that ray with textbook shadow zones inferred from real seismic records.",
    equation:"p = r sin(i) / v\nb = p v within a shell",
    notes:["P waves refract when their speed changes. Direct S waves cannot cross the liquid outer core. Travel times, refraction and missing direct arrivals constrain the interior. Converted and diffracted phases can still be recorded in shadow zones.",
      "The 6,371 km sphere uses approximate core boundary radii and a uniform 35 km crust. P/S speeds in km/s are 6.5/3.6 in crust, 10/5.5 in mantle, 8/0 in outer core and 11/3.5 in inner core. The dashed ray uses these simplified shells. Observed shadow bands are approximate references independent of this solver."],
    refs:[["USGS · Seismic shadow zones","https://www.usgs.gov/media/images/shadowzonegif"],["Dziewonski & Anderson · PREM","https://doi.org/10.1016/0031-9201(81)90046-7"]]},
  aftershock:{tab:"Aftershocks",title:"Aftershock analysis",observed:true,mount:aftershockExperiment,
    intro:"Explore daily counts, magnitude distributions and locations around a historical mainshock. Change the observation window and compare a retrospective decay curve.",
    equation:"n(t) = K / (t + c)ᵖ\nt, c in days · n(t) in events/day",
    notes:["The modified Omori law describes how aftershock rates often decay. Here c is fixed at 0.1 day and p is searched from 0 to 2 in steps of 0.01. The curve integrates the rate over each observed day and scales it to the observed total in the fit window.",
      "Nearby later earthquakes are sequence candidates. The catalog may miss small events just after strong shaking. Exclude early days or raise the magnitude threshold to explore this sensitivity. The curve stays inside the observed time window."],
    refs:[["USGS · ComCat query service","https://earthquake.usgs.gov/fdsnws/event/1/"],["Shcherbakov et al. · Modified Omori scaling","https://doi.org/10.1029/2004GL019808"]]},
  frequency:{tab:"Frequency–magnitude",title:"Frequency–magnitude relationship",observed:true,mount:frequencyExperiment,
    intro:"Change the assumed completeness magnitude to see how it affects the Gutenberg–Richter slope for a single catalog magnitude method.",
    equation:"log₁₀ N(M ≥ m) = a − bm\nb = log₁₀[1 + ΔM / (M̄ − Mc)] / ΔM\nΔM = 0.1 magnitude units",
    notes:["A larger b indicates that counts drop faster as magnitude increases. The fit uses the geometric likelihood for rounded magnitudes and no upper cut. a describes the normalization of this particular sample and time window.",
      "Mc is an assumed threshold. The 50-event rule and bin-spread guard screen out tiny or narrow samples. They do not establish completeness, independence or a good fit. Subregions, depth selection, catalog floor and recent sequence clustering can change the relationship."],
    refs:[["USGS · ComCat","https://earthquake.usgs.gov/data/comcat/"],["Shelly et al. · Magnitude-frequency estimation","https://doi.org/10.1002/2015JB012719"]]},
};
const $=id=>document.getElementById(id);
const panels=createPanels(), keys=Object.keys(experiments);
let current, cleanup;
const tabs=keys.map(key=>{
  const tab=node("button",experiments[key].tab,{id:"tab-"+key,role:"tab","aria-controls":"experiment",type:"button","aria-selected":"false",tabindex:-1});
  tab.onclick=()=>open(key);
  $("tabs").append(tab);return tab;
});
function report(...messages){
  $("readout").replaceChildren(...messages.filter(Boolean).map(message=>node("p",message)));
}
function open(key,focus=false){
  const experiment=experiments[key];
  if(key!==current){
    cleanup?.();
    current=key;
    for(const [i,tab] of tabs.entries()){
      tab.setAttribute("aria-selected",String(keys[i]===key));
      tab.tabIndex=keys[i]===key?0:-1;
    }
    $("experiment").setAttribute("aria-labelledby","tab-"+key);
    $("controls").replaceChildren();$("visuals").replaceChildren();report();
    $("title").textContent=experiment.title;
    $("intro").textContent=experiment.intro;
    $("evidence").textContent=experiment.observed?"USGS catalog observations · descriptive analysis":"Educational simulation";
    const method=$("method");
    method.replaceChildren(node("h3","Equation"),node("p",experiment.equation,{class:"equation"}),
      node("h3","Assumptions"),...experiment.notes.map(note=>node("p",note,{class:"section-note"})),
      node("h3","References"),...experiment.refs.map(([title,href])=>node("a",title+" ↗",{href})));
    cleanup=experiment.mount({controls:$("controls"),visuals:$("visuals"),method,report});
    const url=new URL(location.href);
    url.searchParams.set("experiment",key);
    history.replaceState(null,"",url);
  }
  if(focus)tabs[keys.indexOf(key)].focus();
}
$("tabs").onkeydown=e=>{
  if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
  e.preventDefault();
  let i=keys.indexOf(current);
  if(e.key==="Home")i=0;
  else if(e.key==="End")i=keys.length-1;
  else i=(i+(e.key==="ArrowRight"?1:-1)+keys.length)%keys.length;
  open(keys[i],true);
};
document.addEventListener("keydown",e=>{if(e.key==="Escape")panels.dismissDrawer();});
const requested=new URLSearchParams(location.search).get("experiment");
open(keys.includes(requested)?requested:"energy");

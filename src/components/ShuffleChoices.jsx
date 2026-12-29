import React from "react";
import "./ShuffleChoices.css";

function Choice({kind,label,checked,onChange,title}){
 return <label className="prepx-shuffle-choice" title={title}>
   <input type="checkbox" checked={checked} onChange={e=>onChange(e.target.checked)} aria-label={`Shuffle ${label}`}/>
   <span className="prepx-shuffle-tile">
     <svg className="prepx-shuffle-tile-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
       {kind==="questions"?<><path d="M9 6h12M9 12h12M9 18h12M4 5h1v3M4 11h2l-2 3h2M4 17h2l-1 1 1 1H4"/></>:<><path d="m3 6 2 2 3-4M11 6h10m-18 7 2 2 3-4M11 13h10M11 20h10"/><circle cx="5" cy="20" r="1.5"/></>}
     </svg>
     <span className="prepx-shuffle-tile-label">{label}</span>
     <svg className="prepx-shuffle-indicator" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
       <circle cx="12" cy="12" r="9"/>
       {checked&&<path d="m8 12 3 3 5-6"/>}
     </svg>
   </span>
 </label>;
}

export default function ShuffleChoices({questions,options,onQuestions,onOptions}){
 return <div className="prepx-shuffle-choices" role="group" aria-label="Shuffle">
   <Choice kind="questions" label="Questions" checked={questions} onChange={onQuestions} title="Reorder selected questions within each section"/>
   <Choice kind="options" label="Options" checked={options} onChange={onOptions} title="Reorder answer choices independently"/>
 </div>;
}

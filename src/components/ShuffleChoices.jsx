import React from "react";
import "./ShuffleChoices.css";

export default function ShuffleChoices({questions,options,onQuestions,onOptions}){
 return <div className="prepx-shuffle-choices" role="group" aria-label="Shuffle">
   <label className="prepx-shuffle-choice" title="Reorder selected questions within each section">
     <input type="checkbox" checked={questions} onChange={e=>onQuestions(e.target.checked)} aria-label="Shuffle Questions"/>
     <span>Questions</span>
   </label>
   <label className="prepx-shuffle-choice" title="Reorder answer choices independently">
     <input type="checkbox" checked={options} onChange={e=>onOptions(e.target.checked)} aria-label="Shuffle Options"/>
     <span>Options</span>
   </label>
 </div>;
}

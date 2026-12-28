import React from "react";
import mark from "../assets/prepx-mark.svg";

// The adjacent heading supplies the accessible brand name.
export default function BrandMark({size=28}) {
  return <img src={mark} alt="" width={size} height={size} aria-hidden="true" style={{display:"inline-block",flexShrink:0,verticalAlign:"middle"}}/>;
}

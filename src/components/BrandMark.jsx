import React from "react";
import {brand} from "../brand";
import mark from "../assets/prepx-mark.png";
import wordmark from "../assets/prepx-wordmark.webp";
import "./BrandMark.css";

// Compact app mark for decorative icon contexts.
export default function BrandMark({size=28}) {
  return <img className="prepx-brand-mark" src={mark} alt="" width={size} height={size} aria-hidden="true"/>;
}

// The approved 7B wordmark replaces separate icon + brand text.
export function BrandLogo({width=120}) {
  return <span className="prepx-brand-logo" style={{"--prepx-logo-width":`${width}px`}}>
    <img src={wordmark} alt={brand.name} width={width} height={Math.round(width*255/900)} draggable="false"/>
  </span>;
}

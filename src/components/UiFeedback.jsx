import React from "react";
import {Link} from "react-router-dom";
import AspirantIcon from "./AspirantIcon";
import "./UiFeedback.css";
export function LoadingState({label="Loading…",rows=3}){
 return <div className="vn-feedback vn-feedback-loading" role="status" aria-live="polite">
  <span className="vn-feedback-label">{label}</span>
  <div className="vn-skeleton-list" aria-hidden="true">{Array.from({length:rows},(_,i)=><div className="vn-skeleton-row" key={i}><span/><span/></div>)}</div>
 </div>;
}
export function ErrorState({message,onRetry,loading=false}){
 return <div className="vn-feedback vn-feedback-error">
  <p role="alert">{message}</p>
  {onRetry&&<button type="button" className="vn-feedback-action" disabled={loading} onClick={onRetry}>Try again</button>}
 </div>;
}
export function EmptyState({title,description,action,onAction,to,icon="book"}){
 return <div className="vn-feedback vn-feedback-empty">
  <AspirantIcon name={icon} size={26}/><strong>{title}</strong>
  {description&&<p>{description}</p>}
  {action&&(to?<Link className="vn-feedback-action" to={to}>{action}</Link>:onAction?<button type="button" className="vn-feedback-action" onClick={onAction}>{action}</button>:null)}
 </div>;
}

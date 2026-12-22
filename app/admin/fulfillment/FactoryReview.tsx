"use client";

import { useEffect, useRef, useState } from "react";
import css from "./fulfillment.module.css";

type Review = { hash:string; enabled:boolean; preview:{name:string; id:string;
  message:{from:string; to:string; subject:string; text:string}; files:{name:string; hash:string}[]}[] };

export function FactoryReview({number}:{number:string}) {
  const endpoint = "/api/admin/factory-release?number="+encodeURIComponent(number);
  const [review,setReview] = useState<Review>();
  const [notice,setNotice] = useState("Checking purchase orders and files.");
  const approved = useRef(false);
  useEffect(()=>{
    const controller = new AbortController();
    fetch(endpoint,{signal:controller.signal,cache:"no-store"}).then(async res=>{
      const result = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok) return setNotice(result.error);
      setReview(result);
      setNotice(result.enabled ? "Review every recipient, message and attachment before approving." : "Factory sending is disabled.");
    }).catch(()=>{if (!controller.signal.aborted) setNotice("Reload the order to check the factory files.");});
    return ()=>controller.abort();
  },[endpoint]);

  async function approve() {
    if (!review?.enabled || approved.current) return;
    approved.current=true;
    setReview({...review,enabled:false});
    setNotice("Recording your approval.");
    try {
      const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({approvedHash:review.hash})});
      const result=await response.json();
      setNotice(result.sent ? "Order accepted by the email provider." : result.error);
    } catch { setNotice("Connection interrupted. Check the provider receipts before retrying."); }
  }
  return <section className={css.card}>
    <h2>Factory release</h2>
    <p role="status">{notice}</p>
    {review?.preview.map((packet,i)=><article key={packet.id} className={css.piece}>
      <h3>{packet.name}</h3>
      <p>From {packet.message.from} to {packet.message.to}</p>
      <strong>{packet.message.subject}</strong>
      <p className={css.spec}>{packet.message.text}</p>
      {packet.files.map((file,j)=><p key={j}><a className={css.fileLink} target="_blank" rel="noreferrer" href={endpoint+"&file="+i+"-"+j+"&hash="+review.hash}>{file.name}</a></p>)}
    </article>)}
    <button type="button" disabled={!review?.enabled} className={css.button} onClick={approve}>Approve and send this order</button>
  </section>;
}

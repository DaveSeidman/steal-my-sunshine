import"./modulepreload-polyfill-BonPLR5H.js";import{t as e}from"./invitation-link-m36qCyu6.js";import{t}from"./reveal-sample-CEqE91jS.js";var n=`https://daveseidman.github.io/steal-my-sunshine/`,r=/\/preview-email-response\/?$/.test(location.pathname),i=new URL(`/steal-my-sunshine/`,location.origin),a=e(location.search),o=r?`final/?hash=`+t:`instructions/`+(a?`?`+new URLSearchParams({email:a}):``),s=new URL(o,n).href,c=`test-videos/relay-email-sequential-fades.gif`,l=/^\[([^[\]\r\n]+)\]$/,u=r?{subject:`It worked! The delivery arrived!`,previewText:`Your family’s in the sunshine line.`,body:`Hi [first name],

It worked! The delivery made it through,
And there’s a little sunshine waiting for you.

Your clip is in the sunshine line,
And now it’s your turn to shine!

[Watch your family shine]

Happy holidays,
The Seidmans 🫶`}:{subject:`Are you guys around?`,previewText:`We have a special delivery that needs a hand.`,body:`Hi [first name],

Could you help us with a special holiday delivery?

Gather up whoever's with you and we'll tell you what to do, it should only take a few minutes:

[Help with the delivery]

Thanks!
The Seidmans 🫶`},d=r?`sunshine-response-draft-v1`:`sunshine-invitation-draft-v1`,f=Object.keys(u),p=document.querySelector(`#draft`),m=document.querySelector(`#feedback`);function h(){let e=new FormData(p);return Object.fromEntries(f.map(t=>[t,String(e.get(t)??``)]))}function g(e){return e.replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e])}function _(e){let t=[],n=[];function r(){n.length&&t.push({kind:`text`,value:n.join(`
`)}),n=[]}for(let i of e.split(/\r?\n/)){let e=i.trim().match(l)?.[1].trim();e?(r(),t.push({kind:`button`,value:e})):i.trim()?n.push(i):r()}return r(),t}function v(e,t=!1){let a=new URL(c,t?i:n).href,l=t?new URL(o,i).href:s,u=_(e.body).map(({kind:e,value:t})=>e===`button`?`<p style="margin:18px 0"><a href="`+l+`" target="_blank" style="display:inline-block;padding:12px 19px;border-radius:25px;background-color:#ffd17e;color:#2d1921;font-weight:bold;text-decoration:none">`+g(t)+`</a></p>`:`<p style="margin:0 0 14px">`+g(t).replace(/\n/g,`<br>`)+`</p>`).join(``),d=`<a href="`+l+`" target="_blank" style="display:block"><img src="`+a+`" width="600" alt="Four scenes of families passing sunshine." style="display:block;width:100%;height:auto;border:0;border-radius:10px"></a>`;return[`<div style="display:none;opacity:0;max-height:0;overflow:hidden">`+g(e.previewText)+`</div>`,`<table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;color:#272228;font-family:Arial,sans-serif;font-size:16px;line-height:1.5">`,r?``:`<tr><td style="padding:8px 0 0">`+d+`</td></tr>`,`<tr><td style="padding:20px 4px 10px">`+u+`</td></tr></table>`].join(`
`)}function y(e,t=!1){return`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>`+g(e.subject)+`</title></head><body style="margin:0;padding:8px 16px 20px;background-color:#fff">`+v(e,t)+`</body></html>`}function b(){let e=h();document.querySelectorAll(`.preview-subject`).forEach(t=>{t.textContent=e.subject}),document.querySelectorAll(`.inbox-copy`).forEach(t=>{t.textContent=e.previewText});let t=y(e,!0);document.querySelectorAll(`iframe`).forEach(e=>{e.srcdoc=t})}var x=document.querySelector(`#draft-title`);x.textContent=r?`Delivery response email`:`Invitation email`,document.title=`Steal My Sunshine · `+x.textContent,document.querySelector(r?`#response-draft`:`#request-draft`).setAttribute(`aria-current`,`page`);var S=document.querySelector(`#destination`);S.href=new URL(o,i).href,S.textContent=r?`Open the sample reveal`:`Open the instructions`;var C=function(){try{let e=JSON.parse(localStorage.getItem(d)??`{}`),t=Object.fromEntries(f.map(t=>[t,typeof e?.[t]==`string`?e[t]:u[t]]));if(typeof e?.body!=`string`&&typeof e?.message==`string`){let n=typeof e.signature==`string`?e.signature.trim():``;t.body=e.message.trimEnd(),n&&!t.body.endsWith(n)&&(t.body=[t.body,n].filter(Boolean).join(`

`))}if(typeof e?.buttonText==`string`&&!t.body.split(/\r?\n/).some(e=>l.test(e.trim()))){let n=e.buttonText.replace(/[\[\]\r\n]/g,` `).trim();n&&(t.body=[t.body.trimEnd(),`[`+n+`]`].filter(Boolean).join(`

`))}return t}catch{return u}}();for(let e of f){let t=p.elements.namedItem(e);t.value=C[e]}b();var w;p.addEventListener(`submit`,e=>e.preventDefault()),p.addEventListener(`input`,()=>{window.clearTimeout(w),w=window.setTimeout(b,180);try{localStorage.setItem(d,JSON.stringify(h()))}catch{}}),document.querySelector(`#copy`).addEventListener(`click`,async()=>{let e=h(),t=_(e.body).map(({kind:e,value:t})=>e===`button`?t+`: `+s:t).join(`

`);try{await navigator.clipboard.write([new ClipboardItem({"text/html":new Blob([v(e)],{type:`text/html`}),"text/plain":new Blob([t],{type:`text/plain`})})]),m.textContent=`Formatted email copied. Add the subject separately when you paste it.`}catch{m.textContent=`Formatted copy is unavailable here. Download the email HTML instead.`}}),document.querySelector(`#download`).addEventListener(`click`,()=>{let e=new Blob([y(h())],{type:`text/html`}),t=URL.createObjectURL(e),n=document.createElement(`a`);n.href=t,n.download=`seidman-sunshine-invitation.html`,n.click(),window.setTimeout(()=>URL.revokeObjectURL(t),500),m.textContent=`Email HTML downloaded.`});
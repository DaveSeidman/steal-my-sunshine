import"./modulepreload-polyfill-BonPLR5H.js";import{t as e}from"./reveal-sample-CEqE91jS.js";var t=`https://daveseidman.github.io/steal-my-sunshine/`,n=/\/preview-email-response\/?$/.test(location.pathname),r=new URL(`/steal-my-sunshine/`,location.origin),i=n?`final/?hash=`+e:`instructions/`,a=new URL(i,t).href,o=`test-videos/relay-email-sequential-20fps.gif`,s=/^\[([^[\]\r\n]+)\]$/,c=n?{subject:`It worked! The delivery arrived!`,previewText:`Your family’s in the sunshine line.`,body:`Hi [first name],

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
The Seidmans 🫶`},l=n?`sunshine-response-draft-v1`:`sunshine-invitation-draft-v1`,u=Object.keys(c),d=document.querySelector(`#draft`),f=document.querySelector(`#feedback`);function p(){let e=new FormData(d);return Object.fromEntries(u.map(t=>[t,String(e.get(t)??``)]))}function m(e){return e.replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e])}function h(e){let t=[],n=[];function r(){n.length&&t.push({kind:`text`,value:n.join(`
`)}),n=[]}for(let i of e.split(/\r?\n/)){let e=i.trim().match(s)?.[1].trim();e?(r(),t.push({kind:`button`,value:e})):i.trim()?n.push(i):r()}return r(),t}function g(e,i=!1){let s=new URL(o,i?r:t).href,c=h(e.body).map(({kind:e,value:t})=>e===`button`?`<p style="margin:18px 0"><a href="`+a+`" target="_blank" style="display:inline-block;padding:12px 19px;border-radius:25px;background-color:#ffd17e;color:#2d1921;font-weight:bold;text-decoration:none">`+m(t)+`</a></p>`:`<p style="margin:0 0 14px">`+m(t).replace(/\n/g,`<br>`)+`</p>`).join(``),l=`<a href="`+a+`" target="_blank" style="display:block"><img src="`+s+`" width="600" alt="Four scenes of families passing sunshine." style="display:block;width:100%;height:auto;border:0;border-radius:10px"></a>`;return[`<div style="display:none;opacity:0;max-height:0;overflow:hidden">`+m(e.previewText)+`</div>`,`<table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;color:#272228;font-family:Arial,sans-serif;font-size:16px;line-height:1.5">`,n?``:`<tr><td style="padding:8px 0 0">`+l+`</td></tr>`,`<tr><td style="padding:20px 4px 10px">`+c+`</td></tr></table>`].join(`
`)}function _(e,t=!1){return`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>`+m(e.subject)+`</title></head><body style="margin:0;padding:8px 16px 20px;background-color:#fff">`+g(e,t)+`</body></html>`}function v(){let e=p();document.querySelectorAll(`.preview-subject`).forEach(t=>{t.textContent=e.subject}),document.querySelectorAll(`.inbox-copy`).forEach(t=>{t.textContent=e.previewText});let t=_(e,!0);document.querySelectorAll(`iframe`).forEach(e=>{e.srcdoc=t})}var y=document.querySelector(`#draft-title`);y.textContent=n?`Delivery response email`:`Invitation email`,document.title=`Steal My Sunshine · `+y.textContent,document.querySelector(n?`#response-draft`:`#request-draft`).setAttribute(`aria-current`,`page`);var b=document.querySelector(`#destination`);b.href=new URL(i,r).href,b.textContent=n?`Open the sample reveal`:`Open the instructions`;var x=function(){try{let e=JSON.parse(localStorage.getItem(l)??`{}`),t=Object.fromEntries(u.map(t=>[t,typeof e?.[t]==`string`?e[t]:c[t]]));if(typeof e?.body!=`string`&&typeof e?.message==`string`){let n=typeof e.signature==`string`?e.signature.trim():``;t.body=e.message.trimEnd(),n&&!t.body.endsWith(n)&&(t.body=[t.body,n].filter(Boolean).join(`

`))}if(typeof e?.buttonText==`string`&&!t.body.split(/\r?\n/).some(e=>s.test(e.trim()))){let n=e.buttonText.replace(/[\[\]\r\n]/g,` `).trim();n&&(t.body=[t.body.trimEnd(),`[`+n+`]`].filter(Boolean).join(`

`))}return t}catch{return c}}();for(let e of u){let t=d.elements.namedItem(e);t.value=x[e]}v();var S;d.addEventListener(`submit`,e=>e.preventDefault()),d.addEventListener(`input`,()=>{window.clearTimeout(S),S=window.setTimeout(v,180);try{localStorage.setItem(l,JSON.stringify(p()))}catch{}}),document.querySelector(`#copy`).addEventListener(`click`,async()=>{let e=p(),t=h(e.body).map(({kind:e,value:t})=>e===`button`?t+`: `+a:t).join(`

`);try{await navigator.clipboard.write([new ClipboardItem({"text/html":new Blob([g(e)],{type:`text/html`}),"text/plain":new Blob([t],{type:`text/plain`})})]),f.textContent=`Formatted email copied. Add the subject separately when you paste it.`}catch{f.textContent=`Formatted copy is unavailable here. Download the email HTML instead.`}}),document.querySelector(`#download`).addEventListener(`click`,()=>{let e=new Blob([_(p())],{type:`text/html`}),t=URL.createObjectURL(e),n=document.createElement(`a`);n.href=t,n.download=`seidman-sunshine-invitation.html`,n.click(),window.setTimeout(()=>URL.revokeObjectURL(t),500),f.textContent=`Email HTML downloaded.`});
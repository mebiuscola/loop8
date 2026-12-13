// Phone and tablet access through Tailscale Serve (docs/tasks/014-remote-access.md).
// The app still listens on 127.0.0.1 only. `tailscale serve` on this computer forwards
// https://<name>.<tailnet>.ts.net to it and adds the signed-in Tailscale account as
// Tailscale-User-Login (and removes any copy a client sent). A request is "remote" when it
// arrives under one of the allowed ts.net names or carries a proxy header; it is accepted only
// when remote access is on, the name is allowed and the account is allowed. Remote requests
// cannot change settings, delete, clear or merge anything, or reach the Antigravity request logs.

const LOCAL_HOST=/^(?:127\.0\.0\.1|localhost):\d+$/i;
const TS_NAME=/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+ts\.net$/;
const LOGIN=/^[^\s,;<>"']{1,254}$/;
// Headers a browser on this computer never sends, but a forwarding proxy does.
// Only Tailscale's own headers: some browser extensions add X-Forwarded-For to every request.
const PROXY_HEADERS=['tailscale-user-login','tailscale-user-name','tailscale-user-profile-pic'];
// Action segments (lower-case words joined by '-') that delete, clear or merge away content.
const DESTRUCTIVE=/^(?:[a-z]+-)*(?:delete|clear|merge)(?:-[a-z]+)*$/;

export const REMOTE_OFF=Object.freeze({enabled:false,hosts:[],logins:[]});

/** Lower-cases and de-duplicates; tolerates a missing or partial saved value (older settings files). */
export function normalizeRemote(raw){
 const list=(v,tidy=x=>x)=>[...new Set((Array.isArray(v)?v:[]).map(x=>tidy(String(x).trim().toLowerCase())).filter(Boolean))];
 const hostOnly=h=>h.replace(/^https?:\/\//,'').replace(/\/.*$/,'').replace(/:443$/,'');
 return {enabled:raw?.enabled===true,hosts:list(raw?.hosts,hostOnly),logins:list(raw?.logins)};
}

/** Throws a message the settings page can show. */
export function validateRemote(r){
 if(typeof r.enabled!=='boolean')throw Error('远程访问开关无效。');
 if(r.hosts.length>8||r.logins.length>8)throw Error('地址和账号各最多 8 个。');
 for(const h of r.hosts)if(!TS_NAME.test(h))throw Error(`"${h}" 不是 Tailscale 地址。请填写形如 desk.tail1234.ts.net 的地址。`);
 for(const l of r.logins)if(!LOGIN.test(l))throw Error(`"${l}" 不是有效的 Tailscale 账号。`);
 // An empty account list is allowed: every phone is refused, and the refused account is shown on this computer.
 if(r.enabled&&!r.hosts.length)throw Error('打开远程访问前，请至少填写一个地址。');
 return r;
}

/** RFC 2047 "Q" encoded words, which Tailscale uses for non-ASCII header values. */
function decodeHeader(v){
 return String(v||'').replace(/=\?utf-8\?q\?([^?]*)\?=/gi,(_,q)=>{try{return decodeURIComponent(q.replace(/_/g,' ').replace(/=([0-9a-f]{2})/gi,'%$1'));}catch{return q;}}).trim();
}

/**
 * Decides who is asking. Returns {ok:true,remote:false} for this computer,
 * {ok:true,remote:true,login,host} for an allowed phone or tablet, or {ok:false,error,rejected?}.
 */
export function classifyRequest(headers,remote){
 const host=String(headers.host||'').toLowerCase(),origin=headers.origin;
 const proxied=PROXY_HEADERS.some(h=>headers[h]!==undefined);
 if(LOCAL_HOST.test(host)&&!proxied){
  if(origin&&origin.toLowerCase()!==`http://${host}`)return {ok:false,error:'拒绝跨站请求。'};
  return {ok:true,remote:false};
 }
 const name=host.replace(/:443$/,'');
 if(!remote.enabled||!remote.hosts.includes(name))return {ok:false,error:'只允许本机访问。'};
 if(origin&&origin.toLowerCase()!==`https://${name}`)return {ok:false,error:'拒绝跨站请求。'};
 const login=decodeHeader(headers['tailscale-user-login']).toLowerCase();
 if(!login)return {ok:false,error:'请通过 Tailscale 访问（用 tailscale serve 转发，不要用 funnel 或其他转发方式）。'};
 if(!remote.logins.includes(login))return {ok:false,error:`Tailscale 账号 ${login} 未被允许。请在电脑上的 设置 → 手机和平板 里允许它。`,rejected:{host:name,login}};
 return {ok:true,remote:true,login,host:name};
}

/** What a phone or tablet may not do; returns the message to show, or '' when allowed. */
export function remoteRefusal(method,pathname){
 let parts;
 // Decoded the same way the routes decode them, so %64elete is still "delete".
 try{parts=pathname.split('/').filter(Boolean).map(decodeURIComponent);}catch{return '无效地址。';}
 if(parts[0]!=='api')return '';
 if(pathname==='/api/remote-access'&&method!=='GET')return '远程访问的设置只能在电脑上修改。';
 if(parts[1]==='usage')return '用量统计仅限本机查看和记录。';
 if(parts[1]==='settings'&&method!=='GET')return '设置只能在电脑上修改。';
 if(parts[1]==='asr'&&method!=='GET')return '语音识别组件只能在电脑上下载。';
 if(parts[1]==='chatgpt'&&['login','disconnect'].includes(parts[2]))return '账号登录和退出只能在电脑上操作。';
 if(parts[1]==='acp'&&parts[2]!=='jobs'&&parts[2]!=='timings')return '这项操作只能在电脑上进行。';
 if(method==='DELETE'||parts.some(p=>DESTRUCTIVE.test(p)))return '删除、清除和合并只能在电脑上操作。';
 return '';
}

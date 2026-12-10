const { createServer } = require('node:http');
const { createHash, randomBytes } = require('node:crypto');

const host = '127.0.0.1';
const port = 43871;
const route = '/daymark-auth';
const redirect = 'http://' + host + ':' + port + route;

function googleSignIn({ origin, key, openBrowser, signal, request = fetch }) {
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(origin) || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
    throw Error('Google sign-in is unavailable for this build.');
  }
  const verifier = randomBytes(32).toString('base64url');
  const authorize = new URL('/auth/v1/authorize', origin);
  authorize.search = new URLSearchParams({
    provider:'google', redirect_to:redirect, code_challenge:createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method:'s256', prompt:'select_account'
  }).toString();

  return new Promise((resolve,reject)=>{
    let finished=false;
    let exchanging=false;
    function finish(error,session) {
      if (finished) return;
      finished=true;
      clearTimeout(timeout);
      signal.removeEventListener('abort',cancel);
      server.close();
      server.closeIdleConnections();
      if (error) reject(error);
      else resolve(session);
    }
    function cancel() { finish(Error('Google sign-in canceled.')); }
    const server=createServer(async(req,res)=>{
      const callback=new URL(redirect);
      callback.search=(req.url||'').slice(route.length);
      const headers={'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Connection':'close'};
      if(req.method!=='GET'||req.headers.host!==host+':'+port||!req.url?.startsWith(route+'?')||exchanging||finished) {
        res.writeHead(404,headers).end();
        return;
      }
      const code=callback.searchParams.get('code');
      if (!code || !/^[A-Za-z0-9_-]{16,1024}$/.test(code)) {
        if (callback.searchParams.has('error')) {
          const description=callback.searchParams.get('error_description')||'';
          const cannotCreate=/database error saving new user|daymark online signup limit reached/i.test(description);
          const message=cannotCreate?'Google could not create a Daymark account.':'Google sign-in was canceled or denied.';
          res.writeHead(400,headers).end(message+' Return to Daymark.');
          finish(Error(message));
        } else {
          res.writeHead(400,headers).end('Missing Google sign-in code.');
        }
        return;
      }
      exchanging=true;
      try {
        const result=await request(origin+'/auth/v1/token?grant_type=pkce',{
          method:'POST',headers:{apikey:key,'Content-Type':'application/json'},
          body:JSON.stringify({auth_code:code,code_verifier:verifier}),
          signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])
        });
        const session=await result.json();
        if (!result.ok || !session.access_token || !session.refresh_token || !session.user) throw Error('Google sign-in could not be verified.');
        res.writeHead(200,headers).end('Signed in to Daymark. You can close this tab and return to the app.');
        finish(null,session);
      } catch {
        res.writeHead(400,headers).end('Could not complete sign-in. Return to Daymark to try again.');
        finish(Error('Google sign-in could not be completed. Please try again.'));
      }
    });
    const timeout=setTimeout(()=>finish(Error('Google sign-in timed out. Please try again.')),120000);
    signal.addEventListener('abort',cancel,{once:true});
    if(signal.aborted) { cancel(); return; }
    server.once('error',()=>finish(Error('Daymark could not open the local sign-in callback. Close other sign-in attempts and retry.')));
    server.listen(port,host,()=>{
      if(finished) return;
      Promise.resolve().then(()=>openBrowser(authorize.href)).catch(()=>finish(Error('Daymark could not open your browser.')));
    });
  });
}
module.exports={googleSignIn};

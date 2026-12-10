const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {googleSignIn}=require('../electron/google-auth.cjs');

const origin='https://example.supabase.co';
const key='sb_publishable_testkey';

test('Google sign-in receives a loopback code and exchanges it with the matching PKCE verifier',async()=>{
  const controller=new AbortController();
  let challenge;
  const expected={access_token:'access',refresh_token:'refresh',user:{id:'test'}};
  const result=await googleSignIn({
    origin,key,signal:controller.signal,
    openBrowser:async address=>{
      const auth=new URL(address);
      assert.equal(auth.origin,origin);
      assert.equal(auth.searchParams.get('provider'),'google');
      challenge=auth.searchParams.get('code_challenge');
      const redirect=new URL(auth.searchParams.get('redirect_to'));
      assert.equal(redirect.hostname,'127.0.0.1');
      assert.equal((await fetch(new URL('/unrelated',redirect))).status,404);
      redirect.searchParams.set('code','example-authorization-code');
      assert.equal((await fetch(redirect)).status,200);
    },
    request:async(address,options)=>{
      assert.equal(address,origin+'/auth/v1/token?grant_type=pkce');
      const exchange=JSON.parse(options.body);
      assert.equal(exchange.auth_code,'example-authorization-code');
      assert.equal(createHash('sha256').update(exchange.code_verifier).digest('base64url'),challenge);
      return Response.json(expected);
    }
  });
  assert.deepEqual(result,expected);
});

test('canceling Google sign-in releases the callback for the next attempt',async()=>{
  for(let trial=0;trial<2;trial++) {
    const controller=new AbortController();
    await assert.rejects(googleSignIn({origin,key,signal:controller.signal,openBrowser:()=>controller.abort()}),/canceled/);
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { checkGoogle } from "../src/google-link.mjs";
import { createLive } from "../src/live.mjs";
import { memoryStore } from "../src/store-memory.mjs";
const event = {triggerSource:"PreSignUp_ExternalProvider",userName:"Google_123",request:{userAttributes:{email:"example@gmail.com",email_verified:"true"}}};
const user = {Enabled:true,Username:"local",UserStatus:"CONFIRMED",UserAttributes:Object.entries({...event.request.userAttributes,sub:"abc"}).map(([Name,Value])=>({Name,Value}))};
test("password signup passes unchanged",async()=>{
  const local={triggerSource:"PreSignUp_SignUp"};
  assert.equal(await checkGoogle(local,{}),local);
});
test("first Google signup has no existing account to link",async()=>{
  assert.equal(await checkGoogle(event,{find:async()=>null}),event);
});
test("only link after donor approval and preserve the local username",async()=>{
  let target;
  await checkGoogle(event,{find:async()=>user,consume:async id=>id==="abc",link:async(...args)=>{target=args}});
  assert.deepEqual(target,["local","123"]);
});
test("reject unsafe matches without linking",async()=>{
  let calls=0;
  for(const candidate of [user,{...user,Enabled:false},{...user,UserMFASettingList:["SOFTWARE_TOKEN_MFA"]},{...user,UserStatus:"UNCONFIRMED"},{...user,UserAttributes:user.UserAttributes.slice(1)}]){
    await assert.rejects(checkGoogle(event,{find:async()=>candidate,consume:async()=>candidate!==user,link:async()=>calls++}),/existing password/);
  }
  assert.equal(calls,0);
});
test("fail closed on unverified claims and lookup failure",async()=>{
  await assert.rejects(checkGoogle({...event,request:{userAttributes:{email_verified:"false"}}},{}),/verify/);
  await assert.rejects(checkGoogle(event,{find:async()=>{throw Error("lookup")}}),/lookup/);
});
test("only signed-in donor can create their own five minute approval",async()=>{
  const store=memoryStore(),live=createLive({store,now:()=>100000});
  await assert.rejects(live.prepareGoogleLink(null),/sign in/);
  await live.prepareGoogleLink({donor:"mine"});
  assert.equal((await store.get("LIVE#GOOGLE#mine","LINK")).expires,400);
});

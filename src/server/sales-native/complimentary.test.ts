import {beforeEach,describe,expect,it,vi} from 'vitest'
const mocks=vi.hoisted(()=>({rpc:vi.fn()}))
vi.mock('@/shared/db/supabaseAdmin',()=>({supabaseAdmin:()=>({rpc:mocks.rpc})}))
import {membershipColumns,membershipPdfColumns,complimentaryEnabled,complimentaryCode,complimentaryDigest,codeInput,redeemComplimentary,complimentaryInput} from './complimentary'
describe('complimentary patient boundary',()=>{
 beforeEach(()=>{vi.stubEnv('LILLY_COMPLIMENTARY_SCHEMA_READY','true');vi.stubEnv('LILLY_COMPLIMENTARY_ENABLED','true');mocks.rpc.mockReset()})
 it('preserves existing reads and blocks redemption until both migrations are verified',async()=>{
  vi.stubEnv('LILLY_COMPLIMENTARY_SCHEMA_READY',undefined)
  for(const columns of [membershipColumns(),membershipPdfColumns()]){
   expect(columns).not.toMatch(/funding_type|complimentary_benefit_id/)
  }
  expect((await redeemComplimentary('auth','org',{})).status).toBe(404)
  expect(mocks.rpc).not.toHaveBeenCalled()
 })
 it('keeps existing complimentary coverage visible when new issuance stops',()=>{
  vi.stubEnv('LILLY_COMPLIMENTARY_ENABLED','false')
  expect(complimentaryEnabled()).toBe(false)
  for(const columns of [membershipColumns(),membershipPdfColumns()]){
   expect(columns).toContain('funding_type,complimentary_benefit_id')
  }
 })
 it('generates distinct 256-bit codes and stable digests without retaining plaintext',()=>{
  const codes=new Set(Array.from({length:200},complimentaryCode));expect(codes.size).toBe(200)
  for(const code of Array.from(codes)){expect(codeInput.safeParse({code,preview:true}).success).toBe(true);expect(complimentaryDigest(code)).toMatch(/^[a-f0-9]{64}$/)}
 })
 it('fails closed while disabled without touching storage',async()=>{
  vi.stubEnv('LILLY_COMPLIMENTARY_ENABLED','false');expect((await redeemComplimentary('auth','org',{})).status).toBe(404);expect(mocks.rpc).not.toHaveBeenCalled()
 })
 it('counts malformed guesses against the authenticated identity',async()=>{
  mocks.rpc.mockResolvedValue({data:true,error:null});expect((await redeemComplimentary('auth','org',{code:'bad',preview:true})).status).toBe(422)
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('native_sales_complimentary_admit',{p_subject:complimentaryDigest('patient:auth')})
 })
 it('rejects quota failures before parsing and redeeming',async()=>{
  mocks.rpc.mockResolvedValue({data:false,error:null});expect((await redeemComplimentary('auth','org',{code:complimentaryCode(),preview:false})).status).toBe(429);expect(mocks.rpc).toHaveBeenCalledTimes(1)
 })
 it('refuses injected plan, duration, beneficiary or organization',async()=>{
  for(const field of ['plan','months','authId','organizationId']){
   mocks.rpc.mockResolvedValue({data:true,error:null});const response=await redeemComplimentary('auth','org',{code:complimentaryCode(),preview:false,[field]:'injected'});expect(response.status).toBe(422)
  }
 })
 it('passes only code digest and authenticated scope into atomic redemption',async()=>{
  const code=complimentaryCode();mocks.rpc.mockResolvedValueOnce({data:true,error:null}).mockResolvedValueOnce({data:{status:'ACTIVE'},error:null})
  expect((await redeemComplimentary('verified-auth','server-org',{code,preview:false})).status).toBe(200)
  expect(mocks.rpc).toHaveBeenLastCalledWith('native_sales_complimentary_redeem',{p_org:'server-org',p_auth:'verified-auth',p_code_hash:complimentaryDigest(code),p_preview:false})
  expect(JSON.stringify(mocks.rpc.mock.calls)).not.toContain(code)
 })
 it('does not expose database errors or code existence details',async()=>{
  mocks.rpc.mockResolvedValueOnce({data:true,error:null}).mockResolvedValueOnce({data:null,error:{message:'COMPLIMENTARY_CODE_UNAVAILABLE secret'}})
  const response=await redeemComplimentary('auth','org',{code:complimentaryCode(),preview:false});expect(response.status).toBe(409);expect(await response.json()).toEqual({code:'COMPLIMENTARY_UNAVAILABLE'})
 })
 it('requires a beneficiary for direct activation',()=>{
  expect(complimentaryInput.safeParse({action:'ISSUE',requestKey:crypto.randomUUID(),plan:'MAX',months:3,reason:'Support',contactId:null,campaign:null,method:'ADMIN_DIRECT',validFrom:'2026-01-01T00:00:00Z',redeemBefore:'2027-01-01T00:00:00Z'}).success).toBe(false)
 })
 // NOTE ON CONCURRENCY: `supabaseAdmin` is mocked above, so nothing here talks to a real
 // Postgres connection, and this test cannot exercise the `FOR UPDATE` row lock inside
 // `native_sales_complimentary_redeem` the way two genuinely overlapping database
 // transactions would. This is a best-effort simulation of the *contract* two concurrent
 // callers should observe at the HTTP layer (exactly one ACTIVE success, the other a clean,
 // non-leaking rejection) -- it proves `redeemComplimentary` reports whatever the RPC layer
 // decided without adding its own race or double-activation, not that the database itself
 // serializes correctly. The real, two-session concurrency exercise against a live local
 // Supabase Postgres lives in scripts/qa/complimentary-concurrent-redemption.sh, wired into
 // the `e2e-shard` CI job -- this sandbox has no Docker/local Supabase to run that script, so
 // it is unverified until CI runs it.
 it('simulates two concurrent redemptions of the same code resolving to one winner and one clean rejection',async()=>{
  const code=complimentaryCode()
  let redemptionsGranted=0
  mocks.rpc.mockImplementation(async(fn:string)=>{
   if(fn==='native_sales_complimentary_admit')return {data:true,error:null}
   if(fn==='native_sales_complimentary_redeem'){
    redemptionsGranted+=1
    // The first caller to reach this point wins, mirroring what the real `FOR UPDATE` lock on
    // the benefit row guarantees serially: only one request ever observes status='PENDING'.
    if(redemptionsGranted===1)return {data:{membershipId:'m-1',status:'ACTIVE'},error:null}
    return {data:null,error:{message:'COMPLIMENTARY_CODE_UNAVAILABLE'}}
   }
   throw new Error(`unexpected rpc ${fn}`)
  })
  const [first,second]=await Promise.all([
   redeemComplimentary('patient-a','org',{code,preview:false}),
   redeemComplimentary('patient-b','org',{code,preview:false}),
  ])
  const statuses=[first.status,second.status].sort()
  expect(statuses).toEqual([200,409])
  const rejected=first.status===409?first:second
  expect(await rejected.json()).toEqual({code:'COMPLIMENTARY_UNAVAILABLE'})
  const accepted=first.status===200?first:second
  expect((await accepted.json()).data.status).toBe('ACTIVE')
 })
})

// The canonical database dates also end coverage; this projection preserves the
// exact benefit status and timestamp when housekeeping has not run yet.

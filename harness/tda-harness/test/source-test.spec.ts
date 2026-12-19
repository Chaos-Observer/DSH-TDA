import {expect,it} from 'vitest';
import {runSourceTest} from '../src/source-test.ts';
it('allows a real suite to finish beyond the previous deadline',async()=>{
 const result=await runSourceTest('value.cjs','module.exports=7','slow.test.cjs',
 "require('node:test')('slow',async()=>{await new Promise(r=>setTimeout(r,4700));require('node:assert/strict').equal(require('./value.cjs'),7)})");
 expect(result.passed).toBe(true);
 expect(result.detail).toContain('通过 1 / 1');
});
it('terminates a non-finishing suite and reports the actual deadline',async()=>{
 const result=await runSourceTest('value.cjs','module.exports=7','hung.test.cjs',
 "require('node:test')('hung',()=>new Promise(()=>{setInterval(()=>{},1000)}))");
 expect(result.passed).toBe(false);
 expect(result.detail).toContain('超过 12 秒时限');
});
it('distinguishes excessive output from a deadline',async()=>{
 const result=await runSourceTest('value.cjs','module.exports=7','noisy.test.cjs',
 "console.log('x'.repeat(100000));require('node:test')('ok',()=>{})");
 expect(result.passed).toBe(false);
 expect(result.detail).toContain('输出超限');
});

// Exercise the helper with a fake gcloud. No Google credentials or network are used.
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';

const root=await mkdtemp(join(tmpdir(),'mes-conges-cloud-test-'));
try {
 const bin=join(root,'bin');await mkdir(bin);
 const fake=join(bin,'gcloud');
 await writeFile(fake,`#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$TRACE"
if [[ "$1 $2" == 'auth list' ]]; then printf '%s\\n' "\${FAKE_ACCOUNT:-}"; exit 0; fi
if [[ "$1 $2" == 'projects describe' ]]; then [[ "\${FAIL_DESCRIBE:-}" != 1 ]] || exit 1; echo "$3"; fi
if [[ "$1 $2" == 'projects create' && "\${FAIL_CREATE:-}" == 1 ]]; then exit 1; fi
if [[ "$1 $2" == 'services enable' && "\${FAIL_ENABLE:-}" == 1 ]]; then exit 1; fi
exit 0
`,{mode:0o755});
 let count=0;
 async function run(input,extra={}) {
  const trace=join(root,`trace-${count++}`);
  const child=spawnSync('bash',[resolve('scripts/setup-google-cloud.sh')],{input,encoding:'utf8',env:{...process.env,PATH:bin+':'+process.env.PATH,TRACE:trace,FAKE_ACCOUNT:'owner@example.test',...extra}});
  const calls=await readFile(trace,'utf8').catch(()=> '');return {code:child.status,out:child.stdout+child.stderr,calls};
 }
 const absent=await run('',{FAKE_ACCOUNT:''});assert.notEqual(absent.code,0);assert.match(absent.out,/Aucun compte/);assert.doesNotMatch(absent.calls,/projects|services/);
 const invalid=await run('1\ninvalid;bad\nOUI\n');assert.notEqual(invalid.code,0);assert.doesNotMatch(invalid.calls,/projects|services/);
 const denied=await run('1\nmes-conges-2026\nNON\n');assert.equal(denied.code,0);assert.match(denied.out,/Annulé/);assert.doesNotMatch(denied.calls,/services enable|projects create/);
 const existing=await run('1\nmes-conges-2026\nOUI\n');assert.equal(existing.code,0);assert.match(existing.calls,/projects describe mes-conges-2026/);assert.match(existing.calls,/services enable drive.googleapis.com --project=mes-conges-2026 --quiet/);assert.doesNotMatch(existing.calls,/projects create|config set/);assert.match(existing.out,/ne connecte pas/);
 const created=await run('2\nmes-conges-2026\nOUI\n');assert.equal(created.code,0);assert.match(created.calls,/projects create mes-conges-2026 --name=Mes Congés --quiet/);assert.match(created.calls,/services enable/);
 const creationFailure=await run('2\nmes-conges-2026\nOUI\n',{FAIL_CREATE:'1'});assert.notEqual(creationFailure.code,0);assert.doesNotMatch(creationFailure.calls,/services enable/);
 const enableFailure=await run('2\nmes-conges-2026\nOUI\n',{FAIL_ENABLE:'1'});assert.notEqual(enableFailure.code,0);assert.match(enableFailure.out,/le projet restera créé/i);assert.doesNotMatch(enableFailure.out,/Drive API activée sur le projet sélectionné/);
 const inaccessible=await run('1\nmes-conges-2026\nOUI\n',{FAIL_DESCRIBE:'1'});assert.notEqual(inaccessible.code,0);assert.doesNotMatch(inaccessible.calls,/services enable/);
 console.log('PASS: Google Cloud helper safeguards (mock gcloud).');
} finally {await rm(root,{recursive:true,force:true});}

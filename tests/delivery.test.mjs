import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
import {assertDelivered} from '../scripts/summary.mjs';


test('only a complete ready deployment can promote its image',()=>{
    const deployment={metadata:{generation:2},spec:{replicas:1,template:{spec:{containers:[{image:'wanted'}]}}},status:{observedGeneration:2,updatedReplicas:1,readyReplicas:1,availableReplicas:1,replicas:1}};
    const check=items=>spawnSync('jq',['-e','--arg','image','wanted','-f','scripts/ready.jq'],{input:JSON.stringify({items})}).status;
    assert.equal(check([deployment]),0);
    assert.equal(check([]),1);
    assert.equal(check([{...deployment,status:{...deployment.status,readyReplicas:0}}]),1);
    const wrong=structuredClone(deployment);
    wrong.spec.template.spec.containers.push({image:'other'});
    assert.equal(check([deployment,wrong]),1);
});

test('a planned target needs matching evidence through verify',()=>{
    const needs=Object.fromEntries(['plan','build','scan','deploy','verify'].map(stage=>[stage,{result:'success'}]));
    const target={env:'prod',tag:'sha-abc',sha:'abc'};
    const success={...target,digest:'wanted',outcome:'success'};
    const reports={plan:{deployments:[target]},builds:[{...success,image:'registry/app'}],scans:[{tag:target.tag,image:'registry/app@wanted',outcome:'clean',enforced:true}],deploys:[success],verifies:[success]};
    assertDelivered(reports,needs);
    for(const scans of [[],[{...reports.scans[0],image:'registry/app:sha-abc'}],[{...reports.scans[0],image:'registry/app@other'}],[{...reports.scans[0],outcome:'error'}]]){
        assert.throws(()=>assertDelivered({...reports,scans},needs),/Incomplete/);
    }
    assertDelivered({plan:{deployments:[]}},needs);
    assert.throws(()=>assertDelivered(reports,{...needs,deploy:{result:'skipped'}}),/Incomplete/);
    for(const verifies of [[],[{...success,superseded:true}],[{...success,digest:'other'}]]){
        assert.throws(()=>assertDelivered({...reports,verifies},needs),/Incomplete/);
    }
});

test('the registry preflight retries DNS failure, accepts only the 401 challenge and stops after three tries',()=>{
    const probe = sequence => spawnSync('bash',['-c',`
        curl() {
            [[ "$*" == *"--max-time 8 --connect-timeout 4"* && "\${!#}" == "https://registry.test/v2/" ]] || return 1
            read -r code || return 1
            [ "$code" != dns ] || return 6
            echo "$code"
        }
        sleep() { :; }
        export REGISTRY=registry.test
        source scripts/registry-ready.sh
    `],{input:sequence}).status;
    assert.equal(probe('dns\n401\n'),0);
    assert.equal(probe('200\n401\n'),0);
    assert.equal(probe('dns\n200\n401\n'),0);
    assert.equal(probe('dns\n200\n403\n401\n'),1);
});

test('staging refuses another checkout and malformed or injected digests', async t => {
    const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs');
    const {tmpdir}=await import('node:os');
    const dir=mkdtempSync(tmpdir()+'/stage-');
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const sha=spawnSync('git',['rev-parse','HEAD']).stdout;
    const valid='sha256:'+'a'.repeat(64)+'\n';
    const read=(commit,digest)=>{
        writeFileSync(dir+'/commit',commit);
        writeFileSync(dir+'/digest',digest);
        return spawnSync('bash',['scripts/staged-digest.sh',dir]);
    };
    assert.equal(read(sha,valid).stdout.toString(),valid);
    assert.notEqual(read('f'.repeat(40)+'\n',valid).status,0);
    for(const digest of ['sha-1234567',valid+'extra=input\n',valid+'\n','sha256:a\n']){
        assert.notEqual(read(sha,digest).status,0);
    }
});

test('deployment stops before downloading tools if a signature is absent or evidence was altered', async t => {
    const { mkdtempSync, writeFileSync, mkdirSync, rmSync, copyFileSync, existsSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(tmpdir() + '/proof-');
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const stage = dir + '/studio-stage';
    mkdirSync(stage);
    const digest = 'sha256:' + 'b'.repeat(64);
    writeFileSync(stage + '/commit', spawnSync('git', ['rev-parse', 'HEAD']).stdout);
    writeFileSync(stage + '/digest', digest + '\n');
    writeFileSync(dir + '/sbom.cdx.json', '{"bomFormat":"CycloneDX","components":[{}]}');
    writeFileSync(dir + '/provenance.json', '{"buildType":"https://mobyproject.org/buildkit@v1"}');
    writeFileSync(dir + '/curl', '#!/bin/sh\ntouch "$RUNNER_TEMP/download"\nexit 1\n', { mode: 0o755 });
    const check = run => spawnSync('bash', ['scripts/evidence.sh', 'verify', 'registry.internal.jterrazz.com/demo@' + digest, dir], {
        env: { ...process.env, RUNNER_TEMP: dir, GITHUB_REPOSITORY: 'owner/demo', GITHUB_RUN_ID: run, PATH: dir + ':' + process.env.PATH },
    }).status;

    assert.notEqual(check('1'), 0);
    copyFileSync(dir + '/studio-release.json', dir + '/release.json');
    assert.notEqual(check('1'), 0);
    writeFileSync(dir + '/signature.sigstore.json', '{}');
    assert.notEqual(check('2'), 0);
    writeFileSync(dir + '/sbom.cdx.json', '{"bomFormat":"CycloneDX","components":[{},{}]}');
    assert.notEqual(check('1'), 0);
    assert.equal(existsSync(dir + '/download'), false);
});

test('the BuildKit predicate must come from the digest returned by Buildx', async () => {
    const { readFileSync } = await import('node:fs');
    const script = readFileSync('actions/build-image/action.yaml', 'utf8');
    const filter = script.split('jq -ce --arg digest "$DIGEST" \'')[1].split("' <<<")[0];
    const predicate = { buildType: 'https://mobyproject.org/buildkit@v1' };
    const extract = (digest, provenance) => spawnSync('jq', ['-ce', '--arg', 'digest', 'expected', filter], {
        input: JSON.stringify({ 'containerimage.digest': digest, 'buildx.build.provenance': provenance }),
    });

    assert.deepEqual(JSON.parse(extract('expected', predicate).stdout), predicate);
    assert.notEqual(extract('other', predicate).status, 0);
    assert.notEqual(extract('expected', {}).status, 0);
});

test('delivery rejects failed planning, duplicate receipts and a missing deployment', () => {
    const plan = {deployments: []};
    const needs = {plan: {result:'success'}};
    assert.throws(() => assertDelivered({plan}, {plan:{result:'failure'}}));
    assert.throws(() => assertDelivered({}, needs));
    for (const key of ['builds','scans','deploys','verifies']) {
        assert.throws(() => assertDelivered({plan,[key]:[{},{}]}, needs), /Duplicate/);
    }
    assert.throws(() => assertDelivered({plan:{deployments:[{env:'prod'}]}, builds:[], deploys:[], verifies:[]}, needs), /Incomplete/);
});

test('the chart namespace has exactly two string slots for the app and environment', () => {
    const namespace = pattern => spawnSync('bash', ['-c',
        'source scripts/chart.sh && chart_namespace "$1" app prod', 'bash', pattern,
    ], { encoding: 'utf8' });
    assert.equal(namespace('%s-%s').stdout, 'app-prod\n');
    assert.equal(namespace('team-%s-on-%s-ns').stdout, 'team-app-on-prod-ns\n');
    for (const invalid of ['%s', '%s-%s-%s', '%d-%s', '%s-%%-%s']) {
        assert.notEqual(namespace(invalid).status, 0);
    }
});

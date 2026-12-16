import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
import {notify} from '../scripts/notify-failure.mjs';
import {assertDelivered} from '../scripts/summary.mjs';

test('only failed main runs on the same repository reach Slack',async()=>{
    const run={event:'push',head_branch:'main',conclusion:'failure',id:42,head_repository:{full_name:'a/b'}};
    const messages=[];
    const send=async(_,options)=>{messages.push(JSON.parse(options.body));return new Response('ok');};
    const url='https://hooks.slack.com/services/fixture';
    for (const other of [{event:'pull_request'},{conclusion:'success'},{conclusion:'cancelled'},{head_branch:'test'},{head_repository:{full_name:'fork/b'}}]) {
        assert.equal(await notify({...run,...other},'a/b',url,send),false);
    }
    assert.equal(await notify(run,'a/b',url,send),true);
    assert.deepEqual(messages,[{text:'CI failed on a/b main. <https://github.com/a/b/actions/runs/42|Open the failed run> and inspect the first failing step.'}]);
    await assert.rejects(notify(run,'a/b',url,async()=>new Response('no',{status:503})),/delivery failed/);
    await assert.rejects(notify(run,'a/b','',send),/Missing/);
});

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
    const reports={plan:{deployments:[target]},builds:[success],deploys:[success],verifies:[success]};
    assertDelivered(reports,needs);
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
    assert.equal(probe('dns\n200\n403\n401\n'),1);
});

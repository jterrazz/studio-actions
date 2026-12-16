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

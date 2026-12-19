import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const digest = n => 'sha256:' + String(n).repeat(64);

function prune(t, fault) {
    const dir = mkdtempSync(join(tmpdir(), 'prune-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const stub = (name, code) => writeFileSync(join(dir, name), '#!/bin/bash\nset -eu\n'+code, {mode:0o700});
    stub('kubectl', `
        case "$*" in
          *app-prod*) n=1 ;;
          *app-staging*) [[ $FAULT != inventory ]] || exit 22; n=2 ;;
          *) exit 1 ;;
        esac
        jq -n --arg n "$n" '{items:[("Deployment","ReplicaSet") as $k | {kind:$k,spec:{template:{spec:{containers:[{image:("test/app@sha256:"+($n*64))}]}}}}]}'
    `);
    stub('curl', `
        case "$*" in
          *tags/list*)
            touch "$7"
            echo '{"name":"app","tags":["v1","v2","v3","v4","v5","verified-prod-1-1","verified-prod-2-1","verified-staging-8-1","v6"]}' ;;
          *DELETE*)
            echo "$*" | grep -oE 'sha256:[0-9]{64}' >> "$LOG"
            [[ $FAULT != refuse ]] || exit 22 ;;
          *)
            case "$*" in
              *verified-prod-1-1) n=3 ;;
              *verified-prod-2-1) n=1 ;;
              *verified-staging-8-1) n=4 ;;
              *v6) [[ $FAULT != head ]] || exit 22; n=5 ;;
              *) n=\${!#}; n=\${n: -1} ;;
            esac
            printf 'Docker-Content-Digest: sha256:%064d\\n' 0 | tr 0 "$n" ;;
        esac
    `);
    const log = join(dir,'deletions');
    const result = spawnSync('bash',['scripts/prune.sh','app'], {
        encoding:'utf8', env:{PATH:dir+':'+process.env.PATH, REGISTRY:'test', REGISTRY_PUSH_USERNAME:'fixture',
          REGISTRY_PUSH_PASSWORD:'fixture', FAULT:fault, ENVIRONMENTS:'["prod","staging"]', KEEP_VERSIONS:'0', LOG:log}
    });
    return {...result, removed:existsSync(log)?readFileSync(log,'utf8').trim().split('\n'):[]};
}

test('protects both environments and their verified digests, deletes aliases once', t => {
    const result = prune(t, '');
    assert.equal(result.status,0,result.stderr);
    assert.deepEqual(result.removed,[digest(5)]);
    assert.match(result.stdout,/Pruned 1 manifests/);
});

for (const fault of ['inventory', 'head', 'refuse']) {
    test('registry prune fails closed on '+fault,t=>{
        const result = prune(t, fault);
        assert.notEqual(result.status,0);
        assert.deepEqual(result.removed,fault==='refuse'?[digest(5)]:[]);
        if(fault==='refuse')assert.match(result.stderr,/Pruned 0 manifests/);
    });
}

import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {cp, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {promisify} from 'node:util';
import {compareVersions, descriptionMinimum, readCatalog, stableVersion} from './catalog.mjs';
import {ompBinaryPath} from './download-omp.mjs';

const run = promisify(execFile);
const root = resolve(import.meta.dirname, '..');
const catalogFile = '.omp-plugin/marketplace.json';
const readJson = async file => JSON.parse(await readFile(file, 'utf8'));
const {catalog} = await readCatalog();
const omni = catalog.plugins.find(p => p.name === 'omniroute');
assert.equal(omni?.source.repo, 'Actu4l-Human/omp-omniroute');
const id = `omniroute@${catalog.name}`;
const published = process.argv.includes('--published');
const isolated = ['--no-lsp','--no-skills','--no-rules','--no-context-files','--no-session','--no-title'];

async function smoke(entries, binary, expectedVersion) {
  const hasOmni = entries.includes(omni);
  const observability = entries.find(p => p.name === 'observability');
  const key = randomUUID();
  const marker = randomUUID();
  const model = 'catalog-smoke';
  let reads = 0, posts = 0, failure;

  // Use a different secret for the read tool than for the gateway. Nothing is sent to a real model.
  const server = createServer(async (req, res) => {
    try {
      assert.equal(req.headers.authorization, `Bearer ${key}`);
      if (req.method === 'GET' && req.url.split('?')[0] === '/v1/models') {
        reads++;
        res.writeHead(200, {'Content-Type':'application/json'});
        return res.end(JSON.stringify({data:[{id:model, type:'chat', capabilities:{tool_calling:true}, context_length:8192, max_output_tokens:1024}]}));
      }
      assert.equal(req.method + ' ' + req.url, 'POST /v1/chat/completions');
      let data = '';
      for await (const chunk of req) {
        data += chunk;
        assert.ok(data.length <= 2_000_000);
      }
      const body = JSON.parse(data);
      assert.equal(body.model, model);
      const tools = body.messages.filter(message => message.role === 'tool');
      assert.ok(++posts <= 2, 'unexpected replay');
      if (posts === 1) {
        assert.equal(tools.length, 0);
        assert.ok(body.tools.some(tool => tool.function.name === 'read'));
      } else {
        assert.equal(tools.length, 1);
        assert.equal(tools[0].tool_call_id, 'catalog_read');
        assert.ok(JSON.stringify(tools[0].content).includes(marker), 'missing local read result');
      }
      const delta = posts === 1 ? {role:'assistant', tool_calls:[{index:0, id:'catalog_read', type:'function',
        function:{name:'read', arguments:JSON.stringify({path:'proof.txt'})}}]} : {role:'assistant', content:'Catalog smoke complete.'};
      const frame = (delta, finish_reason) => 'data: ' + JSON.stringify({id:`reply-${posts}`, object:'chat.completion.chunk',
        choices:[{index:0, delta, finish_reason}]}) + '\n\n';
      res.writeHead(200, {'Content-Type':'text/event-stream'});
      res.end(frame(delta, null) + frame({}, posts === 1 ? 'tool_calls' : 'stop') + 'data: [DONE]\n\n');
    } catch (error) {
      failure ??= error;
      res.writeHead(400).end();
    }
  });

  const home = await mkdtemp(join(tmpdir(), 'omp-market-'));
  // OMP can move a session launched in HOME to the system temp directory.
  const workspace = join(home,'workspace');
  const config = join(home, '.omp');
  const migration = join(config,'profiles','migration');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT)$/i.test(k)));
  Object.assign(env, {HOME:home, USERPROFILE:home, TMPDIR:home, TEMP:home, TMP:home, APPDATA:home, LOCALAPPDATA:home,
    XDG_CONFIG_HOME:join(home,'config'), XDG_CACHE_HOME:join(home,'cache'), XDG_DATA_HOME:join(home,'data'),
    PI_TEST_RUNTIME:'1', PI_AI_CODEX_CLIENT_VERSION:'0.172.0', NODE_ENV:'test', CI:'1', DO_NOT_TRACK:'1', NO_COLOR:'1', TERM:'dumb',
    GIT_TERMINAL_PROMPT:'0', GIT_CONFIG_GLOBAL:join(home,'empty.gitconfig'), BUN_INSTALL_CACHE_DIR:join(home,'bun-cache')});
  async function omp(args, extra = {}, input, until = '/omniroute status') {
    const child = run(binary, args, {cwd:workspace, env:{...env,...extra}, timeout:90_000, maxBuffer:4_000_000});
    if (input) {
      const stdin = child.child.stdin;
      let output = '';
      child.child.stdout.on('data', chunk => {
        output += chunk;
        if (output.includes(until) && !stdin.writableEnded) stdin.end();
      });
      stdin.write(JSON.stringify(input) + '\n');
    } else child.child.stdin.end();
    const {stdout,stderr} = await child;
    if (failure) throw failure;
    assert.doesNotMatch(stderr, /Failed to load extension|duplicate.*(?:omniroute|otel)/i);
    return stdout;
  }
  const plugin = (...args) => omp(['plugin', ...args]);
  const registry = (profile = config) => readJson(join(profile,'plugins','installed_plugins.json'));
  async function verifyInstall(entry, profile = config) {
    const key = `${entry.name}@${catalog.name}`;
    const rows = (await registry(profile)).plugins[key];
    assert.equal(rows?.length, 1, `expected exactly one install: ${key}`);
    const [{installPath, version}] = rows;
    assert.equal(version, entry.version);
    const pkg = await readJson(join(installPath,'package.json'));
    assert.equal(pkg.version, entry.version);
    const {stdout} = await run('git',['-C',installPath,'rev-parse','HEAD'], {env,timeout:10_000});
    assert.equal(stdout.trim(), entry.source.sha);
    assert.equal(await realpath(join(profile,'plugins','node_modules',pkg.name)), await realpath(installPath));
    return installPath;
  }

  try {
    await mkdir(workspace);
    await mkdir(join(config,'agent'),{recursive:true});
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const host = (await omp(['--version'])).trim();
    const version = host.startsWith('omp/') ? host.slice(4) : undefined;
    assert.ok(stableVersion(version), 'Expected a stable OMP release');
    if (expectedVersion) assert.equal(version, expectedVersion, 'Expected the exact declared minimum OMP release');
    const minimum = hasOmni ? descriptionMinimum(omni.description) : undefined;
    const supported = hasOmni && compareVersions(version, minimum) >= 0;
    const source = published ? 'published' : 'checkout';
    console.log(`${host}: ${source} marketplace${expectedVersion ? ' (minimum for ' + entries[0].name + ')' : ''}`);
    const gateway = {OMNIROUTE_BASE_URL:`http://127.0.0.1:${server.address().port}/v1`, OMNIROUTE_API_KEY:key,
      HTTP_PROXY:'http://127.0.0.1:1', HTTPS_PROXY:'http://127.0.0.1:1', NO_PROXY:'127.0.0.1'};
    const discover = async (flags = []) => {
      const before = reads;
      const result = JSON.parse(await omp([...flags,'models','find','omniroute','--kind','all','--json'],gateway));
      assert.deepEqual(result.models.map(row => row.selector), [`omniroute/${model}`]);
      assert.ok(reads > before, 'expected fresh authenticated discovery');
    };
    async function exerciseChat(profileFlags = []) {
      const flags = [...profileFlags,'--model',`omniroute/${model}`,'--tools','read',...isolated];
      const lines = await omp([...flags,'--mode','rpc'],gateway,{type:'prompt',id:'menu',message:'/omniroute help status'});
      assert.ok(lines.split('\n').some(line => {
        if (!line.trim()) return false;
        const frame = JSON.parse(line);
        return frame.type === 'extension_ui_request' && frame.method === 'notify' && frame.message.includes('/omniroute status');
      }), 'missing OmniRoute command reply');
      assert.equal(posts,0);
      await writeFile(join(workspace,'proof.txt'),marker);
      const output = await omp([...flags,'--mode','json','-p','Read proof.txt and confirm.'],gateway);
      assert.ok(output.includes('Catalog smoke complete.'));
      assert.equal(posts,2);
      console.log('Discovery, slash command, streaming and read-tool round trip passed');
    }
    // RPC requires a selectable model even for purely local extension commands.
    const offlineModel = ['--offline','--model','smoke-only/unused'];
    async function addOfflineModel(profile) {
      await writeFile(join(profile,'agent','models.yml'),JSON.stringify({providers:{'smoke-only':{
        baseUrl:gateway.OMNIROUTE_BASE_URL,api:'openai-completions',apiKey:'fixture-unused',models:[{id:'unused',name:'Unused fixture'}],
      }}}),{flag:'wx'});
    }
    async function verifyRefusal(profile, flags = []) {
      const before = [reads,posts];
      const listing = JSON.parse(await omp([...flags,'models','find','omniroute','--kind','all','--json'],gateway));
      assert.deepEqual(listing.models,[]);
      await addOfflineModel(profile);
      const lines = await omp([...flags,...isolated,...offlineModel,'--mode','rpc'],gateway,
        {type:'get_available_commands',id:'commands'},'get_available_commands');
      const response = lines.trim().split('\n').map(line => JSON.parse(line)).find(frame => frame.type === 'response' && frame.id === 'commands');
      assert.equal(response?.success,true);
      const commands = response.data.commands.filter(command => command.name === 'omniroute');
      assert.equal(commands.length,1);
      assert.ok(commands[0].description.includes(`requires OMP ${minimum}`), 'missing OmniRoute upgrade guidance');
      assert.deepEqual([reads,posts],before,'unsupported host contacted the gateway');
      console.log('Unsupported host: local upgrade guidance and no gateway requests');
    }
    async function verifyObservability() {
      const minimum = descriptionMinimum(observability.description);
      const expected = compareVersions(version,minimum) >= 0
        ? 'Observability disabled. To opt in' : `Observability requires OMP ${minimum}`;
      const flags = supported ? ['--model',`omniroute/${model}`] : offlineModel;
      const before = posts;
      const lines = await omp([...flags,...isolated,'--mode','rpc'],gateway,
        {type:'prompt',id:'telemetry',message:'/otel doctor'}, expected);
      assert.ok(lines.trim().split('\n').some(line => {
        const frame = JSON.parse(line);
        return frame.type === 'extension_ui_request' && frame.method === 'notify' && frame.message.includes(expected);
      }), 'missing local Observability response');
      assert.equal(posts,before,'local telemetry command triggered a model call');
      console.log('Observability: ' + expected);
    }
    const stage = join(home,'catalog');
    if (!published && hasOmni) {
      await mkdir(join(stage,'.omp-plugin'),{recursive:true});
      const flags = ['--profile','migration'];
      const migrate = (...args) => omp([...flags,'plugin',...args]);
      const previous = {...omni,version:'5.0.0',source:{...omni.source,ref:'v5.0.0',sha:'bd1cec75dcaed267ca6bbe9b33b1b8ad17bf6424'}};
      await writeFile(join(stage,catalogFile),JSON.stringify({...catalog,plugins:[previous]}));
      await migrate('marketplace','add',stage);
      await migrate('install',id);
      const old = await verifyInstall(previous,migration);
      // Model the old automatic folder install and preserve a reversible backup outside extension roots.
      const manual = join(migration,'agent','extensions','omniroute');
      await mkdir(manual,{recursive:true});
      for (const item of ['package.json','index.ts','src']) await cp(join(old,item),join(manual,item),{recursive:true});
      await migrate('uninstall',id);
      await discover(flags);
      await rename(manual,join(home,'previous-install'));
      await migrate('install',id);
      await verifyInstall(previous,migration);
      if (!supported) await exerciseChat(flags);
      await cp(join(root,catalogFile),join(stage,catalogFile));
      await migrate('marketplace','update',catalog.name);
      await migrate('upgrade',id);
      await verifyInstall(omni,migration);
      if (!supported) await verifyRefusal(migration,flags);
      await migrate('uninstall',id);
      await migrate('marketplace','remove',catalog.name);
      assert.equal((await readJson(join(home,'previous-install','package.json'))).version,previous.version);
      console.log('Manual backup, migration and pinned upgrade passed');
    }
    await plugin('marketplace','add',published ? 'Actu4l-Human/omp-marketplace' : root);
    const available = await plugin('discover',catalog.name);
    for (const entry of entries) {
      assert.ok(available.includes(`${entry.name}@${entry.version}`), `missing ${entry.name} in marketplace`);
      const pluginId = `${entry.name}@${catalog.name}`;
      await plugin('install','--dry-run',pluginId);
      await plugin('install',pluginId);
      await verifyInstall(entry);
    }
    if (supported) {
      await discover();
      await exerciseChat();
    } else if (hasOmni) await verifyRefusal(config);
    else await addOfflineModel(config);
    if (observability) await verifyObservability();
    else if (!hasOmni) {
      const lines = await omp([...offlineModel,...isolated,'--mode','rpc'],gateway,
        {type:'get_available_commands',id:'commands'},'get_available_commands');
      assert.ok(lines.trim().split('\n').some(line => {
        const frame = JSON.parse(line);
        return frame.type === 'response' && frame.id === 'commands' && frame.success;
      }), 'OMP did not load the installed plugin profile');
    }
    for (const entry of entries) {
      const pluginId = `${entry.name}@${catalog.name}`;
      await plugin('uninstall',pluginId);
      assert.ok(!(await registry()).plugins[pluginId]?.length);
    }
    if (hasOmni) {
      const before = reads;
      const removed = JSON.parse(await omp(['models','find','omniroute','--kind','all','--json'],gateway));
      assert.deepEqual(removed.models,[]);
      assert.equal(reads,before);
      console.log('Uninstall left no OmniRoute provider');
    }
  } finally {
    server.close();
    server.closeAllConnections();
    await rm(home,{recursive:true,force:true,maxRetries:4,retryDelay:150});
  }
}

if (process.argv.includes('--minimum')) {
  for (const entry of catalog.plugins) {
    const minimum = descriptionMinimum(entry.description);
    await smoke([entry], resolve(ompBinaryPath('v' + minimum)), minimum);
  }
} else {
  const binary = process.env.OMP_BIN ? resolve(process.env.OMP_BIN) : 'omp';
  await smoke(catalog.plugins, binary);
}

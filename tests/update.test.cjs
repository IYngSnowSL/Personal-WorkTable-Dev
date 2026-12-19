const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join, dirname, basename } = require('node:path');
const { createHash, generateKeyPairSync, sign } = require('node:crypto');
const { isNewer, ReleaseUpdater, installerName, verifyManifest, releaseFromManifest } = require('../out/electron/main/updater');
const { Workspaces } = require('../out/electron/main/workspaces');
const { validateBackup } = require('../out/electron/main/database');

function temp(t) {
  const base = join(__dirname, '../test-results');
  fs.mkdirSync(base,{recursive:true});
  const root = fs.mkdtempSync(join(fs.realpathSync(base),'updater-'));
  t.after(() => {
    assert.equal(dirname(fs.realpathSync(root)),fs.realpathSync(base));
    assert.match(basename(root),/^updater-[a-zA-Z0-9]{6}$/);
    fs.rmSync(root,{recursive:true,force:true});
  });
  return root;
}

// The test signs a short in-memory payload using a throwaway key. It never runs a binary.
function fixture(t, options={}) {
  const directory=temp(t);
  const version=options.version ?? '0.10.0';
  const name=installerName(version);
  const body=Buffer.from('test package, not executable');
  const sha=createHash('sha256').update(body).digest('hex');
  const manifest=Buffer.from(sha+'  '+name+'\n');
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  const field=v=>{const b=Buffer.from(v),n=Buffer.alloc(4);n.writeUInt32BE(b.length);return Buffer.concat([n,b]);};
  const alg=field('ssh-ed25519');
  const key=Buffer.concat([alg,field(Buffer.from(publicKey.export({format:'jwk'}).x,'base64url'))]);
  const magic=Buffer.from('SSHSIG');
  const ctx=Buffer.concat([field('file'),field(''),field('sha512')]);
  const data=Buffer.concat([magic,ctx,field(createHash('sha512').update(manifest).digest())]);
  const sig=sign(null,data,privateKey);
  const wire=Buffer.concat([magic,Buffer.from([0,0,0,1]),field(key),ctx,field(Buffer.concat([alg,field(sig)]))]);
  const armored=Buffer.from('-----BEGIN SSH SIGNATURE-----\n'+wire.toString('base64')+'\n-----END SSH SIGNATURE-----\n');
  const payloads={'SHA256SUMS.txt':manifest,'SHA256SUMS.txt.sig':armored,[name]:body};
  const events=[];
  const io={
    directory,progress:v=>events.push(v.phase),
    fetch: async (url,init)=>{
      assert.equal(init.credentials,'omit');
      assert.match(url,/^https:\/\/(api\.)?github\.com\/(repos\/)?IYngSnowSL\/Personal-WorkTable-Dev\/releases\//);
      events.push(basename(url));
      if (url.endsWith(name) && options.cancel) updater.cancel();
      const download=url.endsWith(name);
      const length=options.tooLong && download ? 700000000 : download ? body.length : payloads[basename(url)].length;
      return new Response(payloads[basename(url)],{headers:{'Content-Length':String(length)}});
    },
    backup:async()=>{events.push('snapshot');if(options.backupError)throw Error('disk full');},
    launch:async path=>{assert.deepEqual(fs.readFileSync(path),body);events.push('launched');},
  };
  const updater=new ReleaseUpdater('0.7.0',!options.disabled,io,key);
  return {updater,events,version,body,manifest,armored,key,name,payloads,directory,io};
}

test('版本逐段比较，排除预发布、老版本、非法标签及路径',()=>{
  assert.ok(isNewer('0.10.0','0.9.9'));
  assert.ok(isNewer('1.0.0','0.99.9'));
  for(const v of ['0.6.9','0.7.0','1.0.0-beta','v2.0.0','../2.0.0','1.02.3','1.2.3/','9999999999.0.0'])
    assert.equal(isNewer(v,'0.7.0'),false);
});

test('只按固定源获取完整正式版，确认的版本才能安装，保护备份先于启动',async t=>{
  const {updater,events,version,name}=fixture(t);
  assert.equal(events.length,0);
  assert.equal((await updater.check()).latest,version);
  assert.deepEqual(events,['SHA256SUMS.txt','SHA256SUMS.txt.sig']);
  await assert.rejects(updater.install('9.0.0'),/重新检查/);
  const started=updater.install(version);
  await assert.rejects(updater.install(version),/重新检查/);
  await started;
  assert.equal(events.at(-1),'launched');
  assert.ok(events.indexOf('snapshot')<events.indexOf('launched'));
  assert.ok(events.includes('downloading'));
  assert.equal(events.filter(e=>e===name).length,1);
});

test('拒绝伪签名、篡改清单、重复安装条目及错误的发布密钥',t=>{
  const {manifest,armored,key,name}=fixture(t);
  verifyManifest(manifest,armored,key);
  assert.throws(()=>verifyManifest(manifest,armored),/签名/);
  assert.throws(()=>verifyManifest(manifest,Buffer.from('bad'),key),/签名/);
  assert.throws(()=>verifyManifest(Buffer.concat([manifest,Buffer.from('0')]),armored,key),/签名/);
  assert.throws(()=>releaseFromManifest(Buffer.concat([manifest,manifest])),/签名/);
  assert.throws(()=>releaseFromManifest(Buffer.from('bad')),/签名/);
});

test('没有新版、预发布、缺少签名及网络失败均不能安装',async t=>{
  for (const v of ['0.7.0','0.6.0']) {
    const {updater}=fixture(t,{version:v});
    assert.equal((await updater.check()).latest,undefined);
  }
  await assert.rejects(fixture(t,{version:'1.0.0-rc1'}).updater.check(),/签名/);
  const {updater,version,io,payloads}=fixture(t);
  await updater.check();
  payloads['SHA256SUMS.txt.sig']=Buffer.from('bad');
  await assert.rejects(updater.check(),/签名/);
  await assert.rejects(updater.install(version),/重新检查/);
  io.fetch=async()=>{throw Error('offline')};
  await assert.rejects(updater.check(),/网络/);
  io.fetch=async()=>new Response('',{status:429});
  await assert.rejects(updater.check(),/限制/);
});

test('取消、下载损坏或截断、备份失败、隔离运行均不启动安装程序并清理文件',async t=>{
  for (const kind of ['cancel','tampered','short','backupError','disabled','tooLong']) {
    const f=fixture(t,{[kind]:true});
    await f.updater.check();
    if(kind==='tampered') f.payloads[f.name]=Buffer.alloc(f.body.length);
    if(kind==='short') f.payloads[f.name]=f.body.subarray(1);
    if(kind==='tooLong') f.payloads[f.name]=Buffer.concat([f.body,f.body]);
    await assert.rejects(f.updater.install(f.version),/取消|备份|校验|安装版|签名/);
    assert.equal(f.events.includes('launched'),false);
    assert.equal(f.events.includes('snapshot'),kind==='backupError');
    assert.deepEqual(fs.readdirSync(f.directory),[]);
  }
});

test('升级保护副本可读取，重新打开后保留目录、偏好、自动备份与任务',async t=>{
  const root=temp(t);
  const prefs=join(root,'workspace-settings.json');
  const dir=join(root,'data');
  fs.mkdirSync(dir);
  const work=new Workspaces(prefs,e=>{throw e;});
  work.choose(dir);
  work.setLogin(false);
  work.setHotkey(true);
  work.setAutoBackup(true);
  const task={title:'升级保留',details:'',status:'todo',priority:'normal',inbox:true,planDate:null,dueDate:null};
  work.service().writeTask(null,task);
  const before=fs.readFileSync(prefs);
  const saved=await work.protectUpdate();
  assert.match(basename(saved),/^before-update-.*\.pwsbackup$/);
  const db=validateBackup(saved);
  try { assert.equal(db.prepare('SELECT title FROM tasks').get().title,task.title); } finally {db.close();}
  work.close();
  const next=new Workspaces(prefs,e=>{throw e;});
  next.start();
  try {
    assert.deepEqual(fs.readFileSync(prefs),before);
    assert.equal(next.settings().directory,dir);
    assert.equal(next.settings().login,false);
    assert.equal(next.settings().autoBackup,true);
    assert.equal(next.settings().hotkey,true);
    assert.equal(next.service().task(1).title,task.title);
  } finally {next.close();}
});

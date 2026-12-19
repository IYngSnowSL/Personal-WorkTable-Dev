// Rehearse the production updater on the signed release assets without executing the installer.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { ReleaseUpdater, installerName } = require('../out/electron/main/updater');
const { Workspaces } = require('../out/electron/main/workspaces');
const { validateBackup } = require('../out/electron/main/database');
const { version } = require('../package.json');

async function main() {
  const dir = path.resolve(__dirname, '../release', version);
  const filename = installerName(version);
  const prefix = 'https://github.com/IYngSnowSL/Personal-WorkTable-Dev/releases/';
  const sources = new Map([
    [prefix + 'latest/download/SHA256SUMS.txt', 'SHA256SUMS.txt'],
    [prefix + 'latest/download/SHA256SUMS.txt.sig', 'SHA256SUMS.txt.sig'],
    [prefix + 'download/v' + version + '/' + filename, filename],
  ]);
  const parent = path.resolve(__dirname, '../test-results');
  fs.mkdirSync(parent, { recursive: true });
  const base = fs.realpathSync(parent);
  const root = fs.mkdtempSync(path.join(base, 'verify-update-'));
  const work = new Workspaces(path.join(root, 'settings.json'), error => { throw error; });
  try {
    const workspace = path.join(root, 'workspace');
    fs.mkdirSync(workspace);
    work.choose(workspace);
    work.service().writeTask(null, {title:'升级前', details:'', inbox:true, priority:'normal',
      status:'todo',planDate:null,dueDate:null});
    const phases = new Set();
    let backup, launched = false;
    const updater = new ReleaseUpdater(process.argv[2] || '0.6.0', true, {
      directory: path.join(root, 'updates'),
      fetch: async url => {
        assert.ok(sources.has(url));
        const file = path.join(dir, sources.get(url));
        return new Response(Readable.toWeb(fs.createReadStream(file)), {
          headers: {'content-length':String(fs.statSync(file).size)},
        });
      },
      progress: status => phases.add(status.phase),
      backup: async () => { backup = await work.protectUpdate(); },
      launch: async file => {
        assert.equal(path.basename(file), filename);
        assert.equal(fs.statSync(file).size, fs.statSync(path.join(dir,filename)).size);
        const db = validateBackup(backup);
        try { assert.equal(db.prepare('SELECT title FROM tasks').get().title,'升级前'); }
        finally { db.close(); }
        launched = true;
      },
    });
    const offer = await updater.check();
    assert.equal(offer.latest, version);
    await updater.install(offer.latest);
    assert.ok(launched);
    assert.deepEqual([...phases], ['downloading','verifying','backup','installing']);
    console.log('升级演练通过，已使用真实签名清单、安装包与独立工作区，安装程序启动步骤使用模拟回调。');
  } finally {
    work.close();
    assert.equal(path.dirname(fs.realpathSync(root)), base);
    assert.match(path.basename(root), /^verify-update-[a-zA-Z0-9]{6}$/);
    fs.rmSync(root,{recursive:true,force:true});
  }
}
main().catch(error => { console.error(error); process.exitCode=1; });

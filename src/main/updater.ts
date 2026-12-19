import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { UpdateInfo, UpdateProgress } from '../shared/model';
import { InputError } from './validation';

const repo = 'IYngSnowSL/Personal-WorkTable-Dev';
const releases = 'https://github.com/' + repo + '/releases/download/v';
const latest = 'https://github.com/' + repo + '/releases/latest/download/';
const manifestName = 'SHA256SUMS.txt';
const signatureName = manifestName + '.sig';
const releaseKey = Buffer.from('AAAAC3NzaC1lZDI1NTE5AAAAINShibM1jxsw7sasZ5iwghkZ4nn4Gu+oAOTrUpcY9UnG', 'base64');
const stable = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const networkError = '无法连接 GitHub，请检查网络后重试。';
const invalidFile = '安装包校验失败，已停止更新。请重新检查更新。';
const invalidManifest = '更新清单签名无效，已停止更新。';

export function isNewer(version: string, current: string): boolean {
  if (!stable.test(version) || !stable.test(current)) return false;
  const [a,b,c] = version.split('.').map(Number);
  const [x,y,z] = current.split('.').map(Number);
  return a !== x ? a > x : b !== y ? b > y : c > z;
}

export function installerName(version: string) {
  return 'Personal-Workspace-Setup-' + version + '-x64.exe';
}

// Only accept the fixed OpenSSH SSHSIG v1 format used by the release process.
// The public key comes from this application, never from the downloaded assets.
function field(value: string | Buffer): Buffer {
  const bytes = Buffer.from(value);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(bytes.length);
  return Buffer.concat([size, bytes]);
}

export function verifyManifest(data: Buffer, armored: Buffer, key = releaseKey): void {
  const text = armored.toString('utf8').trim();
  const match = /^-----BEGIN SSH SIGNATURE-----\r?\n([A-Za-z0-9+/=\r\n]+)\r?\n-----END SSH SIGNATURE-----$/.exec(text);
  if (!match) throw new InputError(invalidManifest);
  const raw = Buffer.from(match[1], 'base64');
  const magic = Buffer.from('SSHSIG');
  const context = Buffer.concat([field('file'), field(''), field('sha512')]);
  const signature = raw.subarray(-64);
  const packet = Buffer.concat([magic, Buffer.from([0, 0, 0, 1]), field(key), context,
    field(Buffer.concat([field('ssh-ed25519'), field(signature)]))]);
  if (signature.length !== 64 || !raw.equals(packet)) throw new InputError(invalidManifest);
  const publicKey = createPublicKey({ format: 'jwk', key: {
    kty: 'OKP', crv: 'Ed25519', x: key.subarray(-32).toString('base64url'),
  }});
  const content = Buffer.concat([magic, context, field(createHash('sha512').update(data).digest())]);
  if (!verify(null, content, publicKey, signature)) throw new InputError(invalidManifest);
}

export function releaseFromManifest(manifest: Buffer) {
  const installers = manifest.toString('utf8').split(/\r?\n/).filter(line =>
    line.includes('Personal-Workspace-Setup-') && line.endsWith('-x64.exe'));
  const match = /^([a-f0-9]{64})  Personal-Workspace-Setup-([0-9.]+)-x64\.exe$/i.exec(installers[0]);
  if (!match || installers.length !== 1 || !stable.test(match[2])) throw new InputError(invalidManifest);
  return { version: match[2], digest: match[1].toLowerCase() };
}

type UpdateIO = {
  fetch: (url: string, options: RequestInit) => Promise<Response>;
  directory: string;
  backup: () => Promise<void>;
  launch: (installer: string) => Promise<void>;
  progress: (value: UpdateProgress) => void;
};

async function read(thisFetch: UpdateIO['fetch'], url: string, limit: number, cancel: AbortSignal, write: (bytes: Buffer, length: number) => Promise<void>) {
  const request = new AbortController();
  let timer: NodeJS.Timeout;
  const reset = () => {
    clearTimeout(timer);
    timer = setTimeout(() => request.abort(), limit > 1024 * 1024 ? 90000 : 20000);
  };
  reset();
  try {
    const response = await thisFetch(url, {
      signal: AbortSignal.any([request.signal, cancel]), credentials: 'omit', cache: 'no-store',
      headers: { Accept: 'application/octet-stream' },
    });
    if (response.status === 403 || response.status === 429) throw new InputError('GitHub 暂时限制了请求，请稍后再试。');
    if (response.status !== 200 || !response.body) throw new InputError(networkError);
    if (response.url) {
      const final = new URL(response.url);
      if (final.protocol !== 'https:' || !['github.com','release-assets.githubusercontent.com',
        'objects.githubusercontent.com'].includes(final.hostname)) throw new InputError(networkError);
    }
    const length = Number(response.headers.get('content-length'));
    if (!Number.isSafeInteger(length) || length < 0 || length > limit) throw new InputError(invalidFile);
    const stream = response.body.getReader();
    let total = 0;
    for (;;) {
      const { done, value } = await stream.read();
      cancel.throwIfAborted();
      if (done) break;
      reset();
      total += value.length;
      if (total > limit) throw new InputError(invalidFile);
      await write(Buffer.from(value), length);
    }
    if (!total || (length && total !== length)) throw new InputError(invalidFile);
  } catch (error) {
    if (cancel.aborted) throw new InputError('已取消更新，当前版本仍可使用。');
    if (error instanceof InputError) throw error;
    throw new InputError(networkError);
  } finally {
    clearTimeout(timer!);
    request.abort();
  }
}

export class ReleaseUpdater {
  private offer?: { version: string; digest: string };
  private active?: AbortController;
  private installing = false;

  constructor(private readonly current: string, private readonly canInstall: boolean,
    private readonly io: UpdateIO, private readonly key = releaseKey) {}

  info(): UpdateInfo {
    return { current: this.current, canInstall: this.canInstall, latest: this.offer?.version };
  }

  private async small(url: string, signal: AbortSignal, max = 65536) {
    const chunks: Buffer[] = [];
    await read(this.io.fetch, url, max, signal, async b => { chunks.push(b); });
    return Buffer.concat(chunks);
  }

  async check(): Promise<UpdateInfo> {
    if (this.active) throw new InputError('正在更新，请稍候。');
    this.offer = undefined;
    const controller = this.active = new AbortController();
    try {
      // GitHub's stable release links work without an API token or anonymous API quota.
      const manifest = await this.small(latest + manifestName, controller.signal);
      const signature = await this.small(latest + signatureName, controller.signal, 4096);
      verifyManifest(manifest, signature, this.key);
      const offer = releaseFromManifest(manifest);
      if (isNewer(offer.version, this.current)) this.offer = offer;
      return this.info();
    } finally { this.active = undefined; }
  }

  cancel() {
    if (!this.installing) this.active?.abort();
  }

  async install(version: unknown): Promise<void> {
    if (!this.canInstall) throw new InputError('请在 Windows 安装版中升级。');
    if (this.active || !this.offer || this.offer.version !== version) throw new InputError('请重新检查更新。');
    const offer = this.offer;
    const name = installerName(offer.version);
    const base = releases + offer.version + '/';
    const controller = this.active = new AbortController();
    const signal = controller.signal;
    const temp = join(this.io.directory, randomUUID() + '.part');
    const installer = join(this.io.directory, name);
    let saved = false;
    let launched = false;
    try {
      this.io.progress({phase:'downloading',percent:0});
      await mkdir(this.io.directory, {recursive:true});
      const handle = await open(temp, 'wx');
      let size = 0, last = -2;
      try {
        await read(this.io.fetch, base + name, 512 * 1024 * 1024, signal, async (b, length) => {
          try { await handle.writeFile(b); } catch { throw new InputError('无法保存更新，请检查磁盘空间。'); }
          size += b.length;
          const percent = length ? Math.floor(size * 100 / length) : -1;
          if (last !== percent) this.io.progress({phase:'downloading', percent});
          last = percent;
        });
      } finally { await handle.close(); }
      this.io.progress({phase:'verifying',percent:100});
      const hash = createHash('sha256');
      for await (const chunk of createReadStream(temp)) hash.update(chunk);
      if (hash.digest('hex') !== offer.digest) throw new InputError(invalidFile);
      if (signal.aborted) throw new InputError('已取消更新，当前版本仍可使用。');
      this.installing = true;
      await rename(temp, installer);
      saved = true;
      this.io.progress({phase:'backup',percent:100});
      try { await this.io.backup(); }
      catch { throw new InputError('未能保存升级前的保护备份。请检查工作区与磁盘空间后重试。'); }
      this.io.progress({phase:'installing',percent:100});
      try { await this.io.launch(installer); }
      catch { throw new InputError('安装程序启动失败，请检查 Windows 权限后重试。'); }
      launched = true;
    } finally {
      if (!launched) {
        await rm(saved ? installer : temp, {force:true}).catch(() => {});
        this.active = undefined;
        this.installing = false;
      }
    }
  }
}

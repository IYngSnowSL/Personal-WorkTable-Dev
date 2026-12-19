import { backup as sqliteBackup, type DatabaseSync } from 'node:sqlite';
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DATABASE_NAME, openDatabase, validateBackup } from './database';
import { WorkspaceService } from './service';
import { InputError, day as validateDay } from './validation';
import { localDay } from '../shared/dates';
import { constants } from 'node:fs';
import type { RestoreMode, RestoreResult, Settings } from '../shared/model';

export const BACKUP_EXTENSION = '.pwsbackup';

type Preferences = { directory: string | null; login: boolean; backupDirectories:string[]; hotkey:boolean };
const defaults: Preferences = { directory: null, login: true, backupDirectories:[], hotkey:false };

function tempBeside(destination: string): string {
  return join(dirname(destination), '.pws-' + randomUUID() + '.tmp');
}

function isSymbolic(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
}

function emptyDirectory(directory: string): void {
  if (readdirSync(directory).length) throw new InputError('请选择一个空目录，以保留里面已有的文件。');
}

async function snapshotTo(db: DatabaseSync, destination: string): Promise<void> {
  const temporary = tempBeside(destination);
  try {
    await sqliteBackup(db, temporary);
    validateBackup(temporary).close();
    renameSync(temporary, destination);
  } finally {
    rmSync(temporary, { force: true });
  }
}

export class Workspaces {
  private prefs: Preferences = defaults;
  private issue: string | null = null;
  private current: WorkspaceService | null = null;
  private busy = false;
  private lastBackup: string | null = null;

  constructor(
    private readonly prefsFile: string,
    private readonly report: (error: unknown) => void,
    private readonly installDirectory?: string,
  ) {}

  private userDirectory(path: string): string {
    const directory = realpathSync(path);
    if (this.installDirectory) {
      const difference = relative(this.installDirectory, directory);
      if (!isAbsolute(difference) && difference !== '..' && !difference.startsWith('..' + sep)) {
        throw new InputError('请选择程序安装目录之外的位置，以便升级和卸载时保留数据。');
      }
    }
    return directory;
  }

  start(): void {
    try {
      if (!existsSync(this.prefsFile)) return;
      const raw: unknown = JSON.parse(readFileSync(this.prefsFile, 'utf8'));
      if (!raw || typeof raw !== 'object' || !('directory' in raw) ||
          (raw.directory !== null && typeof raw.directory !== 'string')) throw new Error('prefs format');
      const backupDirectories = 'backupDirectories' in raw && Array.isArray(raw.backupDirectories)
        ? raw.backupDirectories.filter((s):s is string=>typeof s==='string') : [];
      this.prefs = { directory: raw.directory, login: 'login' in raw ? raw.login === true : true, backupDirectories,
        hotkey:'hotkey' in raw && raw.hotkey===true };
      if (this.prefs.directory) {
        this.prefs.directory = this.userDirectory(this.prefs.directory);
        this.current = this.open(this.prefs.directory, false);
      }
    } catch (error) {
      this.report(error);
      this.issue = '无法打开上次的工作区。请检查磁盘是否可用，或重新选择目录。';
    }
  }

  settings(): Settings {
    return { directory: this.current ? this.prefs.directory : null, session: this.current?.session ?? null,
      autoBackup:!!this.current && this.prefs.backupDirectories.includes(this.prefs.directory!),
      lastBackup:this.lastBackup, hotkey:this.prefs.hotkey,
      login: this.prefs.login, issue: this.issue };
  }

  forSession(session: unknown): WorkspaceService {
    const current = this.service();
    if (session !== current.session) throw new InputError('工作区已变更，请重新打开要编辑的内容。');
    return current;
  }

  available(): WorkspaceService | null { return this.busy ? null : this.current; }
  isCurrent(service: WorkspaceService): boolean { return service === this.current; }
  working(): boolean { return this.busy; }

  service(): WorkspaceService {
    if (this.busy) throw new InputError('备份或恢复正在运行，请稍候。');
    if (!this.current) throw new InputError('请先选择工作区目录。');
    return this.current;
  }

  private savePrefs(prefs: Preferences): void {
    mkdirSync(dirname(this.prefsFile), { recursive: true });
    const temporary = tempBeside(this.prefsFile);
    try {
      writeFileSync(temporary, JSON.stringify(prefs, null, 2), { flag: 'wx', encoding: 'utf8' });
      renameSync(temporary, this.prefsFile);
      this.prefs = prefs;
    } finally {
      rmSync(temporary, { force: true });
    }
  }

  private open(directory: string, create: boolean): WorkspaceService {
    const path = join(directory, DATABASE_NAME);
    if (isSymbolic(path)) throw new InputError('请选择工作区文件实际所在的目录。');
    if (create && !existsSync(path)) {
      emptyDirectory(directory);
      const stage = tempBeside(path);
      try {
        openDatabase(stage, true).close();
        if (readdirSync(directory).some((item) => item !== basename(stage))) {
          throw new InputError('工作区目录已有其他文件，请另选空目录。');
        }
        renameSync(stage, path);
      } finally {
        rmSync(stage, { force: true });
      }
    }
    return new WorkspaceService(openDatabase(path, false));
  }

  private activate(directory: string, next: WorkspaceService): void {
    try {
      this.savePrefs({ ...this.prefs, directory });
    } catch (error) {
      next.close();
      throw error;
    }
    this.current?.close();
    this.current = next;
    this.lastBackup = null;
    this.issue = null;
  }

  choose(path: string): Settings {
    if (this.busy) throw new InputError('备份或恢复正在运行，请稍候。');
    const directory = this.userDirectory(path);
    if (this.current && directory === this.prefs.directory) return this.settings();
    this.activate(directory, this.open(directory, true));
    return this.settings();
  }

  setLogin(login: boolean): Settings {
    this.savePrefs({ ...this.prefs, login });
    return this.settings();
  }

  setHotkey(hotkey:boolean) {
    this.savePrefs({...this.prefs,hotkey});
  }

  setAutoBackup(enabled:boolean) {
    this.service();
    const directory = this.prefs.directory!;
    const backupDirectories = this.prefs.backupDirectories.filter(path=>path!==directory);
    if (enabled) backupDirectories.push(directory);
    this.savePrefs({...this.prefs,backupDirectories});
    if (!enabled) this.lastBackup = null;
  }

  automaticBackup(today=localDay()):string|null {
    if (!this.settings().autoBackup || this.busy) return null;
    const directory = join(this.prefs.directory!,'automatic-backups');
    const file = join(directory,'Personal-Workspace-'+validateDay(today)+BACKUP_EXTENSION);
    if (isSymbolic(directory) || isSymbolic(file)) throw new InputError('自动备份不能使用快捷路径。');
    if (file===this.lastBackup && existsSync(file)) return file;
    mkdirSync(directory,{recursive:true});
    if (existsSync(file)) validateBackup(file).close();
    else {
      const stage = tempBeside(file);
      try {
        this.service().db.prepare('VACUUM INTO ?').run(stage);
        validateBackup(stage).close();
        copyFileSync(stage,file,constants.COPYFILE_EXCL);
      } finally { rmSync(stage,{force:true}); }
    }
    this.lastBackup = file;
    return file;
  }

  exportMarkdown(session: unknown, noteId: unknown, target: string) {
    const note = this.forSession(session).notes.get(noteId);
    const path = target.toLowerCase().endsWith('.md') ? target : target + '.md';
    const destination = join(this.userDirectory(dirname(path)), basename(path));
    if (isSymbolic(destination) || (path !== target && existsSync(destination))) {
      throw new InputError('请直接选择目标 .md 文件再导出。');
    }
    const stage = tempBeside(destination);
    try {
      writeFileSync(stage, note.body, { encoding: 'utf8', flag: 'wx' });
      renameSync(stage, destination);
      return destination;
    } finally {
      rmSync(stage, { force: true });
    }
  }

  async protectUpdate(): Promise<string> {
    const current = this.service();
    const directory = join(this.prefs.directory!, 'protection');
    if (isSymbolic(directory)) throw new InputError('升级备份目录不能是快捷路径。');
    mkdirSync(directory, { recursive: true });
    const target = join(directory, 'before-update-' + randomUUID() + BACKUP_EXTENSION);
    this.busy = true;
    try {
      await snapshotTo(current.db, target);
      return target;
    } finally {
      this.busy = false;
    }
  }

  async backup(target: string): Promise<string> {
    const workspace = this.service();
    const withExtension = target.toLowerCase().endsWith(BACKUP_EXTENSION) ? target : target + BACKUP_EXTENSION;
    const destination = join(this.userDirectory(dirname(withExtension)), basename(withExtension));
    if (isSymbolic(destination)) throw new InputError('请选择备份文件的实际路径。');
    if (existsSync(destination)) validateBackup(destination).close();
    this.busy = true;
    try {
      await snapshotTo(workspace.db, destination);
      return destination;
    } finally {
      this.busy = false;
    }
  }

  async restore(source: string, mode: RestoreMode, newDirectory?: string): Promise<RestoreResult> {
    if (this.busy) throw new InputError('备份或恢复正在运行，请稍候。');
    const previous = this.current;
    if (mode === 'new' && !newDirectory) throw new InputError('请选择用于恢复的空目录。');
    const directory = newDirectory && mode === 'new' ? this.userDirectory(newDirectory) : this.prefs.directory;
    if (!directory || (mode === 'replace' && !previous)) throw new InputError('请先选择工作区目录。');
    if (mode === 'new') emptyDirectory(directory);
    if (!source.toLowerCase().endsWith(BACKUP_EXTENSION)) throw new InputError('请选择工作台生成的 .pwsbackup 文件。');
    const liveFile = join(directory, DATABASE_NAME);
    const stage = tempBeside(liveFile);
    const candidate = validateBackup(source);
    let safetyBackup: string | null = null;
    this.busy = true;
    try {
      await snapshotTo(candidate, stage);
      if (mode === 'new') {
        if (readdirSync(directory).some((name) => name !== basename(stage))) {
          throw new InputError('恢复目录已有其他文件，请另选空目录。');
        }
        renameSync(stage, liveFile);
        this.activate(directory, this.open(directory, false));
        return { directory, safetyBackup };
      }
      if (!previous) throw new InputError('当前工作区未打开。');
      const protectedDir = join(directory, 'protection');
      mkdirSync(protectedDir, { recursive: true });
      if (isSymbolic(protectedDir)) throw new InputError('保护备份目录不能是快捷路径。');
      safetyBackup = join(protectedDir, 'before-restore-' + randomUUID() + BACKUP_EXTENSION);
      await snapshotTo(previous.db, safetyBackup);
      previous.close();
      this.current = null;
      let replaced = false;
      try {
        renameSync(stage, liveFile);
        replaced = true;
        this.current = this.open(directory, false);
      } catch (error) {
        if (replaced) {
          const rollback = tempBeside(liveFile);
          try {
            copyFileSync(safetyBackup, rollback);
            renameSync(rollback, liveFile);
          } finally {
            rmSync(rollback, { force: true });
          }
        }
        this.current = this.open(directory, false);
        // Delivery callbacks are tied to the closed connection and can no longer settle these rows.
        this.current.recoverInterrupted();
        this.report(error);
        throw new InputError('恢复中断，已继续使用恢复前的工作区。');
      }
      return { directory, safetyBackup };
    } catch (error) {
      if (mode === 'replace' && !this.current) {
        this.issue = '工作区恢复中断。可从保护备份恢复到新目录。';
        if (safetyBackup) throw new InputError(this.issue + '\n保护备份：' + safetyBackup);
      }
      throw error;
    } finally {
      this.busy = false;
      try { candidate.close(); } catch (error) { this.report(error); }
      try { rmSync(stage, { force: true }); } catch (error) { this.report(error); }
    }
  }

  close(): void {
    this.current?.close();
    this.current = null;
  }
}

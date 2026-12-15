import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, powerMonitor, Tray } from 'electron';
import { appendFileSync, mkdirSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { EntityRef, Reminder, Requests, Result } from '../shared/model';
import { localDay } from '../shared/dates';
import { Workspaces } from './workspaces';
import { Scheduler } from './scheduler';
import type { WorkspaceService } from './service';
import * as check from './validation';

const appId = 'local.personalworkspace.desktop';
const profile = app.commandLine.getSwitchValue('user-data-dir');
if (profile) app.setPath('userData', resolve(profile));
app.setAppUserModelId(appId);

const renderer = join(__dirname, '../../renderer/index.html');
const rendererUrl = pathToFileURL(renderer).href;
const asset = (name: string) => join(app.getAppPath(), 'assets', name);
const logDir = app.getPath('userData');
const keepAlive = new Set<Notification>();
const backupFilter = [{ name: 'Personal Workspace 备份', extensions: ['pwsbackup'] }];
let window: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let notePending = false;
let quitAfterSave = false;
let pendingEntity: EntityRef | null = null;
let dialogOpen = false;
let loginIssue: string | null = null;

function report(error: unknown): void {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';
  const name = error instanceof Error ? error.name : 'Error';
  try {
    mkdirSync(logDir, { recursive: true });
    appendFileSync(join(logDir, 'workspace.log'), new Date().toISOString() + ' ' + name + ' ' + code + '\n');
  } catch {
    console.error('Could not write the local diagnostics log.');
  }
}

const installDirectory = app.isPackaged ? realpathSync(dirname(process.execPath)) : undefined;
const workspaces = new Workspaces(join(logDir, 'workspace-settings.json'), report, installDirectory);

function changed(): void {
  if (window && !window.isDestroyed() && !window.webContents.isLoadingMainFrame()) {
    window.webContents.send('workspace.changed');
  }
}

function openWindow(show: boolean): BrowserWindow {
  if (window && !window.isDestroyed()) {
    if (show) {
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
    }
    return window;
  }
  const panel = new BrowserWindow({
    title: 'Personal Workspace',
    width: 1360,
    height: 850,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#f4f3eb',
    show: false,
    autoHideMenuBar: true,
    icon: asset('workspace.ico'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  window = panel;
  panel.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  panel.webContents.on('will-navigate', (event) => event.preventDefault());
  panel.webContents.on('will-attach-webview', (event) => event.preventDefault());
  panel.webContents.session.setPermissionRequestHandler((_source, _permission, callback) => callback(false));
  panel.webContents.session.setPermissionCheckHandler(() => false);
  panel.on('close', (event) => {
    if (quitting) return;
    if (!tray && !notePending) return;
    event.preventDefault();
    if (!tray) { app.quit(); return; }
    panel.hide();
  });
  panel.on('closed', () => { if (window === panel) window = null; });
  panel.webContents.on('did-finish-load', flushEntity);
  if (show) panel.once('ready-to-show', () => panel.show());
  void panel.loadFile(renderer).catch(report);
  return panel;
}

function flushEntity(): void {
  if (!pendingEntity || !window || window.webContents.isLoadingMainFrame()) return;
  window.webContents.send('workspace.open-entity', pendingEntity);
  pendingEntity = null;
}

function deliver(reminder: Reminder, service: WorkspaceService): void {
  if (!Notification.isSupported()) {
    service.finish(reminder.id, 'failed');
    return;
  }
  const notification = new Notification({
    title: reminder.title,
    body: reminder.recovered ? '错过的工作台提醒' : '工作台提醒',
    icon: asset('workspace.png'),
  });
  keepAlive.add(notification);
  const mark = (status: 'sent' | 'failed' | 'uncertain') => {
    if (!workspaces.isCurrent(service)) return;
    try {
      if (service.finish(reminder.id, status)) changed();
    } catch (error) {
      report(error);
    }
  };
  const timeout = setTimeout(() => {
    mark('uncertain');
    keepAlive.delete(notification);
  }, 90_000);
  const release = () => {
    clearTimeout(timeout);
    keepAlive.delete(notification);
  };
  notification.once('show', () => mark('sent'));
  notification.once('failed', () => { mark('failed'); release(); });
  notification.once('close', () => { mark('uncertain'); release(); });
  notification.on('click', () => {
    if (workspaces.isCurrent(service)) {
      mark('sent');
      try { service.markRead(reminder.id, true); } catch (error) { report(error); }
      pendingEntity = reminder.entity;
      changed();
    }
    openWindow(true);
    flushEntity();
  });
  try {
    notification.show();
  } catch (error) {
    release();
    report(error);
    mark('failed');
  }
}

const scheduler = new Scheduler(() => workspaces.available(), deliver, changed);
const scan = (call: () => void): void => {
  try { call(); } catch (error) { report(error); }
};

function applyLogin(): void {
  const { directory, login } = workspaces.settings();
  if (process.platform !== 'win32' || profile || !app.isPackaged || !directory) return;
  const options = { path: process.execPath, args: ['--startup'] };
  try {
    app.setLoginItemSettings({ openAtLogin: login, ...options });
    if (app.getLoginItemSettings(options).openAtLogin !== login) throw new Error('Login item mismatch');
    loginIssue = null;
  } catch (error) {
    report(error);
    loginIssue = '启动偏好已保存，但未能同步到 Windows，请检查系统启动应用设置。';
  }
}

async function useDialog<T>(run: (parent: BrowserWindow) => Promise<T>): Promise<T> {
  if (dialogOpen) throw new check.InputError('请先关闭当前系统对话框。');
  dialogOpen = true;
  try {
    return await run(openWindow(true));
  } finally {
    dialogOpen = false;
  }
}

function registerIpc(): void {
  type HandlerMap = { [K in keyof Requests]: (input: unknown) => Requests[K]['output'] | Promise<Requests[K]['output']> };
  const handlers: HandlerMap = {
    settings: () => {
      const settings = workspaces.settings();
      if (loginIssue && !settings.issue) settings.issue = loginIssue;
      if (!tray && !settings.issue) settings.issue = '系统托盘不可用，关闭窗口会退出应用，提醒将暂停。';
      return settings;
    },
    choose: () => useDialog(async (parent) => {
      const result = await dialog.showOpenDialog(parent, {
        title: '选择本地工作区目录', properties: ['openDirectory', 'createDirectory'],
      });
      if (result.canceled) return workspaces.settings();
      const prior = workspaces.available();
      const settings = workspaces.choose(result.filePaths[0]);
      if (workspaces.available() !== prior) scheduler.startWorkspace(Date.now());
      if (!prior) applyLogin();
      changed();
      return settings;
    }),
    login: (input) => {
      const settings = workspaces.setLogin(check.flag(input));
      applyLogin();
      return settings;
    },
    snapshot: () => workspaces.service().snapshot(),
    notes: input => workspaces.service().notes.list(input),
    note: input => workspaces.service().notes.get(input),
    saveNote: input => workspaces.service().notes.save(input),
    deleteNote: input => workspaces.service().notes.remove(input),
    saveFolder: input => workspaces.service().notes.folder(input),
    deleteFolder: input => workspaces.service().notes.deleteFolder(input),
    exportNote: input => useDialog(async parent => {
      const service = workspaces.service();
      const note = service.notes.get(input);
      const name = note.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100);
      const selected = await dialog.showSaveDialog(parent, {
        title: '导出 Markdown', defaultPath: name + '.md', filters: [{name:'Markdown', extensions:['md']}],
      });
      if (selected.canceled || !selected.filePath) return null;
      return workspaces.exportMarkdown(service.session, note.id, selected.filePath);
    }),
    noteState: input => {
      if (input !== 'pending' && input !== 'saved' && input !== 'failed') throw new check.InputError('笔记状态无效。');
      notePending = input !== 'saved';
      if (quitAfterSave && input !== 'pending') {
        quitAfterSave = false;
        if (input === 'saved') setImmediate(() => app.quit());
        else openWindow(true);
      }
    },
    timetable: () => workspaces.service().school.read(),
    saveTerm: input => workspaces.service().school.saveTerm(input),
    saveCourse: input => workspaces.service().school.saveCourse(input),
    saveSchedule: input => workspaces.service().school.saveSchedule(input),
    pasteTable: () => { if (window?.isFocused()) window.webContents.paste(); },
    saveCourses: input => workspaces.service().school.saveCourses(input),
    deleteTerm: input => workspaces.service().school.deleteTerm(input),
    deleteCourse: input => workspaces.service().school.deleteCourse(input),
    saveTask: (input) => {
      const row = check.record(input);
      const service = workspaces.service();
      return service.atomic(() => {
        const task = service.writeTask(row.id, row.task);
        if (row.reminderAt !== null) service.writeReminder({ kind: 'task', id: task.id }, row.reminderAt);
        return task;
      });
    },
    statusTask: (input) => {
      const row = check.record(input);
      return workspaces.service().setTaskStatus(row.id, row.status);
    },
    deleteTask: (input) => workspaces.service().deleteTask(input),
    saveEvent: (input) => {
      const row = check.record(input);
      const service = workspaces.service();
      return service.atomic(() => {
        const event = service.writeEvent(row.id, row.event);
        if (row.reminderAt !== null) service.writeReminder({ kind: 'event', id: event.id }, row.reminderAt);
        return event;
      });
    },
    deleteEvent: (input) => workspaces.service().deleteEvent(input),
    saveReminder: (input) => {
      const row = check.record(input);
      return workspaces.service().writeReminder(row.entity, row.fireAt);
    },
    cancelReminder: (input) => workspaces.service().cancelReminder(input),
    readReminder: (input) => {
      const row = check.record(input);
      return workspaces.service().markRead(row.id, row.read);
    },
    backup: () => useDialog(async (parent) => {
      const result = await dialog.showSaveDialog(parent, {
        title: '保存工作区备份', defaultPath: 'Personal-Workspace-' + localDay() + '.pwsbackup', filters: backupFilter,
      });
      if (result.canceled || !result.filePath) return null;
      const path = await workspaces.backup(result.filePath);
      changed();
      return path;
    }),
    restore: (mode) => useDialog(async (parent) => {
      if (mode !== 'new' && mode !== 'replace') throw new check.InputError('请选择恢复方式。');
      const backup = await dialog.showOpenDialog(parent, {
        title: '选择要恢复的备份', properties: ['openFile'], filters: backupFilter,
      });
      if (backup.canceled) return null;
      let directory: string | undefined;
      if (mode === 'new') {
        const destination = await dialog.showOpenDialog(parent, {
          title: '选择用于恢复的空目录', properties: ['openDirectory', 'createDirectory'],
        });
        if (destination.canceled) return null;
        directory = destination.filePaths[0];
      } else {
        const decision = await dialog.showMessageBox(parent, {
          type: 'warning', title: '替换当前工作区', message: '要用选定的备份替换当前工作区吗？',
          detail: '应用会在工作区的 protection 目录中先保留一份保护备份。',
          buttons: ['取消', '备份当前数据并替换'], cancelId: 0, defaultId: 0,
        });
        if (decision.response !== 1) return null;
      }
      const registering = !workspaces.available();
      const result = await workspaces.restore(backup.filePaths[0], mode, directory);
      scheduler.startWorkspace(Date.now());
      if (registering) applyLogin();
      changed();
      return result;
    }),
  };
  const sessionRequests = new Set<keyof Requests>([
    'exportNote', 'noteState',
    'notes', 'note', 'saveNote', 'deleteNote', 'saveFolder', 'deleteFolder',
    'saveTerm', 'saveCourse', 'saveCourses', 'saveSchedule', 'pasteTable', 'deleteTerm', 'deleteCourse',
    'saveTask', 'statusTask', 'deleteTask', 'saveEvent', 'deleteEvent', 'saveReminder', 'cancelReminder', 'readReminder',
  ]);
  ipcMain.handle('workspace.request', async (event, key: unknown, input: unknown, session: unknown): Promise<Result<unknown>> => {
    const frame = event.senderFrame;
    const main = event.sender.mainFrame;
    if (event.sender !== window?.webContents || !frame || frame.routingId !== main.routingId ||
        frame.processId !== main.processId || frame.url !== rendererUrl ||
        typeof key !== 'string' || !Object.hasOwn(handlers, key)) {
      return { ok: false, message: '工作台拒绝了此请求。' };
    }
    try {
      const operation = key as keyof Requests;
      if (sessionRequests.has(operation)) workspaces.forSession(session);
      const value = await handlers[operation](input);
      return { ok: true, value };
    } catch (error) {
      if (error instanceof check.InputError) return { ok: false, message: error.message };
      report(error);
      return { ok: false, message: '操作未完成。请确认目标磁盘可写且文件未被其他程序占用。' };
    }
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => openWindow(true));
  app.on('activate', () => openWindow(true));
  app.on('window-all-closed', () => { if (!tray) app.quit(); });
  app.on('before-quit', (event) => {
    if (notePending && window && !window.isDestroyed() && !window.webContents.isCrashed()) {
      event.preventDefault();
      quitAfterSave = true;
      window.webContents.send('workspace.flush');
      return;
    }
    if (workspaces.working()) {
      event.preventDefault();
      return;
    }
    quitting = true;
  });
  app.on('will-quit', () => workspaces.close());
  void app.whenReady().then(() => {
    workspaces.start();
    registerIpc();
    const icon = nativeImage.createFromPath(asset('workspace.png'));
    try {
      tray = new Tray(icon.resize({ width: 20, height: 20 }));
      tray.setToolTip('Personal Workspace');
      tray.setContextMenu(Menu.buildFromTemplate([
        { label: '打开工作台', click: () => openWindow(true) },
        { type: 'separator' },
        { label: '完全退出', click: () => app.quit() },
      ]));
      tray.on('click', () => openWindow(true));
    } catch (error) { report(error); }
    if (!app.commandLine.hasSwitch('startup') || !workspaces.settings().directory || !tray) openWindow(true);
    scan(() => scheduler.startWorkspace(Date.now()));
    powerMonitor.on('resume', () => scan(() => scheduler.resume(Date.now())));
    const timer = setInterval(() => scan(() => scheduler.scan(Date.now())), 1_000);
    timer.unref();
  }).catch((error: unknown) => {
    report(error);
    dialog.showErrorBox('Personal Workspace', '应用无法启动。请查看本地诊断日志。');
    app.quit();
  });
}

import { contextBridge, ipcRenderer } from 'electron';
import type { OpenTarget, UpdateProgress, WorkspaceBridge } from '../shared/model';

const bridge: WorkspaceBridge = {
  onUpdate(callback) {
    const listener = (_event: unknown, progress: UpdateProgress) => callback(progress);
    ipcRenderer.on('workspace.update', listener);
    return () => ipcRenderer.removeListener('workspace.update', listener);
  },
  request: (key, input, session) => ipcRenderer.invoke('workspace.request', key, input, session),
  onCapture(callback) {
    const listener = () => callback();
    ipcRenderer.on('workspace.capture',listener);
    return () => ipcRenderer.removeListener('workspace.capture',listener);
  },
  onFlush(callback) {
    const listener = () => callback();
    ipcRenderer.on('workspace.flush', listener);
    return () => ipcRenderer.removeListener('workspace.flush', listener);
  },
  onChanged(callback) {
    const listener = () => callback();
    ipcRenderer.on('workspace.changed', listener);
    return () => ipcRenderer.removeListener('workspace.changed', listener);
  },
  onOpenEntity(callback) {
    const listener = (_event: unknown, entity: OpenTarget) => callback(entity);
    ipcRenderer.on('workspace.open-entity', listener);
    return () => ipcRenderer.removeListener('workspace.open-entity', listener);
  },
};

contextBridge.exposeInMainWorld('workspace', bridge);

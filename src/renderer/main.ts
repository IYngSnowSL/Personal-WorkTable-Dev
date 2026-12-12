import { createApp } from 'vue';
import type { WorkspaceBridge } from '../shared/model';
import App from './App.vue';
import './style.css';

declare global {
  interface Window {
    workspace: WorkspaceBridge;
  }
}

createApp(App).mount('#app');

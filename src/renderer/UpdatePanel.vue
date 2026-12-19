<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Download, RefreshCw } from 'lucide-vue-next';
import type { UpdateInfo, UpdateProgress } from '../shared/model';

const props = defineProps<{session: string; unsaved: boolean}>();
const info = ref<UpdateInfo>();
const checking = ref(false);
const checked = ref(false);
const error = ref('');
const progress = ref<UpdateProgress>();
const dialog = ref<HTMLDialogElement>();
const canCancel = computed(() => progress.value?.phase === 'downloading' || progress.value?.phase === 'verifying');
const steps = {
  verifying: '正在验证更新文件',
  downloading: '正在下载安装包',
  backup: '正在保存工作区保护备份',
  installing: '正在安装，即将重新打开工作台',
};
let unsubscribe: (() => void) | undefined;

async function load(check = false) {
  if (checking.value || progress.value) return;
  error.value = '';
  checking.value = true;
  checked.value = false;
  if (check && info.value) info.value.latest = undefined;
  try {
    const result = await window.workspace.request(check ? 'checkUpdate' : 'updateInfo', undefined);
    if (!result.ok) { error.value = result.message; return; }
    info.value = result.value;
    checked.value = check;
  } catch { error.value = '检查失败，请稍后重试。'; }
  finally { checking.value = false; }
}

async function install() {
  const version = info.value?.latest;
  if (!version || !info.value?.canInstall || checking.value || progress.value) return;
  if (props.unsaved) { error.value = '请先提交或清空收集箱、快速记录里的草稿。'; return; }
  error.value = '';
  progress.value = {phase:'verifying', percent:0};
  dialog.value?.showModal();
  try {
    const result = await window.workspace.request('installUpdate', version, props.session);
    if (!result.ok) error.value = result.message;
  } catch { error.value = '未能开始安装，请重新检查更新。'; }
  finally {
    progress.value = undefined;
    dialog.value?.close();
  }
}

function cancel() {
  if (canCancel.value) void window.workspace.request('cancelUpdate', undefined, props.session);
}
onMounted(() => {
  unsubscribe = window.workspace.onUpdate(value => { if (progress.value) progress.value = value; });
  void load();
});
onUnmounted(() => unsubscribe?.());
</script>

<template>
  <section class="panel" aria-label="软件更新">
    <div class="panel-head"><h2>软件更新</h2><RefreshCw :size="17" /></div>
    <div class="settings-body">
      <div class="setting-item">
        <div aria-live="polite">
          <strong>Personal Workspace <span v-if="info">· {{ info.current }}</span></strong>
          <p v-if="checking && info">正在检查 GitHub 正式版…</p>
          <p v-else-if="info?.latest" class="available">发现新版本 {{ info.latest }} · 已验证发布签名</p>
          <p v-else-if="checked">已是最新版本</p>
          <p v-else>仅在点击检查时连接 GitHub，不上传工作区内容。</p>
          <p v-if="error" role="alert" class="update-error">{{ error }}</p>
        </div>
        <button class="button secondary small" :disabled="checking || !!progress" @click="load(true)">
          <RefreshCw :size="14" />检查更新
        </button>
      </div>
      <div v-if="info?.latest" class="setting-item">
        <div v-if="info.canInstall">
          <strong>升级并重启</strong>
          <p>验证签名后会备份当前工作区，安装完成后自动打开。原有数据和本机设置会保留。</p>
        </div>
        <p v-else>请在 Windows 安装版中执行升级。</p>
        <button v-if="info.canInstall" class="button primary small" @click="install" :disabled="checking || !!progress">
          <Download :size="15" />一键升级
        </button>
      </div>
    </div>
  </section>
  <dialog class="editor update-dialog" ref="dialog" aria-label="升级进度" @cancel.prevent="cancel">
    <div class="editor-form" v-if="progress">
      <header class="editor-head"><Download :size="18"/><h2>升级到 {{ info?.latest }}</h2></header>
      <div class="editor-body">
        <strong aria-live="polite">{{ steps[progress.phase] }} {{ progress.phase === 'downloading' && progress.percent >= 0 ? progress.percent + '%' : '' }}</strong>
        <progress aria-label="下载进度" :value="progress.phase === 'downloading' && progress.percent >= 0 ? progress.percent : undefined" max="100"></progress>
        <p class="study-hint">工作区备份将保存在 protection 目录。安装完成前请勿关闭电脑。</p>
        <button v-if="canCancel" class="button secondary small" @click="cancel">取消升级</button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
.setting-item p.available { color: var(--accent); font-weight: 600; }
.setting-item p.update-error { color: var(--danger); }
.update-dialog { max-width: 440px; }
progress { width: 100%; accent-color: var(--primary); }
</style>

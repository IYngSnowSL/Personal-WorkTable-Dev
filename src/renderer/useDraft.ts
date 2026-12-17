import { onMounted, onUnmounted, ref } from 'vue';

// At most one revision is in flight. An edit during a write must use the returned revision.
export function useDraft(session: string, write: () => Promise<void>, refresh: () => Promise<void>) {
  const status = ref(''), error = ref(''), dirty = ref(false);
  let generation = 0;
  let saving: Promise<boolean> | null = null;
  let timer: ReturnType<typeof setTimeout>;
  let detach: (() => void) | undefined;

  function failed(cause: unknown) {
    error.value = cause instanceof Error ? cause.message : '保存失败，请重试。';
  }

  async function state(value: 'pending' | 'saved' | 'failed') {
    const result = await window.workspace.request('noteState', value, session);
    if (!result.ok) throw new Error(result.message);
  }

  function edited() {
    if (!dirty.value) void state('pending').catch(failed);
    dirty.value = true;
    generation++;
    status.value = '等待保存';
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), 500);
  }

  async function save() {
    try {
      while (dirty.value) {
        const version = generation;
        status.value = '保存中…';
        await write();
        if (version !== generation) continue;
        dirty.value = false;
        status.value = '已自动保存';
        error.value = '';
        await state('saved');
        await refresh();
      }
      return true;
    } catch (cause) {
      failed(cause);
      if (dirty.value) {
        status.value = '尚未保存';
        await state('failed').catch(failed);
      }
      return false;
    }
  }

  function flush() {
    clearTimeout(timer);
    if (!saving) saving = save().finally(() => { saving = null; });
    return saving;
  }

  async function discard() {
    if (saving) return false;
    clearTimeout(timer);
    dirty.value = false;
    await state('saved').catch(failed);
    error.value = '';
    return true;
  }

  onMounted(() => { detach = window.workspace.onFlush(() => { void flush(); }); });
  onUnmounted(() => { clearTimeout(timer); detach?.(); });
  return { status, error, dirty, edited, flush, discard, failed };
}

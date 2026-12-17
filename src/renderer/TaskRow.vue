<script setup lang="ts">
import { ArrowUpRight, CalendarDays, Check, Circle, Clock3, Flag, RotateCcw } from 'lucide-vue-next';
import type { Task } from '../shared/model';
import { taskFlags } from '../shared/dates';
import { dayLabel, statusLabels } from './presentation';
import { computed } from 'vue';

const props = defineProps<{ task: Task; today: string; disabled: boolean }>();
const emit = defineEmits<{ edit: [task: Task]; toggle: [task: Task]; plan: [task: Task] }>();
const flags = computed(() => taskFlags(props.task, props.today));
</script>

<template>
  <div class="task-row" :class="{ 'task-done': task.status === 'done' }">
    <button class="task-check" :disabled="disabled || task.status === 'cancelled'"
      :aria-label="task.status === 'done' ? '重新打开 ' + task.title : '完成 ' + task.title"
      @click="emit('toggle', task)">
      <Check v-if="task.status === 'done'" :size="16" />
      <Circle v-else :size="18" />
    </button>
    <button class="task-content" type="button" @click="emit('edit', task)">
      <span class="task-title">{{ task.title }}</span>
      <span class="task-meta">
        <span v-if="task.dueDate"><Clock3 :size="13" />截止 {{ dayLabel(task.dueDate) }}</span>
        <span v-if="!task.planDate && (task.status === 'todo' || task.status === 'doing')">未安排</span>
        <span v-if="task.status === 'doing'">{{ statusLabels[task.status] }}</span>
        <span v-if="task.priority === 'high'" class="warning-text"><Flag :size="13" />高优先级</span>
      </span>
    </button>
    <button class="button small quiet plan-date" :aria-label="'改期 '+task.title" :disabled="disabled" @click="emit('plan',task)">
      <CalendarDays :size="13" />{{ task.planDate ? '计划 '+dayLabel(task.planDate) : '安排日期' }}
    </button>
    <div class="row-tags">
      <span v-if="flags.overdue" class="tag danger">已逾期</span>
      <button v-if="flags.missed" class="tag warning as-button" type="button" title="重新安排"
        @click="emit('edit', task)"><span>错过计划</span><RotateCcw :size="12" />重新安排</button>
      <span v-if="flags.due && !flags.overdue" class="tag accent">今日截止</span>
      <span v-if="task.status === 'cancelled'" class="tag">已取消</span>
    </div>
    <button class="icon-button row-arrow" type="button" :aria-label="'编辑 ' + task.title" @click="emit('edit', task)">
      <ArrowUpRight :size="16" />
    </button>
  </div>
</template>

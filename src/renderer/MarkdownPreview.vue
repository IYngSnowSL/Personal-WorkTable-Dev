<script setup lang="ts">
import { computed } from 'vue';
import MarkdownIt from 'markdown-it';
import math from '@vscode/markdown-it-katex';
import 'katex/dist/katex.min.css';
import hljs from 'highlight.js/lib/core';
import js from 'highlight.js/lib/languages/javascript';
import ts from 'highlight.js/lib/languages/typescript';
import python from 'highlight.js/lib/languages/python';
import java from 'highlight.js/lib/languages/java';
import cpp from 'highlight.js/lib/languages/cpp';
import sql from 'highlight.js/lib/languages/sql';
import bash from 'highlight.js/lib/languages/bash';
import json from 'highlight.js/lib/languages/json';

const props = defineProps<{ source: string }>();
for (const [name, language] of Object.entries({ javascript:js, typescript:ts, python, java, cpp, sql, bash, json })) {
  if (!hljs.getLanguage(name)) hljs.registerLanguage(name, language);
}
const md = new MarkdownIt({
  html: false, linkify: false,
  highlight(code, lang) {
    if (!lang || !hljs.getLanguage(lang) || code.length > 40000) return '';
    return hljs.highlight(code, { language:lang, ignoreIllegals:true }).value;
  },
});
// Preview is offline. Preserve the original Markdown (including URLs) on export only.
md.renderer.rules.image = (tokens, i) => '[图片 · ' + md.utils.escapeHtml(tokens[i].content) + ']';
md.renderer.rules.link_open = () => '<span class="reference">';
md.renderer.rules.link_close = () => '</span>';
md.use(math, { enableFencedBlocks: true, trust:false, maxSize:20, maxExpand:500, throwOnError:false });
const html = computed(() => md.render(props.source));
</script>

<template>
  <article v-if="source" class="markdown-preview" v-html="html"></article>
  <article v-else class="markdown-preview hint">输入 Markdown 后，可在这里查看排版。</article>
</template>

<style>
.markdown-preview { overflow:auto; overflow-wrap:anywhere; padding:18px 22px; line-height:1.85; }
.markdown-preview :is(h1,h2,h3,h4,h5,p,pre,blockquote,table,ul,ol) { margin:0 0 .8em; }
.markdown-preview h1 { font-size:24px; }
.markdown-preview h2 { font-size:20px; }
.markdown-preview h3 { font-size:17px; }
.markdown-preview blockquote { border-left:3px solid var(--accent); padding-left:12px; color:var(--muted); }
.markdown-preview .reference { color:var(--accent); text-decoration:underline; }
.markdown-preview code { font-family:Consolas,monospace; background:var(--raised); padding:.15em .35em; border-radius:3px; }
.markdown-preview pre { padding:14px; overflow:auto; background:var(--raised); border-radius:4px; font-size:13px; }
.markdown-preview pre code { padding:0; }
.markdown-preview table { border-collapse:collapse; }
.markdown-preview :is(td,th) { border:1px solid var(--border); padding:4px 10px; }
.markdown-preview th { background:var(--raised); }
.markdown-preview .katex-display { overflow-x:auto; overflow-y:hidden; padding:3px; }
.markdown-preview .hljs-keyword, .markdown-preview .hljs-title { color:var(--accent); font-weight:bold; }
.markdown-preview .hljs-comment { font-style:italic; color:var(--muted); }
.markdown-preview .hljs-number, .markdown-preview .hljs-string { color:var(--warning); }
</style>

import { tsv, type RawCell } from '../shared/timetablePaste';

// Template contents are inert. No DOM from the clipboard is attached to the window.
export function clipboardRows(data:DataTransfer):RawCell[][] {
  const html = data.getData('text/html');
  if (!html || html.length>2000000) return tsv(data.getData('text/plain'));
  const template = document.createElement('template');
  template.innerHTML = html;
  const table = template.content.querySelector('table');
  if (!table) return tsv(data.getData('text/plain'));
  table.querySelectorAll('script,style,img,svg,link,object,iframe,template,noscript').forEach(node=>node.remove());
  table.querySelectorAll('br').forEach(node=>node.replaceWith('\n'));
  table.querySelectorAll('div,p,li').forEach(node=>node.append('\n'));
  return Array.from(table.rows,row=>Array.from(row.cells,cell=>({
    text:(cell.textContent ?? '').replace(/\u00a0/g,' '),
    rowSpan:cell.rowSpan || 1,colSpan:cell.colSpan,
  })));
}

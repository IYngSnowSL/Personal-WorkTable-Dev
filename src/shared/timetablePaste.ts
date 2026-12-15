import { formatWeeks, parseWeeks, type CourseDraft, type Term } from './timetable';

export type RawCell = { text:string; rowSpan?:number; colSpan?:number };
export type SourceCell = {
  row:number; col:number; rowSpan:number; colSpan:number;
  text:string; entries:CourseDraft[];
};
export type Grid = {days:number[]; labels:string[]; cells:SourceCell[]};
const tooLarge = '表格过大，请分段复制（最多 64 行、16 列、500 个时段）。';

export function tsv(text:string): RawCell[][] {
  if (text.length > 500000) throw Error(tooLarge);
  const rows:RawCell[][] = [[]];
  let field = '', quoted = false;
  const normalized = text.replace(/\r\n?/g,'\n');
  for (let i=0;i<normalized.length;i++) {
    const ch = normalized[i];
    if (ch === '"' && quoted && normalized[i+1] === '"') { field+='"'; i++; }
    else if (ch === '"' && (quoted || !field)) quoted = !quoted;
    else if (!quoted && (ch==='\t' || ch==='\n')) {
      rows.at(-1)!.push({text:field});
      if (rows.length>64 || rows.at(-1)!.length>16) throw Error(tooLarge);
      if (ch==='\n') rows.push([]);
      field = '';
    } else field += ch;
  }
  if (quoted) throw Error('单元格引号未闭合，请重新复制完整的格子。');
  if (field || rows.at(-1)!.length) rows.at(-1)!.push({text:field});
  else rows.pop();
  return rows;
}

function weekday(text:string) {
  const day = /^(?:星期|周|礼拜)\s*([一二三四五六日天1-7])(?:\s.*)?$/.exec(text.trim())?.[1];
  if (!day) return 0;
  return Number(day) || '一二三四五六日'.indexOf(day==='天'?'日':day)+1;
}

export function periodRange(text:string) {
  const m = /^第?\s*(\d{1,2})(?:\s*[-–—~至]\s*(\d{1,2}))?\s*节?$/.exec(text.normalize('NFKC').trim());
  const from = Number(m?.[1]), to = Number(m?.[2] ?? from);
  return from>0 && from<=to && to<=24 ? {from,to} : {from:0,to:0};
}

export function spanRange(labels:string[], row:number, count:number) {
  const parts = labels.slice(row,row+count).map(periodRange);
  if (parts.length!==count || parts.some((p,i)=>!p.from || (i && p.from!==parts[i-1].to+1))) return {from:0,to:0};
  return {from:parts[0].from,to:parts.at(-1)!.to};
}

function parseEntry(text:string,term:Term,day:number,from:number,to:number):CourseDraft {
  const fields = text.split(/[·•|｜\n]/).map(s=>s.trim()).filter(Boolean);
  const title = (fields.shift() ?? '').replace(/^(?:课程名称|课程|课名)[：:]\s*/,'');
  let cycle:CourseDraft['cycle']='all', weekSpec='', teacher='', room='';
  const rest:string[] = [];
  let ambiguous = false;
  const parity = new Set<string>();
  for (const field of fields) {
    const part = field.normalize('NFKC').replace(/\s+/g,'');
    if (/^教师:|^老师:/.test(part) || /老师$|教授$/.test(part)) {
      teacher = field.replace(/^(教师|老师)[：:]\s*/,'');
    } else if (/^(地点|教室):/.test(part)) {
      room = field.replace(/^(地点|教室)[：:]\s*/,'');
    } else if (part.includes('周') || /^[\d,、–—~至-]+$/.test(part) && /[-–—~至]/.test(part)) {
      for (const rule of part.match(/[单双每]/g) ?? []) parity.add(rule);
      const spec = part.replace(/^周次:/,'').replace(/[(]?[单双每]周?[)]?/g,'');
      const weeks = parseWeeks(spec,term.weeks);
      if (weeks.length) {
        if (weekSpec) ambiguous=true;
        weekSpec = formatWeeks(weeks);
      } else if (!/^[单双每]周$/.test(part)) ambiguous=true;
    } else if (/节$/.test(part)) {
      const range = periodRange(part);
      from = range.from; to = range.to;
    } else rest.push(field);
  }
  // Positional fields are accepted only when both teacher and location are supplied.
  if (!teacher && !room && rest.length===2) teacher = rest.shift()!;
  if (!room && rest.length===1) room = rest.shift()!;
  if (parity.size===1) cycle = parity.has('单')?'odd':parity.has('双')?'even':'all';
  if (rest.length || ambiguous || parity.size>1) weekSpec='';
  return {id:null,termId:term.id,title,teacher,room,weekday:day,firstWeek:1,lastWeek:term.weeks,
    start:'',end:'',weekSpec,cycle,periodFrom:from,periodTo:to};
}

function entries(text:string,term:Term,day:number,from:number,to:number) {
  const chunks:string[]=[];
  let lines:string[]=[];
  function flush() {
    if (lines.length) chunks.push(lines.join('\n'));
    lines=[];
  }
  for (const line of text.split(/\r?\n|[;；]/).map(s=>s.trim())) {
    if (!line) { flush(); continue; }
    lines.push(line);
    if (/周/.test(line) && (/[·•|｜]/.test(line) || lines.length>=3)) flush();
  }
  flush();
  return (chunks.length ? chunks : [text]).map(s=>parseEntry(s,term,day,from,to));
}

export function parseGrid(rows:RawCell[][],term:Term): Grid {
  if (rows.length>64) throw Error(tooLarge);
  const matrix:string[][] = rows.map(()=>[]);
  const cells:Omit<SourceCell,'entries'>[] = [];
  for (const [row,items] of rows.entries()) {
    let col=0;
    for (const raw of items) {
      while (matrix[row][col]!==undefined) col++;
      const {rowSpan=1,colSpan=1} = raw;
      if (!Number.isInteger(rowSpan) || !Number.isInteger(colSpan) || rowSpan<1 || colSpan<1 ||
          row+rowSpan>64 || col+colSpan>16 || raw.text.length>10000) throw Error(tooLarge);
      const text = raw.text.trim();
      for (let r=row;r<row+rowSpan;r++) {
        matrix[r] ??= [];
        for (let c=col;c<col+colSpan;c++) matrix[r][c] = '';
      }
      matrix[row][col]=text;
      if (text) cells.push({row,col,rowSpan,colSpan,text});
      col+=colSpan;
    }
  }
  // A weekday in a data cell must never make us discard an earlier course.
  const header = matrix.findIndex(row=>row.some(s=>weekday(s)>0) && !periodRange(row[0] ?? '').from);
  const headerIsSafe = header >= 0 && matrix.slice(0,header).every(row=>
    row.every(s=>!s || /^(?:课表|课程表|周课表)$/.test(s)));
  const startRow = headerIsSafe ? header+1 : 0;
  const startCol = (headerIsSafe && /节次|时间|课程表/.test(matrix[header][0]) ||
    matrix.slice(startRow).some(row=>periodRange(row[0] ?? '').from)) ? 1 : 0;
  const width = Math.max(0,...matrix.map(row=>row.length))-startCol;
  const days = Array.from({length:width},(_,i)=>headerIsSafe ? weekday(matrix[header]?.[startCol+i] ?? '') : 0);
  const labels = matrix.slice(startRow).map(row=>startCol ? row[0] ?? '' : '');
  const result:SourceCell[] = [];
  let total=0;
  for (const cell of cells) {
    if (cell.row<startRow || cell.col<startCol) continue;
    const row = cell.row-startRow, col = cell.col-startCol;
    const {from,to} = spanRange(labels,row,cell.rowSpan);
    const drafts = entries(cell.text,term,cell.colSpan>1 ? 0 : days[col],from,to);
    total+=drafts.length;
    if (total>500) throw Error(tooLarge);
    result.push({...cell,row,col,entries:drafts});
  }
  if (!result.length) throw Error('未找到课程内容，请复制含课程的表格区域。');
  return {days,labels,cells:result};
}

/**
 * SKILL.md 的 YAML frontmatter 读取。
 *
 * 上游技能的 frontmatter 包含单行标量、双引号/单引号转义、嵌套 `metadata:`
 * 映射以及 `>-` / `|-` 等块标量。这里实现这些写法所需的最小 YAML 子集，
 * 不依赖第三方包，也不 import 其他插件。
 *
 * 只解析顶层标量字段；`metadata:` 之类的嵌套映射被忽略。
 *
 * @module dsh-wshobson-python/markdown
 */

/** frontmatter 整块（不含两侧的 `---`），没有则空串。 */
export function frontmatterOf(markdown) {
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(String(markdown));
  return match === null ? '' : match[1];
}

/**
 * 去掉 SKILL.md 的 YAML frontmatter，返回正文。
 *
 * @param {string} markdown 原始文件内容
 * @returns {string} 正文
 */
export function stripFrontmatter(markdown) {
  return String(markdown)
    .replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '')
    .trim();
}

/**
 * 解析 frontmatter 的顶层标量字段。
 *
 * @param {string} markdown 文件全文
 * @returns {Record<string, string>} 字段名 → 字符串值
 */
export function parseFrontmatter(markdown) {
  const fields = {};
  const frontmatter = frontmatterOf(markdown);
  if (frontmatter.length === 0) return fields;

  const lines = frontmatter.split(/\r?\n/);
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    // 跳过空行、缩进行（嵌套内容）和注释
    if (line.trim() === '' || /^\s/.test(line) || line.trimStart().startsWith('#')) {
      index += 1;
      continue;
    }

    const match = /^([A-Za-z0-9_-]+):(.*)$/.exec(line);
    if (match === null) {
      index += 1;
      continue;
    }

    const key = match[1];
    const restRaw = match[2];
    const rest = restRaw.trim();

    // 收集属于当前 key 的后续行：缩进行与空行，直到下一个顶层 key
    let end = index + 1;
    while (end < lines.length) {
      if (lines[end].trim() === '') {
        end += 1;
        continue;
      }
      if (/^\s/.test(lines[end])) {
        end += 1;
        continue;
      }
      break;
    }
    const block = lines.slice(index + 1, end);
    index = end;

    // 块标量：| / > 及其 chomping / 缩进指示符
    const blockHeader = /^([|>])([1-9]?)([+-]?)$/.exec(rest);
    if (blockHeader !== null) {
      fields[key] = parseBlockScalar(block, blockHeader[1], blockHeader[2], blockHeader[3]);
      continue;
    }

    // 引号标量
    if (rest.startsWith('"') || rest.startsWith("'")) {
      const joined = [restRaw.trimStart(), ...block.map((item) => item.trim()).filter((item) => item.length > 0)].join(' ');
      fields[key] = parseQuoted(joined);
      continue;
    }

    // 普通标量：首行 + 缩进续行，按 YAML 折叠为空格
    const plainParts = [rest, ...block.map((item) => item.trim())];
    const nonEmpty = plainParts.filter((item) => item.length > 0);
    if (nonEmpty.length === 0) {
      // `metadata:` 这类只有嵌套映射的 key 不产出字符串值
      continue;
    }
    // 冒号结尾的嵌套映射（如 `metadata:`）不是标量
    if (rest.length === 0 && block.some((item) => /^\s*[A-Za-z0-9_-]+\s*:/.test(item))) {
      continue;
    }
    fields[key] = nonEmpty.join(' ');
  }

  return fields;
}

/**
 * 取一个顶层字段的值。
 *
 * @param {string} markdown 文件全文
 * @param {string} key 字段名
 * @returns {string | undefined} 值；字段不存在或为空时 undefined
 */
export function readField(markdown, key) {
  const value = parseFrontmatter(markdown)[key];
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

/**
 * 处理块标量（`|` 字面块 / `>` 折叠块）。
 *
 * @param {string[]} lines 块内原始行（含缩进）
 * @param {'|' | '>'} style 块风格
 * @param {string} indentDigit 显式缩进指示符（1-9 或空串）
 * @param {string} chomp chomping 指示符（`-`、`+` 或空串）
 * @returns {string} 解析后的标量
 */
function parseBlockScalar(lines, style, indentDigit, chomp) {
  // 去掉尾部空行（块标量默认 clip / strip 都不保留它们）
  const trimmedTail = [...lines];
  while (trimmedTail.length > 0 && trimmedTail[trimmedTail.length - 1].trim() === '') {
    trimmedTail.pop();
  }

  const firstContent = trimmedTail.find((line) => line.trim() !== '');
  if (firstContent === undefined) return '';

  const indent = indentDigit.length > 0
    ? Number(indentDigit)
    : (/^[ \t]*/.exec(firstContent) ?? [''])[0].length;
  const normalized = trimmedTail.map((line) => {
    if (line.trim() === '') return '';
    const prefix = /^[ \t]*/.exec(line)?.[0] ?? '';
    const cut = Math.min(prefix.length, indent);
    return line.slice(cut);
  });

  let content;
  if (style === '|') {
    content = normalized.join('\n');
  } else {
    content = foldLines(normalized);
  }

  if (chomp === '+') return `${content}\n`;
  return content.replace(/\n+$/, '');
}

/**
 * YAML 折叠块的折行：空行分段，段内单行折成空格，段间用换行连接；
 * 段内若含更深缩进的行则保留其换行。
 *
 * @param {string[]} lines 已去公共缩进的行
 * @returns {string} 折叠结果
 */
function foldLines(lines) {
  const chunks = [];
  let current = [];
  for (const line of lines) {
    if (line.trim() === '') {
      if (current.length > 0) {
        chunks.push(current);
        current = [];
      }
      continue;
    }
    current.push(line);
  }
  if (current.length > 0) chunks.push(current);

  return chunks
    .map((chunk) => {
      if (chunk.some((line) => /^\s/.test(line))) return chunk.join('\n');
      return chunk.map((line) => line.trim()).join(' ');
    })
    .join('\n');
}

/**
 * 解析单/双引号标量（含 YAML 转义）。
 *
 * @param {string} text 以引号开头的文本
 * @returns {string} 解析结果
 */
function parseQuoted(text) {
  const quote = text[0];
  let value = '';
  for (let index = 1; index < text.length; index += 1) {
    const char = text[index];
    if (char === quote) {
      if (quote === "'" && text[index + 1] === "'") {
        value += "'";
        index += 1;
        continue;
      }
      break;
    }
    if (quote === '"' && char === '\\') {
      const escaped = text[index + 1];
      index += 1;
      value += unescape(escaped, text, () => index, (next) => {
        index = next;
      });
      continue;
    }
    value += char;
  }
  return value;
}

const SIMPLE_ESCAPES = {
  '0': '\0',
  a: '\x07',
  b: '\b',
  t: '\t',
  '\t': '\t',
  n: '\n',
  v: '\v',
  f: '\f',
  r: '\r',
  e: '\x1b',
  ' ': ' ',
  '"': '"',
  '/': '/',
  '\\': '\\',
  N: '\u0085',
  _: '\u00a0',
  L: '\u2028',
  P: '\u2029',
  "'": "'",
};

function unescape(char, text, getIndex, setIndex) {
  if (char in SIMPLE_ESCAPES) return SIMPLE_ESCAPES[char];
  const width = char === 'x' ? 2 : char === 'u' ? 4 : char === 'U' ? 8 : 0;
  if (width > 0) {
    const start = getIndex() + 1;
    const hex = text.slice(start, start + width);
    if (/^[0-9a-fA-F]+$/.test(hex) && hex.length === width) {
      setIndex(start + width - 1);
      return String.fromCodePoint(Number.parseInt(hex, 16));
    }
  }
  return char;
}

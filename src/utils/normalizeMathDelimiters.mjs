/** Convert complete TeX delimiter pairs, preserving code and incomplete streams. */
export function normalizeMathDelimiters(source) {
  let result = '', i = 0;
  while (i < source.length) {
    // Fenced and indented code must keep literal backslashes (including open fences).
    if (i === 0 || source[i - 1] === '\n') {
      const rest = source.slice(i);
      const fence = /^( {0,3})(`{3,}|~{3,})[^\n]*(?:\n|$)/.exec(rest);
      if (fence) {
        const marker = fence[2][0], length = fence[2].length;
        const closing = new RegExp(`^ {0,3}${marker}{${length},}[ \\t]*\\r?$`, 'm');
        const tail = rest.slice(fence[0].length);
        const match = closing.exec(tail);
        const size = match ? fence[0].length + match.index + match[0].length : rest.length;
        result += rest.slice(0, size); i += size; continue;
      }
      const indent = /^(?: {4}|\t)[^\n]*(?:\n|$)/.exec(rest);
      if (indent) { result += indent[0]; i += indent[0].length; continue; }
    }
    if (source[i] === '`') {
      const run = /^`+/.exec(source.slice(i))[0];
      const pattern = /`+/g;
      pattern.lastIndex = i + run.length;
      let match, end = source.length;
      while ((match = pattern.exec(source))) {
        if (match[0].length === run.length) { end = pattern.lastIndex; break; }
      }
      result += source.slice(i, end); i = end; continue;
    }
    if (source[i] === '\\') {
      const opening = source[i + 1];
      if (opening === '(' || opening === '[') {
        const close = opening === '(' ? '\\)' : '\\]';
        const end = source.indexOf(close, i + 2);
        if (end !== -1) {
          const body = source.slice(i + 2, end).trim();
          // Display math needs its own lines for remark-math to recognize it.
          result += opening === '[' ? `\n\n$$\n${body}\n$$\n\n` : `$${body}$`;
          i = end + 2; continue;
        }
      }
      // An escaped backslash must not start a formula.
      result += source.slice(i, i + 2); i += 2; continue;
    }
    result += source[i++];
  }
  return result;
}

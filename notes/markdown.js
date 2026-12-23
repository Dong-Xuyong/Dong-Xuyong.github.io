/**
 * Zero-dependency Markdown for Notes.
 * Emits HTML with escaped text. Links are http(s) only.
 * Task items are buttons so a tap can toggle them.
 */
(function (root) {
  "use strict";

  function escapeHtml(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function sanitizeUrl(url) {
    var value = String(url || "").trim();
    if (!value || /[\s<>"']/.test(value)) return "";
    if (!/^https?:\/\//i.test(value)) return "";
    return value;
  }

  function anchor(url, labelHtml) {
    return '<a href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">' + labelHtml + "</a>";
  }

  function extractCode(text) {
    var src = String(text == null ? "" : text);
    var slots = [];
    var out = "";
    var i = 0;
    while (i < src.length) {
      if (src.charAt(i) === "`") {
        var close = src.indexOf("`", i + 1);
        if (close > i + 1 && src.slice(i + 1, close).indexOf("\n") === -1) {
          slots.push("<code>" + escapeHtml(src.slice(i + 1, close)) + "</code>");
          out += "\u0000" + (slots.length - 1) + "\u0000";
          i = close + 1;
          continue;
        }
      }
      out += src.charAt(i);
      i++;
    }
    return { text: out, slots: slots };
  }

  function readSlot(src, i) {
    if (src.charAt(i) !== "\u0000") return null;
    var end = src.indexOf("\u0000", i + 1);
    if (end < 0) return null;
    return { index: src.slice(i + 1, end), next: end + 1 };
  }

  function skipSlot(src, i) {
    var slot = readSlot(src, i);
    return slot ? slot.next : i + 1;
  }

  function isWordChar(ch) {
    return !!ch && /[A-Za-z0-9]/.test(ch);
  }

  function readWrapped(src, i, marker) {
    var n = marker.length;
    var isUnderscore = marker.charAt(0) === "_";
    if (src.substr(i, n) !== marker) return null;
    if (i + n >= src.length) return null;
    if (isUnderscore && i > 0 && isWordChar(src.charAt(i - 1))) return null;
    if (src.charAt(i + n) === " " || src.charAt(i + n) === "\n") return null;
    var j = i + n;
    while (j < src.length) {
      if (src.charAt(j) === "\u0000") {
        j = skipSlot(src, j);
        continue;
      }
      if (src.substr(j, n) === marker) {
        if (marker === "*" && (src.charAt(j - 1) === "*" || src.charAt(j + 1) === "*")) {
          j += 1;
          continue;
        }
        if (marker === "_" && (src.charAt(j - 1) === "_" || src.charAt(j + 1) === "_")) {
          j += 1;
          continue;
        }
        if (isUnderscore && isWordChar(src.charAt(j + n))) {
          j += n;
          continue;
        }
        if (src.charAt(j - 1) === " ") {
          j += n;
          continue;
        }
        if (j === i + n) return null;
        return { inner: src.slice(i + n, j), next: j + n };
      }
      j += 1;
    }
    return null;
  }

  function readLink(src, i, slots) {
    var labelEnd;
    var urlEnd;
    var label;
    var rawUrl;
    var space;
    var safe;
    if (src.charAt(i) !== "[") return null;
    labelEnd = src.indexOf("]", i + 1);
    if (labelEnd < 0 || src.charAt(labelEnd + 1) !== "(") return null;
    urlEnd = src.indexOf(")", labelEnd + 2);
    if (urlEnd < 0) return null;
    label = src.slice(i + 1, labelEnd);
    rawUrl = src.slice(labelEnd + 2, urlEnd).trim();
    space = rawUrl.search(/\s/);
    if (space !== -1) rawUrl = rawUrl.slice(0, space);
    safe = sanitizeUrl(rawUrl);
    if (!safe) return { html: scanInline(label, slots, false), next: urlEnd + 1 };
    return { html: anchor(safe, scanInline(label, slots, false)), next: urlEnd + 1 };
  }

  function readAutolink(src, i) {
    var rest;
    var match;
    var url;
    var open;
    var close;
    if (i > 0 && /[A-Za-z0-9]/.test(src.charAt(i - 1))) return null;
    rest = src.slice(i);
    match = /^(https?:\/\/[^\s<>\u0000]+)/.exec(rest);
    if (!match) return null;
    url = match[1];
    while (url.length && /[.,;:!?]/.test(url.charAt(url.length - 1))) url = url.slice(0, -1);
    while (url.charAt(url.length - 1) === ")") {
      open = (url.match(/\(/g) || []).length;
      close = (url.match(/\)/g) || []).length;
      if (close <= open) break;
      url = url.slice(0, -1);
    }
    if (!sanitizeUrl(url)) return null;
    return { url: url, next: i + url.length };
  }

  function scanInline(src, slots, allowLinks) {
    var out = "";
    var i = 0;
    var slot;
    var link;
    var auto;
    var wrapped;
    while (i < src.length) {
      slot = readSlot(src, i);
      if (slot) {
        out += slots[+slot.index] || "";
        i = slot.next;
        continue;
      }
      if (src.charAt(i) === "\n") {
        out += "<br>";
        i += 1;
        continue;
      }
      if (allowLinks && src.charAt(i) === "!" && src.charAt(i + 1) === "[") {
        link = readLink(src, i + 1, slots);
        if (link) {
          out += link.html;
          i = link.next;
          continue;
        }
      }
      if (allowLinks && src.charAt(i) === "[") {
        link = readLink(src, i, slots);
        if (link) {
          out += link.html;
          i = link.next;
          continue;
        }
      }
      if (allowLinks) {
        auto = readAutolink(src, i);
        if (auto) {
          out += anchor(auto.url, escapeHtml(auto.url));
          i = auto.next;
          continue;
        }
      }
      if (src.substr(i, 2) === "~~") {
        wrapped = readWrapped(src, i, "~~");
        if (wrapped) {
          out += "<del>" + scanInline(wrapped.inner, slots, allowLinks) + "</del>";
          i = wrapped.next;
          continue;
        }
      }
      if (src.substr(i, 3) === "***") {
        wrapped = readWrapped(src, i, "***");
        if (wrapped) {
          out += "<strong><em>" + scanInline(wrapped.inner, slots, allowLinks) + "</em></strong>";
          i = wrapped.next;
          continue;
        }
      }
      if (src.substr(i, 2) === "**") {
        wrapped = readWrapped(src, i, "**");
        if (wrapped) {
          out += "<strong>" + scanInline(wrapped.inner, slots, allowLinks) + "</strong>";
          i = wrapped.next;
          continue;
        }
      }
      if (src.substr(i, 2) === "__") {
        wrapped = readWrapped(src, i, "__");
        if (wrapped) {
          out += "<strong>" + scanInline(wrapped.inner, slots, allowLinks) + "</strong>";
          i = wrapped.next;
          continue;
        }
      }
      if (src.charAt(i) === "*") {
        wrapped = readWrapped(src, i, "*");
        if (wrapped) {
          out += "<em>" + scanInline(wrapped.inner, slots, allowLinks) + "</em>";
          i = wrapped.next;
          continue;
        }
      }
      if (src.charAt(i) === "_") {
        wrapped = readWrapped(src, i, "_");
        if (wrapped) {
          out += "<em>" + scanInline(wrapped.inner, slots, allowLinks) + "</em>";
          i = wrapped.next;
          continue;
        }
      }
      out += escapeHtml(src.charAt(i));
      i += 1;
    }
    return out;
  }

  function renderInline(text) {
    var extracted = extractCode(text);
    return scanInline(extracted.text, extracted.slots, true);
  }

  function linesOf(source) {
    return String(source == null ? "" : source).replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  }

  function isBlank(line) {
    return !String(line || "").trim();
  }

  function isHr(line) {
    return /^\s*([-*_])\1{2,}\s*$/.test(line || "");
  }

  function isFenceOpen(line) {
    return /^(`{3,}|~{3,})/.test(line || "");
  }

  function readHeading(line) {
    var match = /^(#{1,6})\s+(\S.*)$/.exec(line || "");
    if (!match) return null;
    return {
      level: match[1].length,
      text: match[2].replace(/\s+#+\s*$/, ""),
    };
  }

  function splitCells(line) {
    var value = String(line || "").trim();
    if (value.charAt(0) === "|") value = value.slice(1);
    if (value.charAt(value.length - 1) === "|") value = value.slice(0, -1);
    return value.split("|").map(function (cell) { return cell.trim(); });
  }

  function isSeparator(line) {
    var cells;
    if (!line || line.indexOf("-") === -1) return false;
    cells = splitCells(line);
    if (!cells.length) return false;
    return cells.every(function (cell) { return /^:?-{3,}:?$/.test(cell); });
  }

  function cellAlignment(cell) {
    var left = cell.charAt(0) === ":";
    var right = cell.charAt(cell.length - 1) === ":";
    if (left && right) return "center";
    if (right) return "right";
    return "left";
  }

  function isTable(lines, index) {
    if (!lines[index] || lines[index].indexOf("|") === -1) return false;
    return isSeparator(lines[index + 1] || "");
  }

  function markerInfo(line) {
    var match = /^(\s*)([*+-]|\d+[.)])\s+(.*)$/.exec(line || "");
    var indent;
    var rest;
    var task;
    if (!match) return null;
    if (isHr(line)) return null;
    indent = match[1].replace(/\t/g, "    ").length;
    rest = match[3];
    task = /^\[([ xX])\](?:\s+(.*))?$/.exec(rest);
    if (task) {
      return {
        indent: indent,
        ordered: /\d/.test(match[2]),
        task: task[1].toLowerCase() === "x",
        text: task[2] || "",
      };
    }
    return { indent: indent, ordered: /\d/.test(match[2]), task: null, text: rest };
  }

  function startsBlock(lines, index) {
    var line = lines[index];
    if (line == null) return false;
    if (isFenceOpen(line) || isHr(line) || readHeading(line) || /^\s*>/.test(line)) return true;
    if (isTable(lines, index)) return true;
    return !!markerInfo(line);
  }

  function taskButton(ctx, defaultOn, text) {
    var index = ctx.task;
    var key = String(index);
    var on = !!defaultOn;
    ctx.task += 1;
    if (ctx.checks && Object.prototype.hasOwnProperty.call(ctx.checks, key)) on = !!ctx.checks[key];
    return '<button type="button" class="task' + (on ? " is-done" : "") + '" data-task="' + index + '" aria-pressed="' + (on ? "true" : "false") + '"><span class="box" aria-hidden="true"></span><span class="task-text">' + renderInline(text) + "</span></button>";
  }

  function readFence(lines, index) {
    var open = /^(`{3,}|~{3,})(.*)$/.exec(lines[index] || "");
    var mark;
    var min;
    var lang;
    var body;
    var j;
    var closer;
    if (!open) return null;
    mark = open[1].charAt(0);
    min = open[1].length;
    lang = (open[2] || "").trim().split(/\s+/)[0] || "";
    if (!/^[\w+-]*$/.test(lang)) lang = "";
    body = [];
    j = index + 1;
    closer = new RegExp("^" + mark + "{" + min + ",}\\s*$");
    while (j < lines.length && !closer.test(lines[j])) {
      body.push(lines[j]);
      j += 1;
    }
    if (j < lines.length) j += 1;
    var pre = "<pre><code" + (lang ? ' class="language-' + lang + '"' : "") + ">" + escapeHtml(body.join("\n")) + "</code></pre>";
    return {
      html: lang ? '<div class="md-code-wrap" data-lang="' + escapeHtml(lang) + '">' + pre + "</div>" : pre,
      next: j,
    };
  }

  function readTable(lines, index) {
    var header = splitCells(lines[index]);
    var aligns = splitCells(lines[index + 1]).map(cellAlignment);
    var rows = [];
    var j = index + 2;
    var html = '<div class="md-table-wrap"><table><thead><tr>';
    while (j < lines.length && !isBlank(lines[j]) && lines[j].indexOf("|") !== -1 && !isSeparator(lines[j])) {
      rows.push(splitCells(lines[j]));
      j += 1;
    }
    header.forEach(function (cell, col) {
      var align = aligns[col] && aligns[col] !== "left" ? ' class="align-' + aligns[col] + '"' : "";
      html += "<th" + align + ">" + renderInline(cell) + "</th>";
    });
    html += "</tr></thead><tbody>";
    rows.forEach(function (row) {
      html += "<tr>";
      header.forEach(function (_, col) {
        var align = aligns[col] && aligns[col] !== "left" ? ' class="align-' + aligns[col] + '"' : "";
        html += "<td" + align + ">" + renderInline(row[col] || "") + "</td>";
      });
      html += "</tr>";
    });
    html += "</tbody></table></div>";
    return { html: html, next: j };
  }

  function readQuote(lines, index, ctx) {
    var inner = [];
    var j = index;
    while (j < lines.length && /^\s*>\s?/.test(lines[j])) {
      inner.push(lines[j].replace(/^\s*>\s?/, ""));
      j += 1;
    }
    return { html: "<blockquote>" + renderLines(inner, ctx) + "</blockquote>", next: j };
  }

  function parseList(lines, index) {
    var first = markerInfo(lines[index]);
    var base;
    var ordered;
    var items = [];
    var j;
    if (!first) return null;
    base = first.indent;
    ordered = first.ordered;
    j = index;
    while (j < lines.length) {
      if (isBlank(lines[j])) {
        var look = j + 1;
        var peeked;
        while (look < lines.length && isBlank(lines[look])) look += 1;
        peeked = look < lines.length ? markerInfo(lines[look]) : null;
        if (!peeked || peeked.indent < base) break;
        j = look;
      }
      var mark = markerInfo(lines[j]);
      if (!mark || mark.indent < base) break;
      if (mark.indent >= base + 2) {
        if (!items.length) break;
        var nested = parseList(lines, j);
        if (!nested || nested.next <= j) break;
        items[items.length - 1].children.push(nested);
        j = nested.next;
        continue;
      }
      if (mark.ordered !== ordered) break;
      j += 1;
      var text = mark.text;
      var children = [];
      while (j < lines.length) {
        if (isBlank(lines[j])) {
          var look2 = j + 1;
          var peek2;
          while (look2 < lines.length && isBlank(lines[look2])) look2 += 1;
          peek2 = look2 < lines.length ? markerInfo(lines[look2]) : null;
          if (peek2 && peek2.indent >= base + 2) {
            j = look2;
            continue;
          }
          break;
        }
        var inner = markerInfo(lines[j]);
        if (inner && inner.indent >= base + 2) {
          var sub = parseList(lines, j);
          if (!sub || sub.next <= j) break;
          children.push(sub);
          j = sub.next;
          continue;
        }
        if (inner && inner.indent <= base) break;
        if (/^\s+\S/.test(lines[j]) && !inner) {
          text += " " + lines[j].trim();
          j += 1;
          continue;
        }
        break;
      }
      items.push({ task: mark.task, text: text, children: children });
    }
    return { ordered: ordered, items: items, next: j };
  }

  function renderList(tree, ctx) {
    var tag = tree.ordered ? "ol" : "ul";
    var html = "<" + tag + ">";
    tree.items.forEach(function (item) {
      html += "<li" + (item.task === null ? "" : ' class="task-li"') + ">";
      html += item.task === null ? renderInline(item.text) : taskButton(ctx, item.task, item.text);
      item.children.forEach(function (child) { html += renderList(child, ctx); });
      html += "</li>";
    });
    html += "</" + tag + ">";
    return html;
  }

  function readList(lines, index, ctx) {
    var tree = parseList(lines, index);
    if (!tree) return null;
    return { html: renderList(tree, ctx), next: tree.next };
  }

  function joinParagraph(parts) {
    var out = [];
    parts.forEach(function (line, index) {
      if (index && /\s{2}$/.test(parts[index - 1])) out.push("\n");
      else if (index) out.push(" ");
      out.push(line.replace(/\s+$/, ""));
    });
    return out.join("");
  }

  function readParagraph(lines, index) {
    var parts = [];
    var j = index;
    while (j < lines.length && !isBlank(lines[j]) && (j === index || !startsBlock(lines, j))) {
      parts.push(lines[j]);
      j += 1;
    }
    return { html: "<p>" + renderInline(joinParagraph(parts)) + "</p>", next: j };
  }

  function readBlock(lines, index, ctx) {
    var fence = readFence(lines, index);
    var heading;
    var list;
    if (fence) return fence;
    if (isTable(lines, index)) return readTable(lines, index);
    if (isHr(lines[index])) return { html: "<hr>", next: index + 1 };
    heading = readHeading(lines[index]);
    if (heading) {
      return {
        html: "<h" + heading.level + ">" + renderInline(heading.text) + "</h" + heading.level + ">",
        next: index + 1,
      };
    }
    if (/^\s*>/.test(lines[index])) return readQuote(lines, index, ctx);
    list = markerInfo(lines[index]);
    if (list) return readList(lines, index, ctx);
    return readParagraph(lines, index);
  }

  function renderLines(lines, ctx) {
    var html = [];
    var i = 0;
    while (i < lines.length) {
      var block;
      if (isBlank(lines[i])) {
        i += 1;
        continue;
      }
      block = readBlock(lines, i, ctx);
      if (!block || block.next <= i) {
        html.push("<p>" + renderInline(lines[i]) + "</p>");
        i += 1;
        continue;
      }
      html.push(block.html);
      i = block.next;
    }
    return html.join("");
  }

  function render(source, options) {
    var checks = options && options.checks && typeof options.checks === "object" ? options.checks : {};
    var lines = linesOf(source);
    var hasText = lines.some(function (line) { return !isBlank(line); });
    if (!hasText) return "";
    return renderLines(lines, { checks: checks, task: 0 });
  }

  function toPlainText(source) {
    var lines = linesOf(source);
    var out = [];
    var inFence = false;
    lines.forEach(function (line) {
      var trimmed = line.trim();
      if (/^(`{3,}|~{3,})/.test(trimmed)) {
        inFence = !inFence;
        return;
      }
      if (!trimmed || isHr(trimmed) || isSeparator(trimmed)) return;
      if (inFence) {
        out.push(trimmed);
        return;
      }
      var clean = trimmed
        .replace(/^#{1,6}\s+/, "")
        .replace(/^>\s?/, "")
        .replace(/^([*+-]|\d+[.)])\s+(\[[ xX]\]\s+)?/, "")
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
        .replace(/`([^`]+)`/g, "$1")
        .replace(/(\*\*\*|\*\*|__|~~|\*|_)(.*?)\1/g, "$2")
        .replace(/\|/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (clean) out.push(clean);
    });
    return out.join(" · ");
  }

  var api = {
    render: render,
    escapeHtml: escapeHtml,
    sanitizeUrl: sanitizeUrl,
    toPlainText: toPlainText,
  };

  root.NotesMarkdown = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

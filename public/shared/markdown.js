export function escapeHtml(input) {
    return input
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
export function sanitizeUrl(rawUrl) {
    const cleaned = rawUrl
        .replace(/&amp;/g, '&')
        .replace(/[\u0000-\u0020\u007f-\u009f]/g, '')
        .trim();
    if (!cleaned)
        return null;
    if (/^&#/i.test(cleaned))
        return null;
    try {
        const parsed = new URL(cleaned);
        const protocol = parsed.protocol.toLowerCase();
        if (protocol === 'https:' || protocol === 'http:' || protocol === 'mailto:') {
            return escapeHtml(parsed.toString());
        }
        return null;
    }
    catch {
        return null;
    }
}
const ARTIFACT_LANGS = new Set(['html', 'svg', 'mermaid']);
function renderInline(escapedText) {
    const tokens = [];
    // 1. Inline code spans first
    let text = escapedText.replace(/`([^`\n]+)`/g, (_match, code) => {
        const token = `\u0000TK${tokens.length}\u0000`;
        tokens.push(`<code class="inline-code" dir="ltr">${code}</code>`);
        return token;
    });
    // 2. Inline math $...$ (avoid matching plain prices like $100)
    text = text.replace(/(^|[^\\$])\$([^\s$](?:[^$\n]*?[^\s$])?)\$(?!\d)/g, (_match, prefix, expr) => {
        const token = `\u0000TK${tokens.length}\u0000`;
        tokens.push(`<span class="math-inline" dir="ltr">${expr}</span>`);
        return `${prefix}${token}`;
    });
    // 3. Links: [label](url)
    text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label, url) => {
        const safeUrl = sanitizeUrl(url);
        if (!safeUrl) {
            return label;
        }
        return `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer nofollow">${label}</a>`;
    });
    // 4. Emphasis
    text = text.replace(/\*\*\*([^*\n]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
    text = text.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
    // 5. Restore protected tokens
    text = text.replace(/\u0000TK(\d+)\u0000/g, (_match, idxRaw) => {
        const idx = Number.parseInt(idxRaw, 10);
        return tokens[idx] ?? '';
    });
    return text;
}
function isTableDivider(line) {
    const trimmed = line.trim();
    if (!trimmed.includes('|'))
        return false;
    return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(trimmed);
}
function splitTableRow(line) {
    const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    return trimmed.split('|').map((cell) => cell.trim());
}
export function renderSafeMarkdown(markdown) {
    if (!markdown)
        return '';
    const normalized = markdown.replace(/\r\n?/g, '\n');
    const blocks = [];
    // Extract fenced code blocks before escaping the rest
    let withPlaceholders = normalized.replace(/```([a-zA-Z0-9_+-]*)[ \t]*\n?([\s\S]*?)```/g, (_match, langRaw, codeRaw) => {
        const lang = (langRaw || '').replace(/[^a-zA-Z0-9_+-]/g, '').slice(0, 24);
        const langLower = lang.toLowerCase();
        const safeCode = escapeHtml(codeRaw.replace(/\n$/, ''));
        const langBadge = lang
            ? `<span class="code-lang">${escapeHtml(lang)}</span>`
            : '<span class="code-lang">code</span>';
        const artifactAttr = ARTIFACT_LANGS.has(langLower)
            ? ` data-artifact-kind="${langLower}"`
            : '';
        const previewBtn = ARTIFACT_LANGS.has(langLower)
            ? '<button type="button" class="preview-artifact-btn">پیش‌نمایش</button>'
            : '';
        const blockHtml = `<div class="code-block" dir="ltr"${artifactAttr}>` +
            `<div class="code-header">${langBadge}<div class="code-header-actions">${previewBtn}<button type="button" class="copy-code-btn">کپی</button></div></div>` +
            `<pre><code>${safeCode}</code></pre>` +
            `</div>`;
        const placeholder = `\u0000CB${blocks.length}\u0000`;
        blocks.push(blockHtml);
        return `\n${placeholder}\n`;
    });
    // Extract display math blocks $$...$$
    withPlaceholders = withPlaceholders.replace(/\$\$([\s\S]+?)\$\$/g, (_match, exprRaw) => {
        const safeExpr = escapeHtml(exprRaw.trim());
        const placeholder = `\u0000CB${blocks.length}\u0000`;
        blocks.push(`<div class="math-block" dir="ltr">${safeExpr}</div>`);
        return `\n${placeholder}\n`;
    });
    // Escape ALL remaining HTML so raw tags/attributes/scripts can never render as HTML
    const escaped = escapeHtml(withPlaceholders);
    const lines = escaped.split('\n');
    const htmlParts = [];
    let i = 0;
    while (i < lines.length) {
        const line = lines[i] ?? '';
        const trimmed = line.trim();
        if (!trimmed) {
            i += 1;
            continue;
        }
        const cbMatch = trimmed.match(/^\u0000CB(\d+)\u0000$/);
        if (cbMatch) {
            const idx = Number.parseInt(cbMatch[1] ?? '0', 10);
            htmlParts.push(blocks[idx] ?? '');
            i += 1;
            continue;
        }
        if (/^(?:---|\*\*\*|___)$/.test(trimmed)) {
            htmlParts.push('<hr>');
            i += 1;
            continue;
        }
        const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
        if (headingMatch) {
            const level = headingMatch[1]?.length ?? 2;
            const content = renderInline(headingMatch[2] ?? '');
            htmlParts.push(`<h${level} dir="auto">${content}</h${level}>`);
            i += 1;
            continue;
        }
        if (/^&gt;\s?/.test(trimmed)) {
            const quoteLines = [];
            while (i < lines.length && /^&gt;\s?/.test((lines[i] ?? '').trim())) {
                quoteLines.push(renderInline((lines[i] ?? '').trim().replace(/^&gt;\s?/, '')));
                i += 1;
            }
            htmlParts.push(`<blockquote dir="auto">${quoteLines.join('<br>')}</blockquote>`);
            continue;
        }
        const nextLine = lines[i + 1] ?? '';
        if (trimmed.includes('|') && i + 1 < lines.length && isTableDivider(nextLine)) {
            const headers = splitTableRow(trimmed);
            i += 2;
            const rows = [];
            while (i < lines.length) {
                const rowLine = (lines[i] ?? '').trim();
                if (!rowLine || !rowLine.includes('|'))
                    break;
                rows.push(splitTableRow(rowLine));
                i += 1;
            }
            const thead = `<thead><tr>${headers.map((h) => `<th dir="auto">${renderInline(h)}</th>`).join('')}</tr></thead>`;
            const tbody = `<tbody>${rows
                .map((row) => `<tr>${headers.map((_, idx) => `<td dir="auto">${renderInline(row[idx] ?? '')}</td>`).join('')}</tr>`)
                .join('')}</tbody>`;
            htmlParts.push(`<div class="table-wrap"><table>${thead}${tbody}</table></div>`);
            continue;
        }
        // Unordered list (including task checkboxes - [x] / - [ ])
        if (/^[-*+]\s+/.test(trimmed)) {
            const items = [];
            let isTaskList = false;
            while (i < lines.length && /^[-*+]\s+/.test((lines[i] ?? '').trim())) {
                const itemRaw = (lines[i] ?? '').trim().replace(/^[-*+]\s+/, '');
                const taskMatch = itemRaw.match(/^\[([ xX])\]\s+(.+)$/);
                if (taskMatch) {
                    isTaskList = true;
                    const checked = taskMatch[1]?.toLowerCase() === 'x';
                    items.push(`<li class="task-item" dir="auto"><input type="checkbox" disabled${checked ? ' checked' : ''} /><span>${renderInline(taskMatch[2] ?? '')}</span></li>`);
                }
                else {
                    items.push(`<li dir="auto">${renderInline(itemRaw)}</li>`);
                }
                i += 1;
            }
            htmlParts.push(`<ul${isTaskList ? ' class="task-list"' : ''}>${items.join('')}</ul>`);
            continue;
        }
        if (/^\d+[.)]\s+/.test(trimmed)) {
            const items = [];
            while (i < lines.length && /^\d+[.)]\s+/.test((lines[i] ?? '').trim())) {
                items.push(`<li dir="auto">${renderInline((lines[i] ?? '').trim().replace(/^\d+[.)]\s+/, ''))}</li>`);
                i += 1;
            }
            htmlParts.push(`<ol>${items.join('')}</ol>`);
            continue;
        }
        const paraLines = [];
        while (i < lines.length) {
            const curr = (lines[i] ?? '').trim();
            if (!curr ||
                /^\u0000CB(\d+)\u0000$/.test(curr) ||
                /^(?:---|\*\*\*|___)$/.test(curr) ||
                /^(#{1,4})\s+/.test(curr) ||
                /^&gt;\s?/.test(curr) ||
                /^[-*+]\s+/.test(curr) ||
                /^\d+[.)]\s+/.test(curr)) {
                break;
            }
            if (curr.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1] ?? '')) {
                break;
            }
            paraLines.push(renderInline(curr));
            i += 1;
        }
        htmlParts.push(`<p dir="auto">${paraLines.join('<br>')}</p>`);
    }
    return htmlParts.join('');
}

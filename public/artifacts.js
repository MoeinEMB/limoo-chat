function escapeForHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildArtifactSrcdoc(kind, code) {
  if (kind === 'svg') {
    const cleanedSvg = code.replace(/<script[\s\S]*?<\/script>/gi, '');
    return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><style>
  html, body { margin: 0; padding: 20px; min-height: 100%; display: flex; align-items: center; justify-content: center; background: #FCFBF5; box-sizing: border-box; }
  svg { max-width: 100%; max-height: 85vh; height: auto; }
</style></head><body>${cleanedSvg}</body></html>`;
  }

  if (kind === 'mermaid') {
    return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><style>
  html, body { margin: 0; padding: 20px; background: #FCFBF5; font-family: system-ui, sans-serif; display: flex; justify-content: center; }
  .mermaid { max-width: 100%; }
  .err { color: #b91c1c; font-size: 13px; white-space: pre-wrap; }
</style></head><body>
  <div class="mermaid">${escapeForHtml(code)}</div>
  <script src="https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js"></script>
  <script>
    if (window.mermaid) {
      window.mermaid.initialize({ startOnLoad: true, theme: 'base', themeVariables: { primaryColor: '#FEF9C3', primaryBorderColor: '#CA8A04', primaryTextColor: '#1B1E14', lineColor: '#585D4A' } });
    }
  </script>
</body></html>`;
  }

  // HTML artifact
  const trimmed = code.trim();
  if (/^<!doctype/i.test(trimmed) || /^<html/i.test(trimmed)) {
    return trimmed;
  }
  return `<!DOCTYPE html>
<html lang="fa" dir="auto"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><style>
  body { margin: 0; padding: 20px; font-family: system-ui, sans-serif; background: #FCFBF5; color: #1B1E14; line-height: 1.7; }
</style></head><body>${trimmed}</body></html>`;
}

export function createArtifactController(els) {
  let currentKind = 'html';
  let currentCode = '';
  let activeTab = 'preview';

  function renderView() {
    const isPreview = activeTab === 'preview';
    els.tabPreview.classList.toggle('active', isPreview);
    els.tabCode.classList.toggle('active', !isPreview);
    els.frameWrap.classList.toggle('hidden', !isPreview);
    els.codeWrap.classList.toggle('hidden', isPreview);
  }

  function open(kind, code) {
    currentKind = kind || 'html';
    currentCode = code || '';
    activeTab = 'preview';

    const labelMap = { html: 'پیش‌نمایش HTML', svg: 'پیش‌نمایش SVG', mermaid: 'نمودار Mermaid' };
    els.title.textContent = labelMap[currentKind] || 'پیش‌نمایش';
    els.codePre.textContent = currentCode;
    // Strict iframe sandbox: allow-scripts ONLY (no allow-same-origin) so generated code cannot access cookies or app APIs
    els.iframe.setAttribute('sandbox', 'allow-scripts');
    els.iframe.srcdoc = buildArtifactSrcdoc(currentKind, currentCode);
    els.pane.classList.remove('hidden');
    renderView();
  }

  function close() {
    els.pane.classList.add('hidden');
    els.iframe.srcdoc = '';
  }

  els.closeBtn.addEventListener('click', close);
  els.tabPreview.addEventListener('click', () => {
    activeTab = 'preview';
    renderView();
  });
  els.tabCode.addEventListener('click', () => {
    activeTab = 'code';
    renderView();
  });
  els.copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(currentCode);
      els.copyBtn.textContent = 'کپی شد';
      setTimeout(() => {
        els.copyBtn.textContent = 'کپی';
      }, 1500);
    } catch {
      els.copyBtn.textContent = 'خطا';
    }
  });
  els.downloadBtn.addEventListener('click', () => {
    const ext = currentKind === 'svg' ? 'svg' : currentKind === 'mermaid' ? 'mmd' : 'html';
    const blob = new Blob([currentCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `limoo-artifact.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  return { open, close };
}

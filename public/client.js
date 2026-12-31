import { createArtifactController } from './artifacts.js';
import { renderSafeMarkdown } from './shared/markdown.js';

const state = {
  user: null,
  pendingRequestsCount: 0,
  adminUsers: [],
  adminDefaultLimits: { perMinute: 10, perDay: 150 },
  adminTab: 'pending',
  adminUsage: null,
  adminInlineForm: null, // { userId, type: 'quota' | 'password' }
  prefsTab: 'instructions',
  preferences: { customInstructions: '', defaultModel: '' },
  memories: [],
  assistants: [],
  activeAssistantId: null,
  models: [],
  defaultModel: 'gemma-4-31b-it',
  selectedModel: 'gemma-4-31b-it',
  temperature: 0.7,
  reasoningEffort: 'none',
  webSearch: false,
  limits: { perMinute: 10, perDay: 150, usedMinute: 0, usedDay: 0 },
  conversations: [],
  searchQuery: '',
  pendingDeleteId: null,
  renamingConvId: null,
  activeConversationId: null,
  messages: [],
  pendingAttachments: [],
  isStreaming: false,
  abortController: null,
  userScrolledUp: false,
  deferredInstallPrompt: null,
  speechRecognition: null,
  isRecording: false,
};

const els = {
  loadingView: document.getElementById('loading-view'),
  loginView: document.getElementById('login-view'),
  appView: document.getElementById('app-view'),
  tabLogin: document.getElementById('tab-login'),
  tabWaitlist: document.getElementById('tab-waitlist'),
  loginForm: document.getElementById('login-form'),
  usernameInput: document.getElementById('username-input'),
  passwordInput: document.getElementById('password-input'),
  togglePasswordBtn: document.getElementById('toggle-password-btn'),
  loginError: document.getElementById('login-error'),
  loginSubmitBtn: document.getElementById('login-submit-btn'),
  waitlistForm: document.getElementById('waitlist-form'),
  wlDisplayInput: document.getElementById('wl-display-input'),
  wlUsernameInput: document.getElementById('wl-username-input'),
  wlPasswordInput: document.getElementById('wl-password-input'),
  wlNoteInput: document.getElementById('wl-note-input'),
  waitlistError: document.getElementById('waitlist-error'),
  waitlistSuccess: document.getElementById('waitlist-success'),
  waitlistSubmitBtn: document.getElementById('waitlist-submit-btn'),
  loginInstallBtn: document.getElementById('login-install-btn'),

  sidebar: document.getElementById('sidebar'),
  sidebarBackdrop: document.getElementById('sidebar-backdrop'),
  openSidebarBtn: document.getElementById('open-sidebar-btn'),
  collapseSidebarBtn: document.getElementById('collapse-sidebar-btn'),
  newChatBtn: document.getElementById('new-chat-btn'),
  topbarNewChatBtn: document.getElementById('topbar-new-chat-btn'),
  exportChatBtn: document.getElementById('export-chat-btn'),
  cmdPaletteBtn: document.getElementById('cmd-palette-btn'),
  conversationSearch: document.getElementById('conversation-search'),
  conversationList: document.getElementById('conversation-list'),
  prefsPanelBtn: document.getElementById('prefs-panel-btn'),
  adminPanelBtn: document.getElementById('admin-panel-btn'),
  adminPendingBadge: document.getElementById('admin-pending-badge'),
  installPwaBtn: document.getElementById('install-pwa-btn'),
  userAvatar: document.getElementById('user-avatar'),
  userDisplayName: document.getElementById('user-display-name'),
  quotaBadge: document.getElementById('quota-badge'),
  quotaFill: document.getElementById('quota-fill'),
  themeToggleBtn: document.getElementById('theme-toggle-btn'),
  themeIconSun: document.getElementById('theme-icon-sun'),
  themeIconMoon: document.getElementById('theme-icon-moon'),
  logoutBtn: document.getElementById('logout-btn'),

  modelPicker: document.getElementById('model-picker'),
  modelTrigger: document.getElementById('model-trigger'),
  modelTriggerLabel: document.getElementById('model-trigger-label'),
  modelPopover: document.getElementById('model-popover'),
  modelCountBadge: document.getElementById('model-count-badge'),
  modelList: document.getElementById('model-list'),
  composerModelHint: document.getElementById('composer-model-hint'),
  activeChatTitle: document.getElementById('active-chat-title'),

  chatScroll: document.getElementById('chat-scroll'),
  welcomePanel: document.getElementById('welcome-panel'),
  welcomeHeading: document.getElementById('welcome-heading'),
  messagesContainer: document.getElementById('messages-container'),
  scrollBottomBtn: document.getElementById('scroll-bottom-btn'),
  chatErrorBanner: document.getElementById('chat-error-banner'),
  chatErrorText: document.getElementById('chat-error-text'),
  dismissErrorBtn: document.getElementById('dismiss-error-btn'),

  chatForm: document.getElementById('chat-form'),
  attachmentStrip: document.getElementById('attachment-strip'),
  fileInput: document.getElementById('file-input'),
  attachBtn: document.getElementById('attach-btn'),
  webSearchBtn: document.getElementById('web-search-btn'),
  assistantChipBtn: document.getElementById('assistant-chip-btn'),
  assistantChipLabel: document.getElementById('assistant-chip-label'),
  assistantPopover: document.getElementById('assistant-popover'),
  paramsBtn: document.getElementById('params-btn'),
  paramsPopover: document.getElementById('params-popover'),
  tempRange: document.getElementById('temp-range'),
  tempValue: document.getElementById('temp-value'),
  reasoningSelect: document.getElementById('reasoning-select'),
  voiceBtn: document.getElementById('voice-btn'),
  messageInput: document.getElementById('message-input'),
  sendBtn: document.getElementById('send-btn'),
  stopBtn: document.getElementById('stop-btn'),

  artifactPane: document.getElementById('artifact-pane'),
  artifactTitle: document.getElementById('artifact-title'),
  artifactTabPreview: document.getElementById('artifact-tab-preview'),
  artifactTabCode: document.getElementById('artifact-tab-code'),
  artifactCopyBtn: document.getElementById('artifact-copy-btn'),
  artifactDownloadBtn: document.getElementById('artifact-download-btn'),
  artifactCloseBtn: document.getElementById('artifact-close-btn'),
  artifactFrameWrap: document.getElementById('artifact-frame-wrap'),
  artifactIframe: document.getElementById('artifact-iframe'),
  artifactCodeWrap: document.getElementById('artifact-code-wrap'),
  artifactCodePre: document.getElementById('artifact-code-pre'),

  cmdModal: document.getElementById('cmd-modal'),
  cmdInput: document.getElementById('cmd-input'),
  cmdCloseBtn: document.getElementById('cmd-close-btn'),
  cmdResults: document.getElementById('cmd-results'),

  prefsModal: document.getElementById('prefs-modal'),
  prefsCloseBtn: document.getElementById('prefs-close-btn'),
  prefsTabInstructions: document.getElementById('prefs-tab-instructions'),
  prefsTabMemories: document.getElementById('prefs-tab-memories'),
  prefsTabAssistants: document.getElementById('prefs-tab-assistants'),
  prefsStatus: document.getElementById('prefs-status'),
  prefsError: document.getElementById('prefs-error'),
  prefsInstructionsPanel: document.getElementById('prefs-instructions-panel'),
  customInstructionsInput: document.getElementById('custom-instructions-input'),
  prefsMemoriesPanel: document.getElementById('prefs-memories-panel'),
  memoryAddForm: document.getElementById('memory-add-form'),
  memoryInput: document.getElementById('memory-input'),
  memoriesList: document.getElementById('memories-list'),
  prefsAssistantsPanel: document.getElementById('prefs-assistants-panel'),
  assistantCreateForm: document.getElementById('assistant-create-form'),
  asstIconInput: document.getElementById('asst-icon-input'),
  asstNameInput: document.getElementById('asst-name-input'),
  asstPromptInput: document.getElementById('asst-prompt-input'),
  assistantsList: document.getElementById('assistants-list'),

  adminModal: document.getElementById('admin-modal'),
  adminRefreshBtn: document.getElementById('admin-refresh-btn'),
  adminCloseBtn: document.getElementById('admin-close-btn'),
  adminTabPending: document.getElementById('admin-tab-pending'),
  adminTabPendingCount: document.getElementById('admin-tab-pending-count'),
  adminTabAll: document.getElementById('admin-tab-all'),
  adminTabUsage: document.getElementById('admin-tab-usage'),
  adminError: document.getElementById('admin-error'),
  adminSuccess: document.getElementById('admin-success'),
  adminUsersList: document.getElementById('admin-users-list'),
  adminUsagePanel: document.getElementById('admin-usage-panel'),

  iosInstallModal: document.getElementById('ios-install-modal'),
  iosInstallCloseBtn: document.getElementById('ios-install-close-btn'),
};

const artifacts = createArtifactController({
  pane: els.artifactPane,
  title: els.artifactTitle,
  tabPreview: els.artifactTabPreview,
  tabCode: els.artifactTabCode,
  copyBtn: els.artifactCopyBtn,
  downloadBtn: els.artifactDownloadBtn,
  closeBtn: els.artifactCloseBtn,
  frameWrap: els.artifactFrameWrap,
  iframe: els.artifactIframe,
  codeWrap: els.artifactCodeWrap,
  codePre: els.artifactCodePre,
});

function toPersianDigits(value) {
  return String(value).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)] ?? d);
}

function formatNumberFa(num) {
  return toPersianDigits(Number(num || 0).toLocaleString('en-US'));
}

function renderMathIn(container) {
  if (!container || typeof window.katex === 'undefined') return;
  const blocks = container.querySelectorAll('.math-block');
  for (const el of blocks) {
    if (el.getAttribute('data-katex') === '1') continue;
    const expr = el.textContent || '';
    try {
      window.katex.render(expr, el, { displayMode: true, throwOnError: false });
      el.setAttribute('data-katex', '1');
    } catch {}
  }
  const inlines = container.querySelectorAll('.math-inline');
  for (const el of inlines) {
    if (el.getAttribute('data-katex') === '1') continue;
    const expr = el.textContent || '';
    try {
      window.katex.render(expr, el, { displayMode: false, throwOnError: false });
      el.setAttribute('data-katex', '1');
    } catch {}
  }
}

function isMobileViewport() {
  return window.matchMedia('(max-width: 820px)').matches;
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const isDark = theme === 'dark';
  els.themeIconSun.classList.toggle('hidden', !isDark);
  els.themeIconMoon.classList.toggle('hidden', isDark);
}

function initTheme() {
  const saved = localStorage.getItem('limoo_theme');
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  applyTheme(saved || (prefersDark ? 'dark' : 'light'));
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'light';
  const next = current === 'dark' ? 'light' : 'dark';
  localStorage.setItem('limoo_theme', next);
  applyTheme(next);
}

function showView(name) {
  els.loadingView.classList.toggle('hidden', name !== 'loading');
  els.loginView.classList.toggle('hidden', name !== 'login');
  els.appView.classList.toggle('hidden', name !== 'app');
}

function setMobileSidebarOpen(open) {
  els.sidebar.classList.toggle('mobile-open', open);
  els.sidebarBackdrop.classList.toggle('hidden', !open);
}

function setDesktopSidebarCollapsed(collapsed) {
  els.appView.classList.toggle('sidebar-collapsed', collapsed);
}

function closeAllPopovers() {
  els.modelPopover.classList.add('hidden');
  els.modelTrigger.setAttribute('aria-expanded', 'false');
  els.assistantPopover.classList.add('hidden');
  els.paramsPopover.classList.add('hidden');
}

function showChatError(message) {
  els.chatErrorText.textContent = message;
  els.chatErrorBanner.classList.remove('hidden');
}

function hideChatError() {
  els.chatErrorBanner.classList.add('hidden');
  els.chatErrorText.textContent = '';
}

function updateQuotaUI() {
  const used = state.limits.usedDay ?? 0;
  const max = Math.max(1, state.limits.perDay ?? 150);
  const pct = Math.min(100, Math.round((used / max) * 100));
  els.quotaBadge.textContent = `${toPersianDigits(used)} از ${toPersianDigits(max)}`;
  els.quotaFill.style.width = `${pct}%`;
}

function getModelInfo(modelId) {
  return (
    state.models.find((m) => m.id === modelId) || {
      id: modelId || state.defaultModel,
      label: modelId || state.defaultModel,
      tag: '',
      description: '',
    }
  );
}

function selectModel(modelId, persist = true) {
  if (!state.models.some((m) => m.id === modelId)) return;
  state.selectedModel = modelId;
  if (persist) localStorage.setItem('limoo_model_v2', modelId);
  const info = getModelInfo(modelId);
  els.modelTriggerLabel.textContent = info.label;
  els.composerModelHint.textContent = info.label;
  renderModelPopover();
}

function renderModelPopover() {
  els.modelList.innerHTML = '';
  els.modelCountBadge.textContent = `${toPersianDigits(state.models.length)} مدل`;

  for (const model of state.models) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'model-option' + (model.id === state.selectedModel ? ' selected' : '');
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(model.id === state.selectedModel));

    const top = document.createElement('div');
    top.className = 'model-option-top';

    const name = document.createElement('span');
    name.className = 'model-option-name';
    name.textContent = model.label;

    const tag = document.createElement('span');
    tag.className = 'model-option-tag';
    tag.textContent = model.id === state.selectedModel ? 'فعال' : (model.tag || 'مدل');

    top.appendChild(name);
    top.appendChild(tag);
    btn.appendChild(top);

    if (model.description) {
      const desc = document.createElement('div');
      desc.className = 'model-option-desc';
      desc.textContent = model.description;
      btn.appendChild(desc);
    }

    const idEl = document.createElement('div');
    idEl.className = 'model-option-id';
    idEl.textContent = model.id;
    btn.appendChild(idEl);

    btn.addEventListener('click', () => {
      selectModel(model.id, true);
      closeAllPopovers();
    });

    els.modelList.appendChild(btn);
  }
}

function populateModels() {
  const savedModel = localStorage.getItem('limoo_model_v2');
  const initial = state.models.some((m) => m.id === savedModel) ? savedModel : state.defaultModel;
  selectModel(initial, false);
}

function updateAssistantChipUI() {
  const active = state.assistants.find((a) => a.id === state.activeAssistantId);
  if (active) {
    els.assistantChipLabel.textContent = `${active.icon || '🍋'} ${active.name}`;
    els.assistantChipBtn.classList.add('active');
  } else {
    els.assistantChipLabel.textContent = 'دستیار';
    els.assistantChipBtn.classList.remove('active');
  }
}

function renderAssistantPopover() {
  els.assistantPopover.innerHTML = '';

  const defaultBtn = document.createElement('button');
  defaultBtn.type = 'button';
  defaultBtn.className = 'mini-popover-item' + (!state.activeAssistantId ? ' active' : '');
  defaultBtn.textContent = '🍋 حالت عادی لیمو';
  defaultBtn.addEventListener('click', () => {
    state.activeAssistantId = null;
    updateAssistantChipUI();
    closeAllPopovers();
  });
  els.assistantPopover.appendChild(defaultBtn);

  for (const asst of state.assistants) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mini-popover-item' + (state.activeAssistantId === asst.id ? ' active' : '');
    btn.textContent = `${asst.icon || '🍋'} ${asst.name}`;
    btn.addEventListener('click', () => {
      state.activeAssistantId = asst.id;
      if (asst.model && state.models.some((m) => m.id === asst.model)) {
        selectModel(asst.model, false);
      }
      if (typeof asst.temperature === 'number') {
        state.temperature = asst.temperature;
        els.tempRange.value = String(asst.temperature);
        els.tempValue.textContent = String(asst.temperature);
      }
      updateAssistantChipUI();
      closeAllPopovers();
    });
    els.assistantPopover.appendChild(btn);
  }

  const manageBtn = document.createElement('button');
  manageBtn.type = 'button';
  manageBtn.className = 'mini-popover-item';
  manageBtn.textContent = '＋ ساخت / مدیریت دستیارها…';
  manageBtn.addEventListener('click', () => {
    closeAllPopovers();
    openPrefsModal('assistants');
  });
  els.assistantPopover.appendChild(manageBtn);
}

// Client-side image compression + text file reader
async function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('خطا در خواندن تصویر.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('فرمت تصویر قابل پردازش نیست.'));
      img.onload = () => {
        const maxDim = 1280;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('مرورگر امکان فشرده‌سازی تصویر را ندارد.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        let dataUrl = canvas.toDataURL('image/webp', 0.8);
        if (!dataUrl.startsWith('data:image/webp') || dataUrl.length > 420_000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.78);
        }
        if (dataUrl.length > 450_000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.6);
        }
        if (dataUrl.length > 470_000) {
          reject(new Error('حجم تصویر بیش از حد زیاد است.'));
          return;
        }
        resolve({
          kind: 'image',
          filename: file.name || 'image.webp',
          mimeType: dataUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg',
          dataUrl,
          contentText: '',
        });
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

async function handleSelectedFiles(fileList) {
  hideChatError();
  const files = Array.from(fileList || []);
  for (const file of files) {
    if (state.pendingAttachments.length >= 3) {
      showChatError('حداکثر ۳ فایل پیوست در هر پیام مجاز است.');
      break;
    }
    try {
      if (file.type.startsWith('image/')) {
        const compressed = await compressImageFile(file);
        state.pendingAttachments.push(compressed);
      } else {
        if (file.size > 1_000_000) {
          showChatError(`فایل «${file.name}» بزرگ‌تر از ۱ مگابایت است.`);
          continue;
        }
        const text = await file.text();
        if (!text.trim()) {
          showChatError(`فایل «${file.name}» خالی است.`);
          continue;
        }
        state.pendingAttachments.push({
          kind: 'file',
          filename: file.name,
          mimeType: file.type || 'text/plain',
          dataUrl: '',
          contentText: text.slice(0, 29_000),
        });
      }
    } catch (err) {
      showChatError(err?.message || `خطا در خواندن فایل ${file.name}`);
    }
  }
  renderAttachmentStrip();
  updateSendButtonState();
}

function renderAttachmentStrip() {
  els.attachmentStrip.innerHTML = '';
  els.attachmentStrip.classList.toggle('hidden', state.pendingAttachments.length === 0);

  state.pendingAttachments.forEach((att, idx) => {
    const chip = document.createElement('div');
    chip.className = 'att-preview-chip';

    if (att.kind === 'image' && att.dataUrl) {
      const thumb = document.createElement('img');
      thumb.src = att.dataUrl;
      thumb.alt = att.filename;
      thumb.className = 'att-preview-thumb';
      chip.appendChild(thumb);
    }

    const name = document.createElement('span');
    name.className = 'att-preview-name';
    name.textContent = att.filename;
    chip.appendChild(name);

    const rem = document.createElement('button');
    rem.type = 'button';
    rem.className = 'att-remove-btn';
    rem.textContent = '✕';
    rem.setAttribute('aria-label', 'حذف پیوست');
    rem.addEventListener('click', () => {
      state.pendingAttachments.splice(idx, 1);
      renderAttachmentStrip();
      updateSendButtonState();
    });
    chip.appendChild(rem);

    els.attachmentStrip.appendChild(chip);
  });
}

function getDateGroupLabel(isoDate, pinned) {
  if (pinned) return 'پین‌شده‌ها';
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return 'گفت‌وگوها';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfItem = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.floor((startOfToday - startOfItem) / 86_400_000);
  if (diffDays <= 0) return 'امروز';
  if (diffDays === 1) return 'دیروز';
  if (diffDays <= 7) return '۷ روز گذشته';
  return 'قدیمی‌تر';
}

function renderConversationsList() {
  els.conversationList.innerHTML = '';

  const query = state.searchQuery.trim().toLowerCase();
  const filtered = query
    ? state.conversations.filter((c) => (c.title || '').toLowerCase().includes(query))
    : state.conversations;

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-history';
    empty.textContent = query ? 'گفت‌وگویی با این عبارت پیدا نشد.' : 'هنوز گفت‌وگویی نداری.';
    els.conversationList.appendChild(empty);
    return;
  }

  let currentGroup = '';
  for (const conv of filtered) {
    const groupLabel = getDateGroupLabel(conv.updatedAt || conv.createdAt, conv.pinned);
    if (groupLabel !== currentGroup) {
      currentGroup = groupLabel;
      const heading = document.createElement('div');
      heading.className = 'conv-group-label';
      heading.textContent = groupLabel;
      els.conversationList.appendChild(heading);
    }

    const item = document.createElement('div');
    item.className =
      'conv-item' +
      (conv.id === state.activeConversationId ? ' active' : '') +
      (conv.pinned ? ' pinned-item' : '');
    item.setAttribute('role', 'listitem');

    if (state.renamingConvId === conv.id) {
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'conv-rename-input';
      input.value = conv.title || '';
      input.maxLength = 80;
      const commitRename = async () => {
        const nextTitle = input.value.trim();
        state.renamingConvId = null;
        if (nextTitle && nextTitle !== conv.title) {
          await renameConversation(conv.id, nextTitle);
        } else {
          renderConversationsList();
        }
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          void commitRename();
        } else if (e.key === 'Escape') {
          state.renamingConvId = null;
          renderConversationsList();
        }
      });
      input.addEventListener('blur', () => void commitRename());
      item.appendChild(input);
      els.conversationList.appendChild(item);
      setTimeout(() => {
        input.focus();
        input.select();
      }, 0);
      continue;
    }

    const selectBtn = document.createElement('button');
    selectBtn.type = 'button';
    selectBtn.className = 'conv-select-btn';
    selectBtn.textContent = conv.title || 'گفت‌وگوی جدید';
    selectBtn.title = conv.title || 'گفت‌وگوی جدید';
    selectBtn.addEventListener('click', () => {
      state.pendingDeleteId = null;
      void openConversation(conv.id);
      if (isMobileViewport()) setMobileSidebarOpen(false);
    });
    item.appendChild(selectBtn);

    if (state.pendingDeleteId === conv.id) {
      const confirmGroup = document.createElement('div');
      confirmGroup.className = 'conv-confirm-group';

      const yesBtn = document.createElement('button');
      yesBtn.type = 'button';
      yesBtn.className = 'conv-confirm-yes';
      yesBtn.textContent = 'حذف';
      yesBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void deleteConversation(conv.id);
      });

      const noBtn = document.createElement('button');
      noBtn.type = 'button';
      noBtn.className = 'conv-confirm-no';
      noBtn.textContent = '✕';
      noBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        state.pendingDeleteId = null;
        renderConversationsList();
      });

      confirmGroup.appendChild(yesBtn);
      confirmGroup.appendChild(noBtn);
      item.appendChild(confirmGroup);
    } else {
      const actions = document.createElement('div');
      actions.className = 'conv-actions';

      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = 'conv-mini-btn conv-pin-btn' + (conv.pinned ? ' pinned' : '');
      pinBtn.title = conv.pinned ? 'برداشتن پین' : 'پین کردن';
      pinBtn.textContent = '★';
      pinBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void togglePinConversation(conv.id, !conv.pinned);
      });

      const renameBtn = document.createElement('button');
      renameBtn.type = 'button';
      renameBtn.className = 'conv-mini-btn';
      renameBtn.title = 'تغییر نام';
      renameBtn.textContent = '✎';
      renameBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        state.renamingConvId = conv.id;
        renderConversationsList();
      });

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'conv-mini-btn danger';
      deleteBtn.title = 'حذف گفت‌وگو';
      deleteBtn.textContent = '✕';
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (state.isStreaming) return;
        state.pendingDeleteId = conv.id;
        renderConversationsList();
      });

      actions.appendChild(pinBtn);
      actions.appendChild(renameBtn);
      actions.appendChild(deleteBtn);
      item.appendChild(actions);
    }

    els.conversationList.appendChild(item);
  }
}

function formatMetricsPill(metrics) {
  if (!metrics) return '';
  const parts = [];
  if (typeof metrics.latencyMs === 'number' && metrics.latencyMs > 0) {
    parts.push(`${toPersianDigits((metrics.latencyMs / 1000).toFixed(1))} ثانیه`);
  }
  const totalTokens = (metrics.promptTokens || 0) + (metrics.completionTokens || 0);
  if (totalTokens > 0) {
    parts.push(`${formatNumberFa(totalTokens)} توکن`);
  }
  return parts.join(' • ');
}

function createMessageElement(msg, isStreamingNow = false) {
  const row = document.createElement('div');
  row.className = `msg-row ${msg.role}`;

  if (msg.role === 'user') {
    if (msg.attachments && msg.attachments.length > 0) {
      const attRow = document.createElement('div');
      attRow.className = 'msg-attachments-row';
      for (const att of msg.attachments) {
        if (att.kind === 'image' && att.dataUrl) {
          const img = document.createElement('img');
          img.src = att.dataUrl;
          img.alt = att.filename;
          img.className = 'msg-att-img';
          attRow.appendChild(img);
        } else {
          const chip = document.createElement('span');
          chip.className = 'msg-att-file';
          chip.textContent = `📎 ${att.filename}`;
          attRow.appendChild(chip);
        }
      }
      row.appendChild(attRow);
    }

    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble-user';
    bubble.setAttribute('dir', 'auto');
    bubble.textContent = msg.content;
    row.appendChild(bubble);

    if (msg.id) {
      const uActions = document.createElement('div');
      uActions.className = 'user-msg-actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'msg-action-btn';
      editBtn.textContent = 'ویرایش';
      editBtn.addEventListener('click', () => {
        if (state.isStreaming) return;
        startInlineEditUserMessage(row, msg);
      });

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'msg-action-btn';
      copyBtn.textContent = 'کپی';
      copyBtn.addEventListener('click', async () => {
        await navigator.clipboard.writeText(msg.content || '').catch(() => {});
        copyBtn.textContent = 'کپی شد';
        setTimeout(() => {
          copyBtn.textContent = 'کپی';
        }, 1200);
      });

      uActions.appendChild(editBtn);
      uActions.appendChild(copyBtn);
      row.appendChild(uActions);
    }

    return { row, bodyEl: bubble };
  }

  const wrap = document.createElement('div');
  wrap.className = 'msg-assistant-wrap';

  const avatar = document.createElement('img');
  avatar.src = '/favicon.svg';
  avatar.alt = '';
  avatar.className = 'assistant-avatar';

  const col = document.createElement('div');
  col.className = 'assistant-content-col';

  const metaLine = document.createElement('div');
  metaLine.className = 'assistant-meta-line';

  const nameEl = document.createElement('span');
  nameEl.className = 'assistant-name';
  nameEl.textContent = 'لیمو';

  const modelBadge = document.createElement('span');
  modelBadge.className = 'assistant-model-pill';
  modelBadge.textContent = getModelInfo(msg.model || state.selectedModel).label;

  metaLine.appendChild(nameEl);
  metaLine.appendChild(modelBadge);

  const toolBar = document.createElement('div');
  toolBar.className = 'tool-status-bar hidden';

  const thinkingBox = document.createElement('details');
  thinkingBox.className = 'thinking-box hidden';
  const thinkingSummary = document.createElement('summary');
  thinkingSummary.textContent = 'روند تحلیل مدل';
  const thinkingContent = document.createElement('div');
  thinkingContent.className = 'thinking-content';
  thinkingBox.appendChild(thinkingSummary);
  thinkingBox.appendChild(thinkingContent);

  const bodyEl = document.createElement('div');
  bodyEl.className = 'msg-body';
  if (isStreamingNow && !msg.content) {
    bodyEl.innerHTML =
      '<div class="typing-dots" aria-label="در حال نوشتن"><span></span><span></span><span></span></div>';
  } else {
    bodyEl.innerHTML = msg.content ? renderSafeMarkdown(msg.content) : '';
    renderMathIn(bodyEl);
  }

  const actionsEl = document.createElement('div');
  actionsEl.className = 'msg-actions' + (isStreamingNow ? ' hidden' : '');

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'msg-action-btn';
  copyBtn.textContent = 'کپی';
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(msg.content || '');
      copyBtn.textContent = 'کپی شد';
      setTimeout(() => {
        copyBtn.textContent = 'کپی';
      }, 1500);
    } catch {}
  });
  actionsEl.appendChild(copyBtn);

  const regenBtn = document.createElement('button');
  regenBtn.type = 'button';
  regenBtn.className = 'msg-action-btn';
  regenBtn.textContent = 'تولید مجدد';
  regenBtn.addEventListener('click', () => {
    if (state.isStreaming || !state.activeConversationId) return;
    void streamChat({ mode: 'regenerate', targetMessageId: msg.id || null });
  });
  actionsEl.appendChild(regenBtn);

  const contBtn = document.createElement('button');
  contBtn.type = 'button';
  contBtn.className = 'msg-action-btn';
  contBtn.textContent = 'ادامه';
  contBtn.addEventListener('click', () => {
    if (state.isStreaming || !state.activeConversationId) return;
    void streamChat({ mode: 'continue' });
  });
  actionsEl.appendChild(contBtn);

  if (msg.id) {
    const branchBtn = document.createElement('button');
    branchBtn.type = 'button';
    branchBtn.className = 'msg-action-btn';
    branchBtn.textContent = 'انشعاب';
    branchBtn.addEventListener('click', () => {
      if (state.isStreaming || !state.activeConversationId) return;
      void branchFromMessage(msg.id);
    });
    actionsEl.appendChild(branchBtn);
  }

  const metricsEl = document.createElement('span');
  metricsEl.className = 'msg-metrics-pill';
  metricsEl.textContent = formatMetricsPill({
    promptTokens: msg.promptTokens,
    completionTokens: msg.completionTokens,
    latencyMs: msg.latencyMs,
  });
  actionsEl.appendChild(metricsEl);

  col.appendChild(metaLine);
  col.appendChild(toolBar);
  col.appendChild(thinkingBox);
  col.appendChild(bodyEl);
  col.appendChild(actionsEl);

  wrap.appendChild(avatar);
  wrap.appendChild(col);
  row.appendChild(wrap);

  return { row, bodyEl, toolBar, thinkingBox, thinkingContent, actionsEl, metricsEl };
}

function startInlineEditUserMessage(row, msg) {
  row.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'inline-edit-box';

  const ta = document.createElement('textarea');
  ta.value = msg.content || '';
  ta.maxLength = 12000;

  const actions = document.createElement('div');
  actions.className = 'inline-edit-actions';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn-sm-outline';
  cancelBtn.textContent = 'انصراف';
  cancelBtn.addEventListener('click', () => renderMessages());

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'btn-sm-approve';
  saveBtn.textContent = 'ارسال مجدد';
  saveBtn.addEventListener('click', () => {
    const edited = ta.value.trim();
    if (!edited) return;
    void streamChat({ mode: 'edit', targetMessageId: msg.id, message: edited });
  });

  actions.appendChild(cancelBtn);
  actions.appendChild(saveBtn);
  box.appendChild(ta);
  box.appendChild(actions);
  row.appendChild(box);
  ta.focus();
}

function isNearBottom() {
  return els.chatScroll.scrollHeight - els.chatScroll.scrollTop - els.chatScroll.clientHeight < 90;
}

function scrollToBottom(force = false) {
  if (force || !state.userScrolledUp) {
    els.chatScroll.scrollTop = els.chatScroll.scrollHeight;
  }
}

function renderMessages() {
  els.messagesContainer.innerHTML = '';
  els.exportChatBtn.classList.toggle('hidden', !state.activeConversationId || state.messages.length === 0);

  if (state.messages.length === 0) {
    els.welcomePanel.classList.remove('hidden');
    els.messagesContainer.classList.add('hidden');
    els.activeChatTitle.textContent = 'گفت‌وگوی جدید';
    els.scrollBottomBtn.classList.add('hidden');
    return;
  }

  els.welcomePanel.classList.add('hidden');
  els.messagesContainer.classList.remove('hidden');

  for (const msg of state.messages) {
    const { row } = createMessageElement(msg, false);
    els.messagesContainer.appendChild(row);
  }
  state.userScrolledUp = false;
  scrollToBottom(true);
}

function autoResizeTextarea() {
  els.messageInput.style.height = 'auto';
  els.messageInput.style.height = `${Math.min(els.messageInput.scrollHeight, 190)}px`;
  updateSendButtonState();
}

function updateSendButtonState() {
  const hasContent =
    els.messageInput.value.trim().length > 0 || state.pendingAttachments.length > 0;
  els.sendBtn.disabled = state.isStreaming || !hasContent;
}

function setStreamingUI(streaming) {
  state.isStreaming = streaming;
  els.sendBtn.classList.toggle('hidden', streaming);
  els.stopBtn.classList.toggle('hidden', !streaming);
  els.modelTrigger.disabled = streaming;
  if (streaming) closeAllPopovers();
  updateSendButtonState();
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && url !== '/api/auth/login') {
    state.user = null;
    showView('login');
    throw new Error('نشست شما منقضی شده است. لطفاً دوباره وارد شوید.');
  }
  if (!res.ok) {
    throw new Error(data.error || 'خطا در ارتباط با سرور.');
  }
  return data;
}

async function loadConversations() {
  const data = await apiJson('/api/conversations', { method: 'GET' });
  state.conversations = data.conversations || [];
  renderConversationsList();
}

async function openConversation(conversationId) {
  if (state.isStreaming) return;
  hideChatError();
  try {
    const data = await apiJson(`/api/conversations/${encodeURIComponent(conversationId)}`, {
      method: 'GET',
    });
    state.activeConversationId = data.conversation.id;
    state.messages = data.messages || [];
    els.activeChatTitle.textContent = data.conversation.title || 'گفت‌وگو';
    if (state.models.some((m) => m.id === data.conversation.model)) {
      selectModel(data.conversation.model, false);
    }
    if (data.conversation.settings?.assistantId !== undefined) {
      state.activeAssistantId = data.conversation.settings.assistantId;
      updateAssistantChipUI();
    }
    renderConversationsList();
    renderMessages();
  } catch (err) {
    showChatError(err.message || 'خطا در بارگذاری گفت‌وگو.');
  }
}

async function togglePinConversation(conversationId, pinned) {
  try {
    await apiJson(`/api/conversations/${encodeURIComponent(conversationId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ pinned }),
    });
    await loadConversations();
  } catch (err) {
    showChatError(err.message || 'تغییر وضعیت پین ناموفق بود.');
  }
}

async function renameConversation(conversationId, title) {
  try {
    await apiJson(`/api/conversations/${encodeURIComponent(conversationId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    });
    if (state.activeConversationId === conversationId) {
      els.activeChatTitle.textContent = title;
    }
    await loadConversations();
  } catch (err) {
    showChatError(err.message || 'تغییر نام گفت‌وگو ناموفق بود.');
  }
}

async function branchFromMessage(upToMessageId) {
  try {
    const data = await apiJson(
      `/api/conversations/${encodeURIComponent(state.activeConversationId)}/branch`,
      {
        method: 'POST',
        body: JSON.stringify({ upToMessageId }),
      }
    );
    await loadConversations();
    if (data.conversation?.id) {
      await openConversation(data.conversation.id);
    }
  } catch (err) {
    showChatError(err.message || 'ایجاد انشعاب ناموفق بود.');
  }
}

async function deleteConversation(conversationId) {
  if (state.isStreaming) return;
  state.pendingDeleteId = null;

  try {
    await apiJson(`/api/conversations/${encodeURIComponent(conversationId)}`, {
      method: 'DELETE',
    });
    state.conversations = state.conversations.filter((c) => c.id !== conversationId);
    if (state.activeConversationId === conversationId) {
      startNewConversation();
    } else {
      renderConversationsList();
    }
  } catch (err) {
    showChatError(err.message || 'خطا در حذف گفت‌وگو.');
  }
}

function startNewConversation() {
  if (state.isStreaming) return;
  hideChatError();
  state.pendingDeleteId = null;
  state.activeConversationId = null;
  state.messages = [];
  artifacts.close();
  renderConversationsList();
  renderMessages();
  els.messageInput.focus();
}

async function streamChat(opts) {
  const mode = opts.mode || 'send';
  const text = (opts.message ?? '').trim();
  const attachmentsToSend = mode === 'send' ? [...state.pendingAttachments] : [];

  if ((mode === 'send' || mode === 'edit') && !text && attachmentsToSend.length === 0) return;
  if (state.isStreaming) return;

  hideChatError();
  setStreamingUI(true);
  state.userScrolledUp = false;

  if (mode === 'edit' && opts.targetMessageId) {
    const idx = state.messages.findIndex((m) => m.id === opts.targetMessageId);
    if (idx >= 0) state.messages = state.messages.slice(0, idx);
    state.messages.push({ role: 'user', content: text });
    renderMessages();
  } else if (mode === 'regenerate') {
    if (opts.targetMessageId) {
      const idx = state.messages.findIndex((m) => m.id === opts.targetMessageId);
      if (idx >= 0) state.messages = state.messages.slice(0, idx);
    } else if (state.messages.at(-1)?.role === 'assistant') {
      state.messages.pop();
    }
    renderMessages();
  } else if (mode === 'continue') {
    state.messages.push({
      role: 'user',
      content: 'لطفاً ادامه‌ی پاسخ قبلی را از همان‌جا که قطع شد تکمیل کن.',
    });
    renderMessages();
  } else {
    const userMsg = { role: 'user', content: text, attachments: attachmentsToSend };
    state.messages.push(userMsg);
    els.welcomePanel.classList.add('hidden');
    els.messagesContainer.classList.remove('hidden');
    const userEl = createMessageElement(userMsg, false);
    els.messagesContainer.appendChild(userEl.row);
    els.messageInput.value = '';
    state.pendingAttachments = [];
    renderAttachmentStrip();
    autoResizeTextarea();
  }

  const assistantMsg = { role: 'assistant', content: '', thinking: '', model: state.selectedModel };
  state.messages.push(assistantMsg);
  const assistantEl = createMessageElement(assistantMsg, true);
  els.messagesContainer.appendChild(assistantEl.row);
  scrollToBottom(true);

  const controller = new AbortController();
  state.abortController = controller;

  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        conversationId: state.activeConversationId,
        mode,
        targetMessageId: opts.targetMessageId || undefined,
        message: text,
        attachments: attachmentsToSend,
        model: state.selectedModel,
        temperature: state.temperature,
        reasoningEffort: state.reasoningEffort,
        assistantId: state.activeAssistantId,
        webSearch: state.webSearch,
      }),
      signal: controller.signal,
    });

    if (response.status === 401) {
      state.user = null;
      showView('login');
      return;
    }

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error || 'ارسال پیام با خطا مواجه شد.');
    }

    if (!response.body) throw new Error('پاسخ استریمی دریافت نشد.');

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let renderScheduled = false;

    const scheduleRender = () => {
      if (renderScheduled) return;
      renderScheduled = true;
      requestAnimationFrame(() => {
        renderScheduled = false;
        if (assistantMsg.thinking && assistantEl.thinkingBox && assistantEl.thinkingContent) {
          assistantEl.thinkingBox.classList.remove('hidden');
          assistantEl.thinkingContent.textContent = assistantMsg.thinking;
        }
        if (assistantMsg.content) {
          assistantEl.bodyEl.innerHTML = renderSafeMarkdown(assistantMsg.content);
        }
        scrollToBottom(false);
      });
    };

    const handleSseBlock = (block) => {
      const lines = block.split('\n');
      let currentEvent = 'message';
      const dataLines = [];

      for (const rawLine of lines) {
        const line = rawLine.replace(/\r$/, '');
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }

      if (dataLines.length === 0) return;
      let payload;
      try {
        payload = JSON.parse(dataLines.join('\n'));
      } catch {
        return;
      }

      if (currentEvent === 'meta') {
        if (payload.conversationId) {
          state.activeConversationId = payload.conversationId;
          els.exportChatBtn.classList.remove('hidden');
        }
        if (payload.title) els.activeChatTitle.textContent = payload.title;
        if (payload.userMessageId) {
          const lastUser = [...state.messages].reverse().find((m) => m.role === 'user');
          if (lastUser) lastUser.id = payload.userMessageId;
        }
        if (payload.limits) {
          state.limits = payload.limits;
          updateQuotaUI();
        }
        void loadConversations();
      } else if (currentEvent === 'tool' && assistantEl.toolBar) {
        assistantEl.toolBar.classList.remove('hidden');
        assistantEl.toolBar.innerHTML = '';
        const pill = document.createElement('span');
        pill.className = 'tool-pill';
        pill.textContent = payload.detail || payload.name || 'اجرای ابزار';
        assistantEl.toolBar.appendChild(pill);
      } else if (currentEvent === 'thinking') {
        if (typeof payload.content === 'string') {
          assistantMsg.thinking += payload.content;
          scheduleRender();
        }
      } else if (currentEvent === 'delta') {
        if (typeof payload.content === 'string') {
          assistantMsg.content += payload.content;
          scheduleRender();
        }
      } else if (currentEvent === 'done') {
        if (payload.messageId) assistantMsg.id = payload.messageId;
        if (payload.limits) {
          state.limits = payload.limits;
          updateQuotaUI();
        }
        if (payload.metrics && assistantEl.metricsEl) {
          assistantMsg.promptTokens = payload.metrics.promptTokens;
          assistantMsg.completionTokens = payload.metrics.completionTokens;
          assistantMsg.latencyMs = payload.metrics.latencyMs;
          assistantEl.metricsEl.textContent = formatMetricsPill(payload.metrics);
        }
      } else if (currentEvent === 'error') {
        showChatError(payload.message || 'خطایی هنگام تولید پاسخ رخ داد.');
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sepIndex = buffer.indexOf('\n\n');
      while (sepIndex !== -1) {
        const block = buffer.slice(0, sepIndex);
        buffer = buffer.slice(sepIndex + 2);
        sepIndex = buffer.indexOf('\n\n');
        if (block.trim()) handleSseBlock(block);
      }
    }

    const trailing = (buffer + decoder.decode()).trim();
    if (trailing) handleSseBlock(trailing);

    if (assistantMsg.thinking && assistantEl.thinkingBox && assistantEl.thinkingContent) {
      assistantEl.thinkingBox.classList.remove('hidden');
      assistantEl.thinkingContent.textContent = assistantMsg.thinking;
    }
    assistantEl.bodyEl.innerHTML = assistantMsg.content
      ? renderSafeMarkdown(assistantMsg.content)
      : '<p class="login-subtitle">پاسخی ثبت نشد.</p>';
    renderMathIn(assistantEl.bodyEl);
    assistantEl.actionsEl?.classList.remove('hidden');
    scrollToBottom(false);
  } catch (err) {
    if (err && err.name === 'AbortError') {
      if (!assistantMsg.content) {
        assistantEl.bodyEl.innerHTML = '<p class="login-subtitle">تولید پاسخ متوقف شد.</p>';
      } else {
        renderMathIn(assistantEl.bodyEl);
        assistantEl.actionsEl?.classList.remove('hidden');
      }
    } else {
      if (!assistantMsg.content) {
        assistantEl.row.remove();
        state.messages.pop();
      }
      showChatError(err?.message || 'خطایی در ارسال پیام رخ داد.');
    }
  } finally {
    state.abortController = null;
    setStreamingUI(false);
    els.messageInput.focus();
  }
}

// Command Palette (Ctrl+K)
let cmdTimer = null;
function openCmdPalette() {
  els.cmdModal.classList.remove('hidden');
  els.cmdInput.value = '';
  renderCmdResults([]);
  els.cmdInput.focus();
}

function renderCmdResults(searchHits) {
  els.cmdResults.innerHTML = '';

  const q = els.cmdInput.value.trim();
  if (!q) {
    const quickActions = [
      { title: '＋ گفت‌وگوی جدید', snippet: 'شروع یک گفت‌وگوی تازه', run: () => startNewConversation() },
      { title: '✨ حافظه و دستیارها', snippet: 'تنظیم دستورالعمل سفارشی و حافظه', run: () => openPrefsModal('instructions') },
      { title: '🌗 تغییر تم روشن / تاریک', snippet: 'جابه‌جایی بین تم لیمویی روشن و تاریک', run: () => toggleTheme() },
    ];
    for (const act of quickActions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cmd-item';
      btn.innerHTML = `<span class="cmd-item-title">${act.title}</span><span class="cmd-item-snippet">${act.snippet}</span>`;
      btn.addEventListener('click', () => {
        els.cmdModal.classList.add('hidden');
        act.run();
      });
      els.cmdResults.appendChild(btn);
    }
    return;
  }

  if (searchHits.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'admin-empty';
    empty.textContent = 'موردی پیدا نشد.';
    els.cmdResults.appendChild(empty);
    return;
  }

  for (const hit of searchHits) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cmd-item';
    const t = document.createElement('span');
    t.className = 'cmd-item-title';
    t.textContent = hit.title;
    const s = document.createElement('span');
    s.className = 'cmd-item-snippet';
    s.textContent = hit.snippet;
    btn.appendChild(t);
    btn.appendChild(s);
    btn.addEventListener('click', () => {
      els.cmdModal.classList.add('hidden');
      void openConversation(hit.conversationId);
    });
    els.cmdResults.appendChild(btn);
  }
}

// Preferences, Memory & Assistants Modal
function openPrefsModal(tab = 'instructions') {
  els.prefsStatus.classList.add('hidden');
  els.prefsError.classList.add('hidden');
  els.prefsModal.classList.remove('hidden');
  if (isMobileViewport()) setMobileSidebarOpen(false);
  setPrefsTab(tab);
  void loadPreferencesData();
}

function setPrefsTab(tab) {
  state.prefsTab = tab;
  els.prefsTabInstructions.classList.toggle('active', tab === 'instructions');
  els.prefsTabMemories.classList.toggle('active', tab === 'memories');
  els.prefsTabAssistants.classList.toggle('active', tab === 'assistants');
  els.prefsInstructionsPanel.classList.toggle('hidden', tab !== 'instructions');
  els.prefsMemoriesPanel.classList.toggle('hidden', tab !== 'memories');
  els.prefsAssistantsPanel.classList.toggle('hidden', tab !== 'assistants');
}

async function loadPreferencesData() {
  try {
    const [pData, mData, aData] = await Promise.all([
      apiJson('/api/preferences', { method: 'GET' }),
      apiJson('/api/memories', { method: 'GET' }),
      apiJson('/api/assistants', { method: 'GET' }),
    ]);
    state.preferences = pData.preferences || state.preferences;
    state.memories = mData.memories || [];
    state.assistants = aData.assistants || [];
    els.customInstructionsInput.value = state.preferences.customInstructions || '';
    renderMemoriesList();
    renderAssistantsList();
    updateAssistantChipUI();
  } catch (err) {
    els.prefsError.textContent = err.message || 'خطا در بارگذاری تنظیمات.';
    els.prefsError.classList.remove('hidden');
  }
}

function renderMemoriesList() {
  els.memoriesList.innerHTML = '';
  if (state.memories.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'admin-empty';
    empty.textContent = 'هنوز حافظه‌ای ثبت نکرده‌ای. نکاتی که دوست داری لیمو همیشه بداند اضافه کن.';
    els.memoriesList.appendChild(empty);
    return;
  }

  for (const mem of state.memories) {
    const card = document.createElement('div');
    card.className = 'admin-user-card';

    const top = document.createElement('div');
    top.className = 'admin-user-top';

    const txt = document.createElement('span');
    txt.textContent = mem.content;

    const actions = document.createElement('div');
    actions.className = 'admin-user-actions';

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = mem.enabled ? 'btn-sm-approve' : 'btn-sm-outline';
    toggleBtn.textContent = mem.enabled ? 'فعال' : 'غیرفعال';
    toggleBtn.addEventListener('click', async () => {
      await apiJson(`/api/memories/${mem.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !mem.enabled }),
      });
      await loadPreferencesData();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-sm-danger';
    delBtn.textContent = 'حذف';
    delBtn.addEventListener('click', async () => {
      await apiJson(`/api/memories/${mem.id}`, { method: 'DELETE' });
      await loadPreferencesData();
    });

    actions.appendChild(toggleBtn);
    actions.appendChild(delBtn);
    top.appendChild(txt);
    top.appendChild(actions);
    card.appendChild(top);
    els.memoriesList.appendChild(card);
  }
}

function renderAssistantsList() {
  els.assistantsList.innerHTML = '';
  if (state.assistants.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'admin-empty';
    empty.textContent = 'دستیار سفارشی نداری. مثلاً «ویراستار فارسی» یا «مترجم» بساز.';
    els.assistantsList.appendChild(empty);
    return;
  }

  for (const asst of state.assistants) {
    const card = document.createElement('div');
    card.className = 'admin-user-card';

    const top = document.createElement('div');
    top.className = 'admin-user-top';

    const name = document.createElement('span');
    name.className = 'admin-user-name';
    name.textContent = `${asst.icon || '🍋'} ${asst.name}`;

    const actions = document.createElement('div');
    actions.className = 'admin-user-actions';

    const useBtn = document.createElement('button');
    useBtn.type = 'button';
    useBtn.className = 'btn-sm-approve';
    useBtn.textContent = 'انتخاب';
    useBtn.addEventListener('click', () => {
      state.activeAssistantId = asst.id;
      updateAssistantChipUI();
      els.prefsModal.classList.add('hidden');
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-sm-danger';
    delBtn.textContent = 'حذف';
    delBtn.addEventListener('click', async () => {
      await apiJson(`/api/assistants/${encodeURIComponent(asst.id)}`, { method: 'DELETE' });
      if (state.activeAssistantId === asst.id) state.activeAssistantId = null;
      await loadPreferencesData();
    });

    actions.appendChild(useBtn);
    actions.appendChild(delBtn);
    top.appendChild(name);
    top.appendChild(actions);

    const promptNote = document.createElement('p');
    promptNote.className = 'admin-user-note';
    promptNote.textContent = asst.systemPrompt;

    card.appendChild(top);
    card.appendChild(promptNote);
    els.assistantsList.appendChild(card);
  }
}

// Voice Input (Persian Web Speech API)
function initVoiceInput() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) return;
  els.voiceBtn.classList.remove('hidden');

  els.voiceBtn.addEventListener('click', () => {
    if (state.isRecording && state.speechRecognition) {
      state.speechRecognition.stop();
      return;
    }
    const rec = new SpeechRecognition();
    rec.lang = 'fa-IR';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    state.speechRecognition = rec;
    state.isRecording = true;
    els.voiceBtn.classList.add('recording');

    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        const prefix = els.messageInput.value.trim() ? `${els.messageInput.value.trim()} ` : '';
        els.messageInput.value = prefix + transcript;
        autoResizeTextarea();
        els.messageInput.focus();
      }
    };
    rec.onerror = () => {
      state.isRecording = false;
      els.voiceBtn.classList.remove('recording');
    };
    rec.onend = () => {
      state.isRecording = false;
      els.voiceBtn.classList.remove('recording');
    };
    rec.start();
  });
}

// Admin Panel (Waitlist, Users/Quotas/Reset, Telemetry)
function updateAdminBadgeUI() {
  const isAdmin = state.user?.role === 'admin';
  els.adminPanelBtn.classList.toggle('hidden', !isAdmin);
  const count = state.pendingRequestsCount || 0;
  els.adminPendingBadge.textContent = toPersianDigits(count);
  els.adminPendingBadge.classList.toggle('hidden', count <= 0);
  els.adminTabPendingCount.textContent = toPersianDigits(count);
}

function setAdminTab(tab) {
  state.adminTab = tab;
  state.adminInlineForm = null;
  els.adminTabPending.classList.toggle('active', tab === 'pending');
  els.adminTabAll.classList.toggle('active', tab === 'all');
  els.adminTabUsage.classList.toggle('active', tab === 'usage');
  els.adminUsersList.classList.toggle('hidden', tab === 'usage');
  els.adminUsagePanel.classList.toggle('hidden', tab !== 'usage');
  if (tab === 'usage') {
    void loadAdminUsage();
  } else {
    renderAdminUsers();
  }
}

function getStatusLabel(status) {
  if (status === 'pending') return 'در انتظار تأیید';
  if (status === 'active') return 'فعال';
  if (status === 'rejected') return 'رد شده';
  return 'غیرفعال';
}

function renderAdminUsers() {
  els.adminUsersList.innerHTML = '';
  const pendingCount = state.adminUsers.filter((u) => u.status === 'pending').length;
  state.pendingRequestsCount = pendingCount;
  updateAdminBadgeUI();

  const items =
    state.adminTab === 'pending'
      ? state.adminUsers.filter((u) => u.status === 'pending')
      : state.adminUsers;

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'admin-empty';
    empty.textContent =
      state.adminTab === 'pending'
        ? 'درخواست جدیدی در صف انتظار نیست.'
        : 'کاربری برای نمایش وجود ندارد.';
    els.adminUsersList.appendChild(empty);
    return;
  }

  for (const user of items) {
    const card = document.createElement('div');
    card.className = 'admin-user-card';

    const top = document.createElement('div');
    top.className = 'admin-user-top';

    const info = document.createElement('div');
    info.className = 'admin-user-info';

    const name = document.createElement('span');
    name.className = 'admin-user-name';
    name.textContent = user.displayName;

    const handle = document.createElement('span');
    handle.className = 'admin-user-handle';
    handle.textContent = `@${user.username}`;

    info.appendChild(name);
    info.appendChild(handle);

    const pill = document.createElement('span');
    pill.className = `status-pill ${user.status}`;
    pill.textContent = user.role === 'admin' ? 'مدیر' : getStatusLabel(user.status);

    top.appendChild(info);
    top.appendChild(pill);
    card.appendChild(top);

    if (user.requestNote) {
      const noteEl = document.createElement('p');
      noteEl.className = 'admin-user-note';
      noteEl.textContent = user.requestNote;
      card.appendChild(noteEl);
    }

    if (state.adminTab === 'all') {
      const qMin = user.rateLimitPerMinute ?? state.adminDefaultLimits.perMinute;
      const qDay = user.rateLimitPerDay ?? state.adminDefaultLimits.perDay;
      const qInfo = document.createElement('div');
      qInfo.className = 'modal-sub';
      qInfo.textContent = `سهمیه: ${toPersianDigits(qMin)} پیام/دقیقه • ${toPersianDigits(qDay)} پیام/روز`;
      card.appendChild(qInfo);
    }

    const actions = document.createElement('div');
    actions.className = 'admin-user-actions';

    if (user.id !== state.user?.id && user.role !== 'admin') {
      if (user.status === 'pending') {
        const approveBtn = document.createElement('button');
        approveBtn.type = 'button';
        approveBtn.className = 'btn-sm-approve';
        approveBtn.textContent = 'تأیید دسترسی';
        approveBtn.addEventListener('click', () => void runAdminAction(user.id, 'approve'));

        const rejectBtn = document.createElement('button');
        rejectBtn.type = 'button';
        rejectBtn.className = 'btn-sm-danger';
        rejectBtn.textContent = 'رد درخواست';
        rejectBtn.addEventListener('click', () => void runAdminAction(user.id, 'reject'));

        actions.appendChild(approveBtn);
        actions.appendChild(rejectBtn);
      } else if (user.status === 'active') {
        const disableBtn = document.createElement('button');
        disableBtn.type = 'button';
        disableBtn.className = 'btn-sm-outline';
        disableBtn.textContent = 'لغو دسترسی';
        disableBtn.addEventListener('click', () => void runAdminAction(user.id, 'disable'));
        actions.appendChild(disableBtn);
      } else {
        const approveBtn = document.createElement('button');
        approveBtn.type = 'button';
        approveBtn.className = 'btn-sm-approve';
        approveBtn.textContent = 'فعال‌سازی';
        approveBtn.addEventListener('click', () => void runAdminAction(user.id, 'approve'));
        actions.appendChild(approveBtn);
      }

      if (state.adminTab === 'all') {
        const quotaBtn = document.createElement('button');
        quotaBtn.type = 'button';
        quotaBtn.className = 'btn-sm-outline';
        quotaBtn.textContent = 'سهمیه';
        quotaBtn.addEventListener('click', () => {
          state.adminInlineForm = { userId: user.id, type: 'quota' };
          renderAdminUsers();
        });
        actions.appendChild(quotaBtn);

        const passBtn = document.createElement('button');
        passBtn.type = 'button';
        passBtn.className = 'btn-sm-outline';
        passBtn.textContent = 'تغییر رمز';
        passBtn.addEventListener('click', () => {
          state.adminInlineForm = { userId: user.id, type: 'password' };
          renderAdminUsers();
        });
        actions.appendChild(passBtn);
      }

      if (user.source === 'waitlist') {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn-sm-danger';
        delBtn.textContent = 'حذف';
        delBtn.addEventListener('click', () => void runAdminDelete(user.id));
        actions.appendChild(delBtn);
      }
    }

    if (actions.childNodes.length > 0) card.appendChild(actions);

    if (state.adminInlineForm && state.adminInlineForm.userId === user.id) {
      const form = document.createElement('form');
      form.className = 'admin-inline-form';
      if (state.adminInlineForm.type === 'quota') {
        const minInp = document.createElement('input');
        minInp.type = 'number';
        minInp.min = '1';
        minInp.max = '120';
        minInp.placeholder = 'پیام/دقیقه';
        minInp.value = user.rateLimitPerMinute ?? '';

        const dayInp = document.createElement('input');
        dayInp.type = 'number';
        dayInp.min = '1';
        dayInp.max = '10000';
        dayInp.placeholder = 'پیام/روز';
        dayInp.value = user.rateLimitPerDay ?? '';

        const saveBtn = document.createElement('button');
        saveBtn.type = 'submit';
        saveBtn.className = 'btn-sm-approve';
        saveBtn.textContent = 'ذخیره';

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const pm = minInp.value ? Number.parseInt(minInp.value, 10) : null;
          const pd = dayInp.value ? Number.parseInt(dayInp.value, 10) : null;
          await runAdminQuota(user.id, pm, pd);
        });
        form.appendChild(minInp);
        form.appendChild(dayInp);
        form.appendChild(saveBtn);
      } else {
        const pwInp = document.createElement('input');
        pwInp.type = 'password';
        pwInp.minLength = 8;
        pwInp.placeholder = 'رمز جدید (۸+ کاراکتر)';
        pwInp.style.width = '180px';
        pwInp.required = true;

        const saveBtn = document.createElement('button');
        saveBtn.type = 'submit';
        saveBtn.className = 'btn-sm-approve';
        saveBtn.textContent = 'ثبت رمز جدید';

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (pwInp.value.length < 8) return;
          await runAdminPasswordReset(user.id, pwInp.value);
        });
        form.appendChild(pwInp);
        form.appendChild(saveBtn);
      }
      card.appendChild(form);
    }

    els.adminUsersList.appendChild(card);
  }
}

async function loadAdminUsers() {
  els.adminError.classList.add('hidden');
  els.adminSuccess.classList.add('hidden');
  try {
    const data = await apiJson('/api/admin/users', { method: 'GET' });
    state.adminUsers = data.users || [];
    if (data.defaultLimits) state.adminDefaultLimits = data.defaultLimits;
    renderAdminUsers();
  } catch (err) {
    els.adminError.textContent = err.message || 'خطا در بارگذاری لیست کاربران.';
    els.adminError.classList.remove('hidden');
  }
}

async function loadAdminUsage() {
  els.adminError.classList.add('hidden');
  els.adminUsagePanel.innerHTML = '<div class="admin-empty">در حال بارگذاری گزارش مصرف…</div>';
  try {
    const data = await apiJson('/api/admin/usage?days=30', { method: 'GET' });
    state.adminUsage = data.summary;
    renderAdminUsage();
  } catch (err) {
    els.adminError.textContent = err.message || 'خطا در بارگذاری گزارش مصرف.';
    els.adminError.classList.remove('hidden');
  }
}

function renderAdminUsage() {
  const s = state.adminUsage;
  els.adminUsagePanel.innerHTML = '';
  if (!s) return;

  const totalTokens = (s.totalPromptTokens || 0) + (s.totalCompletionTokens || 0);
  const kpiGrid = document.createElement('div');
  kpiGrid.className = 'usage-kpi-grid';
  kpiGrid.innerHTML = `
    <div class="usage-kpi"><div class="usage-kpi-label">تعداد پیام‌ها (۳۰ روز)</div><div class="usage-kpi-val">${formatNumberFa(s.totalRequests)}</div></div>
    <div class="usage-kpi"><div class="usage-kpi-label">مجموع توکن‌ها</div><div class="usage-kpi-val">${formatNumberFa(totalTokens)}</div></div>
    <div class="usage-kpi"><div class="usage-kpi-label">برآورد اعتبار مصرفی</div><div class="usage-kpi-val" dir="ltr">${Number(s.totalEstimatedCredits || 0).toFixed(4)}</div></div>
  `;
  els.adminUsagePanel.appendChild(kpiGrid);

  if (s.byUser && s.byUser.length > 0) {
    const sec = document.createElement('div');
    const h = document.createElement('h3');
    h.className = 'usage-section-title';
    h.textContent = 'مصرف به تفکیک کاربر';
    sec.appendChild(h);

    const maxTok = Math.max(1, ...s.byUser.map((u) => u.promptTokens + u.completionTokens));
    for (const u of s.byUser) {
      const tok = u.promptTokens + u.completionTokens;
      const pct = Math.max(4, Math.round((tok / maxTok) * 100));
      const row = document.createElement('div');
      row.className = 'usage-bar-row';
      row.innerHTML = `
        <div class="usage-bar-meta"><span>${u.displayName} (@${u.username})</span><span>${formatNumberFa(u.requests)} پیام • ${formatNumberFa(tok)} توکن</span></div>
        <div class="usage-bar-track"><div class="usage-bar-fill" style="width:${pct}%"></div></div>
      `;
      sec.appendChild(row);
    }
    els.adminUsagePanel.appendChild(sec);
  }

  if (s.byModel && s.byModel.length > 0) {
    const sec = document.createElement('div');
    const h = document.createElement('h3');
    h.className = 'usage-section-title';
    h.textContent = 'مصرف به تفکیک مدل';
    sec.appendChild(h);

    const maxReq = Math.max(1, ...s.byModel.map((m) => m.requests));
    for (const m of s.byModel) {
      const pct = Math.max(4, Math.round((m.requests / maxReq) * 100));
      const row = document.createElement('div');
      row.className = 'usage-bar-row';
      row.innerHTML = `
        <div class="usage-bar-meta"><span dir="ltr">${m.model}</span><span>${formatNumberFa(m.requests)} پیام • ${formatNumberFa(m.promptTokens + m.completionTokens)} توکن</span></div>
        <div class="usage-bar-track"><div class="usage-bar-fill" style="width:${pct}%"></div></div>
      `;
      sec.appendChild(row);
    }
    els.adminUsagePanel.appendChild(sec);
  }

  // Storage maintenance button
  const maint = document.createElement('div');
  maint.className = 'admin-user-actions';
  const pruneBtn = document.createElement('button');
  pruneBtn.type = 'button';
  pruneBtn.className = 'btn-sm-outline';
  pruneBtn.textContent = 'پاک‌سازی فایل‌های پیوست قدیمی‌تر از ۳۰ روز';
  pruneBtn.addEventListener('click', async () => {
    try {
      const res = await apiJson('/api/admin/attachments/prune', {
        method: 'POST',
        body: JSON.stringify({ olderThanDays: 30 }),
      });
      els.adminSuccess.textContent = `${toPersianDigits(res.deletedCount || 0)} پیوست قدیمی پاک‌سازی شد.`;
      els.adminSuccess.classList.remove('hidden');
    } catch (err) {
      els.adminError.textContent = err.message || 'خطا در پاک‌سازی پیوست‌ها.';
      els.adminError.classList.remove('hidden');
    }
  });
  maint.appendChild(pruneBtn);
  els.adminUsagePanel.appendChild(maint);
}

async function runAdminAction(userId, action) {
  els.adminError.classList.add('hidden');
  try {
    await apiJson(`/api/admin/users/${userId}/${action}`, { method: 'POST' });
    await loadAdminUsers();
  } catch (err) {
    els.adminError.textContent = err.message || 'عملیات انجام نشد.';
    els.adminError.classList.remove('hidden');
  }
}

async function runAdminQuota(userId, perMinute, perDay) {
  els.adminError.classList.add('hidden');
  try {
    await apiJson(`/api/admin/users/${userId}/quota`, {
      method: 'PATCH',
      body: JSON.stringify({ perMinute, perDay }),
    });
    state.adminInlineForm = null;
    els.adminSuccess.textContent = 'سهمیه‌ی کاربر ذخیره شد.';
    els.adminSuccess.classList.remove('hidden');
    await loadAdminUsers();
  } catch (err) {
    els.adminError.textContent = err.message || 'تنظیم سهمیه ناموفق بود.';
    els.adminError.classList.remove('hidden');
  }
}

async function runAdminPasswordReset(userId, password) {
  els.adminError.classList.add('hidden');
  try {
    await apiJson(`/api/admin/users/${userId}/password`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
    state.adminInlineForm = null;
    els.adminSuccess.textContent = 'رمز جدید ثبت شد و نشست‌های قبلی کاربر باطل شدند.';
    els.adminSuccess.classList.remove('hidden');
    await loadAdminUsers();
  } catch (err) {
    els.adminError.textContent = err.message || 'تغییر رمز ناموفق بود.';
    els.adminError.classList.remove('hidden');
  }
}

async function runAdminDelete(userId) {
  els.adminError.classList.add('hidden');
  try {
    await apiJson(`/api/admin/users/${userId}`, { method: 'DELETE' });
    await loadAdminUsers();
  } catch (err) {
    els.adminError.textContent = err.message || 'حذف کاربر انجام نشد.';
    els.adminError.classList.remove('hidden');
  }
}

// PWA helpers
function isStandalonePwa() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function isIosSafari() {
  const ua = window.navigator.userAgent || '';
  return /iphone|ipad|ipod/i.test(ua) && !/crios|fxios/i.test(ua);
}

function updateInstallButtons() {
  if (isStandalonePwa()) {
    els.installPwaBtn.classList.add('hidden');
    els.loginInstallBtn.classList.add('hidden');
    return;
  }
  const canInstall = Boolean(state.deferredInstallPrompt) || isIosSafari();
  els.installPwaBtn.classList.toggle('hidden', !canInstall);
  els.loginInstallBtn.classList.toggle('hidden', !canInstall);
}

async function triggerPwaInstall() {
  if (state.deferredInstallPrompt) {
    const promptEvent = state.deferredInstallPrompt;
    state.deferredInstallPrompt = null;
    await promptEvent.prompt();
    await promptEvent.userChoice.catch(() => {});
    updateInstallButtons();
    return;
  }
  if (isIosSafari()) {
    els.iosInstallModal.classList.remove('hidden');
  }
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  }
}

function setAuthTab(mode) {
  const isLogin = mode === 'login';
  els.tabLogin.classList.toggle('active', isLogin);
  els.tabLogin.setAttribute('aria-selected', String(isLogin));
  els.tabWaitlist.classList.toggle('active', !isLogin);
  els.tabWaitlist.setAttribute('aria-selected', String(!isLogin));
  els.loginForm.classList.toggle('hidden', !isLogin);
  els.waitlistForm.classList.toggle('hidden', isLogin);
  els.loginError.classList.add('hidden');
  els.waitlistError.classList.add('hidden');
  els.waitlistSuccess.classList.add('hidden');
  if (isLogin) els.usernameInput.focus();
  else els.wlDisplayInput.focus();
}

async function enterApp(authData) {
  state.user = authData.user;
  state.pendingRequestsCount = Number(authData.pendingRequestsCount || 0);
  state.models = authData.models || [];
  state.defaultModel = authData.defaultModel || 'gemma-4-31b-it';
  state.preferences = authData.preferences || state.preferences;
  state.assistants = authData.assistants || [];
  state.limits = authData.limits || state.limits;

  els.userDisplayName.textContent = state.user.displayName;
  els.userAvatar.textContent = (state.user.displayName || 'ل').trim().charAt(0);
  els.welcomeHeading.textContent = `سلام ${state.user.displayName}، چطور می‌تونم کمکت کنم؟`;

  updateAdminBadgeUI();
  updateAssistantChipUI();
  populateModels();
  updateQuotaUI();
  showView('app');
  updateSendButtonState();
  await loadConversations();
  startNewConversation();
}

async function bootstrap() {
  initTheme();
  registerServiceWorker();
  updateInstallButtons();
  initVoiceInput();
  showView('loading');
  try {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
    const data = await res.json();
    if (data.authenticated) {
      await enterApp(data);
    } else {
      showView('login');
      els.usernameInput.focus();
    }
  } catch {
    showView('login');
  }
}

// Event Listeners
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.deferredInstallPrompt = e;
  updateInstallButtons();
});

window.addEventListener('appinstalled', () => {
  state.deferredInstallPrompt = null;
  updateInstallButtons();
});

els.installPwaBtn.addEventListener('click', () => void triggerPwaInstall());
els.loginInstallBtn.addEventListener('click', () => void triggerPwaInstall());
els.iosInstallCloseBtn.addEventListener('click', () => els.iosInstallModal.classList.add('hidden'));
els.iosInstallModal.addEventListener('click', (e) => {
  if (e.target === els.iosInstallModal) els.iosInstallModal.classList.add('hidden');
});

els.tabLogin.addEventListener('click', () => setAuthTab('login'));
els.tabWaitlist.addEventListener('click', () => setAuthTab('waitlist'));

els.waitlistForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.waitlistError.classList.add('hidden');
  els.waitlistSuccess.classList.add('hidden');
  els.waitlistSubmitBtn.disabled = true;

  try {
    const data = await apiJson('/api/auth/request-access', {
      method: 'POST',
      body: JSON.stringify({
        displayName: els.wlDisplayInput.value.trim(),
        username: els.wlUsernameInput.value.trim(),
        password: els.wlPasswordInput.value,
        note: els.wlNoteInput.value.trim(),
      }),
    });
    els.wlPasswordInput.value = '';
    els.wlNoteInput.value = '';
    els.waitlistSuccess.textContent =
      data.message || 'درخواست عضویت شما ثبت شد. پس از تأیید مدیر می‌توانید وارد شوید.';
    els.waitlistSuccess.classList.remove('hidden');
  } catch (err) {
    els.waitlistError.textContent = err.message || 'ثبت درخواست ناموفق بود.';
    els.waitlistError.classList.remove('hidden');
  } finally {
    els.waitlistSubmitBtn.disabled = false;
  }
});

els.togglePasswordBtn.addEventListener('click', () => {
  const isPassword = els.passwordInput.type === 'password';
  els.passwordInput.type = isPassword ? 'text' : 'password';
});

els.loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.loginError.classList.add('hidden');
  els.loginSubmitBtn.disabled = true;

  try {
    const data = await apiJson('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username: els.usernameInput.value.trim(),
        password: els.passwordInput.value,
      }),
    });
    els.passwordInput.value = '';
    await enterApp(data);
  } catch (err) {
    els.loginError.textContent = err.message || 'ورود ناموفق بود.';
    els.loginError.classList.remove('hidden');
  } finally {
    els.loginSubmitBtn.disabled = false;
  }
});

els.logoutBtn.addEventListener('click', async () => {
  if (state.abortController) state.abortController.abort();
  try {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
  } catch {}
  state.user = null;
  state.conversations = [];
  state.activeConversationId = null;
  state.messages = [];
  artifacts.close();
  setMobileSidebarOpen(false);
  closeAllPopovers();
  showView('login');
  els.usernameInput.focus();
});

els.themeToggleBtn.addEventListener('click', toggleTheme);
els.openSidebarBtn.addEventListener('click', () => {
  if (isMobileViewport()) setMobileSidebarOpen(true);
  else setDesktopSidebarCollapsed(false);
});
els.collapseSidebarBtn.addEventListener('click', () => {
  if (isMobileViewport()) setMobileSidebarOpen(false);
  else setDesktopSidebarCollapsed(true);
});
els.sidebarBackdrop.addEventListener('click', () => setMobileSidebarOpen(false));
els.newChatBtn.addEventListener('click', () => {
  startNewConversation();
  if (isMobileViewport()) setMobileSidebarOpen(false);
});
els.topbarNewChatBtn.addEventListener('click', () => startNewConversation());
els.exportChatBtn.addEventListener('click', () => {
  if (!state.activeConversationId) return;
  window.open(
    `/api/conversations/${encodeURIComponent(state.activeConversationId)}/export?format=md`,
    '_blank'
  );
});
els.conversationSearch.addEventListener('input', () => {
  state.searchQuery = els.conversationSearch.value;
  renderConversationsList();
});
els.dismissErrorBtn.addEventListener('click', hideChatError);

// Popovers
els.modelTrigger.addEventListener('click', (e) => {
  e.stopPropagation();
  if (state.isStreaming) return;
  const open = els.modelPopover.classList.contains('hidden');
  closeAllPopovers();
  if (open) {
    els.modelPopover.classList.remove('hidden');
    els.modelTrigger.setAttribute('aria-expanded', 'true');
  }
});

els.assistantChipBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const open = els.assistantPopover.classList.contains('hidden');
  closeAllPopovers();
  if (open) {
    renderAssistantPopover();
    els.assistantPopover.classList.remove('hidden');
  }
});

els.paramsBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  const open = els.paramsPopover.classList.contains('hidden');
  closeAllPopovers();
  if (open) els.paramsPopover.classList.remove('hidden');
});

els.tempRange.addEventListener('input', () => {
  state.temperature = Number.parseFloat(els.tempRange.value);
  els.tempValue.textContent = String(state.temperature);
});

els.reasoningSelect.addEventListener('change', () => {
  state.reasoningEffort = els.reasoningSelect.value;
});

els.webSearchBtn.addEventListener('click', () => {
  state.webSearch = !state.webSearch;
  els.webSearchBtn.classList.toggle('active', state.webSearch);
  els.webSearchBtn.setAttribute('aria-pressed', String(state.webSearch));
});

// Attachments (picker, drag-drop, clipboard paste)
els.attachBtn.addEventListener('click', () => els.fileInput.click());
els.fileInput.addEventListener('change', () => {
  void handleSelectedFiles(els.fileInput.files);
  els.fileInput.value = '';
});

els.chatForm.addEventListener('dragover', (e) => {
  e.preventDefault();
  els.chatForm.classList.add('drag-over');
});
els.chatForm.addEventListener('dragleave', () => els.chatForm.classList.remove('drag-over'));
els.chatForm.addEventListener('drop', (e) => {
  e.preventDefault();
  els.chatForm.classList.remove('drag-over');
  if (e.dataTransfer?.files?.length) {
    void handleSelectedFiles(e.dataTransfer.files);
  }
});

els.messageInput.addEventListener('paste', (e) => {
  const items = e.clipboardData?.items;
  if (!items) return;
  const imageFiles = [];
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) imageFiles.push(f);
    }
  }
  if (imageFiles.length > 0) {
    e.preventDefault();
    void handleSelectedFiles(imageFiles);
  }
});

// Command Palette (Ctrl+K)
els.cmdPaletteBtn.addEventListener('click', openCmdPalette);
els.cmdCloseBtn.addEventListener('click', () => els.cmdModal.classList.add('hidden'));
els.cmdModal.addEventListener('click', (e) => {
  if (e.target === els.cmdModal) els.cmdModal.classList.add('hidden');
});
els.cmdInput.addEventListener('input', () => {
  clearTimeout(cmdTimer);
  const q = els.cmdInput.value.trim();
  if (!q) {
    renderCmdResults([]);
    return;
  }
  cmdTimer = setTimeout(async () => {
    try {
      const data = await apiJson(`/api/search?q=${encodeURIComponent(q)}`, { method: 'GET' });
      renderCmdResults(data.results || []);
    } catch {}
  }, 180);
});

// Preferences Modal
els.prefsPanelBtn.addEventListener('click', () => openPrefsModal('instructions'));
els.prefsCloseBtn.addEventListener('click', () => els.prefsModal.classList.add('hidden'));
els.prefsModal.addEventListener('click', (e) => {
  if (e.target === els.prefsModal) els.prefsModal.classList.add('hidden');
});
els.prefsTabInstructions.addEventListener('click', () => setPrefsTab('instructions'));
els.prefsTabMemories.addEventListener('click', () => setPrefsTab('memories'));
els.prefsTabAssistants.addEventListener('click', () => setPrefsTab('assistants'));

els.prefsInstructionsPanel.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.prefsStatus.classList.add('hidden');
  els.prefsError.classList.add('hidden');
  try {
    await apiJson('/api/preferences', {
      method: 'PUT',
      body: JSON.stringify({ customInstructions: els.customInstructionsInput.value }),
    });
    els.prefsStatus.textContent = 'دستورالعمل سفارشی ذخیره شد.';
    els.prefsStatus.classList.remove('hidden');
  } catch (err) {
    els.prefsError.textContent = err.message || 'ذخیره‌سازی ناموفق بود.';
    els.prefsError.classList.remove('hidden');
  }
});

els.memoryAddForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const content = els.memoryInput.value.trim();
  if (!content) return;
  try {
    await apiJson('/api/memories', { method: 'POST', body: JSON.stringify({ content }) });
    els.memoryInput.value = '';
    await loadPreferencesData();
  } catch (err) {
    els.prefsError.textContent = err.message || 'افزودن حافظه ناموفق بود.';
    els.prefsError.classList.remove('hidden');
  }
});

els.assistantCreateForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = els.asstNameInput.value.trim();
  const systemPrompt = els.asstPromptInput.value.trim();
  const icon = els.asstIconInput.value.trim() || '🍋';
  if (!name || !systemPrompt) return;
  try {
    await apiJson('/api/assistants', {
      method: 'POST',
      body: JSON.stringify({ name, icon, systemPrompt, model: state.selectedModel }),
    });
    els.asstNameInput.value = '';
    els.asstPromptInput.value = '';
    await loadPreferencesData();
  } catch (err) {
    els.prefsError.textContent = err.message || 'ساخت دستیار ناموفق بود.';
    els.prefsError.classList.remove('hidden');
  }
});

// Admin Modal
els.adminPanelBtn.addEventListener('click', () => {
  els.adminModal.classList.remove('hidden');
  if (isMobileViewport()) setMobileSidebarOpen(false);
  setAdminTab(state.pendingRequestsCount > 0 ? 'pending' : 'all');
  void loadAdminUsers();
});
els.adminRefreshBtn.addEventListener('click', () => {
  if (state.adminTab === 'usage') void loadAdminUsage();
  else void loadAdminUsers();
});
els.adminCloseBtn.addEventListener('click', () => els.adminModal.classList.add('hidden'));
els.adminModal.addEventListener('click', (e) => {
  if (e.target === els.adminModal) els.adminModal.classList.add('hidden');
});
els.adminTabPending.addEventListener('click', () => setAdminTab('pending'));
els.adminTabAll.addEventListener('click', () => setAdminTab('all'));
els.adminTabUsage.addEventListener('click', () => setAdminTab('usage'));

// Global Click & Keyboard Shortcuts
document.addEventListener('click', (e) => {
  if (
    !els.modelPicker.contains(e.target) &&
    !els.assistantChipBtn.parentElement?.contains(e.target) &&
    !els.paramsBtn.parentElement?.contains(e.target)
  ) {
    closeAllPopovers();
  }
});

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    if (state.user) {
      e.preventDefault();
      openCmdPalette();
    }
    return;
  }
  if (e.key === 'Escape') {
    closeAllPopovers();
    els.cmdModal.classList.add('hidden');
    els.prefsModal.classList.add('hidden');
    els.adminModal.classList.add('hidden');
    els.iosInstallModal.classList.add('hidden');
    if (isMobileViewport()) setMobileSidebarOpen(false);
  }
});

// Scroll & Composer
els.chatScroll.addEventListener('scroll', () => {
  const nearBottom = isNearBottom();
  state.userScrolledUp = !nearBottom;
  els.scrollBottomBtn.classList.toggle('hidden', nearBottom || state.messages.length === 0);
});

els.scrollBottomBtn.addEventListener('click', () => {
  state.userScrolledUp = false;
  scrollToBottom(true);
  els.scrollBottomBtn.classList.add('hidden');
});

els.messageInput.addEventListener('input', autoResizeTextarea);
els.messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    const isTouchDevice = window.matchMedia?.('(pointer: coarse)').matches;
    if (!isTouchDevice) {
      e.preventDefault();
      void streamChat({ mode: 'send', message: els.messageInput.value });
    }
  }
});

els.chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  void streamChat({ mode: 'send', message: els.messageInput.value });
});

els.stopBtn.addEventListener('click', () => {
  if (state.abortController) state.abortController.abort();
});

for (const btn of document.querySelectorAll('.starter-card')) {
  btn.addEventListener('click', () => {
    const prompt = btn.getAttribute('data-prompt') || '';
    if (!prompt) return;
    els.messageInput.value = prompt;
    autoResizeTextarea();
    els.messageInput.focus();
  });
}

// Delegated clicks inside messages (Copy code + Open Artifact preview)
els.messagesContainer.addEventListener('click', async (e) => {
  const target = e.target;
  if (!(target instanceof HTMLButtonElement)) return;

  if (target.classList.contains('copy-code-btn')) {
    const codeEl = target.closest('.code-block')?.querySelector('pre code');
    if (!codeEl) return;
    try {
      await navigator.clipboard.writeText(codeEl.textContent || '');
      target.textContent = 'کپی شد';
      setTimeout(() => {
        target.textContent = 'کپی';
      }, 1500);
    } catch {}
    return;
  }

  if (target.classList.contains('preview-artifact-btn')) {
    const block = target.closest('.code-block');
    const kind = block?.getAttribute('data-artifact-kind') || 'html';
    const code = block?.querySelector('pre code')?.textContent || '';
    if (code) artifacts.open(kind, code);
  }
});

void bootstrap();

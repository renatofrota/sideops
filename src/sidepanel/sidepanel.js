import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { transcribeAudio } from './voicelib.js';

// --- Global State ---
console.log('[SideOps DEBUG] Sidepanel.js Parsed');
let apiKeys = { openai: '', gemini: '', preferred: 'gemini-2.5-flash', provider: 'gemini', voice_lang: 'en-US', voice_provider: 'webkit' };
let uiScale = 1.0;
let debugFlags = { ui: false, ai: false }; // Configurable Debug Flags

const DEFAULT_MODELS = {
    gemini: 'gemini-2.5-flash',
    openai: 'gpt-4.1-mini',
};

const MODELS = {
    gemini: [
        { value: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite (Budget)' },
        { value: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite (Budget)' },
        { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Recommended)' },
        { value: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash (Agentic)' },
        { value: 'gemini-3-flash-preview', label: 'Gemini 3 Flash (Preview)' },
        { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
        { value: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro (Preview)' },
    ],
    openai: [
        { value: 'gpt-4.1-nano', label: 'GPT-4.1 Nano (Budget)' },
        { value: 'gpt-4o-mini', label: 'GPT-4o Mini (Budget)' },
        { value: 'gpt-5.4-nano', label: 'GPT-5.4 Nano (Budget)' },
        { value: 'gpt-4.1-mini', label: 'GPT-4.1 Mini (Recommended)' },
        { value: 'gpt-5.4-mini', label: 'GPT-5.4 Mini' },
        { value: 'gpt-5.4', label: 'GPT-5.4' },
        { value: 'gpt-5.5', label: 'GPT-5.5 (Flagship)' },
        { value: 'o4-mini', label: 'o4-mini (Reasoning)' },
        { value: 'o3', label: 'o3 (Reasoning)' },
        { value: 'gpt-4o', label: 'GPT-4o (Legacy)' },
    ]
};

let defaults = { systemPrompt: 'You are a helpful support agent.', initialMsg: '', useFullPage: false, spacingParagraphs: false, skills: [] }; // Added spacingParagraphs, skills
let currentTabId = null;
let currentWindowId = null;
let currentHostname = null;
let currentConfig = null;
let chatHistory = []; // Current active history

// Per-tab state storage: { tabId: { history: [], config: {}, hostname: '' } }
const tabState = {};

// --- DOM Elements ---
const views = {
    chat: document.getElementById('view-chat'),
    settings: document.getElementById('view-settings'),
    hostSettings: document.getElementById('view-host-settings'),
};

window.getSettingsFormState = getSettingsFormState;
window.getHostSettingsFormState = getHostSettingsFormState;
window.deepEqual = deepEqual;

const screens = {
    chatHistory: document.getElementById('chat-history'),
    chipsContainer: document.getElementById('detected-ontext-chips'),
    skillsContainer: document.getElementById('skills-chips'),
    toast: document.getElementById('toast-container')
}

function showToast(message, type = 'info', duration = 3000) {
    if (!screens.toast) return;

    // Reset classes
    screens.toast.className = '';

    // Add type class
    if (type === 'error') {
        screens.toast.classList.add('toast-error');
        duration = 6000; // Override duration for errors
    }

    screens.toast.innerText = message;
    screens.toast.classList.add('toast-visible');

    // Clear existing timeout if any (to prevent race conditions)
    if (screens.toast.timeoutId) clearTimeout(screens.toast.timeoutId);

    screens.toast.timeoutId = setTimeout(() => {
        screens.toast.classList.remove('toast-visible');
    }, duration);
}

function applyAutoExpand(target) {
    const el = (typeof target === 'string') ? document.getElementById(target) : target;
    if (!el) return;

    const expand = () => {
        el.style.height = 'auto';
        el.style.height = (el.scrollHeight) + 'px';
        if (el.value === '') el.style.height = '';
    };

    el.addEventListener('input', expand);
    // Try to expand immediately if value exists
    setTimeout(expand, 0);
}

function focusChatInput() {
    const chatInput = document.getElementById('chat-input');
    if (chatInput) {
        chatInput.focus();
        applyAutoExpand('chat-input');
    }
}

applyAutoExpand('chat-input');
applyAutoExpand('edit-system-prompt');
applyAutoExpand('edit-initial-msg');
applyAutoExpand('default-system-prompt');
applyAutoExpand('default-initial-msg');

// --- Initialization ---
async function init() {
    // Get Current Window ID to isolate state
    const win = await chrome.windows.getCurrent();
    currentWindowId = win.id;

    // Load Settings
    const settings = await chrome.storage.local.get([
        'openai_key', 'gemini_key', 'preferred_model', 'preferred_provider',
        'voice_lang', 'voice_provider',
        'default_system_prompt', 'default_initial_msg',
        'ui_scale',
        'debug_ui', 'debug_ai'
    ]);
    apiKeys.openai = settings.openai_key || '';
    apiKeys.gemini = settings.gemini_key || '';
    apiKeys.preferred = settings.preferred_model || DEFAULT_MODELS[apiKeys.provider] || DEFAULT_MODELS.gemini;
    apiKeys.provider = settings.preferred_provider || 'gemini';
    apiKeys.voice_lang = settings.voice_lang || 'en-US';
    apiKeys.voice_provider = settings.voice_provider || 'webkit';
    uiScale = parseFloat(settings.ui_scale) || 1.0;
    document.documentElement.style.fontSize = (16 * uiScale) + 'px';
    if (recognition) recognition.lang = apiKeys.voice_lang;

    // Load Debug Flags
    debugFlags.ui = settings.debug_ui || false;
    debugFlags.ai = settings.debug_ai || false;

    defaults.systemPrompt = settings.default_system_prompt !== undefined ? settings.default_system_prompt : 'You are a helpful support agent.';
    defaults.initialMsg = settings.default_initial_msg !== undefined ? settings.default_initial_msg : 'How can I help you?';
    defaults.useFullPage = false; // Deprecated/Removed from global defaults UI, default to false.

    updateSettingsUI();

    // Initial Tab Load
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
        await switchTab(tab.id, tab.url || tab.pendingUrl);
    }

    // Context Row Scroll Preservation (Chat View)
    const contextRow = document.querySelector('.context-row');
    if (contextRow) {
        contextRow.addEventListener('mouseenter', () => {
            if (currentTabId) {
                chrome.tabs.sendMessage(currentTabId, { action: 'SAVE_SCROLL' }).catch(() => { });
            }
        });
        contextRow.addEventListener('mouseleave', () => {
            if (currentTabId) {
                chrome.tabs.sendMessage(currentTabId, { action: 'RESTORE_SCROLL' }).catch(() => { });
            }
        });
    }

    // Event Listeners for Tab Switching
    chrome.tabs.onActivated.addListener(async (activeInfo) => {
        if (activeInfo.windowId !== currentWindowId) return; // Ignore other windows
        const tab = await chrome.tabs.get(activeInfo.tabId);
        await switchTab(activeInfo.tabId, tab.url || tab.pendingUrl);
    });

    chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
        if (tab.windowId !== currentWindowId) return; // Ignore other windows
        if (tabId === currentTabId && changeInfo.status === 'complete') {
            await switchTab(tabId, tab.url || tab.pendingUrl, true); // Force reload on navigation
        }
    });

    // Delegated listener for picker buttons and reorder
    document.addEventListener('click', (e) => {
        const target = e.target;

        // Picker
        if (target.closest('.picker-btn')) {
            const btn = target.closest('.picker-btn');
            const ctxItem = btn.closest('.context-item');
            if (ctxItem) {
                const selectorInput = ctxItem.querySelector('.ctx-selector');
                pickElementForInput(selectorInput);
            }
        }
        // Remove
        else if (target.closest('.remove-btn')) {
            const btn = target.closest('.remove-btn');
            const ctxItem = btn.closest('.context-item');
            if (ctxItem) ctxItem.remove();
        }
        // Move Up
        else if (target.closest('.move-up-btn')) {
            const btn = target.closest('.move-up-btn');
            const item = btn.closest('.context-item') || btn.closest('.skill-item');
            if (item) {
                const prev = item.previousElementSibling;
                if (prev) {
                    item.parentNode.insertBefore(item, prev);
                }
            }
        }
        // Move Down
        else if (target.closest('.move-down-btn')) {
            const btn = target.closest('.move-down-btn');
            const item = btn.closest('.context-item') || btn.closest('.skill-item');
            if (item) {
                const next = item.nextElementSibling;
                if (next) {
                    item.parentNode.insertBefore(next, item);
                }
            }
        }
    });

    document.getElementById('add-context-btn').addEventListener('click', () => {
        addContextElement();
    });

    document.getElementById('add-skill-btn').addEventListener('click', () => {
        addSkillElement();
    });

    // UI Scale Slider
    const scaleInput = document.getElementById('ui-scale-input');
    const scaleValue = document.getElementById('ui-scale-value');
    if (scaleInput) {
        scaleInput.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            document.documentElement.style.fontSize = (16 * val) + 'px';
            scaleValue.innerText = Math.round(val * 100) + '%';
        });
    }

    focusChatInput();
}

async function pickElementForInput(inputElement) {
    if (!inputElement) return;
    try {
        await chrome.tabs.sendMessage(currentTabId, { action: 'PING' });
    } catch (e) {
        alert('Please refresh the page content first to enable the picker.');
        return;
    }

    try {
        showToast('Select element');
        const response = await chrome.tabs.sendMessage(currentTabId, { action: 'START_PICKER' });
        if (response && response.selector) {
            showToast('Element selected');
            inputElement.value = response.selector;
            // Trigger highlight
            highlightSelector(response.selector, true);
            inputElement.focus();
        }
    } catch (e) {
        console.error(e);
        alert('Error picking element. Refresh and try again.');
    }
}

async function highlightSelector(selector, shouldScroll = false) {
    if (!selector) return;
    try {
        await chrome.tabs.sendMessage(currentTabId, { action: 'HIGHLIGHT', selector, scroll: shouldScroll });
    } catch (e) { }
}

async function clearHighlight() {
    try {
        await chrome.tabs.sendMessage(currentTabId, { action: 'CLEAR_HIGHLIGHT' });
    } catch (e) { }
}

function addSkillElement(data = { name: '', content: '', enabled: true }) {
    const template = document.getElementById('skill-item-template');
    const clone = template.content.cloneNode(true);

    const nameInput = clone.querySelector('.skill-name');
    nameInput.value = data.name;

    const contentInput = clone.querySelector('.skill-content');
    contentInput.value = data.content;
    // Auto-expand for dynamic skill textarea

    const enabledInput = clone.querySelector('.skill-enabled');
    enabledInput.checked = data.enabled !== undefined ? data.enabled : true;

    // Remove btn delegated
    const removeBtn = clone.querySelector('.remove-btn');
    removeBtn.onclick = (e) => {
        const item = e.target.closest('.skill-item');
        item.remove();
    };

    document.getElementById('skills-list').appendChild(clone);
    applyAutoExpand(contentInput);
}

function logDebug(msg, data = null, category = 'ui') {
    if (!debugFlags[category]) return;

    const timestamp = new Date().toISOString().split('T')[1].slice(0, -1);
    const prefix = category === 'ai' ? '[SideOps AI]' : '[SideOps UI]';

    if (data) {
        console.log(`${prefix} ${timestamp} ${msg}`, data);
    } else {
        console.log(`${prefix} ${timestamp} ${msg}`);
    }
}

async function switchTab(newTabId, urlString, forceReload = false) {
    logDebug(`switchTab called`, { newTabId, urlString, forceReload });

    // Save current state if needed (for the PREVIOUS tab)
    if (currentTabId && currentTabId !== newTabId && tabState[currentTabId]) {
        tabState[currentTabId].history = chatHistory;
        logDebug(`Saved history for previous tab ${currentTabId}`, chatHistory.length);
    }

    currentTabId = newTabId;

    // Validate URL
    let url;
    try {
        if (!urlString) throw new Error('No URL');
        url = new URL(urlString);
        // Allow http, https, and chrome (internal)
        if (!['http:', 'https:', 'chrome:'].includes(url.protocol)) {
            throw new Error('Unsupported Protocol');
        }
    } catch (e) {
        logDebug(`Unsupported URL`, urlString);
        // Invalid or Unsupported -> Clear State for safety
        currentHostname = null;
        currentConfig = null;
        chatHistory = [];
        return;
    }

    // Parse Hostname (Valid URL)
    if (url.protocol === 'chrome:') {
        currentHostname = 'internal-page';
    } else {
        currentHostname = url.hostname;
    }

    logDebug(`Hostname: ${currentHostname}`);
    const hostLabel = document.getElementById('host-settings-hostname');
    if (hostLabel) hostLabel.innerText = currentHostname;

    // Toggle Site Config Button Availability
    const hostSettingsBtn = document.getElementById('host-settings-btn');
    if (hostSettingsBtn) {
        if (currentHostname === 'internal-page') {
            hostSettingsBtn.classList.add('btn-disabled');
            hostSettingsBtn.title = 'Configuration disabled for internal pages';
        } else {
            hostSettingsBtn.classList.remove('btn-disabled');
            hostSettingsBtn.title = 'Edit Site Config';
        }
    }

    // Check if we have state for this tab
    if (!tabState[newTabId] || forceReload) {
        logDebug(`Initializing state for tab ${newTabId}`);
        // New Tab or Reload: Check config
        const configKey = `config_${currentHostname}`;
        const savedConfig = await chrome.storage.local.get(configKey);

        // Check if we should preserve history (Same Hostname Reload)
        let preservedHistory = [];
        // Only preserve if we have previous state AND it matches current hostname
        if (forceReload && tabState[newTabId] && tabState[newTabId].hostname === currentHostname) {
            preservedHistory = tabState[newTabId].history || [];
            logDebug(`Preserving history for reload on same host`, preservedHistory.length);
        }

        tabState[newTabId] = {
            history: preservedHistory,
            config: savedConfig[configKey] || null,
            hostname: currentHostname,
            contextElements: [] // Initialize
        };
    }

    // Restore State
    const state = tabState[newTabId];
    logDebug(`Restoring state for tab ${newTabId}`, state);

    // Use saved config or default (Transient, not saved to storage)
    currentConfig = state.config || {
        contextElements: [],
        skills: [],
        systemPrompt: defaults.systemPrompt,
        initialMsg: defaults.initialMsg,
        useFullPageContext: defaults.useFullPage,
        spacingParagraphs: defaults.spacingParagraphs
    };

    chatHistory = state.history;

    // Always go to chat view by default
    showView('chat');

    // Sync Full Page Checkbox
    const useFull = currentConfig.useFullPageContext || false;
    // document.getElementById('chat-use-full-page').checked = useFull; // Removed
    updateFullPageUI(useFull);

    renderChatHistory();

    // Recover detected context from history or re-fetch.
    if (chatHistory.length === 0) {
        logDebug('History empty, initializing chat');
        await initializeChat();
    } else {
        logDebug('History exists, checking context restore paths');
        // 1. Immediate Restore from State (if available)
        if (state.contextElements && state.contextElements.length > 0) {
            logDebug('Restoring context from state', state.contextElements);
            renderContextChips(state.contextElements, false);
        } else if (state.usingFullPage) {
            logDebug('Restoring full page state');
            renderContextChips([], true);
        } else {
            logDebug('No context state found to restore immediately');
        }

        // 2. Background Refresh (for freshness)
        // Pass refreshUI: false implies "don't clear if fail", or we add a specific flag `clearOnFail: false`
        logDebug('Triggering background refreshContext');
        await refreshContext({ showToast: false, clearOnFail: false });
    }
}

function renderChatHistory() {
    screens.chatHistory.innerHTML = '';
    chatHistory.forEach(item => {
        if (item.role === 'system') return;

        let uiRole = item.role;
        if (uiRole === 'assistant') uiRole = 'ai';

        appendMessage(uiRole, item.content, true, item);
    });

    // Active active generation state
    const currentState = tabState[currentTabId];
    if (currentState && currentState.isGenerating) {
        const loadingDiv = document.createElement('div');
        loadingDiv.id = 'loading-indicator';
        loadingDiv.className = 'message ai';
        loadingDiv.innerText = 'Thinking...';
        screens.chatHistory.appendChild(loadingDiv);

        // Disable inputs
        document.getElementById('chat-input').disabled = true;
        document.getElementById('send-btn').disabled = true;
        document.getElementById('send-btn').innerText = '...';
    } else {
        // Enable inputs
        document.getElementById('chat-input').disabled = false;
        document.getElementById('send-btn').disabled = false;
        document.getElementById('send-btn').innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <line x1="22" y1="2" x2="11" y2="13"></line>
  <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
</svg>`;
    }

    screens.chatHistory.scrollTop = screens.chatHistory.scrollHeight;
}

function showView(viewName) {
    Object.values(views).forEach(el => el.classList.remove('active'));
    views[viewName].classList.add('active');
}

// --- Settings Logic ---
document.getElementById('settings-btn').addEventListener('click', () => {
    // Ignore if already active
    if (views.settings.classList.contains('active')) return;

    // If we are currently in hostSettings -> Discard logic
    if (views.hostSettings.classList.contains('active')) {
        const currentForm = getHostSettingsFormState();
        // Construct comparable saved state
        const savedState = currentConfig ? { ...currentConfig } : {
            contextElements: [],
            skills: [],
            systemPrompt: defaults.systemPrompt,
            initialMsg: defaults.initialMsg,
            spacingParagraphs: defaults.spacingParagraphs || false,
            useFullPageContext: false
        };

        // Normalize for comparison (default logic in populate)
        if (!savedState.contextElements) savedState.contextElements = [];
        if (!savedState.skills) savedState.skills = [];
        if (savedState.useFullPageContext === undefined) savedState.useFullPageContext = false;
        if (savedState.spacingParagraphs === undefined) savedState.spacingParagraphs = false; // or default

        // Comparison
        if (!subsetEqual(currentForm, savedState)) {
            if (!confirm('Discard unsaved changes?')) return;
            showToast('Changes Discarded');
        }
    }
    showView('settings');
    updateSettingsUI(); // Reset form to saved state
});

// Back to Chat button is now global
document.getElementById('back-to-chat-btn').addEventListener('click', () => {
    // If coming from settings
    if (views.settings.classList.contains('active')) {
        const currentForm = getSettingsFormState();
        const savedState = {
            openai_key: apiKeys.openai,
            gemini_key: apiKeys.gemini,
            preferred_model: apiKeys.preferred,
            preferred_provider: apiKeys.provider,
            voice_lang: apiKeys.voice_lang,
            voice_provider: apiKeys.voice_provider,
            default_system_prompt: defaults.systemPrompt,
            default_initial_msg: defaults.initialMsg,
            ui_scale: parseFloat(uiScale) || 1.0,
            debug_ui: debugFlags.ui,
            debug_ai: debugFlags.ai
        };

        // Use subsetEqual to ignore keys missing in savedState (e.g. newly added fields not yet saved)
        if (!subsetEqual(currentForm, savedState)) {
            console.log('[SideOps DEBUG] Settings Mismatch:', { currentForm, savedState });
            for (const key in currentForm) {
                if (currentForm[key] !== savedState[key]) {
                    console.log(`Mismatch key: ${key}`, currentForm[key], savedState[key]);
                }
            }
            if (!confirm('Discard unsaved changes?')) return;
            showToast('Changes Discarded');
        }
    }
    // If coming from hostSettings
    else if (views.hostSettings.classList.contains('active')) {
        const currentForm = getHostSettingsFormState();
        const savedState = currentConfig ? { ...currentConfig } : {
            contextElements: [],
            skills: [],
            systemPrompt: defaults.systemPrompt,
            initialMsg: defaults.initialMsg,
            spacingParagraphs: defaults.spacingParagraphs || false,
            useFullPageContext: false
        };
        // Normalize
        if (!savedState.contextElements) savedState.contextElements = [];
        if (!savedState.skills) savedState.skills = [];
        if (savedState.useFullPageContext === undefined) savedState.useFullPageContext = false;
        if (savedState.spacingParagraphs === undefined) savedState.spacingParagraphs = false;

        if (!subsetEqual(currentForm, savedState)) {
            if (!confirm('Discard unsaved changes?')) return;
            showToast('Changes Discarded');
        }
    }
    // Always go to chat
    showView('chat');
});

function updateSettingsUI() {

    document.getElementById('openai-key').value = apiKeys.openai;
    document.getElementById('gemini-key').value = apiKeys.gemini;

    // Platform
    const platformSelect = document.getElementById('platform-select');
    platformSelect.value = apiKeys.provider;

    const voiceLangSelect = document.getElementById('voice-lang-select');
    if (voiceLangSelect) voiceLangSelect.value = apiKeys.voice_lang;

    const voiceProviderSelect = document.getElementById('voice-provider-select');
    if (voiceProviderSelect) {
        voiceProviderSelect.value = apiKeys.voice_provider;
        // Toggle language selector visibility
        if (voiceLangSelect) {
            // Basic visibility toggle logic
            const isWebkit = apiKeys.voice_provider === 'webkit';
            voiceLangSelect.closest('.form-group').style.display = isWebkit ? 'flex' : 'none';
        }
    }

    // Populate Models
    populateModelOptions(apiKeys.provider);

    // Add listener for Voice Provider change to toggle Language visibility immediately
    if (voiceProviderSelect) {
        voiceProviderSelect.addEventListener('change', () => {
            const isWebkit = voiceProviderSelect.value === 'webkit';
            if (voiceLangSelect) voiceLangSelect.closest('.form-group').style.display = isWebkit ? 'flex' : 'none';
        });
    }

    // Select Model - Logic handled below

    // Voice Lang
    document.getElementById('voice-lang-select').value = apiKeys.voice_lang;

    // Defaults
    const modelSelect = document.getElementById('model-select');
    const customInput = document.getElementById('custom-model-input');
    const toggleLink = document.getElementById('toggle-custom-model');

    // Check if preferred model is in list
    const options = Array.from(modelSelect.options).map(o => o.value);
    if (options.includes(apiKeys.preferred)) {
        modelSelect.value = apiKeys.preferred;
        customInput.classList.add('hidden');
        modelSelect.classList.remove('hidden');
        toggleLink.innerText = 'Use custom model name';
    } else {
        // Custom model
        customInput.classList.remove('hidden');
        customInput.value = apiKeys.preferred;
        modelSelect.classList.add('hidden');
        toggleLink.innerText = 'Select from list';
    }

    document.getElementById('default-system-prompt').value = defaults.systemPrompt;
    document.getElementById('default-initial-msg').value = defaults.initialMsg;
    applyAutoExpand('default-system-prompt');
    applyAutoExpand('default-initial-msg');

    // UI Scale
    const scaleInput = document.getElementById('ui-scale-input');
    if (scaleInput) {
        scaleInput.value = uiScale;
        document.getElementById('ui-scale-value').innerText = Math.round(uiScale * 100) + '%';
        // Ensure root font size matches
        document.documentElement.style.fontSize = (16 * uiScale) + 'px';
    }

    // Debug Settings UI
    document.getElementById('debug-ui-enabled').checked = debugFlags.ui;
    document.getElementById('debug-ai-enabled').checked = debugFlags.ai;
    // document.getElementById('default-use-full-page').checked = defaults.useFullPage; // Removed

    // Render Saved Configs List
    renderSavedConfigsList();
}

function renderSavedConfigsList() {
    const listContainer = document.getElementById('saved-configs-list');
    listContainer.innerHTML = '<div class="empty-state-text">Loading...</div>';

    chrome.storage.local.get(null).then(allData => {
        listContainer.innerHTML = '';
        const configKeys = Object.keys(allData).filter(k => k.startsWith('config_')).sort();

        if (configKeys.length === 0) {
            listContainer.innerHTML = '<div class="empty-state-text">No saved configurations</div>';
            return;
        }

        configKeys.forEach(key => {
            const hostname = key.replace('config_', '');

            const row = document.createElement('div');
            row.className = 'input-group config-row';

            // Hostname Button
            const hostBtn = document.createElement('button');
            hostBtn.className = 'host-config-btn';
            hostBtn.innerText = hostname;
            hostBtn.title = `Open https://${hostname}`;
            // Inline styles removed, handled by CSS class .host-config-btn

            hostBtn.onclick = (e) => {
                e.preventDefault();
                chrome.tabs.update(undefined, { url: `https://${hostname}` });
            };

            // Export Button
            const exportBtn = document.createElement('button');
            exportBtn.className = 'icon-btn config-export-btn';
            exportBtn.innerText = '⬇';
            exportBtn.title = 'Export Config';
            // Inline styles removed

            exportBtn.onclick = async () => {
                const configData = allData[key];
                if (!configData) {
                    showToast('Error exporting config', 'error');
                    return;
                }
                const exportObj = { [key]: configData };
                const blob = new Blob([JSON.stringify(exportObj, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `sideops_${hostname}_${new Date().toISOString().slice(0, 10)}.json`;
                a.click();
                showToast(`Exported ${hostname}`);
            };

            // Delete Button
            const delBtn = document.createElement('button');
            delBtn.className = 'icon-btn remove-btn delete-config-btn';
            delBtn.innerText = '✕';
            delBtn.title = 'Delete Config';
            // Inline styles removed

            delBtn.onclick = async () => {
                if (confirm(`Delete configuration for ${hostname}?`)) {
                    await chrome.storage.local.remove(key);
                    row.remove();
                    showToast(`Deleted ${hostname}`);

                    if (currentHostname === hostname) {
                        currentConfig = null;
                        if (tabState[currentTabId]) tabState[currentTabId].config = null;
                    }

                    if (listContainer.children.length === 0) {
                        listContainer.innerHTML = '<div class="empty-state-text">No saved configurations</div>';
                    }
                }
            };

            row.appendChild(hostBtn);
            row.appendChild(exportBtn);
            row.appendChild(delBtn);
            listContainer.appendChild(row);
        });
    });
}

// Export Configs
document.getElementById('export-configs-btn').addEventListener('click', async () => {
    const allData = await chrome.storage.local.get(null);
    const configs = {};
    Object.keys(allData).forEach(key => {
        if (key.startsWith('config_')) {
            configs[key] = allData[key];
        }
    });

    const blob = new Blob([JSON.stringify(configs, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sideops_configs_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    showToast('Export started');
});

// Clear All Configs
document.getElementById('clear-all-configs-btn').addEventListener('click', async () => {
    if (confirm('Are you sure you want to delete ALL site configurations? This cannot be undone.')) {
        const allData = await chrome.storage.local.get(null);
        const keysToRemove = Object.keys(allData).filter(k => k.startsWith('config_'));

        if (keysToRemove.length > 0) {
            await chrome.storage.local.remove(keysToRemove);
            showToast(`Cleared ${keysToRemove.length} configurations`);

            // If current was deleted, reset it
            if (currentConfig) {
                // Check if it was one of them (yes it starts with config_)
                const currentKey = `config_${currentHostname}`;
                if (keysToRemove.includes(currentKey)) {
                    currentConfig = null;
                    if (tabState[currentTabId]) tabState[currentTabId].config = null;
                }
            }
        } else {
            showToast('No configurations found to clear', 'error');
        }
    }
});

// Import Configs
document.getElementById('import-configs-btn').addEventListener('click', () => {
    document.getElementById('import-file-input').click();
});

document.getElementById('import-file-input').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (ev) => {
        try {
            const importedData = JSON.parse(ev.target.result);
            let count = 0;
            const updates = {};

            Object.keys(importedData).forEach(key => {
                if (key.startsWith('config_')) {
                    updates[key] = importedData[key];
                    count++;
                }
            });

            if (count > 0) {
                await chrome.storage.local.set(updates);
                showToast(`Imported ${count} configurations`);
                if (currentHostname) {
                    const newCfg = updates[`config_${currentHostname}`];
                    if (newCfg) {
                        currentConfig = newCfg;
                        if (tabState[currentTabId]) tabState[currentTabId].config = newCfg;
                    }
                }
                // Refresh saved configs list if we are in settings view
                if (views.settings.classList.contains('active')) {
                    renderSavedConfigsList();
                }
            } else {
                showToast('No valid configurations found in file', 'error');
            }
        } catch (err) {
            console.error(err);
            showToast('Failed to import file', 'error');
        }
        e.target.value = ''; // Reset
    };
    reader.readAsText(file);
});

document.getElementById('save-settings-btn').addEventListener('click', async () => {
    const formData = getSettingsFormState();

    if (!formData.preferred_model) { showToast('Please select or enter a model', 'error'); return; }

    await chrome.storage.local.set({
        openai_key: formData.openai_key,
        gemini_key: formData.gemini_key,
        preferred_model: formData.preferred_model,
        preferred_provider: formData.preferred_provider,
        voice_lang: formData.voice_lang,
        voice_provider: formData.voice_provider, // Added
        'default_system_prompt': formData.default_system_prompt,
        'default_initial_msg': formData.default_initial_msg,
        'ui_scale': formData.ui_scale,
        'debug_ui': formData.debug_ui,
        'debug_ai': formData.debug_ai
    });

    apiKeys.openai = formData.openai_key;
    apiKeys.gemini = formData.gemini_key;
    apiKeys.preferred = formData.preferred_model;
    apiKeys.provider = formData.preferred_provider;
    apiKeys.voice_lang = formData.voice_lang;
    apiKeys.voice_provider = formData.voice_provider; // Added
    if (recognition) recognition.lang = apiKeys.voice_lang;

    defaults.systemPrompt = formData.default_system_prompt;
    defaults.initialMsg = formData.default_initial_msg;
    uiScale = formData.ui_scale;

    debugFlags.ui = formData.debug_ui;
    debugFlags.ai = formData.debug_ai;

    showToast('Settings saved');

    // Update UI visibility immediately
    updateSettingsUI(); // Added to reflect voice provider/lang changes
    // Transient configs (default-based) will apply on next load.
    showView('chat');
});

// Helper: Populate Models
function populateModelOptions(platform) {
    const select = document.getElementById('model-select');
    select.innerHTML = '';
    const list = MODELS[platform] || [];
    list.forEach(m => {
        const opt = document.createElement('option');
        opt.value = m.value;
        opt.innerText = m.label;
        select.appendChild(opt);
    });
}

// Settings Event Listeners
document.getElementById('platform-select').addEventListener('change', (e) => {
    populateModelOptions(e.target.value);
    const select = document.getElementById('model-select');
    const defaultModel = DEFAULT_MODELS[e.target.value];
    if (defaultModel && Array.from(select.options).some(o => o.value === defaultModel)) {
        select.value = defaultModel;
    } else if (select.options.length > 0) {
        select.selectedIndex = 0;
    }

    // Hide custom input
    document.getElementById('custom-model-input').classList.add('hidden');
    select.classList.remove('hidden');
    document.getElementById('toggle-custom-model').innerText = 'Use custom model name';
});

document.getElementById('toggle-custom-model').addEventListener('click', (e) => {
    e.preventDefault();
    const input = document.getElementById('custom-model-input');
    const select = document.getElementById('model-select');
    const link = e.target;

    if (input.classList.contains('hidden')) {
        // Show Input (Custom)
        input.classList.remove('hidden');
        select.classList.add('hidden');
        link.innerText = 'Select from list';
        input.focus();
    } else {
        // Show Dropdown (List)
        input.classList.add('hidden');
        select.classList.remove('hidden');
        link.innerText = 'Use custom model name';
    }
});

// --- Host Settings (Unified Config) Logic ---
document.getElementById('host-settings-btn').addEventListener('click', () => {
    if (currentHostname === 'internal-page') return; // Disabled for internal pages
    if (views.hostSettings.classList.contains('active')) return;

    // If coming from settings -> Discard logic
    if (views.settings.classList.contains('active')) {
        const currentForm = getSettingsFormState();
        const savedState = {
            openai_key: apiKeys.openai,
            gemini_key: apiKeys.gemini,
            preferred_model: apiKeys.preferred,
            preferred_provider: apiKeys.provider,
            voice_lang: apiKeys.voice_lang,
            voice_provider: apiKeys.voice_provider,
            default_system_prompt: defaults.systemPrompt,
            default_initial_msg: defaults.initialMsg,
            ui_scale: parseFloat(uiScale) || 1.0,
            debug_ui: debugFlags.ui,
            debug_ai: debugFlags.ai
        };
        if (!subsetEqual(currentForm, savedState)) {
            console.log('[SideOps DEBUG] Settings Mismatch:', { currentForm, savedState });
            for (const key in currentForm) {
                if (currentForm[key] !== savedState[key]) {
                    console.log(`Mismatch key: ${key}`, currentForm[key], savedState[key]);
                }
            }
            if (!confirm('Discard unsaved changes?')) return;
            showToast('Changes Discarded');
        }
    }
    showView('hostSettings');
    populateHostSettings(); // Resets form
});

// Back to Chat button is now global, handled above.

function populateHostSettings(configOverride = null) {
    // hostSettingsDirty reset removed
    document.getElementById('host-settings-hostname').innerText = currentHostname;
    const cfg = configOverride || currentConfig || {};

    // System Prompt
    const sysPromptEl = document.getElementById('edit-system-prompt');
    sysPromptEl.value = cfg.systemPrompt ?? defaults.systemPrompt;
    sysPromptEl.style.height = 'auto';
    sysPromptEl.style.height = (sysPromptEl.scrollHeight) + 'px';

    // Initial Msg
    const initMsgEl = document.getElementById('edit-initial-msg');
    initMsgEl.value = cfg.initialMsg ?? defaults.initialMsg;
    initMsgEl.style.height = 'auto';
    initMsgEl.style.height = (initMsgEl.scrollHeight) + 'px';

    // Spacing Paragraphs
    document.getElementById('edit-spacing-paragraphs').checked = cfg.spacingParagraphs !== undefined ? cfg.spacingParagraphs : false;
    document.getElementById('include-page-title').checked = cfg.includePageTitle || false;
    document.getElementById('include-page-url').checked = cfg.includePageUrl || false;
    document.getElementById('use-full-page-context').checked = cfg.useFullPageContext || false;

    // Clear and Populate Context List
    // const useFull = cfg.useFullPageContext !== undefined ? cfg.useFullPageContext : defaults.useFullPage;
    // document.getElementById('edit-use-full-page').checked = useFull;

    // Dynamic Context Elements
    const listContainer = document.getElementById('context-list');
    listContainer.innerHTML = ''; // Clear

    if (cfg.contextElements && Array.isArray(cfg.contextElements) && cfg.contextElements.length > 0) {
        // Render from array
        cfg.contextElements.forEach(item => addContextElement(item));
    } else {
        // If entirely empty (new site), add one empty row
        addContextElement({ name: '', selector: '' });
    }

    // Dynamic Skills
    const skillsList = document.getElementById('skills-list');
    skillsList.innerHTML = ''; // Clear

    if (cfg.skills && Array.isArray(cfg.skills) && cfg.skills.length > 0) {
        cfg.skills.forEach(item => addSkillElement(item));
    } else {
        addSkillElement();
    }
}

function addContextElement(data = { name: '', selector: '' }) {
    const template = document.getElementById('context-item-template');
    const clone = template.content.cloneNode(true);

    const nameInput = clone.querySelector('.ctx-name');
    nameInput.value = data.name;

    const selectorInput = clone.querySelector('.ctx-selector');
    selectorInput.value = data.selector;

    // Highlight Focus Listeners
    // Name Input: Find sibling selector value
    nameInput.addEventListener('focus', () => {
        const sel = selectorInput.value.trim();
        if (sel) highlightSelector(sel, true); // Scroll on focus
    });

    selectorInput.addEventListener('focus', () => {
        highlightSelector(selectorInput.value, true); // Scroll on focus
    });

    // Also update highlight on input change (no scroll)
    selectorInput.addEventListener('input', () => {
        highlightSelector(selectorInput.value, false);
    });

    selectorInput.addEventListener('blur', () => {
        clearHighlight();
    });
    nameInput.addEventListener('blur', () => {
        clearHighlight();
    });

    document.getElementById('context-list').appendChild(clone);
}

document.getElementById('save-host-settings-btn').addEventListener('click', async () => {
    const formData = getHostSettingsFormState();
    // Re-filter here to ensure strict save format if needed, but getHostSettingsFormState does a good job.

    // Validation removed per user request.

    // Save to storage
    const configKey = `config_${currentHostname}`;
    await chrome.storage.local.set({ [configKey]: formData });

    // Save to tab state
    currentConfig = formData;
    if (tabState[currentTabId]) {
        tabState[currentTabId].config = currentConfig;
    }

    showToast('Configuration saved for ' + currentHostname);

    showView('chat');

    // Re-init chat context without clearing history
    await refreshContext({ showToast: false });
});

// --- Host Config Export/Import ---
document.getElementById('export-host-config-btn').addEventListener('click', () => {
    if (!currentConfig || !currentHostname) {
        showToast('No configuration to export', 'error');
        return;
    }

    // Export wrapped in hostname key to match global format, allowing easy re-import
    const exportData = {
        [`config_${currentHostname}`]: currentConfig
    };

    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sideops_${currentHostname}_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    showToast('Export started');
});

document.getElementById('import-host-config-btn').addEventListener('click', () => {
    document.getElementById('import-host-file-input').click();
});

document.getElementById('import-host-file-input').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (ev) => {
        try {
            const importedData = JSON.parse(ev.target.result);
            let newConfig = null;

            // Strategy: Check for 'config_DOMAIN' keys or raw config object.

            // Check for key matching current hostname first
            const currentKey = `config_${currentHostname}`;
            if (importedData[currentKey]) {
                newConfig = importedData[currentKey];
            }
            // Check if it has ANY config_* keys (maybe importing from another domain)
            else {
                const configKeys = Object.keys(importedData).filter(k => k.startsWith('config_'));
                if (configKeys.length === 1) {
                    // Only one config in file, assume user wants to apply it to CURRENT host
                    newConfig = importedData[configKeys[0]];
                } else if (configKeys.length > 1) {
                    // Ambiguous. Maybe generic bulk file. 
                    // We can't know which one to pick unless we ask user.
                    // For now, fail safe or pick first? Let's fail safe.
                    showToast('File contains multiple configs. Use Global Import instead.', 'error');
                    return;
                } else {
                    // No config_* keys. Is it raw?
                    if (importedData.contextElements || importedData.systemPrompt) {
                        newConfig = importedData;
                    }
                }
            }

            if (newConfig) {
                // Apply to current view & save
                // Save logic calls populateHostSettings if we just saved to storage?
                // Left currentConfig as baseline to enable "Discard unsaved changes" prompt
                // if user navigates away.

                populateHostSettings(newConfig);
                showToast('Configuration loaded into form. Click Save to apply.');
            } else {
                showToast('No valid configuration found', 'error');
            }

        } catch (err) {
            console.error(err);
            showToast('Failed to import file', 'error');
        }
        e.target.value = '';
    };
    reader.readAsText(file);
});

// Clear Host Config
document.getElementById('clear-host-config-btn').addEventListener('click', async () => {
    if (!currentHostname) return;
    if (confirm(`Are you sure you want to clear the configuration for ${currentHostname}? This cannot be undone.`)) {
        const configKey = `config_${currentHostname}`;
        await chrome.storage.local.remove(configKey);

        // Reset state
        currentConfig = null;
        if (tabState[currentTabId]) tabState[currentTabId].config = null;

        // Refresh View
        populateHostSettings(); // Will show empty form
        showToast('Configuration cleared');
    }
});


// --- Chat Logic ---
async function initializeChat() {
    chatHistory = [];
    if (tabState[currentTabId]) tabState[currentTabId].history = chatHistory;

    screens.chatHistory.innerHTML = '';

    // Initial Fetch
    await refreshContext({ showToast: false }); // Silent init

    if (!currentConfig) return; // Guard

    // Initial AI Message
    // Skip greeting for internal pages
    if (currentHostname === 'internal-page') {
        return;
    }

    const greeting = (currentConfig.initialMsg !== undefined && currentConfig.initialMsg !== '')
        ? currentConfig.initialMsg
        : (currentConfig.initialMsg === '' ? null : "How can I help you?");

    if (greeting) {
        const welcomeObj = { role: 'assistant', content: greeting };
        chatHistory.push(welcomeObj);
        appendMessage('ai', greeting, true, welcomeObj);
    }
}

async function refreshContext(options = { showToast: true, clearOnFail: true }) {
    logDebug('refreshContext called', options);

    // Handle Internal Pages Special Case
    if (currentHostname === 'internal-page') {
        // 1. Hide Skills Row
        const skillsRow = document.querySelector('.skills-row');
        if (skillsRow) skillsRow.classList.add('hidden');

        // 2. Show Neutral Text (Not a chip)
        screens.chipsContainer.innerHTML = '<span class="context-chip transparent-chip">Neutral chat - no system prompt</span>';

        // 3. Ensure NO System Prompt
        const sysIdx = chatHistory.findIndex(m => m.role === 'system');
        if (sysIdx > -1) {
            chatHistory.splice(sysIdx, 1);
        }

        return;
    } else {
        // Restore Skills Row (if hidden)
        const skillsRow = document.querySelector('.skills-row');
        if (skillsRow) skillsRow.classList.remove('hidden');
    }

    if (!currentConfig) {
        if (options.showToast) showToast('Feature disabled on this page');
        return;
    }
    // screens.chipsContainer.innerHTML = ''; // Do NOT clear early, to avoid flicker or empty state on fail.

    let contextString = '';
    let contextElements = [];

    try {
        logDebug('Sending GET_CONTEXT to tab', { config: currentConfig });
        const response = await chrome.tabs.sendMessage(currentTabId, {
            action: 'GET_CONTEXT',
            config: currentConfig
        });

        if (!response) {
            console.warn('[SideOps] GET_CONTEXT returned no response');
            return;
        }

        logDebug('GET_CONTEXT response', { contextCount: response.contextElements ? response.contextElements.length : 0, fullPage: !!response.fullPageContent });

        // Always extract chips if available
        let chips = [];
        if (response.contextElements && Array.isArray(response.contextElements) && response.contextElements.length > 0) {
            // Filter out empty/whitespace-only content
            chips = response.contextElements.filter(el => el.content && el.content.trim().length > 0);
        }

        if (response.fullPageContent) {
            tabState[currentTabId].usingFullPage = true;
        } else {
            tabState[currentTabId].usingFullPage = false;
        }

        // --- Build Sections ---

        // 1. Skills / KB
        let skillsSection = '';
        if (currentConfig && currentConfig.skills && currentConfig.skills.length > 0) {
            const activeSkills = currentConfig.skills.filter(s => s.enabled);
            if (activeSkills.length > 0) {
                skillsSection = '=========\nSkills/KB\n=========\n\n';
                activeSkills.forEach(skill => {
                    skillsSection += `# ${skill.name}\n\n${skill.content}\n\n`;
                });
            }
        }

        // 2. Full Page
        let fullPageSection = '';
        if (response.fullPageContent) {
            fullPageSection = `=========\nFull page\n=========\n\n${response.fullPageContent}\n\n`;
        }

        // 3. Context Elements (Always include if present, per user request)
        let contextSection = '';
        if (chips.length > 0) {
            contextSection = '=======\nContext\n=======\n\n';
            chips.forEach(el => {
                // Optimize: If using Full Page, exclude Page Title and Page URL from the prompt context
                // (as they are likely already in the full page content), but keep them in chips for UI.
                if (response.fullPageContent && (el.name === 'Page Title' || el.name === 'Page URL')) {
                    // Skip redundant context
                } else {
                    contextSection += `# ${el.name}\n\n${el.content}\n\n`;
                }
            });
        }

        // Update UI Chips (Context)
        renderContextChips(chips, !!response.fullPageContent);

        // Build Final Message
        const systemMsg = `
${currentConfig.systemPrompt}

${skillsSection}
${fullPageSection}
${contextSection}
`.trim();

        // Update History
        const existingSysMsg = chatHistory.find(m => m.role === 'system');
        if (existingSysMsg) {
            existingSysMsg.content = systemMsg;
        } else {
            chatHistory.unshift({ role: 'system', content: systemMsg });
        }

        // Update Skills Chips
        renderSkillsChips();

        // Focus Chat Input
        focusChatInput();

        return { contextString, contextElements };

    } catch (e) {
        // Suppress expected "Receiving end does not exist" error (handled mainly via UI)
        if (e.message.includes('Receiving end does not exist')) {
            logDebug('Content script disconnected (Receiving end does not exist). Showing warning.');
            const warningChip = document.createElement('button');
            warningChip.type = 'button';
            // Reuse chip styles but override colors for warning
            warningChip.className = 'context-chip context-chip-warning';
            warningChip.innerText = 'Page Reload Required (Click here)';
            warningChip.title = 'The extension was updated. Please reload the page.';

            warningChip.onclick = () => {
                chrome.tabs.reload(currentTabId);
            };

            screens.chipsContainer.innerHTML = '';
            screens.chipsContainer.appendChild(warningChip);
            return;
        }

        console.error('refreshContext error:', e);

        // Only clear if clearOnFail is true (default).
        if (options.clearOnFail !== false) {
            renderContextChips([]);
        }
    }
}

// Clear & Refresh Context Button
document.getElementById('refresh-context-btn').addEventListener('click', async () => {
    const btn = document.getElementById('refresh-context-btn');
    btn.classList.add('rotate-anim');

    // Clear Chat Logic (Inline or Helper)
    await clearChat(false); // No toast for clear, we show unified update toast

    await refreshContext();
    showToast('Context updated');



    btn.classList.remove('rotate-anim');
});

// Render Skills in Chat
function renderSkillsChips() {
    screens.skillsContainer.innerHTML = '';
    // Always remove hidden to show empty state messages if needed
    screens.skillsContainer.classList.remove('hidden');

    if (!currentConfig) {
        // Case: No configuration saved for this hostname
        const noConfig = document.createElement('span');
        noConfig.className = 'skill-chip transparent-chip';
        noConfig.innerText = 'Using default system prompt';
        screens.skillsContainer.appendChild(noConfig);
        return;
    }

    if (!currentConfig.skills || currentConfig.skills.length === 0) {
        // Case: Configuration exists but no skills/KB configured
        const noSkills = document.createElement('span');
        noSkills.className = 'skill-chip transparent-chip';
        noSkills.innerText = 'Custom Skills/KB not configured';
        screens.skillsContainer.appendChild(noSkills);
        return;
    }

    currentConfig.skills.forEach((skill, index) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'skill-chip chip-toggle'; // Use unified class
        // Removed inline styles to rely on CSS class
        // chip.style.fontSize = '0.7rem'; ... etc
        // chip.innerText = skill.name; // Removed to use innerHTML structure

        const led = document.createElement('span');
        led.className = 'led-indicator';
        // Base styles handled by CSS class now

        chip.appendChild(led);
        chip.appendChild(document.createTextNode(skill.name));
        chip.title = 'Click to toggle';

        if (skill.enabled) {
            chip.classList.add('active');
            led.classList.add('active');
        } else {
            chip.classList.remove('active');
            led.classList.remove('active');
        }

        chip.onclick = async () => {
            // Requirement: clicking toggles activated state in site config.
            skill.enabled = !skill.enabled;
            // Reflect in UI
            renderSkillsChips();
            // Save
            if (currentHostname) {
                const configKey = `config_${currentHostname}`;
                // Usage implies valid config exists (skills are present), so safe to overwrite.
                await chrome.storage.local.set({ [configKey]: currentConfig });
            }
            // Add toast for feedback? No, visual toggle is enough.
            // Refresh context to include/exclude skill
            await refreshContext({ showToast: false });
        };

        screens.skillsContainer.appendChild(chip);
    });
}



function updateFullPageUI(isFullPage) {
    // Update Button LED style
    const chip = document.querySelector('.context-chip.full-page-chip');
    if (chip) {
        // Toggle Active Class on Chip
        chip.classList.toggle('active', isFullPage);

        // Toggle Active Class on LED
        const led = chip.querySelector('.led-indicator');
        if (led) {
            led.classList.toggle('active', isFullPage);
        }
    }

    // Chips container visibility - ALWAYS VISIBLE per user request
    document.getElementById('detected-ontext-chips').style.display = 'flex';
}

function renderContextChips(elements, usingFullPage = false) {
    logDebug('renderContextChips', { count: elements ? elements.length : 0, usingFullPage });

    screens.chipsContainer.innerHTML = '';

    // 1. Create Full Page Chip
    const ptChip = document.createElement('button');
    ptChip.type = 'button';
    ptChip.className = 'context-chip full-page-chip'; // Base styling + identifier
    // Add active if needed
    if (usingFullPage) ptChip.classList.add('active');

    // Add clickable class for hover effect
    ptChip.classList.add('clickable');

    const led = document.createElement('span');
    led.className = 'led-indicator';
    if (usingFullPage) led.classList.add('active');

    ptChip.appendChild(led);
    ptChip.appendChild(document.createTextNode('Full Page'));
    ptChip.title = 'Click to toggle full page context';

    ptChip.onclick = async () => {
        if (!currentConfig) return;
        currentConfig.useFullPageContext = !currentConfig.useFullPageContext;
        updateFullPageUI(currentConfig.useFullPageContext);

        // Save if this is a persisted config
        if (currentHostname) {
            const configKey = `config_${currentHostname}`;
            const saved = await chrome.storage.local.get(configKey);
            if (saved[configKey] || (currentConfig.contextElements && currentConfig.contextElements.length > 0)) {
                await chrome.storage.local.set({ [configKey]: currentConfig });
            }
        }
        await refreshContext({ showToast: false });
    };

    screens.chipsContainer.appendChild(ptChip);

    // 2. Handle usingFullPage State
    if (usingFullPage) {
        if (elements && elements.length > 0) {
            const warningBtn = document.createElement('button');
            warningBtn.type = 'button';
            warningBtn.className = 'context-chip context-chip-warning';
            warningBtn.innerText = 'Context elements found (but using full page)';
            warningBtn.title = 'Click to switch to Context Elements';
            warningBtn.onclick = () => {
                const fpChip = document.querySelector('.context-chip.full-page-chip');
                if (fpChip) fpChip.click();
            };
            screens.chipsContainer.appendChild(warningBtn);
        }
        return;
    }

    // 3. Handle Context Elements State
    if (!elements || elements.length === 0) {
        const noEl = document.createElement('span');
        noEl.className = 'context-chip transparent-chip';

        // Differentiate: Configured but not found VS Not configured
        const hasConfiguredElements = currentConfig && currentConfig.contextElements && currentConfig.contextElements.length > 0;

        noEl.innerText = hasConfiguredElements
            ? 'No context elements detected'
            : 'No context elements configured';

        screens.chipsContainer.appendChild(noEl);
        return;
    }

    elements.forEach(el => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'context-chip'; // Added class for styling
        chip.innerText = el.name;
        chip.title = 'Click to copy';


        // Initialize click handler for copy
        chip.style.cursor = 'pointer';
        chip.onclick = async () => {
            try {
                await navigator.clipboard.writeText(el.content);
                showToast('Copied');
                focusChatInput();
            } catch (err) {
                showToast('Copy failed', 'error');
            }
        };

        // Find selector in currentConfig to enable highlighting
        if (currentConfig && currentConfig.contextElements) {
            const configItem = currentConfig.contextElements.find(c => c.name === el.name);
            if (configItem && configItem.selector) {
                chip.onmouseenter = () => highlightSelector(configItem.selector, true); // Hover: Highlight + Scroll
                chip.onclick = async () => {
                    // Click: Copy + Toast
                    try {
                        let text = el.content; // Fallback to cached
                        // Try to get fresh content
                        try {
                            const response = await chrome.tabs.sendMessage(currentTabId, {
                                action: 'GET_ELEMENT_TEXT',
                                selector: configItem.selector
                            });
                            if (response && response.text) {
                                text = response.text;
                                logDebug('Fetched fresh content for copy', text.substring(0, 20) + '...');
                            }
                        } catch (e) {
                            logDebug('Failed to fetch fresh content, using cached', e);
                        }

                        await navigator.clipboard.writeText(text);
                        showToast('Copied');
                        focusChatInput();
                    } catch (err) {
                        showToast('Copy failed', 'error');
                    }
                };
                chip.onmouseleave = () => clearHighlight();
            }
        }

        screens.chipsContainer.appendChild(chip);
    });
}

// Clear Chat Helper
async function clearChat(notify = true) {
    if (!currentConfig) return;

    const systemMsg = chatHistory.find(m => m.role === 'system');
    chatHistory = systemMsg ? [systemMsg] : [];
    if (tabState[currentTabId]) tabState[currentTabId].history = chatHistory;

    screens.chatHistory.innerHTML = '';

    const greeting = (currentConfig.initialMsg !== undefined && currentConfig.initialMsg !== '')
        ? currentConfig.initialMsg
        : (currentConfig.initialMsg === '' ? null : "How can I help you?");

    if (greeting && currentHostname !== 'internal-page') {
        const clearedObj = { role: 'assistant', content: greeting };
        chatHistory.push(clearedObj);
        appendMessage('ai', greeting, true, clearedObj);
    }

    if (notify) showToast('Chat history cleared');
}

// Ctrl+Enter
document.getElementById('chat-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        document.getElementById('send-btn').click();
    }
});

function appendMessage(role, content, showActions = true, historyItem = null) {
    const wrapper = document.createElement('div');
    wrapper.className = `message-wrapper ${role}`;

    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${role}`;

    if (role === 'ai') {
        let htmlContent = DOMPurify.sanitize(marked.parse(content));

        // Spacing Paragraphs Injection
        if (currentConfig && currentConfig.spacingParagraphs) {
            // Inject a spacer paragraph after each paragraph (except for the last one)
            htmlContent = htmlContent.replace(/<\/p>\s*</g, '</p><p class="spacer">&nbsp;</p><');
            messageDiv.classList.add('spacing-paragraphs');
        } else {
            messageDiv.classList.add('no-spacing-paragraphs');
        }

        messageDiv.innerHTML = htmlContent;
    } else {
        messageDiv.innerText = content;
    }

    wrapper.appendChild(messageDiv);

    if (showActions || role === 'user' || role === 'ai') {
        const actions = document.createElement('div');
        actions.className = 'message-actions';

        const addBtn = (text, onClick, title = '') => {
            const btn = document.createElement('button');
            btn.className = 'action-btn';
            btn.innerText = text;
            if (title) btn.title = title;
            btn.addEventListener('click', onClick);
            actions.appendChild(btn);
        };

        if (role === 'ai' && showActions) {
            // Copy (Rich Text)
            addBtn('Copy', async () => {
                try {
                    const htmlBlob = new Blob([messageDiv.innerHTML], { type: 'text/html' });
                    const textBlob = new Blob([messageDiv.innerText], { type: 'text/plain' });
                    const data = [new ClipboardItem({ 'text/html': htmlBlob, 'text/plain': textBlob })];
                    await navigator.clipboard.write(data);
                    showToast('Copied to clipboard');
                    focusChatInput();
                } catch (err) {
                    console.error('Failed to copy: ', err);
                    showToast('Copy failed', 'error');
                }
            }, 'Copy Rendered Content');

            // Copy HTML
            addBtn('HTML', () => {
                const htmlContent = messageDiv.innerHTML;
                navigator.clipboard.writeText(htmlContent);
                showToast('HTML copied');
                focusChatInput();
            }, 'Copy HTML Source');

            // Copy Markdown
            addBtn('MD', () => {
                navigator.clipboard.writeText(content);
                showToast('Markdown copied');
                focusChatInput();
            }, 'Copy Markdown Source');

            // Copy Plain Text
            addBtn('Text', () => {
                const plainText = messageDiv.innerText.replace(/\n\s\n/g, '');
                navigator.clipboard.writeText(plainText);
                showToast('Text copied');
                focusChatInput();
            }, 'Copy Plain Text');
        }

        // Delete Button
        // Actions: Undo (User) or Delete (Others)
        if (showActions) {
            if (role === 'user') {
                // Copy Button
                addBtn('Copy', async () => {
                    try {
                        await navigator.clipboard.writeText(content);
                        showToast('Copied to clipboard');
                        focusChatInput();
                    } catch (err) {
                        console.error('Failed to copy: ', err);
                        showToast('Copy failed', 'error');
                    }
                }, 'Copy Raw Text');

                // Undo Button
                addBtn('Undo', () => {
                    // 1. Copy text to input
                    const chatInput = document.getElementById('chat-input');
                    if (chatInput) chatInput.value = content;
                    focusChatInput();

                    // 2. Remove this message and all subsequent messages from history
                    if (historyItem) {
                        const idx = chatHistory.indexOf(historyItem);
                        if (idx > -1) {
                            // Remove from idx to end
                            chatHistory.splice(idx);
                        }
                    }

                    // 3. Re-render chat (easiest way to sync UI with truncated history)
                    // But we don't have a full re-render function exposed easily without clearing.
                    // Instead, we can just remove this wrapper and all following siblings?
                    // Yes, that's cleaner than full re-render.

                    // Remove current wrapper
                    let next = wrapper.nextElementSibling;
                    while (next) {
                        const toRemove = next;
                        next = next.nextElementSibling;
                        toRemove.remove();
                    }
                    wrapper.remove();

                    // Also ensure tab state is updated
                    if (tabState[currentTabId]) tabState[currentTabId].history = chatHistory;

                }, 'Undo and Edit');

                // Delete Button
                addBtn('🗑️', () => {
                    wrapper.remove();
                    if (historyItem) {
                        const idx = chatHistory.indexOf(historyItem);
                        if (idx > -1) chatHistory.splice(idx, 1);
                        if (tabState[currentTabId]) tabState[currentTabId].history = chatHistory;
                    }
                }, 'Delete Message');

            } else if (role !== 'error') {
                // Standard Delete for AI / System / Error messages (if actionable)
                addBtn('🗑️', () => {
                    wrapper.remove();
                    if (historyItem) {
                        const idx = chatHistory.indexOf(historyItem);
                        if (idx > -1) chatHistory.splice(idx, 1);
                        if (tabState[currentTabId]) tabState[currentTabId].history = chatHistory;
                    }
                }, 'Delete Message');
            }
        }

        if (actions.hasChildNodes()) wrapper.appendChild(actions);
    }

    screens.chatHistory.appendChild(wrapper);
    screens.chatHistory.scrollTop = screens.chatHistory.scrollHeight;
}

document.getElementById('send-btn').addEventListener('click', async () => {
    // If recording, stop and wait for transcription first
    if (isRecording) {
        await stopRecordingAndTranscribe();
    }

    const input = document.getElementById('chat-input');
    const sendBtn = document.getElementById('send-btn');
    const msg = input.value.trim();
    if (!msg || input.disabled) return;

    // Capture state for this request
    const activeTabId = currentTabId;

    // JIT Context Refresh: Ensure we have the latest page content before sending
    if (tabState[activeTabId] && tabState[activeTabId].config) {
        await refreshContext({ showToast: false });
    }

    const activeHistory = chatHistory; // Reference to the array (now updated with fresh system prompt)

    const userMsgObj = { role: 'user', content: msg };

    // 1. Update State
    activeHistory.push(userMsgObj);
    if (tabState[activeTabId]) {
        tabState[activeTabId].isGenerating = true;
    }

    // 2. Update UI (Immediate)
    if (activeTabId === currentTabId) {
        appendMessage('user', msg, true, userMsgObj);
        input.value = '';
        input.style.height = '';

        // Disable controls
        input.disabled = true;
        sendBtn.disabled = true;
        sendBtn.innerText = '...';

        // Show Loading (Ephemeral)
        const loadingDiv = document.createElement('div');
        loadingDiv.id = 'loading-indicator'; // Add ID for easy removal
        loadingDiv.className = 'message ai';
        loadingDiv.innerText = 'Thinking...';
        screens.chatHistory.appendChild(loadingDiv);
        screens.chatHistory.scrollTop = screens.chatHistory.scrollHeight;
    }

    // 3. Call LLM
    try {
        const response = await callLLM(activeHistory);

        // Handle Success
        const aiMsgObj = { role: 'assistant', content: response };
        activeHistory.push(aiMsgObj);

        if (tabState[activeTabId]) {
            tabState[activeTabId].isGenerating = false;
        }

        // Update UI if still active
        if (currentTabId === activeTabId) {
            const loadingDiv = document.getElementById('loading-indicator');
            if (loadingDiv) loadingDiv.remove();

            appendMessage('ai', response, true, aiMsgObj);

            input.disabled = false;
            sendBtn.disabled = false;
            sendBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <line x1="22" y1="2" x2="11" y2="13"></line>
  <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
</svg>`;
            input.focus();
        }

    } catch (e) {
        console.error(e);

        if (tabState[activeTabId]) {
            tabState[activeTabId].isGenerating = false;
        }

        if (currentTabId === activeTabId) {
            const loadingDiv = document.getElementById('loading-indicator');
            if (loadingDiv) loadingDiv.remove();

            appendMessage('ai', `Error: ${e.message}. Please check your API keys.`, false);

            input.disabled = false;
            sendBtn.disabled = false;
            sendBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <line x1="22" y1="2" x2="11" y2="13"></line>
  <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
</svg>`;
            input.focus();
        }
    }
});


// --- Voice Input Logic ---
const micBtn = document.getElementById('mic-btn');
let recognition = null;
let isRecording = false;



// --- Voice Input Logic ---
// --- Voice Input Logic ---
function initVoiceInput() {
    if ('webkitSpeechRecognition' in window) {
        recognition = new webkitSpeechRecognition();
        recognition.continuous = false;
        recognition.interimResults = false;
        recognition.lang = apiKeys.voice_lang || 'en-US';

        recognition.onstart = () => {
            isRecording = true;
            if (micBtn) micBtn.classList.add('recording');
            if (micBtn) micBtn.title = 'Listening...';
            showToast('Recording (auto stop)');
        };
        recognition.onend = () => {
            isRecording = false;
            if (micBtn) micBtn.classList.remove('recording');
            if (micBtn) micBtn.title = 'Voice Input';
            // Resolve promise if we were waiting for it
            if (voiceResultResolver) {
                voiceResultResolver(true);
                voiceResultResolver = null;
            }
        };
        recognition.onresult = (event) => {
            const transcript = Array.from(event.results).map(r => r[0].transcript).join('');
            insertTextToChat(transcript);
            // We don't verify focus here, logic continues in onend
        };
        recognition.onerror = (event) => {
            console.error('Speech recognition error', event.error);
            isRecording = false;
            if (micBtn) micBtn.classList.remove('recording');
            if (micBtn) micBtn.title = 'Voice Input';
            if (voiceResultResolver) {
                voiceResultResolver(false);
                voiceResultResolver = null;
            }

            if (event.error === 'not-allowed') {
                showToast('Microphone access needed.', 'error');
                chrome.tabs.create({ url: chrome.runtime.getURL('src/permissions/index.html') });
            } else if (event.error !== 'no-speech') {
                showToast(`Voice Error: ${event.error}`, 'error');
            }
        };
    }
}

// Helper to insert text
function insertTextToChat(text) {
    const chatInput = document.getElementById('chat-input');
    if (!chatInput) return;
    if (chatInput.value.length > 0 && !chatInput.value.endsWith(' ')) {
        chatInput.value += ' ';
    }
    chatInput.value += text;
    applyAutoExpand(chatInput);
    chatInput.scrollTop = chatInput.scrollHeight;
}

// MediaRecorder State
let mediaRecorder = null;
let currentMediaStream = null; // Track stream separately to avoid MediaRecorder read-only error
let audioChunks = [];
let voiceResultResolver = null; // Global resolver for stop-and-send

// Shared Handler for MediaRecorder Stop
async function handleMediaRecorderStop() {
    const provider = apiKeys.voice_provider;
    isRecording = false; // Ensure state is synced
    micBtn.classList.remove('recording');

    if (audioChunks.length === 0) {
        showToast('No audio detected', 'error');
        micBtn.title = 'Voice Input';
        if (voiceResultResolver) {
            voiceResultResolver(false);
            voiceResultResolver = null;
        }
        return;
    }

    micBtn.classList.add('processing');
    const chatInput = document.getElementById('chat-input');
    if (chatInput) chatInput.disabled = true;

    try {
        const blob = new Blob(audioChunks, { type: 'audio/webm' });
        if (blob.size === 0) throw new Error('Audio recording is empty');

        let key = (provider === 'openai') ? apiKeys.openai : apiKeys.gemini;
        if (!key) throw new Error(`${provider} API Key is missing. Check settings.`);

        const text = await transcribeAudio(blob, provider, key);
        insertTextToChat(text);
        // focusChatInput(); // Don't focus immediately if we are about to send? 
        // Actually safe send will handle focus or sending.
    } catch (err) {
        console.error(err);
        showToast(`Transcription Failed: ${err.message}`, 'error');
    } finally {
        micBtn.classList.remove('processing');
        micBtn.title = 'Voice Input';
        if (chatInput) {
            chatInput.disabled = false;
            chatInput.focus();
        }
        if (voiceResultResolver) {
            voiceResultResolver(true);
            voiceResultResolver = null;
        }
    }
}

// Programmatic Stop & Wait
async function stopRecordingAndTranscribe() {
    if (!isRecording) return Promise.resolve(false);

    return new Promise((resolve) => {
        voiceResultResolver = resolve;

        const provider = apiKeys.voice_provider;
        if (provider === 'webkit' && recognition) {
            recognition.stop();
        } else if (mediaRecorder && mediaRecorder.state !== 'inactive') {
            mediaRecorder.stop();
            // Stop tracks
            if (currentMediaStream) {
                currentMediaStream.getTracks().forEach(track => track.stop());
                currentMediaStream = null;
            }
        } else {
            // Fallback
            resolve(false);
            voiceResultResolver = null;
        }
    });
}


if (micBtn) {
    micBtn.addEventListener('click', async () => {
        const provider = apiKeys.voice_provider;

        // --- WebKit Flow ---
        if (provider === 'webkit') {
            if (!recognition) {
                if ('webkitSpeechRecognition' in window) initVoiceInput();
                if (!recognition) {
                    showToast('Web Speech API not supported.', 'error');
                    return;
                }
            }
            if (isRecording) recognition.stop();
            else {
                try { recognition.start(); }
                catch (e) { showToast('Could not start voice input.'); }
            }
            return;
        }

        // --- AI Provider Flow ---
        if (isRecording) {
            // Stop Recording
            if (mediaRecorder && mediaRecorder.state !== 'inactive') {
                mediaRecorder.stop();
                // Tracks stopped in onstop usually, but good practice to stop stream here too if needed.
                // handleMediaRecorderStop is called via onstop event.
                if (currentMediaStream) {
                    currentMediaStream.getTracks().forEach(track => track.stop());
                    currentMediaStream = null;
                }
            }
            isRecording = false;
        } else {
            // Start Recording
            try {
                const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                currentMediaStream = stream;
                mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
                // Do not attach stream to recorder to avoid TypeError
                audioChunks = [];

                mediaRecorder.ondataavailable = (e) => {
                    if (e.data.size > 0) audioChunks.push(e.data);
                };

                mediaRecorder.onstop = handleMediaRecorderStop;

                mediaRecorder.start();
                isRecording = true;
                micBtn.classList.add('recording');
                micBtn.title = 'Recording...';
                showToast('Recording (enter/click to stop)');

            } catch (err) {
                console.error('Mic Error', err);
                if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
                    showToast('Microphone access needed.', 'error');
                    chrome.tabs.create({ url: chrome.runtime.getURL('src/permissions/index.html') });
                } else {
                    showToast('Could not access microphone.', 'error');
                }
            }
        }
    });
}
// Initialize WebKit if available (default)
if ('webkitSpeechRecognition' in window) {
    initVoiceInput();
}

// --- LLM API Integration ---
async function callLLM(messages) {
    logDebug('LLM Request', messages, 'ai');
    const provider = apiKeys.provider || 'gemini';
    const model = apiKeys.preferred;

    let response;
    if (provider === 'openai') {
        if (!apiKeys.openai) throw new Error("OpenAI API Key missing");
        response = await callOpenAI(messages, model);
    } else {
        if (!apiKeys.gemini) throw new Error("Gemini API Key missing");
        // Check for OpenAI models selected under Gemini platform error state?
        // User could technically input "gpt-4" while platform is gemini.
        // We trust the provider setting. Gemini might throw error if model not found.
        response = await callGemini(messages, model);
    }
    logDebug('LLM Response', response, 'ai');
    return response;
}

async function callOpenAI(messages, model) {
    const payload = {
        model: model,
        messages: messages
    };

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKeys.openai}`
        },
        body: JSON.stringify(payload)
    });

    const data = await res.json();
    if (data.error) throw new Error(data.error.message);
    return data.choices[0].message.content;
}

async function callGemini(messages, model) {
    const geminiMessages = [];

    for (const m of messages) {
        if (m.role === 'system') {
            // Skip
        } else if (m.role === 'user') {
            geminiMessages.push({ role: 'user', parts: [{ text: m.content }] });
        } else if (m.role === 'assistant') {
            geminiMessages.push({ role: 'model', parts: [{ text: m.content }] });
        }
    }

    const body = {
        contents: geminiMessages,
    };

    const systemMsg = messages.find(m => m.role === 'system');
    if (systemMsg) {
        body.systemInstruction = { parts: [{ text: systemMsg.content }] };
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKeys.gemini}`;

    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });

    const data = await res.json();
    if (data.error) throw new Error(data.error.message);

    if (data.candidates && data.candidates[0] && data.candidates[0].content) {
        return data.candidates[0].content.parts[0].text;
    } else {
        console.error('Gemini Unexpected response:', data);
        throw new Error('Unexpected response format from Gemini');
    }
}

// Start
init();

// --- State Management & Dirty Checking ---

function deepEqual(obj1, obj2) {
    if (obj1 === obj2) return true;
    if (obj1 == null || obj2 == null) return false;
    if (typeof obj1 !== 'object' || typeof obj2 !== 'object') return false;

    const keys1 = Object.keys(obj1);
    const keys2 = Object.keys(obj2);

    if (keys1.length !== keys2.length) return false;

    for (let key of keys1) {
        if (!keys2.includes(key) || !deepEqual(obj1[key], obj2[key])) {
            return false;
        }
    }
    return true;
}

function subsetEqual(fullObj, subsetObj) {
    if (fullObj === subsetObj) return true;
    if (fullObj == null || subsetObj == null || typeof fullObj !== 'object' || typeof subsetObj !== 'object') {
        return fullObj === subsetObj;
    }

    const keys = Object.keys(subsetObj);
    for (let key of keys) {
        if (!deepEqual(fullObj[key], subsetObj[key])) return false;
    }
    return true;
}

function getSettingsFormState() {
    let model;
    const customInput = document.getElementById('custom-model-input');
    if (!customInput.classList.contains('hidden')) {
        model = customInput.value.trim();
    } else {
        model = document.getElementById('model-select').value;
    }

    return {
        openai_key: document.getElementById('openai-key').value.trim(),
        gemini_key: document.getElementById('gemini-key').value.trim(),
        preferred_model: model,
        preferred_provider: document.getElementById('platform-select').value,
        voice_lang: document.getElementById('voice-lang-select').value,
        voice_provider: document.getElementById('voice-provider-select').value,
        default_system_prompt: document.getElementById('default-system-prompt').value.trim(),
        default_initial_msg: document.getElementById('default-initial-msg').value.trim(),
        ui_scale: parseFloat(document.getElementById('ui-scale-input') ? document.getElementById('ui-scale-input').value : 1.0),
        debug_ui: document.getElementById('debug-ui-enabled').checked,
        debug_ai: document.getElementById('debug-ai-enabled').checked
    };
}

function getHostSettingsFormState() {
    // Gather context elements
    const ctxElements = [];
    document.querySelectorAll('#context-list .context-item').forEach(item => {
        const name = item.querySelector('.ctx-name').value.trim();
        const selector = item.querySelector('.ctx-selector').value.trim();
        // Even empty rows count towards state so we detect if user added a row and didn't save
        if (name || selector) {
            ctxElements.push({ name, selector });
        }
    });

    // Gather skills
    const skills = [];
    document.querySelectorAll('#skills-list .skill-item').forEach(item => {
        const name = item.querySelector('.skill-name').value.trim();
        const content = item.querySelector('.skill-content').value.trim();
        const enabled = item.querySelector('.skill-enabled').checked;
        if (name || content) { // Relaxed check: if they typed *anything* it counts
            skills.push({ name, content, enabled });
        }
    });

    return {
        contextElements: ctxElements,
        skills: skills,
        systemPrompt: document.getElementById('edit-system-prompt').value.trim(),
        initialMsg: document.getElementById('edit-initial-msg').value.trim(),
        spacingParagraphs: document.getElementById('edit-spacing-paragraphs').checked,
        includePageTitle: document.getElementById('include-page-title').checked,
        includePageUrl: document.getElementById('include-page-url').checked,
        useFullPageContext: document.getElementById('use-full-page-context').checked
    };
}

function initScrollButton() {
    const scrollBtn = document.getElementById('scroll-to-bottom-btn');
    const chatHistory = screens.chatHistory;

    if (!scrollBtn || !chatHistory) return;

    // Toggle button visibility based on scroll position
    const toggleButton = () => {
        const threshold = 50; // Show if scrolled up more than 50px from bottom
        const distanceToBottom = chatHistory.scrollHeight - chatHistory.scrollTop - chatHistory.clientHeight;

        // Use a small buffer (e.g. 1px) for floating point rendering differences
        if (distanceToBottom > threshold) {
            scrollBtn.classList.add('visible');
        } else {
            scrollBtn.classList.remove('visible');
        }
    };

    // Scroll listener
    chatHistory.addEventListener('scroll', toggleButton);

    // Robustness: Observer content changes (new messages)
    const observer = new MutationObserver(toggleButton);
    observer.observe(chatHistory, { childList: true, subtree: true });

    // Click listener
    scrollBtn.addEventListener('click', () => {
        chatHistory.scrollTo({
            top: chatHistory.scrollHeight,
            behavior: 'smooth'
        });
        focusChatInput();
    });

    // Initial check
    setTimeout(toggleButton, 100); // Small delay to allow layout to settle
}

initScrollButton();

// ============================================================================
// 1. UTILITIES & CONFIGURATION
// ============================================================================

const IGNORE_CLASSES = [
    'active', 'selected', 'hover', 'focus', 'visited', 'disabled', 'opened', 'closed',
    'flex', 'grid', 'row', 'col', 'container', 'wrapper', 'content', 'main',
    'desktop', 'mobile', 'tablet', 'show', 'hide', 'visible', 'hidden', 'input-active',
    'clearfix', 'center', 'left', 'right', 'text-center', 'transition', 'animate'
];

function isVisible(element) {
    if (!element) return false;
    if (element.checkVisibility) {
        return element.checkVisibility({
            checkOpacity: true,
            checkVisibilityCSS: true
        });
    }
    const style = window.getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
}

function sanitizeTableCell(text) {
    if (!text) return '';
    return text.trim()
        .replace(/\|/g, '\\|')
        .replace(/(\r\n|\n|\r)+/g, '<br>');
}

function cleanupMarkdown(text) {
    if (!text) return '';
    let clean = text;
    clean = clean.replace(/ +\n/g, '\n');
    clean = clean.replace(/\n +/g, '\n');
    clean = clean.replace(/\n{3,}/g, '\n\n');
    return clean.trim();
}

// ============================================================================
// 2. HTML TO MARKDOWN CONVERTER (CORE)
// ============================================================================

function htmlToMarkdown(node, options = { ignoreVisibility: false }) {
    if (!node) return '';
    const tag = node.tagName ? node.tagName.toLowerCase() : '';

    // --- TEXT NODES ---
    if (node.nodeType === Node.TEXT_NODE) {
        if (node.parentNode && node.parentNode.tagName.toLowerCase() === 'pre') {
            return node.textContent;
        }
        return node.textContent.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ');
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    // --- VISIBILITY CHECK ---
    if (!options.ignoreVisibility && !isVisible(node)) return '';

    // --- IGNORE NOISY TAGS ---
    if (['script', 'style', 'noscript', 'object', 'embed', 'applet', 'button'].includes(tag)) {
        return '';
    }

    // --- SPECIAL HANDLERS ---

    // SVG Icons
    if (tag === 'svg') {
        const title = node.querySelector('title');
        if (title && title.textContent) {
            return ` [Icon: ${title.textContent.trim()}] `;
        }
        return '';
    }

    // Images (FIXED: Allow images without alt)
    if (tag === 'img') {
        let alt = node.getAttribute('alt');
        const src = node.src || node.getAttribute('src');

        if (!src) return '';

        // Fallback for missing alt to ensure image is rendered
        if (!alt && alt !== '') {
            alt = node.getAttribute('title') || '';
            // If strictly needed for layout, we can use 'Image' or keep it empty ''
        }

        return `![${alt}](${src}) `;
    }

    // Inputs
    if (tag === 'input') {
        const type = node.getAttribute('type') || 'text';
        if (type === 'checkbox') return node.checked ? ' [x] ' : ' [&nbsp;] ';
        if (type === 'radio') return node.checked ? ' (x) ' : ' [&nbsp;] ';
    }

    if (['input', 'textarea', 'select'].includes(tag)) {
        let val = '';
        if (tag === 'select') val = node.options[node.selectedIndex]?.innerText?.trim() || '';
        else val = node.value?.trim() || '';
        if (val && node.type !== 'checkbox' && node.type !== 'radio') return `_[${val}]_`;
        return '';
    }

    // Code Blocks
    if (tag === 'pre') return `\n\`\`\`\n${node.textContent.trim()}\n\`\`\`\n`;
    if (tag === 'code') {
        if (node.parentElement && node.parentElement.tagName.toLowerCase() === 'pre') return '';
        return ` \`${node.textContent.trim()}\` `;
    }

    // --- ROBUST TABLE HANDLING ---
    if (tag === 'table') {
        let tableMd = '\n\n';
        const rows = Array.from(node.querySelectorAll('tr'));

        if (rows.length === 0) return '';

        rows.forEach((row, rowIndex) => {
            const cells = Array.from(row.querySelectorAll('th, td'));
            const rowContent = [];

            cells.forEach(cell => {
                let cellMd = '';
                cell.childNodes.forEach(child => {
                    cellMd += htmlToMarkdown(child, { ignoreVisibility: true });
                });

                const content = sanitizeTableCell(cellMd);
                const colspan = parseInt(cell.getAttribute('colspan') || '1', 10);

                rowContent.push(content);
                for (let i = 1; i < colspan; i++) {
                    rowContent.push('');
                }
            });

            tableMd += '| ' + rowContent.join(' | ') + ' |\n';

            if (rowIndex === 0) {
                const separator = '| ' + rowContent.map(() => '---').join(' | ') + ' |\n';
                tableMd += separator;
            }
        });
        return tableMd + '\n\n';
    }

    if (['tr', 'td', 'th', 'tbody', 'thead', 'tfoot'].includes(tag)) return '';

    // Links
    if (tag === 'a') {
        const href = node.href || node.getAttribute('href');
        let text = '';
        node.childNodes.forEach(child => text += htmlToMarkdown(child, options));
        text = text.trim();

        if (!text) text = node.getAttribute('aria-label') || 'Link';

        // If the link text is an image markdown (starts with ![), remove extra spaces
        if (text.startsWith('![')) {
            if (href && !href.startsWith('javascript:') && !href.startsWith('#')) {
                return `[${text}](${href})`;
            }
            return text;
        }

        if (href && !href.startsWith('javascript:') && !href.startsWith('#')) {
            return `[${text}](${href}) `;
        }
        return ` ${text} `;
    }

    // --- RECURSION ---
    let childMarkdown = '';
    const style = tag === 'div' ? window.getComputedStyle(node) : null;
    const isInlineDiv = style && (['inline', 'inline-block'].includes(style.display) || style.whiteSpace === 'nowrap');

    if (!isInlineDiv && ['h1', 'h2', 'h3', 'h4', 'p', 'div', 'ul', 'ol', 'li', 'blockquote', 'section', 'article'].includes(tag)) {
        childMarkdown += '\n';
    }

    node.childNodes.forEach(child => {
        childMarkdown += htmlToMarkdown(child, options);
    });

    childMarkdown = childMarkdown.replace(/ +/g, ' ');

    const ariaLabel = node.getAttribute('aria-label');
    if (ariaLabel && (ariaLabel === 'Mensagem citada' || ariaLabel === 'Quoted message')) {
        return `Quoting ${childMarkdown.trim().split('\n').join('\n> ')}\n\n`;
    }

    if (childMarkdown.trim() === "") return "";

    switch (tag) {
        case 'h1': return `\n# ${childMarkdown.trim()}\n`;
        case 'h2': return `\n## ${childMarkdown.trim()}\n`;
        case 'h3': return `\n### ${childMarkdown.trim()}\n`;
        case 'p': return `\n${childMarkdown.trim()}\n`;
        case 'ul':
        case 'ol': return `\n${childMarkdown}\n`;
        case 'li': return `- ${childMarkdown.trim()}\n`;
        case 'blockquote': return `\n> ${childMarkdown.trim().split('\n').join('\n> ')}\n`;
        case 'b':
        case 'strong': return ` **${childMarkdown.trim()}** `;
        case 'i':
        case 'em': return ` *${childMarkdown.trim()}* `;
        case 'br': return '\n';
        case 'hr': return '\n---\n';
        case 'iframe': return `\n> [Embedded Content: ${node.title || 'Iframe'}]\n`;
        case 'div':
            if (isInlineDiv) return ` ${childMarkdown.trim()} `;
            return `\n${childMarkdown}\n`;
        case 'section':
        case 'article': return `\n${childMarkdown}\n`;
        default: return childMarkdown;
    }
}

function extractEffectiveText(element) {
    if (!element) return '';
    return cleanupMarkdown(htmlToMarkdown(element));
}

// ============================================================================
// 3. SELECTOR GENERATOR
// ============================================================================

function generateSelector(element) {
    if (!element) return '';
    if (element.id) {
        const idSel = `#${CSS.escape(element.id)}`;
        if (document.querySelectorAll(idSel).length === 1) return idSel;
    }
    if (element.name && ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(element.tagName)) {
        const nameSel = `${element.tagName.toLowerCase()}[name="${CSS.escape(element.name)}"]`;
        if (document.querySelectorAll(nameSel).length === 1) return nameSel;
    }
    if (element.className && typeof element.className === 'string') {
        const classes = element.className.split(/\s+/).filter(c => c && !IGNORE_CLASSES.includes(c));
        for (const c of classes) {
            const classSel = `.${CSS.escape(c)}`;
            if (document.querySelectorAll(classSel).length === 1) return classSel;
        }
    }

    const path = [];
    let current = element;
    while (current && current.nodeType === Node.ELEMENT_NODE) {
        let selector = current.tagName.toLowerCase();
        if (current.id) {
            selector = `#${CSS.escape(current.id)}`;
        } else if (current.className && typeof current.className === 'string') {
            const classes = current.className.split(/\s+/).filter(c => c && !IGNORE_CLASSES.includes(c));
            if (classes.length > 0) selector += `.${CSS.escape(classes[0])}`;
        }
        const parent = current.parentElement;
        if (parent) {
            const siblings = Array.from(parent.children);
            const matches = siblings.filter(sib => sib.matches(selector));
            if (matches.length > 1) {
                const tagName = current.tagName.toLowerCase();
                let index = 1;
                let sib = current;
                while (sib.previousElementSibling) {
                    if (sib.previousElementSibling.tagName.toLowerCase() === tagName) index++;
                    sib = sib.previousElementSibling;
                }
                if (selector.startsWith('.')) selector = `${tagName}:nth-of-type(${index})${selector}`;
                else if (!selector.startsWith('#')) selector += `:nth-of-type(${index})`;
            }
        }
        path.unshift(selector);
        const fullSel = path.join(' > ');
        const isUnique = document.querySelectorAll(fullSel).length === 1;
        if (isUnique && (selector.startsWith('#') || selector.includes('.') || current.tagName.toLowerCase() === 'body')) return fullSel;
        current = current.parentElement;
        if (current && current.tagName.toLowerCase() === 'html') break;
    }
    return path.join(' > ');
}

// ============================================================================
// 4. ELEMENT PICKER
// ============================================================================

let pickerOverlay = null;
let activeElement = null;
let isPicking = false;
let currentPickerResolver = null;
let rafId = null;

function cleanupPicker() {
    if (currentPickerResolver) { currentPickerResolver(null); currentPickerResolver = null; }
    if (pickerOverlay) { pickerOverlay.remove(); pickerOverlay = null; }
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    activeElement = null;
    isPicking = false;
    document.body.classList.remove('sideops-picker-active');
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('click', onMouseClick, true);
}

function onMouseMove(e) {
    if (!isPicking) return;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
        const target = document.elementFromPoint(e.clientX, e.clientY);
        if (target && target !== activeElement && target !== pickerOverlay) {
            activeElement = target;
            highlightElement(target);
        }
        rafId = null;
    });
}

function onMouseClick(e) {
    if (!isPicking) return;
    e.preventDefault();
    e.stopPropagation();
    if (activeElement && currentPickerResolver) {
        const selector = generateSelector(activeElement);
        currentPickerResolver(selector);
        cleanupPicker();
    }
}

function highlightElement(element, shouldScroll = false) {
    if (!pickerOverlay) {
        pickerOverlay = document.createElement('div');
        pickerOverlay.className = 'sideops-picker-overlay';
        document.body.appendChild(pickerOverlay);
    }
    if (shouldScroll) element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const rect = element.getBoundingClientRect();
    Object.assign(pickerOverlay.style, {
        top: `${rect.top}px`, left: `${rect.left}px`,
        width: `${rect.width}px`, height: `${rect.height}px`
    });
}

async function startPicker() {
    cleanupPicker();
    isPicking = true;
    document.body.classList.add('sideops-picker-active');
    return new Promise(resolve => {
        currentPickerResolver = resolve;
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('click', onMouseClick, true);
    });
}

// ============================================================================
// 5. PAGE CONTEXT AGGREGATOR
// ============================================================================

function getPageMetadata() {
    const title = document.title;
    let description = '';
    let keywords = '';
    const descMeta = document.querySelector('meta[name="description"]');
    if (descMeta) description = descMeta.content;
    const keyMeta = document.querySelector('meta[name="keywords"]');
    if (keyMeta) keywords = keyMeta.content;
    return `---
Title: ${title}
Description: ${description}
Keywords: ${keywords}
URL: ${window.location.href}
Date: ${new Date().toISOString()}
---\n\n`;
}

function getAggregatedPageContent() {
    let content = getPageMetadata();
    content += htmlToMarkdown(document.body);
    const frames = document.querySelectorAll('iframe, frame');
    frames.forEach((frame, index) => {
        if (!isVisible(frame)) return;
        try {
            const doc = frame.contentDocument;
            if (doc && doc.body) {
                const frameText = htmlToMarkdown(doc.body);
                if (frameText && frameText.trim().length > 0) {
                    content += `\n\n--- Frame (${frame.id || frame.name || index}) ---\n${frameText}`;
                }
            }
        } catch (e) { /* Cross-origin */ }
    });
    return cleanupMarkdown(content);
}

// ============================================================================
// 6. MESSAGING
// ============================================================================

let savedScrollPos = [];

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    switch (request.action) {
        case 'PING':
            sendResponse({ status: 'ok' }); break;
        case 'START_PICKER':
            startPicker().then(selector => sendResponse({ selector })); return true;
        case 'SAVE_SCROLL':
            savedScrollPos = [{ el: window, x: window.scrollX, y: window.scrollY }];
            document.querySelectorAll('*').forEach(el => {
                if (el.nodeType === 1 && (el.scrollTop > 0 || el.scrollLeft > 0)) {
                    savedScrollPos.push({ el: el, x: el.scrollLeft, y: el.scrollTop });
                }
            });
            sendResponse({ status: 'saved', count: savedScrollPos.length }); break;
        case 'RESTORE_SCROLL':
            let restored = 0;
            savedScrollPos.forEach(item => {
                try {
                    if (item.el === window) window.scrollTo(item.x, item.y);
                    else { item.el.scrollLeft = item.x; item.el.scrollTop = item.y; }
                    restored++;
                } catch (e) { }
            });
            sendResponse({ status: 'restored', count: restored }); break;
        case 'GET_CONTEXT':
            try {
                const config = request.config || {};
                const context = [];
                if (config.includePageTitle) context.push({ name: 'Page Title', content: document.title });
                if (config.includePageUrl) context.push({ name: 'Page URL', content: window.location.href });
                if (config.contextElements && Array.isArray(config.contextElements)) {
                    config.contextElements.forEach(item => {
                        if (!item.selector) return;
                        const el = document.querySelector(item.selector);
                        if (el) context.push({ name: item.name || 'Context', content: extractEffectiveText(el) });
                    });
                }
                const fullPageContent = config.useFullPageContext ? getAggregatedPageContent() : null;
                sendResponse({ contextElements: context, fullPageContent });
            } catch (err) { sendResponse({ error: err.message }); } break;
        case 'GET_ELEMENT_TEXT':
            const el = document.querySelector(request.selector);
            sendResponse({ text: el ? extractEffectiveText(el) : '' }); break;
        case 'HIGHLIGHT':
            const hEl = document.querySelector(request.selector);
            hEl ? (highlightElement(hEl, request.scroll), sendResponse({ status: 'ok' })) : sendResponse({ status: 'not-found' }); break;
        case 'CLEAR_HIGHLIGHT':
            cleanupPicker(); sendResponse({ status: 'ok' }); break;
    }
    return true;
});

console.log('[SideOps] Content Script Loaded');
'use strict';

/**
 * Shared Layout, Portfolio Data Loader & Cross-Page UI Controller
 * Keeps Navbar, Mobile Nav, Footer, Theme Toggle, Fine-Pointer Cursor, and
 * AI Portfolio Assistant in a single maintainable module without clobbering <head>.
 */
(function initSharedPortfolioShell() {
  const STUDIO_PREVIEW_KEY = 'portfolio-studio-preview-v1';

  // Resolve base prefix ("./" at root, "../" inside subfolder)
  const pathSegments = window.location.pathname.split('/').filter(Boolean);
  const inSubfolder =
    pathSegments.length >= 2 &&
    decodeURIComponent(pathSegments[pathSegments.length - 2]).toLowerCase() === 'project pages';
  const basePrefix = inSubfolder ? '../' : './';
  window.__PORTFOLIO_BASE__ = basePrefix;

  // Apply saved theme immediately to avoid flash
  const savedTheme = localStorage.getItem('portfolio-theme') || 'dark';
  document.documentElement.setAttribute('data-theme', savedTheme);

  window.resolveAssetUrl = function resolveAssetUrl(rawPath) {
    if (!rawPath) return '';
    const trimmed = String(rawPath).trim();
    if (/^(?:https?:|mailto:|tel:|viber:|data:|\/|#)/i.test(trimmed)) return trimmed;
    const clean = trimmed.replace(/^(?:\.\/)+/, '');
    return `${basePrefix}${clean}`
      .split('/')
      .map((part, idx) => (idx === 0 && (part === '.' || part === '..') ? part : encodeURI(decodeURI(part))))
      .join('/');
  };

  window.getStudioPreviewData = function getStudioPreviewData() {
    try {
      if (sessionStorage.getItem('portfolio-studio-unlocked') !== '1') return null;
      const raw = sessionStorage.getItem(STUDIO_PREVIEW_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };

  window.setStudioPreviewData = function setStudioPreviewData(data) {
    sessionStorage.setItem(STUDIO_PREVIEW_KEY, JSON.stringify(data));
  };

  window.clearStudioPreviewData = function clearStudioPreviewData() {
    sessionStorage.removeItem(STUDIO_PREVIEW_KEY);
  };

  let dataPromise = null;
  window.loadPortfolioData = function loadPortfolioData(forceFresh = false) {
    const preview = window.getStudioPreviewData();
    if (preview && !forceFresh) {
      return Promise.resolve(preview);
    }
    if (!dataPromise || forceFresh) {
      const url = `${basePrefix}data/portfolio-data.json`;
      dataPromise = fetch(url, { cache: forceFresh ? 'no-cache' : 'default' }).then(res => {
        if (!res.ok) throw new Error(`Failed to load portfolio-data.json (${res.status})`);
        return res.json();
      });
    }
    return dataPromise;
  };

  const pathname = window.location.pathname.toLowerCase();
  const isHomePage =
    !inSubfolder &&
    (pathname.endsWith('/') || pathname.endsWith('/index.html') || pathname === '');

  function sectionHref(hash) {
    return isHomePage ? hash : `${basePrefix}index.html${hash}`;
  }

  function buildHeaderHtml() {
    return `
      <header class="navbar" id="navbar">
        <a href="${sectionHref('#hero')}" class="nav-logo" aria-label="Marisa Camunggol Home">
          <span class="logo-bracket">[</span><span data-bind-brand>MARISA CAMUNGGOL</span><span class="logo-bracket">]</span>
        </a>
        <nav class="nav-links" aria-label="Primary navigation">
          <a href="${sectionHref('#about')}" class="nav-link">About</a>
          <a href="${sectionHref('#skills')}" class="nav-link">Skills</a>
          <a href="${sectionHref('#projects')}" class="nav-link">Projects</a>
          <a href="${sectionHref('#certifications')}" class="nav-link">Certifications</a>
          <a href="${sectionHref('#contact')}" class="nav-link">Contact</a>
          <a href="${basePrefix}resume.html" class="nav-link nav-link-resume">Resume</a>
        </nav>
        <div class="nav-actions">
          <button class="theme-toggle" id="themeToggle" type="button" aria-label="Switch to light theme" title="Toggle color theme">
            <svg class="toggle-icon sun" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="5"></circle>
              <line x1="12" y1="1" x2="12" y2="3"></line>
              <line x1="12" y1="21" x2="12" y2="23"></line>
              <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line>
              <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line>
              <line x1="1" y1="12" x2="3" y2="12"></line>
              <line x1="21" y1="12" x2="23" y2="12"></line>
              <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line>
              <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>
            </svg>
            <svg class="toggle-icon moon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
            </svg>
          </button>
          <button class="hamburger" id="hamburger" type="button" aria-label="Open navigation menu" aria-expanded="false" aria-controls="mobileNav">
            <span></span><span></span><span></span>
          </button>
        </div>
      </header>
    `;
  }

  function buildMobileNavHtml() {
    return `
      <nav class="mobile-nav" id="mobileNav" aria-label="Mobile navigation" aria-hidden="true">
        <a href="${sectionHref('#about')}" class="mobile-nav-link">About</a>
        <a href="${sectionHref('#skills')}" class="mobile-nav-link">Skills</a>
        <a href="${sectionHref('#projects')}" class="mobile-nav-link">Projects</a>
        <a href="${sectionHref('#certifications')}" class="mobile-nav-link">Certifications</a>
        <a href="${sectionHref('#contact')}" class="mobile-nav-link">Contact</a>
        <a href="${basePrefix}resume.html" class="mobile-nav-link mobile-nav-accent">Resume</a>
      </nav>
    `;
  }

  function buildFooterHtml() {
    const year = new Date().getFullYear();
    return `
      <footer class="footer">
        <div class="container footer-inner">
          <p>Designed &amp; built by <span class="accent" data-bind-display-name>Marisa Camunggol</span> &mdash; <span id="year">${year}</span></p>
          <div class="footer-links">
            <a href="${basePrefix}resume.html" class="footer-util-link">2-Page Resume</a>
            <a href="${basePrefix}privacy.html" class="footer-util-link">Privacy</a>
            <a href="#top" class="back-top" id="backTopLink">&uarr; Top</a>
          </div>
        </div>
      </footer>
    `;
  }

  function buildChatHtml() {
    return `
      <button class="chat-trigger" id="chatTrigger" type="button" aria-label="Open AI Portfolio Assistant" aria-expanded="false" aria-controls="chatWindow">
        <span class="chat-trigger-icon open-icon" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
          </svg>
        </span>
        <span class="chat-trigger-icon close-icon" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </span>
        <span class="chat-pulse" aria-hidden="true"></span>
      </button>

      <div class="chat-window glass" id="chatWindow" role="dialog" aria-modal="false" aria-label="AI Portfolio Assistant">
        <div class="chat-header">
          <div class="chat-header-info">
            <div class="chat-avatar" aria-hidden="true">
              <span>AI</span>
              <span class="chat-online-dot"></span>
            </div>
            <div>
              <p class="chat-name">Portfolio Assistant</p>
              <p class="chat-status">Powered by Gemini &middot; Online</p>
            </div>
          </div>
          <button class="chat-clear" id="chatClear" type="button" aria-label="Clear chat conversation" title="Clear chat">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <polyline points="3 6 5 6 21 6"/>
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
              <path d="M10 11v6M14 11v6"/>
              <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
            </svg>
          </button>
        </div>
        <div class="chat-messages" id="chatMessages" aria-live="polite">
          <div class="chat-msg bot">
            <div class="msg-bubble">
              Hi! Ask me anything about Marisa's engineering projects, AI &amp; automation workflows, FPGA hardware builds, or remote availability.
            </div>
            <span class="msg-time">Just now</span>
          </div>
          <div class="chat-suggestions" id="chatSuggestions">
            <button type="button" class="chip">What flagship projects has Marisa built?</button>
            <button type="button" class="chip">Tell me about her AI &amp; Computer Vision work</button>
            <button type="button" class="chip">What full-stack &amp; Cloudflare experience does she have?</button>
            <button type="button" class="chip">Tell me about her FPGA &amp; digital hardware projects</button>
            <button type="button" class="chip">Is she available for remote internships or roles?</button>
          </div>
        </div>
        <div class="chat-typing" id="chatTyping" aria-hidden="true">
          <span></span><span></span><span></span>
        </div>
        <div class="chat-input-area">
          <textarea class="chat-input" id="chatInput" placeholder="Ask about projects, stack, or availability..." rows="1" aria-label="Type a question for the AI assistant"></textarea>
          <button class="chat-send" id="chatSend" type="button" aria-label="Send message">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
              <line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>
            </svg>
          </button>
        </div>
      </div>
    `;
  }

  function mountShell() {
    if (document.body.dataset.noSharedShell === 'true') return;

    if (!document.getElementById('top')) {
      const topAnchor = document.createElement('div');
      topAnchor.id = 'top';
      document.body.prepend(topAnchor);
    }

    if (!document.querySelector('.skip-link')) {
      const skip = document.createElement('a');
      skip.href = '#mainContent';
      skip.className = 'skip-link';
      skip.textContent = 'Skip to main content';
      document.body.prepend(skip);
    }

    const headerSlot = document.querySelector('[data-shared-header]');
    if (headerSlot) headerSlot.outerHTML = buildHeaderHtml();

    const mobileSlot = document.querySelector('[data-shared-mobile-nav]');
    if (mobileSlot) mobileSlot.outerHTML = buildMobileNavHtml();

    const footerSlot = document.querySelector('[data-shared-footer]');
    if (footerSlot) footerSlot.outerHTML = buildFooterHtml();

    const chatSlot = document.querySelector('[data-shared-chat]');
    if (chatSlot) {
      chatSlot.outerHTML = buildChatHtml();
    } else if (!document.getElementById('chatTrigger') && document.body.dataset.noChat !== 'true') {
      document.body.insertAdjacentHTML('beforeend', buildChatHtml());
    }

    // Studio preview indicator bar
    if (window.getStudioPreviewData() && !document.getElementById('studioPreviewBanner')) {
      const bar = document.createElement('div');
      bar.id = 'studioPreviewBanner';
      bar.className = 'studio-preview-banner';
      bar.innerHTML = `
        <span>Previewing unsaved Studio edits across Website &amp; Resume</span>
        <div class="studio-preview-actions">
          <a href="${basePrefix}studio.html">Back to Studio</a>
          <button type="button" id="exitStudioPreviewBtn">Reset to Saved JSON</button>
        </div>
      `;
      document.body.prepend(bar);
      document.getElementById('exitStudioPreviewBtn')?.addEventListener('click', () => {
        window.clearStudioPreviewData();
        window.location.reload();
      });
    }

    bindShellInteractions();
  }

  function bindShellInteractions() {
    // 1. Theme toggle
    const themeToggle = document.getElementById('themeToggle');
    const updateThemeLabel = () => {
      if (!themeToggle) return;
      const cur = document.documentElement.getAttribute('data-theme') || 'dark';
      themeToggle.setAttribute(
        'aria-label',
        cur === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
      );
    };
    updateThemeLabel();

    themeToggle?.addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', cur);
      localStorage.setItem('portfolio-theme', cur);
      updateThemeLabel();
      window.dispatchEvent(new CustomEvent('portfolio-theme-change', { detail: { theme: cur } }));
    });

    // 2. Navbar scroll + mobile menu
    const navbar = document.getElementById('navbar');
    const hamburger = document.getElementById('hamburger');
    const mobileNav = document.getElementById('mobileNav');

    const syncScroll = () => {
      if (navbar) navbar.classList.toggle('scrolled', window.scrollY > 48);
    };
    syncScroll();
    window.addEventListener('scroll', syncScroll, { passive: true });

    const setMobileOpen = open => {
      if (!hamburger || !mobileNav) return;
      hamburger.classList.toggle('open', open);
      mobileNav.classList.toggle('open', open);
      hamburger.setAttribute('aria-expanded', String(open));
      mobileNav.setAttribute('aria-hidden', String(!open));
      document.body.style.overflow = open ? 'hidden' : '';
    };

    hamburger?.addEventListener('click', () => {
      setMobileOpen(!mobileNav.classList.contains('open'));
    });

    document.querySelectorAll('.mobile-nav-link').forEach(link => {
      link.addEventListener('click', () => setMobileOpen(false));
    });

    // 3. Fine-pointer Custom Cursor (disabled on touch devices & reduced motion)
    const cursor = document.getElementById('cursor');
    const cursorFollower = document.getElementById('cursorFollower');
    const canUseCustomCursor =
      cursor &&
      cursorFollower &&
      window.matchMedia('(pointer: fine)').matches &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (canUseCustomCursor) {
      document.body.classList.add('has-custom-cursor');
      let mouseX = -200,
        mouseY = -200;
      let followerX = -200,
        followerY = -200;
      let cursorRaf = null;

      const renderFollower = () => {
        const dx = mouseX - followerX;
        const dy = mouseY - followerY;
        followerX += dx * 0.16;
        followerY += dy * 0.16;
        cursorFollower.style.transform = `translate3d(${followerX}px, ${followerY}px, 0) translate(-50%, -50%)`;
        if (Math.abs(dx) > 0.15 || Math.abs(dy) > 0.15) {
          cursorRaf = requestAnimationFrame(renderFollower);
        } else {
          cursorRaf = null;
        }
      };

      document.addEventListener(
        'mousemove',
        e => {
          mouseX = e.clientX;
          mouseY = e.clientY;
          cursor.style.opacity = '1';
          cursorFollower.style.opacity = '1';
          cursor.style.transform = `translate3d(${mouseX}px, ${mouseY}px, 0) translate(-50%, -50%)`;
          if (!cursorRaf) cursorRaf = requestAnimationFrame(renderFollower);
        },
        { passive: true }
      );

      const hoverSelector = 'a, button, input, textarea, select, [role="button"], .chip';
      document.addEventListener('mouseover', e => {
        if (e.target.closest(hoverSelector)) document.body.classList.add('cursor-hover');
      });
      document.addEventListener('mouseout', e => {
        if (e.target.closest(hoverSelector)) document.body.classList.remove('cursor-hover');
      });
      document.addEventListener('mouseleave', () => {
        cursor.style.opacity = '0';
        cursorFollower.style.opacity = '0';
      });
    } else {
      cursor?.remove();
      cursorFollower?.remove();
    }

    // 4. AI Chatbot
    const chatTrigger = document.getElementById('chatTrigger');
    const chatWindow = document.getElementById('chatWindow');
    const chatMessages = document.getElementById('chatMessages');
    const chatInput = document.getElementById('chatInput');
    const chatSend = document.getElementById('chatSend');
    const chatTyping = document.getElementById('chatTyping');
    const chatClear = document.getElementById('chatClear');
    const suggestions = document.getElementById('chatSuggestions');

    if (chatTrigger && chatWindow && chatMessages && chatInput && chatSend) {
      let chatHistory = [];

      const formatTime = () =>
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      const formatMarkdownSafe = text =>
        String(text || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
          .replace(/\*(.*?)\*/g, '<em>$1</em>')
          .replace(/\n/g, '<br>');

      const appendBubble = (role, text, isError = false) => {
        const wrapper = document.createElement('div');
        wrapper.className = `chat-msg ${role}`;

        const bubble = document.createElement('div');
        bubble.className = 'msg-bubble' + (isError ? ' error' : '');
        bubble.innerHTML = formatMarkdownSafe(text);

        const time = document.createElement('span');
        time.className = 'msg-time';
        time.textContent = formatTime();

        wrapper.appendChild(bubble);
        wrapper.appendChild(time);
        chatMessages.appendChild(wrapper);
        chatMessages.scrollTop = chatMessages.scrollHeight;
      };

      const setChatOpen = open => {
        chatWindow.classList.toggle('open', open);
        chatTrigger.classList.toggle('active', open);
        chatTrigger.setAttribute('aria-expanded', String(open));
        if (open) setTimeout(() => chatInput.focus(), 200);
      };

      chatTrigger.addEventListener('click', e => {
        e.stopPropagation();
        setChatOpen(!chatWindow.classList.contains('open'));
      });

      suggestions?.addEventListener('click', e => {
        const chip = e.target.closest('.chip');
        if (chip) {
          sendChatMessage(chip.textContent || '');
          suggestions.style.display = 'none';
        }
      });

      chatClear?.addEventListener('click', () => {
        chatMessages.querySelectorAll('.chat-msg').forEach((el, idx) => {
          if (idx > 0) el.remove();
        });
        if (suggestions) suggestions.style.display = 'flex';
        chatHistory = [];
      });

      chatInput.addEventListener('input', () => {
        chatInput.style.height = 'auto';
        chatInput.style.height = Math.min(chatInput.scrollHeight, 100) + 'px';
      });

      chatSend.addEventListener('click', () => sendChatMessage());
      chatInput.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendChatMessage();
        }
      });

      async function sendChatMessage(overrideText) {
        const text = (typeof overrideText === 'string' ? overrideText : chatInput.value).trim();
        if (!text) return;

        appendBubble('user', text);
        chatInput.value = '';
        chatInput.style.height = 'auto';
        chatInput.disabled = true;
        chatSend.disabled = true;
        chatTyping?.classList.add('visible');
        chatMessages.scrollTop = chatMessages.scrollHeight;

        chatHistory.push({ role: 'user', text });

        try {
          const res = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ messages: chatHistory })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || data.error) {
            throw new Error(data?.error?.message || 'Assistant unavailable');
          }
          const reply =
            data.reply ||
            data?.candidates?.[0]?.content?.parts?.[0]?.text ||
            'Please use the Contact section below to reach Marisa directly.';

          chatHistory.push({ role: 'model', text: reply });
          chatTyping?.classList.remove('visible');
          appendBubble('bot', reply);
        } catch (err) {
          console.error('[Portfolio Assistant]', err);
          chatTyping?.classList.remove('visible');
          chatHistory.pop();
          appendBubble(
            'bot',
            "I'm unable to connect right now. Feel free to browse the projects on this page or use the Contact form to message Marisa directly!",
            true
          );
        } finally {
          chatInput.disabled = false;
          chatSend.disabled = false;
          chatInput.focus();
        }
      }

      document.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
          if (mobileNav?.classList.contains('open')) setMobileOpen(false);
          if (chatWindow.classList.contains('open')) {
            setChatOpen(false);
            chatTrigger.focus();
          }
        }
      });
    } else {
      document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && mobileNav?.classList.contains('open')) {
          setMobileOpen(false);
        }
      });
    }

    // Bind dynamic brand/name text from portfolio-data.json
    window
      .loadPortfolioData()
      .then(data => {
        if (!data?.profile) return;
        document.querySelectorAll('[data-bind-brand]').forEach(el => {
          if (data.profile.brandMark) el.textContent = data.profile.brandMark;
        });
        document.querySelectorAll('[data-bind-display-name]').forEach(el => {
          if (data.profile.displayName) el.textContent = data.profile.displayName;
        });
      })
      .catch(() => {});
  }

  // Hidden owner shortcut: Ctrl+Shift+E (or Cmd+Shift+E) opens passcode-locked /studio
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'e') {
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || e.target?.isContentEditable) return;
      e.preventDefault();
      window.location.href = `${basePrefix}studio.html`;
    }
  });

  window.siteLayoutReady = new Promise(resolve => {
    if (document.readyState === 'loading') {
      document.addEventListener(
        'DOMContentLoaded',
        () => {
          mountShell();
          resolve();
        },
        { once: true }
      );
    } else {
      mountShell();
      resolve();
    }
  });
})();

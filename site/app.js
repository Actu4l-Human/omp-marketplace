// actu4l-human OMP marketplace storefront.
// Reads ./marketplace.json from the same origin and renders it with DOM text APIs only.
'use strict';

(() => {
  const CATALOG_URL = 'marketplace.json';
  const FETCH_TIMEOUT_MS = 10000;
  const MAX_CATALOG_BYTES = 1024 * 1024;
  const MAX_PLUGINS = 500;
  const NAME = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,62}[A-Za-z0-9])?$/;
  const VERSION = /^[A-Za-z0-9._+-]{1,128}$/;
  const GITHUB_REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
  const GIT_REF = /^[A-Za-z0-9._\/-]{1,200}$/;
  const SHA = /^[0-9a-f]{40}$/;
  const SEMVER_TAG = /^v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
  const CONTROL = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;
  const MAC = /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || '');

  const body = document.body;
  const source = body.dataset.marketplaceSource || '';
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));

  const state = {
    marketplace: body.dataset.marketplaceName || '',
    plugins: [],
    mode: 'cli',
    query: '',
    category: '',
    loading: null,
  };

  // ---------- small, safe helpers ----------

  function text(value, max) {
    if (typeof value !== 'string') return '';
    const clean = value.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
    return clean.length > max ? clean.slice(0, max - 1).trimEnd() + '…' : clean;
  }

  function httpsUrl(value) {
    if (typeof value !== 'string' || value.length > 2048) return undefined;
    let url;
    try { url = new URL(value); } catch { return undefined; }
    if (url.protocol !== 'https:' || url.username || url.password) return undefined;
    return url.href;
  }

  function seg(value) {
    return value.split('/').map(encodeURIComponent).join('/');
  }

  function el(tag, props, children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [key, value] of Object.entries(props)) {
        if (value === undefined || value === null || value === false) continue;
        if (key === 'text') node.textContent = value;
        else if (key === 'className') node.className = value;
        else if (key === 'href') node.setAttribute('href', value);
        else node.setAttribute(key, value === true ? '' : String(value));
      }
    }
    for (const child of children || []) {
      if (child) node.append(child);
    }
    return node;
  }

  function link(href, label, extra) {
    return el('a', { href, text: label, rel: 'noopener', ...extra });
  }

  function bind(name, value) {
    for (const node of $$(`[data-bind="${name}"]`)) node.textContent = value;
  }

  // ---------- commands ----------

  function pluginId(name) {
    return `${name}@${state.marketplace}`;
  }

  const commands = {
    add: () => (state.mode === 'cli' ? `omp plugin marketplace add ${source}` : `/marketplace add ${source}`),
    install: (name) => (state.mode === 'cli' ? `omp plugin install ${pluginId(name)}` : `/marketplace install ${pluginId(name)}`),
    update: () => (state.mode === 'cli' ? `omp plugin marketplace update ${state.marketplace}` : `/marketplace update ${state.marketplace}`),
    upgrade: (name) => (state.mode === 'cli' ? `omp plugin upgrade ${pluginId(name)}` : `/marketplace upgrade ${pluginId(name)}`),
  };

  function setCommand(id, value, enabled) {
    const code = document.getElementById(id);
    if (!code) return;
    code.textContent = value;
    const button = document.querySelector(`[data-copy-target="${id}"]`);
    if (button) button.disabled = !enabled;
  }

  function placeholder(kind) {
    const id = `<plugin>@${state.marketplace}`;
    if (kind === 'install') return state.mode === 'cli' ? `omp plugin install ${id}` : `/marketplace install ${id}`;
    return state.mode === 'cli' ? `omp plugin upgrade ${id}` : `/marketplace upgrade ${id}`;
  }

  function refreshCommands() {
    setCommand('cmd-add', commands.add(), Boolean(source));
    setCommand('cmd-update', commands.update(), true);
    const first = state.plugins[0];
    const label = $('#install-step-label');
    if (first) {
      setCommand('cmd-install', commands.install(first.name), true);
      setCommand('cmd-upgrade', commands.upgrade(first.name), true);
      label.textContent = state.plugins.length === 1 ? `Install ${first.name}` : `Install a plugin, for example ${first.name}`;
    } else {
      setCommand('cmd-install', placeholder('install'), false);
      setCommand('cmd-upgrade', placeholder('upgrade'), false);
      label.textContent = 'Install a plugin';
    }
    for (const code of $$('[data-plugin-command]')) {
      code.textContent = commands.install(code.dataset.pluginCommand);
    }
  }

  // ---------- clipboard ----------

  const resetTimers = new WeakMap();

  function announce(message) {
    const status = $('#copy-status');
    status.textContent = '';
    // A fresh text node makes screen readers announce repeated messages.
    window.setTimeout(() => { status.textContent = message; }, 30);
  }

  function flash(button, label, tone) {
    clearTimeout(resetTimers.get(button));
    button.textContent = label;
    button.dataset.tone = tone;
    resetTimers.set(button, window.setTimeout(() => {
      button.textContent = 'Copy';
      delete button.dataset.tone;
    }, tone === 'manual' ? 6000 : 2000));
  }

  function selectNode(node) {
    const selection = window.getSelection();
    if (!selection) return false;
    const range = document.createRange();
    range.selectNodeContents(node);
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  }

  function legacyCopy(node) {
    if (!selectNode(node)) return false;
    try { return document.execCommand('copy'); } catch { return false; }
  }

  async function copyFrom(button) {
    const node = document.getElementById(button.dataset.copyTarget);
    if (!node || button.disabled) return;
    const value = node.textContent || '';
    let copied = false;
    if (navigator.clipboard && window.isSecureContext) {
      try { await navigator.clipboard.writeText(value); copied = true; } catch { copied = false; }
    }
    if (!copied) copied = legacyCopy(node);
    if (copied) {
      flash(button, 'Copied', 'ok');
      announce(`Copied: ${value}`);
    } else {
      selectNode(node);
      flash(button, MAC ? 'Press ⌘C' : 'Press Ctrl+C', 'manual');
      announce('Clipboard access is unavailable. The command is selected; press Control+C, or Command+C on a Mac, to copy it.');
    }
  }

  // ---------- catalog parsing ----------

  function list(value, max) {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    const out = [];
    for (const item of value) {
      const clean = text(item, 40);
      const key = clean.toLowerCase();
      if (!clean || seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
      if (out.length >= max) break;
    }
    return out;
  }

  function repositoryLink(value) {
    const url = httpsUrl(value);
    if (url) {
      const parsed = new URL(url);
      const label = parsed.hostname === 'github.com'
        ? parsed.pathname.replace(/^\/|\.git$|\/$/g, '')
        : parsed.hostname + parsed.pathname.replace(/\/$/, '');
      return { href: url, label: label || parsed.hostname };
    }
    if (typeof value === 'string' && GITHUB_REPO.test(value)) {
      return { href: `https://github.com/${seg(value)}`, label: value };
    }
    return undefined;
  }

  function parseSource(value) {
    if (typeof value === 'string') {
      return { kind: 'bundled', label: 'Bundled in this marketplace' };
    }
    if (!value || typeof value !== 'object') return undefined;
    const sha = typeof value.sha === 'string' && SHA.test(value.sha) ? value.sha : undefined;
    const ref = typeof value.ref === 'string' && GIT_REF.test(value.ref) && !value.ref.includes('..') ? value.ref : undefined;
    if (value.source === 'github' && typeof value.repo === 'string' && GITHUB_REPO.test(value.repo)) {
      const base = `https://github.com/${seg(value.repo)}`;
      return {
        kind: 'github',
        repo: value.repo,
        repoHref: base,
        ref,
        refHref: ref ? `${base}/${SEMVER_TAG.test(ref) ? 'releases/tag' : 'tree'}/${seg(ref)}` : undefined,
        refIsRelease: Boolean(ref && SEMVER_TAG.test(ref)),
        sha,
        shaHref: sha ? `${base}/commit/${sha}` : undefined,
      };
    }
    if ((value.source === 'url' || value.source === 'git-subdir') && httpsUrl(value.url)) {
      return { kind: 'git', repoHref: httpsUrl(value.url), repo: text(value.url, 120), ref, sha };
    }
    if (value.source === 'npm') return { kind: 'npm', label: 'npm source (not installable by OMP yet)' };
    return undefined;
  }

  function parsePlugin(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    if (typeof value.name !== 'string' || !NAME.test(value.name)) return undefined;
    const src = parseSource(value.source);
    if (!src) return undefined;
    const version = typeof value.version === 'string' && VERSION.test(value.version) && !value.version.includes('..') ? value.version : undefined;
    const homepage = httpsUrl(value.homepage);
    const repository = repositoryLink(value.repository);
    const plugin = {
      name: value.name,
      description: text(value.description, 600),
      version,
      category: text(value.category, 40),
      license: text(value.license, 64),
      author: value.author && typeof value.author === 'object' ? text(value.author.name, 80) : '',
      homepage,
      repository,
      source: src,
      keywords: list(value.keywords, 16),
      tags: list(value.tags, 16),
    };
    plugin.haystack = [
      plugin.name, plugin.description, plugin.category, plugin.author, plugin.license,
      ...plugin.keywords, ...plugin.tags,
    ].join('\n').toLowerCase();
    return plugin;
  }

  function parseCatalog(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The catalog is not a JSON object.');
    if (typeof value.name !== 'string' || !NAME.test(value.name)) throw new Error('The catalog has no valid marketplace name.');
    if (!Array.isArray(value.plugins)) throw new Error('The catalog has no plugin list.');
    const plugins = [];
    const names = new Set();
    let skipped = 0;
    for (const entry of value.plugins.slice(0, MAX_PLUGINS)) {
      const plugin = parsePlugin(entry);
      const key = plugin ? plugin.name.toLowerCase() : '';
      if (!plugin || names.has(key)) { skipped += 1; continue; }
      names.add(key);
      plugins.push(plugin);
    }
    skipped += Math.max(0, value.plugins.length - MAX_PLUGINS);
    return {
      name: value.name,
      description: value.metadata && typeof value.metadata === 'object' ? text(value.metadata.description, 400) : '',
      plugins,
      skipped,
    };
  }

  async function fetchCatalog() {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    let raw = '';
    try {
      const response = await fetch(CATALOG_URL, { cache: 'no-cache', redirect: 'error', signal: controller.signal });
      if (!response.ok || !response.body) throw new Error('Missing catalog');
      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8', { fatal: true });
      let bytes = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > MAX_CATALOG_BYTES) throw new Error('Oversized catalog');
        raw += decoder.decode(value, { stream: true });
      }
      raw += decoder.decode();
    } catch (error) {
      controller.abort();
      throw new Error(error?.name === 'AbortError' ? 'The request for marketplace.json timed out.' : 'Could not read marketplace.json.');
    } finally {
      window.clearTimeout(timer);
    }
    let json;
    try { json = JSON.parse(raw); } catch { throw new Error('marketplace.json is not valid JSON.'); }
    return parseCatalog(json);
  }

  // ---------- rendering ----------

  function sameLink(href) {
    return href.toLowerCase().replace(/[?#].*$/, '').replace(/(?:\.git)?\/*$/, '');
  }

  function metaRow(term, ...value) {
    return el('div', { className: 'meta-row' }, [el('dt', { text: term }), el('dd', null, value)]);
  }

  function chip(label, kind) {
    return el('li', { className: `chip chip-${kind}`, text: label });
  }

  function renderPin(src, version) {
    if (src.kind !== 'github' && src.kind !== 'git') {
      return el('p', { className: 'pin pin-plain', text: src.label });
    }
    const parts = [];
    if (src.ref) {
      parts.push(src.refHref
        ? link(src.refHref, src.ref, { className: 'pin-ref', 'aria-label': `${src.refIsRelease ? 'Release' : 'Git ref'} ${src.ref}` })
        : el('span', { className: 'pin-ref', text: src.ref }));
    } else if (version) {
      parts.push(el('span', { className: 'pin-ref', text: `v${version.replace(/^v/, '')}` }));
    }
    if (src.sha) {
      parts.push(el('span', { className: 'pin-at', text: '@', 'aria-hidden': 'true' }));
      const short = src.sha.slice(0, 7);
      parts.push(src.shaHref
        ? link(src.shaHref, short, { className: 'pin-sha', title: src.sha, 'aria-label': `Commit ${src.sha}` })
        : el('span', { className: 'pin-sha', title: src.sha, text: short }));
    }
    const caption = src.sha ? (src.refIsRelease ? 'Pinned release' : 'Pinned commit') : src.ref ? 'Tracks ref' : 'Source';
    return el('div', { className: src.sha ? 'pin' : 'pin pin-loose' }, [
      el('span', { className: 'pin-caption', text: caption }),
      el('span', { className: 'pin-value' }, parts.length ? parts : [el('span', { text: 'unpinned' })]),
    ]);
  }

  function renderPlugin(plugin, index) {
    const headingId = `plugin-${index}-name`;
    const commandId = `plugin-${index}-cmd`;

    const badges = el('ul', { className: 'badges', 'aria-label': 'Version and category' }, [
      plugin.version ? chip(`v${plugin.version.replace(/^v/, '')}`, 'version') : null,
      plugin.category ? chip(plugin.category, 'category') : null,
    ]);

    const head = el('header', { className: 'plugin-head' }, [
      el('h3', { id: headingId, className: 'plugin-name', text: plugin.name }),
      badges.childElementCount ? badges : null,
    ]);

    const description = el('p', {
      className: plugin.description ? 'plugin-desc' : 'plugin-desc is-missing',
      text: plugin.description || 'No description in the catalog.',
    });

    const command = el('div', { className: 'cmd cmd-card' }, [
      el('code', { className: 'cmd-text', id: commandId, 'data-plugin-command': plugin.name, text: commands.install(plugin.name) }),
      el('button', { type: 'button', className: 'copy', 'data-copy-target': commandId, 'aria-label': `Copy install command for ${plugin.name}`, text: 'Copy' }),
    ]);

    const meta = el('dl', { className: 'meta' });
    const src = plugin.source;
    const shown = new Set();
    if (src.kind === 'github' || src.kind === 'git') {
      meta.append(metaRow('Installs from', link(src.repoHref, src.repo)));
      shown.add(sameLink(src.repoHref));
    }
    if (plugin.repository && !shown.has(sameLink(plugin.repository.href))) {
      meta.append(metaRow('Repository', link(plugin.repository.href, plugin.repository.label)));
      shown.add(sameLink(plugin.repository.href));
    }
    if (plugin.homepage && !shown.has(sameLink(plugin.homepage))) {
      const home = new URL(plugin.homepage);
      meta.append(metaRow('Homepage', link(plugin.homepage, (home.hostname + home.pathname).replace(/\/$/, ''))));
    }
    if (plugin.license) meta.append(metaRow('License', el('span', { text: plugin.license })));
    if (plugin.author) meta.append(metaRow('Author', el('span', { text: plugin.author })));

    const terms = [...plugin.keywords];
    for (const tag of plugin.tags) {
      if (!terms.some((term) => term.toLowerCase() === tag.toLowerCase())) terms.push(tag);
    }
    const topics = terms.length
      ? el('ul', { className: 'topics', 'aria-label': 'Keywords and tags' }, terms.slice(0, 20).map((term) => chip(term, 'topic')))
      : null;

    const main = el('div', { className: 'plugin-main' }, [head, description, command, topics]);
    const aside = el('div', { className: 'plugin-aside' }, [renderPin(src, plugin.version), meta.childElementCount ? meta : null]);

    return el('li', { className: 'plugin' }, [
      el('article', { className: 'plugin-card', 'aria-labelledby': headingId }, [main, aside]),
    ]);
  }

  function showView(name) {
    for (const node of $$('[data-state-view]')) node.hidden = node.dataset.stateView !== name;
  }

  function matches(plugin, terms) {
    if (state.category && plugin.category.toLowerCase() !== state.category) return false;
    return terms.every((term) => plugin.haystack.includes(term));
  }

  function plural(count, word) {
    return `${count} ${word}${count === 1 ? '' : 's'}`;
  }

  function renderList() {
    const listNode = $('#plugin-list');
    const status = $('#results-status');
    const terms = state.query.toLowerCase().split(/\s+/).filter(Boolean);
    const visible = state.plugins.filter((plugin) => matches(plugin, terms));
    const filtered = Boolean(terms.length || state.category);

    listNode.replaceChildren(...visible.map((plugin) => renderPlugin(plugin, state.plugins.indexOf(plugin))));
    listNode.dataset.count = String(visible.length);
    listNode.hidden = visible.length === 0;

    if (!state.plugins.length) {
      showView('none');
      status.textContent = '';
    } else if (!visible.length) {
      showView('empty');
      status.textContent = `No plugins match. ${plural(state.plugins.length, 'listing')} in total.`;
    } else {
      showView('');
      status.textContent = filtered
        ? `Showing ${visible.length} of ${plural(state.plugins.length, 'listing')}.`
        : `${plural(state.plugins.length, 'listing')} in this marketplace.`;
    }
  }

  function renderCategories() {
    const select = $('#category');
    const seen = new Map();
    for (const plugin of state.plugins) {
      if (plugin.category && !seen.has(plugin.category.toLowerCase())) seen.set(plugin.category.toLowerCase(), plugin.category);
    }
    const options = [el('option', { value: '', text: 'All categories' })];
    for (const [value, label] of [...seen].sort((a, b) => a[1].localeCompare(b[1]))) {
      options.push(el('option', { value, text: label }));
    }
    select.replaceChildren(...options);
    if (!seen.has(state.category)) state.category = '';
    select.value = state.category;
    select.closest('.field').hidden = seen.size === 0;
  }

  function applyCatalog(catalog) {
    state.marketplace = catalog.name;
    state.plugins = catalog.plugins;
    bind('marketplace-name', catalog.name);
    if (catalog.description) bind('catalog-description', catalog.description);
    bind('plugin-count', String(catalog.plugins.length));
    $('#fact-count').hidden = false;
    $('#toolbar').hidden = catalog.plugins.length === 0;

    const previous = $('#skipped-note');
    if (previous) previous.remove();
    if (catalog.skipped) {
      const one = catalog.skipped === 1;
      $('.catalog-sub').after(el('p', {
        id: 'skipped-note',
        className: 'catalog-skipped',
        text: `${catalog.skipped} catalog ${one ? 'entry' : 'entries'} could not be shown because ${one ? 'it is' : 'they are'} incomplete or invalid.`,
      }));
    }

    renderCategories();
    refreshCommands();
    renderList();
  }

  async function load() {
    if (state.loading) return state.loading;
    const listSection = $('#plugins');
    listSection.setAttribute('aria-busy', 'true');
    showView('loading');
    $('#plugin-list').hidden = true;
    $('#results-status').textContent = 'Loading the plugin catalog…';
    state.loading = (async () => {
      try {
        applyCatalog(await fetchCatalog());
      } catch (error) {
        $('#error-detail').textContent = error instanceof Error && error.message ? error.message : 'The catalog could not be read.';
        $('#results-status').textContent = '';
        showView('error');
      } finally {
        listSection.removeAttribute('aria-busy');
        state.loading = null;
      }
    })();
    return state.loading;
  }

  // ---------- events ----------

  function syncQueryToUrl() {
    const url = new URL(window.location.href);
    if (state.query) url.searchParams.set('q', state.query);
    else url.searchParams.delete('q');
    if (state.category) url.searchParams.set('category', state.category);
    else url.searchParams.delete('category');
    window.history.replaceState(null, '', url);
  }

  function init() {
    const params = new URLSearchParams(window.location.search);
    state.query = text(params.get('q') || '', 120);
    state.category = text(params.get('category') || '', 40).toLowerCase();
    const search = $('#q');
    search.value = state.query;

    $('#toolbar').addEventListener('submit', (event) => event.preventDefault());
    search.addEventListener('input', () => {
      state.query = search.value.slice(0, 120);
      syncQueryToUrl();
      renderList();
    });
    $('#category').addEventListener('change', (event) => {
      state.category = event.target.value;
      syncQueryToUrl();
      renderList();
    });
    $('#clear-filters').addEventListener('click', () => {
      state.query = '';
      state.category = '';
      search.value = '';
      $('#category').value = '';
      syncQueryToUrl();
      renderList();
      search.focus();
    });
    $('#retry').addEventListener('click', () => { load(); });

    for (const radio of $$('input[name="mode"]')) {
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        state.mode = radio.value === 'session' ? 'session' : 'cli';
        body.dataset.mode = state.mode;
        refreshCommands();
      });
      if (radio.checked) state.mode = radio.value === 'session' ? 'session' : 'cli';
    }
    body.dataset.mode = state.mode;

    document.addEventListener('click', (event) => {
      const button = event.target instanceof Element ? event.target.closest('button.copy') : null;
      if (button) copyFrom(button);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if ($('#toolbar').hidden) return;
      event.preventDefault();
      search.focus();
      search.select();
    });

    refreshCommands();
    load();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

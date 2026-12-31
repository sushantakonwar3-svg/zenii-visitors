(() => {
  'use strict';

  const SITE_URL = 'https://sushantakonwar3-svg.github.io/zenii-and-sushant/';
  const OWNER_KEY = 'zenii.tracker.claim';
  const REFRESH_MS = 20000;
  const $ = (id) => document.getElementById(id);

  const els = {
    loading: $('loading'),
    signinView: $('signinView'),
    errorView: $('errorView'),
    dashboardView: $('dashboardView'),
    signinForm: $('signinForm'),
    signinCopy: $('signinCopy'),
    signinError: $('signinError'),
    ownerKey: $('ownerKey'),
    signinBtn: $('signinBtn'),
    errorCopy: $('errorCopy'),
    retryBtn: $('retryBtn'),
    account: $('account'),
    signoutBtn: $('signoutBtn'),
    refreshBtn: $('refreshBtn'),
    statOpens: $('statOpens'),
    statPeople: $('statPeople'),
    statLast24: $('statLast24'),
    statLastOpen: $('statLastOpen'),
    statLastOpenExact: $('statLastOpenExact'),
    linkForm: $('linkForm'),
    linkName: $('linkName'),
    linkResultWrap: $('linkResultWrap'),
    linkResult: $('linkResult'),
    linkStatus: $('linkStatus'),
    updatedAt: $('updatedAt'),
    emptyState: $('emptyState'),
    visitsWrap: $('visitsWrap'),
    visitsList: $('visitsList'),
    toast: $('toast'),
  };

  const numberFormat = new Intl.NumberFormat();
  let regionNames = null;
  try {
    regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {
    regionNames = null;
  }

  const status = {
    claimToken: null,
    refreshing: false,
    refreshTimer: null,
    toastTimer: null,
  };

  function hideViews() {
    els.loading.hidden = true;
    els.signinView.hidden = true;
    els.errorView.hidden = true;
    els.dashboardView.hidden = true;
  }

  function setOwnerView(isOwner) {
    els.account.hidden = !isOwner;
  }

  function readClaimToken() {
    let token = null;
    if (window.location.hash) {
      const params = new URLSearchParams(window.location.hash.slice(1));
      const fromHash = params.get('claim');
      if (fromHash && fromHash.trim()) {
        token = fromHash.trim();
        try {
          window.sessionStorage.setItem(OWNER_KEY, token);
        } catch {
          /* Storage can be blocked in private modes; the hash still works once. */
        }
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
    if (!token) {
      try {
        token = window.sessionStorage.getItem(OWNER_KEY);
      } catch {
        token = null;
      }
    }
    return token;
  }

  function clearOwnerKey() {
    status.claimToken = null;
    try {
      window.sessionStorage.removeItem(OWNER_KEY);
    } catch {
      /* Ignore blocked storage. */
    }
  }

  function toast(message) {
    els.toast.textContent = message;
    els.toast.classList.add('show');
    window.clearTimeout(status.toastTimer);
    status.toastTimer = window.setTimeout(() => els.toast.classList.remove('show'), 2800);
  }

  function stopRefresh() {
    window.clearInterval(status.refreshTimer);
    status.refreshTimer = null;
  }

  function showSignIn(message) {
    stopRefresh();
    hideViews();
    setOwnerView(false);
    els.signinCopy.textContent = 'Use your private owner link, or paste the key from that link.';
    els.signinError.textContent = message || '';
    els.signinView.hidden = false;
  }

  function setSigninError(message) {
    els.signinError.textContent = message;
  }

  function showError(message) {
    stopRefresh();
    hideViews();
    setOwnerView(false);
    els.errorCopy.textContent = message;
    els.errorView.hidden = false;
  }

  async function loginWithKey(code) {
    const response = await fetch('/api/login', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ code }),
    });
    if (response.ok) return true;
    if (response.status === 400 || response.status === 403) return false;
    throw new Error('login_failed');
  }

  async function boot() {
    status.claimToken = readClaimToken();
    hideViews();
    setOwnerView(false);
    els.loading.hidden = false;

    try {
      if (status.claimToken) {
        const ok = await loginWithKey(status.claimToken);
        clearOwnerKey();
        if (ok) {
          await loadVisits({ initial: true });
          return;
        }
        showSignIn('That private link is not valid. Check that you copied all of it.');
        return;
      }
      await loadVisits({ initial: true });
    } catch {
      showError('The visitor log did not answer. Check your connection and try again.');
    }
  }

  async function loadVisits(options = {}) {
    if (status.refreshing) return;
    status.refreshing = true;
    const initial = Boolean(options.initial);

    if (!initial) {
      els.refreshBtn.disabled = true;
      els.refreshBtn.textContent = 'Refreshing…';
    }

    try {
      const response = await fetch('/api/visits', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      let data = {};
      try {
        data = await response.json();
      } catch {
        data = {};
      }

      if (response.status === 401) {
        showSignIn();
        return;
      }

      if (!response.ok) {
        if (initial) {
          showError(
            data.error === 'database_unavailable'
              ? 'The visitor log has no database yet. Check the Cloudflare D1 binding and try again.'
              : 'The visitor log did not answer. Check your connection and try again.'
          );
        } else {
          els.updatedAt.textContent = 'Refresh failed. Try again.';
          toast('Could not refresh. Try again in a moment.');
        }
        return;
      }

      renderVisitsPage(data);
      hideViews();
      setOwnerView(true);
      els.dashboardView.hidden = false;
      scheduleRefresh();
    } catch {
      if (initial) {
        showError('The visitor log did not answer. Check your connection and try again.');
      } else {
        els.updatedAt.textContent = 'Refresh failed. Try again.';
        toast('Could not refresh. Try again in a moment.');
      }
    } finally {
      status.refreshing = false;
      els.refreshBtn.disabled = false;
      els.refreshBtn.textContent = 'Refresh';
    }
  }

  function scheduleRefresh() {
    stopRefresh();
    status.refreshTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !els.dashboardView.hidden) {
        loadVisits();
      }
    }, REFRESH_MS);
  }

  function renderVisitsPage(data) {
    const visits = Array.isArray(data.visits) ? data.visits : [];
    const summary = data.summary || {};

    els.statOpens.textContent = numberFormat.format(Number(summary.opens || 0));
    els.statPeople.textContent = numberFormat.format(Number(summary.people || 0));
    els.statLast24.textContent = numberFormat.format(Number(summary.last24h || 0));

    if (summary.lastOpen) {
      const last = new Date(summary.lastOpen);
      if (!Number.isNaN(last.getTime())) {
        els.statLastOpen.textContent = relativeTime(last);
        els.statLastOpen.title = fullDate(last);
        els.statLastOpenExact.textContent = exactDate(last);
      } else {
        els.statLastOpen.textContent = '—';
        els.statLastOpen.removeAttribute('title');
        els.statLastOpenExact.textContent = 'No opens yet';
      }
    } else {
      els.statLastOpen.textContent = '—';
      els.statLastOpen.removeAttribute('title');
      els.statLastOpenExact.textContent = 'No opens yet';
    }

    renderVisitList(visits);
    els.updatedAt.textContent = 'Updated ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  function renderVisitList(visits) {
    els.visitsList.replaceChildren();
    const hasVisits = visits.length > 0;
    els.emptyState.hidden = hasVisits;
    els.visitsWrap.hidden = !hasVisits;
    if (!hasVisits) return;

    const fragment = document.createDocumentFragment();
    const now = Date.now();
    for (const visit of visits) fragment.appendChild(visitRow(visit, now));
    els.visitsList.appendChild(fragment);
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function cell(className, label, children) {
    const wrapper = element('div', 'cell ' + className);
    if (label) {
      const tag = element('span', 'cell-label', label);
      wrapper.appendChild(tag);
    }
    for (const child of Array.isArray(children) ? children : [children]) wrapper.appendChild(child);
    return wrapper;
  }

  function visitRow(visit, now) {
    const created = new Date(visit.created_at);
    const validDate = !Number.isNaN(created.getTime());
    const row = element('li', 'visit');
    if (validDate && now - created.getTime() < 15 * 60 * 1000) row.classList.add('is-new');

    const label = typeof visit.label === 'string' ? visit.label.trim() : '';
    const hasLabel = label.length > 0;
    const displayName = hasLabel ? label : 'Someone';

    const avatar = element(
      'span',
      'who-avatar ' + (hasLabel ? 'tone-' + toneFor(displayName) : 'is-unknown'),
      hasLabel ? firstCharacter(displayName) : '?'
    );
    avatar.setAttribute('aria-hidden', 'true');
    const whoText = element('div', 'who-text');
    whoText.appendChild(element('span', 'who-name' + (hasLabel ? '' : ' is-unknown'), displayName));
    whoText.appendChild(element('span', 'who-sub', hasLabel ? 'Personal link' : 'Plain link · no name'));
    row.appendChild(cell('cell-who', '', [avatar, whoText]));

    const whenMain = element('div', 'when-main', validDate ? relativeTime(created, now) : 'Unknown time');
    const whenSub = element('div', 'sub', validDate ? exactDate(created) : String(visit.created_at || ''));
    const whenCell = cell('cell-when', 'When', [whenMain, whenSub]);
    if (validDate) whenCell.title = fullDate(created);
    row.appendChild(whenCell);

    const page = pageInfo(visit.page);
    row.appendChild(cell('cell-page', 'Page', element('span', 'page-pill', page)));

    const place = placeInfo(visit);
    row.appendChild(
      cell('cell-place', 'Place', [element('div', 'place-main', place.main), element('div', 'sub', place.detail)])
    );

    const device = deviceInfo(visit);
    row.appendChild(
      cell('cell-device', 'Device', [
        element('div', 'device-main', device.main),
        element('div', 'sub', device.detail),
      ])
    );

    return row;
  }

  function firstCharacter(value) {
    const chars = Array.from(String(value || '').trim());
    return (chars[0] || '?').toLocaleUpperCase();
  }

  function toneFor(value) {
    let total = 0;
    for (const char of Array.from(String(value || ''))) total = (total + char.codePointAt(0)) % 6;
    return total;
  }

  function pageInfo(path) {
    const clean = typeof path === 'string' && path ? path : '/';
    if (clean === '/' || clean === '/index.html') return 'Home';
    if (clean === '/play.html') return 'Island';
    if (clean === '/create.html') return 'Builder';
    const short = clean.replace(/^\//, '');
    return short.length > 24 ? short.slice(0, 21) + '…' : short;
  }

  function countryLabel(code) {
    if (!code) return '';
    if (regionNames && /^[A-Za-z]{2}$/.test(code)) {
      try {
        return regionNames.of(code.toUpperCase()) || code;
      } catch {
        return code;
      }
    }
    return code;
  }

  function placeInfo(visit) {
    const parts = [];
    for (const value of [visit.city, visit.region, countryLabel(visit.country)]) {
      if (value && !parts.some((part) => part.toLowerCase() === String(value).toLowerCase())) {
        parts.push(String(value));
      }
    }
    const detailParts = [];
    if (visit.timezone) detailParts.push(String(visit.timezone));
    if (visit.language) detailParts.push(String(visit.language));
    return {
      main: parts.length ? parts.join(', ') : 'Unknown',
      detail: detailParts.length ? detailParts.join(' · ') : 'Location not available',
    };
  }

  function deviceInfo(visit) {
    const mainParts = [];
    if (visit.device && visit.device !== 'Unknown') mainParts.push(String(visit.device));
    if (visit.browser && visit.browser !== 'Unknown') mainParts.push(String(visit.browser));
    const detailParts = [];
    if (visit.os && visit.os !== 'Unknown') detailParts.push(String(visit.os));
    if (visit.referrer) detailParts.push('From ' + String(visit.referrer));
    return {
      main: mainParts.length ? mainParts.join(' · ') : 'Unknown device',
      detail: detailParts.length ? detailParts.join(' · ') : 'Direct open',
    };
  }

  function relativeTime(date, referenceNow) {
    const now = typeof referenceNow === 'number' ? referenceNow : Date.now();
    const diffMs = now - date.getTime();
    if (!Number.isFinite(diffMs)) return 'Unknown time';
    const future = diffMs < 0;
    const seconds = Math.abs(diffMs) / 1000;
    if (!future && seconds < 45) return 'just now';
    const minutes = Math.max(1, Math.round(seconds / 60));
    const wrap = (text) => (future ? 'in ' + text : text + ' ago');
    if (minutes < 60) return wrap(minutes + ' min');
    const hours = Math.round(minutes / 60);
    if (hours < 24) return wrap(hours + (hours === 1 ? ' hr' : ' hrs'));
    const days = Math.round(hours / 24);
    if (days <= 30) return wrap(days + (days === 1 ? ' day' : ' days'));
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function exactDate(date) {
    return date.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  function fullDate(date) {
    return date.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' });
  }

  function setLinkStatus(message, isError) {
    els.linkStatus.textContent = message;
    els.linkStatus.classList.toggle('is-error', Boolean(isError));
  }

  async function onLinkSubmit(event) {
    event.preventDefault();
    const raw = els.linkName.value.replace(/\s+/g, ' ').trim();
    const name = Array.from(raw).slice(0, 40).join('');
    if (!name) {
      setLinkStatus('Type a name first.', true);
      els.linkName.focus();
      return;
    }

    const url = SITE_URL + '?for=' + encodeURIComponent(name);
    els.linkResult.textContent = url;
    els.linkResultWrap.hidden = false;

    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (copied) {
      setLinkStatus('Copied. Send this link to ' + name + '.');
      toast('Personal link copied');
    } else {
      setLinkStatus('Link ready. Copy it from the box above.', true);
      els.linkResult.parentElement.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  async function onSigninSubmit(event) {
    event.preventDefault();
    const code = els.ownerKey.value.trim();
    if (!code) {
      setSigninError('Paste your owner key first.');
      els.ownerKey.focus();
      return;
    }

    els.signinBtn.disabled = true;
    els.signinBtn.textContent = 'Opening…';
    setSigninError('');

    try {
      const ok = await loginWithKey(code);
      if (!ok) {
        els.ownerKey.select();
        setSigninError('That key is not valid. Check it and try again.');
        return;
      }
      clearOwnerKey();
      els.ownerKey.value = '';
      hideViews();
      els.loading.hidden = false;
      await loadVisits({ initial: true });
    } catch {
      setSigninError('Could not open the log. Check your connection and try again.');
    } finally {
      els.signinBtn.disabled = false;
      els.signinBtn.textContent = 'Open log';
    }
  }

  async function onSignout() {
    els.signoutBtn.disabled = true;
    try {
      const response = await fetch('/api/logout', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error('logout_failed');
      clearOwnerKey();
      showSignIn('You signed out.');
    } catch {
      toast('Could not sign out. Try again.');
    } finally {
      els.signoutBtn.disabled = false;
    }
  }

  function init() {
    els.retryBtn.addEventListener('click', boot);
    els.refreshBtn.addEventListener('click', () => loadVisits());
    els.linkForm.addEventListener('submit', onLinkSubmit);
    els.signinForm.addEventListener('submit', onSigninSubmit);
    els.signoutBtn.addEventListener('click', onSignout);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !els.dashboardView.hidden) loadVisits();
    });
    boot();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();

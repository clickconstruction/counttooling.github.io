(function () {
  'use strict';
  const App = (window.App = window.App || {});

  // View-only mode (registry split #34) -- extracted from app.js. The whole
  // view-link session: the gated email prompt, the get-view-project Edge
  // Function fetch with the offline view-cache fallback, page/annotation
  // hydration, and the viewer-scale sharing layer (share-for-everyone via the
  // set-view-scale Edge Function, with a per-device temp fallback) plus the
  // owner-side "a viewer set this scale" must-clear notice.
  //
  // Boot (app.js init) awaits DOMContentLoaded before resolving
  // App.initViewOnlyMode, because this script loads after app.js. Deps are
  // read from App at call time; viewCache* / pdfjsLib are classic-script
  // globals.

  // Pending resolver for the email prompt; the global Escape handler
  // (app.js hotkeys) cancels through App.cancelViewLinkEmailPrompt.
  let viewLinkEmailResolve = null;
  App.cancelViewLinkEmailPrompt = () => {
    if (typeof viewLinkEmailResolve === 'function') {
      viewLinkEmailResolve(null);
      viewLinkEmailResolve = null;
    }
  };

  // The allowed email domain(s) for view links — config.js may set
  // window.VIEW_LINK_ALLOWED_DOMAINS (comma-separated; the Edge Function env
  // is the real gate). ONE fallback shared by every surface that names the
  // domain (B6, J14): the rejection message, the email-gate placeholder, and
  // the Share modal copy (share-links.js).
  function viewLinkDomains() {
    return (typeof window.VIEW_LINK_ALLOWED_DOMAINS === 'string' && window.VIEW_LINK_ALLOWED_DOMAINS)
      ? window.VIEW_LINK_ALLOWED_DOMAINS : 'clickplumbing.com';
  }
  // Wire the email-gate placeholder to the configured domain at load (the
  // static markup carries the default as a fallback).
  (function () {
    const input = document.getElementById('viewLinkEmailInput');
    if (input) input.placeholder = 'you@' + viewLinkDomains().split(',')[0].trim();
  })();

  // The three view-gate outcomes (email required, dead link, network failure)
  // share the #viewLinkDeadScreen card (app/index.html) — each state picks its
  // glyph/title/copy/action here. Glyphs are stroke icons on the accent-tinted
  // circle; ids/.visible semantics are unchanged so specs keep working.
  const VIEW_GATE_GLYPHS = {
    email: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
    dead: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 6.5l1-1a4 4 0 0 1 5.66 5.66l-2 2"/><path d="M10.5 17.5l-1 1a4 4 0 0 1-5.66-5.66l2-2"/><line x1="4" y1="4" x2="20" y2="20"/></svg>',
    retry: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><polyline points="21 3 21 8 16 8"/></svg>',
  };
  function showViewGateScreen(spec) {
    const icon = document.getElementById('viewLinkDeadIcon');
    if (icon) icon.innerHTML = VIEW_GATE_GLYPHS[spec.glyph] || '';
    const titleEl = document.getElementById('viewLinkDeadTitle');
    if (titleEl) titleEl.textContent = spec.title;
    const msg = document.getElementById('viewLinkDeadMessage');
    if (msg) msg.textContent = spec.message;
    const retry = document.getElementById('viewLinkDeadRetry');
    if (retry) {
      retry.style.display = spec.button ? '' : 'none';
      retry.textContent = spec.button || 'Retry';
      retry.onclick = spec.onButton || null;
    }
    const screen = document.getElementById('viewLinkDeadScreen');
    if (screen) screen.classList.add('visible');
  }

  // B6 (J13 J14): Cancel/Escape at the email gate shows the static card
  // instead of stranding the viewer in the empty editor. The button re-enters
  // the gate in place (no page reload — the flash of a full boot read as
  // broken); a failure after the re-entered email still lands on the failure
  // card, mirroring the app.js boot catch.
  function showViewEmailRequiredScreen(viewToken) {
    showViewGateScreen({
      glyph: 'email',
      title: 'This plan is shared privately',
      message: 'Enter your work email to open it. No account needed; it’s how the sender controls who can view.',
      button: 'Enter your email',
      onButton: () => {
        const screen = document.getElementById('viewLinkDeadScreen');
        if (screen) screen.classList.remove('visible');
        initViewOnlyMode(viewToken)
          .then(() => { App.updateUI && App.updateUI(); })
          .catch((e) => { console.warn('[View link]', e); showViewLinkFailure(e); });
      },
    });
  }

  // A viewer-set scale applies FOR EVERYONE: it is shared through the
  // set-view-scale Edge Function (token + email gated), which writes it into
  // the owner's project data with a viewerSet stamp so the owner gets a
  // must-clear notice on that page. If the share fails (offline / rejected),
  // the scale stays as a local temporary one -- stamped temp, remembered per
  // view token in localStorage (same pattern as view:hideMarks:<token>) and
  // restored only for pages the server has no scale for.
  function shareViewerScale(pageIdx) {
    const { state, updateUI, showToast, SUPABASE_ENABLED, SUPABASE_URL } = App;
    if (!state.isViewer) return;
    noteViewerTempScale(pageIdx);   // local-first: applies + persists the temp fallback
    const scale = state.pages[pageIdx]?.scale;
    if (!scale || !state.viewToken || !SUPABASE_ENABLED || !SUPABASE_URL) return;
    let email = '';
    try { email = (localStorage.getItem('view:allowed:' + state.viewToken) || '').trim(); } catch (_) {}
    if (!email) return;
    const payload = {
      token: state.viewToken,
      email,
      pageIndex: pageIdx,
      scale: {
        pixelsPerUnit: scale.pixelsPerUnit,
        unit: scale.unit,
        label: scale.label ?? null,
        refLine: scale.refLine ?? undefined,
        sheetSize: scale.sheetSize ?? undefined,
        correctionFactor: scale.correctionFactor ?? undefined,
      },
    };
    fetch(SUPABASE_URL + '/functions/v1/set-view-scale', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).then(async (res) => {
      if (!res.ok) throw new Error('share failed: ' + res.status);
      await res.json().catch(() => ({}));
      // Shared successfully: this is now the project's scale, not a temp one.
      const cur = state.pages[pageIdx]?.scale;
      if (cur) delete cur.temp;
      try {
        const key = 'view:scale:' + state.viewToken;
        const map = JSON.parse(localStorage.getItem(key) || '{}');
        delete map[pageIdx];
        localStorage.setItem(key, JSON.stringify(map));
      } catch (_) {}
      updateUI();
      showToast('Scale set for everyone viewing this plan');
    }).catch(() => {
      App.showToast('Couldn’t share the scale. It applies only on this device for now', 5000);
    });
  }
  function noteViewerTempScale(pageIdx) {
    const { state } = App;
    if (!state.isViewer) return;
    const scale = state.pages[pageIdx]?.scale;
    if (!scale) return;
    scale.temp = true;
    if (!state.viewToken) return;
    try {
      const key = 'view:scale:' + state.viewToken;
      const map = JSON.parse(localStorage.getItem(key) || '{}');
      map[pageIdx] = scale;
      localStorage.setItem(key, JSON.stringify(map));
    } catch (_) { /* storage may be unavailable */ }
  }
  function applyViewerTempScales() {
    const { state } = App;
    if (!state.viewToken) return;
    try {
      const map = JSON.parse(localStorage.getItem('view:scale:' + state.viewToken) || '{}');
      for (const [i, s] of Object.entries(map)) {
        const page = state.pages[+i];
        if (page && !page.scale && s && s.pixelsPerUnit) page.scale = { ...s, temp: true };
      }
    } catch (_) { /* corrupt/unavailable storage: just skip the restore */ }
  }

  // Owner-side notice: when a viewer shared a scale (scale.viewerSet stamped
  // by the set-view-scale Edge Function), the project owner gets a must-clear
  // modal every time they land on that page, until they acknowledge it (which
  // removes the stamp and persists via the normal dirty/save path -- hence
  // the checkout requirement, i.e. !state.isViewer).
  let viewerScaleNoticedPage = null;
  function maybeShowViewerScaleNotice() {
    const { state, showModal } = App;
    const pi = state.currentPage;
    if (viewerScaleNoticedPage !== pi) viewerScaleNoticedPage = null;   // left the noticed page
    const scale = state.pages[pi]?.scale;
    const vs = scale?.viewerSet;
    if (!vs || state.isViewer) return;
    const isOwner = !!(state.currentProjectId && state.supabaseSession?.user && state.projectOwnerId === state.supabaseSession.user.id);
    if (!isOwner) return;
    if (viewerScaleNoticedPage === pi) return;                          // already shown this visit
    viewerScaleNoticedPage = pi;
    const msg = document.getElementById('viewerScaleNoticeText');
    if (msg) {
      const pxLine = '1 ' + scale.unit + ' = ' + scale.pixelsPerUnit.toFixed(1) + ' px';
      const when = vs.at ? new Date(vs.at).toLocaleString() : null;
      msg.textContent = 'The scale on page ' + (pi + 1) + ' was set to '
        + (scale.label ? scale.label + ' (' + pxLine + ')' : pxLine)
        + ' by ' + (vs.email || 'a viewer') + (when ? ' on ' + when : '')
        + '. All lengths and tallies on this page use it.';
    }
    showModal('viewerScaleNoticeModal');
  }
  const viewerScaleNoticeOk = document.getElementById('viewerScaleNoticeOk');
  if (viewerScaleNoticeOk) viewerScaleNoticeOk.onclick = () => {
    const { state, markProjectDirty, hideModal, updateUI } = App;
    const scale = state.pages[state.currentPage]?.scale;
    if (scale && scale.viewerSet) { delete scale.viewerSet; markProjectDirty(); }
    hideModal('viewerScaleNoticeModal');
    updateUI();
  };

  // The work stays with its bid revision in ClickTooling. Each private viewer
  // reconstructs one robot's native counters and quick lines on a blank sheet.
  // Ignore caller styles, labels, paths and ids. Coordinates are thousandths
  // of the displayed PDF viewport, including its original orientation.
  function reviewMarks(page, work) {
    if (!work || !['Astra', 'Fable'].includes(work.side)
      || !Array.isArray(work.points) || !Array.isArray(work.lines)
      || work.points.length + work.lines.length > 2500) throw new Error('Invalid takeoff');
    const { width, height } = page.pdfPage.getViewport({ scale: 1 });
    const point = (x, y) => {
      if (![x, y].every(n => Number.isFinite(n) && n >= 0 && n <= 1000)) throw new Error('Off sheet');
      return { x: width * x / 1000, y: height * y / 1000 };
    };
    const segment = (v, n) => {
      if (!Array.isArray(v) || v.length !== n) throw new Error('Invalid trace');
      const a = point(v[0], v[1]), b = point(v[2], v[3]);
      if (a.x === b.x && a.y === b.y) throw new Error('Empty trace');
      return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    };
    const canvas = page.canvases[0], ann = canvas.annotations;
    canvas.name = work.side;
    if (work.scale != null) {
      const refLine = segment(work.scale, 5), feet = work.scale[4];
      const distance = Math.hypot(refLine.x2 - refLine.x1, refLine.y2 - refLine.y1);
      if (!Number.isFinite(feet) || feet < 0.01 || feet > 5000 || distance < 2) throw new Error('Invalid scale');
      page.scale = { pixelsPerUnit: distance / feet, unit: 'ft', refLine };
    }
    const color = work.side === 'Astra' ? '#0977da' : '#ac38bf';
    const marks = work.points.map((v, i) => {
      if (!Array.isArray(v) || v.length !== 2) throw new Error('Invalid counter');
      return { id: 'm_' + i, ...point(v[0], v[1]), group: null };
    });
    const lines = work.lines.map((v, i) => ({
      id: 'q_' + i, ...segment(v, 4), lineTypeId: 'run', group: null, color: null,
    }));
    App.state.counters = marks.length ? [{ id: 'mark', name: work.side, color, icon: 'M96 96h448v448H96z' }] : [];
    App.state.lineTypes = lines.length ? [{ id: 'run', name: work.side, color, curveStyle: 'straight' }] : [];
    ann.counterMarkers = marks.length ? { mark: marks } : {};
    ann.quickLines = lines;
    const feet = lines.length && page.scale
      ? lines.reduce((n, l) => n + App.getLineLengthFeetForTotals(l, 0, false, ann), 0) : null;
    return { state: 'opened', points: marks.length, lines: lines.length, feet, ppu: page.scale?.pixelsPerUnit || null };
  }


  // A one-use channel to the embedding Robot Review window. The sender
  // verifies the current question and prepares just its cited PDF page.
  // No link or identity is needed here: this path cannot fetch any project.
  App.initReviewSheet = function () {
    const { state } = App;
    state.isViewer = true;
    state.loadedViaViewLink = true;
    state.canCheckOut = false;
    App.updateUI();
    showViewGateScreen({ glyph: 'retry', title: 'Opening a sheet', message: 'Open a sheet number in Robot Review to view it here.' });
    if (window.parent === window) return;
    const origins = window.BidBasisModel.bidBasisTargetOrigins(location.origin);
    async function connect(event) {
      if (event.source !== window.parent || !origins.includes(event.origin)
        || !['clicktooling:review-sheet:1', 'clicktooling:takeoff:1'].includes(event.data) || event.ports.length !== 1) return;
      window.removeEventListener('message', connect);
      const takeoff = event.data === 'clicktooling:takeoff:1';
      const port = event.ports[0];
      port.onmessage = async ({ data }) => {
        port.onmessage = null;
        try {
          if (!(data?.pdf instanceof ArrayBuffer) || !data.pdf.byteLength || data.pdf.byteLength > 24 * 1024 * 1024
            || typeof data.sheet !== 'string' || !/^[A-Z]{1,3}[.-]?\d{1,4}(?:[.-]\d{1,4}){0,3}[A-Z]?$/.test(data.sheet)) throw new Error('Invalid sheet');
          const pdf = await App.getPdfDocument(data.pdf).promise;
          if (pdf.numPages !== 1) {
            await pdf.destroy();
            throw new Error('Expected one sheet');
          }
          state.pages = await App.buildBlankPagesFromPdf(pdf, data.sheet);
          state.pages[0].label = data.sheet;
          state.activeCanvasIdByPage[0] = state.pages[0].canvases[0].id;
          state.currentPage = 0;
          const receipt = takeoff ? reviewMarks(state.pages[0], data.work) : 'opened';
          state.currentProjectName = takeoff ? data.work.side + ' · ' + data.sheet : data.sheet;
          document.body.classList.add('has-pdf');
          document.getElementById('viewLinkDeadScreen').classList.remove('visible');
          App.updateUI();
          App.fitZoom();
          App.renderPdf();
          port.postMessage(receipt);
        } catch (_) {
          port.postMessage('failed');
        } finally {
          port.close();
        }
      };
      port.postMessage('ready');
    }
    window.addEventListener('message', connect);
  };

  async function initViewOnlyMode(viewToken) {
    const {
      state, showModal, hideModal, updateUI, SUPABASE_URL,
      clearPdfBitmapCache, uid, makeAnnotations, ensureGroupColors,
      saveUserCustomIcons, applyPageAnnotationsFromData,
      reconcileOrphanedCountersAndLineTypes, clearUndoStacks,
      clearCheckoutExpiredAttention, fitZoom, renderPdf,
    } = App;
    const allowedEmail = localStorage.getItem('view:allowed:' + viewToken);
    let email = allowedEmail ? allowedEmail.trim() : '';
    // Viewer grant (2026-09-06): `&g=` on the link means PipeTooling vouched for
    // this viewer (a sub opening plans from their portal). Skip the email gate
    // and send the grant; if the server refuses it (stale, wrong link, secret
    // rotated) drop to the gate exactly as before.
    let grant = '';
    try { grant = (new URLSearchParams(window.location.search || '').get('g') || '').trim(); } catch (_) {}
    if (grant && !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(grant)) grant = '';

    function showViewEmailModal(keepError) {
      return new Promise((resolve) => {
        const modal = document.getElementById('viewLinkEmailModal');
        const input = document.getElementById('viewLinkEmailInput');
        const errEl = document.getElementById('viewLinkEmailError');
        const submitBtn = document.getElementById('viewLinkEmailSubmit');
        const cancelBtn = document.getElementById('viewLinkEmailCancel');
        if (!modal || !input) { resolve(null); return; }
        viewLinkEmailResolve = resolve;
        // keepError: re-shown after a domain_restricted rejection -- the caller
        // just set the message; clearing it here made the modal reappear with
        // no explanation (looked like an endless silent loop).
        if (!keepError) errEl.style.display = 'none';
        input.value = email || '';
        input.focus();
        showModal('viewLinkEmailModal');
        const done = (val) => {
          viewLinkEmailResolve = null;
          hideModal('viewLinkEmailModal');
          resolve(val);
        };
        submitBtn.onclick = () => {
          const val = (input.value || '').trim().toLowerCase();
          if (!val) {
            errEl.textContent = 'Enter your email';
            errEl.style.display = 'block';
            return;
          }
          email = val;
          done(val);
        };
        if (cancelBtn) cancelBtn.onclick = () => done(null);
        input.onkeydown = (e) => { if (e.key === 'Enter') submitBtn.click(); };
      });
    }

    if (!email && !grant) {
      await showViewEmailModal();
      // B6 (J13 J14): Cancel/Escape at the gate used to strand the viewer in
      // the empty editor — a wall of tools with nothing behind them. The
      // static card says what's needed and how to try again.
      if (!email) { showViewEmailRequiredScreen(viewToken); return; }
    }

    const domainMsg = viewLinkDomains();

    async function fetchViewProject(useEmail) {
      const res = await fetch(SUPABASE_URL + '/functions/v1/get-view-project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(grant ? { token: viewToken, grant } : { token: viewToken, email: useEmail })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.error === 'grant_invalid') {
          // The grant is spent or does not fit this link: forget it and let the
          // email gate take over (the gate shows the server's message).
          const err = { grantInvalid: true, message: data.message || 'This plans link needs a fresh open from your portal, or enter your email to view.' };
          throw err;
        }
        if (data.error === 'domain_restricted') {
          const err = { domainRestricted: true, message: data.message || 'Access restricted to ' + domainMsg };
          throw err;
        }
        // 4xx = the server itself rejected the link (not found / revoked /
        // gone / forbidden) — tag it "dead" so the failure screen shows the
        // inactive copy and the cache fallback below is skipped. 5xx stays
        // untagged (transient server trouble — retryable, cache still serves),
        // and a network failure never reaches here (fetch rejects untagged).
        const dead = res.status >= 400 && res.status < 500;
        const err = new Error(data.message
          || (data.error === 'email_required' ? 'Email required' : 'Failed to load'));
        if (dead) err.viewLinkDead = true;
        throw err;
      }
      return data;
    }

    const cachedMeta = await viewCacheGetMeta(viewToken);
    const cachedBlob = cachedMeta ? await viewCacheGet(viewToken, cachedMeta.pdfHash) : null;
    const cachedProjectData = (cachedBlob && cachedMeta && cachedMeta.data && cachedMeta.projectId)
      ? { projectId: cachedMeta.projectId, name: cachedMeta.name, data: cachedMeta.data, pdfHash: cachedMeta.pdfHash, updatedAt: cachedMeta.updatedAt ?? null, externalRef: cachedMeta.externalRef ?? null }
      : null;

    // Revalidate against the server even on a cache hit, so a viewer isn't pinned to a stale
    // snapshot after the owner re-saves (rotation/marks change without changing the PDF hash).
    // Fall back to the cached snapshot only when the server is unreachable (offline); a
    // domain-restriction error always blocks (access may have been revoked).
    let projectData = null;
    while (true) {
      try {
        projectData = await fetchViewProject(email);
        // A granted viewer is not remembered as an allowed email; the grant is
        // re-minted by the portal on every open.
        if (!grant) localStorage.setItem('view:allowed:' + viewToken, email);
        break;
      } catch (e) {
        if (e && e.grantInvalid) {
          grant = '';
          const errEl = document.getElementById('viewLinkEmailError');
          if (errEl) { errEl.textContent = e.message; errEl.style.display = 'block'; }
          email = await showViewEmailModal(true);
          if (!email) { showViewEmailRequiredScreen(viewToken); return; }
        } else if (e && e.domainRestricted) {
          const errEl = document.getElementById('viewLinkEmailError');
          if (errEl) { errEl.textContent = e.message; errEl.style.display = 'block'; }
          email = await showViewEmailModal(true);
          if (!email) { showViewEmailRequiredScreen(viewToken); return; }
        } else if (cachedProjectData && !(e && e.viewLinkDead)) {
          projectData = cachedProjectData;   // offline / transient -- use the cached snapshot
          break;
        } else {
          throw e;
        }
      }
    }

    const d = projectData.data || {};
    let buf;
    const blobHashMatches = !!(cachedBlob && cachedMeta && projectData.projectId === cachedMeta.projectId && (projectData.pdfHash || null) === (cachedMeta.pdfHash || null));
    if (blobHashMatches) {
      // PDF unchanged -- reuse the cached blob (no re-download), but refresh the cached data
      // snapshot if the server returned a fresher copy.
      buf = await cachedBlob.arrayBuffer();
      if (projectData !== cachedProjectData && (projectData.updatedAt ?? null) !== (cachedMeta.updatedAt ?? null)) {
        viewCachePut(viewToken, cachedBlob, projectData.pdfHash || null, { projectId: projectData.projectId, name: projectData.name, data: d, updatedAt: projectData.updatedAt ?? null, externalRef: projectData.externalRef ?? null });
      }
    } else if (projectData.pdfSignedUrl) {
      const pdfRes = await fetch(projectData.pdfSignedUrl);
      if (!pdfRes.ok) throw new Error('Failed to load PDF');
      buf = await pdfRes.arrayBuffer();
      const blob = new Blob([buf], { type: 'application/pdf' });
      viewCachePut(viewToken, blob, projectData.pdfHash || null, { projectId: projectData.projectId, name: projectData.name, data: d, updatedAt: projectData.updatedAt ?? null, externalRef: projectData.externalRef ?? null });
    } else if (cachedBlob) {
      buf = await cachedBlob.arrayBuffer();   // cache fallback with no fresh signed URL
    } else {
      throw new Error('No PDF available');
    }

    const pdf = await App.getPdfDocument(buf).promise;
    clearPdfBitmapCache();
    state.pages = [];
    // B6 (J12 J14): page labels carry the plan name, not a hardcoded
    // "document.pdf" — the viewer's Pages sidebar / report headings should say
    // which plan this is (restore-last-session.js fixes the same root cause).
    state.pages = await App.buildBlankPagesFromPdf(pdf, projectData.name || 'Untitled');
    state.pages.forEach((pg, i) => { state.activeCanvasIdByPage[i] = pg.canvases[0].id; });
    App.hydrateStateFromProjectData(d);   // the shared intake (annotation-model.js)
    reconcileOrphanedCountersAndLineTypes();
    state.currentProjectId = projectData.projectId;
    state.currentProjectName = projectData.name || 'Untitled';
    state.currentProjectExternalRef = projectData.externalRef || null;
    state.currentProjectUpdatedAt = projectData.updatedAt || null;
    state.pdfStoragePath = null;
    state.pdfBuffer = null;
    state.pdfBufferSize = 0;
    state.pdfHash = projectData.pdfHash || null;
    clearUndoStacks();
    state.loadedViaViewLink = true;
    state.viewToken = viewToken;
    state.hideMarks = localStorage.getItem('view:hideMarks:' + viewToken) === '1';
    state.showDropSizes = localStorage.getItem('view:dropSizes:' + viewToken) === '1';
    applyViewerTempScales();   // restore this device's temp scales (owner scale wins)
    state.isViewer = true;
    state.canCheckOut = false;
    state.checkedOutBy = null;
    state.checkedOutAt = null;
    state.checkedOutEmail = null;
    state.projectOwnerId = null;
    state.currentPage = 0;
    try { clearCheckoutExpiredAttention(); } catch (_) {}
    document.body.classList.add('has-pdf');
    fitZoom();
    renderPdf();
    updateUI();
  }

  // Full-screen failure surface for a dead/revoked/unreachable view link
  // (T1-12). Owns #viewLinkDeadScreen (app/index.html) — deliberately NOT a
  // .modal-overlay: not dismissable, nothing behind it worth revealing. app.js's
  // boot catch delegates here defensively (toast fallback if this file failed
  // to load). "Dead" = server-confirmed 4xx (the viewLinkDead tag stamped in
  // fetchViewProject); anything else (network failure, 5xx, PDF fetch failure)
  // is retryable — the whole boot IS the retry loop, so Retry just reloads.
  function showViewLinkFailure(err) {
    const dead = !!(err && err.viewLinkDead);
    showViewGateScreen(dead ? {
      glyph: 'dead',
      title: 'This link isn’t active anymore',
      message: 'Ask the person who sent this plan for a new link.',
      button: null,
    } : {
      glyph: 'retry',
      title: 'Couldn’t load this plan',
      message: 'Check your connection and try again.',
      button: 'Retry',
      onButton: () => window.location.reload(),
    });
    // Signed-in sessions only (logUserEvent no-ops otherwise) — the anonymous
    // GC emits nothing; server-side dead-token logging is a follow-up.
    App.logUserEvent && App.logUserEvent('view_link_dead', null, { reason: dead ? 'inactive' : 'network' });
  }

  App.shareViewerScale = shareViewerScale;
  App.noteViewerTempScale = noteViewerTempScale;
  App.applyViewerTempScales = applyViewerTempScales;   // viewer-scale.spec.js test seam
  App.maybeShowViewerScaleNotice = maybeShowViewerScaleNotice;
  App.showViewLinkFailure = showViewLinkFailure;
  App.initViewOnlyMode = initViewOnlyMode;
})();

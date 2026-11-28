/* setlists.js — Setlists tab: list + full detail page with drag reorder, auto-save */
(function () {

// Monday-first display order for the day-filter picker (data is still
// indexed Date#getDay()-style, i.e. 0 = Sunday, under the hood).
const DAY_PICKER_ORDER = [1, 2, 3, 4, 5, 6, 0];

// Sentinel band-filter value meaning "setlists with no band set", distinct
// from null (no filter — show everything).
const NO_BAND = '__no_band__';

// The "share" mark: three nodes joined by two lines.
const SHARE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4"/><path d="M15.4 6.5l-6.8 4"/></svg>`;
// All the menu icons use inline SVG, not text/emoji glyphs — plain Unicode
// symbol characters render with inconsistent weight/style across platform
// fonts (and true emoji like 🗑 ignore `color` entirely, rendering full-color
// on most platforms), so a mixed set never looks visually uniform.
const TRASH_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M6 7l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13"/><path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/></svg>`;
const CLIPBOARD_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2"/></svg>`;
const LINK_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`;
const REFRESH_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/></svg>`;
const DOWNLOAD_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 21h16"/></svg>`;
const UPLOAD_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21V9"/><path d="M7 14l5-5 5 5"/><path d="M4 21h16"/></svg>`;
const EDIT_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;
const LIST_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/></svg>`;
// A solid, exactly-centered plus (two crossing bars on the 24x24 midpoint)
// for the FAB — a text "+" glyph sits off-center by a pixel or two due to
// font metrics/baseline, which is visible at the FAB's size.
const PLUS_ICON = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7V4z"/></svg>`;
// Marks a text entry (announcements, readings, …) on the detail page, in
// place of the "-- " prefix that plain-text shares still use.
const TEXT_ENTRY_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`;
// Live-mode toggle: a play mark to enter live mode, a pencil to go back to editing.
const LIVE_ICON = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.52.85l10.4-6.5a1 1 0 0 0 0-1.7L9.52 4.65A1 1 0 0 0 8 5.5z"/></svg>`;
const BACK_ICON =`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>`;

function createSetlistsTab(container, ctx) {
  const { el, clear, toast, debounce, normalizeForSearch, setlistNameFromDate, weekdayNameFromJSDate, dmyDateFromJSDate, weekdayNames, parseDateInput, describeDbError, confirmDestructive, confirmAction } = UI;

  let setlists = [];
  let query = '';
  let dayFilter = null;
  let bandFilter = null;
  // Id of the setlist currently shown in the detail view, or null when the
  // list view is what's showing. Tab-switching only toggles the whole tab's
  // container display:none — it never touches listView/detailView inside
  // it — so a detail view left open before switching to Songs is still the
  // active sub-view when you switch back, and needs its own re-render (not
  // just renderList()) to pick up a change made while you were away, e.g.
  // adding a song to it from the Songs tab's swipe-to-add sheet.
  let openDetailId = null;
  // Live mode strips the detail page down to just the items (no title/
  // subtitle, drag handles, swipe actions or add bar) for use on stage.
  // Kept at tab level so it survives re-renders of the open setlist (e.g. a
  // background refresh), and reset whenever a setlist is opened.
  let liveMode = false;

  // Two child views inside container: list and detail
  const listView  = el('div', { class: 'page-view' });
  const detailView = el('div', { class: 'page-view page-view--hidden' });
  container.appendChild(listView);
  container.appendChild(detailView);

  // Re-renders the open detail view from the current in-memory `setlists`
  // (already up to date by the time this is called) if that's what's
  // actually showing right now — a no-op otherwise.
  function refreshOpenDetail() {
    if (openDetailId === null || detailView.classList.contains('page-view--hidden')) return;
    const fresh = setlists.find(s => s.id === openDetailId);
    if (fresh) renderDetail(fresh);
  }

  async function load() {
    setlists = await DB.getSetlists();
    renderList();
    refreshOpenDetail();
  }

  function refresh() {
    renderList();
    refreshOpenDetail();
  }

  function getSongById(id) {
    return ctx.getSongs().find(s => s.id === id) || null;
  }

  // Admins can manage any setlist; everyone else only their own. A setlist
  // saved before ownership existed (ownerId missing) has no owner to match,
  // so only an admin can touch it until it's re-saved and gets one stamped.
  function canManage(sl) {
    const user = Auth.currentUser();
    return Auth.isAdmin() || !!(user && sl.ownerId === user.uid);
  }

  // Default "band" for a newly-created setlist — the creator's own Google
  // account name, so a setlist is always attributed to someone by default.
  function defaultBandName() {
    const user = Auth.currentUser();
    return (user && (user.displayName || user.email)) || '';
  }

  // Default setlist name for a given date — a Sunday defaults to its AM
  // service (matching openSetlistFormSheet's own default), so a brand-new
  // Sunday setlist's pre-filled name already reads e.g. "20 iulie 26 AM".
  function defaultNameForDate(dateStr) {
    const isSunday = parseDateInput(dateStr).getDay() === 0;
    return setlistNameFromDate(dateStr) + (isSunday ? ' AM' : '');
  }

  // ── Auto-save ──────────────────────────────────────────────────────────
  async function autoSave(setlist) {
    setlist.updatedAt = Date.now();
    try {
      await DB.saveSetlist(setlist);
    } catch (err) {
      toast(describeDbError(err), { variant: 'danger' });
      throw err;
    }
    const idx = setlists.findIndex(s => s.id === setlist.id);
    if (idx >= 0) setlists[idx] = setlist; else setlists.push(setlist);
  }

  // ── Page transitions ───────────────────────────────────────────────────
  function showDetail(setlist, opts) {
    openDetailId = setlist.id;
    liveMode = false;
    renderDetail(setlist);
    listView.classList.add('page-view--hidden');
    detailView.classList.remove('page-view--hidden');
    detailView.classList.add('page-view--slide-in');
    requestAnimationFrame(() => detailView.classList.remove('page-view--slide-in'));
    const state = { view: 'setlist-detail' };
    // When coming from a sheet we just closed (see createNewSetlist), that
    // sheet already owns the current history entry — replace it instead of
    // pushing a new one, since pushState racing an in-flight history.back()
    // from closeSheet() corrupts the stack (one push effectively gets lost).
    if (opts && opts.replace) history.replaceState(state, '');
    else history.pushState(state, '');
    reloadOpenSetlist(setlist);
  }

  // The detail view first renders from the in-memory copy (loaded once at
  // startup) so it opens instantly, then re-fetches this one setlist and
  // re-renders if someone else in the group changed it since. Skipped if
  // the view moved on, a local save already happened, or the user is mid-
  // interaction (a sheet open or a drag running) — re-rendering then would
  // leave that sheet's closure holding a stale draft that could overwrite
  // the fresh data on its next save.
  async function reloadOpenSetlist(shown) {
    let fresh;
    try {
      fresh = await DB.getSetlist(shown.id);
    } catch (err) {
      return; // offline or similar — keep showing the cached copy
    }
    if (openDetailId !== shown.id) return;
    const current = setlists.find(s => s.id === shown.id);
    if (current && current !== shown) return;
    if (document.querySelector('.sheet-backdrop, .drag-item--dragging')) return;

    if (!fresh) {
      setlists = setlists.filter(s => s.id !== shown.id);
      toast('This setlist was deleted', { variant: 'danger' });
      history.back();
      return;
    }
    if (JSON.stringify(fresh) === JSON.stringify(shown)) return;

    const idx = setlists.findIndex(s => s.id === fresh.id);
    if (idx >= 0) setlists[idx] = fresh; else setlists.push(fresh);
    // A song another member just added to this setlist may not be in the
    // Songs tab's cache yet either.
    const missingSong = (fresh.items || []).some(i => i.songId && !getSongById(i.songId));
    if (missingSong && ctx.refreshSongs) {
      try { await ctx.refreshSongs(); } catch (err) { /* keep going */ }
      if (document.querySelector('.sheet-backdrop, .drag-item--dragging')) return;
    }
    refreshOpenDetail();
  }

  function showList() {
    openDetailId = null;
    window.setPageBackHandler(null);
    listView.classList.remove('page-view--hidden');
    detailView.classList.add('page-view--slide-out');
    setTimeout(() => {
      detailView.classList.add('page-view--hidden');
      detailView.classList.remove('page-view--slide-out');
      clear(detailView);
    }, 260);
    renderList(); // refresh list (name/date may have changed)
  }

  // Matches the setlist's own name, or the title of any song it contains
  // (free-text entries don't count — only actual song references).
  function setlistMatchesQuery(sl, q) {
    if (normalizeForSearch(sl.name).includes(q)) return true;
    return (sl.items || []).some(item => {
      if (item.type !== 'song') return false;
      const song = getSongById(item.songId);
      return !!song && normalizeForSearch(song.title).includes(q);
    });
  }

  // #app (not the page) is the actual scroll container — see the Songs
  // tab's A-Z scrubber for the same pattern. Applying a filter should
  // always land back at the top of the (now-different) results, not
  // wherever the previous list happened to be scrolled to.
  function scrollListToTop() {
    const scroller = document.getElementById('app');
    if (scroller) scroller.scrollTo({ top: 0, behavior: 'auto' });
  }

  // ── List view ──────────────────────────────────────────────────────────
  function getFiltered() {
    let list = setlists;
    if (query.trim()) {
      const q = normalizeForSearch(query.trim());
      list = list.filter(sl => setlistMatchesQuery(sl, q));
    }
    if (dayFilter !== null) list = list.filter(sl => dayBucketForSetlist(sl) === dayFilter);
    if (bandFilter === NO_BAND) list = list.filter(sl => !sl.band);
    else if (bandFilter !== null) list = list.filter(sl => sl.band === bandFilter);
    list = [...list];
    list.sort((a, b) => setlistSortKey(b) - setlistSortKey(a));
    return list;
  }

  // Setlists saved before the date field existed fall back to their
  // last-modified time, so sorting/filtering/display all keep working.
  function getSetlistDate(sl) {
    return sl.date ? parseDateInput(sl.date) : new Date(sl.updatedAt || sl.createdAt || Date.now());
  }

  function setlistSortKey(sl) {
    return getSetlistDate(sl).getTime();
  }

  // Day-filter bucket: just the weekday — AM/PM Sunday setlists are filtered
  // together under one "Duminică" bucket, since a per-service split filter
  // turned out to be more granular than useful in practice.
  function dayBucketForSetlist(sl) {
    return getSetlistDate(sl).getDay();
  }

  function dayBucketLabel(bucket) {
    return weekdayNames[bucket];
  }

  // "<weekday>, <date>" or "<weekday>, <date> · <band>" — used for both the
  // list card and the detail page header. Sunday setlists with a service
  // picked show "Duminică AM"/"Duminică PM" instead of the plain weekday.
  function setlistSubtitle(sl) {
    const date = getSetlistDate(sl);
    let weekday = weekdayNameFromJSDate(date);
    if (date.getDay() === 0 && sl.sundayService) weekday += ' ' + sl.sundayService;
    const when = `${weekday}, ${dmyDateFromJSDate(date)}`;
    return sl.band ? `${when} · ${sl.band}` : when;
  }

  // The "-- " marker is a display/share-time affordance, not stored data —
  // item.text holds just the raw content. Strips any pre-existing "--"
  // prefix first (with or without a space) so entries saved by an older
  // version of the app, which did store the prefix, don't end up doubled.
  function withTextEntryPrefix(val) {
    return '-- ' + val.replace(/^--\s*/, '');
  }

  function withoutTextEntryPrefix(val) {
    return String(val || '').replace(/^--\s*/, '');
  }

  function getAvailableBands() {
    return [...new Set(setlists.map(sl => sl.band).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  }

  function getAvailableDays() {
    const present = new Set(setlists.map(dayBucketForSetlist));
    return DAY_PICKER_ORDER.filter(d => present.has(d));
  }

  function renderList() {
    clear(listView);

    const header = el('div', { class: 'app-header' },
      el('div', { class: 'app-header-top' },
        el('h1', { class: 'app-title' },
          el('span', { class: 'mark', html: LIST_ICON }),
          'Setlists',
          el('span', { class: 'title-count' }, `(${setlists.length})`)
        ),
        el('button', { class: 'kebab-btn', title: 'More options', onclick: openSetlistsMenu }, '⋮')
      ),
      el('div', { class: 'searchbar' },
        el('input', {
          type: 'search',
          placeholder: 'Search setlists…',
          value: query,
          oninput: debounce((e) => { query = e.target.value; renderListItems(); scrollListToTop(); }, 150)
        })
      ),
      el('div', { class: 'sort-row' },
        el('button', {
          class: 'chip-btn' + (dayFilter !== null ? ' is-active' : ''),
          onclick: openDayFilterPicker
        }, (dayFilter !== null ? dayBucketLabel(dayFilter) : 'All days') + ' ▾'),
        el('button', {
          class: 'chip-btn' + (bandFilter !== null ? ' is-active' : ''),
          onclick: openBandFilterPicker
        }, (bandFilter === null ? 'All bands' : bandFilter === NO_BAND ? 'No band' : bandFilter) + ' ▾')
      )
    );
    listView.appendChild(header);

    const main = el('div', { class: 'app-main' });
    listView.appendChild(main);
    const listWrap = el('div');
    main.appendChild(listWrap);
    renderListItemsInto(listWrap);

    listView.appendChild(
      el('button', { class: 'fab', title: 'New setlist', onclick: createNewSetlist }, el('span', { html: PLUS_ICON }))
    );

    function renderListItems() { renderListItemsInto(listWrap); }
  }

  // ── Day/band filter pickers ─────────────────────────────────────────────
  function openDayFilterPicker() {
    const days = getAvailableDays();
    if (!days.length) {
      openSheet('Filter by day',
        el('p', { class: 'field-hint', style: 'padding:14px 0' }, 'No setlists yet.'),
        null);
      return;
    }
    const options = [null, ...days];
    const listEl = el('div', { class: 'picker-list' },
      ...options.map(day => el('div', {
        class: 'picker-row' + (dayFilter === day ? ' is-selected' : ''),
        onclick: () => { dayFilter = day; closeSheet(); renderList(); scrollListToTop(); }
      }, el('div', { class: 'picker-row-title' }, day === null ? 'All days' : dayBucketLabel(day))))
    );
    openSheet('Filter by day', listEl, null);
  }

  function openBandFilterPicker() {
    const bands = getAvailableBands();
    if (!bands.length) {
      openSheet('Filter by band',
        el('p', { class: 'field-hint', style: 'padding:14px 0' }, 'No setlists have a band name yet.'),
        null);
      return;
    }
    const hasUnbanded = setlists.some(sl => !sl.band);
    const options = [null, ...(hasUnbanded ? [NO_BAND] : []), ...bands];
    const listEl = el('div', { class: 'picker-list' },
      ...options.map(band => el('div', {
        class: 'picker-row' + (bandFilter === band ? ' is-selected' : ''),
        onclick: () => { bandFilter = band; closeSheet(); renderList(); scrollListToTop(); }
      }, el('div', { class: 'picker-row-title' }, band === null ? 'All bands' : band === NO_BAND ? 'No band' : band)))
    );
    openSheet('Filter by band', listEl, null);
  }

  function renderListItemsInto(wrap) {
    clear(wrap);
    const list = getFiltered();
    if (setlists.length === 0) {
      wrap.appendChild(emptyState('☰', 'No setlists yet', 'Create your first setlist from songs you\u2019ve added.'));
      return;
    }
    if (list.length === 0) {
      wrap.appendChild(emptyState('🔍', 'No matches', 'Try a different search term.'));
      return;
    }
    const listEl = el('div', { class: 'list' });
    list.forEach(sl => listEl.appendChild(setlistCard(sl)));
    wrap.appendChild(listEl);
  }

  function setlistCard(sl) {
    return el('div', { class: 'setlist-card', onclick: () => showDetail(sl) },
      el('h3', { class: 'setlist-card-title' }, sl.name || 'Untitled setlist'),
      el('div', { class: 'setlist-card-sub' }, setlistSubtitle(sl))
    );
  }

  // Shared date+name sheet for both creating and editing a setlist. Both
  // fields are mandatory — onSubmit only fires once each has a value.
  function openSetlistFormSheet({ title, dateValue, nameValue, bandValue, bandLocked, sundayServiceValue, submitLabel, onSubmit }) {
    let sundayService = sundayServiceValue || null;

    // Regenerates the name from the date (+ " AM"/" PM" on a Sunday) —
    // only wired to fire on an explicit date/service change, never on the
    // sheet's initial open, so editing an existing setlist never silently
    // overwrites its current (possibly custom) title.
    function updateNameFromDate() {
      const isSunday = parseDateInput(dateInput.value).getDay() === 0;
      const base = setlistNameFromDate(dateInput.value);
      nameInput.value = isSunday && sundayService ? `${base} ${sundayService}` : base;
    }

    const dateInput = el('input', {
      type: 'date',
      value: dateValue,
      onchange: () => { syncSundayField(); updateNameFromDate(); }
    });
    const nameInput = el('input', { type: 'text', placeholder: 'e.g. Sunday Morning', value: nameValue });
    // Regular users' setlists are always attributed to themselves — locked
    // to their own Google name rather than editable. Admins can still see/
    // change it, just pre-filled with their own name as a starting point.
    const bandInput = el('input', {
      type: 'text', placeholder: 'e.g. Youth Band', value: bandValue || '',
      disabled: bandLocked || undefined
    });

    const amBtn = el('button', { type: 'button', class: 'segmented-btn', onclick: () => { sundayService = 'AM'; updateSundayButtons(); updateNameFromDate(); } }, 'AM');
    const pmBtn = el('button', { type: 'button', class: 'segmented-btn', onclick: () => { sundayService = 'PM'; updateSundayButtons(); updateNameFromDate(); } }, 'PM');
    function updateSundayButtons() {
      amBtn.classList.toggle('is-active', sundayService === 'AM');
      pmBtn.classList.toggle('is-active', sundayService === 'PM');
    }
    const sundayField = formField('Service', el('div', { class: 'segmented-toggle' }, amBtn, pmBtn));

    // Only relevant when the picked date is a Sunday — hidden otherwise.
    // Defaults to AM the moment it becomes relevant, so a Sunday setlist
    // is never left ambiguous without forcing an extra tap most of the time.
    function syncSundayField() {
      const isSunday = parseDateInput(dateInput.value).getDay() === 0;
      sundayField.style.display = isSunday ? '' : 'none';
      if (isSunday && !sundayService) sundayService = 'AM';
      updateSundayButtons();
    }
    syncSundayField();

    const body = el('div', null,
      formField('Date', dateInput),
      sundayField,
      formField('Setlist name', nameInput),
      formField('Band name', bandInput, bandLocked ? 'Setlists are attributed to your account' : 'Optional')
    );
    const footer = el('div', { class: 'sheet-footer' },
      el('button', {
        class: 'btn btn--primary btn--block',
        onclick: () => {
          const date = dateInput.value;
          const name = nameInput.value.trim();
          const band = bandInput.value.trim();
          if (!date) { toast('Date is required', { variant: 'danger' }); return; }
          if (!name) { toast('Setlist name is required', { variant: 'danger' }); return; }
          const isSunday = parseDateInput(date).getDay() === 0;
          if (isSunday && !sundayService) { toast('Please select AM or PM', { variant: 'danger' }); return; }
          onSubmit({ date, name, band, sundayService: isSunday ? sundayService : null });
        }
      }, submitLabel)
    );
    openSheet(title, body, footer);
  }

  function createNewSetlist() {
    const todayStr = FileUtil.dateStamp();
    openSetlistFormSheet({
      title: 'New setlist',
      dateValue: todayStr,
      nameValue: defaultNameForDate(todayStr),
      bandValue: defaultBandName(),
      bandLocked: !Auth.isAdmin(),
      submitLabel: 'Create',
      onSubmit: async ({ date, name, band, sundayService }) => {
        const sl = { id: DB.uid(), name, date, band, sundayService, items: [], createdAt: Date.now(), updatedAt: Date.now() };
        try {
          await DB.saveSetlist(sl);
        } catch (err) { toast(describeDbError(err), { variant: 'danger' }); return; }
        setlists.push(sl);
        closeSheet(true, true);
        showDetail(sl, { replace: true });
      }
    });
  }

  function emptyState(glyph, title, body) {
    return el('div', { class: 'empty-state' },
      el('div', { class: 'glyph' }, glyph),
      el('h3', null, title),
      el('p', null, body)
    );
  }

  // ── Detail view ────────────────────────────────────────────────────────
  function renderDetail(setlist) {
    clear(detailView);

    // Working copy
    const draft = { ...setlist, items: (setlist.items || []).map(i => ({ ...i })) };
    const editable = canManage(draft);
    // Whether rows get drag handles, swipe actions and drag-sort right now.
    const canEditItems = () => editable && !liveMode;

    // ---- Header (title + weekday/band subtitle) ----
    const titleEl = el('h2', { class: 'detail-header-title' }, draft.name || 'Untitled setlist');
    const subEl = el('div', { class: 'detail-header-sub' }, setlistSubtitle(draft));

    function openEditSetlistSheet() {
      // Same lock as creation: a regular user's setlist stays attributed to
      // them, resynced to their current Google name even if it drifted (e.g.
      // edited before this existed, or their account name changed since).
      // Admins still see/edit whatever's actually stored.
      const isAdmin = Auth.isAdmin();
      openSetlistFormSheet({
        title: 'Edit setlist',
        dateValue: draft.date || FileUtil.dateStamp(),
        nameValue: draft.name || '',
        bandValue: isAdmin ? (draft.band || '') : defaultBandName(),
        bandLocked: !isAdmin,
        sundayServiceValue: draft.sundayService || null,
        submitLabel: 'Save',
        onSubmit: async ({ date, name, band, sundayService }) => {
          draft.date = date;
          draft.name = name;
          draft.band = band;
          draft.sundayService = sundayService;
          titleEl.textContent = draft.name;
          subEl.textContent = setlistSubtitle(draft);
          closeSheet();
          await autoSave(draft);
        }
      });
    }

    function handleBack() {
      showList();
    }
    function registerBackHandler() {
      window.setPageBackHandler(function onPageBack() {
        if (container.style.display === 'none') {
          // Not the active tab — the browser still consumed a history step,
          // so push it right back or the detail view breaks once this tab
          // is shown again (an extra back press would exit the app instead
          // of the view).
          window.setPageBackHandler(onPageBack);
          history.pushState({ view: 'setlist-detail' }, '');
          return;
        }
        handleBack();
      });
    }
    registerBackHandler();

    const modeBtn = el('button', { class: 'mode-toggle-btn', onclick: toggleLiveMode });
    function updateModeUI() {
      detailView.classList.toggle('is-live', liveMode);
      clear(modeBtn);
      modeBtn.appendChild(el('span', { class: 'mode-toggle-icon', html: liveMode ? EDIT_ICON : LIVE_ICON }));
      modeBtn.appendChild(el('span', null, liveMode ? 'Edit' : 'Live'));
      modeBtn.classList.toggle('is-live', liveMode);
      modeBtn.title = liveMode ? 'Switch to edit mode' : 'Switch to live mode';
      modeBtn.setAttribute('aria-pressed', String(liveMode));
    }
    function toggleLiveMode() {
      liveMode = !liveMode;
      updateModeUI();
      renderItems();
    }
    updateModeUI();

    const topBar = el('div', { class: 'detail-topbar' },
      el('button', { class: 'detail-back-btn', onclick: () => history.back(), title: 'Back' },
        el('span', { html: BACK_ICON })
      ),
      el('div', { class: 'detail-topbar-actions' },
        modeBtn,
        el('button', {
          class: 'kebab-btn',
          title: 'Share setlist',
          onclick: () => openShareMenu(draft)
        }, el('span', { html: SHARE_ICON })),
        // Nothing in this menu applies to a setlist you can't manage.
        editable ? el('button', {
          class: 'kebab-btn',
          title: 'More options',
          onclick: () => openDetailMenu(draft, openEditSetlistSheet)
        }, '⋮') : null
      )
    );
    detailView.appendChild(topBar);

    const detailHeader = el('div', { class: 'detail-header' }, titleEl, subEl);
    detailView.appendChild(detailHeader);

    // ---- Items list ----
    const itemsWrap = el('div', { class: 'detail-items' });
    detailView.appendChild(itemsWrap);

    // ---- Add bar ---- (view-only for a setlist you don't own/manage)
    if (editable) {
      const addBar = el('div', { class: 'detail-add-bar' },
        el('button', { class: 'btn btn--accent-soft', style: 'flex:1', onclick: openAddSongPicker }, '+ Song'),
        el('button', { class: 'btn btn--secondary', style: 'flex:1', onclick: openAddTextEntry }, '+ Text entry')
      );
      detailView.appendChild(addBar);
    }

    renderItems();

    // ── Render items ───────────────────────────────────────────────────
    function renderItems() {
      clear(itemsWrap);
      if (!draft.items.length) {
        itemsWrap.appendChild(el('p', { class: 'detail-empty', style: 'padding:24px 20px; color:var(--ink-faint); font-size:14px;' },
          canEditItems() ? 'No items yet. Add a song or a text entry below.' : 'No items yet.'));
        return;
      }
      draft.items.forEach((item, idx) => itemsWrap.appendChild(buildItemRow(item, idx)));
      if (canEditItems()) initDragSort(itemsWrap, draft, async () => { await autoSave(draft); renderItems(); });
    }

    function buildItemRow(item, idx) {
      const rowEditable = canEditItems();
      let titleLine, subLine = null;

      if (item.type === 'song') {
        const song = getSongById(item.songId);
        const title = song ? song.title : '(song removed)';
        const effectiveKey = item.keyOverride || (song ? song.key : '');
        const effectiveTempo = item.tempoOverride || (song ? song.tempo : '');

        const metaBits = [];
        if (effectiveKey) {
          metaBits.push(el('span', {
            class: 'setlist-item-inline-meta' + (item.keyOverride ? ' is-overridden' : '')
          }, effectiveKey));
        }
        if (effectiveTempo) {
          metaBits.push(el('span', {
            class: 'setlist-item-inline-meta' + (item.tempoOverride ? ' is-overridden' : '')
          }, effectiveTempo));
        }

        // The title opens the song's link (this entry's override, else the
        // song's own) in a new tab, when there is one.
        const rawLink = (item.linkOverride || (song ? song.link : '') || '').trim();
        const linkHref = rawLink ? (/^[a-z][a-z0-9+.-]*:/i.test(rawLink) ? rawLink : 'https://' + rawLink) : '';
        const titleBits = [linkHref
          ? el('a', { class: 'setlist-item-title is-link', href: linkHref, target: '_blank', rel: 'noopener noreferrer' }, title)
          : el('span', { class: 'setlist-item-title' }, title)];
        if (metaBits.length) titleBits.push(el('div', { class: 'setlist-item-meta-group' }, ...metaBits));
        titleLine = el('div', { class: 'setlist-item-titleline' }, ...titleBits);

        if (item.notes) {
          subLine = el('div', { class: 'setlist-item-meta' }, el('span', null, '\u201C' + item.notes + '\u201D'));
        }
      } else {
        titleLine = el('div', { class: 'setlist-item-titleline' },
          el('span', { class: 'setlist-item-text-icon', html: TEXT_ENTRY_ICON }),
          el('span', { class: 'setlist-item-title is-text' }, withoutTextEntryPrefix(item.text) || '(empty)')
        );
      }

      const body = subLine
        ? el('div', { class: 'setlist-item-body' }, titleLine, subLine)
        : el('div', { class: 'setlist-item-body' }, titleLine);

      const swipeAction = el('div', { class: 'setlist-item-swipe-action' });
      // Without the drag handle, the row loses its usual right-side spacing —
      // add it back so read-only rows don't sit flush against the edge.
      const rowContent = el('div', { class: 'setlist-item-row-content' + (item.type === 'text' ? ' is-text' : '') + (rowEditable ? '' : ' is-readonly') },
        body,
        rowEditable ? el('div', { class: 'drag-handle', title: 'Drag to reorder' },
          el('span', { html: LIST_ICON })
        ) : null
      );
      const swipeWrap = el('div', { class: 'setlist-item-swipe-wrap' }, swipeAction, rowContent);

      const row = el('div', { class: 'drag-item', 'data-idx': String(idx) }, swipeWrap);
      // Swipe is detected from touches on the body (not the drag handle, which
      // has its own vertical reorder gesture), but the whole row — handle
      // included — slides together. Not available on a setlist you can only view.
      if (rowEditable) attachItemSwipeGestures(body, rowContent, swipeAction, idx);
      return row;
    }

    // ---- Swipe right = delete, swipe left = edit ----
    function attachItemSwipeGestures(listenEl, slideEl, actionEl, idx) {
      const THRESHOLD = 88;
      const MAX_REVEAL = 120;
      let dragging = false, decided = false, isHorizontal = false;
      let startX = 0, startY = 0, dx = 0;
      let swiped = false;
      listenEl.addEventListener('click', (e) => {
        if (swiped) { e.preventDefault(); e.stopPropagation(); }
      }, true);

      function setTransform(x) { slideEl.style.transform = x ? `translateX(${x}px)` : ''; }
      function updateAction(x) {
        if (x > 0) {
          actionEl.textContent = '✕ Delete';
          actionEl.classList.add('is-delete');
          actionEl.classList.remove('is-edit');
        } else if (x < 0) {
          actionEl.textContent = '✎ Edit';
          actionEl.classList.add('is-edit');
          actionEl.classList.remove('is-delete');
        }
      }
      function settle() {
        slideEl.classList.add('is-swipe-animating');
        setTransform(0);
      }
      function onStart(clientX, clientY) {
        dragging = true; decided = false; isHorizontal = false;
        startX = clientX; startY = clientY; dx = 0;
        slideEl.classList.remove('is-swipe-animating');
      }
      function onMove(clientX, clientY) {
        if (!dragging) return false;
        const rawDx = clientX - startX;
        const rawDy = clientY - startY;
        if (!decided) {
          if (Math.abs(rawDx) < 8 && Math.abs(rawDy) < 8) return false;
          decided = true;
          isHorizontal = Math.abs(rawDx) > Math.abs(rawDy);
          if (!isHorizontal) { dragging = false; return false; }
        }
        if (!isHorizontal) return false;
        dx = Math.max(-MAX_REVEAL, Math.min(MAX_REVEAL, rawDx));
        updateAction(dx);
        setTransform(dx);
        return true;
      }
      function onEnd() {
        if (!dragging) return;
        dragging = false;
        // A horizontal swipe that starts or ends on the title link would
        // otherwise also count as a click on it and open the link.
        if (isHorizontal) {
          swiped = true;
          setTimeout(() => { swiped = false; }, 400);
        }
        const commitDelete = dx >= THRESHOLD;
        const commitEdit = dx <= -THRESHOLD;
        settle();
        if (commitDelete) removeItem(idx);
        else if (commitEdit) editItem(idx);
      }

      listenEl.addEventListener('touchstart', (e) => {
        const t = e.touches[0];
        onStart(t.clientX, t.clientY);
      }, { passive: true });
      listenEl.addEventListener('touchmove', (e) => {
        const t = e.touches[0];
        if (onMove(t.clientX, t.clientY)) e.preventDefault();
      }, { passive: false });
      listenEl.addEventListener('touchend', onEnd);
      listenEl.addEventListener('touchcancel', onEnd);

      listenEl.addEventListener('mousedown', (e) => {
        onStart(e.clientX, e.clientY);
        const onMouseMove = (e2) => onMove(e2.clientX, e2.clientY);
        const onMouseUp = () => {
          onEnd();
          document.removeEventListener('mousemove', onMouseMove);
          document.removeEventListener('mouseup', onMouseUp);
        };
        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
      });
    }

    // Removes immediately rather than asking first, with a few seconds to
    // undo via the toast — matches e.g. Google Keep's note-delete pattern.
    // A swipe is already a deliberate, hard-to-trigger-by-accident gesture,
    // so a blocking "are you sure?" step was mostly just friction; undo
    // covers the rare genuine mistake without interrupting every real one.
    async function removeItem(idx) {
      const item = draft.items[idx];
      const song = item.type === 'song' ? getSongById(item.songId) : null;
      const label = item.type === 'song'
        ? (song ? song.title : 'this song')
        : (item.text ? item.text : 'this text entry');

      const originalIndex = draft.items.indexOf(item);
      if (originalIndex === -1) return;
      draft.items.splice(originalIndex, 1);
      await autoSave(draft);
      renderItems();

      toast(`Removed "${label}"`, {
        action: {
          label: 'Undo',
          onClick: async () => {
            // Clamp rather than trust originalIndex — other edits could
            // have happened in the few seconds since (reordering, removing
            // something else), so just land as close as still makes sense.
            const at = Math.min(originalIndex, draft.items.length);
            draft.items.splice(at, 0, item);
            await autoSave(draft);
            renderItems();
          }
        }
      });
    }

    function editItem(idx) {
      const item = draft.items[idx];
      if (item.type === 'song') openSongOverrideEditor(item, async () => { await autoSave(draft); renderItems(); });
      else openTextEntryEditor(item, async () => { await autoSave(draft); renderItems(); });
    }

    // ── Song override editor ───────────────────────────────────────────
    function openSongOverrideEditor(item, onSave) {
      const song = getSongById(item.songId);
      const keyInput = el('input', { type: 'text', value: item.keyOverride || '', placeholder: song ? `Default: ${song.key || '—'}` : '' });
      const tempoInput = el('input', { type: 'text', value: item.tempoOverride || '', placeholder: song ? `Default: ${song.tempo || '—'}` : '' });
      const linkInput = el('input', { type: 'url', value: item.linkOverride || '', placeholder: song ? `Default: ${song.link || '—'}` : '' });
      const notesInput = el('textarea', { placeholder: 'Optional notes (e.g. capo 2, start quiet)' }, item.notes || '');
      const body = el('div', null,
        el('p', { style: 'font-weight:600;margin:0 0 14px;font-family:var(--font-display);font-size:16px;' }, song ? song.title : '(song removed)'),
        el('div', { class: 'field-row' },
          formField('Key override', keyInput, 'Leave blank for default'),
          formField('Tempo override', tempoInput, 'Leave blank for default')
        ),
        formField('Link override', linkInput, 'Leave blank for default'),
        formField('Notes', notesInput)
      );
      const footer = el('div', { class: 'sheet-footer' },
        el('button', { class: 'btn btn--primary btn--block', onclick: () => {
          item.keyOverride = keyInput.value.trim();
          item.tempoOverride = tempoInput.value.trim();
          item.linkOverride = linkInput.value.trim();
          item.notes = notesInput.value.trim();
          closeSheet(); onSave();
        }}, 'Save')
      );
      openSheet('Edit entry', body, footer);
    }

    function openTextEntryEditor(item, onSave) {
      const textInput = el('textarea', { placeholder: 'e.g. Welcome, Offering, Scripture reading…' }, withoutTextEntryPrefix(item.text));
      const body = el('div', null, formField('Text', textInput));
      const footer = el('div', { class: 'sheet-footer' },
        el('button', { class: 'btn btn--primary btn--block', onclick: () => {
          const val = textInput.value.trim();
          if (!val) { toast('Text can\u2019t be empty', { variant: 'danger' }); return; }
          item.text = withoutTextEntryPrefix(val); closeSheet(); onSave();
        }}, 'Save')
      );
      openSheet('Edit text entry', body, footer);
    }

    // ── Song picker ────────────────────────────────────────────────────
    function openAddSongPicker() {
      const allSongs = ctx.getSongs();
      let pq = '';
      const searchInput = el('input', { type: 'search', placeholder: 'Search songs…' });
      const listEl = el('div', { class: 'picker-list' });

      function renderPicker() {
        clear(listEl);
        const filtered = pq.trim()
          ? allSongs.filter(s => normalizeForSearch(s.title).includes(normalizeForSearch(pq.trim())))
          : allSongs;
        if (!filtered.length) {
          listEl.appendChild(el('p', { class: 'field-hint', style: 'padding:14px 0' },
            allSongs.length ? 'No songs match your search.' : 'Add songs in the Songs tab first.'));
          return;
        }
        filtered.forEach(song => {
          listEl.appendChild(el('div', { class: 'picker-row', onclick: async () => {
            draft.items.push({ type: 'song', songId: song.id, keyOverride: '', tempoOverride: '', linkOverride: '', notes: '' });
            closeSheet();
            await autoSave(draft);
            renderItems();
          }},
            el('div', null,
              el('div', { class: 'picker-row-title' }, song.title),
              el('div', { class: 'picker-row-meta' }, [song.key, song.tempo ? song.tempo + ' bpm' : ''].filter(Boolean).join(' · '))
            ),
            el('span', { style: 'color:var(--accent);font-size:20px;font-weight:600;' }, '+')
          ));
        });
      }
      searchInput.addEventListener('input', debounce((e) => { pq = e.target.value; renderPicker(); }, 120));
      renderPicker();
      openSheet('Add a song', el('div', null, el('div', { class: 'field' }, searchInput), listEl), null);
    }

    function openAddTextEntry() {
      const textInput = el('textarea', { placeholder: 'e.g. Welcome & Announcements, Offering, Scripture reading…' });
      const body = el('div', null, formField('Text', textInput));
      const footer = el('div', { class: 'sheet-footer' },
        el('button', { class: 'btn btn--primary btn--block', onclick: async () => {
          const val = textInput.value.trim();
          if (!val) { toast('Text can\u2019t be empty', { variant: 'danger' }); return; }
          draft.items.push({ type: 'text', text: withoutTextEntryPrefix(val) });
          closeSheet();
          await autoSave(draft);
          renderItems();
        }}, 'Add')
      );
      openSheet('Add text entry', body, footer);
    }
  }

  // ── Drag-to-reorder ────────────────────────────────────────────────────
  function initDragSort(container, draft, onDrop) {
    let dragging = null;
    let placeholder = null;
    let startY = 0;
    let startIdx = 0;
    let containerRect = null;

    function getRows() { return Array.from(container.querySelectorAll('.drag-item')); }

    function getIdx(el) { return parseInt(el.getAttribute('data-idx'), 10); }

    function makePlaceholder(height) {
      const ph = document.createElement('div');
      ph.className = 'drag-placeholder';
      ph.style.height = height + 'px';
      return ph;
    }

    container.querySelectorAll('.drag-handle').forEach(handle => {
      handle.addEventListener('touchstart', onTouchStart, { passive: false });
      handle.addEventListener('mousedown', onMouseDown);
    });

    function startDrag(row, clientY) {
      dragging = row;
      startIdx = getIdx(row);
      startY = clientY;
      containerRect = container.getBoundingClientRect();

      const rect = row.getBoundingClientRect();
      placeholder = makePlaceholder(rect.height);

      row.classList.add('drag-item--dragging');
      row.style.width = rect.width + 'px';
      row.style.top = (rect.top - containerRect.top + container.scrollTop) + 'px';
      row.style.left = (rect.left - containerRect.left) + 'px';

      container.insertBefore(placeholder, row);
      container.appendChild(row); // move to end so it renders on top
    }

    function moveDrag(clientY) {
      if (!dragging) return;
      const dy = clientY - startY;
      const rect = dragging.getBoundingClientRect();
      const rowTop = parseFloat(dragging.style.top) + dy;
      dragging.style.top = rowTop + 'px';
      startY = clientY;

      // Find where placeholder should go
      const rows = getRows().filter(r => r !== dragging);
      const midY = dragging.getBoundingClientRect().top + dragging.offsetHeight / 2;

      let insertBefore = null;
      for (const row of rows) {
        const r = row.getBoundingClientRect();
        if (midY < r.top + r.height / 2) { insertBefore = row; break; }
      }
      if (insertBefore) container.insertBefore(placeholder, insertBefore);
      else container.appendChild(placeholder);
    }

    async function endDrag() {
      if (!dragging) return;
      dragging.classList.remove('drag-item--dragging');
      dragging.style.cssText = '';

      // Determine new index from placeholder position
      const rows = Array.from(container.querySelectorAll('.drag-item, .drag-placeholder'));
      const phIdx = rows.indexOf(placeholder);
      let newIdx = 0;
      let count = 0;
      for (let i = 0; i < rows.length; i++) {
        if (rows[i] === placeholder) { newIdx = count; break; }
        if (rows[i].classList.contains('drag-item')) count++;
      }

      placeholder.remove();
      placeholder = null;

      // Re-insert dragging element at correct DOM position
      const remainingRows = Array.from(container.querySelectorAll('.drag-item'));
      if (newIdx >= remainingRows.length) container.appendChild(dragging);
      else container.insertBefore(dragging, remainingRows[newIdx]);

      // Update draft items array
      if (newIdx !== startIdx) {
        const [moved] = draft.items.splice(startIdx, 1);
        draft.items.splice(newIdx, 0, moved);
        await onDrop();
      }

      dragging = null;
    }

    function onTouchStart(e) {
      const row = e.target.closest('.drag-item');
      if (!row) return;
      e.preventDefault();
      startDrag(row, e.touches[0].clientY);
      document.addEventListener('touchmove', onTouchMove, { passive: false });
      document.addEventListener('touchend', onTouchEnd);
    }
    function onTouchMove(e) { e.preventDefault(); moveDrag(e.touches[0].clientY); }
    function onTouchEnd() {
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
      endDrag();
    }

    function onMouseDown(e) {
      const row = e.target.closest('.drag-item');
      if (!row) return;
      startDrag(row, e.clientY);
      document.addEventListener('mousemove', onMouseMove);
      document.addEventListener('mouseup', onMouseUp);
    }
    function onMouseMove(e) { moveDrag(e.clientY); }
    function onMouseUp() {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      endDrag();
    }
  }

  // ── Share / clipboard export ────────────────────────────────────────────
  // "Title (Key) - Tempo", omitting whichever of key/tempo isn't set
  // instead of showing a placeholder dash for it.
  function songLine(song, item) {
    const key = item.keyOverride || song.key || '';
    const tempo = item.tempoOverride || song.tempo || '';
    let line = song.title;
    if (key) line += ` (${key})`;
    if (tempo) line += ` - ${tempo}`;
    return line;
  }

  function buildSetlistText(setlist) {
    const lines = (setlist.items || []).map(item => {
      if (item.type === 'text') return withTextEntryPrefix(item.text || '');
      const song = getSongById(item.songId);
      if (!song) return '(song removed)';
      return songLine(song, item);
    });
    return (setlist.name ? setlist.name + '\n\n' : '') + lines.join('\n');
  }

  // Songs only (no text entries), each followed by its link on the next
  // line when it has one, with a blank line between entries.
  function buildSongLinksText(setlist) {
    const blocks = (setlist.items || [])
      .filter(item => item.type === 'song')
      .map(item => {
        const song = getSongById(item.songId);
        if (!song) return '(song removed)';
        const link = item.linkOverride || song.link;
        const line = songLine(song, item);
        return link ? `${line}\n${link}` : line;
      });
    return (setlist.name ? setlist.name + '\n\n' : '') + blocks.join('\n\n');
  }

  async function shareText(title, text) {
    if (navigator.share) {
      try {
        await navigator.share({ title, text });
      } catch (err) {
        if (err.name !== 'AbortError') toast('Could not share — try again', { variant: 'danger' });
      }
      return;
    }
    // No Web Share support (e.g. desktop) — fall back to a direct copy.
    const ok = await FileUtil.copyToClipboard(text);
    toast(ok ? 'Copied to clipboard' : 'Could not copy — try again');
  }

  function openShareMenu(setlist) {
    openActionMenu([
      { icon: CLIPBOARD_ICON, label: 'Share full setlist', onClick: () => shareText(setlist.name || 'Setlist', buildSetlistText(setlist)) },
      { icon: LINK_ICON, label: 'Share songs & links', onClick: () => shareText(setlist.name || 'Setlist', buildSongLinksText(setlist)) },
    ]);
  }

  // ── Bundle format helpers ──────────────────────────────────────────────
  // A bundle = { type, version, songs: [...], setlists: [...] }
  // Songs referenced by each setlist are embedded so the file is self-contained.

  function buildBundle(setlistsToExport) {
    // Collect all unique song IDs referenced
    const songIds = new Set();
    setlistsToExport.forEach(sl => {
      (sl.items || []).forEach(item => { if (item.type === 'song') songIds.add(item.songId); });
    });
    const referencedSongs = ctx.getSongs().filter(s => songIds.has(s.id));
    return JSON.stringify({
      type: 'worship-planner-bundle',
      version: 1,
      exportedAt: new Date().toISOString(),
      songs: referencedSongs,
      setlists: setlistsToExport
    }, null, 2);
  }

  async function importBundle(text) {
    const data = JSON.parse(text);
    // Accept both bundle format and plain setlist array
    const incomingSongs = data.songs || [];
    const incomingSetlists = Array.isArray(data) ? data : (data.setlists || [data]);

    // Merge songs (skip if ID already exists)
    const existingIds = new Set(ctx.getSongs().map(s => s.id));
    const newSongs = incomingSongs.filter(s => !existingIds.has(s.id));
    if (newSongs.length) {
      await DB.bulkSaveSongs(newSongs);
      await ctx.refreshSongs();
    }

    // Merge setlists (skip if ID already exists)
    const existingSlIds = new Set(setlists.map(s => s.id));
    const newSetlists = incomingSetlists.filter(sl => !existingSlIds.has(sl.id)).map(sl => ({
      ...sl,
      id: sl.id || DB.uid(),
      createdAt: sl.createdAt || Date.now(),
      updatedAt: sl.updatedAt || Date.now()
    }));
    for (const sl of newSetlists) await DB.saveSetlist(sl);
    setlists = [...setlists, ...newSetlists];

    return { songs: newSongs.length, setlists: newSetlists.length };
  }

  // ── Setlists list 3-dot menu ───────────────────────────────────────────
  function openSetlistsMenu() {
    openActionMenu([
      { icon: REFRESH_ICON, label: 'Refresh', onClick: refreshData },
      { icon: DOWNLOAD_ICON, label: 'Import setlists', onClick: openSetlistImportSheet },
      { icon: UPLOAD_ICON, label: 'Export all setlists', onClick: exportAllSetlists },
      // Cuts across ownership, so it's admin-only rather than per-owner.
      ...(Auth.isAdmin() ? [{ icon: TRASH_ICON, label: 'Delete all setlists', danger: true, onClick: confirmDeleteAllSetlists }] : []),
      ...(window.accountMenuItems ? window.accountMenuItems() : []),
    ]);
  }

  // Re-fetches both tabs' data from Firestore, in case someone else in the
  // group changed something and the pre-Firestore one-shot load()/render
  // hasn't picked it up yet (no live listeners — see js/db.js).
  async function refreshData() {
    try {
      await load();
      if (ctx.refreshSongs) await ctx.refreshSongs();
      toast('Refreshed');
    } catch (err) {
      toast(describeDbError(err), { variant: 'danger' });
    }
  }

  function confirmDeleteAllSetlists() {
    if (!setlists.length) { toast('No setlists to delete', { variant: 'danger' }); return; }
    confirmDestructive({
      title: 'Delete all setlists',
      message: `This deletes all ${setlists.length} setlist${setlists.length === 1 ? '' : 's'} for the whole group, including ones other people created — everyone loses access, not just you. This can’t be undone.`,
      confirmWord: 'DELETE',
      onConfirm: async () => {
        try {
          await DB.clearSetlists();
        } catch (err) { toast(describeDbError(err), { variant: 'danger' }); return; }
        setlists = [];
        renderList();
        toast('All setlists deleted');
      }
    });
  }

  function exportAllSetlists() {
    if (!setlists.length) { toast('No setlists to export', { variant: 'danger' }); return; }
    const filename = `setlists-${FileUtil.dateStamp()}.json`;
    FileUtil.downloadFile(filename, buildBundle(setlists), 'application/json');
    toast('Saved ' + filename);
  }

  function openSetlistImportSheet() {
    const fileInput = el('input', { type: 'file', accept: '.json,application/json', style: 'display:none' });
    document.body.appendChild(fileInput);
    fileInput.addEventListener('cancel', () => fileInput.remove());

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files[0];
      fileInput.remove();
      if (!file) return;
      try {
        const text = await file.text();
        const result = await importBundle(text);
        renderList();
        toast(`Imported ${result.setlists} setlist${result.setlists === 1 ? '' : 's'}` +
          (result.songs ? ` + ${result.songs} song${result.songs === 1 ? '' : 's'}` : ''));
      } catch (err) {
        console.error(err);
        const msg = err && err.code === 'permission-denied' ? describeDbError(err) : 'Could not read that file';
        toast(msg, { variant: 'danger' });
      }
    });

    fileInput.click();
  }

  // ── Detail page 3-dot menu ─────────────────────────────────────────────
  function openDetailMenu(draft, onEdit) {
    openActionMenu([
      { icon: EDIT_ICON, label: 'Edit setlist', onClick: onEdit },
      { icon: TRASH_ICON, label: 'Delete setlist', danger: true, onClick: () => deleteSetlistFromDetail(draft) },
    ]);
  }

  function deleteSetlistFromDetail(draft) {
    confirmAction({
      title: 'Delete setlist',
      message: `Delete "${draft.name || 'this setlist'}"? This can't be undone.`,
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: async () => {
        try {
          await DB.deleteSetlist(draft.id);
        } catch (err) { toast(describeDbError(err), { variant: 'danger' }); return; }
        setlists = setlists.filter(s => s.id !== draft.id);
        window.setPageBackHandler(null);
        window.silentHistoryBack();
        showList();
        toast('Setlist deleted');
      }
    });
  }

  function formField(label, inputEl, hint) {
    return UI.el('div', { class: 'field' },
      UI.el('label', null, label),
      inputEl,
      hint ? UI.el('div', { class: 'field-hint' }, hint) : null
    );
  }

  return { load, refresh };
}

window.createSetlistsTab = createSetlistsTab;

})();

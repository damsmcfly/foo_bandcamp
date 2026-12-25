// ==PREPROCESSOR==
// @name "foo_bandcamp"
// @version "1.2"
// @author "damsmcfly"
// ==/PREPROCESSOR==

// foo_bandcamp 1.2: Bandcamp release browser for JSplitter (foobar2000).
// https://github.com/damsmcfly/foo_bandcamp
// MIT License, Copyright (c) 2026 damsmcfly.
//
// Search for an artist or label, or type its Bandcamp URL, and browse its releases. Add them to a playlist and
// double-click a track to play it, save releases offline to play them from your disk without a connection,
// and keep the pages you like in your favorites.

const PLAYLIST_NAME = "Bandcamp Releases";
const PLAY_PENDING_TIMEOUT_MS = 30000;
const HEADER_HEIGHT = 96; // default height of the header (Settings: state.headerHeight)
const HEAD_ROW_H = 72;    // playlist: height of the row of a release
const TRACK_ROW_H = 24;   // playlist: height of the row of a track
const THUMB_SIZE = 64;    // playlist: side of the cover in the row of a release
const SCROLL_STEP_PX = 180; // playlist: height scrolled by one step of the mouse wheel (rounded to whole rows)
const FOOT_H = 24;
const TAB_H = 30;         // height of the tabs
const TAB_RADIUS = 6;     // radius of their top corners
const TAB_NAME_MAX = 25;  // characters of the artist / label name shown in its tab
const TOOLBAR_H = 28;     // row of buttons at the top of a panel (sort menu, library folder)
const HEART_RED = 0xFFE53945;
const URL_HISTORY_MAX = 15; // pages remembered in the history of the URL box
const FETCH_PARALLEL = 4;   // tracklists loaded at the same time
const GRID_TILE_TARGET = 116; // default preferred width of a cover tile in the grid view (Settings: state.tileSize)
const TILE_SIZES = [{ px: 90, label: "Small" }, { px: 116, label: "Medium" }, { px: 150, label: "Large" }, { px: 200, label: "Extra large" }];
const HEADER_SIZES = [{ px: 84, label: "Compact" }, { px: 96, label: "Normal" }, { px: 120, label: "Tall" }];
const GRID_GAP = 8;
const ART_SIZE_SUFFIX = "16"; // Bandcamp image size code: 16 = 700 x 700 px
const HTTP_HEADERS = "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

// GDI DrawText flags
const DT_CENTER = 0x00000001;
const DT_RIGHT = 0x00000002;
const DT_VCENTER = 0x00000004;
const DT_SINGLELINE = 0x00000020;
const DT_NOPREFIX = 0x00000800;
const DT_END_ELLIPSIS = 0x00008000;

const FLAGS_LEFT_ELLIPSIS = DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS;
const FLAGS_BTN = DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX;
const FLAGS_RIGHT = DT_RIGHT | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX;

const DEFAULT_NAMING = "<ARTIST>\\<ARTIST> - <YEAR> - <ALBUM>\\<TRACKNUMBER> - <TITLE>"; // how saved files are named
const DEFAULT_INDEX_THRESHOLD = 10; // the alphabetical index of artist / label tab appears above this many releases
const STATE_DIR = fb.ProfilePath + "bandcamp-cache\\"; // fixed: settings, release lists and the playlist
const DEFAULT_SAVE_DIR = STATE_DIR;

// The save folder (chosen in Settings) holds everything that is downloaded: thumbnails, covers, temporary tracks,
// the music library (music\<ARTIST>\<ARTIST> - <YEAR> - <ALBUM>\<NN> - <TITLE>.mp3) and library.json.
let SAVE_DIR = "";
let ARTWORK_DIR = "";
let THUMB_DIR = "";
let TRACKS_DIR = "";  // temporary tracks that foobar2000 plays and tags
let MUSIC_DIR = "";   // tracks of the local library
let LIBRARY_FILE = ""; // releases saved to the local library (with their tracklists)

/**
 * Creates a folder and the missing folders above it (drive letters and UNC shares are left alone).
 * @param {string} path - absolute folder path
 */
function ensureFolderDeep(path) {
    const p = String(path).replace(/\\+$/, "");
    const unc = p.indexOf("\\\\") === 0;
    const parts = p.split("\\").filter(function (s) { return s !== ""; });
    let cur = unc ? "\\\\" : "";
    for (let i = 0; i < parts.length; i++) {
        cur += (i === 0 ? "" : "\\") + parts[i];
        if ((!unc && i === 0) || (unc && i < 2)) continue; // "D:" or "\\server\share"
        try {
            if (!utils.IsDirectory(cur + "\\")) utils.CreateFolder(cur + "\\");
        } catch (e) {
            console.log("Bandcamp panel folder error:", e);
        }
    }
}

/**
 * Makes a folder the save folder: sets the paths derived from it and creates its sub-folders.
 * @param {string} dir - absolute folder path ending with a backslash
 */
function setSaveDirectory(dir) {
    SAVE_DIR = dir;
    ARTWORK_DIR = dir + "artwork\\";
    THUMB_DIR = dir + "thumbs\\";
    TRACKS_DIR = dir + "tracks\\";
    MUSIC_DIR = dir + "music\\";
    LIBRARY_FILE = dir + "library.json";
    ensureFolderDeep(dir);
    ensureFolderDeep(ARTWORK_DIR);
    ensureFolderDeep(THUMB_DIR);
    ensureFolderDeep(TRACKS_DIR);
    ensureFolderDeep(MUSIC_DIR);
}

ensureFolderDeep(STATE_DIR);
setSaveDirectory(DEFAULT_SAVE_DIR);
const CONFIG_FILE = STATE_DIR + "config.json";
const RELEASES_FILE = STATE_DIR + "releases.json";
const SAVE_PARALLEL = 2; // tracks downloaded at the same time when a release is saved
const LISTS_FILE = STATE_DIR + "playlists.json"; // the playlists of the Playlist tab
const QUEUE_FILE = STATE_DIR + "playlist.json";  // the only playlist of versions up to 1.1: read once, then left as it is
const NEWS_FILE = STATE_DIR + "new-releases.json"; // what is known of the releases of the favorites, and which are new
const FAVORITES_FILE = STATE_DIR + "favorites.json"; // the artist / label pages of the Favorites tab

let state = {
    sortAll: "auto",                          // sort of the artist / label tab grid: auto | name | artist | date
    sortLib: "artist",                        // sort of the Local Library grid: name | artist | date
    naming: DEFAULT_NAMING,                   // template of the paths of saved files (Settings)
    indexThreshold: DEFAULT_INDEX_THRESHOLD,  // letter sections + index in artist / label tab above this many releases
    pageKind: "artist",   // "label" (sorted by artist, A-Z index) or "artist" (sorted by year, year index)
    headerUrl: "",       // header image of the Bandcamp page ("" = none)
    headerImg: null,      // that image once loaded
    headerPath: "",
    baseUrl: "",          // origin of the loaded page, e.g. https://artist.bandcamp.com
    pageTitle: "",        // artist / label name
    bandPhoto: "",        // profile picture of the loaded page ("" = none / unknown)
    releases: [],         // [{url, title, artist, type, artUrl, info, loading, error}]
    multiArtist: false,   // true on a label page (releases by several artists)
    tab: "all",           // "all" = grid of the whole catalogue, "playlist" = the releases added to the playlist, "lib" = local library, "fav" = favorite pages
    library: [],          // releases saved to the local library (their tracks are files in MUSIC_DIR)
    libScroll: 0,         // first visible row of the local library grid
    favorites: [],        // favorite artist / label pages: [{ url, title, artist, artUrl }] (artist = the address, second line of the tile)
    favAutoCheck: true,   // look for new releases of the favorites once a day (Settings)
    newUrls: {},          // url -> true: releases of the loaded page that are new since the last visit (favorites)
    pageKeys: null,       // { url, keys }: the releases of the page loaded last, for a page that becomes a favorite
    favScroll: 0,         // first visible row of the favorites grid
    selRel: null,         // release clicked in the grid / expanded in the playlist: what the header shows when idle
    gridSelList: [],      // releases highlighted in the grids (click, Ctrl / Shift + click); a click beside the tiles clears them
    gridAnchor: null,     // release of the last plain or Ctrl click in a grid: start of a Shift + click range
    filterText: "",       // the filter box of the grids: only releases whose title / artist contain these words are shown
    filterFocused: false, // the filter box has the keyboard
    resume: null,         // where playback was last: { url, copy, idx, time, title, artist, artUrl, type, track } (kept across restarts)
    seekOnStart: null,    // { url, idx, time }: seek there when that track starts (Resume)
    tip: null,            // tooltip shown: { lines, x, y }
    tileSize: GRID_TILE_TARGET,  // preferred width of a cover tile in the grids (Settings)
    headerHeight: HEADER_HEIGHT, // height of the header (Settings)
    lists: [],            // the playlists: { name, queue, scroll }; queue = entries { rel, expanded, order, custom, savedOrder }
    list: null,           // the playlist shown, element of lists; state.queue is its queue (see below)
    sel: null,            // anchor of the playlist selection (last row clicked without Shift): { entry, idx } (idx null = the release row)
    selList: [],          // selected rows of the playlist (Ctrl / Shift click select several): [{ entry, idx }]
    selCaret: null,       // row reached last with the keyboard or the mouse: Up / Down start from it
    urlHistory: [],       // last pages loaded successfully, newest first: [{ url, title }] (at most URL_HISTORY_MAX)
    histOpen: false,      // the history list is unrolled above the URL box (while the box has focus)
    histHover: -1,        // row of the history / the search results picked with the Up / Down keys, -1 = none
    search: null,         // search of the words in the URL box: { text, status ("loading" / "ready" / "failed"), rows, pickFirst }, null = none
    dragCand: null,       // mouse button pressed on a row: a drag may start
    drag: null,           // drag in progress: { src, before }
    sbDrag: null,         // the thumb of the scrollbar is being dragged: { grab (from its top to the mouse), y }
    lastPlayingEntry: null, // playlist entry that was playing at the last auto collapse / expand
    gridScroll: 0,        // first visible row of the grid
    loadingPage: false,
    pageToken: 0,
    cursorTrack: 0,       // track shown in the header and started by Play when nothing is playing
    playing: null,        // { rel, idx, entry, item } while one of our tracks is playing (item: its element of plItems)
    pending: null,        // the "play" job while its stream is being added to foobar (header: "Loading stream...")
    addJob: null,         // { rel, idx, mode, path } the track being downloaded / added ("play" = a click, "next" = lazy load)
    addTaskId: null,
    plItems: [],          // mirror of the Bandcamp playlist: [{ rel, idx, path, entry }]
    nextFailed: {},       // "releaseUrl#idx" of tracks that could not be added (not retried)
    awaitMeta: null,      // { pl, path } a track waiting for its tags to be written before it starts
    coverImg: null,
    coverUrl: "",
    currentCoverPath: "",
    loadedCoverUrl: "",
    coverRequestPath: "",
    coverRequestUrl: "",
    coverCounter: 0,
    copiedNotice: "",
    hoveredTarget: null,
    scrollOffset: 0,
    urlText: "",
    urlCaret: 0,
    urlAnchor: 0,
    urlStart: 0,
    urlDragging: false,
    urlIbeam: false,
    urlFocused: false
};

state.lists = [{ name: "Playlist", queue: [], scroll: 0 }];
state.list = state.lists[0];
Object.defineProperty(state, "queue", {
    get: function () { return state.list.queue; },
    set: function (v) { state.list.queue = v; }
});

const fontArtist = gdi.Font("Segoe UI", 16, 1);
const fontTitle = gdi.Font("Segoe UI", 14, 0);
const fontAlbum = gdi.Font("Segoe UI", 12, 2);
const fontNotice = gdi.Font("Segoe UI", 10, 0);
const fontBtn = gdi.Font("Segoe UI", 10, 1);
const fontDiscogsBtn = gdi.Font("Segoe UI", 9, 1);
const fontFeedBtn = gdi.Font("Segoe UI", 10, 0);
const fontTabMedium = gdi.Font("Segoe UI", 13, 1); // text of the tabs; the small one is for narrow panels
const fontTabSmall = gdi.Font("Segoe UI", 11, 1);
const fontHistMain = gdi.Font("Segoe UI", 12, 0);
const fontHistSub = gdi.Font("Segoe UI", 10, 2);
const fontRelTitle = gdi.Font("Segoe UI", 17, 1);   // playlist, row of a release: title, artist, date and label
const fontRelArtist = gdi.Font("Segoe UI", 14, 2);
const fontRelMeta = gdi.Font("Segoe UI", 12, 0);
const fontIndex = gdi.Font("Segoe UI", 8, 1); // letters of the library index
const fontLinkBtn = gdi.Font("Segoe UI", 9, 5); // bold + underline

let noticeTimer = null;
let pendingTimer = null;
let httpTasks = {}; // task id -> callback(ok, text, status)
let discogsBtnRect = { x: 0, y: 0, w: 84, h: 22, visible: false };
let mbBtnRect = { x: 0, y: 0, w: 84, h: 22, visible: false };       // header: MusicBrainz search of the release
let histRect = { x: 0, y: 0, w: 0, h: 0, count: 0, visible: false }; // list (history or search results) unrolled above the URL box, and its rows
let filterRect = { x: 0, y: 0, w: 0, h: 20, visible: false };       // tab bar of the grids: the filter box
let filterClearRect = { x: 0, y: 0, w: 0, h: 20 };                  // its "x"
let resumeBtnRect = { x: 0, y: 0, w: 0, h: FOOT_H, visible: false }; // footer: resume where playback stopped
let tipTargets = []; // texts cut by an ellipsis in the last paint: [{ rect, lines, key }] (tooltips)
let tipTimer = null;
let tipKey = null;
let sortBtnRect = { x: 0, y: 0, w: 120, h: 20, visible: false };      // toolbar of the grids, right: the sort menu
let bcBtnRect = { x: 0, y: 0, w: 72, h: 22, visible: false };       // header: the release's Bandcamp page
let settingsBtnRect = { x: 0, y: 0, w: 60, h: FOOT_H, visible: false }; // footer, bottom left
let newsBtnRect = { x: 0, y: 0, w: 0, h: 20, visible: false };         // toolbar of the favorites: menu of the new releases
let checkBtnRect = { x: 0, y: 0, w: 0, h: 20, visible: false };        // toolbar of the favorites: check now
let openFolderRect = { x: 0, y: 0, w: 120, h: 20, visible: false };    // toolbar of the saved releases: open the library folder
let tabRects = []; // [{x, y, w, h, id}] of the tabs
let gridInfo = null; // { rowsVisible, totalRows, maxScroll } of the grid drawn last, null when the grid is not shown
let sectionLayout = { heads: {}, maxScroll: 0 }; // grid drawn last: row index of the header of each section, last scroll position
let linkBtnRect = { x: 0, y: 0, w: 70, h: FOOT_H, visible: false };
let favBtnRect = { x: 0, y: 0, w: 0, h: FOOT_H, visible: false };     // footer, heart: adds / removes the loaded page to / from the favorites
let playlistLayout = { items: [], endY: 0, atEnd: false, contentW: 0 }; // rows drawn last, for drag and drop
let goBtnRect = { x: 0, y: 0, w: 36, h: FOOT_H, visible: false };
let listRect = { x: 0, y: 0, w: 0, h: 0 };
let urlRect = { x: 0, y: 0, w: 0, h: 20, visible: false };
let urlClearRect = { x: 0, y: 0, w: 0, h: 20 };
let hitTargets = [];


// ===================== Notices, Discogs & hit testing =====================

/**
 * Shows a short message in green under the release name for about 2.2 s, then clears it.
 * @param {string} text
 */
function showStatusNotice(text) {
    if (!text) return;
    state.copiedNotice = cleanMetaString(text);
    if (noticeTimer) {
        window.ClearTimeout(noticeTimer);
        noticeTimer = null;
    }
    noticeTimer = window.SetTimeout(function () {
        state.copiedNotice = "";
        noticeTimer = null;
        window.Repaint();
    }, 2200);
    window.Repaint();
}

// ===================== Undo =====================
// Removing something takes effect at once, but can be taken back for UNDO_MS: the bar at the bottom of the panel (or
// Ctrl+Z) undoes the last removal, then the one before. What cannot be taken back (deleting the files of a saved
// release) is only done when that time is over.

const UNDO_MS = 10000;
let undoOps = []; // removals that can still be undone, oldest first: { text, undo(), commit() or null, timer }
let lastUndoTime = 0;

/**
 * Offers to undo what was just done.
 * @param {string} text - what was done, shown in the bar
 * @param {function()} undo
 * @param {function()} [commit] - makes it final, once it can no longer be undone
 */
function offerUndo(text, undo, commit) {
    const op = { text: cleanMetaString(text), undo: undo, commit: commit || null, timer: null };
    op.timer = window.SetTimeout(function () {
        op.timer = null;
        finishUndoOp(op);
    }, UNDO_MS);
    undoOps.push(op);
    window.Repaint();
}

/**
 * Makes a removal final.
 * @param {Object} op - element of undoOps
 */
function finishUndoOp(op) {
    undoOps = undoOps.filter(function (o) { return o !== op; });
    if (op.timer) window.ClearTimeout(op.timer);
    if (op.commit) op.commit();
    window.Repaint();
}

/**
 * Makes every removal final now (the panel closes, or the save folder changes).
 */
function finishAllUndo() {
    while (undoOps.length > 0) finishUndoOp(undoOps[0]);
}

/**
 * Undoes the last removal.
 * @returns {boolean} false when there is nothing to undo
 */
function undoLast() {
    if (undoOps.length === 0) return false;
    if (Date.now() - lastUndoTime < 400) return true; // a double click undoes one removal, not two
    lastUndoTime = Date.now();
    const op = undoOps.pop();
    if (op.timer) window.ClearTimeout(op.timer);
    op.undo();
    showStatusNotice("Undone");
    window.Repaint();
    return true;
}

/**
 * Draws the undo bar above the footer while something can be undone. Its hit targets come first, so that a click on
 * the bar does not reach what is below it.
 * @param {GdiGraphics} gr
 * @param {string|null} hoveredKey
 */
function drawUndoBar(gr, hoveredKey) {
    if (undoOps.length === 0) return;
    const text = undoOps[undoOps.length - 1].text;
    const h = 34;
    const btnW = measureTextWidth(gr, "Undo", fontBtn) + 24;
    const w = Math.min(measureTextWidth(gr, text, fontHistMain) + btnW + 28, window.Width - 20);
    if (w < btnW + 40) return;
    const x = Math.floor((window.Width - w) / 2);
    const y = Math.max(0, window.Height - 10 - FOOT_H - 12 - h);
    const btn = { x: x + w - btnW - 5, y: y + 5, w: btnW, h: h - 10 };
    hitTargets.unshift({ rect: btn, type: "undo", key: "undo", label: "Undo" }, { rect: { x: x, y: y, w: w, h: h }, type: "undobar", key: "undobar", label: "" });
    tipTargets = tipTargets.filter(function (t) { return t.rect.y + t.rect.h <= y || t.rect.y >= y + h; });
    gr.FillSolidRect(x, y, w, h, mixColour(C.bg, C.text, 0.16));
    gr.DrawRect(x, y, w, h, 1, C.border3);
    gr.GdiDrawText(text, fontHistMain, C.textStrong, x + 12, y, btn.x - x - 20, h, FLAGS_LEFT_ELLIPSIS);
    const isHov = hoveredKey === "undo";
    gr.FillSolidRect(btn.x, btn.y, btn.w, btn.h, isHov ? C.accent : C.linkHover);
    gr.GdiDrawText("Undo", fontBtn, isHov ? C.onAccent : C.accent, btn.x, btn.y, btn.w, btn.h, FLAGS_BTN);
}

// ===================== Scrollbar =====================
// The grids and the playlist scroll by whole rows; the one drawn last describes its scrollbar here for the mouse.
let scrollBar = null; // { x, y, w, h, thumbY, thumbH, above(idx) (height of the rows before idx), max, set(idx) }

/**
 * Draws the scrollbar of the current list and registers it for dragging.
 * @param {GdiGraphics} gr
 * @param {{x: number, y: number, w: number, h: number}} rect
 * @param {number} viewH - height of the rows shown
 * @param {number} totalH - height of all the rows
 * @param {number} offset - first row shown
 * @param {number} max - highest offset
 * @param {function(number): number} above - height of the rows before a row
 * @param {function(number)} set - scrolls to a row
 * @param {string|null} hoveredKey
 */
function drawScrollBar(gr, rect, viewH, totalH, offset, max, above, set, hoveredKey) {
    const thumbH = Math.min(rect.h, Math.max(24, Math.round(rect.h * Math.min(1, viewH / totalH))));
    const maxPx = above(max);
    let thumbY = rect.y + Math.round((rect.h - thumbH) * (maxPx > 0 ? above(offset) / maxPx : 0));
    if (state.sbDrag) thumbY = Math.max(rect.y, Math.min(rect.y + rect.h - thumbH, state.sbDrag.y - state.sbDrag.grab)); // follows the mouse, not the rows
    scrollBar = { x: rect.x, y: rect.y, w: rect.w, h: rect.h, thumbY: thumbY, thumbH: thumbH, above: above, max: max, set: set };
    hitTargets.unshift({ rect: { x: rect.x - 3, y: rect.y, w: rect.w + 6, h: rect.h }, type: "scrollbar", key: "scrollbar", label: "" });
    gr.FillSolidRect(rect.x, rect.y, rect.w, rect.h, C.ctrlBg2);
    gr.FillSolidRect(rect.x + 1, thumbY, rect.w - 2, thumbH, state.sbDrag ? C.accent : (hoveredKey === "scrollbar" ? C.textDim : C.thumb));
}

/**
 * Mouse button pressed on the scrollbar: grabs its thumb (a press beside the thumb first moves it there).
 * @param {number} x
 * @param {number} y
 * @returns {boolean} false when the mouse is not on the scrollbar
 */
function scrollBarDown(x, y) {
    const hit = findHitTarget(x, y);
    if (!scrollBar || !hit || hit.type !== "scrollbar") return false;
    const onThumb = y >= scrollBar.thumbY && y <= scrollBar.thumbY + scrollBar.thumbH;
    state.sbDrag = { grab: onThumb ? y - scrollBar.thumbY : Math.floor(scrollBar.thumbH / 2), y: y };
    if (!onThumb) scrollBarDragTo(y);
    window.Repaint();
    return true;
}

/**
 * Scrolls to the row nearest to the position of the thumb being dragged.
 * @param {number} y
 */
function scrollBarDragTo(y) {
    const b = scrollBar;
    if (!b) return;
    state.sbDrag.y = y;
    const room = b.h - b.thumbH;
    const px = room > 0 ? Math.max(0, Math.min(1, (y - state.sbDrag.grab - b.y) / room)) * b.above(b.max) : 0;
    let i = 0;
    while (i < b.max && Math.abs(b.above(i + 1) - px) <= Math.abs(b.above(i) - px)) i++;
    b.set(i);
    window.Repaint();
}

/**
 * Copies a value to the clipboard and shows a "Copied <label>: <value>" notice.
 * @param {string} label - e.g. "Artist"
 * @param {string} value
 */
function showCopiedNotice(label, value) {
    if (!value) return;
    utils.SetClipboardText(value);
    showStatusNotice("Copied " + label + ": " + value);
}

/**
 * Opens a Discogs search in the default browser for artist + title + release (empty parts are skipped).
 * @param {{artist: string, title: string, album: string}} item
 */
let lastDiscogsTime = 0;
function openDiscogsSearch(item) {
    if (!item) return;
    if (Date.now() - lastDiscogsTime < 800) return; // a double click would otherwise open two tabs
    lastDiscogsTime = Date.now();
    const parts = [item.artist, item.title, item.album].filter(function (v) {
        return typeof v === "string" && v.trim().length > 0;
    });
    if (parts.length === 0) return;

    const queryText = parts.join(" ");
    const url = "https://www.discogs.com/search/?q=" + encodeURIComponent(queryText) + "&type=all";
    try {
        utils.Run(url);
        showStatusNotice("Discogs: " + parts.join(" - "));
    } catch (e) {
        console.log("Failed to open Discogs URL:", e);
        showStatusNotice("Discogs launch failed");
    }
}

/**
 * Opens the Bandcamp page of a release in the default browser.
 * @param {Object} rel
 */
let lastBandcampTime = 0;
function openReleasePage(rel) {
    if (!rel || !rel.url) return;
    if (Date.now() - lastBandcampTime < 800) return; // a double click would otherwise open two tabs
    lastBandcampTime = Date.now();
    try {
        utils.Run(rel.url);
    } catch (e) {
        console.log("Failed to open the release page:", e);
        showStatusNotice("Couldn't open the Bandcamp page");
    }
}

/**
 * Opens a MusicBrainz search in the default browser for the release (or the artist alone when there is no
 * release name), as an advanced (Lucene) query where every word is a fuzzy term with a 0.8 similarity, so small
 * spelling differences between Bandcamp and MusicBrainz still match.
 * @param {{artist: string, album: string}} item
 */
let lastMbTime = 0;
function openMusicBrainzSearch(item) {
    if (!item) return;
    if (Date.now() - lastMbTime < 800) return; // a double click would otherwise open two tabs
    lastMbTime = Date.now();
    const fuzzy = function (text) {
        // Lucene special characters are dropped; fuzzy terms skip the index analyzer, so they are lower-cased here
        const words = String(text || "").toLowerCase()
            .replace(/[+\-&|!(){}\[\]^"~*?:\\\/]/g, " ")
            .split(/\s+/)
            .filter(function (w) { return w.length > 0; });
        return words.map(function (w) { return w + "~0.8"; }).join(" ");
    };
    const artistQ = fuzzy(item.artist);
    const albumQ = fuzzy(item.album);
    let query = "";
    let type = "release";
    if (albumQ && artistQ) query = "release:(" + albumQ + ") AND artist:(" + artistQ + ")";
    else if (albumQ) query = "release:(" + albumQ + ")";
    else if (artistQ) {
        query = "artist:(" + artistQ + ")";
        type = "artist";
    }
    if (!query) return;
    const url = "https://musicbrainz.org/search?query=" + encodeURIComponent(query) + "&type=" + type + "&method=advanced";
    try {
        utils.Run(url);
        showStatusNotice("MusicBrainz: " + [item.artist, item.album].filter(function (v) { return !!v; }).join(" - "));
    } catch (e) {
        console.log("Failed to open MusicBrainz URL:", e);
        showStatusNotice("MusicBrainz launch failed");
    }
}

/**
 * Hit test: is (x, y) inside the rectangle {x, y, w, h}?
 * @returns {boolean}
 */
function pointInRect(x, y, rect) {
    if (!rect) return false;
    return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

/**
 * Returns the first registered hit target under (x, y), or null.
 * Targets are rebuilt on every paint in on_paint().
 * @returns {Object|null}
 */
function findHitTarget(x, y) {
    for (let i = 0; i < hitTargets.length; i++) {
        if (pointInRect(x, y, hitTargets[i].rect)) {
            return hitTargets[i];
        }
    }
    return null;
}


// ===================== URL input box =====================

// URL box text editing: a caret (urlCaret) and a selection anchor (urlAnchor); the selection is
// the range between them. urlLayout holds the character x offsets measured during the last paint,
// so mouse clicks can be converted to a caret position.
const URL_MAX_LENGTH = 300;
let urlLayout = null;
let urlLastDblTime = 0;

/**
 * Sets the URL text and puts the caret at the given position (no selection) and repaints.
 * @param {string} text
 * @param {number} caret - caret index in text
 */
function urlSetText(text, caret) {
    state.urlText = text;
    state.urlCaret = Math.max(0, Math.min(text.length, caret));
    state.urlAnchor = state.urlCaret;
    state.hoveredTarget = null;
    searchTextChanged();
    window.Repaint();
}

/**
 * Character class used for word boundaries: 0 = whitespace, 1 = letter/digit/underscore, 2 = punctuation.
 * @param {string} ch
 * @returns {number}
 */
function urlCharClass(ch) {
    if (/\s/.test(ch)) return 0;
    if (/[\w\u00C0-\uFFFF]/.test(ch)) return 1;
    return 2;
}

/**
 * Start and end of the word (or whitespace / punctuation run) at a character index.
 * Used by double-click. An index past the end selects the last run.
 * @param {number} idx
 * @returns {number[]} [start, end)
 */
function urlWordRange(idx) {
    const t = state.urlText;
    if (!t) return [0, 0];
    const i = Math.max(0, Math.min(idx, t.length - 1));
    const cls = urlCharClass(t.charAt(i));
    let s = i;
    let e = i + 1;
    while (s > 0 && urlCharClass(t.charAt(s - 1)) === cls) s--;
    while (e < t.length && urlCharClass(t.charAt(e)) === cls) e++;
    return [s, e];
}

/**
 * Ctrl+Left target: start of the previous word.
 * @param {number} i - caret index
 * @returns {number}
 */
function urlWordLeft(i) {
    const t = state.urlText;
    while (i > 0 && urlCharClass(t.charAt(i - 1)) === 0) i--;
    if (i > 0) {
        const cls = urlCharClass(t.charAt(i - 1));
        while (i > 0 && urlCharClass(t.charAt(i - 1)) === cls) i--;
    }
    return i;
}

/**
 * Ctrl+Right target: start of the next word.
 * @param {number} i - caret index
 * @returns {number}
 */
function urlWordRight(i) {
    const t = state.urlText;
    const len = t.length;
    if (i < len) {
        const cls = urlCharClass(t.charAt(i));
        while (i < len && urlCharClass(t.charAt(i)) === cls) i++;
    }
    while (i < len && urlCharClass(t.charAt(i)) === 0) i++;
    return i;
}

/**
 * True when some text is selected in the URL box.
 * @returns {boolean}
 */
function urlHasSelection() {
    return state.urlAnchor !== state.urlCaret;
}

/**
 * Selected range of the URL text.
 * @returns {number[]} [start, end) (equal when nothing is selected)
 */
function urlSelRange() {
    return [Math.min(state.urlAnchor, state.urlCaret), Math.max(state.urlAnchor, state.urlCaret)];
}

/**
 * Selects a range: the caret ends up at `caret`, the other end stays at `anchor`.
 * @param {number} anchor
 * @param {number} caret
 */
function urlSelect(anchor, caret) {
    const len = state.urlText.length;
    state.urlAnchor = Math.max(0, Math.min(len, anchor));
    state.urlCaret = Math.max(0, Math.min(len, caret));
    window.Repaint();
}

/**
 * Moves the caret. With `extend`, the selection grows (Shift); otherwise it is cleared.
 * @param {number} idx
 * @param {boolean} extend
 */
function urlMoveCaret(idx, extend) {
    state.urlCaret = Math.max(0, Math.min(state.urlText.length, idx));
    if (!extend) state.urlAnchor = state.urlCaret;
    window.Repaint();
}

/**
 * Replaces the selection (or inserts at the caret) with some text.
 * @param {string} ins - text to insert, may be empty (= delete the selection)
 */
function urlReplaceSelection(ins) {
    const r = urlSelRange();
    const t = state.urlText;
    let nt = t.substring(0, r[0]) + ins + t.substring(r[1]);
    if (nt.length > URL_MAX_LENGTH) nt = nt.substring(0, URL_MAX_LENGTH);
    urlSetText(nt, r[0] + ins.length);
}

/**
 * Converts a mouse x position to a character index in the URL text, using the offsets measured
 * during the last paint.
 * @param {number} x
 * @param {boolean} [underPointer=false] - true: index of the character under the pointer (double-click);
 *                                         false: nearest gap between characters (caret placement)
 * @returns {number}
 */
function urlIndexAt(x, underPointer) {
    const L = urlLayout;
    if (!L || !state.urlText) return 0;
    const rel = x - L.textX;
    if (rel <= 0) return L.start;
    for (let k = 0; k < L.xs.length - 1; k++) {
        const boundary = underPointer ? L.xs[k + 1] : (L.xs[k] + L.xs[k + 1]) / 2;
        if (rel < boundary) return L.start + k;
    }
    return L.start + L.xs.length - 1;
}

/**
 * Draws the URL box in the footer (placeholder, text with selection, caret, clear "x") and updates
 * urlRect and urlLayout. Nothing is drawn, and the box cannot be clicked, if there is less than
 * 90 px of room.
 * @param {GdiGraphics} gr
 * @param {number} x
 * @param {number} y
 * @param {number} w - available width
 * @param {number} h
 */
function drawUrlBox(gr, x, y, w, h) {
    if (w < 90) return;
    urlRect.x = x;
    urlRect.y = y;
    urlRect.w = w;
    urlRect.h = h;
    urlRect.visible = true;

    const focused = state.urlFocused;
    const text = state.urlText;
    const hasText = text.length > 0;
    const clearW = hasText ? 18 : 0;
    const textX = x + 6;
    const innerW = Math.max(10, w - 12 - clearW);
    const flags = DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX;

    urlClearRect = { x: x + w - clearW, y: y, w: clearW, h: h };

    gr.FillSolidRect(x, y, w, h, C.ctrlBg);
    gr.DrawRect(x, y, w, h, 1, focused ? C.accent : C.border);

    let caretX = textX;
    if (!hasText) {
        urlLayout = null;
        state.urlStart = 0;
        if (!focused) {
            gr.GdiDrawText("Search Bandcamp, or enter an address", fontFeedBtn, C.textMuted, textX, y, innerW, h, FLAGS_LEFT_ELLIPSIS);
        }
    } else {
        const caret = Math.min(state.urlCaret, text.length);

        // first visible character, chosen so that the caret always stays inside the box
        let start = Math.min(state.urlStart, text.length);
        if (caret < start) start = caret;
        while (start < caret && measureTextWidth(gr, text.substring(start, caret), fontFeedBtn) > innerW - 2) {
            start++;
        }
        state.urlStart = start;

        // x offset of every character boundary from `start` (stops a little after the right edge)
        const xs = [0];
        for (let i = start + 1; i <= text.length; i++) {
            const wi = measureTextWidth(gr, text.substring(start, i), fontFeedBtn);
            xs.push(wi);
            if (wi > innerW + 40) break;
        }
        urlLayout = { textX: textX, start: start, xs: xs };

        const last = start + xs.length - 1;
        const selS = Math.max(start, Math.min(state.urlAnchor, caret));
        const selE = Math.min(last, Math.max(state.urlAnchor, caret));
        const drawPart = function (from, to, colour) {
            if (to <= from) return;
            const px = xs[from - start];
            const pw = Math.min(xs[to - start] - px + 2, innerW - px);
            if (pw > 0) gr.GdiDrawText(text.substring(from, to), fontFeedBtn, colour, textX + px, y, pw, h, flags);
        };

        if (selE > selS) {
            const hx = xs[selS - start];
            const hw = Math.min(xs[selE - start], innerW) - hx;
            if (hw > 0) gr.FillSolidRect(textX + hx, y + 3, hw, h - 6, C.accentDim);
            drawPart(start, selS, C.textStrong);
            drawPart(selS, selE, C.onUrlSel);
            drawPart(selE, last, C.textStrong);
        } else {
            drawPart(start, last, C.textStrong);
        }

        caretX = textX + xs[Math.min(caret, last) - start];
        gr.GdiDrawText("\u00D7", fontFeedBtn, C.textDim, urlClearRect.x, y, clearW, h, FLAGS_BTN);
    }

    if (focused) {
        gr.FillSolidRect(caretX, y + 4, 1, h - 8, C.accent);
    }
}

/**
 * Asks the host to deliver typed characters and all keys (arrows included) to this panel.
 * In JSplitter, window.DlgCode is a property: on_char is only called once DLGC_WANTCHARS is set, and
 * without it Windows treats the keystrokes as unhandled and plays the error sound.
 * 0x0004 = DLGC_WANTALLKEYS, 0x0080 = DLGC_WANTCHARS.
 */
function requestKeyboardInput() {
    try {
        window.DlgCode = 0x0004 | 0x0080;
    } catch (e) {
        console.log("Bandcamp panel DlgCode error:", e);
    }
}

/**
 * foobar callback: a character was typed. Edits the URL text while the box has focus; typing replaces
 * the selection. Enter: load the page, or search the words. Esc: clear the text (or leave the box if already empty).
 * Ctrl+A selects all, Ctrl+C / Ctrl+X copy / cut the selection, Ctrl+V pastes,
 * Ctrl+Backspace deletes the previous word.
 * @param {number} code - character code
 * @returns {boolean} true when the key was consumed by the URL box
 */
function on_char(code) {
    if (state.filterFocused) return filterChar(code);
    if (!state.urlFocused) return false;
    const t = state.urlText;
    const c = state.urlCaret;

    if (code === 8) { // Backspace
        if (!urlHasSelection() && c > 0) state.urlAnchor = c - 1;
        if (urlHasSelection()) urlReplaceSelection("");
    } else if (code === 127) { // Ctrl+Backspace
        if (!urlHasSelection() && c > 0) state.urlAnchor = urlWordLeft(c);
        if (urlHasSelection()) urlReplaceSelection("");
    } else if (code === 13) { // Enter: load the page or search the words (or use the row picked with Up / Down)
        if (urlListShown() && state.histHover >= 0) pickUrlListRow(state.histHover);
        else submitUrlBox();
    } else if (code === 27) { // Esc: roll the list up first
        if (urlListShown()) {
            state.histOpen = false;
            state.histHover = -1;
            window.Repaint();
        } else if (t) {
            urlSetText("", 0);
        } else {
            state.urlFocused = false;
            window.Repaint();
        }
    } else if (code === 1) { // Ctrl+A
        urlSelect(0, t.length);
    } else if (code === 3 || code === 24) { // Ctrl+C / Ctrl+X
        if (urlHasSelection()) {
            const r = urlSelRange();
            utils.SetClipboardText(t.substring(r[0], r[1]));
            if (code === 24) urlReplaceSelection("");
        }
    } else if (code === 22) { // Ctrl+V
        try {
            const clip = String(utils.GetClipboardText() || "").replace(/[\r\n\t]+/g, " ");
            if (clip) urlReplaceSelection(clip);
        } catch (e) {
            console.log("Bandcamp panel paste error:", e);
        }
    } else if (code >= 32 && code !== 127) {
        state.histHover = -1;
        urlReplaceSelection(String.fromCharCode(code));
    }
    return true; // tell the host the key was handled (avoids the Windows error sound)
}

/**
 * foobar callback: a key was pressed. Left / Right / Home / End move the caret (with Shift: extend the
 * selection; with Ctrl: jump by word), Delete erases (Ctrl+Delete: next word). While the box has focus
 * every key is reported as handled, so foobar2000 shortcuts do not fire.
 * @param {number} vkey - virtual key code
 * @returns {boolean} true when the key was consumed by the URL box
 */
function urlKeyDown(vkey) {
    if (!state.urlFocused) return false;
    const shift = utils.IsKeyPressed(0x10);
    const ctrl = utils.IsKeyPressed(0x11);
    const t = state.urlText;
    const c = state.urlCaret;
    const r = urlSelRange();

    if (vkey === 37) { // Left
        if (!shift && urlHasSelection()) urlMoveCaret(r[0], false);
        else urlMoveCaret(ctrl ? urlWordLeft(c) : c - 1, shift);
    } else if (vkey === 39) { // Right
        if (!shift && urlHasSelection()) urlMoveCaret(r[1], false);
        else urlMoveCaret(ctrl ? urlWordRight(c) : c + 1, shift);
    } else if (vkey === 36) { // Home
        urlMoveCaret(0, shift);
    } else if (vkey === 35) { // End
        urlMoveCaret(t.length, shift);
    } else if (vkey === 46) { // Delete
        if (!urlHasSelection() && c < t.length) state.urlAnchor = ctrl ? urlWordRight(c) : c + 1;
        if (urlHasSelection()) urlReplaceSelection("");
    } else if ((vkey === 38 || vkey === 40) && (state.search || state.urlHistory.length > 0)) { // Up / Down: walk the list
        const n = histRect.visible ? histRect.count : 0; // rows that fit in the panel
        if (!state.histOpen) {
            state.histOpen = true;
            state.histHover = -1;
        } else if (n > 0) {
            if (vkey === 40) state.histHover = Math.min(n - 1, state.histHover + 1);
            else state.histHover = state.histHover < 0 ? n - 1 : Math.max(0, state.histHover - 1); // from the box: the row just above it
        }
        window.Repaint();
    }
    return true;
}

/**
 * foobar callback: left button pressed. Inside the URL box: focuses it and places the caret
 * (Shift extends the selection), starts a drag selection, clears the text if the "x" was hit, and
 * selects everything on a triple click (a click right after a double click).
 * @param {number} x
 * @param {number} y
 * @param {number} mask - mouse modifier flags (4 = Shift)
 */
function urlMouseDown(x, y, mask) {
    if (!urlRect.visible || !pointInRect(x, y, urlRect)) return;

    state.urlFocused = true;
    state.histOpen = true; // a click in the box unrolls the history of loaded pages, or the search results
    state.histHover = -1;
    requestKeyboardInput();
    searchTextChanged(); // words left in the box

    if (state.urlText && pointInRect(x, y, urlClearRect)) {
        urlSetText("", 0);
        return;
    }

    if (Date.now() - urlLastDblTime < 500) { // triple click: select all
        urlLastDblTime = 0;
        urlSelect(0, state.urlText.length);
        return;
    }

    const idx = urlIndexAt(x, false);
    state.urlDragging = true;
    urlMoveCaret(idx, !!(mask & 4));
}

/**
 * foobar callback: double click. Inside the URL box it selects the word under the pointer.
 * @param {number} x
 * @param {number} y
 * @param {number} mask
 */
function urlDblClick(x, y, mask) {
    if (!urlRect.visible || !pointInRect(x, y, urlRect)) return;
    if (state.urlText && pointInRect(x, y, urlClearRect)) return;

    state.urlFocused = true;
    state.urlDragging = false;
    requestKeyboardInput();

    const r = urlWordRange(urlIndexAt(x, true));
    urlLastDblTime = Date.now();
    urlSelect(r[0], r[1]);
}

/**
 * Extends the selection while the mouse is dragged from inside the URL box. Dragging past the left or
 * right edge moves the caret one character per mouse event, which scrolls the text.
 * @param {number} x
 */
function urlDragTo(x) {
    if (!utils.IsKeyPressed(0x01)) { // button released outside the panel
        state.urlDragging = false;
        return;
    }
    const left = urlRect.x + 6;
    const right = urlRect.x + urlRect.w - 6;
    let idx;
    if (x < left) idx = state.urlCaret - 1;
    else if (x > right) idx = state.urlCaret + 1;
    else idx = urlIndexAt(x, false);

    if (idx !== state.urlCaret) urlMoveCaret(idx, true);
}

/**
 * Shows the text (I-beam) cursor over the URL box and the normal arrow elsewhere.
 * @param {number} x
 * @param {number} y
 */
function urlUpdateCursor(x, y) {
    const over = urlRect.visible && pointInRect(x, y, urlRect) &&
        !(state.urlText && pointInRect(x, y, urlClearRect));
    if (over !== state.urlIbeam) {
        state.urlIbeam = over;
        try {
            window.SetCursor(over ? 32513 : 32512);
        } catch (e) {}
    }
}

/**
 * foobar callback: the panel gained or lost keyboard focus. Losing it leaves the URL box.
 * @param {boolean} is_focused
 */
function on_focus(is_focused) {
    if (!is_focused && state.urlFocused) {
        state.urlFocused = false;
        state.urlDragging = false;
        state.histOpen = false;
        window.Repaint();
    }
    if (!is_focused && state.filterFocused) {
        state.filterFocused = false;
        window.Repaint();
    }
}


// ===================== Bandcamp search =====================

// Words typed in the URL box are searched on Bandcamp, with the request that the search box of its site sends.
// It is not a documented service: the answer is checked, and everything about addresses (typing or pasting
// one, the history, a bare artist name + Enter) works without it.
const SEARCH_URL = "https://bandcamp.com/api/bcsearch_public_api/1/autocomplete_elastic";
const SEARCH_DELAY_MS = 350;        // pause in the typing before the search starts
const SEARCH_TIMEOUT_MS = 10000;    // no answer after this long: the search failed
const SEARCH_MAX_FAILS = 2;         // failures in a row after which typing no longer searches...
const SEARCH_PAUSE_MS = 5 * 60000;  // ...for this long (Enter still tries)
const SEARCH_ROW_H = 36;
const SEARCH_LIMITS = { b: 5, a: 4, t: 2 }; // results shown: artists / labels, albums, tracks

let searchTimer = null;
let searchToken = 0;
let searchFails = 0;
let searchPausedUntil = 0;
let searchCache = {};   // lower case words -> results
let listPickedAt = 0;   // when a row of the list above the URL box was clicked

/**
 * Is a text of the URL box words to search, and not an address (complete or being typed)?
 * @param {string} text
 * @returns {boolean}
 */
function isSearchText(text) {
    const t = String(text || "").trim();
    if (t.length < 2 || /^https?:/i.test(t) || /^[^\s\/]+\//.test(t)) return false;
    return !/^[^\s\/.]+(\.[^\s\/.]+)*\.[a-z]{2,}$/i.test(t);
}

/**
 * Is a text a single word that can be the name of a Bandcamp address (name.bandcamp.com)?
 * @param {string} text
 * @returns {boolean}
 */
function isBareName(text) {
    return /^[a-z0-9][a-z0-9-]*$/i.test(String(text || "").trim());
}

/**
 * The text of the URL box changed: forgets the results of other words and, after a short pause, searches the new ones.
 */
function searchTextChanged() {
    const text = state.urlText.trim();
    if (state.search && state.search.text === text) return;
    if (searchTimer) {
        window.ClearTimeout(searchTimer);
        searchTimer = null;
    }
    searchToken++; // an answer still to come is about other words
    if (!state.urlFocused || !isSearchText(text)) {
        state.search = null;
        return;
    }
    if (Date.now() < searchPausedUntil) {
        state.search = null;
        return;
    }
    // the previous results stay visible until the new ones arrive
    state.search = { text: text, status: "loading", rows: state.search ? state.search.rows : [], pickFirst: false };
    state.histOpen = true;
    state.histHover = -1;
    searchTimer = window.SetTimeout(function () {
        searchTimer = null;
        runSearch(text);
    }, SEARCH_DELAY_MS);
}

/**
 * Asks Bandcamp for some words and shows the answer, if the box still holds them.
 * @param {string} text
 */
function runSearch(text) {
    const token = ++searchToken;
    const key = text.toLowerCase();
    let answered = false;
    const finish = function (rows) { // null = the search failed
        if (answered) return;
        answered = true;
        if (rows) {
            searchFails = 0;
            searchPausedUntil = 0;
            if (Object.keys(searchCache).length >= 50) searchCache = {};
            searchCache[key] = rows;
        } else if (++searchFails >= SEARCH_MAX_FAILS) {
            searchPausedUntil = Date.now() + SEARCH_PAUSE_MS;
        }
        const s = state.search;
        if (token !== searchToken || !s || s.text !== text) return;
        s.status = rows ? "ready" : "failed";
        s.rows = rows || [];
        state.histHover = (s.pickFirst && s.rows.length > 0) ? 0 : -1;
        state.hoveredTarget = null;
        window.Repaint();
    };

    if (Object.prototype.hasOwnProperty.call(searchCache, key)) {
        finish(searchCache[key]);
        return;
    }
    window.SetTimeout(function () { finish(null); }, SEARCH_TIMEOUT_MS);
    try {
        httpPostJson(SEARCH_URL, { search_text: text, search_filter: "", full_page: false, fan_id: null }, function (ok, body) {
            const rows = ok ? parseSearchResults(body) : null;
            if (!rows) console.log("Bandcamp panel: the search gave no usable answer");
            finish(rows);
        });
    } catch (e) {
        console.log("Bandcamp panel search error:", e);
        finish(null);
    }
}

/**
 * Reads the answer of the Bandcamp search: artists and labels first, then albums, then tracks.
 * @param {string} body
 * @returns {Object[]|null} [{ kind: "b" | "a" | "t", name, sub, url, artist, artUrl, thumb }], null when the
 *                          answer is not in the expected form
 */
function parseSearchResults(body) {
    let list = null;
    try {
        list = JSON.parse(body).auto.results;
    } catch (e) {}
    if (!Array.isArray(list)) return null;

    const found = { b: [], a: [], t: [] };
    let known = 0; // results that are understood; fans are, but they are not shown
    list.forEach(function (r) {
        if (!r) return;
        if (r.type === "f") known++;
        const kind = r.type;
        if (kind !== "b" && kind !== "a" && kind !== "t") return;
        const url = String((kind === "b" ? r.item_url_root : r.item_url_path) || "").split(/[?#]/)[0];
        const name = cleanMetaString(r.name);
        if (!name || !/^https?:\/\/[^\/\s]+\.[^\/\s]+/i.test(url)) return;
        if (kind !== "b" && !/\/(album|track)\//i.test(url)) return;
        known++;
        if (found[kind].length >= SEARCH_LIMITS[kind]) return;
        const artist = cleanMetaString(r.band_name);
        let sub;
        if (kind === "b") {
            sub = [r.is_label ? "Label" : "Artist", cleanMetaString(r.location), cleanMetaString(r.genre_name)]
                .filter(function (s) { return !!s; }).join("  \u00B7  ");
        } else {
            const album = kind === "t" ? cleanMetaString(r.album_name) : "";
            sub = (kind === "a" ? "Album" : "Track") + (artist ? " by " + artist : "") + (album ? ", on " + album : "");
        }
        const artUrl = (kind !== "b" && r.art_id) ? artUrlFromId(r.art_id) : "";
        const img = String(r.img || "");
        found[kind].push({
            kind: kind, name: name, sub: sub, url: url, artist: artist, artUrl: artUrl,
            thumb: kind === "b" ? (/^https:\/\/f4\.bcbits\.com\/img\//i.test(img) ? img : "") : artUrl.replace(/_\d+\.jpg$/, "_3.jpg") // 3 = 100 x 100 px
        });
    });
    if (list.length > 0 && known === 0) return null; // the results no longer look like they did
    return found.b.concat(found.a, found.t);
}

/**
 * Are the search results (or "Searching...", or the reason why there are none) unrolled above the URL box?
 * @returns {boolean}
 */
function searchListShown() {
    return state.urlFocused && state.histOpen && !!state.search;
}

/**
 * Is a list (search results or history) unrolled above the URL box?
 * @returns {boolean}
 */
function urlListShown() {
    return searchListShown() || urlHistoryShown();
}

/**
 * Uses a row of the list above the URL box.
 * @param {number} i
 */
function pickUrlListRow(i) {
    listPickedAt = Date.now();
    if (searchListShown()) pickSearchResult(i);
    else pickUrlHistory(i);
}

/**
 * Loads the page of an artist / label that was found, or adds the album / track to the playlist.
 * @param {number} i - index in state.search.rows
 */
function pickSearchResult(i) {
    const r = state.search.rows[i];
    if (!r) return;
    state.histOpen = false;
    state.histHover = -1;
    state.hoveredTarget = null;
    if (r.kind === "b") {
        state.urlFocused = false;
        const base = normalizeBandcampUrl(r.url);
        urlSetText(base, base.length);
        loadBandcamp();
        return;
    }
    const same = findAnywhere(r.url);
    const loaded = state.releases.filter(function (x) { return x.url === r.url; })[0]; // the object that is already in use, if any
    addToQueue(same ? same.rel : (libFind(r.url) || loaded || {
        url: r.url, title: r.name, artist: r.artist, type: r.kind === "t" ? "track" : "album",
        artUrl: r.artUrl, info: null, loading: false, error: ""
    }));
}

/**
 * Enter or GO: loads the address (or the bare artist name) of the URL box. Words are searched: the first
 * result is highlighted, and Enter once more uses it.
 */
function submitUrlBox() {
    const text = state.urlText.trim();
    if (!isSearchText(text) || isBareName(text)) {
        state.histOpen = false;
        state.urlFocused = false;
        window.Repaint();
        loadBandcamp();
        return;
    }
    state.urlFocused = true;
    state.histOpen = true;
    state.histHover = -1;
    requestKeyboardInput();
    const s = state.search;
    if (s && s.text === text && s.status === "ready") {
        if (s.rows.length > 0) state.histHover = 0;
    } else {
        const waiting = !!s && s.text === text && s.status === "loading" && !searchTimer; // already asked
        state.search = { text: text, status: "loading", rows: [], pickFirst: true };
        if (searchTimer) {
            window.ClearTimeout(searchTimer);
            searchTimer = null;
        }
        if (!waiting) runSearch(text);
    }
    window.Repaint();
}

/**
 * Draws the search results, unrolled upwards from the URL box over the rest of the panel: picture, name, then
 * what it is (artist or label with its city and genre, album, track).
 * @param {GdiGraphics} gr
 * @param {string|null} hoveredKey
 */
function drawSearchList(gr, hoveredKey) {
    const s = state.search;
    const maxRows = Math.floor((urlRect.y - 6) / SEARCH_ROW_H);
    if (maxRows <= 0) return;
    const n = Math.min(s.rows.length, maxRows);
    const w = Math.max(urlRect.w, Math.min(400, window.Width - 20));
    const h = Math.max(1, n) * SEARCH_ROW_H + 2;
    histRect.x = Math.max(0, Math.min(urlRect.x, window.Width - 10 - w)); // a narrow panel: it starts left of the box
    histRect.y = urlRect.y - h - 1;
    histRect.w = w;
    histRect.h = h;
    histRect.count = n;
    histRect.visible = true;

    gr.FillSolidRect(histRect.x, histRect.y, w, h, C.bg);
    gr.DrawRect(histRect.x, histRect.y, w, h, 1, C.border3);
    const targets = [];
    if (n === 0) {
        const msg = s.status === "loading" ? "Searching Bandcamp..." :
            (s.status === "failed" ? "The search isn't available. Enter an address instead." : "Nothing found on Bandcamp");
        gr.GdiDrawText(msg, fontFeedBtn, C.textDim, histRect.x + 9, histRect.y + 1, w - 18, SEARCH_ROW_H, FLAGS_LEFT_ELLIPSIS);
    }
    const pic = SEARCH_ROW_H - 6;
    for (let i = 0; i < n; i++) {
        const r = s.rows[i];
        const rect = { x: histRect.x + 1, y: histRect.y + 1 + i * SEARCH_ROW_H, w: w - 2, h: SEARCH_ROW_H };
        const key = "search:" + i;
        targets.push({ rect: rect, type: "search", key: key, index: i, value: "", label: "Search result" });
        const isHov = hoveredKey === key || state.histHover === i;
        gr.FillSolidRect(rect.x, rect.y, rect.w, rect.h, isHov ? C.hoverFill : (i % 2 === 0 ? C.ctrlBg : C.bg));
        const img = getThumb(r.thumb, pic);
        if (img) gr.DrawImage(img, rect.x + 3, rect.y + 3, pic, pic, 0, 0, img.Width, img.Height);
        else gr.FillSolidRect(rect.x + 3, rect.y + 3, pic, pic, C.ctrlBg2);

        const tx = rect.x + 3 + pic + 8;
        let right = rect.x + rect.w - 8;
        if (r.kind !== "b" && isHov) { // what a click does, when it is not to load a page
            const label = "Add to playlist";
            const lw = measureTextWidth(gr, label, fontFeedBtn);
            gr.GdiDrawText(label, fontFeedBtn, C.accent, right - lw, rect.y, lw, rect.h, FLAGS_LEFT_ELLIPSIS);
            right -= lw + 10;
        }
        gr.GdiDrawText(r.name, fontHistMain, C.textStrong, tx, rect.y + 2, right - tx, 17, FLAGS_LEFT_ELLIPSIS);
        gr.GdiDrawText(r.sub, fontFeedBtn, C.textDim, tx, rect.y + 18, right - tx, 15, FLAGS_LEFT_ELLIPSIS);
    }
    hitTargets = targets.concat(hitTargets); // drawn over everything else: hit first
}


// ===================== Text & cover helpers =====================

/**
 * Pixel width of a string in a given font (rounded up).
 * @param {GdiGraphics} gr
 * @param {string} text
 * @param {GdiFont} font
 * @returns {number}
 */
function measureTextWidth(gr, text, font) {
    if (!text) return 0;
    return Math.ceil(gr.CalcTextWidth(text, font));
}

/**
 * Decodes common HTML entities (named and numeric) found in API metadata.
 * @param {string} str
 * @returns {string}
 */
function decodeHtmlEntities(str) {
    return str
        .replace(/&amp;/gi, "&")
        .replace(/&quot;/gi, "\"")
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&#(\d+);/g, function (_, code) {
            const n = parseInt(code, 10);
            return (n > 0 && n < 0x10FFFF) ? String.fromCharCode(n) : "";
        })
        .replace(/&#x([0-9a-f]+);/gi, function (_, hex) {
            const n = parseInt(hex, 16);
            return (n > 0 && n < 0x10FFFF) ? String.fromCharCode(n) : "";
        });
}

/**
 * Normalizes a metadata string: decodes entities, strips control/zero-width characters,
 * collapses whitespace and trims. Returns "" for non-strings.
 * @param {*} str
 * @returns {string}
 */
function cleanMetaString(str) {
    if (!str || typeof str !== "string") return "";
    let out = decodeHtmlEntities(str);
    out = out.replace(/[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/g, " ");
    out = out.replace(/\u00A0/g, " ");
    return out.trim().replace(/\s+/g, " ");
}

/**
 * Small FNV-1a hash (hex), used to build unique cover cache file names.
 * @param {string} str
 * @returns {string}
 */
function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
}

/**
 * Forgets the current cover image and its URL.
 */
function clearCover() {
    state.coverImg = null;
    state.coverUrl = "";
    state.currentCoverPath = "";
    state.loadedCoverUrl = "";
}

/**
 * Deletes cached cover files (in the artwork subfolder) except the one in use.
 * @param {string} keepPath
 */
function cleanupOldCovers(keepPath) {
    try {
        const files = utils.Glob(ARTWORK_DIR + "cover_*");
        for (let i = 0; i < files.length; i++) {
            if (files[i] !== keepPath) {
                try {
                    utils.RemovePath(files[i]);
                } catch (e) {
                    // a file still in use is simply kept until the next cleanup
                }
            }
        }
    } catch (e) {
        console.log("Bandcamp panel cover cleanup error:", e);
    }
}

/**
 * Downloads a cover image into the artwork subfolder of the cache folder (async; handled in on_download_file_done).
 * A counter in the file name guarantees a fresh file for every request.
 * @param {string} url
 */
function requestCoverDownload(url) {
    state.coverCounter++;
    const extMatch = url.split("?")[0].match(/\.(jpe?g|png|webp|gif)$/i);
    const ext = extMatch ? extMatch[1].toLowerCase() : "jpg";
    const destPath = ARTWORK_DIR + "cover_" + state.coverCounter + "_" + hashString(url + "#" + state.coverCounter) + "." + ext;
    state.coverRequestPath = destPath;
    state.coverRequestUrl = url;
    utils.DownloadFileAsync(url, destPath);
}



// ===================== Thumbnails =====================
// Covers are downloaded once into the thumbs folder (named after a hash of the URL) and kept as small squares:
// THUMB_SIZE for the rows of the tracklist, bigger ones for the grid view. One file serves every size.

let thumbCache = {};   // "coverUrl|size" -> { img: GdiBitmap|null, loading: boolean }
let thumbPending = {}; // lower-cased download path -> { url, sizes: {size: true} }

/**
 * Path of the cached cover file for a cover URL.
 * @param {string} url
 * @returns {string}
 */
function thumbPath(url) {
    const extMatch = url.split("?")[0].match(/\.(jpe?g|png|webp|gif)$/i);
    const ext = extMatch ? extMatch[1].toLowerCase() : "jpg";
    return THUMB_DIR + hashString(url) + "." + ext;
}

/**
 * Loads a cached cover file, crops it to a square and resizes it to size x size, then stores it in thumbCache.
 * A file that cannot be read (for example an interrupted download) is deleted so that it is fetched again
 * next time.
 * @param {string} url
 * @param {string} path
 * @param {number} size
 * @param {boolean} [keepFile] - do not delete the file when it cannot be read (a cover saved in the library)
 */
function loadThumb(url, path, size, keepFile) {
    let img = null;
    try {
        const full = gdi.Image(path);
        if (full) {
            const side = Math.min(full.Width, full.Height);
            const square = (full.Width === full.Height) ? full : full.Clone(
                Math.floor((full.Width - side) / 2), Math.floor((full.Height - side) / 2), side, side);
            img = square.Resize(size, size, 7); // 7 = HighQualityBicubic
        }
    } catch (e) {
        console.log("Bandcamp panel thumbnail error:", e);
    }
    if (!img && !keepFile) {
        try { utils.RemovePath(path); } catch (e) {}
    }
    thumbCache[url + "|" + size] = { img: img, loading: false };
}

/**
 * The cover.jpg saved next to the tracks of a release of the local library, "" when there is none (yet).
 * @param {Object} rel
 * @returns {string}
 */
function localCoverPath(rel) {
    if (!isSaved(rel) || !rel.info || rel.info.tracks.length === 0 || !rel.layout) return "";
    const p = rel.layout.dir + "cover.jpg";
    return utils.IsFile(p) ? p : "";
}

/**
 * Thumbnail of a cover file on disk, null while the file does not exist.
 * @param {string} path
 * @param {number} [size]
 * @returns {GdiBitmap|null}
 */
function getLocalThumb(path, size) {
    size = size || THUMB_SIZE;
    const ck = path + "|" + size;
    const cached = thumbCache[ck];
    if (cached) return cached.img;
    loadThumb(path, path, size, true);
    return thumbCache[ck].img;
}

/**
 * Thumbnail of a release: the cover saved in the local library when there is one (so it also works offline),
 * otherwise the cover from Bandcamp.
 * @param {Object} rel
 * @param {number} [size]
 * @returns {GdiBitmap|null}
 */
function thumbFor(rel, size) {
    const lc = localCoverPath(rel);
    if (lc) {
        const t = getLocalThumb(lc, size);
        if (t) return t;
    }
    return getThumb(rel.artUrl || (rel.info && rel.info.artUrl), size);
}

/**
 * Returns the thumbnail of a cover URL at the given size, or null if it is not available (yet).
 * The first call for an URL loads the cached file, or starts its download; on_download_file_done
 * repaints the panel when the download is finished.
 * @param {string} url
 * @param {number} [size] - side in px, THUMB_SIZE by default
 * @returns {GdiBitmap|null}
 */
function getThumb(url, size) {
    if (!url) return null;
    size = size || THUMB_SIZE;
    const ck = url + "|" + size;
    const cached = thumbCache[ck];
    if (cached) return cached.img;

    const path = thumbPath(url);
    const pend = thumbPending[path.toLowerCase()];
    if (pend) { // already being downloaded for another size
        pend.sizes[size] = true;
        thumbCache[ck] = { img: null, loading: true };
        return null;
    }
    if (utils.IsFile(path)) {
        loadThumb(url, path, size);
    } else {
        thumbCache[ck] = { img: null, loading: true };
        const sizes = {};
        sizes[size] = true;
        thumbPending[path.toLowerCase()] = { url: url, sizes: sizes };
        utils.DownloadFileAsync(url, path);
    }
    return thumbCache[ck].img;
}

// ===================== Placeholder logo =====================
// Grey disc with a slanted bar (Bandcamp-like mark), shown when there is no cover art.
// fill-rule="evenodd" makes the bar transparent, so the panel background shows through it.
const LOGO_SVG_PATH = "M82.6,0 A82.6,82.6 0 1,0 82.6,165.2 A82.6,82.6 0 1,0 82.6,0 Z M40,118 L70,47 L128,47 L98,118 Z";
let logoCache = {}; // size in px -> rasterized logo (the header logo and the placeholders of the playlist coexist)

/**
 * Returns the logo rasterized at the given size (square), cached per size.
 * @param {number} size - width and height in px
 * @returns {GdiBitmap|null} null if the SVG could not be loaded
 */
function getLogoImage(size) {
    const px = Math.round(size);
    if (logoCache[px]) return logoCache[px];

    let img = null;
    try {
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="165.2" height="165.2" viewBox="0 0 165.2 165.2">' +
            '<path fill="' + themeHex(C.textDim) + '" fill-rule="evenodd" d="' + LOGO_SVG_PATH + '"/></svg>';
        img = gdi.LoadSVG(svg, px);
    } catch (e) {
        console.log("Bandcamp panel logo error:", e);
    }
    if (img) {
        if (Object.keys(logoCache).length >= 8) logoCache = {}; // panel resizing creates many sizes: keep it small
        logoCache[px] = img;
    }
    return img;
}

/**
 * Draws the placeholder logo when no cover art is available.
 * @param {GdiGraphics} gr
 * @param {number} x
 * @param {number} y
 * @param {number} size - diameter in px
 */
function drawLogo(gr, x, y, size) {
    if (size <= 4) return;
    const img = getLogoImage(size);
    if (img) {
        gr.DrawImage(img, x, y, size, size, 0, 0, img.Width, img.Height);
    }
}

const HEART_SVG_PATH = "M12 20.7l-1.3-1.2C5.6 14.9 2.6 12.1 2.6 8.6 2.6 5.8 4.8 3.6 7.6 3.6c1.7 0 3.4.8 4.4 2.1 1-1.3 2.7-2.1 4.4-2.1 2.8 0 5 2.2 5 5 0 3.5-3 6.3-8.1 10.9z";
let iconCache = {}; // "name|size|colour" -> GdiBitmap, null when the SVG could not be loaded

/**
 * Outline of a cog in a 24 x 24 box: eight teeth and a round hole (to be filled with the even-odd rule).
 * @returns {string} SVG path
 */
function cogPath() {
    const pts = [];
    for (let i = 0; i < 8; i++) {
        const mid = i * Math.PI / 4;
        const corners = [[-0.27, 7.8], [-0.17, 11], [0.17, 11], [0.27, 7.8]]; // angle from the middle of the tooth, radius
        for (let k = 0; k < corners.length; k++) {
            const a = mid + corners[k][0];
            pts.push((12 + corners[k][1] * Math.sin(a)).toFixed(2) + " " + (12 - corners[k][1] * Math.cos(a)).toFixed(2));
        }
    }
    return "M" + pts.join("L") + "ZM15.6 12A3.6 3.6 0 1 0 8.4 12A3.6 3.6 0 1 0 15.6 12Z";
}

/**
 * Draws a small icon.
 * @param {GdiGraphics} gr
 * @param {string} name - "heart" (outline), "heartfull", "info", "cog", "bandcamp", "download", "downloaded", "play" (triangle
 *        pointing right) or "down" (triangle pointing down)
 * @param {number} x
 * @param {number} y
 * @param {number} size - side in px
 * @param {number} col
 */
function drawIcon(gr, name, x, y, size, col) {
    const ck = name + "|" + size + "|" + col;
    if (iconCache[ck] === undefined) {
        const c = themeHex(col);
        const box = name === "bandcamp" ? 165.2 : 24; // side of the box the path is drawn in
        let body = "";
        if (name === "info") {
            body = '<circle cx="12" cy="12" r="10.5" fill="none" stroke="' + c + '" stroke-width="1.8"/>' +
                '<circle cx="12" cy="7.2" r="1.5" fill="' + c + '"/><rect x="10.8" y="10.4" width="2.4" height="7.4" fill="' + c + '"/>';
        } else if (name === "cog") {
            body = '<path d="' + cogPath() + '" fill="' + c + '" fill-rule="evenodd"/>';
        } else if (name === "download") { // an arrow above a tray
            body = '<path d="M10 2H14V10H19L12 17L5 10H10ZM2 15H5V19H19V15H22V22H2Z" fill="' + c + '"/>';
        } else if (name === "downloaded") { // a check mark above the same tray
            body = '<path d="M7 9.2L11 13.2L18.5 4" fill="none" stroke="' + c + '" stroke-width="3.4"/>' +
                '<path d="M2 15H5V19H19V15H22V22H2Z" fill="' + c + '"/>';
        } else if (name === "play") {
            body = '<path d="M4 2L21 12L4 22Z" fill="' + c + '"/>';
        } else if (name === "down") {
            body = '<path d="M2 5H22L12 20Z" fill="' + c + '"/>';
        } else if (name === "bandcamp") { // same mark as the placeholder logo
            body = '<path d="' + LOGO_SVG_PATH + '" fill="' + c + '" fill-rule="evenodd"/>';
        } else {
            body = '<path d="' + HEART_SVG_PATH + '" fill="' + (name === "heartfull" ? c : "none") + '" stroke="' + c + '" stroke-width="2.2"/>';
        }
        let img = null;
        try {
            img = gdi.LoadSVG('<svg xmlns="http://www.w3.org/2000/svg" width="' + box + '" height="' + box + '" viewBox="0 0 ' + box + ' ' + box + '">' + body + '</svg>', size);
        } catch (e) {
            console.log("Bandcamp panel icon error:", e);
        }
        iconCache[ck] = img || null;
    }
    const img = iconCache[ck];
    if (img) {
        gr.DrawImage(img, x, y, size, size, 0, 0, img.Width, img.Height);
    } else { // no SVG support: a character instead
        const chars = { info: "i", cog: "\u2699", heartfull: "\u2665", heart: "\u2661", bandcamp: "\u25CF", play: "\u25B6", down: "\u25BC", download: "\u2193", downloaded: "\u2713" };
        gr.GdiDrawText(chars[name], fontArtist, col, x - 2, y - 2, size + 4, size + 4, FLAGS_BTN);
    }
}

/**
 * Deletes every cached thumbnail file (they are cheap to download again).
 */
function cleanupThumbs() {
    try {
        const files = utils.Glob(THUMB_DIR + "*");
        for (let i = 0; i < files.length; i++) {
            try { utils.RemovePath(files[i]); } catch (e) {}
        }
    } catch (e) {
        console.log("Bandcamp panel thumbnail cleanup error:", e);
    }
}

// ===================== HTTP =====================

/**
 * Starts an asynchronous GET request; the callback is routed from on_http_request_done.
 * @param {string} url
 * @param {function(boolean, string, number)} cb - (ok, responseText, httpStatus); ok = HTTP 2xx
 */
function httpGet(url, cb) {
    const id = utils.HTTPRequestAsync(0, url, HTTP_HEADERS);
    httpTasks[id] = cb;
}

/**
 * Starts an asynchronous POST request with a JSON body. Throws if the component cannot send it.
 * @param {string} url
 * @param {Object} data
 * @param {function(boolean, string, number)} cb - see httpGet
 */
function httpPostJson(url, data, cb) {
    const headers = JSON.stringify({ "User-Agent": HTTP_HEADERS.replace(/^User-Agent:\s*/, ""), "Content-Type": "application/json" });
    const body = JSON.stringify(data).replace(/[\u007F-\uFFFF]/g, function (ch) { // plain ASCII, whatever encoding is sent
        return "\\u" + ("0000" + ch.charCodeAt(0).toString(16)).slice(-4);
    });
    const id = utils.HTTPRequestAsync(1, url, headers, body);
    httpTasks[id] = cb;
}

/**
 * foobar callback for all HTTP requests: hands the response to the callback registered by httpGet.
 * @param {number} task_id
 * @param {boolean} success
 * @param {string} response_text
 * @param {number} status - HTTP status
 */
function on_http_request_done(task_id, success, response_text, status) {
    const cb = httpTasks[task_id];
    if (!cb) return;
    delete httpTasks[task_id];
    const ok = !!success && status >= 200 && status < 300;
    try {
        cb(ok, response_text || "", status);
    } catch (e) {
        console.log("Bandcamp panel request handler error:", e);
    }
}

// ===================== Bandcamp page parsing =====================

/**
 * Decodes the HTML entities of an attribute value that holds JSON (&quot; first, &amp; last,
 * so that "&amp;quot;" is not decoded twice).
 * @param {string} str
 * @returns {string}
 */
function decodeAttr(str) {
    return String(str)
        .replace(/&quot;/gi, "\"")
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&#(\d+);/g, function (_, code) {
            const n = parseInt(code, 10);
            return (n > 0 && n < 0x10FFFF) ? String.fromCharCode(n) : "";
        })
        .replace(/&#x([0-9a-f]+);/gi, function (_, hex) {
            const n = parseInt(hex, 16);
            return (n > 0 && n < 0x10FFFF) ? String.fromCharCode(n) : "";
        })
        .replace(/&amp;/gi, "&");
}

/**
 * Turns what the user typed into the origin of a Bandcamp page.
 * "artist", "artist.bandcamp.com", "https://artist.bandcamp.com/album/x" and custom domains all work.
 * @param {string} text
 * @returns {string} e.g. "https://artist.bandcamp.com", or "" if nothing usable was typed
 */
function normalizeBandcampUrl(text) {
    let u = String(text || "").trim();
    if (!u) return "";
    if (!/^https?:\/\//i.test(u)) u = "https://" + u;
    const m = u.match(/^https?:\/\/([^\/?#\s]+)/i);
    if (!m) return "";
    let host = m[1].toLowerCase();
    if (host.indexOf(".") === -1) host += ".bandcamp.com"; // a bare artist name
    return "https://" + host;
}

/**
 * Makes an absolute URL out of an href found on a Bandcamp page, without query string or fragment.
 * @param {string} href
 * @param {string} origin
 * @returns {string}
 */
function absoluteUrl(href, origin) {
    if (!href) return "";
    let h = decodeAttr(href).trim();
    if (/^https?:\/\//i.test(h)) {
        // keep it
    } else if (h.indexOf("//") === 0) {
        h = "https:" + h;
    } else {
        if (h.charAt(0) !== "/") h = "/" + h;
        h = origin + h;
    }
    return h.split("#")[0].split("?")[0];
}

/**
 * URL of a Bandcamp cover image from its numeric art id.
 * @param {string|number} artId
 * @returns {string}
 */
function artUrlFromId(artId) {
    return "https://f4.bcbits.com/img/a" + artId + "_" + ART_SIZE_SUFFIX + ".jpg";
}

/**
 * Content of a <meta property="..."> tag, whatever the attribute order.
 * @param {string} html
 * @param {string} prop
 * @returns {string}
 */
function metaContent(html, prop) {
    const a = new RegExp("<meta[^>]*property=\"" + prop + "\"[^>]*content=\"([^\"]*)\"", "i").exec(html);
    if (a) return cleanMetaString(a[1]);
    const b = new RegExp("<meta[^>]*content=\"([^\"]*)\"[^>]*property=\"" + prop + "\"", "i").exec(html);
    return b ? cleanMetaString(b[1]) : "";
}

/**
 * Artist / label name of a Bandcamp page (og:site_name, else the last part of the <title>).
 * @param {string} html
 * @returns {string}
 */
function parsePageTitle(html) {
    const site = metaContent(html, "og:site_name");
    if (site) return site;
    const m = html.match(/<title>([\s\S]*?)<\/title>/i);
    if (m) {
        const parts = cleanMetaString(m[1]).split("|");
        return parts[parts.length - 1].trim();
    }
    return "";
}

/**
 * Extracts every release of an artist's or label's /music page. The complete list is in the
 * data-client-items attribute of the music grid (JSON); the visible <li> tiles are used as a complement
 * (and as the only source if the attribute is missing).
 * @param {string} html
 * @param {string} origin - origin of the page, to resolve relative links
 * @param {string} defaultArtist - used when a tile names no artist (artist pages)
 * @returns {Object[]} releases in page order (newest first)
 */
function parseReleaseGrid(html, origin, defaultArtist) {
    const list = [];
    const seen = {};
    const hostOf = function (u) {
        const hm = String(u).match(/^https?:\/\/([^\/?#]+)/i);
        return hm ? hm[1].toLowerCase() : "";
    };
    const baseHost = hostOf(origin);
    let labelHits = 0;   // links with the ?label=<id> parameter Bandcamp puts on label pages
    let foreignHits = 0; // releases hosted on another artist's own site

    const add = function (pageUrl, title, artist, artId, type, dateStr, itemId) {
        const url = absoluteUrl(pageUrl, origin);
        if (!url || seen[url] || !/\/(album|track)\//i.test(url)) return;
        seen[url] = true;
        if (/[?&]label=\d+/.test(decodeAttr(pageUrl))) labelHits++;
        if (hostOf(url) !== baseHost) foreignHits++;
        const ym = String(dateStr || "").match(/\b(19\d\d|20\d\d)\b/);
        list.push({
            year: ym ? ym[1] : "",
            id: itemId || "", // "album-123": stays the same when the address changes
            url: url,
            title: cleanMetaString(title) || "(untitled)",
            artist: cleanMetaString(artist) || defaultArtist || "",
            type: type || (/\/track\//i.test(url) ? "track" : "album"),
            artUrl: artId ? artUrlFromId(artId) : "",
            info: null,
            loading: false,
            error: ""
        });
    };

    const cm = html.match(/data-client-items="([^"]*)"/i);
    if (cm) {
        try {
            const items = JSON.parse(decodeAttr(cm[1]));
            for (let i = 0; i < items.length; i++) {
                const it = items[i];
                if (it) add(it.page_url, it.title, it.artist || it.band_name, it.art_id, it.type, it.release_date || it.publish_date || it.releasedate || it.year,
                    it.id ? (it.type || "album") + "-" + it.id : "");
            }
        } catch (e) {
            console.log("Bandcamp panel client-items parse error:", e);
        }
    }

    const liRe = /<li\b[^>]*class="[^"]*music-grid-item[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
    let m;
    while ((m = liRe.exec(html)) !== null) {
        const body = m[1];
        const hm = body.match(/<a\b[^>]*href="([^"]+)"/i);
        if (!hm) continue;
        let title = "";
        let artist = "";
        const tm = body.match(/<p\b[^>]*class="[^"]*title[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
        if (tm) {
            const am = tm[1].match(/<span\b[^>]*class="[^"]*artist-override[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
            if (am) artist = am[1].replace(/<[^>]+>/g, " ");
            title = tm[1].replace(/<span[\s\S]*?<\/span>/gi, " ").replace(/<[^>]+>/g, " ");
        }
        const im = body.match(/\/img\/a(\d+)_/);
        const idm = m[0].match(/^<li\b[^>]*\bdata-item-id="([^"]+)"/i);
        add(hm[1], title, artist, im ? im[1] : "", "", "", idm ? idm[1] : "");
    }

    // label page or artist page? A label lists releases of other artists (their own sites, the ?label= parameter,
    // many different artist names); an artist page is dominated by one name.
    const counts = {};
    let distinct = 0;
    let top = 0;
    for (let i = 0; i < list.length; i++) {
        const a = list[i].artist;
        if (!counts[a]) { counts[a] = 0; distinct++; }
        counts[a]++;
        if (counts[a] > top) top = counts[a];
    }
    const n = list.length;
    list.kind = (labelHits > 0 || foreignHits >= Math.max(1, 0.3 * n) || (distinct >= 3 && top <= 0.5 * n)) ? "label" : "artist";
    return list;
}

/**
 * The header image of a Bandcamp artist or label page, "" when the page has none. It sits in the customHeader
 * block (an <img>, or a CSS background) and is the "_100" image of Bandcamp's image server.
 * @param {string} html
 * @param {string} origin
 * @returns {string} absolute image URL
 */
function parseHeaderUrl(html, origin) {
    let m = html.match(/<div[^>]*id="customHeader"[^>]*>[\s\S]*?<img[^>]+src="([^"]+)"/i);
    if (!m) m = html.match(/id="customHeader"[\s\S]{0,600}?url\(\s*['"]?([^'")\s]+)/i);
    if (!m) m = html.match(/<img[^>]+src="(https?:\/\/[^"]*\/img\/\d{8,12}_100\.(?:png|jpe?g|gif))"/i);
    return m ? absoluteUrl(m[1], origin) : "";
}

/**
 * The profile picture of a Bandcamp artist or label page (img.band-photo), "" when the page has none. The page
 * shows a small version that links to the big one: the big one is taken. Without that image, og:image is used
 * when it is a picture of the artist (cover art has an "a" before its number: /img/a123_10.jpg).
 * @param {string} html
 * @param {string} origin
 * @returns {string} absolute image URL
 */
function parseBandPhoto(html, origin) {
    const tag = /<img\b[^>]*\bclass\s*=\s*["'](?:[^"']*\s)?band-photo(?:\s[^"']*)?["'][^>]*>/i.exec(html);
    if (tag) {
        // the link around the image, when nothing but white space separates them
        const link = html.substring(Math.max(0, tag.index - 600), tag.index).match(/<a\b[^>]*\shref\s*=\s*["']([^"']+)["'][^>]*>\s*$/i);
        if (link && /\/img\/\d+_\d+\.\w+/.test(link[1])) return absoluteUrl(link[1], origin);
        const src = tag[0].match(/\ssrc\s*=\s*["']([^"']+)["']/i);
        if (src && !/^data:/i.test(src[1])) {
            return absoluteUrl(src[1], origin).replace(/(\/img\/\d+)_\d+(\.\w+)$/, "$1_10$2"); // 10 = the big version
        }
    }
    const og = metaContent(html, "og:image");
    return /\/img\/\d+_\d+\.\w+/.test(og) ? absoluteUrl(og, origin) : "";
}

/**
 * Canonical URL of a page (og:url, else <link rel="canonical">), "" if none.
 * @param {string} html
 * @returns {string}
 */
function canonicalUrl(html) {
    const og = metaContent(html, "og:url");
    if (og) return og;
    const m = html.match(/<link[^>]*rel="canonical"[^>]*href="([^"]*)"/i) || html.match(/<link[^>]*href="([^"]*)"[^>]*rel="canonical"/i);
    return m ? decodeAttr(m[1]) : "";
}

/**
 * Finds the releases of an artist's or label's page. Tries, in this order:
 * 1. the music grid (artists and labels with several releases);
 * 2. the page itself being a release page (artists with a single release: /music redirects to it, or the
 *    root page is it) - its tracklist is already known, so it is stored right away;
 * 3. plain links to /album/ and /track/ pages (their names are provisional until the release is opened).
 * @param {string} html
 * @param {string} origin
 * @param {string} requestUrl - URL that was requested (used if the page names no canonical URL)
 * @param {string} defaultArtist
 * @returns {Object[]}
 */
function parseArtistPage(html, origin, requestUrl, defaultArtist) {
    const grid = parseReleaseGrid(html, origin, defaultArtist);
    if (grid.length > 0) return grid;

    const info = parseReleasePage(html);
    if (info && info.tracks.length > 0) {
        const url = absoluteUrl(canonicalUrl(html) || requestUrl, origin);
        return [{
            url: url,
            title: info.title || "(untitled)",
            artist: info.artist || defaultArtist || "",
            type: /\/track\//i.test(url) ? "track" : "album",
            artUrl: info.artUrl,
            info: info,
            loading: false,
            error: "",
            provisional: false
        }];
    }

    const list = [];
    const seen = {};
    const re = /href="((?:https?:\/\/[^"\/]+)?\/(?:album|track)\/[^"#?]+)/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
        const url = absoluteUrl(m[1], origin);
        if (seen[url]) continue;
        seen[url] = true;
        let slug = url.split("/").pop();
        try { slug = decodeURIComponent(slug); } catch (e) {}
        list.push({
            url: url,
            title: slug.replace(/[-_]+/g, " "),
            artist: defaultArtist || "",
            type: /\/track\//i.test(url) ? "track" : "album",
            artUrl: "",
            info: null,
            loading: false,
            error: "",
            provisional: true
        });
    }
    return list;
}

/**
 * A date as "YYYY-MM-DD" (UTC), "" when it cannot be read.
 * @param {string} s - e.g. "12 Sep 2023 00:00:00 GMT"
 * @returns {string}
 */
function isoDate(s) {
    const t = Date.parse(String(s || ""));
    if (isNaN(t)) return "";
    const d = new Date(t);
    const p2 = function (v) { return (v < 10 ? "0" : "") + v; };
    return d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1) + "-" + p2(d.getUTCDate());
}

/**
 * The label(s) of a release page, "" when the release has none (self-released). Tries, in this order: the record
 * label named in the page's JSON-LD block, the "more from <label>" link at the top of the page, and the owner of
 * the page when that is a label.
 * @param {string} html
 * @param {string} artist - artist of the release: an artist is not shown as their own label
 * @returns {string} label names separated by ", "
 */
function parseLabels(html, artist) {
    const names = [];
    const add = function (name) {
        const n = cleanMetaString(name);
        const same = function (v) { return v.toLowerCase() === n.toLowerCase(); };
        if (n && !same(cleanMetaString(artist)) && !names.some(same)) names.push(n);
    };

    let ld = null;
    const lm = html.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i);
    if (lm) {
        try {
            ld = JSON.parse(lm[1]);
        } catch (e) {
            console.log("Bandcamp panel JSON-LD parse error:", e);
        }
    }
    if (ld) {
        const formats = (ld.inAlbum || ld).albumRelease; // a track page describes its album in inAlbum
        [].concat(formats || []).forEach(function (f) {
            [].concat((f && f.recordLabel) || []).forEach(function (l) { add(l && l.name); });
        });
    }

    if (names.length === 0) {
        const back = html.match(/<a\b[^>]*class="[^"]*back-to-label-link[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
        const parts = back ? back[1].split(/<br\s*\/?>/i) : [];
        if (parts.length > 1) add(parts[1].replace(/<[^>]+>/g, " "));
    }

    if (names.length === 0 && ld && ld.publisher) { // only the owner of the page tells whether it is a label
        const bm = html.match(/data-band="([^"]*)"/i);
        if (bm && /"is_label"\s*:\s*true/.test(decodeAttr(bm[1]))) add(ld.publisher.name);
    }
    return names.join(", ");
}

/**
 * Extracts the tracklist of a release page from its data-tralbum attribute (JSON).
 * @param {string} html
 * @returns {{artist: string, title: string, year: string, date: string, label: string, artUrl: string, tracks: Object[]}|null}
 *          tracks: {num, title, artist, duration (s), file (stream URL or "" if not streamable)}
 */
function parseReleasePage(html) {
    const m = html.match(/data-tralbum="([^"]*)"/i);
    if (!m) return null;
    let tr;
    try {
        tr = JSON.parse(decodeAttr(m[1]));
    } catch (e) {
        console.log("Bandcamp panel tralbum parse error:", e);
        return null;
    }
    const cur = tr.current || {};
    const tracks = [];
    const ti = tr.trackinfo || [];
    for (let i = 0; i < ti.length; i++) {
        const t = ti[i] || {};
        let file = "";
        if (t.file) {
            file = t.file["mp3-128"] || "";
            if (!file) {
                const keys = Object.keys(t.file);
                if (keys.length) file = t.file[keys[0]] || "";
            }
        }
        if (file.indexOf("//") === 0) file = "https:" + file;
        file = file.replace(/^http:/i, "https:");
        tracks.push({
            num: t.track_num || (i + 1),
            title: cleanMetaString(t.title) || ("Track " + (i + 1)),
            artist: cleanMetaString(t.artist),
            duration: Number(t.duration) || 0,
            file: file
        });
    }
    const artId = tr.art_id || cur.art_id;
    const rawDate = String(cur.release_date || tr.album_release_date || cur.publish_date || "");
    const dateMatch = rawDate.match(/\b(\d{4})\b/);
    return {
        artist: cleanMetaString(tr.artist),
        title: cleanMetaString(cur.title),
        year: dateMatch ? dateMatch[1] : "",
        date: isoDate(rawDate),
        label: parseLabels(html, tr.artist),
        artUrl: artId ? artUrlFromId(artId) : "",
        tracks: tracks
    };
}

/**
 * Formats a duration in seconds as m:ss (h:mm:ss from one hour).
 * @param {number} sec
 * @returns {string} "" when unknown
 */
function formatDuration(sec) {
    if (!sec || sec < 0) return "";
    const s = Math.round(sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = String(s % 60).padStart(2, "0");
    return h > 0 ? (h + ":" + String(m).padStart(2, "0") + ":" + ss) : (m + ":" + ss);
}

// ===================== Persistence =====================

/**
 * Saves the URL text, the selected release and the save folder, so the panel comes back as it was.
 */
function saveConfig() {
    try {
        utils.WriteTextFile(CONFIG_FILE, JSON.stringify({
            url: state.urlText,
            selectedUrl: state.selRel ? state.selRel.url : "",
            saveDir: SAVE_DIR,
            naming: state.naming,
            indexThreshold: state.indexThreshold,
            sortAll: state.sortAll,
            sortLib: state.sortLib,
            history: state.urlHistory,
            tileSize: state.tileSize,
            headerHeight: state.headerHeight,
            favAutoCheck: state.favAutoCheck,
            resume: state.resume
        }, null, 2));
    } catch (e) {
        console.log("Bandcamp panel config save error:", e);
    }
}

function saveReleaseCache() {
    try {
        utils.WriteTextFile(RELEASES_FILE, JSON.stringify({
            baseUrl: state.baseUrl,
            pageTitle: state.pageTitle,
            kind: state.pageKind,
            headerUrl: state.headerUrl,
            bandPhoto: state.bandPhoto,
            releases: state.releases.map(function (r) {
                return { url: r.url, title: r.title, artist: r.artist, type: r.type, artUrl: r.artUrl, year: r.year || "" };
            })
        }, null, 2));
    } catch (e) {
        console.log("Bandcamp panel release cache save error:", e);
    }
}



/**
 * Restores the URL text, the cached release list and the selected release. Never throws.
 */
function loadSavedState() {
    let selectedUrl = "";
    try {
        const raw = utils.ReadTextFile(CONFIG_FILE);
        if (raw) {
            const d = JSON.parse(raw.replace(/^\uFEFF/, ""));
            state.urlText = typeof d.url === "string" ? d.url : "";
            state.urlCaret = state.urlText.length;
            state.urlAnchor = state.urlCaret;
            selectedUrl = typeof d.selectedUrl === "string" ? d.selectedUrl : "";
            if (typeof d.naming === "string" && validateNaming(d.naming) === "") state.naming = normalizeNaming(d.naming);
            if (d.sortAll === "auto" || d.sortAll === "name" || d.sortAll === "artist" || d.sortAll === "date") state.sortAll = d.sortAll;
            if (d.sortLib === "name" || d.sortLib === "artist" || d.sortLib === "date") state.sortLib = d.sortLib;
            if (typeof d.indexThreshold === "number" && d.indexThreshold >= 0 && d.indexThreshold <= 99999) state.indexThreshold = Math.floor(d.indexThreshold);
            if (typeof d.favAutoCheck === "boolean") state.favAutoCheck = d.favAutoCheck;
            if (typeof d.tileSize === "number" && d.tileSize >= 60 && d.tileSize <= 300) state.tileSize = Math.round(d.tileSize);
            if (typeof d.headerHeight === "number" && d.headerHeight >= 60 && d.headerHeight <= 200) state.headerHeight = Math.round(d.headerHeight);
            if (d.resume && typeof d.resume.url === "string" && typeof d.resume.idx === "number") {
                const r = d.resume;
                state.resume = {
                    url: r.url, copy: Math.max(0, Math.floor(Number(r.copy) || 0)), idx: Math.max(0, Math.floor(r.idx)), time: Math.max(0, Number(r.time) || 0),
                    title: String(r.title || ""), artist: String(r.artist || ""), artUrl: String(r.artUrl || ""),
                    type: String(r.type || "album"), track: String(r.track || "")
                };
            }
            if (Array.isArray(d.history)) {
                state.urlHistory = d.history.filter(function (h) {
                    return h && typeof h.url === "string" && h.url.length > 0;
                }).slice(0, URL_HISTORY_MAX).map(function (h) {
                    return { url: h.url, title: typeof h.title === "string" ? h.title : "" };
                });
            }
        }
    } catch (e) {
        console.log("Bandcamp panel config load error:", e);
    }
    try {
        const raw = utils.ReadTextFile(RELEASES_FILE);
        if (raw) {
            const d = JSON.parse(raw.replace(/^\uFEFF/, ""));
            if (d && Array.isArray(d.releases)) {
                state.baseUrl = typeof d.baseUrl === "string" ? d.baseUrl : "";
                state.pageTitle = typeof d.pageTitle === "string" ? d.pageTitle : "";
                state.pageKind = d.kind === "label" ? "label" : "artist";
                loadHeaderImage(typeof d.headerUrl === "string" ? d.headerUrl : "");
                state.bandPhoto = typeof d.bandPhoto === "string" ? d.bandPhoto : "";
                state.releases = d.releases.filter(function (r) {
                    return r && typeof r.url === "string" && typeof r.title === "string";
                }).map(function (r) {
                    return {
                        year: typeof r.year === "string" ? r.year : "",
                        url: r.url,
                        title: cleanMetaString(r.title),
                        artist: cleanMetaString(r.artist),
                        type: r.type || "album",
                        artUrl: typeof r.artUrl === "string" ? r.artUrl : "",
                        info: null,
                        loading: false,
                        error: ""
                    };
                });
            }
        }
    } catch (e) {
        console.log("Bandcamp panel release cache load error:", e);
    }
    computeMultiArtist();
    loadLibrary();
    loadFavorites();
    // releases of the cached catalogue that are in the local library use the library's object (it knows the files)
    state.releases = state.releases.map(function (r) { return libFind(r.url) || r; });
    loadQueue();
    if (state.releases.length > 0) {
        let rel = state.releases[0];
        for (let i = 0; i < state.releases.length; i++) {
            if (state.releases[i].url === selectedUrl) { rel = state.releases[i]; break; }
        }
        state.selRel = rel;
        fetchRelease(rel);
    }
}

// ===================== Loading releases =====================

/**
 * True when the loaded releases are by more than one artist (label page): the dropdown then shows
 * "Artist - Title".
 */
function computeMultiArtist() {
    const artists = {};
    let n = 0;
    for (let i = 0; i < state.releases.length; i++) {
        const a = state.releases[i].artist;
        if (!artists[a]) { artists[a] = true; n++; }
    }
    state.multiArtist = n > 1;
}

/**
 * @returns {Object|null} the release shown in the header while nothing plays (last clicked in the grid or
 *          expanded in the playlist)
 */
function getSelectedRelease() {
    return state.selRel;
}

/**
 * Text of a release in the dropdown.
 * @param {Object} rel
 * @returns {string}
 */
function releaseLabel(rel) {
    return (state.multiArtist && rel.artist) ? (rel.artist + " - " + rel.title) : rel.title;
}

/**
 * Loads the Bandcamp page typed in the URL box: gets the artist's /music page (the root page as a fallback),
 * reads all releases and shows them in the artist / label tab (the first, newest release goes to the header).
 */
function loadBandcamp() {
    const base = normalizeBandcampUrl(state.urlText);
    if (!base) {
        showStatusNotice("Enter an artist or label Bandcamp URL");
        return;
    }
    if (state.loadingPage) return;
    state.loadingPage = true;
    const token = ++state.pageToken;
    showStatusNotice("Loading " + base.replace(/^https?:\/\//, "") + " ...");

    fetchCatalogue(base, function (list, title, ok, status) {
        if (token !== state.pageToken) return;
        state.loadingPage = false;
        if (list.length === 0) {
            showStatusNotice(ok ? "No releases found on this page" : "Couldn't load page (HTTP " + (status || "error") + ")");
            window.Repaint();
            return;
        }
        applyReleases(base, title, list);
    });
}

/**
 * Reads the list of releases of an artist or label page: its /music page, else its root page.
 * @param {string} base - e.g. https://artist.bandcamp.com
 * @param {function(Object[], string, boolean, number)} cb - (list, page title, ok, HTTP status); the list is empty when
 *        nothing was found, and has the properties kind, headerUrl and bandPhoto
 */
function fetchCatalogue(base, cb) {
    const candidates = [base + "/music", base];
    const attempt = function (i) {
        httpGet(candidates[i], function (ok, text, status) {
            let list = [];
            let title = "";
            if (ok) {
                title = parsePageTitle(text);
                list = parseArtistPage(text, base, candidates[i], title);
                if (!list.kind) list.kind = "artist"; // a single release, or releases found from links
                list.headerUrl = parseHeaderUrl(text, base);
                list.bandPhoto = parseBandPhoto(text, base);
            }
            if (list.length === 0 && i + 1 < candidates.length) attempt(i + 1);
            else cb(list, title, ok, status);
        });
    };
    attempt(0);
}

/**
 * Installs a freshly loaded release list (releases that are already in the playlist keep their object, so
 * their loaded tracklist is shared) and shows it in the artist / label tab.
 * @param {string} base
 * @param {string} title
 * @param {Object[]} list
 */
function applyReleases(base, title, list) {
    if (state.baseUrl && base !== state.baseUrl) {
        purgeTempFiles(); // another artist / label: the temporary (not kept) downloads of the previous one go
    }
    state.baseUrl = base;
    state.pageTitle = title;
    state.pageKind = list.kind || "artist";
    loadHeaderImage(list.headerUrl || "");
    state.bandPhoto = list.bandPhoto || "";
    refreshFavorite(base, title, state.bandPhoto);
    noteVisit(base, list);
    state.releases = list.map(function (r) {
        const q = findAnywhere(r.url);
        return q ? q.rel : (libFind(r.url) || r); // a saved release plays from its files
    });
    if (state.tab !== "all") clearGridSelection();
    state.tab = "all";
    state.gridScroll = 0;
    computeMultiArtist();
    saveReleaseCache();
    addToUrlHistory(base, title);
    selectRelease(state.releases[0]);
    showStatusNotice("Loaded " + list.length + " release" + (list.length === 1 ? "" : "s"));
}

/**
 * Puts a page that loaded successfully at the top of the URL box history (once, newest first, at most
 * URL_HISTORY_MAX pages) and saves it.
 * @param {string} url - normalized page address, e.g. https://artist.bandcamp.com
 * @param {string} title - artist / label name
 */
function addToUrlHistory(url, title) {
    if (!url) return;
    const key = url.toLowerCase();
    state.urlHistory = state.urlHistory.filter(function (h) { return h.url.toLowerCase() !== key; });
    state.urlHistory.unshift({ url: url, title: title || "" });
    if (state.urlHistory.length > URL_HISTORY_MAX) state.urlHistory.length = URL_HISTORY_MAX;
    saveConfig();
}

/**
 * Loads a page of the URL box history.
 * @param {number} i - index in state.urlHistory
 */
function pickUrlHistory(i) {
    const h = state.urlHistory[i];
    state.histOpen = false;
    state.histHover = -1;
    if (!h) return;
    urlSetText(h.url, h.url.length);
    state.urlFocused = false;
    loadBandcamp();
}

/**
 * Removes one page from the URL box history; the list stays unrolled.
 * @param {number} i - index in state.urlHistory
 */
function removeUrlHistory(i) {
    state.urlHistory.splice(i, 1);
    state.histHover = -1;
    state.hoveredTarget = null;
    saveConfig();
    window.Repaint();
}

/**
 * Is the history list unrolled above the URL box?
 * @returns {boolean}
 */
function urlHistoryShown() {
    return state.urlFocused && state.histOpen && !state.search && state.urlHistory.length > 0;
}

/**
 * Draws the history list of the URL box, unrolled upwards from the box over the rest of the panel: one row
 * per page (name, then address), the row under the mouse or picked with Up / Down highlighted.
 * @param {GdiGraphics} gr
 * @param {string|null} hoveredKey
 */
function drawUrlHistory(gr, hoveredKey) {
    if (!urlHistoryShown() || !urlRect.visible) return;
    const rowH = 22;
    const maxRows = Math.floor((urlRect.y - 6) / rowH);
    const n = Math.min(state.urlHistory.length, maxRows);
    if (n <= 0) return;
    const w = Math.max(urlRect.w, Math.min(360, window.Width - urlRect.x - 10));
    const h = n * rowH + 2;
    histRect.x = urlRect.x;
    histRect.y = urlRect.y - h - 1;
    histRect.w = w;
    histRect.h = h;
    histRect.count = n;
    histRect.visible = true;

    gr.FillSolidRect(histRect.x, histRect.y, w, h, C.bg);
    gr.DrawRect(histRect.x, histRect.y, w, h, 1, C.border3);
    const targets = [];
    for (let i = 0; i < n; i++) {
        const it = state.urlHistory[i];
        const ry = histRect.y + 1 + i * rowH;
        const rect = { x: histRect.x + 1, y: ry, w: w - 2, h: rowH };
        const key = "history:" + i;
        const delW = 22;
        const delRect = { x: rect.x + rect.w - delW, y: ry, w: delW, h: rowH - 1 }; // the "x" that removes the line
        const delKey = "historydel:" + i;
        const isDelHov = (hoveredKey === delKey);
        targets.push({ rect: delRect, type: "historydel", key: delKey, index: i, value: "", label: "Remove from history" });
        targets.push({ rect: rect, type: "history", key: key, index: i, value: "", label: "History" });
        const isHov = (hoveredKey === key) || isDelHov || state.histHover === i;
        gr.FillSolidRect(rect.x, ry, rect.w, rowH, isHov ? C.hoverFill : (i % 2 === 0 ? C.ctrlBg : C.bg));
        const host = it.url.replace(/^https?:\/\//i, "");
        let tx = rect.x + 8;
        if (isDelHov) gr.FillSolidRect(delRect.x, delRect.y, delRect.w, rowH, 0xFFB3343F);
        gr.GdiDrawText("\u00D7", fontBtn, isDelHov ? 0xFFFFFFFF : C.textDim, delRect.x, ry, delW, rowH, FLAGS_BTN);
        const right = delRect.x - 6;
        if (it.title) {
            const tw = Math.min(measureTextWidth(gr, it.title, fontFeedBtn), Math.max(40, Math.floor((right - tx) * 0.6)));
            gr.GdiDrawText(it.title, fontFeedBtn, C.textStrong, tx, ry, tw, rowH, FLAGS_LEFT_ELLIPSIS);
            tx += tw + 10;
        }
        if (right - tx > 20) {
            gr.GdiDrawText(host, fontHistSub, it.title ? C.textDim : C.textStrong, tx, ry, right - tx, rowH, FLAGS_LEFT_ELLIPSIS);
        }
    }
    // the list is drawn over everything else: its rows are hit first
    hitTargets = targets.concat(hitTargets);
}

/**
 * Makes a release the one the header shows (cover, track, Discogs link) and loads its tracklist if needed.
 * @param {Object} rel
 */
function selectRelease(rel) {
    if (!rel) return;
    state.selRel = rel;
    state.cursorTrack = (state.playing && state.playing.rel === rel) ? state.playing.idx : 0;
    state.hoveredTarget = null;
    rel.error = "";
    fetchRelease(rel);
    saveConfig();
    window.Repaint();
}

/**
 * Downloads and parses the release page of a release (once). Repaints when done.
 * @param {Object} rel
 * @param {function()} [done] - called when the request has finished (also when it failed)
 */
function fetchRelease(rel, done) {
    if (rel.info || rel.loading) {
        if (done) done();
        return;
    }
    rel.loading = true;
    rel.error = "";
    httpGet(rel.url, function (ok, text, status) {
        rel.loading = false;
        if (!ok) {
            rel.error = "Couldn't load release (HTTP " + (status || "error") + ")";
        } else {
            const info = parseReleasePage(text);
            if (!info || info.tracks.length === 0) {
                rel.error = "No tracks found on this release page";
            } else {
                rel.info = info;
                rel.streamsAt = Date.now();
                if (!info.artUrl) info.artUrl = rel.artUrl;
                if (rel.provisional) { // the name came from a link: use the real one now
                    rel.provisional = false;
                    rel.title = info.title || rel.title;
                    rel.artist = info.artist || rel.artist;
                    computeMultiArtist();
                }
            }
        }
        window.Repaint();
        if (done) done();
        prefetchNext(); // a release that was still loading may be the one that follows the playing track
    });
}

/**
 * Gets fresh stream links for the tracks of a release (Bandcamp's links expire after a while) by reading its page
 * again. Requests for the same release are merged, and links younger than 10 minutes are reused unless `force`.
 * @param {Object} rel
 * @param {function(boolean)} cb - called with true when the links were refreshed
 * @param {boolean} [force]
 */
function refreshStreams(rel, cb, force) {
    if (!force && rel.info && rel.streamsAt && Date.now() - rel.streamsAt < 600000) {
        cb(true);
        return;
    }
    if (rel.refreshCbs) {
        rel.refreshCbs.push(cb);
        return;
    }
    rel.refreshCbs = [cb];
    httpGet(rel.url, function (ok, text) {
        let good = false;
        if (ok && rel.info) {
            const fresh = parseReleasePage(text);
            if (fresh && fresh.tracks.length === rel.info.tracks.length) {
                for (let i = 0; i < fresh.tracks.length; i++) {
                    if (fresh.tracks[i].file) rel.info.tracks[i].file = fresh.tracks[i].file;
                }
                rel.streamsAt = Date.now();
                good = true;
            }
        }
        const cbs = rel.refreshCbs;
        rel.refreshCbs = null;
        for (let i = 0; i < cbs.length; i++) cbs[i](good);
        window.Repaint();
    });
}

/**
 * Reads the label (and the date, if missing) of a release that was saved offline by a version that did not keep the
 * label. Asked once per session, so it is not repeated without a connection.
 * @param {Object} rel
 */
function completeDetails(rel) {
    if (!rel.info || typeof rel.info.label === "string" || rel.detailsAsked) return;
    rel.detailsAsked = true;
    httpGet(rel.url, function (ok, text) {
        const fresh = ok ? parseReleasePage(text) : null;
        if (!fresh || !rel.info) return;
        rel.info.label = fresh.label;
        if (!rel.info.date) rel.info.date = fresh.date;
        if (isSaved(rel)) saveLibrary();
        window.Repaint();
    });
}

/**
 * Notes that a track could not be downloaded: its row shows "failed - retry".
 * @param {Object} rel
 * @param {number} idx
 */
function markTrackFailed(rel, idx) {
    if (!rel.failed) rel.failed = {};
    rel.failed[idx] = true;
}

/**
 * The "retry" button of a track: fresh stream links, then the track is played again (which also puts the file of
 * a saved release back in the library).
 * @param {Object} rel
 * @param {number} idx
 * @param {Object} [entry] - playlist entry of the row
 */
function retryTrack(rel, idx, entry) {
    if (!rel.info || !rel.info.tracks[idx]) return;
    const title = rel.info.tracks[idx].title;
    if (rel.failed) delete rel.failed[idx];
    delete state.nextFailed[rel.url + "#" + idx];
    showStatusNotice("Retrying: " + title);
    window.Repaint();
    refreshStreams(rel, function () {
        if (trackPlayable(rel, idx)) {
            playTrack(rel, idx, entry);
        } else {
            markTrackFailed(rel, idx);
            showStatusNotice("Still not available: " + title);
            window.Repaint();
        }
    }, true);
}

/**
 * Loads the tracklist of a release if needed and calls back once it is known (or failed to load).
 * @param {Object} rel
 * @param {function()} cb
 * @param {number} [tries] - internal
 */
function whenLoaded(rel, cb, tries) {
    if (rel.info || rel.error) {
        cb();
    } else if (rel.loading) { // a request is already running: wait for it
        if ((tries || 0) > 100) cb();
        else window.SetTimeout(function () { whenLoaded(rel, cb, (tries || 0) + 1); }, 300);
    } else {
        fetchRelease(rel, cb);
    }
}

/**
 * "Play release": puts the release in the playlist (at the end, if it is not there yet) and plays its first
 * playable track.
 * @param {Object} rel
 * @param {Object} [entry] - the playlist entry to play, when the release may be there more than once
 */
function playRelease(rel, entry) {
    if (!rel) return;
    if (!queueFind(rel.url)) addToQueue(rel);
    const q = liveEntry(rel, entry);
    if (!q) return;
    const r = q.rel;
    whenLoaded(r, function () {
        if (!r.info) {
            showStatusNotice(r.error || "No tracklist loaded");
            return;
        }
        const ord = entryOrder(q);
        for (let i = 0; i < ord.length; i++) {
            if (trackPlayable(r, ord[i])) {
                q.expanded = true;
                playTrack(r, ord[i], q);
                return;
            }
        }
        showStatusNotice("No playable track on this release");
    });
}

/**
 * Appends several releases to the playlist at once (one notice). Their tracklists are not requested now (that
 * would mean one page per release, which Bandcamp limits): they load when a row is shown, expanded or played.
 * Releases that are already there are added again.
 * @param {Object[]} list
 * @param {Object} [target] - playlist, default: the one that is shown
 */
function addManyToQueue(list, target) {
    let added = 0;
    for (let i = 0; i < list.length; i++) {
        const rel = list[i];
        if (!rel) continue;
        pushEntry(rel, target);
        added++;
    }
    if (added === 0) return;
    saveQueue();
    showStatusNotice("Added " + added + " release" + (added === 1 ? "" : "s") + " to " + listLabel(target));
    window.Repaint();
}

/**
 * How notices and menus call a playlist: by its name when there are several.
 * @param {Object} [list] - default: the one that is shown
 * @returns {string}
 */
function listLabel(list) {
    return state.lists.length > 1 ? "\"" + (list || state.list).name + "\"" : "the playlist";
}

let bulkSaveList = [];    // releases waiting to be saved by "Save ... offline" on several releases
let bulkSaveActive = false;

/**
 * Saves several releases to the local library, one after the other with a pause in between, so Bandcamp only
 * sees one page request every 1.5 s.
 * @param {Object[]} list
 */
function saveManyToLibrary(list) {
    let n = 0;
    for (let i = 0; i < list.length; i++) {
        const rel = list[i];
        if (!rel || isSaved(rel) || bulkSaveList.indexOf(rel) >= 0) continue;
        bulkSaveList.push(rel);
        n++;
    }
    showStatusNotice(n === 0 ? "Already saved offline" : "Saving " + n + " release" + (n === 1 ? "" : "s") + " offline...");
    if (n > 0 && !bulkSaveActive) pumpBulkSave();
}

/**
 * Saves the next release of bulkSaveList.
 */
function pumpBulkSave() {
    const rel = bulkSaveList.shift();
    if (!rel) {
        bulkSaveActive = false;
        return;
    }
    bulkSaveActive = true;
    rel.error = ""; // a page that could not be read earlier is tried again
    whenLoaded(rel, function () {
        if (rel.info && !isSaved(rel)) saveToLibrary(rel);
        else if (!rel.info) showStatusNotice("Couldn't save \"" + rel.title + "\": " + (rel.error || "no tracklist"));
        window.SetTimeout(pumpBulkSave, 1500);
    });
}

let fetchQueue = [];
let fetchActive = 0;

/**
 * Loads the tracklist of a release in the background, at most FETCH_PARALLEL at a time.
 * @param {Object} rel
 */
function queueFetch(rel) {
    if (rel.info || rel.loading || rel.queued || rel.error) return;
    rel.queued = true;
    fetchQueue.push(rel);
    pumpFetchQueue();
}

/**
 * Starts queued tracklist requests while there is room.
 */
function pumpFetchQueue() {
    while (fetchActive < FETCH_PARALLEL && fetchQueue.length > 0) {
        const rel = fetchQueue.shift();
        rel.queued = false;
        if (rel.info || rel.loading) continue;
        fetchActive++;
        fetchRelease(rel, function () {
            fetchActive--;
            pumpFetchQueue();
        });
    }
}



// ===================== Playlist (the releases added by the user) =====================
// There can be several playlists (state.lists), one of them is shown (state.list). A track that plays goes on with the
// next one of its own playlist, whichever is shown. state.queue is the content of the shown one.
// state.queue holds one entry per added release: { rel, expanded, order, custom, savedOrder }. A release can be added
// several times: its entries share the same rel, but each has its own track order and is played on its own.
//   rel        the release (shared with the catalogue when it is on the loaded page)
//   expanded   its tracklist is shown
//   order      indexes into rel.info.tracks, in playlist order (tracks can be removed and reordered); built when
//              the tracklist is known
//   custom     order was changed by the user (only then it is saved)
//   savedOrder order restored from disk, applied when the tracklist is known

/**
 * Index in state.queue of the first entry of the release with this URL, or -1.
 * @param {string} url
 * @returns {number}
 */
function queueIndexOf(url) {
    for (let i = 0; i < state.queue.length; i++) {
        if (state.queue[i].rel.url === url) return i;
    }
    return -1;
}

/**
 * The first playlist entry of the release with this URL, or null.
 * @param {string} url
 * @returns {Object|null}
 */
function queueFind(url) {
    const i = queueIndexOf(url);
    return i >= 0 ? state.queue[i] : null;
}

/**
 * The given playlist entry while it is still in the playlist, otherwise (removed, or not known) the first entry
 * of the release, or null.
 * @param {Object} rel
 * @param {Object|null} [entry]
 * @returns {Object|null}
 */
function liveEntry(rel, entry) {
    return entry && listOf(entry) ? entry : queueFind(rel.url);
}

/**
 * The playlist that holds an entry, or null.
 * @param {Object} entry
 * @returns {Object|null}
 */
function listOf(entry) {
    for (let i = 0; i < state.lists.length; i++) {
        if (state.lists[i].queue.indexOf(entry) >= 0) return state.lists[i];
    }
    return null;
}

/**
 * The entries of all playlists.
 * @returns {Object[]}
 */
function allEntries() {
    return state.lists.reduce(function (all, l) { return all.concat(l.queue); }, []);
}

/**
 * The first entry of a release in any playlist, or null. All entries of a release share its object.
 * @param {string} url
 * @returns {Object|null}
 */
function findAnywhere(url) {
    for (let i = 0; i < state.lists.length; i++) {
        const q = state.lists[i].queue;
        for (let k = 0; k < q.length; k++) if (q[k].rel.url === url) return q[k];
    }
    return null;
}

/**
 * Shows a playlist.
 * @param {Object} list - element of state.lists
 */
function showList(list) {
    if (list === state.list || state.lists.indexOf(list) < 0) return;
    state.list.scroll = state.scrollOffset;
    state.list = list;
    state.scrollOffset = list.scroll || 0;
    state.drag = null;
    state.dragCand = null;
    clearRowSelection();
    clampScrollOffset();
    saveQueue();
    window.Repaint();
}

/**
 * A name that no other playlist has: "Techno", "Techno (2)"...
 * @param {string} name
 * @param {Object} [self] - the playlist that gets the name
 * @returns {string}
 */
function uniqueListName(name, self) {
    const base = cleanMetaString(name).substring(0, 60) || "Playlist";
    const taken = function (n) {
        return state.lists.some(function (l) { return l !== self && l.name.toLowerCase() === n.toLowerCase(); });
    };
    let out = base;
    for (let i = 2; taken(out); i++) out = base + " (" + i + ")";
    return out;
}

/**
 * Adds an empty playlist at the end (it is not shown yet).
 * @param {string} name
 * @returns {Object}
 */
function createList(name) {
    const list = { name: uniqueListName(name), queue: [], scroll: 0 };
    state.lists.push(list);
    return list;
}

/**
 * Asks for a name and adds a playlist. Without an input box the playlist gets a standard name.
 * @returns {Object|null} null when cancelled
 */
function askNewList() {
    const def = uniqueListName("Playlist " + (state.lists.length + 1));
    const name = typeof utils.InputBox === "function" ? promptText("Name of the new playlist:", "Bandcamp - new playlist", def) : def;
    return name === null || !name.trim() ? null : createList(name);
}

/**
 * Asks for a new name for the playlist that is shown.
 */
function renameList() {
    const name = promptText("Name of the playlist:", "Bandcamp - rename playlist", state.list.name);
    if (name === null || !name.trim()) return;
    state.list.name = uniqueListName(name, state.list);
    saveQueue();
    window.Repaint();
}

/**
 * Deletes the playlist that is shown (the last one stays). Can be undone.
 */
function deleteList() {
    if (state.lists.length < 2) return;
    const restore = playlistRestorer();
    const gone = state.list;
    const i = state.lists.indexOf(gone);
    showList(state.lists[i > 0 ? i - 1 : 1]);
    state.lists.splice(i, 1);
    forgetLastPlaying();
    saveQueue();
    resetUpcoming();
    offerUndo("Playlist \"" + gone.name + "\" deleted", restore);
}

/**
 * Moves releases of the playlist that is shown to the end of another one. Can be undone.
 * @param {Object[]} entries
 * @param {Object} target - element of state.lists
 * @param {function()} [restore] - from playlistRestorer(), when the target was just created
 */
function moveToList(entries, target, restore) {
    if (entries.length === 0 || target === state.list) return;
    const created = restore ? [target] : [];
    restore = restore || playlistRestorer();
    state.queue = state.queue.filter(function (q) { return entries.indexOf(q) < 0; });
    target.queue = target.queue.concat(entries);
    clearRowSelection();
    clampScrollOffset();
    saveQueue();
    resetUpcoming();
    offerUndo("Moved to \"" + target.name + "\": " + (entries.length === 1 ? entries[0].rel.title : entries.length + " releases"), function () {
        restore(null, created);
    });
}

/**
 * Menu items that name the other playlists, with a new one at the end.
 * @param {string} verb - "Move to" or "Send to"
 * @param {number} firstId - id of the first playlist of state.lists; the new playlist has firstId + 99
 * @returns {Object[]}
 */
function listMenuItems(verb, firstId) {
    const items = [];
    state.lists.slice(0, 99).forEach(function (l, i) {
        if (l !== state.list) items.push({ id: firstId + i, text: verb + " \"" + l.name + "\"" });
    });
    items.push({ id: firstId + 99, text: verb + " a new playlist..." });
    return items;
}

/**
 * Forgets the entry that played last when it is in no playlist any more.
 */
function forgetLastPlaying() {
    if (state.lastPlayingEntry && !listOf(state.lastPlayingEntry)) state.lastPlayingEntry = null;
}

/**
 * Appends a new entry for a release to the playlist that is shown, or to the given one. Another entry of the same
 * release shares its object, so the tracklist is loaded once.
 * @param {Object} rel
 * @param {Object} [list] - playlist, default: the one that is shown
 * @returns {Object} the new entry
 */
function pushEntry(rel, list) {
    const same = findAnywhere(rel.url);
    const q = { rel: same ? same.rel : rel, expanded: false, order: null, custom: false, savedOrder: null };
    (list || state.list).queue.push(q);
    return q;
}

/**
 * True when the release is in the local library.
 * @param {Object} rel
 * @returns {boolean}
 */
function isSaved(rel) {
    return !!libFind(rel.url);
}

/**
 * True when a track can be played: Bandcamp offers a stream for it, or (release in the local library) its
 * file is on disk.
 * @param {Object} rel
 * @param {number} idx
 * @returns {boolean}
 */
function trackPlayable(rel, idx) {
    const t = rel.info ? rel.info.tracks[idx] : null;
    if (!t) return false;
    if (t.file) return true;
    const lib = libFind(rel.url);
    return !!lib && !!lib.layout && !!lib.layout.paths[idx] && utils.IsFile(lib.layout.paths[idx]);
}

/**
 * The track order of a playlist entry (indexes into rel.info.tracks), built on first use once the
 * tracklist is known; [] while it is not.
 * @param {Object} q
 * @returns {number[]}
 */
function entryOrder(q) {
    if (!q.rel.info) return []; // tracklist not (or no longer) known
    if (!q.order && q.rel.info) {
        const n = q.rel.info.tracks.length;
        const ord = [];
        if (q.savedOrder) {
            for (let i = 0; i < q.savedOrder.length; i++) {
                const t = q.savedOrder[i];
                if (t >= 0 && t < n && ord.indexOf(t) < 0) ord.push(t);
            }
        } else {
            for (let i = 0; i < n; i++) ord.push(i);
        }
        q.order = ord;
    }
    return q.order || [];
}

/**
 * Total length in seconds of the tracks of an entry that are still in the playlist, 0 while unknown.
 * @param {Object} q
 * @returns {number}
 */
function entryDuration(q) {
    let s = 0;
    if (!q.rel.info) return 0;
    const ord = entryOrder(q);
    for (let i = 0; i < ord.length; i++) s += q.rel.info.tracks[ord[i]].duration || 0;
    return s;
}

/**
 * Appends a release to the end of the playlist (the order of adding is kept) and tells the user in the
 * header. A release that is already there is added again.
 * @param {Object} rel
 * @param {Object} [target] - playlist, default: the one that is shown
 */
function addToQueue(rel, target) {
    if (!rel) return;
    const list = target || state.list;
    const again = list.queue.some(function (q) { return q.rel.url === rel.url; });
    queueFetch(pushEntry(rel, list).rel); // its tracklist gives the duration shown on the release row
    saveQueue();
    showStatusNotice("Added to " + (state.lists.length > 1 ? listLabel(list) : "playlist") + (again ? " again: " : ": ") + rel.title);
    window.Repaint();
}

/**
 * Removes the foobar playlist items at the given positions (and forgets them).
 * @param {number} pl - playlist index
 * @param {number[]} idxs
 */
function removePlaylistItems(pl, idxs) {
    try {
        plman.ClearPlaylistSelection(pl);
        plman.SetPlaylistSelection(pl, idxs, true);
        plman.RemovePlaylistSelection(pl);
        state.plItems = state.plItems.filter(function (e, i) { return idxs.indexOf(i) < 0; });
    } catch (e) {
        console.log("Bandcamp panel playlist cleanup error:", e);
    }
}

/**
 * The playlist order changed (a release or track was moved or removed): the track that was already queued
 * after the playing one may not be the right one any more, so everything after the playing item is dropped
 * from the foobar playlist and the next track is queued again from the new order.
 */
function resetUpcoming() {
    if (state.addJob && state.addJob.mode === "next") state.addJob = null; // its result is not wanted any more
    const p = state.playing;
    if (!p) return;
    const pl = playlistIsConsistent();
    if (pl < 0) return;
    const pos = state.plItems.indexOf(p.item);
    if (pos < 0) return;
    const after = [];
    for (let i = pos + 1; i < state.plItems.length; i++) after.push(i);
    if (after.length > 0) removePlaylistItems(pl, after);
    prefetchNext();
}

/**
 * Is a row of the playlist selected?
 * @param {Object} q - playlist entry
 * @param {number|null} idx - track index, null for the release row
 * @returns {boolean}
 */
function isRowSelected(q, idx) {
    for (let i = 0; i < state.selList.length; i++) {
        if (state.selList[i].entry === q && state.selList[i].idx === idx) return true;
    }
    return false;
}

/**
 * Selects only one row of the playlist, which becomes the anchor of Shift + click.
 * @param {Object} q
 * @param {number|null} idx
 */
function selectRowOnly(q, idx) {
    state.sel = { entry: q, idx: idx };
    state.selList = [state.sel];
    state.selCaret = state.sel;
}

/**
 * Ctrl + click: adds the row to the selection, or takes it out; it becomes the anchor of Shift + click.
 * @param {Object} q
 * @param {number|null} idx
 */
function toggleRowSelection(q, idx) {
    if (isRowSelected(q, idx)) {
        state.selList = state.selList.filter(function (s) { return !(s.entry === q && s.idx === idx); });
    } else {
        state.selList.push({ entry: q, idx: idx });
    }
    state.sel = { entry: q, idx: idx };
    state.selCaret = state.sel;
}

/**
 * Shift + click: selects every visible row (releases and tracks of expanded releases) from the anchor to this
 * row. Ctrl + Shift + click adds that range to the selection.
 * @param {Object} q
 * @param {number|null} idx
 * @param {boolean} add - keep the rows already selected
 */
function selectRowRange(q, idx, add) {
    const rows = buildRows().filter(function (r) { return r.type === "head" || r.type === "track"; });
    const posOf = function (e, i) {
        for (let k = 0; k < rows.length; k++) {
            const ri = rows[k].type === "head" ? null : rows[k].idx;
            if (rows[k].entry === e && ri === i) return k;
        }
        return -1;
    };
    const to = posOf(q, idx);
    const from = state.sel ? posOf(state.sel.entry, state.sel.idx) : -1;
    if (to < 0) return;
    if (from < 0) { // no anchor (or no longer visible): a plain selection
        selectRowOnly(q, idx);
        return;
    }
    state.selCaret = { entry: q, idx: idx };
    const list = add ? state.selList.slice() : [];
    for (let k = Math.min(from, to); k <= Math.max(from, to); k++) {
        const ri = rows[k].type === "head" ? null : rows[k].idx;
        let found = false;
        for (let j = 0; j < list.length; j++) {
            if (list[j].entry === rows[k].entry && list[j].idx === ri) found = true;
        }
        if (!found) list.push({ entry: rows[k].entry, idx: ri });
    }
    state.selList = list;
}

/**
 * Clears the selection of the playlist.
 */
function clearRowSelection() {
    state.sel = null;
    state.selList = [];
    state.selCaret = null;
}

/**
 * Remembers the playlists before something is removed from them, moved or deleted.
 * @returns {function(Object[]=, Object[]=)} puts everything back (what was added since then stays, at the end, except
 *          the entries and the playlists of the optional arrays it is given)
 */
function playlistRestorer() {
    const shown = state.list;
    const before = state.lists.map(function (l) { return { list: l, queue: l.queue.slice() }; });
    const entries = allEntries();
    const orders = entries.map(function (q) { return { order: q.order ? q.order.slice() : null, custom: q.custom }; });
    return function (drop, dropLists) {
        const isNew = function (q) { return entries.indexOf(q) < 0 && !(drop && drop.indexOf(q) >= 0); };
        const later = state.lists.filter(function (l) { // playlists made since then
            return !before.some(function (b) { return b.list === l; }) && !(dropLists && dropLists.indexOf(l) >= 0);
        });
        later.forEach(function (l) { l.queue = l.queue.filter(isNew); });
        before.forEach(function (b) { b.list.queue = b.queue.concat(b.list.queue.filter(isNew)); });
        state.lists = before.map(function (b) { return b.list; }).concat(later);
        for (let i = 0; i < entries.length; i++) {
            const o = orders[i];
            if (!o.order || !entries[i].order || o.order.length === entries[i].order.length) continue; // no track was removed
            entries[i].order = o.order;
            entries[i].custom = o.custom;
        }
        showList(shown);
        saveQueue();
        clampScrollOffset();
        resetUpcoming();
        window.Repaint();
    };
}

/**
 * Removes every selected row from the playlist in one go: selected releases with all their tracks, selected
 * tracks of the other releases (a release left without tracks goes too).
 */
function removeSelectedRows() {
    const sel = state.selList.filter(function (s) {
        return state.queue.indexOf(s.entry) >= 0 && (s.idx === null || entryOrder(s.entry).indexOf(s.idx) >= 0);
    });
    if (sel.length === 0) {
        clearRowSelection();
        window.Repaint();
        return;
    }
    if (sel.length === 1) {
        if (sel[0].idx === null) removeEntry(sel[0].entry);
        else removeTrack(sel[0].entry, sel[0].idx);
        clearRowSelection();
        return;
    }
    const restore = playlistRestorer();
    const gone = []; // entries removed completely
    for (let i = 0; i < sel.length; i++) {
        if (sel[i].idx === null && gone.indexOf(sel[i].entry) < 0) gone.push(sel[i].entry);
    }
    let nTracks = 0;
    for (let i = 0; i < sel.length; i++) {
        const s = sel[i];
        if (s.idx === null || gone.indexOf(s.entry) >= 0) continue;
        const ord = entryOrder(s.entry);
        const pos = ord.indexOf(s.idx);
        if (pos < 0) continue;
        ord.splice(pos, 1);
        s.entry.custom = true;
        nTracks++;
        if (ord.length === 0) gone.push(s.entry);
    }
    state.queue = state.queue.filter(function (q) { return gone.indexOf(q) < 0; });
    forgetLastPlaying();
    clearRowSelection();
    saveQueue();
    clampScrollOffset();
    resetUpcoming();
    const parts = [];
    if (gone.length > 0) parts.push(gone.length + " release" + (gone.length === 1 ? "" : "s"));
    if (nTracks > 0) parts.push(nTracks + " track" + (nTracks === 1 ? "" : "s"));
    offerUndo("Removed from playlist: " + parts.join(" and "), restore);
    window.Repaint();
}

/**
 * Removes a release from the playlist.
 * @param {Object} q - playlist entry
 * @param {function()} [restore] - from playlistRestorer(), when its last track was already taken out
 */
function removeEntry(q, restore) {
    const i = state.queue.indexOf(q);
    if (i < 0) return;
    restore = restore || playlistRestorer();
    state.queue.splice(i, 1);
    if (state.sel && state.sel.entry === q) state.sel = null;
    state.selList = state.selList.filter(function (s) { return s.entry !== q; });
    forgetLastPlaying();
    saveQueue();
    clampScrollOffset();
    resetUpcoming();
    offerUndo("Removed from playlist: " + q.rel.title, restore);
    window.Repaint();
}

/**
 * Removes one track of a release from the playlist (the release itself stays in the catalogue); a release
 * left without tracks is removed too.
 * @param {Object} q - playlist entry
 * @param {number} idx - track index in q.rel.info.tracks
 */
function removeTrack(q, idx) {
    const ord = entryOrder(q);
    const pos = ord.indexOf(idx);
    if (pos < 0) return;
    const title = q.rel.info.tracks[idx].title;
    const restore = playlistRestorer();
    ord.splice(pos, 1);
    q.custom = true;
    if (ord.length === 0) {
        removeEntry(q, restore);
        return;
    }
    if (state.sel && state.sel.entry === q && state.sel.idx === idx) state.sel = null;
    state.selList = state.selList.filter(function (s) { return !(s.entry === q && s.idx === idx); });
    saveQueue();
    clampScrollOffset();
    resetUpcoming();
    offerUndo("Removed from playlist: " + title, restore);
    window.Repaint();
}

/**
 * Empties the playlist.
 */
function clearQueue() {
    if (state.queue.length === 0) return;
    const restore = playlistRestorer();
    state.queue = [];
    clearRowSelection();
    forgetLastPlaying();
    state.scrollOffset = 0;
    saveQueue();
    resetUpcoming();
    offerUndo("Playlist emptied", restore);
    window.Repaint();
}

let keepTagTasks = {};  // AddLocationsAsync task id -> { rel, idx }: a saved file that only needs its tags
let saveJobs = [];     // tracks waiting to be downloaded for the library: { rel, idx, path, url }
let saveActive = 0;    // library downloads running
let saveDownloads = {}; // lower-case path -> job, for library downloads in flight
let coverSaves = {};   // lower-case path of a cover.jpg being downloaded -> true

// ===================== Header image of the Bandcamp page =====================

/**
 * Starts loading the header image of the page (nothing when the page has none). The file is kept in the artwork
 * folder, so it is only downloaded once.
 * @param {string} url
 */
function loadHeaderImage(url) {
    state.headerUrl = url || "";
    state.headerImg = null;
    state.headerPath = "";
    if (!url) return;
    const extMatch = url.split("?")[0].match(/\.(jpe?g|png|webp|gif)$/i);
    const path = ARTWORK_DIR + "header_" + hashString(url) + "." + (extMatch ? extMatch[1].toLowerCase() : "jpg");
    state.headerPath = path;
    if (utils.IsFile(path)) {
        try {
            state.headerImg = gdi.Image(path);
        } catch (e) {
            console.log("Bandcamp panel header image error:", e);
        }
    } else {
        utils.DownloadFileAsync(url, path);
    }
}

// ===================== Save folder (Settings) =====================

/**
 * Cleans up a folder path typed or picked by the user: no quotes, backslashes, ends with a backslash.
 * @param {string} p
 * @returns {string} "" if it is not an absolute path
 */
function normalizeDir(p) {
    let d = String(p || "").trim().replace(/^"+|"+$/g, "").replace(/\//g, "\\");
    if (!/^[A-Za-z]:\\/.test(d) && !/^\\\\[^\\]+\\[^\\]+/.test(d)) return ""; // drive letter or UNC share required
    d = d.replace(/\\+$/, "") + "\\";
    return d;
}

/**
 * Shortens a path for display, keeping its beginning and end.
 * @param {string} p
 * @param {number} max
 * @returns {string}
 */
function shortenPath(p, max) {
    if (p.length <= max) return p;
    const keep = Math.floor((max - 3) / 2);
    return p.substring(0, keep) + "..." + p.substring(p.length - keep);
}

/**
 * Opens a folder in Windows Explorer (it is created first if it does not exist).
 * @param {string} dir
 */
function openFolder(dir) {
    try {
        ensureFolderDeep(dir);
        utils.Run(dir);
    } catch (e) {
        console.log("Bandcamp panel could not open the folder:", e);
        showStatusNotice("Couldn't open the folder");
    }
}

/**
 * Lets the user pick a folder: the native folder dialog when the host offers one, otherwise a text box.
 * @param {string} startDir
 * @returns {string} the chosen path, "" if cancelled or unavailable
 */
function chooseFolder(startDir) {
    try {
        if (typeof utils.BrowseForFolder === "function") {
            return String(utils.BrowseForFolder(window.ID, "Folder where Bandcamp tracks and covers are saved", startDir) || "");
        }
    } catch (e) {
        console.log("Bandcamp panel folder dialog error:", e);
    }
    try {
        return String(utils.InputBox(window.ID, "Folder where Bandcamp tracks and covers are saved:", "Bandcamp - save folder", startDir, true) || "");
    } catch (e) {
        return ""; // cancelled
    }
}

/**
 * Reads the saved save folder at start-up (before anything is cached) and makes it the save folder.
 */
function initSaveDir() {
    try {
        const raw = utils.ReadTextFile(CONFIG_FILE);
        if (!raw) return;
        const d = JSON.parse(raw.replace(/^\uFEFF/, ""));
        const dir = normalizeDir(d.saveDir);
        if (!dir || dir.toLowerCase() === SAVE_DIR.toLowerCase()) return;
        ensureFolderDeep(dir);
        if (utils.IsDirectory(dir)) setSaveDirectory(dir);
        else console.log("Bandcamp panel: save folder not available, using the default:", dir);
    } catch (e) {
        console.log("Bandcamp panel save folder load error:", e);
    }
}

/**
 * Switches the save folder: new downloads, covers and the music library are used from the new folder. The
 * temporary files of the old folder are deleted (the playing one when it stops). Releases saved in the old
 * folder stay there; to keep them, move the "music" folder and library.json to the new folder.
 * @param {string} path
 * @returns {boolean} true when the folder is in use
 */
function changeSaveDirectory(path) {
    const dir = path === DEFAULT_SAVE_DIR ? DEFAULT_SAVE_DIR : normalizeDir(path); // the default folder is always valid
    if (!dir) {
        showStatusNotice("Please choose a full folder path (e.g. D:\\Music\\Bandcamp)");
        return false;
    }
    if (dir.toLowerCase() === SAVE_DIR.toLowerCase()) {
        showStatusNotice("Already using that folder");
        return true;
    }
    ensureFolderDeep(dir);
    if (!utils.IsDirectory(dir)) {
        showStatusNotice("Couldn't create that folder");
        return false;
    }

    finishAllUndo();                   // removals from the old folder
    purgeTempFiles();                  // temporary downloads of the old folder
    if (!fb.IsPlaying) cleanupTracks(); // and anything left in its tracks folder, plus the Bandcamp playlist
    libQueue = [];

    setSaveDirectory(dir);
    saveConfig();

    state.library = [];                // the library of the new folder (library.json lives in it)
    state.libScroll = 0;
    loadLibrary();
    const entries = allEntries();
    for (let i = 0; i < entries.length; i++) { // releases that only knew local files stream again
        const r = entries[i].rel;
        if (r.info && !isSaved(r) && !r.info.tracks.some(function (t) { return !!t.file; })) {
            r.info = null;
            r.error = "";
            r.save = null;
            fetchRelease(r);
        }
    }
    showStatusNotice("Save folder: " + shortenPath(dir, 60));
    window.Repaint();
    return true;
}

// ===================== Favorites =====================
// Artist and label pages the user marked with the heart button of the footer. The Favorites tab shows them in the
// same grid as the releases, so a favorite has the fields a tile needs: title = name of the page, artist = its
// address, artUrl = its profile picture. The list is replaced (never changed in place), which rebuilds the view.

/**
 * The favorite with this page address, or null.
 * @param {string} url
 * @returns {Object|null}
 */
function favFind(url) {
    const key = String(url || "").toLowerCase();
    for (let i = 0; i < state.favorites.length; i++) {
        if (state.favorites[i].url.toLowerCase() === key) return state.favorites[i];
    }
    return null;
}

/**
 * @param {string} url - page address, e.g. https://artist.bandcamp.com
 * @param {string} title - artist / label name ("" = the address is shown)
 * @param {string} photo - profile picture URL, "" if unknown
 * @returns {Object}
 */
function makeFavorite(url, title, photo) {
    const host = url.replace(/^https?:\/\//i, "");
    return { url: url, title: title || host, artist: host, artUrl: photo || "", known: null, fresh: [], checkedAt: 0, retryAt: 0 };
}

function saveFavorites() {
    try {
        utils.WriteTextFile(FAVORITES_FILE, JSON.stringify(state.favorites.map(function (f) {
            return { url: f.url, title: f.title, photo: f.artUrl };
        }), null, 2));
    } catch (e) {
        console.log("Bandcamp panel favorites save error:", e);
    }
}

function loadFavorites() {
    try {
        const raw = utils.ReadTextFile(FAVORITES_FILE);
        if (!raw) return;
        const arr = JSON.parse(raw.replace(/^\uFEFF/, ""));
        if (!Array.isArray(arr)) return;
        const list = [];
        for (let i = 0; i < arr.length; i++) {
            const f = arr[i];
            if (!f || typeof f.url !== "string" || !f.url) continue;
            list.push(makeFavorite(f.url, cleanMetaString(f.title), typeof f.photo === "string" ? f.photo : ""));
        }
        state.favorites = list;
    } catch (e) {
        console.log("Bandcamp panel favorites load error:", e);
    }
    loadNews();
}

/**
 * Heart button and right-click menu: adds the loaded page to the favorites, or removes it.
 */
function toggleFavorite() {
    if (!state.baseUrl) return;
    const cur = favFind(state.baseUrl);
    if (cur) {
        removeFavorites([cur]);
        return;
    }
    const fav = makeFavorite(state.baseUrl, state.pageTitle, state.bandPhoto);
    if (state.pageKeys && state.pageKeys.url === fav.url) { // its releases are on screen: only later ones are new
        fav.known = state.pageKeys.keys.slice();
        fav.checkedAt = Date.now();
    }
    state.favorites = state.favorites.concat([fav]);
    saveFavorites();
    saveNews();
    if (!fav.artUrl) fetchFavoritePhoto(fav);
    showStatusNotice("Added to favorites: " + fav.title);
}

/**
 * Removes pages from the favorites.
 * @param {Object[]} list
 */
function removeFavorites(list) {
    const before = state.favorites;
    state.favorites = state.favorites.filter(function (f) { return list.indexOf(f) < 0; });
    state.gridSelList = state.gridSelList.filter(function (f) { return list.indexOf(f) < 0; });
    state.hoveredTarget = null;
    saveFavorites();
    offerUndo("Removed from favorites: " + (list.length === 1 ? list[0].title : list.length + " pages"), function () {
        const added = state.favorites.filter(function (f) { return before.indexOf(f) < 0; });
        const urls = added.map(function (f) { return f.url; }); // a page that was added again since then is not doubled
        state.favorites = before.filter(function (f) { return urls.indexOf(f.url) < 0; }).concat(added);
        saveFavorites();
        saveNews();
    });
}

/**
 * A page was loaded: if it is a favorite, its name and profile picture are brought up to date.
 * @param {string} url
 * @param {string} title
 * @param {string} photo
 */
function refreshFavorite(url, title, photo) {
    const fav = favFind(url);
    if (!fav) return;
    if ((title && title !== fav.title) || (photo && photo !== fav.artUrl)) {
        if (title) fav.title = title;
        if (photo) fav.artUrl = photo;
        state.favorites = state.favorites.slice();
        saveFavorites();
    }
    if (!fav.artUrl) fetchFavoritePhoto(fav);
}

/**
 * Looks for the profile picture of a favorite on the root page of its site: the page that was loaded did not show
 * it, or was loaded by a version of the panel that did not remember it.
 * @param {Object} fav
 */
function fetchFavoritePhoto(fav) {
    httpGet(fav.url, function (ok, text) {
        const photo = ok ? parseBandPhoto(text, fav.url) : "";
        if (!photo) return;
        if (fav.url === state.baseUrl) {
            state.bandPhoto = photo;
            saveReleaseCache();
        }
        fav.artUrl = photo;
        if (state.favorites.indexOf(fav) >= 0) saveFavorites();
        window.Repaint();
    });
}

/**
 * Loads the page of a favorite (as if its address was typed in the URL box) and shows its releases.
 * @param {Object} fav
 */
function openFavorite(fav) {
    if (state.loadingPage) return;
    if (state.filterText) setFilterText(""); // it was for finding the page, not for its releases
    urlSetText(fav.url, fav.url.length);
    loadBandcamp();
}

// --- New releases of the favorites ---
// The page of every favorite is read once a day while foobar2000 runs, one page at a time. Per favorite:
//   known      keys of the releases seen so far (null = page not read yet: the first reading only fills this list)
//   fresh      releases that appeared since the page was last opened: [{ id, url, title, artist, type, artUrl, year }]
//   checkedAt  time of the last successful reading; retryAt = not before this time after a failed one

const FAV_CHECK_EVERY = 24 * 3600 * 1000;
const FAV_CHECK_RETRY = 3600 * 1000;    // after a page that could not be read
const FAV_CHECK_START = 60 * 1000;      // first check after the start of foobar2000
const FAV_CHECK_IDLE = 10 * 60 * 1000;  // how often to see whether a page is due
let favCheckTimer = null;
let favManual = null; // "Check now" in progress: { list (still to read), total, done, failed, found }

/**
 * Key under which a release is remembered.
 * @param {Object} r
 * @returns {string}
 */
function releaseKey(r) {
    return r.id || r.url;
}

function saveNews() {
    try {
        const out = {};
        state.favorites.forEach(function (f) {
            if (f.known) out[f.url] = { checkedAt: f.checkedAt, known: f.known, fresh: f.fresh };
        });
        utils.WriteTextFile(NEWS_FILE, JSON.stringify(out));
    } catch (e) {
        console.log("Bandcamp panel new releases save error:", e);
    }
}

function loadNews() {
    try {
        const raw = utils.ReadTextFile(NEWS_FILE);
        if (!raw) return;
        const d = JSON.parse(raw.replace(/^\uFEFF/, ""));
        state.favorites.forEach(function (f) {
            const n = d && d[f.url];
            if (!n || !Array.isArray(n.known)) return;
            f.known = n.known.filter(function (k) { return typeof k === "string"; });
            f.checkedAt = Number(n.checkedAt) || 0;
            f.fresh = (Array.isArray(n.fresh) ? n.fresh : []).filter(function (r) {
                return r && typeof r.url === "string" && typeof r.title === "string";
            });
        });
    } catch (e) {
        console.log("Bandcamp panel new releases load error:", e);
    }
}

/**
 * Compares the release list of a favorite's page with what is known, and adds what appeared to its new releases.
 * @param {Object} fav
 * @param {Object[]} list - from fetchCatalogue
 * @returns {number} how many releases appeared
 */
function updateNews(fav, list) {
    const seen = {};
    (fav.known || []).forEach(function (k) { seen[k] = true; });
    const appeared = fav.known ? list.filter(function (r) { return !seen[releaseKey(r)] && !seen[r.url]; }) : [];
    const known = fav.known || [];
    const onPage = {};
    list.forEach(function (r) {
        onPage[r.url] = true;
        if (!seen[releaseKey(r)]) known.push(releaseKey(r));
    });
    fav.known = known;
    fav.fresh = appeared.map(function (r) {
        return { id: r.id || "", url: r.url, title: r.title, artist: r.artist, type: r.type, artUrl: r.artUrl, year: r.year || "" };
    }).concat(fav.fresh.filter(function (r) { return onPage[r.url]; })); // one that was taken down is not new any more
    fav.checkedAt = Date.now();
    fav.retryAt = 0;
    return appeared.length;
}

/**
 * Can this list be compared? Releases that were only guessed from links are not reliable enough.
 * @param {Object[]} list
 * @returns {boolean}
 */
function isReliableList(list) {
    return list.length > 0 && !list.some(function (r) { return r.provisional; });
}

/**
 * A page was loaded in the panel. When it is a favorite, its new releases get their mark in the grid for this visit and
 * count as seen from now on.
 * @param {string} base
 * @param {Object[]} list - from fetchCatalogue
 */
function noteVisit(base, list) {
    if (!state.pageKeys || state.pageKeys.url !== base) state.newUrls = {}; // a reload keeps the marks
    state.pageKeys = isReliableList(list) ? { url: base, keys: list.map(releaseKey) } : null;
    const fav = favFind(base);
    if (!fav || !state.pageKeys) return;
    updateNews(fav, list);
    fav.fresh.forEach(function (r) { state.newUrls[r.url] = true; });
    fav.fresh = [];
    saveNews();
}

/**
 * Reads the page of a favorite and notes its new releases.
 * @param {Object} fav
 * @param {function(boolean, number)} done - (page could be read, number of releases that appeared)
 */
function checkFavorite(fav, done) {
    let finished = false;
    const finish = function (ok, n) {
        if (finished) return;
        finished = true;
        window.ClearTimeout(guard);
        if (!ok) fav.retryAt = Date.now() + FAV_CHECK_RETRY;
        done(ok, n);
        window.Repaint();
    };
    const guard = window.SetTimeout(function () { finish(false, 0); }, 60000); // no answer at all
    fetchCatalogue(fav.url, function (list) {
        if (finished) return;
        if (!isReliableList(list)) {
            finish(false, 0);
            return;
        }
        const n = updateNews(fav, list);
        if (state.favorites.indexOf(fav) >= 0) saveNews();
        finish(true, n);
    });
}

/**
 * Plans the next step of the check (there is only one timer).
 * @param {number} ms
 */
function scheduleFavCheck(ms) {
    if (favCheckTimer) window.ClearTimeout(favCheckTimer);
    favCheckTimer = window.SetTimeout(favCheckStep, ms);
}

/**
 * One step of the check: reads the next page ("Check now"), or the page that has been waiting longest when one is due.
 */
function favCheckStep() {
    favCheckTimer = null;
    const m = favManual;
    let fav = null;
    if (m) {
        while (m.list.length > 0 && !fav) {
            fav = m.list.shift();
            if (state.favorites.indexOf(fav) < 0) { // removed in the meantime
                fav = null;
                m.total--;
            }
        }
        if (!fav) {
            favManual = null;
            showStatusNotice((m.found === 0 ? "No new releases" : m.found + " new release" + (m.found === 1 ? "" : "s")) +
                (m.failed > 0 ? " (" + m.failed + " page" + (m.failed === 1 ? "" : "s") + " couldn't be read)" : ""));
            scheduleFavCheck(FAV_CHECK_IDLE);
            return;
        }
    } else {
        if (!state.favAutoCheck) return;
        const now = Date.now();
        state.favorites.forEach(function (f) {
            if (f.checkedAt > now) f.checkedAt = 0; // the clock was changed
            if (now - f.checkedAt >= FAV_CHECK_EVERY && now >= f.retryAt && (!fav || f.checkedAt < fav.checkedAt)) fav = f;
        });
        if (!fav) {
            scheduleFavCheck(FAV_CHECK_IDLE);
            return;
        }
    }
    checkFavorite(fav, function (ok, n) {
        if (m && m === favManual) {
            m.done++;
            if (ok) m.found += n;
            else m.failed++;
        }
        if (m === favManual) scheduleFavCheck(m ? 2000 : 5000 + Math.floor(Math.random() * 5000)); // no burst of requests
    });
}

/**
 * "Check now": reads the pages of these favorites, whether they are due or not.
 * @param {Object[]} list
 */
function checkFavoritesNow(list) {
    if (favManual || list.length === 0) return;
    favManual = { list: list.slice(), total: list.length, done: 0, failed: 0, found: 0 };
    scheduleFavCheck(1);
    window.Repaint();
}

/**
 * The new releases of some favorites, each once (a label and its artist can both have it).
 * @param {Object[]} favs
 * @returns {Object[]} elements of fav.fresh
 */
function newReleasesOf(favs) {
    const seen = {};
    const out = [];
    favs.forEach(function (f) {
        f.fresh.forEach(function (r) {
            if (seen[r.url]) return;
            seen[r.url] = true;
            out.push(r);
        });
    });
    return out;
}

/**
 * Puts new releases in the playlist that is shown, or in a new one, and shows it. Can be undone.
 * @param {Object[]} list - releases, or elements of fav.fresh
 * @param {boolean} inNew - make a new playlist of them
 * @param {Object[]} favs - favorites whose new releases count as seen after this
 */
function playlistFromNew(list, inNew, favs) {
    if (list.length === 0) return;
    const restore = playlistRestorer();
    const fresh = favs.map(function (f) { return f.fresh; });
    const created = [];
    if (inNew) {
        const d = new Date();
        created.push(createList("New releases, " + d.getDate() + " " + MONTHS[d.getMonth()]));
        showList(created[0]);
    }
    const added = [];
    list.forEach(function (r) {
        if (queueFind(r.url)) return;
        const loaded = state.releases.filter(function (x) { return x.url === r.url; })[0]; // the object that is already in use, if any
        added.push(pushEntry(libFind(r.url) || loaded || {
            year: r.year || "", url: r.url, title: cleanMetaString(r.title), artist: cleanMetaString(r.artist),
            type: r.type || "album", artUrl: r.artUrl || "", info: null, loading: false, error: ""
        }));
    });
    favs.forEach(function (f) { f.fresh = []; });
    saveNews();
    saveQueue();
    resetUpcoming();
    clearGridSelection();
    clearRowSelection();
    state.tab = "playlist";
    state.hoveredTarget = null;
    if (added.length > 0) scrollToEntry(added[0]);
    const n = added.length + " new release" + (added.length === 1 ? "" : "s");
    offerUndo(inNew ? "New playlist with " + n : (added.length === 0 ? "Already in " : "Added " + n + " to ") + listLabel(), function () {
        favs.forEach(function (f, i) {
            f.fresh = fresh[i].concat(f.fresh.filter(function (r) { return !fresh[i].some(function (o) { return o.url === r.url; }); }));
        });
        saveNews();
        restore(added, created);
    });
}

/**
 * The menu items to put new releases in the playlist (ids 70 and 71).
 * @param {number} n - number of new releases
 * @returns {Object[]}
 */
function newReleaseItems(n) {
    const what = n + " new release" + (n === 1 ? "" : "s");
    return [
        { id: 70, text: "Add " + what + " to " + listLabel() },
        { id: 71, text: "Make a new playlist of " + (n === 1 ? "it" : "them") }
    ];
}

/**
 * The releases of the loaded page that have the "new" mark.
 * @returns {Object[]}
 */
function markedReleases() {
    return state.releases.filter(function (r) { return state.newUrls[r.url]; });
}

/**
 * Forgets that some releases are new.
 * @param {Object[]} favs
 */
function markSeen(favs) {
    favs.forEach(function (f) { f.fresh = []; });
    saveNews();
    window.Repaint();
}

/**
 * Menu of the "N new releases" button of the favorites.
 * @param {number} x
 * @param {number} y
 */
function openNewsMenu(x, y) {
    const favs = state.favorites.slice().sort(compareByTitle);
    const list = newReleasesOf(favs);
    if (list.length === 0) return;
    const id = showContextMenu(x, y, newReleaseItems(list.length).concat([{ separator: true }, { id: 72, text: "Mark all as seen" }]));
    if (id === 70 || id === 71) playlistFromNew(list, id === 71, favs);
    else if (id === 72) markSeen(favs);
}

let favoritesViewCache = { src: null, sig: "", view: null };

/**
 * The favorites as their tab shows them: one plain grid sorted by name (letter sections would hold a page or two
 * each and mostly be empty space).
 * @returns {{list: Object[], sections: boolean, sectionOf: function(Object): string, labelOf: function(string): string, entries: string[]}}
 */
function getFavoritesView() {
    const all = state.favorites;
    const f = filterWords();
    const sig = f.join(" ");
    if (favoritesViewCache.src === all && favoritesViewCache.sig === sig) return favoritesViewCache.view;
    const src = f.length ? all.filter(function (r) { // by name or address, without the ".bandcamp.com" they share
        return releaseMatches({ title: r.title, artist: r.artist.replace(/\.bandcamp\.com$/i, "") }, f);
    }) : all;
    const view = buildSortedView(src, "name", false);
    favoritesViewCache = { src: all, sig: sig, view: view };
    return view;
}

/**
 * Context menu of a favorite (or of the selected favorites, when it is one of them).
 * @param {number} x
 * @param {number} y
 * @param {Object} fav
 * @returns {boolean}
 */
function favoriteTileMenu(x, y, fav) {
    if (!isGridSelected(fav)) {
        state.gridSelList = [fav];
        state.gridAnchor = fav;
        window.Repaint();
    }
    const sel = state.gridSelList.slice();
    const news = newReleasesOf(sel);
    let items = sel.length > 1 ? [] : [
        { id: 1, text: "Show releases", disabled: state.loadingPage },
        { id: 2, text: "Open Bandcamp page in browser" },
        { separator: true }
    ];
    if (news.length > 0) items = items.concat(newReleaseItems(news.length), [{ id: 72, text: "Mark as seen" }, { separator: true }]);
    items.push({ id: 4, text: "Check for new releases now", disabled: !!favManual }, { separator: true });
    items.push({ id: 3, text: sel.length > 1 ? "Remove " + sel.length + " pages from favorites" : "Remove from favorites" });
    const id = showContextMenu(x, y, items);
    if (id === 70 || id === 71) {
        playlistFromNew(news, id === 71, sel);
    } else if (id === 72) {
        markSeen(sel);
    } else if (id === 4) {
        checkFavoritesNow(sel);
    } else if (id === 1) {
        openFavorite(fav);
    } else if (id === 2) {
        try {
            utils.Run(fav.url);
        } catch (e) {
            console.log("Failed to open Bandcamp URL:", e);
            showStatusNotice("Couldn't open Bandcamp");
        }
    } else if (id === 3) {
        removeFavorites(sel);
    } else if (id === -1) {
        showStatusNotice("No popup menu available here");
    }
    return true;
}

// ===================== Local library =====================
// A release is in the library when it was saved with its "Save offline" button: all its tracks are
// files in MUSIC_DIR (see keptPathFor), tagged, with a cover.jpg. The library (release list + tracklists) is
// stored in library.json, so it is available, offline too, after a restart.

/**
 * First letter of a name, accents ignored; "#" when it does not start with a letter.
 * @param {string} s
 * @returns {string} "A".."Z" or "#"
 */
function firstLetter(s) {
    let v = String(s || "").trim();
    try { v = v.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
    const ch = v.charAt(0).toUpperCase();
    return (ch >= "A" && ch <= "Z") ? ch : "#";
}

/**
 * The letter a release is filed under when sorted by artist (Local Library, label pages).
 * @param {Object} rel
 * @returns {string}
 */
function libLetter(rel) {
    return firstLetter(rel.artist || (rel.info && rel.info.artist) || rel.title || "");
}

/**
 * The letter a release is filed under when sorted by title (artist pages).
 * @param {Object} rel
 * @returns {string}
 */
function titleLetter(rel) {
    return firstLetter(rel.title || "");
}

/**
 * Compares two lists of sort keys.
 * @param {string[]} kx
 * @param {string[]} ky
 * @returns {number}
 */
function compareKeys(kx, ky) {
    for (let i = 0; i < kx.length; i++) {
        if (kx[i] < ky[i]) return -1;
        if (kx[i] > ky[i]) return 1;
    }
    return 0;
}

/**
 * Lower-case text without accents, for sorting.
 * @param {string} s
 * @returns {string}
 */
function sortText(s) {
    let v = String(s || "").trim();
    try { v = v.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (e) {}
    return v.toLowerCase();
}

/**
 * Comparison by artist name (accents and case ignored, "#" names first), then year, then title.
 * @param {Object} x
 * @param {Object} y
 * @returns {number}
 */
function compareByArtist(x, y) {
    const key = function (r) {
        return [libLetter(r) === "#" ? "0" : "1" + libLetter(r), sortText(r.artist), relYear(r), sortText(r.title)];
    };
    return compareKeys(key(x), key(y));
}

/**
 * Comparison by release title (accents and case ignored, "#" titles first), then artist.
 * @param {Object} x
 * @param {Object} y
 * @returns {number}
 */
function compareByTitle(x, y) {
    const key = function (r) {
        return [titleLetter(r) === "#" ? "0" : "1" + titleLetter(r), sortText(r.title), sortText(r.artist)];
    };
    return compareKeys(key(x), key(y));
}

/**
 * Release date of a release as "YYYY-MM-DD" (or "YYYY-00-00" when only the year is known), "" if unknown.
 * @param {Object} rel
 * @returns {string}
 */
function relDate(rel) {
    if (rel.info && rel.info.date) return rel.info.date;
    const y = relYear(rel);
    return y ? y + "-00-00" : "";
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Release date of a release for display: "12 Sep 2023", or only the year, "" if unknown.
 * @param {Object} rel
 * @returns {string}
 */
function relDateText(rel) {
    const m = relDate(rel).match(/^(\d{4})-(\d\d)-(\d\d)$/);
    if (!m) return "";
    return m[2] === "00" ? m[1] : Number(m[3]) + " " + MONTHS[Number(m[2]) - 1] + " " + m[1];
}

/**
 * Comparison by release date, newest first; releases without a date last; then by artist and title.
 * @param {Object} x
 * @param {Object} y
 * @returns {number}
 */
function compareByDate(x, y) {
    const dx = relDate(x);
    const dy = relDate(y);
    if (dx !== dy) {
        if (!dx) return 1;
        if (!dy) return -1;
        return dx < dy ? 1 : -1;
    }
    return compareByArtist(x, y);
}

/**
 * Sorts the Local Library by artist name (then year, then title): "#" first, then A to Z.
 */
function sortLibrary() {
    state.library.sort(compareByArtist);
    libraryViewCache.sig = ""; // the Local Library view is rebuilt
}

const LIB_LETTERS = ["#", "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "Z"];

/**
 * Release year of a release (from the grid, or from its page once loaded), "" when not known yet.
 * @param {Object} rel
 * @returns {string}
 */
function relYear(rel) {
    return String(rel.year || (rel.info && rel.info.year) || "");
}

const SORT_LABELS = { name: "Release name", artist: "Artist name", date: "Date" };

/**
 * Number of different artist names among some releases.
 * @param {Object[]} list
 * @returns {number}
 */
function distinctArtists(list) {
    const seen = {};
    let n = 0;
    for (let i = 0; i < list.length; i++) {
        const a = sortText(list[i].artist);
        if (!seen[a]) { seen[a] = true; n++; }
    }
    return n;
}

/**
 * The sort orders a grid offers: release name always; artist name when the releases have different artists;
 * date when their release dates are known (the Local Library: when any is known; artist / label tab: when all are,
 * because Bandcamp's grid gives no dates and loading every release page would be far too many requests).
 * @param {string} tab - "all" or "lib"
 * @returns {{id: string, label: string}[]}
 */
function availableSorts(tab) {
    const list = tab === "lib" ? state.library : state.releases;
    const opts = [{ id: "name", label: SORT_LABELS.name }];
    if (distinctArtists(list) >= 2) opts.push({ id: "artist", label: SORT_LABELS.artist });
    let known = 0;
    for (let i = 0; i < list.length; i++) if (relYear(list[i])) known++;
    if (list.length > 0 && (tab === "lib" ? known > 0 : known === list.length)) opts.push({ id: "date", label: SORT_LABELS.date });
    return opts;
}

/**
 * The sort order in use for a grid: the user's choice when it is available, otherwise the default (the Local
 * Library by artist; artist / label tab by artist on a big label page, by release name otherwise).
 * @param {string} tab - "all" or "lib"
 * @returns {string} "name" | "artist" | "date"
 */
function effectiveSort(tab) {
    const ids = availableSorts(tab).map(function (o) { return o.id; });
    let want = tab === "lib" ? state.sortLib : state.sortAll;
    if (want === "auto") {
        want = (tab === "all" && !(state.pageKind === "label" && state.releases.length > state.indexThreshold)) ? "name" : "artist";
    }
    if (ids.indexOf(want) < 0) want = (tab === "lib" && ids.indexOf("artist") >= 0) ? "artist" : "name";
    return want;
}

/**
 * Sets the sort order of a grid.
 * @param {string} tab - "all" or "lib"
 * @param {string} id - "name" | "artist" | "date"
 */
function setSortMode(tab, id) {
    if (availableSorts(tab).every(function (o) { return o.id !== id; })) return;
    if (tab === "lib") {
        state.sortLib = id;
        state.libScroll = 0;
    } else {
        state.sortAll = id;
        state.gridScroll = 0;
    }
    saveConfig();
    window.Repaint();
}

/**
 * Index entries for a date-sorted list: every year from the newest down to the oldest release ("?" for releases
 * without a date). A very long span lists only the years that have releases.
 * @param {Object[]} list
 * @returns {string[]}
 */
function yearEntries(list) {
    let min = 0;
    let max = 0;
    let unknown = false;
    const present = {};
    for (let i = 0; i < list.length; i++) {
        const y = Number(relYear(list[i]));
        if (!y) { unknown = true; continue; }
        present[y] = true;
        if (!min || y < min) min = y;
        if (y > max) max = y;
    }
    const entries = [];
    if (max && max - min <= 150) {
        for (let y = max; y >= min; y--) entries.push(String(y));
    } else {
        Object.keys(present).sort(function (a, b) { return b - a; }).forEach(function (y) { entries.push(y); });
    }
    if (unknown) entries.push("?");
    return entries;
}

/**
 * Sorts releases in a given order and says how to group them: by first letter of the title or artist, or by
 * year, with the matching index.
 * @param {Object[]} src
 * @param {string} mode - "name" | "artist" | "date"
 * @param {boolean} sections - group in sections with an index (false: one plain grid)
 * @returns {{list: Object[], sections: boolean, sectionOf: function(Object): string, labelOf: function(string): string, entries: string[]}}
 */
function buildSortedView(src, mode, sections) {
    const list = src.slice().sort(mode === "date" ? compareByDate : (mode === "artist" ? compareByArtist : compareByTitle));
    if (!sections) {
        return { list: list, sections: false, sectionOf: function () { return ""; }, labelOf: function (k) { return k; }, entries: [] };
    }
    const keyOf = mode === "date" ? function (r) { return relYear(r) || "?"; } : (mode === "artist" ? libLetter : titleLetter);
    // the section of each release is taken now, with the order: a release whose page loads later (added to the
    // playlist, played...) may learn its year or artist, but it stays where it is until the view is rebuilt
    const frozen = {};
    for (let i = 0; i < list.length; i++) frozen[list[i].url] = keyOf(list[i]);
    const sectionOf = function (r) {
        return Object.prototype.hasOwnProperty.call(frozen, r.url) ? frozen[r.url] : keyOf(r);
    };
    if (mode === "date") {
        return {
            list: list,
            sections: true,
            sectionOf: sectionOf,
            labelOf: function (k) { return k === "?" ? "Year unknown" : k; },
            entries: yearEntries(list)
        };
    }
    return {
        list: list,
        sections: true,
        sectionOf: sectionOf,
        labelOf: function (k) { return k; },
        entries: LIB_LETTERS
    };
}

let catalogueCache = { src: null, sig: "", view: null };
let libraryViewCache = { src: null, sig: "", view: null };

/**
 * The catalogue of the loaded page as the artist / label tab shows it: sorted as chosen in the sort menu; with
 * more than state.indexThreshold releases grouped in sections with an index, otherwise one plain grid.
 * The result is cached until the releases or the settings change.
 * @returns {{list: Object[], sections: boolean, sectionOf: function(Object): string, labelOf: function(string): string, entries: string[]}}
 */
function getCatalogue() {
    const all = state.releases;
    const f = filterWords();
    const mode = effectiveSort("all");
    const sig = [mode, state.pageKind, all.length, state.indexThreshold, f.join(" ")].join("|");
    if (catalogueCache.src === all && catalogueCache.sig === sig) return catalogueCache.view;
    const src = f.length ? all.filter(function (r) { return releaseMatches(r, f); }) : all;
    const view = buildSortedView(src, mode, src.length > state.indexThreshold);
    catalogueCache = { src: all, sig: sig, view: view };
    return view;
}

/**
 * Lower case without accents, for the filter box.
 * @param {string} s
 * @returns {string}
 */
function foldText(s) {
    let t = String(s || "").toLowerCase();
    try {
        t = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    } catch (e) {}
    return t;
}

/**
 * The words typed in the filter box (folded), [] when it is empty.
 * @returns {string[]}
 */
function filterWords() {
    return foldText(state.filterText).split(/\s+/).filter(function (w) { return w.length > 0; });
}

/**
 * Does a release match the filter: every word is found in its title or artist?
 * @param {Object} rel
 * @param {string[]} words
 * @returns {boolean}
 */
function releaseMatches(rel, words) {
    const hay = foldText(rel.title + " " + (rel.artist || "") + " " + ((rel.info && rel.info.artist) || ""));
    for (let i = 0; i < words.length; i++) {
        if (hay.indexOf(words[i]) < 0) return false;
    }
    return true;
}

/**
 * Changes the text of the filter box: the grids show the matching releases from their top.
 * @param {string} text
 */
function setFilterText(text) {
    state.filterText = text.substring(0, 80);
    state.gridScroll = 0;
    state.libScroll = 0;
    state.favScroll = 0;
    state.hoveredTarget = null;
    window.Repaint();
}

/**
 * Typing in the filter box: Backspace (Ctrl: a word), Esc (clears it, or leaves the box when empty), Enter
 * (leaves the box), Ctrl+V (paste), other characters are added.
 * @param {number} code
 * @returns {boolean}
 */
function filterChar(code) {
    const t = state.filterText;
    if (code === 8) {
        setFilterText(t.substring(0, Math.max(0, t.length - 1)));
    } else if (code === 127) {
        setFilterText(t.replace(/\s*\S+\s*$/, ""));
    } else if (code === 13) {
        state.filterFocused = false;
        window.Repaint();
    } else if (code === 27) {
        if (t) setFilterText("");
        else {
            state.filterFocused = false;
            window.Repaint();
        }
    } else if (code === 22) {
        try {
            const clip = String(utils.GetClipboardText() || "").replace(/[\r\n\t]+/g, " ");
            if (clip) setFilterText(t + clip);
        } catch (e) {}
    } else if (code >= 32 && code !== 127) {
        setFilterText(t + String.fromCharCode(code));
    }
    return true;
}

/**
 * Draws the filter box of the grids (placeholder, text, caret, clear "x").
 * @param {GdiGraphics} gr
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 */
function drawFilterBox(gr, x, y, w, h) {
    filterRect.x = x;
    filterRect.y = y;
    filterRect.w = w;
    filterRect.h = h;
    filterRect.visible = true;
    const text = state.filterText;
    const clearW = text ? 18 : 0;
    filterClearRect = { x: x + w - clearW, y: y, w: clearW, h: h };
    const focused = state.filterFocused;
    gr.FillSolidRect(x, y, w, h, C.ctrlBg);
    gr.DrawRect(x, y, w, h, 1, focused ? C.accentDim : (text ? C.border3 : C.border));
    const innerW = w - 12 - clearW;
    let shown = text; // the end of a long text, so the caret stays visible
    while (shown.length > 1 && measureTextWidth(gr, shown, fontFeedBtn) > innerW - 2) shown = shown.substring(1);
    if (!text) {
        if (!focused) gr.GdiDrawText(state.tab === "fav" ? "Filter favorites" : "Filter releases", fontFeedBtn, C.textMuted, x + 6, y, innerW, h, FLAGS_LEFT_ELLIPSIS);
    } else {
        gr.GdiDrawText(shown, fontFeedBtn, C.textStrong, x + 6, y, innerW, h, DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
        gr.GdiDrawText("\u00D7", fontFeedBtn, C.textDim, filterClearRect.x, y, clearW, h, FLAGS_BTN);
    }
    if (focused) {
        const cx = x + 6 + Math.min(innerW, measureTextWidth(gr, shown, fontFeedBtn));
        gr.FillSolidRect(cx, y + 4, 1, h - 8, C.accent);
    }
}

/**
 * The Local Library as its tab shows it: sorted as chosen in the sort menu, always in sections with an index.
 * @returns {{list: Object[], sections: boolean, sectionOf: function(Object): string, labelOf: function(string): string, entries: string[]}}
 */
function getLibraryView() {
    const all = state.library;
    const f = filterWords();
    const mode = effectiveSort("lib");
    const sig = [mode, all.length, all.map(function (r) { return r.url; }).join(",").length, f.join(" ")].join("|");
    if (libraryViewCache.src === all && libraryViewCache.sig === sig) return libraryViewCache.view;
    const src = f.length ? all.filter(function (r) { return releaseMatches(r, f); }) : all;
    const view = buildSortedView(src, mode, true);
    libraryViewCache = { src: all, sig: sig, view: view };
    return view;
}

/**
 * Does the current tab show a grid (every tab but the playlist)?
 * @returns {boolean}
 */
function isGridTab() {
    return state.tab === "all" || state.tab === "lib" || state.tab === "fav";
}

/**
 * The releases (or favorite pages) of the grid of the current tab, in the order shown (sorted, filtered).
 * @returns {Object[]}
 */
function currentGridList() {
    if (state.tab === "lib") return getLibraryView().list;
    if (state.tab === "all") return getCatalogue().list;
    if (state.tab === "fav") return getFavoritesView().list;
    return [];
}

// ----- selection in the grids (click, Ctrl + click, Shift + click, Ctrl+A) -----

/**
 * Is a release highlighted in the grids?
 * @param {Object} rel
 * @returns {boolean}
 */
function isGridSelected(rel) {
    return state.gridSelList.indexOf(rel) >= 0;
}

/**
 * A click on a tile: alone, it selects only that release; Ctrl adds or removes it; Shift selects the releases
 * from the last one clicked to this one, as shown (Ctrl + Shift adds them).
 * @param {Object} rel
 * @param {boolean} shift
 * @param {boolean} ctrl
 */
function gridClickSelect(rel, shift, ctrl) {
    const list = currentGridList();
    const from = state.gridAnchor ? list.indexOf(state.gridAnchor) : -1;
    const to = list.indexOf(rel);
    if (shift && from >= 0 && to >= 0) {
        const sel = ctrl ? state.gridSelList.slice() : [];
        for (let i = Math.min(from, to); i <= Math.max(from, to); i++) {
            if (sel.indexOf(list[i]) < 0) sel.push(list[i]);
        }
        state.gridSelList = sel;
        return;
    }
    if (ctrl) {
        const i = state.gridSelList.indexOf(rel);
        if (i >= 0) state.gridSelList.splice(i, 1);
        else state.gridSelList.push(rel);
    } else {
        state.gridSelList = [rel];
    }
    state.gridAnchor = rel;
}

/**
 * Clears the highlight of the grids.
 */
function clearGridSelection() {
    state.gridSelList = [];
    state.gridAnchor = null;
}

/**
 * Which modifier keys are down, from the mouse flags when the host gives them.
 * @param {number|undefined} mask
 * @returns {{shift: boolean, ctrl: boolean}}
 */
function modifierKeys(mask) {
    if (typeof mask === "number") return { shift: !!(mask & 4), ctrl: !!(mask & 8) };
    try {
        return { shift: utils.IsKeyPressed(0x10), ctrl: utils.IsKeyPressed(0x11) };
    } catch (e) {
        return { shift: false, ctrl: false };
    }
}

/**
 * Sets the number of releases above which artist / label tab shows the alphabetical index (0 = always).
 * @param {*} value
 * @returns {boolean} true when the value was valid
 */
function setIndexThreshold(value) {
    const s = String(value === null || value === undefined ? "" : value).trim();
    if (!/^\d{1,5}$/.test(s)) {
        showStatusNotice("Please enter a whole number (0 = always show the index)");
        return false;
    }
    state.indexThreshold = parseInt(s, 10);
    state.gridScroll = 0;
    saveConfig();
    showStatusNotice(state.indexThreshold === 0 ? "Alphabetical index: always"
        : "Alphabetical index: above " + state.indexThreshold + " release" + (state.indexThreshold === 1 ? "" : "s"));
    window.Repaint();
    return true;
}
/**
 * The release of the local library with this URL, or null.
 * @param {string} url
 * @returns {Object|null}
 */
function libFind(url) {
    for (let i = 0; i < state.library.length; i++) {
        if (state.library[i].url === url) return state.library[i];
    }
    return null;
}

/**
 * Saves the library: for every release its details and tracklist (without stream URLs, which expire).
 */
function saveLibrary() {
    try {
        utils.WriteTextFile(LIBRARY_FILE, JSON.stringify(state.library.map(function (r) {
            const info = r.info;
            return {
                url: r.url, title: r.title, artist: r.artist, type: r.type, artUrl: r.artUrl,
                layout: r.layout ? { dir: relToMusic(r.layout.dir), files: r.layout.paths.map(relToMusic) } : null,
                missing: r.missing || 0,
                info: {
                    artist: info.artist, title: info.title, year: info.year || "", date: info.date || "", label: info.label, artUrl: info.artUrl || "",
                    tracks: info.tracks.map(function (t) {
                        return { num: t.num, title: t.title, artist: t.artist, duration: t.duration };
                    })
                }
            };
        }), null, 2));
    } catch (e) {
        console.log("Bandcamp panel library save error:", e);
    }
}

/**
 * Restores the library. Its releases have their tracklist but no stream URLs: they play from their files.
 */
function loadLibrary() {
    try {
        const raw = utils.ReadTextFile(LIBRARY_FILE);
        if (!raw) return;
        const arr = JSON.parse(raw.replace(/^\uFEFF/, ""));
        if (!Array.isArray(arr)) return;
        for (let i = 0; i < arr.length; i++) {
            const r = arr[i];
            if (!r || typeof r.url !== "string" || !r.info || !Array.isArray(r.info.tracks) || libFind(r.url)) continue;
            const lib = {
                url: r.url,
                title: cleanMetaString(r.title),
                artist: cleanMetaString(r.artist),
                type: r.type || "album",
                artUrl: typeof r.artUrl === "string" ? r.artUrl : "",
                info: {
                    artist: cleanMetaString(r.info.artist),
                    title: cleanMetaString(r.info.title),
                    year: r.info.year || "",
                    date: r.info.date || "",
                    label: typeof r.info.label === "string" ? cleanMetaString(r.info.label) : undefined, // see completeDetails
                    artUrl: r.info.artUrl || r.artUrl || "",
                    tracks: r.info.tracks.map(function (t, k) {
                        return {
                            num: t.num || (k + 1),
                            title: cleanMetaString(t.title),
                            artist: cleanMetaString(t.artist),
                            duration: Number(t.duration) || 0,
                            file: ""
                        };
                    })
                },
                loading: false,
                error: "",
                missing: typeof r.missing === "number" ? r.missing : 0
            };
            if (r.layout && Array.isArray(r.layout.files) && r.layout.files.length === lib.info.tracks.length) {
                lib.layout = { dir: absFromMusic(r.layout.dir), paths: r.layout.files.map(absFromMusic) };
            } else { // saved by an earlier version: its files follow the original naming
                lib.layout = computeLayout(lib, DEFAULT_NAMING);
            }
            state.library.push(lib);
        }
        sortLibrary();
    } catch (e) {
        console.log("Bandcamp panel library load error:", e);
    }
}

/**
 * Text of the "Save offline" button of a release.
 * @param {Object} rel
 * @returns {{text: string, state: string}} state: "save" | "saving" | "saved" | "retry" (tracks failed to download)
 */
function saveButtonState(rel) {
    if (!isSaved(rel)) return { text: "Save offline", state: "save" };
    const lib = libFind(rel.url);
    const s = lib.save;
    if (s && !s.finished) return { text: s.total > 0 ? "Saving " + (s.done + s.failed) + "/" + s.total : "Saving...", state: "saving" };
    if (lib.missing > 0) return { text: "Retry " + lib.missing + " failed", state: "retry" };
    return { text: "Saved", state: "saved" };
}

/**
 * Saves a release to the local library: it appears in the Saved releases tab at once and all its tracks are
 * downloaded in the background (fresh stream URLs are fetched first, since the ones from page load expire),
 * tagged, and a cover.jpg is added.
 * @param {Object} rel
 */
function saveToLibrary(rel) {
    if (!rel) return;
    if (isSaved(rel)) {
        showStatusNotice("Already saved offline: " + rel.title);
        return;
    }
    if (!rel.info) { // its page was not read yet (a release of the grid that was never opened): read it first
        rel.error = "";
        showStatusNotice("Loading the tracklist of " + rel.title + "...");
        whenLoaded(rel, function () {
            if (rel.info) saveToLibrary(rel);
            else showStatusNotice("Couldn't save \"" + rel.title + "\": " + (rel.error || "no tracklist"));
        });
        return;
    }
    rel.save = { done: 0, failed: 0, total: 0, finished: false };
    rel.layout = computeLayout(rel); // where its files go, fixed now: a later change of the naming does not move them
    state.library.push(rel);
    sortLibrary();
    saveLibrary();
    showStatusNotice("Saved offline: " + rel.title);
    window.Repaint();

    // fresh stream URLs (unless the page was read a moment ago), then download
    refreshStreams(rel, function () {
        startSaving(rel);
    });
}

/**
 * "Retry N failed": downloads again the tracks of a saved release whose file is missing, with fresh stream links.
 * @param {Object} rel
 */
function retrySave(rel) {
    if (!isSaved(rel) || (rel.save && !rel.save.finished)) return;
    if (!rel.info) return;
    rel.save = { done: 0, failed: 0, total: 0, finished: false };
    rel.missing = 0;
    rel.failed = {};
    showStatusNotice("Retrying the missing tracks of " + rel.title);
    window.Repaint();
    refreshStreams(rel, function () {
        startSaving(rel);
    }, true);
}

/**
 * Queues the downloads of all tracks of a release that are not on disk yet.
 * @param {Object} rel
 */
function startSaving(rel) {
    if (!isSaved(rel) || !rel.info || !rel.save || rel.save.started) return; // removed from the library in the meantime, or begun already
    rel.save.started = true;
    const tracks = rel.info.tracks;
    if (!rel.layout) rel.layout = computeLayout(rel);
    keepLibraryFiles(rel);
    ensureDir(rel.layout.dir);
    if (rel.info.artUrl) { // folder artwork, shown by foobar2000 and file managers
        const coverPath = rel.layout.dir + "cover.jpg";
        if (!utils.IsFile(coverPath)) {
            coverSaves[coverPath.toLowerCase()] = true;
            utils.DownloadFileAsync(rel.info.artUrl, coverPath);
        }
    }
    for (let i = 0; i < tracks.length; i++) {
        if (!tracks[i].file) continue;
        const path = rel.layout.paths[i];
        rel.save.total++;
        if (utils.IsFile(path) || trackDownloads[path.toLowerCase()]) { // already there, or being played right now
            rel.save.done++;
            continue;
        }
        saveJobs.push({ rel: rel, idx: i, path: path, url: tracks[i].file });
    }
    checkSaveFinished(rel);
    pumpSaveJobs();
}

/**
 * Starts library downloads while there is room.
 */
function pumpSaveJobs() {
    while (saveActive < SAVE_PARALLEL && saveJobs.length > 0) {
        const job = saveJobs.shift();
        if (!isSaved(job.rel)) {
            parkSaveJob(job);
            continue;
        }
        saveActive++;
        saveDownloads[job.path.toLowerCase()] = job;
        utils.DownloadFileAsync(job.url, job.path);
    }
}

/**
 * Tells the user (and stores the library) when the last track of a release has been handled.
 * @param {Object} rel
 */
function checkSaveFinished(rel) {
    const s = rel.save;
    if (!s || s.finished || s.done + s.failed < s.total) return;
    s.finished = true;
    rel.missing = s.failed;
    saveLibrary();
    showStatusNotice(s.failed > 0
        ? "Saved \"" + rel.title + "\" (" + s.failed + " track" + (s.failed === 1 ? "" : "s") + " failed)"
        : "Saved \"" + rel.title + "\" (" + s.done + " track" + (s.done === 1 ? "" : "s") + ")");
    window.Repaint();
}

/**
 * Handles the end of a library download.
 * @param {Object} job
 * @param {boolean} success
 */
function finishSaveJob(job, success) {
    saveActive--;
    delete saveDownloads[job.path.toLowerCase()];
    const rel = job.rel;
    if (!isSaved(rel)) { // removed from the library while downloading: do not leave the file behind
        try { utils.RemovePath(job.path); } catch (e) {}
        parkSaveJob(job);
    } else if (success) {
        keepTagTasks[fb.AddLocationsAsync([job.path])] = { rel: rel, idx: job.idx };
        if (rel.failed) delete rel.failed[job.idx];
        rel.save.done++;
    } else if (!job.retried) { // once more, with a fresh stream link (they expire)
        try { utils.RemovePath(job.path); } catch (e) {}
        job.retried = true;
        refreshStreams(rel, function () {
            job.url = (rel.info && rel.info.tracks[job.idx].file) || job.url;
            saveJobs.unshift(job);
            pumpSaveJobs();
        }, true);
        pumpSaveJobs();
        return;
    } else {
        try { utils.RemovePath(job.path); } catch (e) {}
        markTrackFailed(rel, job.idx);
        rel.save.failed++;
    }
    if (job.waiter) startAdd(job.waiter); // a track that was clicked while it was being saved
    checkSaveFinished(rel);
    pumpSaveJobs();
    window.Repaint();
}

/**
 * Removes releases from the local library. Their files are deleted once the removal can no longer be undone (a file
 * that is playing: later still).
 * @param {Object[]} rels
 */
function removeFromLibrary(rels) {
    const removed = [];
    rels.forEach(function (rel) {
        const i = state.library.indexOf(rel);
        if (i < 0) return;
        state.library.splice(i, 1);
        const rec = { rel: rel, layout: rel.layout || computeLayout(rel, DEFAULT_NAMING), info: rel.info, save: rel.save || null, jobs: [] };
        saveJobs = saveJobs.filter(function (j) { // tracks that were still waiting to be downloaded
            if (j.rel === rel) rec.jobs.push(j);
            return j.rel !== rel;
        });
        removed.push(rec);
        libraryRemovals.push(rec);
        rel.layout = null;
        rel.save = null;
        if (!rel.info.tracks.some(function (t) { return !!t.file; })) {
            // this object only knew the local files (loaded from the library file): its stream URLs come from
            // Bandcamp again, so it stays playable from the playlist
            rel.info = null;
            rel.error = "";
            fetchRelease(rel);
        }
    });
    if (removed.length === 0) return;
    libraryViewCache.sig = "";
    saveLibrary();
    const forget = function () {
        libraryRemovals = libraryRemovals.filter(function (r) { return removed.indexOf(r) < 0; });
    };
    offerUndo("Removed from saved releases: " + (removed.length === 1 ? removed[0].rel.title : removed.length + " releases"), function () {
        forget();
        removed.forEach(restoreToLibrary);
        sortLibrary();
        saveLibrary();
        pumpSaveJobs();
    }, function () {
        forget();
        removed.forEach(function (rec) {
            purgeList = purgeList.concat(rec.layout.paths, [rec.layout.dir + "cover.jpg"]);
            purgeDirs.push(rec.layout.dir);
        });
        state.library.forEach(keepLibraryFiles); // a release that was saved again in the meantime keeps its files
        sweepPurgeList();
    });
    window.Repaint();
}

let libraryRemovals = []; // releases removed from the library whose files are still there (undo)

/**
 * Puts a removed release back in the library, with its files and the downloads that were not finished.
 * @param {{rel: Object, layout: Object, info: Object, save: Object|null, jobs: Object[]}} rec
 */
function restoreToLibrary(rec) {
    const rel = rec.rel;
    if (isSaved(rel)) return; // saved again in the meantime
    rel.layout = rec.layout;
    rel.info = rel.info || rec.info;
    rel.error = "";
    rel.save = rec.save;
    state.library.push(rel);
    if (!rel.save || rel.save.finished) return;
    if (rel.save.started) saveJobs = saveJobs.concat(rec.jobs);
    else refreshStreams(rel, function () { startSaving(rel); }); // it was removed before its downloads began
}

/**
 * A download of a release that was removed from the library: kept for the case that the removal is undone.
 * @param {Object} job - element of saveJobs
 */
function parkSaveJob(job) {
    libraryRemovals.forEach(function (rec) {
        if (rec.rel === job.rel && rec.jobs.indexOf(job) < 0) rec.jobs.push(job);
    });
}

/**
 * Takes the files of a saved release off the list of files to delete.
 * @param {Object} rel
 */
function keepLibraryFiles(rel) {
    if (purgeList.length === 0 || !rel.layout) return;
    const keep = {};
    rel.layout.paths.concat([rel.layout.dir + "cover.jpg"]).forEach(function (p) { keep[pathKey(p)] = true; });
    purgeList = purgeList.filter(function (p) { return !keep[pathKey(p)]; });
}

/**
 * Collapses the release that was playing and expands the one that plays now. This only happens when the
 * playing release changes, so the user can expand or collapse releases freely in between.
 */
function autoExpandCollapse() {
    const p = state.playing;
    const entry = p ? liveEntry(p.rel, p.entry) : null;
    if (entry === state.lastPlayingEntry) return;
    const prev = state.lastPlayingEntry;
    state.lastPlayingEntry = entry;
    if (prev && listOf(prev)) prev.expanded = false;
    if (entry) {
        entry.expanded = true;
        if (state.tab === "playlist") scrollToEntry(entry); // does nothing when another playlist is shown
    }
    clampScrollOffset();
}

/**
 * Scrolls the playlist so that the row of a release is visible.
 * @param {Object} q - playlist entry
 */
function scrollToEntry(q) {
    const rows = buildRows();
    for (let i = 0; i < rows.length; i++) {
        if (rows[i].type === "head" && rows[i].entry === q) {
            const bottom = rowsHeight(rows, state.scrollOffset, i + 1);
            if (i < state.scrollOffset || bottom > listRect.h) state.scrollOffset = i;
            clampScrollOffset();
            return;
        }
    }
}

/**
 * Saves the playlists: release lists and (only when the user changed it) the track orders.
 */
function saveQueue() {
    try {
        utils.WriteTextFile(LISTS_FILE, JSON.stringify({
            current: state.lists.indexOf(state.list),
            lists: state.lists.map(function (l) {
                return {
                    name: l.name,
                    releases: l.queue.map(function (q) {
                        const r = q.rel;
                        return {
                            url: r.url, title: r.title, artist: r.artist, type: r.type, artUrl: r.artUrl,
                            order: (q.custom && q.order) ? q.order : ((q.custom && q.savedOrder) || null)
                        };
                    })
                };
            })
        }, null, 2));
    } catch (e) {
        console.log("Bandcamp panel playlist save error:", e);
    }
}

/**
 * Restores the saved playlists (or the only one of an earlier version). A release that is also in the loaded catalogue,
 * in the library or in another playlist shares its object.
 */
function loadQueue() {
    const readJson = function (path) {
        const raw = utils.ReadTextFile(path);
        return raw ? JSON.parse(raw.replace(/^\uFEFF/, "")) : null;
    };
    try {
        const d = readJson(LISTS_FILE);
        const old = d ? null : readJson(QUEUE_FILE);
        const saved = d && Array.isArray(d.lists) ? d.lists : [{ name: "Playlist", releases: old }];
        state.lists = [];
        saved.forEach(function (l) {
            if (!l || !Array.isArray(l.releases)) return;
            const list = createList(typeof l.name === "string" ? l.name : "");
            l.releases.forEach(function (r) {
                if (r && typeof r.url === "string" && typeof r.title === "string") loadEntry(list, r);
            });
        });
        if (d && state.lists[d.current]) state.list = state.lists[d.current];
        else if (state.lists.length > 0) state.list = state.lists[0];
    } catch (e) {
        console.log("Bandcamp panel playlist load error:", e);
    }
    if (state.lists.length === 0) state.list = createList("Playlist");
    if (state.lists.indexOf(state.list) < 0) state.list = state.lists[0];
    state.queue.forEach(function (q) { queueFetch(q.rel); }); // the other playlists load their tracklists when they are shown
}

/**
 * Adds a saved entry to a playlist.
 * @param {Object} list
 * @param {Object} r - element of "releases" in the file
 */
function loadEntry(list, r) {
    const same = findAnywhere(r.url);
    let rel = same ? same.rel : libFind(r.url);
    for (let k = 0; !rel && k < state.releases.length; k++) {
        if (state.releases[k].url === r.url) rel = state.releases[k];
    }
    if (!rel) {
        rel = {
            url: r.url,
            title: cleanMetaString(r.title),
            artist: cleanMetaString(r.artist),
            type: r.type || "album",
            artUrl: typeof r.artUrl === "string" ? r.artUrl : "",
            info: null,
            loading: false,
            error: ""
        };
    }
    const saved = Array.isArray(r.order) ? r.order : null;
    list.queue.push({ rel: rel, expanded: false, order: null, custom: !!saved, savedOrder: saved });
}

// ===================== Playback =====================
// Bandcamp streams cannot be tagged by foobar2000 (it cannot write tags to an HTTP URL), so every track is
// first downloaded to the cache folder (TRACKS_DIR) and the LOCAL file is what goes into the playlist. foobar
// then treats it like any local mp3: it can write the Bandcamp artist / title / album / track number into it,
// knows its length, and scrobblers see a normal track.
//
// The "Bandcamp Releases" playlist is filled lazily, one track at a time: a click downloads and plays that track
// only; as soon as it starts, the next track of the release is downloaded and appended (see prefetchNext), so
// foobar's own Next / Previous buttons work at once.
// state.plItems mirrors the playlist: plItems[i] = { rel, idx, path, entry } describes the item at position i.

const DEBUG_LOG = false; // one console line per track: what foobar2000 knows about it (metadata, length)
const TAGS_WAIT_MS = 2500; // how long to wait for foobar to finish writing the tags before playing anyway

/**
 * Console line for following the playlist logic (only when DEBUG_LOG is on).
 * @param {string} msg
 */
function dbg(msg) {
    if (DEBUG_LOG) console.log("Bandcamp panel: " + msg);
}

let trackDownloads = {}; // lower-case local path -> latest job, for downloads in flight
let awaitTimer = null;

/**
 * Replaces what Windows does not allow in a file name, trims it and limits its length (paths must stay
 * under 260 characters).
 * @param {string} s
 * @param {number} max
 * @returns {string}
 */
function sanitizeName(s, max) {
    let out = String(s || "").replace(/[<>:"\/\\|?*\u0000-\u001F]/g, "_").replace(/\s+/g, " ").trim();
    out = out.replace(/[. ]+$/, "");
    if (out.length > max) out = out.substring(0, max).replace(/[. ]+$/, "");
    return out || "_";
}

const NAMING_TOKENS = ["ARTIST", "ALBUM", "YEAR", "TRACKNUMBER", "TITLE"];
const NAMING_PRESETS = [
    "<ARTIST>\\<ARTIST> - <YEAR> - <ALBUM>\\<TRACKNUMBER> - <TITLE>",
    "<ARTIST>\\<ALBUM>\\<TRACKNUMBER> - <TITLE>",
    "<ARTIST>\\<YEAR> - <ALBUM>\\<TRACKNUMBER>. <TITLE>",
    "<ARTIST> - <ALBUM>\\<TRACKNUMBER> - <TITLE>"
];

/**
 * Cleans up a naming template: one kind of separator, no leading / trailing / doubled backslashes.
 * @param {string} tpl
 * @returns {string}
 */
function normalizeNaming(tpl) {
    return String(tpl || "").trim().replace(/\//g, "\\").replace(/\\{2,}/g, "\\").replace(/^\\+|\\+$/g, "");
}

/**
 * Checks a naming template for the saved files. Folders are separated by a backslash, the last part is the file
 * name (".mp3" is added). Fields: <ARTIST> <ALBUM> <YEAR> <TRACKNUMBER> <TITLE>.
 * @param {string} tpl
 * @returns {string} "" when valid, otherwise what is wrong
 */
function validateNaming(tpl) {
    const t = normalizeNaming(tpl);
    if (!t) return "The file naming template is empty";
    const unknown = (t.match(/<[^>]*>/g) || []).filter(function (x) { return NAMING_TOKENS.indexOf(x.slice(1, -1).toUpperCase()) < 0; });
    if (unknown.length > 0) return "Unknown field " + unknown[0] + " (use " + NAMING_TOKENS.map(function (k) { return "<" + k + ">"; }).join(" ") + ")";
    const segs = t.split("\\");
    if (segs.length < 2) return "Use at least one folder: separate folders with a backslash";
    const file = segs[segs.length - 1];
    const folders = segs.slice(0, -1);
    if (!/<TITLE>/i.test(file)) return "The file name needs <TITLE>";
    if (!folders.some(function (f) { return /<ALBUM>/i.test(f); })) return "A folder needs <ALBUM>, so that every release has its own folder";
    if (folders.some(function (f) { return /<TITLE>|<TRACKNUMBER>/i.test(f); })) return "<TITLE> and <TRACKNUMBER> belong in the file name, not in a folder";
    if (segs.some(function (s) { return s.trim() === "" || /^\.+$/.test(s.trim()); })) return "Empty or '.' folder names are not allowed";
    return "";
}

/**
 * Changes the naming template of files saved from now on (releases already saved keep the paths they have).
 * @param {string} tpl
 * @returns {boolean} true when the template was valid
 */
function setNaming(tpl) {
    const err = validateNaming(tpl);
    if (err) {
        showStatusNotice(err);
        return false;
    }
    state.naming = normalizeNaming(tpl);
    saveConfig();
    showStatusNotice("File naming: " + state.naming);
    window.Repaint();
    return true;
}

/**
 * The template in use.
 * @returns {string}
 */
function namingTemplate() {
    return state.naming && validateNaming(state.naming) === "" ? normalizeNaming(state.naming) : DEFAULT_NAMING;
}

/**
 * Where a track is saved: MUSIC_DIR + the naming template with its fields filled in (".mp3" added). An empty
 * <YEAR> is dropped together with the separator next to it. Names are made safe for Windows and short enough
 * to keep the whole path under 260 characters.
 * @param {Object} rel
 * @param {number} idx
 * @param {string} [tpl] - template to use (default: the one in the settings)
 * @returns {{dir: string, path: string}}
 */
function keptPathFor(rel, idx, tpl) {
    const info = rel.info;
    const t = info.tracks[idx];
    const vals = {
        ARTIST: sanitizeName(info.artist || rel.artist || "Unknown Artist", 80),
        ALBUM: sanitizeName(info.title || rel.title || "Untitled", 120),
        YEAR: info.year ? String(info.year) : "",
        TRACKNUMBER: t.num < 10 ? "0" + t.num : String(t.num),
        TITLE: sanitizeName(t.title, 120)
    };
    let template = normalizeNaming(tpl || namingTemplate());
    if (!vals.YEAR) {
        template = template
            .replace(/[\(\[]\s*<YEAR>\s*[\)\]]\s*/gi, "")
            .replace(/<YEAR>\s*[-\u2013._]+\s*/gi, "")
            .replace(/\s*[-\u2013._]+\s*<YEAR>/gi, "")
            .replace(/<YEAR>/gi, "");
    }
    const segs = template.split("\\").map(function (s) {
        return s.replace(/<(\w+)>/g, function (m, k) {
            const v = vals[k.toUpperCase()];
            return v === undefined ? "" : v;
        });
    });
    const file = segs.pop();
    const folders = segs.map(function (s, i) { return sanitizeName(s, i === 0 ? 32 : 64); });
    const dir = MUSIC_DIR + folders.join("\\") + "\\";
    let name = sanitizeName(file, 56);
    const room = 250 - dir.length - 4; // keep the whole path under MAX_PATH
    if (name.length > room) name = sanitizeName(name, Math.max(8, room));
    return { dir: dir, path: dir + name + ".mp3" };
}

/**
 * Fixes where every file of a release is saved. A release keeps these paths even if the naming template is
 * changed later.
 * @param {Object} rel
 * @param {string} [tpl]
 * @returns {{dir: string, paths: string[]}}
 */
function computeLayout(rel, tpl) {
    const paths = [];
    let dir = "";
    for (let i = 0; i < rel.info.tracks.length; i++) {
        const k = keptPathFor(rel, i, tpl);
        dir = k.dir;
        paths.push(k.path);
    }
    return { dir: dir, paths: paths };
}

/**
 * A path relative to MUSIC_DIR (so a library can be moved with its folder), unchanged when it is elsewhere.
 * @param {string} p
 * @returns {string}
 */
function relToMusic(p) {
    return (p && p.toLowerCase().indexOf(MUSIC_DIR.toLowerCase()) === 0) ? p.substring(MUSIC_DIR.length) : (p || "");
}

/**
 * Inverse of relToMusic.
 * @param {string} p
 * @returns {string}
 */
function absFromMusic(p) {
    if (!p) return "";
    return (/^[A-Za-z]:[\\\/]/.test(p) || p.indexOf("\\\\") === 0) ? p : MUSIC_DIR + p;
}

/**
 * Creates a folder inside MUSIC_DIR, level by level.
 * @param {string} dir - ends with a backslash
 */
function ensureDir(dir) {
    const parts = dir.substring(MUSIC_DIR.length).split("\\");
    let cur = MUSIC_DIR;
    for (let i = 0; i < parts.length; i++) {
        if (!parts[i]) continue;
        cur += parts[i] + "\\";
        try {
            if (!utils.IsDirectory(cur)) utils.CreateFolder(cur);
        } catch (e) {
            console.log("Bandcamp panel folder error:", e);
        }
    }
}

/**
 * Local file of a track: in the structured music folder when the release is in the local library, otherwise
 * a temporary file in the tracks folder.
 * @param {Object} rel
 * @param {number} idx
 * @returns {string}
 */
function localPathFor(rel, idx) {
    const lib = libFind(rel.url); // the library's copy of the release knows where its files are
    if (lib) {
        if (!lib.layout) lib.layout = computeLayout(lib, DEFAULT_NAMING);
        const p = lib.layout.paths[idx];
        ensureDir(p.substring(0, p.lastIndexOf("\\") + 1));
        return p;
    }
    return tempDirFor(rel) + hashString(rel.url + "#" + idx) + ".mp3";
}

/**
 * Folder of the temporary tracks of a release (one per release, so its cover.jpg sits next to its tracks and
 * foobar2000's album art search, e.g. the Album Art Viewer, finds it). Created if needed.
 * @param {Object} rel
 * @returns {string} ends with a backslash
 */
function tempDirFor(rel) {
    const dir = TRACKS_DIR + hashString(rel.url) + "\\";
    if (!utils.IsDirectory(dir)) ensureFolderDeep(dir);
    return dir;
}

/**
 * Downloads the cover of a release as cover.jpg into the folder of its temporary tracks (once), so foobar2000
 * shows it as the album art of the playing track.
 * @param {Object} rel
 */
function ensureTempCover(rel) {
    const url = (rel.info && rel.info.artUrl) || rel.artUrl;
    if (!url) return;
    const path = tempDirFor(rel) + "cover.jpg";
    const key = path.toLowerCase();
    if (coverSaves[key] || utils.IsFile(path)) return;
    coverSaves[key] = true;
    utils.DownloadFileAsync(url, path);
}

/**
 * Normalized form of a file path, to compare paths however foobar2000 spells them.
 * @param {string} p
 * @returns {string}
 */
function pathKey(p) {
    return String(p || "").replace(/^file:\/\//i, "").replace(/\\/g, "/").toLowerCase();
}

/**
 * Index of the dedicated "Bandcamp Releases" playlist, or -1.
 * @returns {number}
 */
function findPlaylist() {
    for (let i = 0; i < plman.PlaylistCount; i++) {
        if (plman.GetPlaylistName(i) === PLAYLIST_NAME) return i;
    }
    return -1;
}

/**
 * Index of the dedicated playlist, creating it if needed.
 * @returns {number}
 */
function getOrCreatePlaylist() {
    const idx = findPlaylist();
    return idx >= 0 ? idx : plman.CreatePlaylist(plman.PlaylistCount, PLAYLIST_NAME);
}

/**
 * Index of the Bandcamp playlist if it still matches state.plItems (same number of items), otherwise -1
 * and plItems is forgotten (the user edited the playlist, so the panel rebuilds it on the next click).
 * @returns {number}
 */
function playlistIsConsistent() {
    const pl = findPlaylist();
    if (pl < 0 || state.plItems.length === 0 || plman.PlaylistItemCount(pl) !== state.plItems.length) {
        state.plItems = [];
        return -1;
    }
    return pl;
}

/**
 * Cancels the timer that gives up waiting for a track to be downloaded and added.
 */
function clearPendingTimer() {
    if (pendingTimer) {
        window.ClearTimeout(pendingTimer);
        pendingTimer = null;
    }
}

/**
 * Cancels a track that was waiting for its tags before starting to play.
 */
function cancelAwait() {
    state.awaitMeta = null;
    if (awaitTimer) {
        window.ClearTimeout(awaitTimer);
        awaitTimer = null;
    }
}

/**
 * Empties the Bandcamp playlist and deletes the downloaded tracks. Skipped while something is playing
 * (a playing file cannot be deleted, and the script may just have been reloaded during playback).
 */
function cleanupTracks() {
    if (fb.IsPlaying) return;
    try {
        const pl = findPlaylist();
        if (pl >= 0) plman.ClearPlaylist(pl);
        // files of older versions (directly in the folder), then the release folders and their files
        const files = utils.Glob(TRACKS_DIR + "*");
        for (let i = 0; i < files.length; i++) {
            try { utils.RemovePath(files[i]); } catch (e) {}
        }
        let dirs = [];
        try {
            dirs = utils.Glob(TRACKS_DIR + "*", 0, 0x10); // folders only (FILE_ATTRIBUTE_DIRECTORY)
        } catch (e) {}
        for (let i = 0; i < dirs.length; i++) {
            if (/(^|\\)\.\.?\\?$/.test(String(dirs[i]))) continue; // "." and ".."
            const d = String(dirs[i]).replace(/\\?$/, "\\");
            if (d.toLowerCase() === TRACKS_DIR.toLowerCase() || !utils.IsDirectory(d)) continue;
            const inner = utils.Glob(d + "*");
            for (let k = 0; k < inner.length; k++) {
                try { utils.RemovePath(inner[k]); } catch (e) {}
            }
            try { utils.RemovePath(d); } catch (e) {}
        }
    } catch (e) {
        console.log("Bandcamp panel track cleanup error:", e);
    }
}

let tempFiles = {}; // lower-case path -> { path, rel, idx }: temporary downloads of the current artist / label
let purgeList = []; // paths of files that still have to be deleted (temporary files of a previous artist, removed library releases)
let purgeDirs = []; // album folders to remove once they are empty

/**
 * The artist / label changed: the temporary files of the previous one are scheduled for deletion and
 * removed (the one that is playing right now is removed as soon as it stops playing).
 */
function purgeTempFiles() {
    const dirs = {};
    for (const k in tempFiles) {
        const p = tempFiles[k].path;
        purgeList.push(p);
        dirs[p.substring(0, p.lastIndexOf("\\") + 1).toLowerCase()] = p.substring(0, p.lastIndexOf("\\") + 1);
    }
    for (const d in dirs) { // the release folders go too, with their cover.jpg
        purgeList.push(dirs[d] + "cover.jpg");
        purgeDirs.push(dirs[d]);
    }
    tempFiles = {};
    sweepPurgeList();
}

/**
 * Deletes the files of purgeList that are not playing and removes their items from the Bandcamp playlist.
 * Called when the artist changes and again whenever playback moves on, until the list is empty.
 */
function sweepPurgeList() {
    if (purgeList.length === 0 && purgeDirs.length === 0) return;
    let playingKey = "";
    try {
        const h = fb.IsPlaying ? fb.GetNowPlaying() : null;
        if (h && h.Path) playingKey = pathKey(h.Path);
    } catch (e) {}

    const doomed = {};
    for (let i = 0; i < purgeList.length; i++) {
        if (pathKey(purgeList[i]) !== playingKey) doomed[pathKey(purgeList[i])] = true;
    }

    const pl = findPlaylist();
    if (pl >= 0 && state.plItems.length > 0 && plman.PlaylistItemCount(pl) === state.plItems.length) {
        const dead = [];
        for (let i = 0; i < state.plItems.length; i++) {
            if (doomed[pathKey(state.plItems[i].path)]) dead.push(i);
        }
        try {
            if (dead.length === state.plItems.length) {
                plman.ClearPlaylist(pl);
                state.plItems = [];
            } else if (dead.length > 0) {
                plman.ClearPlaylistSelection(pl);
                plman.SetPlaylistSelection(pl, dead, true);
                plman.RemovePlaylistSelection(pl);
                state.plItems = state.plItems.filter(function (e, i) { return dead.indexOf(i) < 0; });
            }
        } catch (e) {
            console.log("Bandcamp panel playlist cleanup error:", e);
        }
    }

    purgeList = purgeList.filter(function (p) {
        if (!doomed[pathKey(p)]) return true; // playing: later
        try { utils.RemovePath(p); } catch (e) {}
        return false;
    });

    if (purgeList.length === 0 && purgeDirs.length > 0) { // remove album (and artist) folders that are now empty
        for (let i = 0; i < purgeDirs.length; i++) {
            try {
                const dir = purgeDirs[i];
                if (utils.Glob(dir + "*").length === 0) utils.RemovePath(dir);
                const parent = dir.replace(/[^\\]+\\$/, "");
                if (dir.toLowerCase().indexOf(MUSIC_DIR.toLowerCase()) === 0 && parent.length > MUSIC_DIR.length &&
                    utils.Glob(parent + "*").length === 0) utils.RemovePath(parent);
            } catch (e) {}
        }
        purgeDirs = [];
    }
}


/**
 * The track that follows a track, in playlist order: the next streamable track of the release (as ordered and
 * trimmed in the playlist) or the first streamable track of the next release. A release whose tracklist is
 * still loading stops the search (it is tried again when that tracklist arrives); one that failed is skipped.
 * A release that is not in the playlist simply continues with its own next streamable track.
 * @param {Object} rel
 * @param {number} idx
 * @param {Object|null} [entry] - playlist entry the track is played from
 * @returns {{rel: Object, idx: number, entry: Object|null}|null}
 */
function getNextTrack(rel, idx, entry) {
    const q = liveEntry(rel, entry);
    if (!q) {
        for (let i = idx + 1; rel.info && i < rel.info.tracks.length; i++) {
            if (trackPlayable(rel, i)) return { rel: rel, idx: i, entry: null };
        }
        return null;
    }
    const ord = entryOrder(q);
    const pos = ord.indexOf(idx);
    if (pos >= 0) {
        for (let i = pos + 1; i < ord.length; i++) {
            if (trackPlayable(q.rel, ord[i])) return { rel: q.rel, idx: ord[i], entry: q };
        }
    }
    const queue = listOf(q).queue; // its own playlist, even when another one is shown
    for (let r = queue.indexOf(q) + 1; r < queue.length; r++) {
        const nq = queue[r];
        if (nq.rel.info) {
            const o = entryOrder(nq);
            for (let i = 0; i < o.length; i++) {
                if (trackPlayable(nq.rel, o[i])) return { rel: nq.rel, idx: o[i], entry: nq };
            }
        } else if (!nq.rel.error) {
            queueFetch(nq.rel); // added without its tracklist: load it, prefetchNext runs again when it is in
            return null;
        }
    }
    return null;
}

/**
 * The tags foobar2000 should have for a track, taken from the parsed Bandcamp page. Includes the track
 * number and the track count of the release.
 * @param {Object} rel
 * @param {number} idx
 * @returns {Object} field name -> value
 */
function buildMeta(rel, idx) {
    const info = rel.info;
    const t = info.tracks[idx];
    const releaseArtist = info.artist || rel.artist || "";
    const meta = {
        ARTIST: t.artist || releaseArtist,
        TITLE: t.title,
        ALBUM: info.title || rel.title || "",
        TRACKNUMBER: String(t.num),
        TOTALTRACKS: String(info.tracks.length)
    };
    if (releaseArtist) meta["ALBUM ARTIST"] = releaseArtist;
    return meta;
}

/**
 * True when foobar already has the Bandcamp artist / title / album for a handle (a kept file that was tagged
 * in an earlier session).
 * @param {FbMetadbHandle} h
 * @param {Object} rel
 * @param {number} idx
 * @returns {boolean}
 */
function tagsMatch(h, rel, idx) {
    if (!h) return false;
    const exp = buildMeta(rel, idx);
    return readTag(h, "ARTIST") === exp.ARTIST && readTag(h, "TITLE") === exp.TITLE &&
        readTag(h, "ALBUM") === exp.ALBUM && readTag(h, "TRACKNUMBER") === exp.TRACKNUMBER;
}

/**
 * Writes the Bandcamp metadata into the (local) files of a list of handles, one entry per handle.
 * foobar does this in the background and reports it with on_metadb_changed.
 * @param {FbMetadbHandleList} list
 * @param {Object[]} entries - [{rel, idx}] in the order of the handles
 */
function applyMetadata(list, entries) {
    try {
        const arr = entries.map(function (e) { return buildMeta(e.rel, e.idx); });
        list.UpdateFileInfoFromJSON(JSON.stringify(arr.length === 1 ? arr[0] : arr));
    } catch (e) {
        console.log("Bandcamp panel metadata error:", e);
    }
}

/**
 * Gets a track ready for foobar: downloads it to the cache folder (unless it is already there), then
 * adds the local file with fb.AddLocationsAsync (result handled in on_locations_added).
 * mode "play": the playlist is replaced by this track and playback starts (a click);
 * mode "next": the track is appended to the playlist (lazy loading of the following track).
 * A newer request replaces an older one still in flight.
 * @param {Object} rel
 * @param {number} idx
 * @param {string} mode - "play" | "next"
 * @param {Object|null} entry - playlist entry the track is played from
 */
function requestAdd(rel, idx, mode, entry) {
    const job = { rel: rel, idx: idx, entry: entry, mode: mode, path: localPathFor(rel, idx) };
    state.addJob = job;
    state.addTaskId = null;
    clearPendingTimer();
    if (mode === "play") {
        cancelAwait();
        state.pending = job;
        pendingTimer = window.SetTimeout(function () {
            pendingTimer = null;
            if (state.pending === job) {
                state.pending = null;
                state.addJob = null;
                showStatusNotice("Couldn't load the track");
                window.Repaint();
            }
        }, PLAY_PENDING_TIMEOUT_MS);
    }

    dbg((mode === "next" ? "preparing next track #" : "preparing track #") + rel.info.tracks[idx].num + " \"" + rel.info.tracks[idx].title + "\"");
    const key = job.path.toLowerCase();
    if (!isSaved(rel)) {
        tempFiles[key] = { path: job.path, rel: rel, idx: idx };
        ensureTempCover(rel); // started before the track, so it is there when foobar looks for album art
    }
    const inFlight = trackDownloads[key] !== undefined; // the same track is already being downloaded
    if (inFlight) {
        trackDownloads[key] = job; // its completion will continue with this newer job
        return;
    }
    if (saveDownloads[key]) { // the library is saving this very file: continue when it is complete
        saveDownloads[key].waiter = job;
        return;
    }
    downloadJob(job);
}

/**
 * Gets the file of a job: already on disk, or downloaded from its stream link. Without a link (a saved release
 * whose file is missing) or when the download fails, the links are refreshed once and it is tried again.
 * @param {Object} job
 */
function downloadJob(job) {
    if (state.addJob !== job) return; // superseded by a newer request
    const t = job.rel.info.tracks[job.idx];
    if (utils.IsFile(job.path)) {
        startAdd(job);
    } else if (!t.file) {
        retryJob(job); // no stream and no local file
    } else {
        trackDownloads[job.path.toLowerCase()] = job;
        utils.DownloadFileAsync(t.file, job.path);
    }
}

/**
 * Second chance for a job: fresh stream links, then download again; a job that was already retried fails.
 * @param {Object} job
 */
function retryJob(job) {
    if (job.retried) {
        failJob(job);
        return;
    }
    job.retried = true;
    dbg("retrying track #" + job.rel.info.tracks[job.idx].num + " with a fresh stream link");
    refreshStreams(job.rel, function () {
        if (state.addJob !== job) return;
        if (!job.rel.info.tracks[job.idx].file && !utils.IsFile(job.path)) failJob(job);
        else downloadJob(job);
    }, true);
}

/**
 * Hands the downloaded file of a job to foobar2000.
 * @param {Object} job
 */
function startAdd(job) {
    if (state.addJob !== job) return; // superseded by a newer request
    state.addTaskId = fb.AddLocationsAsync([job.path]);
}

/**
 * Position in state.plItems of a track of a playlist entry, or -1.
 * @param {Object} rel
 * @param {number} idx
 * @param {Object|null} entry
 * @returns {number}
 */
function plItemIndex(rel, idx, entry) {
    for (let i = 0; i < state.plItems.length; i++) {
        const e = state.plItems[i];
        if (e.rel === rel && e.idx === idx && liveEntry(e.rel, e.entry) === entry) return i;
    }
    return -1;
}

/**
 * Starts playing a track of a release. A track that is already in the Bandcamp playlist is simply started;
 * otherwise the playlist is replaced by that single track once it is downloaded.
 * @param {Object} rel
 * @param {number} idx - track index in rel.info.tracks
 * @param {Object|null} [entry] - playlist entry to play it from (default: the first one of the release)
 */
function playTrack(rel, idx, entry) {
    if (!rel || !rel.info) {
        showStatusNotice(rel && rel.loading ? "Tracklist is still loading" : "No tracklist loaded");
        return;
    }
    const t = rel.info.tracks[idx];
    if (!t) return;
    if (!trackPlayable(rel, idx)) {
        showStatusNotice("This track is not available");
        return;
    }

    const q = liveEntry(rel, entry);
    const pl = playlistIsConsistent();
    const at = pl >= 0 ? plItemIndex(rel, idx, q) : -1;
    if (at >= 0) {
        cancelAwait();
        plman.PlayingPlaylist = pl;
        plman.ExecutePlaylistDefaultAction(pl, at);
        return;
    }
    requestAdd(rel, idx, "play", q);
    window.Repaint();
}

/**
 * Gives up on a job (download failed or the file could not be added).
 * @param {Object} job
 */
function failJob(job) {
    if (state.pending === job) {
        state.pending = null;
        clearPendingTimer();
    }
    if (state.addJob === job) state.addJob = null;
    markTrackFailed(job.rel, job.idx);
    if (job.mode === "play") {
        showStatusNotice("Couldn't load this track");
    } else {
        state.nextFailed[job.rel.url + "#" + job.idx] = true; // do not retry it in a loop
    }
    window.Repaint();
}

/**
 * foobar callback: the local file was added. Writes its tags, then either replaces the playlist with it
 * and plays it once the tags are written (mode "play") or appends it to the playlist (mode "next").
 * @param {number} task_id
 * @param {FbMetadbHandleList} handle_list
 */
function on_locations_added(task_id, handle_list) {
    const kt = keepTagTasks[task_id];
    if (kt) { // a kept copy of an already played track: only its tags are needed
        delete keepTagTasks[task_id];
        if (handle_list && handle_list.Count > 0) applyMetadata(handle_list, [{ rel: kt.rel, idx: kt.idx }]);
        return;
    }
    const job = state.addJob;
    if (!job || task_id !== state.addTaskId) return;
    if (!handle_list || handle_list.Count === 0) {
        dbg("foobar could not add the downloaded file (" + job.path + ")");
        failJob(job);
        return;
    }
    state.addJob = null;
    if (state.pending === job) {
        state.pending = null;
        clearPendingTimer();
    }
    if (job.rel.failed) delete job.rel.failed[job.idx];
    const libRel = libFind(job.rel.url); // a missing file of a saved release is back
    if (libRel && libRel.missing > 0 && libRel.layout && pathKey(job.path) === pathKey(libRel.layout.paths[job.idx])) {
        libRel.missing--;
        saveLibrary();
    }

    const entry = { rel: job.rel, idx: job.idx, path: job.path, entry: job.entry };
    if (job.mode === "play") {
        const pl = getOrCreatePlaylist();
        plman.ClearPlaylist(pl);
        plman.InsertPlaylistItems(pl, 0, handle_list);
        state.plItems = [entry];
        state.nextFailed = {};
        if (tagsMatch(handleAt(handle_list, 0), job.rel, job.idx)) { // kept file, tagged earlier: play at once
            plman.PlayingPlaylist = pl;
            plman.ExecutePlaylistDefaultAction(pl, 0);
            return;
        }
        // play only when the tags are in (on_metadb_changed), so the first thing foobar and the scrobbler
        // see is the right artist / title / album; a timer starts playback anyway if that never comes
        state.awaitMeta = { pl: pl, path: job.path };
        awaitTimer = window.SetTimeout(function () {
            awaitTimer = null;
            startAwaited();
        }, TAGS_WAIT_MS);
        applyMetadata(handle_list, [entry]);
    } else {
        const pl = playlistIsConsistent();
        if (pl < 0) {
            dbg("next track not appended: the Bandcamp playlist was changed");
            return;
        }
        plman.InsertPlaylistItems(pl, plman.PlaylistItemCount(pl), handle_list);
        state.plItems.push(entry);
        if (!tagsMatch(handleAt(handle_list, 0), job.rel, job.idx)) applyMetadata(handle_list, [entry]);
        dbg("track #" + job.rel.info.tracks[job.idx].num + " appended to the playlist (" + state.plItems.length + " items)");
    }
}

/**
 * Starts the track that was waiting for its tags.
 */
function startAwaited() {
    const a = state.awaitMeta;
    if (!a) return;
    cancelAwait();
    plman.PlayingPlaylist = a.pl;
    plman.ExecutePlaylistDefaultAction(a.pl, 0);
}

/**
 * Item i of a handle list (works with both the Item() method and the indexer).
 * @param {FbMetadbHandleList} list
 * @param {number} i
 * @returns {FbMetadbHandle|null}
 */
function handleAt(list, i) {
    try { const h = list.Item(i); if (h) return h; } catch (e) {}
    try { return list[i] || null; } catch (e2) {}
    return null;
}

/**
 * foobar callback: tags of some items changed. Starts the awaited track once its tags are written.
 * @param {FbMetadbHandleList} handle_list
 * @param {boolean} fromhook
 */
function on_metadb_changed(handle_list, fromhook) {
    const a = state.awaitMeta;
    if (!a || !handle_list) return;
    for (let i = 0; i < handle_list.Count; i++) {
        const h = handleAt(handle_list, i);
        if (h && pathKey(h.Path) === pathKey(a.path)) {
            startAwaited();
            return;
        }
    }
}

/**
 * Downloads the next streamable track of the playing release and appends it to the playlist, unless it is
 * already there, a request is in flight or it failed before. Called when a track starts, so Next works at once
 * and playback continues without a gap.
 */
function prefetchNext() {
    const p = state.playing;
    if (!p || state.addJob) return;
    const nx = getNextTrack(p.rel, p.idx, p.entry);
    if (!nx || state.nextFailed[nx.rel.url + "#" + nx.idx]) return;
    if (playlistIsConsistent() < 0) {
        dbg("cannot queue the next track: the Bandcamp playlist was changed");
        return;
    }
    if (plItemIndex(nx.rel, nx.idx, nx.entry) >= 0) return; // already queued
    requestAdd(nx.rel, nx.idx, "next", nx.entry);
}

/**
 * Called when playback stops. If a track of a release ended by itself (reason 1) and foobar did not go on
 * to the next track of the release, this starts it (from the playlist if it is already there, otherwise it
 * is downloaded first). This is the safety net behind the lazy loading (foobar does not always go on by itself).
 * @param {number} reason - 0 user, 1 end of track / playlist, 2 starting another track
 * @param {{rel: Object, idx: number, entry: Object|null}|null} last - the track that was playing
 */
function continueAfterEnd(reason, last) {
    dbg("playback stopped (reason " + reason + ", " + state.plItems.length + " playlist items)");
    if (reason !== 1 || !last) return;
    try { if (fb.StopAfterCurrent) return; } catch (e) {}
    const nx = getNextTrack(last.rel, last.idx, last.entry);
    if (!nx) {
        dbg("end of the release");
        return;
    }
    dbg("playback ended without a next track: starting track #" + nx.rel.info.tracks[nx.idx].num);
    playTrack(nx.rel, nx.idx, nx.entry);
}

/**
 * Works out which track of which release foobar is playing (state.playing), by matching its path with the
 * playlist items added by this panel. The same file can be there twice (a release added again), so the item at
 * foobar's playing position is looked at first.
 */
function syncPlaying() {
    state.playing = null;
    if (!fb.IsPlaying) return;
    const h = fb.GetNowPlaying();
    if (!h || !h.Path) return;
    const key = pathKey(h.Path);
    const isIt = function (e) { return !!e && pathKey(e.path) === key; };
    let item = null;
    try {
        const loc = plman.GetPlayingItemLocation();
        if (loc.IsValid && loc.PlaylistIndex === findPlaylist()) item = state.plItems[loc.PlaylistItemIndex];
    } catch (e) {}
    if (!isIt(item)) item = state.plItems.find(isIt);
    if (!item) return;
    state.playing = { rel: item.rel, idx: item.idx, entry: item.entry, item: item };
    if (item.rel === getSelectedRelease()) state.cursorTrack = item.idx;
}

/**
 * First meta value of a tag of a handle, "" if absent, null if the file info cannot be read.
 * @param {FbMetadbHandle} h
 * @param {string} name
 * @returns {string|null}
 */
function readTag(h, name) {
    try {
        const fi = h.GetFileInfo();
        const i = fi.MetaFind(name);
        return i >= 0 ? String(fi.MetaValue(i, 0)) : "";
    } catch (e) {
        return null;
    }
}

/**
 * Logs what foobar2000 knows about the track that just started (tags and length), so a scrobbling problem
 * can be diagnosed from the console.
 */
function logNowPlaying() {
    if (!DEBUG_LOG || !state.playing) return;
    const h = fb.GetNowPlaying();
    if (!h) return;
    let len = "?";
    try { len = h.Length; } catch (e) {}
    console.log("Bandcamp panel: foobar sees ARTIST=[" + readTag(h, "ARTIST") + "] TITLE=[" + readTag(h, "TITLE") +
        "] ALBUM=[" + readTag(h, "ALBUM") + "] length=" + len + "s playbackLength=" + fb.PlaybackLength + "s");
}

/**
 * foobar callback: a download finished (a track of a release, a tracklist thumbnail or the header cover).
 * @param {string} path
 * @param {boolean} success
 * @param {string} error_text
 */
function on_download_file_done(path, success, error_text) {
    const lp = String(path).toLowerCase();

    if (coverSaves[lp]) { // cover.jpg of a release saved to the library
        delete coverSaves[lp];
        if (!success) {
            try { utils.RemovePath(path); } catch (e) {}
        }
        return;
    }

    const saveJob = saveDownloads[lp];
    if (saveJob) { // a track being saved to the library
        if (!success) console.log("Bandcamp panel library download failed:", error_text || path);
        finishSaveJob(saveJob, success);
        return;
    }

    const job = trackDownloads[lp];
    if (job) { // a track download; job is the latest request for this file
        delete trackDownloads[lp];
        if (!success) {
            console.log("Bandcamp panel track download failed:", error_text || path);
            try { utils.RemovePath(path); } catch (e) {}
            if (state.addJob === job) retryJob(job);
            return;
        }
        dbg("downloaded " + path);
        startAdd(job);
        return;
    }

    const pend = thumbPending[lp];
    if (pend) { // a thumbnail (possibly wanted at several sizes)
        delete thumbPending[lp];
        for (const size in pend.sizes) {
            if (success) {
                loadThumb(pend.url, path, Number(size));
            } else {
                thumbCache[pend.url + "|" + size] = { img: null, loading: false };
            }
        }
        if (!success) {
            console.log("Bandcamp panel thumbnail download failed:", error_text || path);
            try { utils.RemovePath(path); } catch (e) {}
        }
        window.Repaint();
        return;
    }

    if (state.headerPath && lp === state.headerPath.toLowerCase()) { // the header image of the Bandcamp page
        if (success) {
            try {
                state.headerImg = gdi.Image(path);
            } catch (e) {
                console.log("Bandcamp panel header image error:", e);
            }
        } else {
            console.log("Bandcamp panel header image download failed:", error_text || path);
            try { utils.RemovePath(path); } catch (e) {}
        }
        window.Repaint();
        return;
    }
    if (lp !== String(state.coverRequestPath).toLowerCase()) { // an outdated cover request
        try { utils.RemovePath(path); } catch (e) {}
        return;
    }
    if (!success) {
        console.log("Bandcamp panel cover download failed:", error_text || path);
        return;
    }
    const img = gdi.Image(path);
    if (img) {
        state.coverImg = img;
        state.currentCoverPath = path;
        state.loadedCoverUrl = state.coverRequestUrl;
        cleanupOldCovers(path);
        window.Repaint();
    }
}

// ===================== Header content & cover =====================

/**
 * What the header shows: the playing track, otherwise the selected release (its current track).
 * @returns {{artist: string, title: string, album: string, releaseArtist: string, coverUrl: string, hasRelease: boolean}}
 */
function getDisplay() {
    const d = {
        artist: state.pageTitle || "Bandcamp",
        title: "",
        album: "",
        releaseArtist: "",
        releaseUrl: "",
        coverUrl: "",
        hasRelease: false
    };
    const p = state.playing;
    const rel = p ? p.rel : getSelectedRelease();
    if (!rel) {
        d.title = state.loadingPage ? "Loading releases..." :
            (state.releases.length ? "Select a release" : "Search for an artist or label, or enter an address");
        return d;
    }

    d.releaseUrl = rel.url;
    d.coverUrl = localCoverPath(rel) || (rel.info && rel.info.artUrl) || rel.artUrl || "";
    d.album = (rel.info && rel.info.title) || rel.title;
    d.releaseArtist = (rel.info && rel.info.artist) || rel.artist;
    d.artist = d.releaseArtist;
    if (rel.info && rel.info.tracks.length) {
        const idx = p ? p.idx : Math.max(0, Math.min(state.cursorTrack, rel.info.tracks.length - 1));
        const t = rel.info.tracks[idx];
        d.artist = t.artist || d.releaseArtist;
        d.title = t.title;
        d.hasRelease = true;
    } else {
        d.title = rel.error ? rel.error : "Loading tracklist...";
        d.hasRelease = !rel.error;
    }
    if (state.pending && !p) d.title = "Downloading...";
    return d;
}

/**
 * Makes sure the header cover is the one of the given URL or file: starts the download when it is an URL that
 * changed, loads it right away when it is a file on disk (the cover saved in the local library).
 * @param {string} url
 */
function ensureCover(url) {
    url = url || "";
    if (url === state.coverUrl) return;
    clearCover();
    state.coverUrl = url;
    if (!url) return;
    if (/^https?:/i.test(url)) {
        requestCoverDownload(url);
    } else {
        try {
            const img = gdi.Image(url);
            if (img) {
                state.coverImg = img;
                state.loadedCoverUrl = url;
            }
        } catch (e) {
            console.log("Bandcamp panel local cover error:", e);
        }
    }
}



// ===================== Colours (from foobar2000's colour settings) =====================
// The panel follows the colours set in Preferences > Display > Default User Interface > Colours and fonts
// (text, background, highlight, selection background). Everything else is derived from those four colours:
// greys are mixes of background and text, tinted fills are mixes of background and the highlight colour.
// The few semantic colours (green = saved / playing, red = remove, orange = Discogs) stay fixed.

let C = {}; // the palette, rebuilt by updateColours()

/**
 * Splits a colour into its red, green and blue parts (0-255).
 * @param {number} c - 0xAARRGGBB (or 0xRRGGBB)
 * @returns {{r: number, g: number, b: number}}
 */
function colourParts(c) {
    const v = Number(c) >>> 0;
    return { r: (v >>> 16) & 255, g: (v >>> 8) & 255, b: v & 255 };
}

/**
 * Opaque colour from its parts.
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {number} 0xFFRRGGBB
 */
function makeColour(r, g, b) {
    const cl = function (x) { return Math.max(0, Math.min(255, Math.round(x))); };
    return 0xFF000000 + ((cl(r) << 16) | (cl(g) << 8) | cl(b));
}

/**
 * Mix of two colours: t = 0 gives a, t = 1 gives b.
 * @param {number} a
 * @param {number} b
 * @param {number} t
 * @returns {number}
 */
function mixColour(a, b, t) {
    const pa = colourParts(a);
    const pb = colourParts(b);
    return makeColour(pa.r + (pb.r - pa.r) * t, pa.g + (pb.g - pa.g) * t, pa.b + (pb.b - pa.b) * t);
}

/**
 * Relative luminance of a colour (0 = black, 1 = white).
 * @param {number} c
 * @returns {number}
 */
function luminance(c) {
    const p = colourParts(c);
    const lin = function (v) {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(p.r) + 0.7152 * lin(p.g) + 0.0722 * lin(p.b);
}

/**
 * Contrast ratio of two colours (1 = identical, 21 = black on white).
 * @param {number} a
 * @param {number} b
 * @returns {number}
 */
function contrastRatio(a, b) {
    const la = luminance(a);
    const lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * "#rrggbb" form of a colour (for SVG).
 * @param {number} c
 * @returns {string}
 */
function themeHex(c) {
    const p = colourParts(c);
    const h = function (v) { return (v < 16 ? "0" : "") + v.toString(16); };
    return "#" + h(p.r) + h(p.g) + h(p.b);
}

/**
 * Reads the four colours from foobar2000: Default UI (text, background, highlight, selection) or, when the
 * panel is hosted in Columns UI, the nearest equivalents. Falls back to a dark scheme when they cannot be read.
 * @returns {{text: number, bg: number, accent: number, sel: number}}
 */
function readThemeColours() {
    const t = { text: 0xFFFFFFFF, bg: 0xFF181818, accent: 0xFF64B5F6, sel: 0xFF2A3644 };
    try {
        if (window.InstanceType === 0 && typeof window.GetColourCUI === "function") { // Columns UI
            t.text = makeColour.apply(null, rgbArray(window.GetColourCUI(0)));
            t.bg = makeColour.apply(null, rgbArray(window.GetColourCUI(3)));
            t.sel = makeColour.apply(null, rgbArray(window.GetColourCUI(4)));
            t.accent = makeColour.apply(null, rgbArray(window.GetColourCUI(6)));
        } else if (typeof window.GetColourDUI === "function") { // Default UI
            t.text = makeColour.apply(null, rgbArray(window.GetColourDUI(0)));
            t.bg = makeColour.apply(null, rgbArray(window.GetColourDUI(1)));
            t.accent = makeColour.apply(null, rgbArray(window.GetColourDUI(2)));
            t.sel = makeColour.apply(null, rgbArray(window.GetColourDUI(3)));
        }
    } catch (e) {
        console.log("Bandcamp panel could not read the foobar2000 colours:", e);
    }
    return t;
}

/**
 * Colour as [r, g, b].
 * @param {number} c
 * @returns {number[]}
 */
function rgbArray(c) {
    const p = colourParts(c);
    return [p.r, p.g, p.b];
}

/**
 * Rebuilds the palette C from foobar2000's colours. Called at start-up and whenever the colours change.
 */
function updateColours() {
    const t = readThemeColours();
    const bg = t.bg;
    const text = t.text;
    const dark = luminance(bg) < 0.4;

    // the highlight colour is used for links, the playing track and bars: it must stand out from the background
    let accent = t.accent;
    if (contrastRatio(accent, bg) < 2.2) accent = dark ? 0xFF64B5F6 : 0xFF1565C0;
    // the text must be readable on the background whatever was configured
    const txt = contrastRatio(text, bg) < 3 ? (dark ? 0xFFFFFFFF : 0xFF000000) : text;

    const m = function (x) { return mixColour(bg, txt, x); };
    const a = function (x) { return mixColour(bg, accent, x); };
    const accentDim = a(0.55);

    C = {
        bg: bg,
        text: txt,
        // neutral fills and lines
        rowAlt: m(0.035),
        ctrlBg: m(0.045),
        ctrlBg2: m(0.055),
        hoverField: m(0.08),
        line: m(0.09),
        border: m(0.15),
        border2: m(0.2),
        border3: m(0.27),
        thumb: m(0.3),
        // text levels
        textStrong: m(0.9),
        textSoft: m(0.8),
        textDim: m(0.52),
        textFaint: m(0.4),
        textMuted: m(0.37),
        // accent and its tinted fills
        accent: accent,
        accentDim: accentDim,
        hoverFill: m(0.1),    // playlist rows under the mouse (neutral: only the playing release is in the accent colour)
        selFill: contrastRatio(t.sel, bg) >= 1.25 ? t.sel : m(0.16),
        dragFill: a(0.3),
        playFill: a(0.1),
        openFill: m(0.065),   // playlist: an expanded release
        headFill: m(0.045),   // playlist: a collapsed release
        playHeadFill: a(0.16), // playlist: the release that is playing
        linkHover: a(0.14),
        // text on a bar filled with the accent colour (section headers of the library)
        onAccent: luminance(accent) > 0.4 ? 0xFF000000 : 0xFFFFFFFF,
        // text on the selection of the URL box
        onUrlSel: luminance(accentDim) > 0.4 ? 0xFF000000 : 0xFFFFFFFF,
        // "good" green for status text drawn on the panel background
        good: dark ? 0xFF81C784 : 0xFF2E7D32,
        busy: dark ? 0xFFFFB74D : 0xFFB26A00, // work in progress
        bad: dark ? 0xFFE57373 : 0xFFC62828   // something failed
    };
    iconCache = {};
    logoCache = {}; // the placeholder logo takes its colour from the palette

    if (DEBUG_LOG) {
        console.log("Bandcamp panel: colours text=" + themeHex(text) + " background=" + themeHex(bg) +
            " highlight=" + themeHex(t.accent) + " selection=" + themeHex(t.sel));
    }
}

/**
 * foobar callback: the colours were changed in the preferences.
 */
function on_colours_changed() {
    updateColours();
    window.Repaint();
}



// ===================== foobar2000 events & UI =====================





/**
 * The releases shown by the grid of the current tab: the catalogue (artist / label tab), the local library or the favorites.
 * @returns {Object[]}
 */
function getTileList() {
    if (state.tab === "fav") return state.favorites;
    return state.tab === "lib" ? state.library : state.releases;
}

/**
 * First visible row of the grid of the current tab.
 * @returns {number}
 */
function getGridScroll() {
    if (state.tab === "fav") return state.favScroll;
    return state.tab === "lib" ? state.libScroll : state.gridScroll;
}

/**
 * Sets the first visible row of the grid of the current tab.
 * @param {number} v
 */
function setGridScroll(v) {
    if (state.tab === "fav") state.favScroll = v;
    else if (state.tab === "lib") state.libScroll = v;
    else state.gridScroll = v;
}

/**
 * The rows of the Playlist tab. Types: "head" (a release: entry, ei), "track" (entry, ei, idx = track index in
 * the release, pos = position in the playlist order), "note" (an expanded release whose tracklist is loading
 * or failed).
 * @returns {Object[]}
 */
function buildRows() {
    const rows = [];
    for (let ei = 0; ei < state.queue.length; ei++) {
        const q = state.queue[ei];
        rows.push({ type: "head", entry: q, ei: ei });
        if (!q.expanded) continue;
        if (q.rel.info) {
            const ord = entryOrder(q);
            for (let p = 0; p < ord.length; p++) {
                rows.push({ type: "track", entry: q, ei: ei, idx: ord[p], pos: p });
            }
        } else {
            rows.push({ type: "note", entry: q, ei: ei });
        }
    }
    return rows;
}

/**
 * Height of a row of the Playlist tab: the row of a release is bigger than the others.
 * @param {Object} row - from buildRows()
 * @returns {number}
 */
function rowHeight(row) {
    return row.type === "head" ? HEAD_ROW_H : TRACK_ROW_H;
}

/**
 * Total height of the rows from index `from` up to (not including) index `to`.
 * @param {Object[]} rows - from buildRows()
 * @param {number} from
 * @param {number} to
 * @returns {number}
 */
function rowsHeight(rows, from, to) {
    let h = 0;
    for (let i = from; i < to; i++) h += rowHeight(rows[i]);
    return h;
}

/**
 * Highest valid scroll offset of the playlist: the first row from which all the rows to the end fit in the view.
 * @param {Object[]} [rows] - from buildRows()
 * @returns {number}
 */
function getMaxScrollOffset(rows) {
    rows = rows || buildRows();
    let off = rows.length;
    let h = 0;
    while (off > 0 && h + rowHeight(rows[off - 1]) <= listRect.h) {
        off--;
        h += rowHeight(rows[off]);
    }
    return Math.max(0, Math.min(off, rows.length - 1));
}

/**
 * Keeps state.scrollOffset (index of the first row shown) within [0, max].
 * @param {Object[]} [rows] - from buildRows()
 */
function clampScrollOffset(rows) {
    const maxOff = getMaxScrollOffset(rows);
    if (state.scrollOffset > maxOff) state.scrollOffset = maxOff;
    if (state.scrollOffset < 0) state.scrollOffset = 0;
}

/**
 * foobar callback: a new item started. Finds out which of our tracks it is and prefetches the next one.
 */
function on_playback_new_track() {
    syncPlaying();
    const sk = state.seekOnStart;
    state.seekOnStart = null;
    if (sk && state.playing && state.playing.rel.url === sk.url && state.playing.idx === sk.idx && sk.time > 1) {
        window.SetTimeout(function () { // Resume: go back to where playback was
            try {
                fb.PlaybackTime = sk.time;
            } catch (e) {
                console.log("Bandcamp panel resume seek error:", e);
            }
        }, 300);
        updateResume(sk.time);
    } else {
        updateResume(0);
    }
    saveConfig();
    autoExpandCollapse();
    sweepPurgeList(); // files of the previous artist that were still playing
    logNowPlaying();
    prefetchNext();
    window.Repaint();
}

/**
 * foobar callback: playback stopped (ignored when reason == 2, i.e. starting another track).
 * @param {number} reason
 */
function on_playback_stop(reason) {
    if (reason !== 2) {
        const last = state.playing;
        state.playing = null;
        if (reason === 1 && last && !getNextTrack(last.rel, last.idx, last.entry)) { // the last release finished: collapse it
            const q = liveEntry(last.rel, last.entry);
            if (q) q.expanded = false;
            state.lastPlayingEntry = null;
            clampScrollOffset();
            state.resume = null; // nothing left to resume
            saveConfig();
        } else if (reason === 0) {
            state.lastPlayingEntry = null; // stopped by the user: the next play counts as a new start
            saveConfig(); // keeps the resume point
        }
        sweepPurgeList();
        window.Repaint();
        continueAfterEnd(reason, last);
    }
}

let resumeTick = 0;

/**
 * Remembers where playback is (release, track, time), for the Resume button after a restart.
 * @param {number} time - seconds into the track
 */
function updateResume(time) {
    const p = state.playing;
    if (!p) return;
    const r = p.rel;
    const t = r.info && r.info.tracks[p.idx];
    state.resume = {
        url: r.url, copy: Math.max(0, queueCopies(r.url).indexOf(liveEntry(r, p.entry))), idx: p.idx, time: Math.max(0, Math.floor(time || 0)),
        title: r.title || "", artist: r.artist || (r.info && r.info.artist) || "", artUrl: r.artUrl || "",
        type: r.type || "album", track: t ? t.title : ""
    };
}

/**
 * foobar callback, every second while playing: updates the resume point (written to disk every 10 s).
 * @param {number} time
 */
function on_playback_time(time) {
    if (!state.playing) return;
    updateResume(time);
    if (++resumeTick >= 10) {
        resumeTick = 0;
        saveConfig();
    }
}

/**
 * foobar callback: the user moved in the track.
 * @param {number} time
 */
function on_playback_seek(time) {
    if (state.playing) updateResume(time);
}

/**
 * The playlist entries of the release with this URL, in playlist order.
 * @param {string} url
 * @returns {Object[]}
 */
function queueCopies(url) {
    return allEntries().filter(function (q) { return q.rel.url === url; });
}

/**
 * The playlist entry of the resume point (the first one of its release if that copy is gone), or null.
 * @returns {Object|null}
 */
function resumeEntry() {
    const copies = queueCopies(state.resume.url);
    return copies[state.resume.copy] || copies[0] || null;
}

/**
 * The release of the resume point: the one already known (playlist, library, catalogue) or a new one.
 * @returns {Object|null}
 */
function resumeRelease() {
    const r = state.resume;
    if (!r) return null;
    const q = findAnywhere(r.url);
    if (q) return q.rel;
    const lib = libFind(r.url);
    if (lib) return lib;
    for (let i = 0; i < state.releases.length; i++) {
        if (state.releases[i].url === r.url) return state.releases[i];
    }
    return { url: r.url, title: r.title, artist: r.artist, type: r.type, artUrl: r.artUrl, info: null, loading: false, error: "" };
}

/**
 * At start-up: the header shows the track that can be resumed, and its release is expanded in the playlist.
 */
function prepareResume() {
    if (!state.resume || state.playing) return;
    const rel = resumeRelease();
    const q = resumeEntry();
    if (q) q.expanded = true;
    state.selRel = rel;
    state.cursorTrack = state.resume.idx;
    fetchRelease(rel);
}

/**
 * The Resume button: plays the remembered track (adding its release to the playlist if it is not there any
 * more) and goes back to the remembered time.
 */
function resumePlayback() {
    const r = state.resume;
    if (!r) return;
    let rel = resumeRelease();
    if (!findAnywhere(rel.url)) addToQueue(rel);
    const q = resumeEntry();
    showList(listOf(q));
    rel = q.rel;
    showStatusNotice("Resuming " + (r.track || rel.title) + " at " + formatDuration(r.time));
    whenLoaded(rel, function () {
        if (!rel.info || !rel.info.tracks[r.idx]) {
            showStatusNotice("Couldn't resume: " + (rel.error || "the track is not on this release any more"));
            return;
        }
        q.expanded = true;
        state.seekOnStart = { url: rel.url, idx: r.idx, time: r.time };
        playTrack(rel, r.idx, q);
    });
}

/**
 * Scrolls the grid by one row or the playlist by about SCROLL_STEP_PX (whole rows).
 * @param {number} step - positive: up, negative: down
 */
function on_mouse_wheel(step) {
    hideTip();
    if (isGridTab()) {
        if (!gridInfo) return;
        const maxG = Math.max(0, gridInfo.maxScroll);
        const prevG = getGridScroll();
        setGridScroll(step > 0 ? Math.max(0, prevG - 1) : Math.min(maxG, prevG + 1));
        if (getGridScroll() !== prevG) {
            state.hoveredTarget = null;
            window.Repaint();
        }
        return;
    }
    const rows = buildRows();
    const maxOff = getMaxScrollOffset(rows);
    if (maxOff <= 0) return;

    const prev = state.scrollOffset;
    let off = prev;
    let moved = 0;
    if (step > 0) {
        while (off > 0 && (moved === 0 || moved + rowHeight(rows[off - 1]) <= SCROLL_STEP_PX)) moved += rowHeight(rows[--off]);
    } else if (step < 0) {
        while (off < maxOff && (moved === 0 || moved + rowHeight(rows[off]) <= SCROLL_STEP_PX)) moved += rowHeight(rows[off++]);
    }
    state.scrollOffset = off;

    if (state.scrollOffset !== prev) {
        state.hoveredTarget = null;
        window.Repaint();
    }
}

/**
 * Tracks which clickable element is hovered and repaints when it changes.
 * @param {number} x
 * @param {number} y
 */
function on_mouse_move(x, y, mask) {
    if (state.urlDragging) {
        urlDragTo(x);
        return;
    }
    if (state.sbDrag) {
        if (mask !== undefined && !(mask & 1)) { // the button was released outside the panel
            state.sbDrag = null;
            window.Repaint();
        } else {
            scrollBarDragTo(y);
            return;
        }
    }
    if (state.dragCand && state.tab === "playlist") {
        if (mask !== undefined && !(mask & 1)) { // the button was released outside the panel
            state.dragCand = null;
            state.drag = null;
        } else {
            if (!state.drag && Math.abs(x - state.dragCand.x) + Math.abs(y - state.dragCand.y) > 6) {
                state.drag = { src: state.dragCand, before: null };
            }
            if (state.drag) {
                updateDrag(x, y);
                return;
            }
        }
    }
    urlUpdateCursor(x, y);

    const hit = findHitTarget(x, y);
    const nextKey = hit ? hit.key : null;
    const prevKey = state.hoveredTarget ? state.hoveredTarget.key : null;

    if (nextKey !== prevKey) {
        state.hoveredTarget = hit;
        window.Repaint();
    }
    updateTip(x, y);
}

/**
 * Clears the hover state when the mouse leaves the panel.
 */
function on_mouse_leave() {
    hideTip();
    if (state.drag || state.dragCand) { // leaving the panel cancels a drag
        state.drag = null;
        state.dragCand = null;
        window.Repaint();
    }
    if (state.urlIbeam) {
        state.urlIbeam = false;
        try {
            window.SetCursor(32512);
        } catch (e) {}
    }
    if (state.hoveredTarget !== null) {
        state.hoveredTarget = null;
        window.Repaint();
    }
}

/**
 * Handles left clicks: the end of a drag, tabs, the header buttons (Bandcamp page, Discogs), Settings, the
 * library folder button, Bandcamp link, GO, a release of the grid (shows it in
 * the header), the "Save offline" button and the
 * clickable header fields (copy). The rows of the playlist react to a double click (on_mouse_lbtn_dblclk).
 * @param {number} x
 * @param {number} y
 */
function on_mouse_lbtn_up(x, y, mask) {
    if (histRect.visible && urlListShown() && pointInRect(x, y, histRect)) {
        const h = findHitTarget(x, y);
        if (h && (h.type === "history" || h.type === "search")) pickUrlListRow(h.index);
        else if (h && h.type === "historydel") removeUrlHistory(h.index);
        return;
    }
    if (Date.now() - listPickedAt < 400) return; // second click of a double click on a row of that list, which is gone now
    if (state.urlDragging) { // end of a drag selection started in the URL box
        state.urlDragging = false;
        return;
    }
    if (state.sbDrag) { // end of a drag of the scrollbar
        state.sbDrag = null;
        window.Repaint();
        return;
    }
    state.dragCand = null;
    if (state.drag) { // end of a drag and drop in the playlist
        const d = state.drag;
        state.drag = null;
        if (d.overList) moveToList([d.src.entry], d.overList);
        else applyDrop(d);
        window.Repaint();
        return;
    }
    if (urlRect.visible && pointInRect(x, y, urlRect)) {
        return; // handled by on_mouse_lbtn_down / on_mouse_lbtn_dblclk
    }
    if (state.urlFocused) {
        state.urlFocused = false;
        window.Repaint();
    }

    if (sortBtnRect.visible && pointInRect(x, y, sortBtnRect)) {
        openSortMenu(sortBtnRect.x, sortBtnRect.y + sortBtnRect.h);
        return;
    }

    if (filterRect.visible && pointInRect(x, y, filterRect)) return; // handled on button down

    if (resumeBtnRect.visible && pointInRect(x, y, resumeBtnRect)) {
        resumePlayback();
        return;
    }

    for (let i = 0; i < tabRects.length; i++) {
        if (pointInRect(x, y, tabRects[i])) {
            if (state.tab !== tabRects[i].id) clearGridSelection();
            state.tab = tabRects[i].id;
            state.hoveredTarget = null;
            window.Repaint();
            return;
        }
    }

    if (bcBtnRect.visible && pointInRect(x, y, bcBtnRect)) {
        const url = getDisplay().releaseUrl;
        try {
            if (url) utils.Run(url);
        } catch (e) {
            console.log("Failed to open the release page:", e);
            showStatusNotice("Couldn't open the Bandcamp page");
        }
        return;
    }

    if (newsBtnRect.visible && pointInRect(x, y, newsBtnRect)) {
        openNewsMenu(newsBtnRect.x, newsBtnRect.y + newsBtnRect.h);
        return;
    }

    if (checkBtnRect.visible && pointInRect(x, y, checkBtnRect)) {
        checkFavoritesNow(state.favorites);
        return;
    }

    if (openFolderRect.visible && pointInRect(x, y, openFolderRect)) {
        openFolder(MUSIC_DIR);
        return;
    }

    if (settingsBtnRect.visible && pointInRect(x, y, settingsBtnRect)) {
        openSettingsMenu(x, y);
        return;
    }

    if (discogsBtnRect.visible && pointInRect(x, y, discogsBtnRect)) {
        const d = getDisplay();
        openDiscogsSearch({ artist: d.releaseArtist, title: "", album: d.album });
        return;
    }

    if (mbBtnRect.visible && pointInRect(x, y, mbBtnRect)) {
        const d = getDisplay();
        openMusicBrainzSearch({ artist: d.releaseArtist, album: d.album });
        return;
    }

    if (linkBtnRect.visible && pointInRect(x, y, linkBtnRect)) {
        try {
            utils.Run(state.baseUrl);
        } catch (e) {
            console.log("Failed to open Bandcamp URL:", e);
            showStatusNotice("Couldn't open Bandcamp");
        }
        return;
    }

    if (favBtnRect.visible && pointInRect(x, y, favBtnRect)) {
        toggleFavorite();
        return;
    }

    if (goBtnRect.visible && pointInRect(x, y, goBtnRect)) {
        submitUrlBox();
        return;
    }

    const hit = findHitTarget(x, y);
    if (hit && (hit.type === "undo" || hit.type === "undobar")) {
        if (hit.type === "undo") undoLast();
        return;
    }
    // a click in a grid beside the releases (empty space, header image, section bars) clears the highlight
    if (state.gridSelList.length > 0 && isGridTab() && pointInRect(x, y, listRect) &&
        (!hit || (hit.type !== "tile" && hit.type !== "tileremove" && hit.type !== "index"))) {
        clearGridSelection();
        window.Repaint();
    }
    if (!hit) return;

    if (hit.type === "tile") {
        const mk = modifierKeys(mask);
        if (state.tab === "fav") { // a favorite: a click shows its releases, Ctrl / Shift + click selects
            if (mk.shift || mk.ctrl) {
                gridClickSelect(hit.rel, mk.shift, mk.ctrl);
                window.Repaint();
            } else {
                openFavorite(hit.rel);
            }
            return;
        }
        gridClickSelect(hit.rel, mk.shift, mk.ctrl);
        selectRelease(hit.rel);
    } else if (hit.type === "retrytrack") {
        retryTrack(hit.rel, hit.idx, hit.entry);
    } else if (hit.type === "retryrelease") {
        hit.rel.error = "";
        fetchRelease(hit.rel);
        window.Repaint();
    } else if (hit.type === "index") {
        jumpToSection(hit.section);
    } else if (hit.type === "tileremove") {
        if (state.tab === "fav") removeFavorites([hit.rel]);
        else removeFromLibrary([hit.rel]);
    } else if (hit.type === "list") {
        showList(hit.list);
    } else if (hit.type === "foldall") {
        setAllExpanded(!state.queue.some(function (q) { return q.expanded; }));
    } else if (hit.type === "listall") {
        openListsMenu(hit.rect.x, hit.rect.y + hit.rect.h);
    } else if (hit.type === "listnew") {
        const list = askNewList();
        if (list) {
            showList(list);
            showStatusNotice("New playlist: " + list.name);
        }
    } else if (hit.type === "bandcamp") {
        openReleasePage(hit.rel);
    } else if (hit.type === "save") {
        if (saveButtonState(hit.rel).state === "retry") retrySave(libFind(hit.rel.url));
        else saveToLibrary(hit.rel);
    } else if (hit.value) {
        showCopiedNotice(hit.label, hit.value);
    }
}

/**
 * Duration shown on the row of a release: the total of its tracks that are still in the playlist.
 * @param {Object} q - playlist entry
 * @returns {string} "..." while the tracklist is loading, "n/a" when it could not be loaded
 */
function releaseDurationText(q) {
    if (q.rel.info) return formatDuration(entryDuration(q));
    return q.rel.error ? "n/a" : "...";
}

/**
 * Draws the Playlist tab: one row per release (artwork, title, artist, date and label, link to its Bandcamp page,
 * "Save offline" icon, total duration; double click to expand or collapse) and below an expanded release its tracks (double click to play). The selected row is
 * highlighted, the row being dragged is marked and a line shows where it would be dropped. The last row is drawn as far
 * as it is visible. Also records the rows
 * drawn (playlistLayout) for drag and drop.
 * @param {GdiGraphics} gr
 * @param {Object[]} rows - from buildRows()
 * @param {number} pad
 * @param {number} listY
 * @param {number} listW
 * @param {number} availH - height of the view
 * @param {string|null} hoveredKey
 */
function drawTrackRows(gr, rows, pad, listY, listW, availH, hoveredKey) {
    playlistLayout = { items: [], endY: listY, atEnd: false, contentW: listW };
    if (rows.length === 0) {
        drawEmptyMessage(gr, "The playlist is empty. On an artist or label page, middle-click a release, or right-click it, to send it here.",
            pad, listY, listW, listRect.h);
        return;
    }
    const startIdx = state.scrollOffset;
    let endIdx = startIdx; // end of the rows that fit entirely
    let viewH = 0;
    while (endIdx < rows.length && viewH + rowHeight(rows[endIdx]) <= availH) viewH += rowHeight(rows[endIdx++]);
    const drawEnd = endIdx < rows.length && viewH < availH ? endIdx + 1 : endIdx; // with the one cut by the bottom of the view
    if (drawEnd === startIdx) return;

    const hasScrollbar = startIdx > 0 || endIdx < rows.length;
    const sbW = hasScrollbar ? 8 : 0;
    const contentW = hasScrollbar ? Math.max(40, listW - sbW - 4) : listW;
    const dragSrc = state.drag ? state.drag.src : null;
    const playingEntry = state.playing ? liveEntry(state.playing.rel, state.playing.entry) : null;
    playlistLayout.contentW = contentW;
    playlistLayout.atEnd = endIdx >= rows.length;
    playlistLayout.endY = listY + viewH;

    // the column of the release durations is as wide as the longest one, so that the icons line up beside it; a very
    // narrow panel has no room for it
    const longestDur = state.queue.reduce(function (longest, q) {
        const t = releaseDurationText(q);
        return t.length > longest.length ? t : longest;
    }, "");
    const durW = contentW >= 320 ? measureTextWidth(gr, longestDur, fontRelMeta) + 4 : 0;

    let nextY = listY;
    for (let idx = startIdx; idx < drawEnd; idx++) {
        const row = rows[idx];
        const rowH = rowHeight(row);
        const q = row.entry;
        const rel = q.rel;
        const ry = nextY;
        nextY += rowH;
        const rowRect = { x: pad, y: ry, w: contentW, h: rowH };
        const rightEdge = rowRect.x + rowRect.w - 4;
        const numX = rowRect.x + 4 + THUMB_SIZE + 8; // column right of the artwork
        const numW = 40;
        playlistLayout.items.push({ row: row, y: ry, h: rowH });

        const isSel = (row.type === "head" || row.type === "track") && isRowSelected(q, row.type === "head" ? null : row.idx);
        const isSrc = !!(dragSrc && dragSrc.entry === q &&
            ((row.type === "head" && dragSrc.type === "head") || (row.type === "track" && dragSrc.type === "track" && dragSrc.idx === row.idx)));

        if (row.type === "head") {
            const key = "head:" + row.ei;
            const isHov = (hoveredKey === key);
            const isOpen = !!q.expanded;
            const isPlayingRel = playingEntry === q;

            // on the right: link to the Bandcamp page, "Save offline" icon, duration (the hit targets of the two icons
            // come before the one of the row, so they win over it)
            const btnH = 26;
            const btnY = ry + Math.floor((rowH - btnH) / 2);
            const sb = saveButtonState(rel);
            const saveRect = { x: rightEdge - durW - 8 - btnH, y: btnY, w: btnH, h: btnH };
            const saveKey = "save:" + row.ei;
            const isSaveHov = (hoveredKey === saveKey);
            const bcRect = { x: saveRect.x - 4 - btnH, y: btnY, w: btnH, h: btnH };
            const bcKey = "bandcamp:" + row.ei;
            hitTargets.push({ rect: bcRect, type: "bandcamp", key: bcKey, entry: q, rel: rel, label: "Bandcamp" });
            hitTargets.push({ rect: saveRect, type: "save", key: saveKey, entry: q, rel: rel, label: "Save" });
            hitTargets.push({ rect: rowRect, type: "head", key: key, entry: q, ei: row.ei, rel: rel, label: "Release" });

            gr.FillSolidRect(
                rowRect.x, ry, rowRect.w, rowRect.h,
                isSrc ? C.dragFill : (isSel ? C.selFill : (isPlayingRel ? C.playHeadFill : (isHov ? C.hoverFill : (isOpen ? C.openFill : C.headFill))))
            );
            gr.FillSolidRect(rowRect.x, ry + rowH - 1, rowRect.w, 1, C.bg); // separates the releases
            if (isPlayingRel) gr.FillSolidRect(rowRect.x, ry, 2, rowRect.h, C.accent);

            const thumb = thumbFor(rel);
            const thumbRect = { x: rowRect.x + 4, y: ry + Math.floor((rowH - THUMB_SIZE) / 2), w: THUMB_SIZE, h: THUMB_SIZE };
            if (thumb) {
                gr.DrawImage(thumb, thumbRect.x, thumbRect.y, thumbRect.w, thumbRect.h, 0, 0, thumb.Width, thumb.Height);
            } else {
                const logo = getLogoImage(THUMB_SIZE);
                if (logo) gr.DrawImage(logo, thumbRect.x, thumbRect.y, thumbRect.w, thumbRect.h, 0, 0, logo.Width, logo.Height);
            }

            // total duration of the tracks that are still in the playlist (releases added in bulk load their
            // tracklist once their row is shown)
            if (!rel.info && !rel.loading && !rel.error) queueFetch(rel);
            completeDetails(rel);
            if (durW > 0) gr.GdiDrawText(releaseDurationText(q), fontRelMeta, C.textDim, rightEdge - durW, ry, durW, rowH, FLAGS_RIGHT);

            // the colour of the icon tells the state, its tooltip has the text ("Save offline", "Saved"...);
            // while saving, the progress ("Saving 3/9") is written below the icon instead
            const saveCol = sb.state === "retry" ? C.bad : (sb.state === "saving" ? C.busy : (sb.state === "saved" ? C.good : C.textDim));
            const canClick = sb.state === "save" || sb.state === "retry";
            drawIcon(gr, sb.state === "saved" ? "downloaded" : "download", saveRect.x + 3, saveRect.y + 3, btnH - 6, isSaveHov && canClick ? C.textStrong : saveCol);
            if (sb.state === "saving") {
                const progW = measureTextWidth(gr, sb.text, fontNotice) + 2;
                const progX = Math.min(saveRect.x + Math.floor((btnH - progW) / 2), rightEdge - progW);
                gr.GdiDrawText(sb.text, fontNotice, saveCol, progX, saveRect.y + btnH, progW, 16, FLAGS_BTN);
            }
            drawIcon(gr, "bandcamp", bcRect.x + 3, bcRect.y + 3, btnH - 6, hoveredKey === bcKey ? C.accent : C.textDim);

            // expand / collapse arrow, then the title, the artist, and the date and label below each other
            drawIcon(gr, isOpen ? "down" : "play", numX, ry + Math.floor((rowH - 10) / 2), 10, C.textDim);
            const textX = numX + 20;
            const textW = Math.max(10, bcRect.x - 10 - textX);
            const lines = [
                { text: rel.title, font: fontRelTitle, h: 24, col: isPlayingRel ? C.accent : (isHov ? C.textStrong : C.text) },
                { text: rel.artist, font: fontRelArtist, h: 20, col: C.textSoft },
                { text: [relDateText(rel), rel.info && rel.info.label].filter(Boolean).join("  \u00B7  "), font: fontRelMeta, h: 18, col: C.textDim }
            ].filter(function (l) { return !!l.text; });
            let lineY = ry + Math.floor((rowH - lines.reduce(function (sum, l) { return sum + l.h; }, 0)) / 2);
            let cut = false;
            for (let i = 0; i < lines.length; i++) {
                const l = lines[i];
                gr.GdiDrawText(l.text, l.font, l.col, textX, lineY, textW, l.h, FLAGS_LEFT_ELLIPSIS);
                if (measureTextWidth(gr, l.text, l.font) > textW) cut = true;
                lineY += l.h;
            }
            if (cut) addTip({ x: textX, y: ry, w: textW, h: rowH }, lines.map(function (l) { return l.text; }));
            addTip(bcRect, ["Open on Bandcamp"]);
            if (sb.state !== "saving") addTip(saveRect, [sb.text]);
            continue;
        }

        if (row.type === "note") {
            const noteKey = "retryrel:" + row.ei;
            const isNoteHov = !!rel.error && hoveredKey === noteKey;
            if (rel.error) hitTargets.push({ rect: rowRect, type: "retryrelease", key: noteKey, rel: rel, label: "Retry" });
            gr.FillSolidRect(rowRect.x, ry, rowRect.w, rowRect.h, isNoteHov ? C.hoverFill : (idx % 2 === 0 ? C.rowAlt : C.bg));
            gr.GdiDrawText(rel.error ? rel.error + "  \u00B7  click to retry" : "Loading tracklist...", fontHistSub,
                rel.error ? 0xFFE57373 : C.textMuted, numX, ry, rowRect.w - (numX - rowRect.x) - 8, TRACK_ROW_H, FLAGS_LEFT_ELLIPSIS);
            continue;
        }

        // a track of an expanded release
        const item = rel.info.tracks[row.idx];
        const playable = trackPlayable(rel, row.idx);
        const rowKey = "track:" + row.ei + ":" + row.idx;
        const isHov = (hoveredKey === rowKey);
        const isCur = playingEntry === q && state.playing.idx === row.idx;
        hitTargets.push({ rect: rowRect, type: "track", key: rowKey, entry: q, idx: row.idx, pos: row.pos, label: "Track" });

        gr.FillSolidRect(
            rowRect.x, rowRect.y, rowRect.w, rowRect.h,
            isSrc ? C.dragFill : (isSel ? C.selFill : (isCur ? C.playFill : (isHov ? C.hoverFill : (idx % 2 === 0 ? C.rowAlt : C.bg))))
        );
        if (isCur) {
            gr.FillSolidRect(rowRect.x, rowRect.y, 2, rowRect.h, C.accent);
        }

        // track number (a play marker on the playing track)
        if (isCur) {
            drawIcon(gr, "play", numX, ry + Math.floor((TRACK_ROW_H - 12) / 2), 12, C.accent);
        } else {
            gr.GdiDrawText(item.num < 10 ? "0" + item.num : String(item.num), fontHistSub, C.textFaint,
                numX, ry, numW, TRACK_ROW_H, FLAGS_LEFT_ELLIPSIS);
        }

        // duration on the right ("n/a" when Bandcamp offers no stream; "failed - retry" when the download failed or
        // the file of a saved release is missing)
        const canRetry = !!(rel.failed && rel.failed[row.idx]) || (!playable && isSaved(rel) && !item.file);
        let trackDurW = 48;
        if (canRetry) {
            trackDurW = 92;
            const rk = "retrytrack:" + row.ei + ":" + row.idx;
            const rr = { x: rightEdge - trackDurW, y: ry + Math.floor((TRACK_ROW_H - 20) / 2), w: trackDurW, h: 20 };
            hitTargets.unshift({ rect: rr, type: "retrytrack", key: rk, entry: q, rel: rel, idx: row.idx, label: "Retry" }); // wins over the row
            const rh = hoveredKey === rk;
            gr.FillSolidRect(rr.x, rr.y, rr.w, rr.h, rh ? 0xFF4A2A2A : 0xFF3A2222);
            gr.DrawRect(rr.x, rr.y, rr.w, rr.h, 1, 0xFFB3343F);
            gr.GdiDrawText("failed \u00B7 retry", fontDiscogsBtn, rh ? 0xFFFFFFFF : 0xFFE57373, rr.x, rr.y, rr.w, rr.h, FLAGS_BTN);
        } else {
            gr.GdiDrawText(
                playable ? formatDuration(item.duration) : "n/a",
                fontHistSub,
                C.textFaint,
                rightEdge - trackDurW, ry, trackDurW, TRACK_ROW_H,
                FLAGS_RIGHT
            );
        }

        const textRight = rightEdge - trackDurW - 6;
        let cursorX = numX + numW + 4;
        const titleCol = !playable ? C.textMuted : (isCur ? C.accent : C.textStrong);

        // title + " - artist" (only when the track artist differs from the release artist)
        if (cursorX < textRight - 8) {
            const titleTextW = measureTextWidth(gr, item.title, fontHistMain);
            const showArtist = !!item.artist && item.artist !== (rel.info.artist || "");
            const sepText = " - ";
            const sepW = showArtist ? measureTextWidth(gr, sepText, fontHistSub) : 0;
            const reserveForArtist = showArtist ? (sepW + Math.min(60, measureTextWidth(gr, item.artist, fontHistSub))) : 0;
            const availTitleW = Math.max(12, textRight - cursorX - reserveForArtist);
            const drawTitleW = Math.min(titleTextW, availTitleW);

            gr.GdiDrawText(item.title, fontHistMain, titleCol, cursorX, ry, drawTitleW, TRACK_ROW_H, FLAGS_LEFT_ELLIPSIS);
            cursorX += drawTitleW;

            if (showArtist && cursorX + sepW < textRight - 6) {
                gr.GdiDrawText(sepText, fontHistSub, C.textFaint, cursorX, ry, sepW, TRACK_ROW_H, FLAGS_LEFT_ELLIPSIS);
                cursorX += sepW;
                const drawArtistW = Math.min(measureTextWidth(gr, item.artist, fontHistSub), Math.max(10, textRight - cursorX));
                gr.GdiDrawText(item.artist, fontHistSub, !playable ? C.textMuted : C.textDim, cursorX, ry, drawArtistW, TRACK_ROW_H, FLAGS_LEFT_ELLIPSIS);
            }
            const textLeft = numX + numW + 4;
            if (titleTextW + (showArtist ? sepW + measureTextWidth(gr, item.artist, fontHistSub) : 0) > textRight - textLeft) {
                addTip({ x: textLeft, y: ry, w: Math.max(10, textRight - textLeft), h: TRACK_ROW_H }, showArtist ? [item.title, item.artist] : [item.title]);
            }
        }
    }

    // where the dragged row would land
    const dropY = dropIndicatorY();
    if (dropY !== null) {
        gr.FillSolidRect(pad, dropY - 1, contentW, 2, C.accent);
    }

    if (nextY > listY + availH) { // GDI has no clipping: the last row was drawn whole, what is below the view is erased
        const bottom = listY + availH;
        gr.FillSolidRect(pad, bottom, contentW, nextY - bottom + 1, C.bg);
        hitTargets = cutTargets(hitTargets, bottom);
        tipTargets = cutTargets(tipTargets, bottom);
    }

    if (hasScrollbar) {
        drawScrollBar(gr, { x: pad + listW - sbW, y: listY, w: sbW, h: availH }, viewH, rowsHeight(rows, 0, rows.length),
            startIdx, getMaxScrollOffset(rows),
            function (idx) { return rowsHeight(rows, 0, idx); },
            function (idx) { state.scrollOffset = idx; }, hoveredKey);
    }
}

/**
 * Limits targets (hitTargets, tipTargets) to what is above the bottom of the view.
 * @param {Object[]} targets - objects with a rect
 * @param {number} bottom
 * @returns {Object[]}
 */
function cutTargets(targets, bottom) {
    return targets.filter(function (t) { return t.rect.y < bottom; }).map(function (t) {
        const r = t.rect;
        if (r.y + r.h > bottom) t.rect = { x: r.x, y: r.y, w: r.w, h: bottom - r.y };
        return t;
    });
}

/**
 * Draws a filled frame (top, left and right edges, and the bottom edge only when the whole frame is visible),
 * so that the frame of a partly visible tile is not closed at the cut.
 * @param {GdiGraphics} gr
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h - visible height
 * @param {number} t - line thickness
 * @param {number} col
 * @param {boolean} closed - draw the bottom edge
 */
function drawFrame(gr, x, y, w, h, t, col, closed) {
    if (h <= 0) return;
    gr.FillSolidRect(x, y, w, Math.min(t, h), col);
    gr.FillSolidRect(x, y, t, h, col);
    gr.FillSolidRect(x + w - t, y, t, h, col);
    if (closed) gr.FillSolidRect(x, y + h - t, w, t, col);
}

/**
 * Draws one release tile of a grid: cover (or placeholder), selection / hover frame, playing arrow, the
 * "in the playlist" check, in the Local Library the red remove button and the saving progress, then title and
 * artist. A tile that does not fit in the view is drawn as far as it is visible (the top of the artwork, then
 * the text if there is room). Registers the hit targets (the remove button first, so it wins over the tile).
 * @param {GdiGraphics} gr
 * @param {Object} rel
 * @param {number} e - index of the release in the list shown
 * @param {number} cx - left of the tile cell
 * @param {number} cy - top of the tile
 * @param {number} cellW
 * @param {number} coverS - side of the square cover
 * @param {number} textH - height of the text below the cover
 * @param {number} thumbSize
 * @param {boolean} isLib - tile of the Local Library or of the Favorites (with a remove button)
 * @param {boolean} showArtist - second text line with the artist
 * @param {Object} queued - url -> true for releases that are in the playlist
 * @param {string|null} hoveredKey
 * @param {number} clipH - height of the view from the top of the tile down
 */
function drawReleaseTile(gr, rel, e, cx, cy, cellW, coverS, textH, thumbSize, isLib, showArtist, queued, hoveredKey, clipH) {
    const coverX = cx + Math.floor((cellW - coverS) / 2);
    const key = "tile:" + e;
    const isHov = (hoveredKey === key);
    const isSel = isGridSelected(rel);
    const isPlaying = !!(state.playing && state.playing.rel.url === rel.url);
    const vis = Math.min(coverS + textH, clipH);   // visible height of the whole tile
    const coverVis = Math.min(coverS, vis);        // visible height of the cover
    const whole = coverVis >= coverS;

    const rmRect = { x: coverX + coverS - 18, y: cy, w: 18, h: Math.min(18, coverVis) };
    const rmKey = "tilerm:" + e;
    if (isLib) hitTargets.push({ rect: rmRect, type: "tileremove", key: rmKey, relIdx: e, rel: rel, label: "Remove" });
    hitTargets.push({ rect: { x: cx, y: cy, w: cellW, h: vis }, type: "tile", key: key, relIdx: e, rel: rel, label: "Release" });

    const thumb = thumbFor(rel, thumbSize);
    if (thumb) { // the top part of the artwork when the tile is cut by the bottom of the view
        gr.DrawImage(thumb, coverX, cy, coverS, coverVis, 0, 0, thumb.Width, thumb.Height * coverVis / coverS);
    } else {
        gr.FillSolidRect(coverX, cy, coverS, coverVis, C.rowAlt);
        if (whole) {
            const ls = Math.floor(coverS / 2);
            drawLogo(gr, coverX + Math.floor((coverS - ls) / 2), cy + Math.floor((coverS - ls) / 2), ls);
        }
    }
    if (isSel) drawFrame(gr, coverX, cy, coverS, coverVis, 1, C.accentDim, whole);
    if (isHov) drawFrame(gr, coverX + 1, cy + 1, coverS - 2, whole ? coverS - 2 : Math.max(0, coverVis - 1), 2, C.accent, whole);
    if (isPlaying) {
        gr.FillSolidRect(coverX, cy, 18, Math.min(18, coverVis), 0xFF2E6F40);
        if (coverVis >= 18) drawIcon(gr, "play", coverX + 4, cy + 4, 10, 0xFFFFFFFF);
    }
    // "2 new" on a favorite, "new" on a release of a favorite's page
    const nNew = rel.fresh ? rel.fresh.length : 0;
    const newLabel = nNew > 0 ? (nNew > 99 ? "99+" : nNew) + " new" : (state.tab === "all" && state.newUrls[rel.url] ? "new" : "");
    if (newLabel) {
        const nx = coverX + (isPlaying ? 20 : 0);
        const nw = measureTextWidth(gr, newLabel, fontBtn) + 10;
        gr.FillSolidRect(nx, cy, nw, Math.min(18, coverVis), C.accent);
        if (coverVis >= 18) gr.GdiDrawText(newLabel, fontBtn, C.onAccent, nx, cy, nw, 18, FLAGS_BTN);
    }
    if (isLib) {
        const rmHov = (hoveredKey === rmKey);
        gr.FillSolidRect(rmRect.x, rmRect.y, rmRect.w, rmRect.h, rmHov ? 0xFFB3343F : 0xFF8B2635);
        if (coverVis >= 18) gr.GdiDrawText("\u00D7", fontBtn, 0xFFFFFFFF, rmRect.x, rmRect.y, rmRect.w, rmRect.h, FLAGS_BTN);
    }
    if (queued[rel.url]) { // already in the playlist
        const qx = coverX + coverS - 18 - (isLib ? 20 : 0);
        gr.FillSolidRect(qx, cy, 18, Math.min(18, coverVis), 0xFF2E6F40);
        if (coverVis >= 18) gr.GdiDrawText("\u2713", fontNotice, 0xFFFFFFFF, qx, cy, 18, 18, FLAGS_BTN);
    }
    if (whole && isSaved(rel)) {
        const sbs = saveButtonState(rel);
        if (sbs.state === "saving") { // download progress along the bottom of the cover
            gr.FillSolidRect(coverX, cy + coverS - 16, coverS, 16, 0xFF1F3A2A);
            gr.GdiDrawText(sbs.text, fontNotice, 0xFF81C784, coverX, cy + coverS - 16, coverS, 16, FLAGS_BTN);
        } else if (sbs.state === "retry") { // some tracks failed to download
            gr.FillSolidRect(coverX, cy + coverS - 16, coverS, 16, 0xFF3A2222);
            gr.GdiDrawText(sbs.text, fontNotice, 0xFFE57373, coverX, cy + coverS - 16, coverS, 16, FLAGS_BTN);
        } else if (!isLib) { // artist / label tab: this release is in the local library (it plays from its files)
            gr.FillSolidRect(coverX + coverS - 18, cy + coverS - 18, 18, 18, 0xFF37474F);
            gr.GdiDrawText("\u2193", fontNotice, 0xFFFFFFFF, coverX + coverS - 18, cy + coverS - 18, 18, 18, FLAGS_BTN);
        }
    }

    const titleCol = (isHov || isSel || isPlaying) ? C.accent : C.textStrong;
    const titleRoom = vis - (coverS + 2);
    if (titleRoom > 4) {
        gr.GdiDrawText(rel.title, fontFeedBtn, titleCol, coverX, cy + coverS + 2, coverS, Math.min(16, titleRoom), FLAGS_LEFT_ELLIPSIS);
    }
    const artistRoom = vis - (coverS + 18);
    if (showArtist && artistRoom > 4) {
        gr.GdiDrawText(rel.artist, fontHistSub, C.textDim, coverX, cy + coverS + 18, coverS, Math.min(14, artistRoom), FLAGS_LEFT_ELLIPSIS);
    }
    // tooltip with the whole title / artist when the tile cuts them
    if (titleRoom > 4 && (measureTextWidth(gr, rel.title, fontFeedBtn) > coverS ||
        (showArtist && rel.artist && measureTextWidth(gr, rel.artist, fontHistSub) > coverS))) {
        addTip({ x: cx, y: cy, w: cellW, h: vis }, showArtist && rel.artist ? [rel.title, rel.artist] : [rel.title]);
    }
}

/**
 * Names the releases that are in the playlist.
 * @returns {Object} url -> true
 */
function queuedUrls() {
    const queued = {};
    for (let i = 0; i < state.queue.length; i++) queued[state.queue[i].rel.url] = true;
    return queued;
}

/**
 * Draws the grid of the current tab: artist / label tab (the catalogue of the page, with its header image above the
 * releases), Local Library or Favorites. They are sorted, grouped in sections with an accent-coloured header bar, and
 * have an index on the right. Clicks are handled by on_mouse_lbtn_up / on_mouse_mbtn_up / on_mouse_rbtn_up
 * (hit types "tile", "tileremove" and "index").
 * @param {GdiGraphics} gr
 * @param {number} pad
 * @param {number} listY
 * @param {number} listW
 * @param {number} availH
 * @param {string|null} hoveredKey
 */
function drawReleaseGrid(gr, pad, listY, listW, availH, hoveredKey) {
    if (state.tab === "lib") {
        const lv = getLibraryView();
        drawSectionedGrid(gr, pad, listY, listW, availH, hoveredKey, {
            list: lv.list,
            isLib: true,
            sections: lv.sections,
            sectionOf: lv.sectionOf,
            labelOf: lv.labelOf,
            entries: lv.entries,
            banner: null,
            emptyMsg: state.filterText && state.library.length > 0 ? "No saved release matches \"" + state.filterText + "\"" :
                "No saved releases yet. In the Playlist tab, click the download icon of a release."
        });
        return;
    }
    if (state.tab === "fav") {
        const fv = getFavoritesView();
        drawSectionedGrid(gr, pad, listY, listW, availH, hoveredKey, {
            list: fv.list,
            isLib: true, // same tiles as the library: a second text line and a remove button
            sections: fv.sections,
            sectionOf: fv.sectionOf,
            labelOf: fv.labelOf,
            entries: fv.entries,
            banner: null,
            emptyMsg: state.filterText && state.favorites.length > 0 ? "No favorite matches \"" + state.filterText + "\"" :
                "No favorite pages yet. Load an artist or label page in the next tab, then click the heart below it."
        });
        return;
    }
    const cat = getCatalogue();
    drawSectionedGrid(gr, pad, listY, listW, availH, hoveredKey, {
        list: cat.list,
        isLib: false,
        sections: cat.sections,
        sectionOf: cat.sectionOf,
        labelOf: cat.labelOf,
        entries: cat.entries,
        banner: state.headerImg,
        emptyMsg: state.loadingPage ? "Loading releases..." :
            (state.filterText && state.releases.length > 0 ? "No release matches \"" + state.filterText + "\"" :
                "Search for an artist or label below, or enter a Bandcamp address.")
    });
}

/**
 * The grid shared by the artist / label tab, Local Library and Favorites tabs. Rows: the header image of the Bandcamp page (artist / label tab, when it has one,
 * scaled to the width of the grid with its aspect ratio kept), then for each section a header bar with its letter
 * or year and the rows of tiles. The view scrolls row by row; the row at the bottom is drawn as far as it is
 * visible. On the right, an index of the sections (letters, or years); a click jumps to the section, entries without
 * a section are dimmed, the section at the top of the view is highlighted. When the panel is too short for the
 * whole index it only lists the sections that exist.
 * @param {GdiGraphics} gr
 * @param {number} pad
 * @param {number} listY
 * @param {number} listW
 * @param {number} availH
 * @param {string|null} hoveredKey
 * @param {{list: Object[], isLib: boolean, sections: boolean, sectionOf: function(Object): string,
 *          labelOf: function(string): string, entries: string[], banner: (GdiBitmap|null), emptyMsg: string}} cfg
 */
function drawSectionedGrid(gr, pad, listY, listW, availH, hoveredKey, cfg) {
    const list = cfg.list;
    const n = list.length;
    sectionLayout = { heads: {}, maxScroll: 0 };
    if (n === 0) {
        drawEmptyMessage(gr, cfg.emptyMsg, pad, listY, listW, availH);
        return;
    }

    if (availH < 30) return;

    const showArtist = cfg.isLib || state.pageKind === "label" || state.multiArtist;
    const textH = showArtist ? 34 : 18;
    const headRowH = 28; // section header bar (24) + gap
    const sbW = 8;
    const banner = (cfg.banner && cfg.banner.Width > 0 && cfg.banner.Height > 0) ? cfg.banner : null;

    let indexW = 0;
    for (let i = 0; i < cfg.entries.length; i++) indexW = Math.max(indexW, measureTextWidth(gr, cfg.entries[i], fontIndex) + 8);
    if (cfg.entries.length > 0) indexW = Math.max(16, indexW);

    // visible height of a row (rows are separated by a gap)
    const visualH = function (row, coverS) {
        return row.type === "banner" ? row.imgH : (row.type === "head" ? headRowH - 4 : coverS + textH);
    };

    const build = function (w) {
        const cols = Math.max(1, Math.floor((w + GRID_GAP) / (state.tileSize + GRID_GAP)));
        const cellW = Math.floor((w - GRID_GAP * (cols - 1)) / cols);
        const coverS = Math.min(cellW, 240);
        const rowH = coverS + textH + GRID_GAP;
        const rows = [];
        const heads = {};
        if (banner) {
            const bh = Math.max(1, Math.round(w * banner.Height / banner.Width));
            rows.push({ type: "banner", key: null, h: bh + 8, imgH: bh });
        }
        if (cfg.sections === false) { // few releases: one plain grid, no section bars
            for (let s = 0; s < n; s += cols) {
                rows.push({ type: "tiles", key: null, from: s, to: Math.min(n, s + cols), h: rowH });
            }
        } else {
            let i = 0;
            while (i < n) {
                const key = cfg.sectionOf(list[i]);
                heads[key] = rows.length;
                rows.push({ type: "head", key: key, h: headRowH });
                const start = i;
                while (i < n && cfg.sectionOf(list[i]) === key) i++;
                for (let s = start; s < i; s += cols) {
                    rows.push({ type: "tiles", key: key, from: s, to: Math.min(i, s + cols), h: rowH });
                }
            }
        }
        let total = 0;
        for (let k = 0; k < rows.length; k++) total += rows[k].h;
        const last = rows[rows.length - 1];
        let maxScroll = 0; // first row from which everything down to the end fits (the gap after the last row is free)
        let acc = -(last.h - visualH(last, coverS));
        for (let k = rows.length - 1; k >= 0; k--) {
            acc += rows[k].h;
            if (acc > availH) {
                maxScroll = Math.min(rows.length - 1, k + 1);
                break;
            }
        }
        return { cols: cols, cellW: cellW, coverS: coverS, rows: rows, heads: heads, total: total, maxScroll: maxScroll, w: w };
    };
    const baseW = listW - (indexW > 0 ? indexW + 6 : 0);
    let L = build(baseW);
    const needsSb = L.total > availH;
    if (needsSb) L = build(baseW - sbW - 4);

    sectionLayout = { heads: L.heads, maxScroll: L.maxScroll };
    let scroll = getGridScroll();
    if (scroll > L.maxScroll) scroll = L.maxScroll;
    if (scroll < 0) scroll = 0;
    setGridScroll(scroll);

    const queued = queuedUrls();
    const thumbSize = Math.min(256, Math.max(64, Math.ceil(L.coverS / 32) * 32));
    let y = 0;
    let visible = 0;
    for (let k = scroll; k < L.rows.length && y < availH; k++) {
        const row = L.rows[k];
        const room = availH - y; // what is left of the view: the last row is drawn as far as it is visible
        if (row.type === "banner") {
            const vh = Math.min(row.imgH, room);
            gr.DrawImage(banner, pad, listY + y, L.w, vh, 0, 0, banner.Width, banner.Height * vh / row.imgH);
        } else if (row.type === "head") {
            const vh = Math.min(headRowH - 4, room);
            gr.FillSolidRect(pad, listY + y, L.w, vh, C.accent);
            if (vh >= 14) gr.GdiDrawText(cfg.labelOf(row.key), fontBtn, C.onAccent, pad + 8, listY + y, L.w - 16, vh, FLAGS_LEFT_ELLIPSIS);
        } else {
            for (let e = row.from; e < row.to; e++) {
                const cx = pad + (e - row.from) * (L.cellW + GRID_GAP);
                drawReleaseTile(gr, list[e], e, cx, listY + y, L.cellW, L.coverS, textH, thumbSize, cfg.isLib, showArtist, queued, hoveredKey, room);
            }
        }
        y += row.h;
        visible++;
    }
    gridInfo = { rowsVisible: visible, totalRows: L.rows.length, maxScroll: L.maxScroll };

    // scrollbar (by the height of the rows above the first visible one)
    if (needsSb) {
        const above = function (idx) {
            let sum = 0;
            for (let k = 0; k < idx; k++) sum += L.rows[k].h;
            return sum;
        };
        drawScrollBar(gr, { x: pad + L.w + 4, y: listY, w: sbW, h: availH }, availH, L.total, scroll, L.maxScroll, above, setGridScroll, hoveredKey);
    }

    // index of the sections on the right
    if (cfg.entries.length > 0) {
        const entries = cfg.entries.length * 12 <= availH ? cfg.entries : cfg.entries.filter(function (k) { return L.heads[k] !== undefined; });
        if (entries.length > 0) {
            const lh = Math.max(1, Math.min(18, Math.floor(availH / entries.length)));
            const stripX = pad + listW - indexW;
            let curKey = null;
            for (let k = scroll; k < L.rows.length; k++) {
                if (L.rows[k].key !== null) { curKey = L.rows[k].key; break; }
            }
            for (let i = 0; i < entries.length; i++) {
                const entry = entries[i];
                const present = L.heads[entry] !== undefined;
                const rect = { x: stripX, y: listY + i * lh, w: indexW, h: lh };
                const key = "index:" + entry;
                const isHov = (hoveredKey === key);
                if (present) hitTargets.push({ rect: rect, type: "index", key: key, section: entry, label: "Section" });
                if (entry === curKey) gr.FillSolidRect(rect.x, rect.y, rect.w, rect.h, C.accent);
                gr.GdiDrawText(
                    entry,
                    fontIndex,
                    entry === curKey ? C.onAccent : (present ? (isHov ? C.accent : C.textStrong) : C.textMuted),
                    rect.x, rect.y, rect.w, rect.h,
                    FLAGS_BTN
                );
            }
        }
    }
}

/**
 * Scrolls the grid of the current tab to a section (a letter or a year).
 * @param {string} key
 */
function jumpToSection(key) {
    const idx = sectionLayout.heads[key];
    if (idx === undefined) return;
    setGridScroll(Math.min(idx, sectionLayout.maxScroll));
    state.hoveredTarget = null;
    window.Repaint();
}

/**
 * Draws one button (fill, border, centred text) and registers its hit target.
 * @param {GdiGraphics} gr
 * @param {Object} rect - the button's {x, y, w, h, visible}, updated here
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {string} label
 * @param {string} key - key of its hit target
 * @param {string|null} hoveredKey
 */
function drawToolButton(gr, rect, x, y, w, h, label, key, hoveredKey) {
    rect.x = x;
    rect.y = y;
    rect.w = w;
    rect.h = h;
    rect.visible = true;
    hitTargets.push({ rect: { x: x, y: y, w: w, h: h }, type: "action", key: key, value: "", label: label });
    const isHov = (hoveredKey === key);
    gr.FillSolidRect(x, y, w, h, isHov ? C.linkHover : C.ctrlBg2);
    gr.DrawRect(x, y, w, h, 1, isHov ? C.accentDim : C.border2);
    gr.GdiDrawText(label, fontDiscogsBtn, isHov ? C.accent : C.textSoft, x, y, w, h, FLAGS_BTN);
}

/**
 * Name of the loaded artist / label page, "" when no page is loaded.
 * @returns {string}
 */
function pageName() {
    return state.baseUrl ? (state.pageTitle || state.baseUrl.replace(/^https?:\/\//i, "")) : "";
}

/**
 * What the info icon of the tab bar explains, for the current tab.
 * @returns {string[]}
 */
function helpLines() {
    if (state.tab === "fav") {
        return [
            "Click a page to show its releases",
            "\"2 new\": releases that appeared since you last opened the page",
            "Click \u00D7 to remove it from the favorites",
            "Right-click a page for more options"
        ];
    }
    if (state.tab === "lib") {
        return [
            "Middle-click or right-click a release to add it to the playlist",
            "Ctrl / Shift + click to select several releases",
            "Click \u00D7 to remove a release and delete its files"
        ];
    }
    if (state.tab === "playlist") {
        return [
            "Double-click a release to show or hide its tracks",
            "Double-click a track to play it",
            "Drag a release or a track to reorder, or a release onto another playlist",
            "Right-click a playlist's name to rename or delete it",
            "Ctrl / Shift + click to select several rows",
            "Up / Down to move, Enter to play, Space to show or hide tracks",
            "Delete to remove the selected rows, Ctrl + Z to undo",
            "Right-click for more options, such as Empty playlist"
        ];
    }
    return [
        "Type a name below to search Bandcamp, or an address and press GO",
        "Middle-click or right-click a release to add it to the playlist",
        "Ctrl / Shift + click to select several releases",
        "Click the heart to keep this page in your favorites"
    ];
}

/**
 * Draws the background of a tab: a rectangle with round top corners.
 * @param {GdiGraphics} gr
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {number} col
 */
function drawTabShape(gr, x, y, w, h, col) {
    const rad = TAB_RADIUS;
    try {
        gr.SetSmoothingMode(4); // anti-aliased corners
        gr.FillRoundRect(x, y, w - 1, h - 1, rad, rad, col);
    } catch (e) { // not available: the corners stay square
        gr.FillSolidRect(x, y, w, rad, col);
    }
    try { gr.SetSmoothingMode(0); } catch (e) {}
    gr.FillSolidRect(x, y + rad, w, h - rad, col); // square below the corners
}

/**
 * Draws the tab bar: on the left the tabs (Favorite pages, the loaded artist / label, Saved releases, Playlist), on
 * the right the filter box of the grids and the info icon, and a line that separates them from the panel below.
 * In a narrow panel the tabs get smaller, then lose their counts, then the filter box gives them its place.
 * @param {GdiGraphics} gr
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {string|null} hoveredKey
 */
function drawTabBar(gr, x, y, w, hoveredKey) {
    const name = pageName();
    const cutName = name.length > TAB_NAME_MAX;
    const shownName = cutName ? name.substring(0, TAB_NAME_MAX).trim() + "\u2026" : name;
    const tabs = [
        { id: "fav", name: "Favorite pages", count: state.favorites.length || -1, fresh: newReleasesOf(state.favorites).length }, // -1: no "(0)"
        { id: "all", name: state.loadingPage ? "Loading\u2026" : (shownName || "Artist / label"), count: name && !state.loadingPage ? state.releases.length : -1 },
        { id: "lib", name: "Saved releases", count: state.library.length || -1 },
        state.lists.length > 1 ? { id: "playlist", name: "Playlists", count: state.lists.length } :
            { id: "playlist", name: "Playlist", count: state.queue.length || -1 }
    ];
    const gap = 4;
    const iconS = 18;
    const iconW = iconS + 10; // the info icon and the space before it
    const filterW = 150;
    const filterMin = 90;

    // the biggest of these styles that fits, with the filter box if possible
    const styles = [
        { font: fontTabMedium, padX: 14, counts: true },
        { font: fontTabMedium, padX: 8, counts: true },
        { font: fontTabMedium, padX: 8, counts: false },
        { font: fontTabSmall, padX: 6, counts: false }
    ];
    const measure = function (st) {
        let total = gap * (tabs.length - 1);
        for (let i = 0; i < tabs.length; i++) {
            tabs[i].label = tabs[i].name + (st.counts && tabs[i].count >= 0 ? " (" + tabs[i].count + (tabs[i].fresh > 0 ? ", " + tabs[i].fresh + " new" : "") + ")" : "");
            tabs[i].w = Math.ceil(measureTextWidth(gr, tabs[i].label, st.font)) + 2 + st.padX * 2;
            total += tabs[i].w;
        }
        return total;
    };
    let style = null;
    let total = 0;
    const rooms = [w - iconW - 8 - filterMin, w - iconW];
    for (let k = 0; k < rooms.length && !style; k++) {
        for (let i = 0; i < styles.length && !style; i++) {
            total = measure(styles[i]);
            if (total <= rooms[k]) style = styles[i];
        }
    }
    if (!style) { // still too wide: the artist / label tab gets narrower, then all of them (ellipsis)
        style = styles[styles.length - 1];
        const less = Math.max(0, Math.min(total - (w - iconW), tabs[1].w - 70));
        tabs[1].w -= less;
        total -= less;
        const f = Math.max(0, w - iconW - gap * (tabs.length - 1)) / (total - gap * (tabs.length - 1));
        for (let i = 0; i < tabs.length; i++) tabs[i].w = Math.floor(tabs[i].w * f);
    }

    let tx = x;
    for (let i = 0; i < tabs.length; i++) {
        const t = tabs[i];
        const rect = { x: tx, y: y, w: t.w, h: TAB_H, id: t.id };
        const key = "tab:" + t.id;
        const isActive = (state.tab === t.id);
        const isHov = (hoveredKey === key);
        tabRects.push(rect);
        hitTargets.push({ rect: rect, type: "action", key: key, value: "", label: "Tab" });
        drawTabShape(gr, tx, y, t.w, TAB_H, isActive ? C.accent : (isHov ? C.linkHover : C.ctrlBg2));
        gr.GdiDrawText(t.label, style.font, isActive ? C.onAccent : (isHov ? C.accent : C.textSoft),
            tx + style.padX, y, t.w - style.padX * 2, TAB_H, FLAGS_BTN | DT_END_ELLIPSIS);
        if (t.id === "all" && cutName) addTip(rect, [name]);
        tx += t.w + gap;
    }
    gr.FillSolidRect(x, y + TAB_H, w, 2, C.accent); // the panel starts here

    // the info icon, always in the right corner, and on its left the filter box of the grids
    const right = x + w - iconW;
    const ir = { x: x + w - iconS, y: y + Math.floor((TAB_H - iconS) / 2), w: iconS, h: iconS };
    hitTargets.push({ rect: ir, type: "help", key: "help", value: "", label: "Help" });
    drawIcon(gr, "info", ir.x, ir.y, iconS, hoveredKey === "help" ? C.accent : C.textDim);
    addTip(ir, helpLines(), true);

    const hasFilter = isGridTab() && (state.filterText || getTileList().length > 0);
    const fw = Math.min(filterW, right - tx - 4);
    if (hasFilter && fw >= filterMin - 8) drawFilterBox(gr, right - fw, y + Math.floor((TAB_H - 22) / 2), fw, 22);
}

/**
 * Draws the message of an empty panel in its centre, on several lines when it is wider than the panel.
 * @param {GdiGraphics} gr
 * @param {string} text
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 */
function drawEmptyMessage(gr, text, x, y, w, h) {
    const lineH = 24;
    const maxW = Math.min(w - 20, 560);
    const words = text.split(" ");
    const lines = [];
    let line = "";
    for (let i = 0; i < words.length; i++) {
        const longer = line ? line + " " + words[i] : words[i];
        if (line && measureTextWidth(gr, longer, fontArtist) > maxW) {
            lines.push(line);
            line = words[i];
        } else {
            line = longer;
        }
    }
    lines.push(line);
    const top = y + Math.max(0, Math.floor((h - lines.length * lineH) / 2));
    for (let i = 0; i < lines.length && (i + 1) * lineH <= h; i++) {
        gr.GdiDrawText(lines[i], fontArtist, C.textDim, x, top + i * lineH, w, lineH, FLAGS_BTN | DT_END_ELLIPSIS);
    }
}

/**
 * Does the panel of the current tab have a row of buttons at its top? (see drawPanelToolbar)
 * @returns {boolean}
 */
function panelHasToolbar() {
    if (state.tab === "playlist") return true;
    if (state.tab === "fav") return state.favorites.length > 0;
    if (state.tab === "all") return state.releases.length > 0 && availableSorts("all").length >= 2;
    return state.tab === "lib" && state.library.length > 0;
}

/**
 * Draws the row of playlists at the top of the Playlist tab: a button for each, then "+ New playlist". When they do not
 * all fit, the ones around the shown one are drawn, and a button with the menu of all of them.
 * @param {GdiGraphics} gr
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {string|null} hoveredKey
 */
function drawListBar(gr, x, y, w, h, hoveredKey) {
    const gap = 6;
    const playing = state.playing ? listOf(liveEntry(state.playing.rel, state.playing.entry)) : null;
    const chips = state.lists.map(function (l) {
        const name = l.name.length > TAB_NAME_MAX ? l.name.substring(0, TAB_NAME_MAX).trim() + "\u2026" : l.name;
        const label = name + " (" + l.queue.length + ")";
        const iconW = l === playing ? 13 : 0;
        return { list: l, label: label, iconW: iconW, w: measureTextWidth(gr, label, fontDiscogsBtn) + 20 + iconW };
    });
    const button = function (bx, bw, label, key, type, active, list, iconW) {
        const rect = { x: bx, y: y, w: bw, h: h };
        const isHov = hoveredKey === key;
        const isDrop = !!(list && state.drag && state.drag.overList === list);
        hitTargets.push({ rect: rect, type: type, key: key, list: list, label: label });
        gr.FillSolidRect(bx, y, bw, h, isDrop ? C.dragFill : (active || isHov ? C.linkHover : C.ctrlBg2));
        gr.DrawRect(bx, y, bw, h, 1, isDrop || active ? C.accent : (isHov ? C.accentDim : C.border2));
        if (iconW) drawIcon(gr, "play", bx + 9, y + Math.floor((h - 9) / 2), 9, C.accent);
        gr.GdiDrawText(label, fontDiscogsBtn, active || isHov ? C.accent : C.textSoft, bx + 8 + (iconW || 0), y, bw - 16 - (iconW || 0), h, FLAGS_BTN | DT_END_ELLIPSIS);
    };

    let newLabel = "+ New playlist";
    let newW = measureTextWidth(gr, newLabel, fontDiscogsBtn) + 20;
    const width = function (from, to) {
        let sum = 0;
        for (let i = from; i <= to; i++) sum += chips[i].w + gap;
        return sum;
    };
    let from = 0;
    let to = chips.length - 1;
    let allLabel = "";
    let allW = 0;
    if (width(from, to) + newW > w) {
        newLabel = "+";
        newW = 24;
    }
    if (width(from, to) + newW > w) {
        allLabel = "All " + chips.length + " \u25BC";
        allW = chips.length > 1 ? measureTextWidth(gr, allLabel, fontDiscogsBtn) + 20 : 0;
        const room = w - newW - (allW ? allW + gap : 0);
        from = to = state.lists.indexOf(state.list);
        chips[from].w = Math.max(30, Math.min(chips[from].w, room - gap));
        for (let grown = true; grown;) {
            grown = false;
            if (to + 1 < chips.length && width(from, to + 1) <= room) { to++; grown = true; }
            if (from > 0 && width(from - 1, to) <= room) { from--; grown = true; }
        }
    }
    let cx = x;
    for (let i = from; i <= to; i++) {
        const c = chips[i];
        button(cx, c.w, c.label, "list:" + i, "list", c.list === state.list, c.list, c.iconW);
        if (c.list.name.length > TAB_NAME_MAX || c.w < 60) addTip({ x: cx, y: y, w: c.w, h: h }, [c.list.name]);
        cx += c.w + gap;
    }
    if (allW) {
        button(cx, allW, allLabel, "listall", "listall", false, null, 0);
        cx += allW + gap;
    }
    button(cx, newW, newLabel, "listnew", "listnew", false, null, 0);
    if (newLabel === "+") addTip({ x: cx, y: y, w: newW, h: h }, ["New playlist"]);
}

/**
 * What the shown playlist holds. Releases whose tracklist is not loaded (yet) are not in the tracks and the time, so
 * these are then a minimum.
 * @returns {{releases: string, tracks: string, time: string}} time is "" while nothing is known
 */
function playlistSummary() {
    let tracks = 0;
    let sec = 0;
    let missing = false;
    state.queue.forEach(function (q) {
        if (!q.rel.info) {
            missing = true;
            return;
        }
        tracks += entryOrder(q).length;
        sec += entryDuration(q);
    });
    const plural = function (n, what) { return n + " " + what + (n === 1 ? "" : "s"); };
    const min = Math.round(sec / 60);
    const time = min >= 60 ? Math.floor(min / 60) + " h " + String(min % 60).padStart(2, "0") + " min" : Math.max(1, min) + " min";
    return {
        releases: plural(state.queue.length, "release"),
        tracks: missing ? "" : plural(tracks, "track"),
        time: sec > 0 ? (missing ? "at least " : "") + time : ""
    };
}

/**
 * Draws the summary of the shown playlist and the "Fold all" / "Unfold all" button at the right of the footer. In a
 * narrow panel the summary gets shorter, then only the button is left, then nothing.
 * @param {GdiGraphics} gr
 * @param {number} left - end of what is on the left of the footer
 * @param {number} right
 * @param {number} y
 * @param {string|null} hoveredKey
 */
function drawPlaylistSummary(gr, left, right, y, hoveredKey) {
    if (state.queue.length === 0) return;
    const label = state.queue.some(function (q) { return q.expanded; }) ? "Fold all" : "Unfold all";
    const bw = measureTextWidth(gr, "Unfold all", fontDiscogsBtn) + 20; // the same width for both
    const bx = right - bw;
    if (bx < left) return;
    const key = "foldall";
    const isHov = hoveredKey === key;
    hitTargets.push({ rect: { x: bx, y: y, w: bw, h: FOOT_H }, type: "foldall", key: key, label: label });
    gr.FillSolidRect(bx, y, bw, FOOT_H, isHov ? C.linkHover : C.ctrlBg2);
    gr.DrawRect(bx, y, bw, FOOT_H, 1, isHov ? C.accentDim : C.border);
    gr.GdiDrawText(label, fontDiscogsBtn, isHov ? C.accent : C.textSoft, bx, y, bw, FOOT_H, FLAGS_BTN);

    const sum = playlistSummary();
    const texts = [[sum.releases, sum.tracks, sum.time], [sum.releases, sum.time], [sum.time]].map(function (parts) {
        return parts.filter(Boolean).join("  \u00B7  ");
    });
    const room = bx - 12 - left;
    for (let i = 0; i < texts.length; i++) {
        const tw = measureTextWidth(gr, texts[i], fontRelMeta) + 2;
        if (!texts[i] || tw > room) continue;
        gr.GdiDrawText(texts[i], fontRelMeta, C.textDim, bx - 12 - tw, y, tw, FOOT_H, FLAGS_RIGHT);
        break;
    }
}

/**
 * Shows or hides the tracks of every release of the shown playlist. The release at the top of the view stays there.
 * @param {boolean} open
 */
function setAllExpanded(open) {
    const top = buildRows()[state.scrollOffset];
    state.queue.forEach(function (q) { q.expanded = open; });
    if (!open && state.selList.some(function (s) { return s.idx !== null; })) clearRowSelection(); // no hidden tracks in the selection
    const rows = buildRows();
    for (let i = 0; top && i < rows.length; i++) {
        if (rows[i].type === "head" && rows[i].entry === top.entry) state.scrollOffset = i;
    }
    clampScrollOffset(rows);
    state.hoveredTarget = null;
    window.Repaint();
}

/**
 * Menu of all the playlists, when their buttons do not all fit.
 * @param {number} x
 * @param {number} y
 */
function openListsMenu(x, y) {
    const id = showContextMenu(x, y, state.lists.map(function (l, i) {
        return { id: i + 1, text: l.name + " (" + l.queue.length + ")", checked: l === state.list };
    }));
    if (id > 0) showList(state.lists[id - 1]);
}

/**
 * Draws the row of buttons at the top of a panel: the sort menu of the artist / label page and of the saved
 * releases (right), "Open saved releases folder" with the path (saved releases).
 * @param {GdiGraphics} gr
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {string|null} hoveredKey
 */
function drawPanelToolbar(gr, x, y, w, hoveredKey) {
    const h = 20;
    let left = x;
    let right = x + w;

    if (state.tab === "lib") {
        const label = "Open saved releases folder";
        const bw = measureTextWidth(gr, label, fontDiscogsBtn) + 22;
        drawToolButton(gr, openFolderRect, x, y, bw, h, label, "action:open_library", hoveredKey);
        left += bw + 8;
    }

    if (state.tab === "playlist") {
        drawListBar(gr, x, y, w, h, hoveredKey);
        return;
    }

    if (state.tab === "fav") {
        const n = newReleasesOf(state.favorites).length;
        if (n > 0) {
            const label = n + " new release" + (n === 1 ? "" : "s") + " \u25BC";
            const bw = measureTextWidth(gr, label, fontDiscogsBtn) + 22;
            drawToolButton(gr, newsBtnRect, left, y, bw, h, label, "action:news", hoveredKey);
            left += bw + 8;
        }
        const label = favManual ? "Checking " + Math.min(favManual.done + 1, favManual.total) + "/" + favManual.total + "\u2026" : "Check for new releases";
        const bw = measureTextWidth(gr, label, fontDiscogsBtn) + 22;
        if (left + bw <= right) {
            drawToolButton(gr, checkBtnRect, left, y, bw, h, label, "action:checknews", hoveredKey);
            left += bw + 8;
        }
        const last = state.favorites.reduce(function (t, f) { return Math.max(t, f.checkedAt); }, 0);
        const d = new Date(last);
        const text = last > 0 ? "Last check: " + d.getDate() + " " + MONTHS[d.getMonth()] + ", " + d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0") : "";
        if (text && right - left > 60) gr.GdiDrawText(text, fontHistSub, C.textFaint, left, y, right - left, h, FLAGS_LEFT_ELLIPSIS);
        return;
    }

    if (availableSorts(state.tab).length >= 2) {
        const label = "Sort: " + SORT_LABELS[effectiveSort(state.tab)] + " \u25BC";
        const sw = measureTextWidth(gr, label, fontDiscogsBtn) + 20;
        if (right - sw >= left) {
            drawToolButton(gr, sortBtnRect, right - sw, y, sw, h, label, "action:sort", hoveredKey);
            right -= sw + 8;
        }
    }
    const name = pageName();
    const text = state.tab === "lib" ? MUSIC_DIR : (name.length > TAB_NAME_MAX ? name : ""); // the tab cuts a long name
    if (text && right - left > 60) gr.GdiDrawText(text, fontHistSub, C.textFaint, left, y, right - left, h, FLAGS_LEFT_ELLIPSIS);
}

/**
 * Draws the whole panel: header (cover/logo, artist, track, release, notice, Discogs button),
 * the scrollable tracklist (or the grid of covers) with the grid and release dropdown buttons, the footer (Bandcamp link, URL box, GO) and the
 * open dropdown menu. Rebuilds the hitTargets list on every call.
 * @param {GdiGraphics} gr
 */
function on_paint(gr) {
    const ww = window.Width;
    const wh = window.Height;
    const pad = 10;
    const btnPad = 6;

    hitTargets = [];
    tipTargets = [];
    filterRect.visible = false;
    resumeBtnRect.visible = false;
    urlRect.visible = false;
    discogsBtnRect.visible = false;
    bcBtnRect.visible = false;
    sortBtnRect.visible = false;
    openFolderRect.visible = false;
    newsBtnRect.visible = false;
    checkBtnRect.visible = false;
    settingsBtnRect.visible = false;
    gridInfo = null;
    scrollBar = null;
    tabRects = [];
    linkBtnRect.visible = false;
    favBtnRect.visible = false;
    goBtnRect.visible = false;
    gr.FillSolidRect(0, 0, ww, wh, C.bg);

    // --- Top Now Playing Header ---
    const disp = getDisplay();
    ensureCover(disp.coverUrl);
    const headerH = Math.min(state.headerHeight, wh);
    const artSize = Math.max(0, headerH - pad * 2);

    if (state.coverImg && artSize > 10) {
        gr.DrawImage(
            state.coverImg,
            pad, pad, artSize, artSize,
            0, 0, state.coverImg.Width, state.coverImg.Height
        );
    } else if (artSize > 10) {
        drawLogo(gr, pad, pad, artSize);
    }

    mbBtnRect.visible = false;
    const showHeaderDiscogs = disp.hasRelease && ww > artSize + pad * 2 + discogsBtnRect.w + 24 && headerH >= discogsBtnRect.h + 14;
    if (showHeaderDiscogs) {
        // a column of buttons, top to bottom: the release's Bandcamp page, Discogs, MusicBrainz; when the header is
        // too short for all of them, Discogs comes first, then MusicBrainz, then Bandcamp
        const bh = discogsBtnRect.h;
        const fits = function (n) { return headerH >= bh * n + 4 * (n - 1) + 14; };
        const showMb = fits(2);
        const showBc = !!disp.releaseUrl && fits(3);
        const col = [];
        if (showBc) col.push(bcBtnRect);
        col.push(discogsBtnRect);
        if (showMb) col.push(mbBtnRect);
        let by = Math.round((headerH - (bh * col.length + 4 * (col.length - 1))) / 2);
        const bx = ww - btnPad - discogsBtnRect.w;
        for (let i = 0; i < col.length; i++) {
            col[i].x = bx;
            col[i].y = by;
            col[i].w = discogsBtnRect.w;
            col[i].visible = true;
            by += col[i].h + 4;
        }
    }

    const textX = pad + artSize + pad;
    const rightLimit = showHeaderDiscogs ? (discogsBtnRect.x - btnPad) : (ww - pad);
    const textW = Math.max(0, rightLimit - textX);
    const hoveredKey = state.hoveredTarget ? state.hoveredTarget.key : null;

    if (textW > 20) {
        const hasAlbum = disp.album.length > 0;
        const hasNotice = state.copiedNotice.length > 0;
        const lineH = 19;
        const linesCount = (hasAlbum ? 3 : 2) + (hasNotice ? 1 : 0);
        const totalTextH = lineH * linesCount;
        let currentY = Math.max(pad, Math.round((headerH - totalTextH) / 2));

        // 1. Artist
        const artistRect = { x: textX, y: currentY, w: Math.min(textW, measureTextWidth(gr, disp.artist, fontArtist) + 2), h: lineH }; // the text only
        if (measureTextWidth(gr, disp.artist, fontArtist) > textW) addTip(artistRect, [disp.artist]);
        hitTargets.push({ rect: artistRect, type: "field", key: "field:artist", value: disp.artist, label: "Artist" });
        if (hoveredKey === "field:artist") {
            gr.FillSolidRect(textX - 2, currentY, artistRect.w + 4, lineH, C.hoverField);
        }
        gr.GdiDrawText(
            disp.artist,
            fontArtist,
            hoveredKey === "field:artist" ? C.accent : C.text,
            textX, currentY, textW, lineH,
            FLAGS_LEFT_ELLIPSIS
        );
        currentY += lineH;

        // 2. Track title
        const titleRect = { x: textX, y: currentY, w: Math.min(textW, measureTextWidth(gr, disp.title, fontTitle) + 2), h: lineH }; // the text only
        if (measureTextWidth(gr, disp.title, fontTitle) > textW) addTip(titleRect, [disp.title]);
        hitTargets.push({ rect: titleRect, type: "field", key: "field:title", value: disp.title, label: "Title" });
        if (hoveredKey === "field:title") {
            gr.FillSolidRect(textX - 2, currentY, titleRect.w + 4, lineH, C.hoverField);
        }
        gr.GdiDrawText(
            disp.title,
            fontTitle,
            hoveredKey === "field:title" ? C.accent : C.textSoft,
            textX, currentY, textW, lineH,
            FLAGS_LEFT_ELLIPSIS
        );
        currentY += lineH;

        // 3. Release name
        if (hasAlbum) {
            const albumRect = { x: textX, y: currentY, w: Math.min(textW, measureTextWidth(gr, disp.album, fontAlbum) + 2), h: lineH }; // the text only
            if (measureTextWidth(gr, disp.album, fontAlbum) > textW) addTip(albumRect, [disp.album]);
        hitTargets.push({ rect: albumRect, type: "field", key: "field:album", value: disp.album, label: "Release" });
            if (hoveredKey === "field:album") {
                gr.FillSolidRect(textX - 2, currentY, albumRect.w + 4, lineH, C.hoverField);
            }
            gr.GdiDrawText(
                disp.album,
                fontAlbum,
                hoveredKey === "field:album" ? C.accent : C.textDim,
                textX, currentY, textW, lineH,
                FLAGS_LEFT_ELLIPSIS
            );
            currentY += lineH;
        }

        // 4. Copy / status notification
        if (hasNotice) {
            gr.GdiDrawText(
                state.copiedNotice,
                fontNotice,
                C.good,
                textX, currentY, textW, lineH,
                FLAGS_LEFT_ELLIPSIS
            );
        }
    }

    if (bcBtnRect.visible) {
        const bcKey = "action:header_bandcamp";
        hitTargets.push({
            rect: { x: bcBtnRect.x, y: bcBtnRect.y, w: bcBtnRect.w, h: bcBtnRect.h },
            type: "action",
            key: bcKey,
            value: "",
            label: "Bandcamp"
        });
        const isBcHover = (hoveredKey === bcKey);
        gr.FillSolidRect(bcBtnRect.x, bcBtnRect.y, bcBtnRect.w, bcBtnRect.h, isBcHover ? C.linkHover : C.ctrlBg2);
        gr.DrawRect(bcBtnRect.x, bcBtnRect.y, bcBtnRect.w, bcBtnRect.h, 1, isBcHover ? C.accentDim : C.border2);
        gr.GdiDrawText(
            "Bandcamp",
            fontDiscogsBtn,
            isBcHover ? C.accent : C.textSoft,
            bcBtnRect.x + 1, bcBtnRect.y, bcBtnRect.w - 2, bcBtnRect.h,
            FLAGS_BTN
        );
    }

    if (showHeaderDiscogs) {
        const headerDiscogsKey = "action:header_discogs";
        hitTargets.push({
            rect: { x: discogsBtnRect.x, y: discogsBtnRect.y, w: discogsBtnRect.w, h: discogsBtnRect.h },
            type: "action",
            key: headerDiscogsKey,
            value: "",
            label: "Discogs"
        });
        const isDiscogsHover = (hoveredKey === headerDiscogsKey);
        gr.FillSolidRect(
            discogsBtnRect.x,
            discogsBtnRect.y,
            discogsBtnRect.w,
            discogsBtnRect.h,
            isDiscogsHover ? 0xFF3A2D1E : C.ctrlBg2
        );
        gr.DrawRect(
            discogsBtnRect.x,
            discogsBtnRect.y,
            discogsBtnRect.w,
            discogsBtnRect.h,
            1,
            isDiscogsHover ? 0xFF9A6B2F : C.border2
        );
        gr.GdiDrawText(
            "Discogs",
            fontDiscogsBtn,
            isDiscogsHover ? 0xFFFFCC80 : C.textSoft,
            discogsBtnRect.x + 1,
            discogsBtnRect.y,
            discogsBtnRect.w - 2,
            discogsBtnRect.h,
            FLAGS_BTN
        );
    }

    if (mbBtnRect.visible) {
        const mbKey = "action:header_musicbrainz";
        hitTargets.push({
            rect: { x: mbBtnRect.x, y: mbBtnRect.y, w: mbBtnRect.w, h: mbBtnRect.h },
            type: "action",
            key: mbKey,
            value: "",
            label: "MusicBrainz"
        });
        const isMbHover = (hoveredKey === mbKey);
        gr.FillSolidRect(mbBtnRect.x, mbBtnRect.y, mbBtnRect.w, mbBtnRect.h, isMbHover ? 0xFF3A2236 : C.ctrlBg2);
        gr.DrawRect(mbBtnRect.x, mbBtnRect.y, mbBtnRect.w, mbBtnRect.h, 1, isMbHover ? 0xFFBA478F : C.border2);
        gr.GdiDrawText(
            "MusicBrainz",
            fontDiscogsBtn,
            isMbHover ? 0xFFF5A8D6 : C.textSoft,
            mbBtnRect.x + 1, mbBtnRect.y, mbBtnRect.w - 2, mbBtnRect.h,
            FLAGS_BTN
        );
    }

    // --- Scrollable Tracklist Below ---
    const tableTop = headerH + 4;
    if (wh > tableTop + TAB_H + 24 && ww > pad * 2) {
        gr.FillSolidRect(pad, tableTop, ww - pad * 2, 1, C.line);

        const secY = tableTop + 6;
        const panelY = secY + TAB_H + 2 + 8; // below the tabs, the line under them and a gap
        const toolbarH = panelHasToolbar() ? TOOLBAR_H : 0;
        const listY = panelY + toolbarH;
        const showFooter = wh > listY + FOOT_H + 10;
        const footerReserve = showFooter ? (FOOT_H + 6) : 0;
        const availH = Math.max(0, wh - listY - pad - footerReserve);
        const listW = ww - pad * 2;

        listRect = {
            x: pad,
            y: listY,
            w: listW,
            h: availH
        };

        const playlistRows = state.tab === "playlist" ? buildRows() : null;
        if (playlistRows) clampScrollOffset(playlistRows);

        drawTabBar(gr, pad, secY, listW, hoveredKey);
        if (toolbarH > 0) drawPanelToolbar(gr, pad, panelY, listW, hoveredKey);

        if (state.tab === "playlist") {
            drawTrackRows(gr, playlistRows, pad, listY, listW, availH, hoveredKey);
        } else {
            drawReleaseGrid(gr, pad, listY, listW, availH, hoveredKey);
        }

        // --- Footer: Settings, Resume; on the artist / label tab also the Bandcamp link, the heart, the URL box and GO ---
        if (showFooter) {
            const fy = wh - pad - FOOT_H;
            let fx = pad;

            // Settings (bottom left corner): opens the popup to choose the save folder
            const setLabel = "Settings";
            const cogS = 14;
            const setW = 8 + cogS + 5 + measureTextWidth(gr, setLabel, fontDiscogsBtn) + 10;
            settingsBtnRect.x = fx;
            settingsBtnRect.y = fy;
            settingsBtnRect.w = setW;
            settingsBtnRect.h = FOOT_H;
            settingsBtnRect.visible = true;
            const setKey = "action:settings";
            hitTargets.push({
                rect: { x: settingsBtnRect.x, y: settingsBtnRect.y, w: settingsBtnRect.w, h: settingsBtnRect.h },
                type: "action",
                key: setKey,
                value: "",
                label: "Settings"
            });
            const isSetHover = (hoveredKey === setKey);
            gr.FillSolidRect(settingsBtnRect.x, settingsBtnRect.y, settingsBtnRect.w, settingsBtnRect.h, isSetHover ? C.linkHover : C.ctrlBg2);
            gr.DrawRect(settingsBtnRect.x, settingsBtnRect.y, settingsBtnRect.w, settingsBtnRect.h, 1, isSetHover ? C.accentDim : C.border);
            drawIcon(gr, "cog", fx + 8, fy + Math.floor((FOOT_H - cogS) / 2), cogS, isSetHover ? C.accent : C.textSoft);
            gr.GdiDrawText(
                setLabel,
                fontDiscogsBtn,
                isSetHover ? C.accent : C.textSoft,
                fx + 8 + cogS + 5, fy, setW - 8 - cogS - 5, FOOT_H,
                FLAGS_LEFT_ELLIPSIS
            );
            fx += setW + 8;

            const isPageTab = state.tab === "all";
            if (isPageTab && state.baseUrl) {
                const linkLabel = "Bandcamp";
                const linkW = measureTextWidth(gr, linkLabel, fontLinkBtn) + 18;
                linkBtnRect.x = fx;
                linkBtnRect.y = fy;
                linkBtnRect.w = linkW;
                linkBtnRect.h = FOOT_H;
                linkBtnRect.visible = true;

                const linkKey = "action:bandcamp_link";
                hitTargets.push({
                    rect: { x: linkBtnRect.x, y: linkBtnRect.y, w: linkBtnRect.w, h: linkBtnRect.h },
                    type: "action",
                    key: linkKey,
                    value: "",
                    label: "Bandcamp"
                });

                const isLinkHover = (hoveredKey === linkKey);
                gr.FillSolidRect(linkBtnRect.x, linkBtnRect.y, linkBtnRect.w, linkBtnRect.h, isLinkHover ? C.linkHover : C.ctrlBg2);
                gr.DrawRect(linkBtnRect.x, linkBtnRect.y, linkBtnRect.w, linkBtnRect.h, 1, isLinkHover ? C.accentDim : C.border);
                gr.GdiDrawText(
                    linkLabel,
                    fontLinkBtn,
                    isLinkHover ? C.accent : C.accent,
                    linkBtnRect.x, linkBtnRect.y, linkBtnRect.w, linkBtnRect.h,
                    FLAGS_BTN
                );
                fx += linkW + 8;

                // the heart: is the loaded page a favorite? (only the heart in a narrow panel)
                const isFav = !!favFind(state.baseUrl);
                const favLabel = ww >= 640 ? (isFav ? "Favorite page" : "Add to favorites") : "";
                const heartS = 18;
                const favW = 8 + heartS + (favLabel ? 6 + measureTextWidth(gr, favLabel, fontDiscogsBtn) + 10 : 8);
                favBtnRect.x = fx;
                favBtnRect.y = fy;
                favBtnRect.w = favW;
                favBtnRect.visible = true;
                const favKey = "action:favorite";
                hitTargets.push({ rect: { x: fx, y: fy, w: favW, h: FOOT_H }, type: "action", key: favKey, value: "", label: "Favorite" });
                const isFavHover = (hoveredKey === favKey);
                gr.FillSolidRect(fx, fy, favW, FOOT_H, mixColour(C.bg, HEART_RED, isFavHover ? 0.28 : (isFav ? 0.18 : 0.06)));
                gr.DrawRect(fx, fy, favW, FOOT_H, 1, mixColour(C.bg, HEART_RED, isFavHover || isFav ? 0.9 : 0.5));
                drawIcon(gr, isFav ? "heartfull" : "heart", fx + 8, fy + Math.floor((FOOT_H - heartS) / 2), heartS, HEART_RED);
                if (favLabel) {
                    gr.GdiDrawText(favLabel, fontDiscogsBtn, C.textStrong, fx + 8 + heartS + 6, fy, favW - 8 - heartS - 6, FOOT_H, FLAGS_LEFT_ELLIPSIS);
                }
                addTip({ x: fx, y: fy, w: favW, h: FOOT_H }, [isFav ? "Remove from favorites" : "Add to favorites", pageName()]);
                fx += favW + 8;
            }

            // Resume: where playback was when foobar2000 was closed or playback stopped
            const rs = state.resume;
            if (rs && !state.playing && !state.pending && !fb.IsPlaying) {
                const rLabel = "Resume " + formatDuration(rs.time);
                const rw = 8 + 9 + 5 + measureTextWidth(gr, rLabel, fontDiscogsBtn) + 10;
                if (isPageTab ? (ww - pad - goBtnRect.w - 6 - (fx + rw + 8) >= 120) : (fx + rw <= ww - pad)) {
                    resumeBtnRect.x = fx;
                    resumeBtnRect.y = fy;
                    resumeBtnRect.w = rw;
                    resumeBtnRect.h = FOOT_H;
                    resumeBtnRect.visible = true;
                    const rKey = "action:resume";
                    hitTargets.push({ rect: { x: fx, y: fy, w: rw, h: FOOT_H }, type: "action", key: rKey, value: "", label: "Resume" });
                    const isRHov = hoveredKey === rKey;
                    gr.FillSolidRect(fx, fy, rw, FOOT_H, isRHov ? C.linkHover : C.ctrlBg2);
                    gr.DrawRect(fx, fy, rw, FOOT_H, 1, isRHov ? C.accentDim : C.border);
                    drawIcon(gr, "play", fx + 8, fy + Math.floor((FOOT_H - 9) / 2), 9, isRHov ? C.accent : C.textSoft);
                    gr.GdiDrawText(rLabel, fontDiscogsBtn, isRHov ? C.accent : C.textSoft, fx + 22, fy, rw - 22 - 8, FOOT_H, FLAGS_LEFT_ELLIPSIS);
                    addTip({ x: fx, y: fy, w: rw, h: FOOT_H }, [rs.track || rs.title, (rs.artist ? rs.artist + " - " : "") + rs.title]);
                    fx += rw + 8;
                }
            }

            if (state.tab === "playlist") drawPlaylistSummary(gr, fx, ww - pad, fy, hoveredKey);

            goBtnRect.x = ww - pad - goBtnRect.w;
            goBtnRect.y = fy;
            goBtnRect.h = FOOT_H;
            goBtnRect.visible = isPageTab && (goBtnRect.x - 6 - fx) >= 90;

            const boxRight = goBtnRect.visible ? (goBtnRect.x - 6) : (ww - pad);
            if (isPageTab) drawUrlBox(gr, fx, fy, boxRight - fx, FOOT_H);

            if (goBtnRect.visible) {
                const goKey = "action:go";
                hitTargets.push({
                    rect: { x: goBtnRect.x, y: goBtnRect.y, w: goBtnRect.w, h: goBtnRect.h },
                    type: "action",
                    key: goKey,
                    value: "",
                    label: "GO"
                });
                const isGoHover = (hoveredKey === goKey);
                gr.FillSolidRect(
                    goBtnRect.x, goBtnRect.y, goBtnRect.w, goBtnRect.h,
                    state.loadingPage ? C.border : (isGoHover ? 0xFF37834D : 0xFF2E6F40)
                );
                gr.DrawRect(goBtnRect.x, goBtnRect.y, goBtnRect.w, goBtnRect.h, 1, C.border3);
                gr.GdiDrawText(
                    state.loadingPage ? "..." : "GO",
                    fontDiscogsBtn,
                    0xFFFFFFFF,
                    goBtnRect.x, goBtnRect.y, goBtnRect.w, goBtnRect.h,
                    FLAGS_BTN
                );
            }
        }

    }

    drawUndoBar(gr, hoveredKey);

    // the history or the search results of the URL box, over everything else, then the tooltip
    histRect.visible = false;
    if (searchListShown() && urlRect.visible) drawSearchList(gr, hoveredKey);
    else drawUrlHistory(gr, hoveredKey);
    drawTip(gr);
}

// ===================== Tooltips =====================

/**
 * Registers a tooltip for a text cut by an ellipsis (during on_paint).
 * @param {{x: number, y: number, w: number, h: number}} rect
 * @param {string[]} lines - the whole text, one or two lines
 * @param {boolean} [isHelp] - instructions: every line in the normal font, shown at once
 */
function addTip(rect, lines, isHelp) {
    lines = lines.filter(function (l) { return !!l; });
    if (lines.length === 0) return;
    tipTargets.push({ rect: { x: rect.x, y: rect.y, w: rect.w, h: rect.h }, lines: lines, isHelp: !!isHelp, key: lines.join("\n") + "@" + rect.x + "," + rect.y });
}

/**
 * Mouse moved: shows the tooltip of the text under the mouse after a short pause, hides it when the mouse
 * leaves that text.
 * @param {number} x
 * @param {number} y
 */
function updateTip(x, y) {
    let t = null;
    if (!(histRect.visible && urlListShown() && pointInRect(x, y, histRect))) {
        for (let i = tipTargets.length - 1; i >= 0; i--) {
            if (pointInRect(x, y, tipTargets[i].rect)) {
                t = tipTargets[i];
                break;
            }
        }
    }
    const key = t ? t.key : null;
    if (key === tipKey) return;
    hideTip();
    tipKey = key;
    if (!t) return;
    tipTimer = window.SetTimeout(function () {
        tipTimer = null;
        state.tip = { lines: t.lines, isHelp: t.isHelp, x: x, y: y };
        window.Repaint();
    }, t.isHelp ? 100 : 600);
}

/**
 * Hides the tooltip (and cancels one about to appear).
 */
function hideTip() {
    tipKey = null;
    if (tipTimer) {
        window.ClearTimeout(tipTimer);
        tipTimer = null;
    }
    if (state.tip) {
        state.tip = null;
        window.Repaint();
    }
}

/**
 * Draws the tooltip next to the mouse, kept inside the panel.
 * @param {GdiGraphics} gr
 */
function drawTip(gr) {
    const t = state.tip;
    if (!t) return;
    const lineH = 18;
    let w = 0;
    for (let i = 0; i < t.lines.length; i++) {
        w = Math.max(w, measureTextWidth(gr, t.lines[i], i === 0 || t.isHelp ? fontFeedBtn : fontHistSub));
    }
    w = Math.min(w + 16, window.Width - 8);
    const h = t.lines.length * lineH + 6;
    let x = Math.max(4, Math.min(t.x + 12, window.Width - w - 4));
    let y = t.y + 20;
    if (y + h > window.Height - 4) y = t.y - h - 6;
    y = Math.max(4, y);
    gr.FillSolidRect(x, y, w, h, C.ctrlBg2);
    gr.DrawRect(x, y, w, h, 1, C.border3);
    for (let i = 0; i < t.lines.length; i++) {
        gr.GdiDrawText(t.lines[i], i === 0 || t.isHelp ? fontFeedBtn : fontHistSub, i === 0 || t.isHelp ? C.textStrong : C.textDim,
            x + 8, y + 3 + i * lineH, w - 16, lineH, FLAGS_LEFT_ELLIPSIS);
    }
}

/**
 * Mouse button pressed: in the URL box it places the caret; on a row of the playlist it selects the row and
 * prepares a possible drag.
 * @param {number} x
 * @param {number} y
 * @param {number} mask
 */
function on_mouse_lbtn_down(x, y, mask) {
    hideTip();
    if (histRect.visible && urlListShown() && pointInRect(x, y, histRect)) return; // a history row: picked on button up
    if (urlRect.visible && pointInRect(x, y, urlRect)) {
        state.filterFocused = false;
        urlMouseDown(x, y, mask);
        return;
    }
    if (filterRect.visible && pointInRect(x, y, filterRect)) { // the filter box of the grids takes the keyboard
        state.filterFocused = true;
        state.urlFocused = false;
        requestKeyboardInput();
        if (state.filterText && pointInRect(x, y, filterClearRect)) setFilterText("");
        window.Repaint();
        return;
    }
    if (state.filterFocused) {
        state.filterFocused = false;
        window.Repaint();
    }
    if (histRect.visible) { // a click anywhere else rolls the history up
        state.histOpen = false;
        window.Repaint();
    }
    if (scrollBarDown(x, y)) return;
    if (state.tab !== "playlist") return;
    const hit = findHitTarget(x, y);
    if (hit && (hit.type === "head" || hit.type === "track")) {
        const idx = hit.type === "track" ? hit.idx : null;
        const shift = !!(mask & 4);
        const ctrl = !!(mask & 8);
        if (shift) {
            selectRowRange(hit.entry, idx, ctrl);
        } else if (ctrl) {
            toggleRowSelection(hit.entry, idx);
        } else {
            selectRowOnly(hit.entry, idx);
            state.dragCand = { type: hit.type, entry: hit.entry, idx: hit.idx, x: x, y: y };
        }
        window.Repaint();
    } else if (!hit && state.selList.length > 0) {
        clearRowSelection();
        window.Repaint();
    }
}

/**
 * Removes the selected row of the playlist: a release, or one track of a release.
 */
function deleteSelection() {
    removeSelectedRows();
}

/**
 * Scrolls the playlist just enough to show a row.
 * @param {Object[]} rows - from buildRows()
 * @param {number} i
 */
function showRow(rows, i) {
    if (i < state.scrollOffset) state.scrollOffset = i;
    while (state.scrollOffset < i && rowsHeight(rows, state.scrollOffset, i + 1) > listRect.h) state.scrollOffset++;
}

/**
 * Keys of the playlist: Up / Down, Page up / down, Home and End move the selection (with Shift they extend it), Enter
 * plays the row, Space shows or hides the tracks of its release, Right / Left show / hide them.
 * @param {number} vkey
 * @returns {boolean} true when the key was used
 */
function playlistKeyDown(vkey) {
    const isMove = vkey >= 33 && vkey <= 36 || vkey === 38 || vkey === 40;
    if (!isMove && vkey !== 13 && vkey !== 32 && vkey !== 37 && vkey !== 39) return false;
    if (state.queue.length === 0 || utils.IsKeyPressed(0x11) || utils.IsKeyPressed(0x12)) return false; // Ctrl / Alt: foobar2000 shortcuts
    const rows = buildRows();
    const isRow = function (i) { return rows[i].type !== "note"; };
    const cur = state.selList.length > 0 ? state.selCaret : null;
    let at = -1; // the current row; the row of its release when the track is hidden
    for (let i = 0; cur && i < rows.length; i++) {
        if (rows[i].entry !== cur.entry) continue;
        if (rows[i].type === "head" || rows[i].idx === cur.idx) at = i;
        if (rows[i].type === "head" ? cur.idx === null : rows[i].idx === cur.idx) break;
    }

    if (isMove) {
        const down = vkey === 40 || vkey === 34 || vkey === 35;
        let to;
        if (vkey === 36) to = 0;
        else if (vkey === 35) to = rows.length - 1;
        else if (at < 0) to = Math.min(state.scrollOffset, rows.length - 1); // nothing selected: the first row shown
        else if (vkey === 38 || vkey === 40) to = at + (down ? 1 : -1);
        else { // a page
            to = at;
            let h = 0;
            while (to + (down ? 1 : -1) >= 0 && to + (down ? 1 : -1) < rows.length && h + rowHeight(rows[to]) < listRect.h) {
                h += rowHeight(rows[to]);
                to += down ? 1 : -1;
            }
        }
        while (to >= 0 && to < rows.length && !isRow(to)) to += down && vkey !== 35 ? 1 : -1;
        if (to < 0 || to >= rows.length) return true; // already at the end
        const idx = rows[to].type === "track" ? rows[to].idx : null;
        if (utils.IsKeyPressed(0x10) && at >= 0) selectRowRange(rows[to].entry, idx, false);
        else selectRowOnly(rows[to].entry, idx);
        showRow(rows, to);
        window.Repaint();
        return true;
    }

    if (at < 0) return false;
    const row = rows[at];
    const q = row.entry;
    if (vkey === 13) {
        if (row.type === "track") playTrack(q.rel, row.idx, q);
        else playRelease(q.rel, q);
    } else {
        const open = vkey === 32 ? !q.expanded : vkey === 39;
        if (vkey === 37 && row.type === "track") selectRowOnly(q, null); // Left on a track: to its release, once more hides the tracks
        else setExpanded(q, open);
        const after = buildRows();
        for (let i = 0; i < after.length; i++) {
            if (after[i].type === "head" && after[i].entry === q && !(row.type === "track" && q.expanded && vkey !== 37)) showRow(after, i);
        }
        window.Repaint();
    }
    return true;
}

/**
 * Removes the selected rows with the keyboard and selects the row that takes their place.
 */
function deleteSelectionByKey() {
    const rows = buildRows();
    let first = -1;
    for (let i = 0; i < rows.length && first < 0; i++) {
        if (rows[i].type !== "note" && isRowSelected(rows[i].entry, rows[i].type === "track" ? rows[i].idx : null)) first = i;
    }
    deleteSelection();
    const after = buildRows();
    let i = Math.min(first, after.length - 1);
    while (i > 0 && after[i].type === "note") i--;
    if (first < 0 || i < 0) return;
    selectRowOnly(after[i].entry, after[i].type === "track" ? after[i].idx : null);
    showRow(after, i);
    window.Repaint();
}

/**
 * Keys: editing in the URL box; Ctrl+Z undoes the last removal; the keys of the playlist (playlistKeyDown); Delete removes the selected row of the playlist; Esc cancels a drag.
 * @param {number} vkey
 * @returns {boolean} true when the key was used
 */
function on_key_down(vkey) {
    hideTip();
    if (state.urlFocused) return urlKeyDown(vkey);
    if (state.filterFocused) return true; // typing goes to the filter box (on_char), not to foobar2000 shortcuts
    if (vkey === 90 && utils.IsKeyPressed(0x11) && undoLast()) return true; // Ctrl+Z
    if (isGridTab() && !state.drag) {
        if (vkey === 65 && utils.IsKeyPressed(0x11)) { // Ctrl+A: select every release shown
            state.gridSelList = currentGridList().slice();
            window.Repaint();
            return true;
        }
        if (vkey === 27 && state.gridSelList.length > 0) { // Esc: clear the highlight
            clearGridSelection();
            window.Repaint();
            return true;
        }
    }
    if (vkey === 27 && (state.drag || state.dragCand)) {
        state.drag = null;
        state.dragCand = null;
        window.Repaint();
        return true;
    }
    if (vkey === 46 && state.tab === "playlist" && state.selList.length > 0) {
        deleteSelectionByKey();
        return true;
    }
    if (vkey === 65 && state.tab === "playlist" && utils.IsKeyPressed(0x11) && state.queue.length > 0) { // Ctrl+A
        const rows = buildRows();
        state.selList = [];
        for (let i = 0; i < rows.length; i++) {
            if (rows[i].type === "head") state.selList.push({ entry: rows[i].entry, idx: null });
            else if (rows[i].type === "track") state.selList.push({ entry: rows[i].entry, idx: rows[i].idx });
        }
        window.Repaint();
        return true;
    }
    if (state.tab === "playlist" && !state.drag) return playlistKeyDown(vkey);
    return false;
}

/**
 * Finds the insertion point nearest to the mouse for the row being dragged: for a release, a position between
 * releases (index into state.queue); for a track, a position between the tracks of its own release (index into
 * its order). Uses the rows drawn last (playlistLayout).
 * @param {number} y
 * @returns {number|null} insertion index, null if there is none
 */
function computeDropBefore(y) {
    const src = state.drag.src;
    const L = playlistLayout;
    let best = null;
    let bestDist = Infinity;
    const consider = function (by, before) {
        const dist = Math.abs(y - by);
        if (dist < bestDist) {
            bestDist = dist;
            best = before;
        }
    };
    if (src.type === "head") {
        for (let i = 0; i < L.items.length; i++) {
            if (L.items[i].row.type === "head") consider(L.items[i].y, L.items[i].row.ei);
        }
        if (L.atEnd) consider(L.endY, state.queue.length);
    } else {
        const last = entryOrder(src.entry).length - 1;
        for (let i = 0; i < L.items.length; i++) {
            const it = L.items[i];
            if (it.row.type !== "track" || it.row.entry !== src.entry) continue;
            consider(it.y, it.row.pos);
            if (it.row.pos === last) consider(it.y + it.h, last + 1);
        }
    }
    return best;
}

/**
 * Y position of the drop indicator line for the current drag, null when that position is not on screen.
 * @returns {number|null}
 */
function dropIndicatorY() {
    const d = state.drag;
    const L = playlistLayout;
    if (!d || d.before === null) return null;
    if (d.src.type === "head") {
        for (let i = 0; i < L.items.length; i++) {
            if (L.items[i].row.type === "head" && L.items[i].row.ei === d.before) return L.items[i].y;
        }
        return (d.before === state.queue.length && L.atEnd) ? L.endY : null;
    }
    const last = entryOrder(d.src.entry).length - 1;
    for (let i = 0; i < L.items.length; i++) {
        const it = L.items[i];
        if (it.row.type !== "track" || it.row.entry !== d.src.entry) continue;
        if (it.row.pos === d.before) return it.y;
        if (d.before === last + 1 && it.row.pos === last) return it.y + it.h;
    }
    return null;
}

/**
 * A drag is in progress: scrolls the list when the mouse is near its top or bottom edge and finds the drop
 * position under the mouse. A release can also be dropped on the button of another playlist.
 * @param {number} x
 * @param {number} y
 */
function updateDrag(x, y) {
    const hit = y < listRect.y ? findHitTarget(x, y) : null;
    state.drag.overList = hit && hit.type === "list" && hit.list !== state.list && state.drag.src.type === "head" ? hit.list : null;
    if (y < listRect.y - 4) { // among the playlist buttons: the row is not dropped in this playlist
        state.drag.before = null;
        window.Repaint();
        return;
    }
    if (y < listRect.y + 12 && state.scrollOffset > 0) {
        state.scrollOffset--;
    } else if (y > listRect.y + listRect.h - 12 && state.scrollOffset < getMaxScrollOffset()) {
        state.scrollOffset++;
    }
    state.drag.before = computeDropBefore(y);
    window.Repaint();
}

/**
 * Drops the dragged release or track at the position found while dragging, and saves the new order.
 * @param {{src: Object, before: number|null}} d
 */
function applyDrop(d) {
    if (d.before === null) return;
    const src = d.src;
    if (src.type === "head") {
        const from = state.queue.indexOf(src.entry);
        if (from < 0) return;
        const to = d.before > from ? d.before - 1 : d.before;
        if (to === from) return;
        state.queue.splice(from, 1);
        state.queue.splice(to, 0, src.entry);
    } else {
        const ord = entryOrder(src.entry);
        const from = ord.indexOf(src.idx);
        if (from < 0) return;
        const to = d.before > from ? d.before - 1 : d.before;
        if (to === from) return;
        ord.splice(from, 1);
        ord.splice(to, 0, src.idx);
        src.entry.custom = true;
    }
    saveQueue();
    resetUpcoming(); // what was queued to play after the current track may no longer be right
}

/**
 * Shows or hides the tracks of a release of the playlist.
 * @param {Object} q - playlist entry
 * @param {boolean} open
 */
function setExpanded(q, open) {
    if (!!q.expanded === open) return;
    q.expanded = open;
    if (open) {
        selectRelease(q.rel); // the header shows the release that was opened
    } else if (state.selList.some(function (s) { return s.entry === q && s.idx !== null; })) {
        selectRowOnly(q, null); // selected tracks must not stay selected (and be deleted) while they are hidden
    }
    clampScrollOffset();
    window.Repaint();
}

/**
 * Double click: in the URL box it selects a word, on a track of the playlist it starts playing it, on a release of the
 * playlist it shows or hides its tracks.
 * @param {number} x
 * @param {number} y
 * @param {number} mask
 */
function on_mouse_lbtn_dblclk(x, y, mask) {
    if (Date.now() - listPickedAt < 400) return; // it began on a row of the list above the URL box
    if (urlRect.visible && pointInRect(x, y, urlRect)) {
        urlDblClick(x, y, mask);
        return;
    }
    const hit = findHitTarget(x, y);
    if (hit && hit.type === "track") {
        playTrack(hit.entry.rel, hit.idx, hit.entry);
    } else if (hit && hit.type === "head") { // a release of the playlist: show / hide its tracks
        const mk = modifierKeys(mask);
        if (mk.shift || mk.ctrl) return; // these only change the selection
        setExpanded(hit.entry, !hit.entry.expanded);
    } else {
        scrollBarDown(x, y); // the second press of two quick ones can start a drag too
    }
}

/**
 * Middle click on a release of a grid (artist / label tab or Local Library) adds it to the end of the playlist (again, if it is already there).
 * @param {number} x
 * @param {number} y
 * @param {number} mask
 */
function on_mouse_mbtn_up(x, y, mask) {
    const hit = findHitTarget(x, y);
    if (hit && hit.type === "tile" && state.tab !== "fav") {
        addToQueue(hit.rel);
    }
}

/**
 * Shows a popup menu at the mouse position.
 * @param {number} x
 * @param {number} y
 * @param {{id: number, text: string, disabled: (boolean|undefined), checked: (boolean|undefined), separator: (boolean|undefined)}[]} items
 *        ids must be positive; a separator item has no id
 * @returns {number} the id of the chosen item, 0 if none, -1 if popup menus are not available
 */
function showContextMenu(x, y, items) {
    try {
        const menu = window.CreatePopupMenu();
        for (let i = 0; i < items.length; i++) {
            if (items[i].separator) {
                menu.AppendMenuSeparator();
            } else {
                // 0 = MF_STRING, 3 = grayed + disabled, 8 = checked
                menu.AppendMenuItem((items[i].disabled ? 3 : 0) | (items[i].checked ? 8 : 0), items[i].id, items[i].text);
            }
        }
        return menu.TrackPopupMenu(x, y) || 0;
    } catch (e) {
        console.log("Bandcamp panel context menu error:", e);
        return -1;
    }
}

/**
 * Asks the user for a line of text with the host's input box. Returns null when cancelled or unavailable.
 * @param {string} prompt
 * @param {string} title
 * @param {string} def - initial value
 * @returns {string|null}
 */
function promptText(prompt, title, def) {
    if (typeof utils.InputBox !== "function") {
        showStatusNotice("No input box available here");
        return null;
    }
    try {
        return String(utils.InputBox(window.ID, prompt, title, def, true)); // cancelling raises an error
    } catch (e) {
        return null;
    }
}

/**
 * The sort menu of the grid tabs: lists the sort orders that make sense for the releases shown, the one in use
 * is checked.
 * @param {number} x
 * @param {number} y
 */
function openSortMenu(x, y) {
    const tab = state.tab;
    const opts = availableSorts(tab);
    const cur = effectiveSort(tab);
    const id = showContextMenu(x, y, opts.map(function (o, i) {
        return { id: i + 1, text: o.id === "date" ? "Date (newest first)" : o.label, checked: o.id === cur };
    }));
    if (id > 0 && id <= opts.length) setSortMode(tab, opts[id - 1].id);
    else if (id === -1) showStatusNotice("No popup menu available here");
}

/**
 * The Settings popup: the save folder (change, open, reset), how saved files are named (presets or a custom
 * template) and from how many releases the alphabetical index of artist / label tab is shown.
 * @param {number} x
 * @param {number} y
 */
function openSettingsMenu(x, y) {
    const isDefault = SAVE_DIR.toLowerCase() === DEFAULT_SAVE_DIR.toLowerCase();
    const cur = namingTemplate();
    const custom = NAMING_PRESETS.indexOf(cur) < 0;
    const items = [
        { id: 100, text: "Save folder: " + shortenPath(SAVE_DIR, 64), disabled: true },
        { separator: true },
        { id: 1, text: "Change save folder..." },
        { id: 2, text: "Open save folder" },
        { id: 3, text: "Reset to default folder", disabled: isDefault },
        { separator: true },
        { id: 101, text: "File naming (releases saved from now on):", disabled: true }
    ];
    for (let i = 0; i < NAMING_PRESETS.length; i++) {
        items.push({ id: 11 + i, text: NAMING_PRESETS[i], checked: NAMING_PRESETS[i] === cur });
    }
    items.push({ id: 15, text: custom ? "Custom: " + shortenPath(cur, 60) + "  (edit...)" : "Custom naming...", checked: custom });
    items.push({ separator: true });
    items.push({ id: 20, text: "Alphabetical index above " + state.indexThreshold + " releases..." });
    items.push({ separator: true });
    items.push({ id: 102, text: "Cover size in the grids:", disabled: true });
    for (let i = 0; i < TILE_SIZES.length; i++) {
        items.push({ id: 40 + i, text: TILE_SIZES[i].label + " (" + TILE_SIZES[i].px + " px)", checked: state.tileSize === TILE_SIZES[i].px });
    }
    items.push({ separator: true });
    items.push({ id: 103, text: "Header height:", disabled: true });
    for (let i = 0; i < HEADER_SIZES.length; i++) {
        items.push({ id: 50 + i, text: HEADER_SIZES[i].label + " (" + HEADER_SIZES[i].px + " px)", checked: state.headerHeight === HEADER_SIZES[i].px });
    }
    items.push({ separator: true });
    items.push({ id: 60, text: "Check favorites for new releases once a day", checked: state.favAutoCheck });
    items.push({ separator: true });
    items.push({ id: 30, text: "Clear URL history (" + state.urlHistory.length + ")", disabled: state.urlHistory.length === 0 });

    const id = showContextMenu(x, y, items);
    if (id === 1) {
        const dir = chooseFolder(SAVE_DIR);
        if (dir) changeSaveDirectory(dir);
    } else if (id === 2) {
        openFolder(SAVE_DIR);
    } else if (id === 3) {
        changeSaveDirectory(DEFAULT_SAVE_DIR);
    } else if (id >= 11 && id < 11 + NAMING_PRESETS.length) {
        setNaming(NAMING_PRESETS[id - 11]);
    } else if (id === 15) {
        const v = promptText(
            "Template for the saved files. Separate folders with a backslash; \".mp3\" is added to the file name.\n" +
            "Fields: <ARTIST> <ALBUM> <YEAR> <TRACKNUMBER> <TITLE>\n" +
            "Releases that are already saved keep their current names.",
            "Bandcamp - file naming", cur);
        if (v !== null) setNaming(v);
    } else if (id === 20) {
        const v = promptText(
            "Show the alphabetical index when an artist or label page has more than this many releases\n" +
            "(0 = always). With fewer releases they are simply sorted by title.",
            "Bandcamp - alphabetical index", String(state.indexThreshold));
        if (v !== null) setIndexThreshold(v);
    } else if (id >= 40 && id < 40 + TILE_SIZES.length) {
        state.tileSize = TILE_SIZES[id - 40].px;
        state.gridScroll = 0;
        state.libScroll = 0;
        state.favScroll = 0;
        saveConfig();
        window.Repaint();
    } else if (id >= 50 && id < 50 + HEADER_SIZES.length) {
        state.headerHeight = HEADER_SIZES[id - 50].px;
        saveConfig();
        window.Repaint();
    } else if (id === 60) {
        state.favAutoCheck = !state.favAutoCheck;
        saveConfig();
        if (state.favAutoCheck) scheduleFavCheck(5000);
    } else if (id === 30) {
        state.urlHistory = [];
        saveConfig();
        showStatusNotice("URL history cleared");
    } else if (id === -1) {
        showStatusNotice("No popup menu available here");
    }
}

/**
 * Right click.
 * - Grids: on a release "Play release", "Send to Bandcamp playlist", "Save offline" (artist / label tab) or
 *   "Remove from saved releases" (Saved releases tab), "Retry failed tracks", "Add all N releases to playlist"; on
 *   several selected releases the same for all of them; beside the releases "Add all N releases to playlist".
 * - Artist / label tab: "Add <address> to favorites" (or "Remove ... from favorites") at the end of the menu.
 * - Favorites: "Show releases", "Open Bandcamp page in browser", "Remove from favorites" (all the selected ones).
 * - Playlist: on several selected rows "Remove N selected items"; on a release "Play release" / "Remove from
 *   playlist"; on a track "Remove track from playlist"; everywhere "Save all playlist releases offline"
 *   and "Empty playlist".
 * Shift + right click shows foobar's own menu.
 * @param {number} x
 * @param {number} y
 * @param {number} mask
 * @returns {boolean} true when the click was handled (suppresses foobar's panel menu)
 */
function on_mouse_rbtn_up(x, y, mask) {
    hideTip();
    try {
        if (utils.IsKeyPressed(0x10)) return false; // VK_SHIFT
    } catch (e) {}
    if (urlRect.visible && pointInRect(x, y, urlRect)) return false;
    if (filterRect.visible && pointInRect(x, y, filterRect)) return false;
    const hit = findHitTarget(x, y);
    if (isGridTab()) {
        if (hit && (hit.type === "tile" || hit.type === "tileremove")) {
            return state.tab === "fav" ? favoriteTileMenu(x, y, hit.rel) : gridTileMenu(x, y, hit.rel);
        }
        if (state.tab !== "fav" && pointInRect(x, y, listRect)) return gridSpaceMenu(x, y);
        return false;
    }
    if (state.tab === "playlist") {
        if (hit && hit.type === "list") { // its menu is about the playlist, so that one is shown
            showList(hit.list);
            playlistCommonAction(showContextMenu(x, y, playlistCommonItems().concat(playlistOwnItems())));
            return true;
        }
        const inPlaylist = pointInRect(x, y, listRect);
        const isRow = hit && (hit.type === "head" || hit.type === "track");
        if (isRow) return playlistRowMenu(x, y, hit);
        if (inPlaylist) {
            const id = showContextMenu(x, y, playlistCommonItems().concat(playlistOwnItems()));
            playlistCommonAction(id);
            return true;
        }
    }
    return false;
}

/**
 * The menu items shown everywhere in the playlist (ids 90 and 91).
 * @returns {Object[]}
 */
function playlistCommonItems() {
    const n = state.queue.length;
    return [
        { id: 90, text: "Save all playlist releases offline", disabled: n === 0 },
        { id: 91, text: "Empty playlist", disabled: n === 0 }
    ];
}

/**
 * Runs a menu item of playlistCommonItems or playlistOwnItems.
 * @param {number} id
 */
function playlistCommonAction(id) {
    if (id === 90) saveManyToLibrary(state.queue.map(function (q) { return q.rel; }));
    else if (id === 91) clearQueue();
    else if (id === 92) renameList();
    else if (id === 93) deleteList();
    else if (id === 94 || id === 95) setAllExpanded(id === 95);
}

/**
 * The menu items about the playlist itself (ids 92 to 95).
 * @returns {Object[]}
 */
function playlistOwnItems() {
    return [
        { separator: true },
        { id: 94, text: "Fold all", disabled: !state.queue.some(function (q) { return q.expanded; }) },
        { id: 95, text: "Unfold all", disabled: state.queue.every(function (q) { return q.expanded; }) },
        { separator: true },
        { id: 92, text: "Rename playlist..." },
        { id: 93, text: "Delete playlist", disabled: state.lists.length < 2 }
    ];
}

/**
 * Shows the releases of the artist / label page that a release belongs to.
 * @param {Object} rel
 */
function showPageOf(rel) {
    const m = rel.url.match(/^https?:\/\/[^\/?#]+/i);
    if (!m || state.loadingPage) return;
    clearGridSelection();
    state.tab = "all";
    state.hoveredTarget = null;
    if (state.filterText) setFilterText("");
    urlSetText(m[0], m[0].length);
    if (state.baseUrl !== m[0] || state.releases.length === 0) loadBandcamp();
    window.Repaint();
}

/**
 * Context menu of a row of the playlist.
 * @param {number} x
 * @param {number} y
 * @param {Object} hit - a "head" or "track" hit target
 * @returns {boolean}
 */
function playlistRowMenu(x, y, hit) {
    const idx = hit.type === "head" ? null : hit.idx;
    if (!isRowSelected(hit.entry, idx)) { // like Windows: right click on a row outside the selection selects it
        selectRowOnly(hit.entry, idx);
        window.Repaint();
    }
    const rel = hit.entry.rel;
    const toMove = state.queue.filter(function (q) { return isRowSelected(q, null); }); // selected releases, in order
    const host = (rel.url.match(/^https?:\/\/([^\/?#]+)/i) || ["", ""])[1];
    let items;
    let toSave = []; // releases among several selected rows
    if (state.selList.length > 1) {
        toSave = state.selList.filter(function (s) { return s.idx === null; }).map(function (s) { return s.entry.rel; })
            .filter(function (r, i, all) { return all.indexOf(r) === i; });
        items = [];
        if (toSave.length > 0) {
            items.push({
                id: 10, text: "Save " + toSave.length + " release" + (toSave.length === 1 ? "" : "s") + " offline",
                disabled: toSave.every(isSaved)
            }, { separator: true });
        }
        if (toMove.length > 0) items = items.concat(listMenuItems("Move " + toMove.length + " release" + (toMove.length === 1 ? "" : "s") + " to", 200), [{ separator: true }]);
        items.push({ id: 1, text: "Remove " + state.selList.length + " selected items from playlist" });
    } else if (hit.type === "head") {
        const sb = saveButtonState(rel);
        items = [
            { id: 3, text: "Play release" },
            sb.state === "retry" ? { id: 7, text: "Retry failed tracks" } :
                { id: 6, text: sb.state === "save" ? "Save release offline" : (sb.state === "saving" ? sb.text : "Saved offline"), disabled: sb.state !== "save" },
            { separator: true },
            { id: 8, text: "Open on Bandcamp" }
        ];
        if (host) items.push({ id: 9, text: "Show all releases of " + host, disabled: state.loadingPage });
        items = items.concat([{ separator: true }], listMenuItems("Move to", 200), [{ separator: true }, { id: 2, text: "Remove from playlist" }]);
    } else {
        items = [{ id: 4, text: "Play track" }, { id: 5, text: "Remove track from playlist" }];
    }
    items.push({ separator: true });
    items = items.concat(playlistCommonItems());
    const id = showContextMenu(x, y, items);
    if (id === 1) removeSelectedRows();
    else if (id === 2) removeEntry(hit.entry);
    else if (id === 3) playRelease(hit.entry.rel, hit.entry);
    else if (id === 4) playTrack(hit.entry.rel, hit.idx, hit.entry);
    else if (id === 5) removeTrack(hit.entry, hit.idx);
    else if (id === 6) saveToLibrary(rel);
    else if (id === 7) retrySave(libFind(rel.url));
    else if (id === 8) openReleasePage(rel);
    else if (id === 9) showPageOf(rel);
    else if (id === 10) saveManyToLibrary(toSave);
    else if (id === 299) {
        const restore = playlistRestorer();
        const list = askNewList();
        if (list) moveToList(toMove, list, restore);
    } else if (id >= 200 && id < 299) moveToList(toMove, state.lists[id - 200]);
    else playlistCommonAction(id);
    return true;
}

/**
 * The menu item that adds the loaded artist / label page to the favorites or removes it (id 80).
 * @returns {Object}
 */
function favoritePageItem() {
    return { id: 80, text: favFind(state.baseUrl) ? "Remove " + state.baseUrl + " from favorites" : "Add " + state.baseUrl + " to favorites" };
}

/**
 * Context menu of a release of a grid (or of the selected releases, when it is one of them).
 * @param {number} x
 * @param {number} y
 * @param {Object} rel
 * @returns {boolean}
 */
function gridTileMenu(x, y, rel) {
    if (!isGridSelected(rel)) { // like Windows: right click outside the selection selects that release
        state.gridSelList = [rel];
        state.gridAnchor = rel;
        window.Repaint();
    }
    const isLib = state.tab === "lib";
    const shown = currentGridList();
    const sel = state.gridSelList.slice();
    let items = [];
    if (sel.length > 1) {
        const n = sel.length;
        items.push({ id: 1, text: "Send " + n + " releases to " + (state.lists.length > 1 ? listLabel() : "Bandcamp playlist") });
        items = items.concat(listMenuItems("Send " + n + " releases to", 300));
        if (isLib) items.push({ id: 2, text: "Remove " + n + " releases from saved releases (deletes files)" });
        else items.push({ id: 3, text: "Save " + n + " releases offline", disabled: sel.every(isSaved) });
    } else {
        const sb = saveButtonState(rel);
        items.push({ id: 4, text: "Play release" });
        items.push({ id: 1, text: "Send to " + (state.lists.length > 1 ? listLabel() : "Bandcamp playlist") + (queueFind(rel.url) ? " again" : "") });
        items = items.concat(listMenuItems("Send to", 300));
        if (isLib) items.push({ id: 2, text: "Remove from saved releases (deletes files)" });
        else items.push({ id: 3, text: sb.state === "save" ? "Save release offline" : "Saved offline", disabled: sb.state !== "save" });
        if (sb.state === "retry") items.push({ id: 5, text: "Retry failed tracks" });
    }
    items.push({ separator: true });
    items.push({ id: 6, text: "Add all " + shown.length + " releases shown to " + listLabel(), disabled: shown.length === 0 });
    const marked = isLib ? [] : markedReleases();
    if (marked.length > 0) items = items.concat(newReleaseItems(marked.length));
    if (!isLib && state.baseUrl) {
        items.push({ separator: true });
        items.push(favoritePageItem());
    }
    const id = showContextMenu(x, y, items);
    if (id === 80) {
        toggleFavorite();
    } else if (id === 70 || id === 71) {
        playlistFromNew(marked, id === 71, []);
    } else if (id === 1) {
        if (sel.length > 1) addManyToQueue(sel);
        else addToQueue(rel);
    } else if (id >= 300 && id <= 399) {
        const target = id === 399 ? askNewList() : state.lists[id - 300];
        if (target && sel.length > 1) addManyToQueue(sel, target);
        else if (target) addToQueue(rel, target);
    } else if (id === 2) {
        removeFromLibrary(sel);
        clearGridSelection();
    } else if (id === 3) {
        if (sel.length > 1) saveManyToLibrary(sel);
        else saveToLibrary(rel);
    } else if (id === 4) {
        playRelease(rel);
    } else if (id === 5) {
        retrySave(libFind(rel.url));
    } else if (id === 6) {
        addManyToQueue(shown);
    } else if (id === -1) {
        showStatusNotice("No context menu here: use middle-click");
    }
    return true;
}

/**
 * Context menu of the empty space of a grid.
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
function gridSpaceMenu(x, y) {
    const shown = currentGridList();
    let items = [
        { id: 1, text: "Add all " + shown.length + " releases shown to " + listLabel(), disabled: shown.length === 0 },
        { id: 2, text: "Select all (Ctrl+A)", disabled: shown.length === 0 }
    ];
    const marked = state.tab === "all" ? markedReleases() : [];
    if (marked.length > 0) items = items.concat(newReleaseItems(marked.length));
    if (state.tab === "all" && state.baseUrl) {
        items.push({ separator: true });
        items.push(favoritePageItem());
    }
    const id = showContextMenu(x, y, items);
    if (id === 80) toggleFavorite();
    else if (id === 70 || id === 71) playlistFromNew(marked, id === 71, []);
    else if (id === 1) addManyToQueue(shown);
    else if (id === 2) {
        state.gridSelList = shown.slice();
        window.Repaint();
    }
    return true;
}

/**
 * foobar callback: the panel is being closed or reloaded. Cancels timers and saves the state.
 */
function on_script_unload() {
    finishAllUndo(); // deletes the files of the saved releases that were removed a moment ago
    clearPendingTimer();
    cancelAwait();
    if (favCheckTimer) window.ClearTimeout(favCheckTimer);
    if (noticeTimer) {
        window.ClearTimeout(noticeTimer);
        noticeTimer = null;
    }
    saveConfig();
    clearCover();
}

// ===================== Start-up =====================
updateColours();
initSaveDir(); // the save folder chosen in Settings, before anything is cached
requestKeyboardInput();
cleanupThumbs();
cleanupTracks();
loadSavedState();
syncPlaying();
prepareResume();
scheduleFavCheck(FAV_CHECK_START);

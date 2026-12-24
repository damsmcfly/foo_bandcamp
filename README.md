# foo_bandcamp

A **JSplitter** panel for **foobar2000** that turns any Bandcamp artist or label page into a browsable, playable and
saveable catalogue, without leaving the player.

Search for an artist or label (or type its Bandcamp address), pick releases from a grid of covers, play them through foobar2000 with proper
tags (so scrobbling works), and save the ones you like offline to play them without a connection.

📖 **[Full documentation](https://damsmcfly.github.io/foo_bandcamp/)**. Also in the repository as [`docs/index.html`](docs/index.html).

<p align="center">
  <a href="docs/images/01.png"><img src="docs/images/01.png" width="400" alt="Artist / label tab: a label's releases as a grid of covers with an A–Z index"></a>
  <a href="docs/images/02.png"><img src="docs/images/02.png" width="400" alt="Playlist tab: several playlists, releases with their date, label, Bandcamp link and download icon, and an open tracklist"></a>
  <br>
  <a href="docs/images/03.png"><img src="docs/images/03.png" width="400" alt="Saved releases tab: releases saved on disk, sorted by artist"></a>
  <a href="docs/images/04.png"><img src="docs/images/04.png" width="400" alt="Favorite pages tab: artists and labels with their profile pictures"></a>
</p>

## Features

- Search all of Bandcamp from the address box: type a name and pick an artist, label, album or track from the list.
- Load any Bandcamp artist or label page (name.bandcamp.com, custom domains, or just name) and list all its releases, including a single-release artist. The address box remembers the last 15 pages loaded.
- Favorites: one click on the heart keeps an artist or label page in the Favorite pages tab, shown with its profile picture. The pages are checked once a day, and a badge shows how many new releases appeared; turn them into a playlist in two clicks.
- Header showing the playing track (or the release you selected): artwork, artist, title, release (click to copy), and buttons to the release's Bandcamp page, a Discogs search and a fuzzy MusicBrainz search.
- Filter box and multi-select in the grids: find releases as you type, select several and send them to the playlist or save them offline at once; Play release and Add all releases from the right-click menu.
- Several playlists side by side: create, rename and delete them, and drag releases from one to another.
- Undo: removing releases, tracks, favorites, playlists or saved releases can be taken back for 10 seconds (Undo button or Ctrl+Z).
- Real foobar2000 playback: tracks are downloaded, tagged (artist, title, album, track number, total tracks, album artist) and played as local files, so seeking, Next/Previous, playback order and Last.fm scrobbling behave normally. The next track is prepared as soon as a track starts, and playback continues through the playlist. The cover is placed next to the files, so foobar2000's Album Art Viewer shows it.
- Resume: the last track and position are remembered across restarts.
- Save offline: one click downloads a whole release and its cover into a tidy, configurable folder structure and plays without a connection. Saved releases are marked in the catalogue and play from their files.
- Robust downloads: expired stream links are refreshed and failed downloads retried, with a retry button when a track still fails. Bulk actions are paced to stay under Bandcamp's rate limits.
- Settings popup: save folder, file naming (presets or your own template), alphabetical index threshold, cover size, header height.
- Tooltips for titles cut short, follows your foobar2000 colours (Default UI, and Columns UI as a fallback) and updates live.
- Everything you set up (URL history, favorites, playlists, saved releases, settings, resume point) is remembered between sessions.


Four tabs
- Favorite pages: the artist and label pages you marked with the heart, as a grid of profile pictures; click one to load its releases.
- The artist or label page you loaded (the tab has its name): the whole catalogue as a grid, with the page's own header image on top, sorting, letter sections and an A–Z index for big catalogues.
- Saved releases: releases saved on disk, sorted by name / artist / date, with a letter or year index.
- Playlist: the releases you picked, with their date, label and Bandcamp link, collapsible, reorderable by drag and drop, with Windows-style multi-select (Ctrl/Shift), keyboard control, and the total number of tracks and playing time.

## Requirements

- Windows and a recent **foobar2000**.
- The **JSplitter** component (developed against **3.9.10**).
- Internet access.

## Installation

1. Install the **JSplitter** component in foobar2000 and restart foobar2000.
2. Download **[`foo_bandcamp.js`](https://github.com/damsmcfly/foo_bandcamp/releases/latest/download/foo_bandcamp.js)** (latest release; older versions are on the [Releases page](https://github.com/damsmcfly/foo_bandcamp/releases)) and put it somewhere permanent (for example your foobar2000 profile folder).
3. Enable *Layout → Enable layout editing mode*, right-click where you want the panel and insert a **JSplitter** panel
   (about 450 × 500 px or more works best).
4. Right-click the panel → **Configure…**, load or paste `foo_bandcamp.js`, then apply.
5. Leave layout editing mode, type a name and pick it in the list, or type a Bandcamp address (e.g. `ninjatune`) and press **GO**.

Settings, playlists, favorites and saved releases live in a `bandcamp-cache` folder in your foobar2000 profile. To update, replace the
script in the panel's configuration; your data is kept.

## A note on Bandcamp and artists

The panel reads public Bandcamp pages and uses the **streams Bandcamp itself serves for listening** (128 kbps MP3).
"Save offline" keeps copies of those streams for personal, offline listening; they are not the purchased
high-quality downloads. Please respect Bandcamp's terms of use, do not redistribute the files, and **support the artists
and labels you enjoy by buying their music**.

## License

[MIT](LICENSE) © 2026 damsmcfly

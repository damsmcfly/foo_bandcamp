# foo_bandcamp

A **JSplitter** panel for **foobar2000** that turns any Bandcamp artist or label page into a browsable, playable and
saveable catalogue, without leaving the player.

Type a Bandcamp address, press **GO**, pick releases from a grid of covers, play them through foobar2000 with proper
tags (so scrobbling works), and save the ones you like to a local library that works offline.

📖 **[Full documentation](https://damsmcfly.github.io/foo_bandcamp/)**. Also in the repository as [`docs/index.html`](docs/index.html).

<p align="center">
  <a href="docs/images/01.png"><img src="docs/images/01.png" width="260" alt="All releases tab: a label's releases as a grid of covers with an A–Z index"></a>
  <a href="docs/images/02.png"><img src="docs/images/02.png" width="260" alt="Playlist tab: releases with their tracklists and Save to local library buttons"></a>
  <a href="docs/images/03.png"><img src="docs/images/03.png" width="260" alt="Local library tab: saved releases sorted by artist"></a>
</p>

## Features

- Load any Bandcamp artist or label page (name.bandcamp.com, custom domains, or just name) and list all its releases, including a single-release artist. The address box remembers the last 10 pages loaded.
- Header showing the playing track (or the release you selected): artwork, artist, title, release (click to copy), and buttons to the release's Bandcamp page, a Discogs search and a fuzzy MusicBrainz search.
- Filter box and multi-select in the grids: find releases as you type, select several and send them to the playlist or the library at once; Play release and Add all releases from the right-click menu.
- Real foobar2000 playback: tracks are downloaded, tagged (artist, title, album, track number, total tracks, album artist) and played as local files, so seeking, Next/Previous, playback order and Last.fm scrobbling behave normally. The next track is prepared as soon as a track starts, and playback continues through the playlist. The cover is placed next to the files, so foobar2000's Album Art Viewer shows it.
- Resume: the last track and position are remembered across restarts.
- Save to local library: one click downloads a whole release and its cover into a tidy, configurable folder structure and makes it available offline. Saved releases are marked in the catalogue and play from their files.
- Robust downloads: expired stream links are refreshed and failed downloads retried, with a retry button when a track still fails. Bulk actions are paced to stay under Bandcamp's rate limits.
- Settings popup: save folder, file naming (presets or your own template), alphabetical index threshold, cover size, header height.
- Tooltips for titles cut short, follows your foobar2000 colours (Default UI, and Columns UI as a fallback) and updates live.
- Everything you set up (URL history, playlist, library, settings, resume point) is remembered between sessions.


Three tabs
- All Releases: the whole catalogue as a grid, with the page's own header image on top, sorting, letter sections and an A–Z index for big catalogues.
- Playlist: the releases you picked, collapsible, reorderable by drag and drop, with Windows-style multi-select (Ctrl/Shift) and removal.
- Local Library: releases saved on disk, sorted by name / artist / date, with a letter or year index.

## Requirements

- Windows and a recent **foobar2000**.
- The **JSplitter** component (developed against **3.9.10**).
- Internet access.

## Installation

1. Install the **JSplitter** component in foobar2000 and restart foobar2000.
2. Download **`foo_bandcamp.js`** and put it somewhere permanent (for example your foobar2000 profile folder).
3. Enable *Layout → Enable layout editing mode*, right-click where you want the panel and insert a **JSplitter** panel
   (about 450 × 500 px or more works best).
4. Right-click the panel → **Configure…**, load or paste `foo_bandcamp.js`, then apply.
5. Leave layout editing mode, type a Bandcamp address (e.g. `ninjatune`) and press **GO**.

Settings, playlist and library live in a `bandcamp-cache` folder in your foobar2000 profile. To update, replace the
script in the panel's configuration; your data is kept.

## A note on Bandcamp and artists

The panel reads public Bandcamp pages and uses the **streams Bandcamp itself serves for listening** (128 kbps MP3).
"Save to local library" keeps copies of those streams for personal, offline listening; they are not the purchased
high-quality downloads. Please respect Bandcamp's terms of use, do not redistribute the files, and **support the artists
and labels you enjoy by buying their music**.

## License

[MIT](LICENSE) © 2026 damsmcfly

# foo_bandcamp

A **JSplitter** panel for **foobar2000** that turns any Bandcamp artist or label page into a browsable, playable and
saveable catalogue, without leaving the player.

Type a Bandcamp address, press **GO**, pick releases from a grid of covers, play them through foobar2000 with proper
tags (so scrobbling works), and save the ones you like to a local library that works offline.

📖 **[Full documentation](https://damsmcfly.github.io/foo_bandcamp/)** (user guide, settings, files on disk,
troubleshooting, code structure). Also in the repository as [`docs/index.html`](docs/index.html).

<p align="center">
  <a href="docs/images/01.png"><img src="docs/images/01.png" width="260" alt="All releases tab: a label's releases as a grid of covers with an A–Z index"></a>
  <a href="docs/images/02.png"><img src="docs/images/02.png" width="260" alt="Playlist tab: releases with their tracklists and Save to local library buttons"></a>
  <a href="docs/images/03.png"><img src="docs/images/03.png" width="260" alt="Local library tab: saved releases sorted by artist"></a>
</p>

## Features

- Load any Bandcamp artist or label page and browse all its releases as a grid, with sorting, an A–Z index, a filter
  box and multi-select.
- Build a playlist of releases (drag to reorder, Ctrl/Shift multi-select, right-click menus).
- Real foobar2000 playback: tracks are tagged and played as local files, so seeking, Next/Previous, Last.fm scrobbling
  and the Album Art Viewer all work. Resume where you stopped, even after a restart.
- Save releases to a local library (configurable folders and file names) and play them offline.
- Header with the playing track and quick links to Bandcamp, Discogs and MusicBrainz.
- Retries failed downloads, stays gentle with Bandcamp's rate limits, and follows your foobar2000 colours.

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

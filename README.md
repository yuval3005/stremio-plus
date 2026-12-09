<p align="center">
  <img src="assets/images/icon_512x512.png" width="140" alt="Stremio Plus">
</p>

<h1 align="center">Stremio Plus</h1>

<p align="center">
  A better-looking, faster-to-use Stremio, with proper filters, a big Download button,<br>
  Hebrew titles and search, a Suggestions tab, and its own built-in streaming engine.
</p>

## Download

| | |
|---|---|
| **Windows** (installer, adds a desktop icon) | [**Download Stremio-Plus-Windows-Installer.exe**](https://github.com/yuval3005/stremio-plus/releases/latest/download/Stremio-Plus-Windows-Installer.exe) |
| **Linux** (AppImage) | [**Download Stremio-Plus-Linux.AppImage**](https://github.com/yuval3005/stremio-plus/releases/latest/download/Stremio-Plus-Linux.AppImage) |
| **Android phone / Android TV** | [**Download Stremio-Plus-Android.apk**](https://github.com/yuval3005/stremio-plus/releases/latest/download/Stremio-Plus-Android.apk) |

All builds: [Releases page](https://github.com/yuval3005/stremio-plus/releases/tag/latest). You need to be signed in to GitHub to download, because this repository is private.

- **Windows:** run the installer. If Windows shows a blue "protected your PC" screen, click *More info*, then *Run anyway* (the app isn't code-signed).
- **Linux:** make it runnable once (`chmod +x Stremio-Plus-Linux.AppImage`, or right-click → Properties → allow executing), then double-click it. On Ubuntu 22.04 or newer you may need `sudo apt install libfuse2`.
- **Android:** open the `.apk` on the device and allow "install unknown apps" once. If the icon looks old after an update, uninstall the old version first.

## What's different from Stremio

- **Discover filters:** pick several genres at once ("has all" / "has any"), filter by year and rating, hide what you've watched, and combine it all with New / Popular.
- **Stream picker:** hides low-seed torrents and service rips, filter by resolution, sort, and a **Best pick** label.
- **Download button** on every stream, with a **Library → Downloaded** page (Windows): choose a folder once, sort, search, and play your downloads.
- **Suggestions tab:** give it titles you like and get 3 top picks plus 3 other choices, movies and series together.
- **Hebrew:** Hebrew interface, official Hebrew titles, search in Hebrew with suggestions as you type.
- **Built-in streaming engine** (open source, WebTorrent) on Windows and Android, so no second app is needed. On Windows you can switch to your installed Stremio's engine in *Settings → Streaming*.
- **Android:** works on Android TV, and the phone's Back button goes back one screen. For the widest video format support (DTS, HEVC, 24 fps on TVs), choose an external player like Just Player or VLC in *Settings → Player*.

## Known limits

- The built-in engine sends files as they are. It can't convert unsupported video or audio formats on the fly.
- The Downloaded page is Windows-only for now.
- iPhone / iPad is not available.

## Build it yourself

Every push to `main` builds everything automatically (see the *Actions* tab) and updates the **latest** release. To run it locally for development:

```
pnpm install
pnpm start
```

Based on the open-source [stremio-web](https://github.com/Stremio/stremio-web). Not affiliated with Stremio.

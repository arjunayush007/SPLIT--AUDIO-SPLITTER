# SPLIT for Windows

Listen to two browser tabs or WAV files at once. Put one in each ear of a stereo headset, or give two listeners their own stereo outputs.

![SPLIT live tab controls](docs/live.png)

**Created by [arjunayush007](https://github.com/arjunayush007)**

[Download the Windows installer](https://github.com/arjunayush007/SPLIT--AUDIO-SPLITTER/releases/download/v1.0.0/SPLIT-Setup-1.0.0.msi) | [Release files and checksums](https://github.com/arjunayush007/SPLIT--AUDIO-SPLITTER/releases/tag/v1.0.0) | [Quick start](docs/Quickstart.txt)

## Install on Windows

1. Use a 64-bit Windows PC with .NET Framework 4.8 and Brave or Chrome. For one headset, use stereo playback and turn off Windows mono audio. For two listeners, check that Windows lists two separate playback devices.
2. Download the **.msi** file linked above. It includes SPLIT, its audio libraries, the spoken demo, the quick start and the optional browser extension. No development tools are required.
3. If upgrading, pause both players, release both shares and close SPLIT. Run the MSI and follow the prompts. Open **SPLIT** from the Start menu and choose your browser.
4. For playback buttons inside SPLIT, follow [Optional YouTube playback controls](#optional-youtube-playback-controls). Basic routing works without the extension.

The installer is unsigned. To verify the download, open PowerShell in the download folder and compare the result with the MSI entry in SHA256SUMS.txt from the release.

~~~powershell
Get-FileHash .\SPLIT-Setup-1.0.0.msi -Algorithm SHA256
~~~

## Start listening

1. Open two media tabs in the same browser profile as SPLIT. Pause both players.
2. Start at low volume. In **WAV files**, use **Play demo** to check the spoken left and right channels. Stop the demo.
3. In **Live tabs**, select **Split earbuds**. Choose a different tab for each ear and enable **Share tab audio** each time. Start both players.
4. Pause the players before releasing shares or switching modes. Releasing restores regular browser playback at its original volume, even for a muted source.

Click the browser name to switch browsers. If the saved browser stops launching, run **Choose browser.cmd** from the installation folder. Other browsers need compatible tab audio capture. Some protected media cannot be captured.

## New in 1.0

With the mixer focused, use these shortcuts or the on-screen controls.

| Key | Action |
| --- | --- |
| 1 or 2 | Mute or restore one live source without moving its volume slider |
| M | Mute both live sources and restore their previous mute states on the next press |
| S | Exchange two live tabs between ears without sharing again in Split earbuds mode |
| C | Toggle compact view |

Mute keeps playback running. Pause holds your place.

## Two listeners

![Separate Windows output selectors](docs/dual.png)

Connect both outputs before choosing **Two headphones**. Select different Windows playback devices for A and B. A headset and speakers work too. A passive splitter exposes one output. Bluetooth support depends on the adapter and drivers, and latency can affect video sync.

Run the demo again. A should hear the left voice in both ears and B should hear the right voice in both ears. Stop the demo and share one tab per device. If a device disconnects, pause that tab, refresh outputs, select the device and reconnect. Release a working share before changing its output.

## Optional YouTube playback controls

In Brave or Chrome, open **brave://extensions** or **chrome://extensions**, enable Developer mode and choose **Load unpacked**. Select **%LOCALAPPDATA%\Programs\SPLIT\MediaControls**. Keep only one copy enabled. Restart SPLIT and reload YouTube or YouTube Music tabs.

The extension pairs each captured tab with its player so that Play, Pause, Previous and Next target the correct tab. Queue controls depend on the site and playlist. Keep the extension folder in place while using it. Remove the extension separately when uninstalling SPLIT through Windows Settings.

## Local audio and privacy

- **WAV files** accepts mono or stereo PCM and floating-point WAV files up to 256 MiB each. Choose one per side and use **Play split**. The shorter track falls silent when it finishes.
- **Windows mixer** changes system audio settings that can persist after exit. SPLIT routes shared tabs and selected files. It cannot assign arbitrary native applications to ears.
- SPLIT.exe serves Desktop.html over 127.0.0.1 on this computer. Keep the browser window open. SPLIT does not record or upload streams. The sites playing your media still use their usual network connections.
- In ear mode, tabs.js mixes each source down to one channel and sends it to the corresponding ear. In two-device mode, desktop.js and stereo.js send separate stereo blocks over local WebSockets. src/Dual.cs checks the session token and device IDs and feeds one WASAPI player per output. WAV data goes over loopback to the Windows process for local playback.

## Build from source

Use Windows 11 x64 with .NET Framework 4.8, Windows PowerShell, curl and tar. Run these commands from the repository root in PowerShell. The first build needs internet access. restore.cmd downloads pinned NuGet packages and checks SHA-256 digests. See [NAudio license](NAudio-license.txt) for the audio library.

~~~powershell
.\build.cmd
.\test.cmd
.\build.cmd installer
~~~

The app is SPLIT.exe in the repository root. The installer build uses WiX 3.14.1 and writes dist\SPLIT-Setup-1.0.0.msi. Keep the app beside its runtime files or use the installer.

For the browser tests, install Node.js 22 and run the following.

~~~powershell
npm ci --ignore-scripts
npx playwright install chromium --no-shell
npm test
~~~

The Windows workflow builds the MSI, runs native checks and browser tests, and saves the installer as a workflow artifact. Browser tests use simulated sources. For a physical check, repeat the spoken demo on each configuration and confirm the routing by ear.

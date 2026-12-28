# RF Explorer RackPRO plugin for SoundBase

[Español](README.es.md)

Use an **RF Venue RF Explorer RackPRO** as a live-scan source in **SoundBase
Desktop**, over USB, on Windows and macOS. No other RF Explorer software needed.

## Install

### From the SoundBase Lab

Once the plugin is listed, open **Plugins** in SoundBase Desktop, find
**RF Explorer RackPRO** and install it.

### By hand

1. Download the `.zip` from [Releases](../../releases/latest).
2. Make a folder called `SoundBase-Plugins` in your home folder and extract the zip into it.
3. Quit SoundBase completely, tray icon included, and start it like this every time:

   **Windows** (PowerShell)

   ```powershell
   $env:SB_PLUGIN_DIRS = "$HOME\SoundBase-Plugins"; & "$env:LOCALAPPDATA\SoundBasePro\current\SoundBase Desktop.exe"
   ```

   **macOS** (Terminal)

   ```sh
   SB_PLUGIN_DIRS="$HOME/SoundBase-Plugins" open -a "SoundBase Desktop"
   ```

On macOS, the first time only, clear the "downloaded from the internet" mark
from that one folder, because the plugin is not signed by Apple:

```sh
xattr -dr com.apple.quarantine ~/SoundBase-Plugins
```

If the unit is not detected, install the
[Silicon Labs CP210x driver](https://www.silabs.com/developers/usb-to-uart-bridge-vcp-drivers).

## Use

1. Connect and switch on the RackPRO. Close any other program that uses it.
2. In the plot, open the gear in the live-scan group and pick **RF Explorer RackPRO**.
3. Set the range and the points, and start.

| Range | Points | One point every | Time per sweep |
|---|---|---|---|
| 470-608 MHz | 672 | 206 kHz | 0.65 s |
| 470-608 MHz | 2016 | 69 kHz | 2 s |
| 470-608 MHz | 4032 | 35 kHz | 5 s |
| 10 MHz | 224 | 45 kHz | 0.3 s |

A peak can land up to half a step from the real frequency, plus a little for the
modulation. Coordinate with the frequency on the transmitter, not the peak.

A project saved on one computer opens on another: if the saved port does not
exist there, the plugin uses the RackPRO that is connected.

## Tested

| | |
|---|---|
| Unit | One RackPRO, model code 3, firmware 1.11E |
| Windows 64-bit | Working in SoundBase with the unit |
| macOS Intel | Working in SoundBase with the unit |
| macOS Apple silicon | Declared as supported; **not yet tried with a unit** |

Two wireless microphones, at 486.975 and 545.875 MHz, read within 25 kHz.

A handheld RF Explorer WSUB1G reports the same model code, so it will probably
show up as a RackPRO. That has not been tested. Other RF Explorer models have
their own plugins.

## Troubleshooting

- **It is not listed:** check the cable, the driver, and that the unit is set to 500 Kbps in its Config menu.
- **It is listed but does not start:** another program or zone may hold the port.
- **Logs:** SoundBase, Plugins, RF Explorer RackPRO, Logs. Please include them, and the firmware version, when you open an issue.

A plugin runs with your user's permissions. Install only plugins whose author you trust.

## Development

```sh
npm install
npm run doctor
npm test                      # against a simulated unit
RFE_FAKE=1 npm run smoke      # boots the plugin as SoundBase does
```

## Credits and licence

Derived from the [RF Explorer Pro Audio Edition plugin](https://github.com/gainmedialab/rf_explorer_pro_audio_plugin)
by Gain Media Lab and the [WSUB1G+ plugin](https://github.com/soundbase-lab/RFExplorer-Plugin)
by SoundBase Lab. Segmented sweeps and RackPRO support were written with the help of Claude.

[Business Source License 1.1](LICENSE): for use with SoundBase only. Not
affiliated with RF Venue, RF Explorer or SoundBase.

# Plugin RF Explorer RackPRO para SoundBase

[English](README.md)

Usa un **RF Explorer RackPRO de RF Venue** como fuente de escaneo en vivo en
**SoundBase Desktop**, por USB, en Windows y macOS, sin otro programa de RF Explorer.

## Instalación

### Desde el Lab de SoundBase

Cuando el plugin esté publicado ahí, abre **Plugins** en SoundBase Desktop,
busca **RF Explorer RackPRO** e instálalo.

### A mano

1. Descarga el `.zip` desde [Releases](../../releases/latest).
2. Crea una carpeta `SoundBase-Plugins` en tu carpeta de usuario y extrae ahí el zip.
3. Cierra SoundBase por completo, también junto al reloj, y ábrelo siempre así:

   **Windows** (PowerShell)

   ```powershell
   $env:SB_PLUGIN_DIRS = "$HOME\SoundBase-Plugins"; & "$env:LOCALAPPDATA\SoundBasePro\current\SoundBase Desktop.exe"
   ```

   **macOS** (Terminal)

   ```sh
   SB_PLUGIN_DIRS="$HOME/SoundBase-Plugins" open -a "SoundBase Desktop"
   ```

En macOS, solo la primera vez, quita la marca de "descargado de internet" a esa
única carpeta, porque el plugin no está firmado por Apple:

```sh
xattr -dr com.apple.quarantine ~/SoundBase-Plugins
```

Si no se detecta el equipo, instala el
[driver Silicon Labs CP210x](https://www.silabs.com/developers/usb-to-uart-bridge-vcp-drivers).

## Uso

1. Conecta y enciende el RackPRO. Cierra cualquier otro programa que lo use.
2. En el plot, abre el engranaje de live scan y elige **RF Explorer RackPRO**.
3. Ajusta el rango y los puntos, e inicia.

| Rango | Puntos | Un punto cada | Tiempo por barrido |
|---|---|---|---|
| 470-608 MHz | 672 | 206 kHz | 0,65 s |
| 470-608 MHz | 2016 | 69 kHz | 2 s |
| 470-608 MHz | 4032 | 35 kHz | 5 s |
| 10 MHz | 224 | 45 kHz | 0,3 s |

El pico puede caer hasta medio paso lejos de la frecuencia real, y un poco más
por la modulación. Coordina con la frecuencia que marca el transmisor, no con la del pico.

Un proyecto guardado en un computador abre en otro: si el puerto guardado no
existe ahí, el plugin usa el RackPRO que esté conectado.

## Probado con

| | |
|---|---|
| Equipo | Un RackPRO, código de modelo 3, firmware 1.11E |
| Windows 64 bits | Funciona en SoundBase con el equipo |
| macOS Intel | Funciona en SoundBase con el equipo |
| macOS Apple Silicon | Declarado como compatible; **aún sin probar con un equipo** |

Dos micrófonos inalámbricos, en 486.975 y 545.875 MHz, se leyeron con menos de 25 kHz de diferencia.

Un RF Explorer WSUB1G de mano informa el mismo código, así que probablemente
aparezca como RackPRO. No se ha probado. Los demás modelos tienen sus propios plugins.

## Problemas

- **No aparece:** revisa el cable, el driver y que el equipo esté a 500 Kbps en su menú Config.
- **Aparece pero no inicia:** otro programa o zona puede estar usando el puerto.
- **Registro:** SoundBase, Plugins, RF Explorer RackPRO, Logs. Inclúyelo junto con el firmware si abres un issue.

Un plugin se ejecuta con los permisos de tu usuario. Instala solo los de autores en quienes confíes.

## Créditos y licencia

Derivado del [plugin Pro Audio Edition](https://github.com/gainmedialab/rf_explorer_pro_audio_plugin)
de Gain Media Lab y del [plugin WSUB1G+](https://github.com/soundbase-lab/RFExplorer-Plugin)
de SoundBase Lab. El barrido por tramos y el soporte del RackPRO se escribieron con ayuda de Claude.

[Business Source License 1.1](LICENSE): solo para usar con SoundBase. Sin
relación con RF Venue, RF Explorer ni SoundBase.

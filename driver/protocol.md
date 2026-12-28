# RF Explorer UART protocol, as the RackPRO speaks it

Vendor reference: [UART API interface specification](https://github.com/RFExplorer/RFExplorer-for-.NET/wiki/RF-Explorer-UART-API-interface-specification).
Everything marked *measured* was seen on one RackPRO, firmware **1.11E**.

500 000 baud, 8N1, over a Silicon Labs CP2102 bridge. Only three commands are sent:

| Body | Meaning |
|---|---|
| `C0` | request model and configuration |
| `C2-F:<start>,<stop>,<top>,<bottom>` | set the range, kHz |
| `C+<byte>` | on-board calculator; 0 is a plain sweep |

*Measured:*

- Model code 3, no expansion board, 240-960 MHz, widest span 300 MHz.
- Every sweep has 224 points. The count is read from the unit, not assumed.
- A new range is echoed about three times. Sweeps that arrive before the echo belong to the old range.
- RBW follows the point spacing: 48 kHz at 45 kHz steps, 250 kHz at 205 kHz steps.
- The unit reported an amplitude offset of -100 dB. Samples do not include it and the plugin leaves it out.

To give SoundBase more than 224 points, the range is cut into segments that are
swept in turn and joined into one trace.

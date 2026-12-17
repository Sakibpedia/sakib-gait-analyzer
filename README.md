# Sakib Gait Analyzer

AI video-based gait and movement pattern analysis for physiotherapy and clinical assessment.
It analyses live camera video or any uploaded walking video and produces the full **Sakib Gait Report**.

**Copyright © 2026 S M Nazmuz Sakib. All rights reserved.**

Inspired by the undergraduate thesis of S M Nazmuz Sakib — *"Comparing Artificial Intelligence Models for Video-Based Gait and Movement Pattern Analysis"* (Department of Physiotherapy, Institute of Medical Technology, Mirpur-12, Dhaka; Faculty of Medicine, University of Dhaka).

---

## What it does

- **Input:** live camera capture or an uploaded video of any length (MP4, WebM, MOV and more).
- **On-device AI:** MediaPipe Pose Landmarker (bundled, offline) tracks 33 body landmarks. All analysis runs on the device; no video leaves the device.
- **Analysis engine:** heel-strike and toe-off detection, complete gait cycles, spatiotemporal parameters (speed, cadence, stride/step length, stance/swing, single/double support), sagittal hip/knee/ankle kinematics, symmetry indices, variability, posture and arm swing.
- **Sakib Gait Report — 16 sections:**
  1. Patient & session information with **Report No.** and document control
  2. Executive summary with Gait Health Score, fall risk and key points
  3. Spatiotemporal analysis with charts and reference ranges
  4. Gait cycle and phase analysis
  5. Kinematic analysis (hip, knee, ankle, posture, trunk, arm swing)
  6. Symmetry, variability and gait profile radar
  7. Clinical findings — each finding gets a reference (F01, F02 …), severity, **timestamp (time, frame, cycle, limb)** and clinical significance
  8. **Annotated analysis images** — several figures from the analysed recording with **biomechanical and kinesiological marking and pointing**: skeleton, joint-angle arcs, ground line, line of gravity, stride span, muscle-group callouts and flagged-finding markers
  9. **Percentage changes and potential disease conditions** — percentage change from the normal limit, specific reason, timestamp and rule-based probability
  10. **Biomechanical and kinesiological analysis** — load sharing, push-off, foot clearance, muscle groups by gait phase
  11. **Orthopaedic considerations**
  12. **Future disease risk if this gait pattern is maintained** — with timeframe and prevention
  13. **Possible previous conditions and history to confirm**
  14. **Other contributing factors** (pain, footwear, fatigue, vision, medication, environment, recording quality, gait aids …)
  15. Clinical interpretation and recommendations
  16. Technical quality, limitations, document identification, signatures and disclaimers

Every report has a unique **Report No.** (for example `SGR-261216-WH3I`), the program logo, copyright and thesis attribution.

> This software is a clinical decision-support tool. It is not a diagnosis. All probabilities and risks are rule-based estimates from 2D video landmarks and must be confirmed by a qualified clinician.

## Downloads

| File | Platform |
| --- | --- |
| `dist/win/Sakib-Gait-Analyzer-Setup-1.0.0.exe` | Windows installer |
| `dist/win/Sakib-Gait-Analyzer-Portable-1.0.0.exe` | Windows portable (no install) |
| `dist/Sakib-Gait-Analyzer-1.0.0.apk` | Android 7.0+ |
| `dist/Sample-Sakib-Gait-Report.pdf` | Sample report |

Installers larger than GitHub's 100 MB file limit are attached to **Releases** instead of the repository tree.

The Windows builds are not code-signed, so Windows SmartScreen may ask you to confirm before running them.
The Android APK is signed with a local release key; enable "Install unknown apps" for your file manager to install it.

## Project layout

```
app/                 Web app (HTML/CSS/JS) used by Electron and Android WebView
  index.html
  css/               styles.css, report.css
  js/
    brand.js         Logo (embedded) + copyright strings
    gait-core.js     Pose series, heel strikes, cycles, kinematics, symmetry, variability
    gait-clinical.js Flags, gait patterns, score, fall risk, recommendations
    gait-advanced.js Percentage deviations with timestamps, disease conditions,
                     biomechanics, kinesiology, orthopaedics, future risks, prior conditions
    figures.js       Annotated report figures (biomechanical / kinesiological / clinical marking)
    charts.js        Canvas charts
    report.js        Sakib Gait Report builder + PDF/JSON/CSV export
    pose.js          MediaPipe Pose Landmarker wrapper
    app.js           UI controller, camera recording, video analysis, history, autotest
  assets/            logo.png, icon.png
  vendor/            MediaPipe WASM, pose model, jsPDF, html2canvas (offline)
electron/            Electron main process, preload, native PDF export
android/             Android WebView shell (Gradle project)
scripts/             prepare-vendor.mjs, make-brand.py, build-apk.mjs
build/               App icons (icon.png, icon.ico)
dist/                Built APK, sample report, Windows installers in dist/win
```

## Build from source

Requirements: Node.js 20+, Python 3 with Pillow (only to regenerate the logo/icons), Java 21 and Android SDK (only for the APK).

```bash
npm ci --registry=https://registry.npmmirror.com
npm run prepare:vendor         # copies pose model/WASM and PDF libraries into app/vendor
python scripts/make-brand.py "G:/ZZZ/58/Profile 2.png"   # optional: rebuild logo + icons

npm start                      # run the desktop app in development

# Windows installer + portable (output in dist/win)
CSC_IDENTITY_AUTO_DISCOVERY=false npm run build:win

# Android APK (output in dist/)
ANDROID_HOME=C:/Android/sdk JAVA_HOME="C:/Program Files/Eclipse Adoptium/jdk-21.0.13.10002-hotspot" npm run build:apk
```

## Autotest / regression check

```bash
SAKIB_TEST_PDF="D:/Job/sakib-gait-analyzer/test/out/Sakib_Gait_Report.pdf" \
./node_modules/electron/dist/electron.exe . --autotest \
  --video "D:/Job/sakib-gait-analyzer/test/walk_n7.mp4" \
  --out "D:/Job/sakib-gait-analyzer/test/out/normal.json" \
  --shot "D:/Job/sakib-gait-analyzer/test/out/normal.png"
```

The autotest analyses the video headlessly in Electron, writes the full analysis JSON, saves the annotated figures (`fig_1.jpg` …), UI screenshots and the PDF report.

## Licence and copyright

Copyright © 2026 S M Nazmuz Sakib. All rights reserved.
Inspired by the undergraduate thesis of S M Nazmuz Sakib.

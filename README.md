# Sakib Gait Analyzer

AI video-based gait and movement pattern analysis for physiotherapy and clinical assessment.
It analyses live camera video or any uploaded walking video and produces the full **Sakib Gait Report**.

**Copyright © 2026 S M Nazmuz Sakib. All rights reserved.**

Inspired by the undergraduate thesis of S M Nazmuz Sakib — *"Comparing Artificial Intelligence Models for Video-Based Gait and Movement Pattern Analysis"* (Department of Physiotherapy, Institute of Medical Technology, Mirpur-12, Dhaka; Faculty of Medicine, University of Dhaka).

---

## What it does

- **Input:** live camera capture or an uploaded video of any length (MP4, WebM, MOV and more).
- **On-device AI (v2.0):** MediaPipe Pose Landmarker (bundled, offline) tracks up to **3 people per frame** with 33 body landmarks in 2D image space and 3D world space. All analysis runs on the device; no video leaves the device.
- **Analysis engine v2.0:** zero-lag 4th-order Butterworth filter (6 Hz), visibility gating and gap interpolation, camera viewing-angle estimate from 3D world landmarks (obliquity), oblique-corrected sagittal kinematics, hip-relative step/stride length and speed = step length × cadence ÷ 60, dynamic per-frame stature scale, moving-camera / panning compensation, recording quality gate ("Suboptimal (Perspective/Motion Detected)"), bounded Gait Health Score and quality-dampened probabilities.
- **Multi-person video:** people walking at the same time are tracked separately. The person with the most frames becomes the main report; the other walkers are analysed separately and saved to History (Report No. + summary are listed in section 1 of the main report).
- **Sakib Gait Report — 22 sections:**
  1. Patient & session information with **Report No.**, document control and multi-person note
  2. Executive summary with Gait Health Score, fall risk, screening quality and key points
  3. Spatiotemporal analysis with charts, reference ranges and **what to change** targets
  4. Gait cycle and phase analysis with targets
  5. Kinematic analysis (hip, knee, ankle, posture, trunk, arm swing) with targets
  6. Symmetry, variability and gait profile radar with targets
  7. Clinical findings — each finding gets a reference (F01, F02 …), severity, **timestamp (time, frame, cycle, limb)** and clinical significance
  8. **Physiotherapy, rehabilitation & action plan** — problem list, SMART goals, 3-phase progressive plan and home exercises
  9. **Percentage changes and potential disease conditions** — percentage change from the normal limit, specific reason, timestamp, rule-based probability, general clinical summary and red flags
  10. **Biomechanical and kinesiological analysis** — load sharing, energy cost, joint loading, muscle length / tension / action table with exercises
  11. **Orthopaedic considerations** — including **hip body-shape type** (gynecoid-like, android-like, anthropoid-like, platypelloid-like) with the measured reason why, and hip analysis
  12. **Future disease risk if this gait pattern is maintained** — with timeframe and prevention
  13. **Possible previous conditions and history to confirm**
  14. **Other contributing factors** (pain, footwear, fatigue, vision, medication, environment, recording quality, gait aids …)
  15. Clinical interpretation and recommendations
  16. Technical quality, assumptions and limitations
  17. **Neurological analysis** — stroke/hemiparesis, parkinsonian, neuropathy/foot drop, ataxia, spasticity screens
  18. **Gluteal muscle strength analysis** — gluteus medius & maximus video-based estimates with exercises
  19. **Psychological & psychosocial analysis** — fear of falling, anxiety, mood, attention, pain avoidance, participation
  20. **Specialized clinical analysis** — osteoarthritis, frailty, antalgic, lumbar, falls, post-operative and other focused screens
  21. **Appearance, clothing, footwear, dermatological & anthropological analysis** — clothing / hair / shoe / skin colours, clothing–background contrast, footwear type and heel, shoulder & hip widths, build, BMI, visible-skin and eye notes
  22. **Appendix — Movement Figure Atlas** — **15 annotated figures** (biomechanical, kinesiological, clinical finding marking and **3D skeletal views** — side and oblique 3D motion reconstruction), each with an **analysis and what-to-change note beside the figure**

  The report ends with the logo and the credits **“Software Build by S M Nazmuz Sakib.”** and **“Report by Sakib Gait Analyzer, by S M Nazmuz Sakib”**. Figures are only embedded in the report; the app never forces image downloads.

Every report has a unique **Report No.** (for example `SGR-261216-WH3I`), the program logo, copyright and thesis attribution.

> This software is a clinical decision-support tool. It is not a diagnosis. All probabilities and risks are rule-based estimates from video landmarks and must be confirmed by a qualified clinician.

## Downloads

| File | Platform |
| --- | --- |
| `dist/win/Sakib-Gait-Analyzer-Setup-2.0.0.exe` | Windows installer |
| `dist/win/Sakib-Gait-Analyzer-Portable-2.0.0.exe` | Windows portable (no install) |
| `dist/Sakib-Gait-Analyzer-2.0.0.apk` | Android 7.0+ |
| `dist/Sample-Sakib-Gait-Report.pdf` | Sample report (v2.0, 15 figures) |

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
    appearance.js    Clothing / skin / shoe colours, footwear, body proportions, skin & eye notes
    gait-extended.js Physiotherapy plan, kinesiology muscle table, extra biomechanics, hip type,
                     gluteal strength, neurological, psychological, specialized clinical screens,
                     appearance section and per-section "what to change / ideal" suggestions
    figures.js       Annotated report figures (biomechanical / kinesiological / clinical marking)
                     + 3D skeletal motion views (side and oblique) + per-figure analysis text
    charts.js        Canvas charts
    report.js        Sakib Gait Report builder (22 sections + figure atlas + credits) + PDF/JSON/CSV export
    pose.js          MediaPipe Pose Landmarker wrapper (up to 3 poses per frame, 2D + 3D world)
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

The autotest analyses the video headlessly in Electron and writes the full analysis JSON (spatiotemporal, kinematics, clinical, advanced, appearance, extended, multi-person summary and 15 figure records with analysis text) and a UI screenshot. It writes the PDF report to `SAKIB_TEST_PDF` when that variable is set. Figure JPEG files are not downloaded by the app or the autotest by default (set `SAKIB_SAVE_FIGS=1` only for debugging).

Test clips used for v2.0 (in `test/`, git-ignored): `walk_n7.mp4` (oblique, moving camera, 3 walks), `walk_l7.mp4`, `two_people.mp4` (two walkers side by side), `far_to_close.mp4` (far-to-close zoom), plus `d3.mp4` (vertical street view, partly occluded).

## Licence and copyright

Copyright © 2026 S M Nazmuz Sakib. All rights reserved.
Inspired by the undergraduate thesis of S M Nazmuz Sakib.

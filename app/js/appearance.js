/* ============================================================================
 * Sakib Gait Analyzer — appearance.js (v2.0)
 * Estimates visible appearance factors from one clear video frame + body landmarks:
 * clothing / hair / shoe colours, apparent skin tone, clothing-background contrast,
 * footwear type estimate, body proportions (shoulder, hip, leg length), simple
 * dermatology & eye visibility notes.
 * These are visual screening estimates from video pixels, not medical tests.
 * ========================================================================== */
(function (global) {
  'use strict';

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function median(a) { const v = a.filter(isNum).sort(function (x, y) { return x - y; }); if (!v.length) return NaN; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; }
  function mean(a) { const v = a.filter(isNum); return v.length ? v.reduce(function (x, y) { return x + y; }, 0) / v.length : NaN; }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    let h = 0, s = 0;
    if (mx !== mn) {
      const d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h: h, s: s, l: l };
  }
  function hex(r, g, b) { return '#' + [r, g, b].map(function (x) { return ('0' + Math.round(clamp(x, 0, 255)).toString(16)).slice(-2); }).join(''); }

  function colorName(rgb) {
    const c = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    const l = c.l, s = c.s, h = c.h;
    if (l < 0.10) return 'Black';
    if (l > 0.90 && s < 0.2) return 'White';
    if (s < 0.12) return l < 0.25 ? 'Charcoal / dark grey' : l < 0.5 ? 'Grey' : l < 0.78 ? 'Light grey' : 'Off-white';
    if (l < 0.16) return 'Very dark (' + hueName(h) + ')';
    if (l < 0.28 && s < 0.55) return 'Dark ' + hueName(h).toLowerCase() + ' / brown';
    if (l > 0.78 && s < 0.35) return 'Pale ' + hueName(h).toLowerCase();
    if (h < 15 || h >= 345) return l < 0.4 ? 'Dark red / maroon' : 'Red';
    if (h < 40) return l < 0.4 ? 'Brown / rust' : (s < 0.45 && l > 0.6 ? 'Beige / tan' : 'Orange-brown');
    if (h < 65) return l < 0.35 ? 'Olive / dark khaki' : (l > 0.7 ? 'Cream / yellow' : 'Yellow / khaki');
    if (h < 160) return l < 0.35 ? 'Dark green' : (l > 0.7 ? 'Light green' : 'Green');
    if (h < 200) return l < 0.35 ? 'Teal / dark cyan' : 'Cyan / teal';
    if (h < 255) return l < 0.35 ? 'Navy / dark blue' : (l > 0.7 ? 'Light blue' : 'Blue');
    if (h < 290) return l < 0.35 ? 'Dark purple' : 'Purple / violet';
    return l < 0.4 ? 'Dark pink / mauve' : 'Pink / magenta';
  }
  function hueName(h) {
    if (h < 15 || h >= 345) return 'red'; if (h < 40) return 'orange'; if (h < 65) return 'yellow';
    if (h < 160) return 'green'; if (h < 200) return 'cyan'; if (h < 255) return 'blue';
    if (h < 290) return 'purple'; return 'pink';
  }

  function skinTone(rgb) {
    const c = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    let tone, hexTone;
    if (c.l > 0.78) tone = 'Very fair / light';
    else if (c.l > 0.66) tone = 'Fair / light';
    else if (c.l > 0.50) tone = 'Light brown / wheatish';
    else if (c.l > 0.34) tone = 'Medium brown / olive';
    else tone = 'Dark brown';
    /* Fitzpatrick-like broad group: only a rough visual estimate from video */
    const group = c.l > 0.78 ? 'I–II' : c.l > 0.66 ? 'II–III' : c.l > 0.50 ? 'III–IV' : c.l > 0.34 ? 'IV–V' : 'V–VI';
    return { tone: tone, group: group, luminance: Math.round(c.l * 100), hex: hex(rgb[0], rgb[1], rgb[2]), note: 'Apparent colour under the recording light; not a measured melanin index.' };
  }

  function loadImage(dataUrl) {
    return new Promise(function (resolve) {
      try {
        const img = new Image();
        img.onload = function () { resolve(img); };
        img.onerror = function () { resolve(null); };
        img.src = dataUrl;
      } catch (e) { resolve(null); }
    });
  }

  function samplePatch(ctx, cx, cy, r) {
    const W = ctx.canvas.width, H = ctx.canvas.height;
    if (!isNum(cx) || !isNum(cy)) return null;
    const x0 = Math.round(clamp(cx - r, 0, W - 1)), x1 = Math.round(clamp(cx + r, 0, W - 1));
    const y0 = Math.round(clamp(cy - r, 0, H - 1)), y1 = Math.round(clamp(cy + r, 0, H - 1));
    if (x1 <= x0 || y1 <= y0) return null;
    let sr = 0, sg = 0, sb = 0, sl = 0, sl2 = 0, n = 0;
    try {
      const d = ctx.getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1).data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 200) continue;
        sr += d[i]; sg += d[i + 1]; sb += d[i + 2];
        const lum = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
        sl += lum; sl2 += lum * lum; n++;
      }
    } catch (e) { return null; }
    if (n < 4) return null;
    const rgb = [sr / n, sg / n, sb / n];
    const lum = sl / n, sd = Math.sqrt(Math.max(0, sl2 / n - lum * lum));
    return { rgb: rgb, hex: hex(rgb[0], rgb[1], rgb[2]), name: colorName(rgb), luminance: lum, sd: sd };
  }

  function smooth(arr, win) {
    const out = new Float64Array(arr.length).fill(NaN), n = arr.length, h = win >> 1;
    for (let i = 0; i < n; i++) {
      if (!isNum(arr[i])) continue;
      let s = 0, c = 0;
      for (let j = Math.max(0, i - h); j <= Math.min(n - 1, i + h); j++) if (isNum(arr[j])) { s += arr[j]; c++; }
      if (c) out[i] = s / c;
    }
    return out;
  }

  async function evaluate(frames, snapshot, aspect, heightM, weightKg) {
    const out = {
      available: false, colours: {}, skin: null, footwear: null, anthropometry: {},
      dermatology: null, eyes: null, notes: [], suggestions: []
    };
    if (!frames || frames.length < 4) return out;
    const H = heightM || 1.7;
    const fr = frames.filter(function (f) { return f && f.p; });

    /* ---------- anthropometry from landmarks (normalized body-height units) ---------- */
    const stat = [], shW = [], hiW = [], legL = [], heelDiff = [];
    fr.forEach(function (f) {
      const p = f.p;
      if (!p[0] || p[0][2] < 0.4) return;
      let foot = -Infinity;
      [27, 28, 29, 30, 31, 32].forEach(function (k) { if (p[k] && p[k][2] > 0.3) foot = Math.max(foot, p[k][1]); });
      if (!isFinite(foot)) return;
      const bh = foot - p[0][1];
      if (!(bh > 0.15 && bh < 1.3)) return;
      stat.push(bh);
      const w = f.w;
      /* widths: prefer 3D world landmarks (true metric widths, view-independent) */
      if (w && w[11] && w[12] && w[11][3] > 0.4 && w[12][3] > 0.4) {
        const d = Math.hypot(w[11][0] - w[12][0], w[11][1] - w[12][1], w[11][2] - w[12][2]);
        if (d > 0.22 && d < 0.58) shW.push(d / H);
      } else if (p[11] && p[12] && p[11][2] > 0.4 && p[12][2] > 0.4) {
        const d2 = Math.hypot((p[11][0] - p[12][0]) * aspect, p[11][1] - p[12][1]) / bh;
        if (d2 * H > 0.2 && d2 * H < 0.58) shW.push(d2);
      }
      if (w && w[23] && w[24] && w[23][3] > 0.4 && w[24][3] > 0.4) {
        const dh = Math.hypot(w[23][0] - w[24][0], w[23][1] - w[24][1], w[23][2] - w[24][2]);
        if (dh > 0.18 && dh < 0.5) hiW.push(dh / H);
      } else if (p[23] && p[24] && p[23][2] > 0.4 && p[24][2] > 0.4) {
        const dh2 = Math.hypot((p[23][0] - p[24][0]) * aspect, p[23][1] - p[24][1]) / bh;
        if (dh2 * H > 0.16 && dh2 * H < 0.5) hiW.push(dh2);
      }
      if (p[23] && p[24] && p[23][2] > 0.4 && p[24][2] > 0.4) {
        const hipW2 = Math.hypot((p[23][0] - p[24][0]) * aspect, p[23][1] - p[24][1]) / bh;
        const hipY = (p[23][1] + p[24][1]) / 2;
        let ank = -Infinity;
        [27, 28].forEach(function (k) { if (p[k] && p[k][2] > 0.3) ank = Math.max(ank, p[k][1]); });
        if (isFinite(ank)) legL.push((ank - hipY) / bh);
      }
      [[27, 29, 31], [28, 30, 32]].forEach(function (q) {
        if (p[q[1]] && p[q[2]] && p[q[1]][2] > 0.6 && p[q[2]][2] > 0.6) heelDiff.push(((p[q[2]][1] - p[q[1]][1]) / bh) * H);
      });
    });
    const bhMed = median(stat);
    const shR = median(shW), hiR = median(hiW), legR = median(legL), hd = median(heelDiff);
    out.anthropometry = {
      heightM: H, weightKg: isNum(weightKg) ? weightKg : null,
      bmi: isNum(weightKg) && weightKg > 20 ? Math.round((weightKg / (H * H)) * 10) / 10 : null,
      shoulderWidthM: isNum(shR) ? Math.round(shR * H * 100) / 100 : null,
      hipWidthM: isNum(hiR) ? Math.round(hiR * H * 100) / 100 : null,
      shoulderToHipRatio: (isNum(shR) && isNum(hiR) && hiR > 0.01) ? Math.round((shR / hiR) * 100) / 100 : null,
      shoulderToHeightRatio: isNum(shR) ? Math.round(shR * 1000) / 1000 : null,
      hipToHeightRatio: isNum(hiR) ? Math.round(hiR * 1000) / 1000 : null,
      hipHeightM: isNum(legR) ? Math.round(legR * H * 100) / 100 : null,
      legToHeightRatio: isNum(legR) ? Math.round((legR + 0.04) * 1000) / 1000 : null,
      bodyBuild: !isNum(shR) ? 'Not measurable' : (shR * H < 0.33 ? 'Slender / narrow-shouldered (estimated)' : shR * H > 0.44 ? 'Broad / large-framed (estimated)' : 'Average build (estimated)'),
      note: 'Widths are estimated from 2D landmarks and scale with body height; ±10–15 % error is possible in oblique views.'
    };

    /* ---------- colour sampling from the snapshot frame ---------- */
    if (!snapshot || !snapshot.dataUrl) {
      out.notes.push('No clear frame image was available, so clothing / skin / shoe colours were not analysed. Results were included for body proportions only.');
    } else {
      const img = await loadImage(snapshot.dataUrl);
      if (!img || !img.width) {
        out.notes.push('Frame image could not be read for colour analysis.');
      } else {
        let f = null, best = Infinity;
        fr.forEach(function (x) { const d = Math.abs(x.t - (snapshot.t || 0)); if (d < best) { best = d; f = x; } });
        if (f) {
          const c = document.createElement('canvas');
          const W = 640, Hh = Math.max(1, Math.round(W * img.height / img.width));
          c.width = W; c.height = Hh;
          const ctx = c.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(img, 0, 0, W, Hh);
          const p = f.p;
          let foot = 0;
          [27, 28, 29, 30, 31, 32].forEach(function (k) { if (p[k] && p[k][2] > 0.2) foot = Math.max(foot, p[k][1]); });
          const bhPx = Math.max(40, (foot - p[0][1]) * Hh);
          const r = Math.max(2, Math.min(12, Math.round(bhPx * 0.035)));
          function at(nx, ny) { return [nx * W, ny * Hh]; }
          function mid(a, b) { return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
          function samplePt(pt, rad) { return samplePatch(ctx, pt[0], pt[1], rad || r); }
          const shMid = mid(at(p[11][0], p[11][1]), at(p[12][0], p[12][1]));
          const hiMid = mid(at(p[23][0], p[23][1]), at(p[24][0], p[24][1]));
          const torso = samplePt([shMid[0], shMid[1] + (hiMid[1] - shMid[1]) * 0.45]);
          const kneeMid = mid(at(p[25][0], p[25][1]), at(p[26][0], p[26][1]));
          const thigh = samplePt([hiMid[0], hiMid[1] + (kneeMid[1] - hiMid[1]) * 0.45]);
          const nose = at(p[0][0], p[0][1]);
          const cheek = samplePt([nose[0] + 0.015 * W, nose[1] + 0.025 * Hh], Math.max(2, Math.round(r * 0.7)));
          const earMidY = (p[7] ? p[7][1] : p[0][1]) * Hh;
          const hair = samplePt([nose[0], Math.min(p[0][1] * Hh - 0.015 * Hh, earMidY - 0.05 * bhPx)], r);
          const footPt = mid(at(p[31][0], p[31][1]), at(p[32][0], p[32][1]));
          const shoe = samplePt([footPt[0], footPt[1] + 0.005 * Hh], r);
          const bg = samplePt([W * 0.08, Hh * 0.10], Math.max(4, r)) || samplePt([W * 0.92, Hh * 0.10], Math.max(4, r)) || samplePt([W * 0.5, Hh * 0.06], Math.max(4, r));
          out.available = true;
          if (cheek) out.skin = skinTone(cheek.rgb);
          function entry(s) { return s ? { name: s.name, hex: s.hex, luminance: Math.round(s.luminance * 100) } : null; }
          out.colours = { upperClothing: entry(torso), lowerClothing: entry(thigh), hair: entry(hair), shoes: entry(shoe), background: entry(bg) };
          if (torso && bg) {
            const d = Math.abs(torso.luminance - bg.luminance);
            out.colours.contrast = d < 0.12 ? 'Low contrast' : d < 0.28 ? 'Moderate contrast' : 'Good contrast';
            out.colours.contrastValue = Math.round(d * 100);
            out.suggestions.push(d < 0.2 ? 'Use clothing or a background with more colour/brightness contrast so the AI tracks the limbs more reliably.' : 'Clothing-to-background contrast is good for tracking. Keep it for future recordings.');
          }
          /* footwear estimate */
          const skinClose = !!(shoe && cheek && Math.abs(shoe.rgb[0] - cheek.rgb[0]) + Math.abs(shoe.rgb[1] - cheek.rgb[1]) + Math.abs(shoe.rgb[2] - cheek.rgb[2]) < 55);
          const heelLift = isNum(hd) ? hd : null;
          const heelType = !isNum(heelLift) ? 'Not measurable' : heelLift > 0.045 ? 'Raised heel / heeled footwear (estimated)' : heelLift > 0.02 ? 'Low heel / cushioned sole (estimated)' : 'Flat / low sole (estimated)';
          out.footwear = {
            colour: shoe ? shoe.name : 'Not readable', closed: !skinClose,
            type: skinClose ? 'Open footwear / sandal or barefoot (skin visible near the toes)' : 'Closed shoe or trainer (estimated)',
            heel: heelType, heelLiftCm: isNum(heelLift) ? Math.round(heelLift * 1000) / 10 : null,
            note: 'Footwear type is estimated from colour and heel-to-toe height in the image; confirm by asking the participant.'
          };
          out.suggestions.push('Use flat, closed, well-fitting walking shoes for gait assessment. High heels, loose slippers and worn soles change ankle mechanics and increase fall risk.');
          /* dermatology & eye screening notes */
          if (cheek) {
            out.dermatology = {
              visibility: 'Face and arms partially visible; full skin examination is not possible from gait video.',
              skinEvenness: cheek.sd < 0.06 ? 'Relatively even tone in the visible face area' : 'Mixed lighting / uneven tone in the face patch (may be lighting or shadow)',
              note: 'No skin lesion, mole or rash can be diagnosed from a gait video. A dermatologist should review any new or changing skin lesion, and sun protection is advised.'
            };
          }
          const eyesVis = (p[2] && p[2][2] > 0.45 && p[5] && p[5][2] > 0.45 && p[0][2] > 0.6);
          out.eyes = {
            detected: !!eyesVis,
            finding: eyesVis ? 'Eye region is visible, but gait-video resolution is too low for iris, pupil, redness or eyelid analysis.' : 'Eyes are not clearly visible (side view, distance or occlusion).',
            suggestion: 'For any eye concern (redness, swelling, vision change, ptosis), use a close-up face photo and review by an optometrist or ophthalmologist. Gait video is not an eye test.'
          };
        }
      }
    }
    if (!out.suggestions.length) out.suggestions.push('Wear simple, contrasting clothing and flat closed shoes for the clearest video tracking.');
    out.notes.push('Clothing, hair, skin tone, shoe and eye findings are visual estimates from a single video frame. They are not dermatological, ophthalmological or anthropological diagnoses.');
    return out;
  }

  global.GaitAppearance = { evaluate: evaluate, _internal: { colorName: colorName, skinTone: skinTone, rgbToHsl: rgbToHsl } };
})(typeof window !== 'undefined' ? window : globalThis);

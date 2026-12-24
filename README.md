<div align="center">

# AI DJ Studio 2

**תוכנת די-ג׳יי בעברית עם מנוע מיקס AI — שמים שני שירים, וה-AI עושה את המעבר ביניהם**

**Hebrew two-deck DJ software with an AI automix engine — load two songs and the AI mixes them**

[![Download](https://img.shields.io/github/v/release/dor2500/ai-dj-studio?label=%D7%94%D7%95%D7%A8%D7%93%D7%94%20%2F%20Download&style=for-the-badge&color=b07bff)](https://github.com/dor2500/ai-dj-studio/releases/latest)
[![Web version](https://img.shields.io/badge/Web-dor2500.github.io%2Fai--dj--studio-2bc4ff?style=for-the-badge)](https://dor2500.github.io/ai-dj-studio/)
[![100% local](https://img.shields.io/badge/100%25-local%20%2F%20offline-3ddc84?style=for-the-badge)](#)

![AI DJ Studio](assets/screenshot-he.png)

</div>

## עברית

### מה יש בתוכנה
- **שני דקים + מיקסר** בסגנון תוכנות DJ קלאסיות: ג׳וג וילים, פיץ׳, SYNC, נקודות קיו, לופים, קפיצת תיבות, EQ שלושה ערוצים עם פילטר והד, פיידרים, קרוספיידר ומדי עוצמה.
- **חלון קצב** עם גלי קול צבעוניים של שני השירים, גריד פעימות ומד פאזה שמראה אם הפעימות מסונכרנות.
- **מיקס AI** — ה-AI מנתח כל שיר: BPM, פעימות ותחילת כל תיבה, פראזות, אנרגיה, פתיח וסיום, וסולם מוזיקלי (גלגל קמלוט). אחר כך הוא:
  - בוחר את נקודת היציאה מהשיר הראשון (בסיום שלו, מיושר לפראזה),
  - מכניס את השיר השני כך שהדרופ שלו ינחת בדיוק כשהראשון יוצא,
  - מתאים טמפו ונועל את הפעימות,
  - בוחר טכניקה מתוך חמש: בלנד עם החלפת בס, בלנד EQ רך, סוויפ פילטר, הד החוצה + דרופ, חיתוך מהיר,
  - ומסביר בעברית למה הוא בחר כך.
- **אוטומיקס** — ה-AI מנגן רשימה שלמה ומערבב כל שיר לבא אחריו.
- **ייצוא מיקס** לקובץ WAV (מיקס של 6 דקות נוצר בכ-4 שניות), **הקלטה** של מה שמנגנים.
- **קריאת תגיות MP3** כולל עברית (UTF-16, UTF-8 ו-Windows-1255 של קבצים ישנים).
- ממשק **עברית / אנגלית** (כפתור EN בפינה), קיצורי מקלדת שעובדים גם כשהמקלדת בעברית, בדיקת עדכונים אוטומטית מול GitHub.
- הכל רץ מקומית — בלי אינטרנט ובלי מפתח API.

### התקנה
הורידו את `AI-DJ-Studio-Setup-2.0.0.exe` מ-[Releases](https://github.com/dor2500/ai-dj-studio/releases/latest) והריצו. הקובץ לא חתום דיגיטלית, לכן Windows SmartScreen יציג אזהרה: **מידע נוסף ← הפעל בכל זאת**.

אפשר גם בלי התקנה: [גרסת הדפדפן](https://dor2500.github.io/ai-dj-studio/) (Chrome / Edge).

### שימוש מהיר
1. גררו שיר לדק A ושיר לדק B (או **פתח תיקייה** ולחיצה כפולה על שיר).
2. לחצו **מיקס AI** (או רווח).
3. רוצים לשמוע את המעבר מיד? **⏩ דלג למיקס**.

| מקש | פעולה |
|---|---|
| Q / P | נגן A / B |
| A / L | קיו A / B |
| Z / M | סנכרון A / B |
| רווח | מיקס AI |
| Esc | ביטול המיקס |
| ← / → | קרוספיידר |

## English

Two decks, a full mixer, colored scrolling waveforms and an **AI MIX** button. The AI analyzes tempo, beat grid, downbeats, phrases, energy and musical key, picks the mix-out and mix-in points, beat-matches, chooses one of five transition techniques and explains its decision. Automix plays a whole list; Export renders the mix to WAV. Hebrew is the default language; press **EN** for English.

![English UI](assets/screenshot-en.png)

### Build from source
```powershell
npm install
npm start            # run the app
npm test             # analyzer tests (generate tracks first: node tools/gen-test-tracks.js)
npm run selftest     # in-app end-to-end test: live AI mix + export, writes test-out/
npm run dist         # build dist/AI-DJ-Studio-Setup-x.y.z.exe
```

### Project layout
| Path | What |
|---|---|
| `main.js`, `preload.js` | Electron shell (file access, save dialogs, self-test hooks) |
| `renderer/js/analyzer.js` | BPM, beat/downbeat, bars, intro/outro, key, loudness, waveform data |
| `renderer/js/engine.js` | Web Audio engine: decks, mixer channels, sample-accurate automation |
| `renderer/js/automix.js` | AI transition planner and offline mix renderer |
| `renderer/js/app.js` | UI, library, automix, export, recording |
| `renderer/js/i18n.js` | Hebrew / English strings |
| `docs/` | Web version served on GitHub Pages (copy of `renderer/`) |

### Limits
- No key lock: changing tempo also changes pitch, like a turntable.
- No separate headphone (cue) output.
- Tuned for music with a steady beat (house, techno, pop, mizrahi with a beat). For songs where the beat is unclear the AI falls back to a short echo transition.

Version 1 (Python + Demucs stem mashups) is kept on the [`legacy-v1`](https://github.com/dor2500/ai-dj-studio/tree/legacy-v1) branch.

## תנאי שימוש ופרטיות | Terms and Privacy

[תנאי שימוש | Terms of Use](TERMS.md) · [מדיניות פרטיות | Privacy Policy](PRIVACY.md) · [רישיון | License](LICENSE)

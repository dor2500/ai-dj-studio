/* AI DJ Studio – translations (Hebrew default, English optional) */
(function (root) {
  'use strict';
  const he = {
    appSub: 'סטודיו די-ג׳יי חכם',
    rec: '● הקלטה', recStop: '■ עצור', recTitle: 'הקלטת יציאת המאסטר',
    export: '⤓ ייצוא מיקס', exportTitle: 'יצירת המיקס של רשימת האוטומיקס לקובץ WAV',
    help: '?', lang: 'EN', langTitle: 'Switch to English',
    loadTrack: 'טען שיר', dropHint: 'גרור שיר לכאן או לחיצה כפולה בספרייה',
    hotcues: 'נקודות קיו', loopBeats: 'לופ (פעימות)', beatJump: 'קפיצה', exit: 'יציאה',
    barBack: '◀ תיבה', barFwd: 'תיבה ▶',
    cue: 'CUE', sync: 'SYNC',
    gain: 'עוצמה', high: 'גבוהים', mid: 'אמצע', low: 'בס', filter: 'פילטר', echo: 'הד', master: 'מאסטר', crossfader: 'קרוספיידר',
    aiMix: 'מיקס<br>AI', aiMixTitle: 'ה-AI יעשה מיקס מהדק שמתנגן אל הדק השני',
    modeBest: 'הנקודה הטובה', modeNow: 'בפראזה הבאה', modeTitle: 'מתי לעשות את המיקס',
    ready: 'מוכן',
    sources: 'מקורות', openFolder: '📁 פתח תיקייה…', addFiles: '🎵 הוסף קבצים…', library: 'ספרייה', automixList: 'רשימת אוטומיקס',
    automixOn: 'אוטומיקס (ה-AI מנגן את הרשימה)',
    search: 'חיפוש שם / אמן…', analyzeAll: 'נתח הכל', loadA: 'טען ◂ A', loadB: 'טען ◂ B', addAM: '+ אוטומיקס', clearList: 'נקה רשימה',
    colTitle: 'שם', colArtist: 'אמן', colBpm: 'BPM', colKey: 'סולם', colLen: 'אורך',
    emptyHint: 'גררו לכאן קבצי מוזיקה, או השתמשו ב<b>פתח תיקייה</b>.<br>טענו שיר לדק A ושיר לדק B ולחצו <b>מיקס AI</b>.',
    aiEngine: 'מנוע מיקס AI', technique: 'טכניקה', length: 'אורך', tempoAfter: 'טמפו אחרי המיקס',
    stAuto: 'אוטומטי (ה-AI מחליט)', stBassswap: 'בלנד עם החלפת בס', stBlend: 'בלנד EQ רך', stFilter: 'סוויפ פילטר', stEcho: 'הד החוצה + דרופ', stCut: 'חיתוך מהיר',
    barsAuto: 'אוטומטי', tempoReturn: 'חזרה הדרגתית', tempoKeep: 'השאר מותאם',
    skip: '⏩ דלג למיקס', cancel: '✕ ביטול', ok: 'אישור',
    // runtime
    loading: 'טוען…', analyzing: 'ה-AI מנתח {p}%', cantDecode: 'לא ניתן לפענח את הקובץ', cantOpen: 'לא ניתן לפתוח את {n}',
    deckState: '{bars} תיבות · פתיח {intro} · סיום מ-{outro}',
    selectFirst: 'בחרו שיר קודם', addedAM: 'נוסף לרשימת האוטומיקס ({n})', bothPlaying: 'שני הדקים מנגנים — עצרו אחד קודם',
    folderDesktop: 'גישה לתיקיות זמינה באפליקציה למחשב', tracksFound: 'נמצאו {n} שירים', allAnalyzed: 'הכל כבר מנותח',
    analyzingN: 'מנתח {i}/{n}…', deckInMix: 'דק {d} משתתף במיקס ה-AI', deckPlaying: 'דק {d} מנגן — עצרו אותו קודם',
    loadBoth: 'טענו את שני הדקים כדי לסנכרן', aiRunning: 'מיקס AI כבר רץ — בטלו אותו קודם',
    needTwo: 'טענו שני שירים: אחד לדק A ואחד לדק B', loadNextOn: 'טענו את השיר הבא בדק {d}', loadOn: 'טענו שיר בדק {d}',
    aiInProgress: 'מיקס AI בתהליך — השתמשו בביטול כדי לעצור', noMix: 'אין מיקס AI מתוכנן', aboutToStart: 'המיקס עומד להתחיל',
    cancelled: 'בוטל', mixCancelled: 'המיקס בוטל.',
    stIn: '{s}\nבעוד {n} שנ׳', startsIn: 'המיקס מתחיל בעוד {t} · {b} תיבות · {s}', mixing: 'מערבב… {p}%', barOf: '{s} · תיבה {i}/{n}',
    glide: 'החלקת טמפו', returning: 'דק {d} חוזר ל-{bpm} BPM', done: 'הושלם ✓', complete: 'המיקס הושלם',
    mixDone: '✓ המיקס הושלם — דק {d} מנגן עכשיו.',
    amOn: 'אוטומיקס פעיל — ה-AI יערבב את הרשימה', amStart: 'אוטומיקס: מתחילים עם "{t}".', amEnd: 'אוטומיקס: סוף הרשימה — השיר האחרון יתנגן עד הסוף.',
    exportNeed: 'טענו שירים ב-A וב-B, או הוסיפו 2+ שירים לרשימת האוטומיקס', rendering: 'מייצר מיקס AI של {n} שירים…',
    exAnalyzing: 'מנתח {i}/{n}: {t}', exMixing: 'מערבב…', exEncoding: 'מקודד WAV…', exPlan: 'תוכנית הייצוא:',
    exLine: '{a}←{b}: {s}, {n} תיבות, {c}', saved: 'נשמר: {p}', exportFailed: 'הייצוא נכשל: {e}', recSaved: 'ההקלטה נשמרה: {p}',
    tempoChip: 'הפרש טמפו {p}%', introChip: 'פתיח B: {n} תיבות',
    welcome1: 'טענו שיר בדק A ושיר אחר בדק B ולחצו מיקס AI.', welcome2: 'ה-AI מנתח טמפו, גריד פעימות, פראזות, אנרגיה וסולם מוזיקלי של כל שיר.',
    update: 'גרסה חדשה זמינה: {v} — לחצו להורדה', emptyDeck: 'דק {d} ריק',
    help_html: `<b>AI DJ Studio — מדריך מהיר</b><br>
  1. גררו שני שירים לדק A ולדק B (או פתחו תיקייה ולחצו לחיצה כפולה).<br>
  2. לחצו <b>מיקס AI</b>. ה-AI מוצא טמפו, פעימות, פראזות וסולם, בוחר נקודת מיקס וטכניקה, מסנכרן את דק B ומבצע את המעבר.<br>
  3. <b>אוטומיקס</b> (בפאנל המקורות) — ה-AI מנגן רשימה שלמה. <b>ייצוא מיקס</b> — שומר את המיקס לקובץ WAV.<br><br>
  <kbd>Q</kbd>/<kbd>P</kbd> נגן A/B · <kbd>A</kbd>/<kbd>L</kbd> קיו A/B · <kbd>Z</kbd>/<kbd>M</kbd> סנכרון A/B<br>
  <kbd>רווח</kbd> מיקס AI · <kbd>Esc</kbd> ביטול · <kbd>←</kbd>/<kbd>→</kbd> קרוספיידר<br>
  לחיצה כפולה על כפתור או פיידר מאפסת אותו. קליק ימני על נקודת קיו מוחק אותה. Shift + גרירה = כיוון עדין.<br>
  הקיצורים עובדים גם כשהמקלדת בעברית.`,
    // planner log
    lDeck: 'דק {d}: {bpm} BPM{play}, סולם {k} / {c}', lPlayingAt: ' (מתנגן ב-{bpm})', lDeckB: 'דק {d}: {bpm} BPM, סולם {k} / {c}, פתיח {n} תיבות',
    lHalf: 'טמפו: מתייחס ל-{a} כ-{b} (חצי/כפול).', lTempo: 'טמפו: דק {d} ינוגן בשינוי מהירות של {p}% כדי להינעל על {bpm} BPM.',
    lGap: 'פער טמפו של {p}% גדול מדי לסנכרון נקי.', lHarm: 'הרמוניה: {a} → {b}{sh} = {l} ({p}%).', lAfterPitch: ' (אחרי שינוי גובה)',
    lConf: 'זיהוי הקצב בשיר {d} לא ודאי — מעבר קצר ובטוח יותר.',
    wTempo: 'הטמפו רחוק מדי → הד החוצה ב-A ודרופ של B בטמפו שלו', wKey: 'הסולמות מתנגשים → מעבר קצר עם פילטר שמפריד בין ההרמוניות',
    wBass: 'ל-B יש פתיח של {n} תיבות עם בס קל → בלנד ארוך עם החלפת בס', wBlend: 'שירים תואמים → בלנד EQ רך',
    wShort: 'B מתחיל כמעט מיד → סוויפ פילטר כדי לפנות מקום', wUser: 'נבחר על ידך', wTempoBlend: 'הטמפו רחוק מדי לבלנד', wConf: 'קצב לא ודאי → מעבר קצר',
    lNow: 'מערבבים בגבול 4 התיבות הבא (תיבה {n}).', lPassed: 'נקודת המיקס הטובה כבר עברה → מערבבים בפראזה הבאה.',
    lOutro: 'הסיום של A מתחיל בתיבה {o} מתוך {n}; המעבר מתחיל בתיבה {s} (מיושר לפראזה).',
    lTech: 'טכניקה: {s} לאורך {n} תיבות ({sec} שנ׳) — {w}.', lEnter: 'דק {d} נכנס בתיבה {b} שלו{drop}, נעול על הפעמה הראשונה של A.',
    lDrop: ' כדי שהדרופ ינחת בדיוק כש-A יוצא', lGlide: 'אחרי המיקס דק {d} חוזר בהדרגה ל-{bpm} BPM לאורך {n} תיבות.',
    lNoRoom: 'לא נשאר מספיק מהשיר הנוכחי כדי לערבב.',
    kPerfect: 'התאמה מושלמת', kAdj: 'סמוך (הרמוני)', kBoost: 'הרמת אנרגיה (+2)', kRel: 'מז׳ור/מינור יחסי', kDiag: 'מיקס אלכסוני', kClash: 'התנגשות סולמות', kUnknown: 'לא ידוע'
  };
  const en = {
    appSub: 'smart DJ studio',
    rec: '● REC', recStop: '■ STOP', recTitle: 'Record the master output',
    export: '⤓ EXPORT MIX', exportTitle: 'Render the automix set to a WAV file',
    help: '?', lang: 'עב', langTitle: 'עברית',
    loadTrack: 'Load a track', dropHint: 'drag a song here or double-click in the browser',
    hotcues: 'HOT CUES', loopBeats: 'LOOP (beats)', beatJump: 'BEAT JUMP', exit: 'EXIT', barBack: '◀ 1 bar', barFwd: '1 bar ▶',
    cue: 'CUE', sync: 'SYNC',
    gain: 'GAIN', high: 'HIGH', mid: 'MID', low: 'LOW', filter: 'FILTER', echo: 'ECHO', master: 'MASTER', crossfader: 'CROSSFADER',
    aiMix: 'AI<br>MIX', aiMixTitle: 'Let the AI mix from the playing deck into the other deck',
    modeBest: 'Best point', modeNow: 'Next phrase', modeTitle: 'When to mix', ready: 'ready',
    sources: 'SOURCES', openFolder: '📁 Open folder…', addFiles: '🎵 Add files…', library: 'Library', automixList: 'Automix list',
    automixOn: 'Automix (AI plays the list)',
    search: 'Search title / artist…', analyzeAll: 'Analyze all', loadA: 'Load ▸ A', loadB: 'Load ▸ B', addAM: '+ Automix', clearList: 'Clear list',
    colTitle: 'Title', colArtist: 'Artist', colBpm: 'BPM', colKey: 'Key', colLen: 'Length',
    emptyHint: 'Drop audio files here, or use <b>Open folder</b>.<br>Load two songs to decks A and B and press <b>AI MIX</b>.',
    aiEngine: 'AI MIX ENGINE', technique: 'Technique', length: 'Length', tempoAfter: 'Tempo after mix',
    stAuto: 'Auto (AI decides)', stBassswap: 'Bass-swap blend', stBlend: 'Smooth EQ blend', stFilter: 'Filter sweep', stEcho: 'Echo out + drop', stCut: 'Quick cut',
    barsAuto: 'Auto', tempoReturn: 'Glide back', tempoKeep: 'Keep matched',
    skip: '⏩ Skip to mix', cancel: '✕ Cancel', ok: 'OK',
    loading: 'Loading…', analyzing: 'AI analyzing {p}%', cantDecode: 'Could not decode this file', cantOpen: 'Could not open {n}',
    deckState: '{bars} bars · intro {intro} · outro @{outro}',
    selectFirst: 'Select a track first', addedAM: 'Added to automix list ({n})', bothPlaying: 'Both decks are playing — stop one first',
    folderDesktop: 'Folder access needs the desktop app', tracksFound: '{n} tracks found', allAnalyzed: 'Everything is analyzed',
    analyzingN: 'Analyzing {i}/{n}…', deckInMix: 'Deck {d} is part of the running AI mix', deckPlaying: 'Deck {d} is playing — pause it first',
    loadBoth: 'Load both decks to sync', aiRunning: 'AI mix already running — cancel it first',
    needTwo: 'Load two tracks: one on deck A and one on deck B', loadNextOn: 'Load the next track on deck {d}', loadOn: 'Load a track on deck {d}',
    aiInProgress: 'AI mix in progress — use Cancel to stop it', noMix: 'No AI mix scheduled', aboutToStart: 'The mix is about to start',
    cancelled: 'cancelled', mixCancelled: 'Mix cancelled.',
    stIn: '{s}\nin {n} s', startsIn: 'mix starts in {t} · {b} bars · {s}', mixing: 'mixing… {p}%', barOf: '{s} · bar {i}/{n}',
    glide: 'tempo glide', returning: 'deck {d} returning to {bpm} BPM', done: 'done ✓', complete: 'mix complete',
    mixDone: '✓ Mix complete — deck {d} is now playing.',
    amOn: 'Automix on — the AI will mix the list', amStart: 'Automix: starting with "{t}".', amEnd: 'Automix: end of the list — last track plays out.',
    exportNeed: 'Load tracks on A and B, or add 2+ tracks to the Automix list', rendering: 'Rendering AI mix of {n} tracks…',
    exAnalyzing: 'Analyzing {i}/{n}: {t}', exMixing: 'Mixing…', exEncoding: 'Encoding WAV…', exPlan: 'Export plan:',
    exLine: '{a}→{b}: {s}, {n} bars, {c}', saved: 'Saved {p}', exportFailed: 'Export failed: {e}', recSaved: 'Recording saved: {p}',
    tempoChip: 'Tempo Δ {p}%', introChip: 'B intro {n} bars',
    welcome1: 'Load a track on deck A and another on deck B, then press AI MIX.', welcome2: 'The AI analyzes tempo, beat grid, phrases, energy and musical key of each song.',
    update: 'New version available: {v} — click to download', emptyDeck: 'Deck {d} empty',
    help_html: `<b>AI DJ Studio — quick guide</b><br>
  1. Drag two songs onto deck A and deck B (or open a folder and double-click).<br>
  2. Press <b>AI MIX</b>. The AI finds tempo, beats, phrases and key, picks the mix point and the technique, beat-matches deck B and performs the transition.<br>
  3. <b>Automix</b> lets the AI play a whole list. <b>EXPORT MIX</b> renders the mix to a WAV file.<br><br>
  <kbd>Q</kbd>/<kbd>P</kbd> play A/B · <kbd>A</kbd>/<kbd>L</kbd> cue A/B · <kbd>Z</kbd>/<kbd>M</kbd> sync A/B<br>
  <kbd>Space</kbd> AI MIX · <kbd>Esc</kbd> cancel · <kbd>←</kbd>/<kbd>→</kbd> crossfader<br>
  Double-click a knob or fader to reset it. Right-click a hot cue to clear it. Shift+drag = fine control.`,
    lDeck: 'Deck {d}: {bpm} BPM{play}, key {k} / {c}', lPlayingAt: ' (playing at {bpm})', lDeckB: 'Deck {d}: {bpm} BPM, key {k} / {c}, intro {n} bars',
    lHalf: 'Tempo: treating {a} as {b} (half/double time).', lTempo: 'Tempo: deck {d} will play at {p}% to lock at {bpm} BPM.',
    lGap: 'Tempo gap {p}% is too large to beatmatch cleanly.', lHarm: 'Harmony: {a} → {b}{sh} = {l} ({p}%).', lAfterPitch: ' (after pitch change)',
    lConf: 'Beat detection on deck {d} is uncertain — using a short, safe transition.',
    wTempo: 'tempos too far apart → echo out A and drop B at its own tempo', wKey: 'keys clash → short filtered transition keeps the harmonies apart',
    wBass: 'B has a {n}-bar intro with light bass → long blend with a bass swap', wBlend: 'compatible tracks → smooth EQ blend',
    wShort: 'B starts almost immediately → filter sweep to make room', wUser: 'chosen by you', wTempoBlend: 'tempos too far apart for a blend', wConf: 'uncertain beat → short transition',
    lNow: 'Mixing on the next 4-bar boundary (bar {n}).', lPassed: 'Best mix point already passed → mixing at the next phrase.',
    lOutro: "A's outro starts at bar {o} of {n}; transition starts at bar {s} (phrase-aligned).",
    lTech: 'Technique: {s} over {n} bars ({sec} s) — {w}.', lEnter: "Deck {d} enters at its bar {b}{drop}, locked to A's downbeat.",
    lDrop: ' so its drop lands as A leaves', lGlide: 'After the mix deck {d} glides back to its own {bpm} BPM over {n} bars.',
    lNoRoom: 'Not enough of the current track left to mix.',
    kPerfect: 'perfect match', kAdj: 'adjacent (harmonic)', kBoost: 'energy boost (+2)', kRel: 'relative major/minor', kDiag: 'diagonal mix', kClash: 'key clash', kUnknown: 'unknown'
  };
  const dicts = { he, en };
  let lang = 'he';
  try { lang = localStorage.getItem('aidj.lang') || 'he'; } catch {}
  if (!dicts[lang]) lang = 'he';
  function t(key, vars) {
    let s = (dicts[lang][key] != null ? dicts[lang][key] : (en[key] != null ? en[key] : key));
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => vars[k] != null ? vars[k] : m);
    return s;
  }
  function apply(doc) {
    doc = doc || document;
    doc.documentElement.lang = lang;
    doc.documentElement.dir = lang === 'he' ? 'rtl' : 'ltr';
    doc.querySelectorAll('[data-i18n]').forEach(el => { el.innerHTML = t(el.dataset.i18n); });
    doc.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); });
    doc.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
    doc.querySelectorAll('[data-i18n-label]').forEach(el => { el.dataset.label = t(el.dataset.i18nLabel); const l = el.querySelector('.lab'); if (l) l.textContent = el.dataset.label; });
  }
  function setLang(l) { lang = l; try { localStorage.setItem('aidj.lang', l); } catch {} apply(); }
  root.I18N = { t, apply, setLang, get lang() { return lang; } };
})(typeof window !== 'undefined' ? window : globalThis);

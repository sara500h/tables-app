/**
 * TABLES – חיבור בין האפליקציה לגיליון Google Sheets.
 *
 * הקוד הזה רץ בחשבון Google שלך, ושומר את כל הנתונים בגיליון שאליו הוא מחובר.
 * כל קריאה וכל כתיבה דורשות את קוד הכניסה שהגדרת במאפייני הסקריפט (ACCESS_CODE).
 * בלי קוד נכון, הסקריפט לא מחזיר שום נתון.
 */

var VERSION = 2;
// תיקייה ב-Drive שלך שאליה Claude מוסיף הזמנות. הסקריפט קורא ממנה רק קבצים שבבעלותך.
var INBOX_FOLDER_NAME = 'TABLES – הזמנות מ-Claude';
var COLLECTIONS = ['workshops', 'settings', 'quotes', 'bookings', 'tasks',
                   'inquiries', 'ideas', 'equipment', 'marketing', 'inbox'];
var SHEET_TITLES = {
  workshops: 'workshops', settings: 'settings', quotes: 'quotes', bookings: 'bookings',
  tasks: 'tasks', inquiries: 'inquiries', ideas: 'ideas', equipment: 'equipment', marketing: 'marketing', inbox: 'inbox'
};
var MAX_FAILS = 8;            // ניסיונות שגויים לפני נעילה זמנית
var LOCK_SECONDS = 15 * 60;   // משך הנעילה

function doGet(e) {
  return json_({ ok: true, app: 'TABLES', version: VERSION, message: 'החיבור פעיל. הנתונים נפתחים רק עם קוד כניסה.' });
}

function doPost(e) {
  var req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'bad_request' });
  }
  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get('fails') || 0);
  if (fails >= MAX_FAILS) return json_({ ok: false, error: 'locked' });

  var code = PropertiesService.getScriptProperties().getProperty('ACCESS_CODE');
  if (!code || String(code).length < 6) return json_({ ok: false, error: 'no_code_set' });
  if (!safeEqual_(String(req.code || ''), String(code))) {
    cache.put('fails', String(fails + 1), LOCK_SECONDS);
    Utilities.sleep(800);
    return json_({ ok: false, error: 'wrong_code' });
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    ensureSetup_();
    switch (req.action) {
      case 'ping':
        return json_({ ok: true, version: VERSION });
      case 'getAll':
        var inboxError = '';
        try { importInbox_(); } catch (ie) { inboxError = String(ie && ie.message || ie); }
        var out = {};
        COLLECTIONS.forEach(function (c) { out[c] = readAll_(c); });
        return json_({ ok: true, data: out, serverTime: new Date().toISOString(), inboxError: inboxError });
      case 'upsert':
        checkCollection_(req.collection);
        if (!req.item || !req.item.id) return json_({ ok: false, error: 'missing_id' });
        var saved = upsert_(req.collection, req.item);
        return json_({ ok: true, item: saved });
      case 'claimInbox':
        var row = readAll_('inbox').filter(function (x) { return x.id === String(req.id || ''); })[0];
        if (!row) return json_({ ok: false, error: 'not_found' });
        var stale = row.status === 'claimed' && (Date.now() - new Date(row.claimedAt || 0).getTime()) > 10 * 60 * 1000;
        if (row.status !== 'new' && !stale) return json_({ ok: false, error: 'already_claimed' });
        row.status = 'claimed'; row.claimedAt = new Date().toISOString();
        return json_({ ok: true, item: upsert_('inbox', row) });
      case 'remove':
        checkCollection_(req.collection);
        remove_(req.collection, String(req.id || ''));
        return json_({ ok: true });
      default:
        return json_({ ok: false, error: 'unknown_action' });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

/* ---------- helpers ---------- */

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function safeEqual_(a, b) {
  var diff = a.length ^ b.length;
  for (var i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function checkCollection_(c) {
  if (COLLECTIONS.indexOf(c) < 0) throw new Error('unknown_collection');
}

function ss_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function sheet_(c) {
  var ss = ss_();
  var sh = ss.getSheetByName(SHEET_TITLES[c]);
  if (!sh) {
    sh = ss.insertSheet(SHEET_TITLES[c]);
    sh.getRange(1, 1, 1, 2).setValues([['id', 'updatedAt']]);
    sh.setFrozenRows(1);
    sh.getRange('A:ZZ').setNumberFormat('@'); // הכל כטקסט, כדי שתאריכים ומספרי טלפון לא ישתנו
    sh.setRightToLeft(true);
  }
  return sh;
}

function headers_(sh) {
  var lastCol = Math.max(sh.getLastColumn(), 1);
  return sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
}

function encode_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  var s = String(v);
  if (/^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; // לא לאפשר נוסחאות
  return s;
}

function decode_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  if (typeof v !== 'string') return v;
  var s = v;
  if (s === '') return '';
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(s) && s.length < 16) return Number(s);
  var f = s.charAt(0);
  if (f === '{' || f === '[') {
    try { return JSON.parse(s); } catch (e) { return s; }
  }
  return s;
}

function readAll_(c) {
  var sh = sheet_(c);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var head = headers_(sh);
  var rows = sh.getRange(2, 1, last - 1, head.length).getValues();
  var out = [];
  rows.forEach(function (r) {
    if (!r[0]) return;
    var o = {};
    head.forEach(function (h, i) { if (h) o[h] = decode_(r[i]); });
    out.push(o);
  });
  return out;
}

function upsert_(c, item) {
  var sh = sheet_(c);
  item.updatedAt = new Date().toISOString();
  var head = headers_(sh);
  Object.keys(item).forEach(function (k) {
    if (head.indexOf(k) < 0) {
      head.push(k);
      sh.getRange(1, head.length).setValue(k);
    }
  });
  var row = head.map(function (h) { return encode_(item[h]); });
  var idx = findRow_(sh, String(item.id));
  if (idx > 0) {
    sh.getRange(idx, 1, 1, head.length).setNumberFormat('@').setValues([row]);
  } else {
    sh.getRange(sh.getLastRow() + 1, 1, 1, head.length).setNumberFormat('@').setValues([row]);
  }
  return item;
}

function remove_(c, id) {
  var sh = sheet_(c);
  var idx = findRow_(sh, id);
  if (idx > 0) sh.deleteRow(idx);
}

function findRow_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return i + 2;
  return -1;
}


/* ---------- תיבת הזמנות מ-Claude ---------- */
// Claude יוצר בתיקייה קובץ טקסט קטן לכל הזמנה שסוכמה. הסקריפט מעתיק אותו לגיליון inbox,
// והאפליקציה פותחת ממנו הזמנה רגילה. רק קבצים שבבעלות בעלת הגיליון נקראים, ורק שדות מוכרים נשמרים.
function importInbox_() {
  var me = Session.getEffectiveUser().getEmail();
  var folders = DriveApp.getFoldersByName(INBOX_FOLDER_NAME);
  var seen = {};
  readAll_('inbox').forEach(function (x) { seen[x.fileId] = true; });
  while (folders.hasNext()) {
    var folder = folders.next();
    if (!ownedByMe_(folder, me)) continue;
    var files = folder.getFiles();
    while (files.hasNext()) {
      var f = files.next();
      if (seen[f.getId()] || !ownedByMe_(f, me) || f.getSize() > 20000) continue;
      var data;
      try { data = JSON.parse(f.getBlob().getDataAsString('UTF-8')); } catch (e) { continue; }
      if (!data || data.type !== 'tables-booking' || !Array.isArray(data.items)) continue;
      data.items.slice(0, 20).forEach(function (it, i) {
        var clean = cleanInboxItem_(it);
        if (!clean) return;
        clean.id = 'ib_' + f.getId().replace(/[^\w-]/g, '') + '_' + i;
        clean.fileId = f.getId(); clean.status = 'new'; clean.createdAt = new Date().toISOString();
        upsert_('inbox', clean);
      });
      seen[f.getId()] = true;
      try { if (f.getName().indexOf('✓ ') !== 0) f.setName('✓ ' + f.getName()); } catch (e) {}
    }
  }
}

function ownedByMe_(item, me) {
  try { var o = item.getOwner(); return !!o && o.getEmail() === me; } catch (e) { return false; }
}

function cleanInboxItem_(it) {
  if (!it || typeof it !== 'object') return null;
  var s = function (v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').slice(0, max || 200).trim(); };
  var date = s(it.eventDate, 10), time = s(it.eventTime, 5);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  if (time && !/^\d{2}:\d{2}$/.test(time)) time = '';
  var n = Math.round(Number(it.participants)), total = Number(it.total), paid = Number(it.paid || 0);
  if (!(n >= 1 && n <= 500) || !(total >= 0 && total < 1000000) || !(paid >= 0 && paid <= total)) return null;
  var wid = s(it.workshopId, 40);
  var known = readAll_('workshops').map(function (w) { return w.id; });
  if (wid && known.indexOf(wid) < 0) wid = '';
  return { workshopId: wid, eventDate: date, eventTime: time, participants: n, total: total, paid: paid,
    clientName: s(it.clientName, 120), phone: s(it.phone, 30), address: s(it.address, 200), notes: s(it.notes, 500) };
}

/* ---------- הקמה ראשונה ונתוני פתיחה ---------- */

function ensureSetup_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('SEEDED_EQ') !== '1') {
    sheet_('equipment');
    if (readAll_('equipment').length === 0) seedEquipment_().forEach(function (e) { upsert_('equipment', e); });
    props.setProperty('SEEDED_EQ', '1');
  }
  if (props.getProperty('SEEDED') === '1') return;
  COLLECTIONS.forEach(sheet_);
  var def = ss_().getSheetByName('Sheet1') || ss_().getSheetByName('גיליון1');
  if (def && def.getLastRow() === 0 && ss_().getSheets().length > 1) ss_().deleteSheet(def);
  if (readAll_('workshops').length === 0) seedWorkshops_().forEach(function (w) { upsert_('workshops', w); });
  if (readAll_('settings').length === 0) upsert_('settings', seedSettings_());
  props.setProperty('SEEDED', '1');
}

function seedWorkshops_() {
  var base = {
    image: '', description: '', audience: '', duration: '', content: [],
    addons: [], costPerParticipant: '', fixedCost: '', ingredients: [], equipment: [],
    venueRequirements: [], prep: [], quoteTemplate: '', active: true
  };
  function make(id, name, order, prices, extra) {
    var w = JSON.parse(JSON.stringify(base));
    w.id = id; w.name = name; w.order = order; w.prices = prices;
    for (var k in extra) w[k] = extra[k];
    return w;
  }
  return [
    make('w_pizza', 'סדנת פיצה בטאבון', 1, { t10: 2800, t20: 4000, t30: 5800 }, {}),
    make('w_pizza_plus', 'סדנת פיצה ואירוח איטלקי מורחב', 2, { t10: 3800, t20: 5600, t30: 7800 }, {}),
    make('w_bento', 'סדנת עוגות בנטו', 3, { t10: 1500, t20: 2500, t30: 3500 }, {
      duration: '90–120 דקות (משוער)',
      content: [
        'עוגת בנטו אישית לכל משתתף.',
        'קרמים בצבעים שונים.',
        'שקיות זילוף וצנטרים.',
        'מגוון קישוטים ותוספות.',
        'הדרכה מקצועית בטכניקות זילוף ועיצוב.',
        'שימוש בציוד מקצועי.',
        'קופסת אריזה אישית.',
        'הקמה וסידור עמדות העבודה.'
      ],
      contentNote: 'טיוטה ראשונית'
    })
  ];
}

function seedEquipment_() {
  // רשימת הציוד ששרה שלחה (13.12). scope: all או מזהי סדנאות מופרדים ברווח.
  var rows = [
    ['eq01', "ציוד כללי לכל הסדנאות", "all", "סינרים למשתתפים", "40", "לפחות 40 במלאי"],
    ['eq02', "ציוד כללי לכל הסדנאות", "all", "סינרים לצוות", "", ""],
    ['eq03', "ציוד כללי לכל הסדנאות", "all", "מפות שולחן", "", ""],
    ['eq04', "ציוד כללי לכל הסדנאות", "all", "כלי הגשה", "", ""],
    ['eq05', "ציוד כללי לכל הסדנאות", "all", "מגשי הגשה", "", ""],
    ['eq06', "ציוד מתכלה וניקיון", "all", "כפפות חד־פעמיות", "", ""],
    ['eq07', "ציוד מתכלה וניקיון", "all", "נייר סופג", "", ""],
    ['eq08', "ציוד מתכלה וניקיון", "all", "שקיות אשפה", "", ""],
    ['eq09', "ציוד מתכלה וניקיון", "all", "חומר ניקוי למשטחי עבודה", "", ""],
    ['eq10', "סדנת פיצה", "w_pizza w_pizza_plus", "טאבונים", "2", ""],
    ['eq11', "סדנת פיצה", "w_pizza w_pizza_plus", "מקור אנרגיה לטאבונים", "", ""],
    ['eq12', "סדנת פיצה", "w_pizza w_pizza_plus", "כפות להכנסת פיצה לטאבון", "", ""],
    ['eq13', "סדנת פיצה", "w_pizza w_pizza_plus", "כפות לסיבוב פיצה", "", ""],
    ['eq14', "סדנת פיצה", "w_pizza w_pizza_plus", "ארגזי התפחה לבצק", "", ""],
    ['eq15', "סדנת פיצה", "w_pizza w_pizza_plus", "קלפי בצק", "", ""],
    ['eq16', "סדנת פיצה", "w_pizza w_pizza_plus", "קערות לתוספות", "", ""],
    ['eq17', "סדנת פיצה", "w_pizza w_pizza_plus", "בקבוקי לחיצה לרטבים", "", ""],
    ['eq18', "סדנת פיצה", "w_pizza w_pizza_plus", "כפות ומצקות לרטבים", "", ""],
    ['eq19', "סדנת פיצה", "w_pizza w_pizza_plus", "גלגלות לחיתוך פיצה", "", ""],
    ['eq20', "סדנת פיצה", "w_pizza w_pizza_plus", "מגשים לפיצות מוכנות", "", ""],
    ['eq21', "חוויה איטלקית מורחבת – ציוד נוסף", "w_pizza_plus", "קערות לסלטים", "", ""],
    ['eq22', "חוויה איטלקית מורחבת – ציוד נוסף", "w_pizza_plus", "כלי הגשה לאנטיפסטי", "", ""],
    ['eq23', "חוויה איטלקית מורחבת – ציוד נוסף", "w_pizza_plus", "מלקחיים להגשה", "", ""],
    ['eq24', "חוויה איטלקית מורחבת – ציוד נוסף", "w_pizza_plus", "כלי הגשה לקינוחים", "", ""],
    ['eq25', "חוויה איטלקית מורחבת – ציוד נוסף", "w_pizza_plus", "סכו״ם וצלחות לארוחה", "", ""],
    ['eq26', "סדנת בנטו", "w_bento", "משטחים מסתובבים", "", ""],
    ['eq27', "סדנת בנטו", "w_bento", "פלטות מדורגות", "", ""],
    ['eq28', "סדנת בנטו", "w_bento", "קלפים להחלקת קרם", "", ""],
    ['eq29', "סדנת בנטו", "w_bento", "צנטרים לזילוף", "", ""],
    ['eq30', "סדנת בנטו", "w_bento", "מספריים", "", ""],
    ['eq31', "סדנת בנטו", "w_bento", "כפיות ומריות", "", ""],
    ['eq32', "סדנת בנטו", "w_bento", "פינצטות לקישוט", "", ""],
    ['eq33', "סדנת בנטו", "w_bento", "צבעי מאכל", "", ""],
    ['eq34', "סדנת בנטו", "w_bento", "שקיות זילוף", "", ""],
    ['eq35', "סדנת בנטו", "w_bento", "תחתיות לעוגות", "", ""],
    ['eq36', "סדנת בנטו", "w_bento", "קופסאות בנטו", "", ""],
    ['eq37', "סדנת בנטו", "w_bento", "כלי אחסון ושינוע לעוגות", "", ""]
  ];
  return rows.map(function (r, i) {
    return { id: r[0], group: r[1], scope: r[2], item: r[3], qty: r[4], note: r[5], location: '', sort: (i + 1) * 10, createdAt: new Date().toISOString() };
  });
}

function seedSettings_() {
  return {
    id: 'main',
    depositPct: 30,
    balanceDaysBefore: 0,
    freeCancelHours: 48,
    lateCancelFeePct: 50,
    policyLegalNote: 'התנאים כפופים להוראות הדין ולזכויות הביטול הקבועות בחוק.',
    followupDaysAfter: 1,
    followupMsg: 'היי, היה לנו כיף להתארח אצלכם אתמול! 🤍\n\nנשמח לשמוע איך הייתה החוויה שלכם בסדנה, מה אהבתם ואם יש משהו שהייתם מציעים לנו לשפר.\n\nתודה שבחרתם ב-TABLES, נשמח להיפגש שוב סביב השולחן!\n\nTABLES | Culinary Workshops',
    businessName: 'TABLES',
    businessDetails: ''
  };
}

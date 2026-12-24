const F = 'מזון לבית', O = 'אוכל בחוץ ובילויים', P = 'פארם', G = 'דלק וחניה', T = 'תחב״צ', R = 'כבישי אגרה', C = 'ביגוד והנעלה', H = 'תחביבים', V = 'חופשה/טיול', B = 'בריאות', A = 'בעלי חיים', K = 'תספורת וקוסמטיקה', M = 'תיקוני רכב', S = 'שונות', Y = 'סיגריות', J = 'יהדות/חגים', E = 'מתנות לאירועים ולשמחות', W = 'עזרת/שמרטף';

const group = (cat, names) => names.split('|').map(name => [name, cat]);

export const EXPENSE_CASES = [
  ...group(F, 'Hiper Mor Ltd|היפר מור|HYPER COHEN|SHUFERSAL DEAL|שופרסל דיל ת"א|שופרסל אקספרס|RAMI LEVY|רמי לוי שיווק השקמה|VICTORY|ויקטורי סופרמרקט|YOCHANANOF|יוחננוף ובניו|אושר עד|OSHER AD|TIV TAAM|טיב טעם|קרפור מרקט|CARREFOUR|AM:PM|AMPM|אי.אם.פי.אם|יינות ביתן|חצי חינם|מחסני השוק|MAHSANEI HASHUK|קשת טעמים|סופר יודה|פרש מרקט|גוד מרקט|סופר ספיר|שוק העיר|ZOL STOCK|זול סטוק|סטופ מרקט|מינימרקט השכונה|מאפיית אנג\'ל|ANGEL BAKERY|NESPRESSO|שופרסל בע"מ|בסופר|SHUFERSAL BE\'ER SHEVA 123'),
  ...group(O, 'WOLT|Wolt Israel|10BIS|תן ביס|CIBUS|סיבוס|MCDONALDS|מקדונלד\'ס|מקדונלס|BURGER KING|בורגר ראנץ\'|AROMA ESPRESSO BAR|ארומה אספרסו בר|CAFE CAFE|COFIX|קופיקס|GREG CAFE|LANDWER|DOMINOS PIZZA|פיצה האט|KFC|שיפודי התקווה|מוזס|BBB|ג\'ירף|גירף|אגאדיר|רולדין|STARBUCKS|סינמה סיטי|CINEMA CITY|YES PLANET|רב חן|לב סמדר|UBER EATS|NETFLIX.COM'),
  ...group(G, 'PAZ|פז|פז יילו|PAZ YELLOW|DELEK|דלק|SONOL|סונול|DOR ALON|דור אלון|TEN|טן דלק|ALONIT|PANGO|פנגו|CELLOPARK|סלופארק|אחוזות החוף|חניון עזריאלי|EASY PARK|איזי פארק'),
  ...group(T, 'RAV-KAV|רב קו|ISRAEL RAILWAYS|רכבת ישראל|EGGED|אגד|דן|MOOVIT|GETT|גט טקסי|UBER|YANGO|מונית'),
  ...group(R, 'כביש 6|KVISH 6|DERECH ERETZ|CARMELTON|מנהרות הכרמל|נתיב מהיר'),
  ...group(P, 'SUPER-PHARM|סופר-פארם|סופר פארם|SUPERPHARM|BE PHARM|NEW PHARM|ניו פארם|גוד פארם|GOOD PHARM'),
  ...group(C, 'ZARA|זארה|H&M|CASTRO|קסטרו|FOX|פוקס|GOLF|RENUAR|TERMINAL X|NIKE|ADIDAS|מנגו|אמריקן איגל|AMERICAN EAGLE|TWENTY FOUR SEVEN|הוניגמן|נעלי גלי|שילב|חגורה'),
  ...group(B, 'מכבי שירותי בריאות|MACCABI|כללית|CLALIT|מאוחדת|בית מרקחת|אופטיקנה|רופא שיניים'),
  ...group(A, 'PET SHOP|פט שופ|ZOOLAND|זולנד|וטרינר|אנימל שופ|אוכל לכלבים'),
  ...group(H, 'STEIMATZKY|סטימצקי|צומת ספרים|PLAYSTATION|STEAM|הולמס פלייס|HOLMES PLACE|גו אקטיב|מכון כושר'),
  ...group(V, 'EL AL|אל על|ISRAIR|ARKIA|BOOKING.COM|AIRBNB|WIZZ AIR|מלון דן|FATTAL|פתאל|ISROTEL|ישרוטל|HOTEL LEONARDO'),
  ...group(K, 'מספרת שי|ספא'),
  ...group(Y, 'IQOS|טבק'),
  ...group(M, 'מוסך|צמיגי אבי|איתוראן|פנצריה'),
  ...group(E, 'בלונים'),
  ...group('שונות', 'פרחי הכפר|פרחים ותמונה ממוסגרת|תמונה ממוסגרת'),
  ...group(J, 'מזוזה|בית כנסת'),
  ...group(W, 'בייביסיטר'),
  ...group(S, 'FACEBOOK|PHOTO CENTER|מחסני חשמל|MAHSANEI HASHMAL|KSP|IKEA|ACE|איקאה|BIT|PAYBOX'),
  ...group(F, 'ZOL STOP|COOP SHOP|KESHET TEAMIM|YESH HESED|MAKOLET|SHUK HACARMEL|MARKET IN THE CITY'),
  ...group(O, 'GOLDA|GOLDA ICE CREAM|LEHAMIM|MAX BRENNER|VANIGLIA|HUMMUS ABU SHUKRI|FALAFEL HAKOSEM|HOT CINEMA|BENEDICT|COFIZZ|IRISH PUB'),
  ...group(C, 'PULL&BEAR|BERSHKA|STRADIVARIUS|MASSIMO DUTTI|UNIQLO|PRIMARK|SKECHERS|NEW BALANCE|LEVIS|LACOSTE|CROCS|HAMASHBIR LAZARCHAN|ALDO|INTIMISSIMI|NAOT'),
  ...group(K, 'SEPHORA|SABON|LALINE|KIKO MILANO|MAC COSMETICS|HAIR SALON|NAILS BAR|BEAUTY CENTER'),
  ...group(H, 'TZOMET SFARIM|FITNESS CENTER|GYM|YOGA STUDIO|PILATES'),
  ...group(A, 'PET MARKET|VET CLINIC'),
  ...group(S, 'ISTORE|MAX STOCK|OFFICE DEPOT|FOX HOME|HARDWARE STORE'),
  ...group(G, 'AHUZOT HAHOF|GAS STATION|MENTA'),
  ...group(M, 'CAR WASH|GARAGE|TIRES'),
  ...group('שונות', 'FLOWERS|FLORIST'),
  ...group(B, 'CLINIC|HOSPITAL'),
  ...group(Y, 'TOBACCO'),
  ...group(F, 'HATZI HINAM|CHATZI HINAM|YENOT BITAN|RAMI LEVI|MAAYAN 2000'),
  ...group(H, 'TSOMET SFARIM|STEIMATSKI'),
  ...group(K, 'MISPARA DANA|TISPORET|KOSMETIKA'),
  ...group(M, 'TZMIGIM'),
  ...group(B, 'BEIT MERKAHAT|TEREM'),
  ...group('שונות', 'PERAHIM LEV'),
  ...group(O, 'MISADA HAYAM|CINEMA CITY|MEATBAR'),
  ...group(S, 'KOLBO SHALOM|IVORY|NAAMAN'),
  ...group(C, 'GOLBARY|ADIKA|CONVERSE'),
  ...group(F, 'BAKERY|מאפיית הכפר'),
  ['ביטוח', 'ביטוחים'],
  ['ביטוח לאומי', 'ביטוח לאומי'],
  ...['FIREFOX', 'מגהץ', 'אפליקציה', 'רמת גן', 'xqzv 123', 'ברזלים', 'DIGITAL', 'MOSHE COHEN', 'GLOBAL TRADING', 'UNITED SYSTEMS'].map(name => [name, null])
];

export const BUSINESS_CASES = [
  ['FACEBK ADS', 'קידום ממומן'], ['GOOGLE ADS 1234', 'קידום ממומן'], ['טאבולה', 'קידום ממומן'], ['META PLATFORMS', 'קידום ממומן'],
  ['GOOGLE WORKSPACE', 'מנויים ושירותים'], ['CANVA', 'מנויים ושירותים'], ['חשבונית ירוקה', 'מנויים ושירותים'],
  ['אופיס דיפו', 'צרכי משרד'], ['רו"ח כהן', 'רואה חשבון'], ['מע"מ', 'מע״מ'], ['מס הכנסה מקדמות', 'מקדמות מס הכנסה'],
  ['ביטוח לאומי', 'מקדמות ביטוח לאומי'], ['ביטוח לאומי עובדים', 'ביטוח לאומי עובדים'], ['חברת חשמל', 'חשמל'], ['שכירות משרד', 'שכירות'],
  ['DHL', 'ספקים'], ['FIVERR', 'פרילנסרים'], ['צלם סטודיו', 'צילום'], ['עמלת ניהול', 'עמלות וריביות בנקים'], ['משכורת לחשבון הבית', 'משכורת לחשבון הבית'],
  ['מכונת תספורת', 'סחורה'], ['WAHL PROFESSIONAL', 'סחורה'], ['BABYLISS PRO', 'סחורה'], ['מכונה לתספורת', 'סחורה'], ['וואל', 'סחורה'], ['ציוד למספרות בע"מ', 'סחורה']
];

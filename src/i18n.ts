import { AR } from './i18n-ar';

/**
 * Interface language. The application is written in French; in Arabic, displayed text,
 * labels and dialogs are translated at display time (exact sentences, then patterns for
 * dates, numbers and names). Data, exports and stored values are never translated.
 */
export type Lang = 'fr' | 'ar';
export const LANG_KEY = 'mes-conges-lang';

export function readLang(storage?: Pick<Storage, 'getItem'>): Lang {
  try { return (storage ?? window.localStorage).getItem(LANG_KEY) === 'ar' ? 'ar' : 'fr'; } catch { return 'fr'; }
}

const MONTHS: [RegExp, string][] = [
  [/\bjanv(?:ier|\.)/gi, 'جانفي'], [/\bf[ée]vr(?:ier|\.)/gi, 'فيفري'], [/\bmars\b/gi, 'مارس'], [/\bavr(?:il|\.)/gi, 'أفريل'],
  [/\bmai\b/gi, 'ماي'], [/\bjuin\b/gi, 'جوان'], [/\bjuil(?:let|\.)/gi, 'جويلية'], [/\bao[uû]t\b/gi, 'أوت'],
  [/\bsept(?:embre|\.)/gi, 'سبتمبر'], [/\boct(?:obre|\.)/gi, 'أكتوبر'], [/\bnov(?:embre|\.)/gi, 'نوفمبر'], [/\bd[ée]c(?:embre|\.)/gi, 'ديسمبر'],
  [/\blundi\b/gi, 'الاثنين'], [/\bmardi\b/gi, 'الثلاثاء'], [/\bmercredi\b/gi, 'الأربعاء'], [/\bjeudi\b/gi, 'الخميس'],
  [/\bvendredi\b/gi, 'الجمعة'], [/\bsamedi\b/gi, 'السبت'], [/\bdimanche\b/gi, 'الأحد'],
];
/** Dates formatted in French (« 30 nov. 2026 », « Lundi 30 Novembre 2026 », « à 14:05 »). */
export function translateDate(text: string): string {
  let out = text;
  for (const [re, ar] of MONTHS) out = out.replace(re, ar);
  return out.replace(/\bà (\d{1,2}:\d{2})/g, 'على $1').replace(/\ble (\d)/g, '$1');
}
const onlyDate = (text: string) => !/[A-Za-zÀ-ÿ]/.test(translateDate(text));

type Rule = [RegExp, (m: RegExpExecArray) => string];
const RULES: Rule[] = [
  [/^Congé annuel (\d{4})$/, m => `عطلة سنوية ${m[1]}`],
  [/^Ancienneté (\d{4})$/, m => `أقدمية ${m[1]}`],
  [/^Dimanche (.+)$/, m => `الأحد ${translateDate(m[1])}`],
  [/^Shifts · (.+)$/, m => `شيفتات · ${translateDate(m[1])}`],
  [/^Solde initial · (.+)$/, m => `رصيد أولي · ${translateDate(m[1])}`],
  [/^Expire le (.+)$/, m => `ينتهي في ${translateDate(m[1])}`],
  [/^ le (.+)$/, m => ` في ${translateDate(m[1])}`],
  [/^Du (.+) au (.+)$/, m => `من ${translateDate(m[1])} إلى ${translateDate(m[2])}`],
  [/^(.+) j acquis$/, m => `${m[1]} يوم مكتسب`],
  [/^(.+) J RESTANT$/, m => `متبقٍ ${m[1]} يوم`],
  [/^−(.+) j$/, m => `−${m[1]} يوم`],
  [/^Congés annuels · (.+) j disponibles$/, m => `العطل السنوية · ${m[1]} يوم متاح`],
  [/^Repos compensatoire · (.+) j disponibles$/, m => `الراحة التعويضية · ${m[1]} يوم متاح`],
  [/^Dernière sauvegarde : (.+)$/, m => `آخر نسخة: ${translateDate(m[1])}`],
  [/^Jour férié : (.+)$/, m => `يوم عطلة: ${translate(m[1])}`],
  [/^Jour férié · (\d+)h$/, m => `يوم عطلة · ${m[1]} س`],
  [/^Modifier le solde initial du (.+)$/, m => `تعديل الرصيد الأولي بتاريخ ${translateDate(m[1])}`],
  [/^Supprimer le solde initial du (.+)$/, m => `حذف الرصيد الأولي بتاريخ ${translateDate(m[1])}`],
  [/^Désactiver les shifts de (.+)$/, m => `إيقاف شيفتات ${translateDate(m[1])}`],
  [/^(Modifier|Supprimer|Masquer|Rétablir) (.+)$/, m => `${({ Modifier: 'تعديل', Supprimer: 'حذف', Masquer: 'إخفاء', Rétablir: 'إرجاع' } as Record<string, string>)[m[1]]} ${translate(m[2])}`],
  [/^Prolonger le solde (\d{4}) jusqu’au 31\/12\/(\d{4}) \? Attention : un solde ne peut être prolongé qu’une seule fois, cette prolongation sera définitive\.$/, m => `تمديد رصيد ${m[1]} إلى غاية 31/12/${m[2]}؟ تنبيه: لا يمكن تمديد الرصيد إلا مرة واحدة، وسيكون هذا التمديد نهائياً.`],
  [/^Solde (\d{4}) prolongé jusqu’au 31\/12\/(\d{4})\. Il ne pourra plus être prolongé\.$/, m => `تم تمديد رصيد ${m[1]} إلى غاية 31/12/${m[2]}. لا يمكن تمديده مرة أخرى.`],
  [/^Le solde (\d{4}) a déjà été prolongé une fois : une nouvelle prolongation n’est pas possible\.$/, m => `رصيد ${m[1]} سبق تمديده مرة واحدة: لا يمكن تمديده مرة أخرى.`],
  [/^Le solde (\d{4}) a expiré le (.+) : il ne peut plus être prolongé\.$/, m => `انتهت صلاحية رصيد ${m[1]} في ${translateDate(m[2])}: لم يعد بالإمكان تمديده.`],
  [/^Le solde (\d{4}) est entièrement utilisé\.$/, m => `رصيد ${m[1]} مستعمل بالكامل.`],
  [/^Aucun droit annuel (\d{4}) à prolonger\.$/, m => `لا يوجد حق سنوي ${m[1]} لتمديده.`],
  [/^Solde compensatoire insuffisant : ([\d,]+) j disponibles?, ([\d,]+) j demandés?\.$/, m => `الرصيد التعويضي غير كافٍ: ${m[1]} يوم متاح، و${m[2]} يوم مطلوب.`],
  [/^Solde annuel insuffisant : ([\d,]+) j disponibles? à cette date, ([\d,]+) j demandés?\. Un droit annuel doit être encore valable le premier jour du congé\.$/, m => `الرصيد السنوي غير كافٍ: ${m[1]} يوم متاح في هذا التاريخ، و${m[2]} يوم مطلوب. يجب أن يكون الحق السنوي صالحاً في أول يوم من العطلة.`],
  [/^La date de début doit être un jour travaillé \(ni repos hebdomadaire ni jour férié\)\. Prochain jour travaillé : (.+)\.$/, m => `يجب أن يكون تاريخ البداية يوم عمل (ليس يوم راحة أسبوعية ولا عيداً). أقرب يوم عمل: ${translateDate(m[1])}.`],
  [/^Jour férié travaillé enregistré : (\d) jours? ajoutés?\.$/, m => `تم تسجيل يوم العطلة المشتغل: أُضيف ${m[1]} يوم.`],
  [/^Le (.+) est déjà un jour férié \((.+)\)\. Le remplacer par « (.+) » \?$/, m => `${translateDate(m[1])} هو يوم عطلة أصلاً (${translate(m[2])}). هل تريد استبداله بـ « ${m[3]} »؟`],
  [/^Un congé ou une journée travaillée est enregistré le (.+), avant cette date\. Vérifiez la date de début ou corrigez d’abord cet enregistrement\.$/, m => `توجد عطلة أو يوم عمل مسجل في ${translateDate(m[1])}، قبل هذا التاريخ. تحقق من تاريخ البداية أو صحّح هذا التسجيل أولاً.`],
  [/^(.+?\.) (?:(\d+) congés? à venir recalculés?\.(?: (Vérifiez vos congés à venir : certains n’ont pas pu être recalculés\.))?|(Vérifiez vos congés à venir : certains n’ont pas pu être recalculés\.))$/, m => [translate(m[1]), m[2] ? `أُعيد حساب ${m[2]} عطلة قادمة.` : '', (m[3] || m[4]) ? 'تحقق من عطلك القادمة: تعذّر إعادة حساب بعضها.' : ''].filter(Boolean).join(' ')],
  [/^Prolonger le solde (\d{4}) d’une année \?$/, m => `تمديد رصيد ${m[1]} بسنة؟`],
  [/^Solde (compensatoire|annuel) insuffisant\.$/, m => `الرصيد ${m[1] === 'annuel' ? 'السنوي' : 'التعويضي'} غير كافٍ.`],
  [/^(\d+) shifts? enregistrés?$/, m => `${m[1]} شيفت مسجل`],
  [/^Aujourd’hui : (.+)\.$/, m => `اليوم: ${translate(m[1])}.`],
  [/^Aujourd’hui, c’est dimanche\.$/, () => 'اليوم الأحد.'],
  [/^(.+), c’est dimanche\.$/, m => `${translateDate(m[1])}، يوم أحد.`],
  [/^(\d{1,2} \S+ \d{4}) : (.+)\.$/, m => `${translateDate(m[1])}: ${translate(m[2])}.`],
  [/^(.+ : [\d,]+ j)( ; .+ : [\d,]+ j)*$/, m => m[0].split(' ; ').map(part => { const [, label, n] = /^(.+) : ([\d,]+) j$/.exec(part)!; return `${translate(label)}: ${n} يوم`; }).join('؛ ')],
  [/^(.+) : (jour|mois|année)$/, m => `${translate(m[1])}: ${({ jour: 'اليوم', mois: 'الشهر', année: 'السنة' } as Record<string, string>)[m[2]]}`],
  [/^Nouvelle version disponible : (.+)\.$/, m => `نسخة جديدة متاحة: ${m[1]}.`],
  [/^(.+) \(build (.+)\)$/, m => `${m[1]} (إصدار ${m[2]})`],
  [/^(\d+(?:[.,]\d+)?) heures travaillées$/, m => `${m[1]} ساعات عمل`],
];

/** Translate one displayed string to Arabic; unknown text is returned unchanged. */
export function translate(text: string): string {
  const core = text.trim();
  if (!core) return text;
  const lead = text.slice(0, text.indexOf(core)), trail = text.slice(text.indexOf(core) + core.length);
  const exact = AR[core] ?? AR[text];
  if (exact !== undefined) return AR[text] !== undefined ? AR[text] : lead + exact + trail;
  for (const [re, fn] of RULES) { const m = re.exec(text); if (m) return fn(m); }
  if (core.includes(' · ')) {
    const parts = core.split(' · ');
    const translated = parts.map(p => translate(p));
    if (translated.some((t, i) => t !== parts[i])) return lead + translated.join(' · ') + trail;
  }
  if (onlyDate(core)) return lead + translateDate(core) + trail;
  return text;
}

const ATTRS = ['aria-label', 'placeholder', 'title'];
const original = new WeakMap<Node, string>();
function translateNode(node: Node) {
  if (node.nodeType === Node.TEXT_NODE) {
    const parent = node.parentElement;
    if (!parent || parent.closest('script,style,textarea,[data-no-translate]')) return;
    const value = node.nodeValue ?? '';
    if (original.get(node) !== undefined && translate(original.get(node)!) === value) return;
    const next = translate(value);
    if (next !== value) { original.set(node, value); node.nodeValue = next; }
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as Element;
  if (el.closest('[data-no-translate]')) return;
  translateAttributes(el);
  for (const child of Array.from(el.childNodes)) translateNode(child);
}
function translateAttributes(el: Element) {
  for (const attr of ATTRS) {
    const value = el.getAttribute(attr);
    if (value) { const next = translate(value); if (next !== value) el.setAttribute(attr, next); }
  }
}

let observer: MutationObserver | null = null;
/** Apply the language to the document. French needs no processing. */
export function applyLanguage(lang: Lang, doc: Document = document) {
  doc.documentElement.lang = lang;
  doc.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  if (lang !== 'ar') return;
  if (observer) { translateNode(doc.body); return; }
  const win = doc.defaultView;
  if (win) {
    const confirm = win.confirm.bind(win), alert = win.alert.bind(win);
    win.confirm = (message?: string) => confirm(message === undefined ? message : translate(String(message)));
    win.alert = (message?: unknown) => alert(message === undefined ? message : translate(String(message)));
  }
  observer = new MutationObserver(records => {
    for (const r of records) {
      if (r.type === 'characterData') translateNode(r.target);
      else if (r.type === 'attributes') { const el = r.target as Element; if (!el.closest('[data-no-translate]')) translateAttributes(el); }
      else r.addedNodes.forEach(translateNode);
    }
  });
  observer.observe(doc.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  translateNode(doc.body);
}

/** Save the choice and reload so the whole interface starts in that language. */
export function changeLanguage(lang: Lang) {
  try { window.localStorage.setItem(LANG_KEY, lang); } catch { /* Keeps the current language. */ }
  window.location.reload();
}

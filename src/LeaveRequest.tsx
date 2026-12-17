import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { FileText, Printer, X } from 'lucide-react';
import { addDays, fmt, leavePeriod, leaveTypeLabel, num, type Data, type Leave } from './domain';
import { readLang, translate, translateDate } from './i18n';

const long = (date: string) => fmt(date, { day: 'numeric', month: 'long', year: 'numeric' });

/** Return date: next working day after the leave (older calendar-day leaves: the day after). */
export function returnDate(data: Data, leave: Leave) {
  if (leave.counting === 'workdays') {
    try { return leavePeriod(data, leave.start, leave.days).back; } catch { /* Falls back below. */ }
  }
  return addDays(leave.end, 1);
}

type Letter = { title: string; date: string; object: string; salutation: string; body: string; split?: string; motif?: string; closing: string; employee: string; manager: string; footer: string; labels: { name: string; position: string; matricule: string; employer: string } };

/** Text of a formal leave request, in the interface language (French or Arabic). */
export function leaveLetter(data: Data, leave: Leave, today: string, lang = readLang()): Letter {
  const ar = lang === 'ar';
  const d = (date: string) => ar ? translateDate(long(date)) : long(date);
  const type = leaveTypeLabel(leave.type).replace(' (soldes)', '');
  const typeText = ar ? translate(type) : type.toLowerCase();
  const days = num(leave.days);
  const unit = leave.counting === 'workdays' ? (ar ? 'يوم عمل' : leave.days > 1 ? 'jours ouvrables' : 'jour ouvrable') : (ar ? 'يوم' : leave.days > 1 ? 'jours' : 'jour');
  const back = d(returnDate(data, leave));
  const paid = (leave.type ?? 'paid') === 'paid';
  if (ar) return {
    title: 'مطلب عطلة', date: `في ${d(today)}`, object: 'الموضوع: مطلب عطلة', salutation: 'سيدي / سيدتي،',
    body: `يشرفني أن أطلب منكم الموافقة على منحي ${typeText} مدتها ${days} ${unit}، من ${d(leave.start)} إلى ${d(leave.end)}، على أن أستأنف العمل يوم ${back}.`,
    split: paid ? `تُخصم هذه العطلة من رصيدي: ${[leave.comp ? `${num(leave.comp)} يوم راحة تعويضية` : '', leave.annual ? `${num(leave.annual)} يوم عطلة سنوية` : ''].filter(Boolean).join(' و')}.` : undefined,
    motif: leave.note ? `السبب: ${leave.note}` : undefined,
    closing: 'وتفضلوا بقبول فائق عبارات التقدير والاحترام.', employee: 'إمضاء العون', manager: 'رأي المسؤول وتأشيرته',
    footer: 'وثيقة أُعدّت بتطبيق عطلي (Mes Congés)', labels: { name: 'الاسم واللقب', position: 'الخطة', matricule: 'المعرّف الوحيد', employer: 'المؤجر' },
  };
  return {
    title: 'Demande de congé', date: `Le ${d(today)}`, object: 'Objet : demande de congé', salutation: 'Madame, Monsieur,',
    body: `J’ai l’honneur de solliciter un ${typeText} de ${days} ${unit}, du ${d(leave.start)} au ${d(leave.end)} inclus, avec reprise du travail le ${back}.`,
    split: paid ? `Ce congé sera imputé sur mes droits : ${[leave.comp ? `${num(leave.comp)} jour(s) de repos compensatoire` : '', leave.annual ? `${num(leave.annual)} jour(s) de congé annuel` : ''].filter(Boolean).join(' et ')}.` : undefined,
    motif: leave.note ? `Motif : ${leave.note}` : undefined,
    closing: 'Je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.', employee: 'Signature de l’employé(e)', manager: 'Avis et visa du responsable',
    footer: 'Document préparé avec l’application Mes Congés', labels: { name: 'Nom et prénom', position: 'Poste', matricule: 'Matricule', employer: 'Employeur' },
  };
}

/** Preview + print (Android print service or browser) of a leave request, ready to sign. */
export function LeaveRequestSheet({ data, leave, today, onClose, onPrint }: { data: Data; leave: Leave; today: string; onClose: () => void; onPrint: () => void }) {
  const letter = leaveLetter(data, leave, today);
  const ar = readLang() === 'ar';
  const p = data.profile ?? {};
  useEffect(() => { document.body.classList.add('request-open'); return () => document.body.classList.remove('request-open'); }, []);
  const line = (label: string, value?: string) => <p className="request-field"><span>{label} :</span> <b>{value || '……………………………'}</b></p>;
  return createPortal(<div className="request-overlay" role="dialog" aria-modal="true" aria-label={letter.title} data-no-translate dir={ar ? 'rtl' : 'ltr'} lang={ar ? 'ar' : 'fr'}>
    <div className="request-toolbar print-hide">
      <span><FileText size={18} aria-hidden="true"/> {letter.title}</span>
      <button type="button" className="primary" onClick={onPrint}><Printer size={16} aria-hidden="true"/> {ar ? 'طباعة / PDF' : 'Imprimer / PDF'}</button>
      <button type="button" className="icon-button" onClick={onClose} aria-label={ar ? 'إغلاق' : 'Fermer'}><X size={18}/></button>
    </div>
    <article className="request-sheet">
      <header className="request-head">
        <div>{line(letter.labels.name, p.name)}{line(letter.labels.position, p.position)}{line(letter.labels.matricule, p.matricule)}</div>
        <div className="request-to">{line(letter.labels.employer, p.employer)}<p>{letter.date}</p></div>
      </header>
      <h1>{letter.object}</h1>
      <p>{letter.salutation}</p>
      <p>{letter.body}</p>
      {letter.split && <p>{letter.split}</p>}
      {letter.motif && <p>{letter.motif}</p>}
      <p>{letter.closing}</p>
      <div className="request-signatures"><div><span>{letter.employee}</span></div><div><span>{letter.manager}</span></div></div>
      <footer>{letter.footer}</footer>
    </article>
  </div>, document.body);
}

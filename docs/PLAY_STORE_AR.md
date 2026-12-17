# نشر «Mes Congés» على Google Play — دليل مبسّط

> كل ما يمكن تحضيره تقنياً جاهز: ملف **`.aab`** موقَّع بنفس المفتاح الدائم يُضاف تلقائياً إلى كل إصدار على GitHub (اسمه ينتهي بـ `-googleplay.aab`)، وصفحة الخصوصية وشروط الاستعمال منشورة. يبقى ما لا يمكن فعله إلا من حسابك أنت.

## ما يجب معرفته قبل البدء

- **التكلفة:** 25 دولاراً تُدفع مرة واحدة لفتح حساب مطوّر (Google Play Console).
- **الحساب الشخصي الجديد:** تشترط Google اختباراً مغلقاً مع **12 مختبِراً على الأقل لمدة 14 يوماً متتالية** قبل السماح بالنشر للعموم. أصدقاؤك الذين سيستعملون التطبيق يمكن أن يكونوا هؤلاء المختبِرين.
- **التحقق من الهوية:** تطلب Google بطاقة هوية وعنوان ورقم هاتف.

## القيم الجاهزة للنسخ

| الخانة في Play Console (بالفرنسية) | القيمة |
|---|---|
| Nom de l'application | `Mes Congés` |
| Catégorie | `Productivité` |
| Adresse e-mail | بريدك الإلكتروني |
| Règles de confidentialité (URL) | `https://zidinaila1968-create.github.io/Agenda/privacy.html` |
| Site Web | `https://zidinaila1968-create.github.io/Agenda/` |
| Nom du package | `tn.mesconges.app` |

**Description courte (FR, 80 caractères max) :**
`Suivez vos congés, repos compensatoires et jours fériés, selon le Code du travail.`

**Description courte (AR) :**
`تابع عطلك وأيام الراحة التعويضية والأعياد حسب مجلة الشغل التونسية.`

**Description complète (FR) :**
```
Mes Congés vous aide à suivre simplement vos droits au repos :
• dimanches, jours fériés et shifts travaillés, convertis en repos compensatoire ;
• congés annuels calculés chaque mois (Code du travail tunisien, art. 113 à 118, ou 30 jours par an), ancienneté, expiration et prolongation ;
• congés posés en jours ouvrables : repos hebdomadaire et jours fériés non décomptés, date de reprise calculée, demi-journées ;
• congés de maladie, maternité, exceptionnels ou sans solde ;
• demande de congé prête à imprimer ou à enregistrer en PDF ;
• simulateur : combien de jours aurez-vous à une date future ?
• calendrier, rapports Excel / CSV / PDF, rappels, widget des soldes ;
• jours fériés tunisiens mis à jour selon les annonces officielles ;
• interface en français et en arabe, thème sombre, verrouillage de l'application.

Vos données restent sur votre téléphone. Sauvegarde facultative dans votre propre Google Drive (dossier caché de l'application). Sans publicité, sans compte obligatoire.
```

**Description complète (AR):**
```
يساعدك تطبيق «عطلي» على متابعة حقوقك في الراحة بسهولة:
• أيام الأحد والأعياد والشيفتات المشتغلة تتحول إلى راحة تعويضية؛
• العطل السنوية تُحتسب كل شهر (مجلة الشغل التونسية، الفصول 113 إلى 118، أو 30 يوماً في السنة)، مع الأقدمية وانتهاء الصلاحية والتمديد؛
• العطل تُحتسب بأيام العمل: يوم الراحة الأسبوعية والأعياد لا تُخصم، مع حساب تاريخ العودة ونصف اليوم؛
• عطل المرض والأمومة والعطل الاستثنائية وبدون أجر؛
• مطلب عطلة جاهز للطباعة أو الحفظ PDF؛
• محاكي: كم يوماً سيكون لديك في تاريخ قادم؟
• رزنامة وتقارير Excel / CSV / PDF وتذكيرات وأداة الرصيد على الشاشة الرئيسية؛
• الأعياد التونسية تُحدَّث حسب الإعلانات الرسمية؛
• واجهة بالعربية والفرنسية، وضع داكن، وقفل للتطبيق.

بياناتك تبقى على هاتفك. نسخ احتياطي اختياري في حسابك الخاص على Google Drive. دون إشهار ودون حساب إجباري.
```

## أجوبة الاستمارات

- **Sécurité des données (أمان البيانات):**
  - Votre application collecte-t-elle ou partage-t-elle des données ? → `Non` (البيانات لا تصل إلى أي خادم للمطوّر؛ النسخة الاحتياطية تُحفظ في حساب Google الخاص بالمستعمل وبطلب منه).
  - Les données sont-elles chiffrées en transit ? → `Oui` (HTTPS فقط).
  - Suppression des données → يكفي حذف التطبيق، أو قطع الاتصال بـ Google Drive من الإعدادات.
- **Classification du contenu (تصنيف المحتوى):** الفئة `Utilitaire, productivité…`، والإجابة `Non` على كل الأسئلة (لا عنف، لا محتوى للبالغين، لا مشتريات) → النتيجة: «Tout public / PEGI 3».
- **Public cible:** `18 ans et plus`.
- **Annonces:** `Non, mon application ne contient pas d'annonces`.
- **Accès à l'application:** `Toutes les fonctionnalités sont disponibles sans restriction`.

## الصور المطلوبة

- أيقونة 512×512: الملف `public/icon-512.png` في المستودع.
- صورة العرض 1024×500 وصورتان على الأقل من شاشة الهاتف: يمكنني تحضيرها عندما تقرر النشر.

## ملاحظة مهمة حول المفتاح

عند رفع أول ملف `.aab` تقترح Google خدمة **Play App Signing**. اختر «Utiliser la clé de signature d'application générée par Google» إذا أردت أن تحتفظ Google بمفتاح التطبيق، **لكن** عندها لن يمكن تثبيت نسخ GitHub فوق نسخة Play (توقيع مختلف). الحل الأبسط: اختر رفع المفتاح الحالي (**Exporter et importer une clé depuis un keystore Java**) حتى تبقى النسختان متوافقتين ويستمر النسخ الاحتياطي على Google Drive دون تغيير SHA-1.

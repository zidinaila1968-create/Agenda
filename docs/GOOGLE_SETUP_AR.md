# تفعيل النسخ الاحتياطي التلقائي على Google Drive

الكود جاهز في التطبيق. يبقى عليك عمل يُنجز **مرة واحدة فقط** (حوالي 30 دقيقة)، ولا يمكن لأحد غيرك القيام به لأنه يخص مفتاحك وحسابك في Google.

## كيف يعمل (مثل Truecaller)

- في **Paramètres → Sauvegarde Google Drive** تضغط «Connecter mon compte Google» وتختار حسابك من الهاتف. لا كلمة مرور داخل التطبيق: Android وGoogle هما من يعرضان شاشة الموافقة.
- بعد ذلك، كل تعديل يُرفع تلقائياً بعد بضع ثوانٍ. وإذا لم يكن هناك إنترنت، يُعاد الرفع عند عودة الاتصال أو عند فتح التطبيق.
- تُحفظ النسخ في مجلد مخفي خاص بالتطبيق داخل Drive (`appDataFolder`). التطبيق لا يرى ملفاتك الأخرى، وهي لا تظهر بين ملفاتك. يُحتفظ بآخر 10 نسخ، ونسخة لكل يوم لمدة 14 يوماً، ونسخة لكل شهر لمدة 12 شهراً.
- عند تغيير الهاتف أو إعادة التثبيت: ثبّت التطبيق، ثم «Connecter mon compte Google»، فيعرض عليك التطبيق آخر نسخة مع ملخصها، فتضغط «Restaurer cette sauvegarde». ويمكن أيضاً اختيار نسخة أقدم من «Restaurer une sauvegarde». قبل الاستبدال تُحفظ نسخة محلية من بيانات الهاتف الحالية.
- مساحة Drive المستعملة صغيرة جداً: بضع كيلوبايتات لكل نسخة.

## الطريقة السهلة (من الهاتف، دون أوامر)

يمكن إنشاء المفتاح مسبقاً، فيبقى عليك نسخ ملف `a-copier-dans-github.txt` كاملاً ولصقه في سرّ واحد في GitHub باسم `MES_CONGES_KEYSTORE`. يحتوي هذا الملف على السطر `motdepasse:…` متبوعاً بالمفتاح. احفظ أيضاً `mesconges-release.p12` و`mot-de-passe.txt` في مكان آمن. وتبقى الطريقة اليدوية أدناه صالحة.

## الخطوة 1: مفتاح التوقيع الدائم (على الحاسوب)

يجب أن تُوقَّع كل نسخ التطبيق بالمفتاح نفسه، لسببين: كي تُثبَّت التحديثات فوق النسخة القديمة دون حذف البيانات، ولأن Google تتعرف على التطبيق بواسطة بصمة هذا المفتاح (SHA-1).

### أ. تثبيت Java (مرة واحدة)

- **Windows:** حمّل «Temurin JDK 17» من <https://adoptium.net/> وثبّته مع الإعدادات الافتراضية، ثم افتح **PowerShell**.
- **macOS:** ثبّت Temurin JDK 17 من الموقع نفسه، ثم افتح **Terminal**.
- **Linux:** `sudo apt install openjdk-17-jdk-headless`

### ب. إنشاء المفتاح

اكتب هذا الأمر (هو نفسه على جميع الأنظمة):

```
keytool -genkeypair -v -storetype PKCS12 -keystore mesconges-release.p12 -alias mesconges -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Mes Conges"
```

سيطلب منك كلمة مرور مرتين (لن تظهر الحروف أثناء الكتابة، هذا عادي). اختر كلمة مرور قوية واحفظها.

> ⚠️ **احتفظ بالملف `mesconges-release.p12` وبكلمة المرور في مكانين آمنين** (مثلاً قرص USB، وفي Drive الخاص بك داخل ملف مضغوط بكلمة مرور). إذا ضاع المفتاح فلن تتمكن من تحديث التطبيق دون إعادة تثبيته، وسيلزم إعادة الخطوة 2. لا ترسل الملف ولا كلمة المرور لأي شخص، ولا تضعهما في المستودع.

### ج. تحويل المفتاح إلى نص

- **Windows (PowerShell):**
  ```
  [Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\mesconges-release.p12")) | Set-Content mesconges-release.txt
  ```
- **macOS:** `base64 -i mesconges-release.p12 -o mesconges-release.txt`
- **Linux:** `base64 -w0 mesconges-release.p12 > mesconges-release.txt`

### د. إضافة السرّين في GitHub

في صفحة المستودع: **Settings → Secrets and variables → Actions → New repository secret**، وأنشئ:

| الاسم | القيمة |
|---|---|
| `MES_CONGES_KEYSTORE` | كل محتوى الملف `mesconges-release.txt` |
| `MES_CONGES_KEYSTORE_PASSWORD` | كلمة المرور التي اخترتها |

بعد ذلك احذف الملف `mesconges-release.txt` (واحتفظ بملف `.p12`).

### هـ. الحصول على البصمة SHA-1

بعد أول بناء ناجح على GitHub (تبويب **Actions → Android test APK**، ثم آخر تشغيل)، تجد في ملخص التشغيل سطراً بهذا الشكل:
`Signature : permanent` و`SHA-1 du certificat : AB:CD:…`

يمكنك أيضاً الحصول عليها على الحاسوب بالأمر:
`keytool -list -v -keystore mesconges-release.p12 -alias mesconges`
(السطر الذي يبدأ بـ `SHA1:`).

ومنذ هذه اللحظة، **كل بناء ناجح يُنشر تلقائياً في صفحة Releases** للمستودع، ومنها تحمّل ملف APK على الهاتف.

## الخطوة 2: تسجيل التطبيق في Google Cloud (من الحاسوب أو الهاتف)

1. افتح <https://console.cloud.google.com/> بحسابك، وأنشئ مشروعاً جديداً (مثلاً `mes-conges`).
2. **APIs & Services → Library**: ابحث عن **Google Drive API** واضغط **Enable**.
3. **Google Auth Platform → Branding**: اسم التطبيق `Mes Congés`، وبريدك كبريد الدعم وبريد المطوّر.
4. **Audience**: اختر **External**. ما دام التطبيق في حالة **Testing**، أضف بريدك (الحساب الموجود على الهاتف) في **Test users**.
5. **Data Access → Add or remove scopes**: أضف `https://www.googleapis.com/auth/drive.appdata` فقط. هذا النطاق «غير حساس»: لا يتطلب مراجعة أمنية من Google.
6. **Clients → Create client → Android**:
   - Package name: `tn.mesconges.app`
   - SHA-1 certificate fingerprint: البصمة من الخطوة 1-هـ (المفتاح الدائم وليس غيره)
   - لا حاجة لنسخ أي Client ID إلى التطبيق: Google تتعرف عليه بالحزمة والبصمة.

قد يستغرق تفعيل العميل بضع دقائق. أسماء القوائم قد تختلف قليلاً. المرجع الرسمي: <https://support.google.com/cloud/answer/6158849>.

> إذا طلب منك التطبيق إعادة الاتصال بعد بضعة أيام، فهذا بسبب حالة **Testing**. حينها اضغط في **Audience** على **Publish app** (أي In production). مع نطاق `drive.appdata` وحده لا تفرض Google مراجعة أمنية، لكنها قد تطلب منك تأكيد بعض المعلومات.

## الخطوة 3: التثبيت والتجربة

1. **قبل أي شيء**: في التطبيق الحالي اضغط **Paramètres → Exporter JSON** وتحقق من وجود الملف. النسخة الحالية موقعة بمفتاح مختلف، لذلك يجب حذفها قبل تثبيت النسخة الجديدة (مرة واحدة فقط).
2. احذف التطبيق القديم، ثم ثبّت ملف APK من **Releases** (السماح بالتثبيت من مصادر غير معروفة إذا طلبه الهاتف)، واستورد ملف JSON.
3. **Paramètres → Sauvegarde Google Drive → Connecter mon compte Google**، اختر حسابك ووافق. يجب أن يظهر «Dernière sauvegarde : …».
4. التجربة الحقيقية: احذف التطبيق، أعد تثبيته، ثم «Connecter mon compte Google» ← **Restaurer cette sauvegarde**. يجب أن تعود كل بياناتك.

بعد هذه التجربة، تُثبَّت التحديثات التالية فوق التطبيق مباشرة دون حذفه.

## إذا ظهرت رسالة خطأ

| الرسالة أو العَرَض | السبب المحتمل |
|---|---|
| خطأ في الاتصال أو «auth» مباشرة بعد اختيار الحساب | البصمة SHA-1 أو اسم الحزمة في Google Cloud لا يطابقان، أو التطبيق مثبت من بناء غير موقع بالمفتاح الدائم، أو العميل لم يُفعَّل بعد (انتظر بضع دقائق) |
| `access_denied` أو رفض الوصول | الحساب ليس ضمن **Test users** |
| خطأ 403 من Drive | **Google Drive API** غير مفعّلة في المشروع |
| «Connexion impossible» دون إنترنت | عادي: تتم المحاولة من جديد تلقائياً |

النسخة الاحتياطية في Drive لا تُغني عن تصدير JSON بين الحين والآخر، خاصة قبل أي تغيير كبير.

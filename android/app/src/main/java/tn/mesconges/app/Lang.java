package tn.mesconges.app;

import android.content.Context;
import java.util.HashMap;
import java.util.Map;

/** Interface language chosen in the app (fr / ar), used for native dialogs, messages and the notification channel. */
final class Lang {
    private static final String PREFS = "ui";
    private static final String KEY = "lang";
    private static final Map<String, String> AR = new HashMap<String, String>();
    static {
        AR.put("Confirmer", "تأكيد");
        AR.put("Annuler", "إلغاء");
        AR.put("Impossible d’ouvrir le sélecteur de fichiers.", "تعذّر فتح نافذة اختيار الملفات.");
        AR.put("Document trop volumineux.", "الملف كبير جداً.");
        AR.put("Document Excel invalide.", "ملف Excel غير صالح.");
        AR.put("Réglages indisponibles.", "الإعدادات غير متاحة.");
        AR.put("Aucun navigateur disponible.", "لا يوجد متصفح متاح.");
        AR.put("Impression indisponible sur cet appareil.", "الطباعة غير متاحة على هذا الهاتف.");
        AR.put("Un enregistrement est déjà en cours.", "هناك عملية حفظ جارية.");
        AR.put("Impossible de préparer l’enregistrement. Les données locales sont conservées.", "تعذّر تحضير الحفظ. بياناتك على الهاتف محفوظة.");
        AR.put("Sélection interrompue : choisissez à nouveau la sauvegarde.", "توقف الاختيار: اختر النسخة الاحتياطية من جديد.");
        AR.put("Document enregistré.", "تم حفظ الملف.");
        AR.put("Échec de l’enregistrement ; le fichier choisi peut être incomplet. Les données locales sont conservées.", "فشل الحفظ؛ قد يكون الملف المختار ناقصاً. بياناتك على الهاتف محفوظة.");
        AR.put("Rappels", "التذكيرات");
        AR.put("Dimanches, jours fériés et congés qui expirent", "أيام الأحد والأعياد والعطل التي ستنتهي");
        AR.put("Déverrouillez pour ouvrir Mes Congés", "افتح القفل لفتح التطبيق");
        AR.put("Mes Congés", "Mes Congés");
        AR.put("Compensatoire", "تعويضي");
        AR.put("Annuel", "سنوي");
        AR.put("Total", "المجموع");
        AR.put("jours", "يوم");
        AR.put("Ouvrez l’application", "افتح التطبيق");
    }

    private Lang() {}

    static void set(Context c, String lang) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, "ar".equals(lang) ? "ar" : "fr").apply();
    }

    static boolean arabic(Context c) {
        return "ar".equals(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "fr"));
    }

    /** French source text, or its Arabic translation when the app is in Arabic. */
    static String t(Context c, String fr) {
        if (!arabic(c)) return fr;
        String ar = AR.get(fr);
        return ar == null ? fr : ar;
    }
}

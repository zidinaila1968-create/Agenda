# Mes Congés

Première version locale d'une application en français pour organiser les repos compensatoires, les congés annuels, les shifts et les jours fériés en Tunisie.

## Démarrage

Prérequis : Node.js 20.19+ ou 22.12+.

```sh
npm ci
npm run dev
npm test
npm run build
```

Ouvrir l'adresse indiquée par Vite. Le serveur de développement écoute sur `0.0.0.0` et accepte les hôtes de prévisualisation.

## État de cette version

**Prototype local, pas encore prêt pour la production ni pour des données irremplaçables.** Les données sont stockées dans le navigateur de l'appareil, pas dans un compte. Utiliser Paramètres → Exporter JSON pour les sauvegarder. Effacer les données du navigateur peut les supprimer. L'import JSON remplace les données locales après confirmation ; exporter au préalable.

Inclus :
- tableau de bord, calendrier mensuel, historique et suivi des sources utilisées ;
- dimanche ordinaire de 12 h = 2 jours ; jour férié travaillé enregistré sans crédit de dimanche ;
- shifts mensuels (0 à 15), crédit d'un jour par tranche de 5 et report chronologique des shifts restants ; possibilité de désactiver un mois si aucun congé lié n'est affecté ;
- congé calendaire à jours entiers, répartition personnalisée entre deux soldes et réservation par ordre d'ancienneté ;
- calcul annuel par mois complet terminé à partir de la date de début, selon un régime choisi dans Paramètres : 2,5 jours/mois (30 jours/an, fonction publique et nombreuses conventions collectives — valeur par défaut, inchangée pour les données existantes) ou Code du travail art. 113 (1 jour/mois à partir de 21 ans, 1,5 de 18 à 20 ans, 2 avant 18 ans ; un mois partiel compte s'il contient 26 jours ouvrables, art. 114) ; un changement de régime qui priverait un congé déjà posé de son solde est refusé ; avec possibilité de marquer les mois non travaillés, soldes annuels saisis manuellement, dates d'expiration et prolongation ;
- rappel à l'ouverture pour les jours concernés, rattrapage facultatif des sept jours précédents, alerte de fin de validité ;
- sauvegarde JSON manuelle avec contrôle des allocations et de certaines incohérences avant remplacement ; récupération sans écrasement si le stockage local est illisible ou incohérent ; correction ou suppression protégée des soldes initiaux non liés ;
- verrou coopératif entre fenêtres de cette version quand Web Locks est disponible, avec avertissement dans le cas contraire ;
- modification d'un congé avec prévisualisation et recalcul des sources, ou rejet sans changer l'ancien congé ;
- cache hors connexion expérimental de l’interface web après une première visite en ligne, sur navigateur compatible ;
- rapport annuel avec détails des congés, jours travaillés, shifts et sources ; export Excel (.xlsx), CSV compatible tableur et impression / enregistrement PDF par le système ;
- fêtes personnalisables et dates fixes indicatives masquables par année, sous réserve qu’aucun jour travaillé ne leur soit lié.

### Limites importantes

- **Sauvegarde Google Drive (APK Android) : code prêt, activation par le propriétaire.** Paramètres → Sauvegarde Google Drive envoie automatiquement une copie après chaque modification dans le dossier caché de l'application (`appDataFolder`, portée non sensible `drive.appdata`), avec reprise hors ligne, rotation des anciennes copies et restauration en un clic (copie locale gardée avant remplacement). Elle fonctionne seulement après l'enregistrement d'une clé de signature permanente et d'un client OAuth Android dans Google Cloud : voir le guide pas à pas [`docs/GOOGLE_SETUP_AR.md`](docs/GOOGLE_SETUP_AR.md). Pas encore testée avec un vrai compte Google. Dans un navigateur, utiliser l'export JSON. L'ancien module de synchronisation multi-appareils a été retiré (version 0.16) : l'application est prévue pour un seul téléphone.
- Jours d'ancienneté (Code du travail, art. 115) : option « Jours d'ancienneté automatiques » dans Paramètres (proposée au premier lancement). Un jour par tranche complète de cinq ans de service, crédité à la date anniversaire, dans la limite de 18 jours par an droit de base compris ; aucun jour pour le régime de 30 jours par an. Un solde annuel saisi manuellement remplace ce calcul. Vérifier son statut ou sa convention collective ; l'application ne remplace pas un avis juridique.
- Le calcul annuel suppose par défaut que tous les mois complets ont été travaillés. Les mois non travaillés doivent être exclus manuellement via « Mois travaillés » ; ils ne sont pas détectés automatiquement. Un droit annuel saisi manuellement remplace le calcul mensuel pour l'année concernée.
- Les huit jours fériés à date fixe (1er janvier, 20 mars, 9 avril, 1er mai, 25 juillet, 13 août, 15 octobre, 17 décembre) correspondent au calendrier officiel tunisien vérifié en novembre 2026. Les fêtes religieuses (Aïd el-Fitr 3 jours, Aïd el-Idha 2 jours, Nouvel an de l'Hégire, Mouled) sont proposées de 2020 à 2045 d'après le calendrier Umm al-Qura : ce sont des **estimations** (la Tunisie suit l'observation de la lune, écart possible d'un jour). Chaque date peut être masquée par année ; une fête personnelle portant le même nom, proche de l'estimation, la remplace. Il ne s'agit pas d'un avis juridique.
- Le rapport peut être exporté en Excel (.xlsx) ou CSV, ou imprimé en PDF via le navigateur / système. Les exports JSON, CSV et Excel et la création d'une tâche d'impression ont un test sur émulateur Android 11 avec destination de fichier simulée. Le sélecteur réel, l'enregistrement PDF et les appareils physiques ne sont pas encore validés. La synchronisation en arrière-plan n'est pas disponible. Le mode hors connexion web dépend du navigateur et de son stockage : il n'est pas garanti, notamment en navigation privée ou après effacement/éviction du cache.
- Au démarrage, des données locales illisibles, des allocations non couvertes ou certains mouvements incompatibles ouvrent un écran de protection : la copie brute reste intacte et peut être exportée avant toute restauration. Cette vérification, renforcée dans cette version, peut aussi bloquer une ancienne sauvegarde déjà incohérente ; il n'y a pas de réparation automatique. Une date d'appareil incorrecte peut rendre des crédits futurs temporairement indisponibles : vérifier la date avant de réessayer. Une restauration remplace la copie actuelle uniquement après confirmation ; conserver d'abord son export et une sauvegarde indépendante. Les contrôles ne prouvent pas l'exactitude de toutes les données.
- Les corrections susceptibles d'affecter des congés déjà liés sont volontairement bloquées plutôt que de modifier silencieusement leur historique. Certaines règles pour des corrections rétroactives restent à préciser.
- Les prolongations créées par les anciennes versions pouvaient figer le droit annuel calculé comme une saisie manuelle : vérifiez ces années et corrigez si nécessaire. Une ancienne version ne comprend pas les exclusions de mois, les prolongations et les fêtes masquées des nouvelles versions : ne pas réimporter cette sauvegarde dans une version antérieure.
- Une date de début très ancienne au-delà de 100 ans ne déclenche pas de calcul automatique. Les dates sont interprétées selon le fuseau Africa/Tunis pour la date du jour et comme dates civiles pour les opérations.

Pendant une session ouverte, la date et les soldes se réactualisent au retour au premier plan ou au plus tard après une minute pendant que l'application s'exécute (les navigateurs peuvent suspendre les minuteries en arrière-plan). Les états et les soldes sont calculés à partir des mouvements ; les consommations conservent leurs références aux sources. Une réservation consomme les droits déjà disponibles à la date de confirmation. Les congés dont les périodes se chevauchent sont refusés.

## Nouveautés 0.16.1 — erreurs de saisie

- **Prolongation unique** : un solde annuel peut être prolongé une seule fois, d’une année (jusqu’au 31/12 de l’année + 2), avant son expiration. Une deuxième prolongation est refusée avec un message clair, y compris pour un solde saisi manuellement comme « déjà prolongé » ; la case ne peut plus être décochée. Les jours d’ancienneté suivent la prolongation de leur année.
- **Les jours compensatoires n’expirent jamais** (dimanches, jours fériés, shifts, soldes initiaux) : c’est indiqué dans l’application et vérifié par des tests.
- **Nombres** : « 1,5 », « 1.5 » et les chiffres arabes (« ١٫٥ ») sont acceptés ; un champ vide affiche une erreur au lieu de compter 0.
- **Congés** : un droit annuel doit être encore valable le premier jour du congé (un congé futur ne peut plus consommer un droit qui aura expiré) ; les messages de solde insuffisant indiquent le disponible et le demandé ; un début un dimanche ou un jour férié propose le prochain jour travaillé ; refus des dates antérieures au début d’activité, trop lointaines (plus de 2 ans) ou d’un congé de plus de 366 jours. La répartition proposée utilise d’abord les jours annuels (qui expirent), puis le repos compensatoire.
- **Réglages** : changer la semaine de travail, ajouter ou masquer un jour férié recalcule la fin des congés à venir (les congés passés ne changent pas) ; changer la règle des jours fériés travaillés conserve les repos déjà acquis. La date de début d’activité ne peut pas être postérieure à un congé ou une journée déjà enregistrés. Un jour férié ajouté à une date déjà fériée demande confirmation.
- **Protection de la saisie** : fermer un formulaire commencé (retour, Échap, toucher en dehors) demande confirmation ; un double appui n’enregistre qu’une fois ; textes limités en longueur ; un message n’en efface plus un autre trop tôt.

## Nouveautés 0.16

- **Congés en jours ouvrables** (Code du travail, art. 118) : le repos hebdomadaire et les jours fériés compris dans un congé ne sont plus déduits ; la date de fin et la date de reprise sont calculées. Semaine de travail du lundi au samedi (par défaut) ou du lundi au vendredi. Demi-journées acceptées. Les congés déjà enregistrés gardent leur ancien calcul.
- **Types de congé** : payé (déduit des soldes), maladie, maternité, exceptionnel, sans solde (enregistrés sans déduction), avec un motif facultatif.
- **Jour férié travaillé** : payé double sans repos (par défaut), ou 1 / 2 jours de repos compensatoire selon la convention.
- Références légales corrigées (art. 113, 114, 115, 118), profil (nom, employeur, poste, matricule), thème sombre, polices intégrées (DM Sans, Playfair Display, IBM Plex Sans Arabic), contrastes WCAG AA, zones tactiles de 44 px.
- Android : icône adaptative, widget des soldes, verrouillage par l'écran de verrouillage du téléphone, bouton retour (fenêtre → tableau de bord → quitter), textes natifs en arabe.
- Le module de synchronisation multi-appareils inutilisé a été supprimé.

## Premier lancement, langue et mises à jour

- Au premier lancement (aucune donnée), une carte demande la date de début d'activité, le régime annuel et l'option d'ancienneté ; sur Android, elle propose aussi de restaurer la sauvegarde Google Drive.
- Rappels Android (même application fermée) : dimanches et jours fériés non enregistrés à 18 h, soldes qui expirent 30 et 7 jours avant à 9 h. Calculés sur le téléphone après chaque modification et reprogrammés après un redémarrage ; réglables dans Paramètres → « Rappels sur le téléphone ».
- Dates officielles des fêtes religieuses : `docs/holidays.json` (branche main) corrige les estimations ; vérifié une fois par jour et appliqué sur tous les téléphones sans nouvelle APK. Mode d'emploi : [docs/HOLIDAYS_AR.md](docs/HOLIDAYS_AR.md).
- Saisie des dates : listes jour / mois / année (une date ancienne en trois touches) et calendrier natif en option.
- Interface en français ou en arabe (de droite à gauche) : Paramètres → « Langue · اللغة ». Les données, exports et rapports restent en français.
- L'application Android vérifie au plus une fois par jour la dernière version stable publiée sur GitHub Releases et affiche un bandeau « Nouvelle version disponible » ; la nouvelle APK s'installe par-dessus l'ancienne sans perte de données (même clé de signature).

## Structure

- `src/domain.ts` : règles de calcul, allocations et dates.
- `src/domain.test.ts`, `src/storage.test.ts`, `src/app.test.tsx`, `src/offline-worker.test.ts` : tests métier, stockage, interface (DOM simulé) et cache du service worker.
- `scripts/test-offline.mjs` : test de l'installation et de l'usage hors connexion dans Chrome.
- `android/scripts/test-export-staging.sh` : tests JVM de la préparation et de la vérification des exports Android ; nécessite un JDK et ne remplace pas un test Android.
- `src/main.tsx` et `src/style.css` : interface React.

## Préparation Google Cloud (facultative)

Le guide en arabe [docs/GOOGLE_SETUP_AR.md](docs/GOOGLE_SETUP_AR.md) décrit une configuration manuelle et un assistant pour Linux/macOS/WSL : `bash scripts/setup-google-cloud.sh`. Après confirmation explicite, ce dernier peut créer un projet ou utiliser un projet existant et y activer Drive API ; il ne change pas le projet gcloud par défaut. Les écrans OAuth et la création du client restent manuels. Il n'installe pas le CLI, ne récupère pas de secrets, et **n'active pas la synchronisation**, qui reste à intégrer et tester. Son test `npm run test:setup:google` utilise un faux gcloud, sans compte Google ni réseau.

## Prochaines étapes

Tester sur des téléphones réels (Android 8 à 15) la sauvegarde Google Drive, le verrouillage, le widget et les rappels ; couvrir les scénarios de corrections rétroactives ; vérifier chaque année la liste officielle des jours fériés ; préparer une publication sur Google Play (voir `docs/AUDIT_AR.md`).

## Rapports

La page « Rapports » permet de choisir une année. Pour un congé qui traverse le 31 décembre, elle indique le nombre de jours situés dans l'année sélectionnée ; la répartition et les sources affichées concernent le congé entier, pas uniquement sa portion dans l'année. La section des soldes représente la situation au jour courant, toutes années confondues, et indique les sources expirées. Exporter le fichier Excel (.xlsx) pour obtenir quatre feuilles (congés, travail, shifts et sources) ; les dates y sont conservées en texte ISO. Le CSV (séparateur point-virgule, UTF-8 avec BOM) est également disponible. Sur Android, l'export Excel est limité à 3,75 Mo avant encodage. « Imprimer / PDF » ouvre l'impression du navigateur ou du système Android, qui peut proposer l'enregistrement en PDF ; le choix du service et les résultats dépendent de l'appareil. Ces documents contiennent des données personnelles et ne remplacent pas la sauvegarde JSON destinée à la restauration.

## Adaptation aux écrans

L'interface s'adapte aux téléphones, tablettes et ordinateurs ; les menus et fenêtres peuvent défiler sur les petits écrans. Les très longs textes saisis sont renvoyés à la ligne et le tableau annuel défile horizontalement si nécessaire. Le menu et les fenêtres peuvent être fermés avec Échap. Les tests automatisés Chrome couvrent plusieurs dimensions de 280 à 1920 pixels, y compris un écran bas en mode paysage, mais ne remplacent pas des essais sur les appareils, navigateurs, zooms et tailles de police réels. Pour les exécuter : `CHROME_PATH=/chemin/vers/chrome npm run test:responsive`.

## Mode web hors connexion (expérimental)

La version web de production enregistre un service worker sur HTTPS (ou localhost) et prépare les fichiers de l'interface dans un cache après une première visite en ligne. Attendre la fin de cette préparation avant de couper la connexion ; elle dépend du navigateur et peut échouer sans avertissement. Aucun solde ni sauvegarde n'est placé dans ce cache : les données restent dans le stockage local. Le cache et les données peuvent être effacés ou évincés ; exporter régulièrement un JSON et vérifier sa présence. Le mode développement Vite n'enregistre pas le service worker. L'APK, qui embarque déjà l'interface, ne l'enregistre pas non plus.

Les nouvelles versions sont téléchargées en arrière-plan mais **ne forcent pas le rechargement** d'un onglet en cours. Pour les activer, fermer tous les onglets/fenêtres de l'application puis la rouvrir en ligne. Une ancienne version peut rester active si un onglet est encore ouvert. Quand Web Locks est disponible, une seule fenêtre de cette version peut modifier les données à la fois : fermer la première pour ouvrir la seconde. Si Web Locks est indisponible ou bloqué, un avertissement apparaît et il faut éviter les fenêtres multiples. Ce verrou est coopératif : les versions anciennes et les autres logiciels ne le respectent pas nécessairement. La vérification localStorage avant l'enregistrement reste non atomique et ne protège pas contre toutes les écritures concurrentes. En cas d'alerte, noter les champs non enregistrés, exporter au besoin la copie déjà enregistrée affichée, puis recharger.

Pour déployer : servir l'ensemble de `dist/` sous un même chemin, sans mettre `sw.js` en cache HTTP durablement ; conserver la même origine et le même chemin pour retrouver les données. Le service worker n'intercepte que les fichiers de l'interface et la page d'accueil de son périmètre. Test navigateur reproductible : `CHROME_PATH=/chemin/vers/chrome npm run test:offline`. L'installation comme application dépend du navigateur et de ses critères ; aucun fonctionnement hors ligne n'est promis avant la première visite ni après suppression du stockage.

## APK Android de test

Les exports Android JSON, CSV et Excel sont préparés dans un fichier temporaire privé à l'application avant l'ouverture du sélecteur. Si Android recrée l'activité et restaure son état, le document est relu et vérifié (taille et SHA-256) avant écriture ; le fichier temporaire est supprimé à la fin ou à l'annulation. Les fichiers temporaires abandonnés sont supprimés après sept jours lors d'un prochain lancement, sans suppression de l'export actif. Ils ne constituent pas une sauvegarde : si l'état, le fichier privé ou l'application est perdu, il faut recommencer l'export. Une écriture interrompue peut laisser un document de destination incomplet ; un message le signale. En cas de recréation pendant une sélection de fichier d'import, il faut recommencer la sélection. Le contenu temporaire n'est pas chiffré indépendamment du stockage de l'appareil. La logique Java est testée sur JVM. Un test sur émulateur Android 11 vérifie l'interface WebView, la sauvegarde locale, l'export JSON après recréation de l'activité, les exports CSV/Excel et la création d'une tâche d'impression. Il utilise un résultat de sélecteur simulé et ne valide pas l'interaction réelle avec ce sélecteur, l'enregistrement PDF, la perte complète d'état ni un appareil physique.

Les APK sont publiés dans les [Releases GitHub](https://github.com/zidinaila1968-create/Agenda/releases) dès qu'une clé de signature permanente est configurée (voir ci-dessous). Android 8.0 (API 26) ou plus récent est nécessaire. L'interface est embarquée ; Internet sert uniquement à la sauvegarde Google Drive, via le code natif (`GoogleDrive.java`, liste blanche d'URL Drive, jeton jamais transmis au JavaScript). Les données sont locales au WebView ; effacer les données de l'application ou la désinstaller les supprime du téléphone : activer la sauvegarde Drive et exporter aussi un JSON de temps en temps.

L'ancienne préversion `mes-conges-test` était signée avec une clé de test : pour passer aux APK signés avec la clé permanente, exporter un JSON, désinstaller, installer le nouvel APK puis importer (une seule fois). Une compilation distincte du même code est testée automatiquement sur un émulateur Android 11 ; les appareils physiques ne sont pas encore validés.

Pour reconstruire un APK de test avec le SDK Android officiel installé : définir `ANDROID_SDK_ROOT` (plateforme `android-35` et build-tools nécessaires), disposer d'un JDK, Node.js et `zip`, puis lancer `android/scripts/build-test.sh`. Le script génère une clé de test dans `.cache/`, exclue du dépôt. La signature de production et la publication demanderont une clé durable détenue par le propriétaire, ainsi que la finalisation et les tests des fonctionnalités manquantes.

## Test automatisé sur émulateur Android

Le workflow `.github/workflows/android-emulator.yml` construit un APK distinct avec une clé jetable, lance un émulateur Android 11 et y installe l'application ainsi qu'un APK d'instrumentation. Il vérifie le chargement de la WebView, la modification d'une date et son enregistrement local, puis déclenche l'export JSON et recrée l'activité. Les boutons CSV et Excel sont également exercés et la structure des fichiers vérifiée ; le test vérifie qu'une tâche d'impression est créée, sans enregistrer un PDF. Une destination MediaStore est injectée comme résultat du sélecteur. Le test n'effectue pas de gestes sur le sélecteur système : il ne démontre pas que ce sélecteur, l'import, les exports ou l'impression fonctionnent sur tous les appareils. Il vérifie aussi que la carte de sauvegarde Drive s'affiche et que le pont natif répond à la page et refuse une URL hors liste blanche ; il ne contacte pas Google. L'APK d'instrumentation est réservé au workflow et n'est pas publié avec l'application.

## Compilation et mise à disposition automatiques sur GitHub

Le workflow `.github/workflows/android-test.yml` teste et construit un APK à chaque push sur `main` ou sur la branche de travail, ainsi que dans les pull requests, et le garde 30 jours comme artefact. Son résumé affiche le type de signature et le **SHA-1 du certificat** à enregistrer dans Google Cloud. Si la clé permanente est configurée, chaque build de push réussi est **publié automatiquement comme Release GitHub** (dernière version pour `main`, préversion pour les autres branches).

**Signature :** les secrets `MES_CONGES_KEYSTORE` (keystore PKCS12 encodé en base64) et `MES_CONGES_KEYSTORE_PASSWORD` fournissent la clé permanente, créée et conservée par le propriétaire (commandes dans `docs/GOOGLE_SETUP_AR.md`). À défaut, l'ancien secret `MES_CONGES_ANDROID_TEST_KEY` (PKCS#8 + `android/test-signing-certificate.pem`) ou une clé éphémère est utilisé, sans publication. Perdre la clé permanente empêche les mises à jour par-dessus l'application installée. Ne jamais communiquer de clé ou de mot de passe dans une conversation, ni les ajouter au dépôt.

Pour les pull requests, une clé temporaire est toujours utilisée et rien n'est publié.

### Copies locales avant restauration

Avant d'importer une sauvegarde JSON ou de restaurer une copie locale, l'application conserve la valeur précédente dans une copie locale sur le même appareil, y compris si les données étaient illisibles. Si cette copie ne peut pas être enregistrée (quota, registre illisible ou limite de cinq copies), la restauration est refusée avant le remplacement. Les copies peuvent être exportées, restaurées ou supprimées explicitement dans les paramètres ; si les données principales sont illisibles, elles sont aussi accessibles sur l'écran de récupération. La restauration d'une copie conserve à son tour la valeur précédente si possible. Un registre endommagé peut être exporté pour récupération manuelle.

**Limites :** ces copies locales ne survivent pas forcément à l'effacement des données du navigateur ou à la désinstallation Android ; elles ne sont ni synchronisées ni une sauvegarde indépendante. Exportez régulièrement des fichiers JSON hors de l'appareil. Le stockage local ne permet pas une comparaison-écriture atomique avec les anciennes versions ou des programmes qui ignorent le verrou ; fermez les autres versions avant de restaurer.

## Auteur

Conçue et développée avec amour par **Nader** — صُنع بحبّ بيد نادر.

© 2026 Nader. Tous droits réservés.

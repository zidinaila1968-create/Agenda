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
- calcul annuel par mois complet terminé à partir de la date de début, selon un régime choisi dans Paramètres : 2,5 jours/mois (30 jours/an, fonction publique et nombreuses conventions collectives — valeur par défaut, inchangée pour les données existantes) ou Code du travail art. 88 (1 jour/mois au-delà de 20 ans, 1,5 de 18 à 20 ans, 2 avant 18 ans) ; un changement de régime qui priverait un congé déjà posé de son solde est refusé ; avec possibilité de marquer les mois non travaillés, soldes annuels saisis manuellement, dates d'expiration et prolongation ;
- rappel à l'ouverture pour les jours concernés, rattrapage facultatif des sept jours précédents, alerte de fin de validité ;
- sauvegarde JSON manuelle avec contrôle des allocations et de certaines incohérences avant remplacement ; récupération sans écrasement si le stockage local est illisible ou incohérent ; correction ou suppression protégée des soldes initiaux non liés ;
- verrou coopératif entre fenêtres de cette version quand Web Locks est disponible, avec avertissement dans le cas contraire ;
- modification d'un congé avec prévisualisation et recalcul des sources, ou rejet sans changer l'ancien congé ;
- cache hors connexion expérimental de l’interface web après une première visite en ligne, sur navigateur compatible ;
- rapport annuel avec détails des congés, jours travaillés, shifts et sources ; export Excel (.xlsx), CSV compatible tableur et impression / enregistrement PDF par le système ;
- fêtes personnalisables et dates fixes indicatives masquables par année, sous réserve qu’aucun jour travaillé ne leur soit lié.

### Limites importantes

- **La connexion Google n'est pas activée** : sans client OAuth configuré par le propriétaire, la synchronisation Drive ne peut pas fonctionner. Le panneau Paramètres → Synchronisation est intégré (copie vers la base locale transactionnelle ; synchronisation, résolution de conflit, reprise et abandon d'une opération interrompue dès qu'une session Google existe), mais il reste inactif tant que la connexion n'est pas branchée. La version actuelle est locale et ne sépare pas les données par compte. Ne pas utiliser sur un appareil partagé. Aucun OAuth client ID ni identifiant de service n'est inclus.
- Les jours supplémentaires d'ancienneté (Code du travail : un jour par tranche de cinq ans de service, dans la limite prévue) ne sont pas calculés automatiquement : les saisir avec « Ajouter un solde ». Vérifier son statut ou sa convention collective ; l'application ne remplace pas un avis juridique.
- Le calcul annuel suppose par défaut que tous les mois complets ont été travaillés. Les mois non travaillés doivent être exclus manuellement via « Mois travaillés » ; ils ne sont pas détectés automatiquement. Un droit annuel saisi manuellement remplace le calcul mensuel pour l'année concernée.
- Les huit jours fériés à date fixe proposés (1er janvier, 20 mars, 9 avril, 1er mai, 25 juillet, 13 août, 15 octobre, 17 décembre) correspondent au calendrier officiel tunisien en vigueur, vérifié en novembre 2026, mais **ne sont pas actualisés par un service officiel**. Ils peuvent être masqués par année ; les fêtes religieuses et exceptionnelles doivent être saisies et vérifiées manuellement. Il ne s'agit pas d'un avis juridique.
- Le rapport peut être exporté en Excel (.xlsx) ou CSV, ou imprimé en PDF via le navigateur / système. Les exports JSON, CSV et Excel et la création d'une tâche d'impression ont un test sur émulateur Android 11 avec destination de fichier simulée. Le sélecteur réel, l'enregistrement PDF et les appareils physiques ne sont pas encore validés. La synchronisation en arrière-plan n'est pas disponible. Le mode hors connexion web dépend du navigateur et de son stockage : il n'est pas garanti, notamment en navigation privée ou après effacement/éviction du cache.
- Au démarrage, des données locales illisibles, des allocations non couvertes ou certains mouvements incompatibles ouvrent un écran de protection : la copie brute reste intacte et peut être exportée avant toute restauration. Cette vérification, renforcée dans cette version, peut aussi bloquer une ancienne sauvegarde déjà incohérente ; il n'y a pas de réparation automatique. Une date d'appareil incorrecte peut rendre des crédits futurs temporairement indisponibles : vérifier la date avant de réessayer. Une restauration remplace la copie actuelle uniquement après confirmation ; conserver d'abord son export et une sauvegarde indépendante. Les contrôles ne prouvent pas l'exactitude de toutes les données.
- Les corrections susceptibles d'affecter des congés déjà liés sont volontairement bloquées plutôt que de modifier silencieusement leur historique. Certaines règles pour des corrections rétroactives restent à préciser.
- Les prolongations créées par les anciennes versions pouvaient figer le droit annuel calculé comme une saisie manuelle : vérifiez ces années et corrigez si nécessaire. Une ancienne version ne comprend pas les exclusions de mois, les prolongations et les fêtes masquées des nouvelles versions : ne pas réimporter cette sauvegarde dans une version antérieure.
- Une date de début très ancienne au-delà de 100 ans ne déclenche pas de calcul automatique. Les dates sont interprétées selon le fuseau Africa/Tunis pour la date du jour et comme dates civiles pour les opérations.

Pendant une session ouverte, la date et les soldes se réactualisent au retour au premier plan ou au plus tard après une minute pendant que l'application s'exécute (les navigateurs peuvent suspendre les minuteries en arrière-plan). Les états et les soldes sont calculés à partir des mouvements ; les consommations conservent leurs références aux sources. Une réservation consomme les droits déjà disponibles à la date de confirmation. Les congés dont les périodes se chevauchent sont refusés.

## Structure

- `src/domain.ts` : règles de calcul, allocations et dates.
- `src/domain.test.ts`, `src/storage.test.ts`, `src/app.test.tsx`, `src/offline-worker.test.ts` : tests métier, stockage, interface (DOM simulé) et cache du service worker.
- `scripts/test-offline.mjs` : test de l'installation et de l'usage hors connexion dans Chrome.
- `android/scripts/test-export-staging.sh` : tests JVM de la préparation et de la vérification des exports Android ; nécessite un JDK et ne remplace pas un test Android.
- `src/main.tsx` et `src/style.css` : interface React.

## Préparation Google Cloud (facultative)

Le guide en arabe [docs/GOOGLE_SETUP_AR.md](docs/GOOGLE_SETUP_AR.md) décrit une configuration manuelle et un assistant pour Linux/macOS/WSL : `bash scripts/setup-google-cloud.sh`. Après confirmation explicite, ce dernier peut créer un projet ou utiliser un projet existant et y activer Drive API ; il ne change pas le projet gcloud par défaut. Les écrans OAuth et la création du client restent manuels. Il n'installe pas le CLI, ne récupère pas de secrets, et **n'active pas la synchronisation**, qui reste à intégrer et tester. Son test `npm run test:setup:google` utilise un faux gcloud, sans compte Google ni réseau.

## Prochaines étapes

Finaliser Google Identity et Drive avec une autorisation limitée et une gestion sûre des conflits multi-appareils (les composants préparatoires non intégrés sont décrits dans [docs/SYNC_DESIGN.md](docs/SYNC_DESIGN.md)) ; couvrir les scénarios de corrections rétroactives ; compléter la vérification des sauvegardes, les tests sur appareil et l'accessibilité ; puis vérifier la stratégie de mise à jour des jours fériés et tester le fonctionnement hors ligne sur les navigateurs et appareils visés avant mise en production.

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

L'APK publié dans la [préversion GitHub](https://github.com/zidinaila1968-create/Agenda/releases/tag/mes-conges-test) est un **prototype de test**, signé avec un certificat de test généré pour cette compilation, non avec une clé de production. Android 8.0 (API 26) ou plus récent est nécessaire. Il contient l'interface web et n'a pas besoin d'un serveur pour l'afficher. Aucune connexion Google ni synchronisation Drive n'est disponible dans cet APK. Les données sont locales au WebView ; effacer les données de l'application ou la désinstaller peut les supprimer. Exporter une sauvegarde JSON et vérifier qu'elle a bien été enregistrée avant toute désinstallation.

La clé privée de test n'est pas livrée ni versionnée. Une compilation ultérieure avec une autre clé ne pourra pas être installée comme mise à jour par-dessus celle-ci ; Android peut imposer une désinstallation, avec perte des données locales. Ne pas utiliser cet APK pour des données uniques ou sensibles. Une compilation distincte du même code est testée automatiquement sur un émulateur Android 11 ; l'APK publié lui-même et les appareils physiques ne sont pas encore validés.

Pour reconstruire un APK de test avec le SDK Android officiel installé : définir `ANDROID_SDK_ROOT` (plateforme `android-35` et build-tools nécessaires), disposer d'un JDK, Node.js et `zip`, puis lancer `android/scripts/build-test.sh`. Le script génère une clé de test dans `.cache/`, exclue du dépôt. La signature de production et la publication demanderont une clé durable détenue par le propriétaire, ainsi que la finalisation et les tests des fonctionnalités manquantes.

## Test automatisé sur émulateur Android

Le workflow `.github/workflows/android-emulator.yml` construit un APK distinct avec une clé jetable, lance un émulateur Android 11 et y installe l'application ainsi qu'un APK d'instrumentation. Il vérifie le chargement de la WebView, la modification d'une date et son enregistrement local, puis déclenche l'export JSON et recrée l'activité. Les boutons CSV et Excel sont également exercés et la structure des fichiers vérifiée ; le test vérifie qu'une tâche d'impression est créée, sans enregistrer un PDF. Une destination MediaStore est injectée comme résultat du sélecteur. Le test n'effectue pas de gestes sur le sélecteur système : il ne démontre pas que ce sélecteur, l'import, les exports ou l'impression fonctionnent sur tous les appareils. Il ne teste pas Google ni la synchronisation. L'APK d'instrumentation est réservé au workflow et n'est pas publié avec l'application.

## Compilation et mise à disposition automatiques sur GitHub

Le workflow `.github/workflows/android-test.yml` teste et construit un APK de vérification à chaque push sur `main` ou sur la branche de travail actuelle, ainsi que dans les pull requests. Il conserve seulement un artefact de workflow pendant 30 jours et **ne publie ni ne remplace l'APK public**, même si une clé de test stable est configurée. La publication reste suspendue tant que les fonctionnalités et vérifications nécessaires ne sont pas achevées. Un ancien APK public éventuel peut donc être obsolète et incomplet.

**Signature :** le fichier `android/test-signing-certificate.pem` contient seulement le certificat public de la clé de test utilisée pour l'APK initial ; il ne contient pas la clé privée. Si le secret GitHub Actions `MES_CONGES_ANDROID_TEST_KEY` contient la clé privée de test encodée en base64 (PKCS#8 DER) correspondant à ce certificat, le workflow la réutilise. Sinon, il génère une clé éphémère pour l'artefact de test uniquement ; la préversion publique n'est pas remplacée. Un APK plus ancien peut avoir une autre clé : même après configuration de la clé stable, une mise à jour par-dessus celui-ci peut échouer. **Sauvegarder les données avant toute désinstallation.** Ne jamais communiquer de clé ou de mot de passe dans une conversation, ni les ajouter au dépôt. Ce mécanisme est uniquement destiné aux tests et ne constitue pas une solution de signature de production.

Pour les tests de pull request, une clé temporaire est toujours utilisée. Le workflow utilise seulement la permission de lecture du dépôt et ne publie pas de préversion.

### Copies locales avant restauration

Avant d'importer une sauvegarde JSON ou de restaurer une copie locale, l'application conserve la valeur précédente dans une copie locale sur le même appareil, y compris si les données étaient illisibles. Si cette copie ne peut pas être enregistrée (quota, registre illisible ou limite de cinq copies), la restauration est refusée avant le remplacement. Les copies peuvent être exportées, restaurées ou supprimées explicitement dans les paramètres ; si les données principales sont illisibles, elles sont aussi accessibles sur l'écran de récupération. La restauration d'une copie conserve à son tour la valeur précédente si possible. Un registre endommagé peut être exporté pour récupération manuelle.

**Limites :** ces copies locales ne survivent pas forcément à l'effacement des données du navigateur ou à la désinstallation Android ; elles ne sont ni synchronisées ni une sauvegarde indépendante. Exportez régulièrement des fichiers JSON hors de l'appareil. Le stockage local ne permet pas une comparaison-écriture atomique avec les anciennes versions ou des programmes qui ignorent le verrou ; fermez les autres versions avant de restaurer.

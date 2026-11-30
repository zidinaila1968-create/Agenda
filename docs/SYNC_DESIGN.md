# Synchronisation Drive : éléments en cours de développement

**Non intégrés à l'interface, non disponibles dans l'APK, et pas testés avec Google.** Ces modules ne constituent pas une fonctionnalité utilisable ni une garantie de production. Les tests utilisent des fournisseurs simulés et IndexedDB simulé. Ne pas utiliser ces modules pour des données réelles avant les étapes ci-dessous.

## Modèle préparé

- Autorisation Google limitée à `drive.appdata` et à l'adresse e-mail ; la logique préparée vérifie un compte Gmail personnel et garde le jeton dans la mémoire du processus uniquement. L'interface d'authentification, la configuration OAuth et la révocation ne sont pas encore intégrées.
- Le transport Drive utilise des fichiers de snapshots JSON **créés**, jamais mis à jour ou supprimés par ce code. L'historique forme un graphe de parents. Le code ne suppose pas que Drive v3 offre une écriture conditionnelle atomique.
- Plusieurs têtes, une première connexion avec des données distantes ou des changements locaux et distants simultanés produisent un conflit. Une résolution explicitement choisie crée une nouvelle version avec toutes les têtes comme parents ; elle ne supprime pas les autres versions. Il ne s'agit pas d'une fusion automatique des champs.
- Les entrées malformées, graphes incomplets, cycles et identifiants en double bloquent la synchronisation. Le code limite actuellement l'historique à 500 snapshots et les fichiers à 5 Mo. Il ne nettoie pas l'historique ; une stratégie sûre de compaction, préservation et récupération est indispensable avant usage durable. La consommation de stockage et les limites de service Google ne sont pas illimitées.
- Un stockage IndexedDB transactionnel et une interface de comparaison de révision ont été préparés pour éviter d'écraser une édition locale simultanée. L'application actuelle utilise encore localStorage ; **ne pas utiliser l'adaptateur avec l'interface actuelle** : tous les chemins d'écriture, d'import, de récupération et de migration doivent d'abord utiliser la même transaction. Une version ancienne ouverte dans un autre onglet reste également un risque.

## Conditions avant activation

1. Migrer les données locales de manière atomique et récupérable, sans effacer la copie d'origine, et traiter les onglets/anciennes versions. Relier toutes les opérations utilisateur au stockage transactionnel ; tester pannes et quota.
2. Lier le stockage local à l'identifiant stable du compte, concevoir le changement de compte et l'expérience d'import initial, puis créer l'interface de résolution avec aperçu et sauvegarde préalable. Ne jamais choisir silencieusement entre deux branches.
3. Configurer Google Cloud (client OAuth, origine autorisée, écran de consentement, API Drive et éventuelle vérification Google), sans clé privée ou jeton dans le dépôt ; tester les refus, expirations, quotas, interruptions et erreurs réelles. Les jetons ne doivent jamais être écrits dans les sauvegardes ou journaux.
4. Implémenter l'authentification Android par une méthode conforme dans un navigateur externe/SDK adapté, pas dans un WebView embarqué. Vérifier sur appareils réels que le même historique appDataFolder est accessible entre les clients web et Android configurés ; ne pas supposer que différents clients OAuth partagent cet espace.
5. Définir la synchronisation pendant l'utilisation et le fonctionnement hors ligne, les reprises après réponse réseau ambiguë, la compaction/limite du graphe, les sauvegardes manuelles et la conservation des branches. Valider les scénarios multi-appareils et conflits concurrents sur un compte de test avant toute activation.
6. Mettre en place une signature Android durable, vérifier mise à jour et import/export sur de vrais appareils, puis réaliser un audit de sécurité et des tests de bout en bout. Aucune synchronisation en arrière-plan n'est garantie lorsque l'application est fermée.

Les snapshots contiendraient des données personnelles en clair dans l'espace applicatif Drive du compte ; ce n'est pas un chiffrement de bout en bout. La suppression de l'espace applicatif, la révocation des accès ou la perte du compte peut empêcher la récupération : conserver des sauvegardes indépendantes.

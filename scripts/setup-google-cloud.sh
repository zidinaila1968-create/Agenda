#!/usr/bin/env bash
# Optional helper for the app OWNER on their own machine; never run in CI.
# Does not install Cloud SDK, change the global default project, collect OAuth secrets,
# configure Google consent/clients, or activate Drive synchronization in this app.
set -euo pipefail

say() { printf '%s\n' "$*"; }
fail() { printf 'Erreur : %s\n' "$*" >&2; exit 1; }

if ! command -v gcloud >/dev/null 2>&1; then
  fail 'Google Cloud CLI (gcloud) est absent. Installez-le depuis https://cloud.google.com/sdk/docs/install, puis relancez ce script.'
fi
if ! account="$(gcloud auth list --filter=status:ACTIVE '--format=value(account)')"; then
  fail 'Impossible de vérifier la session gcloud. Consultez le message ci-dessus et réessayez.'
fi
if [[ -z "${account//[[:space:]]/}" ]]; then
  fail 'Aucun compte gcloud actif. Sur votre ordinateur, exécutez gcloud auth login, puis relancez ce script. Ne communiquez aucun mot de passe ou jeton.'
fi
say 'Assistant de préparation Google Cloud — Mes Congés'
say "Compte gcloud actif : $account"
say 'Ce script prépare un projet et active Drive API seulement après votre confirmation.'
say 'Il ne crée pas de client OAuth et ne rend pas encore la synchronisation disponible.'
say '1. Utiliser un projet Google Cloud existant'
say '2. Créer un nouveau projet Google Cloud'
read -r -p 'Votre choix (1 ou 2) : ' mode || fail 'Saisie interrompue ; aucune modification effectuée.'
[[ "$mode" == 1 || "$mode" == 2 ]] || fail 'Choix invalide ; aucune modification effectuée.'
read -r -p 'ID du projet (6 à 30 caractères : lettres minuscules, chiffres, tirets) : ' project || fail 'Saisie interrompue ; aucune modification effectuée.'
[[ "$project" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ ]] || fail 'ID invalide ; aucune modification effectuée.'
if [[ "$mode" == 1 ]]; then
  if ! gcloud projects describe "$project" --format='value(projectId)'; then
    fail 'Projet inaccessible ou introuvable. Aucun changement de configuration effectué.'
  fi
  say "L'API Google Drive sera activée sur le projet existant : $project"
else
  say "Le projet $project sera créé, puis l'API Google Drive y sera activée."
  say 'La création peut être soumise aux règles ou quotas de votre organisation.'
fi
read -r -p 'Confirmer ces opérations ? Tapez OUI pour continuer : ' answer || fail 'Saisie interrompue ; aucune modification effectuée.'
[[ "$answer" == OUI ]] || { say 'Annulé : aucune modification effectuée.'; exit 0; }
if [[ "$mode" == 2 ]]; then
  if ! gcloud projects create "$project" --name='Mes Congés' --quiet; then
    fail 'Création du projet non confirmée. Vérifiez les messages gcloud avant de réessayer.'
  fi
  say 'Projet créé. Si l’étape suivante échoue, le projet restera créé.'
fi
if ! gcloud services enable drive.googleapis.com --project="$project" --quiet; then
  fail 'Activation de Drive API non confirmée. Vérifiez les permissions, les éventuelles exigences de facturation et les messages gcloud.'
fi
say ''
say 'Drive API activée sur le projet sélectionné.'
say 'À terminer dans Google Cloud Console (les écrans peuvent varier) :'
say "1. Google Auth Platform : https://console.cloud.google.com/auth/overview?project=$project"
say '   Configurez le nom, le support et l’audience ; pour un Gmail personnel choisissez External.'
say '   En mode Testing, ajoutez vous-même votre compte à Audience → Test users.'
say '2. Dans Data Access, ajoutez uniquement ces permissions :'
say '   https://www.googleapis.com/auth/drive.appdata'
say '   https://www.googleapis.com/auth/userinfo.email'
say "3. Clients : https://console.cloud.google.com/auth/clients?project=$project"
say '   Créez un client Web application et indiquez l’origine HTTPS stable du site'
say '   dans Authorized JavaScript origins (sans chemin, par exemple https://example.com).'
say '   Choisissez le véritable site de déploiement ; une prévisualisation temporaire peut changer.'
say '4. Copiez uniquement le Client ID public et l’origine pour la configuration future.'
say '   Ne communiquez jamais Client Secret, mot de passe, code ou jeton.'
say ''
say 'IMPORTANT : ce script ne connecte pas le présent prototype à Google Drive.'
say 'L’intégration et les tests de sécurité et de synchronisation restent à effectuer.'

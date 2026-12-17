# SUIVI IT

Application de suivi des tâches, incidents, projets et infrastructures. Les données sont partagées par l’API PHP et la base SQLite du serveur.

## Déploiement local avec XAMPP

1. Copier le contenu du projet dans `C:\xampp\htdocs\SUIVI_IT`.
2. Démarrer Apache depuis le panneau de contrôle XAMPP.
3. Ouvrir `http://localhost/SUIVI_IT/`.
4. Vérifier que PHP dispose de PDO SQLite (`pdo_sqlite`) et qu’Apache peut écrire dans le dossier `data`.

La base est créée automatiquement dans `data/suivi_it.sqlite` au premier appel de l’API. Le fichier `data/.htaccess` bloque son accès direct depuis le web. Conserver et sauvegarder ce fichier de base pour préserver les données.

## Accès partagé

Les utilisateurs doivent ouvrir la même adresse hébergée par le serveur. Pour un accès depuis d’autres postes, Apache doit être joignable sur le réseau ou le projet doit être hébergé sur un serveur accessible. Un lien vers `localhost` n’est accessible que depuis l’ordinateur qui exécute XAMPP.

L’application ne demande pas de compte utilisateur. Toute personne pouvant ouvrir la page peut créer, modifier et supprimer les données. Ne pas exposer ce service publiquement sans ajouter une restriction d’accès adaptée.

## Stockage

La base SQLite est partagée par les utilisateurs qui accèdent au même serveur. Les navigateurs interrogent l’API toutes les cinq secondes pour afficher les changements récents. Le navigateur ne sert plus de stockage partagé; l’ancien `localStorage` est importé automatiquement si la base du serveur est vide.

Une sauvegarde JSON complète et l’export CSV des tâches restent disponibles dans la page Rapports.

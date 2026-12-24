# SUIVI IT

Application de suivi des tâches, incidents, projets et infrastructures. Les pages sont rendues par PHP et les données sont enregistrées directement dans MySQL avec PDO. Le navigateur ne communique avec aucune API JSON.

## Démarrage local avec XAMPP

1. Démarrer Apache et MySQL depuis le panneau XAMPP.
2. Dans phpMyAdmin, exécuter `schema.sql` pour créer la base `suivi_it` et la table `records`.
3. Vérifier `config.php`. Par défaut, le projet utilise MySQL sur `127.0.0.1:3306`, base `suivi_it`, utilisateur `root` sans mot de passe.
4. Copier le projet dans `C:\xampp\htdocs\SUIVI_IT` et ouvrir `http://localhost/SUIVI_IT/`.
5. Vérifier que PHP active `pdo_mysql`.

Les formulaires envoient des requêtes POST classiques à `index.php`. PHP écrit chaque changement dans une transaction MySQL puis recharge la page.

## Migration depuis la base SQLite locale

La base existante `data/suivi_it.sqlite` est conservée. Après avoir créé la base MySQL et configuré `config.php`, lancer depuis un terminal PHP avec les extensions `pdo_mysql` et `pdo_sqlite` :

```powershell
php migrate_sqlite_to_mysql.php
```

Le script copie les tâches, incidents, projets, infrastructures et l’historique. Il peut être relancé sans créer de doublons.

## Configuration MySQL

`config.php` lit les variables d’environnement `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_DATABASE`, `MYSQL_USER` et `MYSQL_PASSWORD`. Les valeurs par défaut conviennent à une installation XAMPP locale. Pour un serveur partagé, définir les variables dans la configuration PHP de l’hébergeur et ne pas enregistrer le mot de passe dans Git.

## Sauvegarde et accès

Les données sont partagées par tous les utilisateurs qui accèdent à cette instance PHP/MySQL. Toute personne pouvant ouvrir le site peut actuellement créer, modifier et supprimer les données; ajouter une authentification avant de l’exposer publiquement. Sauvegarder la base MySQL régulièrement.
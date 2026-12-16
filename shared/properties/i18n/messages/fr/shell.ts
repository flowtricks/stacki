// French `shell` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/shell';

export const messages = {
  'shell.ai.beforeAgent': 'Avant l’agent',
  'shell.ai.openTerminal': 'Ouvrez le terminal et exécutez {command} pour vous connecter.',
  'shell.ai.ownWindow': 'Le chat IA est dans sa propre fenêtre.',
  'shell.ai.yourFileNow': 'Votre fichier actuel',
  'shell.apps.tooLargeToUndo': '{label} : trop volumineux pour être annulé',
  'shell.canvas.copyDetails': 'Copier les détails',
  'shell.canvas.errorShown': 'La page ne peut pas s’afficher : {message}',
  'shell.canvas.openFailedFile': 'Ouvrir le fichier',
  'shell.canvas.otherPage':
    'Le canevas n’affiche pas {file} pour le moment. Il affiche peut-être une erreur, une redirection ou une autre page : les clics sélectionnent donc la page plutôt que ses éléments.',
  'shell.canvas.outOfStep': 'Le canevas n’a pas rattrapé vos fichiers à temps : ce clic n’a rien sélectionné. Rechargez le canevas pour le resynchroniser.',
  'shell.canvas.recovered': 'Corrigé : la page est de retour',
  'shell.canvas.reload': 'Recharger le canevas',
  'shell.canvas.sectionFailed': '{name} n’a pas pu s’afficher et apparaît comme un espace réservé. Le reste de la page fonctionne toujours. Erreur : {message}',
  'shell.canvas.sectionsFailed':
    'Sections qui n’ont pas pu s’afficher : {count}. Elles apparaissent comme des espaces réservés, et le reste de la page fonctionne toujours. Première erreur, dans {name} : {message}',
  'shell.canvas.tooLarge':
    'Cette page est trop grande pour que le canevas la relie à ses fichiers : les clics ne peuvent pas sélectionner. Sélectionnez les éléments dans le Navigateur.',
  'shell.canvas.unmarked':
    'Le canevas a affiché {file} sans les repères de Stacki : les clics sélectionnent donc la page plutôt que ses éléments. Un autre plugin du projet charge peut-être les fichiers .astro avant que Stacki ne les marque. Rechargez le canevas et utilisez Copier les détails si cela persiste.',
  'shell.canvas.unreachable': 'Le canevas ne répond plus : ce clic n’a rien sélectionné. Rechargez le canevas pour le relancer.',
  'shell.canvasText.componentText': 'Texte du composant · cette instance',
  'shell.canvasText.sharedContent': 'Contenu CMS partagé · modifie aussi les autres usages',
  'shell.component.codeChanged': 'Le code de la page a changé pendant la création du composant. Réessayez.',
  'shell.component.created': '{rel} créé',
  'shell.component.createdStranded': '{rel} créé : il lit des données de la page, il lui faudra donc des propriétés.',
  'shell.component.createdWithOne': '{rel} créé avec {first}.',
  'shell.component.createdWithTwo': '{rel} créé avec {first} et {second}.',
  'shell.component.createdWithThree': '{rel} créé avec {first}, {second} et {third}.', // review
  'shell.component.deleteBody': 'Il a changé depuis sa création. L’annulation a de toute façon restauré la page.',
  'shell.component.deleteConfirm': 'Supprimer le fichier',
  'shell.component.deleteKeep': 'Conserver le fichier',
  'shell.component.deleteTitle': 'Supprimer {rel} ?',
  'shell.component.movedValues': { one: '{count} valeur déplacée', other: '{count} valeurs déplacées' },
  'shell.component.movedStyles': { one: 'les styles de {count} classe', other: 'les styles de {count} classes' }, // review
  'shell.component.stylesChanged': 'Les styles de la page ont changé entre-temps, le composant n’a donc pas été créé. Réessayez.', // review
  'shell.component.sheetsChanged': 'Arrêté, car {files} a changé entre-temps. Rien n’a été modifié.', // review
  'shell.component.movingStyles': 'Déplacement des styles dans le composant…', // review
  'shell.component.movedStylesUnverified': 'Impossible de confirmer les styles dans {rel}, donc rien n’a été déplacé.', // review
  'shell.component.sheetsNotCleaned': 'La page n’est pas encore enregistrée, les styles déplacés restent donc aussi dans {files}. Rien n’est perdu.', // review
  'shell.styleMove.title': 'Un déplacement de styles a été interrompu', // review
  'shell.styleMove.interrupted': 'La création du composant {name} s’est arrêtée en cours. Aucun style n’a été perdu.', // review
  'shell.styleMove.changed':
    'La création du composant {name} s’est arrêtée en cours, et certains de ses fichiers ont changé depuis, donc Stacki ne peut pas la terminer ni l’annuler exactement. Rien ne sera écrasé.', // review
  'shell.styleMove.files': 'Voir les fichiers', // review
  'shell.styleMove.left': 'Pas encore fait :', // review
  'shell.styleMove.done': 'Fait :', // review
  'shell.styleMove.edited': 'Modifié depuis :', // review
  'shell.styleMove.finish': 'Terminer le déplacement', // review
  'shell.styleMove.finishHint': 'Les styles ne restent que dans le composant, comme demandé.', // review
  'shell.styleMove.undo': 'Annuler le déplacement', // review
  'shell.styleMove.undoHint': 'Chaque fichier revient exactement comme avant.', // review
  'shell.styleMove.dismiss': 'Ignorer', // review
  'shell.styleMove.dismissHint': 'Oublier ce déplacement. Vos fichiers restent tels quels.', // review
  'shell.styleMove.later': 'Me demander plus tard', // review
  'shell.styleMove.finished': 'Le déplacement de {name} est terminé.', // review
  'shell.styleMove.undone': 'Le déplacement de {name} est annulé.', // review
  'shell.component.propCount': { one: '{count} propriété', other: '{count} propriétés' },
  'shell.copy.done': 'Sélection copiée : collez-la dans votre chat IA.',
  'shell.copy.failed': 'Impossible de copier la sélection : {message}',
  'shell.copy.nothing': 'Rien n’est sélectionné à copier.',
  'shell.create.layout': 'Une mise en page est déjà un composant à part entière.',
  'shell.create.openPage': 'Ouvrez une page pour en tirer des composants.',
  'shell.create.pseudo': '::{pseudo} est dessiné par le CSS. Sélectionnez son élément pour créer un composant.',
  'shell.create.selectAround': 'Sélectionnez l’élément qui l’entoure, pas le texte lui-même.',
  'shell.create.selectElement': 'Sélectionnez d’abord un élément sur le canevas.',
  'shell.defaults.openFailed': 'Impossible d’ouvrir le canevas des valeurs par défaut.',
  'shell.defaults.pageName': 'Valeurs par défaut de {name}',
  'shell.defaults.returnFailed': 'Impossible de revenir à la page précédente. Votre canevas des valeurs par défaut reste ouvert.',
  'shell.defaults.returnFirst': 'Revenez au canevas des valeurs par défaut avant d’enregistrer.',
  'shell.defaults.selectComponent': 'Sélectionnez un composant dans une page ouverte.',
  'shell.duplicate.chunkSections': 'Les sections chunk sont définies dans le frontmatter de la page et ne peuvent pas être dupliquées ici.',
  'shell.dynamicPicker.loadFailed': 'Impossible de charger les chemins de la page dynamique : {error}',
  'shell.dynamicPicker.noPaths': 'Aucun chemin',
  'shell.dynamicPicker.noPathsTitle': '{pattern} n’a aucun chemin à prévisualiser : getStaticPaths n’a rien renvoyé.',
  'shell.dynamicPicker.search': 'Rechercher des entrées…',
  'shell.dynamicPicker.title': 'Quelle entrée le canevas affiche',
  'shell.flush.conflictNamed':
    '{name} contient des modifications non enregistrées en conflit avec un changement sur le disque. Rechargez-le ou examinez-le d’abord dans le code.',
  'shell.flush.conflictPage':
    'Cette page contient des modifications non enregistrées en conflit avec un changement sur le disque. Rechargez-la ou examinez-la d’abord dans le code.',
  'shell.history.codeUpdateFailed': 'Impossible de mettre à jour le code : {message}',
  'shell.history.filesFailed': 'La page a été restaurée, mais pas son fichier de composant : {message}',
  'shell.history.inlineStylesIn': 'les styles en ligne de {name}',
  'shell.history.propertyChange': 'la modification de propriété',
  'shell.history.redid': 'Rétablissement : {label}',
  'shell.history.redoFailed': 'Impossible de rétablir : {message}',
  'shell.history.redoFailedNamed': 'Impossible de rétablir {label} : {message}',
  'shell.history.showVersionFailed': 'Impossible d’afficher votre version : {message}',
  'shell.history.stylesIn': 'les styles de {name}',
  'shell.history.tooManyEdits': 'Trop de modifications attendent d’être enregistrées : réessayez dans un instant.',
  'shell.history.undid': 'Annulation : {label}',
  'shell.history.undoFailed': 'Impossible d’annuler : {message}',
  'shell.history.undoFailedNamed': 'Impossible d’annuler {label} : {message}',
  'shell.history.unsavedRedo': 'Impossible de rétablir : cette page contient des modifications pas encore enregistrées.',
  'shell.history.unsavedUndo': 'Impossible d’annuler : cette page contient des modifications pas encore enregistrées.',
  'shell.history.waitForSave': 'Attendez la fin de l’enregistrement de la modification de code en cours, puis réessayez.',
  'shell.instructions.body': 'Corps',
  'shell.instructions.yamlHelp': 'YAML qui n’est pas une liste plate de champs, modifié tel qu’il est écrit.',
  'shell.loop.gone': 'Cette boucle n’est plus sur la page.',
  'shell.loop.removeUnreadable': 'Le corps de cette boucle contient du code qui lit chaque élément ; la boucle ne peut pas être supprimée ici.',
  'shell.loop.notEditable': 'Cette page ne peut pas être modifiée pour le moment.',
  'shell.loop.openComponent': 'Ouvrez d’abord le composant.',
  'shell.loop.propertyGone': 'Ce composant n’a plus de propriété {name}.',
  'shell.loop.selectFirst': 'Sélectionnez d’abord la boucle.',
  'shell.navigation.editDefaults': 'Modifiez les propriétés et les enfants de cette instance, puis enregistrez ses valeurs par défaut.',
  'shell.navigation.islandComponent': '<{name}> est un composant {extension} : modifiez-le dans le code.',
  'shell.navigation.noComponentFile': 'Impossible de trouver un fichier pour <{name}>.',
  'shell.navigation.noPageMatches': 'Aucune page ne correspond à {route}',
  'shell.navigation.versionReady': 'Préparation de cette version…',
  'shell.navigation.watchFailed': 'Impossible de surveiller les fichiers du projet : {message}',
  'shell.navigation.watchFailedHint': 'Impossible de surveiller les fichiers du projet. Les modifications externes peuvent nécessiter une actualisation.',
  'shell.navigator.panelName': 'Le navigateur',
  'shell.oldVersion.backToNow': 'Revenir à maintenant',
  'shell.oldVersion.banner': 'Vous regardez {subject} : le site tel qu’il était {when}. C’est un aperçu, pas un endroit où travailler.',
  'shell.oldVersion.frameTitle': 'Une version antérieure du site',
  'shell.pages.created': '{name} créé',
  'shell.pages.noLongerExists': 'Cette page n’existe plus.',
  'shell.pages.openProjectFirst': 'Ouvrez d’abord un projet.',
  'shell.pages.openProjectToRename': 'Ouvrez un projet avant de renommer.',
  'shell.panel.resizeHint': 'Faites glisser pour redimensionner ; utilisez les flèches lorsqu’il est sélectionné',
  'shell.panel.resizeLeft': 'Redimensionner le panneau de gauche',
  'shell.panel.resizeRight': 'Redimensionner le panneau de droite',
  'shell.paste.bindingsRemoved': {
    one: '{count} liaison qui référençait {names} a été retirée.',
    other: '{count} liaisons qui référençaient {names} ont été retirées.',
  },
  'shell.paste.brought': '{names} a été repris de la page d’où la copie provient.',
  'shell.preview.backToNow': 'Revenir à maintenant ({shortcut})',
  'shell.preview.enter': 'Aperçu ({shortcut})',
  'shell.preview.exit': 'Quitter l’aperçu ({shortcut})',
  'shell.preview.failedToStart': 'L’aperçu n’a pas pu démarrer : {message}',
  'shell.preview.interactiveTitle': 'Aperçu du site (interactif)',
  'shell.preview.offline': 'Aperçu hors ligne',
  'shell.preview.reusing':
    'Réutilisation du serveur de développement déjà actif pour ce projet ({url}) : les contours du canevas nécessitent le serveur de l’application, arrêtez donc celui-ci pour les activer.',
  'shell.preview.starting': 'Démarrage du serveur de développement Astro…',
  'shell.project.closeFailed': 'Impossible de fermer le projet : {message}',
  'shell.project.openFailed': 'Impossible d’ouvrir {name} : {message}',
  'shell.prop.astroOnly': 'Seul un composant Astro accepte des propriétés.',
  'shell.publish.commitAndPush': 'Valider et envoyer',
  'shell.publish.commitBody': 'Décrivez vos modifications avant de les envoyer sur GitHub.',
  'shell.publish.commitMessage': 'Message de commit',
  'shell.publish.commitPlaceholder': 'Décrivez vos modifications',
  'shell.publish.commitTitle': 'Valider les modifications',
  'shell.refusal.classAdd': 'Stacki n’a pas pu ajouter la classe « {name} ». Vérifiez le nom de la classe et réessayez.',
  'shell.refusal.elementGone': 'L’élément n’existe plus',
  'shell.refusal.noElement': 'Aucun élément n’est sélectionné',
  'shell.refusal.notQueued': 'La modification n’a pas pu être mise en file d’attente',
  'shell.refusal.plainText': 'Le texte brut n’a pas de balise pour porter une classe. Faites un clic droit et utilisez d’abord Convertir en.',
  'shell.codeWindow.closingTag':
    'Supprimez {tag} pour enregistrer. Il ferme le bloc trop tôt, vos modifications ne seront donc pas enregistrées tant qu’il est là.',
  'shell.rejection.anchorAmbiguous': 'Le fichier a changé et plusieurs éléments correspondent désormais à celui que vous avez modifié.',
  'shell.rejection.anchorMoved': 'L’élément que vous avez modifié n’est plus à sa place.',
  'shell.rejection.couldntApply': 'Stacki n’a pas pu appliquer cette modification. {reason}',
  'shell.rejection.invalidPlacement': 'Cette modification placerait quelque chose là où il ne peut pas aller et casserait la page, rien n’a donc été écrit.',
  'shell.rejection.mergeConflict': 'Votre modification du code chevauche une autre modification du fichier, elle n’a donc pas été fusionnée.',
  'shell.rejection.regionExternallyModified': 'Cette partie du fichier a été modifiée en dehors de Stacki.',
  'shell.rejection.resourceLimit': 'La modification dépasse une limite de taille.',
  'shell.rejection.sourceInvalid': 'La page contient une erreur de syntaxe que Stacki doit voir corrigée avant d’enregistrer cette modification.',
  'shell.rejection.unsupportedOperation': 'Stacki a rencontré une erreur d’éditeur lors de l’application de la modification.',
  'shell.rejection.writeFailed': 'Le fichier n’a pas pu être écrit.',
  'shell.rejection.writeRace': 'Un autre programme a écrit le fichier au même moment.',
  'shell.remove.alsoRemoved': {
    one: '{names} a aussi été retiré du frontmatter : plus rien ne le lisait.',
    other: '{names} ont aussi été retirés du frontmatter : plus rien ne les lisait.',
  },
  'shell.remove.fromFrontmatter': 'Cette section vient du frontmatter de la page : retirez-la plutôt depuis le code.',
  'shell.restore.fileBody':
    'Il revient à son état dans « {subject} » et arrive comme une modification non enregistrée : vous pouvez l’examiner et l’annuler comme n’importe quelle autre modification.',
  'shell.restore.fileConfirm': 'Le remettre',
  'shell.restore.fileDone': '{name} est revenu à son état précédent',
  'shell.restore.fileMissing': 'Cette version ne contient plus le fichier.',
  'shell.restore.fileTitle': 'Remettre {name} ?',
  'shell.restore.going': 'Retour en arrière…',
  'shell.restore.projectBody':
    'Tout ce que vous n’avez pas enregistré est d’abord mis de côté, rien n’est perdu. Votre historique enregistré reste intact : cela arrive sous forme de modifications non enregistrées que vous pouvez examiner, conserver ou annuler.',
  'shell.restore.projectConfirm': 'Tout remettre',
  'shell.restore.projectDone': 'Le projet est revenu à son état précédent',
  'shell.restore.projectParked': 'Le projet est revenu en arrière : votre travail non enregistré vous attend sur cette branche',
  'shell.restore.projectTitle': 'Tout remettre comme dans « {subject} » ?',
  'shell.rightTabs.settings': 'Réglages',
  'shell.rightTabs.settingsPanel': 'Le panneau Réglages',
  'shell.rightTabs.style': 'Style', // same
  'shell.rightTabs.stylePanel': 'Le panneau Style',
  'shell.save.failed': 'Échec de l’enregistrement : {message}',
  'shell.save.failedFile': 'Ce fichier n’a pas été enregistré. {message}',
  'shell.save.failedNamed': '{name} n’a pas été enregistré. {message}',
  'shell.save.retry': 'Réessayer l’enregistrement',
  'shell.saveConflict.changedOnDisk': 'a changé sur le disque pendant que vous modifiiez.',
  'shell.saveConflict.keep': 'Enregistrer cette version',
  'shell.saveConflict.message': '{fileName} : {detail} Vos modifications sont conservées ici et ne sont pas enregistrées.',
  'shell.saveConflict.reload': 'Recharger depuis le disque',
  'shell.saveConflict.review': 'Examiner dans le code',
  'shell.saving.properties': 'Enregistrement des propriétés du composant…',
  'shell.symbol.notFound': 'Impossible de trouver où {name} est défini ({spec}).',
  'shell.symbol.tooLarge': 'Ce fichier est trop volumineux pour être modifié dans l’application.',
  'shell.titleBar.back': 'Retour (Esc)',
  'shell.titleBar.backToProjects': 'Retour à tous les projets',
  'shell.titleBar.backToProjectsFailed': 'Impossible de revenir aux projets : {message}',
  'shell.titleBar.closeDefaults': 'Fermer les valeurs par défaut',
  'shell.titleBar.openInBrowser': 'Ouvrir dans le navigateur',
  'shell.titleBar.terminalHide': 'Masquer le terminal ({shortcut})',
  'shell.titleBar.terminalShow': 'Afficher le terminal ({shortcut})',
  'shell.viewAs.back': 'Retour à Admin',
  'shell.viewAs.stop': 'Ne plus afficher en tant qu’un autre rôle',
  'shell.viewAs.viewing': 'Affichage en tant que {name}',
} as const satisfies CatalogOf<MessageKey>;

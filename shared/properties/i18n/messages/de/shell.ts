// German `shell` strings. Held to English's keys by the compiler and to its placeholders by the parity test.
import type { CatalogOf } from '../../../../core/i18n/catalog';
import type { MessageKey } from '../en/shell';

export const messages = {
  'shell.ai.beforeAgent': 'Vor dem Agenten',
  'shell.ai.openTerminal': 'Öffne das Terminal und führe {command} aus, um dich anzumelden.',
  'shell.ai.ownWindow': 'Der KI-Chat ist in einem eigenen Fenster.',
  'shell.ai.yourFileNow': 'Deine Datei jetzt',
  'shell.apps.tooLargeToUndo': '{label}: zu groß zum Rückgängigmachen',
  'shell.canvas.copyDetails': 'Details kopieren',
  'shell.canvas.errorShown': 'Die Seite kann nicht angezeigt werden: {message}',
  'shell.canvas.openFailedFile': 'Datei öffnen',
  'shell.canvas.otherPage':
    'Der Canvas zeigt {file} gerade nicht. Möglicherweise zeigt er einen Fehler, eine Weiterleitung oder eine andere Seite, daher wählen Klicks die Seite statt ihrer Elemente aus.',
  'shell.canvas.outOfStep':
    'Der Canvas hat deine Dateien nicht rechtzeitig eingeholt, daher hat dieser Klick nichts ausgewählt. Lade den Canvas neu, um ihn wieder abzugleichen.',
  'shell.canvas.recovered': 'Behoben: Die Seite ist wieder da',
  'shell.canvas.reload': 'Canvas neu laden',
  'shell.canvas.sectionFailed': '{name} konnte nicht gerendert werden und erscheint als Platzhalter. Der Rest der Seite funktioniert weiter. Fehler: {message}',
  'shell.canvas.sectionsFailed':
    'Abschnitte, die nicht gerendert werden konnten: {count}. Sie erscheinen als Platzhalter, der Rest der Seite funktioniert weiter. Erster Fehler, in {name}: {message}',
  'shell.canvas.tooLarge':
    'Diese Seite ist größer, als der Canvas ihren Dateien zuordnen kann, daher können Klicks nichts auswählen. Wähle Elemente stattdessen im Navigator aus.',
  'shell.canvas.unmarked':
    'Der Canvas hat {file} ohne die Markierungen von Stacki gerendert, daher wählen Klicks die Seite statt ihrer Elemente aus. Möglicherweise lädt ein anderes Plugin im Projekt .astro-Dateien, bevor Stacki sie markiert. Lade den Canvas neu und nutze „Details kopieren“, falls es bleibt.',
  'shell.canvas.unreachable': 'Der Canvas antwortet nicht mehr, daher hat dieser Klick nichts ausgewählt. Lade den Canvas neu, um ihn neu zu starten.',
  'shell.canvasText.componentText': 'Komponententext · diese Instanz',
  'shell.canvasText.sharedContent': 'Geteilter CMS-Inhalt · ändert auch andere Verwendungen',
  'shell.component.codeChanged': 'Der Code der Seite hat sich geändert, während die Komponente erstellt wurde. Versuche es erneut.',
  'shell.component.created': '{rel} erstellt',
  'shell.component.createdStranded': '{rel} erstellt – es liest Seitendaten und braucht daher Eigenschaften.',
  'shell.component.createdWithOne': '{rel} mit {first} erstellt.',
  'shell.component.createdWithTwo': '{rel} mit {first} und {second} erstellt.',
  'shell.component.createdWithThree': '{rel} mit {first}, {second} und {third} erstellt.', // review
  'shell.component.deleteBody': 'Sie hat sich seit dem Erstellen geändert. Das Rückgängigmachen hat die Seite in jedem Fall wiederhergestellt.',
  'shell.component.deleteConfirm': 'Datei löschen',
  'shell.component.deleteKeep': 'Datei behalten',
  'shell.component.deleteTitle': '{rel} löschen?',
  'shell.component.movedValues': { one: '{count} verschobener Wert', other: '{count} verschobene Werte' },
  'shell.component.movedStyles': { one: 'den Styles von {count} Klasse', other: 'den Styles von {count} Klassen' }, // review
  'shell.component.stylesChanged': 'Die Styles der Seite haben sich inzwischen geändert, daher wurde die Komponente nicht erstellt. Versuche es erneut.', // review
  'shell.component.sheetsChanged': 'Abgebrochen, weil sich {files} inzwischen geändert hat. Es wurde nichts geändert.', // review
  'shell.component.movingStyles': 'Styles werden in die Komponente verschoben…', // review
  'shell.component.movedStylesUnverified': 'Die Styles in {rel} konnten nicht bestätigt werden, daher wurde nichts verschoben.', // review
  'shell.component.sheetsNotCleaned': 'Die Seite ist noch nicht gespeichert, daher bleiben die verschobenen Styles auch in {files}. Es geht nichts verloren.', // review
  'shell.styleMove.title': 'Ein Verschieben von Styles wurde unterbrochen', // review
  'shell.styleMove.interrupted': 'Das Erstellen der Komponente {name} wurde mittendrin unterbrochen. Es ging kein Style verloren.', // review
  'shell.styleMove.changed':
    'Das Erstellen der Komponente {name} wurde mittendrin unterbrochen, und einige ihrer Dateien haben sich seitdem geändert, daher kann Stacki es weder genau abschließen noch rückgängig machen. Es wird nichts überschrieben.', // review
  'shell.styleMove.files': 'Dateien anzeigen', // review
  'shell.styleMove.left': 'Noch offen:', // review
  'shell.styleMove.done': 'Erledigt:', // review
  'shell.styleMove.edited': 'Seitdem geändert:', // review
  'shell.styleMove.finish': 'Verschieben abschließen', // review
  'shell.styleMove.finishHint': 'Die Styles stehen nur noch in der Komponente, wie gewünscht.', // review
  'shell.styleMove.undo': 'Verschieben rückgängig machen', // review
  'shell.styleMove.undoHint': 'Jede Datei wird genau wie vorher.', // review
  'shell.styleMove.dismiss': 'Verwerfen', // review
  'shell.styleMove.dismissHint': 'Dieses Verschieben vergessen. Deine Dateien bleiben, wie sie sind.', // review
  'shell.styleMove.later': 'Später fragen', // review
  'shell.styleMove.finished': 'Das Verschieben von {name} ist abgeschlossen.', // review
  'shell.styleMove.undone': 'Das Verschieben von {name} ist rückgängig gemacht.', // review
  'shell.component.propCount': { one: '{count} Eigenschaft', other: '{count} Eigenschaften' },
  'shell.copy.done': 'Auswahl kopiert – füge sie in deinen KI-Chat ein.',
  'shell.copy.failed': 'Die Auswahl konnte nicht kopiert werden: {message}',
  'shell.copy.nothing': 'Nichts zum Kopieren ausgewählt.',
  'shell.create.layout': 'Ein Layout ist bereits eine eigene Komponente.',
  'shell.create.openPage': 'Öffne eine Seite, um daraus Komponenten zu erstellen.',
  'shell.create.pseudo': '::{pseudo} wird per CSS gezeichnet. Wähle sein Element aus, um eine Komponente zu erstellen.',
  'shell.create.selectAround': 'Wähle das umgebende Element aus, nicht den Text selbst.',
  'shell.create.selectElement': 'Wähle zuerst ein Element auf der Arbeitsfläche aus.',
  'shell.defaults.openFailed': 'Die Standardwerte-Arbeitsfläche konnte nicht geöffnet werden.',
  'shell.defaults.pageName': 'Standardwerte von {name}',
  'shell.defaults.returnFailed': 'Die Rückkehr zur vorherigen Seite war nicht möglich. Deine Standardwerte-Arbeitsfläche ist noch geöffnet.',
  'shell.defaults.returnFirst': 'Kehre vor dem Speichern zur Standardwerte-Arbeitsfläche zurück.',
  'shell.defaults.selectComponent': 'Wähle eine Komponente in einer geöffneten Seite aus.',
  'shell.duplicate.chunkSections': 'Chunk-Abschnitte sind im Frontmatter der Seite definiert und können hier nicht dupliziert werden.',
  'shell.dynamicPicker.loadFailed': 'Pfade der dynamischen Seite konnten nicht geladen werden: {error}',
  'shell.dynamicPicker.noPaths': 'Keine Pfade',
  'shell.dynamicPicker.noPathsTitle': '{pattern} hat keine Pfade für die Vorschau – getStaticPaths hat nichts zurückgegeben.',
  'shell.dynamicPicker.search': 'Einträge suchen …',
  'shell.dynamicPicker.title': 'Welchen Eintrag die Arbeitsfläche zeigt',
  'shell.flush.conflictNamed':
    '{name} hat ungespeicherte Änderungen, die mit einer Änderung auf dem Datenträger in Konflikt stehen. Lade die Datei neu oder prüfe sie zuerst im Code.',
  'shell.flush.conflictPage':
    'Diese Seite hat ungespeicherte Änderungen, die mit einer Änderung auf dem Datenträger in Konflikt stehen. Lade sie neu oder prüfe sie zuerst im Code.',
  'shell.history.codeUpdateFailed': 'Der Code konnte nicht aktualisiert werden: {message}',
  'shell.history.filesFailed': 'Die Seite wurde wiederhergestellt, ihre Komponentendatei jedoch nicht: {message}',
  'shell.history.inlineStylesIn': 'die Inline-Stile in {name}',
  'shell.history.propertyChange': 'die Eigenschaftsänderung',
  'shell.history.redid': '{label} wiederholt',
  'shell.history.redoFailed': 'Wiederholen nicht möglich: {message}',
  'shell.history.redoFailedNamed': '{label} konnte nicht wiederholt werden: {message}',
  'shell.history.showVersionFailed': 'Deine Version konnte nicht angezeigt werden: {message}',
  'shell.history.stylesIn': 'die Stile in {name}',
  'shell.history.tooManyEdits': 'Zu viele Änderungen warten auf das Speichern – versuche es gleich noch einmal.',
  'shell.history.undid': '{label} rückgängig gemacht',
  'shell.history.undoFailed': 'Rückgängig nicht möglich: {message}',
  'shell.history.undoFailedNamed': '{label} konnte nicht rückgängig gemacht werden: {message}',
  'shell.history.unsavedRedo': 'Wiederholen nicht möglich: Diese Seite hat noch ungespeicherte Änderungen.',
  'shell.history.unsavedUndo': 'Rückgängig nicht möglich: Diese Seite hat noch ungespeicherte Änderungen.',
  'shell.history.waitForSave': 'Warte, bis die aktuelle Code-Änderung gespeichert ist, und versuche es dann erneut.',
  'shell.instructions.body': 'Inhalt',
  'shell.instructions.yamlHelp': 'YAML, das keine flache Feldliste ist, wird so bearbeitet, wie es geschrieben ist.',
  'shell.loop.gone': 'Diese Schleife ist nicht mehr auf der Seite.',
  'shell.loop.removeUnreadable': 'Der Inhalt dieser Schleife enthält Code, der jedes Element liest; die Schleife kann hier nicht entfernt werden.',
  'shell.loop.notEditable': 'Diese Seite kann gerade nicht bearbeitet werden.',
  'shell.loop.openComponent': 'Öffne zuerst die Komponente.',
  'shell.loop.propertyGone': 'Diese Komponente hat keine Eigenschaft {name} mehr.',
  'shell.loop.selectFirst': 'Wähle zuerst die Schleife aus.',
  'shell.navigation.editDefaults': 'Bearbeite die Eigenschaften und Kinder dieser Instanz und speichere dann ihre Standardwerte.',
  'shell.navigation.islandComponent': '<{name}> ist eine {extension}-Komponente – bearbeite sie im Code.',
  'shell.navigation.noComponentFile': 'Für <{name}> wurde keine Datei gefunden.',
  'shell.navigation.noPageMatches': 'Keine Seite passt zu {route}',
  'shell.navigation.versionReady': 'Diese Version wird vorbereitet …',
  'shell.navigation.watchFailed': 'Die Projektdateien konnten nicht überwacht werden: {message}',
  'shell.navigation.watchFailedHint': 'Die Projektdateien konnten nicht überwacht werden. Externe Änderungen erfordern eventuell ein Neuladen.',
  'shell.navigator.panelName': 'Der Navigator',
  'shell.oldVersion.backToNow': 'Zurück zur Gegenwart',
  'shell.oldVersion.banner': 'Du siehst {subject} – so war die Website {when}. Das ist nur eine Ansicht, hier wird nicht gearbeitet.',
  'shell.oldVersion.frameTitle': 'Eine frühere Version der Website',
  'shell.pages.created': '{name} erstellt',
  'shell.pages.noLongerExists': 'Diese Seite gibt es nicht mehr.',
  'shell.pages.openProjectFirst': 'Öffne zuerst ein Projekt.',
  'shell.pages.openProjectToRename': 'Öffne ein Projekt, bevor du umbenennst.',
  'shell.panel.resizeHint': 'Zum Ändern der Größe ziehen; bei Fokus die Pfeiltasten verwenden',
  'shell.panel.resizeLeft': 'Linkes Panel in der Größe ändern',
  'shell.panel.resizeRight': 'Rechtes Panel in der Größe ändern',
  'shell.paste.bindingsRemoved': {
    one: '{count} Bindung, die auf {names} verwies, wurde entfernt.',
    other: '{count} Bindungen, die auf {names} verwiesen, wurden entfernt.',
  },
  'shell.paste.brought': '{names} wurde von der Seite übernommen, aus der kopiert wurde.',
  'shell.preview.backToNow': 'Zurück zur Gegenwart ({shortcut})',
  'shell.preview.enter': 'Vorschau ({shortcut})',
  'shell.preview.exit': 'Vorschau beenden ({shortcut})',
  'shell.preview.failedToStart': 'Die Vorschau konnte nicht gestartet werden: {message}',
  'shell.preview.interactiveTitle': 'Seitenvorschau (interaktiv)',
  'shell.preview.offline': 'Vorschau offline',
  'shell.preview.reusing':
    'Der bereits laufende Entwicklungsserver dieses Projekts ({url}) wird wiederverwendet – die Umrisse auf der Arbeitsfläche brauchen den eigenen Server der App. Beende ihn, um sie zu aktivieren.',
  'shell.preview.starting': 'Astro-Entwicklungsserver startet …',
  'shell.project.closeFailed': 'Das Projekt konnte nicht geschlossen werden: {message}',
  'shell.project.openFailed': '{name} konnte nicht geöffnet werden: {message}',
  'shell.prop.astroOnly': 'Nur eine Astro-Komponente nimmt Eigenschaften an.',
  'shell.publish.commitAndPush': 'Committen und pushen',
  'shell.publish.commitBody': 'Beschreibe deine Änderungen, bevor du sie zu GitHub pushst.',
  'shell.publish.commitMessage': 'Commit-Nachricht',
  'shell.publish.commitPlaceholder': 'Beschreibe deine Änderungen',
  'shell.publish.commitTitle': 'Änderungen committen',
  'shell.refusal.classAdd': 'Stacki konnte die Klasse „{name}“ nicht hinzufügen. Prüfe den Klassennamen und versuche es erneut.',
  'shell.refusal.elementGone': 'Das Element ist nicht mehr vorhanden',
  'shell.refusal.noElement': 'Es ist kein Element ausgewählt',
  'shell.refusal.notQueued': 'Die Änderung konnte nicht eingereiht werden',
  'shell.refusal.plainText': 'Reiner Text hat kein Tag, das eine Klasse aufnehmen kann. Klicke mit der rechten Maustaste und nutze zuerst „Umwandeln in“.',
  'shell.codeWindow.closingTag': 'Entferne {tag}, um zu speichern. Es beendet den Block zu früh, daher werden deine Änderungen erst danach gespeichert.',
  'shell.rejection.anchorAmbiguous': 'Die Datei hat sich geändert und mehrere Elemente passen jetzt zu dem bearbeiteten.',
  'shell.rejection.anchorMoved': 'Das bearbeitete Element befindet sich nicht mehr an seiner Stelle.',
  'shell.rejection.couldntApply': 'Stacki konnte diese Änderung nicht anwenden. {reason}',
  'shell.rejection.invalidPlacement': 'Diese Änderung würde etwas an eine unmögliche Stelle setzen und die Seite beschädigen, daher wurde nichts geschrieben.',
  'shell.rejection.mergeConflict': 'Deine Code-Änderung überschneidet sich mit einer anderen Änderung an der Datei und wurde daher nicht zusammengeführt.',
  'shell.rejection.regionExternallyModified': 'Dieser Teil der Datei wurde außerhalb von Stacki geändert.',
  'shell.rejection.resourceLimit': 'Die Änderung überschreitet ein Größenlimit.',
  'shell.rejection.sourceInvalid': 'Die Seite enthält einen Syntaxfehler, der behoben sein muss, bevor Stacki diese Änderung speichern kann.',
  'shell.rejection.unsupportedOperation': 'Beim Anwenden der Änderung ist in Stacki ein Editorfehler aufgetreten.',
  'shell.rejection.writeFailed': 'Die Datei konnte nicht geschrieben werden.',
  'shell.rejection.writeRace': 'Ein anderes Programm hat die Datei im selben Moment geschrieben.',
  'shell.remove.alsoRemoved': {
    one: '{names} wurde ebenfalls aus dem Frontmatter entfernt – nichts hat es mehr gelesen.',
    other: '{names} wurden ebenfalls aus dem Frontmatter entfernt – nichts hat sie mehr gelesen.',
  },
  'shell.remove.fromFrontmatter': 'Dieser Abschnitt stammt aus dem Frontmatter der Seite – entferne ihn stattdessen im Code.',
  'shell.restore.fileBody':
    'Die Datei wird auf den Stand von „{subject}“ zurückgesetzt und erscheint als ungespeicherte Änderung – du kannst sie wie jede andere Bearbeitung ansehen und rückgängig machen.',
  'shell.restore.fileConfirm': 'Zurücksetzen',
  'shell.restore.fileDone': '{name} ist wieder wie vorher',
  'shell.restore.fileMissing': 'Diese Version enthält die Datei nicht mehr.',
  'shell.restore.fileTitle': '{name} zurücksetzen?',
  'shell.restore.going': 'Wird zurückgesetzt …',
  'shell.restore.projectBody':
    'Alles, was du nicht gespeichert hast, wird zuerst beiseitegelegt, damit nichts verloren geht. Dein gespeicherter Verlauf bleibt unverändert – das Ergebnis erscheint als ungespeicherte Änderungen, die du ansehen, behalten oder rückgängig machen kannst.',
  'shell.restore.projectConfirm': 'Zurücksetzen',
  'shell.restore.projectDone': 'Das Projekt ist wieder wie vorher',
  'shell.restore.projectParked': 'Das Projekt ist zurückgesetzt – deine ungespeicherte Arbeit wartet auf diesem Branch',
  'shell.restore.projectTitle': 'Alles auf „{subject}“ zurücksetzen?',
  'shell.rightTabs.settings': 'Einstellungen',
  'shell.rightTabs.settingsPanel': 'Das Einstellungen-Panel',
  'shell.rightTabs.style': 'Stil',
  'shell.rightTabs.stylePanel': 'Das Stil-Panel',
  'shell.save.failed': 'Speichern fehlgeschlagen: {message}',
  'shell.save.failedFile': 'Diese Datei wurde nicht gespeichert. {message}',
  'shell.save.failedNamed': '{name} wurde nicht gespeichert. {message}',
  'shell.save.retry': 'Speichern erneut versuchen',
  'shell.saveConflict.changedOnDisk': 'wurde auf dem Datenträger geändert, während du bearbeitet hast.',
  'shell.saveConflict.keep': 'Diese Version speichern',
  'shell.saveConflict.message': '{fileName}: {detail} Deine Änderungen bleiben hier erhalten und werden nicht gespeichert.',
  'shell.saveConflict.reload': 'Vom Datenträger neu laden',
  'shell.saveConflict.review': 'Im Code prüfen',
  'shell.saving.properties': 'Komponenten-Eigenschaften werden gespeichert …',
  'shell.symbol.notFound': 'Es wurde nicht gefunden, wo {name} definiert ist ({spec}).',
  'shell.symbol.tooLarge': 'Diese Datei ist zu groß, um sie in der App zu bearbeiten.',
  'shell.titleBar.back': 'Zurück (Esc)',
  'shell.titleBar.backToProjects': 'Zurück zu allen Projekten',
  'shell.titleBar.backToProjectsFailed': 'Rückkehr zu den Projekten fehlgeschlagen: {message}',
  'shell.titleBar.closeDefaults': 'Standardwerte schließen',
  'shell.titleBar.openInBrowser': 'Im Browser öffnen',
  'shell.titleBar.terminalHide': 'Terminal ausblenden ({shortcut})',
  'shell.titleBar.terminalShow': 'Terminal anzeigen ({shortcut})',
  'shell.viewAs.back': 'Zurück zu Admin',
  'shell.viewAs.stop': 'Ansicht als andere Rolle beenden',
  'shell.viewAs.viewing': 'Ansicht als {name}',
} as const satisfies CatalogOf<MessageKey>;

Anleitung zur Installation der benötigten Komponenten und dem Spiel

Ein browserbasiertes Spiel, entwickelt mit TypeScript, Phaser und Vite.
Der Prototyp wurde in VisualStudioCode entwickelt

## Voraussetzungen
Das Spiel benötigt Node.js um zu funktionieren
- [Node.js](https://nodejs.org/) (die **LTS-Version** herunterladen und installieren)

## Installation
1. Repository herunterladen
2. Projektordner öffnen
3. Die benötigten Module installieren:
   ```
   npm install
   ```
   Das muss nur beim ersten Mal gemacht werden.
   Es sollten Vite und Phaser heruntergeladen werden

## Spiel starten
Nachdem die Module installiert wurden, muss noch ein Befehl ausgefährt und das Fenster für das Spiel geöffnet werden
1. Im Terminal eingeben:
   ```
   npm run dev
   ```
2. Im Terminal erscheint eine Adresse, meist:
   ```
   http://localhost:5173/
   ```
3. Diese Adresse im Browser öffnen (mit **Strg + Klick** bzw. **Cmd + Klick** direkt im Terminal öffnen).

## Das Spiel
Die meisten Tastenkürzel zur Steuerung des Spiels sind auf dem unteren Rand des Bildschirms dargestellt.
Oben Links im Spiel werden allgemeine Informationen der Runde angezeigt: Aktueller Tag, Szenario, Zeitpunkt des letzten Lagebildes, etc.
Die Besprechung zu Beginn des Spiels kann vom Stabsleiter alleine beendet werden oder durch Zustimmung aller Stabsmitglieder
Einheiten werden gestaffelt freigeschaltet und können nacheinander angewählt werden.

Der Reiter Einsatz zeigt die Einheiten und die Fähigkeit der Rollen an.
Das Bewegen kostet 1 Ressource, das Lösen einer Krise kostet 1 Ressource, jede Rolle hat eine Fähigkeit die alle 12Std im Spiel wiederverwendet werden können
Einheiten der BuMa können alle umliegenden Felder in "Echtzeit" sehen alle anderen nur ihr aktuelles Feld
Der Reiter Meldungen gibt rollenspezifische Informationen zur aktuellen Lage

Eine Besprechung kann mit der Taste [B] einmal alle 24Std. Spielzeit einberufen werden
Der Reiter Lagebild ist nur während der Besprechungsphase nützlich, man kann damit Markierungen auf der Karte setzen (Farbe zur Identifikation der Rolle die sie plaziert hat)
Aufgaben die zu erledigen sind können in der Besprechungsphase mit der Checkliste angelegt werden

Im Game-Over Screen kann man eine Json Datei als Protokoll des Spiels downloaden
## Spiel beenden
Das Spiel kann beendet werden indem man den Vite Server mit ```npm q``` und das Fenster wieder schließt

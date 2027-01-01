# Logo New Language

Mosaïque de drapeaux penchés vers la gauche, en rangées droites, coins arrondis, sur fond bleu maya clair `#8FB0FA`.
Validé le 11 novembre 2026. Drapeaux visibles : Royaume-Uni, Japon, Brésil, France, Allemagne, États-Unis,
Corée du Sud (à la place de l'Angola depuis le 28 déc. 2026), Chine, Espagne, Italie, Arabie saoudite, Inde.

- `logo.svg` : logo arrondi ; `icon.svg` : carré plein pour l'icône d'app.
- `gen/` : scripts qui produisent tous les formats (iPhone, Android, écran de démarrage, favicon).

Pour régénérer, depuis ce dossier `design/logo` :

```bash
python3 gen/export.py   # écrit gen/*.svg
node gen/render.js      # écrit gen/*.png (demande Playwright)
```

Les PNG sont ensuite copiés dans `assets/images/` (`icon.png` sans transparence, `logo.png`, `splash-icon.png`,
`android-icon-foreground.png`, `android-icon-monochrome.png`, `favicon.png`).
Pour changer un pays : modifier la liste `ORDER` dans `gen/flags6.py` (les dessins des drapeaux sont dans `gen/flags.py`).

Écran de démarrage (1er janv. 2027) : `assets/images/splash-light.png` et `splash-dark.png` = logo arrondi
(280 px sur 600) + « New Language » en DM Sans semi-gras dessous (texte `#1A1F2B` en clair, `#E8ECF2`
en sombre), rendus en 2× ; `imageWidth` 300 dans `app.json` pour que le logo garde ses 140 points.

# Shop ledger

## Publish on GitHub Pages
1. Create a repository (for example `farhad`) and upload all these files to its root.
2. Settings → Pages → Deploy from a branch → `main`, `/ (root)`.
3. Open `https://YOUR-NAME.github.io/farhad/`.

## Install on iPhone
Open the address in Safari, tap Share, then **Add to Home Screen**. Do this before entering data, and always open it from the icon: Safari and the installed app can keep separate storage.

## Care
- Share a JSON backup to Files or iCloud Drive weekly. Deleting the app or clearing website data erases the ledger.
- After changing any file, raise `ledger-v1` in `sw.js`, then close and reopen the app twice.
- Quantities keep 3 decimals. Pieces and packs must be whole numbers.
- Run the rule tests with `npm test`.

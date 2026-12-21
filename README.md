# Famke's Blokjes

A small falling-block puzzle game. Plain HTML/CSS/JS, no build step, made for phones (iPhone first) and desktop.

- Best score is stored on the device (`localStorage`).
- Installable on the iPhone home screen (Share → **Add to Home Screen**) and playable offline.

## Controls

| Touch | Keyboard | Action |
|---|---|---|
| Tap board / ⟳ button | ↑ or X | Rotate (Z rotates back) |
| Drag sideways / ◀ ▶ | ← → | Move |
| Drag down / ⌄ | ↓ | Soft drop |
| Flick down / ⏬ | Space | Hard drop |
| Flick up / tap Hold box | C or Shift | Hold |
| ❚❚ button | P or Esc | Pause |

## Run locally

```bash
python3 -m http.server 8137
```

Then open http://localhost:8137.

## Deploy to GitHub Pages

1. Create an empty repository on GitHub (e.g. `tetris`).
2. Push this folder:

   ```bash
   git init
   git add .
   git commit -m "Blockfall game"
   git branch -M main
   git remote add origin https://github.com/<your-user>/tetris.git
   git push -u origin main
   ```

3. On GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, pick `main` and `/ (root)`, then **Save**.
4. After a minute the game is live at `https://<your-user>.github.io/tetris/`.

Updates show up on the next refresh: the service worker always asks GitHub for the latest files (and keeps a copy for offline play). The home-screen app checks for a new version whenever it is reopened and reloads itself if one is found, unless a game is in progress.
